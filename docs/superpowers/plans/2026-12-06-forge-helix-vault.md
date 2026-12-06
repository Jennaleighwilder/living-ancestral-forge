# Forge Helix Vault Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every final `.wren-gift` and future Forge artifact a content-addressed, dual-custody object whose Neon identity strand, private Vercel Blob hot copy, independent S3-compatible cold copy, lineage, and recovery receipts must all agree before the artifact can be released or executed.

**Architecture:** Neon is the append-only authority for identity, lineage, state, location receipts, and recovery history. Payload bytes are stored under one digest-derived immutable key in a private Vercel Blob store and an independently credentialed S3-compatible cold bucket. A fail-closed Helix coordinator hashes before side effects, resumes idempotently after partial writes, commits `MATERIALIZED_VERIFIED` only after both custodians return matching evidence, verifies bytes again on every read, and repairs a missing/corrupt hot copy from the verified cold copy without rewriting history. The existing Murder authority remains the room-transition authority; the final-gift route becomes the first production consumer of Helix custody.

**Tech Stack:** TypeScript 5.9, Next.js 16 route handlers, Vitest, Zod, Neon Postgres, `@vercel/blob`, AWS SDK v3 S3 client, SHA-256, canonical JSON, Node streams/filesystem.

**Spec:** `docs/architecture/living-ancestral-forge-complete-system-spec-v1.md` storage and uncoil sections.

## Global Constraints

- Work in an isolated managed Git worktree based on `feature/full-murder-kernel`; preserve the source checkout and all user changes.
- Develop test-first. Each task starts with an observed failure for the requested behavior and ends with focused tests, typecheck, and the relevant regression gate.
- Never accept a pathname, ETag, provider success status, database row, or local file alone as proof of artifact identity.
- Derive the object key only from a validated lowercase SHA-256 digest: `helix/v1/sha256/<first-two>/<digest>`.
- Do not overwrite or delete payloads as compensation. Cross-store failures create safe immutable orphans that an idempotent retry reconciles.
- Keep private payloads private. Never serialize storage credentials, signed provider URLs, human subject data, or artifact bytes into receipts or logs.
- A final gift is not downloadable, executable, or `MATERIALIZED_VERIFIED` until hot, cold, and authority receipts agree on digest and byte count.
- `DEGRADED`, `QUARANTINED`, `REGISTERED`, `MATERIALIZING`, `REMOTE_ONLY`, and `RETIRED` are ineligible for execution.
- The cold provider adapter remains S3-compatible and provider-neutral. Paid provisioning happens only after adapter/coordinator tests pass and the exact provider, price, and retention settings are visible.
- Production runtime reads configuration lazily. Missing Neon, Blob, cold-S3, or custody-required configuration fails closed without breaking `next build`.
- Preserve the existing Murder signing, CAS, 33-voice transcript, final compiler, `.wren-gift` bytes, and verified bundle semantics.

## Review Focus

- Conflicting bytes or metadata for the same digest.
- Concurrent identical deposits and idempotent retries.
- Hot success plus cold failure; both uploads plus authority commit failure.
- Missing/corrupt hot copy recovered only from a verified cold copy.
- Missing/corrupt cold copy quarantined instead of silently downgraded.
- Oversize bodies, traversal-shaped identifiers, cross-run artifact reuse, and unbounded retry/cost amplification.
- Local iCloud placeholders never qualifying as materialized evidence.
- No public Blob URL, secret, or human evidence leaking through headers, logs, SQL receipts, or portable gifts.

---

### Task 1: Define the Helix identity and custody contracts

**Files:**

- Create: `web/src/server/helix/contracts.ts`
- Create: `web/src/server/helix/canonical.ts`
- Create: `web/src/server/helix/contracts.test.ts`

