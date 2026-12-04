import copy
import errno
import fcntl
import gzip
import hashlib
import json
import os
import shutil
import sqlite3
import tempfile
import unittest
from contextlib import closing, contextmanager
from dataclasses import asdict
from pathlib import Path
from unittest.mock import patch

from ancestral_forge import bundle

from ancestral_forge.bundle import compile_run_bundle, verify_run_bundle
from ancestral_forge.contracts import canonical_sha256
from ancestral_forge.events import verify_event_chain
from ancestral_forge.heldout import registered_study_bytes
from ancestral_forge.instrumented import run_instrumented_experiment
from ancestral_forge.library import LearningLibrary
from ancestral_forge.replay import replay_events
from ancestral_forge.run_contracts import FeedRequestV1, canonical_json_bytes
from ancestral_forge.source_inventory import SourceInventoryV1
from ancestral_forge.trace import verify_trace
from ancestral_forge.world_mapping import WORLD_EVENT_MAP
from tests.test_replay import rechain


def read(path):
    return json.loads(path.read_bytes())


def write(path, value):
    path.write_bytes(canonical_json_bytes(value) + b"\n")


def refresh(root, manifest):
    for entry in manifest["files"]:
        raw = (root / entry["path"]).read_bytes()
        entry.update(sha256=hashlib.sha256(raw).hexdigest(), size_bytes=len(raw))
    write(root / "run-bundle.json", manifest)


def try_bundle_write(root, mutate):
    """An independent open description models a second cooperating writer."""
    fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY)
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return False
        mutate()
        return True
    finally:
        os.close(fd)


def projected_trace_anchor(root, lines):
    payload = read(root / "canonical-payload.json")["payload"]
    raw_seal = json.loads((root / "observation/events.jsonl").read_bytes().splitlines()[-1])
    semantic_seal_id = payload["semantic_seal"]["event_id"]
    previous = "0" * 64
    digest = hashlib.sha256()
    for line in lines:
        row = json.loads(line)
        if row["event_id"] == raw_seal["event_id"]:
            del row["trace_hash"]
            row.update(event_id=semantic_seal_id, prev_hash=previous)
            row["trace_hash"] = canonical_sha256(row)
            line = canonical_json_bytes(row) + b"\n"
        previous = row["trace_hash"]
        digest.update(line)
    return dict(run_id=raw_seal["run_id"], record_count=len(lines), final_head=previous,
                jsonl_sha256=digest.hexdigest())


