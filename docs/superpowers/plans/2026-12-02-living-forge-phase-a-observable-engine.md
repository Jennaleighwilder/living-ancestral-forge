# Living Ancestral Forge Phase A — Observable Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the existing Forge emit deterministic events, bounded source traces, commitments, replay state, and immutable run bundles without changing any experimental outcome.

**Architecture:** Add optional observer interfaces at orchestration boundaries and keep the observer return values outside all selection/admission decisions. Compile the unchanged V1 artifacts plus deterministic sidecars into a schema-validated bundle whose replay and compatibility projection can be verified independently.

**Tech Stack:** CPython 3.12 standard library, frozen dataclasses, Protocol, `sys.settrace`, AST/inspect source spans, JSON/JSONL, gzip, SQLite semantic export, SHA-256, `unittest`.

**Spec:** `docs/superpowers/specs/2026-12-02-living-ancestral-forge-design.md`

## Global Constraints

- Preserve every constraint in the master plan.
- Optional observation must not change ranking, case evaluation, hidden access count, rollback, storage, receipts, reports, or manifests.
- Event and trace payloads use relative POSIX paths, sorted-key compact JSON, preserved array order, LF endings, finite JSON values, and no timestamps or host identifiers.
- Active held-out fixtures and salts never enter provisional events or trace payloads.
- Unknown event types, missing source spans, broken hashes, and incomplete mappings are release failures.

## Review Focus

- Observer raises during an event append: domain work must fail closed before a misleading bundle is sealed; Task 3 tests this.
- Trace collector sees an unrelated file, environment value, exception local, or hidden fixture: it must discard it; Task 4 tests this.
- Same run with observation on/off diverges in a receipt, report, semantic SQLite export, or manifest: parity must fail; Task 6 tests this.
- Event records are reordered, duplicated, or rehashed after payload editing: bundle verification must reject them; Task 5 tests this.
- Source moved without updating recorded spans: source-closure verification must reject the stale reference; Tasks 2 and 5 test this.

---

### Task 1: Canonical Request, Held-Out Commitment, and V1 Parity Contracts

**Files:**
- Create: `src/ancestral_forge/run_contracts.py`
- Create: `src/ancestral_forge/heldout.py`
- Create: `src/ancestral_forge/parity.py`
- Create: `tests/test_run_contracts.py`
- Create: `tests/test_parity.py`
- Read: `src/ancestral_forge/resources/launch-study-v1.json`

**Interfaces:**
- Consumes: `canonical_sha256`, existing fixtures, `src/ancestral_forge/resources/launch-study-v1.json`.
- Produces: `FeedRequestV1(seed: int, narrative_focus: str)`, `RunEnvelopeV1`, `HeldOutCommitmentV1`, `commit_heldout(pack, salt)`, `disclose_heldout(commitment, pack, salt)`, `compare_v1_reports(reference, candidate) -> ParityResult`, and `python3 -m ancestral_forge.parity`.

`FeedRequestV1` accepts integer seeds `0..4294967295` (with `bool` rejected) and narrative focus `fixed`, `random`, or `lineage`. The seed-33 held-out salt is the registered 32-byte hex value in `launch-study-v1.json`; Task 1 must consume that value rather than duplicate it in source.

- [ ] **Step 1: Write failing contract tests**

Add tests named `test_feed_request_rejects_bool_out_of_range_seed_and_unknown_focus`, `test_commitment_uses_registered_domain_separator_and_32_byte_salt`, `test_disclosure_rejects_fixture_or_salt_change`, and `test_parity_compares_complete_canonical_report_bytes`. Assert the registered formula `SHA256("forge-heldout-v1\0" || salt || "\0" || canonical_fixture_json)` and literal seed-33 reference hashes.

- [ ] **Step 2: Run RED checks**

Run: `PYTHONPATH=src python3 -m unittest tests.test_run_contracts tests.test_parity -v`
Expected: imports fail because the modules do not exist.

- [ ] **Step 3: Implement the contracts and parity module command**

Add `python3 -m ancestral_forge.parity --reference PATH --candidate PATH`; it prints `PARITY=PASS` only when canonical bytes and SHA-256 match, otherwise prints deterministic field paths and exits nonzero.

- [ ] **Step 4: Run GREEN and reference checks**

Run: `PYTHONPATH=src python3 -m unittest tests.test_run_contracts tests.test_parity -v && PYTHONPATH=src python3 -m ancestral_forge.parity --reference artifacts/evolution-one-reference-20261202/experiment-report.json --candidate artifacts/evolution-one-reference-20261202/experiment-report.json`
Expected: tests pass and the command prints `PARITY=PASS`.

- [ ] **Step 5: Commit**

Commit: `feat: add canonical run and parity contracts`

### Task 2: Hash-Linked Domain Event Recorder and Mapping Registry

**Files:**
- Create: `src/ancestral_forge/events.py`
- Create: `src/ancestral_forge/source_refs.py`
- Create: `src/ancestral_forge/world_mapping.py`
- Create: `schemas/forge-event-v1.schema.json`
- Create: `schemas/cue-map-v1.schema.json`
- Create: `tests/test_events.py`
- Create: `tests/test_world_mapping.py`

