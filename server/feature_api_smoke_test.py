"""End-to-end API smoke tests for the new PDF tools."""

import io
import os
import sys
import tempfile
import time
from pathlib import Path

import fitz
from PIL import Image, ImageDraw


test_root = Path(tempfile.mkdtemp(prefix="pdf-toolbox-feature-api-"))
os.environ["PDF_TOOLBOX_DATA_DIR"] = str(test_root / "storage" / "pdf-toolbox")
os.environ["PDF_TOOLBOX_DB_DIR"] = str(test_root / "database")
os.environ["PDF_TOOLBOX_WORK_DIR"] = str(test_root / "work")
os.environ["PDF_TOOLBOX_CLOUD_MOUNT_ROOT"] = str(test_root / "storage")
os.environ["PDF_TOOLBOX_WORKERS"] = "1"
sys.path.insert(0, str(Path(__file__).resolve().parent))

from app import app  # noqa: E402


def require_success(response, expected_status=200):
    assert response.status_code == expected_status, response.get_data(as_text=True)
    body = response.get_json()
    assert body and body.get("success") is True, body
    return body["data"]


def wait_for_task(client, task_id, headers):
    deadline = time.time() + 25
    while time.time() < deadline:
        current = require_success(client.get(f"/tasks/{task_id}", headers=headers))
        if current["status"] in {"success", "failed"}:
            return current
        time.sleep(0.1)
    raise AssertionError(f"Task timeout: {task_id}")


def upload(client, headers, data, name):
    return require_success(
        client.post(
            "/files",
            headers=headers,
            data={"file": (io.BytesIO(data), name)},
            content_type="multipart/form-data",
        ),
        201,
    )


def create_task(client, headers, tool_type, files, params, suffix):
    created = require_success(
        client.post(
            "/tasks",
            headers=headers,
            json={
                "clientTaskId": f"feature-api-{suffix}",
                "toolType": tool_type,
                "files": [{"fileId": item["fileId"]} for item in files],
                "params": params,
            },
        ),
        201,
    )
    completed = wait_for_task(client, created["taskId"], headers)
    assert completed["status"] == "success", completed
    return completed


def download(client, headers, task_id):
    info = require_success(client.get(f"/tasks/{task_id}/download", headers=headers))
    response = client.get(info["path"], headers=headers)
    assert response.status_code == 200 and response.data.startswith(b"%PDF"), response.get_data(as_text=True)
    return response.data


source = fitz.open()
try:
    for page_number in range(1, 4):
        page = source.new_page(width=595, height=842)
        page.insert_text((72, 96), f"Feature API page {page_number}")
    source_bytes = source.tobytes()
finally:
    source.close()

signature = Image.new("RGBA", (500, 180), (255, 255, 255, 0))
signature_draw = ImageDraw.Draw(signature)
signature_draw.line([(30, 125), (120, 70), (210, 120), (300, 50), (460, 100)], fill=(28, 72, 170, 255), width=12)
signature_buffer = io.BytesIO()
signature.save(signature_buffer, format="PNG")

signature_two = Image.new("RGBA", (420, 160), (255, 255, 255, 0))
signature_two_draw = ImageDraw.Draw(signature_two)
signature_two_draw.ellipse((42, 24, 150, 132), outline=(190, 62, 52, 255), width=10)
signature_two_draw.line([(170, 112), (250, 42), (370, 112)], fill=(190, 62, 52, 255), width=12)
signature_two_buffer = io.BytesIO()
signature_two.save(signature_two_buffer, format="PNG")

