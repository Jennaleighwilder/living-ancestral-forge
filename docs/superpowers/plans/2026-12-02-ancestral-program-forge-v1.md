# Ancestral Program Forge V1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a sealed vertical slice that breeds bounded threshold-controller children, preserves ancestry, separates public selection from one-shot hidden verification, restores trial files exactly, records GOLD/SCAR outcomes immutably, and lets only verified lineages bias a held-out search.

**Architecture:** A small Python standard-library package owns the shared `CandidateChild` contract, bounded mutation templates, evaluation gates, rollback guard, append-only lineage library, and hash-chained receipt ledger. A deterministic experiment first admits one training child, then compares fixed-order, seeded-random, and verified-lineage ranking on a held-out threshold-controller task with different parameters.

**Tech Stack:** Python 3.11+ standard library, `unittest`, SQLite, subprocess-free bounded template execution, JSON/JSONL receipts, SHA-256.

**Spec:** `/Users/jenniferleighwest/Documents/Codex/2026-11-30/you-x20/outputs/RND_ENGINE_EXCAVATION_2026-12-02.md`

## Global Constraints

- Do not modify the 33 Voices repository or any authoritative NYX, Wren, HOLLOW, DACC, CEREBRO, Transduce, or WEST_OS source tree.
- Implement one declared operator family only: two-threshold boolean state retention (hysteresis).
- Candidate code comes only from fixed internal templates; V1 does not accept arbitrary user code.
- Selection receives public observations and lineage priors only; it receives no hidden cases or hidden verifier.
- Each child gets zero hidden accesses during selection and exactly one during verification.
- Every trial restores its declared filesystem workspace byte-exactly before returning.
- Only a hidden-passing, selection-intact child may become GOLD or create a lineage-prior edge.
- Public failure, hidden failure, malformed output, tamper, or rollback failure becomes SCAR or aborts admission; it never influences priors.
- Every receipt uses canonical JSON and a SHA-256 `prev_hash`/`entry_hash` chain.
- All tests use the Python standard library and real filesystem/SQLite behavior; no mocks.

## Review Focus

- A middle-band input with prior state `True` must remain `True`; Task 2 pins this in hidden verification.
- A middle-band input with prior state `False` must remain `False`; Task 2 pins this in hidden verification.
- Reusing a hidden verifier on the same child must be refused without incrementing successful access beyond one; Task 3 pins this.
- A partial trial write or raised exception must restore modified, created, and deleted files byte-exactly; Task 3 pins this.
- A SCAR or tampered receipt must never increase a lineage prior; Tasks 4 and 5 pin this.

---

### Task 1: Shared Child Contract and Cryptographic Ancestry

**Files:**
- Create: `pyproject.toml`
- Create: `.gitignore`
- Create: `src/ancestral_forge/__init__.py`
- Create: `src/ancestral_forge/contracts.py`
- Test: `tests/test_contracts.py`

**Interfaces:**
- Consumes: approved design spec.
- Produces: `ChildStatus`, `CandidateChild.create(...)`, `CandidateChild.transition(...)`, `canonical_sha256(value)`, and immutable ancestry fields used by every later task.

- [ ] **Step 1: Write failing contract tests**

Test literal canonical hashes, parent-order preservation, deterministic `void_blessing`/`lineage_sha256`, allowed transitions `CANDIDATE→SCAR|GOLD|QUARANTINE`, and refusal of terminal-state rewrites.

- [ ] **Step 2: Run tests and confirm RED**

Run: `python3 -m unittest tests.test_contracts -v`
Expected: import failure because `ancestral_forge.contracts` does not exist.

- [ ] **Step 3: Implement the minimal contract**

Use frozen dataclasses and `dataclasses.replace` for transitions. Canonicalize dictionaries with sorted compact JSON. Preserve supplied parent order in the NYX-style blessing input.

- [ ] **Step 4: Run tests and confirm GREEN**

Run: `PYTHONPATH=src python3 -m unittest tests.test_contracts -v`
Expected: all Task 1 tests pass.

- [ ] **Step 5: Commit**

Commit message: `feat: add candidate child ancestry contract`

### Task 2: Bounded Mutation Family and Public/Hidden Cases

