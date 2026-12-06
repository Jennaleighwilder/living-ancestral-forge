"""Compile and verify the append-only Murder capsule carried by a Wren gift."""

from __future__ import annotations

import base64
import hashlib
import json
import re
from dataclasses import dataclass
from pathlib import Path
from types import MappingProxyType
from typing import Mapping, Sequence

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

from .canonical import canonical_json_bytes, strict_json_loads


_MANIFEST_PATH = "murder/capsule-manifest.json"
_VERIFY_SCRIPT_PATH = Path(__file__).with_name("murder_verify.mjs")
_SCHEMA = "murder.capsule/v1"
_DESCENDANT_SCHEMA = "murder.descendant/v1"
_DIGEST = re.compile(r"^[0-9a-f]{64}$")
_SHA_ID = re.compile(r"^sha256:[0-9a-f]{64}$")
_SAFE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
_RULES_SHA256 = "7160f11b70fddafee1e9b1d1841dae7ddbc436f4574cc10ec066bcc557e3b3f2"
_SIGNED_BASE_FIELDS = {
    "schema", "session_id", "run_id", "prior_chain_head", "chain_head",
    "kernel_sha256", "rules_sha256", "issued_at", "key_id", "receipt_id", "signature",
}
_ROOM_FIELDS = {
    "room", "attempt", "outcome", "strikes", "tumbler_labels", "input_sha256", "output_sha256",
    "verified_event_ids", "forge_replay_checksum", "forge_event_chain_head", "next_room",
    "scramble_commitment_sha256",
}
_CONDUCTOR_FIELDS = {
    "verdict", "room_receipt_ids", "tumbler_transcript_sha256", "forge_bundle_sha256",
    "mirror_dossier_sha256", "proof_layer_sha256", "gift_manifest_sha256",
    "forge_replay_checksum", "forge_event_chain_head",
}
_RENDER_FIELDS = {
    "authority_receipt_id", "event_id", "cue_id", "cue_state", "audio_asset_sha256",
    "video_asset_sha256", "asset_manifest_sha256", "presentation_only", "evidence_authority",
    "unlock_authority", "rendered_at",
}


class MurderCapsuleError(ValueError):
    """The Murder capsule is incomplete, forged, or not byte-bound."""


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise MurderCapsuleError(message)


