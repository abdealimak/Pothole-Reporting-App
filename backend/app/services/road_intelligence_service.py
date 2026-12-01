import asyncio
import logging
import time
from typing import Optional, Dict, Any
import httpx

from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from geoalchemy2.elements import WKTElement

from app.config.settings import get_settings
from app.models.road_intelligence import RoadIntelligenceCache

logger = logging.getLogger(__name__)
settings = get_settings()

OVERPASS_TIMEOUT = 10.0
CACHE_RADIUS_METERS = 30.0

async def get_road_intelligence(session: AsyncSession, lat: float, lon: float) -> dict:
    """
    Returns the full road intelligence for a given GPS coordinate.
    Uses PostGIS caching to avoid hammering external APIs.
    """
    t_start = time.perf_counter()
    
    # 1. Check Cache
    cached = await _check_cache(session, lat, lon)
    if cached:
        logger.info("[ROAD_INTEL] Cache HIT for %.5f, %.5f (%.1f ms)", lat, lon, (time.perf_counter() - t_start) * 1000)
        return {
            "road_name": cached.road_name,
            "road_class": cached.road_class,
            "road_importance_score": cached.importance_score,
            "road_importance_label": cached.importance_label,
            "components": cached.components,
            "explanation": cached.explanation,
        }
        
    logger.info("[ROAD_INTEL] Cache MISS for %.5f, %.5f - Fetching from OSM...", lat, lon)
    
    # 2. Fetch from Overpass/Nominatim concurrently
    try:
        t_fetch = time.perf_counter()
        overpass_data, nominatim_data = await asyncio.gather(
            _fetch_overpass_data(lat, lon),
            _fetch_nominatim_data(lat, lon),
            return_exceptions=True
        )
        logger.debug("[ROAD_INTEL] External fetch took %.1f ms", (time.perf_counter() - t_fetch) * 1000)
        
        # 3. Handle external API failures gracefully
        if isinstance(overpass_data, Exception):
            logger.error("[ROAD_INTEL] Overpass API failed: %s", overpass_data)
            overpass_data = {}
            
        if isinstance(nominatim_data, Exception):
            logger.error("[ROAD_INTEL] Nominatim API failed: %s", nominatim_data)
            nominatim_data = {}
            
        # 4. Calculate Score
        intel = _calculate_road_intelligence(lat, lon, nominatim_data, overpass_data)
        
        # 5. Save to Cache
        await _save_to_cache(session, lat, lon, intel)
        
        logger.info("[ROAD_INTEL] Computed new intelligence (total %.1f ms)", (time.perf_counter() - t_start) * 1000)
        return intel
        
    except Exception as exc:
        logger.exception("[ROAD_INTEL] Unhandled error computing road intelligence: %s", exc)
        # Fallback to absolute minimum if everything completely explodes
        return _fallback_intelligence()

async def _check_cache(session: AsyncSession, lat: float, lon: float) -> Optional[RoadIntelligenceCache]:
    stmt = (
        select(RoadIntelligenceCache)
        .where(
            func.ST_DWithin(
                RoadIntelligenceCache.location,
                func.ST_GeographyFromText(f"POINT({lon} {lat})"),
                CACHE_RADIUS_METERS,
            )
        )
        .order_by(RoadIntelligenceCache.created_at.desc())
        .limit(1)
    )
    result = await session.execute(stmt)
    return result.scalar_one_or_none()

async def _save_to_cache(session: AsyncSession, lat: float, lon: float, intel: dict) -> None:
    cache_entry = RoadIntelligenceCache(
        location=WKTElement(f"POINT({lon} {lat})", srid=4326),
        latitude=lat,
        longitude=lon,
        road_name=intel["road_name"],
        road_class=intel["road_class"],
        importance_score=intel["road_importance_score"],
        importance_label=intel["road_importance_label"],
        components=intel["components"],
        explanation=intel["explanation"]
    )
    session.add(cache_entry)
    await session.commit()

async def _fetch_nominatim_data(lat: float, lon: float) -> dict:
    url = f"{settings.nominatim_url}/reverse"
    params = {
        "lat": lat,
        "lon": lon,
        "format": "jsonv2",
        "zoom": 18,  # Street level
    }
    headers = {"User-Agent": settings.osm_user_agent}
    
    async with httpx.AsyncClient(timeout=5.0) as client:
        resp = await client.get(url, params=params, headers=headers)
        resp.raise_for_status()
        return resp.json()

