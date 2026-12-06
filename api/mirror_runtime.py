from __future__ import annotations

import hashlib
import json
import sys
from http.server import BaseHTTPRequestHandler
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from ancestral_forge.run_contracts import FeedRequestV1  # noqa: E402
from ancestral_forge.web_runtime import build_web_run  # noqa: E402
from chimera_foundry.mirror_gift import MirrorGiftError, compile_mirror_wren_gift  # noqa: E402


MAX_REQUEST_BYTES = 1_500_000
MAX_RESPONSE_PART_BYTES = 4_000_000
_FIELDS = {
    "seed",
    "narrative_focus",
    "run_id",
    "observations",
    "reflection_batch",
    "human_subject_token",
    "consent",
}


def _unique_object(pairs: list[tuple[str, object]]) -> dict[str, object]:
    value: dict[str, object] = {}
    for key, item in pairs:
        if key in value:
            raise ValueError(f"duplicate JSON field: {key}")
        value[key] = item
    return value


class handler(BaseHTTPRequestHandler):
    def _send(self, status: int, body: bytes, content_type: str, **headers: str) -> None:
        self.send_response(status)
        self.send_header("content-type", content_type)
        self.send_header("content-length", str(len(body)))
        self.send_header("cache-control", "no-store")
        for name, value in headers.items():
            self.send_header(name.replace("_", "-"), value)
        self.end_headers()
        self.wfile.write(body)

    def _json(self, status: int, value: object) -> None:
        self._send(
            status,
            json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode(),
            "application/json; charset=utf-8",
        )

    def _body(self) -> dict[str, object]:
        if self.headers.get("content-type", "").split(";", 1)[0] != "application/json":
            raise ValueError("Mirror gift request must be JSON")
        length = int(self.headers.get("content-length", "0"))
        if not 0 < length <= MAX_REQUEST_BYTES:
            raise ValueError("Mirror gift request body is outside the size limit")
        value = json.loads(self.rfile.read(length), object_pairs_hook=_unique_object)
        if type(value) is not dict or set(value) != _FIELDS:
            raise ValueError("Mirror gift request fields do not match the handoff contract")
        return value

    def do_POST(self) -> None:
        try:
            raw_part = self.headers.get("x-wren-gift-part", "0")
            if not raw_part.isascii() or not raw_part.isdecimal() or len(raw_part) > 6:
                raise ValueError("Mirror gift part index must be a bounded nonnegative integer")
            part_index = int(raw_part)
            value = self._body()
            request = FeedRequestV1(value["seed"], value["narrative_focus"])
            built = build_web_run(request)
            if value["run_id"] != built.response["run_id"]:
                self._json(409, {"error": "Mirror gift request does not match the recomputed run"})
                return
            artifact = compile_mirror_wren_gift(
                run=built,
                observations=value["observations"],
                reflection_batch=value["reflection_batch"],
                human_subject_token=value["human_subject_token"],
                consent=value["consent"],
            )
            part_count = max(1, (len(artifact.archive_bytes) + MAX_RESPONSE_PART_BYTES - 1) // MAX_RESPONSE_PART_BYTES)
            if part_index >= part_count:
                self._json(416, {"error": "Mirror gift part is outside the compiled artifact"})
                return
            start = part_index * MAX_RESPONSE_PART_BYTES
            part = artifact.archive_bytes[start : start + MAX_RESPONSE_PART_BYTES]
            self._send(
                200,
                part,
                "application/vnd.wrentech.wren-gift-part",
                content_disposition=f'attachment; filename="{artifact.filename}"',
                x_wren_gift_sha256=artifact.archive_sha256,
                x_wren_gift_root=artifact.gift_root_digest,
                x_mirror_dossier_sha256=artifact.dossier_digest,
                x_forge_bundle_sha256="sha256:" + built.archive_sha256,
                x_wren_gift_part_index=str(part_index),
                x_wren_gift_part_count=str(part_count),
                x_wren_gift_total_bytes=str(len(artifact.archive_bytes)),
                x_wren_gift_part_sha256="sha256:" + hashlib.sha256(part).hexdigest(),
            )
        except (json.JSONDecodeError, MirrorGiftError, TypeError, ValueError) as error:
            self._json(400, {"error": str(error)})
        except Exception as error:
            print(json.dumps({"event": "mirror_gift_runtime_failed", "errorType": type(error).__name__}), file=sys.stderr)
            self._json(500, {"error": "Mirror gift runtime failed before producing a verified artifact"})
