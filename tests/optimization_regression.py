"""Isolated regressions: no user files, cloud credentials, or live services."""
import base64
import hashlib
import io
import json
import os
import struct
import sys
import tempfile
import threading
import time
from pathlib import Path
from unittest.mock import patch

import fitz
from Crypto.Cipher import AES
from PIL import Image

root = Path(__file__).resolve().parents[1]
storage = Path(tempfile.mkdtemp(prefix='pdf-optimization-'))
sys.path.insert(0, str(root / 'server'))
os.environ.update(PDF_TOOLBOX_DATA_DIR=str(storage / 'data'), PDF_TOOLBOX_DB_DIR=str(storage / 'db'),
                  PDF_TOOLBOX_WORK_DIR=str(storage / 'work'), PDF_TOOLBOX_CLOUD_MOUNT_ROOT=str(storage / 'mount'),
                  PDF_TOOLBOX_WORKERS='2', PDF_TOOLBOX_CONTENT_SECURITY_REQUIRED='false', PDF_TOOLBOX_REQUIRE_WECHAT_IDENTITY='false')
import app as service
from background import BoundedExecutor
import office

client = service.app.test_client()
def session(owner):
    response = client.post('/auth/session', json={'installationId': owner})
    assert response.status_code == 200, response.get_data(as_text=True)
    return {'Authorization': 'Bearer ' + response.json['data']['token']}
headers = session('optimization-owner')
other = session('other-owner')
def success(response, code=200):
    assert response.status_code == code, response.get_data(as_text=True)
    assert response.json['success']
    return response.json['data']
def upload(data, name):
    return success(client.post('/files', headers=headers, data={'file': (io.BytesIO(data), name)}, content_type='multipart/form-data'), 201)
def wait_task(task_id):
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        task = success(client.get('/tasks/' + task_id, headers=headers))
        if task['status'] in {'success', 'failed'}:
            return task
        time.sleep(.03)
    raise AssertionError('Task timeout')

pdf = fitz.open()
for index in range(137):
    pdf.new_page(width=595, height=842).insert_text((72, 72), str(index + 1))
pdf_bytes = pdf.tobytes()
pdf.close()
selected = upload(pdf_bytes, '137-pages.pdf')
assert selected['pageCount'] == 137 and selected['ready']
assert not list(service.THUMB_DIR.rglob('*.jpg')), 'Registration must not render all pages'
assert selected['pages'][1]['thumbnailPath'].endswith('/thumbnail/2')
preview = client.get(selected['pages'][1]['thumbnailPath'], headers=headers)
assert preview.status_code == 200 and preview.mimetype == 'image/jpeg'
assert len(list(service.THUMB_DIR.rglob('*.jpg'))) == 1
with patch.object(fitz.Page, 'get_pixmap', side_effect=AssertionError('Cached page rendered again')):
    assert client.get(selected['pages'][1]['thumbnailPath'], headers=headers).status_code == 200
assert client.get(selected['pages'][1]['thumbnailPath'], headers=other).status_code == 404
assert client.get('/files/' + selected['fileId'] + '/thumbnail/138', headers=headers).status_code == 404
print('LAZY_PREVIEW_PASS: 137-page metadata, one requested page, reuse, owner isolation, page bounds', flush=True)

image = io.BytesIO()
Image.new('RGB', (32, 32), 'blue').save(image, format='PNG')
files = [upload(image.getvalue(), f'image-{index}.png') for index in range(30)]
payload = {'toolType': 'image-to-pdf', 'files': [{'fileId': f['fileId']} for f in files], 'params': {}}
created = success(client.post('/tasks', json=payload, headers=headers), 201)
completed = wait_task(created['taskId'])
assert completed['status'] == 'success' and completed['pageCount'] == 30, completed
overflow = dict(payload, files=payload['files'] + [payload['files'][0]])
assert client.post('/tasks', json=overflow, headers=headers).json['error']['code'] == 'TOO_MANY_FILES'
with service.database() as connection:
    connection.execute('UPDATE files SET size=? WHERE id=?', (service.MAX_TASK_INPUT_SIZE + 1, files[0]['fileId']))
assert client.post('/tasks', json=payload, headers=headers).status_code == 413
with service.database() as connection:
    connection.execute('UPDATE files SET size=? WHERE id=?', (len(image.getvalue()), files[0]['fileId']))
print('IMAGE_PDF_LIMIT_PASS: 30 pages succeed; 31 images and oversized task rejected', flush=True)