class BundleTests(unittest.TestCase):
    def test_independent_verifier_detects_capture_faults_after_normal_serialization(self):
        from ancestral_forge.trace import LineTraceCollector
        export = LineTraceCollector.export
        for fault in ("wrong final location", "lost interior pulse"):
            with self.subTest(fault=fault):
                directory = self.dir.parent / fault.replace(" ", "-")
                def faulty_export(collector, target):
                    pulses = collector._pulses
                    if fault == "lost interior pulse":
                        del pulses[len(pulses) // 2]
                    else:
                        source, line = next(p[:2] for p in pulses if p[0].path.endswith("/trial.py"))
                        pulses[-1] = (source, line, *pulses[-1][2:])
                    return export(collector, target)
                with patch.object(LineTraceCollector, "export", faulty_export):
                    run_instrumented_experiment(directory, FeedRequestV1(33, "lineage"))
                # Model a faulty producer with its independent comparison disabled.
                # The ordinary compiler still derives and seals every outer artifact.
                with patch.object(bundle, "_verify_capture", create=True):
                    compile_run_bundle(directory)
                result = verify_run_bundle(directory)
                self.assertFalse(result.valid)
                self.assertIn("execution trace differs", result.errors[0])

    def test_emfile_after_stage_or_nested_mkdir_preserves_inputs_for_immediate_retry(self):
        for which in ("initial", "nested"):
            with self.subTest(which=which):
                directory = self.dir.with_name(self.dir.name + which)
                shutil.copytree(self.inputs, directory)
                def files():
                    return {p.relative_to(directory): p.read_bytes() for p in directory.rglob("*") if p.is_file()}
                initial = files()
                names = []
                mkdir = os.mkdir
                def capture(name, mode=0o777, *, dir_fd=None):
                    mkdir(name, mode, dir_fd=dir_fd)
                    if dir_fd is not None:
                        names.append(name)
                open_pin = bundle._PinnedRun.open
                def fail(pin, path, **options):
                    if names and path == names[-1] and options.get("directory") and len(names) == (1 if which == "initial" else 2):
                        raise OSError(errno.EMFILE, "injected after successful staging mkdir")
                    return open_pin(pin, path, **options)
                with patch.object(os, "mkdir", capture), patch.object(bundle._PinnedRun, "open", fail):
                    with self.assertRaisesRegex((ValueError, OSError), "injected"):
                        compile_run_bundle(directory)
                self.assertEqual(files(), initial)
                self.assertEqual({p.name for p in directory.iterdir()}, {"v1", "compat", "observation"})
                self.assertTrue(verify_run_bundle(directory, expected_manifest=compile_run_bundle(directory)).valid)

    def test_different_real_control_starting_workspace_rejected(self):
        from ancestral_forge import experiment
        search = experiment.run_search
        def altered(**kwargs):
            if kwargs["strategy"].value == "random":
                (kwargs["workspace"] / "parent-state.bin").chmod(0o600)
            return search(**kwargs)
        with patch.object(experiment, "run_search", altered):
            run = run_instrumented_experiment(self.dir, FeedRequestV1(33, "lineage"))
        with self.assertRaisesRegex(ValueError, "starting workspace"):
            replay_events(run.events)
        with self.assertRaisesRegex(ValueError, "starting workspace"):
            compile_run_bundle(self.dir)
        with patch("ancestral_forge.replay._check_starting_workspaces"):
            compile_run_bundle(self.dir)
        verification = verify_run_bundle(self.dir)
        self.assertFalse(verification.valid)
        self.assertIn("starting workspace", verification.errors[0])

    def test_successive_trials_in_one_arm_must_restore_the_same_start(self):
        from ancestral_forge.rollback import RollbackGuard
        enter = RollbackGuard.__enter__
        count = 0
        def drift(guard):
            nonlocal count
            if guard.root.name == "training":
                count += 1
                if count == 2:
                    (guard.root / "parent-state.bin").chmod(0o600)
            return enter(guard)
        with patch.object(RollbackGuard, "__enter__", drift):
            run = run_instrumented_experiment(self.dir, FeedRequestV1(33, "lineage"), False)
        with self.assertRaisesRegex(ValueError, "starting workspace"):
            replay_events(run.events)

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.tmp.cleanup)
        cls.root = Path(cls.tmp.name)
        cls.inputs = cls.root / "inputs"
        run_instrumented_experiment(cls.inputs, FeedRequestV1(33, "lineage"))
        cls.sealed = cls.root / "sealed"
        shutil.copytree(cls.inputs, cls.sealed)
        cls.manifest = asdict(compile_run_bundle(cls.sealed))

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name) / "bundle"

    def test_portable_source_schema_inventory_and_media_absent_replay(self):
        from ancestral_forge.replay import verify_semantic_seal

        shutil.copytree(self.sealed, self.dir)
        manifest = read(self.dir / "run-bundle.json")
        self.assertEqual(canonical_json_bytes(manifest), canonical_json_bytes(self.manifest))
        paths = [e["path"] for e in manifest["files"]]
        all_paths = {p.relative_to(self.dir).as_posix() for p in self.dir.rglob("*") if p.is_file()}
        self.assertEqual(paths, sorted(all_paths - {"run-bundle.json"}))
        self.assertFalse(any(p.startswith("media/") for p in paths))
        for entry in manifest["files"]:
            raw = (self.dir / entry["path"]).read_bytes()
            self.assertEqual((entry["sha256"], entry["size_bytes"]), (hashlib.sha256(raw).hexdigest(), len(raw)))
        source = read(self.dir / "observation/source-inventory.json")
        self.assertEqual({p[7:] for p in paths if p.startswith("source/")}, {f["path"] for f in source["files"]})
        self.assertEqual({p for p in paths if p.startswith("schemas/")}, {
            "schemas/" + n + "-v1.schema.json"
            for n in ("forge-event", "semantic-seal", "run-bundle", "cue-map")})
        self.assertEqual(read(self.dir / "cue-map.json")["entries"], {k.value:asdict(v) for k,v in WORLD_EVENT_MAP.items()})
        events = [json.loads(line) for line in (self.dir / "observation/events.jsonl").read_bytes().splitlines()]
        with patch("ancestral_forge.bundle.REPOSITORY_ROOT", self.dir / "absent-host-checkout"):
            result = verify_run_bundle(self.dir)
        self.assertTrue(result.valid, result.errors)
        self.assertEqual(result.replay_checksum, replay_events(events).checksum)
        payload = read(self.dir / "canonical-payload.json")["payload"]
        self.assertEqual(result.canonical_payload_sha256, canonical_sha256(payload))
        self.assertEqual(payload["events"], events[:-1])
        self.assertTrue(verify_event_chain(payload["events"]))
        self.assertEqual(events[-1]["event_type"], "manifest.sealed")
        self.assertEqual(payload["semantic_seal"]["schema"], "ancestral_program_forge_semantic_seal/v1")
        self.assertTrue(verify_semantic_seal(payload["events"], payload["semantic_seal"]))
        self.assertFalse(verify_event_chain([*payload["events"], payload["semantic_seal"]]))
        self.assertEqual(payload["registration"], read(self.dir / "research/launch-study-v1.json"))
        self.assertEqual((self.dir / "research/launch-study-v1.json").read_bytes(), registered_study_bytes())
        self.assertEqual(payload["registration"]["reference_seed"], 33)
        self.assertEqual(payload["registration_sha256"], canonical_sha256(payload["registration"]))
        semantic_inventory = SourceInventoryV1.from_wire(payload["source_inventory"])
        self.assertIsNone(semantic_inventory.trace_anchor)
        self.assertEqual(payload["trace_anchor"]["record_count"], source["trace_anchor"]["record_count"])

    def test_canonical_payload_requires_the_separate_semantic_seal_contract(self):
        for mutation in ("missing", "raw physical seal"):
            with self.subTest(mutation=mutation):
                shutil.copytree(self.sealed, self.dir)
                canonical = read(self.dir / "canonical-payload.json")
                if mutation == "missing":
                    del canonical["payload"]["semantic_seal"]
                else:
                    canonical["payload"]["semantic_seal"] = json.loads(
                        (self.dir / "observation/events.jsonl").read_bytes().splitlines()[-1]
                    )
                canonical["payload_sha256"] = canonical_sha256(canonical["payload"])
                write(self.dir / "canonical-payload.json", canonical)
                manifest = read(self.dir / "run-bundle.json")
                manifest["canonical_payload_sha256"] = canonical["payload_sha256"]
                refresh(self.dir, manifest)
                result = verify_run_bundle(self.dir)
                self.assertFalse(result.valid)
                shutil.rmtree(self.dir)

    def test_compiler_refuses_extras_preexisting_outputs_missing_inputs_and_links(self):
        for name in ("media/song.mp3", "claims.json", "missing", "symlink", "fifo", "empty-directory"):
            with self.subTest(name=name):
                shutil.copytree(self.inputs, self.dir)
                path = self.dir / name
                if name == "missing":
                    (self.dir / "observation/trace.jsonl.gz").unlink()
                elif name == "symlink":
                    db = self.dir / "v1/training-library.sqlite3"
                    db.unlink()
                    db.symlink_to(self.inputs / "v1/training-library.sqlite3")
                elif name == "empty-directory":
                    path.mkdir()
                elif name == "fifo":
                    os.mkfifo(path)
                else:
                    path.parent.mkdir(exist_ok=True)
                    path.touch()
                with self.assertRaises(ValueError):
                    compile_run_bundle(self.dir)
                self.assertFalse((self.dir / "run-bundle.json").exists())
                shutil.rmtree(self.dir)

    def test_manifest_rejects_unsafe_duplicate_and_missing_source_entries(self):
        for name in ("../escape", "/escape", "v1//duplicate", "C:\\escape", "duplicate", "missing source"):
            with self.subTest(name=name):
                shutil.copytree(self.sealed, self.dir)
                manifest = read(self.dir / "run-bundle.json")
                if name == "missing source":
                    source = next(f for f in manifest["files"] if f["path"].startswith("source/"))
                    (self.dir / source["path"]).unlink()
                    manifest["files"].remove(source)
                elif name == "duplicate":
                    manifest["files"].append(copy.deepcopy(manifest["files"][0]))
                else:
                    manifest["files"][0]["path"] = name
                write(self.dir / "run-bundle.json", manifest)
                self.assertFalse(verify_run_bundle(self.dir).valid)
                shutil.rmtree(self.dir)

    def test_rehashed_derived_artifacts_rejected(self):
        for name in ("cue-map", "claims", "canonical-payload", "replay-state"):
            with self.subTest(name=name):
                shutil.copytree(self.sealed, self.dir)
                manifest = read(self.dir / "run-bundle.json")
                canonical = read(self.dir / "canonical-payload.json")
                path = self.dir / (name + ".json")
                value = read(path)
                if name == "cue-map":
                    del value["entries"]["admission.aborted"]
                    canonical["payload"]["cue_map"] = value
                elif name == "claims":
                    value["claims"][0]["supporting_receipts"] = []
                    canonical["payload"]["claims"] = value
                elif name == "replay-state":
                    value["trials"] = []
                    del value["checksum"]
                    value["checksum"] = canonical_sha256(value)
                    manifest["replay_checksum"] = value["checksum"]
                    canonical["payload"]["replay_state"] = value
                else:
                    canonical["payload"]["sqlite"]["fixed"]["lineage_edges"] = []
                write(path, value)
                canonical["payload_sha256"] = canonical_sha256(canonical["payload"])
                manifest["canonical_payload_sha256"] = canonical["payload_sha256"]
                write(self.dir / "canonical-payload.json", canonical)
                refresh(self.dir, manifest)
                result = verify_run_bundle(self.dir)
                self.assertFalse(result.valid, name)
                shutil.rmtree(self.dir)

    def test_source_span_receipt_reference_and_disclosure_corruption(self):
        for kind in ("source span", "receipt ref", "wrong salt", "missing pack", "wrong run", "report copy"):
            with self.subTest(kind=kind):
                shutil.copytree(self.inputs, self.dir)
                path = self.dir / "observation/events.jsonl"
                if kind in ("source span", "receipt ref", "wrong run"):
                    rows = [json.loads(b) for b in path.read_bytes().splitlines()]
                    if kind == "source span":
                        rows[0]["source_ref"] = rows[1]["source_ref"]
                    elif kind == "receipt ref":
                        row = next(r for r in rows if r["event_type"] == "admission.committed")
                        row["evidence_refs"][-1] = "receipt:" + "0"*64
                    else:
                        rows[-1]["run_id"] = "sha256:" + "1"*64
                    path.write_bytes(b"".join(canonical_json_bytes(r)+b"\n" for r in rechain(rows)))
                elif kind == "report copy":
                    write(self.dir / "compat/experiment-report.v1.json", {})
                else:
                    path = self.dir / "observation/heldout-disclosure.json"
                    obj = read(path)
                    if kind == "missing pack":
                        obj.pop(next(iter(obj)))
                    else:
                        next(iter(obj.values()))["salt_hex"] = "0"*64
                    write(path, obj)
                with self.assertRaises(ValueError):
                    compile_run_bundle(self.dir)
                self.assertFalse((self.dir / "run-bundle.json").exists())
                shutil.rmtree(self.dir)

    def test_sqlite_semantic_change_rejected_after_v1_manifest_and_seal_rehashed(self):
        shutil.copytree(self.inputs, self.dir)
        name = "fixed-library.sqlite3"
        db = self.dir / "v1" / name
        with closing(sqlite3.connect(db)) as conn, conn:
            trigger = conn.execute("SELECT sql FROM sqlite_schema WHERE name='outcomes_no_update'").fetchone()[0]
            conn.execute("DROP TRIGGER outcomes_no_update")
            conn.execute("UPDATE outcomes SET status = 'SCAR' WHERE status = 'GOLD'")
            conn.execute(trigger)
        manifest_path = self.dir / "v1/manifest.json"
        manifest = read(manifest_path)
        manifest["files"][name] = hashlib.sha256(db.read_bytes()).hexdigest()
        manifest_path.write_text(json.dumps(manifest, sort_keys=True, indent=2)+"\n")
        path = self.dir / "observation/events.jsonl"
        rows = [json.loads(b) for b in path.read_bytes().splitlines()]
        rows[-1]["payload"]["manifest_sha256"] = hashlib.sha256(manifest_path.read_bytes()).hexdigest()
        path.write_bytes(b"".join(canonical_json_bytes(r)+b"\n" for r in rechain(rows)))
        with self.assertRaisesRegex(ValueError, "fixed: SQLite admission evidence"):
            compile_run_bundle(self.dir)

    def test_rehashed_v1_facts_must_match_event_and_receipt_evidence(self):
        for name in ("report", "orphan committed admission", "receipt extension"):
            with self.subTest(name=name):
                shutil.copytree(self.inputs, self.dir)
                report_path = self.dir / "v1/experiment-report.json"
                receipt_path = self.dir / "v1/receipts.jsonl"
                events_path = self.dir / "observation/events.jsonl"
                manifest_path = self.dir / "v1/manifest.json"
                report = read(report_path)
                rows = [json.loads(b) for b in receipt_path.read_bytes().splitlines()]
                if name == "report":
                    report["comparison"]["lineage_beats_fixed"] = False
                elif name == "orphan committed admission":
                    pair = copy.deepcopy(rows[:2])
                    previous = rows[-1]["entry_hash"]
                    for row in pair:
                        if row["payload"]["admission_state"] == "COMMITTED":
                            row["payload"]["prepared_receipt_hash"] = previous
                        del row["entry_hash"]
                        row.update(seq=len(rows), prev_hash=previous)
                        row["entry_hash"] = canonical_sha256(row)
                        previous = row["entry_hash"]
                        rows.append(row)
                    report["receipt_chain"].update(entries=len(rows), head_hash=previous)
                else:
                    # This extension is outside the V1 receipt digest body.
                    rows[0]["orphan_evidence"] = "unregistered"
                report_path.write_text(json.dumps(report, sort_keys=True, indent=2)+"\n")
                shutil.copyfile(report_path, self.dir / "compat/experiment-report.v1.json")
                receipt_path.write_bytes(b"".join(canonical_json_bytes(r)+b"\n" for r in rows))
                manifest = read(manifest_path)
                for path in (report_path, receipt_path):
                    manifest["files"][path.name] = hashlib.sha256(path.read_bytes()).hexdigest()
                manifest_path.write_text(json.dumps(manifest, sort_keys=True, indent=2)+"\n")
                events = [json.loads(b) for b in events_path.read_bytes().splitlines()]
                events[-1]["payload"]["manifest_sha256"] = hashlib.sha256(manifest_path.read_bytes()).hexdigest()
                events_path.write_bytes(b"".join(canonical_json_bytes(e)+b"\n" for e in rechain(events)))
                with self.assertRaises(ValueError):
                    compile_run_bundle(self.dir)
                shutil.rmtree(self.dir)

    def test_rehashed_event_source_span_rejected_by_portable_verifier(self):
        shutil.copytree(self.sealed, self.dir)
        manifest = read(self.dir / "run-bundle.json")
        path = self.dir / "observation/events.jsonl"
        events = [json.loads(b) for b in path.read_bytes().splitlines()]
        events[0]["source_ref"] = events[1]["source_ref"]
        rechain(events)
        path.write_bytes(b"".join(canonical_json_bytes(r)+b"\n" for r in events))
        state = asdict(replay_events(events))
        write(self.dir / "replay-state.json", state)
        canonical = read(self.dir / "canonical-payload.json")
        canonical["payload"].update(events=events, replay_state=state)
        canonical["payload_sha256"] = canonical_sha256(canonical["payload"])
        write(self.dir / "canonical-payload.json", canonical)
        manifest.update(event_chain_head=events[-1]["event_hash"], replay_checksum=state["checksum"],
                        canonical_payload_sha256=canonical["payload_sha256"])
        refresh(self.dir, manifest)
        result = verify_run_bundle(self.dir)
        self.assertFalse(result.valid)
        self.assertIn("source span mismatch", result.errors[0])

    def test_strict_json_duplicate_keys_boolean_counts_and_nonfinite(self):
        for name, token, replacement in (
            ("run-bundle.json", b'"size_bytes":', b'"size_bytes":true,"size_bytes":'),
            ("cue-map.json", b'"cue_map_version":1', b'"cue_map_version":true'),
            ("replay-state.json", b'"event_count":132', b'"event_count":1e9999'),
        ):
            with self.subTest(name=name):
                shutil.copytree(self.sealed, self.dir)
                path = self.dir / name
                raw = path.read_bytes()
                self.assertIn(token, raw)
                path.write_bytes(raw.replace(token, replacement, 1))
                if name != "run-bundle.json":
                    refresh(self.dir, read(self.dir / "run-bundle.json"))
                self.assertFalse(verify_run_bundle(self.dir).valid)
                shutil.rmtree(self.dir)

    def test_rehashed_registration_and_schema_rejected(self):
        for name, message in (("research/launch-study-v1.json", "registration"),
                              ("schemas/forge-event-v1.schema.json", "schema identity")):
            with self.subTest(name=name):
                shutil.copytree(self.sealed, self.dir)
                path = self.dir / name
                edited = read(path)
                manifest = read(self.dir / "run-bundle.json")
                if name.startswith("research"):
                    edited["fixture_sets"]["seed_33_commitment_salt_hex"] = "0"*64
                    canonical = read(self.dir / "canonical-payload.json")
                    canonical["payload"].update(registration=edited, registration_sha256=canonical_sha256(edited))
                    canonical["payload_sha256"] = canonical_sha256(canonical["payload"])
                    manifest["canonical_payload_sha256"] = canonical["payload_sha256"]
                    write(self.dir / "canonical-payload.json", canonical)
                else:
                    edited["additionalProperties"] = True
                write(path, edited)
                refresh(self.dir, manifest)
                result = verify_run_bundle(self.dir)
                self.assertFalse(result.valid)
                self.assertIn(message, result.errors[0])
                shutil.rmtree(self.dir)

    def test_provisional_stream_rejects_disclosed_salt_and_fixture_ids(self):
        for leak in ("salt", "fixture"):
            with self.subTest(leak=leak):
                shutil.copytree(self.inputs, self.dir)
                pack = next(iter(read(self.dir / "observation/heldout-disclosure.json").values()))
                if leak == "salt":
                    path = self.dir / "observation/events.jsonl"
                    events = [json.loads(b) for b in path.read_bytes().splitlines()]
                    for kind, fields in (("rollback.snapshot_captured", ["before_sha256"]),
                                         ("rollback.restored", ["before_sha256","after_sha256"])):
                        event = next(e for e in events if e["event_type"] == kind)
                        event["payload"].update(dict.fromkeys(fields, pack["salt_hex"]))
                    path.write_bytes(b"".join(canonical_json_bytes(r)+b"\n" for r in rechain(events)))
                else:
                    path = self.dir / "observation/heldout-commitments.json"
                    obj = read(path)
                    next(iter(obj.values()))["case_id"] = pack["fixtures"][0]["case_id"]
                    write(path, obj)
                with self.assertRaisesRegex(ValueError, "held-out"):
                    compile_run_bundle(self.dir)
                self.assertEqual(set(p.name for p in self.dir.iterdir()), {"v1", "compat", "observation"})
                shutil.rmtree(self.dir)

    def test_rehashed_trace_context_must_match_its_event(self):
        shutil.copytree(self.sealed, self.dir)
        path = self.dir / "observation/trace.jsonl.gz"
        lines = gzip.decompress(path.read_bytes()).splitlines(keepends=True)
        pulse = json.loads(lines[-1])
        pulse["phase"] = "rollback"
        del pulse["trace_hash"]
        pulse["trace_hash"] = canonical_sha256(pulse)
        lines[-1] = canonical_json_bytes(pulse) + b"\n"
        raw = b"".join(lines)
        with path.open("wb") as stream, gzip.GzipFile(fileobj=stream, filename="", mode="wb", compresslevel=1, mtime=0) as writer:
            writer.write(raw)
        inventory = read(self.dir / "observation/source-inventory.json")
        anchor = inventory["trace_anchor"]
        anchor.update(final_head=pulse["trace_hash"], jsonl_sha256=hashlib.sha256(raw).hexdigest(),
                      gzip_sha256=hashlib.sha256(path.read_bytes()).hexdigest())
        write(self.dir / "observation/source-inventory.json", inventory)
        self.assertTrue(verify_trace(path, inventory))
        canonical = read(self.dir / "canonical-payload.json")
        canonical["payload"]["trace_anchor"] = projected_trace_anchor(self.dir, lines)
        canonical["payload_sha256"] = canonical_sha256(canonical["payload"])
        write(self.dir / "canonical-payload.json", canonical)
        manifest = read(self.dir / "run-bundle.json")
        manifest.update(trace_chain_head=anchor["final_head"], canonical_payload_sha256=canonical["payload_sha256"])
        refresh(self.dir, manifest)
        result = verify_run_bundle(self.dir)
        self.assertFalse(result.valid)
        self.assertIn("trace event context mismatch", result.errors[0])

    def test_distinct_sqlite_layouts_share_semantic_payload_and_replay(self):
        original = LearningLibrary.__init__

        def initialize(library, path):
            with closing(sqlite3.connect(path)) as conn:
                conn.execute("PRAGMA page_size=8192")
                conn.execute("VACUUM")
            original(library, path)

        with patch.object(LearningLibrary, "__init__", initialize):
            run_instrumented_experiment(self.dir, FeedRequestV1(33, "lineage"))
        second = compile_run_bundle(self.dir)
        self.assertTrue(verify_run_bundle(self.dir).valid)
        page_sizes = []
        for folder in (self.sealed, self.dir):
            uri = (folder / "v1/fixed-library.sqlite3").as_uri() + "?mode=ro&immutable=1"
            with closing(sqlite3.connect(uri, uri=True)) as db:
                page_sizes.append(db.execute("PRAGMA page_size").fetchone()[0])
        self.assertNotEqual(*page_sizes)
        self.assertEqual(page_sizes[1], 8192)
        for path in ("v1/fixed-library.sqlite3", "v1/manifest.json", "observation/events.jsonl",
                     "observation/trace.jsonl.gz", "run-bundle.json"):
            self.assertNotEqual((self.sealed / path).read_bytes(), (self.dir / path).read_bytes(), path)
        self.assertEqual(read(self.sealed / "canonical-payload.json")["payload"]["sqlite"],
                         read(self.dir / "canonical-payload.json")["payload"]["sqlite"])
        self.assertEqual(second.replay_checksum, self.manifest["replay_checksum"])
        self.assertEqual(second.canonical_payload_sha256, self.manifest["canonical_payload_sha256"])
        self.assertEqual((self.sealed / "canonical-payload.json").read_bytes(),
                         (self.dir / "canonical-payload.json").read_bytes())

    def test_rehashed_comment_line_is_not_executable(self):
        shutil.copytree(self.sealed, self.dir)
        trace = self.dir / "observation/trace.jsonl.gz"
        inventory_path = self.dir / "observation/source-inventory.json"
        inventory = read(inventory_path)
        source = next(f for f in inventory["files"] if f["path"].endswith("/source_refs.py"))
        src = (self.dir / "source" / source["path"]).read_text().splitlines()
        comment = next(i for i,line in enumerate(src, 1) if line.startswith("# "))
        lines = gzip.decompress(trace.read_bytes()).splitlines(keepends=True)
        pulse = json.loads(lines[-1])
        pulse.update(path=source["path"], line=comment, file_sha256=source["file_sha256"])
        del pulse["trace_hash"]
        pulse["trace_hash"] = canonical_sha256(pulse)
        lines[-1] = canonical_json_bytes(pulse) + b"\n"
        raw = b"".join(lines)
        with trace.open("wb") as stream, gzip.GzipFile(fileobj=stream, filename="", mode="wb", compresslevel=1, mtime=0) as writer:
            writer.write(raw)
        anchor = inventory["trace_anchor"]
        anchor.update(final_head=pulse["trace_hash"], jsonl_sha256=hashlib.sha256(raw).hexdigest(),
                      gzip_sha256=hashlib.sha256(trace.read_bytes()).hexdigest())
        write(inventory_path, inventory)
        self.assertTrue(verify_trace(trace, inventory))
        canonical = read(self.dir / "canonical-payload.json")
        canonical["payload"]["trace_anchor"] = projected_trace_anchor(self.dir, lines)
        canonical["payload_sha256"] = canonical_sha256(canonical["payload"])
        write(self.dir / "canonical-payload.json", canonical)
        manifest = read(self.dir / "run-bundle.json")
        manifest.update(trace_chain_head=anchor["final_head"], canonical_payload_sha256=canonical["payload_sha256"])
        refresh(self.dir, manifest)
        result = verify_run_bundle(self.dir)
        self.assertFalse(result.valid)
        self.assertIn("executable line", result.errors[0])

    def test_publication_validates_pinned_identities_at_each_boundary(self):
        # Inject an observed inode change without scheduling concurrent filesystem writers.
        other = self.dir.parent / "other-version"
        other.touch()
        changed = other.stat()
        actual_stat = os.stat
        for target, boundary in (("experiment-report.json", "_derive"), ("ROOT", "_file_entries"),
                                 ("source", "_publish"), ("experiment-report.json", "_publish")):
            with self.subTest(target=target, boundary=boundary):
                self.dir = other.parent / (target + boundary)
                shutil.copytree(self.inputs, self.dir)
                crossed = False
                observed = False
                action = getattr(bundle, boundary)

                def checkpoint(*args, **kwargs):
                    nonlocal crossed
                    result = action(*args, **kwargs)
                    if boundary != "_publish" or any(str(a).endswith("run-bundle.json") for a in args):
                        crossed = True
                    return result

                def version(path, *args, **kwargs):
                    nonlocal observed
                    if crossed and ((target == "ROOT" and path == self.dir)
                                    or (target != "ROOT" and path == target and kwargs.get("dir_fd") is not None)):
                        observed = True
                        return changed
                    return actual_stat(path, *args, **kwargs)

                with patch.object(bundle, boundary, checkpoint), patch.object(os, "stat", version):
                    with self.assertRaises(ValueError):
                        compile_run_bundle(self.dir)
                self.assertTrue(observed, "compiler did not inspect the pinned identity at publication")
                self.assertFalse((self.dir / "run-bundle.json").exists())
                self.assertTrue(other.is_file())
                shutil.rmtree(self.dir)

    def test_rotated_directories_preserve_the_replacement_and_its_files(self):
        # A regular directory rotation is enough to exercise both inode identity and cleanup ownership.
        for name in ("bundle", "source"):
            with self.subTest(name=name):
                root = self.dir.parent / name
                shutil.copytree(self.inputs, root)
                selected = root if name == "bundle" else root / "source"
                saved = self.dir.parent / ("previous-" + name)
                action = bundle._publish

                def rotate(stage_fd, root_fd, entry, **options):
                    action(stage_fd, root_fd, entry, **options)
                    if entry == "run-bundle.json":
                        selected.rename(saved)
                        selected.mkdir()
                        (selected / "owner.txt").write_text("new version")

                with patch.object(bundle, "_publish", rotate), self.assertRaises(ValueError):
                    compile_run_bundle(root)
                self.assertEqual(list(selected.iterdir()), [selected / "owner.txt"])
                self.assertEqual((selected / "owner.txt").read_text(), "new version")
                self.assertFalse((root / "run-bundle.json").exists())
                self.assertFalse((saved / "run-bundle.json").exists())

    def test_atomic_input_refresh_is_preserved_and_prevents_publication(self):
        shutil.copytree(self.inputs, self.dir)
        report = self.dir / "v1/experiment-report.json"
        next_version = self.dir.parent / "updated-report.json"
        next_version.write_bytes(report.read_bytes())
        replacement = next_version.stat()
        inventory = bundle._file_entries

        def refresh_input(stage, sources):
            entries = inventory(stage, sources)
            next_version.replace(report)
            return entries

        with patch.object(bundle, "_file_entries", refresh_input), self.assertRaises(ValueError):
            compile_run_bundle(self.dir)
        self.assertTrue(os.path.samestat(report.stat(), replacement))
        self.assertEqual(set(p.name for p in self.dir.iterdir()), {"v1", "compat", "observation"})

    def test_exclusive_directory_publication_requires_kernel_support(self):
        with patch.object(os, "rename", side_effect=AssertionError("unexpected replacement fallback")):
            for platform, error in (("other", "exclusive directory publication is unsupported"),
                                    ("linux", "exclusive directory publication requires libc.renameat2"),
                                    ("darwin", "exclusive directory publication requires libc.renameatx_np")):
                with self.subTest(platform=platform), patch.object(bundle.sys, "platform", platform), \
                        patch.object(bundle.ctypes, "CDLL", return_value=object()):
                    with self.assertRaisesRegex(ValueError, error):
                        compile_run_bundle(self.dir)

    def test_exclusive_publication_preserves_concurrent_empty_directory(self):
        shutil.copytree(self.inputs, self.dir)
        action = bundle._publish
        competing = self.dir / "schemas"
        created = None

        def reserve(stage_fd, root_fd, entry, **options):
            nonlocal created
            if entry == "schemas":
                competing.mkdir()
                created = competing.stat()
            action(stage_fd, root_fd, entry, **options)

        with patch.object(bundle, "_publish", reserve), self.assertRaises(ValueError):
            compile_run_bundle(self.dir)
        self.assertTrue(os.path.samestat(competing.stat(), created))
        self.assertEqual(list(competing.iterdir()), [])
        self.assertEqual({p.name for p in self.dir.iterdir()}, {"v1", "compat", "observation", "schemas"})

    def test_ctime_only_change_preserves_the_validated_byte_revision(self):
        shutil.copytree(self.inputs, self.dir)
        original = self.dir / "v1/experiment-report.json"
        alias = self.dir.parent / "same-inode"
        derive = bundle._derive

        def metadata_update(*args):
            result = derive(*args)
            os.link(original, alias)
            alias.unlink()
            return result

        with patch.object(bundle, "_derive", metadata_update):
            compiled = compile_run_bundle(self.dir)
        self.assertTrue(verify_run_bundle(self.dir).valid)
        self.assertEqual(compiled.canonical_payload_sha256, self.manifest["canonical_payload_sha256"])

    def test_caller_root_is_checked_after_the_complete_seal_sweep(self):
        shutil.copytree(self.inputs, self.dir)
        original = self.dir.parent / "original"
        check = bundle._PinnedRun.check
        rotated = False

        def rotate_after_sweep(live):
            nonlocal rotated
            check(live)
            if not rotated and (self.dir / "run-bundle.json").exists():
                rotated = True
                self.dir.rename(original)
                self.dir.mkdir()
                (self.dir / "owner.txt").write_bytes(b"replacement")

        with patch.object(bundle._PinnedRun, "check", rotate_after_sweep), self.assertRaises(ValueError):
            compile_run_bundle(self.dir)
        self.assertTrue(rotated)
        self.assertEqual((self.dir / "owner.txt").read_bytes(), b"replacement")
        self.assertEqual({p.name for p in original.iterdir()}, {"v1", "compat", "observation"})

    def test_seal_sweep_excludes_cooperating_writers_and_verifiers(self):
        shutil.copytree(self.inputs, self.dir)
        check = bundle._PinnedRun.check
        writes, reads = [], []
        report = self.dir / "v1/experiment-report.json"
        leaf = self.dir / "source/src/ancestral_forge/trial.py"

        def mutate():
            report.write_bytes(b"changed in place")
            leaf.rename(self.dir.parent / "original-source")
            leaf.write_bytes(b"replacement")

        def after_sweep(live):
            check(live)
            if (self.dir / "run-bundle.json").is_file():
                reads.append(verify_run_bundle(self.dir))
                writes.append(try_bundle_write(self.dir, mutate))

        with patch.object(bundle._PinnedRun, "check", after_sweep):
            manifest = compile_run_bundle(self.dir)

        self.assertEqual(writes, [False], "writer entered after the final sweep")
        self.assertEqual(len(reads), 1)
        self.assertFalse(reads[0].valid)
        self.assertEqual(reads[0].errors, ("run directory is in use",))
        verified = verify_run_bundle(self.dir)
        self.assertTrue(verified.valid, verified.errors)
        self.assertEqual(verified.canonical_payload_sha256, manifest.canonical_payload_sha256)

    def test_stage_and_recovery_cleanup_exclude_writers_until_rmdir(self):
        shutil.copytree(self.inputs, self.dir)
        rmdir = os.rmdir
        public = self.dir.stat()
        writes = []

        def replace_before_removal(name, *, dir_fd=None):
            if (name.startswith(".forge-quarantine-") and dir_fd is not None
                    and os.path.samestat(os.fstat(dir_fd), public)):
                path = self.dir / name

                def mutate():
                    path.rename(self.dir.parent / name)
                    path.mkdir()

                writes.append(try_bundle_write(self.dir, mutate))
            return rmdir(name, dir_fd=dir_fd)

        def fail_before_seal(stage_fd, root_fd, name, **options):
            if name == "run-bundle.json":
                raise ValueError("injected pre-seal failure")
            publish(stage_fd, root_fd, name, **options)

        publish = bundle._publish
        with patch.object(bundle, "_publish", fail_before_seal), patch.object(os, "rmdir", replace_before_removal), \
                self.assertRaisesRegex(ValueError, "injected pre-seal failure"):
            compile_run_bundle(self.dir)
        self.assertEqual(writes, [False, False], "writer entered before stage or recovery rmdir")
        self.assertEqual({p.name for p in self.dir.iterdir()}, {"v1", "compat", "observation"})

    def test_stage_and_recovery_mkdir_to_open_exclude_writers(self):
        shutil.copytree(self.inputs, self.dir)
        mkdir, publish = os.mkdir, bundle._publish
        writes = []

        def replace_before_open(name, mode=0o777, *, dir_fd=None):
            mkdir(name, mode, dir_fd=dir_fd)
            if name.startswith((".forge-stage-", ".forge-recovery-")):
                path = self.dir / name

                def mutate():
                    path.rename(self.dir.parent / name)
                    mkdir(path, mode)

                writes.append((name.split("-")[1], try_bundle_write(self.dir, mutate)))

        def fail_before_seal(stage_fd, root_fd, name, **options):
            if name == "run-bundle.json":
                raise ValueError("injected pre-seal failure")
            publish(stage_fd, root_fd, name, **options)

        with patch.object(bundle, "_publish", fail_before_seal), patch.object(os, "mkdir", replace_before_open), \
                self.assertRaisesRegex(ValueError, "injected pre-seal failure"):
            compile_run_bundle(self.dir)
        self.assertEqual(writes, [("stage", False), ("recovery", False)])
        self.assertEqual({p.name for p in self.dir.iterdir()}, {"v1", "compat", "observation"})

    def test_verifier_holds_shared_lock_during_evidence_reads_on_read_only_root(self):
        shutil.copytree(self.sealed, self.dir)
        self.dir.chmod(0o555)
        self.addCleanup(self.dir.chmod, 0o755)
        derive = bundle._derive
        writes, shared_locks = [], []
        report = self.dir / "v1/experiment-report.json"

        def after_derive(*args):
            result = derive(*args)
            fd = os.open(self.dir, os.O_RDONLY | os.O_DIRECTORY)
            try:
                fcntl.flock(fd, fcntl.LOCK_SH | fcntl.LOCK_NB)
                shared_locks.append(True)
            finally:
                os.close(fd)
            writes.append(try_bundle_write(self.dir, lambda: report.write_bytes(b"changed in place")))
            return result

        with patch.object(bundle, "_derive", after_derive):
            verified = verify_run_bundle(self.dir)
        self.assertEqual(writes, [False], "writer entered after semantic evidence was reconstructed")
        self.assertEqual(shared_locks, [True])
        self.assertTrue(verified.valid, verified.errors)
        self.assertTrue(try_bundle_write(self.dir, lambda: None))

    @contextmanager
    def assert_releases_inherited_lock(self, mode):
        """Keep an idle child holding the root fd through the parent's lock probe."""
        flock = fcntl.flock
        read_fd, write_fd = os.pipe()
        child = None

        def fork_after_lock(fd, operation):
            nonlocal child
            flock(fd, operation)
            if operation == (mode | fcntl.LOCK_NB):
                self.assertIsNone(child)
                child = os.fork()
                if child == 0:
                    try:
                        os.close(write_fd)
                        os.read(read_fd, 1)
                    finally:
                        os._exit(0)

        try:
            with patch.object(fcntl, "flock", fork_after_lock):
                yield
            self.assertIsNotNone(child, "API never acquired the expected root lock")
            acquired = try_bundle_write(self.dir, lambda: None)
            finished, _ = os.waitpid(child, os.WNOHANG)
            if finished:
                child = None
                self.fail("fork child exited before the independent lock probe finished")
            self.assertTrue(acquired, "idle child retained the root lock after the API returned")
        finally:
            os.close(read_fd)
            os.close(write_fd)
            if child is not None:
                os.waitpid(child, 0)

    def test_verifier_releases_inherited_shared_lock(self):
        shutil.copytree(self.sealed, self.dir)
        with self.assert_releases_inherited_lock(fcntl.LOCK_SH):
            result = verify_run_bundle(self.dir)
            self.assertTrue(result.valid, result.errors)

    def test_root_check_failure_releases_inherited_lock(self):
        self.dir.mkdir()
        with self.assert_releases_inherited_lock(fcntl.LOCK_SH), \
                patch.object(bundle, "_check_root", side_effect=ValueError("injected root check failure")):
            result = verify_run_bundle(self.dir)
            self.assertEqual(result.errors, ("injected root check failure",))

    def test_compiler_releases_inherited_exclusive_lock_after_rollback(self):
        shutil.copytree(self.inputs, self.dir)
        publish = bundle._publish

        def stop_before_seal(stage_fd, root_fd, name, **options):
            if name == "run-bundle.json":
                raise ValueError("injected pre-seal failure")
            publish(stage_fd, root_fd, name, **options)

        with self.assert_releases_inherited_lock(fcntl.LOCK_EX), patch.object(bundle, "_publish", stop_before_seal):
            with self.assertRaisesRegex(ValueError, "injected pre-seal failure"):
                compile_run_bundle(self.dir)
            self.assertEqual({p.name for p in self.dir.iterdir()}, {"v1", "compat", "observation"})

    def test_compiler_returns_verified_seal_after_inherited_lock_release(self):
        shutil.copytree(self.inputs, self.dir)
        flock = fcntl.flock
        unlocked = []

        def report_late_error(fd, operation):
            flock(fd, operation)
            if operation == fcntl.LOCK_UN:
                unlocked.append(fd)
                raise OSError("injected error after unlock")

        with patch.object(fcntl, "flock", report_late_error), self.assert_releases_inherited_lock(fcntl.LOCK_EX):
            manifest = compile_run_bundle(self.dir)
        self.assertEqual(len(unlocked), 1)
        result = verify_run_bundle(self.dir)
        self.assertTrue(result.valid, result.errors)
        self.assertEqual(result.canonical_payload_sha256, manifest.canonical_payload_sha256)

    def test_releasing_descriptor_pins_cannot_turn_a_verified_seal_into_failure(self):
        shutil.copytree(self.inputs, self.dir)
        before = {p.relative_to(self.dir): (p.read_bytes(), p.stat().st_mtime_ns)
                  for p in self.dir.rglob("*") if p.is_file()}
        close = os.close
        closed = []

        def release(fd):
            close(fd)
            if (self.dir / "run-bundle.json").is_file():
                closed.append(fd)
                if len(closed) <= 2:
                    raise OSError("injected descriptor release error")

        with patch.object(os, "close", release):
            result = compile_run_bundle(self.dir)
        self.assertGreater(len(closed), 2)
        self.assertEqual(len(closed), len(set(closed)))
        self.assertEqual(canonical_json_bytes(asdict(result)), canonical_json_bytes(read(self.dir / "run-bundle.json")))
        self.assertTrue(verify_run_bundle(self.dir).valid)
        self.assertEqual(before, {p: ((self.dir / p).read_bytes(), (self.dir / p).stat().st_mtime_ns)
                                  for p in before})

    def test_staged_write_error_prevents_publishing_a_seal(self):
        shutil.copytree(self.inputs, self.dir)
        with patch.object(os, "fsync", side_effect=OSError("injected staged write error")), \
                self.assertRaisesRegex(ValueError, "injected staged write error"):
            compile_run_bundle(self.dir)
        self.assertEqual({p.name for p in self.dir.iterdir()}, {"v1", "compat", "observation"})

    def test_cleanup_acquires_the_named_object_before_removing_it(self):
        for entry in ("claims.json", "source"):
            with self.subTest(entry=entry):
                root = self.dir.parent / ("fixture-" + entry)
                shutil.copytree(self.inputs, root)
                # Interpose at the exclusive ownership transfer. Ordinary entries rotate before it.
                claim = getattr(bundle, "_claim_for_cleanup", None)
                publish = bundle._publish
                swapped = False

                def fail_at_seal(stage_fd, root_fd, name, **options):
                    if name == "run-bundle.json":
                        raise ValueError("injected pre-seal failure")
                    publish(stage_fd, root_fd, name, **options)

                def rotate(parent, name, *args, **kwargs):
                    nonlocal swapped
                    if not swapped and name == entry and os.path.samestat(root.stat(), os.fstat(parent)):
                        swapped = True
                        selected = root / entry
                        selected.rename(root.parent / ("previous-" + entry))
                        if entry == "source":
                            selected.mkdir()
                            (selected / "owner.txt").write_bytes(b"replacement")
                        else:
                            selected.write_bytes(b"replacement")
                    return claim(parent, name, *args, **kwargs)

                with patch.object(bundle, "_publish", fail_at_seal), \
                        patch.object(bundle, "_claim_for_cleanup", rotate, create=True), self.assertRaises(ValueError):
                    compile_run_bundle(root)
                self.assertTrue(swapped)
                marker = root / "source/owner.txt" if entry == "source" else root / entry
                self.assertEqual(marker.read_bytes(), b"replacement")
                self.assertEqual({p.name for p in root.iterdir()}, {"v1", "compat", "observation", entry})

    def test_rotated_private_stage_preserves_replacement_at_cleanup(self):
        shutil.copytree(self.inputs, self.dir)
        claim = getattr(bundle, "_claim_for_cleanup", None)
        replacement = None

        def rotate(parent, name, *args, **kwargs):
            nonlocal replacement
            if replacement is None and name.startswith(".forge-stage-"):
                replacement = self.dir / name
                replacement.rename(self.dir.parent / "original-stage")
                replacement.mkdir()
                (replacement / "owner.txt").write_bytes(b"replacement")
            return claim(parent, name, *args, **kwargs)

        with patch.object(bundle, "_claim_for_cleanup", rotate, create=True), self.assertRaises(ValueError):
            compile_run_bundle(self.dir)
        self.assertIsNotNone(replacement)
        self.assertEqual((replacement / "owner.txt").read_bytes(), b"replacement")
        self.assertEqual({p.name for p in self.dir.iterdir()}, {"v1", "compat", "observation", replacement.name})

    def test_private_stage_requires_only_a_writable_run(self):
        parent = self.dir.parent / "parent"
        parent.mkdir()
        root = parent / "run"
        shutil.copytree(self.inputs, root)
        sample = self.dir.parent / "sample"
        sample.mkdir()
        (sample / "file").touch()
        parent.chmod(0o555)
        self.addCleanup(parent.chmod, 0o755)
        derive = bundle._derive

        def inspect(*args):
            self.assertEqual(list(parent.iterdir()), [root])
            stage, = root.glob(".forge-stage-*")
            self.assertEqual(stage.stat().st_mode & 0o077, 0)
            return derive(*args)

        with patch.object(bundle, "_derive", inspect):
            compile_run_bundle(root)
        self.assertTrue(verify_run_bundle(root).valid)
        self.assertEqual(list(parent.iterdir()), [root])
        self.assertEqual((root / "source").stat().st_mode & 0o777, sample.stat().st_mode & 0o777)
        self.assertEqual((root / "claims.json").stat().st_mode & 0o777, (sample / "file").stat().st_mode & 0o777)

    def test_rollback_unlinks_generated_files_only_in_private_directories(self):
        shutil.copytree(self.inputs, self.dir)
        unlink = os.unlink
        publish = bundle._publish
        public = self.dir.stat()
        unsafe = []

        def observe_unlink(name, *, dir_fd=None):
            if dir_fd is not None and os.path.samestat(public, os.fstat(dir_fd)):
                unsafe.append(name)
            return unlink(name, dir_fd=dir_fd)

        def stop(stage_fd, root_fd, name, **options):
            if name == "run-bundle.json":
                raise ValueError("stop before seal")
            publish(stage_fd, root_fd, name, **options)

        with patch.object(bundle, "_publish", stop), patch.object(os, "unlink", observe_unlink), self.assertRaises(ValueError):
            compile_run_bundle(self.dir)
        self.assertEqual(unsafe, [])
        self.assertEqual({p.name for p in self.dir.iterdir()}, {"v1", "compat", "observation"})

    def test_occupied_restore_name_preserves_both_versions(self):
        shutil.copytree(self.inputs, self.dir)
        publish = bundle._publish
        restore = bundle._restore_claim
        selected = self.dir / "claims.json"

        def stop(stage_fd, root_fd, name, **options):
            if name == "run-bundle.json":
                selected.rename(self.dir.parent / "previous-claims")
                selected.write_bytes(b"first replacement")
                raise ValueError("stop before seal")
            publish(stage_fd, root_fd, name, **options)

        def reserve(parent, quarantine, name, kernel, destination):
            if name == "claims.json" and os.path.samestat(os.fstat(parent), self.dir.stat()):
                selected.write_bytes(b"second replacement")
            restore(parent, quarantine, name, kernel, destination)

        with patch.object(bundle, "_publish", stop), patch.object(bundle, "_restore_claim", reserve), \
                self.assertRaisesRegex(ValueError, "preserved replacements") as failure:
            compile_run_bundle(self.dir)
        self.assertEqual(selected.read_bytes(), b"second replacement")
        recovery, = self.dir.glob(".forge-recovery-*")
        first, = recovery.iterdir()
        self.assertEqual(first.read_bytes(), b"first replacement")
        self.assertIn(recovery.name, str(failure.exception))
        self.assertIn(first.name, str(failure.exception))
        self.assertEqual({p.name for p in self.dir.iterdir()}, {"v1", "compat", "observation", "claims.json", recovery.name})
