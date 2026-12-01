"""
Health check route — used by Docker healthcheck and load balancers.
No authentication required.
"""
from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.database import get_session

router = APIRouter(tags=["Health"])


@router.get("/health", summary="Health check")
async def health():
    return {"status": "ok", "service": "pitstopgo-backend"}


@router.get("/health/db", summary="Database connectivity check")
async def health_db(session: AsyncSession = Depends(get_session)):
    try:
        await session.execute(text("SELECT 1"))
        return {"status": "ok", "database": "connected"}
    except Exception as exc:
        return {"status": "error", "database": str(exc)}