**Interfaces:**
- Consumes: `RunEnvelopeV1`.
- Produces: `ForgeEventType`, `SourceRefV1`, `DomainEventV1`, `ForgeEventSink` Protocol, `NullEventSink`, `HashChainEventRecorder.emit(event_type, payload, evidence_refs, caused_by, source_symbol) -> DomainEventV1`, `verify_event_chain(events)`, and `WORLD_EVENT_MAP`.

- [ ] **Step 1: Write failing event tests**

Pin genesis `seq=0`, monotonic sequence, previous-hash linkage, canonical event IDs, run-ID isolation, AST/inspect-derived source spans, and rejection of edited/reordered/duplicated events. Pin that every declared event type has exactly one accessible sentence, world effect, evidence view, fallback, and optional cue ID.

- [ ] **Step 2: Run RED checks**

Run: `PYTHONPATH=src python3 -m unittest tests.test_events tests.test_world_mapping -v`
Expected: missing-module failures.

- [ ] **Step 3: Implement recorder, source registry, schemas, and exhaustive map**

Declare the transition vocabulary from the design table, including run/task/parent/child/ranking, public case/suite, hidden access/suite, rollback snapshot/restored, admission prepared/committed/aborted, lineage edge/prior, and manifest sealed.

- [ ] **Step 4: Run GREEN checks**

Run: `PYTHONPATH=src python3 -m unittest tests.test_events tests.test_world_mapping -v`
Expected: chain tamper tests and exhaustive mapping tests pass.

- [ ] **Step 5: Commit**

Commit: `feat: add deterministic forge event chain`

### Task 3: Observer-Safe Engine Instrumentation

**Files:**
- Modify: `src/ancestral_forge/trial.py`
- Modify: `src/ancestral_forge/experiment.py`
- Modify: `src/ancestral_forge/evaluation.py`
- Modify: `src/ancestral_forge/hidden_gate.py`
- Modify: `src/ancestral_forge/rollback.py`
- Modify: `src/ancestral_forge/library.py`
- Create: `src/ancestral_forge/instrumented.py`
- Create: `tests/test_instrumentation.py`

**Interfaces:**
- Consumes: `ForgeEventSink` and existing engine interfaces.
- Produces: optional keyword-only `event_sink: ForgeEventSink | None = None` on orchestration boundaries and `run_instrumented_experiment(output_dir, request, trace_enabled=True) -> InstrumentedRunResult`.

- [ ] **Step 1: Write failing instrumentation tests**

Assert exact event ordering for public-fail, hidden-fail, GOLD, rollback, COMMITTED, and injected storage-failure/ABORTED paths. Assert `NullEventSink` and `HashChainEventRecorder` produce byte-identical V1 report/receipt/database semantic exports. Assert an event-sink exception prevents sealing rather than allowing an unobservable success.

- [ ] **Step 2: Run RED checks**

Run: `PYTHONPATH=src python3 -m unittest tests.test_instrumentation -v`
Expected: the new keyword and module are absent.

- [ ] **Step 3: Add events only at stable completed boundaries**

Event emission may observe values but may not return a value used for ranking or state. Emit hidden values only into the post-seal disclosure artifact; provisional events carry commitment, pack ID, access count, and aggregate status.

- [ ] **Step 4: Run GREEN plus the existing 36-test regression suite**

Run: `PYTHONPATH=src python3 -m unittest discover -s tests -v`
Expected: all old and new tests pass.

- [ ] **Step 5: Commit**

Commit: `feat: instrument forge orchestration boundaries`

### Task 4: Bounded Line Trace and Source Closure

**Files:**
- Create: `src/ancestral_forge/trace.py`
- Create: `src/ancestral_forge/source_inventory.py`
- Create: `tests/test_trace.py`
- Create: `tests/test_source_inventory.py`
- Modify: `src/ancestral_forge/instrumented.py`

**Interfaces:**
- Consumes: active event context and package root.
- Produces: `LineTraceCollector`, `TraceRecordV1`, `SourceInventoryV1`, `build_source_inventory(paths)`, `verify_source_inventory(inventory, root)`, and deterministic `trace.jsonl.gz`.

- [ ] **Step 1: Write failing trace tests**

Assert only `src/ancestral_forge/**/*.py` line events are recorded; unrelated files, locals, environment, and absolute paths are absent; source SHA and rolling trace hash verify; hidden fixture lines are commitment-redacted while active; gzip decompression is deterministic; instrumentation disabled leaves domain outputs unchanged.

- [ ] **Step 2: Run RED checks**

Run: `PYTHONPATH=src python3 -m unittest tests.test_trace tests.test_source_inventory -v`
Expected: missing modules.

- [ ] **Step 3: Implement the filtered tracer and inventory**

Use `sys.settrace` only around Forge execution, restore any prior tracer in `finally`, and derive relative paths against the declared source root.

