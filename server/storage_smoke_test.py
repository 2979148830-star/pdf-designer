"""Smoke test for the COS-backed persistence adapter without live credentials."""

import os
import sys
import tempfile
from pathlib import Path


test_root = Path(tempfile.mkdtemp(prefix="pdf-toolbox-cos-smoke-"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
os.environ["PDF_TOOLBOX_DATA_DIR"] = str(test_root / "data")
os.environ["PDF_TOOLBOX_DB_DIR"] = str(test_root / "database")
os.environ["PDF_TOOLBOX_WORK_DIR"] = str(test_root / "work")
os.environ["PDF_TOOLBOX_CLOUD_MOUNT_ROOT"] = str(test_root / "mount")

import app as service  # noqa: E402


class FakeBody:
    def __init__(self, payload: bytes):
        self.payload = payload

    def get_stream_to_file(self, target: str) -> None:
        Path(target).write_bytes(self.payload)


class FakeCosClient:
    def __init__(self):
        self.objects: dict[str, bytes] = {}

    def upload_file(self, *, Bucket: str, LocalFilePath: str, Key: str):
        assert Bucket == "test-bucket-1000000000"
        self.objects[Key] = Path(LocalFilePath).read_bytes()
        return {"ETag": "test"}

    def get_object(self, *, Bucket: str, Key: str):
        assert Bucket == "test-bucket-1000000000"
        return {"Body": FakeBody(self.objects[Key])}

    def delete_object(self, *, Bucket: str, Key: str):
        assert Bucket == "test-bucket-1000000000"
        self.objects.pop(Key, None)

    def delete_objects(self, *, Bucket: str, Delete: dict):
        assert Bucket == "test-bucket-1000000000"
        for item in Delete["Object"]:
            self.objects.pop(item["Key"], None)

    def list_objects(self, *, Bucket: str, Prefix: str, Marker: str):
        assert Bucket == "test-bucket-1000000000"
        keys = sorted(key for key in self.objects if key.startswith(Prefix) and key > Marker)
        return {"IsTruncated": "false", "Contents": [{"Key": key} for key in keys]}


fake_client = FakeCosClient()
service.COS_BUCKET = "test-bucket-1000000000"
service.COS_REGION = "ap-shanghai"
service.COS_SECRET_ID = "test-secret-id"
service.COS_SECRET_KEY = "test-secret-key"
service.COS_PREFIX = "pdf-toolbox"
service._cos_client = fake_client

source = service.UPLOAD_DIR / "adapter.txt"
source.write_bytes(b"persistent payload")
key = service.persist_managed_file(source)
assert key == "pdf-toolbox/uploads/adapter.txt"
assert fake_client.objects[key] == b"persistent payload"

source.unlink()
service.ensure_managed_file(source, key)
assert source.read_bytes() == b"persistent payload"

service.persist_record("files", {"id": "adapter", "name": "test"})
state_key = "pdf-toolbox/state/files/adapter.json"
assert state_key in fake_client.objects

service.remove_managed_file(source)
assert key not in fake_client.objects
service.remove_record("files", "adapter")
assert state_key not in fake_client.objects

print("COS_STORAGE_SMOKE_TEST_OK")
