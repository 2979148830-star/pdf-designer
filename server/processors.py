import io
import os
import re
import zipfile
from pathlib import Path
from typing import Any, Callable

import fitz
from PIL import Image, ImageColor, ImageDraw, ImageFont
from docx import Document
from docx.shared import Inches, Pt

from office import convert_office


class ProcessingError(RuntimeError):
    pass


def safe_stem(name: str) -> str:
    stem = Path(name or "result").stem
    cleaned = re.sub(r"[\\/:*?\"<>|\x00-\x1f]+", "_", stem).strip(" ._")
    return cleaned[:80] or "result"


def save_pdf(document: fitz.Document, output: Path) -> Path:
    output.parent.mkdir(parents=True, exist_ok=True)
    document.save(str(output), garbage=4, clean=True, deflate=True, deflate_images=True, deflate_fonts=True)
    if not output.exists() or output.stat().st_size == 0:
        raise ProcessingError("PDF 结果生成失败")
    return output


def require_pdf(source: Path) -> fitz.Document:
    try:
        document = fitz.open(str(source))
    except Exception as exc:
        raise ProcessingError(f"无法打开 PDF: {exc}") from exc
    if document.needs_pass:
        document.close()
        raise ProcessingError("暂不支持有密码的 PDF")
    return document


def open_pdf_with_password(source: Path, password: str) -> fitz.Document:
    try:
        document = fitz.open(str(source))
    except Exception as exc:
        raise ProcessingError(f"无法打开 PDF: {exc}") from exc
    if not document.needs_pass:
        document.close()
        raise ProcessingError("该 PDF 未设置打开密码")
    if not password or not document.authenticate(password):
        document.close()
        raise ProcessingError("密码错误，请检查后重新输入")
    return document


def save_pdf_with_options(document: fitz.Document, output: Path, **options: Any) -> Path:
    output.parent.mkdir(parents=True, exist_ok=True)
    document.save(str(output), garbage=4, clean=True, deflate=True, **options)
    if not output.exists() or output.stat().st_size == 0:
        raise ProcessingError("PDF 结果生成失败")
    return output


def encrypt_pdf(source: Path, output: Path, params: dict[str, Any]) -> Path:
    password = str(params.get("password") or "")
    if len(password) < 4 or len(password) > 64:
        raise ProcessingError("打开密码需为4至64个字符")
    document = require_pdf(source)
    try:
        permissions = int(
            fitz.PDF_PERM_ACCESSIBILITY
            | fitz.PDF_PERM_PRINT
            | fitz.PDF_PERM_COPY
            | fitz.PDF_PERM_ANNOTATE
        )
        return save_pdf_with_options(
            document,
            output,
            encryption=fitz.PDF_ENCRYPT_AES_256,
            owner_pw=password,
            user_pw=password,
            permissions=permissions,
        )
    finally:
        document.close()


def decrypt_pdf(source: Path, output: Path, params: dict[str, Any]) -> Path:
    password = str(params.get("password") or "")
    if not password or len(password) > 64:
        raise ProcessingError("请输入有效的 PDF 密码")
    document = open_pdf_with_password(source, password)
    try:
        return save_pdf_with_options(document, output, encryption=fitz.PDF_ENCRYPT_NONE)
    finally:
        document.close()


def checked_pages(values: Any, page_count: int, allow_empty: bool = False) -> list[int]:
    pages = []
    for value in values or []:
        try:
            index = int(value) - 1
        except (TypeError, ValueError):
            continue
        if 0 <= index < page_count and index not in pages:
            pages.append(index)
    if not pages and not allow_empty:
        raise ProcessingError("没有有效的页面参数")
    return pages


def subset_pdf(source: Path, output: Path, indices: list[int]) -> Path:
    source_doc = require_pdf(source)
    result = fitz.open()
    try:
        for index in indices:
            result.insert_pdf(source_doc, from_page=index, to_page=index)
        return save_pdf(result, output)
    finally:
        result.close()
        source_doc.close()


def merge_pdfs(sources: list[dict[str, Any]], output: Path) -> Path:
    result = fitz.open()
    try:
        for item in sources:
            source = require_pdf(Path(item["path"]))
            try:
                result.insert_pdf(source)
            finally:
                source.close()
        if result.page_count == 0:
            raise ProcessingError("没有可合并的 PDF 页面")
        return save_pdf(result, output)
    finally:
        result.close()


def split_pdf(source: Path, output_dir: Path, split_points: Any, stem: str) -> list[Path]:
    document = require_pdf(source)
    try:
        points = sorted({int(value) for value in (split_points or []) if 0 < int(value) < document.page_count})
        bounds = [0] + points + [document.page_count]
        outputs = []
        for part, (start, end) in enumerate(zip(bounds, bounds[1:]), start=1):
            piece = fitz.open()
            try:
                piece.insert_pdf(document, from_page=start, to_page=end - 1)
                output = output_dir / f"{stem}_{part:02d}_第{start + 1}-{end}页.pdf"
                outputs.append(save_pdf(piece, output))
            finally:
                piece.close()
        return outputs
    finally:
        document.close()


