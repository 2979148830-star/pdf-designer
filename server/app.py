import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import sqlite3
import threading
import time
import uuid
from functools import wraps
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlparse

import fitz
import requests
from background import BoundedExecutor
import security_callback
import capabilities
from content_security import (
    ContentSecurityError,
    check_image,
    check_text,
    content_security_configured,
    content_security_required,
    public_evidence,
    public_status as content_security_status,
)
from flask import Flask, g, jsonify, request, send_file
from PIL import Image
from processors import ProcessingError, process_tool
from image_processing import IMAGE_TOOL_NAMES, BATCH_TOOLS, MAX_IMAGE_PIXELS, MODEL_DIR
from qcloud_cos import CosConfig, CosS3Client
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.exceptions import HTTPException


ROOT = Path(__file__).resolve().parent
DATA_DIR = Path(os.getenv("PDF_TOOLBOX_DATA_DIR", ROOT / "data")).resolve()
DB_DIR = Path(os.getenv("PDF_TOOLBOX_DB_DIR", DATA_DIR)).resolve()
WORK_DIR = Path(os.getenv("PDF_TOOLBOX_WORK_DIR", DATA_DIR / "work")).resolve()
CLOUD_MOUNT_ROOT = Path(os.getenv("PDF_TOOLBOX_CLOUD_MOUNT_ROOT", DATA_DIR)).resolve()
CLOUD_FILE_PREFIX = os.getenv("PDF_TOOLBOX_CLOUD_FILE_PREFIX", "").strip().rstrip("/")
COS_BUCKET = os.getenv("PDF_TOOLBOX_COS_BUCKET", "").strip()
COS_REGION = os.getenv("PDF_TOOLBOX_COS_REGION", "").strip()
COS_PREFIX = os.getenv("PDF_TOOLBOX_COS_PREFIX", "pdf-toolbox").strip().strip("/")
COS_SECRET_ID = os.getenv("TENCENTCLOUD_SECRETID", "").strip()
COS_SECRET_KEY = os.getenv("TENCENTCLOUD_SECRETKEY", "").strip()
UPLOAD_DIR = DATA_DIR / "uploads"
RESULT_DIR = DATA_DIR / "results"
THUMB_DIR = DATA_DIR / "thumbnails"
FEEDBACK_DIR = DATA_DIR / "feedback"
STATE_DIR = DATA_DIR / "state"
FILE_STATE_DIR = STATE_DIR / "files"
TASK_STATE_DIR = STATE_DIR / "tasks"
SECURITY_STATE_DIR = STATE_DIR / "security"
security_event_lock = threading.RLock()
DB_PATH = DB_DIR / "toolbox.sqlite3"
MAX_FILE_SIZE = 50 * 1024 * 1024
MAX_FILES_PER_TASK = int(os.getenv("PDF_TOOLBOX_MAX_FILES_PER_TASK", "20"))
MAX_IMAGES_TO_PDF = 30
MAX_TASK_INPUT_SIZE = int(os.getenv("PDF_TOOLBOX_MAX_TASK_INPUT_SIZE", str(150 * 1024 * 1024)))
MAX_PDF_PAGES = int(os.getenv("PDF_TOOLBOX_MAX_PDF_PAGES", "200"))
MAX_ACTIVE_TASKS_PER_OWNER = int(os.getenv("PDF_TOOLBOX_MAX_ACTIVE_TASKS_PER_OWNER", "3"))
MAX_SIGNATURE_IMAGES = 6
MAX_TEXT_WATERMARKS = 6
FILE_TTL_SECONDS = int(os.getenv("PDF_TOOLBOX_FILE_TTL", "86400"))
FEEDBACK_TTL_SECONDS = int(os.getenv("PDF_TOOLBOX_FEEDBACK_TTL", str(30 * 86400)))
WORKERS = max(1, min(2, int(os.getenv("PDF_TOOLBOX_WORKERS", "1"))))
ALLOWED_TOOLS = {
    "word-to-pdf", "pdf-to-word", "image-to-pdf", "pdf-to-image", "excel-to-pdf", "ppt-to-pdf",
    "pdf-merge", "pdf-split", "extract-pages", "delete-pages", "compress-pdf", "page-width",
    "page-sort", "page-merge", "page-split", "page-crop", "page-rotate", "watermark", "text-watermark",
    "page-decoration", "signature", "encrypt-pdf", "decrypt-pdf", "change-password", "pdf-permissions",
    "clear-metadata", "pdf-to-long-image", "pdf-to-a4", "insert-blank-pages", "duplicate-pages",
    "ocr-pdf", "searchable-pdf", "extract-text",
}
ALLOWED_TOOLS.update(IMAGE_TOOL_NAMES)
IMAGE_EXTENSIONS = {"jpg", "jpeg", "png", "webp"}
SENSITIVE_PARAM_TOOLS = {"encrypt-pdf", "decrypt-pdf", "change-password", "pdf-permissions"}
SENSITIVE_PARAM_KEYS = {"password", "currentPassword", "newPassword"}
FEEDBACK_TYPES = {"功能异常", "转换效果", "功能建议", "界面问题", "其他"}
FEEDBACK_PERSONAL_INFO = re.compile(
    r"(?<!\d)(?:1[3-9]\d{9}|\d{17}[\dXx]|\d{16,19})(?!\d)|"
    r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|"
    r"(?:微信(?:号|账号)?|QQ(?:号|账号)?|密码|银行卡(?:号)?|身份证(?:号)?)\s*[:：=]\s*\S+",
    re.IGNORECASE,
)
ANALYTICS_EVENTS = {
    "app_launch", "home_view", "tool_click", "file_select", "file_remove", "task_submit", "task_success",
    "task_fail", "result_preview", "result_save", "result_share", "ad_request", "ad_load", "ad_show",
    "ad_close", "ad_error", "reward_granted", "feedback_submit",
}


def analytics_payload(payload: dict) -> dict:
    """Store known operational fields only, never arbitrary user input."""
    source = payload.get("params") if isinstance(payload.get("params"), dict) else {}
    params = {}
    enums = {
        "toolType": ALLOWED_TOOLS | {"feedback"},
        "fileType": {"pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "wps", "jpg", "jpeg", "png", "webp", "txt", "zip"},
        "status": {"pending", "processing", "success", "failed", "submitted", "cancelled"},
        "adType": {"banner", "rewarded", "interstitial"},
    }
    for key, choices in enums.items():
        value = source.get(key)
        if isinstance(value, str) and value in choices:
            params[key] = value
    for key in ("fileSize", "duration"):
        value = source.get(key)
        if isinstance(value, (int, float)) and not isinstance(value, bool) and 0 <= value <= 10**12:
            params[key] = value
    for key, pattern in (("taskId", r"[a-f0-9]{32}"), ("errorCode", r"[A-Z_]{2,64}")):
        value = source.get(key)
        if isinstance(value, str) and re.fullmatch(pattern, value):
            params[key] = value
    return {"eventName": str(payload.get("eventName") or ""), "params": params}


ALLOWED_CLOUD_FILE_HOST_SUFFIXES = (
    ".tcb.qcloud.la",
    ".tcloudbaseapp.com",
    ".myqcloud.com",
)

for directory in (DATA_DIR, DB_DIR, WORK_DIR, UPLOAD_DIR, RESULT_DIR, THUMB_DIR, FEEDBACK_DIR, FILE_STATE_DIR, TASK_STATE_DIR, SECURITY_STATE_DIR):
    directory.mkdir(parents=True, exist_ok=True)

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = MAX_FILE_SIZE + 1024 * 1024
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1, x_port=1)
cleanup_lock = threading.Lock()
processor_event = threading.Event()
processor_lock = threading.Lock()
thumbnail_slots = threading.BoundedSemaphore(2)
thumbnail_locks = [threading.Lock() for _ in range(32)]
registration_pool = BoundedExecutor(workers=2, queued=8)
processor_threads: list[threading.Thread] = []
rate_limit_lock = threading.Lock()
rate_limit_windows: dict[str, list[float]] = {}
cos_client_lock = threading.Lock()
_cos_client: CosS3Client | None = None
registration_event_lock = threading.Lock()
registration_events: dict[str, threading.Event] = {}
task_secret_lock = threading.Lock()
# Passwords are held only in this process while the task is pending/processing.
# They are never written to SQLite, state snapshots, analytics, or object storage.
task_secret_params: dict[str, dict[str, str]] = {}

FILE_COLUMNS = (
    "id", "owner", "name", "extension", "path", "size", "page_count", "metadata", "created_at", "expires_at",
)
TASK_COLUMNS = (
    "id", "owner", "client_task_id", "tool_type", "source_file_ids", "source_name", "file_type", "file_size",
    "params", "status", "progress", "output_size", "result_path", "result_name", "result_mime",
    "result_cloud_file_id", "result_files", "page_count", "error_code", "error_message", "created_at", "started_at", "completed_at",
    "expires_at",
)


def object_storage_active() -> bool:
    return bool(COS_BUCKET and COS_REGION and COS_SECRET_ID and COS_SECRET_KEY)


def object_storage_client() -> CosS3Client:
    global _cos_client
    if not object_storage_active():
        raise RuntimeError("COS API 持久化未配置")
    if _cos_client is None:
        with cos_client_lock:
            if _cos_client is None:
                config = CosConfig(
                    Region=COS_REGION,
                    SecretId=COS_SECRET_ID,
                    SecretKey=COS_SECRET_KEY,
                    Scheme="https",
                    Timeout=45,
                )
                _cos_client = CosS3Client(config)
    return _cos_client


def managed_object_key(relative: str) -> str:
    normalized = relative.replace("\\", "/")
    is_prefix = normalized.endswith("/")
    cleaned = normalized.strip("/")
    if not cleaned or any(part in {"", ".", ".."} for part in cleaned.split("/")):
        raise ValueError("对象存储路径无效")
    key = f"{COS_PREFIX}/{cleaned}" if COS_PREFIX else cleaned
    return f"{key}/" if is_prefix else key


def object_key_for_path(path_value: str | Path) -> str:
    path = Path(path_value).resolve()
    relative = path.relative_to(DATA_DIR).as_posix()
    return managed_object_key(relative)


def upload_object(path_value: str | Path, key: str | None = None) -> str:
    path = Path(path_value)
    object_key = key or object_key_for_path(path)
    object_storage_client().upload_file(Bucket=COS_BUCKET, LocalFilePath=str(path), Key=object_key)
    return object_key


def presigned_object_url(object_key: str, expires: int = 1800) -> str:
    if not object_key or not object_storage_active():
        return ""
    return object_storage_client().get_presigned_url(
        Bucket=COS_BUCKET,
        Key=object_key,
        Method="GET",
        Expired=expires,
    )


def download_object(key: str, destination: str | Path) -> Path:
    target = Path(destination)
    target.parent.mkdir(parents=True, exist_ok=True)
    response = object_storage_client().get_object(Bucket=COS_BUCKET, Key=key)
    response["Body"].get_stream_to_file(str(target))
    return target


