import hashlib
from typing import Dict, Any, Optional
from datetime import datetime
from geoalchemy2.shape import to_shape
from geopy.distance import geodesic
import logging

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from fastapi import HTTPException

from app.models.user_stats import UserStats
from app.models.anti_cheat import AntiCheatEvent

logger = logging.getLogger(__name__)

class AntiCheatService:
    FRAUD_THRESHOLD = 100.0

    @staticmethod
    def hash_image(image_bytes: bytes) -> str:
        """Returns SHA-256 hash of the image bytes."""
        return hashlib.sha256(image_bytes).hexdigest()

    @staticmethod
    async def process_telemetry(
        session: AsyncSession,
        firebase_uid: str,
        current_lat: float,
        current_lon: float,
        is_mocked: bool = False,
        image_hash: Optional[str] = None
    ) -> float:
        """
        Analyzes the incoming report for fraud signals.
        Returns the calculated fraud score. If the score exceeds FRAUD_THRESHOLD, raises HTTPException.
        """
        fraud_score = 0.0
        events = []

        if is_mocked:
            fraud_score += 80.0
            events.append({"type": "mocked_gps", "impact": 80.0})

        user_stats = await session.get(UserStats, firebase_uid)
        
        if user_stats and user_stats.last_report_at and user_stats.last_report_location:
            # Check speed
            time_diff = (datetime.now(user_stats.last_report_at.tzinfo) - user_stats.last_report_at).total_seconds()
            if time_diff > 0:
                last_pt = to_shape(user_stats.last_report_location)
                distance_m = geodesic((last_pt.y, last_pt.x), (current_lat, current_lon)).meters
                speed_kmh = (distance_m / 1000) / (time_diff / 3600)
                
                if speed_kmh > 800:
                    fraud_score += 100.0 # Teleportation
                    events.append({"type": "teleportation", "impact": 100.0, "speed_kmh": speed_kmh})
                elif speed_kmh > 120:
                    fraud_score += 50.0 # Impossible driving speed for pothole reporting
                    events.append({"type": "high_speed", "impact": 50.0, "speed_kmh": speed_kmh})

        # Save events
        for event in events:
            ac_event = AntiCheatEvent(
                firebase_uid=firebase_uid,
                event_type=event["type"],
                fraud_score_impact=event["impact"],
                metadata_json=event
            )
            session.add(ac_event)

        if fraud_score >= AntiCheatService.FRAUD_THRESHOLD:
            raise HTTPException(status_code=403, detail="Fraudulent activity detected. Report rejected.")

        return fraud_score

    @staticmethod
    async def check_image_hash(session: AsyncSession, image_hash: str) -> None:
        """Raises HTTPException if the exact same image hash was already uploaded."""
        from app.models.report import PotholeReport
        result = await session.execute(
            select(PotholeReport.id).where(PotholeReport.image_hash == image_hash)
        )
        if result.scalars().first():
            raise HTTPException(status_code=409, detail="Exact image duplicate detected.")

    @staticmethod
    async def penalize_trust_for_dino_clone(session: AsyncSession, firebase_uid: str) -> None:
        """Penalize user trust score for uploading a DINOv2 > 0.99 clone."""
        user_stats = await session.get(UserStats, firebase_uid)
        if user_stats:
            user_stats.trust_score = max(0, user_stats.trust_score - 50)
            
            ac_event = AntiCheatEvent(
                firebase_uid=firebase_uid,
                event_type="dino_clone",
                fraud_score_impact=50.0,
                metadata_json={"description": "DINOv2 similarity > 0.99"}
            )
            session.add(ac_event)