- [x] Write failing tests for strict digest/role/MIME/run/generation schemas, the seven legal materialization states, canonical object keys, canonical rung digests, and rejection of unknown signed fields. RED: import resolution failed because the Helix contract modules did not exist.
- [x] Define `HelixObjectIdentity`, `HelixLocationReceipt`, `HelixTransitionReceipt`, `HelixRecoveryReceipt`, `HelixDepositRequest`, `HelixDepositResult`, and typed error codes.
- [x] Bind each canonical identity rung to digest, byte count, MIME, semantic role, run ID, generation, parent digest, prior chain head, hot/cold location evidence, state, and timestamp.
- [x] Validate keys and headers without accepting slashes, mixed-case digests, negative sizes, unbounded metadata, or arbitrary provider fields.
- [x] Run `npx vitest run src/server/helix/contracts.test.ts` from `web/` and record the exact result: 1 file, 8 tests passed. `npm run typecheck` also passed.

### Task 2: Build the authority strand with append-only CAS transitions

**Files:**

- Create: `web/src/server/helix/identity-store.ts`
- Create: `web/src/server/helix/memory-identity-store.ts`
- Create: `web/src/server/helix/neon-identity-store.ts`
- Create: `web/src/server/helix/identity-store.contract.test.ts`
- Create: `web/src/server/helix/neon-identity-store.test.ts`

- [x] Write failing contract tests for idempotent registration, conflicting digest metadata, stale chain heads, illegal state transitions, append-only receipts, duplicate receipt IDs, concurrent compare-and-swap, and cold-to-hot recovery append. RED evidence: the first recovery contract failed with `TypeError: store.appendRecovery is not a function`; durable tests then failed on the absent receipt registry, semantic-binding table, registration function, and recovery function.
- [x] Implement one identity-store interface and a deterministic in-memory implementation used as a real contract target, not as production substitution.
- [x] Create Neon tables for objects, immutable semantic bindings, a global receipt registry, locations, transitions, and recoveries; reject UPDATE/DELETE of semantic/evidence/history tables with triggers.
- [x] Implement registration, transition, and recovery SQL functions that row-lock the object where state changes occur, compare the expected chain head, validate the legal transition graph, and append the new receipt atomically.
- [x] Make schema migration idempotent and expose durability on the authority interface so production runtime can reject memory authority when Task 6 binds configuration.
- [x] Run the memory and SQL contract suites: 2 files passed, 13 tests passed. The disposable Neon integration test was `SKIPPED` because `HELIX_TEST_DATABASE_URL` and `HELIX_TEST_DATABASE_DISPOSABLE=1` were not configured. `npm run typecheck` passed.

### Task 3: Implement immutable hot and cold payload adapters

**Files:**

- Create: `web/src/server/helix/object-store.ts`
- Create: `web/src/server/helix/memory-object-store.ts`
- Create: `web/src/server/helix/vercel-blob-store.ts`
- Create: `web/src/server/helix/s3-cold-store.ts`
- Create: `web/src/server/helix/object-store.contract.test.ts`
- Create: `web/src/server/helix/vercel-blob-store.test.ts`
- Create: `web/src/server/helix/s3-cold-store.test.ts`
- Modify: `web/package.json`
- Modify: `web/package-lock.json`

- [x] Write failing adapter-contract tests for create-once, same-bytes idempotency, conflicting existing object, private read, missing object, metadata/size mismatch, and bounded streaming. RED evidence: each focused suite first failed on its intentionally absent module.
- [x] Add pinned compatible versions of `@vercel/blob@2.9.0` and `@aws-sdk/client-s3@3.1185.0` through npm so the lockfile is authoritative. Override the vulnerable nested `@vercel/cli-config` Zod to the already-pinned `4.6.7`; `npm audit` reports zero known vulnerabilities.
- [x] Implement Vercel Blob writes with `access: "private"`, no random suffix, no overwrite, and digest-derived pathname; verify the returned pathname and an origin-bypassing private read before emitting location evidence.
- [x] Implement S3-compatible writes with `IfNoneMatch: "*"`, base64 `ChecksumSHA256`, digest/byte-count metadata, mandatory version evidence, and configured server-side encryption; verify via checksum-enabled `HeadObject` and a bounded full read.
- [x] Treat a provider precondition conflict as idempotent only after a full verified read matches the expected digest and byte count.
- [x] Keep provider clients injectable so tests exercise the adapter's exact request/response contract without network access.
- [x] Run all object-store contract and adapter tests: 3 files, 13 tests passed. `npm run typecheck` passed.

