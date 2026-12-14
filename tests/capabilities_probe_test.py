"""Exercise the health probe with local models, then failed optional engines."""
import sys
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
import capabilities
from image_processing import MODEL_DIR

assert (MODEL_DIR / 'u2netp.onnx').exists()
assert (MODEL_DIR / 'colorization_release_v2.caffemodel').exists()
capabilities._probe()
status = capabilities.snapshot()
assert status['status'] == 'ready'
assert status['cutout'] and status['colorization'], status
assert isinstance(status['ocrLanguages'], list)
assert set(status['office']) == {'word-to-pdf', 'excel-to-pdf', 'ppt-to-pdf'}
status['office']['word-to-pdf'] = None
assert capabilities.snapshot()['office']['word-to-pdf'] is not None
print('CAPABILITY_MODELS_PASS: actual inference, completed status and independent snapshot')

with patch.object(capabilities, '_probe_runtimes', side_effect=ImportError('synthetic missing runtime')):
    with patch('logging.Logger.exception') as logged:
        capabilities._probe()
        assert logged.call_count == 1
assert capabilities.snapshot()['status'] == 'ready'
print('CAPABILITY_FAILURE_PASS: missing runtime cannot leave the health probe waiting forever')
