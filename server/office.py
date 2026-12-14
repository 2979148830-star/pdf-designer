import os
import shutil
import subprocess
import tempfile
from pathlib import Path


class OfficeConversionError(RuntimeError):
    pass


def _convert_with_com(source: Path, output: Path, tool_type: str) -> None:
    if os.name != "nt":
        raise OfficeConversionError("Microsoft Office COM 仅适用于 Windows")

    try:
        import pythoncom
        import win32com.client
    except ImportError as exc:
        raise OfficeConversionError("缺少 pywin32，无法调用 Microsoft Office") from exc

    pythoncom.CoInitialize()
    app = None
    document = None
    try:
        if tool_type in {"word-to-pdf", "pdf-to-word"}:
            app = win32com.client.DispatchEx("Word.Application")
            app.Visible = False
            app.DisplayAlerts = 0
            document = app.Documents.Open(str(source.resolve()), ConfirmConversions=False, ReadOnly=True, AddToRecentFiles=False)
            file_format = 17 if tool_type == "word-to-pdf" else 16
            document.SaveAs2(str(output.resolve()), FileFormat=file_format, AddToRecentFiles=False)
        elif tool_type == "excel-to-pdf":
            app = win32com.client.DispatchEx("Excel.Application")
            app.Visible = False
            app.DisplayAlerts = False
            document = app.Workbooks.Open(str(source.resolve()), ReadOnly=True, AddToMru=False)
            document.ExportAsFixedFormat(0, str(output.resolve()))
        elif tool_type == "ppt-to-pdf":
            app = win32com.client.DispatchEx("PowerPoint.Application")
            document = app.Presentations.Open(str(source.resolve()), WithWindow=False, ReadOnly=True)
            document.SaveAs(str(output.resolve()), 32)
        else:
            raise OfficeConversionError(f"不支持的 Office 转换类型: {tool_type}")
    except Exception as exc:
        raise OfficeConversionError(f"Microsoft Office 转换失败: {exc}") from exc
    finally:
        try:
            if document is not None:
                document.Close(False)
        except Exception:
            pass
        try:
            if app is not None:
                app.Quit()
        except Exception:
            pass
        pythoncom.CoUninitialize()


def _convert_with_libreoffice(source: Path, output: Path) -> None:
    configured = os.getenv("PDF_TOOLBOX_SOFFICE", "").strip()
    executable = (configured if configured and Path(configured).is_file() else shutil.which(configured or "soffice")) or shutil.which("libreoffice")
    if not executable:
        raise OfficeConversionError("未找到 Microsoft Office 或 LibreOffice 转换引擎")
    output.parent.mkdir(parents=True, exist_ok=True)
    target_format = output.suffix.lstrip(".")
    # Concurrent workers must not share LibreOffice's singleton user profile.
    with tempfile.TemporaryDirectory(prefix="office-profile-", dir=output.parent) as profile:
        completed = subprocess.run(
            [executable, "-env:UserInstallation=" + Path(profile).resolve().as_uri(), "--headless", "--convert-to", target_format, "--outdir", str(output.parent), str(source)],
            capture_output=True,
            text=True,
            timeout=300,
        )
    generated = output.parent / f"{source.stem}.{target_format}"
    if completed.returncode != 0 or not generated.exists():
        raise OfficeConversionError((completed.stderr or completed.stdout or "LibreOffice 转换失败").strip())
    if generated.resolve() != output.resolve():
        generated.replace(output)


def convert_office(source: Path, output: Path, tool_type: str) -> Path:
    output.parent.mkdir(parents=True, exist_ok=True)
    try:
        _convert_with_com(source, output, tool_type)
    except OfficeConversionError:
        if tool_type == "pdf-to-word":
            raise
        _convert_with_libreoffice(source, output)
    if not output.exists() or output.stat().st_size == 0:
        raise OfficeConversionError("转换引擎未生成结果文件")
    return output

