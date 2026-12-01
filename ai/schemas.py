from typing import Optional

from pydantic import BaseModel


class AnalysisResponse(BaseModel):
    """
    Response from the AI inference service to the backend.
    """
    pothole_detected: bool
    confidence: float
    class_name: str
    
    # Bounding box in pixels
    bbox_x1: Optional[float] = None
    bbox_y1: Optional[float] = None
    bbox_x2: Optional[float] = None
    bbox_y2: Optional[float] = None
    bbox_width: Optional[float] = None
    bbox_height: Optional[float] = None
    
    # Segmentation polygon points in pixels
    segmentation_mask: Optional[list[list[float]]] = None
    
    # Area of the segmentation mask
    pixel_area: Optional[float] = None
    
    # 768-dimensional DINOv2 embedding
    embedding: list[float]
    
    # Metadata
    model_version: str = "yolov11-seg-unknown"
    inference_time_ms: float = 0.0
    annotated_image_filename: Optional[str] = None
