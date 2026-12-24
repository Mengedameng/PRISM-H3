#!/usr/bin/env python3
"""ArcReel MiniMax H3 protocol adapter for the local PRISM H3 desktop bridge.

The adapter exposes ArcReel's built-in MiniMax H3 HTTP contract on a stable
loopback port and translates it to PRISM's versioned desktop integration API.
It uses only Python's standard library so the source build remains portable.
"""

from __future__ import annotations

import argparse
import base64
import binascii
import json
import logging
import mimetypes
import os
import re
import secrets
import shutil
import struct
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from dataclasses import dataclass
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, BinaryIO


APP_NAME = "PRISM H3 ArcReel Adapter"
CONFIG_NAME = "arcreel-h3-adapter.json"
LOG_NAME = "arcreel-h3-adapter.log"
MODEL_ID = "MiniMax-H3"
MAX_JSON_BYTES = 256 * 1024 * 1024
MAX_IMAGE_BYTES = 50 * 1024 * 1024
MAX_AUDIO_BYTES = 100 * 1024 * 1024
ALLOWED_RATIOS = ("16:9", "9:16", "1:1", "4:3", "3:4")


class AdapterError(Exception):
    def __init__(self, message: str, *, status: int = 400, code: str = "invalid_request") -> None:
        super().__init__(message)
        self.status = status
        self.code = code


def app_directory() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent


def default_config() -> dict[str, Any]:
    return {
        "listen_host": "127.0.0.1",
        "listen_port": 18980,
        "api_key": f"prism-local-{secrets.token_urlsafe(32)}",
        "prism_discovery_file": "",
        "public_base_url": "",
        "generation": {
            "resolution_768p": "auto",
            "allow_2k_to_1080p": False,
            "steps": 20,
            "confirm_high_risk": True,
            "use_sage_when_available": True,
            "use_spectrum_when_available": True,
            "frame_fit": "cover",
            "crop_delivery": True,
        },
    }


def write_json_atomic(path: Path, value: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(temporary, path)


def load_config(path: Path, *, create: bool) -> dict[str, Any]:
    if not path.exists():
        if not create:
            raise AdapterError(f"配置文件不存在：{path}", status=500, code="config_missing")
        config = default_config()
        write_json_atomic(path, config)
        return config
    try:
        config = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, json.JSONDecodeError) as exc:
        raise AdapterError(f"配置文件无法读取：{exc}", status=500, code="config_invalid") from exc
    if not isinstance(config, dict):
        raise AdapterError("配置文件根节点必须是对象", status=500, code="config_invalid")
    return config


def validate_config(config: dict[str, Any]) -> dict[str, Any]:
    host = str(config.get("listen_host") or "127.0.0.1").strip()
    if host not in {"127.0.0.1", "0.0.0.0"}:
        raise AdapterError("listen_host 只允许 127.0.0.1 或 0.0.0.0", status=500, code="config_invalid")
    port = config.get("listen_port", 18980)
    if not isinstance(port, int) or not 1024 <= port <= 65535:
        raise AdapterError("listen_port 必须是 1024～65535 的整数", status=500, code="config_invalid")
    api_key = str(config.get("api_key") or "")
    if len(api_key) < 24 or any(character.isspace() for character in api_key):
        raise AdapterError("api_key 至少24个字符且不能包含空白", status=500, code="config_invalid")
    generation = config.get("generation")
    if not isinstance(generation, dict):
        generation = {}
    steps = generation.get("steps", 20)
    if not isinstance(steps, int) or not 5 <= steps <= 30:
        raise AdapterError("generation.steps 必须是5～30的整数", status=500, code="config_invalid")
    resolution = str(generation.get("resolution_768p") or "auto").lower()
    if resolution not in {"auto", "480p", "720p"}:
        raise AdapterError("generation.resolution_768p 只允许 auto、480p、720p", status=500, code="config_invalid")
    config["listen_host"] = host
    config["listen_port"] = port
    config["api_key"] = api_key
    config["generation"] = {
        "resolution_768p": resolution,
        "allow_2k_to_1080p": bool(generation.get("allow_2k_to_1080p", False)),
        "steps": steps,
        "confirm_high_risk": bool(generation.get("confirm_high_risk", True)),
        "use_sage_when_available": bool(generation.get("use_sage_when_available", True)),
        "use_spectrum_when_available": bool(generation.get("use_spectrum_when_available", True)),
        "frame_fit": str(generation.get("frame_fit") or "cover"),
        "crop_delivery": bool(generation.get("crop_delivery", True)),
    }
    if config["generation"]["frame_fit"] not in {"cover", "stretch"}:
        raise AdapterError("generation.frame_fit 只允许 cover 或 stretch", status=500, code="config_invalid")
    return config


