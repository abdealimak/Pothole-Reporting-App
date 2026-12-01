"""
Report repository — all database queries for pothole_reports.

Design decisions:
- Repository pattern: no business logic here, only SQL.
- All queries use async SQLAlchemy to stay non-blocking.
- Geospatial queries use geoalchemy2's WKTElement for PostGIS compatibility.
- Vector similarity uses pgvector's cosine_distance operator via text().
"""
import logging
import uuid
from typing import Optional

from geoalchemy2.elements import WKTElement
from sqlalchemy import func, select, text, update, case
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.report import PotholeReport, RejectedSubmission, PotholeReportHistory

logger = logging.getLogger(__name__)


async def find_nearby_duplicate(
    session: AsyncSession,
    lat: float,
    lon: float,
    embedding: list[float],
    radius_meters: float,
    similarity_threshold: float,
) -> tuple[Optional[PotholeReport], Optional[float]]:
    """
    Find an existing report that is both:
      1. Within `radius_meters` of the given GPS coordinates (PostGIS ST_DWithin)
      2. Has an embedding cosine similarity >= similarity_threshold (pgvector)

    Returns the closest matching report, or None if no duplicate exists.

    Why both conditions?
    - GPS alone would merge reports of two different potholes on the same block.
    - Embedding alone would merge similar-looking potholes far apart.
    - The AND combination is precise.
    """
    point_wkt = WKTElement(f"POINT({lon} {lat})", srid=4326)
    embedding_str = f"[{','.join(str(x) for x in embedding)}]"

    # Find reports within radius that have an embedding
    # We include resolved reports to intelligently handle reopened potholes
    stmt = (
        select(
            PotholeReport,
            func.ST_Distance(
                PotholeReport.location,
                func.ST_GeographyFromText(f"POINT({lon} {lat})")
            ).label("gps_distance_meters")
        )
        .where(
            func.ST_DWithin(
                PotholeReport.location,
                func.ST_GeographyFromText(f"POINT({lon} {lat})"),
                radius_meters,
            )
        )
        .where(PotholeReport.embedding.isnot(None))
        # Order by vector cosine distance (closest embedding first)
        .order_by(
            text(f"embedding <=> '{embedding_str}'::vector")
        )
        .limit(1)
    )

    result = await session.execute(stmt)
    row = result.first()

    if row is None:
        return None, None
        
    candidate = row.PotholeReport
    gps_distance = row.gps_distance_meters

    # Time-based filtering: If resolved more than 6 months ago, treat as a new pothole
    from datetime import datetime, timezone
    if candidate.status == "resolved" and candidate.resolved_at:
        days_since_resolved = (datetime.now(timezone.utc) - candidate.resolved_at).total_seconds() / 86400.0
        if days_since_resolved > 180:
            logger.info("Duplicate found but was resolved %d days ago (>180). Treating as new.", days_since_resolved)
            return None, None

    # Adjust similarity threshold based on GPS distance
    # If it's literally on top of the old report (0-1m), be more forgiving with the embedding (e.g. 0.85).
    # If it's 5m away, require the strict 0.92 threshold.
    dynamic_threshold = similarity_threshold
    if gps_distance < 1.0:
        dynamic_threshold = min(0.85, similarity_threshold)
    elif gps_distance < 3.0:
        dynamic_threshold = min(0.88, similarity_threshold)

    # Check if cosine similarity meets dynamic threshold
    max_distance = 1.0 - dynamic_threshold
    dist_result = await session.execute(
        text(
            f"SELECT embedding <=> '{embedding_str}'::vector "
            f"FROM pothole_reports WHERE id = :id"
        ),
        {"id": str(candidate.id)},
    )
    distance = dist_result.scalar_one_or_none()

    if distance is not None and distance <= max_distance:
        logger.info(
            "Duplicate found: report %s at distance=%.4f (threshold=%.4f, gps_dist=%.1fm)",
            candidate.id, distance, max_distance, gps_distance
        )
        return candidate, distance

    return None, distance


async def add_duplicate_and_update_severity(
    session: AsyncSession,
    report_id: uuid.UUID,
    new_severity_score: float,
    new_severity_label: str,
    new_severity_components: dict,
) -> None:
    """Increment duplicate count, update severity, and reopen if it was resolved."""
    stmt = (
        update(PotholeReport)
        .where(PotholeReport.id == report_id)
        .values(
            duplicate_report_count=PotholeReport.duplicate_report_count + 1,
            severity_score=new_severity_score,
            severity_label=new_severity_label,
            severity_components=new_severity_components,
            # If it was resolved, mark it pending again since it broke again
            status=case(
                (PotholeReport.status == "resolved", "pending"),
                else_=PotholeReport.status
            ),
            resolved_at=case(
                (PotholeReport.status == "resolved", None),
                else_=PotholeReport.resolved_at
            )
        )
    )
    await session.execute(stmt)
    await session.commit()


async def save_report(session: AsyncSession, report: PotholeReport) -> PotholeReport:
    session.add(report)
    await session.commit()
    await session.refresh(report)
    return report

async def save_duplicate_history(session: AsyncSession, history: PotholeReportHistory) -> None:
    session.add(history)
    await session.commit()


async def save_rejection(session: AsyncSession, rejection: RejectedSubmission) -> None:
    session.add(rejection)
    await session.commit()


async def get_report_by_id(
    session: AsyncSession, report_id: uuid.UUID
) -> Optional[PotholeReport]:
    result = await session.execute(
        select(PotholeReport).where(PotholeReport.id == report_id)
    )
    return result.scalar_one_or_none()


async def get_nearby_reports(
    session: AsyncSession,
    lat: float,
    lon: float,
    radius_meters: float = 500.0,
    limit: int = 50,
) -> list[PotholeReport]:
    """Return up to `limit` non-duplicate reports within radius."""
    stmt = (
        select(PotholeReport)
        .where(
            func.ST_DWithin(
                PotholeReport.location,
                func.ST_GeographyFromText(f"POINT({lon} {lat})"),
                radius_meters,
            )
        )
        .where(PotholeReport.is_duplicate.is_(False))
        .order_by(PotholeReport.severity_score.desc())
        .limit(limit)
    )
    result = await session.execute(stmt)
    return result.scalars().all()


async def get_dashboard_stats(session: AsyncSession) -> dict:
    """Aggregate stats for admin dashboard."""
    from sqlalchemy import case, distinct

    status_counts = await session.execute(
        select(
            PotholeReport.status,
            func.count(PotholeReport.id).label("count"),
        ).group_by(PotholeReport.status)
    )
    severity_counts = await session.execute(
        select(
            PotholeReport.severity_label,
            func.count(PotholeReport.id).label("count"),
        )
        .where(PotholeReport.is_duplicate.is_(False))
        .group_by(PotholeReport.severity_label)
    )
    rejection_count = await session.execute(
        select(func.count(RejectedSubmission.id))
    )

    status_map = {row.status: row.count for row in status_counts}
    severity_map = {row.severity_label: row.count for row in severity_counts}

    return {
        "total_reports": sum(status_map.values()),
        "pending": status_map.get("pending", 0),
        "verified": status_map.get("verified", 0),
        "in_progress": status_map.get("in_progress", 0),
        "resolved": status_map.get("resolved", 0),
        "rejected_submissions": rejection_count.scalar() or 0,
        "by_severity": severity_map,
    }
