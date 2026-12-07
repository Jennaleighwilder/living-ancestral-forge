# Full Murder release receipt

Date: 2026-12-07

Implementation commit: `6c9059a20f4468d246b658bf73b6d4b0cd9372ff`

Preview source commit: `6c9059a20f4468d246b658bf73b6d4b0cd9372ff`

Branch: `forge-helix-vault`

## Release status

`[VERIFIED]` The Full Murder production authority, real Mirror engine, durable Neon ledger, production-only signing and scramble authority, dual Helix custody, final download, and the verifier carried inside the downloaded `.wren-gift` have now been exercised together. The corrected protected Preview run passed before the identical commit was promoted. The corrected public Production run then passed all seven rooms and independently verified the downloaded final artifact offline. This status covers the Full Murder authority and gift release; it does not rename the separately tracked Rooms III–VII music program as complete.

## `[VERIFIED]` Public Production authority and final release

- Production deployment: `dpl_BYLyBJ4Mgbmx7NxXX1GhYSNeFF3e`.
- Stable URL: `https://living-ancestral-forge.vercel.app`.
- Exact Git source: `Jennaleighwilder/living-ancestral-forge`, branch `forge-helix-vault`, commit `6c9059a20f4468d246b658bf73b6d4b0cd9372ff`.
- Corrected protected Preview proof: 1/1 Playwright live test passed in 3.3 minutes on `dpl_4Da3x9cV32hRK7ey6VoAVxvWaZkJ`.
- Corrected public Production proof: 1/1 Playwright live test passed in 3.6 minutes.
- The live proof admitted six signed rooms, bound seven Mirror observations, generated seven derived reflections, sealed the Mirror preseal, received signed `HARMONY`, assembled the final generation-one gift, required `x-helix-custody: dual`, and downloaded the distinct final link from the sealed Murder artifact heart.
- Downloaded filename: `full-murder-ba0dfd076143.wren-gift`.
- Downloaded byte count: `10,242,206`.
- Downloaded SHA-256: `254516b53992075a98f03c2264d65e494cb1751767815fd41de97fa65b4ef9db`.
- The archive contains the parent preseal, the Forge specimen and verified bundle, the Mirror dossier/operator/handoff, all six signed room receipts, the Conductor receipt, render receipts, kernel WASM and manifest, transcript, verification key, rule provenance, and dependency-free `murder/verify.mjs`.
- A clean temporary extraction ran `node murder/verify.mjs .` from the artifact itself and returned `status: VERIFIED`, `classification: HARMONY`, gift root `sha256:42ac709889a30f4cd639fcf3d188896d1027714ba8d20842e3b2203f9b311340`, and capsule SHA-256 `17e0b76b0743d9b002411961a11941e6c011a181ffba0232e9e950b2b76ef9f5`.
- The durable Helix ledger records the same object as `MATERIALIZED_VERIFIED`, with hot provider `vercel-blob`, cold provider `s3-compatible`, S3 VersionId `3L2MFk51G8b0usnYLcq0uizLTFjRuHNB`, and transition receipt `sha256:f72bd84ab48abfc3cfa94924dc69ce3445f7fbc2ce5a9022cd1e80ea4d0588ed`.
- Production request evidence records HTTP 200 for Mirror reflections, both Mirror runtime seals, and the final artifact route. The production deployment returned zero runtime error records during the proof window.
- Earlier failed custody attempts remain preserved in the ledger as `DEGRADED` or `REMOTE_ONLY`; they were not erased or rewritten after the vault was repaired.

## `[VERIFIED]` Historical protected Preview and fail-closed boundary

- Deployment: `dpl_AzrZScNKdqYZ5aT6DQQHbuo7NHkP`.
- URL: `https://living-ancestral-forge-aerftyeen.vercel.app`.
- Target: Vercel Preview, protected by Vercel Authentication.
- Git source: `Jennaleighwilder/living-ancestral-forge`, branch `forge-helix-vault`, commit `3cafc37`.
- Vercel cloned the exact branch and commit and reported `READY` after a 41-second build.
- The optimized deployment compiled the root page and every Murder, Mirror, render, recovery, evidence, bundle, and artifact route.
- An authenticated preview request returned HTTP 200 and rendered `Living Ancestral Forge` and `Murder Lock`.
- An authenticated commission request to `POST /api/murder/sessions` returned HTTP 503 with `Murder authority unavailable`.
- That refusal is the intended integrity boundary: the preview emitted no session, receipt, verification key, or artifact while durable storage and signing material were absent.
- Vercel Authentication remains enabled. No automation bypass secret remains on the project.

