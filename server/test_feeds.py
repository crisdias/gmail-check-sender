import contextlib
import http.client
import io
import json
import os
import tempfile
import threading
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

import feeds


def sample(url):
    if url == feeds.SOURCES["phishing"]:
        stamp = datetime.now(timezone.utc).isoformat()
        return (f"# Generated: {stamp}\n# Entries: 5\n"
                "Abc.example\namiprotected.it\ngithub.io\nx.github.io\nabc.example\n")
    return "temp.example\n"


class FeedsTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(dir=Path(__file__).parent)
        self.addCleanup(temporary.cleanup)
        self.path = Path(temporary.name) / "feeds.json"
        thresholds = patch.object(feeds, "MIN_ENTRIES", {"phishing": 1, "disposable": 1})
        thresholds.start()
        self.addCleanup(thresholds.stop)

    def test_contract(self):
        feeds.refresh(self.path, sample)
        data = json.loads(self.path.read_text())
        self.assertEqual(set(data), {"version", "generatedAt", "phishing", "disposable"})
        self.assertEqual(data["version"], 1)
        self.assertEqual(datetime.fromisoformat(data["generatedAt"]).tzinfo, timezone.utc)
        self.assertEqual(data["phishing"], ["abc.example", "x.github.io"])
        self.assertEqual(data["disposable"], ["temp.example"])

    def test_invalid_sources(self):
        for bad in ("", "*.example.org", "127.0.0.1", "localhost", "a..org", "a@b.com",
                    "https://site.example", "<html>", "ação.com", "a" * 64 + ".net"):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                feeds.parse("disposable", bad)
        valid = sample(feeds.SOURCES["phishing"])
        with self.assertRaises(ValueError):
            feeds.parse("phishing", valid.replace("Entries: 5", "Entries: 8"))
        with self.assertRaises(ValueError):
            feeds.parse("phishing", "# Generated: 2020-01-01T00:00:00Z\n# Entries: 1\na.com")
        with patch.object(feeds, "MAX_ENTRIES", 1), self.assertRaises(ValueError):
            feeds.parse("disposable", "b.example\na.example")

    def test_previous_feed_survives_failure(self):
        feeds.refresh(self.path, sample)
        previous = self.path.read_bytes()

        def partial(url):
            if url == feeds.SOURCES["disposable"]:
                raise TimeoutError
            return sample(url)

        with self.assertRaises(TimeoutError):
            feeds.refresh(self.path, partial)
        with patch.object(feeds, "MAX_BYTES", 20), self.assertRaises(ValueError):
            feeds.refresh(self.path, sample)
        with patch("os.replace", side_effect=OSError), self.assertRaises(OSError):
            feeds.refresh(self.path, sample)
        self.assertEqual(self.path.read_bytes(), previous)
        self.assertEqual(list(self.path.parent.iterdir()), [self.path])

    def test_local_api(self):
        with feeds.Server(("127.0.0.1", 0), self.path) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()

            def request(path, method="GET", body=None):
                connection = http.client.HTTPConnection(*server.server_address, timeout=3)
                try:
                    connection.request(method, path, body)
                    response = connection.getresponse()
                    return response.status, json.loads(response.read())
                finally:
                    connection.close()

            try:
                self.assertEqual(request("/health")[0], 503)
                self.assertEqual(request("/v1/feeds.json")[0], 503)
                feeds.refresh(self.path, sample)
                self.assertEqual(request("/health"), (200, {"ok": True}))
                document = json.loads(self.path.read_bytes())
                self.assertEqual(request("/v1/feeds.json"), (200, document))
                log = io.StringIO()
                with contextlib.redirect_stderr(log), contextlib.redirect_stdout(log):
                    self.assertEqual(request("/v1/feeds.json?q=test")[0], 404)
                    self.assertEqual(request("/v1/feeds.json", body="test")[0], 400)
                    self.assertEqual(request("/v1/feeds.json", "POST", "test")[0], 501)
                self.assertEqual(log.getvalue(), "")
                os.utime(self.path, (1, 1))
                self.assertEqual(request("/health")[0], 503)
                self.assertEqual(request("/v1/feeds.json"), (200, document))
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    unittest.main()
