import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean, Column, DateTime, Integer,
    String, Text, JSON, ForeignKey, func,
)
from sqlalchemy.orm import relationship
from sqlalchemy.dialects.postgresql import UUID

from app.config.database import Base


class ShopReward(Base):
    """
    Catalog of all items available in the PitStop Go Shop.
    """
    __tablename__ = "shop_rewards"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    
    # Details
    title = Column(String, nullable=False)
    description = Column(Text, nullable=False)
    category = Column(String, nullable=False) # e.g., 'featured', 'government', 'chest'
    image_url = Column(String, nullable=False)
    
    # Economy
    point_cost = Column(Integer, nullable=False)
    stock = Column(Integer, nullable=True) # None means unlimited
    
    # Meta
    expires_at = Column(DateTime(timezone=True), nullable=True)
    rarity = Column(String, nullable=True) # e.g., 'common', 'rare', 'epic', 'legendary'
    government_partner = Column(String, nullable=True) # e.g., 'MMRC', 'BEST'
    redemption_method = Column(String, nullable=False) # e.g., 'coupon_code', 'chest_injection', 'digital_pass'
    
    # Status
    enabled = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())

    # Relationships
    redemptions = relationship("RewardRedemption", back_populates="reward")


class RewardRedemption(Base):
    """
    Audit log of user claims.
    """
    __tablename__ = "reward_redemptions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    user_uid = Column(String, nullable=False, index=True) # Firebase UID
    reward_id = Column(UUID(as_uuid=True), ForeignKey("shop_rewards.id"), nullable=False)
    
    points_spent = Column(Integer, nullable=False)
    redemption_code = Column(String, nullable=True) # The actual code given to the user
    status = Column(String, nullable=False, default="completed") # 'completed', 'pending', 'failed'
    
    redeemed_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    # Relationships
    reward = relationship("ShopReward", back_populates="redemptions")