with app.test_client() as client:
    require_success(client.get("/health"))
    session = require_success(client.post("/auth/session", json={"installationId": "feature-api-installation"}))
    headers = {"Authorization": f"Bearer {session['token']}"}

    source_file = upload(client, headers, source_bytes, "feature-source.pdf")
    assert source_file["encrypted"] is False and source_file["pageCount"] == 3

    encrypted_task = create_task(client, headers, "encrypt-pdf", [source_file], {"password": "api-1234"}, "encryption")
    encrypted_bytes = download(client, headers, encrypted_task["taskId"])
    encrypted_doc = fitz.open(stream=encrypted_bytes, filetype="pdf")
    try:
        assert encrypted_doc.needs_pass and encrypted_doc.authenticate("api-1234")
    finally:
        encrypted_doc.close()
    encrypted_file = upload(client, headers, encrypted_bytes, "api-encrypted.pdf")
    decrypted_task = create_task(client, headers, "decrypt-pdf", [encrypted_file], {"password": "api-1234"}, "decryption")
    decrypted_bytes = download(client, headers, decrypted_task["taskId"])
    assert not fitz.open(stream=decrypted_bytes, filetype="pdf").needs_pass

    decorated_task = create_task(
        client,
        headers,
        "page-decoration",
        [source_file],
        {
            "headerText": "项目资料",
            "footerText": "内部文件",
            "pageNumber": True,
            "numberFormat": "chinese",
            "headerAlign": "center",
            "footerAlign": "right",
            "fontSize": 11,
            "color": "#3B82F6",
        },
        "decoration",
    )
    decorated_bytes = download(client, headers, decorated_task["taskId"])
    decorated_doc = fitz.open(stream=decorated_bytes, filetype="pdf")
    try:
        assert decorated_doc.page_count == 3
        assert all(page.get_images(full=True) for page in decorated_doc)
    finally:
        decorated_doc.close()

    multi_text_task = create_task(
        client,
        headers,
        "text-watermark",
        [source_file],
        {
            "watermarks": [
                {"text": "内部资料", "fontSize": 30, "opacity": 28, "rotation": -20, "color": "#6B7280", "position": "top-left"},
                {"text": "仅供审核", "fontSize": 24, "opacity": 24, "rotation": 18, "color": "#EF4444", "position": "bottom-right"},
            ],
            "applyAll": True,
        },
        "multi-text-watermark",
    )
    multi_text_bytes = download(client, headers, multi_text_task["taskId"])
    multi_text_doc = fitz.open(stream=multi_text_bytes, filetype="pdf")
    try:
        assert multi_text_doc.page_count == 3
        assert all(len(page.get_images(full=True)) >= 2 for page in multi_text_doc)
    finally:
        multi_text_doc.close()

    signature_file = upload(client, headers, signature_buffer.getvalue(), "signature.png")
    signature_two_file = upload(client, headers, signature_two_buffer.getvalue(), "signature-two.png")
    signature_task = create_task(
        client,
        headers,
        "signature",
        [source_file, signature_file],
        {"pages": [2], "x": 0.52, "y": 0.72, "width": 0.32, "height": 0.12},
        "signature",
    )
    signed_bytes = download(client, headers, signature_task["taskId"])
    signed_doc = fitz.open(stream=signed_bytes, filetype="pdf")
    try:
        image_counts = [len(page.get_images(full=True)) for page in signed_doc]
        assert image_counts == [0, 1, 0], image_counts
    finally:
        signed_doc.close()

    multi_signature_task = create_task(
        client,
        headers,
        "signature",
        [source_file, signature_file, signature_two_file],
        {
            "pages": [1, 3],
            "signatures": [
                {"x": 0.12, "y": 0.2, "width": 0.16, "height": 0.08, "rotation": -12},
                {"x": 0.62, "y": 0.68, "width": 0.14, "height": 0.08, "rotation": 24},
            ],
        },
        "multi-signature",
    )
    multi_signed_bytes = download(client, headers, multi_signature_task["taskId"])
    multi_signed_doc = fitz.open(stream=multi_signed_bytes, filetype="pdf")
    try:
        image_counts = [len(page.get_images(full=True)) for page in multi_signed_doc]
        assert image_counts == [2, 0, 2], image_counts
    finally:
        multi_signed_doc.close()

print(
    "FEATURE_API_SMOKE_TEST_OK "
    f"encryption={encrypted_task['taskId']} decryption={decrypted_task['taskId']} decorate={decorated_task['taskId']} multiText={multi_text_task['taskId']} "
    f"signature={signature_task['taskId']} multiSignature={multi_signature_task['taskId']}"
)