def configure_logging(base: Path) -> None:
    formatter = logging.Formatter("%(asctime)s %(levelname)s %(message)s")
    root = logging.getLogger()
    root.setLevel(logging.INFO)
    root.handlers.clear()
    console = logging.StreamHandler(sys.stdout)
    console.setFormatter(formatter)
    root.addHandler(console)
    try:
        file_handler = logging.FileHandler(base / LOG_NAME, encoding="utf-8")
        file_handler.setFormatter(formatter)
        root.addHandler(file_handler)
    except OSError:
        logging.warning("日志文件不可写，仅输出到控制台")


@dataclass(frozen=True)
class PrismDiscovery:
    base_url: str
    token: str
    pid: int
    prism_version: str
    source: Path


def discovery_candidates(config: dict[str, Any], base: Path) -> list[Path]:
    values: list[Path] = []
    configured = str(config.get("prism_discovery_file") or "").strip()
    environment = str(os.environ.get("PRISM_H3_INTEGRATION_FILE") or "").strip()
    for raw in (configured, environment):
        if raw:
            candidate = Path(os.path.expandvars(raw)).expanduser()
            values.append(candidate if candidate.is_absolute() else (base / candidate))
    values.extend([
        base / "integration" / "integration-bridge.json",
        base.parent / "integration" / "integration-bridge.json",
        base.parent.parent / "integration" / "integration-bridge.json",
    ])
    unique: list[Path] = []
    seen: set[str] = set()
    for value in values:
        normalized = str(value.resolve()).lower()
        if normalized not in seen:
            unique.append(value.resolve())
            seen.add(normalized)
    return unique


def read_discovery(config: dict[str, Any], base: Path) -> PrismDiscovery:
    candidates = discovery_candidates(config, base)
    existing = next((item for item in candidates if item.is_file()), None)
    if existing is None:
        listed = "；".join(str(item) for item in candidates)
        raise AdapterError(
            f"未找到 PRISM 集成发现文件。请先启动 PRISM H3 控制台，或在配置中填写 prism_discovery_file。已检查：{listed}",
            status=503,
            code="prism_discovery_missing",
        )
    try:
        raw = json.loads(existing.read_text(encoding="utf-8-sig"))
    except (OSError, json.JSONDecodeError) as exc:
        raise AdapterError(f"PRISM 集成发现文件损坏：{exc}", status=503, code="prism_discovery_invalid") from exc
    base_url = str(raw.get("baseUrl") or "").rstrip("/")
    token = str(raw.get("token") or "")
    parsed = urllib.parse.urlsplit(base_url)
    if parsed.scheme != "http" or parsed.hostname not in {"127.0.0.1", "localhost"} or not parsed.port:
        raise AdapterError("PRISM 集成地址不是有效的本机回环地址", status=503, code="prism_discovery_invalid")
    if len(token) < 32:
        raise AdapterError("PRISM 集成令牌无效", status=503, code="prism_discovery_invalid")
    return PrismDiscovery(
        base_url=base_url,
        token=token,
        pid=int(raw.get("pid") or 0),
        prism_version=str(raw.get("prismVersion") or ""),
        source=existing,
    )


def prism_request(
    discovery: PrismDiscovery,
    method: str,
    path: str,
    *,
    body: bytes | None = None,
    content_type: str | None = None,
    range_header: str | None = None,
    timeout: float = 30.0,
) -> tuple[int, dict[str, str], bytes]:
    response = prism_open(
        discovery,
        method,
        path,
        body=body,
        content_type=content_type,
        range_header=range_header,
        timeout=timeout,
    )
    try:
        return response.status, {key.lower(): value for key, value in response.headers.items()}, response.read()
    finally:
        response.close()


def prism_open(
    discovery: PrismDiscovery,
    method: str,
    path: str,
    *,
    body: bytes | None = None,
    content_type: str | None = None,
    range_header: str | None = None,
    timeout: float = 30.0,
) -> BinaryIO:
    headers = {"Authorization": f"Bearer {discovery.token}", "Accept": "application/json, */*"}
    if content_type:
        headers["Content-Type"] = content_type
    if range_header:
        headers["Range"] = range_header
    request = urllib.request.Request(discovery.base_url + path, data=body, headers=headers, method=method)
    try:
        return urllib.request.urlopen(request, timeout=timeout)
    except urllib.error.HTTPError as exc:
        return exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise AdapterError(f"无法连接 PRISM H3：{exc}", status=503, code="prism_unavailable") from exc


