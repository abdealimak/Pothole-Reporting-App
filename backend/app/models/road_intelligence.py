import uuid
from datetime import datetime

from geoalchemy2 import Geography
from sqlalchemy import (
    Column, DateTime, Float, Integer, String, JSON, func,
)
from sqlalchemy.dialects.postgresql import UUID

from app.config.database import Base


class RoadIntelligenceCache(Base):
    """
    Caches the results of the Road Intelligence Engine (Overpass API).
    Used to prevent hammering external services for potholes close to each other.
    """
    __tablename__ = "road_intelligence_cache"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    
    # Location for PostGIS ST_DWithin queries
    location = Column(Geography(geometry_type="POINT", srid=4326), nullable=False, index=True)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)

    # Road Info
    road_name = Column(String, nullable=True)
    road_class = Column(String, nullable=True)
    
    # Computed Intelligence
    importance_score = Column(Float, nullable=False)
    importance_label = Column(String, nullable=False)
    components = Column(JSON, nullable=False)
    explanation = Column(JSON, nullable=False)  # List of strings

    # Audit / Cache Expiration
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
