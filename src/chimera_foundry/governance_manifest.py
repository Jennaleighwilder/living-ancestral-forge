"""Deterministic governance admission over repair and native-build evidence."""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
from pathlib import Path
from typing import Any

from .native_build import VerificationResult, verify_native_build


SCHEMA = "chimera_foundry.governance_hardening/v1"
FOREMAN_SCHEMA = "evidence_bound_chimera.software_foreman_lifecycle_repair/v1"
NATIVE_SCHEMA = "chimera_foundry.native_build/v1"
NATIVE_BUNDLE_SCHEMA = "chimera_foundry.native_build_bundle/v1"
KNOWN_STATUSES = frozenset({"VERIFIED", "PARTIAL", "BLOCKED"})


class GovernanceManifestError(RuntimeError):
    """Raised when evidence cannot be assembled into a bounded manifest."""


@dataclass(frozen=True)
class GovernanceHardeningManifest:
    repository_root: Path
    payload: dict[str, Any]

    @property
    def admission_status(self) -> str:
        return str(self.payload["admission_status"])

    def write(self, path: Path) -> Path:
        destination = Path(path).expanduser().resolve(strict=False)
        root = self.repository_root.resolve(strict=True)
        if not destination.is_relative_to(root):
            raise GovernanceManifestError("manifest output must remain inside repository_root")
        destination.parent.mkdir(parents=True, exist_ok=True)
        temporary = destination.with_name(destination.name + ".tmp")
        temporary.write_text(
            json.dumps(self.payload, sort_keys=True, separators=(",", ":")) + "\n",
            encoding="utf-8",
        )
        temporary.replace(destination)
        return destination


def _sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def _sha256_file(path: Path) -> str:
    return _sha256_bytes(path.read_bytes())


def _load_object(path: Path, label: str) -> dict[str, Any]:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise GovernanceManifestError(f"{label} is not readable JSON: {path}") from exc
    if not isinstance(value, dict):
        raise GovernanceManifestError(f"{label} must be a JSON object: {path}")
    return value


def _repo_path(root: Path, path: Path) -> str:
    resolved_root = root.resolve(strict=True)
    resolved = path.expanduser().resolve(strict=True)
    try:
        return resolved.relative_to(resolved_root).as_posix()
    except ValueError as exc:
        raise GovernanceManifestError(f"dependency escapes repository_root: {path}") from exc


def _dependency(root: Path, role: str, path: Path) -> dict[str, str]:
    return {
        "role": role,
        "path": _repo_path(root, path),
        "sha256": _sha256_file(path),
    }


def _safe_dependency_path(root: Path, value: object) -> Path | None:
    if not isinstance(value, str) or not value:
        return None
    relative = Path(value)
    if relative.is_absolute() or ".." in relative.parts:
        return None
    candidate = (root / relative).resolve(strict=False)
    if not candidate.is_relative_to(root.resolve(strict=True)):
        return None
    return candidate


def _mechanism_gate(receipt: dict[str, Any]) -> tuple[bool, dict[str, int]]:
    records = receipt.get("verification")
    if not isinstance(records, list):
        return False, {"collected": 0, "passed": 0, "failed": 0, "exit": 1}
    candidates = [
        item
        for item in records
        if isinstance(item, dict)
        and isinstance(item.get("collected"), int)
        and item.get("collected", 0) >= 240
    ]
    if not candidates:
        return False, {"collected": 0, "passed": 0, "failed": 0, "exit": 1}
    record = max(candidates, key=lambda item: int(item["collected"]))
    summary = {
        "collected": int(record.get("collected", 0)),
        "passed": int(record.get("passed", 0)),
        "failed": int(record.get("failed", 0)),
        "exit": int(record.get("exit", 1)),
    }
    closed = (
        summary["collected"] >= 240
        and summary["passed"] == summary["collected"]
        and summary["failed"] == 0
        and summary["exit"] == 0
    )
    return closed, summary