class HeldPool:
    def __init__(self): self.calls = []
    def submit(self, *args): self.calls.append(args); return True
held = HeldPool()
register_payload = {'cloudFileId': 'cloud://env.bucket/uploads/interrupted.pdf', 'tempUrl': 'https://test.tcb.qcloud.la/a.pdf', 'name': 'interrupted.pdf', 'size': 100}
with patch.object(service, 'registration_pool', held):
    pending = success(client.post('/files/register', json=register_payload, headers=headers), 202)
    assert pending['registrationStatus'] == 'pending'
    response = client.post('/tasks', json={'toolType': 'delete-pages', 'files': [{'fileId': pending['fileId']}], 'params': {'pages': [1]}}, headers=headers)
    assert response.status_code == 409 and response.json['error']['code'] == 'FILE_NOT_READY'
    service.init_database()
    failed = success(client.get('/files/' + pending['fileId'], headers=headers))
    assert failed['registrationStatus'] == 'failed' and failed['errorCode'] == 'REGISTRATION_INTERRUPTED'
    assert success(client.post('/files/register', json=register_payload, headers=headers))['registrationStatus'] == 'failed'
    assert len(held.calls) == 1
print('REGISTRATION_RESTART_PASS: interrupted registration fails visibly; duplicate does not hang', flush=True)

gate = threading.Event()
pool = BoundedExecutor(workers=1, queued=1)
assert pool.submit(gate.wait, 5)
assert pool.submit(lambda: None)
assert not pool.submit(lambda: None)
gate.set()
pool._pool.shutdown(wait=True)
barrier = threading.Barrier(2)
original_process = service.process_tool
def parallel_process(*args, **kwargs):
    if args[0] == 'clear-metadata': barrier.wait(timeout=5)
    return original_process(*args, **kwargs)
with patch.object(service, 'process_tool', parallel_process):
    tasks = [success(client.post('/tasks', headers=headers, json={'toolType': 'clear-metadata', 'files': [{'fileId': selected['fileId']}], 'params': {}}), 201) for _ in range(2)]
    assert all(wait_task(task['taskId'])['status'] == 'success' for task in tasks)
print('BOUNDED_CONCURRENCY_PASS: queue rejects overflow; two configured workers actually run concurrently', flush=True)

profiles = []
office_barrier = threading.Barrier(2)
def fake_office_run(args, **kwargs):
    profile = next(value for value in args if value.startswith('-env:UserInstallation='))
    profiles.append(profile)
    office_barrier.wait(timeout=3)
    destination = Path(args[args.index('--outdir') + 1]) / (Path(args[-1]).stem + '.pdf')
    destination.write_bytes(b'%PDF-test')
    return type('Result', (), {'returncode': 0, 'stderr': '', 'stdout': ''})()
office_inputs = []
for number in range(2):
    folder = storage / ('office-' + str(number)); folder.mkdir()
    source = folder / 'source.docx'; source.write_bytes(b'fake')
    office_inputs.append((source, folder / 'result.pdf'))
with patch.object(office.shutil, 'which', return_value='soffice'), patch.object(office.subprocess, 'run', side_effect=fake_office_run):
    office_threads = [threading.Thread(target=office._convert_with_libreoffice, args=arguments) for arguments in office_inputs]
    for thread in office_threads: thread.start()
    for thread in office_threads: thread.join(timeout=5)
assert len(set(profiles)) == 2 and all(output.exists() for source, output in office_inputs)
print('OFFICE_PROFILE_PASS: parallel conversions use different isolated profiles (engine call mocked)', flush=True)

with patch.object(service, 'cleanup_expired', side_effect=AssertionError('Request performed cleanup')):
    assert client.get('/health').status_code == 200
    assert client.get('/files/' + selected['fileId'], headers=headers).status_code == 200
with service.database() as connection:
    connection.execute('UPDATE files SET expires_at=0 WHERE id=?', (selected['fileId'],))
assert client.get('/files/' + selected['fileId'], headers=headers).status_code == 404
assert client.get(selected['pages'][0]['thumbnailPath'], headers=headers).status_code == 404
print('EXPIRY_PASS: requests do not run cleanup, expired sources cannot be read', flush=True)

