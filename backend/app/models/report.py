"""
SQLAlchemy ORM model for pothole reports.

Column documentation:
  - location: PostGIS GEOGRAPHY(POINT, 4326) — enables accurate spherical distance queries
  - embedding: pgvector VECTOR(768) — DINOv2 base embedding for duplicate detection
  - duplicate_cluster_id: All reports of the same pothole share this UUID
"""
import uuid
from datetime import datetime

from geoalchemy2 import Geography
from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    Boolean, Column, DateTime, Float, Integer,
    String, Text, JSON, ForeignKey, func,
)
from sqlalchemy.orm import relationship
from sqlalchemy.dialects.postgresql import UUID

from app.config.database import Base


class PotholeReport(Base):
    __tablename__ = "pothole_reports"

    # ── Identity ───────────────────────────────────────────────────────────────
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    firebase_uid = Column(String, nullable=True, index=True)  # Reporter's Firebase UID

    # ── Image ──────────────────────────────────────────────────────────────────
    image_path = Column(String, nullable=False)    # Path inside Supabase bucket
    image_url = Column(String, nullable=False)     # Public CDN URL
    annotated_image_path = Column(String, nullable=True)
    annotated_image_url = Column(String, nullable=True)
    image_hash = Column(String, index=True, nullable=True) # SHA-256 for exact duplicate detection

    # ── GPS ────────────────────────────────────────────────────────────────────
    # Geography type stores as WGS84; ST_DWithin uses meters for GEOGRAPHY
    location = Column(Geography(geometry_type="POINT", srid=4326), nullable=False)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    altitude = Column(Float, nullable=True)

    # ── Timestamps & Device ────────────────────────────────────────────────────
    captured_at = Column(DateTime(timezone=True), nullable=False)
    submitted_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    device_platform = Column(String, nullable=True)   # 'ios' | 'android'
    device_model = Column(String, nullable=True)
    image_metadata = Column(JSON, nullable=True)      # EXIF data (aperture, exposure, orientation)

    # ── AI Detection Results ───────────────────────────────────────────────────
    yolo_confidence = Column(Float, nullable=False)
    yolo_class_name = Column(String, nullable=False, default="pothole")
    bbox_x1 = Column(Float, nullable=True)
    bbox_y1 = Column(Float, nullable=True)
    bbox_x2 = Column(Float, nullable=True)
    bbox_y2 = Column(Float, nullable=True)
    bbox_width = Column(Float, nullable=True)
    bbox_height = Column(Float, nullable=True)
    segmentation_mask = Column(JSON, nullable=True)   # Polygon points as JSON
    pixel_area = Column(Float, nullable=True)          # Pixels covered by mask
    estimated_size_category = Column(String, nullable=True)  # small/medium/large/crater
    model_version = Column(String, nullable=True)
    inference_time_ms = Column(Float, nullable=True)

    # ── Duplicate & Clustering ────────────────────────────────────────────────
    # 768-dim DINOv2 base model embedding
    embedding = Column(Vector(768), nullable=True)
    duplicate_cluster_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    is_duplicate = Column(Boolean, nullable=False, default=False)
    is_discovery = Column(Boolean, default=True) # First report for this cluster
    duplicate_report_count = Column(Integer, nullable=False, default=1)
    
    # Relationship to history
    history = relationship("PotholeReportHistory", back_populates="parent_report", cascade="all, delete-orphan")

    # ── Road Info (from OSM) ───────────────────────────────────────────────────
    road_class = Column(String, nullable=True)
    road_name = Column(String, nullable=True)
    road_importance_weight = Column(Float, nullable=True)

    # ── Reverse Geocode (from Nominatim) ──────────────────────────────────────
    address = Column(Text, nullable=True)
    city = Column(String, nullable=True)
    district = Column(String, nullable=True)
    state = Column(String, nullable=True)
    country = Column(String, nullable=True)

    # ── Severity ───────────────────────────────────────────────────────────────
    severity_score = Column(Float, nullable=False)
    severity_label = Column(String, nullable=False)   # low/medium/high/critical
    severity_components = Column(JSON, nullable=True) # Full breakdown

    # ── Status ────────────────────────────────────────────────────────────────
    status = Column(String, nullable=False, default="pending")
    admin_notes = Column(Text, nullable=True)
    resolved_at = Column(DateTime(timezone=True), nullable=True)

    # ── Audit ─────────────────────────────────────────────────────────────────
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False,
                        server_default=func.now(), onupdate=func.now())


class RejectedSubmission(Base):
    """
    Audit log of failed submissions.
    Useful for model improvement and anti-spam analysis.
    """
    __tablename__ = "rejected_submissions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    firebase_uid = Column(String, nullable=True)
    image_path = Column(String, nullable=True)
    rejection_reason = Column(String, nullable=False)
    yolo_confidence = Column(Float, nullable=True)
    submitted_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class PotholeReportHistory(Base):
    """
    Stores historical evidence of duplicate reports merged into a master pothole.
    """
    __tablename__ = "pothole_report_history"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    parent_report_id = Column(UUID(as_uuid=True), ForeignKey("pothole_reports.id"), nullable=False, index=True)
    firebase_uid = Column(String, index=True, nullable=False)
    
    image_url = Column(String, nullable=False)
    annotated_image_url = Column(String, nullable=True)
    image_hash = Column(String, index=True, nullable=True) # SHA-256 for exact duplicate detection
    
    captured_at = Column(DateTime(timezone=True), nullable=False)
    submitted_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())

    parent_report = relationship("PotholeReport", back_populates="history")
