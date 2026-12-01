import logging
import random
from datetime import datetime, timezone
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.user_stats import UserStats
from app.models.reward_history import RewardHistory
from app.models.report import PotholeReport

logger = logging.getLogger(__name__)

class RewardEngine:
    
    @staticmethod
    def get_diminishing_multiplier(daily_reports: int) -> float:
        if daily_reports <= 10:
            return 1.0
        elif daily_reports <= 20:
            return 0.75
        elif daily_reports <= 30:
            return 0.50
        else:
            return 0.0 # XP only

    @staticmethod
    def get_trust_multiplier(trust_score: int) -> float:
        if trust_score >= 800:
            return 1.5
        elif trust_score <= 300:
            return 0.5
        return 1.0

    @staticmethod
    def generate_chest(loot_value: float) -> str:
        """
        loot_value ranges from roughly 0 to ~2.0+
        """
        # Base probabilities
        p_common = 0.65
        p_rare = 0.25
        p_epic = 0.09
        p_legendary = 0.01

        # Adjust probabilities based on loot_value
        if loot_value > 1.2:
            p_legendary = 0.10
            p_epic = 0.30
            p_rare = 0.40
            p_common = 0.20
        elif loot_value > 0.8:
            p_epic = 0.15
            p_rare = 0.40
            p_common = 0.45
            p_legendary = 0.0
        elif loot_value < 0.2:
            p_common = 0.95
            p_rare = 0.05
            p_epic = 0.0
            p_legendary = 0.0

        roll = random.random()
        if roll < p_legendary:
            return "legendary"
        elif roll < p_legendary + p_epic:
            return "epic"
        elif roll < p_legendary + p_epic + p_rare:
            return "rare"
        return "common"

    @staticmethod
    async def process_rewards(
        session: AsyncSession, 
        report: PotholeReport,
        user_stats: UserStats
    ) -> RewardHistory:
        
        diminishing_multiplier = RewardEngine.get_diminishing_multiplier(user_stats.daily_reports_count)
        trust_multiplier = RewardEngine.get_trust_multiplier(user_stats.trust_score)
        discovery_multiplier = 1.0 if report.is_discovery else 0.3

        # Calculate Loot Value
        road_importance = report.road_importance_weight or 0.1
        loot_value = (report.severity_score / 100.0) * road_importance * trust_multiplier * discovery_multiplier * diminishing_multiplier

        chest_tier = None
        points_awarded = 0

        if diminishing_multiplier > 0:
            chest_tier = RewardEngine.generate_chest(loot_value)
            points_awarded = int((report.severity_score / 10.0) * discovery_multiplier * diminishing_multiplier)
        else:
            # XP only
            points_awarded = 1 # Civic Duty Points

        # Update User Stats Trust Score
        if report.is_discovery:
            user_stats.trust_score = min(1000, user_stats.trust_score + 2)
        else:
            user_stats.trust_score = min(1000, user_stats.trust_score + 10) # Good job verifying

        # Create Reward History
        reward = RewardHistory(
            firebase_uid=report.firebase_uid,
            report_id=report.id,
            is_discovery=report.is_discovery,
            chest_tier=chest_tier,
            city_points_awarded=points_awarded,
            loot_value=int(loot_value * 100)
        )
        session.add(reward)
        return reward