def _native_bundle_gate(
    bundle: dict[str, Any],
    receipt: dict[str, Any],
    receipt_path: Path,
) -> bool:
    if bundle.get("schema") != NATIVE_BUNDLE_SCHEMA:
        return False
    receipt_record = bundle.get("receipt")
    if not isinstance(receipt_record, dict):
        return False
    if receipt_record.get("path") != receipt_path.name:
        return False
    if receipt_record.get("sha256") != _sha256_file(receipt_path):
        return False
    native_test = bundle.get("required_native_test")
    replay = bundle.get("receipt_replay")
    if not isinstance(native_test, dict) or not isinstance(replay, dict):
        return False
    environment = native_test.get("environment")
    return (
        receipt.get("schema") == NATIVE_SCHEMA
        and receipt.get("verified") is True
        and isinstance(environment, dict)
        and environment.get("CAULDRON_REQUIRE_NATIVE") == "1"
        and isinstance(native_test.get("passed"), int)
        and native_test["passed"] >= 128
        and native_test.get("failed") == 0
        and native_test.get("exit") == 0
        and replay.get("verified") is True
        and replay.get("errors") == []
        and verify_native_build(receipt_path).verified
    )


def assemble_governance_manifest(
    foreman_receipt: Path,
    native_receipt: Path,
    *,
    repository_root: Path | None = None,
) -> GovernanceHardeningManifest:
    root = Path(repository_root or Path.cwd()).expanduser().resolve(strict=True)
    foreman_path = Path(foreman_receipt).expanduser().resolve(strict=True)
    native_path = Path(native_receipt).expanduser().resolve(strict=True)
    foreman = _load_object(foreman_path, "foreman receipt")
    native = _load_object(native_path, "native receipt")
    bundle_path = native_path.parent / "bundle.json"
    bundle = _load_object(bundle_path, "native build bundle")

    repair = foreman.get("repair")
    if not isinstance(repair, dict):
        raise GovernanceManifestError("foreman receipt repair record is missing")
    patch_value = repair.get("patch_path")
    patch_path = _safe_dependency_path(root, patch_value)
    if patch_path is None or not patch_path.is_file():
        raise GovernanceManifestError("foreman patch dependency is missing or unsafe")

    dependencies = [
        _dependency(root, "foreman_receipt", foreman_path),
        _dependency(root, "foreman_patch", patch_path),
        _dependency(root, "native_receipt", native_path),
        _dependency(root, "native_bundle", bundle_path),
    ]
    artifact_records = bundle.get("artifacts")
    if not isinstance(artifact_records, list):
        raise GovernanceManifestError("native bundle artifacts are missing")
    for item in artifact_records:
        if not isinstance(item, dict) or not isinstance(item.get("role"), str):
            raise GovernanceManifestError("native bundle artifact record is invalid")
        artifact = _safe_dependency_path(native_path.parent, item.get("path"))
        if artifact is None or not artifact.is_file():
            raise GovernanceManifestError(f"native artifact is missing or unsafe: {item.get('role')}")
        dependencies.append(_dependency(root, item["role"], artifact))
    roles = [item["role"] for item in dependencies]
    if len(set(roles)) != len(roles):
        raise GovernanceManifestError("dependency roles must be unique")

    mechanism_closed, mechanism_summary = _mechanism_gate(foreman)
    patch_closed = repair.get("patch_sha256") == _sha256_file(patch_path)
    foreman_closed = (
        foreman.get("schema") == FOREMAN_SCHEMA
        and foreman.get("status") == "VERIFIED"
        and patch_closed
        and mechanism_closed
    )
    native_closed = _native_bundle_gate(bundle, native, native_path)
    native_platform = native.get("platform")
    if not isinstance(native_platform, dict):
        native_platform = {}
        native_closed = False
    admission_status = "VERIFIED" if foreman_closed and native_closed else "PARTIAL"
    payload: dict[str, Any] = {
        "schema": SCHEMA,
        "admission_status": admission_status,
        "dependencies": sorted(dependencies, key=lambda item: item["role"]),
        "native_platform": {
            "system": native_platform.get("system"),
            "machine": native_platform.get("machine"),
        },
        "gates": {
            "foreman": {
                "receipt_status": foreman.get("status"),
                "patch_closed": patch_closed,
                "mechanism_gate": mechanism_summary,
                "closed": foreman_closed,
            },
            "native": {
                "receipt_verified": native.get("verified") is True,
                "required_native_passed": (
                    bundle.get("required_native_test", {}).get("passed")
                    if isinstance(bundle.get("required_native_test"), dict)
                    else None
                ),
                "closed": native_closed,
            },
        },
    }
    return GovernanceHardeningManifest(root, payload)