### Task 4: Coordinate dual custody, retry, quarantine, and recovery

**Files:**

- Create: `web/src/server/helix/vault.ts`
- Create: `web/src/server/helix/vault.test.ts`

- [x] Write failing tests for success, concurrent identical deposits, metadata conflict, hot failure, cold failure, authority failure after both uploads, retry from `DEGRADED` and `REMOTE_ONLY`, oversize input, tampered hot bytes, tampered cold bytes, both copies missing, and a lying restore adapter. RED evidence: the restore-verification test resolved before the explicit post-restore read was added.
- [x] Hash and count bytes before side effects; enforce the configured maximum and exact semantic binding.
- [x] Register `REGISTERED`, write/verify hot custody, write/verify cold custody, then compare-and-swap to `MATERIALIZED_VERIFIED` with one canonical transition receipt.
- [x] Record `DEGRADED` for hot-only custody and `REMOTE_ONLY` for cold-only custody; preserve enough evidence for a bounded idempotent retry and never release bytes from either state.
- [x] On read, require a verified identity row, stream and re-hash the hot copy, and release only after exact digest/size agreement.
- [x] If hot is missing, verify cold bytes first, transition to `REMOTE_ONLY`, restore hot immutably, re-read it, append a recovery receipt, and only then release. If corrupt bytes already occupy the immutable hot digest key, quarantine rather than violate the global no-overwrite rule.
- [x] If cold is missing/corrupt during recovery, or restored hot still mismatches, transition to `QUARANTINED` and fail closed.
- [x] Cap each operation to one hot and one cold attempt plus the single required verification reads; make retry decisions state-based so failures cannot create unbounded provider writes.
- [x] Run `npx vitest run src/server/helix/vault.test.ts`: 1 file, 11 tests passed. `npm run typecheck` passed.

### Task 5: Add safe local materialization and uncoil

**Files:**

- Create: `web/src/server/helix/materializer.ts`
- Create: `web/src/server/helix/materializer.test.ts`

- [x] Write failing tests for non-iCloud destination enforcement, symlink/path traversal, existing corrupt file, interrupted promotion, durable directory sync, and verified re-use. RED evidence: the suite first failed on its intentionally absent materializer module.
- [x] Resolve the exact bounded ancestor closure from the identity strand before downloading. Descendants are deliberately excluded: future branches are not dependencies of the requested object and must not be silently uncoiled.
- [x] Reject destinations inside iCloud-managed roots and any unresolved/symlinked escape before downloading bytes.
- [x] Write into a same-filesystem create-once temporary file, hash/count against authority, fsync and make it read-only, then promote with an atomic no-clobber hard link and fsync the containing directory. Ordinary POSIX rename was rejected because it can overwrite a raced target.
- [x] Emit a separate local-materialization receipt only after the promoted file is byte-verified; do not rewrite the remote dual-custody `MATERIALIZED_VERIFIED` state. Remove only the exact owned temporary file on failure.
- [x] Run the focused materializer suite in disposable non-iCloud directories: 1 file, 5 tests passed. `npm run typecheck` passed.

### Task 6: Bind final `.wren-gift` release to Helix custody

**Files:**

- Create: `web/src/server/helix/runtime.ts`
- Create: `web/src/server/helix/runtime.test.ts`
- Modify: `web/src/server/murder/api-runtime.ts`
- Modify: `web/src/app/api/murder/sessions/[sessionId]/artifact/route.ts`
- Modify: `web/src/app/api/murder/api.test.ts`

