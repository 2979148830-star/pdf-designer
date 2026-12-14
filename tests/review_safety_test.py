"""Review regressions with isolated storage and mocked official API responses."""
import base64
import io
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import fitz
import requests
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
STORAGE = Path(tempfile.mkdtemp(prefix='pdf-review-'))
sys.path.insert(0, str(ROOT / 'server'))
os.environ.update(PDF_TOOLBOX_DATA_DIR=str(STORAGE / 'data'), PDF_TOOLBOX_DB_DIR=str(STORAGE / 'db'),
                  PDF_TOOLBOX_WORK_DIR=str(STORAGE / 'work'), PDF_TOOLBOX_CLOUD_MOUNT_ROOT=str(STORAGE / 'mount'),
                  PDF_TOOLBOX_CONTENT_SECURITY_REQUIRED='false', PDF_TOOLBOX_REQUIRE_WECHAT_IDENTITY='false')
import app as service
from content_security_test import FakeResponse


class ReviewSafetyTest(unittest.TestCase):
    def setUp(self):
        self.client = service.app.test_client()
        self.headers = {'Authorization': 'Bearer ' + service.issue_token('review-owner'), 'X-WX-OPENID': 'test-openid'}
        self.environment = patch.dict(os.environ, {
            'PDF_TOOLBOX_CONTENT_SECURITY_REQUIRED': 'true', 'PDF_TOOLBOX_WECHAT_ACCESS_TOKEN': 'test-only-token',
            'PDF_TOOLBOX_WECHAT_CALLBACK_TOKEN': 'callback-token', 'PDF_TOOLBOX_WECHAT_APPID': 'wx-test',
            'PDF_TOOLBOX_WECHAT_CALLBACK_AES_KEY': base64.b64encode(b'x' * 32).decode().rstrip('='),
        })
        self.environment.start()
        with service.database() as connection:
            connection.execute('DELETE FROM feedback')
            connection.execute('DELETE FROM analytics')
        self.payload = {'feedbackId': '#202610100001', 'type': '功能异常', 'description': '删除页面后下载失败，请检查一下', 'clientVersion': 'v3.0.3'}

    def tearDown(self):
        self.environment.stop()

    def feedback_count(self):
        with service.database() as connection:
            return connection.execute('SELECT COUNT(*) FROM feedback').fetchone()[0]

    @patch('content_security.requests.post')
    def test_feedback_calls_v2_before_persistence(self, post):
        post.return_value = FakeResponse({'errcode': 0, 'result': {'suggest': 'pass', 'label': 100}, 'trace_id': 'private'})
        response = self.client.post('/feedback', headers=self.headers, json=self.payload)
        self.assertEqual(response.status_code, 201, response.json)
        self.assertEqual(post.call_args.kwargs['json'], {
            'openid': 'test-openid', 'scene': 2, 'version': 2, 'content': self.payload['description'],
        })
        self.assertEqual(response.json['data'], {'feedbackId': self.payload['feedbackId']})
        self.assertNotIn('private', response.get_data(as_text=True))
        with service.database() as connection:
            row = connection.execute('SELECT * FROM feedback').fetchone()
            self.assertEqual(row['contact'], '')
            self.assertEqual(row['screenshot_count'], 0)
        self.client.post('/feedback', headers=self.headers, json=self.payload)
        self.assertEqual(self.feedback_count(), 1, 'idempotent receipt')

    @patch('content_security.requests.post')
    def test_rejected_review_missing_result_and_outage_never_save(self, post):
        for payload in ({'errcode': 0, 'result': {'suggest': 'risky', 'label': 20002}},
                        {'errcode': 0, 'result': {'suggest': 'review'}}, {'errcode': 40001, 'errmsg': 'private'},
                        {'errcode': 0}, {'result': {'suggest': 'pass'}}):
            with self.subTest(payload=payload):
                post.return_value = FakeResponse(payload)
                response = self.client.post('/feedback', headers=self.headers, json=self.payload)
                self.assertIn(response.status_code, (422, 503), response.json)
                self.assertNotIn('private', response.get_data(as_text=True))
                if response.status_code == 422:
                    self.assertIn('内容含违规信息', response.json['error']['message'])
                self.assertEqual(self.feedback_count(), 0)
        post.side_effect = requests.Timeout('private network data')
        self.assertEqual(self.client.post('/feedback', headers=self.headers, json=self.payload).status_code, 503)
        self.assertEqual(self.feedback_count(), 0)

    @patch('content_security.requests.post')
    def test_legacy_fields_and_personal_data_are_refused(self, post):
        variants = [{'contact': 'my-wechat'}, {'screenshots': [{'data': 'base64'}]}, {'screenshotCount': 1},
                    {'description': '请联系我，电话13800138000'}, {'description': '邮箱user@example.test'},
                    {'description': '密码：example-secret'}, {'description': '银行卡号：6222021234567890123'},
                    {'description': '身份证号：110101200001010012'}, {'type': 'unreviewed arbitrary text'},
                    {'clientVersion': 'private contact'}, {'description': '字' * 2501}, {'description': '短'}]
        for variant in variants:
            with self.subTest(variant=variant):
                self.assertEqual(self.client.post('/feedback', headers=self.headers, json=dict(self.payload, **variant)).status_code, 400)
        post.assert_not_called()
        self.assertEqual(self.feedback_count(), 0)
        self.assertFalse(list(service.FEEDBACK_DIR.iterdir()))
        self.assertFalse(service.FEEDBACK_PERSONAL_INFO.search('修改PDF密码功能报错，请检查'))

    @patch('app.check_text', return_value={'status': 'development_skip'})
    def test_development_skip_cannot_save_feedback(self, check):
        self.assertEqual(self.client.post('/feedback', headers=self.headers, json=self.payload).status_code, 503)
        self.assertEqual(self.feedback_count(), 0)

    @patch('content_security.requests.post')
    def test_every_custom_text_tool_is_checked(self, post):
        cases = [
            ('text-watermark', {'watermarks': [{'text': '第一条水印'}, {'text': '第二条水印'}]}, '第一条水印 第二条水印'),
            ('page-decoration', {'headerText': '页眉文字', 'footerText': '页脚文字'}, '页眉文字 页脚文字'),
            ('image-text', {'text': '图片上的自定义文字'}, '图片上的自定义文字'),
            ('image-watermark', {'watermarkType': 'text', 'text': '图片水印文字'}, '图片水印文字'),
        ]
        for tool, params, text in cases:
            post.return_value = FakeResponse({'errcode': 0, 'result': {'suggest': 'risky'}, 'trace_id': 'private'})
            response = self.client.post('/tasks', headers=self.headers, json={'toolType': tool, 'params': params, 'files': []})
            self.assertEqual(response.status_code, 422, response.json)
            self.assertEqual(post.call_args.kwargs['json']['content'], text)
            self.assertEqual(post.call_args.kwargs['json']['version'], 2)
            self.assertEqual(post.call_args.kwargs['json']['scene'], 1)
            self.assertNotIn('private', response.get_data(as_text=True))

    @patch('content_security.requests.post')
    def test_image_files_keep_private_evidence_and_public_state_only(self, post):
        image = io.BytesIO()
        Image.new('RGB', (32, 32), 'white').save(image, format='PNG')
        post.side_effect = [FakeResponse({'errcode': 0, 'errmsg': 'private-sync'}), FakeResponse({'errcode': 0, 'trace_id': 'private-trace', 'errmsg': 'private-async'})]
        with patch('app.presigned_object_url', return_value='https://example.test/image.png'):
            uploaded = self.client.post('/files', headers=self.headers, data={'file': (io.BytesIO(image.getvalue()), 'image.png')}, content_type='multipart/form-data')
        self.assertEqual(uploaded.status_code, 201, uploaded.json)
        data = uploaded.json['data']
        self.assertEqual(data['contentSecurity'], {'status': 'pass'})
        self.assertNotIn('private', uploaded.get_data(as_text=True))
        with patch('security_callback.configured', return_value=False):
            denied = self.client.post('/tasks', headers=self.headers, json={'toolType': 'image-to-pdf', 'files': [{'fileId': data['fileId']}], 'params': {}})
            self.assertEqual(denied.status_code, 503)
        with service.database() as connection:
            row = connection.execute('SELECT * FROM files WHERE id=?', (data['fileId'],)).fetchone()
            metadata = json.loads(row['metadata'])
            self.assertEqual(metadata['contentSecurity']['mediaCheckAsync']['traceId'], 'private-trace')
            metadata.pop('contentSecurity')
            connection.execute('UPDATE files SET metadata=? WHERE id=?', (json.dumps(metadata), data['fileId']))
        denied = self.client.post('/tasks', headers=self.headers, json={'toolType': 'image-to-pdf', 'files': [{'fileId': data['fileId']}], 'params': {}})
        self.assertEqual(denied.status_code, 409, denied.json)
        self.assertEqual(denied.json['error']['code'], 'CONTENT_SECURITY_UNAVAILABLE')

    @patch('app.check_text')
    def test_task_text_response_hides_details(self, check):
        document = fitz.open()
        document.new_page()
        pdf = document.tobytes()
        document.close()
        uploaded = self.client.post('/files', headers=self.headers, data={'file': (io.BytesIO(pdf), 'test.pdf')}, content_type='multipart/form-data').json['data']
        check.return_value = {'status': 'pass', 'traceId': 'private', 'label': 100, 'errmsg': 'private'}
        response = self.client.post('/tasks', headers=self.headers, json={
            'toolType': 'text-watermark', 'files': [{'fileId': uploaded['fileId']}], 'params': {'text': '内部资料'},
        })
        self.assertEqual(response.status_code, 201, response.json)
        self.assertEqual(response.json['data']['contentSecurity'], {'status': 'pass'})
        self.assertNotIn('private', response.get_data(as_text=True))

    def test_analytics_drops_arbitrary_fields(self):
        response = self.client.post('/analytics/events', headers=self.headers, json={
            'eventName': 'task_fail', 'password': 'private-secret', 'contact': 'private-contact',
            'params': {'toolType': 'image-text', 'status': 'failed', 'fileSize': 12, 'errorCode': 'PROCESSING_FAILED',
                       'description': 'private-description', 'fileName': 'private-name', 'contact': 'private-contact',
                       'taskId': {'password': 'private-nested'}, 'fileType': {'contact': 'private-nested'}},
        })
        self.assertEqual(response.status_code, 202)
        with service.database() as connection:
            payload = connection.execute('SELECT payload FROM analytics').fetchone()['payload']
        self.assertNotIn('private', payload)
        self.assertEqual(json.loads(payload)['params'], {'toolType': 'image-text', 'status': 'failed', 'fileSize': 12, 'errorCode': 'PROCESSING_FAILED'})

    def test_legacy_migration_clears_collection_and_preserves_unrelated_files(self):
        # Seed a pre-upgrade database and a dedicated feedback screenshot folder.
        folder = service.FEEDBACK_DIR / '_202610100002'
        folder.mkdir()
        (folder / 'screenshot-1.jpg').write_bytes(b'legacy')
        outside = STORAGE / 'keep.txt'
        outside.write_text('keep', encoding='utf-8')
        with service.database() as connection:
            connection.execute('PRAGMA user_version=0')
            connection.execute('INSERT INTO feedback(feedback_id,owner,feedback_type,description,contact,client_version,screenshot_count,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)',
                               ('#202610100002', 'owner', '其他', '密码：private-secret', 'private-contact', 'v3.0.2', 1, int(time.time() * 1000), int(time.time()) + 3600))
            connection.execute('INSERT INTO analytics(owner,event_name,payload,created_at) VALUES(?,?,?,?)', ('owner', 'task_fail', json.dumps({'password': 'private'}), 0))
        service.init_database()
        with service.database() as connection:
            row = connection.execute('SELECT * FROM feedback').fetchone()
            self.assertEqual(row['contact'], '')
            self.assertEqual(row['screenshot_count'], 0)
            self.assertNotIn('private', row['description'])
            self.assertEqual(row['feedback_id'], '#202610100002')
            self.assertNotIn('private', connection.execute('SELECT payload FROM analytics').fetchone()['payload'])
            self.assertEqual(connection.execute('PRAGMA user_version').fetchone()[0], 18)
        self.assertFalse(folder.exists())
        self.assertEqual(outside.read_text(), 'keep')
        service.init_database()  # Repeat startup safely.


if __name__ == '__main__':
    unittest.main()
