"""
Pydantic schemas for request/response validation and serialization.
These are the public API contracts — never expose ORM models directly.
"""
from datetime import datetime
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, Field, field_validator


# ── Inbound ───────────────────────────────────────────────────────────────────

class UploadReportRequest(BaseModel):
    """
    Metadata sent alongside the image file in a multipart/form-data request.
    The image itself is received as a FastAPI UploadFile.
    """
    latitude: float = Field(..., ge=-90, le=90)
    longitude: float = Field(..., ge=-180, le=180)
    altitude: Optional[float] = None
    captured_at: datetime          # ISO 8601, required
    device_platform: Optional[str] = Field(None, pattern="^(ios|android|web)$")
    device_model: Optional[str] = None


# ── Outbound ──────────────────────────────────────────────────────────────────

class SeverityInfo(BaseModel):
    score: float = Field(..., description="0.0 to 100.0")
    label: str = Field(..., description="low | medium | high | critical")
    components: dict[str, float]
    reason: str


class ReportResponse(BaseModel):
    report_id: UUID
    status: str
    confidence: float
    severity: SeverityInfo
    road_name: Optional[str]
    road_class: Optional[str]
    city: Optional[str]
    duplicate_status: bool
    original_image_url: str
    annotated_image_url: Optional[str]
    processing_time_ms: float
    inference_time_ms: float
    model_version: Optional[str]
    segmentation_area: Optional[float] = None
    bounding_box: Optional[dict[str, float]] = None
    polygon_point_count: Optional[int] = None
    
    # Keeping old names for backwards compatibility if needed, but prioritizing the new ones
    latitude: float
    longitude: float
    created_at: datetime
    merged_into_report_id: Optional[UUID] = None

    model_config = {"from_attributes": True}


class RejectionResponse(BaseModel):
    rejection_reason: str
    message: str                    # Human-readable message for the mobile UI
    yolo_confidence: Optional[float] = None
    inference_time_ms: Optional[float] = None
    model_version: Optional[str] = None


class NearbyReportItem(BaseModel):
    report_id: UUID
    latitude: float
    longitude: float
    severity_label: str
    severity_score: float
    road_name: Optional[str]
    status: str
    created_at: datetime

    model_config = {"from_attributes": True}


class DashboardStats(BaseModel):
    total_reports: int
    pending: int
    verified: int
    in_progress: int
    resolved: int
    rejected_submissions: int
    by_severity: dict[str, int]
