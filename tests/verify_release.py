"""Validate a prepared source archive; never deploy or contact cloud services."""
import ast
import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'output/verification-20261010'
OUT.mkdir(parents=True, exist_ok=True)
package = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else sorted((ROOT / 'output/deploy').glob('pdf-toolbox-server-*.zip'))[-1]
server_entries = {'.dockerignore', 'app.py', 'background.py', 'capabilities.py', 'content_security.py', 'security_callback.py',
                  'Dockerfile', 'ocr.py', 'office.py', 'processors.py', 'image_processing.py', 'prepare_image_models.py', 'requirements.txt'}
docs = {'.env.example', 'DEPLOYMENT.md', 'IMAGE_TOOLS.md'}
with zipfile.ZipFile(package) as archive:
    assert archive.testzip() is None
    assert set(archive.namelist()) == server_entries | docs
    for name in archive.namelist():
        source = ROOT / ('server' if name in server_entries else 'deploy/tencent-cloudbase') / name
        assert archive.read(name) == source.read_bytes(), name
checksum = hashlib.sha256(package.read_bytes()).hexdigest()
assert package.with_suffix('.sha256').read_text(encoding='ascii').split()[0].lower() == checksum
python_files = list((ROOT / 'server').glob('*.py')) + list((ROOT / 'tests').glob('*.py')) + list((ROOT / 'scripts').glob('*.py')) + list((ROOT / 'deploy').glob('*.py'))
for file in python_files:
    ast.parse(file.read_text(encoding='utf-8-sig'), filename=str(file))
config = json.loads((ROOT / 'project.config.json').read_text(encoding='utf-8-sig'))
ignored_files = {item['value'] for item in config['packOptions']['ignore'] if item['type'] == 'file'}
ignored_dirs = {item['value'] for item in config['packOptions']['ignore'] if item['type'] == 'folder'}
for directory in ('server', 'tmp', 'output', 'docs', 'tests', 'scripts', 'deploy', 'assets/themes'):
    assert directory in ignored_dirs, directory
assert 'assets/theme-previews' not in ignored_dirs
package_files = []
def scan(directory):
    for file in directory.iterdir():
        name = file.relative_to(ROOT).as_posix()
        if name in ignored_files or name in ignored_dirs:
            continue
        if file.is_dir():
            scan(file)
        else:
            package_files.append(file)
scan(ROOT)
previews = list((ROOT / 'assets/theme-previews').glob('*.jpg'))
assert len(previews) == 85
inventory = {
    'frontendVersion': re.search(r"VERSION:\s*'([^']+)'", (ROOT / 'config/app.js').read_text(encoding='utf-8'))[1], 'pages': len(json.loads((ROOT / 'app.json').read_text(encoding='utf-8'))['pages']),
    'pythonSyntaxFiles': len(python_files), 'sourcePackageFiles': len(package_files),
    'sourcePackageBytes': sum(file.stat().st_size for file in package_files),
    'themePreviewCount': len(previews), 'themePreviewBytes': sum(file.stat().st_size for file in previews),
    'serverPackage': package.relative_to(ROOT).as_posix(), 'serverPackageBytes': package.stat().st_size,
    'serverPackageSha256': checksum, 'serverPackageMatchingFiles': sorted(server_entries | docs), 'serverPackageMismatches': [],
    'note': 'Source byte estimate under packOptions.ignore; not a WeChat compressed upload size or cloud deployment verification.',
}
(OUT / 'inventory.json').write_text(json.dumps(inventory, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(inventory, ensure_ascii=False, indent=2))