def images_to_pdf(sources: list[dict[str, Any]], output: Path) -> Path:
    result = fitz.open()
    try:
        for item in sources:
            with Image.open(item["path"]) as image:
                image = image.convert("RGB")
                buffer = io.BytesIO()
                image.save(buffer, format="JPEG", quality=94, optimize=True)
                width, height = image.size
                scale = min(1.0, 2000.0 / max(width, height))
                page = result.new_page(width=max(1, width * scale), height=max(1, height * scale))
                page.insert_image(page.rect, stream=buffer.getvalue(), keep_proportion=True)
        if result.page_count == 0:
            raise ProcessingError("没有可转换的图片")
        return save_pdf(result, output)
    finally:
        result.close()


def pdf_to_images(source: Path, output_dir: Path, stem: str) -> Path:
    document = require_pdf(source)
    zip_path = output_dir / f"{stem}_图片.zip"
    try:
        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            for index, page in enumerate(document, start=1):
                pixmap = page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
                archive.writestr(f"{stem}_{index:03d}.jpg", pixmap.tobytes("jpeg", jpg_quality=90))
        return zip_path
    finally:
        document.close()


def pdf_to_word_fallback(source: Path, output: Path) -> Path:
    """Create a layout-faithful DOCX when native PDF reflow is unreliable.

    Each source page is embedded as a sharp full-page image. This preserves
    Chinese formulas, diagrams and annotations that Word's PDF reflow may
    otherwise corrupt or spend an unbounded amount of time reconstructing.
    """
    pdf = require_pdf(source)
    word = Document()
    section = word.sections[0]
    section.page_width = Inches(8.27)
    section.page_height = Inches(11.69)
    section.top_margin = Inches(0.05)
    section.bottom_margin = Inches(0.05)
    section.left_margin = Inches(0.05)
    section.right_margin = Inches(0.05)
    try:
        for index, page in enumerate(pdf):
            pixmap = page.get_pixmap(matrix=fitz.Matrix(1.7, 1.7), alpha=False)
            paragraph = word.add_paragraph()
            paragraph.paragraph_format.space_before = Pt(0)
            paragraph.paragraph_format.space_after = Pt(0)
            paragraph.paragraph_format.line_spacing = 1
            run = paragraph.add_run()
            run.add_picture(io.BytesIO(pixmap.tobytes("png")), width=Inches(8.17))
        output.parent.mkdir(parents=True, exist_ok=True)
        word.save(output)
    finally:
        pdf.close()
    if not output.exists() or output.stat().st_size == 0:
        raise ProcessingError("PDF 转 Word 结果生成失败")
    return output


def compress_pdf(source: Path, output: Path, strength: int) -> Path:
    source_doc = require_pdf(source)
    strength = max(1, min(100, int(strength or 40)))
    try:
        # PyMuPDF's normal save options only clean the PDF structure. They do
        # not recompress images that are already stored with compression, so a
        # low slider value previously produced a file with virtually the same
        # size. Rewrite embedded images at every level while preserving text,
        # vectors, links and page structure.
        dpi = max(90, round(220 - strength * 1.3))
        quality = max(40, round(92 - strength * 0.52))
        source_doc.rewrite_images(
            dpi_threshold=dpi + 20,
            dpi_target=dpi,
            quality=quality,
            lossy=True,
            lossless=True,
            bitonal=False,
            color=True,
            gray=True,
        )
        return save_pdf(source_doc, output)
    finally:
        source_doc.close()


def rotate_pdf(source: Path, output: Path, rotations: Any) -> Path:
    document = require_pdf(source)
    rotate_map = {}
    for item in rotations or []:
        try:
            rotate_map[int(item.get("page")) - 1] = int(item.get("rotation", 0))
        except (AttributeError, TypeError, ValueError):
            continue
    try:
        for index, angle in rotate_map.items():
            if 0 <= index < document.page_count:
                page = document[index]
                page.set_rotation((page.rotation + angle) % 360)
        return save_pdf(document, output)
    finally:
        document.close()


def crop_pdf(source: Path, output: Path, params: dict[str, Any]) -> Path:
    x = max(0.0, min(0.95, float(params.get("x", 0))))
    y = max(0.0, min(0.95, float(params.get("y", 0))))
    width = max(0.01, min(1.0 - x, float(params.get("width", 1))))
    height = max(0.01, min(1.0 - y, float(params.get("height", 1))))
    document = require_pdf(source)
    try:
        scope = str(params.get("scope") or "all")
        if scope == "current":
            page_indices = checked_pages([params.get("page", 1)], document.page_count)
        elif scope == "selected":
            page_indices = checked_pages(params.get("pages"), document.page_count)
        else:
            page_indices = list(range(document.page_count))
        target_pages = set(page_indices)
        for index, page in enumerate(document):
            if index not in target_pages:
                continue
            rect = page.rect
            clip = fitz.Rect(
                rect.x0 + rect.width * x,
                rect.y0 + rect.height * y,
                rect.x0 + rect.width * (x + width),
                rect.y0 + rect.height * (y + height),
            )
            page.set_cropbox(clip)
        return save_pdf(document, output)
    finally:
        document.close()


def prepare_watermark(path: Path, opacity: int, rotation: int) -> tuple[bytes, float]:
    with Image.open(path) as source:
        image = source.convert("RGBA")
        alpha = image.getchannel("A").point(lambda value: int(value * max(0.0, min(1.0, opacity / 100))))
        image.putalpha(alpha)
        if rotation:
            image = image.rotate(-rotation, expand=True, resample=Image.Resampling.BICUBIC)
        ratio = image.height / max(1, image.width)
        buffer = io.BytesIO()
        image.save(buffer, format="PNG", optimize=True)
        return buffer.getvalue(), ratio


