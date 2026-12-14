"""Optional OCR provider backed by the Tesseract executable.

OCR is deliberately kept behind a small provider boundary.  The PDF pipeline
can therefore report a precise configuration error instead of returning a
successful but empty result when the server has no OCR engine installed.
"""

from __future__ import annotations

import csv
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

from processors import ProcessingError


def _command() -> str:
    configured = os.getenv("PDF_TOOLBOX_TESSERACT_CMD", "").strip()
    command = configured or "tesseract"
    if configured and Path(configured).is_file():
        return configured
    if shutil.which(command):
        return command
    raise ProcessingError("OCR服务未配置，请在服务器安装Tesseract并配置PDF_TOOLBOX_TESSERACT_CMD")


def language_code(language: Any) -> str:
    value = str(language or "mixed").lower()
    mapping = {
        "zh": "chi_sim",
        "中文": "chi_sim",
        "en": "eng",
        "英文": "eng",
        "mixed": "chi_sim+eng",
        "中英": "chi_sim+eng",
    }
    return mapping.get(value, "chi_sim+eng")


def _run(args: list[str], timeout: int = 90) -> subprocess.CompletedProcess[str]:
    environment = os.environ.copy()
    tessdata = os.getenv("PDF_TOOLBOX_TESSDATA_PREFIX", "").strip()
    if tessdata:
        environment["TESSDATA_PREFIX"] = tessdata
    try:
        completed = subprocess.run(
            args,
            check=False,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            env=environment,
        )
    except subprocess.TimeoutExpired as exc:
        raise ProcessingError("OCR处理超时，请减少页数后重试") from exc
    except OSError as exc:
        raise ProcessingError("OCR服务启动失败，请检查Tesseract配置") from exc
    if completed.returncode != 0:
        detail = (completed.stderr or "").strip()
        if "Failed loading language" in detail or "Error opening data file" in detail:
            raise ProcessingError("OCR语言包未安装，请安装中文或英文语言包")
        raise ProcessingError("OCR处理失败，请检查服务器OCR配置")
    return completed


def recognize_text(image_path: Path, language: Any = "mixed") -> str:
    command = _command()
    result = _run([command, str(image_path), "stdout", "-l", language_code(language), "--psm", "6", "txt"])
    return (result.stdout or "").strip()


def recognize_words(image_path: Path, language: Any = "mixed") -> list[dict[str, Any]]:
    command = _command()
    result = _run([command, str(image_path), "stdout", "-l", language_code(language), "--psm", "6", "tsv"])
    rows = []
    reader = csv.DictReader((result.stdout or "").splitlines(), delimiter="\t")
    for row in reader:
        text = str(row.get("text") or "").strip()
        try:
            confidence = float(row.get("conf") or -1)
            left = int(row.get("left") or 0)
            top = int(row.get("top") or 0)
            width = int(row.get("width") or 0)
            height = int(row.get("height") or 0)
        except (TypeError, ValueError):
            continue
        if text and confidence >= 0 and width > 0 and height > 0:
            rows.append({"text": text, "confidence": confidence, "left": left, "top": top, "width": width, "height": height})
    return rows
