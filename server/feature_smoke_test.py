"""Smoke tests for encryption, decoration, and electronic signature processors."""

import tempfile
from pathlib import Path

import fitz
from PIL import Image, ImageDraw

from processors import ProcessingError, process_tool


test_root = Path(tempfile.mkdtemp(prefix="pdf-toolbox-features-"))
source_path = test_root / "source.pdf"
signature_path = test_root / "signature.png"
signature_two_path = test_root / "signature-two.png"

source = fitz.open()
try:
    for number in range(1, 4):
        page = source.new_page(width=595, height=842)
        page.insert_text((72, 96), f"Feature smoke page {number}", fontsize=18)
    source.save(source_path)
finally:
    source.close()

signature = Image.new("RGBA", (500, 180), (255, 255, 255, 0))
draw = ImageDraw.Draw(signature)
draw.line([(30, 120), (120, 55), (205, 128), (300, 42), (460, 104)], fill=(32, 62, 145, 255), width=12)
signature.save(signature_path)
signature_two = Image.new("RGBA", (360, 140), (255, 255, 255, 0))
draw_two = ImageDraw.Draw(signature_two)
draw_two.ellipse((38, 28, 300, 112), outline=(180, 52, 92, 255), width=12)
signature_two.save(signature_two_path)

source_item = {"path": str(source_path), "name": "source.pdf", "type": "pdf"}
signature_item = {"path": str(signature_path), "name": "signature.png", "type": "png"}
signature_two_item = {"path": str(signature_two_path), "name": "signature-two.png", "type": "png"}

encrypted = process_tool("encrypt-pdf", [source_item], {"password": "test-2468"}, test_root / "encrypt")
encrypted_path = Path(encrypted["path"])
encrypted_doc = fitz.open(encrypted_path)
try:
    assert encrypted_doc.needs_pass
    assert encrypted_doc.authenticate("test-2468")
    assert encrypted_doc.page_count == 3
finally:
    encrypted_doc.close()

try:
    process_tool(
        "decrypt-pdf",
        [{"path": str(encrypted_path), "name": "encrypted.pdf", "type": "pdf"}],
        {"password": "wrong-password"},
        test_root / "decrypt-wrong",
    )
    raise AssertionError("wrong password unexpectedly succeeded")
except ProcessingError:
    pass

decrypted = process_tool(
    "decrypt-pdf",
    [{"path": str(encrypted_path), "name": "encrypted.pdf", "type": "pdf"}],
    {"password": "test-2468"},
    test_root / "decrypt",
)
decrypted_doc = fitz.open(decrypted["path"])
try:
    assert not decrypted_doc.needs_pass
    assert decrypted_doc.page_count == 3
finally:
    decrypted_doc.close()

decorated = process_tool(
    "page-decoration",
    [source_item],
    {
        "headerText": "项目资料",
        "footerText": "内部文件",
        "pageNumber": True,
        "numberFormat": "chinese",
        "fontSize": 11,
        "color": "#5B6578",
    },
    test_root / "decoration",
)
decorated_doc = fitz.open(decorated["path"])
try:
    assert decorated_doc.page_count == 3
    assert all(len(page.get_images(full=True)) >= 3 for page in decorated_doc)
finally:
    decorated_doc.close()

signed = process_tool(
    "signature",
    [source_item, signature_item],
    {"x": 0.52, "y": 0.72, "width": 0.3, "height": 0.12, "pages": [2]},
    test_root / "signature",
)
signed_doc = fitz.open(signed["path"])
try:
    assert signed_doc.page_count == 3
    assert len(signed_doc[0].get_images(full=True)) == 0
    assert len(signed_doc[1].get_images(full=True)) >= 1
    assert len(signed_doc[2].get_images(full=True)) == 0
finally:
    signed_doc.close()

multi_text = process_tool(
    "text-watermark",
    [source_item],
    {
        "watermarks": [
            {"text": "内部资料", "fontSize": 30, "opacity": 35, "rotation": -20, "color": "#6B7280", "position": "top-left"},
            {"text": "禁止外传", "fontSize": 26, "opacity": 45, "rotation": 20, "color": "#EF4444", "position": "bottom-right"},
        ],
    },
    test_root / "multi-text",
)
multi_text_doc = fitz.open(multi_text["path"])
try:
    assert multi_text_doc.page_count == 3
    assert all(len(page.get_images(full=True)) >= 2 for page in multi_text_doc)
finally:
    multi_text_doc.close()

multi_signed = process_tool(
    "signature",
    [source_item, signature_item, signature_two_item],
    {
        "signatures": [
            {"fileIndex": 0, "x": 0.18, "y": 0.66, "width": 0.16, "height": 0.1, "rotation": -15},
            {"fileIndex": 1, "x": 0.52, "y": 0.72, "width": 0.12, "height": 0.08, "rotation": 90},
        ],
        "pages": [2],
    },
    test_root / "multi-signature",
)
multi_signed_doc = fitz.open(multi_signed["path"])
try:
    assert [len(page.get_images(full=True)) for page in multi_signed_doc] == [0, 2, 0]
finally:
    multi_signed_doc.close()

print(
    "FEATURE_SMOKE_TEST_OK "
    f"encrypted={encrypted_path.stat().st_size} "
    f"decorated={Path(decorated['path']).stat().st_size} "
    f"signed={Path(signed['path']).stat().st_size} "
    f"multiText={Path(multi_text['path']).stat().st_size} "
    f"multiSignature={Path(multi_signed['path']).stat().st_size}"
)