def watermark_pdf(source: Path, watermark: Path, output: Path, params: dict[str, Any]) -> Path:
    data, aspect = prepare_watermark(watermark, int(params.get("opacity", 55)), int(params.get("rotation", 0)))
    size_ratio = max(0.05, min(0.8, float(params.get("size", 34)) / 100))
    position = params.get("position", "center")
    document = require_pdf(source)
    try:
        for page in document:
            rect = page.rect
            width = rect.width * size_ratio
            height = min(rect.height * 0.8, width * aspect)
            margin = min(rect.width, rect.height) * 0.04
            columns = {"left": rect.x0 + margin, "center": rect.x0 + (rect.width - width) / 2, "right": rect.x1 - margin - width}
            rows = {"top": rect.y0 + margin, "center": rect.y0 + (rect.height - height) / 2, "bottom": rect.y1 - margin - height}
            if "left" in position:
                column = "left"
            elif "right" in position:
                column = "right"
            else:
                column = "center"
            if "top" in position:
                row = "top"
            elif "bottom" in position:
                row = "bottom"
            else:
                row = "center"
            target = fitz.Rect(columns[column], rows[row], columns[column] + width, rows[row] + height)
            page.insert_image(target, stream=data, keep_proportion=True, overlay=True)
        return save_pdf(document, output)
    finally:
        document.close()


def cjk_font_path() -> Path:
    configured = os.getenv("PDF_TOOLBOX_CJK_FONT", "").strip()
    candidates = [
        configured,
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJKsc-Regular.otf",
        "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
        "C:/Windows/Fonts/msyh.ttc",
        "C:/Windows/Fonts/simhei.ttf",
        "C:/Windows/Fonts/simsun.ttc",
    ]
    for value in candidates:
        if value and Path(value).is_file():
            return Path(value)
    raise ProcessingError("服务器缺少中文字体，暂时无法生成文字水印")


def bounded_number(value: Any, default: float, minimum: float, maximum: float) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        number = default
    return max(minimum, min(maximum, number))


def prepare_text_watermark(params: dict[str, Any]) -> tuple[bytes, float, float]:
    text = " ".join(str(params.get("text") or "").split())
    if not text:
        raise ProcessingError("请输入水印文字")
    if len(text) > 50:
        raise ProcessingError("水印文字最多50个字符")

    font_size = bounded_number(params.get("fontSize"), 42, 12, 96)
    opacity = bounded_number(params.get("opacity"), 35, 0, 100)
    rotation = bounded_number(params.get("rotation"), -30, -180, 180)
    color_value = str(params.get("color") or "#6B7280")
    try:
        red, green, blue = ImageColor.getrgb(color_value)
    except ValueError:
        red, green, blue = ImageColor.getrgb("#6B7280")

    render_scale = 4
    font = ImageFont.truetype(str(cjk_font_path()), max(1, round(font_size * render_scale)))
    probe = Image.new("RGBA", (1, 1), (0, 0, 0, 0))
    probe_draw = ImageDraw.Draw(probe)
    bounds = probe_draw.textbbox((0, 0), text, font=font)
    padding = max(8, round(font_size * render_scale * 0.28))
    width = max(1, bounds[2] - bounds[0] + padding * 2)
    height = max(1, bounds[3] - bounds[1] + padding * 2)
    image = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.text(
        (padding - bounds[0], padding - bounds[1]),
        text,
        font=font,
        fill=(red, green, blue, round(255 * opacity / 100)),
    )
    if rotation:
        image = image.rotate(-rotation, expand=True, resample=Image.Resampling.BICUBIC)
    buffer = io.BytesIO()
    image.save(buffer, format="PNG", optimize=True)
    return buffer.getvalue(), image.width / render_scale, image.height / render_scale


def text_watermark_pdf(source: Path, output: Path, params: dict[str, Any]) -> Path:
    valid_positions = {
        "top-left", "top-center", "top-right",
        "middle-left", "center", "middle-right",
        "bottom-left", "bottom-center", "bottom-right",
    }
    raw_watermarks = params.get("watermarks")
    if isinstance(raw_watermarks, list):
        watermark_params = [item for item in raw_watermarks if isinstance(item, dict)]
    else:
        watermark_params = [params]
    prepared = []
    for item in watermark_params[:6]:
        text = " ".join(str(item.get("text") or "").split())
        if not text:
            continue
        item = dict(item)
        item["text"] = text
        position = str(item.get("position") or "center")
        if position not in valid_positions:
            item["position"] = "center"
        data, natural_width, natural_height = prepare_text_watermark(item)
        prepared.append((data, natural_width, natural_height, position))
    if not prepared:
        raise ProcessingError("请输入水印文字")

    document = require_pdf(source)
    try:
        for page in document:
            rect = page.rect
            for data, natural_width, natural_height, position in prepared:
                scale = min(1.0, rect.width * 0.82 / natural_width, rect.height * 0.42 / natural_height)
                width = natural_width * scale
                height = natural_height * scale
                margin = min(rect.width, rect.height) * 0.04
                columns = {
                    "left": rect.x0 + margin,
                    "center": rect.x0 + (rect.width - width) / 2,
                    "right": rect.x1 - margin - width,
                }
                rows = {
                    "top": rect.y0 + margin,
                    "center": rect.y0 + (rect.height - height) / 2,
                    "bottom": rect.y1 - margin - height,
                }
                column = "left" if "left" in position else "right" if "right" in position else "center"
                row = "top" if "top" in position else "bottom" if "bottom" in position else "center"
                target = fitz.Rect(columns[column], rows[row], columns[column] + width, rows[row] + height)
                page.insert_image(target, stream=data, keep_proportion=True, overlay=True)
        return save_pdf(document, output)
    finally:
        document.close()


