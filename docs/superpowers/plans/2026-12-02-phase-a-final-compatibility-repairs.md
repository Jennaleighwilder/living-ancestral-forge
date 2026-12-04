# Living Ancestral Forge Phase A — Final Compatibility Repair Plan

> **For the implementing agent:** REQUIRED SUB-SKILLS: use `superpowers:executing-plans`, `superpowers:test-driven-development`, `superpowers:systematic-debugging`, and `superpowers:verification-before-completion`. Work task-by-task. Do not push, merge, deploy, or publish from this plan.

**Goal:** Remove the three remaining Phase A compatibility defects without weakening evidence integrity, cross-platform canonical identity, direct-search behavior, or V1 output parity.

**Architecture:** Keep physical evidence and semantic projections as separate, explicit contracts. The raw event stream remains a complete `ancestral_program_forge_event/v1` chain bound to the physical manifest. The canonical payload carries a valid raw-event prefix plus a separately typed storage-independent semantic seal. The launch-study registration becomes installed package data and the single runtime source of truth. SQLite parity compares verified domain rows rather than database-page bytes.

**Tech Stack:** CPython standard library, `importlib.resources`, setuptools package data, JSON Schema 2020-12, SHA-256, SQLite, `unittest`, isolated wheel installation.

**Spec:** `docs/superpowers/specs/2026-12-02-living-ancestral-forge-design.md`

**Baseline:** Current branch head `82e55d7da44a2fff398922f61f74dd3a44ab2583` passed 161 tests on CPython 3.15.2 / macOS arm64 before these repairs. Exact CPython 3.12 and native Linux remain release gates and must not be reported as verified from this machine.

## Non-negotiable invariants

- No physical `manifest_sha256` may be relabeled as storage-independent.
- No storage-independent projection may claim the raw `ancestral_program_forge_event/v1` schema.
- The canonical digest must remain identical for semantically equal 4096-byte and 8192-byte SQLite layouts.
- The registered seed-33 salt must have one authoritative JSON source and must never be duplicated as a Python literal.
- A wheel installed into an empty detached directory must complete the direct-search fallback when `heldout_commitment_sha256` is omitted.
- Every V1 candidate output and reference output must independently pass `verify_experiment` before parity is accepted.
- Every production change begins with a regression test that fails for the observed reason.

---

### Task 1: Give the storage-independent final seal an honest contract

**Files:**
- Modify: `src/ancestral_forge/replay.py`
- Modify: `src/ancestral_forge/bundle.py`
- Create: `schemas/semantic-seal-v1.schema.json`
- Modify: `tests/test_events.py`
- Modify: `tests/test_bundle.py`
- Modify: `docs/architecture/run-bundle-v1.md`

**Contract:** `canonical-payload.json.payload.events` is a nonempty, raw-V1-valid prefix ending immediately before `manifest.sealed`. `canonical-payload.json.payload.semantic_seal` is a separate `ancestral_program_forge_semantic_seal/v1` record linked to that prefix. It preserves run ID, sequence, cause, source reference, evidence references, receipt-chain head, previous hash, and its own canonical hashes, but it does not claim to be a raw V1 event and does not contain the physical manifest digest.

- [ ] **Step 1: Write the failing projection tests**

Add tests proving that:

1. the current canonical final record fails the strengthened raw event schema because it omits `manifest_sha256`;
2. the repaired canonical `events` value passes `verify_event_chain` as a raw prefix;
3. the separate semantic seal has an exact closed wire shape and validates against the new schema;
4. changing its run ID, sequence, cause, previous hash, receipt-chain head, source reference, evidence reference, event ID, or event hash fails `verify_semantic_seal`;
5. deleting the semantic seal or splicing in a raw physical seal fails bundle verification;
6. 4096-byte and 8192-byte SQLite runs still produce byte-identical canonical payloads.

- [ ] **Step 2: Run RED**

Run:

```sh
PYTHONPATH=src python3 -m unittest \
  tests.test_events \
  tests.test_bundle.BundleTests.test_portable_source_schema_inventory_and_media_absent_replay \
  tests.test_bundle.BundleTests.test_distinct_sqlite_layouts_share_semantic_payload_and_replay -v
```

Expected: new assertions fail because `semantic_seal()` currently emits an invalid raw V1 event and the canonical payload has no separate semantic-seal contract.

- [ ] **Step 3: Implement the semantic seal type and verifier**

Replace the misleading projection with a frozen semantic-seal wire contract and `verify_semantic_seal(prefix, seal)`. Reuse the existing canonical hash algorithm, source/evidence validation, and cause-precedence rules. Do not loosen `verify_event_chain` or the raw event schema.

- [ ] **Step 4: Change the canonical payload shape**

Store the raw prefix in `payload.events`, the new record in `payload.semantic_seal`, and use the semantic seal only where the canonical trace/claim projection needs a storage-independent terminal identity. Add the schema to the portable schema inventory and pin its SHA-256.

- [ ] **Step 5: Document the boundary and run GREEN**

Update `run-bundle-v1.md` to distinguish physical event-chain completeness from canonical semantic identity. Run the Task 1 command again and require all tests to pass.

---

### Task 2: Make the registered study available to detached installations

