from sqlalchemy import Column, String, Integer, DateTime
from geoalchemy2 import Geography
from app.config.database import Base

class UserStats(Base):
    __tablename__ = "user_stats"

    firebase_uid = Column(String, primary_key=True, index=True)
    trust_score = Column(Integer, default=500, nullable=False)
    daily_reports_count = Column(Integer, default=0, nullable=False)
    last_report_at = Column(DateTime(timezone=True), nullable=True)
    last_report_location = Column(Geography(geometry_type="POINT", srid=4326), nullable=True)
