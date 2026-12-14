"""Authenticated AES pushes using Tencent's WXBizMsgCrypt wire layout.

16 random bytes, network-order length, message, receiver ID, padding block 32.
Plaintext callbacks are deliberately not accepted.
"""
import base64
import hashlib
import hmac
import json
import os
import struct
import xml.etree.ElementTree as ET
from Crypto.Cipher import AES


def settings():
    return tuple(os.getenv(name, '').strip() for name in (
        'PDF_TOOLBOX_WECHAT_CALLBACK_TOKEN', 'PDF_TOOLBOX_WECHAT_CALLBACK_AES_KEY', 'PDF_TOOLBOX_WECHAT_APPID'))


def configured():
    token, key, appid = settings()
    try:
        return bool(token and appid and len(key) == 43 and len(base64.b64decode(key + '=', validate=True)) == 32)
    except ValueError:
        return False


def parse_message(raw):
    if len(raw) > 128 * 1024 or b'<!DOCTYPE' in raw.upper() or b'<!ENTITY' in raw.upper():
        raise ValueError('Invalid message')
    if raw.lstrip().startswith(b'{'):
        payload = json.loads(raw)
        if not isinstance(payload, dict):
            raise ValueError('Invalid message')
        return payload
    try:
        tree = ET.fromstring(raw)
    except ET.ParseError as exc:
        raise ValueError('Invalid message') from exc
    def convert(node):
        if not len(node):
            return node.text or ''
        return {child.tag: convert(child) for child in node}
    payload = convert(tree)
    if not isinstance(payload, dict):
        raise ValueError('Invalid message')
    return payload


def decrypt(encrypted, signature, timestamp, nonce):
    token, encoded_key, appid = settings()
    if not configured() or not all((encrypted, signature, timestamp, nonce)) or len(encrypted) > 180 * 1024:
        raise ValueError('Invalid callback')
    expected = hashlib.sha1(''.join(sorted((token, timestamp, nonce, encrypted))).encode()).hexdigest()
    if not hmac.compare_digest(expected, signature):
        raise ValueError('Invalid signature')
    key = base64.b64decode(encoded_key + '=', validate=True)
    cipher = base64.b64decode(encrypted, validate=True)
    if not cipher or len(cipher) % 16:
        raise ValueError('Invalid ciphertext')
    data = AES.new(key, AES.MODE_CBC, key[:16]).decrypt(cipher)
    padding = data[-1]
    if not 1 <= padding <= 32 or data[-padding:] != bytes([padding]) * padding:
        raise ValueError('Invalid padding')
    data = data[:-padding]
    if len(data) < 20:
        raise ValueError('Invalid length')
    length = struct.unpack('!I', data[16:20])[0]
    if length > len(data) - 20 or not hmac.compare_digest(data[20 + length:], appid.encode()):
        raise ValueError('Invalid receiver')
    return data[20:20 + length]


def media_result(payload):
    if payload.get('Event') != 'wxa_media_check':
        return None
    trace_id = str(payload.get('trace_id') or '')
    if not trace_id or len(trace_id) > 160:
        raise ValueError('Invalid trace')
    result = payload.get('result') or {}
    suggest = str(result.get('suggest') or '') if isinstance(result, dict) else ''
    if int(payload.get('errcode') or 0) != 0 or suggest not in {'pass', 'review', 'risky'}:
        suggest = 'review'
    return {'traceId': trace_id, 'suggest': suggest, 'label': result.get('label') if isinstance(result, dict) else None}