def prism_json(
    discovery: PrismDiscovery,
    method: str,
    path: str,
    *,
    payload: object | None = None,
    timeout: float = 30.0,
) -> dict[str, Any]:
    body = None if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
    status, _headers, data = prism_request(
        discovery,
        method,
        path,
        body=body,
        content_type="application/json" if body is not None else None,
        timeout=timeout,
    )
    try:
        result = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise AdapterError("PRISM 返回了无法解析的响应", status=502, code="prism_invalid_response") from exc
    if status >= 400 or not isinstance(result, dict) or result.get("ok") is False:
        message = result.get("error") if isinstance(result, dict) else None
        raise AdapterError(str(message or f"PRISM 请求失败（HTTP {status}）"), status=status, code="prism_request_failed")
    return result


def multipart_body(fields: dict[str, str], file_field: str, filename: str, mime: str, data: bytes) -> tuple[str, bytes]:
    boundary = f"----prism-arcreel-{uuid.uuid4().hex}"
    chunks: list[bytes] = []
    for name, value in fields.items():
        chunks.append(f"--{boundary}\r\n".encode())
        chunks.append(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode())
        chunks.append(value.encode("utf-8"))
        chunks.append(b"\r\n")
    chunks.append(f"--{boundary}\r\n".encode())
    chunks.append(
        f'Content-Disposition: form-data; name="{file_field}"; filename="{filename}"\r\n'.encode("utf-8")
    )
    chunks.append(f"Content-Type: {mime}\r\n\r\n".encode())
    chunks.append(data)
    chunks.append(b"\r\n")
    chunks.append(f"--{boundary}--\r\n".encode())
    return f"multipart/form-data; boundary={boundary}", b"".join(chunks)


