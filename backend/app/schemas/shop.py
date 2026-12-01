from pydantic import BaseModel, Field
from uuid import UUID
from datetime import datetime
from typing import Optional, List


class ShopRewardBase(BaseModel):
    title: str
    description: str
    category: str
    image_url: str
    point_cost: int
    stock: Optional[int] = None
    expires_at: Optional[datetime] = None
    rarity: Optional[str] = None
    government_partner: Optional[str] = None
    redemption_method: str
    enabled: bool = True

class ShopRewardResponse(ShopRewardBase):
    id: UUID
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class ShopRewardsGrouped(BaseModel):
    featured: List[ShopRewardResponse]
    government: List[ShopRewardResponse]
    chests: List[ShopRewardResponse]


class RedeemRequest(BaseModel):
    reward_id: UUID


class RedeemResponse(BaseModel):
    redemption_id: UUID
    reward_title: str
    points_spent: int
    redemption_code: Optional[str] = None
    message: str
