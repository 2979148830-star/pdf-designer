"""WeChat content-security integration for user supplied text and images.

CloudBase periodically writes a short-lived token into the container.  Using
that token keeps the Mini Program secret out of source code and environment
variables.  Local tests may supply ``PDF_TOOLBOX_WECHAT_ACCESS_TOKEN``.
"""

from __future__ import annotations

import os
import threading
import time
import uuid
from pathlib import Path
from typing import Any

import requests
from PIL import Image, ImageOps


DEFAULT_TOKEN_PATH = "/.tencentcloudbase/wx/cloudbase_access_token"
IMAGE_LIMIT = 10 * 1024 * 1024
SYNC_IMAGE_LIMIT = 1024 * 1024
SYNC_IMAGE_BOUNDS = (750, 1334)
SYNC_IMAGE_FALLBACK_BOUNDS = ((640, 1138), (540, 960), (420, 747))
WECHAT_API_ROOT = os.getenv("PDF_TOOLBOX_WECHAT_API_ROOT", "https://api.weixin.qq.com").rstrip("/")
TOKEN_REFRESH_MARGIN_SECONDS = 300


_token_lock = threading.Lock()
_cached_access_token = ""
_cached_access_token_expires_at = 0.0


class ContentSecurityError(Exception):
    def __init__(self, code: str, message: str, status: int = 503):
        super().__init__(message)
        self.code = code
        self.status = status


def content_security_required() -> bool:
    return os.getenv("PDF_TOOLBOX_CONTENT_SECURITY_REQUIRED", "").strip().lower() in {"1", "true", "yes"}


def _app_credentials() -> tuple[str, str] | None:
    appid = os.getenv("PDF_TOOLBOX_WECHAT_APPID", "").strip()
    secret = os.getenv("PDF_TOOLBOX_WECHAT_APPSECRET", "").strip()
    return (appid, secret) if appid and secret else None


def _stable_access_token() -> str:
    global _cached_access_token, _cached_access_token_expires_at

    now = time.time()
    if _cached_access_token and now < _cached_access_token_expires_at:
        return _cached_access_token

    credentials = _app_credentials()
    if credentials is None:
        return ""
    appid, secret = credentials

    with _token_lock:
        now = time.time()
        if _cached_access_token and now < _cached_access_token_expires_at:
            return _cached_access_token
        try:
            response = requests.post(
                f"{WECHAT_API_ROOT}/cgi-bin/stable_token",
                json={
                    "grant_type": "client_credential",
                    "appid": appid,
                    "secret": secret,
                    "force_refresh": False,
                },
                timeout=(5, 10),
            )
            response.raise_for_status()
            payload = response.json()
        except (requests.RequestException, OSError, ValueError) as exc:
            raise ContentSecurityError("CONTENT_SECURITY_UNAVAILABLE", "微信内容安全凭证获取失败，请稍后重试") from exc

        if not isinstance(payload, dict):
            raise ContentSecurityError("CONTENT_SECURITY_UNAVAILABLE", "微信内容安全凭证返回异常，请稍后重试")
        token = str(payload.get("access_token") or "").strip()
        if not token:
            raise ContentSecurityError("CONTENT_SECURITY_UNAVAILABLE", "微信内容安全凭证配置有误，请检查小程序密钥")
        try:
            expires_in = int(payload.get("expires_in") or 7200)
        except (TypeError, ValueError):
            expires_in = 7200
        _cached_access_token = token
        _cached_access_token_expires_at = now + max(60, expires_in - TOKEN_REFRESH_MARGIN_SECONDS)
        return token


def _credential() -> tuple[str, str] | None:
    explicit = os.getenv("PDF_TOOLBOX_WECHAT_ACCESS_TOKEN", "").strip()
    if explicit:
        return "access_token", explicit
    token_path = Path(os.getenv("PDF_TOOLBOX_WECHAT_TOKEN_PATH", DEFAULT_TOKEN_PATH))
    try:
        token = token_path.read_text(encoding="utf-8").strip()
    except OSError:
        token = ""
    if token:
        return "cloudbase_access_token", token
    stable_token = _stable_access_token()
    return ("access_token", stable_token) if stable_token else None


