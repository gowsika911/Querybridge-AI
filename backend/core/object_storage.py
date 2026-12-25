"""Zero-dependency Cloudflare R2 (S3-compatible AWS SigV4) object storage client."""

from __future__ import annotations

import datetime as dt
import hashlib
import hmac
import os
import re
from typing import Iterable
from urllib.parse import quote, urlparse

import httpx

from backend.core.config import settings


def _r2_config() -> tuple[str, str, str, str]:
    endpoint = (os.getenv("R2_ENDPOINT_URL") or settings.r2_endpoint_url or "").strip().rstrip("/")
    account_id = (os.getenv("R2_ACCOUNT_ID") or settings.r2_account_id or "").strip()
    if not endpoint and account_id:
        endpoint = f"https://{account_id}.r2.cloudflarestorage.com"
    access_key = (os.getenv("R2_ACCESS_KEY_ID") or settings.r2_access_key_id or "").strip()
    secret_key = (os.getenv("R2_SECRET_ACCESS_KEY") or settings.r2_secret_access_key or "").strip()
    bucket = (os.getenv("R2_BUCKET_NAME") or settings.r2_bucket_name or "").strip()
    return endpoint, access_key, secret_key, bucket


def is_r2_configured() -> bool:
    """Return True when Cloudflare R2 endpoint, credentials, and bucket are all configured."""
    endpoint, access_key, secret_key, bucket = _r2_config()
    return bool(endpoint and access_key and secret_key and bucket)


def sanitize_object_key_part(name: str) -> str:
    """Normalize a filename or tenant ID into a safe S3/R2 object path segment."""
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", os.path.basename(name or "file"))
    return cleaned.strip("._") or "file"


def build_r2_object_key(prefix: str, company_id: str, user_id: str, filename: str, tag: str = "") -> str:
    """Build a deterministic tenant-isolated Cloudflare R2 object key."""
    cid = sanitize_object_key_part(company_id or "default")
    uid = sanitize_object_key_part(user_id or "anonymous")
    safe_fn = sanitize_object_key_part(filename)
    tag_part = f"{sanitize_object_key_part(tag)}_" if tag else ""
    return f"{prefix}/{cid}/{uid}/{tag_part}{safe_fn}"


def _hmac_sha256(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def _sign_r2_headers(
    method: str,
    url: str,
    payload: bytes,
    access_key: str,
    secret_key: str,
    extra_headers: dict[str, str] | None = None,
) -> dict[str, str]:
    """Compute AWS Signature Version 4 headers for Cloudflare R2 (region=auto, service=s3)."""
    parsed = urlparse(url)
    now = dt.datetime.now(dt.timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")
    region = "auto"
    service = "s3"

    payload_hash = hashlib.sha256(payload).hexdigest()
    headers_map: dict[str, str] = {
        "host": parsed.netloc,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
    }
    for k, v in (extra_headers or {}).items():
        headers_map[k.lower()] = v.strip()

    sorted_keys = sorted(headers_map.keys())
    canonical_headers = "".join(f"{k}:{headers_map[k]}\n" for k in sorted_keys)
    signed_headers = ";".join(sorted_keys)
    canonical_uri = quote(parsed.path or "/", safe="/-_.~")
    canonical_request = "\n".join([
        method.upper(),
        canonical_uri,
        parsed.query or "",
        canonical_headers,
        signed_headers,
        payload_hash,
    ])

    credential_scope = f"{date_stamp}/{region}/{service}/aws4_request"
    string_to_sign = "\n".join([
        "AWS4-HMAC-SHA256",
        amz_date,
        credential_scope,
        hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
    ])

    k_date = _hmac_sha256(("AWS4" + secret_key).encode("utf-8"), date_stamp)
    k_region = _hmac_sha256(k_date, region)
    k_service = _hmac_sha256(k_region, service)
    k_signing = _hmac_sha256(k_service, "aws4_request")
    signature = hmac.new(k_signing, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    headers_map["authorization"] = (
        f"AWS4-HMAC-SHA256 Credential={access_key}/{credential_scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )
    return headers_map


def _object_url(endpoint: str, bucket: str, object_key: str) -> str:
    clean_key = object_key.lstrip("/")
    return f"{endpoint}/{bucket}/{clean_key}"


def upload_bytes_to_r2(object_key: str, data: bytes, content_type: str = "application/octet-stream") -> str:
    """Upload raw bytes to Cloudflare R2 and return the stored object_key."""
    endpoint, access_key, secret_key, bucket = _r2_config()
    if not (endpoint and access_key and secret_key and bucket):
        raise RuntimeError("Cloudflare R2 is not configured.")
    url = _object_url(endpoint, bucket, object_key)
    headers = _sign_r2_headers(
        "PUT",
        url,
        data,
        access_key,
        secret_key,
        {"content-type": content_type or "application/octet-stream"},
    )
    resp = httpx.put(url, content=data, headers=headers, timeout=45.0)
    if resp.status_code not in (200, 201, 204):
        raise RuntimeError(f"Cloudflare R2 upload failed ({resp.status_code}).")
    return object_key


def download_bytes_from_r2(object_key: str) -> bytes:
    """Download object bytes from Cloudflare R2."""
    endpoint, access_key, secret_key, bucket = _r2_config()
    if not (endpoint and access_key and secret_key and bucket):
        raise RuntimeError("Cloudflare R2 is not configured.")
    url = _object_url(endpoint, bucket, object_key)
    headers = _sign_r2_headers("GET", url, b"", access_key, secret_key)
    resp = httpx.get(url, headers=headers, timeout=45.0)
    if resp.status_code == 404:
        raise FileNotFoundError(f"Object '{object_key}' not found in Cloudflare R2.")
    if resp.status_code >= 400:
        raise RuntimeError(f"Cloudflare R2 download failed ({resp.status_code}).")
    return resp.content


def delete_from_r2(object_key: str) -> bool:
    """Delete an object from Cloudflare R2 (returns True on success or 404)."""
    if not object_key or not is_r2_configured():
        return False
    endpoint, access_key, secret_key, bucket = _r2_config()
    url = _object_url(endpoint, bucket, object_key)
    headers = _sign_r2_headers("DELETE", url, b"", access_key, secret_key)
    try:
        resp = httpx.delete(url, headers=headers, timeout=20.0)
        return resp.status_code in (200, 204, 404)
    except Exception:
        return False


def delete_many_from_r2(object_keys: Iterable[str]) -> int:
    """Best-effort deletion of multiple objects from Cloudflare R2."""
    if not is_r2_configured():
        return 0
    deleted = 0
    for key in object_keys:
        if key and delete_from_r2(key):
            deleted += 1
    return deleted
