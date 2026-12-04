# Living Ancestral Forge Phase D — Public Launch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Execute the preregistered study, publish falsifiable claims and counterevidence, package a clean-room portable specimen, and open the bounded public feed on a source-linked production deployment.

**Architecture:** Drive study and launch decisions from sealed Phase A bundles rather than UI summaries. Put production execution behind the Phase B `RunTransport` contract, use isolated workers plus expiring artifact storage, and bind the deployed source commit, environment, smoke result, rollback target, and public aliases into a launch receipt.

**Tech Stack:** CPython 3.12 standard library study/verifier tools; Next.js production instrument; Vercel Queues; a digest-pinned CPython 3.12 Vercel Sandbox image; Marketplace Upstash Redis; private Vercel Blob; GitHub Actions; Vercel deployment; Playwright, Lighthouse/Web Vitals collection, cross-platform clean-room verification.

**Spec:** `docs/superpowers/specs/2026-12-02-living-ancestral-forge-design.md`

## Global Constraints

- Preserve every master-plan constraint and do not change the registered study in place.
- Study seeds are exactly `1..33`; arms execute `fixed → random → lineage` from matched immutable snapshots and remain isolated.
- Report complete distributions, paired per-seed differences, exclusions, terminal reasons, and raw bundle links; seed 33 is reference, not the aggregate result.
- Claim status is exactly `SUPPORTED`, `COUNTEREVIDENCE`, `WITHHELD`, or `OUT_OF_SCOPE` and must resolve to receipts and analysis code.
- Portable verifier is standard-library-only and treats the extracted directory, not ZIP bytes, as authoritative.
- Production labels `LIVE`/`VERIFIED` follow the exact lifecycle contract and never infer origin authenticity beyond bundle integrity/consistency.
- Production frontend is a new GitHub/Vercel project named `living-ancestral-forge`; Strange Codex remains preserved prior art, not the deployment target.

## Review Focus

- One or more study seeds time out, fail, or are missing: apply the registered missing-run policy and never silently drop them; Task 1 tests this.
- An ablation or fault path accidentally changes undeclared inputs or other arms: matched-input and isolation hashes fail; Task 2 tests this.
- Portable ZIP contains traversal, duplicate normalized path, symlink, altered claim relationship, or absent source: verifier rejects before interpretation; Task 3 tests this.
- Production timeout/retry produces duplicate or split run IDs, orphan artifacts, or leaked workspaces: adapter remains idempotent and cleanup is proved; Task 4 tests this.
- Deployment alias points to a different commit than the receipt or rollback target is untested: publication gate fails; Tasks 5 and 6 test this.

---

### Task 1: Preregistered 33-Seed Runner and Statistical Artifact Set

**Files:**
- Create: `src/ancestral_forge/study.py`
- Create: `src/ancestral_forge/analysis.py`
- Create: `src/ancestral_forge/claims.py`
- Create: `tests/test_study.py`
- Create: `tests/test_analysis.py`
- Create: `schemas/claim-register-v1.schema.json`
- Modify: `src/ancestral_forge/cli.py`

**Interfaces:**
- Consumes: `src/ancestral_forge/resources/launch-study-v1.json` and Phase A instrumented runs.
- Produces: `run_registered_study(registration, output_dir)`, `analyze_study(study_dir)`, `ClaimRecordV1`, `study-index.json`, per-seed bundles, paired differences, distribution artifacts, and `python3 -m ancestral_forge.cli study run|verify|analyze`.

- [ ] **Step 1: Write failing registration and analysis tests**

Assert registration hash freeze, seeds `1..33`, exact arm order/isolation, matched candidate/public/held-out commitments, formulas, tie/stop rules, missing-run handling, no interactive parameter override, complete distributions, paired differences, exclusions, terminal reasons, and seed-33 nonprivilege in aggregate calculations.

- [ ] **Step 2: Run RED checks**

Run: `PYTHONPATH=src python3 -m unittest tests.test_study tests.test_analysis -v`
Expected: modules/commands absent.

- [ ] **Step 3: Implement registered runner, analysis, and claim schema**

Persist one sealed bundle per seed plus a study ledger. Analysis reads raw bundles, never web-exported summaries.

- [ ] **Step 4: Run GREEN on a small test registration, then the immutable launch registration**

Run:

