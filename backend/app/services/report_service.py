"""
Report service — orchestrates the full AI pipeline for a new pothole submission.

This is the core business logic layer. It:
1. Validates the image size.
2. Calls the AI service for detection + embedding.
3. Rejects low-confidence or non-pothole images.
4. Uploads the image and annotated image to storage concurrently.
5. Reverse-geocodes the GPS coordinates.
6. Checks for duplicates.
7. Calculates severity.
8. Persists the report.

Design: All external calls use async I/O. No blocking operations.
"""
import asyncio
import logging
import os
import time
import uuid
from datetime import datetime, timezone
from io import BytesIO
from PIL import Image, ExifTags

from fastapi import HTTPException, status
import httpx
from geoalchemy2.elements import WKTElement
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.settings import get_settings
from app.models.report import PotholeReport, PotholeReportHistory, RejectedSubmission
from app.repositories import report_repository
from app.schemas.report import ReportResponse, SeverityInfo
from app.services import geocoding_service, severity_service, storage_service, road_intelligence_service
from app.services.anti_cheat_service import AntiCheatService
from app.services.reward_engine import RewardEngine
from app.models.user_stats import UserStats

logger = logging.getLogger(__name__)
settings = get_settings()

class RejectedError(Exception):
    """Raised when the AI pipeline rejects a submission."""
    def __init__(self, reason: str, message: str, confidence: float | None = None, inference_time_ms: float | None = None, model_version: str | None = None):
        self.reason = reason
        self.message = message
        self.confidence = confidence
        self.inference_time_ms = inference_time_ms
        self.model_version = model_version
        super().__init__(reason)


def _extract_exif(image_bytes: bytes) -> dict:
    """Safely extracts basic EXIF telemetry (aperture, exposure, orientation)."""
    exif_data = {}
    try:
        with Image.open(BytesIO(image_bytes)) as img:
            raw_exif = img.getexif()
            if not raw_exif:
                return exif_data
                
            for tag_id, value in raw_exif.items():
                tag = ExifTags.TAGS.get(tag_id, tag_id)
                if tag in ["ExposureTime", "FNumber", "ISOSpeedRatings", "Orientation", "Make", "Model", "Software"]:
                    # Convert tuples/bytes to strings for JSON serialization
                    exif_data[tag] = str(value) if isinstance(value, (bytes, tuple)) else value
    except Exception as exc:
        logger.warning("Failed to extract EXIF data: %s", exc)
        
    return exif_data


