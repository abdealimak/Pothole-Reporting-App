import uuid
from sqlalchemy import Column, String, Integer, DateTime, Boolean
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.config.database import Base

class RewardHistory(Base):
    __tablename__ = "reward_history"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    firebase_uid = Column(String, index=True, nullable=False)
    report_id = Column(UUID(as_uuid=True), nullable=False)
    is_discovery = Column(Boolean, nullable=False, default=False)
    chest_tier = Column(String, nullable=True) # e.g. "common", "rare", "epic", "legendary", or None if XP only
    city_points_awarded = Column(Integer, nullable=False, default=0)
    loot_value = Column(Integer, nullable=False, default=0) # raw calculation value
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
