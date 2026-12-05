"""Reproducible, platform-bound native organ builds and verification."""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
from typing import Any


SCHEMA = "chimera_foundry.native_build/v1"
SHA256_RE = re.compile(r"^[a-f0-9]{64}$")


class NativeBuildError(RuntimeError):
    """Raised when a native artifact cannot earn a verified receipt."""


@dataclass(frozen=True)
class NativeBuildSpec:
    name: str
    source_path: Path
    source_sha256: str
    abi_version: str
    output_name: str
    test_command: tuple[str, ...]
    compiler: str = "c++"

    def __post_init__(self) -> None:
        if not self.name.strip() or not self.abi_version.strip():
            raise ValueError("name and abi_version are required")
        if not SHA256_RE.fullmatch(self.source_sha256):
            raise ValueError("source_sha256 must be lowercase SHA-256")
        if Path(self.output_name).name != self.output_name or not self.output_name:
            raise ValueError("output_name must be a filename")
        if not self.test_command or any(not item for item in self.test_command):
            raise ValueError("test_command must contain non-empty arguments")


@dataclass(frozen=True)
class NativeBuildReceipt:
    name: str
    source_sha256: str
    abi_version: str
    platform_system: str
    platform_machine: str
    binary_format: str
    binary_path: Path
    binary_sha256: str
    test_exit: int
    receipt_path: Path
    verified: bool


@dataclass(frozen=True)
class VerificationResult:
    verified: bool
    errors: tuple[str, ...]


def _sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def _sha256_file(path: Path) -> str:
    return _sha256_bytes(path.read_bytes())


def _sha256_sequence(values: list[str]) -> str:
    return _sha256_bytes(b"\0".join(value.encode("utf-8") for value in values))


def _relative_artifact(receipt: Path, value: object) -> Path | None:
    relative = Path(str(value))
    if relative.is_absolute() or len(relative.parts) != 1 or relative.name in {"", ".", ".."}:
        return None
    return receipt.parent / relative


def _binary_format(path: Path) -> str:
    magic = path.read_bytes()[:4]
    if magic == b"\x7fELF":
        return "elf"
    if magic in {
        bytes.fromhex("feedface"),
        bytes.fromhex("feedfacf"),
        bytes.fromhex("cefaedfe"),
        bytes.fromhex("cffaedfe"),
        bytes.fromhex("cafebabe"),
        bytes.fromhex("bebafeca"),
        bytes.fromhex("cafebabf"),
        bytes.fromhex("bfbafeca"),
    }:
        return "mach-o"
    return "unknown"


def _expected_binary_format(system: str) -> str:
    if system == "Darwin":
        return "mach-o"
    if system == "Linux":
        return "elf"
    raise NativeBuildError(f"unsupported native build platform: {system}")


def _run(
    command: list[str],
    *,
    cwd: Path,
    environment: dict[str, str] | None = None,
    timeout: int,
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        command,
        cwd=cwd,
        env=environment,
        check=False,
        capture_output=True,
        text=True,
        timeout=timeout,
    )