- [x] Write failing runtime tests for missing Blob, cold-S3, max-size, and custody-required configuration; prove production refuses a memory identity store. RED evidence: the focused suite failed because `./runtime` did not exist.
- [x] Write failing API tests proving a compiled gift is withheld when either custodian or the authority commit fails, and that retry returns the identical gift after custody reconciliation. RED evidence: the route returned `200` while the custody double was rejecting.
- [x] Construct the production vault lazily from `DATABASE_URL`, Vercel OIDC/Blob store identity, and cold-S3 settings.
- [x] After `FinalGiftCompiler` verifies/reassembles the gift, deposit the exact bytes with role `wren-gift`, run/generation/parent bindings, and the final archive digest.
- [x] Return the existing gift bytes only after `MATERIALIZED_VERIFIED`; add non-secret `x-helix-object-sha256`, `x-helix-receipt-id`, and `x-helix-custody: dual` headers.
- [x] Preserve all existing Wren/Murder headers and exact byte output; do not expose storage URLs or provider IDs.
- [x] Run the focused API/runtime suites, full Helix suite, `npm run typecheck`, and `npm run build`. Result: 10 focused files passed plus 1 live Neon integration skipped (76 passed, 1 skipped); full gate passed 47 files plus 1 skipped (268 passed, 1 skipped); typecheck and production build passed; npm audit reported 0 vulnerabilities.

### Task 7: Reconciliation, cost guards, and operator receipts

**Files:**

- Create: `scripts/helix_reconcile.mjs`
- Create: `scripts/helix_reconcile.test.mjs`
- Create: `scripts/helix_cold_recovery.mjs`
- Create: `scripts/helix_cold_recovery.test.mjs`
- Modify: `web/package.json`
- Modify: `.env.example` or `web/.env.example`
- Create: `docs/operations/forge-helix-vault.md`

- [x] Write failing tests for dry-run reconciliation, bounded page size, orphan reporting, degraded repair, quarantine reporting, redacted logs, and cold-only disaster recovery. RED evidence: the operator suite failed because `./operator` did not exist; both CLI suites then failed because their scripts did not exist; catalog adapter tests failed because no store exposed `listPage`.
- [x] Add dry-run-by-default commands that reconcile authority/hot/cold evidence without deleting objects.
- [x] Require explicit object digest and receipt chain head for any repair; never accept a broad prefix as a destructive target.
- [x] Document least-privilege credentials, retention/versioning/object-lock recommendations, max object size, retry caps, provider request budgets, alerts, and rotation/revocation.
- [x] Document the exact environment contract without secret values.
- [x] Run script tests, the full Helix suite, typecheck, and build. Result: 5 operator CLI tests passed; full gate passed 48 test files plus 1 disposable Neon integration skipped (275 passed, 1 skipped); typecheck and production build passed; npm audit reported 0 vulnerabilities.

### Task 8: Provision, deploy, and prove cold recovery

**Files:**

- Create: `docs/production/forge-helix-vault-receipt.json`
- Modify: `docs/architecture/living-ancestral-forge-complete-system-spec-v1.md`
- Modify: `docs/superpowers/plans/2026-12-06-forge-helix-vault.md`

- [ ] Show the exact private-Blob and cold-provider price/retention configuration before activating paid resources.
- [ ] Connect a private Vercel Blob store to the Forge frontend project using OIDC rather than a committed long-lived token.
- [ ] Provision an independently credentialed S3-compatible bucket with versioning, encryption, lifecycle, and public access disabled.
- [ ] Configure preview-only environment variables first; never print secret values into the receipt.
- [ ] Run migrations, deploy a preview, and exercise one sealed Murder run through final-gift compilation and dual-custody release.
- [ ] Verify the downloaded bytes, archive SHA-256, gift root, Murder capsule SHA-256, Helix receipt, Neon state, hot read, and cold read.
- [ ] Simulate loss of the hot copy only through a dedicated disposable verification object, recover from cold custody, and verify the recovery receipt and identical bytes.
- [ ] Record deployment ID, source commit, object digest, byte count, non-secret store identifiers, transition/recovery receipt IDs, test commands, result hashes, and timestamps.
- [ ] Request review, address findings, rerun the complete release gate, and only then consider production promotion.
