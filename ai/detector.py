"""
Pothole detector using YOLOv11-seg via Ultralytics.

Model strategy:
  The model is loaded from YOLO_MODEL_PATH environment variable.
  Default path: /models/pothole.pt

  We use a publicly available fine-tuned YOLOv11-seg model from Roboflow Universe
  trained specifically on pothole detection datasets with segmentation masks.

  The model is downloaded once and baked into the Docker image (or mounted as a volume).

Segmentation mask handling:
  YOLOv11-seg returns polygon-format masks (normalized [0-1] coordinates).
  We convert these to:
    - pixel coordinates for storage
    - contour area calculation for severity scoring

Rejection:
  If no detection is returned, or the top detection confidence is below
  the configured threshold, the result will indicate pothole_detected=False.
  The backend handles the rejection logic.
"""
import logging
import os
import uuid
from typing import Optional

import numpy as np
from PIL import Image
from ultralytics import YOLO

logger = logging.getLogger(__name__)

_DEFAULT_MODEL_PATH = "/models/pothole.pt"
_YOLO_INPUT_SIZE = 640


class PotholeDetector:
    """
    Wraps YOLOv11-seg inference.
    Thread-safe: YOLO model is stateless for inference.
    Swap the model by changing YOLO_MODEL_PATH — the interface never changes.
    """

    def __init__(self):
        self.model_path = os.environ.get("YOLO_MODEL_PATH", _DEFAULT_MODEL_PATH)
        logger.info("Loading YOLO model from %s", self.model_path)
        self.model = YOLO(self.model_path)
        self.model.fuse()  # Fuse Conv+BN layers for faster inference
        logger.info("YOLO model loaded successfully.")

    def detect(self, image: Image.Image) -> dict:
        """
        Run inference on a PIL image.

        Returns a dict with:
          pothole_detected: bool
          confidence: float (0.0 if no detection)
          class_name: str
          bbox_x1/y1/x2/y2: float | None (pixel coordinates)
          segmentation_mask: list[list[float]] | None (polygon points in pixels)
          pixel_area: float | None (area of segmentation mask in pixels)
        """
        # We'll use conf=0.10 here temporarily to see if the model is finding *anything* at all
        # The backend applies the 0.25 threshold.
        results = self.model.predict(
            source=image,
            imgsz=_YOLO_INPUT_SIZE,
            conf=0.10,
            verbose=False,
            save=False,
        )

        logger.info("--- [DEBUG] YOLO PREDICTION START ---")
        
        if not results or len(results) == 0:
            logger.warning("[DEBUG] REJECTION: No prediction results returned from model.")
            return self._no_detection()

        result = results[0]
        boxes = result.boxes
        masks = result.masks
        
        # Log RAW counts
        total_detections = len(boxes) if boxes is not None else 0
        has_masks = masks is not None and len(masks.xy) > 0
        logger.info("[DEBUG] RAW Detections: %d | Segmentation Masks Exist: %s", total_detections, has_masks)

        if total_detections == 0:
            logger.warning("[DEBUG] REJECTION: Model executed successfully but found 0 boxes above conf=0.10 threshold.")
            return self._no_detection()

        # Log details of EVERY detection
        for i in range(total_detections):
            c_id = int(boxes.cls[i].item())
            c_name = result.names.get(c_id, f"unknown_{c_id}")
            c_conf = float(boxes.conf[i].item())
            b_xyxy = boxes.xyxy[i].cpu().numpy().tolist()
            poly_count = len(masks.xy[i]) if (masks is not None and len(masks.xy) > i) else 0
            
            logger.info(
                "[DEBUG] Detection [%d]: class='%s' (id=%d) | conf=%.4f | bbox=%s | polygon_points=%d",
                i, c_name, c_id, c_conf, b_xyxy, poly_count
            )

        # Take the highest-confidence detection
        confidences = boxes.conf.cpu().numpy()
        best_idx = int(np.argmax(confidences))
        best_conf = float(confidences[best_idx])

        # Bounding box in pixel coordinates (xyxy format)
        bbox = boxes.xyxy[best_idx].cpu().numpy()
        bbox_x1, bbox_y1, bbox_x2, bbox_y2 = float(bbox[0]), float(bbox[1]), float(bbox[2]), float(bbox[3])
        bbox_width = bbox_x2 - bbox_x1
        bbox_height = bbox_y2 - bbox_y1

        # Class name
        class_id = int(boxes.cls[best_idx].item())
        class_name = result.names.get(class_id, "pothole")

        # Segmentation mask
        seg_polygon = None
        pixel_area = None

        if masks is not None and len(masks.xy) > best_idx:
            poly = masks.xy[best_idx]  # numpy array of shape (N, 2), pixel coords
            if len(poly) > 0:
                seg_polygon = poly.tolist()
                pixel_area = float(self._polygon_area(poly))
                logger.info("[DEBUG] SELECTED best detection (idx=%d). Extracted polygon area: %.2f pixels.", best_idx, pixel_area)
            else:
                logger.warning("[DEBUG] SELECTED best detection (idx=%d) BUT polygon mask was EMPTY (0 points).", best_idx)
        else:
            logger.warning("[DEBUG] SELECTED best detection (idx=%d) BUT no segmentation masks exist in the result object.", best_idx)

        # Generate annotated image
        annotated_filename = None
        try:
            annotated_array = result.plot(conf=True, labels=True, boxes=True, masks=True)
            annotated_img = Image.fromarray(annotated_array[..., ::-1])  # BGR to RGB
            os.makedirs("/shared_tmp", exist_ok=True)
            annotated_filename = f"annotated_{uuid.uuid4().hex}.jpg"
            annotated_img.save(os.path.join("/shared_tmp", annotated_filename), format="JPEG", quality=85)
        except Exception as e:
            logger.error("Failed to generate/save annotated image: %s", e)

        logger.info(
            "[DEBUG] Final AI Service Output -> class=%s | conf=%.4f | bbox=[%.0f,%.0f,%.0f,%.0f] | area=%s",
            class_name, best_conf, bbox_x1, bbox_y1, bbox_x2, bbox_y2, pixel_area
        )
        logger.info("--- [DEBUG] YOLO PREDICTION END ---")

        return {
            "pothole_detected": True,
            "confidence": best_conf,
            "class_name": class_name,
            "bbox_x1": bbox_x1,
            "bbox_y1": bbox_y1,
            "bbox_x2": bbox_x2,
            "bbox_y2": bbox_y2,
            "bbox_width": bbox_width,
            "bbox_height": bbox_height,
            "segmentation_mask": seg_polygon,
            "pixel_area": pixel_area,
            "annotated_image_filename": annotated_filename,
        }

    @staticmethod
    def _no_detection() -> dict:
        return {
            "pothole_detected": False,
            "confidence": 0.0,
            "class_name": "none",
            "bbox_x1": None,
            "bbox_y1": None,
            "bbox_x2": None,
            "bbox_y2": None,
            "bbox_width": None,
            "bbox_height": None,
            "segmentation_mask": None,
            "pixel_area": None,
            "annotated_image_filename": None,
        }

    @staticmethod
    def _polygon_area(polygon: np.ndarray) -> float:
        """
        Shoelace formula for polygon area.
        More accurate than bounding box area for irregular shapes.
        """
        n = len(polygon)
        if n < 3:
            return 0.0
        x = polygon[:, 0]
        y = polygon[:, 1]
        return 0.5 * abs(np.dot(x, np.roll(y, 1)) - np.dot(y, np.roll(x, 1)))