async def process_upload(
    session: AsyncSession,
    image_bytes: bytes,
    filename: str,
    firebase_uid: str,
    latitude: float,
    longitude: float,
    altitude: float | None,
    captured_at: datetime,
    device_platform: str | None,
    device_model: str | None,
    is_mocked_gps: bool = False,
) -> ReportResponse:
    t_start = time.perf_counter()
    timings = {}

    # Ensure UserStats exists
    user_stats = await session.get(UserStats, firebase_uid)
    if not user_stats:
        user_stats = UserStats(firebase_uid=firebase_uid)
        session.add(user_stats)
        await session.commit()
        await session.refresh(user_stats)

    # ── STEP 1: Validate image size & extract EXIF ────────────────────────────
    if len(image_bytes) > settings.max_upload_size_bytes:
        raise RejectedError(
            reason="image_too_large",
            message="Image exceeds maximum allowed size of 15 MB.",
        )
        
    t_exif_0 = time.perf_counter()
    image_metadata = _extract_exif(image_bytes)
    timings["exif_ms"] = (time.perf_counter() - t_exif_0) * 1000.0

    # ── STEP 2: Call AI service ───────────────────────────────────────────────
    t_ai_0 = time.perf_counter()
    ai_result = await _call_ai_service(image_bytes)
    timings["ai_ms"] = (time.perf_counter() - t_ai_0) * 1000.0

    confidence = ai_result.get("confidence", 0.0)
    detected = ai_result.get("pothole_detected", False)
    annotated_filename = ai_result.get("annotated_image_filename")

    if not detected or confidence < settings.confidence_threshold:
        # Log to rejected_submissions table for audit
        rejection = RejectedSubmission(
            firebase_uid=firebase_uid,
            rejection_reason="confidence_below_threshold" if detected else "no_pothole_detected",
            yolo_confidence=confidence,
        )
        await report_repository.save_rejection(session, rejection)

        raise RejectedError(
            reason="no_pothole_detected" if not detected else "confidence_below_threshold",
            message=(
                "No pothole was detected in this image. "
                "Please try again with a clear view of the road."
                if not detected else
                "This doesn't look like a clear pothole. "
                "Please retake the photo from a better angle with good lighting."
            ),
            confidence=confidence,
            inference_time_ms=ai_result.get("inference_time_ms", 0.0),
            model_version=ai_result.get("model_version", "unknown"),
        )
        
    # ── STEP 2.5: Anti-Cheat & Image Hashing ──────────────────────────────────
    t_ac_0 = time.perf_counter()
    image_hash = AntiCheatService.hash_image(image_bytes)
    await AntiCheatService.check_image_hash(session, image_hash)
    
    fraud_score = await AntiCheatService.process_telemetry(
        session=session,
        firebase_uid=firebase_uid,
        current_lat=latitude,
        current_lon=longitude,
        is_mocked=is_mocked_gps,
        image_hash=image_hash
    )
    timings["anti_cheat_ms"] = (time.perf_counter() - t_ac_0) * 1000.0

    # ── STEP 3: Upload images to Supabase ─────────────────────────────────────
    t_supa_0 = time.perf_counter()
    tasks = [
        storage_service.upload_image(
            image_bytes=image_bytes,
            original_filename=filename,
            firebase_uid=firebase_uid,
        )
    ]
    
    # Also upload the annotated image if it was generated to the shared volume
    annotated_file_path = None
    if annotated_filename:
        annotated_file_path = os.path.join("/shared_tmp", annotated_filename)
        if os.path.exists(annotated_file_path):
            tasks.append(
                storage_service.upload_file(
                    file_path=annotated_file_path,
                    firebase_uid=firebase_uid,
                )
            )
        else:
            logger.warning("Annotated image %s not found in /shared_tmp", annotated_filename)

    upload_results = await asyncio.gather(*tasks, return_exceptions=True)
    
    # Process original image upload
    if isinstance(upload_results[0], Exception):
        raise RuntimeError("Failed to upload original image to storage.") from upload_results[0]
    
    image_path, image_url = upload_results[0]
    
    # Process annotated image upload
    annotated_image_path = None
    annotated_image_url = None
    if len(upload_results) > 1 and not isinstance(upload_results[1], Exception):
        annotated_image_path, annotated_image_url = upload_results[1]
        
    # Cleanup shared volume
    if annotated_file_path and os.path.exists(annotated_file_path):
        try:
            os.remove(annotated_file_path)
        except OSError:
            logger.warning("Failed to delete %s", annotated_file_path)

    timings["storage_ms"] = (time.perf_counter() - t_supa_0) * 1000.0

    # ── STEP 4: Reverse geocode + road info (run concurrently) ────────────────
    t_geo_0 = time.perf_counter()
    geocode_result, road_result = await asyncio.gather(
        geocoding_service.reverse_geocode(latitude, longitude),
        road_intelligence_service.get_road_intelligence(session, latitude, longitude),
        return_exceptions=True
    )
    
    # Graceful degradation for external APIs
    if isinstance(geocode_result, Exception):
        logger.warning("Reverse geocoding failed: %s", geocode_result)
        geocode_result = {"address": None, "city": None, "district": None, "state": None, "country": None}
        
    if isinstance(road_result, Exception):
        logger.warning("Road intelligence failed: %s", road_result)
        road_result = road_intelligence_service._fallback_intelligence()
        
    timings["geocoding_ms"] = (time.perf_counter() - t_geo_0) * 1000.0

    # ── STEP 5: Duplicate detection ───────────────────────────────────────────
    t_dup_0 = time.perf_counter()
    embedding: list[float] | None = ai_result.get("embedding")
    existing_report = None
    clone_distance = None
    if embedding:
        existing_report, clone_distance = await report_repository.find_nearby_duplicate(
            session=session,
            lat=latitude,
            lon=longitude,
            embedding=embedding,
            radius_meters=settings.duplicate_radius_meters,
            similarity_threshold=settings.duplicate_embedding_similarity,
        )
    timings["duplicate_check_ms"] = (time.perf_counter() - t_dup_0) * 1000.0

    t_db_0 = time.perf_counter()
    
    # ── Check for DINO Clone Cheat (exact same image, sim > 0.99)
    if existing_report and clone_distance is not None and (1.0 - clone_distance) > 0.99:
        await AntiCheatService.penalize_trust_for_dino_clone(session, firebase_uid)
        raise RejectedError(
            reason="duplicate_image",
            message="This exact image has already been submitted.",
            confidence=confidence,
        )
        
    is_discovery = True
    
    if existing_report is not None:
        is_discovery = False
        # If same user < 7 days ago
        age_days = (datetime.now(timezone.utc) - existing_report.created_at).total_seconds() / 86400.0
        if existing_report.firebase_uid == firebase_uid and age_days < 7.0:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="You have already reported this pothole recently."
            )

        new_duplicate_count = existing_report.duplicate_report_count + 1
        is_resolved = existing_report.status == "resolved"
        
        # Recalculate severity dynamically for the cluster root
        new_sev_score, new_sev_label, new_sev_components, new_sev_reason = severity_service.calculate(
            pixel_area=existing_report.pixel_area,
            road_importance=existing_report.road_importance_weight, # Note: Uses the original importance score
            duplicate_count=new_duplicate_count,
            yolo_confidence=existing_report.yolo_confidence,
            report_age_days=age_days,
            is_resolved=is_resolved,
        )

        # Update root
        await report_repository.add_duplicate_and_update_severity(
            session, 
            existing_report.id,
            new_severity_score=new_sev_score,
            new_severity_label=new_sev_label,
            new_severity_components=new_sev_components,
        )
        
        # Save history
        history = PotholeReportHistory(
            parent_report_id=existing_report.id,
            firebase_uid=firebase_uid,
            image_url=image_url,
            annotated_image_url=annotated_image_url,
            image_hash=image_hash,
            captured_at=captured_at,
        )
        await report_repository.save_duplicate_history(session, history)
        
        user_stats.daily_reports_count += 1
        user_stats.last_report_at = datetime.now(timezone.utc)
        user_stats.last_report_location = WKTElement(f"POINT({longitude} {latitude})", srid=4326)
        
        # Reward Engine (Verification)
        reward = await RewardEngine.process_rewards(session, existing_report, user_stats)
        await session.commit()
        
        timings["db_ms"] = (time.perf_counter() - t_db_0) * 1000.0
        total_ms = (time.perf_counter() - t_start) * 1000.0
        
        logger.info("[METRICS] req_type=duplicate_report status=success duplicate=True total_ms=%.1f %s", total_ms, " ".join(f"{k}={v:.1f}" for k, v in timings.items()))

        return ReportResponse(
            report_id=existing_report.id,
            status=existing_report.status,
            confidence=existing_report.yolo_confidence,
            severity=SeverityInfo(
                score=new_sev_score,
                label=new_sev_label,
                components=new_sev_components,
                reason="Merged into existing duplicate. " + new_sev_reason,
            ),
            road_name=existing_report.road_name,
            road_class=existing_report.road_class,
            city=existing_report.city,
            duplicate_status=True,
            merged_into_report_id=existing_report.id,
            original_image_url=existing_report.image_url,
            annotated_image_url=existing_report.annotated_image_url,
            latitude=existing_report.latitude,
            longitude=existing_report.longitude,
            created_at=existing_report.created_at,
            processing_time_ms=total_ms,
            inference_time_ms=ai_result.get("inference_time_ms", 0.0),
            model_version=existing_report.model_version,
            segmentation_area=existing_report.pixel_area,
            bounding_box={
                "x1": existing_report.bbox_x1,
                "y1": existing_report.bbox_y1,
                "x2": existing_report.bbox_x2,
                "y2": existing_report.bbox_y2,
                "width": existing_report.bbox_width,
                "height": existing_report.bbox_height,
            } if existing_report.bbox_x1 is not None else None,
            polygon_point_count=len(existing_report.segmentation_mask) if existing_report.segmentation_mask else None,
        )

    # ── STEP 6: Calculate severity ────────────────────────────────────────────
    pixel_area = ai_result.get("pixel_area")
    
    # We pass the scaled 0-1 score to the severity service
    road_importance = road_result["road_importance_score"] / 100.0

    severity_score, severity_label, sev_components, sev_reason = severity_service.calculate(
        pixel_area=pixel_area,
        road_importance=road_importance,
        duplicate_count=1,
        yolo_confidence=confidence,
        report_age_days=0.0,
        is_resolved=False,
    )
    size_category = severity_service.categorize_size(pixel_area)

    # ── STEP 7: Build and persist report ──────────────────────────────────────
    point_wkt = WKTElement(f"POINT({longitude} {latitude})", srid=4326)

    report = PotholeReport(
        firebase_uid=firebase_uid,
        image_path=image_path,
        image_url=image_url,
        annotated_image_path=annotated_image_path,
        annotated_image_url=annotated_image_url,
        location=point_wkt,
        latitude=latitude,
        longitude=longitude,
        altitude=altitude,
        captured_at=captured_at,
        device_platform=device_platform,
        device_model=device_model,
        image_metadata=image_metadata,
        yolo_confidence=confidence,
        yolo_class_name=ai_result.get("class_name", "pothole"),
        bbox_x1=ai_result.get("bbox_x1"),
        bbox_y1=ai_result.get("bbox_y1"),
        bbox_x2=ai_result.get("bbox_x2"),
        bbox_y2=ai_result.get("bbox_y2"),
        bbox_width=ai_result.get("bbox_width"),
        bbox_height=ai_result.get("bbox_height"),
        segmentation_mask=ai_result.get("segmentation_mask"),
        pixel_area=pixel_area,
        estimated_size_category=size_category,
        embedding=embedding,
        duplicate_cluster_id=uuid.uuid4(),
        is_duplicate=False,
        is_discovery=True,
        image_hash=image_hash,
        duplicate_report_count=1,
        road_class=road_result["road_class"],
        road_name=road_result["road_name"],
        road_importance_weight=road_importance,
        address=geocode_result["address"],
        city=geocode_result["city"],
        district=geocode_result["district"],
        state=geocode_result["state"],
        country=geocode_result["country"],
        severity_score=severity_score,
        severity_label=severity_label,
        severity_components=sev_components,
        status="pending",
        model_version=ai_result.get("model_version"),
        inference_time_ms=ai_result.get("inference_time_ms"),
    )

    saved = await report_repository.save_report(session, report)
    
    user_stats.daily_reports_count += 1
    user_stats.last_report_at = datetime.now(timezone.utc)
    user_stats.last_report_location = point_wkt
    
    # Reward Engine (Discovery)
    reward = await RewardEngine.process_rewards(session, saved, user_stats)
    await session.commit()
    
    timings["db_ms"] = (time.perf_counter() - t_db_0) * 1000.0
    total_ms = (time.perf_counter() - t_start) * 1000.0
    
    logger.info("[METRICS] req_type=new_report status=success duplicate=False total_ms=%.1f %s", total_ms, " ".join(f"{k}={v:.1f}" for k, v in timings.items()))

    return ReportResponse(
        report_id=saved.id,
        status="pending",
        confidence=confidence,
        severity=SeverityInfo(
            score=severity_score, 
            label=severity_label,
            components=sev_components,
            reason=sev_reason,
        ),
        road_name=road_result["road_name"],
        road_class=road_result["road_class"],
        city=geocode_result["city"],
        duplicate_status=False,
        original_image_url=image_url,
        annotated_image_url=annotated_image_url,
        latitude=latitude,
        longitude=longitude,
        created_at=saved.created_at,
        processing_time_ms=total_ms,
        inference_time_ms=ai_result.get("inference_time_ms", 0.0),
        model_version=ai_result.get("model_version"),
        segmentation_area=pixel_area,
        bounding_box={
            "x1": ai_result.get("bbox_x1"),
            "y1": ai_result.get("bbox_y1"),
            "x2": ai_result.get("bbox_x2"),
            "y2": ai_result.get("bbox_y2"),
            "width": ai_result.get("bbox_width"),
            "height": ai_result.get("bbox_height"),
        } if ai_result.get("bbox_x1") is not None else None,
        polygon_point_count=len(ai_result.get("segmentation_mask")) if ai_result.get("segmentation_mask") else None,
    )


async def _call_ai_service(image_bytes: bytes) -> dict:
    url = f"{settings.ai_service_url}/analyze"
    try:
        async with httpx.AsyncClient(timeout=settings.ai_service_timeout) as client:
            resp = await client.post(
                url,
                files={"image": ("image.jpg", image_bytes, "image/jpeg")},
            )
            resp.raise_for_status()
            return resp.json()
    except httpx.TimeoutException as exc:
        logger.error("AI service timed out: %s", exc)
        raise RuntimeError("AI inference service timed out. Please try again.") from exc
    except httpx.HTTPStatusError as exc:
        logger.error("AI service returned error %s: %s", exc.response.status_code, exc.response.text)
        raise RuntimeError(f"AI service error: {exc.response.status_code}") from exc
    except Exception as exc:
        logger.error("AI service unreachable: %s", exc)
        raise RuntimeError("AI inference service is currently unavailable.") from exc
