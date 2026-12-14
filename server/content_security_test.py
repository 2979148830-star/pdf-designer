import os
import base64
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

import content_security
import requests


class FakeResponse:
    def __init__(self, payload):
        self.payload = payload

    def raise_for_status(self):
        return None

    def json(self):
        return self.payload


class ContentSecurityTest(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="pdf-toolbox-security-"))
        self.token = self.root / "cloudbase_access_token"
        self.token.write_text("test-token", encoding="utf-8")
        self.previous = {
            "PDF_TOOLBOX_WECHAT_TOKEN_PATH": os.environ.get("PDF_TOOLBOX_WECHAT_TOKEN_PATH"),
            "PDF_TOOLBOX_CONTENT_SECURITY_REQUIRED": os.environ.get("PDF_TOOLBOX_CONTENT_SECURITY_REQUIRED"),
            "PDF_TOOLBOX_WECHAT_APPID": os.environ.get("PDF_TOOLBOX_WECHAT_APPID"),
            "PDF_TOOLBOX_WECHAT_APPSECRET": os.environ.get("PDF_TOOLBOX_WECHAT_APPSECRET"),
            "PDF_TOOLBOX_WECHAT_CALLBACK_TOKEN": os.environ.get("PDF_TOOLBOX_WECHAT_CALLBACK_TOKEN"),
            "PDF_TOOLBOX_WECHAT_CALLBACK_AES_KEY": os.environ.get("PDF_TOOLBOX_WECHAT_CALLBACK_AES_KEY"),
        }
        os.environ["PDF_TOOLBOX_WECHAT_TOKEN_PATH"] = str(self.token)
        os.environ["PDF_TOOLBOX_CONTENT_SECURITY_REQUIRED"] = "true"
        os.environ["PDF_TOOLBOX_WECHAT_APPID"] = "wx-test"
        os.environ["PDF_TOOLBOX_WECHAT_CALLBACK_TOKEN"] = "test-callback"
        os.environ["PDF_TOOLBOX_WECHAT_CALLBACK_AES_KEY"] = base64.b64encode(b'x' * 32).decode().rstrip('=')
        os.environ.pop("PDF_TOOLBOX_WECHAT_APPSECRET", None)
        content_security._cached_access_token = ""
        content_security._cached_access_token_expires_at = 0.0

    def tearDown(self):
        for key, value in self.previous.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value

    @patch("content_security.requests.post")
    def test_text_pass_keeps_audit_fields(self, post):
        post.return_value = FakeResponse({
            "errcode": 0,
            "errmsg": "ok",
            "trace_id": "text-trace",
            "result": {"suggest": "pass", "label": 100},
        })
        result = content_security.check_text("内部资料", "openid-1")
        self.assertEqual(result["status"], "pass")
        self.assertEqual(result["traceId"], "text-trace")
        self.assertIn("cloudbase_access_token", post.call_args.kwargs["params"])

    @patch("content_security.requests.post")
    def test_text_risk_is_blocked(self, post):
        post.return_value = FakeResponse({
            "errcode": 0,
            "errmsg": "ok",
            "result": {"suggest": "risky", "label": 20002},
        })
        with self.assertRaises(content_security.ContentSecurityError) as raised:
            content_security.check_text("risk", "openid-1")
        self.assertEqual(raised.exception.code, "CONTENT_SECURITY_REJECTED")
        self.assertEqual(raised.exception.status, 422)

    @patch("content_security.requests.post")
    def test_image_runs_sync_and_async_checks(self, post):
        post.side_effect = [
            FakeResponse({"errcode": 0, "errmsg": "ok"}),
            FakeResponse({"errcode": 0, "errmsg": "ok", "trace_id": "media-trace"}),
        ]
        source = self.root / "sample.png"
        Image.new("RGB", (1600, 2200), "white").save(source)
        result = content_security.check_image(source, "openid-1", "https://example.test/sample.png", self.root / "work")
        self.assertEqual(result["status"], "pass")
        self.assertEqual(result["imgSecCheck"]["errcode"], 0)
        self.assertEqual(result["mediaCheckAsync"]["traceId"], "media-trace")
        self.assertEqual(post.call_count, 2)
        self.assertFalse(list((self.root / "work").glob("security-*.jpg")))

    @patch("content_security.requests.post")
    def test_app_secret_fetches_and_caches_stable_token(self, post):
        self.token.unlink()
        os.environ["PDF_TOOLBOX_WECHAT_APPID"] = "wx-test"
        os.environ["PDF_TOOLBOX_WECHAT_APPSECRET"] = "secret-test"
        post.side_effect = [
            FakeResponse({"access_token": "stable-token", "expires_in": 7200}),
            FakeResponse({
                "errcode": 0,
                "errmsg": "ok",
                "trace_id": "text-trace",
                "result": {"suggest": "pass", "label": 100},
            }),
            FakeResponse({
                "errcode": 0,
                "errmsg": "ok",
                "trace_id": "text-trace-2",
                "result": {"suggest": "pass", "label": 100},
            }),
        ]

        self.assertTrue(content_security.content_security_configured())
        content_security.check_text("第一次检测", "openid-1")
        content_security.check_text("第二次检测", "openid-1")

        self.assertEqual(post.call_count, 3)
        token_call = post.call_args_list[0]
        self.assertTrue(token_call.args[0].endswith("/cgi-bin/stable_token"))
        self.assertEqual(token_call.kwargs["json"]["appid"], "wx-test")
        self.assertEqual(post.call_args_list[1].kwargs["params"], {"access_token": "stable-token"})
        self.assertEqual(post.call_args_list[2].kwargs["params"], {"access_token": "stable-token"})

    @patch("content_security.requests.post")
    def test_text_verdicts_and_invalid_responses_fail_closed(self, post):
        cases = [
            ({"errcode": 0, "result": {"suggest": "review", "label": 20002}}, "CONTENT_SECURITY_REJECTED"),
            ({"errcode": 87014, "errmsg": "risk detail"}, "CONTENT_SECURITY_REJECTED"),
            ({"errcode": 61010, "errmsg": "not visited"}, "CONTENT_SECURITY_UNAVAILABLE"),
            ({"result": {"suggest": "pass"}}, "CONTENT_SECURITY_UNAVAILABLE"),
            ({"errcode": None, "result": {"suggest": "pass"}}, "CONTENT_SECURITY_UNAVAILABLE"),
            ({"errcode": False, "result": {"suggest": "pass"}}, "CONTENT_SECURITY_UNAVAILABLE"),
            ({"errcode": "bad", "result": {"suggest": "pass"}}, "CONTENT_SECURITY_UNAVAILABLE"),
            ({"errcode": 0, "result": {"suggest": "unknown"}}, "CONTENT_SECURITY_UNAVAILABLE"),
            ({"errcode": 0}, "CONTENT_SECURITY_UNAVAILABLE"),
            ([], "CONTENT_SECURITY_UNAVAILABLE"),
        ]
        for payload, code in cases:
            with self.subTest(payload=payload):
                post.return_value = FakeResponse(payload)
                with self.assertRaises(content_security.ContentSecurityError) as caught:
                    content_security.check_text("问题描述文本", "openid-1", scene=2)
                self.assertEqual(caught.exception.code, code)
                self.assertNotIn("risk detail", str(caught.exception))
        post.side_effect = requests.Timeout("raw network trace")
        with self.assertRaises(content_security.ContentSecurityError) as caught:
            content_security.check_text("问题描述文本", "openid-1", scene=2)
        self.assertEqual(caught.exception.code, "CONTENT_SECURITY_UNAVAILABLE")

    @patch("content_security.requests.post")
    def test_text_api_contract_and_limits(self, post):
        post.return_value = FakeResponse({"errcode": 0, "result": {"suggest": "pass"}})
        content_security.check_text("字" * 2500, "openid-1", scene=2)
        self.assertEqual(post.call_args.kwargs["json"], {
            "content": "字" * 2500, "openid": "openid-1", "scene": 2, "version": 2,
        })
        for text, openid, code in (("字" * 2501, "openid-1", "CONTENT_SECURITY_TEXT_TOO_LONG"), ("正常描述文字", "", "WECHAT_IDENTITY_REQUIRED")):
            post.reset_mock()
            with self.assertRaises(content_security.ContentSecurityError) as caught:
                content_security.check_text(text, openid)
            self.assertEqual(caught.exception.code, code)
            post.assert_not_called()

    @patch("content_security.requests.post")
    def test_image_invalid_verdicts_and_missing_trace_are_blocked(self, post):
        source = self.root / "sample.png"
        Image.new("RGB", (30, 30), "white").save(source)
        cases = [
            ([{}], "CONTENT_SECURITY_UNAVAILABLE"),
            ([{"errcode": "bad"}], "CONTENT_SECURITY_UNAVAILABLE"),
            ([{"errcode": 87014}], "CONTENT_SECURITY_REJECTED"),
            ([{"errcode": 0}, {"errcode": 0}], "CONTENT_SECURITY_UNAVAILABLE"),
            ([{"errcode": 0}, {"errcode": 87014}], "CONTENT_SECURITY_REJECTED"),
            ([{"errcode": 0}, {"errcode": 40001}], "CONTENT_SECURITY_UNAVAILABLE"),
        ]
        for payloads, code in cases:
            with self.subTest(payloads=payloads):
                post.side_effect = [FakeResponse(payload) for payload in payloads]
                with self.assertRaises(content_security.ContentSecurityError) as caught:
                    content_security.check_image(source, "openid-1", "https://example.test/sample.png", self.root / "work")
                self.assertEqual(caught.exception.code, code)
                self.assertFalse(list((self.root / "work").glob("security-*.jpg")))
        post.reset_mock()
        os.environ.pop("PDF_TOOLBOX_WECHAT_CALLBACK_TOKEN")
        with self.assertRaises(content_security.ContentSecurityError):
            content_security.check_image(source, "openid-1", "https://example.test/sample.png", self.root / "work")
        post.assert_not_called()

    def test_public_evidence_drops_all_diagnostic_fields(self):
        result = content_security.public_evidence({
            "status": "pass", "reviewStatus": "pending", "label": 20002, "traceId": "secret-trace",
            "errmsg": "ok", "errcode": 0, "mediaCheckAsync": {"traceId": "private"}, "suggest": "pass",
        })
        self.assertEqual(result, {"status": "pass", "reviewStatus": "pending"})
        self.assertEqual(content_security.public_evidence(None), {"status": "not_checked"})


if __name__ == "__main__":
    unittest.main()
