"""Probe optional runtimes once, outside health request handling."""
import os
import shutil
import subprocess
import threading
import logging

_lock = threading.Lock()
_status = {
    'status': 'checking', 'cutout': False, 'colorization': False,
    'ocrLanguages': [], 'office': {'word-to-pdf': False, 'excel-to-pdf': False, 'ppt-to-pdf': False},
}


def snapshot():
    with _lock:
        return dict(_status, office=dict(_status['office']), ocrLanguages=list(_status['ocrLanguages']))


def _probe_runtimes():
    from PIL import Image, ImageDraw
    from image_processing import cutout, colorize, MODEL_DIR
    sample = Image.new('RGBA', (64, 64), 'white')
    ImageDraw.Draw(sample).ellipse((12, 8, 50, 58), fill=(20, 80, 160, 255))
    for key, filename, operation in [('cutout', 'u2netp.onnx', cutout), ('colorization', 'colorization_release_v2.caffemodel', colorize)]:
        try:
            if not (MODEL_DIR / filename).is_file():
                continue
            result = operation(sample.copy())
            ready = result.size == sample.size
        except Exception:
            ready = False
        with _lock:
            _status[key] = ready
    command = os.getenv('PDF_TOOLBOX_TESSERACT_CMD', '').strip() or shutil.which('tesseract')
    if command:
        try:
            environment = os.environ.copy()
            if os.getenv('PDF_TOOLBOX_TESSDATA_PREFIX'):
                environment['TESSDATA_PREFIX'] = os.environ['PDF_TOOLBOX_TESSDATA_PREFIX']
            result = subprocess.run([command, '--list-langs'], capture_output=True, text=True, timeout=5, env=environment)
            languages = [line.strip() for line in result.stdout.splitlines()[1:]] if result.returncode == 0 else []
            with _lock:
                _status['ocrLanguages'] = languages
        except (OSError, subprocess.TimeoutExpired):
            pass
    command = os.getenv('PDF_TOOLBOX_SOFFICE', '').strip() or shutil.which('soffice') or shutil.which('libreoffice')
    if command:
        try:
            result = subprocess.run([command, '--version'], capture_output=True, timeout=5)
            if result.returncode == 0:
                with _lock:
                    _status['office'] = {key: True for key in _status['office']}
        except (OSError, subprocess.TimeoutExpired):
            pass
    if os.name == 'nt':
        try:
            import winreg
            for tool, program in [('word-to-pdf', 'Word'), ('excel-to-pdf', 'Excel'), ('ppt-to-pdf', 'PowerPoint')]:
                try:
                    with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, program + '.Application\\CLSID'):
                        with _lock:
                            _status['office'][tool] = True
                except OSError:
                    pass
        except ImportError:
            pass
    with _lock:
        _status['status'] = 'ready'


def _probe():
    try:
        _probe_runtimes()
    except Exception:
        logging.getLogger(__name__).exception('Optional runtime probe could not complete')
        with _lock:
            _status['status'] = 'ready'


def start():
    threading.Thread(target=_probe, name='optional-runtime-probe', daemon=True).start()
