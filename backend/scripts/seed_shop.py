import asyncio
import os
import sys

# Add the backend directory to sys.path so we can import app modules
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.orm import sessionmaker
from sqlalchemy import text, select, func
from datetime import datetime, timedelta, timezone

from app.config.database import Base
from app.config.settings import get_settings
from app.models.shop import ShopReward, RewardRedemption

settings = get_settings()

engine = create_async_engine(settings.database_url, echo=True)
async_session = sessionmaker(
    engine, class_=AsyncSession, expire_on_commit=False
)

async def seed_shop():
    print("Starting shop seeder...")
    
    # 1. Create tables if they don't exist
    async with engine.begin() as conn:
        print("Creating tables...")
        await conn.run_sync(Base.metadata.create_all)
        
    now = datetime.now(timezone.utc)
    
    # 2. Add seed data
    async with async_session() as session:
        # Clear existing data so we can re-seed cleanly
        print("Clearing old shop data...")
        await session.execute(text("TRUNCATE TABLE reward_redemptions, shop_rewards CASCADE;"))
        
        rewards = [
            # Featured
            ShopReward(
                title="Double Chest Weekend Pass",
                description="Instantly double all chest drops for 48 hours. Start stacking rewards!",
                category="featured",
                image_url="featured_chest_pass",
                point_cost=1200,
                stock=500,
                expires_at=now + timedelta(days=2),
                rarity="epic",
                government_partner="PitStop Go Core",
                redemption_method="digital_pass"
            ),
            ShopReward(
                title="Mumbai Metro Day Pass",
                description="Unlimited rides on Line 1, 2A, and 7 for 24 hours. A reward for your civic duty.",
                category="featured",
                image_url="featured_metro_pass",
                point_cost=2500,
                stock=1000,
                expires_at=now + timedelta(days=7),
                rarity="legendary",
                government_partner="MMRC",
                redemption_method="coupon_code"
            ),
            
            # Government (New Civic Rewards)
            ShopReward(
                title="Mumbai Local First Class Pass",
                description="Valid for a single monthly first-class pass renewal on Western/Central line via UTS app.",
                category="government",
                image_url="civic_local_pass",
                point_cost=2000,
                stock=None,
                rarity="rare",
                government_partner="Indian Railways (UTS)",
                redemption_method="coupon_code"
            ),
            ShopReward(
                title="Mumbai Metro Single Journey QR",
                description="Generate a QR code valid for a single journey on Line 1, 2A, or 7. Skip the line!",
                category="government",
                image_url="civic_metro_qr",
                point_cost=800,
                stock=None,
                rarity="epic",
                government_partner="MMRC",
                redemption_method="coupon_code"
            ),
            ShopReward(
                title="BEST AC Bus Ticket (Daily)",
                description="Get a 100% discount on your daily BEST AC bus ticket. Travel green, travel free.",
                category="government",
                image_url="civic_best_bus",
                point_cost=500,
                stock=None,
                rarity="rare",
                government_partner="BEST Undertaking",
                redemption_method="coupon_code"
            ),
            ShopReward(
                title="Tree Plantation Certificate",
                description="Adopt a tree! The municipality will plant and tag a tree in your name.",
                category="government",
                image_url="civic_tree",
                point_cost=1500,
                stock=200,
                rarity="common",
                government_partner="Forest Department",
                redemption_method="digital_pass"
            ),
            
            # Chests (Image URLs are placeholders, React Native will override with local assets)
            ShopReward(
                title="Common Chest",
                description="Contains basic rewards and standard monster eggs. Opens instantly.",
                category="chest",
                image_url="chest_placeholder",
                point_cost=250,
                stock=None,
                rarity="common",
                redemption_method="chest_injection"
            ),
            ShopReward(
                title="Rare Chest",
                description="High chance of rare monsters and extra CP multiplier.",
                category="chest",
                image_url="chest_placeholder",
                point_cost=700,
                stock=None,
                rarity="rare",
                redemption_method="chest_injection"
            ),
            ShopReward(
                title="Epic Chest",
                description="Guarantees at least 2 epic monsters. Highly sought after.",
                category="chest",
                image_url="chest_placeholder",
                point_cost=1800,
                stock=None,
                rarity="epic",
                redemption_method="chest_injection"
            ),
            ShopReward(
                title="Legendary Chest",
                description="The ultimate prize. Contains legendary monsters and ultra-rare skins.",
                category="chest",
                image_url="chest_placeholder",
                point_cost=5000,
                stock=None,
                rarity="legendary",
                redemption_method="chest_injection"
            )
        ]
        
        session.add_all(rewards)
        await session.commit()
        print("Shop seeded successfully!")

if __name__ == "__main__":
    asyncio.run(seed_shop())