```sh
PYTHONPATH=src python3 -m unittest tests.test_study tests.test_analysis -v
PYTHONPATH=src python3 -m ancestral_forge.cli study run --registration src/ancestral_forge/resources/launch-study-v1.json --output artifacts/launch-study-v1
PYTHONPATH=src python3 -m ancestral_forge.cli study verify --output artifacts/launch-study-v1
PYTHONPATH=src python3 -m ancestral_forge.cli study analyze --output artifacts/launch-study-v1
```

Expected: 33/33 declared seed entries or explicit registered failure entries; verification and analysis artifacts pass.

- [ ] **Step 5: Commit**

Commit: `feat: run preregistered forge study`

### Task 2: Ablation, Negative-Control, and Fault-Injection Campaign

**Files:**
- Create: `src/ancestral_forge/faults.py`
- Create: `src/ancestral_forge/ablations.py`
- Create: `tests/test_fault_campaign.py`
- Create: `tests/test_ablations.py`
- Create: `docs/research/launch-fault-catalog-v1.json`

**Interfaces:**
- Consumes: registered study snapshot and isolated run API.
- Produces: bounded `FaultCaseV1`, `AblationV1`, `run_fault_case`, `run_ablation`, and claim-linked campaign bundles.

- [ ] **Step 1: Write failing campaign tests**

Pin lineage-prior removal, shuffled-family mapping, identical rerun, event reorder/truncate/duplicate/alter, public-pass/hidden-fail, storage failure after PREPARED, rollback mismatch, missing source, missing media, interrupted stream, second hidden access, client-authored GOLD, forged lineage edge, media removal, and instrumentation on/off.

- [ ] **Step 2: Run RED checks**

Run: `PYTHONPATH=src python3 -m unittest tests.test_fault_campaign tests.test_ablations -v`
Expected: campaign interfaces are absent.

- [ ] **Step 3: Implement bounded injected seams and immutable campaign records**

Faults may activate only named test seams and must record the baseline input snapshot hash, changed seam, expected fail-closed state, observed result, and artifact hashes.

- [ ] **Step 4: Run GREEN and claim adjudication**

Run: `PYTHONPATH=src python3 -m unittest tests.test_fault_campaign tests.test_ablations -v`
Every planned fault must reach the specified rejection/terminal state; unexpected survival becomes `COUNTEREVIDENCE`, never a hidden test adjustment.

- [ ] **Step 5: Commit**

Commit: `test: add destructive forge research controls`

### Task 3: Portable Specimen Builder and Standard-Library Verifier

**Files:**
- Create: `src/ancestral_forge/specimen.py`
- Create: `src/ancestral_forge/specimen_templates/verifier/verify.py`
- Create: `src/ancestral_forge/specimen_templates/tests/test_specimen.py`
- Create: `src/ancestral_forge/specimen_templates/prompts/VERIFY_BEFORE_INTERPRETING.md`
- Create: `src/ancestral_forge/specimen_templates/prompts/COLD_AI_HANDOFF.md`
- Create: `tests/test_specimen_builder.py`
- Create: `tests/test_portable_verifier.py`

**Interfaces:**
- Consumes: sealed bundle, source closure, claim register, experiment registration, limitations, tests, and optional media manifest.
- Produces: `build_specimen(run_bundle, destination)`, authoritative `MANIFEST.json`, `CLAIMS.json`, `EXPERIMENT.json`, offline verifier/tests, safe ZIP transport, and machine-readable verification JSON.

- [ ] **Step 1: Write failing builder/verifier tests**

Assert exact specimen layout, safe relative paths, no symlinks/duplicates, all hashes/byte counts, event/receipt/source/claim/cue/replay relationships, SQLite semantic export, media-optional verification, deterministic final state, and rejection of hash-updated semantic laundering.

- [ ] **Step 2: Run RED checks**

Run: `PYTHONPATH=src python3 -m unittest tests.test_specimen_builder tests.test_portable_verifier -v`
Expected: specimen modules absent.

- [ ] **Step 3: Implement builder, standalone verifier, tests, and prompts**

The copied verifier imports only standard-library modules and returns nonzero with a JSON error list on any failure.

- [ ] **Step 4: Run GREEN in clean macOS and Ubuntu directories**

Extract outside the repository, disable network, run `python3 verifier/verify.py .` and `python3 -m unittest discover -s tests -v`, corrupt one relationship, require rejection, then restore and reconstruct the exact final checksum.

- [ ] **Step 5: Commit**

