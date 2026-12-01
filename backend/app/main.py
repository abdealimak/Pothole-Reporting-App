"""
FastAPI application factory.

Startup sequence:
1. Initialize database (extensions + tables)
2. Register middleware (CORS, logging)
3. Mount routers
4. Expose OpenAPI docs at /docs (Swagger) and /redoc
"""
import logging
import sys
from contextlib import asynccontextmanager
import uuid

from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware

from app.config.database import init_db
from app.config.settings import get_settings
from app.routes import health, reports, shop
from pythonjsonlogger import jsonlogger
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from app.config.security import limiter

# ── Structured logging ────────────────────────────────────────────────────────
logger = logging.getLogger()
logger.setLevel(logging.INFO)

logHandler = logging.StreamHandler(sys.stdout)
formatter = jsonlogger.JsonFormatter(
    fmt="%(asctime)s %(levelname)s %(name)s %(message)s",
    rename_fields={"levelname": "severity", "asctime": "timestamp"}
)
logHandler.setFormatter(formatter)
# Avoid adding duplicate handlers if the module is reloaded
if not logger.handlers:
    logger.addHandler(logHandler)

settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application startup and shutdown lifecycle."""
    logger.info("Starting PitStop Go backend...")
    await init_db()
    logger.info("Backend ready.")
    yield
    logger.info("Backend shutting down.")




# ── Application factory ───────────────────────────────────────────────────────
def create_app() -> FastAPI:
    app = FastAPI(
        title="PitStop Go API",
        description="AI-powered pothole reporting platform",
        version="1.0.0",
        docs_url="/docs",
        redoc_url="/redoc",
        lifespan=lifespan,
    )
    
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

    # CORS — allow mobile app (any origin in dev, tighten in prod)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def add_request_id_and_log(request: Request, call_next):
        req_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
        request.state.req_id = req_id
        
        response = await call_next(request)
        response.headers["X-Request-ID"] = req_id
        return response

    @app.exception_handler(Exception)
    async def global_exception_handler(request: Request, exc: Exception):
        req_id = getattr(request.state, "req_id", "unknown")
        logger.error("[req_id=%s] Unhandled exception: %s", req_id, exc, exc_info=True)
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "detail": "An unexpected server error occurred. Our engineers have been notified.",
                "request_id": req_id
            },
        )

    # Routes
    app.include_router(health.router)
    app.include_router(reports.router, prefix=settings.api_v1_prefix)
    app.include_router(shop.router)

    return app


app = create_app()