def content_security_configured() -> bool:
    if os.getenv("PDF_TOOLBOX_WECHAT_ACCESS_TOKEN", "").strip():
        return True
    token_path = Path(os.getenv("PDF_TOOLBOX_WECHAT_TOKEN_PATH", DEFAULT_TOKEN_PATH))
    try:
        if token_path.read_text(encoding="utf-8").strip():
            return True
    except OSError:
        pass
    return _app_credentials() is not None


def public_status() -> dict[str, Any]:
    import security_callback
    configured = content_security_configured()
    return {
        "enabled": content_security_required() or configured,
        "configured": configured,
        "callbackConfigured": security_callback.configured(),
        "available": configured and security_callback.configured(),
    }


def public_evidence(evidence: Any) -> dict[str, str]:
    """Expose processing state only; never disclose API verdict details."""
    source = evidence if isinstance(evidence, dict) else {}
    status = source.get("status")
    result = {"status": status if status in {"pass", "rejected", "development_skip", "not_applicable"} else "not_checked"}
    review = source.get("reviewStatus")
    if review in {"pass", "rejected", "pending"}:
        result["reviewStatus"] = review
    return result


def _errcode(payload: dict[str, Any]) -> int:
    value = payload.get("errcode")
    if isinstance(value, bool) or not isinstance(value, (int, str)):
        raise ContentSecurityError("CONTENT_SECURITY_UNAVAILABLE", "暂时无法处理，请稍后重试")
    try:
        return int(value)
    except ValueError as exc:
        raise ContentSecurityError("CONTENT_SECURITY_UNAVAILABLE", "暂时无法处理，请稍后重试") from exc


def _params() -> dict[str, str]:
    credential = _credential()
    if credential is None:
        raise ContentSecurityError("CONTENT_SECURITY_UNAVAILABLE", "内容安全服务暂未就绪，请稍后重试")
    return {credential[0]: credential[1]}


def _require_openid(openid: str) -> str:
    value = str(openid or "").strip()
    if not value:
        raise ContentSecurityError("WECHAT_IDENTITY_REQUIRED", "请在微信小程序内重新打开后再试", 401)
    return value


def _json_response(response: requests.Response) -> dict[str, Any]:
    try:
        payload = response.json()
    except ValueError as exc:
        raise ContentSecurityError("CONTENT_SECURITY_UNAVAILABLE", "内容安全服务返回异常，请稍后重试") from exc
    if not isinstance(payload, dict):
        raise ContentSecurityError("CONTENT_SECURITY_UNAVAILABLE", "内容安全服务返回异常，请稍后重试")
    return payload


def _prepare_sync_image(source: Path, work_dir: Path) -> Path:
    work_dir.mkdir(parents=True, exist_ok=True)
    destination = work_dir / f"security-{uuid.uuid4().hex}.jpg"
    with Image.open(source) as image:
        image = ImageOps.exif_transpose(image)
        image.seek(0)
        for bounds in (SYNC_IMAGE_BOUNDS, *SYNC_IMAGE_FALLBACK_BOUNDS):
            converted = image.convert("RGB")
            converted.thumbnail(bounds)
            for quality in (82, 72, 62, 52, 42, 32):
                converted.save(destination, format="JPEG", quality=quality, optimize=True, progressive=True)
                if destination.stat().st_size <= SYNC_IMAGE_LIMIT:
                    return destination
            converted.close()
    raise ContentSecurityError("CONTENT_SECURITY_IMAGE_TOO_LARGE", "图片无法生成安全检测样本，请更换图片", 422)


def _post_json(path: str, payload: dict[str, Any]) -> dict[str, Any]:
    try:
        response = requests.post(
            f"{WECHAT_API_ROOT}{path}",
            params=_params(),
            json=payload,
            timeout=(5, 10),
        )
        response.raise_for_status()
    except (requests.RequestException, OSError) as exc:
        raise ContentSecurityError("CONTENT_SECURITY_UNAVAILABLE", "内容安全服务暂时不可用，请稍后重试") from exc
    return _json_response(response)


