from __future__ import annotations

import base64
import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import adapter  # noqa: E402


PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+XwN2AAAAAElFTkSuQmCC"
)
PNG_URI = "data:image/png;base64," + base64.b64encode(PNG).decode()
WAV = b"RIFF" + (36).to_bytes(4, "little") + b"WAVEfmt " + b"\x00" * 28
WAV_URI = "data:audio/wav;base64," + base64.b64encode(WAV).decode()
VIDEO = b"fake-mp4-video"


class FakePrismState:
    def __init__(self) -> None:
        self.generated: list[dict] = []
        self.history_items: list[dict] = []
        self.upload_count = 0
        self.running = ""
        self.pending: list[str] = []


class FakePrismHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    @property
    def state(self) -> FakePrismState:
        return self.server.state  # type: ignore[attr-defined]

    def log_message(self, _format: str, *_args: object) -> None:
        return

    def reply(self, status: int, value: object, content_type: str = "application/json") -> None:
        data = value if isinstance(value, bytes) else json.dumps(value).encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def authorized(self) -> bool:
        return self.headers.get("Authorization") == "Bearer prism-dynamic-token-12345678901234567890"

    def do_GET(self) -> None:  # noqa: N802
        if not self.authorized():
            self.reply(401, {"ok": False, "error": "unauthorized"})
            return
        path = self.path.split("?", 1)[0]
        if path == "/api/integration/v1/status":
            self.reply(200, {
                "ok": True,
                "online": True,
                "runtimeProfile": "12gb_stable",
                "runningPromptId": self.state.running,
                "pendingPromptIds": self.state.pending,
                "running": bool(self.state.running),
                "pending": len(self.state.pending),
                "capabilities": {
                    "baseReady": True,
                    "referenceReady": True,
                    "sageAvailable": True,
                    "spectrumAvailable": True,
                    "missing": [],
                },
            })
        elif path == "/api/integration/v1/presets":
            self.reply(200, {"ok": True, "modes": ["text", "first", "first-last", "reference"]})
        elif path == "/api/integration/v1/history":
            self.reply(200, {"ok": True, "items": self.state.history_items})
        elif path == "/api/integration/v1/media":
            self.reply(200, VIDEO, "video/mp4")
        else:
            self.reply(404, {"ok": False, "error": "not found"})

    def do_POST(self) -> None:  # noqa: N802
        if not self.authorized():
            self.reply(401, {"ok": False, "error": "unauthorized"})
            return
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length)
        if self.path == "/api/integration/v1/upload":
            self.state.upload_count += 1
            self.reply(200, {"ok": True, "stored": f"h3-local-console/upload-{self.state.upload_count}.bin"})
        elif self.path == "/api/integration/v1/generate":
            value = json.loads(body.decode())
            if (
                value.get("resolution") == "720p"
                and int(value.get("seconds") or 0) >= 8
                and int(value.get("steps") or 0) >= 20
                and not value.get("confirmRisk")
            ):
                self.reply(409, {"ok": False, "riskConfirmationRequired": True, "error": "需要显存风险确认"})
                return
            self.state.generated.append(value)
            prompt_id = f"prompt-{len(self.state.generated)}"
            self.state.pending = [prompt_id]
            self.reply(200, {"ok": True, "promptId": prompt_id, "queueNumber": 1})
        else:
            self.reply(404, {"ok": False, "error": "not found"})


class AdapterIntegrationTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.prism_state = FakePrismState()
        self.prism = ThreadingHTTPServer(("127.0.0.1", 0), FakePrismHandler)
        self.prism.state = self.prism_state  # type: ignore[attr-defined]
        self.prism_thread = threading.Thread(target=self.prism.serve_forever, daemon=True)
        self.prism_thread.start()
        discovery = {
            "schemaVersion": 1,
            "apiVersion": 1,
            "baseUrl": f"http://127.0.0.1:{self.prism.server_port}",
            "token": "prism-dynamic-token-12345678901234567890",
            "pid": 123,
            "prismVersion": "0.4.47-test",
        }
        self.discovery_path = self.root / "integration-bridge.json"
        self.discovery_path.write_text(json.dumps(discovery), encoding="utf-8")
        self.config = adapter.default_config()
        self.config["api_key"] = "adapter-test-key-12345678901234567890"
        self.config["prism_discovery_file"] = str(self.discovery_path)
        self.config = adapter.validate_config(self.config)
        self.adapter_state = adapter.AdapterState(self.config, self.root)
        self.server = adapter.AdapterServer(("127.0.0.1", 0), self.adapter_state)
        self.server_thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.server_thread.start()
        self.base_url = f"http://127.0.0.1:{self.server.server_port}"

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.prism.shutdown()
        self.prism.server_close()
        self.temporary.cleanup()

    def request(self, path: str, *, method: str = "GET", value: object | None = None, authorized: bool = True):
        data = None if value is None else json.dumps(value).encode()
        headers = {"Content-Type": "application/json"}
        if authorized:
            headers["Authorization"] = f"Bearer {self.config['api_key']}"
        request = urllib.request.Request(self.base_url + path, data=data, headers=headers, method=method)
        try:
            response = urllib.request.urlopen(request, timeout=5)
            return response.status, response.headers, response.read()
        except urllib.error.HTTPError as exc:
            return exc.code, exc.headers, exc.read()

    @staticmethod
    def submit_body(*content: dict, resolution: str = "768P", ratio: str = "16:9") -> dict:
        return {
            "model": "MiniMax-H3",
            "content": [{"type": "text", "text": "测试镜头"}, *content],
            "resolution": resolution,
            "duration": 4,
            "ratio": ratio,
        }

    def test_model_discovery_and_authentication(self) -> None:
        status, _headers, raw = self.request("/v1/models")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(raw)["data"][0]["id"], "MiniMax-H3")
        status, _headers, _raw = self.request("/v1/models", authorized=False)
        self.assertEqual(status, 401)

    def test_text_submit_maps_to_prism_and_polls_queue(self) -> None:
        body = self.submit_body()
        body["duration"] = "4"
        status, _headers, raw = self.request("/v2/video_generation", method="POST", value=body)
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(raw)["task_id"], "prompt-1")
        generated = self.prism_state.generated[0]
        self.assertEqual(generated["mode"], "text")
        self.assertEqual(generated["resolution"], "720p")
        self.assertEqual(generated["steps"], 20)
        self.assertTrue(generated["confirmRisk"])
        self.assertTrue(generated["sage"])
        self.assertTrue(generated["spectrum"])
        status, _headers, raw = self.request("/v2/query/video_generation/prompt-1")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(raw)["task"]["status"], "queued")

    def test_720p_15s_20steps_submits_with_risk_confirmation(self) -> None:
        body = self.submit_body()
        body["duration"] = 15
        status, _headers, raw = self.request("/v2/video_generation", method="POST", value=body)
        self.assertEqual(status, 200, raw.decode(errors="replace"))
        self.assertEqual(json.loads(raw)["task_id"], "prompt-1")
        generated = self.prism_state.generated[0]
        self.assertEqual(generated["resolution"], "720p")
        self.assertEqual(generated["seconds"], 15)
        self.assertEqual(generated["steps"], 20)
        self.assertTrue(generated["confirmRisk"])

    def test_first_last_frames_upload_and_mode(self) -> None:
        body = self.submit_body(
            {"type": "image_url", "image_url": {"url": PNG_URI}, "role": "first_frame"},
            {"type": "image_url", "image_url": {"url": PNG_URI}, "role": "last_frame"},
            ratio="adaptive",
        )
        status, _headers, _raw = self.request("/v2/video_generation", method="POST", value=body)
        self.assertEqual(status, 200)
        generated = self.prism_state.generated[0]
        self.assertEqual(generated["mode"], "first-last")
        self.assertEqual(generated["aspectRatio"], "1:1")
        self.assertEqual(self.prism_state.upload_count, 2)

    def test_reference_assets_map_to_ref2va_and_add_tags(self) -> None:
        body = self.submit_body(
            {"type": "image_url", "image_url": {"url": PNG_URI}, "role": "reference_image"},
            {"type": "audio_url", "audio_url": {"url": WAV_URI}, "role": "reference_audio"},
        )
        status, _headers, _raw = self.request("/v2/video_generation", method="POST", value=body)
        self.assertEqual(status, 200)
        generated = self.prism_state.generated[0]
        self.assertEqual(generated["mode"], "reference")
        self.assertEqual(len(generated["referenceImages"]), 1)
        self.assertEqual(len(generated["referenceAudios"]), 1)
        self.assertIn("<Picture 1>", generated["prompt"])
        self.assertIn("<Audio 1>", generated["prompt"])

    def test_success_poll_and_media_download(self) -> None:
        self.prism_state.history_items = [{
            "promptId": "done-1",
            "status": "success",
            "completed": True,
            "error": "",
            "filename": "result.mp4",
            "subfolder": "video",
            "type": "output",
            "outputDirectory": "D:\\H3\\output",
        }]
        status, _headers, raw = self.request("/v2/query/video_generation/done-1")
        self.assertEqual(status, 200)
        task = json.loads(raw)["task"]
        self.assertEqual(task["status"], "succeeded")
        status, headers, raw = self.request("/media/done-1")
        self.assertEqual(status, 200)
        self.assertEqual(headers.get_content_type(), "video/mp4")
        self.assertEqual(raw, VIDEO)

    def test_2k_is_rejected_without_submission(self) -> None:
        status, _headers, raw = self.request(
            "/v2/video_generation",
            method="POST",
            value=self.submit_body(resolution="2K"),
        )
        self.assertEqual(status, 400)
        self.assertIn("选择768P", json.loads(raw)["base_resp"]["status_msg"])
        self.assertEqual(self.prism_state.generated, [])

    def test_packaged_executable_check_when_provided(self) -> None:
        executable = os.environ.get("ADAPTER_EXE", "")
        if not executable:
            self.skipTest("ADAPTER_EXE未设置")
        config_path = self.root / "packaged-config.json"
        packaged_config = dict(self.config)
        packaged_config["listen_port"] = 18981
        config_path.write_text(json.dumps(packaged_config), encoding="utf-8")
        result = subprocess.run(
            [executable, "--config", str(config_path), "--check"],
            capture_output=True,
            timeout=30,
        )
        output = (result.stdout + result.stderr).decode("utf-8", errors="replace")
        self.assertEqual(result.returncode, 0, output)
        self.assertIn('"online": true', output)


if __name__ == "__main__":
    unittest.main()