def build_native_organ(
    spec: NativeBuildSpec,
    output_dir: Path,
) -> NativeBuildReceipt:
    source = Path(spec.source_path).expanduser().resolve(strict=True)
    actual_source_sha256 = _sha256_file(source)
    if actual_source_sha256 != spec.source_sha256:
        raise NativeBuildError(
            "source sha256 mismatch: "
            f"expected {spec.source_sha256}, found {actual_source_sha256}"
        )

    compiler_lookup = shutil.which(spec.compiler)
    if compiler_lookup is None:
        raise NativeBuildError(f"compiler not found: {spec.compiler}")
    compiler = Path(compiler_lookup).resolve(strict=True)
    compiler_sha256 = _sha256_file(compiler)
    system = platform.system()
    machine = platform.machine()
    expected_format = _expected_binary_format(system)
    destination = Path(output_dir).expanduser().resolve(strict=False)
    destination.mkdir(parents=True, exist_ok=False)
    source_snapshot = destination / f"source{source.suffix or '.cpp'}"
    if source_snapshot.name == spec.output_name:
        raise NativeBuildError("output_name conflicts with sealed source snapshot")
    shutil.copyfile(source, source_snapshot)
    if _sha256_file(source_snapshot) != actual_source_sha256:
        raise NativeBuildError("sealed source snapshot digest mismatch")
    binary = destination / spec.output_name

    compiler_identity = _run([str(compiler), "--version"], cwd=destination, timeout=30)
    if compiler_identity.returncode != 0:
        raise NativeBuildError("compiler identity command failed")
    compile_flags = [
        "-std=c++17",
        "-O3",
        "-fPIC",
        "-shared",
        "-Wall",
        "-Wextra",
        "-Wpedantic",
    ]
    compile_command = [
        str(compiler),
        *compile_flags,
        str(source_snapshot),
        "-o",
        str(binary),
    ]
    compiled = _run(compile_command, cwd=destination, timeout=120)
    if compiled.returncode != 0:
        raise NativeBuildError(
            "compiler failed with exit "
            f"{compiled.returncode}: {(compiled.stderr or compiled.stdout).strip()}"
        )
    if not binary.is_file():
        raise NativeBuildError("compiler exited zero without creating the native binary")

    binary_format = _binary_format(binary)
    if binary_format != expected_format:
        raise NativeBuildError(
            f"native binary format mismatch: expected {expected_format}, found {binary_format}"
        )
    binary_sha256 = _sha256_file(binary)
    environment = dict(os.environ)
    environment.update(
        {
            "CHIMERA_NATIVE_ABI": spec.abi_version,
            "CHIMERA_NATIVE_BINARY": str(binary),
            "CHIMERA_NATIVE_FORMAT": binary_format,
        }
    )
    tested = _run(
        list(spec.test_command),
        cwd=destination,
        environment=environment,
        timeout=180,
    )
    test_stdout_path = destination / "test.stdout.log"
    test_stderr_path = destination / "test.stderr.log"
    test_stdout_path.write_text(tested.stdout, encoding="utf-8")
    test_stderr_path.write_text(tested.stderr, encoding="utf-8")
    if tested.returncode != 0:
        raise NativeBuildError(
            f"native test command failed with exit {tested.returncode}: "
            f"{(tested.stderr or tested.stdout).strip()}"
        )

    payload: dict[str, Any] = {
        "schema": SCHEMA,
        "name": spec.name,
        "abi_version": spec.abi_version,
        "source": {
            "path": source_snapshot.name,
            "sha256": actual_source_sha256,
        },
        "compiler": {
            "command": compile_command,
            "executable_path": str(compiler),
            "executable_sha256": compiler_sha256,
            "flags": compile_flags,
            "flags_sha256": _sha256_sequence(compile_flags),
            "identity_sha256": _sha256_bytes(
                compiler_identity.stdout.encode("utf-8")
                + b"\0"
                + compiler_identity.stderr.encode("utf-8")
            ),
        },
        "platform": {
            "system": system,
            "machine": machine,
        },
        "binary": {
            "path": spec.output_name,
            "format": binary_format,
            "sha256": binary_sha256,
        },
        "test": {
            "command": list(spec.test_command),
            "exit": tested.returncode,
            "stdout_path": test_stdout_path.name,
            "stderr_path": test_stderr_path.name,
            "output_sha256": _sha256_bytes(
                tested.stdout.encode("utf-8")
                + b"\0"
                + tested.stderr.encode("utf-8")
            ),
        },
        "verified": True,
    }
    receipt_path = destination / "receipt.json"
    receipt_temporary = destination / "receipt.json.tmp"
    receipt_temporary.write_text(
        json.dumps(payload, sort_keys=True, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    receipt_temporary.replace(receipt_path)
    return NativeBuildReceipt(
        name=spec.name,
        source_sha256=actual_source_sha256,
        abi_version=spec.abi_version,
        platform_system=system,
        platform_machine=machine,
        binary_format=binary_format,
        binary_path=binary,
        binary_sha256=binary_sha256,
        test_exit=tested.returncode,
        receipt_path=receipt_path,
        verified=True,
    )


def verify_native_build(receipt_path: Path) -> VerificationResult:
    receipt = Path(receipt_path).expanduser().resolve(strict=True)
    errors: list[str] = []
    try:
        payload = json.loads(receipt.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError, UnicodeDecodeError):
        return VerificationResult(False, ("receipt_invalid_json",))
    if not isinstance(payload, dict):
        return VerificationResult(False, ("receipt_not_object",))
    if payload.get("schema") != SCHEMA:
        errors.append("schema_mismatch")
    if payload.get("verified") is not True:
        errors.append("receipt_not_verified")

    source_data = payload.get("source")
    if not isinstance(source_data, dict):
        errors.append("source_record_missing")
    else:
        source = _relative_artifact(receipt, source_data.get("path", ""))
        if source is None:
            errors.append("source_path_unsafe")
        elif not source.is_file():
            errors.append("source_missing")
        elif _sha256_file(source) != source_data.get("sha256"):
            errors.append("source_sha256_mismatch")

    compiler_data = payload.get("compiler")
    if not isinstance(compiler_data, dict):
        errors.append("compiler_record_missing")
    else:
        flags = compiler_data.get("flags")
        if not isinstance(flags, list) or any(not isinstance(item, str) for item in flags):
            errors.append("compiler_flags_invalid")
        elif _sha256_sequence(flags) != compiler_data.get("flags_sha256"):
            errors.append("compiler_flags_sha256_mismatch")
        if not SHA256_RE.fullmatch(str(compiler_data.get("executable_sha256", ""))):
            errors.append("compiler_executable_sha256_invalid")
        if not SHA256_RE.fullmatch(str(compiler_data.get("identity_sha256", ""))):
            errors.append("compiler_identity_sha256_invalid")

    platform_data = payload.get("platform")
    if not isinstance(platform_data, dict):
        errors.append("platform_record_missing")
    else:
        if platform_data.get("system") != platform.system():
            errors.append("platform_system_mismatch")
        if platform_data.get("machine") != platform.machine():
            errors.append("platform_machine_mismatch")

    binary_data = payload.get("binary")
    if not isinstance(binary_data, dict):
        errors.append("binary_record_missing")
    else:
        binary = _relative_artifact(receipt, binary_data.get("path", ""))
        if binary is None:
            errors.append("binary_path_unsafe")
        else:
            if not binary.is_file():
                errors.append("binary_missing")
            else:
                if _sha256_file(binary) != binary_data.get("sha256"):
                    errors.append("binary_sha256_mismatch")
                actual_format = _binary_format(binary)
                if actual_format != binary_data.get("format"):
                    errors.append("binary_format_mismatch")
                try:
                    expected_format = _expected_binary_format(platform.system())
                except NativeBuildError:
                    expected_format = "unsupported"
                if actual_format != expected_format:
                    errors.append("binary_host_format_mismatch")

    test_data = payload.get("test")
    if not isinstance(test_data, dict) or test_data.get("exit") != 0:
        errors.append("native_test_not_passed")
    else:
        stdout_path = _relative_artifact(receipt, test_data.get("stdout_path", ""))
        stderr_path = _relative_artifact(receipt, test_data.get("stderr_path", ""))
        if stdout_path is None or stderr_path is None:
            errors.append("test_output_path_unsafe")
        elif not stdout_path.is_file() or not stderr_path.is_file():
            errors.append("test_output_missing")
        else:
            actual_output_sha256 = _sha256_bytes(
                stdout_path.read_bytes() + b"\0" + stderr_path.read_bytes()
            )
            if actual_output_sha256 != test_data.get("output_sha256"):
                errors.append("test_output_sha256_mismatch")
    return VerificationResult(not errors, tuple(errors))