async def _fetch_overpass_data(lat: float, lon: float) -> dict:
    """
    Fetches the road the coordinates are on, AND searches a 200m radius for POIs.
    """
    radius = 200
    query = f"""
    [out:json][timeout:{int(OVERPASS_TIMEOUT)}];
    (
      way(around:10,{lat},{lon})["highway"];
      node(around:{radius},{lat},{lon})["amenity"~"hospital|school|college|police|fire_station"];
      node(around:{radius},{lat},{lon})["public_transport"~"station|stop_position"];
      node(around:{radius},{lat},{lon})["highway"~"traffic_signals|crossing"];
    );
    out tags qt;
    """
    
    headers = {"User-Agent": settings.osm_user_agent}
    async with httpx.AsyncClient(timeout=OVERPASS_TIMEOUT + 2) as client:
        resp = await client.post(settings.overpass_url, data={"data": query}, headers=headers)
        resp.raise_for_status()
        return resp.json()

def _calculate_road_intelligence(lat: float, lon: float, nom: dict, opass: dict) -> dict:
    explanation = []
    
    # 1. Parse Road Information
    road_name = nom.get("name", "Unknown Road")
    road_class = nom.get("category") if nom.get("category") == "highway" else nom.get("type", "unknown")
    if road_class == "unknown" and nom.get("address", {}).get("road"):
        road_class = "residential" # Fallback guess if name exists but no type
        
    lanes = 2
    maxspeed = 50
    is_bridge = False
    
    elements = opass.get("elements", [])
    
    # Find the nearest highway way
    highway = next((e for e in elements if e["type"] == "way" and "highway" in e.get("tags", {})), None)
    if highway:
        tags = highway["tags"]
        road_class = tags.get("highway", road_class)
        road_name = tags.get("name", road_name)
        lanes = int(tags.get("lanes", lanes))
        maxspeed_str = tags.get("maxspeed", "50")
        try:
            maxspeed = int(maxspeed_str.split()[0])
        except Exception:
            maxspeed = 50
        is_bridge = tags.get("bridge") == "yes"

    # 2. Map Road Class (35%)
    # Using the existing settings.road_importance mapping, normalized to 100
    base_class_weight = settings.road_importance.get(road_class, 0.1)
    score_class = base_class_weight * 100
    explanation.append(f"Road type: {road_class}")

    # 3. Connectivity (20%)
    score_conn = score_class  # Roughly tracks with road class
    
    # 4. Lanes (15%)
    score_lanes = min((lanes / 4) * 100, 100)
    explanation.append(f"{lanes} lanes detected")
    
    # 5. Speed (10%)
    score_speed = min((maxspeed / 100) * 100, 100)
    
    # 6. Critical Infrastructure (10%)
    hospitals_schools = len([e for e in elements if e.get("tags", {}).get("amenity") in ["hospital", "school", "college", "police", "fire_station"]])
    score_critical = min(hospitals_schools * 33, 100)
    if hospitals_schools > 0:
        explanation.append(f"{hospitals_schools} critical POIs within 200m")

    # 7. Public Transport (5%)
    transit = len([e for e in elements if "public_transport" in e.get("tags", {})])
    score_transit = min(transit * 50, 100)
    if transit > 0:
        explanation.append(f"Public transport stop within 200m")

    # 8. Safety Context (5%)
    safety = len([e for e in elements if e.get("tags", {}).get("highway") in ["traffic_signals", "crossing"]])
    score_safety = min(safety * 50, 100)
    if safety > 0:
        explanation.append(f"Traffic signals/crossings nearby")
        
    if is_bridge:
        explanation.append("Located on a bridge")

    # Weights
    w_class = 0.35
    w_conn = 0.20
    w_lanes = 0.15
    w_speed = 0.10
    w_crit = 0.10
    w_trans = 0.05
    w_safe = 0.05
    
    final_score = (
        (score_class * w_class) +
        (score_conn * w_conn) +
        (score_lanes * w_lanes) +
        (score_speed * w_speed) +
        (score_critical * w_crit) +
        (score_transit * w_trans) +
        (score_safety * w_safe)
    )
    
    final_score = round(max(0.0, min(final_score, 100.0)), 2)
    
    if final_score < 30:
        label = "Low"
    elif final_score < 60:
        label = "Medium"
    elif final_score < 80:
        label = "High"
    else:
        label = "Critical"

    return {
        "road_name": road_name,
        "road_class": road_class,
        "road_importance_score": final_score,
        "road_importance_label": label,
        "components": {
            "road_class": round(score_class, 2),
            "connectivity": round(score_conn, 2),
            "lanes": round(score_lanes, 2),
            "speed": round(score_speed, 2),
            "critical_infrastructure": round(score_critical, 2),
            "public_transport": round(score_transit, 2),
            "safety_context": round(score_safety, 2),
        },
        "explanation": explanation
    }

def _fallback_intelligence() -> dict:
    return {
        "road_name": "Unknown",
        "road_class": "unknown",
        "road_importance_score": 10.0,
        "road_importance_label": "Low",
        "components": {
            "road_class": 10.0,
            "connectivity": 10.0,
            "lanes": 0.0,
            "speed": 0.0,
            "critical_infrastructure": 0.0,
            "public_transport": 0.0,
            "safety_context": 0.0,
        },
        "explanation": ["External APIs unavailable. Fallback applied."]
    }