def prepare_text_label(text: str, font_size: float, color_value: str) -> tuple[bytes, float, float]:
    try:
        red, green, blue = ImageColor.getrgb(color_value)
    except ValueError:
        red, green, blue = ImageColor.getrgb("#5B6578")
    render_scale = 3
    font = ImageFont.truetype(str(cjk_font_path()), max(1, round(font_size * render_scale)))
    probe = Image.new("RGBA", (1, 1), (0, 0, 0, 0))
    bounds = ImageDraw.Draw(probe).textbbox((0, 0), text, font=font)
    padding = max(4, round(font_size * render_scale * 0.25))
    width = max(1, bounds[2] - bounds[0] + padding * 2)
    height = max(1, bounds[3] - bounds[1] + padding * 2)
    image = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    ImageDraw.Draw(image).text(
        (padding - bounds[0], padding - bounds[1]),
        text,
        font=font,
        fill=(red, green, blue, 255),
    )
    buffer = io.BytesIO()
    image.save(buffer, format="PNG", optimize=True)
    return buffer.getvalue(), width / render_scale, height / render_scale


def insert_text_label(page: fitz.Page, text: str, placement: str, align: str, font_size: float, color: str, row_offset: int = 0) -> None:
    if not text:
        return
    data, natural_width, natural_height = prepare_text_label(text, font_size, color)
    rect = page.rect
    margin = min(rect.width, rect.height) * 0.035
    max_width = rect.width - margin * 2
    scale = min(1.0, max_width / max(1, natural_width))
    width = natural_width * scale
    height = natural_height * scale
    if align == "left":
        x = rect.x0 + margin
    elif align == "right":
        x = rect.x1 - margin - width
    else:
        x = rect.x0 + (rect.width - width) / 2
    gap = max(3, font_size * 0.3)
    if placement == "header":
        y = rect.y0 + margin + row_offset * (height + gap)
    else:
        y = rect.y1 - margin - height - row_offset * (height + gap)
    page.insert_image(fitz.Rect(x, y, x + width, y + height), stream=data, keep_proportion=True, overlay=True)


def decorate_pdf(source: Path, output: Path, params: dict[str, Any]) -> Path:
    header_text = " ".join(str(params.get("headerText") or "").split())[:60]
    footer_text = " ".join(str(params.get("footerText") or "").split())[:60]
    add_page_number = bool(params.get("pageNumber"))
    if not header_text and not footer_text and not add_page_number:
        raise ProcessingError("请至少设置页码、页眉或页脚中的一项")
    header_align = str(params.get("headerAlign") or "center")
    footer_align = str(params.get("footerAlign") or "center")
    if header_align not in {"left", "center", "right"}:
        header_align = "center"
    if footer_align not in {"left", "center", "right"}:
        footer_align = "center"
    number_format = str(params.get("numberFormat") or "chinese")
    font_size = bounded_number(params.get("fontSize"), 11, 8, 24)
    color = str(params.get("color") or "#5B6578")
    document = require_pdf(source)
    try:
        total = document.page_count
        for index, page in enumerate(document):
            insert_text_label(page, header_text, "header", header_align, font_size, color)
            footer_offset = 1 if add_page_number and footer_text else 0
            insert_text_label(page, footer_text, "footer", footer_align, font_size, color, footer_offset)
            if add_page_number:
                if number_format == "fraction":
                    label = f"{index + 1} / {total}"
                elif number_format == "number":
                    label = str(index + 1)
                else:
                    label = f"第 {index + 1} 页 / 共 {total} 页"
                insert_text_label(page, label, "footer", "center", font_size, color)
        return save_pdf(document, output)
    finally:
        document.close()


def prepare_signature(path: Path, rotation: float = 0) -> bytes:
    with Image.open(path) as source:
        image = source.convert("RGBA")
        alpha_bounds = image.getchannel("A").getbbox()
        if alpha_bounds:
            image = image.crop(alpha_bounds)
        scale = min(1.0, 1600 / max(1, image.width, image.height))
        if scale < 1.0:
            image = image.resize((max(1, round(image.width * scale)), max(1, round(image.height * scale))), Image.Resampling.LANCZOS)
        rotation = bounded_number(rotation, 0, -180, 180)
        if rotation:
            image = image.rotate(-rotation, expand=True, resample=Image.Resampling.BICUBIC)
        buffer = io.BytesIO()
        image.save(buffer, format="PNG", optimize=True)
        return buffer.getvalue()


