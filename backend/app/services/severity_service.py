"""
Severity scoring engine.

Formula (configurable via env vars, weights must sum to 1.0):
  severity = (area_score   × weight_area)
           + (road_score   × weight_road)
           + (dup_score    × weight_duplicates)
           + (traffic_score × weight_traffic)

All input components are normalized to [0, 1] before weighting.

Design decision: This is intentionally a pure function with no I/O.
It can be replaced with an ML model later without changing the API —
just replace the calculate() function body.

Normalization assumptions:
  - pixel_area: calibrated from observed dataset. Potholes rarely exceed
    80,000 pixels on a 640x640 YOLO input image. Anything larger = crater.
  - duplicate_count: logarithmic scale — 10+ reports = full score.
  - road importance: already in [0, 1] from the road_importance config.
  - traffic proxy: same as road importance (road class = traffic proxy for MVP).
"""
import math
import logging

from app.config.settings import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()

# Calibration constants — tune after observing real-world data
_MAX_PIXEL_AREA = 80_000.0    # pixels — anything >= this gets area_score = 1.0
_MAX_DUPLICATE_COUNT = 10     # log scale cap


def calculate(
    pixel_area: float | None,
    road_importance: float,
    duplicate_count: int,
    yolo_confidence: float,
    report_age_days: float = 0.0,
    is_resolved: bool = False,
) -> tuple[float, str, dict, str]:
    """
    Calculate severity score and return full breakdown.

    Returns:
        (score, label, components, reason)
    """
    # ── Normalize each component to [0, 1] ────────────────────────────────────

    # Area score: linear scale clamped at _MAX_PIXEL_AREA
    if pixel_area is not None and pixel_area > 0:
        area_score = min(pixel_area / _MAX_PIXEL_AREA, 1.0)
    else:
        # No segmentation mask — use confidence as proxy for size
        area_score = yolo_confidence * 0.5

    # Road importance already in [0, 1]
    road_score = max(0.0, min(road_importance, 1.0))

    # Duplicate score: logarithmic — first report = 0, 10+ reports = 1.0
    if duplicate_count <= 1:
        dup_score = 0.0
    else:
        dup_score = min(math.log10(duplicate_count) / math.log10(_MAX_DUPLICATE_COUNT), 1.0)

    # Age score: Caps out at 30 days. If resolved, age score is 0.
    if is_resolved:
        age_score = 0.0
    else:
        age_score = min(report_age_days / 30.0, 1.0)

    # ── Apply weights (scaled to 100 max points per component) ───────────────
    comp_area = (area_score * settings.severity_weight_area) * 100.0
    comp_road = (road_score * settings.severity_weight_road) * 100.0
    comp_conf = (yolo_confidence * settings.severity_weight_confidence) * 100.0
    comp_dup = (dup_score * settings.severity_weight_duplicates) * 100.0
    comp_age = (age_score * settings.severity_weight_age) * 100.0

    raw = comp_area + comp_road + comp_conf + comp_dup + comp_age

    # Scale to 0–100 and clamp
    score = round(max(0.0, min(raw, 100.0)), 2)

    # ── Map to label ──────────────────────────────────────────────────────────
    if score < 25:
        label = "low"
    elif score < 50:
        label = "medium"
    elif score < 75:
        label = "high"
    else:
        label = "critical"

    # ── Generate Explainability Reason ───────────────────────────────────────
    size_str = categorize_size(pixel_area)
    road_str = "major" if road_score > 0.6 else ("residential/local" if road_score < 0.4 else "secondary")
    conf_str = "high" if yolo_confidence > 0.7 else "moderate"
    
    reason_parts = [f"A {size_str} pothole detected on a {road_str} road with {conf_str} AI confidence."]
    if duplicate_count > 1:
        reason_parts.append(f"Severity increased due to {duplicate_count} duplicate reports.")
    if not is_resolved and report_age_days > 7:
        reason_parts.append(f"Pothole has remained unresolved for {int(report_age_days)} days.")
        
    reason = " ".join(reason_parts)

    components = {
        "area": round(comp_area, 2),
        "road": round(comp_road, 2),
        "confidence": round(comp_conf, 2),
        "duplicates": round(comp_dup, 2),
        "age": round(comp_age, 2),
    }

    logger.debug(
        "Severity: score=%.1f label=%s components=%s",
        score, label, components
    )

    return score, label, components, reason


def categorize_size(pixel_area: float | None) -> str:
    """Map pixel area to a human-readable size category."""
    if pixel_area is None:
        return "unknown"
    if pixel_area < 5_000:
        return "small"
    if pixel_area < 20_000:
        return "medium"
    if pixel_area < _MAX_PIXEL_AREA:
        return "large"
    return "crater"
