"""Local synthetic-image regressions; no cloud access or user images."""
import io
import os
import sys
import tempfile
import time
from pathlib import Path
from unittest.mock import patch

root = Path(tempfile.mkdtemp(prefix='pdf-toolbox-image-audit-'))
for key in ('PDF_TOOLBOX_COS_BUCKET', 'PDF_TOOLBOX_CLOUD_FILE_PREFIX', 'PDF_TOOLBOX_WECHAT_ACCESS_TOKEN',
            'PDF_TOOLBOX_WECHAT_APPID', 'PDF_TOOLBOX_WECHAT_APPSECRET', 'PDF_TOOLBOX_WECHAT_SECRET'):
    os.environ[key] = ''
for key in ('PDF_TOOLBOX_CONTENT_SECURITY_REQUIRED', 'PDF_TOOLBOX_REQUIRE_WECHAT_IDENTITY'):
    os.environ[key] = 'false'
os.environ['PDF_TOOLBOX_DATA_DIR'] = str(root / 'data')
os.environ['PDF_TOOLBOX_DB_DIR'] = str(root / 'db')
os.environ['PDF_TOOLBOX_WORK_DIR'] = str(root / 'work')
os.environ['PDF_TOOLBOX_CLOUD_MOUNT_ROOT'] = str(root / 'nonexistent-mount')
os.environ['PDF_TOOLBOX_WECHAT_TOKEN_PATH'] = str(root / 'nonexistent-token')
sys.path.insert(0, str(Path(__file__).parent))
from PIL import Image, ImageDraw
from image_processing import process_images, IMAGE_TOOL_NAMES
from processors import ProcessingError
from app import app

image = Image.new('RGB', (320, 240), '#eeeedd')
draw = ImageDraw.Draw(image)
draw.rectangle((30, 30, 285, 210), fill='white', outline='black', width=4)
draw.ellipse((100, 55, 220, 180), fill='#d35030')
draw.text((40, 190), 'IMAGE TEST 123', fill='black')
source = root / 'photo.v1.png'
image.save(source)
inputs = [{'path': str(source), 'name': 'photo.v1.png', 'type': 'png'}]
region = {'x': .05, 'y': .05, 'width': .1, 'height': .1}
cases = {
    'image-compress': {'format': 'png'}, 'image-convert': {'format': 'webp'},
    'image-resize': {'width': 160}, 'image-crop': {'crop': {'x': .1, 'y': .1, 'width': .5, 'height': .5}},
    'image-rotate': {'angle': 90}, 'image-stitch': {'gap': 5}, 'image-cutout': {},
    'image-remove-watermark': {'regions': [region]}, 'image-erase': {'regions': [region]},
    'image-enhance': {'upscale': 2}, 'image-restore': {'colorize': True},
    'image-watermark': {'text': 'TEST'}, 'image-text': {'text': 'TEST'},
    'image-filter': {'filter': 'gray'}, 'image-border': {'padding': 10}, 'image-grid': {},
    'image-id-photo': {'sheet': True, 'background': '#438edb'}, 'image-scan': {},
    'image-redact': {'regions': [region], 'mode': 'solid'},
}
assert set(cases) == set(IMAGE_TOOL_NAMES) - {'image-ocr'}
for tool, params in cases.items():
    sources = inputs * 2 if tool == 'image-stitch' else inputs
    outputs = process_images(tool, sources, params, root / tool)
    assert len(outputs) == (9 if tool == 'image-grid' else 2 if tool == 'image-id-photo' else 1), tool
    for output in outputs:
        with Image.open(output) as result:
            result.load()
            assert result.width > 0 and result.height > 0
            if tool == 'image-resize': assert result.size == (160, 120)
            if tool == 'image-crop': assert result.size == (160, 120)
            if tool == 'image-enhance': assert result.size == (640, 480)
            if tool == 'image-border': assert result.size == (340, 260)
            if tool == 'image-cutout': assert result.mode == 'RGBA' and result.getchannel('A').getextrema()[0] < 255
    print('IMAGE_DIRECT_OK', tool, len(outputs))

