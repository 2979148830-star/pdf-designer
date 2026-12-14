"""Local end-to-end smoke test for the Flask service."""

import io
import os
import sys
import tempfile
import time
from pathlib import Path

import fitz


workspace = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
test_root = Path(tempfile.mkdtemp(prefix="pdf-toolbox-smoke-"))
os.environ["PDF_TOOLBOX_DATA_DIR"] = str(test_root / "storage" / "pdf-toolbox")
os.environ["PDF_TOOLBOX_DB_DIR"] = str(test_root / "database")
os.environ["PDF_TOOLBOX_WORK_DIR"] = str(test_root / "work")
os.environ["PDF_TOOLBOX_CLOUD_MOUNT_ROOT"] = str(test_root / "storage")
os.environ["PDF_TOOLBOX_WORKERS"] = "1"

from app import app  # noqa: E402


def require_success(response, expected_status=200):
    assert response.status_code == expected_status, response.get_data(as_text=True)
    body = response.get_json()
    assert body and body.get("success") is True, body
    return body["data"]


def wait_for_task(client, task_id, headers):
    deadline = time.time() + 20
    while time.time() < deadline:
        current = require_success(client.get(f"/tasks/{task_id}", headers=headers))
        if current["status"] in {"success", "failed"}:
            return current
        time.sleep(0.1)
    return current


with app.test_client() as client:
    require_success(client.get("/health"))
    session = require_success(client.post("/auth/session", json={"installationId": "smoke-installation"}))
    headers = {"Authorization": f"Bearer {session['token']}"}

    image_path = workspace / "assets" / "images" / "app-icon.png"
    uploaded = require_success(
        client.post(
            "/files",
            headers=headers,
            data={"file": (io.BytesIO(image_path.read_bytes()), "app-icon.png")},
            content_type="multipart/form-data",
        ),
        201,
    )
    task = require_success(
        client.post(
            "/tasks",
            headers=headers,
            json={
                "clientTaskId": "smoke-task",
                "toolType": "image-to-pdf",
                "files": [{"fileId": uploaded["fileId"]}],
                "params": {},
            },
        ),
        201,
    )
    assert task["status"] in {"pending", "processing", "success"}, task

    task = wait_for_task(client, task["taskId"], headers)
    assert task["status"] == "success", task

    info = require_success(client.get(f"/tasks/{task['taskId']}/download", headers=headers))
    result = client.get(info["path"], headers=headers)
    assert result.status_code == 200 and result.data.startswith(b"%PDF"), result.get_data(as_text=True)

    source_pdf = fitz.open()
    try:
        for page_number in range(1, 6):
            page = source_pdf.new_page()
            page.insert_text((72, 72), f"Smoke page {page_number}")
        source_pdf_bytes = source_pdf.tobytes()
    finally:
        source_pdf.close()
    split_upload = require_success(
        client.post(
            "/files",
            headers=headers,
            data={"file": (io.BytesIO(source_pdf_bytes), "split-source.pdf")},
            content_type="multipart/form-data",
        ),
        201,
    )
    split_task = require_success(
        client.post(
            "/tasks",
            headers=headers,
            json={
                "clientTaskId": "smoke-split-task",
                "toolType": "pdf-split",
                "files": [{"fileId": split_upload["fileId"]}],
                "params": {"splitPoints": [1, 3]},
            },
        ),
        201,
    )
    split_task = wait_for_task(client, split_task["taskId"], headers)
    assert split_task["status"] == "success", split_task
    assert split_task["resultCount"] == 3, split_task
    assert len(split_task["resultFiles"]) == 3, split_task

    split_info = require_success(client.get(f"/tasks/{split_task['taskId']}/download", headers=headers))
    assert split_info["multiple"] is True, split_info
    assert len(split_info["files"]) == 3, split_info
    split_page_counts = []
    for file_info in split_info["files"]:
        assert file_info["name"].lower().endswith(".pdf"), file_info
        split_result = client.get(file_info["path"], headers=headers)
        assert split_result.status_code == 200 and split_result.data.startswith(b"%PDF"), split_result.get_data(as_text=True)
        opened = fitz.open(stream=split_result.data, filetype="pdf")
        try:
            split_page_counts.append(opened.page_count)
        finally:
            opened.close()
    assert split_page_counts == [1, 2, 2], split_page_counts

    invalid_text_watermark = client.post(
        "/tasks",
        headers=headers,
        json={
            "clientTaskId": "smoke-empty-text-watermark",
            "toolType": "text-watermark",
            "files": [{"fileId": split_upload["fileId"]}],
            "params": {"text": "   "},
        },
    )
    assert invalid_text_watermark.status_code == 400, invalid_text_watermark.get_data(as_text=True)
    assert invalid_text_watermark.get_json()["error"]["code"] == "WATERMARK_TEXT_REQUIRED"

    text_watermark_task = require_success(
        client.post(
            "/tasks",
            headers=headers,
            json={
                "clientTaskId": "smoke-text-watermark-task",
                "toolType": "text-watermark",
                "files": [{"fileId": split_upload["fileId"]}],
                "params": {
                    "text": "仅供内部使用",
                    "fontSize": 42,
                    "opacity": 35,
                    "rotation": -30,
                    "color": "#7B3FF2",
                    "position": "center",
                },
            },
        ),
        201,
    )
    text_watermark_task = wait_for_task(client, text_watermark_task["taskId"], headers)
    assert text_watermark_task["status"] == "success", text_watermark_task
    assert text_watermark_task["toolName"] == "文字水印", text_watermark_task

    text_watermark_info = require_success(client.get(f"/tasks/{text_watermark_task['taskId']}/download", headers=headers))
    text_watermark_result = client.get(text_watermark_info["path"], headers=headers)
    assert text_watermark_result.status_code == 200 and text_watermark_result.data.startswith(b"%PDF")
    watermarked_pdf = fitz.open(stream=text_watermark_result.data, filetype="pdf")
    try:
        assert watermarked_pdf.page_count == 5
        assert all(page.get_images(full=True) for page in watermarked_pdf)
    finally:
        watermarked_pdf.close()

    state_root = Path(os.environ["PDF_TOOLBOX_DATA_DIR"]) / "state"
    assert list((state_root / "files").glob("*.json"))
    assert list((state_root / "tasks").glob("*.json"))

print(
    f"SMOKE_TEST_OK task={task['taskId']} bytes={len(result.data)} "
    f"split={split_task['taskId']} files=3 text_watermark={text_watermark_task['taskId']}"
)