def sign_pdf(source: Path, signatures: list[Path], output: Path, params: dict[str, Any]) -> Path:
    raw_placements = params.get("signatures")
    placements = raw_placements if isinstance(raw_placements, list) else [params]
    prepared = []
    for index, placement in enumerate(placements[:6]):
        if not isinstance(placement, dict):
            placement = {}
        try:
            file_index = int(placement.get("fileIndex", index))
        except (TypeError, ValueError):
            file_index = index
        if not 0 <= file_index < len(signatures):
            continue
        rotation = bounded_number(placement.get("rotation"), 0, -180, 180)
        prepared.append({
            "data": prepare_signature(signatures[file_index], rotation),
            "x": bounded_number(placement.get("x"), 0.5, 0, 0.995),
            "y": bounded_number(placement.get("y"), 0.72, 0, 0.995),
            "width": bounded_number(placement.get("width"), 0.28, 0.01, 0.8),
            "height": bounded_number(placement.get("height"), 0.12, 0.008, 0.6),
        })
    if not prepared:
        raise ProcessingError("任务缺少有效的签名图片")
    document = require_pdf(source)
    try:
        pages = checked_pages(params.get("pages"), document.page_count)
        for page_index in pages:
            page = document[page_index]
            rect = page.rect
            for item in prepared:
                safe_width = min(item["width"], 1 - item["x"])
                safe_height = min(item["height"], 1 - item["y"])
                target = fitz.Rect(
                    rect.x0 + rect.width * item["x"],
                    rect.y0 + rect.height * item["y"],
                    rect.x0 + rect.width * (item["x"] + safe_width),
                    rect.y0 + rect.height * (item["y"] + safe_height),
                )
                page.insert_image(target, stream=item["data"], keep_proportion=True, overlay=True)
        return save_pdf(document, output)
    finally:
        document.close()


def normalize_width(source: Path, output: Path) -> Path:
    document = require_pdf(source)
    result = fitz.open()
    try:
        target_width = max(page.rect.width for page in document)
        for index, page in enumerate(document):
            height = page.rect.height * target_width / page.rect.width
            target = result.new_page(width=target_width, height=height)
            target.show_pdf_page(target.rect, document, index, keep_proportion=True)
        return save_pdf(result, output)
    finally:
        result.close()
        document.close()


def merge_pages(source: Path, output: Path, params: dict[str, Any] | None = None) -> Path:
    params = params or {}
    rows = max(1, min(2, int(params.get("rows") or 2)))
    cols = max(1, min(2, int(params.get("cols") or 1)))
    document = require_pdf(source)
    result = fitz.open()
    try:
        per_sheet = rows * cols
        for start in range(0, document.page_count, per_sheet):
            indexes = list(range(start, min(start + per_sheet, document.page_count)))
            column_widths = [0.0] * cols
            row_heights = [0.0] * rows
            for offset, index in enumerate(indexes):
                row, col = divmod(offset, cols)
                page = document[index]
                column_widths[col] = max(column_widths[col], page.rect.width)
                row_heights[row] = max(row_heights[row], page.rect.height)
            target = result.new_page(width=sum(column_widths), height=sum(row_heights))
            top = 0.0
            for row in range(rows):
                left = 0.0
                for col in range(cols):
                    offset = row * cols + col
                    if offset < len(indexes):
                        target.show_pdf_page(fitz.Rect(left, top, left + column_widths[col], top + row_heights[row]), document, indexes[offset], keep_proportion=True)
                    left += column_widths[col]
                top += row_heights[row]
        return save_pdf(result, output)
    finally:
        result.close()
        document.close()


def split_pages(source: Path, output: Path, rows: int, cols: int, order: str) -> Path:
    rows = max(1, min(4, int(rows or 2)))
    cols = max(1, min(4, int(cols or 2)))
    document = require_pdf(source)
    result = fitz.open()
    try:
        for page_index, page in enumerate(document):
            rect = page.rect
            cells = [(row, col) for row in range(rows) for col in range(cols)]
            if order == "reverse":
                cells = [(row, col) for row in range(rows) for col in reversed(range(cols))]
            for row, col in cells:
                clip = fitz.Rect(
                    rect.x0 + rect.width * col / cols,
                    rect.y0 + rect.height * row / rows,
                    rect.x0 + rect.width * (col + 1) / cols,
                    rect.y0 + rect.height * (row + 1) / rows,
                )
                target = result.new_page(width=clip.width, height=clip.height)
                target.show_pdf_page(target.rect, document, page_index, clip=clip, keep_proportion=True)
        return save_pdf(result, output)
    finally:
        result.close()
        document.close()


def _open_optional_password(source: Path, password: str = "") -> fitz.Document:
    """Open a PDF with an optional current password for security operations."""
    try:
        probe = fitz.open(str(source))
    except Exception as exc:
        raise ProcessingError(f"无法打开 PDF: {exc}") from exc
    needs_password = probe.needs_pass
    probe.close()
    return open_pdf_with_password(source, password) if needs_password else require_pdf(source)


def change_pdf_password(source: Path, output: Path, params: dict[str, Any]) -> Path:
    current = str(params.get("currentPassword") or params.get("password") or "")
    new_password = str(params.get("newPassword") or "")
    if len(new_password) < 4 or len(new_password) > 64:
        raise ProcessingError("新密码需为4至64个字符")
    document = open_pdf_with_password(source, current)
    try:
        permissions = int(
            fitz.PDF_PERM_ACCESSIBILITY
            | fitz.PDF_PERM_PRINT
            | fitz.PDF_PERM_COPY
            | fitz.PDF_PERM_ANNOTATE
        )
        return save_pdf_with_options(
            document,
            output,
            encryption=fitz.PDF_ENCRYPT_AES_256,
            owner_pw=new_password,
            user_pw=new_password,
            permissions=permissions,
        )
    finally:
        document.close()


