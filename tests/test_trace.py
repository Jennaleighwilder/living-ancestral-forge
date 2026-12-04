import gzip
import hashlib
import io
import json
import os
import sys
import tempfile
import unittest
from dataclasses import asdict
from pathlib import Path
from unittest.mock import patch

from ancestral_forge.events import ForgeEventType, HashChainEventRecorder
from ancestral_forge.experiment import _fixtures
from ancestral_forge.hidden_gate import emit_event
from ancestral_forge.instrumented import run_instrumented_experiment
from ancestral_forge.run_contracts import FeedRequestV1, RunEnvelopeV1, canonical_json_bytes
from ancestral_forge.source_inventory import resolve_source, verify_source_inventory
from ancestral_forge.source_refs import REPOSITORY_ROOT, _source_index, source_ref_for
from ancestral_forge.trace import LineTraceCollector, verify_trace
from tests.test_events import example_payload
from tests.test_instrumentation import assert_v1_parity


REQUEST = FeedRequestV1(33, "lineage")
FIELDS = {"schema", "seq", "run_id", "phase", "event_id", "caused_by", "path", "line",
          "file_sha256", "heldout_commitment_sha256", "prev_hash", "trace_hash"}


class TraceTests(unittest.TestCase):
    def test_first_public_snapshot_withholds_fixture_definition_until_sealed_export(self):
        span = source_ref_for(_fixtures)
        lines = (REPOSITORY_ROOT / span.path).read_text().splitlines()
        sensitive = {i for i, line in enumerate(lines, 1) if "EvaluationCase(" in line
                     and any(s in line for s in ("middle-", "equality"))}
        self.assertEqual(len(sensitive), 8)
        collector = None
        opened = []
        make = LineTraceCollector.__init__
        emit = HashChainEventRecorder.emit
        def capture(instance, *args, **kwargs):
            nonlocal collector
            make(instance, *args, **kwargs)
            collector = instance
        def observe(recorder, kind, *args):
            event = emit(recorder, kind, *args)
            if kind == "run.opened":
                opened.append({r.line for r in collector.public_records() if r.path == span.path})
            return event
        with patch.object(LineTraceCollector, "__init__", capture), patch.object(HashChainEventRecorder, "emit", observe):
            run = run_instrumented_experiment(self.root / "run", REQUEST)
        self.assertEqual(len(opened), 1)
        self.assertFalse(sensitive & opened[0])
        with gzip.open(run.trace_path, "rt") as stream:
            exact = {r["line"] for r in map(json.loads, stream) if r["path"] == span.path}
        self.assertTrue(sensitive <= exact)

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()

    def test_real_run_cold_warm_determinism_closed_wire_and_v1_parity(self):
        _source_index.cache_clear()
        cold = run_instrumented_experiment(self.root / "cold", REQUEST)
        warm = run_instrumented_experiment(self.root / "warm", REQUEST)
        off = run_instrumented_experiment(self.root / "off", REQUEST, False)
        self.assertIsNone(off.trace_path)
        self.assertIsNone(off.source_inventory_path)
        self.assertEqual(cold.trace_path, cold.output_dir / "observation/trace.jsonl.gz")
        self.assertEqual(cold.source_inventory_path, cold.output_dir / "observation/source-inventory.json")
        self.assertEqual(cold.trace_path.read_bytes(), warm.trace_path.read_bytes())
        self.assertEqual(cold.source_inventory_path.read_bytes(), warm.source_inventory_path.read_bytes())
        self.assertEqual(cold.trace_path.read_bytes()[3:8], bytes(5))  # no filename and zero mtime
        reference = REPOSITORY_ROOT / "artifacts/evolution-one-reference-20261202"
        for run in (cold, off):
            assert_v1_parity(self, reference, run.v1_dir)
        common = {p.relative_to(off.output_dir) for p in off.output_dir.rglob("*") if p.is_file()}
        enabled = {p.relative_to(cold.output_dir) for p in cold.output_dir.rglob("*") if p.is_file()}
        self.assertEqual(enabled - common, {Path("observation/trace.jsonl.gz"), Path("observation/source-inventory.json")})
        for name in common:
            self.assertEqual((off.output_dir / name).read_bytes(), (cold.output_dir / name).read_bytes())
        inventory = json.loads(cold.source_inventory_path.read_bytes())
        self.assertTrue(verify_source_inventory(inventory, REPOSITORY_ROOT))
        self.assertEqual(inventory["trace_anchor"], {
            "run_id": cold.run_id, "record_count": cold.trace_count, "final_head": cold.trace_chain_head,
            "jsonl_sha256": hashlib.sha256(gzip.decompress(cold.trace_path.read_bytes())).hexdigest(),
            "gzip_sha256": hashlib.sha256(cold.trace_path.read_bytes()).hexdigest(),
        })
        self.assertTrue(verify_trace(cold.trace_path, inventory))
        excluded = source_ref_for(_source_index.__wrapped__)
        self.assertEqual(inventory["exclusions"], [dict(asdict(excluded), reason="process_cached_source_index")])
        sources = {entry["path"]:entry["file_sha256"] for entry in inventory["files"]}
        contexts = {e.event_id:e for e in cold.events}
        visited = set()
        used_sources = set()
        source_ref_lines = set()
        previous = "0" * 64
        with gzip.open(cold.trace_path, "rb") as stream:
            for i, raw in enumerate(stream):
                row = json.loads(raw)
                self.assertEqual(set(row), FIELDS)
                self.assertEqual(raw, canonical_json_bytes(row) + b"\n")
                self.assertEqual(row["seq"], i)
                self.assertEqual(row["run_id"], cold.run_id)
                self.assertEqual(row["prev_hash"], previous)
                self.assertIsNone(row["heldout_commitment_sha256"])
                self.assertTrue(row["path"].startswith("src/ancestral_forge/"))
                self.assertEqual(sources[row["path"]], row["file_sha256"])
                used_sources.add(row["path"])
                if row["event_id"] is None:
                    self.assertIsNone(row["phase"])
                    self.assertIsNone(row["caused_by"])
                else:
                    event = contexts[row["event_id"]]
                    self.assertEqual(row["phase"], event.event_type.value.split(".")[0])
                    self.assertEqual(row["caused_by"], event.caused_by)
                    visited.add((event.event_type.value, row["path"]))
                if row["path"] == excluded.path:
                    self.assertFalse(excluded.start_line <= row["line"] <= excluded.end_line)
                    source_ref_lines.add(row["line"])
                previous = row.pop("trace_hash")
                self.assertEqual(previous, hashlib.sha256(canonical_json_bytes(row)).hexdigest())
        self.assertEqual(previous, cold.trace_chain_head)
        self.assertEqual(i + 1, cold.trace_count)
        self.assertEqual(used_sources, set(sources))
        for path in ("events.py", "source_refs.py", "trial.py", "rollback.py"):
            self.assertIn("src/ancestral_forge/" + path, used_sources)
        self.assertIn(("hidden.access_consumed", "src/ancestral_forge/evaluation.py"), visited)
        resolver = source_ref_for(source_ref_for)
        self.assertTrue(source_ref_lines.intersection(range(resolver.start_line, resolver.end_line + 1)))

    def test_commitment_only_view_until_same_run_seals_and_filtering(self):
        envelope = RunEnvelopeV1(REQUEST)
        recorder = HashChainEventRecorder(envelope)
        collector = LineTraceCollector(envelope.run_id, recorder, root=self.root)
        package = self.root / "src/ancestral_forge"
        package.mkdir(parents=True)
        domain = package / "probe.py"
        domain.write_text(
            "def probe(callback):\n"
            "    token = 'private local token'\n"
            "    try:\n"
            "        callback()\n"
            "    except RuntimeError as err:\n"
            "        token = str(err) + environment.get('PRIVATE_TEST_ENV', '') + private_global\n"
            "    return token\n"
        )
        outsider = self.root / "outsider.py"
        outsider.write_text("def outsider():\n    raise RuntimeError('private exception')\n")
        alias = package / "alias.py"
        alias.symlink_to(outsider)
        def load_function(path, name):
            namespace = {"environment": os.environ, "private_global": "private global token"}
            exec(compile(path.read_bytes(), str(path), "exec"), namespace)
            return namespace[name]
        probe = load_function(domain, "probe")
        outside = load_function(alias, "outsider")
        cause = None
        def emit(kind, **payload):
            nonlocal cause
            cause = recorder.emit(ForgeEventType(kind), example_payload(kind, **payload), [], cause, _fixtures).event_id
        access = dict(trial_id="trial", child_id="child", fixture_pack_id="pack",
                      access_count=1, heldout_commitment_sha256="a"*64)
        emit("run.opened")
        collector.run(probe, outside)
        emit("hidden.access_consumed", **access)
        with patch.dict(os.environ, PRIVATE_TEST_ENV="private environment value"):
            collector.run(probe, outside)
        active = collector.public_records()
        hidden = [asdict(row) for row in active if row.event_id == cause]
        self.assertEqual(len(hidden), 6)
        for row in hidden:
            self.assertEqual([row[k] for k in ("path", "line", "file_sha256")], [None]*3)
            self.assertEqual(row["heldout_commitment_sha256"], "a"*64)
        wire = canonical_json_bytes([asdict(row) for row in active])
        for forbidden in (str(self.root), "private local token", "private environment value",
                          "private exception", "private global token", "outsider.py", "alias.py"):
            self.assertNotIn(forbidden.encode(), wire)
        emit("hidden.suite.passed", **access)
        collector.run(probe, outside)
        self.assertEqual([row.path for row in collector.public_records()][6:12], [None]*6)
        with self.assertRaises(ValueError):
            collector.export(self.root)
        emit("manifest.sealed")
        anchor = collector.export(self.root)
        trace = self.root / "trace.jsonl.gz"
        rows = [json.loads(line) for line in gzip.decompress(trace.read_bytes()).splitlines()]
        self.assertEqual([(r["path"], r["line"]) for r in rows[6:12]],
                         [("src/ancestral_forge/probe.py", n) for n in (2, 3, 4, 5, 6, 7)])
        inventory = json.loads((self.root / "source-inventory.json").read_bytes())
        def check():
            return verify_trace(trace, inventory)
        self.assertTrue(check())
        self.assertEqual(asdict(anchor), inventory["trace_anchor"])
        invalid = dict(inventory, trace_anchor={**inventory["trace_anchor"], "extra": 5})
        self.assertFalse(verify_source_inventory(invalid, self.root))
        self.assertFalse(verify_trace(trace, invalid))
        self.assertFalse(verify_trace(trace, inventory, run_id="sha256:" + "0"*64,
                                     expected_head=anchor.final_head, expected_count=anchor.record_count))
        original = [canonical_json_bytes(row) + b"\n" for row in rows]
        for variant in (original[:-1], original[::-1], [b" " + original[0], *original[1:]],
                        [original[0].replace(b'"line":2', b'"line":2,"extra":true'), *original[1:]],
                        [original[0].replace(rows[0]["file_sha256"].encode(), b"0"*64), *original[1:]]):
            trace.write_bytes(gzip.compress(b"".join(variant), mtime=0))
            self.assertFalse(check())

        # Rebind the outer digests to demonstrate that wire/chain/source checks
        # themselves reject these edits even after a new valid gzip is supplied.
        for change in ({"seq": False}, {"extra": True}, {"path": str(domain)},
                       {"file_sha256": "0"*64}, {"line": 999}, {"phase": "unknown"},
                       {"run_id": "sha256:" + "0"*64}, {"prev_hash": "c"*64}):
            with self.subTest(change=change):
                row = dict(rows[0], **change)
                row.pop("trace_hash")
                row["trace_hash"] = hashlib.sha256(canonical_json_bytes(row)).hexdigest()
                raw = canonical_json_bytes(row) + b"\n"
                compressed = gzip.compress(raw, mtime=0)
                trace.write_bytes(compressed)
                forged = dict(inventory, trace_anchor=dict(
                    inventory["trace_anchor"], record_count=1, final_head=row["trace_hash"],
                    jsonl_sha256=hashlib.sha256(raw).hexdigest(),
                    gzip_sha256=hashlib.sha256(compressed).hexdigest(),
                ))
                self.assertFalse(verify_trace(trace, forged))

    def test_restores_prior_tracer_on_domain_and_verification_failures(self):
        target = self.root / "published"
        previous = sys.gettrace()
        def prior(frame, event, arg):
            return None
        try:
            sys.settrace(prior)
            with patch("ancestral_forge.instrumented._run_controlled_experiment", side_effect=RuntimeError("failure")):
                with self.assertRaises(RuntimeError):
                    run_instrumented_experiment(target, REQUEST)
            self.assertIs(sys.gettrace(), prior)
            with patch("ancestral_forge.trace.verify_trace", return_value=False):
                with self.assertRaises(ValueError):
                    run_instrumented_experiment(target, REQUEST)
            self.assertIs(sys.gettrace(), prior)
            self.assertEqual(list(self.root.iterdir()), [])
        finally:
            sys.settrace(previous)

    def test_live_observer_reads_do_not_become_domain_pulses(self):
        envelope = RunEnvelopeV1(REQUEST)
        def snapshot(poll):
            recorder = HashChainEventRecorder(envelope)
            collector = LineTraceCollector(envelope.run_id, recorder)
            def operation():
                _fixtures()
                if poll:
                    self.assertTrue(collector.public_records())
                _fixtures()
            collector.run(operation)
            return collector.public_records()
        self.assertEqual(snapshot(False), snapshot(True))

    def test_serialization_or_collector_failure_prevents_publication(self):
        target = self.root / "published"
        for dependency in ("ancestral_forge.trace.resolve_source", "ancestral_forge.trace.gzip.GzipFile"):
            with self.subTest(dependency=dependency), patch(dependency, side_effect=OSError("injected failure")):
                with self.assertRaises(OSError):
                    run_instrumented_experiment(target, REQUEST)
                self.assertEqual(list(self.root.iterdir()), [])

    def test_evaluator_resolution_error_prevents_publication(self):
        target = self.root / "published"
        def fail_for_evaluator(path, root):
            if Path(path) == root / "src/ancestral_forge/evaluation.py":
                raise ValueError("evaluation source unavailable")
            return resolve_source(path, root)
        with patch("ancestral_forge.trace.resolve_source", fail_for_evaluator):
            with self.assertRaisesRegex(ValueError, "evaluation source unavailable"):
                run_instrumented_experiment(target, REQUEST)
        self.assertEqual(list(self.root.iterdir()), [])

    def test_internal_alias_records_canonical_source_and_external_frames_are_ignored(self):
        envelope = RunEnvelopeV1(REQUEST)
        collector = LineTraceCollector(envelope.run_id, HashChainEventRecorder(envelope), root=self.root)
        package = self.root / "src/ancestral_forge"
        package.mkdir(parents=True)
        source = package / "original.py"
        source.write_text("def operation():\n    return 7\n")
        internal = package / "internal.py"
        internal.symlink_to(source)
        external = self.root / "external.py"
        external.write_text("def operation():\n    return 8\n")
        escape = package / "escape.py"
        escape.symlink_to(external)
        for path, expected in ((source, 7), (internal, 7), (external, 8), (escape, 8)):
            namespace = {}
            exec(compile(path.read_bytes(), str(path), "exec"), namespace)
            self.assertEqual(collector.run(namespace["operation"]), expected)
        rows = [(row.path, row.line, row.file_sha256) for row in collector.public_records()]
        self.assertEqual(rows, [("src/ancestral_forge/original.py", 2,
                                 hashlib.sha256(source.read_bytes()).hexdigest())] * 2)

    def test_positive_hidden_result_without_access_prevents_publication(self):
        target = self.root / "published"
        def omit_access(sink, kind, symbol, **kwargs):
            if kind != "hidden.access_consumed":
                emit_event(sink, kind, symbol, **kwargs)
        with patch("ancestral_forge.hidden_gate.emit_event", omit_access):
            with self.assertRaises(ValueError):
                run_instrumented_experiment(target, REQUEST)
        self.assertEqual(list(self.root.iterdir()), [])

    def test_zero_access_hidden_result_can_seal_without_consumption(self):
        envelope = RunEnvelopeV1(REQUEST)
        recorder = HashChainEventRecorder(envelope)
        collector = LineTraceCollector(envelope.run_id, recorder)
        opened = recorder.emit(ForgeEventType.RUN_OPENED, example_payload("run.opened"), [], None, _fixtures)
        collector.run(_fixtures)
        payload = dict(trial_id="trial", child_id="child", fixture_pack_id="pack", access_count=0,
                       heldout_commitment_sha256="a"*64)
        result = recorder.emit(ForgeEventType.HIDDEN_SUITE_FAILED, example_payload("hidden.suite.failed", **payload), [], opened.event_id, _fixtures)
        collector.run(_fixtures)
        recorder.emit(ForgeEventType.MANIFEST_SEALED, example_payload("manifest.sealed"), [], result.event_id, _fixtures)
        collector.export(self.root)
        inventory = json.loads((self.root / "source-inventory.json").read_bytes())
        self.assertTrue(verify_trace(self.root / "trace.jsonl.gz", inventory))

    def test_trailing_gzip_member_fails_with_recomputed_compressed_digest(self):
        result = run_instrumented_experiment(self.root / "published", REQUEST)
        inventory = json.loads(result.source_inventory_path.read_bytes())
        original = result.trace_path.read_bytes()
        self.assertTrue(verify_trace(result.trace_path, inventory))
        member = io.BytesIO()
        with gzip.GzipFile(filename="private-path.txt", fileobj=member, mode="wb", mtime=17):
            pass
        altered = original + member.getvalue()
        self.assertEqual(gzip.decompress(altered), gzip.decompress(original))
        result.trace_path.write_bytes(altered)
        inventory["trace_anchor"]["gzip_sha256"] = hashlib.sha256(altered).hexdigest()
        self.assertFalse(verify_trace(result.trace_path, inventory))

    def test_foreign_seal_and_mismatched_hidden_result_cannot_unlock(self):
        envelope = RunEnvelopeV1(REQUEST)
        recorder = HashChainEventRecorder(envelope)
        foreign_id = RunEnvelopeV1(FeedRequestV1(8, "fixed")).run_id
        collector = LineTraceCollector(foreign_id, recorder)
        recorder.emit(ForgeEventType.RUN_OPENED, example_payload("run.opened"), [], None, _fixtures)
        with self.assertRaises(ValueError):
            collector.run(_fixtures)
        payload = dict(trial_id="first", child_id="c", fixture_pack_id="p",
                       access_count=1, heldout_commitment_sha256="b"*64)
        for change in ({"trial_id": "second"}, {"child_id": "other"}, {"fixture_pack_id": "other"},
                       {"heldout_commitment_sha256": "c"*64}):
            with self.subTest(change=change):
                recorder = HashChainEventRecorder(envelope)
                collector = LineTraceCollector(envelope.run_id, recorder)
                opened = recorder.emit(ForgeEventType.RUN_OPENED, example_payload("run.opened"), [], None, _fixtures)
                collector.run(_fixtures)
                access = recorder.emit(ForgeEventType.HIDDEN_ACCESS_CONSUMED, payload, [], opened.event_id, _fixtures)
                collector.run(_fixtures)
                recorder.emit(ForgeEventType.HIDDEN_SUITE_PASSED, example_payload("hidden.suite.passed", **dict(payload, **change)), [], access.event_id, _fixtures)
                with self.assertRaises(ValueError):
                    collector.run(_fixtures)
                with self.assertRaises(ValueError):
                    collector.export(self.root)
                self.assertEqual(list(self.root.iterdir()), [])