key = bytes(range(32))
os.environ.update(PDF_TOOLBOX_WECHAT_CALLBACK_TOKEN='local-test-callback', PDF_TOOLBOX_WECHAT_CALLBACK_AES_KEY=base64.b64encode(key).decode().rstrip('='), PDF_TOOLBOX_WECHAT_APPID='wx-test-app')
def encrypted_callback(payload, appid='wx-test-app'):
    data = payload if isinstance(payload, bytes) else json.dumps(payload).encode()
    raw = b'0123456789abcdef' + struct.pack('!I', len(data)) + data + appid.encode()
    padding = 32 - len(raw) % 32
    encrypted = base64.b64encode(AES.new(key, AES.MODE_CBC, key[:16]).encrypt(raw + bytes([padding]) * padding)).decode()
    timestamp, nonce = '123456', 'test-nonce'
    signature = hashlib.sha1(''.join(sorted(('local-test-callback', timestamp, nonce, encrypted))).encode()).hexdigest()
    return {'Encrypt': encrypted}, {'msg_signature': signature, 'timestamp': timestamp, 'nonce': nonce}
challenge = b'callback-verification-challenge'
body, query = encrypted_callback(challenge)
verified = client.get('/security/wechat/callback', query_string=dict(query, echostr=body['Encrypt']))
assert verified.status_code == 200 and verified.data == challenge
assert client.post('/security/wechat/callback', data='<xml>plain text</xml>').status_code == 403
assert client.post('/security/wechat/callback', data='<xml><Encrypt>&bad;</Encrypt></xml>').status_code == 403
xml_message = b'<xml><Event><![CDATA[wxa_media_check]]></Event><trace_id><![CDATA[trace-xml]]></trace_id><errcode>0</errcode><result><suggest>pass</suggest><label>100</label></result></xml>'
body, query = encrypted_callback(xml_message)
assert client.post('/security/wechat/callback', data='<xml><Encrypt><![CDATA[' + body['Encrypt'] + ']]></Encrypt></xml>', query_string=query).status_code == 200
assert json.loads(service.security_event_path('trace-xml').read_text(encoding='utf-8'))['suggest'] == 'pass'
print('SECURITY_XML_PASS: encrypted URL verification, XML/CDATA push and malformed-message rejection', flush=True)
trace = 'trace-rejected-image'
with service.database() as connection:
    row = connection.execute('SELECT * FROM files WHERE id=?', (files[0]['fileId'],)).fetchone()
    metadata = json.loads(row['metadata'])
    metadata['contentSecurity'] = {'status': 'pass', 'mediaCheckAsync': {'status': 'submitted', 'traceId': trace}}
    connection.execute('UPDATE files SET metadata=? WHERE id=?', (json.dumps(metadata), row['id']))
event = {'Event': 'wxa_media_check', 'trace_id': trace, 'errcode': 0, 'result': {'suggest': 'risky', 'label': 200}}
body, query = encrypted_callback(event)
assert client.post('/security/wechat/callback', json=body, query_string=dict(query, msg_signature='forged')).status_code == 403
wrong_body, wrong_query = encrypted_callback(event, 'wrong-app')
assert client.post('/security/wechat/callback', json=wrong_body, query_string=wrong_query).status_code == 403
assert client.post('/security/wechat/callback', json=body, query_string=query).status_code == 200
assert success(client.get('/files/' + files[0]['fileId'], headers=headers))['registrationStatus'] == 'failed'
assert success(client.get('/tasks/' + created['taskId'], headers=headers))['status'] == 'failed'
assert client.get('/tasks/' + created['taskId'] + '/download', headers=headers).status_code == 409
assert not (service.RESULT_DIR / created['taskId']).exists()
assert client.post('/security/wechat/callback', json=body, query_string=query).status_code == 200
body, query = encrypted_callback(dict(event, result={'suggest': 'pass'}))
assert client.post('/security/wechat/callback', json=body, query_string=query).status_code == 200
assert success(client.get('/files/' + files[0]['fileId'], headers=headers))['registrationStatus'] == 'failed'
early = 'trace-before-file-ready'
body, query = encrypted_callback(dict(event, trace_id=early))
assert client.post('/security/wechat/callback', json=body, query_string=query).status_code == 200
with patch.object(service, 'check_image', return_value={'status': 'pass', 'mediaCheckAsync': {'traceId': early, 'status': 'submitted'}}):
    assert upload(image.getvalue(), 'early.png')['registrationStatus'] == 'failed'
print('SECURITY_CALLBACK_PASS: encrypted signature, receiver, duplicate/reordered callbacks, early callback, result revocation', flush=True)

