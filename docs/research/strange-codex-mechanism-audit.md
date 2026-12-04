# Strange Codex Mechanism Audit

**Audit date:** 2026-12-02  
**Requested name:** Strange Codex  
**Repository name:** `stenwge-codex`  
**Source revision:** `55ee3b24b718ce19fda3d3ffde908cc95c825125`  
**Production deployment:** `dpl_852VbA7XSf589rpxTG4fawUvTSkK`  
**Purpose:** identify the real mechanisms behind the strange-bird movie/song
front end and decide what the Living Ancestral Forge should inherit.

## 1. Evidence set

The preserved evidence is under
`source-archive/prior-art/strange-codex/`:

- `snapshot/`: exact 78-file `main` snapshot;
- `stenwge-codex-all-refs.bundle`: complete 32-commit, 11-ref Git bundle;
- `SNAPSHOT_SHA256SUMS`: SHA-256 for every committed snapshot file;
- `SOURCE_HISTORY.txt`: all-ref commit history in timestamp order;
- `PROVENANCE.json`: repository, deployment, media, build, and signature
  receipts;
- `THREAD_SEARCH.json`: the Codex source-thread search and its unknown result.

The source snapshot is pinned by:

- commit `55ee3b24b718ce19fda3d3ffde908cc95c825125`;
- tree `bd08e64def97107a62785b1cb8bdb806f8d8239c`;
- bundle SHA-256
  `82e86d2ce63f94b6a4d0316713af8cd6a9e4196f5512ba9d7d4ca674a9ef22cf`.

The production domain returned HTTP 200 for `/`, `/lab`, `/api/codex`,
`/api/verify`, and `/api/evidence` on the recorded deployment.

## 2. The architecture that actually exists

Strange Codex has three coupled layers.

### 2.1 Front stage: a timed film-song story

`StenwgeCodex.tsx` runs an eight-chapter, 96-second autonomous sequence. One
clock drives chapter selection, narrative text, code fragments, scene state,
and playback controls. The stage combines:

- a 29.041667-second H.264 portrait bird film;
- a 205.39-second AAC stereo song master;
- a Web Audio analyser publishing broadband, low, and high energy;
- WebGL brine, moon, fish, boot, creature, code-rain, and particle-bird scenes;
- timed incident-report prose and source-code fragments;
- keyboard navigation, a REPL, console commands, achievements, and hidden
  routes.

The media are real archived files, not placeholders:

- song SHA-256:
  `ae0fd462d63798990f487e0481fef8e351fd809421bbb1a222d5a56a14407152`;
- bird film SHA-256:
  `5b9e3817b4a85a716bfe00ef3638f90f2fb69cbd2e8ddc91e6cc24d656f0d9fe`.

### 2.2 Back stage: nine executable browser laboratories

The `/lab` wing is a second product behind the story, not a decorative
section. It contains nine instruments: Lisp, BF→WASM, Raft, Gray–Scott,
Merkle/attestation, SSE streaming, neural cellular automata, SDF ray marching,
and a live GLSL compiler.

### 2.3 Evidence stage: claims, seals, and a portable verifier

The later commits add a claim registry, runtime badge adjudication, build-time
source-span commitments, an Ed25519 signature over the evidence seal, and a
single-file portable verifier. The system can downgrade its own unsupported
claims instead of rendering a hand-authored badge as proof.

This is the strongest architectural precedent for the Forge: invitation,
instrument, and receipt are different views of one work.

## 3. Mechanism findings

