"""Run isolated frontend/backend checks and preserve the latest logs."""
import json
import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'output/verification-20261010'
OUT.mkdir(parents=True, exist_ok=True)
environment = os.environ.copy()
for key in tuple(environment):
    if key.startswith(('PDF_TOOLBOX_', 'TENCENTCLOUD_')):
        environment.pop(key, None)
environment.update(PYTHONPATH=os.pathsep.join(filter(None, [os.environ.get('PYTHONPATH', '')] + [str(ROOT / path) for path in ('tmp/image-deps', 'tmp/python-deps')])),
                   PYTHONIOENCODING='utf-8', PDF_TOOLBOX_IMAGE_MODEL_DIR=os.environ.get('PDF_TOOLBOX_IMAGE_MODEL_DIR', str(ROOT / 'server/models')), PDF_TOOLBOX_CONTENT_SECURITY_REQUIRED='false',
                   PDF_TOOLBOX_REQUIRE_WECHAT_IDENTITY='false', PDF_TOOLBOX_WECHAT_TOKEN_PATH=str(OUT / 'nonexistent-token'))
frontend = ['check_frontend_structure.js', 'all-file-immediate-display-check.cjs', 'pdf-immediate-selection-check.cjs',
            'pdf-local-metadata-check.cjs', 'image-immediate-preview-check.cjs', 'auxiliary-image-immediate-check.cjs',
            'upload-selection-progress-check.cjs', 'appearance-check.cjs', 'theme-image-loading-check.cjs',
            'theme-assets-service-check.cjs', 'image-starter-theme-check.cjs', 'result-reward-ad.test.cjs',
            'upgrade-content-check.cjs', 'frontend_regression.js', 'optimization-regression.cjs', 'review-safety-check.cjs']
backend = ['smoke_test.py', 'feature_smoke_test.py', 'feature_api_smoke_test.py', 'new_features_smoke_test.py',
           'content_security_test.py', 'storage_smoke_test.py', 'image_smoke_test.py']
checks = [('tests/' + name, ['node', str(ROOT / 'tests' / name)]) for name in frontend]
checks += [('server/' + name, [sys.executable, str(ROOT / 'server' / name)]) for name in backend]
checks.append(('tests/optimization_regression.py', [sys.executable, str(ROOT / 'tests/optimization_regression.py')]))
checks.append(('tests/capabilities_probe_test.py', [sys.executable, str(ROOT / 'tests/capabilities_probe_test.py')]))
checks.append(('tests/review_safety_test.py', [sys.executable, str(ROOT / 'tests/review_safety_test.py')]))
selected = set(sys.argv[1:])
results_file = OUT / 'results.json'
previous = json.loads(results_file.read_text(encoding='utf-8')) if selected and results_file.exists() else []
results = []
for source, command in checks:
    if selected and Path(source).name not in selected:
        continue
    start = time.monotonic()
    try:
        completed = subprocess.run(command, cwd=ROOT, env=environment, capture_output=True, text=True,
                                   encoding='utf-8', errors='replace', timeout=180)
        output, passed = completed.stdout + completed.stderr, completed.returncode == 0
    except subprocess.TimeoutExpired as exc:
        output, passed = str(exc), False
    (OUT / (Path(source).name + '.log')).write_text(output, encoding='utf-8')
    results.append({'source': source, 'passed': passed, 'seconds': round(time.monotonic() - start, 2)})
    print(Path(source).name, 'PASS' if passed else 'FAIL', results[-1]['seconds'], flush=True)
    if not passed:
        print(output[-2400:], flush=True)
updated = {item['source'] for item in results}
results = [item for item in previous if item['source'] not in updated] + results
results_file.write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
print('CHECKS', sum(item['passed'] for item in results), '/', len(results), flush=True)
sys.exit(0 if all(item['passed'] for item in results) else 1)