def set_pdf_permissions(source: Path, output: Path, params: dict[str, Any]) -> Path:
    document = _open_optional_password(source, str(params.get("currentPassword") or ""))
    try:
        permissions = fitz.PDF_PERM_ACCESSIBILITY
        if bool(params.get("print", True)):
            permissions |= fitz.PDF_PERM_PRINT
        if bool(params.get("copy", True)):
            permissions |= fitz.PDF_PERM_COPY
        if bool(params.get("edit", False)):
            permissions |= fitz.PDF_PERM_MODIFY | fitz.PDF_PERM_ANNOTATE
        # The owner password is intentionally generated and never persisted.
        owner_password = os.urandom(16).hex()
        return save_pdf_with_options(
            document,
            output,
            encryption=fitz.PDF_ENCRYPT_AES_256,
            owner_pw=owner_password,
            user_pw="",
            permissions=int(permissions),
        )
    finally:
        document.close()


def clear_pdf_metadata(source: Path, output: Path) -> Path:
    document = require_pdf(source)
    try:
        document.set_metadata({})
        delete_xml = getattr(document, "del_xml_metadata", None)
        if callable(delete_xml):
            delete_xml()
        return save_pdf(document, output)
    finally:
        document.close()


def selected_page_indices(params: dict[str, Any], page_count: int) -> list[int]:
    raw = params.get("pages")
    if raw is None or raw == []:
        return list(range(page_count))
    return checked_pages(raw, page_count)


def pdf_to_long_images(
    source: Path,
    output_dir: Path,
    stem: str,
    params: dict[str, Any],
    progress: Callable[[int], None] | None = None,
) -> list[Path]:
    document = require_pdf(source)
    quality_name = str(params.get("quality") or "standard")
    dpi = 216 if quality_name == "high" else 144
    max_width = 6000
    max_height = 20000
    images: list[Image.Image] = []
    outputs: list[Path] = []
    segment_number = 1
    page_indices = selected_page_indices(params, document.page_count)

    def flush() -> None:
        nonlocal segment_number
        if not images:
            return
        width = max(image.width for image in images)
        height = sum(image.height for image in images)
        canvas = Image.new("RGB", (width, height), "white")
        offset = 0
        for image in images:
            canvas.paste(image, (0, offset))
            offset += image.height
        target = output_dir / f"{stem}_长图_{segment_number:02d}.jpg"
        canvas.save(target, format="JPEG", quality=94 if quality_name == "high" else 88, optimize=True)
        outputs.append(target)
        segment_number += 1
        for image in images:
            image.close()
        images.clear()

    try:
        for offset, page_index in enumerate(page_indices, start=1):
            pixmap = document[page_index].get_pixmap(matrix=fitz.Matrix(dpi / 72, dpi / 72), alpha=False)
            image = Image.open(io.BytesIO(pixmap.tobytes("png"))).convert("RGB")
            scale = min(1.0, max_width / max(1, image.width))
            if scale < 1:
                image = image.resize((max(1, round(image.width * scale)), max(1, round(image.height * scale))), Image.Resampling.LANCZOS)
            if image.height > max_height:
                scale = max_height / image.height
                image = image.resize((max(1, round(image.width * scale)), max_height), Image.Resampling.LANCZOS)
            if images and sum(item.height for item in images) + image.height > max_height:
                flush()
            images.append(image)
            if progress:
                progress(20 + round(offset * 70 / max(1, len(page_indices))))
        flush()
        if not outputs:
            raise ProcessingError("没有可生成的页面")
        return outputs
    finally:
        for image in images:
            image.close()
        document.close()


def pdf_to_a4(source: Path, output: Path, params: dict[str, Any]) -> Path:
    document = require_pdf(source)
    result = fitz.open()
    forced = str(params.get("orientation") or "auto")
    try:
        for index, page in enumerate(document):
            is_landscape = page.rect.width > page.rect.height
            if forced == "portrait":
                width, height = 595.0, 842.0
            elif forced == "landscape":
                width, height = 842.0, 595.0
            elif is_landscape:
                width, height = 842.0, 595.0
            else:
                width, height = 595.0, 842.0
            target = result.new_page(width=width, height=height)
            target.show_pdf_page(target.rect, document, index, keep_proportion=True)
        return save_pdf(result, output)
    finally:
        result.close()
        document.close()


def insert_blank_pages(source: Path, output: Path, params: dict[str, Any]) -> Path:
    document = require_pdf(source)
    result = fitz.open()
    try:
        result.insert_pdf(document)
        count = max(1, min(20, int(params.get("count") or 1)))
        position = str(params.get("position") or "after")
        page_number = max(1, min(document.page_count, int(params.get("page") or document.page_count)))
        if position == "start":
            target = 0
        elif position == "end":
            target = result.page_count
        elif position == "before":
            target = page_number - 1
        else:
            target = page_number
        reference_index = max(0, min(document.page_count - 1, target - 1 if target > 0 else 0))
        reference = document[reference_index].rect
        for _ in range(count):
            result.new_page(width=reference.width, height=reference.height)
            result.move_page(result.page_count - 1, min(target, result.page_count - 1))
        return save_pdf(result, output)
    finally:
        result.close()
        document.close()