**Files:**
- Create: `src/ancestral_forge/operators.py`
- Create: `src/ancestral_forge/evaluation.py`
- Test: `tests/test_operators.py`

**Interfaces:**
- Consumes: `CandidateChild.create(...)` from Task 1.
- Produces: `ThresholdTask`, `MutationFamily`, `breed_children(task, parent_ids)`, `evaluate_cases(child, cases)`, and fixed internal source templates.

- [ ] **Step 1: Write failing operator tests**

Test that five distinct mutation families are bred with shared parents; public extreme cases admit both `high_threshold_only` and `ordered_threshold_state_retention`; literal hidden middle-band/equality cases admit only `ordered_threshold_state_retention`; malformed return values fail evaluation.

- [ ] **Step 2: Run tests and confirm RED**

Run: `PYTHONPATH=src python3 -m unittest tests.test_operators -v`
Expected: import failure for missing operator/evaluation modules.

- [ ] **Step 3: Implement fixed-template breeding and evaluation**

Compile only the five internal function templates into an isolated namespace. `EvaluationResult` records per-case expected/actual/pass and an overall boolean.

- [ ] **Step 4: Run tests and confirm GREEN**

Run: `PYTHONPATH=src python3 -m unittest tests.test_operators -v`
Expected: all Task 2 tests pass.

- [ ] **Step 5: Commit**

Commit message: `feat: add bounded hysteresis mutation family`

### Task 3: One-Shot Hidden Gate and Exact Rollback

**Files:**
- Create: `src/ancestral_forge/hidden_gate.py`
- Create: `src/ancestral_forge/rollback.py`
- Test: `tests/test_trial_guards.py`

**Interfaces:**
- Consumes: `CandidateChild` and `evaluate_cases(...)`.
- Produces: `HiddenVerifier.verify(child)`, `HiddenVerification`, `RollbackGuard`, and `tree_sha256(path)`.

- [ ] **Step 1: Write failing guard tests**

Test selection leaves hidden access at zero; a child receives one verification only; second access is refused; different children have independent one-shot access; exceptions restore modified/deleted/created files; successful trials also restore the declared tree exactly.

- [ ] **Step 2: Run tests and confirm RED**

Run: `PYTHONPATH=src python3 -m unittest tests.test_trial_guards -v`
Expected: import failure for missing guard modules.

- [ ] **Step 3: Implement the hidden gate and rollback transaction**

Key access by child lineage hash. Snapshot relative paths and bytes in memory; on exit restore originals and remove only paths created under the declared workspace.

- [ ] **Step 4: Run tests and confirm GREEN**

Run: `PYTHONPATH=src python3 -m unittest tests.test_trial_guards -v`
Expected: all Task 3 tests pass.

- [ ] **Step 5: Commit**

Commit message: `feat: enforce one-shot verification and rollback`

### Task 4: Immutable GOLD/SCAR Library and Lineage Priors

**Files:**
- Create: `src/ancestral_forge/library.py`
- Test: `tests/test_library.py`

**Interfaces:**
- Consumes: terminal `CandidateChild` records and hidden-verification receipts.
- Produces: `LearningLibrary.record_outcome(...)`, `LearningLibrary.family_priors(problem_family)`, `LearningLibrary.outcomes()`, and SQLite immutability triggers.

- [ ] **Step 1: Write failing library tests**

Test that GOLD creates one lineage edge and raises only its verified mutation-family prior; SCAR creates no edge and raises no prior; non-terminal or hidden-failing GOLD admission is refused; update/delete SQL is blocked; reopening the database preserves outcomes and priors.

- [ ] **Step 2: Run tests and confirm RED**

Run: `PYTHONPATH=src python3 -m unittest tests.test_library -v`
Expected: import failure for missing library module.

- [ ] **Step 3: Implement append-only SQLite storage**

Use schema initialization plus `BEFORE UPDATE/DELETE` abort triggers. Base prior is `1`; each admitted verified GOLD edge adds `1` to its family.

- [ ] **Step 4: Run tests and confirm GREEN**

Run: `PYTHONPATH=src python3 -m unittest tests.test_library -v`
Expected: all Task 4 tests pass.

- [ ] **Step 5: Commit**

Commit message: `feat: add immutable lineage learning library`

### Task 5: Hash-Chained Receipts and Trial Orchestration

