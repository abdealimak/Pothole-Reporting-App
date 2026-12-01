"""
Central configuration. All values come from environment variables.
Never hardcode secrets. See .env.example for documentation of each var.
"""
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ── Database ──────────────────────────────────────────────────────────────
    database_url: str  # postgresql+asyncpg://user:pass@host:5432/db

    # ── Supabase Storage ──────────────────────────────────────────────────────
    supabase_url: str
    supabase_secret_key: str           # Secret Key (bypasses RLS, server-side only)
    supabase_bucket: str = "pothole-images"

    # ── Firebase Admin ─────────────────────────────────────────────────────────
    # The path to the service account JSON file.
    firebase_service_account_path: str = "firebase-service-account.json"

    # ── AI Service ────────────────────────────────────────────────────────────
    ai_service_url: str = "http://ai:8001"
    ai_service_timeout: int = 60       # seconds

    # ── External geocoding ────────────────────────────────────────────────────
    nominatim_url: str = "https://nominatim.openstreetmap.org"
    overpass_url: str = "https://overpass-api.de/api/interpreter"
    osm_user_agent: str = "PitStopGo/1.0 (contact@pitstopgo.com)"

    # ── Severity weights (must sum to 1.0) ────────────────────────────────────
    severity_weight_area: float = 0.30
    severity_weight_road: float = 0.25
    severity_weight_confidence: float = 0.15
    severity_weight_duplicates: float = 0.20
    severity_weight_age: float = 0.10

    # ── Detection thresholds ──────────────────────────────────────────────────
    confidence_threshold: float = 0.80
    duplicate_radius_meters: float = 5.0
    duplicate_embedding_similarity: float = 0.92

    # ── API ───────────────────────────────────────────────────────────────────
    api_v1_prefix: str = "/api/v1"
    cors_origins: list[str] = ["*"]    # Tighten in production
    max_upload_size_bytes: int = 15 * 1024 * 1024  # 15 MB

    # ── Road importance weights ────────────────────────────────────────────────
    @property
    def road_importance(self) -> dict[str, float]:
        return {
            "motorway": 1.00,
            "trunk": 0.90,
            "primary": 0.80,
            "secondary": 0.65,
            "tertiary": 0.50,
            "unclassified": 0.35,
            "residential": 0.25,
            "service": 0.10,
            "living_street": 0.05,
            "unknown": 0.10,
        }


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