Commit: `feat: package portable forge specimen`

### Task 4: Production Runner, Queue, Artifact Retention, and Abuse Limits

**Files:**
- Create: `web/src/server/run-transport/production-runner.ts`
- Create: `web/src/server/run-transport/vercel-sandbox.ts`
- Create: `web/src/server/run-transport/vercel-blob.ts`
- Create: `web/src/server/run-transport/upstash-run-store.ts`
- Create: `web/src/server/run-transport/forge-queue.ts`
- Create: `web/src/app/api/queues/run-forge/route.ts`
- Create: `web/src/server/run-transport/production-runner.contract.test.ts`
- Create: `web/src/server/run-transport/cleanup.test.ts`
- Create: `containers/forge-runner/Dockerfile`
- Create: `docs/operations/production-runner.md`
- Modify: `web/package.json`
- Modify: `web/package-lock.json`
- Modify: `vercel.json`

**Interfaces:**
- Consumes: Phase B `RunTransport`, Vercel Queues, Vercel Sandbox, private Vercel Blob, and Marketplace Upstash Redis.
- Produces: isolated production `start/events/bundle/status/deleteExpired`, Queue topic `forge-runs-v1`, atomic Upstash lease semaphore, honest queue state, 60-second Sandbox timeout, unguessable run IDs, idempotency keys, and 24-hour Redis/Blob cleanup.

- [ ] **Step 1: Pin the Vercel execution and storage dependencies**

Install and lock `@vercel/queue`, `@vercel/sandbox`, `@vercel/blob`, and `@upstash/redis`. Provision Upstash through Vercel Marketplace and a private Blob store. Record exact SDK versions, store IDs, regions, Queue trigger, and a custom Vercel Container Registry image digest containing CPython 3.12 and the recorded source commit. Recheck the current official skills/docs before using the APIs; do not infer them from old examples.

- [ ] **Step 2: Write shared transport contract tests**

Run the exact Phase B transport suite against local and production adapters. Add Queue at-least-once duplicate delivery, eight-active/ninth-queued, expired lease recovery, timeout, retry idempotence, forged run ID, oversized request/artifact, stream-rate, cleanup, canonical-retention, and workspace-destruction checks.

Run: `cd web && npm test -- production-runner.contract.test.ts cleanup.test.ts`
Expected before implementation: production adapter imports fail.

- [ ] **Step 3: Implement the production adapters**

Publish one `forge-runs-v1` message with `retentionSeconds: 86400` and `idempotencyKey: run_id`. Register `app/api/queues/run-forge/route.ts` as the `queue/v2beta` consumer and make every side effect idempotent on run ID/message ID. Use an Upstash Lua transaction to prune expired leases, admit at most eight active leases, and set run/event state with a 24-hour TTL. Execute in `Sandbox.create({ image: <pinned-digest>, persistent: false, networkPolicy: "deny-all", timeout: 60_000, resources: { vcpus: 1 } })`; call `python3.12` with an argument array, check `exitCode`, and always `stop()` in `finally`. Store visitor bundles under private Blob paths `visitor/<run_id>/...`, expose short-lived presigned downloads to holders of the unguessable run ID, and delete them after 24 hours. Keep canonical public bundles in a separate nonexpiring prefix.

- [ ] **Step 4: Run GREEN in preview with forced failures**

Run: `cd web && npm test -- production-runner.contract.test.ts cleanup.test.ts && npm run test:e2e -- production-runner-failures`
Exercise Queue duplicate delivery, lease saturation, cold Sandbox boot, nonzero command exit, timeout rejection, worker crash, Blob error, reconnect, expired-lease reclamation, and cleanup. Expected: no false live/sealed label, duplicate run, orphan success, persistent Sandbox, network egress, or retained visitor artifact after expiry.

- [ ] **Step 5: Commit**

Commit: `feat: add bounded production forge execution`

### Task 5: CI, Cross-Browser/Performance Gates, GitHub, and Vercel Deployment

**Files:**
- Create: `.github/workflows/verify.yml`
- Create: `.github/workflows/study.yml`
- Create: `.github/workflows/deploy-receipt.yml`
- Create: `web/e2e/production-smoke.spec.ts`
- Create: `web/e2e/performance.spec.ts`
- Create: `scripts/write_deployment_receipt.mjs`
- Create: `docs/operations/deployment-receipt.schema.json`
- Create: `vercel.json`