def _read_dependency(
    dependency_paths: dict[str, Path],
    role: str,
    errors: list[str],
) -> dict[str, Any] | None:
    path = dependency_paths.get(role)
    if path is None or not path.is_file():
        return None
    try:
        return _load_object(path, role)
    except GovernanceManifestError:
        errors.append(f"dependency_invalid_json:{role}")
        return None


def verify_governance_manifest(
    manifest_path: Path,
    *,
    repository_root: Path | None = None,
) -> VerificationResult:
    manifest = Path(manifest_path).expanduser().resolve(strict=True)
    root = Path(repository_root or manifest.parent).expanduser().resolve(strict=True)
    try:
        payload = _load_object(manifest, "governance manifest")
    except GovernanceManifestError:
        return VerificationResult(False, ("manifest_invalid_json",))
    errors: list[str] = []
    if payload.get("schema") != SCHEMA:
        errors.append("schema_mismatch")

    dependencies = payload.get("dependencies")
    dependency_paths: dict[str, Path] = {}
    dependency_records: dict[str, dict[str, Any]] = {}
    if not isinstance(dependencies, list):
        errors.append("dependencies_missing")
        dependencies = []
    for item in dependencies:
        if not isinstance(item, dict) or not isinstance(item.get("role"), str):
            errors.append("dependency_record_invalid")
            continue
        role = item["role"]
        if role in dependency_paths:
            errors.append(f"dependency_role_duplicate:{role}")
            continue
        path = _safe_dependency_path(root, item.get("path"))
        if path is None:
            errors.append(f"dependency_path_unsafe:{role}")
            continue
        dependency_paths[role] = path
        dependency_records[role] = item
        if not path.is_file():
            errors.append(f"dependency_missing:{role}")
        elif _sha256_file(path) != item.get("sha256"):
            errors.append(f"dependency_sha256_mismatch:{role}")

    foreman = _read_dependency(dependency_paths, "foreman_receipt", errors)
    foreman_closed = False
    mechanism_summary: dict[str, int] = {}
    if foreman is not None:
        if foreman.get("schema") != FOREMAN_SCHEMA:
            errors.append("foreman_schema_mismatch")
        status = foreman.get("status")
        if status not in KNOWN_STATUSES:
            errors.append("foreman_status_unknown")
        elif status != "VERIFIED":
            errors.append("foreman_not_verified")
        mechanism_closed, mechanism_summary = _mechanism_gate(foreman)
        if not mechanism_closed:
            errors.append("foreman_mechanism_gate_incomplete")
        repair = foreman.get("repair")
        patch_record = dependency_records.get("foreman_patch")
        patch_closed = (
            isinstance(repair, dict)
            and isinstance(patch_record, dict)
            and repair.get("patch_path") == patch_record.get("path")
            and repair.get("patch_sha256") == patch_record.get("sha256")
            and dependency_paths.get("foreman_patch", Path("/")).is_file()
        )
        if not patch_closed:
            errors.append("foreman_patch_binding_mismatch")
        foreman_closed = (
            foreman.get("schema") == FOREMAN_SCHEMA
            and status == "VERIFIED"
            and mechanism_closed
            and patch_closed
        )

    native = _read_dependency(dependency_paths, "native_receipt", errors)
    bundle = _read_dependency(dependency_paths, "native_bundle", errors)
    native_closed = False
    if native is not None and bundle is not None:
        if native.get("schema") != NATIVE_SCHEMA:
            errors.append("native_schema_mismatch")
        if native.get("verified") is not True:
            errors.append("native_receipt_not_verified")
        declared_platform = payload.get("native_platform")
        if not isinstance(declared_platform, dict) or native.get("platform") != declared_platform:
            errors.append("native_platform_mismatch")
        native_result = verify_native_build(dependency_paths["native_receipt"])
        errors.extend(f"native_receipt:{item}" for item in native_result.errors)
        bundle_receipt = bundle.get("receipt")
        receipt_record = dependency_records.get("native_receipt")
        if not (
            isinstance(bundle_receipt, dict)
            and isinstance(receipt_record, dict)
            and bundle_receipt.get("path") == dependency_paths["native_receipt"].name
            and bundle_receipt.get("sha256") == receipt_record.get("sha256")
        ):
            errors.append("native_bundle_receipt_binding_mismatch")
        artifacts = bundle.get("artifacts")
        artifact_bindings_closed = isinstance(artifacts, list)
        if isinstance(artifacts, list):
            for item in artifacts:
                if not isinstance(item, dict) or not isinstance(item.get("role"), str):
                    artifact_bindings_closed = False
                    errors.append("native_bundle_artifact_invalid")
                    continue
                record = dependency_records.get(item["role"])
                path = dependency_paths.get(item["role"])
                expected_path = _safe_dependency_path(
                    dependency_paths["native_receipt"].parent,
                    item.get("path"),
                )
                if not (
                    isinstance(record, dict)
                    and path is not None
                    and expected_path is not None
                    and path == expected_path
                    and record.get("sha256") == item.get("sha256")
                ):
                    artifact_bindings_closed = False
                    errors.append(f"native_bundle_artifact_binding_mismatch:{item['role']}")
        native_test = bundle.get("required_native_test")
        replay = bundle.get("receipt_replay")
        test_closed = (
            isinstance(native_test, dict)
            and isinstance(native_test.get("environment"), dict)
            and native_test["environment"].get("CAULDRON_REQUIRE_NATIVE") == "1"
            and isinstance(native_test.get("passed"), int)
            and native_test["passed"] >= 128
            and native_test.get("failed") == 0
            and native_test.get("exit") == 0
        )
        if not test_closed:
            errors.append("native_required_test_incomplete")
        replay_closed = (
            isinstance(replay, dict)
            and replay.get("verified") is True
            and replay.get("errors") == []
        )
        if not replay_closed:
            errors.append("native_receipt_replay_incomplete")
        native_closed = (
            native.get("schema") == NATIVE_SCHEMA
            and native.get("verified") is True
            and native_result.verified
            and artifact_bindings_closed
            and test_closed
            and replay_closed
            and "native_bundle_receipt_binding_mismatch" not in errors
            and "native_platform_mismatch" not in errors
        )

    gates = payload.get("gates")
    if not isinstance(gates, dict):
        errors.append("gate_record_missing")
    else:
        foreman_gate = gates.get("foreman")
        native_gate = gates.get("native")
        if not isinstance(foreman_gate, dict) or (
            foreman_gate.get("closed") is not foreman_closed
            or foreman_gate.get("mechanism_gate") != mechanism_summary
        ):
            errors.append("foreman_gate_record_mismatch")
        if not isinstance(native_gate, dict) or native_gate.get("closed") is not native_closed:
            errors.append("native_gate_record_mismatch")

    admission_status = payload.get("admission_status")
    all_closed = foreman_closed and native_closed
    if admission_status == "VERIFIED":
        if not all_closed:
            errors.append("verified_admission_without_closed_gates")
    elif admission_status == "PARTIAL":
        errors.append("admission_status_partial")
        if all_closed:
            errors.append("partial_admission_with_closed_gates")
    else:
        errors.append("admission_status_unknown")
    return VerificationResult(not errors and admission_status == "VERIFIED", tuple(errors))