def delete_object(key: str) -> None:
    if object_storage_active():
        object_storage_client().delete_object(Bucket=COS_BUCKET, Key=key)


def delete_object_prefix(prefix: str) -> None:
    if not object_storage_active():
        return
    client = object_storage_client()
    marker = ""
    while True:
        response = client.list_objects(Bucket=COS_BUCKET, Prefix=prefix, Marker=marker)
        keys = [item["Key"] for item in response.get("Contents", []) if item.get("Key")]
        if keys:
            client.delete_objects(Bucket=COS_BUCKET, Delete={"Object": [{"Key": key} for key in keys], "Quiet": "true"})
        truncated = str(response.get("IsTruncated", "false")).lower() == "true"
        if not truncated:
            break
        marker = response.get("NextMarker") or (keys[-1] if keys else "")
        if not marker:
            break


def restore_managed_state() -> None:
    if not object_storage_active():
        return
    prefix = managed_object_key("state/")
    client = object_storage_client()
    marker = ""
    while True:
        response = client.list_objects(Bucket=COS_BUCKET, Prefix=prefix, Marker=marker)
        keys = [item["Key"] for item in response.get("Contents", []) if item.get("Key")]
        for key in keys:
            relative = key[len(COS_PREFIX) + 1:] if COS_PREFIX else key
            target = (DATA_DIR / relative).resolve()
            try:
                target.relative_to(DATA_DIR)
            except ValueError:
                continue
            download_object(key, target)
        truncated = str(response.get("IsTruncated", "false")).lower() == "true"
        if not truncated:
            break
        marker = response.get("NextMarker") or (keys[-1] if keys else "")
        if not marker:
            break


def database() -> sqlite3.Connection:
    connection = sqlite3.connect(DB_PATH, timeout=30)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA busy_timeout=30000")
    return connection


def state_path(kind: str, record_id: str) -> Path:
    folder = FILE_STATE_DIR if kind == "files" else TASK_STATE_DIR
    return folder / f"{record_id}.json"