- [ ] **Step 4: Run GREEN checks and inspect one trace**

Run: `PYTHONPATH=src python3 -m unittest tests.test_trace tests.test_source_inventory -v`
Expected: every record source hash resolves in the inventory and no forbidden key/value appears.

- [ ] **Step 5: Commit**

Commit: `feat: add bounded source trace accounting`

### Task 5: Run Bundle Compiler, Semantic Replay, and Cue Authority

**Files:**
- Create: `src/ancestral_forge/bundle.py`
- Create: `src/ancestral_forge/replay.py`
- Create: `src/ancestral_forge/cues.py`
- Create: `schemas/run-bundle-v1.schema.json`
- Create: `tests/test_bundle.py`
- Create: `tests/test_replay.py`

**Interfaces:**
- Consumes: unchanged V1 artifacts, event chain, trace, source inventory, held-out disclosure, and `WORLD_EVENT_MAP`.
- Produces: `RunBundleV1`, `CueMapV1`, `ReplayStateV1`, `compile_run_bundle(run_dir)`, `verify_run_bundle(bundle_dir) -> BundleVerification`, and `replay_events(events) -> ReplayStateV1`.

- [ ] **Step 1: Write failing bundle and replay tests**

Assert safe relative inventory paths, complete hashes/byte counts, event/receipt/source/cue closure, media-optional behavior, replay final checksum, GOLD prerequisites, SCAR ancestry exclusion, post-seal held-out disclosure, and rejection of rehashed semantic laundering across claims, events, cue maps, and source refs.

- [ ] **Step 2: Run RED checks**

Run: `PYTHONPATH=src python3 -m unittest tests.test_bundle tests.test_replay -v`
Expected: missing modules.

- [ ] **Step 3: Implement compiler and deterministic reducer**

Keep `canonical-payload.json` separate from volatile envelope fields. Cue map entries reference event types and presentation endpoints but carry no authority to change replay state.

- [ ] **Step 4: Run GREEN and corruption matrix**

Run: `PYTHONPATH=src python3 -m unittest tests.test_bundle tests.test_replay -v`
Expected: truncate, reorder, duplicate, changed payload, missing source, missing cue, extra unsafe path, and forged GOLD fail; missing media preserves verification and replay.

- [ ] **Step 5: Commit**

Commit: `feat: compile and replay sealed run bundles`

### Task 6: Instrumented CLI, Seed-33 Compatibility, and Phase Gate

**Files:**
- Modify: `src/ancestral_forge/cli.py`
- Modify: `README.md`
- Create: `tests/test_instrumented_cli.py`
- Create: `docs/architecture/run-bundle-v1.md`

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces: `python3 -m ancestral_forge.cli instrumented-run --output DIR --seed N`, `python3 -m ancestral_forge.cli verify-bundle --bundle DIR`, and the documented Phase A artifact contract.

- [ ] **Step 1: Write failing CLI tests**

Pin empty-output enforcement, bounded seed parsing, successful instrumented run, machine-readable verification output, nonzero corruption exits, and seed-33 V1 projection SHA.

- [ ] **Step 2: Run RED checks**

Run: `PYTHONPATH=src python3 -m unittest tests.test_instrumented_cli -v`
Expected: subcommands are absent.

- [ ] **Step 3: Implement commands and architecture document**

Print JSON results suitable for the web runner and retain the existing `run`/`verify` commands unchanged.

- [ ] **Step 4: Run the complete Phase A gate**

Run:

```sh
PYTHONPATH=src python3 -m unittest discover -s tests -v
PYTHONPATH=src python3 -m ancestral_forge.cli instrumented-run --output /tmp/forge-seed-33 --seed 33
PYTHONPATH=src python3 -m ancestral_forge.cli verify-bundle --bundle /tmp/forge-seed-33
PYTHONPATH=src python3 -m ancestral_forge.parity --reference artifacts/evolution-one-reference-20261202/experiment-report.json --candidate /tmp/forge-seed-33/compat/experiment-report.v1.json
```

Expected: all pass, `PARITY=PASS`, instrumentation on/off semantic exports match, and candidate V1 projection SHA is `9df1d91291269cde811caa5785e232184686a47bf3c551f451c50f9d2a222749`.

- [ ] **Step 5: Commit**

Commit: `feat: ship observable forge run bundle`

## Self-Review Record

- Spec coverage: domain events, bounded trace, held-out lifecycle, canonicalization, parity, bundle compilation, replay, cue authority, and source closure are covered.
- Step scan: all six tasks have explicit RED, implementation boundary, GREEN/regression, and commit steps.
- Type consistency: `FeedRequestV1` creates the run envelope; `HashChainEventRecorder` and `LineTraceCollector` populate `RunBundleV1`; `replay_events` and `verify_run_bundle` consume those exact schemas.
- Review focus: observer failure, trace leakage, parity drift, event tamper, and stale source refs each have named tests.
- Proportion: algorithms are constrained by signatures and invariants; no implementation body is transcribed.