def duplicate_pages(source: Path, output: Path, params: dict[str, Any]) -> Path:
    document = require_pdf(source)
    result = fitz.open()
    try:
        result.insert_pdf(document)
        selected = checked_pages(params.get("pages"), document.page_count)
        count = max(1, min(10, int(params.get("count") or 1)))
        position = str(params.get("position") or "after")
        for source_index in reversed(selected):
            target = source_index if position == "before" else source_index + 1
            for _ in range(count):
                result.insert_pdf(document, from_page=source_index, to_page=source_index)
                result.move_page(result.page_count - 1, min(target, result.page_count - 1))
                if position != "before":
                    target += 1
        return save_pdf(result, output)
    finally:
        result.close()
        document.close()


def extract_text_pdf(source: Path, output: Path, params: dict[str, Any]) -> Path:
    document = require_pdf(source)
    try:
        indices = selected_page_indices(params, document.page_count)
        sections = []
        for index in indices:
            text = document[index].get_text("text").strip()
            if text:
                sections.append(f"===== 第 {index + 1} 页 =====\n{text}")
        if not sections:
            raise ProcessingError("该PDF可能是扫描文档，建议使用PDF文字识别 OCR")
        output.write_text("\n\n".join(sections) + "\n", encoding="utf-8")
        return output
    finally:
        document.close()


def ocr_pdf(source: Path, output: Path, params: dict[str, Any], work_dir: Path, progress: Callable[[int], None] | None = None) -> Path:
    from ocr import recognize_text

    document = require_pdf(source)
    indices = selected_page_indices(params, document.page_count)
    sections = []
    try:
        for offset, index in enumerate(indices, start=1):
            image_path = work_dir / f"ocr-{index + 1}.png"
            pixmap = document[index].get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
            image_path.write_bytes(pixmap.tobytes("png"))
            try:
                text = recognize_text(image_path, params.get("language", "mixed"))
            finally:
                image_path.unlink(missing_ok=True)
            sections.append(f"===== 第 {index + 1} 页 =====\n{text or '[本页未识别到文字]'}")
            if progress:
                progress(20 + round(offset * 75 / max(1, len(indices))))
        output.write_text("\n\n".join(sections) + "\n", encoding="utf-8")
        return output
    finally:
        document.close()


def searchable_pdf(source: Path, output: Path, params: dict[str, Any], work_dir: Path, progress: Callable[[int], None] | None = None) -> Path:
    from ocr import recognize_words

    source_doc = require_pdf(source)
    result = fitz.open()
    try:
        result.insert_pdf(source_doc)
        indices = selected_page_indices(params, source_doc.page_count)
        for offset, index in enumerate(indices, start=1):
            page = source_doc[index]
            pixmap = page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
            image_path = work_dir / f"searchable-{index + 1}.png"
            image_path.write_bytes(pixmap.tobytes("png"))
            try:
                words = recognize_words(image_path, params.get("language", "mixed"))
            finally:
                image_path.unlink(missing_ok=True)
            target = result[index]
            for word in words:
                scale = 72 / 144
                rect = fitz.Rect(
                    word["left"] * scale,
                    word["top"] * scale,
                    (word["left"] + word["width"]) * scale,
                    (word["top"] + word["height"]) * scale,
                ) & target.rect
                if rect.is_empty:
                    continue
                target.insert_textbox(rect, word["text"], fontsize=max(4, min(24, rect.height * 0.82)), color=(1, 1, 1), render_mode=3, overlay=True)
            if progress:
                progress(20 + round(offset * 75 / max(1, len(indices))))
        return save_pdf(result, output)
    finally:
        result.close()
        source_doc.close()


