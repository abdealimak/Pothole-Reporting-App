"""
Geocoding service — Nominatim + Overpass API.

Two responsibilities:
1. reverse_geocode(lat, lon) → structured address via Nominatim
2. get_road_info(lat, lon)   → road class + name via Overpass API

Design decisions:
- Uses httpx.AsyncClient so calls don't block the event loop.
- Nominatim requires a meaningful User-Agent header (policy enforcement).
- Overpass query uses a small radius (50m) to find the nearest highway way.
- Both functions have explicit timeouts and catch all network errors.
- The road class lookup is intentionally isolated so it can be replaced
  later with HERE Maps or TomTom without touching anything else.
"""
import logging
from typing import Optional

import httpx

from app.config.settings import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()

_HEADERS = {"User-Agent": settings.osm_user_agent}


async def reverse_geocode(lat: float, lon: float) -> dict:
    """
    Query Nominatim for a structured address at the given coordinates.

    Returns a dict with keys: address, city, district, state, country
    All values may be None if Nominatim returns no result.
    """
    url = f"{settings.nominatim_url}/reverse"
    params = {
        "lat": lat,
        "lon": lon,
        "format": "jsonv2",
        "addressdetails": 1,
        "zoom": 18,
    }

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(url, params=params, headers=_HEADERS)
            resp.raise_for_status()
            data = resp.json()
    except httpx.TimeoutException:
        logger.warning("Nominatim request timed out for (%s, %s)", lat, lon)
        return _empty_geocode()
    except Exception as exc:
        logger.warning("Nominatim request failed: %s", exc)
        return _empty_geocode()

    addr = data.get("address", {})
    return {
        "address": data.get("display_name"),
        "city": addr.get("city") or addr.get("town") or addr.get("village"),
        "district": addr.get("county") or addr.get("suburb"),
        "state": addr.get("state"),
        "country": addr.get("country"),
    }


async def get_road_info(lat: float, lon: float) -> dict:
    """
    Query Overpass API for the nearest road way within 50 meters.

    Returns a dict with keys: road_class, road_name
    Falls back to 'unknown' road class on any failure.

    Overpass query logic:
    - [out:json]: JSON format
    - way["highway"](around:50, lat, lon): any highway tag within 50m
    - Returns the first result sorted by nearest
    """
    query = f"""
    [out:json][timeout:10];
    way["highway"](around:50,{lat},{lon});
    out tags 1;
    """

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                settings.overpass_url,
                data={"data": query},
                headers=_HEADERS,
            )
            resp.raise_for_status()
            data = resp.json()
    except httpx.TimeoutException:
        logger.warning("Overpass request timed out for (%s, %s)", lat, lon)
        return _empty_road_info()
    except Exception as exc:
        logger.warning("Overpass request failed: %s", exc)
        return _empty_road_info()

    elements = data.get("elements", [])
    if not elements:
        logger.info("No road found within 50m of (%s, %s)", lat, lon)
        return _empty_road_info()

    tags = elements[0].get("tags", {})
    road_class = tags.get("highway", "unknown")
    road_name = tags.get("name") or tags.get("ref")

    importance = settings.road_importance.get(road_class, 0.10)
    logger.info("Road at (%s, %s): class=%s name=%s", lat, lon, road_class, road_name)

    return {
        "road_class": road_class,
        "road_name": road_name,
        "road_importance_weight": importance,
    }


def _empty_geocode() -> dict:
    return {"address": None, "city": None, "district": None, "state": None, "country": None}


def _empty_road_info() -> dict:
    return {
        "road_class": "unknown",
        "road_name": None,
        "road_importance_weight": settings.road_importance.get("unknown", 0.10),
    }