| Mechanism | Status | What the code establishes | Boundary or defect |
|---|---|---|---|
| Timed narrative engine | VERIFIED | One requestAnimationFrame clock deterministically maps 96 seconds into eight chapters and drives prose, code, media, and scene cues. | It is time-authoritative, not event-authoritative. The Forge must drive rooms from verified domain events. |
| Song-reactive visuals | VERIFIED | `AmbientAudio.tsx` connects the archived master through an `AnalyserNode` and publishes RMS/low/high energy used by WebGL scenes. | Audio energy changes presentation only. This separation is worth preserving. |
| Strange-bird film | VERIFIED | `VideoStage.tsx` plays the archived portrait H.264 loop in a bounded film window. | It is an existing Grok-made source artifact. It is not a production method for the Forge's authored stop-motion films. |
| Particle bird | VERIFIED | `StenwgeBird.tsx` updates a 700-point cursor-following trail and gates its appearance by chapter state. | The bird is a visual actor, not an evidence-bearing process. |
| Lisp interpreter | PARTIAL | The source implements tokenization, parsing, lexical environments, closures, `let` variants, recursion, lists, higher-order functions, strings, and printing. | The advertised tail-call trampoline is not wired into evaluation: `makeTail` and `isTail` are unused, and closure recursion re-enters `evalNode`. Do not inherit the tail-call claim. |
| BF→WASM compiler | PARTIAL | `bfwasm.ts` hand-emits a valid WebAssembly module, imports memory/I/O, instantiates it, and runs the compiled function. | Pointer movement trusts programs to remain in bounds and bracket balance is not explicitly validated before emission. It is a real compiler with a deliberately narrow safety envelope. |
| Raft laboratory | PARTIAL | Five client-side nodes exchange timed requestVote, voteGranted, append, and appendAck messages; elections, death/revival, and simple log propagation are visible. | It is an educational simulation, not full Raft: no `prevLogIndex`/`prevLogTerm`, no per-follower next index, append acknowledgements do not advance commit, and followers replace their whole log. The separate `/api/raft` route is randomized voting, not Raft. |
| Gray–Scott GPU simulation | VERIFIED | Raw WebGL2 ping-pongs two RGBA32F framebuffers, applies the coupled reaction–diffusion equations eight times per rendered frame, and supports feed/kill and brush input. | Requires float framebuffer support. |
| Story hash chain | VERIFIED | `/api/codex` hashes canonical chapter records into a parent-linked SHA-256 chain; the browser independently recomputes every link. | This is a linear hash chain, not a branching Merkle tree. The label should remain precise. |
| Story Ed25519 attestation | VERIFIED | The current chain tip signature independently verifies against the published rotated public key. The route refuses to serve a stale signature. | The retired private key remains in Git history and is correctly declared compromised. |
| Merkle lab integration | PARTIAL | The chain and current Ed25519 artifacts are valid. | `/lab/merkle` still expects `s.hmac.publicHint`, while current `/api/verify` returns `checksum`. The live lab can throw before Ed25519 verification. This is the clearest example of front/back schema drift. |
| SSE dream stream | VERIFIED | `/api/dream` emits `open`, `token`, and `done` events through a real `ReadableStream`; the page consumes them with `EventSource`. | The text is deterministic corpus stitching, not an LLM. The source says so. |
| Neural cellular automaton | VERIFIED | WebGL2 MRT stores 16 channels in four float textures; every step computes identity/Sobel perception, a 48→32→16 ReLU MLP, stochastic firing, residual updates, and an alive mask. | The weights are analytic and hand-authored, not learned. The page discloses this correctly. |
| Ray-marched moon scene | VERIFIED | One GLSL fragment shader sphere-traces SDFs for boot, mouse, cat, sea, and moon with primary, shadow, normal, and AO sampling. | It is a graphics instrument, not an experimental result. |
| Live shader compiler | VERIFIED | The page compiles user-edited GLSL 300 ES through the WebGL driver, reports driver errors, and renders the program continuously. | Browser/GPU capability is the execution boundary. |
| Klatt-style speech | VERIFIED | `klatt.ts` maps text to a fixed phoneme inventory and synthesizes an offline AudioBuffer through hand-coded resonators and noise sources. | It is approximate formant synthesis, not neural TTS. |
| Evidence badge enforcement | VERIFIED | `adjudicate()` downgrades unsealed documentary claims; the claim registry and API share the same verdict code. | A commitment supports exact comparison only for someone holding the private source. It does not independently establish that the source itself is true. |
| Evidence-seal attestation | VERIFIED | The archived evidence seal's Ed25519 signature independently verifies, and the portable HTML carries the seal, signature, public key, and verifier. | Some comments in older code still describe the retired story key as intentional. Current route behavior and commit history supersede those stale comments. |
| Clean production build | VERIFIED | A clean `npm ci && npm run build` compiled TypeScript and generated all 23 static/dynamic routes. | There is no test suite in the repository. Build success is not behavioral coverage. |
| Dependency state | PARTIAL | The lockfile installs reproducibly. | `npm audit --omit=dev` reports 8 known vulnerabilities: 2 moderate, 4 high, 2 critical, including direct `next@16.2.9`; npm reports `16.5.0` as the non-major fix. The Forge must not inherit this lockfile. |

## 4. What is unusually strong

### 4.1 The front door is a work of art and the back room is executable

The cinematic layer is not the research claim. It creates curiosity, then
leaves a real laboratory to inspect. That is the exact emotional/technical
double response the Forge needs.

### 4.2 The source is exposed at multiple depths

A casual visitor gets a film and song. A curious visitor gets code fragments,
keyboard controls, hidden endpoints, and a REPL. A technical reviewer gets
nine live instruments, APIs, hashes, signatures, and a portable verifier.

### 4.3 The project corrects its own earlier overclaim

The September 3 history records a meaningful hardening sequence:

1. evidence contract;
2. graded private commitments;
3. keyed hiding for low-entropy spans;
4. portable signed archive;
5. rotation of a story-chain key after recognizing that its private half was
   public and therefore forgeable.

That sequence is itself useful prior art. The correction was encoded into the
product instead of explained away.

### 4.4 Media and computation already share a bus

The audio analyser and chapter state are shared across React and WebGL. The
Forge should retain the shared-bus idea but replace the free-running chapter
clock with immutable Forge events.

## 5. What must not be copied unchanged

### 5.1 One timeline cannot be the authority

Strange Codex can let a 96-second clock choose the current truth because it is
telling a fixed story. The Forge is running trials whose branches, failures,
retries, and terminal receipts vary. Its state machine must be authoritative;
film time can only be a projection of an already accepted transition.