def check_text(content: str, openid: str, scene: int = 1) -> dict[str, Any]:
    text = " ".join(str(content or "").split())
    if not text:
        return {"status": "not_applicable", "provider": "wechat", "api": "msgSecCheck"}
    if len(text) > 2500:
        raise ContentSecurityError("CONTENT_SECURITY_TEXT_TOO_LONG", "待检测文字不能超过2500字", 422)
    if not content_security_required() and not content_security_configured():
        return {"status": "development_skip", "provider": "wechat", "api": "msgSecCheck"}

    payload = _post_json("/wxa/msg_sec_check", {
        "openid": _require_openid(openid),
        "scene": int(scene),
        "version": 2,
        "content": text,
    })
    errcode = _errcode(payload)
    result = payload.get("result") if isinstance(payload.get("result"), dict) else {}
    suggest = str(result.get("suggest") or "")
    evidence = {
        "status": "pass" if errcode == 0 and suggest == "pass" else "rejected",
        "provider": "wechat",
        "api": "msgSecCheck",
        "errcode": errcode,
        "errmsg": str(payload.get("errmsg") or ""),
        "suggest": suggest,
        "label": result.get("label"),
        "traceId": str(payload.get("trace_id") or ""),
    }
    if errcode == 87014 or (errcode == 0 and suggest in {"risky", "review"}):
        raise ContentSecurityError("CONTENT_SECURITY_REJECTED", "内容含违规信息，请修改后重试", 422)
    if errcode != 0 or suggest != "pass":
        raise ContentSecurityError("CONTENT_SECURITY_UNAVAILABLE", "文字内容安全检测失败，请稍后重试")
    return evidence


def check_image(source: Path, openid: str, media_url: str, work_dir: Path) -> dict[str, Any]:
    if source.stat().st_size > IMAGE_LIMIT:
        raise ContentSecurityError("CONTENT_SECURITY_IMAGE_TOO_LARGE", "单张图片不能超过10MB", 413)
    if not content_security_required() and not content_security_configured():
        return {
            "status": "development_skip",
            "provider": "wechat",
            "imgSecCheck": {"api": "imgSecCheck", "status": "development_skip"},
            "mediaCheckAsync": {"api": "mediaCheckAsync", "status": "development_skip"},
        }

    user_openid = _require_openid(openid)
    if content_security_required():
        import security_callback
        if not security_callback.configured():
            raise ContentSecurityError("CONTENT_SECURITY_UNAVAILABLE", "图片处理服务暂未就绪，请稍后重试")
    scan_image = _prepare_sync_image(source, work_dir)
    try:
        try:
            with scan_image.open("rb") as media:
                response = requests.post(
                    f"{WECHAT_API_ROOT}/wxa/img_sec_check",
                    params=_params(),
                    files={"media": (scan_image.name, media, "image/jpeg")},
                    timeout=(5, 10),
                )
                response.raise_for_status()
        except (requests.RequestException, OSError) as exc:
            raise ContentSecurityError("CONTENT_SECURITY_UNAVAILABLE", "图片内容安全检测暂时不可用，请稍后重试") from exc
        sync_payload = _json_response(response)
    finally:
        try:
            scan_image.unlink()
        except OSError:
            pass

    sync_errcode = _errcode(sync_payload)
    if sync_errcode == 87014:
        raise ContentSecurityError("CONTENT_SECURITY_REJECTED", "内容含违规信息，请更换后重试", 422)
    if sync_errcode != 0:
        raise ContentSecurityError("CONTENT_SECURITY_UNAVAILABLE", "图片内容安全检测失败，请稍后重试")
    if not media_url:
        raise ContentSecurityError("CONTENT_SECURITY_UNAVAILABLE", "图片安全检测地址生成失败，请稍后重试")

    async_payload = _post_json("/wxa/media_check_async", {
        "media_url": media_url,
        "media_type": 2,
        "version": 2,
        "scene": 1,
        "openid": user_openid,
    })
    async_errcode = _errcode(async_payload)
    if async_errcode == 87014:
        raise ContentSecurityError("CONTENT_SECURITY_REJECTED", "内容含违规信息，请更换后重试", 422)
    if async_errcode != 0 or not str(async_payload.get("trace_id") or "").strip():
        raise ContentSecurityError("CONTENT_SECURITY_UNAVAILABLE", "多媒体内容安全检测提交失败，请稍后重试")
    return {
        "status": "pass",
        "provider": "wechat",
        "imgSecCheck": {
            "api": "imgSecCheck",
            "status": "pass",
            "errcode": sync_errcode,
            "errmsg": str(sync_payload.get("errmsg") or ""),
        },
        "mediaCheckAsync": {
            "api": "mediaCheckAsync",
            "status": "submitted",
            "errcode": async_errcode,
            "errmsg": str(async_payload.get("errmsg") or ""),
            "traceId": str(async_payload.get("trace_id") or ""),
        },
    }