def persist_record(kind: str, row: sqlite3.Row | dict[str, Any]) -> None:
    record = dict(row)
    if kind == "tasks" and str(record.get("tool_type") or "") in SENSITIVE_PARAM_TOOLS:
        try:
            safe_params = json.loads(record.get("params") or "{}")
        except (TypeError, ValueError):
            safe_params = {}
        for key in SENSITIVE_PARAM_KEYS:
            safe_params.pop(key, None)
        record["params"] = json.dumps(safe_params, ensure_ascii=False, separators=(",", ":"))
    target = state_path(kind, str(record["id"]))
    temporary = target.with_suffix(f".{threading.get_ident()}.tmp")
    temporary.write_text(json.dumps(record, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(temporary, target)
    if object_storage_active():
        upload_object(target)


def remove_record(kind: str, record_id: str) -> None:
    target = state_path(kind, record_id)
    safe_remove(str(target))
    if object_storage_active():
        delete_object(object_key_for_path(target))


def restore_records(kind: str, columns: tuple[str, ...]) -> None:
    folder = FILE_STATE_DIR if kind == "files" else TASK_STATE_DIR
    placeholders = ",".join("?" for _ in columns)
    names = ",".join(columns)
    with database() as connection:
        for path in folder.glob("*.json"):
            try:
                record = json.loads(path.read_text(encoding="utf-8"))
                values = [record.get(column) for column in columns]
                connection.execute(f"INSERT OR REPLACE INTO {kind}({names}) VALUES({placeholders})", values)
            except Exception:
                app.logger.warning("Ignoring invalid state record %s", path, exc_info=True)


def init_database() -> None:
    with database() as connection:
        connection.executescript(
            """
            PRAGMA journal_mode=DELETE;
            PRAGMA synchronous=FULL;
            CREATE TABLE IF NOT EXISTS files (
              id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, extension TEXT NOT NULL,
              path TEXT NOT NULL, size INTEGER NOT NULL, page_count INTEGER NOT NULL DEFAULT 0,
              metadata TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS tasks (
              id TEXT PRIMARY KEY, owner TEXT NOT NULL, client_task_id TEXT, tool_type TEXT NOT NULL,
              source_file_ids TEXT NOT NULL, source_name TEXT NOT NULL, file_type TEXT NOT NULL,
              file_size INTEGER NOT NULL, params TEXT NOT NULL, status TEXT NOT NULL, progress INTEGER NOT NULL,
              output_size INTEGER NOT NULL DEFAULT 0, result_path TEXT, result_name TEXT, result_mime TEXT,
              result_cloud_file_id TEXT, result_files TEXT,
              page_count INTEGER NOT NULL DEFAULT 0, error_code TEXT, error_message TEXT,
              created_at INTEGER NOT NULL, started_at INTEGER, completed_at INTEGER, expires_at INTEGER NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS idx_task_idempotency ON tasks(owner, client_task_id) WHERE client_task_id IS NOT NULL;
            CREATE INDEX IF NOT EXISTS idx_tasks_owner_created ON tasks(owner, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_files_expiry ON files(expires_at);
            CREATE INDEX IF NOT EXISTS idx_tasks_expiry ON tasks(expires_at);
            CREATE TABLE IF NOT EXISTS analytics (
              id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, event_name TEXT NOT NULL,
              payload TEXT NOT NULL, created_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS feedback (
              id INTEGER PRIMARY KEY AUTOINCREMENT, feedback_id TEXT UNIQUE NOT NULL, owner TEXT NOT NULL,
              feedback_type TEXT NOT NULL, description TEXT NOT NULL, contact TEXT NOT NULL DEFAULT '',
              client_version TEXT NOT NULL DEFAULT '', screenshot_count INTEGER NOT NULL DEFAULT 0,
              created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'open'
            );
            """
        )
        task_columns = {row["name"] for row in connection.execute("PRAGMA table_info(tasks)").fetchall()}
        if "result_cloud_file_id" not in task_columns:
            connection.execute("ALTER TABLE tasks ADD COLUMN result_cloud_file_id TEXT")
        if "result_files" not in task_columns:
            connection.execute("ALTER TABLE tasks ADD COLUMN result_files TEXT")
        migrate_review_data = connection.execute("PRAGMA user_version").fetchone()[0] < 18
        if migrate_review_data:
            # Remove legacy collection once; future writes use the new whitelist.
            connection.execute("UPDATE feedback SET contact='', screenshot_count=0 WHERE contact<>'' OR screenshot_count<>0")
            for row in connection.execute("SELECT id, description FROM feedback").fetchall():
                if FEEDBACK_PERSONAL_INFO.search(row["description"]):
                    connection.execute("UPDATE feedback SET description=? WHERE id=?", ("历史反馈包含个人信息，内容已清除", row["id"]))
            for row in connection.execute("SELECT id, event_name, payload FROM analytics").fetchall():
                try:
                    old_payload = json.loads(row["payload"])
                    safe = analytics_payload(old_payload if isinstance(old_payload, dict) else {})
                    safe["eventName"] = row["event_name"] if row["event_name"] in ANALYTICS_EVENTS else "legacy_event"
                except (ValueError, TypeError):
                    safe = {"eventName": "legacy_event", "params": {}}
                connection.execute("UPDATE analytics SET event_name=?, payload=? WHERE id=?", (safe["eventName"], json.dumps(safe, ensure_ascii=False), row["id"]))
    # Only legacy screenshot folders inside this dedicated directory are removed.
    if migrate_review_data:
        for path in FEEDBACK_DIR.iterdir():
            if path.is_symlink() or not path.is_dir():
                continue
            resolved = path.resolve()
            if FEEDBACK_DIR.resolve() in resolved.parents:
                shutil.rmtree(resolved)
        with database() as connection:
            connection.execute("PRAGMA user_version=18")
    restore_records("files", FILE_COLUMNS)
    restore_records("tasks", TASK_COLUMNS)
    with database() as connection:
        # Temporary upload URLs are deliberately not persisted. Interrupted
        # registrations must become retryable failures instead of polling forever.
        for row in connection.execute("SELECT * FROM files").fetchall():
            metadata = json.loads(row["metadata"] or "{}")
            if metadata.get("registrationStatus") == "pending":
                metadata.update(registrationStatus="failed", registrationErrorCode="REGISTRATION_INTERRUPTED",
                                registrationErrorMessage="服务重启中断了文件读取，请移除后重新选择文件")
                connection.execute("UPDATE files SET metadata=? WHERE id=?", (json.dumps(metadata, ensure_ascii=False), row["id"]))
                recovered = dict(row)
                recovered["metadata"] = json.dumps(metadata, ensure_ascii=False)
                persist_record("files", recovered)
        interrupted = connection.execute("SELECT * FROM tasks WHERE status='processing'").fetchall()
        connection.execute("UPDATE tasks SET status='pending', progress=5, started_at=NULL WHERE status='processing'")
        for row in interrupted:
            recovered = dict(row)
            recovered.update({"status": "pending", "progress": 5, "started_at": None})
            persist_record("tasks", recovered)


def secret_key() -> bytes:
    configured = os.getenv("PDF_TOOLBOX_SECRET")
    if configured:
        return configured.encode("utf-8")
    path = DATA_DIR / ".secret"
    object_key = managed_object_key("state/.secret")
    if object_storage_active() and not path.exists():
        try:
            download_object(object_key, path)
        except Exception:
            app.logger.info("No persisted application secret found; creating one")
    if not path.exists():
        path.write_text(secrets.token_urlsafe(48), encoding="utf-8")
        if object_storage_active():
            upload_object(path, object_key)
    return path.read_text(encoding="utf-8").strip().encode("utf-8")


SECRET = secret_key()


def b64encode(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode("ascii").rstrip("=")


def b64decode(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def issue_token(owner: str) -> str:
    payload = json.dumps({"sub": owner, "exp": int(time.time()) + 7 * 86400}, separators=(",", ":")).encode("utf-8")
    signature = hmac.new(SECRET, payload, hashlib.sha256).digest()
    return f"{b64encode(payload)}.{b64encode(signature)}"


def parse_token(token: str) -> str:
    try:
        payload_part, signature_part = token.split(".", 1)
        payload = b64decode(payload_part)
        signature = b64decode(signature_part)
        expected = hmac.new(SECRET, payload, hashlib.sha256).digest()
        if not hmac.compare_digest(signature, expected):
            raise ValueError("signature")
        decoded = json.loads(payload)
        if int(decoded["exp"]) < int(time.time()):
            raise ValueError("expired")
        return str(decoded["sub"])
    except Exception as exc:
        raise PermissionError("无效或已过期的访问令牌") from exc


def token_from_request() -> str:
    header = request.headers.get("Authorization", "")
    if header.startswith("Bearer "):
        return header[7:]
    return request.args.get("access_token", "")


def require_auth(function):
    @wraps(function)
    def wrapped(*args, **kwargs):
        try:
            g.owner = parse_token(token_from_request())
        except PermissionError as exc:
            return error_response("UNAUTHORIZED", str(exc), 401)
        return function(*args, **kwargs)

    return wrapped


def success_response(data: Any = None, status: int = 200):
    return jsonify({"success": True, "data": data if data is not None else {}}), status


def error_response(code: str, message: str, status: int = 400):
    return jsonify({"success": False, "error": {"code": code, "message": message}}), status


def format_size(value: int) -> str:
    if value < 1024:
        return f"{value}B"
    if value < 1024 * 1024:
        return f"{value / 1024:.1f}KB"
    return f"{value / 1024 / 1024:.2f}MB"


def format_time(timestamp_ms: int) -> str:
    return time.strftime("%Y-%m-%d %H:%M", time.localtime(timestamp_ms / 1000))


def result_files_from_row(row: sqlite3.Row | dict[str, Any]) -> list[dict[str, Any]]:
    keys = set(row.keys())
    raw = row["result_files"] if "result_files" in keys else None
    files: list[dict[str, Any]] = []
    if raw:
        try:
            parsed = json.loads(raw) if isinstance(raw, str) else raw
            if isinstance(parsed, list):
                files = [dict(item) for item in parsed if isinstance(item, dict)]
        except (TypeError, ValueError, json.JSONDecodeError):
            files = []
    if not files and row["result_path"]:
        files = [{
            "path": row["result_path"],
            "name": row["result_name"] or "result.bin",
            "mime": row["result_mime"] or "application/octet-stream",
            "size": row["output_size"] or 0,
            "pageCount": row["page_count"] or 0,
            "cloudFileId": row["result_cloud_file_id"] or "",
        }]
    return files


def public_result_files(row: sqlite3.Row | dict[str, Any]) -> list[dict[str, Any]]:
    return [{
        "index": index,
        "name": str(item.get("name") or f"result-{index + 1}.bin"),
        "mime": str(item.get("mime") or "application/octet-stream"),
        "size": int(item.get("size") or 0),
        "sizeText": format_size(int(item.get("size") or 0)),
        "pageCount": int(item.get("pageCount") or 0),
    } for index, item in enumerate(result_files_from_row(row))]


def task_dict(row: sqlite3.Row) -> dict[str, Any]:
    status_text = {"pending": "等待处理", "processing": "处理中", "success": "已完成", "failed": "失败"}.get(row["status"], row["status"])
    result_files = public_result_files(row)
    return {
        "id": row["id"], "taskId": row["id"], "toolType": row["tool_type"], "toolKey": row["tool_type"],
        "toolName": tool_name(row["tool_type"]), "sourceFileName": row["source_name"], "sourceName": row["source_name"],
        "fileType": row["file_type"], "fileSize": row["file_size"], "sizeText": format_size(row["file_size"]),
        "outputSize": row["output_size"], "outputSizeText": format_size(row["output_size"]),
        "status": row["status"], "statusText": status_text, "progress": row["progress"],
        "createdAt": row["created_at"], "createdTime": format_time(row["created_at"]),
        "startedAt": row["started_at"] or 0, "completedAt": row["completed_at"] or 0,
        "duration": (row["completed_at"] or 0) - (row["started_at"] or 0) if row["completed_at"] and row["started_at"] else 0,
        "errorCode": row["error_code"] or "", "errorMessage": row["error_message"] or "",
        "resultName": row["result_name"] or "", "resultMime": row["result_mime"] or "",
        "resultCount": len(result_files), "resultFiles": result_files,
        "pageCount": row["page_count"], "expiresAt": row["expires_at"],
    }


def tool_name(tool_type: str) -> str:
    if tool_type in IMAGE_TOOL_NAMES:
        return IMAGE_TOOL_NAMES[tool_type]
    names = {
        "word-to-pdf": "Word转PDF", "pdf-to-word": "PDF转Word", "image-to-pdf": "图片转PDF",
        "pdf-to-image": "PDF转图片", "excel-to-pdf": "Excel转PDF", "ppt-to-pdf": "PPT转PDF",
        "pdf-merge": "PDF合并", "pdf-split": "PDF拆分", "extract-pages": "提取页面",
        "delete-pages": "删除页面", "compress-pdf": "压缩PDF", "page-width": "统一页面宽度",
        "page-sort": "调整页面顺序", "page-merge": "页面拼版", "page-split": "页面切分",
        "page-crop": "页面裁剪", "page-rotate": "页面旋转", "watermark": "图片水印",
        "text-watermark": "文字水印",
        "page-decoration": "页码页眉页脚", "signature": "手写签名",
        "encrypt-pdf": "PDF加密", "decrypt-pdf": "PDF解密", "change-password": "修改PDF密码",
        "pdf-permissions": "PDF权限设置", "clear-metadata": "清除PDF隐私信息",
        "pdf-to-long-image": "PDF转长图", "pdf-to-a4": "PDF调整为A4",
        "insert-blank-pages": "插入空白页", "duplicate-pages": "复制页面",
        "ocr-pdf": "OCR文字识别", "searchable-pdf": "扫描PDF转可搜索PDF", "extract-text": "PDF提取文字",
    }
    return names.get(tool_type, tool_type)


def safe_remove(path_value: str | None) -> None:
    if not path_value:
        return
    path = Path(path_value)
    try:
        if path.is_dir():
            shutil.rmtree(path)
        elif path.exists():
            path.unlink()
    except OSError:
        pass


def cloud_file_parts(cloud_file_id: str) -> tuple[str, str]:
    parsed = urlparse(cloud_file_id)
    relative = parsed.path.lstrip("/")
    parts = Path(relative).parts
    if parsed.scheme != "cloud" or not parsed.netloc or not relative or any(part in {"", ".", ".."} for part in parts):
        raise ProcessingError("云存储文件标识无效")
    return f"cloud://{parsed.netloc}", relative.replace("\\", "/")


def mounted_cloud_path(cloud_file_id: str) -> Path:
    _prefix, relative = cloud_file_parts(cloud_file_id)
    candidate = (CLOUD_MOUNT_ROOT / relative).resolve()
    try:
        candidate.relative_to(CLOUD_MOUNT_ROOT)
    except ValueError as exc:
        raise ProcessingError("云存储文件路径越界") from exc
    return candidate


def cloud_id_for_path(path_value: str | Path, prefix: str = "") -> str:
    path = Path(path_value).resolve()
    root = (prefix or CLOUD_FILE_PREFIX).rstrip("/")
    if not root:
        return ""
    if object_storage_active():
        try:
            return f"{root}/{object_key_for_path(path)}"
        except ValueError:
            return ""
    try:
        relative = path.relative_to(CLOUD_MOUNT_ROOT).as_posix()
    except ValueError:
        return ""
    return f"{root}/{relative}"


def cloud_storage_active() -> bool:
    configured = os.getenv("PDF_TOOLBOX_CLOUD_STORAGE", "").strip().lower()
    if configured in {"1", "true", "yes"}:
        return True
    return object_storage_active() or (CLOUD_MOUNT_ROOT.exists() and os.path.ismount(CLOUD_MOUNT_ROOT))


def persist_managed_file(path_value: str | Path) -> str:
    if object_storage_active():
        return upload_object(path_value)
    return ""


def ensure_managed_file(path_value: str | Path, object_key: str = "") -> Path:
    path = Path(path_value)
    if path.exists():
        return path
    if object_storage_active():
        key = object_key or object_key_for_path(path)
        return download_object(key, path)
    return path


def remove_managed_file(path_value: str | Path | None) -> None:
    if not path_value:
        return
    path = Path(path_value)
    if object_storage_active():
        try:
            delete_object(object_key_for_path(path))
        except (ValueError, RuntimeError):
            pass
    safe_remove(str(path))


def persist_thumbnails(file_id: str) -> None:
    if not object_storage_active():
        return
    folder = THUMB_DIR / file_id
    for thumbnail in folder.glob("*.jpg"):
        upload_object(thumbnail)


def ensure_source_file(row: sqlite3.Row) -> Path:
    metadata = json.loads(row["metadata"] or "{}")
    return ensure_managed_file(row["path"], str(metadata.get("objectKey") or ""))


def object_key_from_cloud_id(cloud_file_id: str) -> str:
    _prefix, relative = cloud_file_parts(cloud_file_id)
    return relative


def cleanup_expired() -> None:
    if not cleanup_lock.acquire(blocking=False):
        return
    try:
        now = int(time.time())
        with database() as connection:
            active_files = {file_id for task in connection.execute("SELECT source_file_ids FROM tasks WHERE status IN ('pending','processing')").fetchall() for file_id in json.loads(task["source_file_ids"])}
            # Exclude active sources before LIMIT so a large queued task cannot
            # occupy every slot and starve unrelated expired files.
            connection.execute("CREATE TEMP TABLE cleanup_active_sources(id TEXT PRIMARY KEY)")
            connection.executemany("INSERT INTO cleanup_active_sources(id) VALUES(?)", ((file_id,) for file_id in active_files))
            old_files = connection.execute("SELECT id, path, metadata FROM files WHERE expires_at < ? AND NOT EXISTS (SELECT 1 FROM cleanup_active_sources WHERE cleanup_active_sources.id=files.id) LIMIT 64", (now,)).fetchall()
            old_tasks = connection.execute("SELECT id, result_path FROM tasks WHERE expires_at < ? AND status NOT IN ('pending','processing') LIMIT 64", (now,)).fetchall()
            old_feedback = connection.execute("SELECT feedback_id FROM feedback WHERE expires_at < ? LIMIT 64", (now,)).fetchall()
        for row in old_files:
            if row["id"] in active_files or json.loads(row["metadata"] or "{}").get("registrationStatus") == "pending":
                continue
            try:
                remove_managed_file(row["path"])
                if object_storage_active():
                    delete_object_prefix(managed_object_key(f"thumbnails/{row['id']}/"))
                safe_remove(str(THUMB_DIR / row["id"]))
                remove_record("files", row["id"])
                with database() as connection:
                    connection.execute("DELETE FROM files WHERE id=?", (row["id"],))
            except Exception:
                app.logger.warning("Expired file cleanup will retry: %s", row["id"], exc_info=True)
        for row in old_tasks:
            try:
                with task_secret_lock:
                    task_secret_params.pop(row["id"], None)
                remove_managed_file(row["result_path"])
                if object_storage_active():
                    delete_object_prefix(managed_object_key(f"results/{row['id']}/"))
                safe_remove(str(RESULT_DIR / row["id"]))
                remove_record("tasks", row["id"])
                with database() as connection:
                    connection.execute("DELETE FROM tasks WHERE id=?", (row["id"],))
            except Exception:
                app.logger.warning("Expired task cleanup will retry: %s", row["id"], exc_info=True)
        for row in old_feedback:
            safe_remove(str(FEEDBACK_DIR / row["feedback_id"]))
            with database() as connection:
                connection.execute("DELETE FROM feedback WHERE feedback_id=?", (row["feedback_id"],))
    finally:
        cleanup_lock.release()


def cleanup_loop() -> None:
    while True:
        threading.Event().wait(60)
        try:
            cleanup_expired()
        except Exception:
            app.logger.exception("Periodic cleanup failed; retrying next minute")


def inspect_file(file_path: Path, extension: str, file_id: str) -> dict[str, Any]:
    if extension == "pdf":
        document = fitz.open(str(file_path))
        try:
            if document.needs_pass:
                if document.page_count > MAX_PDF_PAGES:
                    raise ProcessingError(f"PDF 页数不能超过{MAX_PDF_PAGES}页")
                return {
                    "pageCount": document.page_count,
                    "pages": [{"number": number} for number in range(1, document.page_count + 1)],
                    "encrypted": True,
                }
            if document.page_count > MAX_PDF_PAGES:
                raise ProcessingError(f"PDF 页数不能超过{MAX_PDF_PAGES}页")
            pages = []
            for number, page in enumerate(document, start=1):
                width = page.rect.width
                height = page.rect.height
                pages.append({"number": number, "width": round(width, 2), "height": round(height, 2)})
            return {"pageCount": document.page_count, "pages": pages, "encrypted": False}
        finally:
            document.close()
    if extension in {"jpg", "jpeg", "png", "webp"}:
        with Image.open(file_path) as image:
            width, height = image.size
            if width * height > MAX_IMAGE_PIXELS:
                raise ProcessingError("图片不能超过2500万像素，请先降低尺寸")
            image.verify()
        return {"pageCount": 0, "pages": [], "width": width, "height": height}
    with file_path.open("rb") as source:
        header = source.read(8)
    if extension in {"docx", "xlsx", "pptx"} and not header.startswith(b"PK"):
        raise ProcessingError("Office Open XML 文件结构无效")
    if extension in {"doc", "xls", "ppt", "wps"} and not (header.startswith(bytes.fromhex("D0CF11E0")) or header.startswith(b"PK")):
        raise ProcessingError("Office 文件结构无效")
    return {"pageCount": 0, "pages": []}


def validate_cloud_file_url(value: str) -> str:
    parsed = urlparse(value)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or not host or parsed.username or parsed.password:
        raise ProcessingError("云存储临时地址无效")
    if not any(host.endswith(suffix) for suffix in ALLOWED_CLOUD_FILE_HOST_SUFFIXES):
        raise ProcessingError("云存储临时地址来源不受信任")
    return value


def download_cloud_file(temp_url: str, destination: Path) -> int:
    current_url = validate_cloud_file_url(temp_url)
    destination.parent.mkdir(parents=True, exist_ok=True)
    for _ in range(4):
        response = requests.get(current_url, stream=True, timeout=(10, 45), allow_redirects=False)
        if response.is_redirect or response.is_permanent_redirect:
            location = response.headers.get("Location")
            response.close()
            if not location:
                raise ProcessingError("云存储下载重定向缺少地址")
            current_url = validate_cloud_file_url(urljoin(current_url, location))
            continue
        response.raise_for_status()
        total = 0
        try:
            with destination.open("wb") as output:
                for chunk in response.iter_content(chunk_size=1024 * 1024):
                    if not chunk:
                        continue
                    total += len(chunk)
                    if total > MAX_FILE_SIZE:
                        raise ProcessingError("单个文件不能超过50MB")
                    output.write(chunk)
        finally:
            response.close()
        return total
    raise ProcessingError("云存储下载重定向次数过多")


def file_response(row: sqlite3.Row, token: str) -> dict[str, Any]:
    metadata = json.loads(row["metadata"] or "{}")
    registration_status = str(metadata.get("registrationStatus") or "ready")
    pages = []
    for page in metadata.get("pages", []):
        value = dict(page)
        thumbnail_path = THUMB_DIR / row["id"] / f"{page['number']}.jpg"
        if not metadata.get("encrypted") and registration_status == "ready":
            value["thumbnailPath"] = f"/files/{row['id']}/thumbnail/{page['number']}"
            # Keep native previews working on older frontends while the new
            # frontend requests only visible pages through authenticated downloads.
            value["thumbnailUrl"] = f"{request.url_root.rstrip('/')}{value['thumbnailPath']}?access_token={token}"
        pages.append(value)
    return {
        "fileId": row["id"], "name": row["name"], "type": row["extension"], "size": row["size"],
        "sizeText": format_size(row["size"]), "pageCount": row["page_count"], "pages": pages,
        "cloudFileId": metadata.get("cloudFileId", ""), "encrypted": bool(metadata.get("encrypted")),
        "contentSecurity": public_evidence(metadata.get("contentSecurity")),
        "registrationStatus": registration_status,
        "ready": registration_status == "ready",
        "errorCode": str(metadata.get("registrationErrorCode") or ""),
        "errorMessage": str(metadata.get("registrationErrorMessage") or ""),
        "expiresAt": row["expires_at"],
    }


def wechat_openid() -> str:
    return str(request.headers.get("X-WX-OPENID") or "").strip()


def security_event_path(trace_id: str) -> Path:
    return SECURITY_STATE_DIR / (hashlib.sha256(trace_id.encode()).hexdigest() + ".json")


def merge_security_result(metadata: dict) -> dict:
    security = metadata.get("contentSecurity") or {}
    review = security.get("mediaCheckAsync") or {}
    trace_id = review.get("traceId")
    if not trace_id:
        return metadata
    path = security_event_path(trace_id)
    if not path.is_file():
        return metadata
    event = json.loads(path.read_text(encoding="utf-8"))
    suggest = event["suggest"]
    review.update(status="pass" if suggest == "pass" else "rejected", suggest=suggest, label=event.get("label"))
    security.update(mediaCheckAsync=review, status="pass" if suggest == "pass" else "rejected")
    metadata["contentSecurity"] = security
    if suggest != "pass":
        metadata.update(registrationStatus="failed", registrationErrorCode="CONTENT_SECURITY_REJECTED",
                        registrationErrorMessage="内容含违规信息，请更换后重试")
    return metadata


def apply_security_result(event: dict) -> None:
    affected = set()
    rejected_tasks = []
    with database() as connection:
        for row in connection.execute("SELECT * FROM files WHERE extension IN ('png','jpg','jpeg','webp')").fetchall():
            metadata = json.loads(row["metadata"] or "{}")
            if (metadata.get("contentSecurity", {}).get("mediaCheckAsync", {}).get("traceId")) != event["traceId"]:
                continue
            merge_security_result(metadata)
            connection.execute("UPDATE files SET metadata=? WHERE id=?", (json.dumps(metadata, ensure_ascii=False), row["id"]))
            record = dict(row)
            record["metadata"] = json.dumps(metadata, ensure_ascii=False)
            persist_record("files", record)
            if event["suggest"] != "pass":
                affected.add(row["id"])
        if affected:
            for row in connection.execute("SELECT * FROM tasks WHERE status IN ('pending','processing','success')").fetchall():
                if not affected.intersection(json.loads(row["source_file_ids"])):
                    continue
                connection.execute("UPDATE tasks SET status='failed', progress=100, error_code='CONTENT_SECURITY_REJECTED', error_message='内容含违规信息，结果不可用' WHERE id=?", (row["id"],))
                rejected = connection.execute("SELECT * FROM tasks WHERE id=?", (row["id"],)).fetchone()
                persist_record("tasks", rejected)
                rejected_tasks.append(rejected)
    for task in rejected_tasks:
        try:
            if object_storage_active():
                delete_object_prefix(managed_object_key(f"results/{task['id']}/"))
            safe_remove(str(RESULT_DIR / task["id"]))
        except Exception:
            app.logger.warning("Rejected result cleanup will retry on expiry: %s", task["id"], exc_info=True)


@app.route("/security/wechat/callback", methods=["GET", "POST"])
def wechat_security_callback():
    if not security_callback.configured():
        return "callback unavailable", 503
    if request.content_length and request.content_length > 128 * 1024:
        return "message too large", 413
    try:
        if request.method == "GET":
            encrypted = request.args.get("echostr", "")
        else:
            raw = request.get_data(cache=False)
            encrypted = str(security_callback.parse_message(raw).get("Encrypt") or "")
        message = security_callback.decrypt(encrypted, request.args.get("msg_signature", ""), request.args.get("timestamp", ""), request.args.get("nonce", ""))
        if request.method == "GET":
            return message, 200, {"Content-Type": "text/plain"}
        event = security_callback.media_result(security_callback.parse_message(message))
        if event:
            with security_event_lock:
                path = security_event_path(event["traceId"])
                if path.exists():
                    previous = json.loads(path.read_text(encoding="utf-8"))
                    if previous["suggest"] != "pass":
                        event = previous
                event["receivedAt"] = int(time.time())
                temporary = path.with_suffix(".tmp")
                temporary.write_text(json.dumps(event), encoding="utf-8")
                temporary.replace(path)
                if object_storage_active():
                    upload_object(path)
                apply_security_result(event)
        return "success", 200
    except (ValueError, TypeError, KeyError, UnicodeError):
        return "invalid callback", 403


def existing_cloud_registration(owner: str, cloud_file_id: str) -> sqlite3.Row | None:
    with database() as connection:
        rows = connection.execute(
            "SELECT * FROM files WHERE owner=? AND expires_at>=? ORDER BY created_at DESC",
            (owner, int(time.time())),
        ).fetchall()
    for row in rows:
        try:
            metadata = json.loads(row["metadata"] or "{}")
        except (TypeError, ValueError, json.JSONDecodeError):
            continue
        if str(metadata.get("sourceCloudFileId") or "") == cloud_file_id:
            return row
    return None


def content_security_failure(exc: ContentSecurityError):
    message = "内容含违规信息，请修改或更换后重试" if exc.code == "CONTENT_SECURITY_REJECTED" else str(exc)
    return error_response(exc.code, message, exc.status)


def update_task_progress(task_id: str, progress: int) -> None:
    value = max(15, min(99, int(progress)))
    with database() as connection:
        connection.execute("UPDATE tasks SET progress=? WHERE id=? AND status='processing'", (value, task_id))


def process_task(task_id: str) -> None:
    started = int(time.time() * 1000)
    task_work_dir = WORK_DIR / task_id
    row = None
    safe_remove(str(task_work_dir))
    try:
        with database() as connection:
            connection.execute("UPDATE tasks SET status='processing', progress=15, started_at=? WHERE id=? AND status IN ('pending','processing')", (started, task_id))
            row = connection.execute("SELECT * FROM tasks WHERE id=?", (task_id,)).fetchone()
            if row is None or row["status"] != "processing":
                return
            persist_record("tasks", row)
            file_ids = json.loads(row["source_file_ids"])
            placeholders = ",".join("?" for _ in file_ids)
            file_rows = connection.execute(f"SELECT * FROM files WHERE id IN ({placeholders})", file_ids).fetchall()
            file_map = {item["id"]: item for item in file_rows}
            if any(value not in file_map for value in file_ids):
                raise ProcessingError("源文件不存在或已过期")
            sources = []
            for value in file_ids:
                source_row = file_map[value]
                if json.loads(source_row["metadata"] or "{}").get("registrationStatus", "ready") != "ready":
                    raise ProcessingError("源文件尚未准备完成或未通过内容检测")
                source_path = ensure_source_file(source_row)
                if not source_path.exists():
                    raise ProcessingError("源文件不存在或已过期")
                sources.append({"id": value, "path": str(source_path), "name": source_row["name"], "type": source_row["extension"]})
            params = json.loads(row["params"] or "{}")
            if row["tool_type"] in SENSITIVE_PARAM_TOOLS:
                with task_secret_lock:
                    secret_params = task_secret_params.get(task_id)
                if secret_params is None:
                    raise ProcessingError("任务安全参数已失效，请重新提交")
                params.update(secret_params)
            primary_metadata = json.loads(file_map[file_ids[0]]["metadata"] or "{}")
            cloud_prefix = primary_metadata.get("cloudPrefix", "")
        result = process_tool(
            row["tool_type"],
            sources,
            params,
            task_work_dir,
            progress=lambda value: update_task_progress(task_id, value),
        )
        generated_files = result.get("files") or [result]
        result_folder = RESULT_DIR / task_id
        safe_remove(str(result_folder))
        result_folder.mkdir(parents=True, exist_ok=True)
        persisted_files = []
        for generated_file in generated_files:
            generated = Path(generated_file["path"])
            persisted = result_folder / generated.name
            shutil.copy2(generated, persisted)
            persist_managed_file(persisted)
            persisted_files.append({
                "path": str(persisted),
                "name": str(generated_file.get("name") or generated.name),
                "mime": str(generated_file.get("mime") or "application/octet-stream"),
                "size": persisted.stat().st_size,
                "pageCount": int(generated_file.get("pageCount") or 0),
                "cloudFileId": cloud_id_for_path(persisted, cloud_prefix),
            })
        primary_result = persisted_files[0]
        output_size = sum(item["size"] for item in persisted_files)
        page_count = sum(item["pageCount"] for item in persisted_files)
        completed = int(time.time() * 1000)
        stored_params = "{}" if row["tool_type"] in SENSITIVE_PARAM_TOOLS else row["params"]
        with database() as connection:
            connection.execute(
                """UPDATE tasks SET status='success', progress=100, output_size=?, result_path=?, result_name=?,
                result_mime=?, result_cloud_file_id=?, result_files=?, page_count=?, completed_at=?,
                error_code=NULL, error_message=NULL, params=? WHERE id=? AND status='processing'""",
                (output_size, primary_result["path"], primary_result["name"], primary_result["mime"],
                 primary_result["cloudFileId"], json.dumps(persisted_files, ensure_ascii=False, separators=(",", ":")),
                 page_count, completed, stored_params, task_id),
            )
            completed_row = connection.execute("SELECT * FROM tasks WHERE id=?", (task_id,)).fetchone()
            persist_record("tasks", completed_row)
        if completed_row["status"] != "success":
            if object_storage_active():
                delete_object_prefix(managed_object_key(f"results/{task_id}/"))
            safe_remove(str(result_folder))
    except Exception as exc:
        completed = int(time.time() * 1000)
        code = "PROCESSING_FAILED" if not isinstance(exc, ProcessingError) else "INVALID_PROCESSING_INPUT"
        stored_params = "{}" if row is not None and row["tool_type"] in SENSITIVE_PARAM_TOOLS else (row["params"] if row is not None else "{}")
        with database() as connection:
            connection.execute(
                "UPDATE tasks SET status='failed', progress=100, completed_at=?, error_code=?, error_message=?, params=? WHERE id=? AND status='processing'",
                (completed, code, str(exc)[:500], stored_params, task_id),
            )
            failed_row = connection.execute("SELECT * FROM tasks WHERE id=?", (task_id,)).fetchone()
        if failed_row is not None:
            persist_record("tasks", failed_row)
        app.logger.exception("Task %s failed", task_id)
    finally:
        with task_secret_lock:
            task_secret_params.pop(task_id, None)
        safe_remove(str(task_work_dir))


def processor_loop(worker_number: int) -> None:
    app.logger.info("Task processor %s started", worker_number)
    while True:
        with processor_lock:
            with database() as connection:
                connection.execute("BEGIN IMMEDIATE")
                row = connection.execute("SELECT id FROM tasks WHERE status='pending' ORDER BY created_at LIMIT 1").fetchone()
                if row is not None:
                    connection.execute("UPDATE tasks SET status='processing', progress=15 WHERE id=? AND status='pending'", (row["id"],))
        if row is None:
            processor_event.wait(1.0)
            processor_event.clear()
            continue
        process_task(row["id"])


def start_processor_threads() -> None:
    if processor_threads:
        return
    for number in range(WORKERS):
        thread = threading.Thread(target=processor_loop, args=(number + 1,), name=f"pdf-task-worker-{number + 1}", daemon=True)
        thread.start()
        processor_threads.append(thread)


@app.before_request
def before_request():
    if request.path in {"/health", "/security/wechat/callback"}:
        return None
    now = time.monotonic()
    remote = request.remote_addr or "unknown"
    try:
        owner = parse_token(token_from_request())
    except PermissionError:
        owner = ""
    if not owner and os.getenv("PDF_TOOLBOX_REQUIRE_WECHAT_IDENTITY", "").lower() in {"1", "true", "yes"}:
        owner = wechat_openid()[:120]
    limit = 12 if request.path == "/auth/session" else 180
    key = f"{owner or remote}:{request.path if request.path == '/auth/session' else '*'}"
    with rate_limit_lock:
        if len(rate_limit_windows) >= 2048:
            expired = [key for key, values in rate_limit_windows.items() if not values or now - values[-1] >= 60]
            for old_key in expired:
                rate_limit_windows.pop(old_key, None)
            if key not in rate_limit_windows and len(rate_limit_windows) >= 4096:
                return error_response("RATE_LIMITED", "服务繁忙，请稍后重试", 429)
        values = [value for value in rate_limit_windows.get(key, []) if now - value < 60]
        if len(values) >= limit:
            rate_limit_windows[key] = values
            return error_response("RATE_LIMITED", "请求过于频繁，请稍后重试", 429)
        values.append(now)
        rate_limit_windows[key] = values
    return None


@app.errorhandler(413)
def too_large(_error):
    return error_response("FILE_TOO_LARGE", "单个文件不能超过50MB", 413)


@app.errorhandler(Exception)
def unhandled(error):
    if isinstance(error, HTTPException):
        return error_response("HTTP_ERROR", "请求地址或方法无效", error.code or 500)
    app.logger.exception("Unhandled error")
    return error_response("INTERNAL_ERROR", "服务暂时异常，请稍后重试", 500)


@app.get("/health")
def health():
    runtime = capabilities.snapshot()
    return success_response({
        "status": "ok", "workers": WORKERS, "fileTtlSeconds": FILE_TTL_SECONDS,
        "cloudStorageMounted": CLOUD_MOUNT_ROOT.exists() and os.path.ismount(CLOUD_MOUNT_ROOT),
        "objectStorageConfigured": object_storage_active(),
        "storageMode": "cos-api" if object_storage_active() else ("cosfs" if cloud_storage_active() else "local"),
        "maxFileSize": MAX_FILE_SIZE,
        "maxPdfPages": MAX_PDF_PAGES,
        "maxImagesToPdf": MAX_IMAGES_TO_PDF,
        "maxTaskInputSize": MAX_TASK_INPUT_SIZE,
        "lazyPdfThumbnails": True,
        "imageToolCount": len(IMAGE_TOOL_NAMES),
        "imageCutoutModelReady": runtime['cutout'],
        "imageColorizationModelReady": runtime['colorization'],
        "capabilityVersion": 1,
        "capabilities": runtime,
        "contentSecurityConfigured": content_security_configured(),
        "contentSecurityRequired": content_security_required(),
        "contentSecurityCallbackConfigured": security_callback.configured(),
    })


@app.get("/security/status")
@require_auth
def security_status():
    return success_response(content_security_status())


@app.post("/auth/session")
def auth_session():
    payload = request.get_json(silent=True) or {}
    wx_openid = wechat_openid()
    require_wechat = os.getenv("PDF_TOOLBOX_REQUIRE_WECHAT_IDENTITY", "").strip().lower() in {"1", "true", "yes"}
    if require_wechat and not wx_openid:
        return error_response("WECHAT_IDENTITY_REQUIRED", "仅允许通过微信小程序访问", 401)
    owner = wx_openid or str(payload.get("installationId") or "").strip()
    if not owner or len(owner) > 120:
        return error_response("INVALID_INSTALLATION_ID", "缺少合法的 installationId")
    token = issue_token(owner)
    mode = "wechat-openid" if wx_openid else "signed-anonymous"
    return success_response({"token": token, "expiresIn": 7 * 86400, "mode": mode})


@app.post("/files")
@require_auth
def upload_file():
    uploaded = request.files.get("file")
    if uploaded is None or not uploaded.filename:
        return error_response("FILE_REQUIRED", "请选择需要上传的文件")
    original_name = Path(uploaded.filename).name
    extension = Path(original_name).suffix.lower().lstrip(".")
    if extension not in {"pdf", "doc", "docx", "wps", "xls", "xlsx", "ppt", "pptx", *IMAGE_EXTENSIONS}:
        return error_response("UNSUPPORTED_FILE_TYPE", f"不支持 .{extension or '未知'} 文件")
    file_id = uuid.uuid4().hex
    file_path = UPLOAD_DIR / f"{file_id}.{extension}"
    uploaded.save(file_path)
    if file_path.stat().st_size > MAX_FILE_SIZE:
        safe_remove(str(file_path))
        return error_response("FILE_TOO_LARGE", "单个文件不能超过50MB", 413)
    object_key = ""
    try:
        metadata = inspect_file(file_path, extension, file_id)
        object_key = persist_managed_file(file_path)
        if extension in IMAGE_EXTENSIONS:
            metadata["contentSecurity"] = check_image(
                file_path,
                wechat_openid(),
                presigned_object_url(object_key),
                WORK_DIR / "security",
            )
        persist_thumbnails(file_id)
        if object_key:
            metadata["objectKey"] = object_key
            metadata["cloudFileId"] = cloud_id_for_path(file_path)
    except ContentSecurityError as exc:
        remove_managed_file(file_path)
        safe_remove(str(THUMB_DIR / file_id))
        return content_security_failure(exc)
    except Exception as exc:
        remove_managed_file(file_path)
        safe_remove(str(THUMB_DIR / file_id))
        return error_response("INVALID_FILE", str(exc))
    now = int(time.time())
    expires = now + FILE_TTL_SECONDS
    with security_event_lock:
        merge_security_result(metadata)
        with database() as connection:
            connection.execute(
                "INSERT INTO files(id, owner, name, extension, path, size, page_count, metadata, created_at, expires_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
                (file_id, g.owner, original_name, extension, str(file_path), file_path.stat().st_size, metadata["pageCount"], json.dumps(metadata, ensure_ascii=False), now, expires),
            )
            row = connection.execute("SELECT * FROM files WHERE id=?", (file_id,)).fetchone()
            persist_record("files", row)
    return success_response(file_response(row, token_from_request()), 201)


def update_cloud_registration(file_id: str, owner: str, status: str, metadata: dict[str, Any], size: int = 0) -> sqlite3.Row | None:
    metadata = dict(metadata)
    metadata["registrationStatus"] = status
    with database() as connection:
        current = connection.execute("SELECT * FROM files WHERE id=? AND owner=?", (file_id, owner)).fetchone()
        if current is None:
            return None
        next_size = int(size or current["size"] or 0)
        connection.execute(
            "UPDATE files SET size=?, page_count=?, metadata=? WHERE id=? AND owner=?",
            (next_size, int(metadata.get("pageCount") or 0), json.dumps(metadata, ensure_ascii=False), file_id, owner),
        )
        row = connection.execute("SELECT * FROM files WHERE id=? AND owner=?", (file_id, owner)).fetchone()
    if row is not None:
        persist_record("files", row)
    return row


def fail_cloud_registration(file_id: str, owner: str, metadata: dict[str, Any], code: str, message: str, size: int = 0) -> None:
    failed = dict(metadata)
    failed["registrationErrorCode"] = code
    failed["registrationErrorMessage"] = str(message)[:500]
    failed["pageCount"] = 0
    update_cloud_registration(file_id, owner, "failed", failed, size)


def process_cloud_registration(
    file_id: str,
    owner: str,
    openid: str,
    cloud_file_id: str,
    temp_url: str,
    original_name: str,
    extension: str,
    cloud_prefix: str,
    registration_key: str,
    requested_size: int,
) -> None:
    file_path = UPLOAD_DIR / f"{file_id}.{extension}"
    mounted_source = None
    object_key = ""
    metadata: dict[str, Any] = {
        "sourceCloudFileId": cloud_file_id,
        "cloudPrefix": cloud_prefix,
        "registrationStatus": "pending",
    }
    try:
        mounted_source = mounted_cloud_path(cloud_file_id)
        if cloud_storage_active() and mounted_source.exists() and mounted_source.is_file():
            size = mounted_source.stat().st_size
            if size > MAX_FILE_SIZE:
                raise ProcessingError("单个文件不能超过50MB")
            file_path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(mounted_source, file_path)
        else:
            size = download_cloud_file(temp_url, file_path)
        if requested_size > MAX_FILE_SIZE or size > MAX_FILE_SIZE:
            raise ProcessingError("单个文件不能超过50MB")

        metadata.update(inspect_file(file_path, extension, file_id))
        object_key = persist_managed_file(file_path)
        if extension in IMAGE_EXTENSIONS:
            metadata["contentSecurity"] = check_image(
                file_path,
                openid,
                presigned_object_url(object_key) or temp_url,
                WORK_DIR / "security",
            )
        persist_thumbnails(file_id)
        if object_key:
            metadata["objectKey"] = object_key
        metadata["cloudFileId"] = cloud_id_for_path(file_path, cloud_prefix) or cloud_file_id
        metadata.pop("registrationErrorCode", None)
        metadata.pop("registrationErrorMessage", None)
        with security_event_lock:
            merge_security_result(metadata)
            row = update_cloud_registration(file_id, owner, "failed" if metadata.get("registrationStatus") == "failed" else "ready", metadata, size)
        if row is None:
            raise ProcessingError("文件注册记录不存在")
    except ContentSecurityError as exc:
        remove_managed_file(file_path)
        safe_remove(str(THUMB_DIR / file_id))
        fail_cloud_registration(file_id, owner, metadata, exc.code, str(exc), requested_size)
    except Exception as exc:
        remove_managed_file(file_path)
        safe_remove(str(THUMB_DIR / file_id))
        code = "FILE_TOO_LARGE" if "不能超过50MB" in str(exc) else "INVALID_FILE"
        fail_cloud_registration(file_id, owner, metadata, code, str(exc), requested_size)
    finally:
        if mounted_source and mounted_source != file_path and mounted_source.exists():
            safe_remove(str(mounted_source))
        with registration_event_lock:
            registration_event = registration_events.pop(registration_key, None)
            if registration_event is not None:
                registration_event.set()


@app.post("/files/register")
@require_auth
def register_cloud_file():
    payload = request.get_json(silent=True) or {}
    original_name = Path(str(payload.get("name") or "")).name
    cloud_file_id = str(payload.get("cloudFileId") or "").strip()
    temp_url = str(payload.get("tempUrl") or "").strip()
    extension = Path(original_name).suffix.lower().lstrip(".")
    try:
        requested_size = max(0, int(payload.get("size") or 0))
    except (TypeError, ValueError):
        requested_size = 0
    if not original_name or not cloud_file_id or not temp_url:
        return error_response("FILE_REQUIRED", "缺少云存储文件信息")
    if not cloud_file_id.startswith("cloud://"):
        return error_response("INVALID_CLOUD_FILE", "云存储文件标识无效")
    if extension not in {"pdf", "doc", "docx", "wps", "xls", "xlsx", "ppt", "pptx", *IMAGE_EXTENSIONS}:
        return error_response("UNSUPPORTED_FILE_TYPE", f"不支持 .{extension or '未知'} 文件")
    if requested_size > MAX_FILE_SIZE:
        return error_response("FILE_TOO_LARGE", "单个文件不能超过50MB", 413)
    try:
        validate_cloud_file_url(temp_url)
    except ProcessingError as exc:
        return error_response("INVALID_CLOUD_FILE", str(exc))

    existing = existing_cloud_registration(g.owner, cloud_file_id)
    if existing is not None:
        return success_response(file_response(existing, token_from_request()), 200)

    registration_key = f"{g.owner}\n{cloud_file_id}"
    with registration_event_lock:
        if registration_key in registration_events:
            return error_response("FILE_REGISTRATION_PENDING", "文件正在读取，请稍后重试", 503)
        with database() as connection:
            pending_count = sum(json.loads(row["metadata"] or "{}").get("registrationStatus") == "pending" for row in connection.execute("SELECT metadata FROM files WHERE owner=? AND expires_at>=?", (g.owner, int(time.time()))).fetchall())
        if pending_count >= 3:
            return error_response("REGISTRATION_BUSY", "同时最多准备3个文件，请稍后再选", 429)
        registration_events[registration_key] = threading.Event()

    file_id = uuid.uuid4().hex
    file_path = UPLOAD_DIR / f"{file_id}.{extension}"
    cloud_prefix, _relative = cloud_file_parts(cloud_file_id)
    now = int(time.time())
    expires = now + FILE_TTL_SECONDS
    metadata = {
        "sourceCloudFileId": cloud_file_id,
        "cloudPrefix": cloud_prefix,
        "registrationStatus": "pending",
    }
    try:
        with database() as connection:
            connection.execute(
                "INSERT INTO files(id, owner, name, extension, path, size, page_count, metadata, created_at, expires_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
                (file_id, g.owner, original_name, extension, str(file_path), requested_size, 0, json.dumps(metadata, ensure_ascii=False), now, expires),
            )
            row = connection.execute("SELECT * FROM files WHERE id=?", (file_id,)).fetchone()
        persist_record("files", row)
        accepted = registration_pool.submit(process_cloud_registration, file_id, g.owner, wechat_openid(), cloud_file_id, temp_url, original_name, extension, cloud_prefix, registration_key, requested_size)
        if not accepted:
            fail_cloud_registration(file_id, g.owner, metadata, "REGISTRATION_BUSY", "文件读取队列繁忙，请稍后重新选择", requested_size)
            with registration_event_lock:
                registration_events.pop(registration_key, None)
            with database() as connection:
                row = connection.execute("SELECT * FROM files WHERE id=?", (file_id,)).fetchone()
        return success_response(file_response(row, token_from_request()), 202)
    except Exception as exc:
        with registration_event_lock:
            registration_events.pop(registration_key, None)
        safe_remove(str(file_path))
        fail_cloud_registration(file_id, g.owner, metadata, "REGISTRATION_FAILED", "文件登记失败，请重新选择", requested_size)
        app.logger.exception("File registration failed: %s", file_id)
        return error_response("FILE_REGISTRATION_FAILED", "文件登记失败，请重新选择", 500)


@app.get("/files/<file_id>")
@require_auth
def get_file(file_id: str):
    with database() as connection:
        row = connection.execute("SELECT * FROM files WHERE id=? AND owner=?", (file_id, g.owner)).fetchone()
    if row is None or row["expires_at"] < int(time.time()):
        return error_response("FILE_NOT_FOUND", "文件不存在或已过期", 404)
    return success_response(file_response(row, token_from_request()))


@app.get("/files/<file_id>/thumbnail/<int:page_number>")
@require_auth
def thumbnail(file_id: str, page_number: int):
    with database() as connection:
        row = connection.execute("SELECT * FROM files WHERE id=? AND owner=?", (file_id, g.owner)).fetchone()
    if row is None or row["expires_at"] < int(time.time()):
        return error_response("FILE_NOT_FOUND", "文件不存在或已过期", 404)
    metadata = json.loads(row["metadata"] or "{}")
    if row["extension"] != "pdf" or metadata.get("encrypted") or not 1 <= page_number <= row["page_count"]:
        return error_response("THUMBNAIL_NOT_FOUND", "该页面无法预览", 404)
    if metadata.get("registrationStatus", "ready") != "ready":
        return error_response("FILE_NOT_READY", "文件尚未准备完成", 409)
    path = THUMB_DIR / file_id / f"{page_number}.jpg"
    if not thumbnail_slots.acquire(blocking=False):
        return error_response("THUMBNAIL_BUSY", "页面预览准备中，请重试", 503)
    try:
        with thumbnail_locks[int(file_id[:8], 16) % len(thumbnail_locks)]:
            if not path.exists():
                source = ensure_source_file(row)
                with fitz.open(str(source)) as document:
                    page = document.load_page(page_number - 1)
                    # Bound both axes; pathological tall pages must not allocate
                    # unbounded pixmaps just because their width is small.
                    scale = min(1.2, 440 / max(1, page.rect.width), 640 / max(1, page.rect.height))
                    data = page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False).tobytes("jpeg", jpg_quality=72)
                path.parent.mkdir(parents=True, exist_ok=True)
                temporary = path.with_suffix(".tmp")
                temporary.write_bytes(data)
                temporary.replace(path)
    finally:
        thumbnail_slots.release()
    return send_file(path, mimetype="image/jpeg", max_age=300)


@app.post("/tasks")
@require_auth
def create_task():
    payload = request.get_json(silent=True) or {}
    tool_type = str(payload.get("toolType") or "")
    if tool_type not in ALLOWED_TOOLS:
        return error_response("UNSUPPORTED_TOOL", "不支持的处理工具")
    params = payload.get("params") if isinstance(payload.get("params"), dict) else {}
    if tool_type == "text-watermark":
        raw_watermarks = params.get("watermarks")
        candidates = raw_watermarks if isinstance(raw_watermarks, list) else [params]
        if len(candidates) > MAX_TEXT_WATERMARKS:
            return error_response("TOO_MANY_TEXT_WATERMARKS", f"一次最多添加{MAX_TEXT_WATERMARKS}条文字水印")
        watermarks = []
        for item in candidates:
            if not isinstance(item, dict):
                continue
            watermark_text = " ".join(str(item.get("text") or "").split())
            if not watermark_text:
                continue
            if len(watermark_text) > 50:
                return error_response("WATERMARK_TEXT_TOO_LONG", "每条水印文字最多50个字符")
            watermarks.append({
                "text": watermark_text,
                "fontSize": item.get("fontSize", 42),
                "opacity": item.get("opacity", 35),
                "rotation": item.get("rotation", -30),
                "color": str(item.get("color") or "#6B7280"),
                "position": str(item.get("position") or "center"),
            })
        if not watermarks:
            return error_response("WATERMARK_TEXT_REQUIRED", "请输入水印文字")
        params = dict(params)
        params["watermarks"] = watermarks
        params["text"] = " ".join(item["text"] for item in watermarks)
    if tool_type == "page-decoration":
        header_text = " ".join(str(params.get("headerText") or "").split())[:60]
        footer_text = " ".join(str(params.get("footerText") or "").split())[:60]
        if not header_text and not footer_text and not bool(params.get("pageNumber")):
            return error_response("DECORATION_REQUIRED", "请至少设置页码、页眉或页脚中的一项")
        params = dict(params)
        params.update({"headerText": header_text, "footerText": footer_text})
    if tool_type in SENSITIVE_PARAM_TOOLS:
        if tool_type == "encrypt-pdf":
            password = str(params.get("password") or "")
            if len(password) < 4 or len(password) > 64:
                return error_response("INVALID_PASSWORD", "打开密码需为4至64个字符")
        elif tool_type == "decrypt-pdf":
            if not str(params.get("password") or ""):
                return error_response("PASSWORD_REQUIRED", "请输入PDF打开密码")
        elif tool_type == "change-password":
            current = str(params.get("currentPassword") or "")
            new_password = str(params.get("newPassword") or "")
            if not current:
                return error_response("PASSWORD_REQUIRED", "请输入当前PDF密码")
            if len(new_password) < 4 or len(new_password) > 64:
                return error_response("INVALID_PASSWORD", "新密码需为4至64个字符")
        params = dict(params)
    secret_params = {key: str(params.get(key) or "") for key in SENSITIVE_PARAM_KEYS if key in params}
    public_params = dict(params)
    for key in SENSITIVE_PARAM_KEYS:
        public_params.pop(key, None)
    text_security = None
    text_to_check = ""
    if tool_type == "text-watermark":
        text_to_check = str(params.get("text") or "")
    elif tool_type == "page-decoration":
        text_to_check = " ".join(value for value in (params.get("headerText", ""), params.get("footerText", "")) if value)
    elif tool_type in {"image-text", "image-watermark"} and params.get("watermarkType", "text") != "image":
        text_to_check = str(params.get("text") or "").strip()
        if not text_to_check or len(text_to_check) > 200:
            return error_response("INVALID_TEXT", "请输入1至200字的文字")
    if text_to_check:
        try:
            text_security = check_text(text_to_check, wechat_openid(), scene=1)
        except ContentSecurityError as exc:
            return content_security_failure(exc)
    file_ids = [str(item.get("fileId")) for item in (payload.get("files") or []) if isinstance(item, dict) and item.get("fileId")]
    if not file_ids:
        return error_response("FILES_REQUIRED", "任务缺少已上传文件")
    file_limit = MAX_IMAGES_TO_PDF if tool_type == "image-to-pdf" else MAX_FILES_PER_TASK + (1 if tool_type == "image-watermark" and params.get("watermarkType") == "image" else 0)
    if len(file_ids) > file_limit:
        return error_response("TOO_MANY_FILES", f"单次任务最多选择{file_limit}个文件")
    client_task_id = str(payload.get("clientTaskId") or "") or None
    if client_task_id and len(client_task_id) > 120:
        return error_response("INVALID_CLIENT_TASK_ID", "客户端任务标识过长")
    with database() as connection:
        if client_task_id:
            existing = connection.execute("SELECT * FROM tasks WHERE owner=? AND client_task_id=?", (g.owner, client_task_id)).fetchone()
            if existing:
                return success_response(task_dict(existing))
        placeholders = ",".join("?" for _ in file_ids)
        rows = connection.execute(f"SELECT * FROM files WHERE owner=? AND id IN ({placeholders})", [g.owner, *file_ids]).fetchall()
        files_by_id = {row["id"]: row for row in rows}
        if any(value not in files_by_id for value in file_ids):
            return error_response("FILE_NOT_FOUND", "源文件不存在、已过期或无权访问", 404)
        if any(files_by_id[value]["expires_at"] < int(time.time()) for value in file_ids):
            return error_response("FILE_NOT_FOUND", "源文件已过期，请重新选择", 404)
        if any(json.loads(files_by_id[value]["metadata"] or "{}").get("registrationStatus", "ready") != "ready" for value in file_ids):
            return error_response("FILE_NOT_READY", "文件尚未准备完成，请重新选择失败的文件", 409)
        if content_security_required():
            if any(files_by_id[value]["extension"] in IMAGE_EXTENSIONS for value in file_ids) and not security_callback.configured():
                return error_response("CONTENT_SECURITY_UNAVAILABLE", "图片处理服务暂未就绪，请稍后重试", 503)
            for value in file_ids:
                if files_by_id[value]["extension"] not in IMAGE_EXTENSIONS:
                    continue
                evidence = json.loads(files_by_id[value]["metadata"] or "{}").get("contentSecurity") or {}
                if evidence.get("status") != "pass" or not (evidence.get("mediaCheckAsync") or {}).get("traceId"):
                    return error_response("CONTENT_SECURITY_UNAVAILABLE", "图片尚未准备完成，请重新选择后重试", 409)
        primary_metadata = json.loads(files_by_id[file_ids[0]]["metadata"] or "{}")
        if tool_type in IMAGE_TOOL_NAMES:
            if any(files_by_id[value]["extension"] not in IMAGE_EXTENSIONS for value in file_ids):
                return error_response("IMAGE_REQUIRED", "图片工具仅支持JPG、PNG、WEBP")
            count = len(file_ids) - (1 if tool_type == "image-watermark" and params.get("watermarkType") == "image" else 0)
            if count < 1 or count > 20 or (tool_type not in BATCH_TOOLS and count != 1):
                return error_response("INVALID_IMAGE_COUNT", "图片数量不符合该工具要求")
            if tool_type == "image-stitch" and count < 2:
                return error_response("INVALID_IMAGE_COUNT", "拼接至少需要两张图片")
        primary_encrypted = bool(primary_metadata.get("encrypted"))
        pdf_tools = {
            "page-decoration", "signature", "encrypt-pdf", "decrypt-pdf", "change-password", "pdf-permissions",
            "clear-metadata", "pdf-to-long-image", "pdf-to-a4", "insert-blank-pages", "duplicate-pages",
            "ocr-pdf", "searchable-pdf", "extract-text",
        }
        if tool_type in pdf_tools and files_by_id[file_ids[0]]["extension"] != "pdf":
            return error_response("PDF_REQUIRED", "第一个文件必须是 PDF")
        if tool_type in {"page-decoration", "signature"} and primary_encrypted:
            return error_response("ENCRYPTED_PDF_UNSUPPORTED", "暂不支持受密码保护的 PDF，请选择普通 PDF")
        if tool_type == "encrypt-pdf" and primary_encrypted:
            return error_response("ENCRYPTED_PDF_UNSUPPORTED", "文件已经加密，请使用修改密码功能")
        if tool_type == "signature":
            if len(file_ids) < 2:
                return error_response("SIGNATURE_IMAGE_REQUIRED", "请选择 PNG 或 JPG 签名图片")
            if len(file_ids) - 1 > MAX_SIGNATURE_IMAGES:
                return error_response("TOO_MANY_SIGNATURES", f"一次最多添加{MAX_SIGNATURE_IMAGES}张签名图片")
            if any(files_by_id[file_id]["extension"] not in IMAGE_EXTENSIONS for file_id in file_ids[1:]):
                return error_response("SIGNATURE_IMAGE_REQUIRED", "请选择 PNG 或 JPG 签名图片")
            raw_signatures = params.get("signatures")
            if isinstance(raw_signatures, list):
                if len(raw_signatures) != len(file_ids) - 1:
                    return error_response("SIGNATURE_POSITION_MISMATCH", "签名图片与位置参数数量不一致")
                normalized_signatures = []
                for index, item in enumerate(raw_signatures):
                    if not isinstance(item, dict):
                        item = {}
                    normalized_signatures.append({
                        "fileIndex": index,
                        "x": item.get("x", 0.5),
                        "y": item.get("y", 0.72),
                        "width": item.get("width", 0.28),
                        "height": item.get("height", 0.12),
                        "rotation": item.get("rotation", 0),
                    })
                params = dict(params)
                params["signatures"] = normalized_signatures
        public_params = dict(params)
        for key in SENSITIVE_PARAM_KEYS:
            public_params.pop(key, None)
        total_size = sum(files_by_id[value]["size"] for value in file_ids)
        if total_size > MAX_TASK_INPUT_SIZE:
            return error_response("TASK_TOO_LARGE", f"单次任务文件总量不能超过{MAX_TASK_INPUT_SIZE // 1024 // 1024}MB", 413)
        active_count = connection.execute(
            "SELECT COUNT(*) AS total FROM tasks WHERE owner=? AND status IN ('pending','processing')", (g.owner,),
        ).fetchone()["total"]
        if active_count >= MAX_ACTIVE_TASKS_PER_OWNER:
            return error_response("TOO_MANY_ACTIVE_TASKS", f"同时最多保留{MAX_ACTIVE_TASKS_PER_OWNER}个处理中任务", 429)
        primary = files_by_id[file_ids[0]]
        task_id = uuid.uuid4().hex
        if tool_type in SENSITIVE_PARAM_TOOLS:
            with task_secret_lock:
                task_secret_params[task_id] = secret_params
        now_ms = int(time.time() * 1000)
        expires = int(time.time()) + FILE_TTL_SECONDS
        connection.execute(
            """INSERT INTO tasks(id, owner, client_task_id, tool_type, source_file_ids, source_name, file_type,
            file_size, params, status, progress, created_at, expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (task_id, g.owner, client_task_id, tool_type, json.dumps(file_ids), primary["name"], primary["extension"],
             total_size, json.dumps(public_params, ensure_ascii=False),
             "pending", 5, now_ms, expires),
        )
        row = connection.execute("SELECT * FROM tasks WHERE id=?", (task_id,)).fetchone()
        persist_record("tasks", row)
    processor_event.set()
    response = task_dict(row)
    if text_security:
        response["contentSecurity"] = public_evidence(text_security)
    return success_response(response, 201)


@app.get("/tasks/<task_id>")
@require_auth
def get_task(task_id: str):
    with database() as connection:
        row = connection.execute("SELECT * FROM tasks WHERE id=? AND owner=?", (task_id, g.owner)).fetchone()
    if row is None or row["expires_at"] < int(time.time()):
        return error_response("TASK_NOT_FOUND", "任务不存在", 404)
    return success_response(task_dict(row))


@app.get("/tasks")
@require_auth
def list_tasks():
    with database() as connection:
        rows = connection.execute("SELECT * FROM tasks WHERE owner=? AND expires_at>=? ORDER BY created_at DESC LIMIT 100", (g.owner, int(time.time()))).fetchall()
    return success_response({"tasks": [task_dict(row) for row in rows]})


@app.delete("/tasks/<task_id>")
@require_auth
def delete_task(task_id: str):
    with database() as connection:
        row = connection.execute("SELECT * FROM tasks WHERE id=? AND owner=?", (task_id, g.owner)).fetchone()
        if row is None:
            return error_response("TASK_NOT_FOUND", "任务不存在", 404)
        if row["status"] == "processing":
            return error_response("TASK_PROCESSING", "处理中任务暂不能删除", 409)
        connection.execute("DELETE FROM tasks WHERE id=?", (task_id,))
    with task_secret_lock:
        task_secret_params.pop(task_id, None)
    remove_record("tasks", task_id)
    remove_managed_file(row["result_path"])
    if object_storage_active():
        delete_object_prefix(managed_object_key(f"results/{task_id}/"))
    safe_remove(str(RESULT_DIR / task_id))
    return success_response({"deleted": True})


@app.get("/tasks/<task_id>/download")
@require_auth
def download_info(task_id: str):
    with database() as connection:
        row = connection.execute("SELECT * FROM tasks WHERE id=? AND owner=?", (task_id, g.owner)).fetchone()
    if row is None or row["expires_at"] < int(time.time()):
        return error_response("TASK_NOT_FOUND", "任务不存在", 404)
    if row["status"] != "success" or not row["result_path"]:
        return error_response("RESULT_NOT_READY", "结果文件尚未生成", 409)
    token = token_from_request()
    files = []
    for index, item in enumerate(result_files_from_row(row)):
        file_path = f"/tasks/{task_id}/files/{index}"
        files.append({
            "index": index,
            "taskId": task_id,
            "url": f"{request.url_root.rstrip('/')}{file_path}?access_token={token}",
            "path": file_path,
            "cloudFileId": str(item.get("cloudFileId") or ""),
            "name": str(item.get("name") or f"result-{index + 1}.bin"),
            "mime": str(item.get("mime") or "application/octet-stream"),
            "size": int(item.get("size") or 0),
            "sizeText": format_size(int(item.get("size") or 0)),
            "pageCount": int(item.get("pageCount") or 0),
            "expiresAt": row["expires_at"],
        })
    if not files:
        return error_response("RESULT_NOT_FOUND", "结果文件不存在或已过期", 404)
    response = {
        "taskId": task_id,
        "multiple": len(files) > 1,
        "resultCount": len(files),
        "files": files,
        "expiresAt": row["expires_at"],
    }
    if len(files) == 1:
        response.update(files[0])
    return success_response(response)


def send_task_result(row: sqlite3.Row, item: dict[str, Any]):
    if row["expires_at"] < int(time.time()):
        return error_response("RESULT_NOT_FOUND", "结果文件已过期", 404)
    path_value = str(item.get("path") or "")
    if not path_value:
        return error_response("RESULT_NOT_FOUND", "结果文件不存在或已过期", 404)
    path = Path(path_value).resolve()
    try:
        path.relative_to(RESULT_DIR)
    except ValueError:
        return error_response("RESULT_NOT_FOUND", "结果文件不存在或已过期", 404)
    cloud_file_id = str(item.get("cloudFileId") or "")
    if not path.exists() and object_storage_active():
        try:
            object_key = object_key_from_cloud_id(cloud_file_id) if cloud_file_id else object_key_for_path(path)
            ensure_managed_file(path, object_key)
        except Exception:
            app.logger.warning("Unable to restore result for task %s", row["id"], exc_info=True)
    if not path.exists():
        return error_response("RESULT_NOT_FOUND", "结果文件不存在或已过期", 404)
    if request.args.get("image_format") == "png" and path.suffix.lower() == ".webp":
        import io
        from PIL import ImageOps
        data = io.BytesIO()
        with Image.open(path) as image:
            ImageOps.exif_transpose(image).save(data, format="PNG")
        data.seek(0)
        return send_file(data, mimetype="image/png", as_attachment=True, download_name=path.stem + ".png", max_age=0)
    return send_file(
        path,
        mimetype=str(item.get("mime") or "application/octet-stream"),
        as_attachment=True,
        download_name=str(item.get("name") or path.name),
        max_age=0,
    )


@app.get("/tasks/<task_id>/files/<int:file_index>")
@require_auth
def download_result_file(task_id: str, file_index: int):
    with database() as connection:
        row = connection.execute("SELECT * FROM tasks WHERE id=? AND owner=?", (task_id, g.owner)).fetchone()
    if row is None or row["status"] != "success":
        return error_response("RESULT_NOT_FOUND", "结果文件不存在或已过期", 404)
    files = result_files_from_row(row)
    if file_index < 0 or file_index >= len(files):
        return error_response("RESULT_NOT_FOUND", "结果文件不存在或已过期", 404)
    return send_task_result(row, files[file_index])


@app.get("/tasks/<task_id>/file/<path:filename>")
@require_auth
def download_file(task_id: str, filename: str):
    with database() as connection:
        row = connection.execute("SELECT * FROM tasks WHERE id=? AND owner=?", (task_id, g.owner)).fetchone()
    if row is None or row["status"] != "success" or not row["result_path"]:
        return error_response("RESULT_NOT_FOUND", "结果文件不存在或已过期", 404)
    files = result_files_from_row(row)
    item = next((value for value in files if str(value.get("name") or "") == filename), files[0] if len(files) == 1 else None)
    if item is None:
        return error_response("RESULT_NOT_FOUND", "结果文件不存在或已过期", 404)
    return send_task_result(row, item)


@app.get("/stats/public")
def public_stats():
    with database() as connection:
        row = connection.execute("SELECT COUNT(*) AS total, COALESCE(SUM(file_size),0) AS input_bytes, COALESCE(SUM(output_size),0) AS output_bytes FROM tasks WHERE status='success'").fetchone()
    return success_response({"totalTasks": row["total"], "completedTasks": row["total"], "inputBytes": row["input_bytes"], "outputBytes": row["output_bytes"]})


@app.post("/analytics/events")
@require_auth
def analytics_event():
    payload = request.get_json(silent=True) or {}
    if not isinstance(payload, dict):
        return error_response("INVALID_EVENT", "无效的事件")
    event_name = payload.get("eventName") or payload.get("name") or payload.get("event") or ""
    if not isinstance(event_name, str) or event_name not in ANALYTICS_EVENTS:
        return error_response("INVALID_EVENT", "无效的事件")
    safe = analytics_payload(dict(payload, eventName=event_name))
    with database() as connection:
        connection.execute("INSERT INTO analytics(owner, event_name, payload, created_at) VALUES(?,?,?,?)", (g.owner, event_name, json.dumps(safe, ensure_ascii=False), int(time.time() * 1000)))
    return success_response({"accepted": True}, 202)


@app.post("/feedback")
@require_auth
def create_feedback():
    payload = request.get_json(silent=True) or {}
    if not isinstance(payload, dict):
        return error_response("INVALID_FEEDBACK", "请仅提交问题描述")
    if payload.get("contact") or payload.get("screenshots") or payload.get("screenshotCount"):
        return error_response("FEEDBACK_FIELDS_REMOVED", "反馈仅支持问题描述，请更新小程序后重试")
    description = payload.get("description")
    if not isinstance(description, str) or not 5 <= len(description.strip()) <= 2500:
        return error_response("FEEDBACK_DESCRIPTION_REQUIRED", "请填写5至2500字的问题描述")
    description = description.strip()
    if FEEDBACK_PERSONAL_INFO.search(description):
        return error_response("FEEDBACK_PERSONAL_INFO", "请仅描述问题和操作步骤，删除个人信息后再提交")
    feedback_type = payload.get("type", "其他")
    if not isinstance(feedback_type, str) or feedback_type not in FEEDBACK_TYPES:
        return error_response("INVALID_FEEDBACK_TYPE", "请选择有效的问题类型")
    client_version = str(payload.get("clientVersion") or "")
    if len(client_version) > 40 or (client_version and not re.fullmatch(r"v?\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?", client_version)):
        return error_response("INVALID_CLIENT_VERSION", "请更新小程序后重试")
    feedback_id = str(payload.get("feedbackId") or "")
    if not re.fullmatch(r"#[0-9]{8}[a-zA-Z0-9]{4,24}", feedback_id):
        feedback_id = time.strftime("#%Y%m%d") + uuid.uuid4().hex[:12]
    # Check before saving anything. A successful API call alone is not a pass.
    try:
        evidence = check_text(description, wechat_openid(), scene=2)
        if evidence.get("status") != "pass":
            raise ContentSecurityError("CONTENT_SECURITY_UNAVAILABLE", "反馈暂时无法提交，请稍后重试")
    except ContentSecurityError as exc:
        return content_security_failure(exc)
    with database() as connection:
        existing = connection.execute("SELECT owner FROM feedback WHERE feedback_id=?", (feedback_id,)).fetchone()
        if existing is not None and existing["owner"] != g.owner:
            feedback_id = time.strftime("#%Y%m%d") + uuid.uuid4().hex[:12]
        connection.execute(
            "INSERT OR IGNORE INTO feedback(feedback_id, owner, feedback_type, description, contact, client_version, screenshot_count, created_at, expires_at) VALUES(?,?,?,?,?,?,?,?,?)",
            (feedback_id, g.owner, feedback_type, description, "", client_version, 0, int(time.time() * 1000), int(time.time()) + FEEDBACK_TTL_SECONDS)
        )
    return success_response({"feedbackId": feedback_id}, 201)


restore_managed_state()
init_database()
for security_event_file in SECURITY_STATE_DIR.glob("*.json"):
    try:
        apply_security_result(json.loads(security_event_file.read_text(encoding="utf-8")))
    except Exception:
        app.logger.warning("Unable to restore a content security decision", exc_info=True)
cleanup_expired()
start_processor_threads()
threading.Thread(target=cleanup_loop, name="expired-file-cleanup", daemon=True).start()
capabilities.start()


if __name__ == "__main__":
    host = os.getenv("PDF_TOOLBOX_HOST", "0.0.0.0")
    port = int(os.getenv("PORT") or os.getenv("PDF_TOOLBOX_PORT", "8787"))
    app.run(host=host, port=port, threaded=True, debug=False)