## `[VERIFIED]` Murder kernel and signed room lifecycle

- The pinned Rust kernel passed 8 native integration tests: 4 golden-vector tests and 4 state-machine tests.
- Two clean container builds produced the same WASM bytes.
- WASM SHA-256: `3d1aa89a83e782a66bd03f838636d952de079386b22de198d270075c0839d36f`.
- Native vector SHA-256: `b308acbda860a9cd2f9bc0ef4dabb0b637660c95ee53744cd2126bdbef16339d`.
- All 33 transformations match the sealed reference vector.
- The authority rejects room skips, stale heads, forks, replayed writes, and tampered signatures.
- Three SCARs enter LOCKJAW. C–E–G recovery preserves all three strikes and admits the next correct attempt as attempt four.
- Gate 33 returns only `SILENCE`, `DISCORD`, or `HARMONY`.

## `[VERIFIED]` Clean-browser Russian-doll path

Command: `cd web && npm run test:e2e`

Result: 29/29 Playwright tests passed in one deterministic authority worker.

The browser gate proves:

- six rooms are admitted sequentially through all 32 pre-Conductor tumblers;
- each room returns a signed receipt before the next room exists in the DOM;
- the Room VII aperture is reachable only after six signed admissions;
- each room aperture opens before its presentation media;
- its Mirror observation must be authorized and bound before its sensory cue can render;
- the clean path reaches a signed `HARMONY` Conductor receipt;
- SCAR, LOCKJAW, C–E–G recovery, refresh, reconnect, tamper freeze, stale-tab fork rejection, reduced motion, media failure, media skip, and proof-layer withholding all remain operable;
- presentation media never authorizes a room transition.

The local browser authority uses the real WASM kernel, real `MurderAuthority`, Ed25519 signatures, real API routes, and the process-local compare-and-swap store. It is enabled only when `NODE_ENV=development` and `MURDER_E2E_MODE=1`; a unit test proves production cannot enable it.

## `[VERIFIED]` Web, production-build, and media gates

- Deployment contract: 2/2 passed.
- Vitest: 283 passed, 1 intentionally skipped.
- TypeScript: passed with `tsc --noEmit`.
- Optimized Next.js production build: passed.
- Murder API routes compiled for sessions, attempts, recovery, Conductor, render receipts, and artifact assembly.
- Media provenance: 64/64 passed.
- Media budget: 11 cues; 3,803,686 initial bytes; 26,899,176 initial decoded pixels.
- Production configuration fails closed without the database, signing key, scramble secret, and Forge engine boundary.
- Production rejects a non-durable Murder store.

## `[VERIFIED]` Python laboratory suite

Command: `PYTHONPATH=src python3 -m unittest discover -s tests`

Result: 221/221 tests passed in 156.831 seconds.

The previously unavailable authored previsual packet was recovered byte-for-byte from the earlier Full Murder worktree rather than reconstructed. The packet includes `previsual-manifest-v1.json`, both parent motion sources, both extracted endpoint images, all 30 authored collage frames, and the retained Room II source plate. One dataless iCloud frame was explicitly materialized through Finder before copy; every recovered file was then byte-compared against its source. The recovered manifest SHA-256 is `339ba3ab0b748a4b073633b12fcd7a7951117f626cc75e62828c046d47f85ed7`.

The formerly failing collage-provenance integration test passed 7/7 before the entire suite was run. The full suite also exercised real local Mirror-final, Mirror-runtime, Forge-runtime, rejection-boundary, and receipt-chain cases. The intentionally invalid receipt and manifest fixtures still report `INVALID` as their expected test evidence; the suite result is clean.

Regenerated reference hashes:

- `experiment-report.json`: `9df1d91291269cde811caa5785e232184686a47bf3c551f451c50f9d2a222749`
- `manifest.json`: `17a379a725474f3bf25237ac335ce9f9c8bb02267e829dcef5a76e5256d9bc9e`

Both match the pinned specification.

## `[VERIFIED]` Final production `.wren-gift`

The production proof now satisfies the previously withheld release conditions in one immutable run: durable ledger, Production signing key and scramble authority, HTTPS Mirror compiler, dual Helix custody, six signed rooms, seven Mirror observations, signed `HARMONY`, final deposit, distinct final download, offline self-verification, and recorded deployment, object, version, receipt, capsule, and gift-root hashes. The preseal remains separately downloadable and separately named; the corrected live selector cannot mistake it for the final Murder gift.
