"""
Firebase ID token verification middleware.

Every protected endpoint depends on `get_current_user` which:
1. Extracts the Bearer token from the Authorization header.
2. Verifies it with Firebase Admin SDK.
3. Returns the decoded token payload (includes firebase_uid, email, etc.)

The Firebase Admin SDK is initialized once at module load time.
"""
import json
import logging
from typing import Annotated

import firebase_admin
from firebase_admin import auth, credentials
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config.settings import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()

# ── Initialize Firebase Admin SDK once ────────────────────────────────────────
def _init_firebase() -> None:
    if firebase_admin._DEFAULT_APP_NAME in firebase_admin._apps:
        return  # Already initialized (e.g., in tests)
    try:
        cred = credentials.Certificate(settings.firebase_service_account_path)
        firebase_admin.initialize_app(cred)
        logger.info("Firebase Admin SDK initialized.")
    except Exception as exc:
        logger.error("Failed to initialize Firebase Admin SDK: %s", exc)
        raise RuntimeError("Firebase Admin initialization failed.") from exc


_init_firebase()

# ── Security scheme ───────────────────────────────────────────────────────────
_bearer = HTTPBearer(auto_error=True)


async def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(_bearer)],
) -> dict:
    """
    FastAPI dependency. Verifies Firebase ID token.
    Returns decoded token dict with at least { 'uid': str }.
    Raises 401 if token is missing, expired, or invalid.
    """
    token = credentials.credentials
    try:
        decoded = auth.verify_id_token(token, check_revoked=True)
        return decoded
    except auth.RevokedIdTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token has been revoked. Please sign in again.",
        )
    except auth.ExpiredIdTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token has expired. Please sign in again.",
        )
    except auth.InvalidIdTokenError as exc:
        logger.warning("Invalid Firebase token: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
        )
    except Exception as exc:
        logger.error("Unexpected auth error: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Authentication service error.",
        )
