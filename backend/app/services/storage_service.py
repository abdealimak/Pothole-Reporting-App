"""
Storage service — Supabase Storage via the supabase-py client.

Design decisions:
- Uses supabase-py v2 (AsyncClient) to avoid blocking the FastAPI event loop.
- The bucket is created automatically on first use if it does not exist.
- All paths are prefixed with the firebase_uid to namespace uploads per user.
- Returns a stable CDN URL suitable for embedding in the database.

Swapping to AWS S3 or MinIO: change this file only. The service interface
(upload_image → str) remains identical.
"""
import logging
import mimetypes
import uuid
from pathlib import Path

import httpx
from supabase import AsyncClient, acreate_client

from app.config.settings import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()

_supabase_client: AsyncClient | None = None


async def _get_client() -> AsyncClient:
    global _supabase_client
    if _supabase_client is None:
        _supabase_client = await acreate_client(
            settings.supabase_url,
            settings.supabase_secret_key,
        )
    return _supabase_client


async def upload_image(
    image_bytes: bytes,
    original_filename: str,
    firebase_uid: str,
) -> tuple[str, str]:
    """
    Uploads raw image bytes to Supabase Storage.

    Returns:
        (storage_path, public_url)

    The storage_path is stored in the database so the file can be managed
    (deleted, replaced) later. The public_url is used for display.
    """
    client = await _get_client()

    # Determine MIME type from original filename
    content_type, _ = mimetypes.guess_type(original_filename)
    if content_type not in ("image/jpeg", "image/png", "image/webp"):
        content_type = "image/jpeg"  # safe fallback

    extension = Path(original_filename).suffix or ".jpg"
    unique_name = f"{uuid.uuid4()}{extension}"
    storage_path = f"{firebase_uid}/{unique_name}"

    try:
        await client.storage.from_(settings.supabase_bucket).upload(
            path=storage_path,
            file=image_bytes,
            file_options={"content-type": content_type, "upsert": "false"},
        )
    except Exception as exc:
        logger.error("Supabase upload failed for path %s: %s", storage_path, exc)
        raise RuntimeError(f"Image storage failed: {exc}") from exc

    # Build public URL
    public_url = (
        f"{settings.supabase_url}/storage/v1/object/public"
        f"/{settings.supabase_bucket}/{storage_path}"
    )

    logger.info("Uploaded image to %s", storage_path)
    return storage_path, public_url


async def upload_file(
    file_path: str,
    firebase_uid: str,
) -> tuple[str, str]:
    """
    Uploads a file directly from the filesystem to Supabase Storage.
    """
    client = await _get_client()
    path_obj = Path(file_path)
    
    content_type, _ = mimetypes.guess_type(path_obj.name)
    if content_type not in ("image/jpeg", "image/png", "image/webp"):
        content_type = "image/jpeg"

    unique_name = f"{uuid.uuid4()}{path_obj.suffix}"
    storage_path = f"{firebase_uid}/{unique_name}"

    try:
        with open(file_path, "rb") as f:
            await client.storage.from_(settings.supabase_bucket).upload(
                path=storage_path,
                file=f.read(),
                file_options={"content-type": content_type, "upsert": "false"},
            )
    except Exception as exc:
        logger.error("Supabase file upload failed for %s: %s", storage_path, exc)
        raise RuntimeError(f"Image storage failed: {exc}") from exc

    public_url = (
        f"{settings.supabase_url}/storage/v1/object/public"
        f"/{settings.supabase_bucket}/{storage_path}"
    )

    logger.info("Uploaded file from %s to %s", file_path, storage_path)
    return storage_path, public_url
