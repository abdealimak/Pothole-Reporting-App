import uuid
from sqlalchemy import Column, String, DateTime, JSON, Float
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.config.database import Base

class AntiCheatEvent(Base):
    __tablename__ = "anti_cheat_events"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    firebase_uid = Column(String, index=True, nullable=False)
    event_type = Column(String, nullable=False) # e.g., "spoof", "speed", "duplicate_image"
    fraud_score_impact = Column(Float, nullable=False, default=0.0)
    metadata_json = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
