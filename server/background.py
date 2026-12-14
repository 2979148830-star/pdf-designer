"""Bounded background work for a single CloudBase container process."""
import threading
from concurrent.futures import ThreadPoolExecutor


class BoundedExecutor:
    def __init__(self, workers=2, queued=8):
        self._slots = threading.BoundedSemaphore(workers + queued)
        self._pool = ThreadPoolExecutor(max_workers=workers, thread_name_prefix="file-registration")

    def submit(self, function, *args):
        if not self._slots.acquire(blocking=False):
            return False
        try:
            future = self._pool.submit(function, *args)
        except Exception:
            self._slots.release()
            raise
        future.add_done_callback(lambda _future: self._slots.release())
        return True