**Files:**
- Create: `src/ancestral_forge/receipts.py`
- Create: `src/ancestral_forge/trial.py`
- Test: `tests/test_trial.py`

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces: `ReceiptLedger.append(payload)`, `ReceiptLedger.verify()`, `rank_children(...)`, and `run_search(...)` returning `SearchResult`.

- [ ] **Step 1: Write failing receipt/trial tests**

Test chain genesis/continuity/tamper detection; ranking does not access hidden cases; fixed and seeded-random strategies are deterministic; public failures become SCAR without hidden access; hidden failures become SCAR with exactly one access; only hidden pass becomes GOLD; every trial reports equal pre/post workspace hashes.

- [ ] **Step 2: Run tests and confirm RED**

Run: `PYTHONPATH=src python3 -m unittest tests.test_trial -v`
Expected: import failure for missing receipt/trial modules.

- [ ] **Step 3: Implement receipt ledger and search loop**

Rank by fixed family order, seeded shuffle, or descending verified prior with stable family-name tie-break. Run each child in its own rollback transaction and append one terminal receipt.

- [ ] **Step 4: Run tests and confirm GREEN**

Run: `PYTHONPATH=src python3 -m unittest tests.test_trial -v`
Expected: all Task 5 tests pass.

- [ ] **Step 5: Commit**

Commit message: `feat: orchestrate sealed child trials`

### Task 6: Controlled Held-Out Experiment and Reproducible CLI

**Files:**
- Create: `src/ancestral_forge/experiment.py`
- Create: `src/ancestral_forge/cli.py`
- Create: `tests/test_experiment.py`
- Create: `README.md`

**Interfaces:**
- Consumes: all previous public interfaces.
- Produces: `run_controlled_experiment(output_dir, seed)`, `python -m ancestral_forge.cli run --output DIR --seed N`, `experiment-report.json`, `receipts.jsonl`, `manifest.json`, and SQLite library.

- [ ] **Step 1: Write failing experiment tests**

Test that training admits the state-retention family as GOLD; held-out tasks use different thresholds and labels; fixed/random/lineage controls receive identical candidate sets and hidden cases; lineage reaches GOLD in fewer trials than fixed for the declared fixture; rerunning with the same seed produces the same semantic report; manifest hashes match emitted files; tampering makes manifest verification fail.

- [ ] **Step 2: Run tests and confirm RED**

Run: `PYTHONPATH=src python3 -m unittest tests.test_experiment -v`
Expected: import failure for missing experiment module.

- [ ] **Step 3: Implement experiment and CLI**

Exclude timestamps and absolute output paths from the semantic report. The CLI prints the report path, manifest path, chain status, and exact comparison counts.

- [ ] **Step 4: Run tests and confirm GREEN**

Run: `PYTHONPATH=src python3 -m unittest tests.test_experiment -v`
Expected: all Task 6 tests pass.

- [ ] **Step 5: Run full suite and live CLI**

Run: `PYTHONPATH=src python3 -m unittest discover -s tests -v`
Expected: all tests pass.

Run: `PYTHONPATH=src python3 -m ancestral_forge.cli run --output artifacts/evolution-one --seed 33`
Expected: exit 0, valid receipt chain, valid manifest, and a report containing training/fixed/random/lineage results.

- [ ] **Step 6: Verify emitted artifacts independently**

Run: `PYTHONPATH=src python3 -m ancestral_forge.cli verify --output artifacts/evolution-one`
Expected: exit 0 with `receipt_chain=VALID` and `manifest=VALID`.

- [ ] **Step 7: Commit**

Commit message: `feat: ship reproducible ancestral forge experiment`

## Self-review record

- Spec coverage: every V1 requirement maps to Tasks 1–6; external-engine collection and public UI are intentionally outside this vertical slice.
- Step scan: every task has a RED command, minimal implementation boundary, GREEN command, and commit.
- Type consistency: Task 1 `CandidateChild` is consumed consistently through Tasks 2–5; Task 6 consumes `run_search` and receipt/library interfaces.
- Review focus: both middle states, equality boundaries, hidden reuse, full rollback, and SCAR/tamper exclusion are assigned to explicit tests.
- Proportion: the plan fixes interfaces and evidence conditions without transcribing function bodies.
