from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from firebase_admin.auth import UserRecord

from app.config.database import get_session
from app.schemas.shop import ShopRewardsGrouped, RedeemRequest, RedeemResponse
from app.services.shop_service import ShopService
from app.middlewares.auth import get_current_user

router = APIRouter(prefix="/api/v1/shop", tags=["shop"])


@router.get("/rewards", response_model=ShopRewardsGrouped)
async def get_shop_rewards(
    db: AsyncSession = Depends(get_session)
):
    """
    Get all active rewards grouped by category.
    Does not require authentication so the shop can be viewed immediately.
    """
    return await ShopService.get_grouped_rewards(db)


@router.post("/redeem", response_model=RedeemResponse)
async def redeem_shop_reward(
    request: RedeemRequest,
    current_user: UserRecord = Depends(get_current_user),
    db: AsyncSession = Depends(get_session)
):
    """
    Redeems a reward using City Points.
    """
    return await ShopService.redeem_reward(db, current_user.uid, request.reward_id)