def process_tool(
    tool_type: str,
    sources: list[dict[str, Any]],
    params: dict[str, Any],
    work_dir: Path,
    progress: Callable[[int], None] | None = None,
) -> dict[str, Any]:
    if not sources:
        raise ProcessingError("任务缺少源文件")
    work_dir.mkdir(parents=True, exist_ok=True)
    primary = Path(sources[0]["path"])
    stem = safe_stem(sources[0].get("name", primary.name))
    output_names = {
        "encrypt-pdf": f"{stem}_已加密.pdf",
        "decrypt-pdf": f"{stem}_已解密.pdf",
        "change-password": f"{stem}_已修改密码.pdf",
        "pdf-permissions": f"{stem}_权限设置.pdf",
        "clear-metadata": f"{stem}_已清除隐私.pdf",
        "pdf-to-a4": f"{stem}_A4.pdf",
        "insert-blank-pages": f"{stem}_插入空白页.pdf",
        "duplicate-pages": f"{stem}_复制页面.pdf",
        "ocr-pdf": f"{stem}_OCR.txt",
        "extract-text": f"{stem}_提取文字.txt",
        "searchable-pdf": f"{stem}_可搜索.pdf",
    }
    pdf_output = work_dir / output_names.get(tool_type, f"{stem}_{tool_type}.pdf")

    from image_processing import IMAGE_TOOL_NAMES, process_images
    if tool_type in IMAGE_TOOL_NAMES:
        outputs = process_images(tool_type, sources, params, work_dir, progress)
    elif tool_type == "pdf-merge":
        output = merge_pdfs(sources, pdf_output)
    elif tool_type == "pdf-split":
        outputs = split_pdf(primary, work_dir, params.get("splitPoints"), stem)
    elif tool_type == "extract-pages":
        document = require_pdf(primary)
        try:
            indices = checked_pages(params.get("pages"), document.page_count)
        finally:
            document.close()
        output = subset_pdf(primary, pdf_output, indices)
    elif tool_type == "delete-pages":
        document = require_pdf(primary)
        try:
            deleted = set(checked_pages(params.get("pages"), document.page_count))
            indices = [index for index in range(document.page_count) if index not in deleted]
        finally:
            document.close()
        if not indices:
            raise ProcessingError("不能删除 PDF 的全部页面")
        output = subset_pdf(primary, pdf_output, indices)
    elif tool_type == "page-sort":
        document = require_pdf(primary)
        try:
            indices = checked_pages(params.get("order"), document.page_count)
        finally:
            document.close()
        output = subset_pdf(primary, pdf_output, indices)
    elif tool_type == "page-rotate":
        output = rotate_pdf(primary, pdf_output, params.get("rotations"))
    elif tool_type == "page-crop":
        output = crop_pdf(primary, pdf_output, params)
    elif tool_type == "watermark":
        if len(sources) < 2:
            raise ProcessingError("任务缺少水印图片")
        output = watermark_pdf(primary, Path(sources[1]["path"]), pdf_output, params)
    elif tool_type == "text-watermark":
        output = text_watermark_pdf(primary, pdf_output, params)
    elif tool_type == "encrypt-pdf":
        output = encrypt_pdf(primary, pdf_output, params)
    elif tool_type == "decrypt-pdf":
        output = decrypt_pdf(primary, pdf_output, params)
    elif tool_type == "change-password":
        output = change_pdf_password(primary, pdf_output, params)
    elif tool_type == "pdf-permissions":
        output = set_pdf_permissions(primary, pdf_output, params)
    elif tool_type == "clear-metadata":
        output = clear_pdf_metadata(primary, pdf_output)
    elif tool_type == "pdf-to-long-image":
        outputs = pdf_to_long_images(primary, work_dir, stem, params, progress)
    elif tool_type == "pdf-to-a4":
        output = pdf_to_a4(primary, pdf_output, params)
    elif tool_type == "insert-blank-pages":
        output = insert_blank_pages(primary, pdf_output, params)
    elif tool_type == "duplicate-pages":
        output = duplicate_pages(primary, pdf_output, params)
    elif tool_type == "ocr-pdf":
        output = ocr_pdf(primary, work_dir / output_names[tool_type], params, work_dir, progress)
    elif tool_type == "searchable-pdf":
        output = searchable_pdf(primary, pdf_output, params, work_dir, progress)
    elif tool_type == "extract-text":
        output = extract_text_pdf(primary, work_dir / output_names[tool_type], params)
    elif tool_type == "page-decoration":
        output = decorate_pdf(primary, pdf_output, params)
    elif tool_type == "signature":
        if len(sources) < 2:
            raise ProcessingError("任务缺少签名图片")
        output = sign_pdf(primary, [Path(item["path"]) for item in sources[1:]], pdf_output, params)
    elif tool_type == "compress-pdf":
        output = compress_pdf(primary, pdf_output, int(params.get("compression", 40)))
    elif tool_type == "page-width":
        output = normalize_width(primary, pdf_output)
    elif tool_type == "page-merge":
        output = merge_pages(primary, pdf_output, params)
    elif tool_type == "page-split":
        output = split_pages(primary, pdf_output, params.get("rows", 2), params.get("cols", 2), params.get("order", "z"))
    elif tool_type == "image-to-pdf":
        output = images_to_pdf(sources, pdf_output)
    elif tool_type == "pdf-to-image":
        output = pdf_to_images(primary, work_dir, stem)
    elif tool_type in {"word-to-pdf", "excel-to-pdf", "ppt-to-pdf"}:
        output = convert_office(primary, pdf_output, tool_type)
    elif tool_type == "pdf-to-word":
        output = pdf_to_word_fallback(primary, work_dir / f"{stem}.docx")
    else:
        raise ProcessingError(f"尚未实现的工具: {tool_type}")

    if tool_type not in {"pdf-split", "pdf-to-long-image"} and tool_type not in IMAGE_TOOL_NAMES:
        outputs = [output]

    files = []
    for result_file in outputs:
        suffix = result_file.suffix.lower()
        mime = {
            ".pdf": "application/pdf",
            ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            ".zip": "application/zip",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".png": "image/png",
            ".webp": "image/webp",
            ".txt": "text/plain; charset=utf-8",
        }.get(suffix, "application/octet-stream")
        page_count = 0
        if suffix == ".pdf":
            result_doc = fitz.open(str(result_file))
            try:
                page_count = result_doc.page_count
            finally:
                result_doc.close()
        files.append({
            "path": str(result_file),
            "name": result_file.name,
            "mime": mime,
            "size": result_file.stat().st_size,
            "pageCount": page_count,
        })

    primary_result = dict(files[0])
    primary_result["files"] = files
    return primary_result