### 5.2 The lab must not drift from its API

The Merkle page/API mismatch demonstrates why each Forge room needs a versioned
schema, consumer contract tests, and an end-to-end browser test. No component
may cast a fetched object to the shape it wishes existed.

### 5.3 Discovery cannot hide the serious work

Strange Codex rewards scavenging. The Forge may keep small discoveries, but the
room's evidence, current claim, live trace, and research bench must be
deliberately reachable. A technical reviewer cannot be asked to find the real
lab through a console joke.

### 5.4 Labels must match mechanisms

Use:

- “linear hash chain,” not “Merkle tree,” unless a real branching tree is built;
- “client-side Raft simulation,” not “distributed cluster”;
- “hand-authored NCA weights,” not “trained model”;
- “deterministic streamed generator,” not “LLM”;
- “recursive Lisp interpreter,” not “tail-call safe,” until the trampoline is
  actually tested.

### 5.5 The final Forge motion method remains authored stop motion

The archived bird film is important source history. The new room films remain
practical or authored cut-paper stop motion with registered frames. Strange
Codex contributes the film-window choreography and media/event bus, not a
license to generate generic transition clips.

## 6. Inheritance map for the Living Ancestral Forge

| Strange Codex mechanism | Forge inheritance | Change required |
|---|---|---|
| Movie/song front stage | The asleep cabinet, score, and room-opening films invite entry. | Replace autonomous chapter time with verified event time. |
| Research wing | Every unlocked shell exposes a room-specific research bench behind the ritual face. | The bench is part of the main field book, not a separate hidden product. |
| Shared media state | One cue bus drives film frame, sound accent, room light, selected trace event, and evidence focus. | The cue bus is read-only and consumes a sealed event mapping. |
| Code fragments | The active event exposes the exact Forge source span and trace pulses. | Source comes from the recorded revision and file hash, never hand-copied display text. |
| REPL/console depth | An advanced observatory can query the immutable run bundle. | No command may mutate authoritative state or fabricate status. |
| Achievement bus | Proof obligations become visible shell progress. | Unlocks are derived from receipts, not localStorage clicks. |
| Hash chain + Ed25519 | Run receipts, manifest, source closure, and portable specimen are hash-linked and signed where a real signing key is available. | Separate integrity, authenticity, and evidence semantics in the UI. |
| Evidence adjudication | Every public claim is machine-registered and can downgrade to `UNKNOWN`, `WITHHELD`, or `COUNTEREVIDENCE`. | Use Forge-native claim states and exact run receipts. |
| Portable verifier | The final Gift Forge emits a host-independent specimen with verification instructions. | CPython 3.12 stdlib verifier remains the normative portability path. |
| Live browser instruments | Research benches may include trace, ablation, rollback, and canonicalization instruments. | Each instrument must answer a Forge research question; graphics demos alone do not count. |

## 7. Room-specific front-stage/back-stage contract

Every shell has three inseparable surfaces:

1. **Ritual face:** the room and creatures communicate the event in the
   story-world.
2. **Transition film:** an authored stop-motion sequence bridges the verified
   previous state to the authoritative next state.
3. **Laboratory reverse:** the same selected event opens its trace, controls,
   receipts, counterfactuals, and reproduction command.

The room unlock is therefore not “watch a clip, then see a dashboard.” The
architecture opens while the linked film plays; its final registered frame
lands on the real next-room state; the research bench is already focused on
the causal event when control returns.

The seven benches are:

| Shell | Research bench |
|---|---|
| Commission | canonical request builder, environment freeze, and digest verifier |
| Twin Nursery | matched-arm inspector, candidate/case-set equality, and ranking counterfactual |
| Public Corridor | expected/actual matrix, trace-to-case links, and counterexample viewer |
| One-use Hidden Gate | commitment lifecycle, access counter, disclosure-after-seal verifier |
| Restoration Chamber | fault injection, before/after tree diff, and rollback invariant |
| Admission Archive | PREPARED/COMMITTED/ABORTED transaction trace and lineage-edge proof |
| Portable Gift Forge | source closure, claim register, signature/integrity checks, and clean-room reproduction |

## 8. Source-conversation boundary

The exact build conversation was not found in the available Codex indexes.
The search covered 292 active and 6 archived Codex thread summaries across the
local and remote hosts, plus filename-only session/archive search under the
local Codex store. Later threads mention the project, but none is established
as the source thread.

The preserved Git history, commit snapshot, production deployment, source
media, and cryptographic artifacts establish the build itself. They do not
establish the missing conversation text.

## 9. Audit conclusion

Strange Codex is a working architectural ancestor for the Forge's desired
effect: a strange bird, film, song, and living visual world open into real
browser-native research instruments and evidence machinery. Its strongest
transferable invention is not any individual shader. It is the three-depth
structure—invitation, executable mechanism, portable receipt.

The Forge should inherit that structure, then harden the seam Strange Codex
exposes: one versioned causal record must drive the room, transition film,
research bench, claim state, and verifier together.