**Files:**
- Move authoritative data from: `docs/research/launch-study-v1.json`
- Create authoritative package resource: `src/ancestral_forge/resources/launch-study-v1.json`
- Modify: `src/ancestral_forge/heldout.py`
- Modify: `src/ancestral_forge/bundle.py`
- Modify: `src/ancestral_forge/trace_reproduction.py`
- Modify: `pyproject.toml`
- Modify: `tests/test_run_contracts.py`
- Create: `tests/test_installed_package.py`
- Modify references in: `README.md`, `docs/architecture/run-bundle-v1.md`, `docs/superpowers/specs/2026-12-02-living-ancestral-forge-design.md`, and active implementation plans

**Contract:** The package resource is the single authoritative registration. Runtime code reads it with `importlib.resources`; the bundle compiler writes those exact bytes to `research/launch-study-v1.json`; isolated trace reproduction copies the same registered bytes into the isolated source tree; setuptools includes the resource in both wheel and source distribution.

- [ ] **Step 1: Write the failing detached-install regression**

Build a wheel, install it with `pip --target` into a temporary directory, change to an empty working directory, and launch a clean subprocess with only the installed target on `PYTHONPATH`. In that subprocess, execute a real direct `run_search(...)` with an event recorder and `heldout_commitment_sha256=None`. Assert a GOLD winner, a valid event chain, and the registered seed-33 commitment. Also assert no checkout `docs/` directory is present.

- [ ] **Step 2: Run RED**

Run:

```sh
PYTHONPATH=src python3 -m unittest tests.test_installed_package -v
```

Expected: the subprocess fails with `FileNotFoundError` for checkout-relative `docs/research/launch-study-v1.json`.

- [ ] **Step 3: Install the registration as package data**

Move the JSON registration into `src/ancestral_forge/resources/`, add package-data configuration, and expose byte/object readers in `heldout.py`. Remove the `Path(__file__).parents[2]` checkout assumption and every other runtime read of the former docs path.

- [ ] **Step 4: Preserve bundle and trace identities**

Make the bundle compiler publish the exact resource bytes under the existing portable bundle path. Include the resource in `installed_revision()` so isolated trace reproduction verifies and copies the same revision. Keep `_REGISTRATION_SHA` unchanged and prove the emitted bundle registration is byte-for-byte identical to the package resource.

- [ ] **Step 5: Update human-facing paths and run GREEN**

Replace active references to the former authoritative location. Run:

```sh
PYTHONPATH=src python3 -m unittest tests.test_run_contracts tests.test_installed_package tests.test_instrumented_cli -v
```

Expected: source-tree and detached-wheel paths both pass.

---

### Task 3: Complete SQLite semantic parity on the legacy-observer path

**Files:**
- Modify: `tests/test_instrumentation.py`

**Contract:** All parity assertions verify each directory independently, compare the exact file-name set, compare SQLite domain rows in deterministic order, compare non-SQLite evidence bytes, and do not require raw `manifest.json` identity when verified SQLite page layouts differ.

- [ ] **Step 1: Turn the remaining byte loop into a RED regression**

In `test_legacy_verifier_override_with_observer_preserves_domain_and_reports_returned_facts`, initialize each `LearningLibrary` with `PRAGMA page_size=8192` before schema creation. Assert the generated database page size differs from the 4096-byte reference while its verified rows and experimental report remain equal.

- [ ] **Step 2: Run RED**

Run:

```sh
PYTHONPATH=src python3 -m unittest \
  tests.test_instrumentation.ObserverTests.test_legacy_verifier_override_with_observer_preserves_domain_and_reports_returned_facts -v
```

Expected: the existing final `read_bytes()` loop fails on SQLite and manifest bytes.

- [ ] **Step 3: Route the path through the existing semantic helper**

Replace the duplicated byte loop with `assert_v1_parity(self, REFERENCE, self.output)`. Keep the alternate-page assertion in the test so a future raw-byte regression cannot silently return.

- [ ] **Step 4: Run GREEN**

Run the Task 3 command again, then all `tests.test_instrumentation` tests.

---

### Task 4: Full verification and review gate

**Files:**
- Modify only if a gate exposes a real defect.

- [ ] **Step 1: Run focused repair suites**

```sh
PYTHONPATH=src python3 -m unittest \
  tests.test_events tests.test_bundle tests.test_run_contracts \
  tests.test_installed_package tests.test_instrumentation tests.test_instrumented_cli -v
```

- [ ] **Step 2: Run the complete suite**

```sh
PYTHONPATH=src python3 -m unittest discover -s tests -v
```

- [ ] **Step 3: Run a fresh end-to-end bundle gate**

Create a new temporary output, run `instrumented-run --seed 33`, run `verify-bundle`, and verify the raw event chain, semantic seal, canonical payload digest, registration digest, replay checksum, and SQLite semantic rows.

- [ ] **Step 4: Inspect the detached wheel, not the checkout**

List the wheel contents and prove the registration resource is present exactly once. Run the detached direct-search regression with the checkout and current working directory unavailable.

- [ ] **Step 5: Review the final diff against all invariants**

Reject any change that weakens raw event validation, duplicates the registered salt, accepts an unverified manifest, restores physical-layout dependence, or claims CPython 3.12/Linux verification without actually running those environments.

- [ ] **Step 6: Record evidence without external publication**

Report the exact test count, interpreter, OS, targeted commands, wheel result, and remaining platform gates. Do not push, merge, deploy, or publish.
