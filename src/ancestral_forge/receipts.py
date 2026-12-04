from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable

from .contracts import canonical_sha256


class ReceiptChainError(RuntimeError):
    pass


@dataclass(frozen=True)
class ChainVerification:
    valid: bool
    entries: int
    head_hash: str
    error: str | None = None


@dataclass(frozen=True)
class AdmissionVerification:
    valid: bool
    prepared: int
    committed: int
    error: str | None = None


class ReceiptLedger:
    GENESIS_HASH = "0" * 64

    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)

    def _read(self) -> list[dict[str, Any]]:
        if not self.path.exists():
            return []
        rows: list[dict[str, Any]] = []
        for line_number, line in enumerate(self.path.read_text(encoding="utf-8").splitlines(), 1):
            if not line.strip():
                continue
            try:
                row = json.loads(line)
            except json.JSONDecodeError as exc:
                raise ReceiptChainError(f"invalid JSON at line {line_number}: {exc}") from exc
            if not isinstance(row, dict):
                raise ReceiptChainError(f"receipt at line {line_number} is not an object")
            rows.append(row)
        return rows

    def verify(self) -> ChainVerification:
        try:
            rows = self._read()
        except ReceiptChainError as exc:
            return ChainVerification(False, 0, self.GENESIS_HASH, str(exc))
        previous = self.GENESIS_HASH
        for expected_seq, row in enumerate(rows):
            if row.get("seq") != expected_seq:
                return ChainVerification(
                    False,
                    expected_seq,
                    previous,
                    f"sequence mismatch at entry {expected_seq}",
                )
            if row.get("prev_hash") != previous:
                return ChainVerification(
                    False,
                    expected_seq,
                    previous,
                    f"prev_hash mismatch at entry {expected_seq}",
                )
            expected_hash = canonical_sha256(
                {
                    "seq": expected_seq,
                    "prev_hash": previous,
                    "payload": row.get("payload"),
                }
            )
            if row.get("entry_hash") != expected_hash:
                return ChainVerification(
                    False,
                    expected_seq,
                    previous,
                    f"entry_hash mismatch at entry {expected_seq}",
                )
            previous = expected_hash
        return ChainVerification(True, len(rows), previous)

    def verify_completed_admissions(
        self, expected_committed_hashes: Iterable[str]
    ) -> AdmissionVerification:
        chain = self.verify()
        if not chain.valid:
            return AdmissionVerification(False, 0, 0, chain.error)
        try:
            rows = self._read()
        except ReceiptChainError as exc:
            return AdmissionVerification(False, 0, 0, str(exc))

        prepared: dict[str, dict[str, Any]] = {}
        terminal_by_prepared: dict[str, dict[str, Any]] = {}
        committed_hashes: list[str] = []
        for row in rows:
            payload = row.get("payload")
            if not isinstance(payload, dict):
                return AdmissionVerification(
                    False, len(prepared), len(committed_hashes), "payload is not an object"
                )
            schema = payload.get("schema")
            if schema == "ancestral_program_forge_trial/v1":
                if payload.get("admission_state") != "PREPARED":
                    return AdmissionVerification(
                        False,
                        len(prepared),
                        len(committed_hashes),
                        "trial receipt is not PREPARED",
                    )
                trial_id = payload.get("trial_id")
                evidence = dict(payload)
                evidence.pop("trial_id", None)
                evidence.pop("admission_state", None)
                if trial_id != canonical_sha256(evidence):
                    return AdmissionVerification(
                        False,
                        len(prepared),
                        len(committed_hashes),
                        "trial identity does not match evidence",
                    )
                prepared_hash = row.get("entry_hash")
                if not isinstance(prepared_hash, str) or prepared_hash in prepared:
                    return AdmissionVerification(
                        False,
                        len(prepared),
                        len(committed_hashes),
                        "duplicate PREPARED receipt",
                    )
                prepared[prepared_hash] = payload
                continue

            if schema != "ancestral_program_forge_admission/v1":
                return AdmissionVerification(
                    False,
                    len(prepared),
                    len(committed_hashes),
                    "unknown receipt schema",
                )
            state = payload.get("admission_state")
            prepared_hash = payload.get("prepared_receipt_hash")
            if state not in {"COMMITTED", "ABORTED"} or prepared_hash not in prepared:
                return AdmissionVerification(
                    False,
                    len(prepared),
                    len(committed_hashes),
                    "terminal admission does not reference PREPARED receipt",
                )
            if prepared_hash in terminal_by_prepared:
                return AdmissionVerification(
                    False,
                    len(prepared),
                    len(committed_hashes),
                    "PREPARED receipt has multiple terminal admissions",
                )
            original = prepared[prepared_hash]
            for field in ("trial_id", "child_id", "lineage_sha256", "status"):
                if payload.get(field) != original.get(field):
                    return AdmissionVerification(
                        False,
                        len(prepared),
                        len(committed_hashes),
                        f"terminal admission mismatches {field}",
                    )
            terminal_by_prepared[prepared_hash] = payload
            if state == "COMMITTED":
                committed_hashes.append(str(row.get("entry_hash")))
            else:
                return AdmissionVerification(
                    False,
                    len(prepared),
                    len(committed_hashes),
                    "completed experiment contains ABORTED admission",
                )

        if set(prepared) != set(terminal_by_prepared):
            return AdmissionVerification(
                False,
                len(prepared),
                len(committed_hashes),
                "PREPARED receipt has no terminal admission",
            )
        expected = list(expected_committed_hashes)
        if committed_hashes != expected:
            return AdmissionVerification(
                False,
                len(prepared),
                len(committed_hashes),
                "committed receipts do not match experiment report",
            )
        return AdmissionVerification(True, len(prepared), len(committed_hashes))

    def append(self, payload: dict[str, Any]) -> dict[str, Any]:
        verification = self.verify()
        if not verification.valid:
            raise ReceiptChainError(verification.error or "receipt chain is invalid")
        seq = verification.entries
        entry = {
            "seq": seq,
            "prev_hash": verification.head_hash,
            "payload": payload,
        }
        entry["entry_hash"] = canonical_sha256(entry)
        with self.path.open("a", encoding="utf-8") as handle:
            handle.write(
                json.dumps(entry, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
                + "\n"
            )
            handle.flush()
            os.fsync(handle.fileno())
        return entry

