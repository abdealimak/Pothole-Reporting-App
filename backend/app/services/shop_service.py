import random
import string
import time
from uuid import UUID
from datetime import datetime, timezone
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from fastapi import HTTPException
from firebase_admin import firestore

from app.models.shop import ShopReward, RewardRedemption
from app.schemas.shop import ShopRewardsGrouped, RedeemResponse

class ShopService:

    @staticmethod
    async def get_grouped_rewards(db: AsyncSession) -> ShopRewardsGrouped:
        """Fetch all active rewards grouped by category."""
        now = datetime.now(timezone.utc)
        
        # Get active, non-expired rewards
        stmt = select(ShopReward).where(
            ShopReward.enabled == True,
            (ShopReward.expires_at == None) | (ShopReward.expires_at > now),
            (ShopReward.stock == None) | (ShopReward.stock > 0)
        ).order_by(ShopReward.point_cost.asc())
        
        result = await db.execute(stmt)
        rewards = result.scalars().all()
        
        featured = [r for r in rewards if r.category == 'featured']
        government = [r for r in rewards if r.category == 'government']
        chests = [r for r in rewards if r.category == 'chest']
        
        return ShopRewardsGrouped(
            featured=featured,
            government=government,
            chests=chests
        )

    @staticmethod
    async def redeem_reward(db: AsyncSession, user_uid: str, reward_id: UUID) -> RedeemResponse:
        """
        Securely redeem a reward using Firestore for CP balance checks.
        """
        # 1. Fetch Reward
        stmt = select(ShopReward).where(ShopReward.id == reward_id, ShopReward.enabled == True)
        result = await db.execute(stmt)
        reward = result.scalar_one_or_none()
        
        if not reward:
            raise HTTPException(status_code=404, detail="Reward not found or unavailable")
            
        now = datetime.now(timezone.utc)
        if reward.expires_at and reward.expires_at < now:
            raise HTTPException(status_code=400, detail="This reward has expired")
            
        if reward.stock is not None and reward.stock <= 0:
            raise HTTPException(status_code=400, detail="This reward is out of stock")

        # 2. Check and Deduct City Points in Firestore (Transactional)
        fs_db = firestore.client()
        user_ref = fs_db.collection('users').document(user_uid)
        
        # We must use a Firestore transaction to prevent race conditions
        @firestore.transactional
        def process_redemption(transaction, user_ref):
            snapshot = user_ref.get(transaction=transaction)
            if not snapshot.exists:
                raise HTTPException(status_code=404, detail="User profile not found")
                
            user_data = snapshot.to_dict()
            current_cp = user_data.get('cp', 0)
            
            if current_cp < reward.point_cost:
                raise HTTPException(status_code=400, detail="Insufficient City Points")
                
            # If it's a chest, we must find an empty slot
            if reward.category == 'chest':
                chests = user_data.get('chests', [None, None, None, None])
                empty_index = -1
                for i, c in enumerate(chests):
                    if c is None:
                        empty_index = i
                        break
                
                if empty_index == -1:
                    raise HTTPException(status_code=400, detail="No empty chest slots available")
                    
                # Inject chest
                chests[empty_index] = {
                    "id": str(int(time.time() * 1000)),
                    "size": reward.rarity.upper() if reward.rarity else "COMMON",
                    "score": 50, # Default logic
                    "readyAt": int(time.time() * 1000) # Instant open
                }
                
                transaction.update(user_ref, {
                    'cp': current_cp - reward.point_cost,
                    'chests': chests
                })
            else:
                # Just deduct points
                transaction.update(user_ref, {
                    'cp': current_cp - reward.point_cost
                })
                
        # Execute the Firestore transaction
        try:
            transaction = fs_db.transaction()
            process_redemption(transaction, user_ref)
        except HTTPException as e:
            raise e
        except Exception as e:
            raise HTTPException(status_code=500, detail=f"Transaction failed: {str(e)}")

        # 3. Generate claim code if needed
        claim_code = None
        if reward.redemption_method in ['coupon_code', 'digital_pass']:
            claim_code = ''.join(random.choices(string.ascii_uppercase + string.digits, k=8))
            claim_code = f"PSG-{claim_code}"

        # 4. Record Redemption in Postgres
        redemption = RewardRedemption(
            user_uid=user_uid,
            reward_id=reward.id,
            points_spent=reward.point_cost,
            redemption_code=claim_code,
            status="completed"
        )
        db.add(redemption)
        
        # 5. Decrement Stock
        if reward.stock is not None:
            reward.stock -= 1
            
        await db.commit()
        await db.refresh(redemption)
        
        return RedeemResponse(
            redemption_id=redemption.id,
            reward_title=reward.title,
            points_spent=reward.point_cost,
            redemption_code=claim_code,
            message=f"Successfully redeemed {reward.title}!"
        )