def parse_data_uri(value: object, *, kind: str, index: int) -> tuple[str, str, bytes]:
    if not isinstance(value, str) or not value.startswith("data:"):
        raise AdapterError(f"{kind}素材{index}不是内嵌 data URI", code="invalid_media")
    try:
        header, encoded = value.split(",", 1)
    except ValueError as exc:
        raise AdapterError(f"{kind}素材{index}格式无效", code="invalid_media") from exc
    if ";base64" not in header.lower():
        raise AdapterError(f"{kind}素材{index}必须使用Base64编码", code="invalid_media")
    mime = header[5:].split(";", 1)[0].lower()
    allowed = {
        "image": {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"},
        "audio": {
            "audio/wav": ".wav",
            "audio/x-wav": ".wav",
            "audio/mpeg": ".mp3",
            "audio/mp4": ".m4a",
            "audio/flac": ".flac",
            "audio/ogg": ".ogg",
        },
    }
    extension = allowed[kind].get(mime)
    if not extension:
        raise AdapterError(f"不支持的{kind}素材类型：{mime or 'unknown'}", code="invalid_media")
    try:
        data = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise AdapterError(f"{kind}素材{index}的Base64数据无效", code="invalid_media") from exc
    maximum = MAX_IMAGE_BYTES if kind == "image" else MAX_AUDIO_BYTES
    if not data or len(data) > maximum:
        raise AdapterError(f"{kind}素材{index}大小无效", code="invalid_media")
    return mime, extension, data


def upload_data_uri(discovery: PrismDiscovery, value: object, *, kind: str, index: int) -> tuple[str, bytes, str]:
    mime, extension, data = parse_data_uri(value, kind=kind, index=index)
    filename = f"arcreel-{kind}-{index}-{uuid.uuid4().hex}{extension}"
    content_type, body = multipart_body({"kind": kind}, "file", filename, mime, data)
    status, _headers, response_data = prism_request(
        discovery,
        "POST",
        "/api/integration/v1/upload",
        body=body,
        content_type=content_type,
        timeout=90.0,
    )
    try:
        result = json.loads(response_data.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise AdapterError("PRISM 素材上传响应无效", status=502, code="prism_invalid_response") from exc
    if status >= 400 or not isinstance(result, dict) or not result.get("ok") or not result.get("stored"):
        message = result.get("error") if isinstance(result, dict) else None
        raise AdapterError(str(message or "PRISM 素材上传失败"), status=status, code="prism_upload_failed")
    return str(result["stored"]), data, mime


def image_dimensions(data: bytes, mime: str) -> tuple[int, int] | None:
    try:
        if mime == "image/png" and data[:8] == b"\x89PNG\r\n\x1a\n" and len(data) >= 24:
            return struct.unpack(">II", data[16:24])
        if mime == "image/jpeg" and data[:2] == b"\xff\xd8":
            offset = 2
            while offset + 9 < len(data):
                if data[offset] != 0xFF:
                    offset += 1
                    continue
                marker = data[offset + 1]
                offset += 2
                if marker in {0xD8, 0xD9}:
                    continue
                length = struct.unpack(">H", data[offset:offset + 2])[0]
                if marker in {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}:
                    height, width = struct.unpack(">HH", data[offset + 3:offset + 7])
                    return width, height
                offset += length
        if mime == "image/webp" and data[:4] == b"RIFF" and data[8:12] == b"WEBP" and len(data) >= 30:
            chunk = data[12:16]
            if chunk == b"VP8X":
                width = 1 + int.from_bytes(data[24:27], "little")
                height = 1 + int.from_bytes(data[27:30], "little")
                return width, height
    except (IndexError, struct.error):
        return None
    return None


def closest_ratio(width: int, height: int) -> str:
    if width <= 0 or height <= 0:
        return "16:9"
    actual = width / height
    targets = {"16:9": 16 / 9, "9:16": 9 / 16, "1:1": 1.0, "4:3": 4 / 3, "3:4": 3 / 4}
    return min(targets, key=lambda key: abs(targets[key] - actual))


def capabilities_dict(status: dict[str, Any]) -> dict[str, Any]:
    value = status.get("capabilities")
    return value if isinstance(value, dict) else {}


def nested_bool(value: dict[str, Any], *keys: str) -> bool:
    current: Any = value
    for key in keys:
        if not isinstance(current, dict):
            return False
        current = current.get(key)
    return bool(current)


def select_resolution(requested: str, config: dict[str, Any], status: dict[str, Any]) -> str:
    requested_upper = requested.upper()
    generation = config["generation"]
    if requested_upper == "2K":
        if not generation["allow_2k_to_1080p"]:
            raise AdapterError("本地 PRISM H3 未开放2K映射；请在 ArcReel 选择768P", code="resolution_not_supported")
        return "1080p"
    if requested_upper not in {"768P", "720P", "480P"}:
        raise AdapterError(f"不支持的分辨率：{requested}", code="resolution_not_supported")
    configured = generation["resolution_768p"]
    if configured != "auto":
        return configured
    runtime_profile = str(status.get("runtimeProfile") or "").lower()
    return "480p" if runtime_profile == "8gb_lite" else "720p"


def find_content(body: dict[str, Any]) -> tuple[str, list[dict[str, Any]]]:
    content = body.get("content")
    if not isinstance(content, list):
        raise AdapterError("content 必须是数组")
    prompt = ""
    media: list[dict[str, Any]] = []
    for item in content:
        if not isinstance(item, dict):
            continue
        if item.get("type") == "text" and not prompt:
            prompt = str(item.get("text") or "").strip()
        elif item.get("type") in {"image_url", "audio_url"}:
            media.append(item)
    if not prompt:
        raise AdapterError("提示词不能为空")
    if len(prompt) > 7000:
        raise AdapterError("提示词超过7000字符")
    return prompt, media


def normalize_ratio(value: object, first_image: tuple[bytes, str] | None) -> str:
    ratio = str(value or "16:9").lower()
    if ratio == "adaptive":
        if first_image:
            dimensions = image_dimensions(first_image[0], first_image[1])
            if dimensions:
                return closest_ratio(*dimensions)
        return "16:9"
    if ratio not in ALLOWED_RATIOS:
        raise AdapterError(f"不支持的画幅比例：{ratio}")
    return ratio


def append_reference_tags(prompt: str, image_count: int, audio_count: int) -> str:
    tags: list[str] = []
    tags.extend(
        f"<Picture {index}>"
        for index in range(1, image_count + 1)
        if not re.search(rf"<Picture\s+{index}>", prompt, flags=re.IGNORECASE)
    )
    tags.extend(
        f"<Audio {index}>"
        for index in range(1, audio_count + 1)
        if not re.search(rf"<Audio\s+{index}>", prompt, flags=re.IGNORECASE)
    )
    return prompt if not tags else f"{prompt}\n参考素材：{' '.join(tags)}"


class AdapterState:
    def __init__(self, config: dict[str, Any], base: Path) -> None:
        self.config = config
        self.base = base
        self.submitted: dict[str, float] = {}
        self.lock = threading.Lock()

    def discovery(self) -> PrismDiscovery:
        return read_discovery(self.config, self.base)

    def remember(self, prompt_id: str) -> None:
        with self.lock:
            self.submitted[prompt_id] = time.time()

    def submitted_at(self, prompt_id: str) -> float | None:
        with self.lock:
            return self.submitted.get(prompt_id)


def json_error(message: str, code: str) -> dict[str, Any]:
    return {"base_resp": {"status_code": 1, "status_msg": message}, "error": {"code": code, "message": message}}


class AdapterHandler(BaseHTTPRequestHandler):
    server_version = "PRISM-ArcReel/1.0"
    protocol_version = "HTTP/1.1"

    @property
    def state(self) -> AdapterState:
        return self.server.adapter_state  # type: ignore[attr-defined]

    def log_message(self, fmt: str, *args: object) -> None:
        logging.info("http %s %s", self.client_address[0], fmt % args)

    def authorized(self) -> bool:
        expected = f"Bearer {self.state.config['api_key']}"
        return secrets.compare_digest(self.headers.get("Authorization", ""), expected)

    def send_bytes(self, status: int, data: bytes, content_type: str, headers: dict[str, str] | None = None) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        for name, value in (headers or {}).items():
            if name.lower() not in {"content-length", "content-type", "connection", "transfer-encoding"}:
                self.send_header(name, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def send_json(self, status: int, value: object) -> None:
        self.send_bytes(status, json.dumps(value, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

    def require_authorization(self) -> bool:
        if self.authorized():
            return True
        self.send_json(401, json_error("API Key无效", "unauthorized"))
        return False

    def read_json(self) -> dict[str, Any]:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError as exc:
            raise AdapterError("Content-Length无效") from exc
        if length <= 0 or length > MAX_JSON_BYTES:
            raise AdapterError("请求体大小无效")
        raw = self.rfile.read(length)
        try:
            value = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise AdapterError("请求体不是有效JSON") from exc
        if not isinstance(value, dict):
            raise AdapterError("请求体根节点必须是对象")
        return value

    def do_GET(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlsplit(self.path)
        try:
            if parsed.path in {"/", "/health"}:
                discovery = self.state.discovery()
                status = prism_json(discovery, "GET", "/api/integration/v1/status", timeout=10.0)
                self.send_json(200, {
                    "ok": True,
                    "service": APP_NAME,
                    "model": MODEL_ID,
                    "prismVersion": discovery.prism_version,
                    "prismOnline": bool(status.get("online")),
                    "running": status.get("running", 0),
                    "pending": status.get("pending", 0),
                })
                return
            if not self.require_authorization():
                return
            if parsed.path == "/v1/models":
                self.state.discovery()
                self.send_json(200, {
                    "object": "list",
                    "data": [{"id": MODEL_ID, "object": "model", "created": 0, "owned_by": "prism-h3-local"}],
                })
                return
            prefix = "/v2/query/video_generation/"
            if parsed.path.startswith(prefix):
                prompt_id = parsed.path[len(prefix):].strip()
                self.handle_poll(prompt_id)
                return
            media_prefix = "/media/"
            if parsed.path.startswith(media_prefix):
                prompt_id = parsed.path[len(media_prefix):].strip()
                self.handle_media(prompt_id)
                return
            self.send_json(404, json_error("接口不存在", "not_found"))
        except AdapterError as exc:
            logging.warning("request failed code=%s message=%s", exc.code, exc)
            self.send_json(exc.status, json_error(str(exc), exc.code))
        except Exception as exc:  # pragma: no cover - last-resort containment
            logging.exception("unexpected GET failure")
            self.send_json(500, json_error(str(exc), "internal_error"))

    def do_POST(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlsplit(self.path)
        try:
            if not self.require_authorization():
                return
            if parsed.path != "/v2/video_generation":
                self.send_json(404, json_error("接口不存在", "not_found"))
                return
            self.handle_submit(self.read_json())
        except AdapterError as exc:
            logging.warning("submit failed code=%s message=%s", exc.code, exc)
            self.send_json(exc.status, json_error(str(exc), exc.code))
        except Exception as exc:  # pragma: no cover - last-resort containment
            logging.exception("unexpected POST failure")
            self.send_json(500, json_error(str(exc), "internal_error"))

    def handle_submit(self, body: dict[str, Any]) -> None:
        if str(body.get("model") or "") != MODEL_ID:
            raise AdapterError(f"模型仅支持 {MODEL_ID}", code="model_not_supported")
        raw_duration = body.get("duration")
        duration = int(raw_duration) if isinstance(raw_duration, str) and raw_duration.isdigit() else raw_duration
        if not isinstance(duration, int) or isinstance(duration, bool) or not 4 <= duration <= 15:
            raise AdapterError("duration 必须是4～15秒的整数")
        prompt, media = find_content(body)
        discovery = self.state.discovery()
        status = prism_json(discovery, "GET", "/api/integration/v1/status", timeout=15.0)
        if not status.get("online"):
            raise AdapterError("PRISM H3 后端未在线", status=503, code="prism_backend_offline")
        capabilities = capabilities_dict(status)
        if not capabilities.get("baseReady"):
            missing = capabilities.get("missing") if isinstance(capabilities.get("missing"), list) else []
            raise AdapterError(f"PRISM H3 基础能力未就绪：{'、'.join(map(str, missing))}", status=409, code="prism_not_ready")

        first_frame: str | None = None
        last_frame: str | None = None
        reference_images: list[str] = []
        reference_audios: list[str] = []
        first_image_data: tuple[bytes, str] | None = None
        image_index = 0
        audio_index = 0
        image_items = [item for item in media if item.get("type") == "image_url"]
        audio_items = [item for item in media if item.get("type") == "audio_url"]
        reference_image_items = [
            item for item in image_items if str(item.get("role") or "") not in {"first_frame", "last_frame"}
        ]
        if len(audio_items) > 3:
            raise AdapterError("参考音频最多3个", code="too_many_audio_files")
        if reference_image_items or audio_items:
            if len(image_items) > 9:
                raise AdapterError("全能参考模式最多接收9张图片", code="too_many_images")
        else:
            if sum(1 for item in image_items if item.get("role") == "first_frame") > 1:
                raise AdapterError("首帧只能有一张", code="too_many_first_frames")
            if sum(1 for item in image_items if item.get("role") == "last_frame") > 1:
                raise AdapterError("尾帧只能有一张", code="too_many_last_frames")
        for item in media:
            role = str(item.get("role") or "")
            if item.get("type") == "image_url":
                image_index += 1
                image_value = item.get("image_url")
                uri = image_value.get("url") if isinstance(image_value, dict) else None
                stored, raw, mime = upload_data_uri(discovery, uri, kind="image", index=image_index)
                if first_image_data is None:
                    first_image_data = (raw, mime)
                if role == "first_frame":
                    first_frame = stored
                elif role == "last_frame":
                    last_frame = stored
                else:
                    reference_images.append(stored)
            elif item.get("type") == "audio_url":
                audio_index += 1
                audio_value = item.get("audio_url")
                uri = audio_value.get("url") if isinstance(audio_value, dict) else None
                stored, _raw, _mime = upload_data_uri(discovery, uri, kind="audio", index=audio_index)
                reference_audios.append(stored)

        has_reference_material = bool(reference_images or reference_audios)
        if has_reference_material:
            if not capabilities.get("referenceReady"):
                raise AdapterError("当前 PRISM H3 未安装 Ref2VA 能力", status=409, code="reference_not_ready")
            if first_frame:
                reference_images.insert(0, first_frame)
                first_frame = None
            if last_frame:
                reference_images.append(last_frame)
                last_frame = None
            mode = "reference"
            prompt = append_reference_tags(prompt, len(reference_images), len(reference_audios))
        elif first_frame and last_frame:
            mode = "first-last"
        elif first_frame:
            mode = "first"
        elif last_frame:
            raise AdapterError("只有尾帧时无法生成，请同时提供首帧", code="last_frame_without_first")
        else:
            mode = "text"

        ratio = normalize_ratio(body.get("ratio"), first_image_data)
        resolution = select_resolution(str(body.get("resolution") or "768P"), self.state.config, status)
        generation = self.state.config["generation"]
        sage_available = bool(capabilities.get("sageAvailable"))
        spectrum_available = bool(capabilities.get("spectrumAvailable"))
        payload = {
            "mode": mode,
            "prompt": prompt,
            "resolution": resolution,
            "aspectRatio": ratio,
            "frameFit": generation["frame_fit"],
            "seconds": duration,
            "steps": generation["steps"],
            "confirmRisk": generation["confirm_high_risk"],
            "seed": secrets.randbelow(2**53 - 1),
            "sage": bool(generation["use_sage_when_available"] and sage_available),
            "spectrum": bool(generation["use_spectrum_when_available"] and spectrum_available),
            "accelerationModel": "none",
            "title": f"ArcReel-{time.strftime('%Y%m%d-%H%M%S')}",
            "cropDelivery": generation["crop_delivery"],
            "firstFrame": first_frame,
            "lastFrame": last_frame,
            "referenceImages": reference_images,
            "referenceVideos": [],
            "referenceAudios": reference_audios,
        }
        result = prism_json(
            discovery,
            "POST",
            "/api/integration/v1/generate",
            payload=payload,
            timeout=90.0,
        )
        prompt_id = str(result.get("promptId") or "").strip()
        if not prompt_id:
            raise AdapterError("PRISM 未返回任务编号", status=502, code="prism_invalid_response")
        self.state.remember(prompt_id)
        logging.info(
            "submitted task=%s mode=%s resolution=%s duration=%s refs=%s audio=%s",
            prompt_id,
            mode,
            resolution,
            duration,
            len(reference_images),
            len(reference_audios),
        )
        self.send_json(200, {"task_id": prompt_id, "base_resp": {"status_code": 0, "status_msg": "success"}})

    def history_item(self, discovery: PrismDiscovery, prompt_id: str) -> dict[str, Any] | None:
        history = prism_json(discovery, "GET", "/api/integration/v1/history", timeout=30.0)
        items = history.get("items")
        if not isinstance(items, list):
            return None
        return next((item for item in items if isinstance(item, dict) and item.get("promptId") == prompt_id), None)

    def public_base_url(self) -> str:
        configured = str(self.state.config.get("public_base_url") or "").strip().rstrip("/")
        if configured:
            parsed = urllib.parse.urlsplit(configured)
            if parsed.scheme != "http" or not parsed.netloc:
                raise AdapterError("public_base_url 配置无效", status=500, code="config_invalid")
            return configured
        host = self.headers.get("Host", f"127.0.0.1:{self.state.config['listen_port']}")
        try:
            parsed_host = urllib.parse.urlsplit(f"//{host}")
            allowed_host = parsed_host.hostname in {"127.0.0.1", "localhost", "host.docker.internal"}
        except ValueError:
            allowed_host = False
        if not allowed_host or any(character in host for character in "\r\n/\\"):
            host = f"127.0.0.1:{self.state.config['listen_port']}"
        return f"http://{host}"

    def handle_poll(self, prompt_id: str) -> None:
        if not prompt_id or len(prompt_id) > 100:
            raise AdapterError("任务编号无效")
        discovery = self.state.discovery()
        item = self.history_item(discovery, prompt_id)
        if item is not None:
            error = str(item.get("error") or "")
            completed = bool(item.get("completed"))
            raw_status = str(item.get("status") or "").lower()
            if error or raw_status in {"error", "failed"}:
                task = {"status": "failed", "error": error or "PRISM H3任务失败", "status_msg": error or "failed"}
            elif completed or raw_status in {"success", "succeeded"}:
                task = {
                    "status": "succeeded",
                    "content": {"url": f"{self.public_base_url()}/media/{urllib.parse.quote(prompt_id)}"},
                }
            else:
                task = {"status": "running"}
            self.send_json(200, {"task": task, "base_resp": {"status_code": 0, "status_msg": "success"}})
            return
        status = prism_json(discovery, "GET", "/api/integration/v1/status", timeout=15.0)
        if not status.get("online"):
            task = {"status": "failed", "error": "PRISM H3后端已离线", "status_msg": "PRISM H3后端已离线"}
        elif prompt_id == status.get("runningPromptId"):
            task = {"status": "running"}
        elif prompt_id in (status.get("pendingPromptIds") or []):
            task = {"status": "queued"}
        else:
            submitted = self.state.submitted_at(prompt_id)
            if submitted is not None and time.time() - submitted < 20:
                task = {"status": "queued"}
            else:
                task = {"status": "failed", "error": "PRISM H3中未找到该任务", "status_msg": "PRISM H3中未找到该任务"}
        self.send_json(200, {"task": task, "base_resp": {"status_code": 0, "status_msg": "success"}})

    def handle_media(self, prompt_id: str) -> None:
        discovery = self.state.discovery()
        item = self.history_item(discovery, prompt_id)
        if item is None or not item.get("completed"):
            raise AdapterError("任务产物尚未就绪", status=404, code="artifact_not_ready")
        filename = str(item.get("filename") or "")
        subfolder = str(item.get("subfolder") or "")
        media_type = str(item.get("type") or "output")
        root = str(item.get("outputDirectory") or "")
        if not filename:
            variants = item.get("outputVariants")
            if isinstance(variants, list):
                selected = next((entry for entry in variants if isinstance(entry, dict) and entry.get("filename")), None)
                if selected:
                    filename = str(selected.get("filename") or "")
                    subfolder = str(selected.get("subfolder") or "")
                    media_type = str(selected.get("type") or "output")
        if not filename:
            raise AdapterError("PRISM 历史中没有可下载的视频", status=404, code="artifact_missing")
        query = urllib.parse.urlencode({"filename": filename, "subfolder": subfolder, "type": media_type, "root": root})
        response = prism_open(
            discovery,
            "GET",
            f"/api/integration/v1/media?{query}",
            range_header=self.headers.get("Range"),
            timeout=120.0,
        )
        try:
            response_status = int(getattr(response, "status", 502))
            if response_status >= 400:
                data = response.read()
                try:
                    detail = json.loads(data.decode("utf-8")).get("error")
                except Exception:
                    detail = None
                raise AdapterError(
                    str(detail or f"视频读取失败（HTTP {response_status}）"),
                    status=response_status,
                    code="artifact_download_failed",
                )
            response_headers = {key.lower(): value for key, value in response.headers.items()}
            content_type = response_headers.get("content-type") or mimetypes.guess_type(filename)[0] or "video/mp4"
            self.send_response(response_status)
            self.send_header("Content-Type", content_type)
            self.send_header("Cache-Control", "no-store")
            for name in ("content-length", "content-range", "accept-ranges", "last-modified"):
                if response_headers.get(name):
                    self.send_header(name.title(), response_headers[name])
            if not response_headers.get("content-length"):
                self.send_header("Connection", "close")
                self.close_connection = True
            self.end_headers()
            shutil.copyfileobj(response, self.wfile, length=1024 * 1024)
        finally:
            response.close()


class AdapterServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, address: tuple[str, int], state: AdapterState) -> None:
        super().__init__(address, AdapterHandler)
        self.adapter_state = state


def check_connection(state: AdapterState) -> dict[str, Any]:
    discovery = state.discovery()
    status = prism_json(discovery, "GET", "/api/integration/v1/status", timeout=15.0)
    presets = prism_json(discovery, "GET", "/api/integration/v1/presets", timeout=15.0)
    return {
        "discovery": str(discovery.source),
        "prismVersion": discovery.prism_version,
        "online": bool(status.get("online")),
        "running": status.get("running", 0),
        "pending": status.get("pending", 0),
        "baseReady": capabilities_dict(status).get("baseReady", False),
        "referenceReady": capabilities_dict(status).get("referenceReady", False),
        "modes": presets.get("modes", []),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=APP_NAME)
    parser.add_argument("--config", help="配置文件路径")
    parser.add_argument("--init", action="store_true", help="创建配置文件后退出")
    parser.add_argument("--check", action="store_true", help="只检查 PRISM 连接，不启动服务")
    args = parser.parse_args(argv)
    base = app_directory()
    configure_logging(base)
    config_path = Path(args.config).resolve() if args.config else base / CONFIG_NAME
    created = not config_path.exists()
    try:
        config = validate_config(load_config(config_path, create=True))
        if created:
            logging.info("已创建配置文件：%s", config_path)
            logging.info("ArcReel API Key：%s", config["api_key"])
        if args.init:
            return 0
        state = AdapterState(config, config_path.parent)
        if args.check:
            print(json.dumps(check_connection(state), ensure_ascii=False, indent=2))
            return 0
        result = check_connection(state)
        if not result["online"]:
            raise AdapterError("PRISM H3 后端未在线", status=503, code="prism_backend_offline")
        server = AdapterServer((config["listen_host"], config["listen_port"]), state)
        display_host = "127.0.0.1" if config["listen_host"] == "0.0.0.0" else config["listen_host"]
        logging.info("%s 已启动", APP_NAME)
        logging.info("ArcReel Base URL：http://%s:%s", display_host, config["listen_port"])
        logging.info("模型：%s", MODEL_ID)
        logging.info("PRISM：%s，基础能力=%s，Ref2VA=%s", result["prismVersion"], result["baseReady"], result["referenceReady"])
        try:
            server.serve_forever(poll_interval=0.5)
        except KeyboardInterrupt:
            logging.info("收到退出请求")
        finally:
            server.server_close()
        return 0
    except AdapterError as exc:
        logging.error("%s", exc)
        return 2
    except OSError as exc:
        logging.error("服务启动失败：%s", exc)
        return 3


if __name__ == "__main__":
    raise SystemExit(main())
