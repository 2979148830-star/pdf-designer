"""Create a versioned CloudBase source archive without modifying older packages."""
import argparse
from datetime import date
import hashlib
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('--version', type=int, default=18)
parser.add_argument('--date', default=date.today().strftime('%Y%m%d'))
args = parser.parse_args()
if args.version < 15:
    parser.error('Use v15 or higher for audited source; preserve the earlier v14 archive.')
if len(args.date) != 8 or not args.date.isdecimal():
    parser.error('Date must be YYYYMMDD.')
target = root / f'output/deploy/pdf-toolbox-server-{args.date}-v{args.version}.zip'
if target.exists():
    parser.error('Archive exists; use a new version to preserve earlier packages.')
entries = {
    name: root / 'server' / name for name in (
        '.dockerignore', 'app.py', 'background.py', 'capabilities.py', 'content_security.py', 'security_callback.py', 'Dockerfile', 'ocr.py',
        'office.py', 'processors.py', 'image_processing.py', 'prepare_image_models.py', 'requirements.txt',
    )
}
for name in ('.env.example', 'DEPLOYMENT.md', 'IMAGE_TOOLS.md'):
    entries[name] = root / 'deploy/tencent-cloudbase' / name
target.parent.mkdir(parents=True, exist_ok=True)
with zipfile.ZipFile(target, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
    for name, source in entries.items():
        archive.write(source, arcname=name)
with zipfile.ZipFile(target) as archive:
    assert set(archive.namelist()) == set(entries)
    assert archive.testzip() is None
    for name, source in entries.items():
        assert archive.read(name) == source.read_bytes(), name
checksum = hashlib.sha256(target.read_bytes()).hexdigest().upper()
(target.with_suffix('.sha256')).write_text(checksum + '  ' + target.name + '\n', encoding='ascii')
print(target)
print('FILES', len(entries), 'BYTES', target.stat().st_size, 'SHA256', checksum)