**Interfaces:**
- Consumes: Phases A–D tests, production adapter, Git commit, and Vercel deployment data.
- Produces: protected verification workflows, production smoke, performance report, deployment receipt, and tested rollback target.

- [ ] **Step 1: Write failing receipt and production-smoke tests**

Require GitHub repository/project name `living-ancestral-forge`, commit/tree IDs, dependency lock hashes, Vercel team/project/deployment IDs, production aliases, environment fingerprint, test/study/specimen hashes, smoke result, and rollback deployment. Reject alias/commit mismatch.

- [ ] **Step 2: Implement CI and preview gates**

Run Python full suite, web schema/unit/type/build, Playwright Chromium/WebKit/Firefox, media validation, portable verifier, dependency audit, and asleep-room performance budgets. Upload evidence artifacts, not secrets.

- [ ] **Step 3: Create/link the new GitHub and Vercel projects**

Push only after local and CI gates pass. Keep preview noncanonical. Configure scoped environment values through Vercel, never committed files.

- [ ] **Step 4: Promote and smoke production**

Verify feed acceptance/queue within one second, first verified event p95 within five seconds including cold worker start, LCP/INP/CLS targets, media budgets, full feed→evidence→specimen→mailto flow, source commit, and tested rollback.

- [ ] **Step 5: Commit deployment evidence**

Commit: `chore: record verified forge deployment`

### Task 6: Clean-Room, Cold-AI, External Review, and Launch Gate

**Files:**
- Create: `docs/research/cold-ai-evaluation-v1.json`
- Create: `docs/research/external-review-checklist.md`
- Create: `docs/research/launch-receipt.json`
- Create: `docs/research/claim-register-v1.json`
- Create: `docs/research/study-report-v1.md`

**Interfaces:**
- Consumes: production deployment, study/campaign outputs, portable specimen, and fixed cold-AI prompt.
- Produces: archived two-model evaluations, external traversal/corruption/reproduction receipt, final claim register, study report, and launch receipt.

- [ ] **Step 1: Run the two independent cold-AI evaluations**

Give each model only the extracted specimen and fixed prompt, one attempt, filesystem/shell, and no prior chat. Archive model/version/settings/tools/transcript/commands/result. Both must score 6/6 for the `AI-continuable` claim; otherwise mark that claim `WITHHELD` without altering machine verification.

- [ ] **Step 2: Run external reviewer acceptance**

Reviewer begins at one visible creature event, traverses source/control evidence, corrupts and sees specimen rejection, reruns the valid specimen offline, and explains discoveries/nonclaims plus a lineage-preserving extension.

- [ ] **Step 3: Reconcile the claim register and study report**

Every public sentence that states a result resolves to `SUPPORTED`, `COUNTEREVIDENCE`, `WITHHELD`, or `OUT_OF_SCOPE` with exact artifact routes. Remove or downgrade unsupported copy.

- [ ] **Step 4: Run the final launch gate**

Run:

```sh
PYTHONPATH=src python3 -m unittest discover -s tests -v
PYTHONPATH=src python3 -m ancestral_forge.cli study verify --output artifacts/launch-study-v1
cd web
npm test
npm run typecheck
npm run build
npm run media:verify
npm run test:e2e
```

Then run the extracted specimen verifier/tests on macOS and Ubuntu, production smoke against the recorded deployment, rollback smoke against the recorded target, mobile/desktop/audio/motion/media-failure checks, deployment-receipt hash validation, and `git status --porcelain=v2`. Expected: every command exits zero and Git output is empty.

- [ ] **Step 5: Commit**

Commit: `docs: seal living forge launch evidence`

## Self-Review Record

- Spec coverage: 33-seed study, ablations, fault injections, claims, portable clean-room specimen, bounded execution, retention, performance, deployment custody, cold-AI evaluation, and external acceptance are assigned.
- Step scan: study, destructive controls, specimen, production runner, deployment, and final review are independently rejectable deliverables.
- Type consistency: sealed Phase A bundles feed study/specimen; Phase B `RunTransport` is shared by local/production; deployment and launch receipts reference immutable commit/artifact hashes.
- Review focus: missing seeds, cross-arm contamination, unsafe/laundered specimen, duplicate/orphan production runs, and alias/source mismatch have owning tests.
- Proportion: current external API lookup is isolated to the production-adapter task; all application-owned behavior and evidence requirements are exact.