# Different pictures with the same dotted original name must stay separate.
second = root / 'second.png'
Image.new('RGB', (120, 80), 'blue').save(second)
batch = inputs + [{'path': str(second), 'name': 'photo.v1.png', 'type': 'png'}]
outputs = process_images('image-resize', batch, {'width': 60}, root / 'dotted-batch')
assert len(set(outputs)) == 2 and all('_调整尺寸_' in p.name for p in outputs)
assert Image.open(outputs[0]).size == (60, 45)
assert Image.open(outputs[1]).size == (60, 40)
with patch('ocr.recognize_text', return_value='provider contract only'):
    text_outputs = process_images('image-ocr', batch, {}, root / 'ocr-contract')
    assert len(set(text_outputs)) == 2 and all(p.suffix == '.txt' for p in text_outputs)
print('DOTTED_NAME_AND_OCR_PROVIDER_CONTRACT_OK (real OCR engine not tested)')
try:
    process_images('image-erase', inputs, {'regions': [{'x': 0, 'y': 0, 'width': 1, 'height': 1}]}, root / 'oversized-mask')
    raise AssertionError('oversized inpaint accepted')
except ProcessingError:
    pass
redacted = Image.open(root / 'image-redact' / 'photo.v1_打码与模糊_01.png')
assert redacted.getpixel((20, 20))[:3] == (34, 34, 34)
assert redacted.getpixel((250, 200))[:3] == image.getpixel((250, 200))

def success(response, status=200):
    assert response.status_code == status, response.get_data(as_text=True)
    return response.get_json()['data']

with app.test_client() as client:
    health = success(client.get('/health'))
    assert health['imageToolCount'] == 20 and health['imageCutoutModelReady'] and health['imageColorizationModelReady']
    auth = success(client.post('/auth/session', json={'installationId': 'image-audit-user'}))
    headers = {'Authorization': 'Bearer ' + auth['token']}
    uploaded = success(client.post('/files', headers=headers, data={'file': (io.BytesIO(source.read_bytes()), 'photo.v1.png')}, content_type='multipart/form-data'), 201)
    for tool, params in cases.items():
        files = [{'fileId': uploaded['fileId']}] * (2 if tool == 'image-stitch' else 1)
        task = success(client.post('/tasks', headers=headers, json={'clientTaskId': 'audit-' + tool, 'toolType': tool, 'files': files, 'params': params}), 201)
        deadline = time.time() + 30
        while time.time() < deadline:
            completed = success(client.get('/tasks/' + task['taskId'], headers=headers))
            if completed['status'] in {'success', 'failed'}: break
            time.sleep(.1)
        assert completed['status'] == 'success', completed
        result = success(client.get('/tasks/' + task['taskId'] + '/download', headers=headers))
        assert result['files'], tool
        first = result['files'][0]
        assert client.get(first['path']).status_code == 401
        downloaded = client.get(first['path'], headers=headers)
        assert downloaded.status_code == 200
        Image.open(io.BytesIO(downloaded.data)).verify()
        if tool == 'image-convert':
            png = client.get(first['path'] + '?image_format=png', headers=headers)
            assert Image.open(io.BytesIO(png.data)).format == 'PNG'
        print('IMAGE_API_OK', tool)
    # 20 originals plus a separate watermark asset are 21 input files.
    file_refs = [{'fileId': uploaded['fileId']}] * 21
    watermark_task = success(client.post('/tasks', headers=headers, json={
        'clientTaskId': 'audit-watermark-20', 'toolType': 'image-watermark',
        'files': file_refs, 'params': {'watermarkType': 'image'},
    }), 201)
    deadline = time.time() + 30
    while time.time() < deadline:
        completed = success(client.get('/tasks/' + watermark_task['taskId'], headers=headers))
        if completed['status'] in {'success', 'failed'}: break
        time.sleep(.1)
    assert completed['status'] == 'success', completed
    results = success(client.get('/tasks/' + watermark_task['taskId'] + '/download', headers=headers))
    assert len(results['files']) == 20
    rejected = client.post('/tasks', headers=headers, json={
        'toolType': 'image-watermark', 'files': file_refs + file_refs[:1], 'params': {'watermarkType': 'image'},
    })
    assert rejected.status_code == 400
    print('IMAGE_WATERMARK_20_PLUS_ASSET_OK')
print('IMAGE_AUDIT_OK: 19 actual processors/API tools; OCR provider contract only; temp root:', root)