trace_during = 'trace-during-processing'
with service.database() as connection:
    row = connection.execute('SELECT * FROM files WHERE id=?', (files[1]['fileId'],)).fetchone()
    metadata = json.loads(row['metadata']); metadata['contentSecurity'] = {'mediaCheckAsync': {'traceId': trace_during}}
    connection.execute('UPDATE files SET metadata=? WHERE id=?', (json.dumps(metadata), row['id']))
started, release, finished = threading.Event(), threading.Event(), threading.Event()
original_task = service.process_task
def held_process(*args, **kwargs):
    started.set()
    assert release.wait(5)
    return original_process(*args, **kwargs)
def track_task(task_id):
    try: return original_task(task_id)
    finally: finished.set()
with patch.object(service, 'process_tool', held_process), patch.object(service, 'process_task', track_task):
    current = success(client.post('/tasks', headers=headers, json={'toolType': 'image-resize', 'files': [{'fileId': files[1]['fileId']}], 'params': {'width': 16}}), 201)
    assert started.wait(3)
    body, query = encrypted_callback(dict(event, trace_id=trace_during))
    assert client.post('/security/wechat/callback', json=body, query_string=query).status_code == 200
    release.set(); assert finished.wait(5)
    final = success(client.get('/tasks/' + current['taskId'], headers=headers))
    assert final['status'] == 'failed' and final['errorCode'] == 'CONTENT_SECURITY_REJECTED'
    assert not (service.RESULT_DIR / current['taskId']).exists()
print('SECURITY_PROCESSING_RACE_PASS: a late processor cannot republish rejected output', flush=True)

with service.database() as connection:
    row = connection.execute('SELECT * FROM tasks WHERE id=?', (created['taskId'],)).fetchone()
    record = dict(row); record.update(id='active-expired-task', client_task_id=None, source_file_ids=json.dumps([files[2]['fileId']]), status='processing', expires_at=0)
    columns = service.TASK_COLUMNS
    connection.execute('INSERT INTO tasks(' + ','.join(columns) + ') VALUES(' + ','.join('?' for _ in columns) + ')', [record[column] for column in columns])
    connection.execute('UPDATE files SET expires_at=0 WHERE id=?', (files[2]['fileId'],))
    original_file = dict(connection.execute('SELECT * FROM files WHERE id=?', (files[2]['fileId'],)).fetchone())
    held_ids = [files[2]['fileId']]
    for number in range(65):
        held = dict(original_file, id='held-expired-' + str(number))
        held_ids.append(held['id'])
        connection.execute('INSERT INTO files(' + ','.join(held) + ') VALUES(' + ','.join('?' for _ in held) + ')', list(held.values()))
    connection.execute("UPDATE tasks SET source_file_ids=? WHERE id='active-expired-task'", (json.dumps(held_ids),))
    unrelated_path = service.UPLOAD_DIR / 'unrelated-expired.png'
    unrelated_path.write_bytes(image.getvalue())
    unrelated = dict(original_file, id='unrelated-expired', path=str(unrelated_path))
    connection.execute('INSERT INTO files(' + ','.join(unrelated) + ') VALUES(' + ','.join('?' for _ in unrelated) + ')', list(unrelated.values()))
service.cleanup_expired()
with service.database() as connection:
    assert connection.execute('SELECT id FROM files WHERE id=?', (files[2]['fileId'],)).fetchone()
    assert connection.execute("SELECT id FROM tasks WHERE id='active-expired-task'").fetchone()
    assert not connection.execute("SELECT id FROM files WHERE id='unrelated-expired'").fetchone(), 'Active sources must not monopolize the cleanup batch'
    assert not unrelated_path.exists()
    connection.execute("UPDATE tasks SET status='failed' WHERE id='active-expired-task'")
service.cleanup_expired()
with service.database() as connection:
    assert not connection.execute('SELECT id FROM files WHERE id=?', (files[2]['fileId'],)).fetchone()
print('CLEANUP_ACTIVE_TASK_PASS: expiry cleanup preserves a running task and its sources', flush=True)

service.rate_limit_windows.clear()
first = {'Authorization': 'Bearer ' + service.issue_token('rate-owner-a')}
second = {'Authorization': 'Bearer ' + service.issue_token('rate-owner-b')}
for _ in range(180):
    assert client.get('/security/status', headers=first).status_code == 200
assert client.get('/security/status', headers=first).status_code == 429
assert client.get('/security/status', headers=second).status_code == 200
print('RATE_LIMIT_PASS: users sharing one address have independent signed-owner limits', flush=True)
