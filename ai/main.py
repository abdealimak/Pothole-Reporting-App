"""
AI Inference Service — FastAPI server exposing /analyze endpoint.

Two models are loaded at startup and held in memory:
  1. YOLOv11-seg: pothole detection + segmentation mask
  2. DINOv2 (facebook/dinov2-base via HuggingFace transformers): image embeddings

Model loading happens once during lifespan startup.
Both models are held as module-level singletons.

Design:
- Separate service so models are decoupled from API restart cycles.
- CPU inference by default; GPU used automatically if CUDA is available.
- Model path is configurable via YOLO_MODEL_PATH env var — swap models
  without rebuilding the container (mount a volume with the .pt file).
"""
import logging
import sys
import time
from contextlib import asynccontextmanager
from io import BytesIO

import torch
from fastapi import FastAPI, File, HTTPException, UploadFile, status
from PIL import Image

from detector import PotholeDetector
from embedder import ImageEmbedder
from schemas import AnalysisResponse

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    stream=sys.stdout,
)
logger = logging.getLogger(__name__)

# ── Global model singletons ────────────────────────────────────────────────────
_detector: PotholeDetector | None = None
_embedder: ImageEmbedder | None = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global _detector, _embedder
    logger.info("Loading AI models...")

    _detector = PotholeDetector()
    logger.info("YOLOv11-seg loaded: %s", _detector.model_path)

    _embedder = ImageEmbedder()
    logger.info("DINOv2 loaded on device: %s", _embedder.device)

    logger.info("AI service ready.")
    yield
    logger.info("AI service shutting down.")


app = FastAPI(
    title="PitStop Go AI Service",
    description="Internal AI inference: pothole detection + image embedding",
    version="1.0.0",
    lifespan=lifespan,
)


@app.get("/health")
async def health():
    return {"status": "ok", "service": "pitstopgo-ai"}


@app.post("/analyze", response_model=AnalysisResponse)
async def analyze(image: UploadFile = File(...)):
    """
    Accepts a raw image file.
    Returns detection results + DINOv2 embedding.

    Called by the backend service — not directly by the mobile app.
    """
    if _detector is None or _embedder is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI models not loaded yet.",
        )

    # Read image
    image_bytes = await image.read()
    try:
        pil_image = Image.open(BytesIO(image_bytes)).convert("RGB")
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Could not decode image: {exc}",
        )

    # ── Detection ──────────────────────────────────────────────────────────────
    t0 = time.perf_counter()
    detection = _detector.detect(pil_image)
    t1 = time.perf_counter()
    inference_time_ms = (t1 - t0) * 1000.0

    # ── Embedding (always generated regardless of detection result) ───────────
    # The backend uses embeddings even for rejected images (future: model improvement)
    embedding = _embedder.embed(pil_image)

    return AnalysisResponse(
        pothole_detected=detection["pothole_detected"],
        confidence=detection["confidence"],
        class_name=detection["class_name"],
        bbox_x1=detection.get("bbox_x1"),
        bbox_y1=detection.get("bbox_y1"),
        bbox_x2=detection.get("bbox_x2"),
        bbox_y2=detection.get("bbox_y2"),
        bbox_width=detection.get("bbox_width"),
        bbox_height=detection.get("bbox_height"),
        segmentation_mask=detection.get("segmentation_mask"),
        pixel_area=detection.get("pixel_area"),
        embedding=embedding,
        model_version=f"yolov11-seg ({_detector.model_path})",
        inference_time_ms=inference_time_ms,
        annotated_image_filename=detection.get("annotated_image_filename"),
    )
