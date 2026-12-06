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
from chimera_foundry.murder_capsule import (  # noqa: E402
    MurderCapsuleError,
    MurderCapsuleInput,
    compile_murder_capsule,
)


MAX_REQUEST_BYTES = 1_500_000
MAX_RESPONSE_PART_BYTES = 4_000_000
_FIELDS = {"mirror_preseal", "murder"}
_PRESEAL_FIELDS = {
    "seed",
    "narrative_focus",
    "run_id",
    "observations",
    "reflection_batch",
    "human_subject_token",
    "consent",
}
_MURDER_FIELDS = {
    "transcript",
    "room_receipts",
    "conductor_receipt",
    "render_receipts",
    "verification_key",
}


def _unique_object(pairs: list[tuple[str, object]]) -> dict[str, object]:
    value: dict[str, object] = {}
    for key, item in pairs:
        if key in value:
            raise ValueError(f"duplicate JSON field: {key}")
        value[key] = item
    return value


def _object(value: object, fields: set[str], message: str) -> dict[str, object]:
    if type(value) is not dict or set(value) != fields:
        raise ValueError(message)
    return value


def _json_file(path: Path) -> dict[str, object]:
    value = json.loads(path.read_bytes(), object_pairs_hook=_unique_object)
    if type(value) is not dict:
        raise ValueError(f"pinned runtime asset is not an object: {path.name}")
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

    def _final_body(self) -> tuple[dict[str, object], dict[str, object]]:
        if self.headers.get("content-type", "").split(";", 1)[0] != "application/json":
            raise ValueError("Final gift request must be JSON")
        length = int(self.headers.get("content-length", "0"))
        if not 0 < length <= MAX_REQUEST_BYTES:
            raise ValueError("Final gift request body is outside the size limit")
        value = json.loads(self.rfile.read(length), object_pairs_hook=_unique_object)
        top = _object(value, _FIELDS, "Final gift request fields do not match the handoff contract")
        preseal = _object(
            top["mirror_preseal"],
            _PRESEAL_FIELDS,
            "Final gift preseal fields do not match the handoff contract",
        )
        murder = _object(
            top["murder"],
            _MURDER_FIELDS,
            "Final gift Murder fields do not match the handoff contract",
        )
        if type(preseal["observations"]) is not list or type(preseal["reflection_batch"]) is not dict:
            raise ValueError("Final gift preseal evidence types do not match the handoff contract")
        if type(preseal["consent"]) is not dict or type(preseal["human_subject_token"]) is not str:
            raise ValueError("Final gift preseal identity types do not match the handoff contract")
        if type(murder["transcript"]) is not list or type(murder["room_receipts"]) is not list:
            raise ValueError("Final gift Murder transcript types do not match the handoff contract")
        if type(murder["conductor_receipt"]) is not dict or type(murder["render_receipts"]) is not list:
            raise ValueError("Final gift Murder receipt types do not match the handoff contract")
        if type(murder["verification_key"]) is not dict:
            raise ValueError("Final gift Murder verification key does not match the handoff contract")
        return preseal, murder

    def do_POST(self) -> None:
        try:
            raw_part = self.headers.get("x-wren-gift-part", "0")
            if not raw_part.isascii() or not raw_part.isdecimal() or len(raw_part) > 6:
                raise ValueError("Final gift part index must be a bounded nonnegative integer")
            part_index = int(raw_part)
            preseal, murder = self._final_body()
            built = build_web_run(FeedRequestV1(preseal["seed"], preseal["narrative_focus"]))
            if preseal["run_id"] != built.response["run_id"]:
                self._json(409, {"error": "Final gift request does not match the recomputed run"})
                return

            parent = compile_mirror_wren_gift(
                run=built,
                observations=preseal["observations"],
                reflection_batch=preseal["reflection_batch"],
                human_subject_token=preseal["human_subject_token"],
                consent=preseal["consent"],
            )
            capsule = compile_murder_capsule(MurderCapsuleInput(
                original_bundle_bytes=built.archive_bytes,
                kernel_wasm=(ROOT / "kernel" / "dist" / "murder_kernel.wasm").read_bytes(),
                kernel_manifest=_json_file(ROOT / "kernel" / "dist" / "build-manifest.json"),
                rules_bytes=(ROOT / "kernel" / "rules" / "voice-rules-v2.json").read_bytes(),
                rules_provenance=_json_file(ROOT / "kernel" / "rules" / "provenance.json"),
                transcript=murder["transcript"],
                room_receipts=murder["room_receipts"],
                conductor_receipt=murder["conductor_receipt"],
                render_receipts=murder["render_receipts"],
                verification_key=murder["verification_key"],
            ))
            artifact = compile_mirror_wren_gift(
                run=built,
                observations=preseal["observations"],
                reflection_batch=preseal["reflection_batch"],
                human_subject_token=preseal["human_subject_token"],
                consent=preseal["consent"],
                murder_capsule=capsule,
                parent_gift=parent,
            )
            part_count = max(1, (len(artifact.archive_bytes) + MAX_RESPONSE_PART_BYTES - 1) // MAX_RESPONSE_PART_BYTES)
            if part_index >= part_count:
                self._json(416, {"error": "Final gift part is outside the compiled artifact"})
                return
            start = part_index * MAX_RESPONSE_PART_BYTES
            part = artifact.archive_bytes[start : start + MAX_RESPONSE_PART_BYTES]
            filename = f"full-murder-{built.response['run_id'][7:19]}.wren-gift"
            self._send(
                200,
                part,
                "application/vnd.wrentech.wren-gift-part",
                content_disposition=f'attachment; filename="{filename}"',
                x_wren_gift_sha256=artifact.archive_sha256,
                x_wren_gift_root=artifact.gift_root_digest,
                x_mirror_dossier_sha256=artifact.dossier_digest,
                x_forge_bundle_sha256="sha256:" + built.archive_sha256,
                x_parent_wren_gift_sha256=parent.archive_sha256,
                x_parent_wren_gift_root=parent.gift_root_digest,
                x_murder_capsule_sha256="sha256:" + capsule.capsule_sha256,
                x_wren_gift_generation="1",
                x_wren_gift_part_index=str(part_index),
                x_wren_gift_part_count=str(part_count),
                x_wren_gift_total_bytes=str(len(artifact.archive_bytes)),
                x_wren_gift_part_sha256="sha256:" + hashlib.sha256(part).hexdigest(),
            )
        except (json.JSONDecodeError, MirrorGiftError, MurderCapsuleError, TypeError, ValueError) as error:
            self._json(400, {"error": str(error)})
        except Exception as error:
            print(json.dumps({"event": "mirror_final_runtime_failed", "errorType": type(error).__name__}), file=sys.stderr)
            self._json(500, {"error": "Final gift runtime failed before producing a verified artifact"})