def _sha(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def _json(raw: bytes, path: str) -> dict[str, object]:
    try:
        value = strict_json_loads(raw)
    except ValueError as exc:
        raise MurderCapsuleError(f"{path} is not valid canonical-profile JSON: {exc}") from exc
    _require(type(value) is dict, f"{path} must be an object")
    _require(canonical_json_bytes(value) == raw, f"{path} must be canonical JSON")
    return value


def _jsonl(raw: bytes, path: str) -> list[dict[str, object]]:
    if raw == b"":
        return []
    _require(raw.endswith(b"\n"), f"{path} must end with a newline")
    rows: list[dict[str, object]] = []
    for index, line in enumerate(raw.splitlines()):
        row = _json(line, f"{path}/{index}")
        rows.append(row)
    return rows


def _canonical_jsonl(rows: Sequence[Mapping[str, object]]) -> bytes:
    return b"".join(canonical_json_bytes(dict(row)) + b"\n" for row in rows)


def _public_key(value: Mapping[str, object]) -> Ed25519PublicKey:
    _require(set(value) == {"key_id", "algorithm", "spki_base64"}, "Murder verification key fields changed")
    _require(value.get("algorithm") == "Ed25519", "Murder verification key algorithm must be Ed25519")
    key_id = value.get("key_id")
    _require(type(key_id) is str and _SAFE_NAME.fullmatch(key_id) is not None, "Murder verification key ID is invalid")
    encoded = value.get("spki_base64")
    _require(type(encoded) is str and bool(encoded), "Murder verification key is absent")
    try:
        raw = base64.b64decode(encoded, validate=True)
        key = serialization.load_der_public_key(raw)
    except (ValueError, TypeError) as exc:
        raise MurderCapsuleError("Murder verification key is invalid") from exc
    _require(isinstance(key, Ed25519PublicKey), "Murder verification key is not Ed25519")
    return key


def _digest_field(value: object, path: str, *, sha_id: bool = False) -> None:
    pattern = _SHA_ID if sha_id else _DIGEST
    _require(type(value) is str and pattern.fullmatch(value) is not None, f"{path} is not a SHA-256 digest")


def _validate_signed_base(receipt: Mapping[str, object], *, fields: set[str], label: str) -> None:
    _require(set(receipt) == _SIGNED_BASE_FIELDS | fields, f"{label} receipt fields changed")
    _require(receipt.get("schema") == "murder.receipt/v1", f"{label} receipt schema changed")
    _digest_field(receipt.get("session_id"), f"{label} session ID", sha_id=True)
    _digest_field(receipt.get("run_id"), f"{label} run ID", sha_id=True)
    for name in ("prior_chain_head", "chain_head", "kernel_sha256", "rules_sha256"):
        _digest_field(receipt.get(name), f"{label} {name}")
    _require(type(receipt.get("issued_at")) is str and bool(receipt["issued_at"]), f"{label} issued timestamp is absent")


def _validate_room_contract(receipt: Mapping[str, object], label: str) -> None:
    _validate_signed_base(receipt, fields=_ROOM_FIELDS, label=label)
    room = receipt.get("room")
    _require(type(room) is int and 1 <= room <= 6, f"{label} room is invalid")
    _require(type(receipt.get("attempt")) is int and receipt["attempt"] >= 1, f"{label} attempt is invalid")
    _require(receipt.get("outcome") in {"ADMITTED", "SCAR", "LOCKJAW", "ABORTED"}, f"{label} outcome is invalid")
    _require(type(receipt.get("strikes")) is int and receipt["strikes"] >= 0, f"{label} strike count is invalid")
    tumblers = receipt.get("tumbler_labels")
    _require(type(tumblers) is list and all(type(item) is int and 1 <= item <= 33 for item in tumblers), f"{label} tumbler labels are invalid")
    _digest_field(receipt.get("input_sha256"), f"{label} input")
    _digest_field(receipt.get("output_sha256"), f"{label} output")
    events = receipt.get("verified_event_ids")
    _require(type(events) is list and bool(events), f"{label} verified events are absent")
    for index, event_id in enumerate(events):
        _digest_field(event_id, f"{label} verified event {index}", sha_id=True)
    for name in ("forge_replay_checksum", "forge_event_chain_head"):
        _digest_field(receipt.get(name), f"{label} {name}")
    next_room = receipt.get("next_room")
    _require(next_room is None or (type(next_room) is int and 1 <= next_room <= 7), f"{label} next room is invalid")
    scramble = receipt.get("scramble_commitment_sha256")
    if scramble is not None:
        _digest_field(scramble, f"{label} scramble commitment")


def _validate_conductor_contract(receipt: Mapping[str, object]) -> None:
    _validate_signed_base(receipt, fields=_CONDUCTOR_FIELDS, label="Conductor")
    _require(receipt.get("verdict") in {"SILENCE", "DISCORD", "HARMONY"}, "Conductor verdict is invalid")
    room_ids = receipt.get("room_receipt_ids")
    _require(type(room_ids) is list and len(room_ids) == 6, "Conductor must cite six room receipts")
    for index, receipt_id in enumerate(room_ids):
        _digest_field(receipt_id, f"Conductor room receipt {index}", sha_id=True)
    for name in (
        "tumbler_transcript_sha256", "forge_bundle_sha256", "mirror_dossier_sha256",
        "gift_manifest_sha256", "forge_replay_checksum", "forge_event_chain_head",
    ):
        _digest_field(receipt.get(name), f"Conductor {name}")
    proof = receipt.get("proof_layer_sha256")
    _require(type(proof) is list and len(proof) == 5, "Conductor must cite five proof layers")
    for index, digest in enumerate(proof):
        _digest_field(digest, f"Conductor proof layer {index}")


def _validate_render_contract(receipt: Mapping[str, object], label: str) -> None:
    _validate_signed_base(receipt, fields=_RENDER_FIELDS, label=label)
    _digest_field(receipt.get("authority_receipt_id"), f"{label} authority receipt", sha_id=True)
    _digest_field(receipt.get("event_id"), f"{label} event", sha_id=True)
    _require(type(receipt.get("cue_id")) is str and bool(receipt["cue_id"]), f"{label} cue ID is absent")
    _require(receipt.get("cue_state") in {"ADMITTED", "SCAR", "LOCKJAW", "RECOVERY", "SILENCE", "DISCORD", "HARMONY"}, f"{label} cue state is invalid")
    for name in ("audio_asset_sha256", "video_asset_sha256"):
        assets = receipt.get(name)
        _require(type(assets) is list, f"{label} {name} is invalid")
        for index, digest in enumerate(assets):
            _digest_field(digest, f"{label} {name} {index}")
    _digest_field(receipt.get("asset_manifest_sha256"), f"{label} asset manifest")
    _require(type(receipt.get("rendered_at")) is str and bool(receipt["rendered_at"]), f"{label} render timestamp is absent")


def _verify_receipt(
    receipt: Mapping[str, object],
    *,
    public_key: Ed25519PublicKey,
    key_id: str,
    label: str,
) -> None:
    _require(receipt.get("key_id") == key_id, f"{label} key ID does not match the capsule key")
    receipt_id = receipt.get("receipt_id")
    signature = receipt.get("signature")
    _require(type(receipt_id) is str and _SHA_ID.fullmatch(receipt_id) is not None, f"{label} receipt ID is invalid")
    _require(type(signature) is str and re.fullmatch(r"[0-9a-f]{128}", signature) is not None, f"{label} signature is invalid")
    signable = {key: value for key, value in receipt.items() if key != "signature"}
    identity = {key: value for key, value in signable.items() if key != "receipt_id"}
    _require(receipt_id == "sha256:" + _sha(canonical_json_bytes(identity)), f"{label} receipt ID does not match its body")
    try:
        public_key.verify(bytes.fromhex(signature), canonical_json_bytes(signable))
    except InvalidSignature as exc:
        raise MurderCapsuleError(f"{label} signature does not verify") from exc


def _role(path: str) -> str:
    if path == "murder/kernel.wasm":
        return "murder-kernel"
    if path == "murder/kernel-manifest.json":
        return "murder-kernel-manifest"
    if path == "murder/voice-rules-v2.json":
        return "murder-rules"
    if path == "murder/rules-provenance.json":
        return "murder-rules-provenance"
    if path == "murder/transcript.jsonl":
        return "murder-transcript"
    if re.fullmatch(r"murder/room-receipts/room-0[1-6]\.json", path) is not None:
        return "murder-room-receipt"
    if path == "murder/conductor-receipt.json":
        return "murder-conductor-receipt"
    if path == "murder/render-receipts.jsonl":
        return "murder-render-receipt"
    if path == "murder/verification-key.json":
        return "murder-verification-key"
    if path == "murder/verify.mjs":
        return "murder-verifier"
    if path.startswith("murder/descendants/receipts/") and path.endswith(".json"):
        return "murder-descendant-receipt"
    if path.startswith("murder/descendants/evidence/"):
        return "murder-descendant-evidence"
    raise MurderCapsuleError(f"unknown Murder capsule path: {path}")


def _inventory(files: Mapping[str, bytes]) -> list[dict[str, object]]:
    return [
        {
            "path": path,
            "sha256": _sha(files[path]),
            "byte_count": len(files[path]),
            "role": _role(path),
        }
        for path in sorted(files)
    ]


def _history_root(files: Mapping[str, bytes]) -> str:
    history = [
        {"path": path, "sha256": _sha(raw), "byte_count": len(raw)}
        for path, raw in sorted(files.items())
        if not path.startswith("murder/descendants/")
    ]
    return _sha(canonical_json_bytes(history))


def _manifest(
    *,
    files: Mapping[str, bytes],
    classification: str,
    generation: int,
    parent_capsule_sha256: str | None,
    original_bundle_sha256: str,
    kernel_sha256: str,
    rules_sha256: str,
    transcript_sha256: str,
    room_receipt_ids: Sequence[str],
    conductor_receipt_id: str,
    render_receipt_ids: Sequence[str],
) -> dict[str, object]:
    unsigned = {
        "schema": _SCHEMA,
        "classification": classification,
        "generation": generation,
        "parent_capsule_sha256": parent_capsule_sha256,
        "original_bundle_sha256": original_bundle_sha256,
        "kernel_sha256": kernel_sha256,
        "rules_sha256": rules_sha256,
        "transcript_sha256": transcript_sha256,
        "room_receipt_ids": list(room_receipt_ids),
        "conductor_receipt_id": conductor_receipt_id,
        "render_receipt_ids": list(render_receipt_ids),
        "history_root_sha256": _history_root(files),
        "files": _inventory(files),
    }
    return {**unsigned, "capsule_sha256": _sha(canonical_json_bytes(unsigned))}


@dataclass(frozen=True, slots=True)
class MurderCapsuleInput:
    original_bundle_bytes: bytes
    kernel_wasm: bytes
    kernel_manifest: Mapping[str, object]
    rules_bytes: bytes
    rules_provenance: Mapping[str, object]
    transcript: Sequence[Mapping[str, object]]
    room_receipts: Sequence[Mapping[str, object]]
    conductor_receipt: Mapping[str, object]
    render_receipts: Sequence[Mapping[str, object]]
    verification_key: Mapping[str, object]


@dataclass(frozen=True, slots=True)
class MurderCapsuleArtifact:
    files: Mapping[str, bytes]
    manifest: Mapping[str, object]
    capsule_sha256: str
    classification: str

    def __post_init__(self) -> None:
        object.__setattr__(self, "files", MappingProxyType(dict(self.files)))
        object.__setattr__(self, "manifest", MappingProxyType(dict(self.manifest)))


@dataclass(frozen=True, slots=True)
class MurderCapsuleVerification:
    verified: bool
    capsule_sha256: str | None
    classification: str | None
    errors: tuple[str, ...]


def _validate_semantics(
    *,
    original_bundle_bytes: bytes,
    kernel_wasm: bytes,
    kernel_manifest: Mapping[str, object],
    rules_bytes: bytes,
    rules_provenance: Mapping[str, object],
    transcript: Sequence[Mapping[str, object]],
    room_receipts: Sequence[Mapping[str, object]],
    conductor: Mapping[str, object],
    render_receipts: Sequence[Mapping[str, object]],
    verification_key: Mapping[str, object],
) -> str:
    _require(type(original_bundle_bytes) is bytes and bool(original_bundle_bytes), "original Forge bundle bytes are absent")
    _require(type(kernel_wasm) is bytes and bool(kernel_wasm), "Murder kernel bytes are absent")
    _require(type(rules_bytes) is bytes and bool(rules_bytes), "Murder rules bytes are absent")
    kernel_sha = _sha(kernel_wasm)
    rules_sha = _sha(rules_bytes)
    _require(kernel_manifest.get("schema") == "murder.kernel-build/v1", "kernel manifest schema changed")
    _require(kernel_manifest.get("wasm_sha256") == kernel_sha, "kernel manifest digest does not match kernel bytes")
    _require(kernel_manifest.get("rules_sha256") == rules_sha, "kernel manifest rules digest does not match rules bytes")
    _require(rules_sha == _RULES_SHA256, "rules bytes do not match the pinned 33 Voices catalog")
    _require(rules_provenance.get("source_sha256") == rules_sha, "rules provenance does not match rules bytes")

    labels = [row.get("label") for row in transcript]
    _require(labels == list(range(1, 34)), "transcript labels must be exactly 1 through 33 in order")
    for index, row in enumerate(transcript, start=1):
        _require(type(row.get("input_sha256")) is str and _DIGEST.fullmatch(row["input_sha256"]) is not None, f"transcript label {index} input digest is invalid")
        _require(type(row.get("output_sha256")) is str and _DIGEST.fullmatch(row["output_sha256"]) is not None, f"transcript label {index} output digest is invalid")
    _require(len({row["input_sha256"] for row in transcript}) == 1, "transcript input digest is not immutable")
    transcript_bytes = _canonical_jsonl(transcript)
    public_key = _public_key(verification_key)
    key_id = verification_key["key_id"]
    _require(type(key_id) is str, "Murder key ID is invalid")
    for index, receipt in enumerate(room_receipts):
        _validate_room_contract(receipt, f"Room {index + 1}")
        _verify_receipt(receipt, public_key=public_key, key_id=key_id, label=f"Room {index + 1}")
        _require(receipt.get("kernel_sha256") == kernel_sha, f"Room {index + 1} kernel digest does not match capsule")
        _require(receipt.get("rules_sha256") == rules_sha, f"Room {index + 1} rules digest does not match capsule")
    _validate_conductor_contract(conductor)
    _verify_receipt(conductor, public_key=public_key, key_id=key_id, label="Conductor")
    _require(conductor.get("kernel_sha256") == kernel_sha, "Conductor kernel digest does not match capsule")
    _require(conductor.get("rules_sha256") == rules_sha, "Conductor rules digest does not match capsule")
    _require(conductor.get("forge_bundle_sha256") == _sha(original_bundle_bytes), "Conductor original Forge bundle digest does not match")
    _require(conductor.get("tumbler_transcript_sha256") == _sha(transcript_bytes), "Conductor transcript digest does not match")
    verdict = conductor.get("verdict")
    _require(verdict in {"SILENCE", "DISCORD", "HARMONY"}, "Conductor verdict is outside the contract")
    _require(len(room_receipts) == 6 and [receipt.get("room") for receipt in room_receipts] == list(range(1, 7)), "capsule requires six ordered room receipts")
    if verdict == "HARMONY":
        _require(all(receipt.get("outcome") == "ADMITTED" for receipt in room_receipts), "HARMONY requires every room receipt to be ADMITTED")
        _require(
            conductor.get("room_receipt_ids") == [receipt.get("receipt_id") for receipt in room_receipts],
            "HARMONY Conductor room receipt IDs do not match",
        )
    _require(
        all(receipt.get("session_id") == conductor.get("session_id") and receipt.get("run_id") == conductor.get("run_id") for receipt in room_receipts),
        "room receipts and Conductor do not share one session and run",
    )
    expected_tumblers = {
        1: list(range(1, 6)),
        2: list(range(6, 11)),
        3: list(range(11, 16)),
        4: list(range(16, 21)),
        5: list(range(21, 26)),
        6: list(range(26, 33)),
    }
    for index, receipt in enumerate(room_receipts):
        room = receipt.get("room")
        _require(room in expected_tumblers and receipt.get("tumbler_labels") == expected_tumblers[room], f"Room {index + 1} tumbler range changed")
        if index:
            _require(receipt.get("prior_chain_head") == room_receipts[index - 1].get("chain_head"), f"Room {index + 1} receipt chain is disconnected")
    if room_receipts:
        transcript_input = transcript[0].get("input_sha256")
        _require(
            all(receipt.get("input_sha256") == transcript_input for receipt in room_receipts),
            "room receipts do not bind the immutable transcript input",
        )
    if room_receipts:
        _require(conductor.get("prior_chain_head") == room_receipts[-1].get("chain_head"), "Conductor receipt chain is disconnected")
    _require(len({receipt.get("receipt_id") for receipt in room_receipts}) == len(room_receipts), "room receipt identity repeats")
    authority_ids = {receipt.get("receipt_id") for receipt in room_receipts} | {conductor.get("receipt_id")}
    for index, receipt in enumerate(render_receipts):
        _validate_render_contract(receipt, f"Render {index + 1}")
        _verify_receipt(receipt, public_key=public_key, key_id=key_id, label=f"Render {index + 1}")
        _require(receipt.get("kernel_sha256") == kernel_sha, f"Render {index + 1} kernel digest does not match capsule")
        _require(receipt.get("rules_sha256") == rules_sha, f"Render {index + 1} rules digest does not match capsule")
        _require(receipt.get("authority_receipt_id") in authority_ids, f"Render {index + 1} cites unknown authority")
        _require(receipt.get("presentation_only") is True, f"Render {index + 1} is not presentation-only")
        _require(receipt.get("evidence_authority") is False, f"Render {index + 1} claims evidence authority")
        _require(receipt.get("unlock_authority") is False, f"Render {index + 1} claims unlock authority")
        if receipt.get("cue_state") == "HARMONY":
            _require(verdict == "HARMONY", "render receipt for HARMONY has no HARMONY authority")
    return "HARMONY" if verdict == "HARMONY" else "SEALED_NEGATIVE"


def compile_murder_capsule(value: MurderCapsuleInput) -> MurderCapsuleArtifact:
    """Close exact kernel, rules, transcript, and signed receipts into one capsule."""

    _require(type(value) is MurderCapsuleInput, "Murder capsule input is invalid")
    classification = _validate_semantics(
        original_bundle_bytes=value.original_bundle_bytes,
        kernel_wasm=value.kernel_wasm,
        kernel_manifest=value.kernel_manifest,
        rules_bytes=value.rules_bytes,
        rules_provenance=value.rules_provenance,
        transcript=value.transcript,
        room_receipts=value.room_receipts,
        conductor=value.conductor_receipt,
        render_receipts=value.render_receipts,
        verification_key=value.verification_key,
    )
    files: dict[str, bytes] = {
        "murder/kernel.wasm": value.kernel_wasm,
        "murder/kernel-manifest.json": canonical_json_bytes(dict(value.kernel_manifest)),
        "murder/voice-rules-v2.json": value.rules_bytes,
        "murder/rules-provenance.json": canonical_json_bytes(dict(value.rules_provenance)),
        "murder/transcript.jsonl": _canonical_jsonl(value.transcript),
        "murder/conductor-receipt.json": canonical_json_bytes(dict(value.conductor_receipt)),
        "murder/render-receipts.jsonl": _canonical_jsonl(value.render_receipts),
        "murder/verification-key.json": canonical_json_bytes(dict(value.verification_key)),
        "murder/verify.mjs": _VERIFY_SCRIPT_PATH.read_bytes(),
    }
    for index, receipt in enumerate(value.room_receipts, start=1):
        files[f"murder/room-receipts/room-{index:02d}.json"] = canonical_json_bytes(dict(receipt))
    manifest = _manifest(
        files=files,
        classification=classification,
        generation=0,
        parent_capsule_sha256=None,
        original_bundle_sha256=_sha(value.original_bundle_bytes),
        kernel_sha256=_sha(value.kernel_wasm),
        rules_sha256=_sha(value.rules_bytes),
        transcript_sha256=_sha(files["murder/transcript.jsonl"]),
        room_receipt_ids=[str(receipt["receipt_id"]) for receipt in value.room_receipts],
        conductor_receipt_id=str(value.conductor_receipt["receipt_id"]),
        render_receipt_ids=[str(receipt["receipt_id"]) for receipt in value.render_receipts],
    )
    files[_MANIFEST_PATH] = canonical_json_bytes(manifest)
    artifact = MurderCapsuleArtifact(files, manifest, str(manifest["capsule_sha256"]), classification)
    verification = verify_murder_capsule(artifact.files, original_bundle_bytes=value.original_bundle_bytes)
    _require(verification.verified, f"compiled Murder capsule did not verify: {verification.errors}")
    return artifact


def verify_murder_capsule(
    files: Mapping[str, bytes],
    *,
    original_bundle_bytes: bytes,
) -> MurderCapsuleVerification:
    """Verify exact inventory, signatures, state semantics, and bundle binding."""

    capsule_sha: str | None = None
    classification: str | None = None
    try:
        _require(isinstance(files, Mapping), "Murder capsule files are absent")
        normalized = dict(files)
        _require(_MANIFEST_PATH in normalized, "Murder capsule manifest is missing")
        _require(all(type(path) is str and type(raw) is bytes for path, raw in normalized.items()), "Murder capsule files must be exact bytes")
        manifest = _json(normalized[_MANIFEST_PATH], _MANIFEST_PATH)
        _require(manifest.get("schema") == _SCHEMA, "Murder capsule schema changed")
        capsule_sha = manifest.get("capsule_sha256") if type(manifest.get("capsule_sha256")) is str else None
        classification = manifest.get("classification") if type(manifest.get("classification")) is str else None
        inventory = manifest.get("files")
        _require(type(inventory) is list and bool(inventory), "Murder capsule inventory is absent")
        expected_paths = [_MANIFEST_PATH]
        for index, item in enumerate(inventory):
            _require(type(item) is dict, f"Murder capsule inventory row {index} is invalid")
            path = item.get("path")
            _require(type(path) is str and path in normalized and path != _MANIFEST_PATH, f"Murder capsule inventory path {index} is invalid")
            raw = normalized[path]
            _require(item.get("sha256") == _sha(raw), f"Murder capsule file digest mismatch: {path}")
            _require(item.get("byte_count") == len(raw), f"Murder capsule byte count mismatch: {path}")
            _require(item.get("role") == _role(path), f"Murder capsule role mismatch: {path}")
            expected_paths.append(path)
        _require(expected_paths[1:] == sorted(expected_paths[1:]), "Murder capsule inventory is not path-sorted")
        _require(set(normalized) == set(expected_paths), "Murder capsule exact inventory does not match manifest")
        _require(len(expected_paths) == len(set(expected_paths)), "Murder capsule inventory repeats a path")
        unsigned = {key: value for key, value in manifest.items() if key != "capsule_sha256"}
        _require(capsule_sha == _sha(canonical_json_bytes(unsigned)), "Murder capsule root digest does not match")
        _require(manifest.get("history_root_sha256") == _history_root({path: raw for path, raw in normalized.items() if path != _MANIFEST_PATH}), "Murder capsule history root does not match")
        _require(manifest.get("original_bundle_sha256") == _sha(original_bundle_bytes), "original Forge bundle digest does not match Murder capsule")

        kernel_manifest = _json(normalized["murder/kernel-manifest.json"], "murder/kernel-manifest.json")
        provenance = _json(normalized["murder/rules-provenance.json"], "murder/rules-provenance.json")
        verification_key = _json(normalized["murder/verification-key.json"], "murder/verification-key.json")
        transcript = _jsonl(normalized["murder/transcript.jsonl"], "murder/transcript.jsonl")
        room_paths = sorted(path for path in normalized if path.startswith("murder/room-receipts/") and path.endswith(".json"))
        room_receipts = [_json(normalized[path], path) for path in room_paths]
        conductor = _json(normalized["murder/conductor-receipt.json"], "murder/conductor-receipt.json")
        render_receipts = _jsonl(normalized["murder/render-receipts.jsonl"], "murder/render-receipts.jsonl")
        observed_classification = _validate_semantics(
            original_bundle_bytes=original_bundle_bytes,
            kernel_wasm=normalized["murder/kernel.wasm"],
            kernel_manifest=kernel_manifest,
            rules_bytes=normalized["murder/voice-rules-v2.json"],
            rules_provenance=provenance,
            transcript=transcript,
            room_receipts=room_receipts,
            conductor=conductor,
            render_receipts=render_receipts,
            verification_key=verification_key,
        )
        _require(classification == observed_classification, "Murder capsule classification does not match Conductor verdict")
        _require(manifest.get("kernel_sha256") == _sha(normalized["murder/kernel.wasm"]), "Murder capsule kernel digest changed")
        _require(manifest.get("rules_sha256") == _sha(normalized["murder/voice-rules-v2.json"]), "Murder capsule rules digest changed")
        _require(manifest.get("transcript_sha256") == _sha(normalized["murder/transcript.jsonl"]), "Murder capsule transcript digest changed")
        _require(manifest.get("room_receipt_ids") == [receipt.get("receipt_id") for receipt in room_receipts], "Murder capsule room receipt list changed")
        _require(manifest.get("conductor_receipt_id") == conductor.get("receipt_id"), "Murder capsule Conductor receipt changed")
        _require(manifest.get("render_receipt_ids") == [receipt.get("receipt_id") for receipt in render_receipts], "Murder capsule render receipt list changed")
        generation = manifest.get("generation")
        parent = manifest.get("parent_capsule_sha256")
        _require(type(generation) is int and generation >= 0, "Murder capsule generation is invalid")
        if generation == 0:
            _require(parent is None, "generation-zero Murder capsule cannot have a parent")
        else:
            _require(type(parent) is str and _DIGEST.fullmatch(parent) is not None, "descendant Murder capsule parent digest is invalid")
            descendants = sorted(path for path in normalized if path.startswith("murder/descendants/receipts/") and path.endswith(".json"))
            _require(len(descendants) == generation, "Murder descendant generation does not match appended receipts")
            previous: str | None = None
            for index, path in enumerate(descendants, start=1):
                receipt = _json(normalized[path], path)
                _require(receipt.get("schema") == _DESCENDANT_SCHEMA, f"Murder descendant {index} schema changed")
                _require(receipt.get("sequence") == index, f"Murder descendant {index} is out of order")
                if index == generation:
                    _require(receipt.get("parent_capsule_sha256") == parent, "latest Murder descendant does not bind its parent capsule")
                _require(receipt.get("previous_descendant_sha256") == previous, f"Murder descendant {index} chain changed")
                evidence_path = receipt.get("evidence_path")
                _require(type(evidence_path) is str and evidence_path in normalized, f"Murder descendant {index} evidence is missing")
                _require(receipt.get("evidence_sha256") == _sha(normalized[evidence_path]), f"Murder descendant {index} evidence digest changed")
                previous = _sha(normalized[path])
        return MurderCapsuleVerification(True, capsule_sha, classification, ())
    except (MurderCapsuleError, KeyError, TypeError, ValueError, OSError) as exc:
        return MurderCapsuleVerification(False, capsule_sha, classification, (str(exc),))


def append_murder_descendant(
    capsule: MurderCapsuleArtifact,
    *,
    evidence_name: str,
    evidence_bytes: bytes,
    recorded_at: str,
) -> MurderCapsuleArtifact:
    """Append future evidence while retaining every historical capsule byte."""

    _require(type(capsule) is MurderCapsuleArtifact, "parent Murder capsule is invalid")
    _require(_SAFE_NAME.fullmatch(evidence_name) is not None, "descendant evidence name is unsafe")
    _require(type(evidence_bytes) is bytes and bool(evidence_bytes), "descendant evidence bytes are absent")
    _require(type(recorded_at) is str and bool(recorded_at), "descendant timestamp is absent")
    files = {path: raw for path, raw in capsule.files.items() if path != _MANIFEST_PATH}
    generation = int(capsule.manifest["generation"]) + 1
    evidence_path = f"murder/descendants/evidence/{generation:04d}-{evidence_name}"
    receipt_path = f"murder/descendants/receipts/{generation:04d}.json"
    prior_receipts = sorted(path for path in files if path.startswith("murder/descendants/receipts/") and path.endswith(".json"))
    previous = _sha(files[prior_receipts[-1]]) if prior_receipts else None
    receipt = {
        "schema": _DESCENDANT_SCHEMA,
        "sequence": generation,
        "parent_capsule_sha256": capsule.capsule_sha256,
        "previous_descendant_sha256": previous,
        "evidence_path": evidence_path,
        "evidence_sha256": _sha(evidence_bytes),
        "recorded_at": recorded_at,
    }
    files[evidence_path] = evidence_bytes
    files[receipt_path] = canonical_json_bytes(receipt)
    manifest = _manifest(
        files=files,
        classification=str(capsule.manifest["classification"]),
        generation=generation,
        parent_capsule_sha256=capsule.capsule_sha256,
        original_bundle_sha256=str(capsule.manifest["original_bundle_sha256"]),
        kernel_sha256=str(capsule.manifest["kernel_sha256"]),
        rules_sha256=str(capsule.manifest["rules_sha256"]),
        transcript_sha256=str(capsule.manifest["transcript_sha256"]),
        room_receipt_ids=list(capsule.manifest["room_receipt_ids"]),
        conductor_receipt_id=str(capsule.manifest["conductor_receipt_id"]),
        render_receipt_ids=list(capsule.manifest["render_receipt_ids"]),
    )
    files[_MANIFEST_PATH] = canonical_json_bytes(manifest)
    return MurderCapsuleArtifact(files, manifest, str(manifest["capsule_sha256"]), str(manifest["classification"]))


__all__ = [
    "MurderCapsuleArtifact",
    "MurderCapsuleError",
    "MurderCapsuleInput",
    "MurderCapsuleVerification",
    "append_murder_descendant",
    "compile_murder_capsule",
    "verify_murder_capsule",
]
