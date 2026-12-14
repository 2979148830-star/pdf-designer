"""Direct smoke coverage for the newly exposed PDF processors."""

import tempfile
from pathlib import Path

import fitz

from processors import ProcessingError, process_tool


root = Path(tempfile.mkdtemp(prefix="pdf-toolbox-new-features-"))
source_path = root / "source.pdf"
source = fitz.open()
try:
    for index in range(1, 5):
        page = source.new_page(width=595, height=842)
        page.insert_text((72, 90), f"Feature page {index}", fontsize=18)
        page.set_rotation(0)
    source.set_metadata({"title": "private-title", "author": "private-author", "subject": "private-subject"})
    source.save(source_path)
finally:
    source.close()

item = {"path": str(source_path), "name": "source.pdf", "type": "pdf"}

encrypted = process_tool("encrypt-pdf", [item], {"password": "abc-1234"}, root / "encrypt")
encrypted_path = Path(encrypted["path"])
assert fitz.open(encrypted_path).needs_pass

changed = process_tool(
    "change-password",
    [{"path": str(encrypted_path), "name": "encrypted.pdf", "type": "pdf"}],
    {"currentPassword": "abc-1234", "newPassword": "new-5678"},
    root / "change-password",
)
changed_doc = fitz.open(changed["path"])
try:
    assert changed_doc.needs_pass and changed_doc.authenticate("new-5678")
finally:
    changed_doc.close()

decrypted = process_tool(
    "decrypt-pdf",
    [{"path": str(encrypted_path), "name": "encrypted.pdf", "type": "pdf"}],
    {"password": "abc-1234"},
    root / "decrypt",
)
assert not fitz.open(decrypted["path"]).needs_pass

permissions = process_tool("pdf-permissions", [item], {"print": True, "copy": False, "edit": False}, root / "permissions")
permissions_doc = fitz.open(permissions["path"])
try:
    assert permissions_doc.page_count == 4
    assert permissions_doc.permissions & fitz.PDF_PERM_COPY == 0
finally:
    permissions_doc.close()

cleaned = process_tool("clear-metadata", [item], {}, root / "metadata")
cleaned_doc = fitz.open(cleaned["path"])
try:
    assert not any(cleaned_doc.metadata.get(key) for key in ("title", "author", "subject"))
finally:
    cleaned_doc.close()

a4 = process_tool("pdf-to-a4", [item], {"orientation": "auto"}, root / "a4")
a4_doc = fitz.open(a4["path"])
try:
    assert all(round(page.rect.width) in {595, 842} and round(page.rect.height) in {595, 842} for page in a4_doc)
finally:
    a4_doc.close()

blank = process_tool("insert-blank-pages", [item], {"count": 2, "page": 2, "position": "before"}, root / "blank")
assert fitz.open(blank["path"]).page_count == 6

duplicate = process_tool("duplicate-pages", [item], {"pages": [1, 3], "count": 2, "position": "after"}, root / "duplicate")
assert fitz.open(duplicate["path"]).page_count == 8

layout = process_tool("page-merge", [item], {"rows": 2, "cols": 2}, root / "layout")
layout_doc = fitz.open(layout["path"])
try:
    assert layout_doc.page_count == 1
    assert layout_doc[0].rect.width > 595 and layout_doc[0].rect.height > 842
finally:
    layout_doc.close()

long_images = process_tool("pdf-to-long-image", [item], {"quality": "standard"}, root / "long-image")
assert long_images["files"] and all(Path(file["path"]).suffix == ".jpg" for file in long_images["files"])

text = process_tool("extract-text", [item], {}, root / "text")
assert "Feature page" in Path(text["path"]).read_text(encoding="utf-8")

try:
    process_tool("ocr-pdf", [item], {}, root / "ocr")
except ProcessingError as error:
    assert "OCR" in str(error)

print("NEW_FEATURES_SMOKE_TEST_OK")
