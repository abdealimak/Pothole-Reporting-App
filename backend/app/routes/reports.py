"""
Report routes — thin HTTP layer only.

Responsibilities of this layer:
- Parse and validate HTTP request (FastAPI + Pydantic handle this)
- Call the service layer
- Map exceptions to HTTP status codes
- Return responses

No business logic. No database queries. No AI calls.
"""
import json
import logging
from datetime import datetime
from typing import Annotated, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.database import get_session
from app.config.settings import get_settings
from app.config.security import limiter
from app.middlewares.auth import get_current_user
from app.repositories import report_repository
from app.schemas.report import (
    DashboardStats,
    NearbyReportItem,
    RejectionResponse,
    ReportResponse,
    SeverityInfo,
)
from app.services import report_service
from app.services.report_service import RejectedError

logger = logging.getLogger(__name__)
settings = get_settings()
router = APIRouter(prefix="/reports", tags=["Reports"])


@router.post(
    "/upload",
    response_model=ReportResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Upload a pothole photo for AI analysis",
    responses={
        422: {"model": RejectionResponse, "description": "Submission rejected by AI pipeline"},
        429: {"description": "Rate limit exceeded"},
    },
)
@limiter.limit("5/minute")
async def upload_report(
    request: Request,
    # Image file from multipart form
    image: Annotated[UploadFile, File(description="Pothole image (JPEG/PNG, max 15 MB)")],
    # Metadata fields as form fields (JSON body + file upload = multipart)
    latitude: Annotated[float, Form()],
    longitude: Annotated[float, Form()],
    captured_at: Annotated[str, Form(description="ISO 8601 timestamp")],
    altitude: Annotated[Optional[float], Form()] = None,
    device_platform: Annotated[Optional[str], Form()] = None,
    device_model: Annotated[Optional[str], Form()] = None,
    is_mocked_gps: Annotated[bool, Form()] = False,
    # Dependencies
    session: AsyncSession = Depends(get_session),
    current_user: dict = Depends(get_current_user),
):
    """
    Full AI pipeline endpoint:
    1. Validate image
    2. Run YOLOv11-seg detection
    3. Reject if no pothole or low confidence
    4. Upload to Supabase Storage
    5. Reverse geocode GPS
    6. Check for duplicates (DINOv2 + PostGIS)
    7. Calculate severity score
    8. Save to PostgreSQL
    9. Return result

    Authentication: Firebase ID token required.
    """
    try:
        parsed_at = datetime.fromisoformat(captured_at)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="captured_at must be a valid ISO 8601 datetime string.",
        )

    image_bytes = await image.read()

    try:
        result = await report_service.process_upload(
            session=session,
            image_bytes=image_bytes,
            filename=image.filename or "upload.jpg",
            firebase_uid=current_user["uid"],
            latitude=latitude,
            longitude=longitude,
            altitude=altitude,
            captured_at=parsed_at,
            device_platform=device_platform,
            device_model=device_model,
            is_mocked_gps=is_mocked_gps,
        )
    except RejectedError as exc:
        # Return 422 with rejection details — mobile app shows user-friendly message
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "rejection_reason": exc.reason,
                "message": exc.message,
                "yolo_confidence": exc.confidence,
                "inference_time_ms": exc.inference_time_ms,
                "model_version": exc.model_version,
            },
        )
    except RuntimeError as exc:
        # AI service unavailable, storage failure, etc.
        logger.error("Pipeline error: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        )

    return result


@router.get(
    "/nearby",
    response_model=list[NearbyReportItem],
    summary="Get potholes near a GPS location",
)
async def get_nearby(
    latitude: float = Query(..., ge=-90, le=90),
    longitude: float = Query(..., ge=-180, le=180),
    radius_meters: float = Query(500.0, ge=10, le=5000),
    limit: int = Query(50, ge=1, le=200),
    session: AsyncSession = Depends(get_session),
):
    """
    Returns non-duplicate reports within `radius_meters` of the given coordinates,
    sorted by severity (highest first). No authentication required — public endpoint.
    """
    reports = await report_repository.get_nearby_reports(
        session=session,
        lat=latitude,
        lon=longitude,
        radius_meters=radius_meters,
        limit=limit,
    )
    return [
        NearbyReportItem(
            report_id=r.id,
            latitude=r.latitude,
            longitude=r.longitude,
            severity_label=r.severity_label,
            severity_score=r.severity_score,
            road_name=r.road_name,
            status=r.status,
            created_at=r.created_at,
        )
        for r in reports
    ]


@router.get(
    "/{report_id}",
    response_model=ReportResponse,
    summary="Get a single report by ID",
)
async def get_report(
    report_id: str,
    session: AsyncSession = Depends(get_session),
    current_user: dict = Depends(get_current_user),
):
    import uuid as _uuid
    try:
        rid = _uuid.UUID(report_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid report ID format.")

    report = await report_repository.get_report_by_id(session, rid)
    if report is None:
        raise HTTPException(status_code=404, detail="Report not found.")

    return ReportResponse(
        report_id=report.id,
        severity=SeverityInfo(
            score=report.severity_score, label=report.severity_label
        ),
        road_name=report.road_name,
        road_class=report.road_class,
        city=report.city,
        is_duplicate=report.is_duplicate,
        image_url=report.image_url,
        latitude=report.latitude,
        longitude=report.longitude,
        status=report.status,
        created_at=report.created_at,
    )


@router.get(
    "/dashboard/stats",
    response_model=DashboardStats,
    summary="Aggregate stats for admin dashboard",
)
async def dashboard_stats(
    session: AsyncSession = Depends(get_session),
    current_user: dict = Depends(get_current_user),
):
    stats = await report_repository.get_dashboard_stats(session)
    return DashboardStats(**stats)
