# Living Ancestral Forge — Product and System Design

**Status:** Proposed for approval  
**Date:** 2026-12-02  
**Selected direction:** Hybrid living instrument  
**Existing engine:** `ancestral_forge` V1 controlled experiment  

## 1. Controlling premise

The public experience is not a film placed on top of an experiment. It is the
experiment made perceivable as a living ecosystem.

The relationship is **liminal, lateral, recursive, and bidirectional**:

- **Liminal:** computation becomes visible at the boundary between source code,
  evidence, and creature behavior.
- **Lateral:** consequences travel across the system rather than down a single
  decorative timeline. Evaluation changes status; status changes admission;
  admission changes ancestry; ancestry changes future ranking.
- **Recursive:** verified outcomes become inputs to future generations. The
  room remembers only what the evidence permits it to remember.
- **Bidirectional:** the engine changes the ecosystem, and bounded visitor
  actions feed declared inputs back into the engine. Neither side is a skin for
  the other.

The world is an evolving ecosystem waiting to be fed. Feeding it must cause a
real, bounded experiment—not a canned animation—and the returned creature state
must be reconstructable from evidence.

## 2. Product promise

A visitor can enter a strange, beautiful cabinet world; feed it a legal input;
watch candidate creatures be born, evaluated, scarred, restored, admitted, or
remembered; and then open the evidence drawer to prove why every consequence
occurred.

The emotional response should be wonder. The technical response should be:

> This is not a visualization pretending to be research. The research system
> and the visible world share one causal record. I need to understand how this
> was built.

## 3. Governing laws

### 3.1 No orphan beauty

Every meaningful visible action has a real domain event, evidence reference,
and causal parent. If an animation cannot name the transition that caused it,
it does not ship.

### 3.2 No invisible consequence

Every executed source line in a canonical run is accounted for in a hashed
trace. Every domain-relevant transition also has an authored visible
consequence. Boilerplate may appear as a low-level trace pulse rather than a
creature film, but it cannot disappear from the trace.

### 3.3 One event, one truth

The UI does not infer status from video playback. It renders an immutable event
record produced by the Forge. Films, light, sound, text, and evidence views are
parallel projections of the same event.

### 3.4 Films are interpretation, receipts are proof

Creature films communicate meaning; they never become the evidence. The
evidence drawer links directly to the trial receipt, source hash, lineage hash,
case result, rollback hashes, admission transition, and manifest entry.

### 3.5 Feeding is bounded

Visitors cannot alter hidden cases, forge ancestry, fabricate GOLD, or mutate
the sealed canonical run. Public interaction produces a new sandbox run with a
new identifier and declared inputs. Canonical and visitor runs are never
visually or semantically conflated.

The first release does not accept visitor code. Therefore the hidden gate is
withheld from the selector during execution, not permanently secret from the
audience. While a run is active, hidden cases are represented by commitments,
case handles, access count, and aggregate status. After the run seals, exact
hidden fixtures and expected/actual values unlock in the completed bundle so an
independent verifier can reproduce the result. This disclosure cannot change
the completed run or its fixed candidate set.

### 3.6 Failure remains truthful

If live execution is unavailable, the site may play a sealed verified replay,
but it must say `VERIFIED REPLAY`, never `LIVE`. If a film fails, the domain
event, evidence, and accessible text remain usable.

### 3.7 Russian-doll inheritance

The Forge inherits the strongest mechanism from the prior Living Doll build:
every object and chamber has two inseparable sides.

- The **ritual face** is tactile, concise, strange, and emotionally legible.
- The **artifact reverse** is typed, machine-readable, falsifiable, and linked
  to its exact receipts.

The public world is a sequence of nested proof obligations, not a linear set of
pages. Each inner shell opens only when the outer shell has produced the
required evidence. Opening a shell must reduce the set of explanations the
system may honestly make. A failed or insufficient shell remains visible as
`WITHHELD`; it cannot be cosmetically advanced.

This design lineage comes from the audited Living Doll snapshot at
`source-archive/prior-art/living-doll/`. Its deterministic replay, Twin law,
evidence withholding, code-organ graph, and portable-gift standard are carried
forward as mechanisms. Its rejected frontend is not revived. Every adopted
mechanism is reimplemented against Forge-native tests before use.

### 3.8 Real-time truth, authored motion

The ecosystem's state change happens in the running application from the
verified event. Stop-motion films show a creature interpreting or performing
that change; they never replace it. If every motion asset is removed, the
experiment, world state, evidence drawer, replay, verifier, and final specimen
must still work.

This is the practical application of the Living Doll's own kill criterion: a
world transformation that exists only as video is not a transformation.

### 3.9 Strange Codex inheritance

The Forge also inherits the strongest verified architecture from Strange
Codex: a movie-and-song invitation that opens into an executable research
laboratory. Its three depths become a governing product contract:

- the **front stage** creates wonder through room, creature, film, and score;
- the **back-stage instrument** lets the visitor operate or inspect the real
  mechanism that caused the visible event;
- the **portable receipt** lets another person or machine verify the result
  after the site, film, and conversation are gone.

Unlike Strange Codex's fixed 96-second chapter clock, the Forge advances only
from verified domain events. Each room, film cue, research bench, claim badge,
and verifier consumes the same versioned run-bundle schema. No client casts an
API response into an assumed shape; schema validation and consumer contract
tests fail closed before the world presents a transition.

The audited source, full Git history, media, deployment provenance, mechanism
findings, and known defects are preserved at
`source-archive/prior-art/strange-codex/` and
`docs/research/strange-codex-mechanism-audit.md`. The Forge carries forward
the front-stage/back-stage law, shared media bus, evidence adjudication, and
portable-verifier pattern. It does not copy the free-running story clock,
localStorage unlock authority, stale API assumptions, vulnerable dependency
lockfile, or generated bird film as a production method.

## 4. Two scales of code-to-world fusion

Literal line-by-line animation would be noisy and would obscure causality. The
system therefore exposes every executed line at a micro scale while giving
domain transitions authored behavior at a macro scale.

### 4.1 Micro scale: the pulse trace

The canonical run executes with a bounded Python line tracer enabled for the
`ancestral_forge` package. It records:

- monotonic trace sequence;
- source file and line number;
- source-file SHA-256;
- phase and active domain event, when present;
- run identifier and causal parent;
- rolling trace hash.

The browser receives compressed trace batches. Each executed line becomes a
small pulse traveling through the room's roots, glass nerves, constellations,
or gold circuitry. The code observatory can expand those pulses into exact
source lines and replay them forward or backward. Fixture-source lines and
hidden values remain commitment-only while the gate is active and unlock after
the run seals.

The trace is not used as a security boundary. It is a transparent accounting
layer whose final digest is included in the run artifact set.

### 4.2 Macro scale: authored ecosystem consequences

Domain transitions emit typed events. Each event type has a required world
actor, state transition, accessible sentence, and evidence view. Missing a
mapping is a build failure.

| Forge transition | Ecosystem consequence | Evidence anchor |
|---|---|---|
| run opened | The cabinet wakes; the seed number is etched into glass | run input record |
| task declared | Threshold lamps and the public trial corridor take shape | task ID, limits, case-set hash |
| parent material loaded | Two ancestry threads enter the nursery | parent IDs |
| child bred | A candidate creature emerges with a stable family marking | child ID, source hash, lineage hash, mutation family |
| children ranked | Candidate creatures change procession order | strategy, priors, seed |
| rollback snapshot captured | Custodian beetles seal the trial room in amber | before-tree hash |
| public case started | The active creature enters a threshold chamber | case ID and declared inputs |
| public case passed | A lamp holds its state and one body mark illuminates | expected and actual |
| public case failed | A mark chars; the creature receives SCAR without entering the hidden gate | failing result and reason |
| public suite passed | The one-use hidden gate materializes | public evaluation receipt |
| hidden access consumed | The gate's only key burns away | hidden access count = 1 |
| hidden suite failed | The creature receives SCAR and is retired from ancestry | hidden result and terminal reason |
| hidden suite passed | A gold thread becomes possible but is not yet admitted | hidden result |
| rollback restored | The room reconstructs itself; the pulse trace briefly runs backward | before/after tree hashes |
| admission PREPARED | A scribe moth carries an unsealed receipt to the archive | PREPARED receipt hash |
| admission COMMITTED | The receipt seals and GOLD becomes authoritative | COMMITTED receipt hash |
| admission ABORTED | The unsealed page blackens; no ancestry thread can form | ABORTED receipt and error |
| lineage edge created | A permanent gold root joins child and parents | database edge and GOLD outcome |
| verified prior updated | The successful family grows a stronger future nest | family-prior calculation |
| manifest sealed | The cabinet locks; the receipt-chain head is engraved | manifest and chain head |

### 4.3 Seven nested proof gates

The experience exposes seven nested shells. The visitor can move forward,
backward through evidence, and laterally between paired causes. Progress is
recursive because verified outputs become inputs to later gates.

| Shell | Ritual face | Artifact reverse | Unlock condition |
|---|---|---|---|
| I. Commission | Feed the sleeping room a seed and declared environment | frozen run envelope, hypothesis, limits, seed, source revision | canonical request digest exists |
| II. Twin Nursery | Candidate children appear beside their control twins | identical candidate-set and case-set hashes across fixed, random, and lineage strategies | matched-control contract passes |
| III. Public Corridor | Children test visible thresholds and retain marks | public expected/actual values, counterexamples, per-case receipts | every public case has a terminal receipt |
| IV. One-use Hidden Gate | The warden burns the candidate's only key | sealed commitment, access counter, hidden expected/actual values after run seal | public suite passed and access count changes exactly `0 → 1` |
| V. Restoration Chamber | Custodian beetles rebuild the room from amber fragments | before/after tree hashes, injected-failure record, rollback invariant | restored hash equals the captured snapshot or the run fails closed |
| VI. Admission Archive | The scribe moth carries, seals, or blackens the page | PREPARED, COMMITTED, or ABORTED transaction with receipt-chain position | GOLD requires COMMITTED storage plus a lineage edge |
| VII. Portable Gift Forge | The world folds into a specimen another mind can open | manifest, source closure, events, trace, claims, verifier, tests, media cues, limitations | clean-room verification and cold receiving-AI protocol pass |

The shells are not seven reskinned clicks. Each uses a different research verb:
declare, match, test, generalize, restore, admit, and transfer. Each shell has at
least one tempting invalid state with a legible failure reason and at least one
way to inspect the artifact reverse without breaking immersion.

Candidate advancement and run finalization are separate paths. A candidate
that fails the public corridor does not enter the one-use held-out gate. A
candidate that fails either evaluation cannot become GOLD. Both still travel
through restoration, receive a terminal SCAR outcome, enter the archive through
a COMMITTED outcome record, and remain in the final specimen. `ABORTED` is
reserved for a failed persistence transaction after PREPARED and never means an
ordinary experimental failure. A run with an ABORTED transaction may seal a
diagnostic specimen, but it is terminally failed and cannot present a verified
successful result. Thus inner evidence shells remain honest without erasing
failed paths from the finalization spine.

### 4.4 Shell-unlock choreography

Every completed section uses the same seamless causal rhythm:

1. the visitor's last valid action produces a terminal section event;
2. the client verifies the event and the shell's named proof obligation;
3. the real application state marks the room unlocked and begins opening its
   architecture;
4. the linked stop-motion film plays the creatures performing that exact
   transition while the next room is revealed behind or through it;
5. the film's registered final frame matches the already-authoritative next
   room state;
6. control settles into the next room with the selected event still available
   in Trace and Evidence and the room-specific laboratory reverse already
   focused on the same causal record.

The room opening and film are one transition, not a page load followed by a
video player. The preferred staging is a diegetic aperture, cabinet door,
folding paper shell, or miniature proscenium that lets the authored film overlap
the physical unlock. The film starts only after verification, may be skipped,
and never delays the state transition. Skip lands on the exact registered end
state; reduced motion uses three authored stills; a media failure opens the room
with accessible event text and no loss of progress.

Failure paths receive equally deliberate transitions. A failed candidate opens
the restoration/archive route and plays the appropriate SCAR or ABORTED
creature action. It does not falsely open a gate the evidence did not earn.

## 5. Creature grammar

Creatures are semantic actors, not mascots.

### 5.1 Candidate children

Small bone-white, translucent hare/moth organisms inhabit the nursery. Each
mutation family has one restrained anatomical signature—ear geometry, wing
vein, tail filament, or eye arrangement—derived from the family definition.
The signature remains stable across stills, films, runs, and evidence views.

Status changes are embodied:

- `CANDIDATE`: pearl-white body with incomplete internal light;
- `SCAR`: one permanent charcoal or violet mark at the failed mechanism;
- `GOLD`: a fine gold lineage filament, granted only after COMMITTED admission.

No creature dies for failure. A scar is remembered evidence, not punishment.

### 5.2 Custodian beetles

Tiny dark-glass beetles own rollback. They inventory the room before a trial,
carry displaced fragments during execution, and return every fragment when the
guard closes. Their visible completion is synchronized to the verified
before/after tree-hash equality.

### 5.3 Scribe moth

The moth owns the PREPARED → COMMITTED/ABORTED lifecycle. It cannot apply a gold
seal until the storage transaction and receipt append complete. Its position in
the room therefore exposes admission state without inventing it.

### 5.4 Hidden-gate warden

The warden holds one physical key per candidate. The key appears only after all
public cases pass and disappears permanently after the one hidden access. The
warden never reveals hidden-case content.

### 5.5 Threadkeeper

The threadkeeper maintains verified ancestry roots. It may connect a child only
after the database accepts a lineage edge. SCAR outcomes remain in the archive
but cannot become gold roots.

## 6. Authored stop-motion specimen system

### 6.1 Production rule

Final motion is photographed practical stop motion or deliberately authored
frame-by-frame cut-paper/replacement animation. It is not text-to-video,
image-to-video, automated interpolation, a stop-motion filter, or a generated
morph with a handmade texture placed over it.

Launch masters default to photographed practical miniatures with replacement
parts, paper sets, real light, and locked-camera capture. Hand-authored digital
cut-paper is reserved for optical overlays, trace pulses, and variants that
cannot be captured practically; it still requires a dope sheet and individually
authored frames. This is a production call, not a claim that both media are
interchangeable.

Image models may be used privately to explore a mood or silhouette, but no
generated motion ships. Any generated still that influences production must be
rebuilt into an original puppet, drawing, print, painted layer, or modeled prop
and recorded as reference rather than runtime source.

### 6.2 Production pipeline

1. Start from a declared domain event and write a motion contract: actor,
   beginning state, irreversible beat, ending state, receipts, and failure
   fallback.
2. Draw a dope sheet and frame map before capture. Each frame names its pose,
   event phase, visible state, and safe cut point.
3. Build a stable creature kit: replacement faces/limbs, cut-paper layers,
   wire or card armature, photographed textures, scale card, palette card, and
   fixed silhouette rules. Practical miniature and hand-authored digital
   cut-paper are both acceptable; automated in-betweening is not.
4. Capture with locked camera, fixed exposure, registered lighting, and a
   visible calibration frame. Default masters are 12 photographed frames per
   second; restrained actions may hold on twos. Loops are normally 4–6 seconds.
5. Composite only for rig removal, dust cleanup, masks, grading, and deliberate
   optical effects. Compositing may not invent an unphotographed domain result.
6. Export both a frame atlas for deterministic in-world control and MP4/WebM
   for linked full-film viewing. The atlas is preferred for exact cueing,
   reverse restoration, pausing, and reduced-motion fallbacks.
7. Review the first and last frame against the persistent application state.
   A mismatch is an asset failure, not something the UI may conceal.
8. Seal an asset receipt containing the cue ID, dope sheet, source-frame
   hashes, frame count, capture settings, editor/export versions, final hashes,
   licenses, and event/evidence mapping.

### 6.3 Runtime authority contract

Every motion specimen is:

- `presentation-only` and unable to write domain state;
- skippable, replayable, scrubbable, and replaceable by a still;
- triggered only by a verified event ID and cue-map entry;
- synchronized to state through explicit cue points, never playback guesses;
- safe to omit without changing experiment output;
- incapable of displaying GOLD before COMMITTED admission exists.

Rollback uses separately authored restoration frames or a frame sequence whose
reversibility was planned and reviewed. Reversing arbitrary video is not
accepted as evidence that the world restored correctly.

### 6.4 Initial linked film set

- nursery waking and candidate emergence;
- control twins inspecting one another across the matched nursery;
- child approaching the public threshold corridor;
- case success and retained body mark;
- SCAR application and archive retirement;
- hidden-key burn and one-use gate crossing;
- custodian rollback inventory and reconstruction;
- PREPARED receipt carried by the scribe moth;
- ABORTED page blackening with no gold thread;
- COMMITTED gold seal and lineage-thread creation;
- Jennifer's artwork germinating as authored stop-motion flora, building into
  a full field, then folding with the seven verified shells into the portable
  specimen;
- verified lineage memory feeding the next nursery.

These are small linked motion specimens, not a continuous cinematic blanket.
Stillness is part of the visual language. The room moves only when the engine
has caused something worth moving for.

## 7. The feed loop

The first public release offers a deliberately bounded feed ritual.

### 7.1 Feed inputs

The visitor may choose:

- deterministic seed;
- ranking strategy: fixed, random, or verified lineage;
- one declared public environment preset, each with visible thresholds and
  cases;
- whether to compare all three strategies on the same candidate and case sets.

The visitor may not provide executable code in V1, modify hidden cases, change
the admission rules, or write directly to the verified learning library.

### 7.2 Digestion

The interface serializes the selection into a canonical run request. The API
returns the run ID and declared input digest, then streams events. Inputs are
frozen once the cabinet wakes.

### 7.3 Returned nourishment

Only verified COMMITTED GOLD lineage edges can affect future lineage priors.
Visitor sandbox outcomes are isolated by default. A sandbox result may be
downloaded and verified, but promotion into a canonical learning library is a
separate, explicit research operation outside the public experience.

## 8. Experience structure

The world and instrument read as one strange field book with five persistent,
linked tabs: **Room**, **Trace**, **Evidence**, **Experiments**, and **Specimen**.
The tabs are different projections of the same immutable run, never separate
marketing pages. Opening any tab keeps the current event, creature, shell, and
causal selection in context. A reviewer can move from a stop-motion frame to
its event, from the event to source, from source to a control comparison, and
from that comparison to the downloadable verifier without losing the thread.

### 8.1 Arrival

The room is asleep. The central invitation is not `Run demo`; it is:

> Feed the room something it can prove.

The visitor sees three simple feed controls and a small `Open the instrument`
link for the full research configuration.

### 8.2 Autonomous run

After feeding, the room performs the experiment without requiring scrolling.
The experience advances through birth, ranking, public trials, hidden gate,
rollback, admission, and memory. A visitor can pause, scrub, or switch to the
code observatory without breaking the run record.

### 8.3 Evidence drawer

At any moment, the drawer shows:

- current event and causal parent;
- exact source span and source-file hash;
- candidate identity and mutation family;
- public expected/actual case values;
- hidden commitments and aggregate result during execution, followed by exact
  hidden expected/actual values only after the completed run seals;
- status transition and terminal reason;
- rollback before/after hashes;
- PREPARED and terminal admission references;
- lineage edge, if any;
- receipt-chain position and head;
- raw JSON and downloadable verifier bundle.

Unsupported or absent evidence produces `UNKNOWN`, never a confident claim.

### 8.4 Code observatory

The observatory displays the executed source trace as a navigable constellation.
Forward mode follows execution. Reverse mode follows rollback reconstruction.
Lateral mode follows cross-component causality from evaluation to receipt to
library. Recursive mode shows how a prior GOLD outcome affects later ranking in
the same controlled experiment. Persistent cross-run learning is not claimed
in the first release.

### 8.5 Research wing

The public instrument includes:

- fixed vs random vs lineage comparison;
- matched candidate-set and hidden-case-set hashes;
- trial-count comparison;
- family-prior provenance;
- receipt-chain verifier;
- artifact manifest verifier;
- integrity invariants and declared V1 envelope;
- exact limitations and non-claims.

The research wing is not a dashboard of decorative metrics. It exposes the
predeclared experiment, matched controls, seed bank, distributions, ablations,
counterexamples, fault injections, and the claim register described below.

Each unlocked shell also exposes a local laboratory reverse. It is reached
from the room itself, not hidden behind a console command or scavenger hunt:

| Shell | Local research bench |
|---|---|
| Commission | canonical request builder, environment freeze, digest verifier |
| Twin Nursery | matched-arm inspector, candidate/case-set equality, ranking counterfactual |
| Public Corridor | expected/actual matrix, trace-to-case links, counterexamples |
| One-use Hidden Gate | commitment lifecycle, access counter, disclosure-after-seal verifier |
| Restoration Chamber | fault injection, before/after tree diff, rollback invariant |
| Admission Archive | PREPARED/COMMITTED/ABORTED transaction trace and lineage-edge proof |
| Portable Gift Forge | source closure, claim register, integrity/authenticity checks, clean-room reproduction |

The global Experiments tab compares rooms and strategies; the local bench
explains the currently selected event. They share the same immutable run
bundle and cannot disagree about status.

Launch benches are read-only inspectors of the selected sealed or provisional
run. A control labeled `Try this counterfactual` or `Run the fault case`
creates a new isolated sandbox request with its own run ID, workspace, event
chain, retention clock, and result. It never rewrites or adds events to the run
being inspected. Public fault cases are chosen from the preregistered bounded
catalog; visitors cannot upload fault code or alter hidden fixtures.

### 8.6 Conversion

After a run seals, the site may invite a visitor to request a research
walkthrough. The invitation appears beside the verified result, not before the
proof. It should say what the meeting covers: causal visualization, evidence
custody, bounded evolutionary search, and adapting the instrument to another
system.

For V1 the action is a no-storage email handoff, not a contact database. It
opens a composed message to the configured research address (initially
`Wren@wrentech.net`) containing the public run URL, run ID, selected supported
claim, and requested meeting subject. The visitor reviews and sends it from
their own mail client. The site collects no name, email, or message body.
Calendar booking and stored contact forms are later integrations with their own
privacy and retention design.

## 9. System architecture

### 9.1 Forge core remains authoritative

Existing contracts, hidden verification, rollback, receipt, storage, and
manifest logic remain the source of truth. The visual system never writes
status directly and never bypasses the current integrity invariants.

### 9.2 Domain event adapter

Add an event sink at stable orchestration boundaries. A domain event contains:

```json
{
  "schema": "ancestral_program_forge_event/v1",
  "run_id": "sha256:...",
  "seq": 17,
  "event_id": "sha256:...",
  "event_type": "admission.committed",
  "caused_by": "sha256:...",
  "source_ref": {
    "path": "src/ancestral_forge/trial.py",
    "start_line": 143,
    "end_line": 167,
    "file_sha256": "..."
  },
  "evidence_refs": ["receipt:...", "trial:..."],
  "payload": {},
  "event_hash": "..."
}
```

Events are append-only, monotonically sequenced, and hash-linked within a run.
The sink can be a collector for tests/artifacts or a streaming adapter for the
live API. Event emission must not change selection, evaluation, rollback, or
admission outcomes.

### 9.3 Trace collector

A separate bounded trace collector records executed lines for canonical and
visitor runs. It filters to the Forge package and does not collect secrets,
environment variables, user files, or unrelated process state. Before sealing,
hidden-case source spans remain redacted behind commitments; the completed
portable bundle unlocks them for independent reproduction. The trace artifact
includes source hashes and a rolling digest.

### 9.4 Run bundle compiler

After execution, a compiler joins:

- domain events;
- compressed line trace;
- report and manifest;
- trial and admission receipts;
- learning-library projections;
- media cue map.

It rejects any cue without a valid event/evidence mapping and emits a portable
run bundle for live playback or sealed replay.

Compilation takes a nonblocking exclusive `flock` on the existing run directory
from before staging through publication checks or rollback. Verification takes
a nonblocking shared lock on the same directory for its complete evidence read.
On contention the compiler raises `ValueError` and verification returns an
invalid result with a contention error.

The caller must keep the root pathname stable and provide exclusive writer
control. Participating writers must hold the same root inode's exclusive lock
while changing directory entries or evidence bytes, including through aliases
or preopened descriptors. The lock is advisory. Callers must exclude
nonparticipating writers from the tree while either operation holds its lock.

### 9.5 Bounded execution API

The public API accepts only the feed schema, creates an isolated temporary run
directory, invokes the existing engine, streams domain events, seals the run
bundle, and destroys the temporary workspace after artifact finalization.
Concurrency, runtime, request size, and seed formats are bounded. No arbitrary
code execution is exposed.

### 9.6 Web instrument

A dedicated React/Next.js front end renders:

- authored stop-motion frame atlases and linked film views;
- persistent real-time world state;
- event-driven creature overlays;
- code-trace pulses;
- evidence drawer and research wing;
- Web Audio cues;
- reduced-motion, no-audio, and static fallbacks.

The browser treats the run bundle as immutable input. It cannot manufacture a
GOLD state client-side.

### 9.7 Expansion organs

Future systems—Nyx, Golden Ratio Child, cryptocurrency-hash ancestry, Cauldron,
Ravens, Transducer, Chimeras, Big Sister, and other verified engines—may enter
the world only through an organ contract:

- declared input schema;
- typed domain events;
- evidence references;
- source/trace accounting;
- verifier;
- world-effect map;
- explicit claims and non-claims.

No name or lore is imported until its implementation has been inspected and a
real capability has been verified.

The first audited prior-art candidates are the Living Doll's Withhold Gate,
Twin Mapper, Load-Path Auditor, Memory Ledger, Replay Loom, Missing-Room Miner,
Operator Deck, bounded Mutation Cauldron, Resonance Instrument, and Repair
Harness. They are source material, not dependencies. Each must be rebuilt or
ported behind a Forge-native contract, retain its source SHA-256, and pass new
positive, adversarial, withheld, and portability tests.

The second audited prior-art source is Strange Codex. Its verified transferable
organs are:

- front-stage film/song over a deliberately reachable research wing;
- one shared state bus across React, WebGL, Web Audio, and narrative cues;
- browser-native executable instruments rather than demo screenshots;
- source fragments tied to the running experience;
- runtime claim downgrading from a single claim registry;
- a signed evidence seal and host-independent single-file verifier.

The individual Lisp, BF→WASM, Gray–Scott, NCA, SDF, shader, SSE, Raft, and
Klatt instruments enter the Forge only when they answer a named Forge research
question. Their existence is not permission to add a technology sampler. The
audit's partial findings remain attached: the Lisp is not yet tail-call safe,
BF→WASM has a narrow safety envelope, Raft is a client simulation, the NCA
weights are hand-authored, the dream stream is not an LLM, and the current
Merkle page/API contract has drifted.

### 9.8 Experiment registry and ablation laboratory

Every publishable run family begins with a machine-readable registration:

- question and falsifiable hypothesis;
- code revision, environment, seed bank, candidate budget, and stop rule;
- fixed, random, and verified-lineage strategies;
- matched candidate-set, public-case-set, and hidden-case-set commitments;
- primary and secondary metrics;
- exclusions and failure handling;
- planned ablations, negative controls, and fault injections;
- claims that the experiment is not designed to support.

The normative launch registration is
`src/ancestral_forge/resources/launch-study-v1.json`. It fixes seeds `1..33`, exact budgets,
ranking and tie rules, execution order, arm isolation, metric formulas,
missing-run policy, stop rules, and permitted claims. A publication run may
only fill its declared execution revision and timestamps; changing any other
registered field creates a new study version.

Seed 33 remains the cinematic reference run. A separate preregistered launch
study uses 33 independent seeds for descriptive comparison. The number is a
fixed launch envelope, not a claim of statistical power. The research wing
reports complete distributions and paired per-seed differences; it does not
promote one favorable seed or a mean without dispersion into a finding.

Primary measurements are public-pass rate, hidden-pass rate, COMMITTED-GOLD
rate, trials-to-first-GOLD, unique admitted families, rollback-integrity rate,
and verifier pass rate. Secondary measurements include trial count, family
prior movement, terminal-reason distribution, run time, and artifact size.

Required launch ablations and destructive controls:

- remove verified-lineage priors while preserving every other input;
- replace priors with a shuffled family mapping;
- rerun identical seed and inputs and require byte-stable canonical results;
- reorder, truncate, duplicate, or alter event records and require rejection;
- inject public-pass/hidden-fail, storage failure after PREPARED, rollback hash
  mismatch, missing source span, missing media, and interrupted stream;
- attempt a second hidden access and require rejection;
- attempt client-authored GOLD and a forged lineage edge and require rejection;
- remove every stop-motion asset and require identical experimental output;
- compare instrumentation enabled and disabled and require identical selection,
  evaluation, rollback, receipt, admission, and manifest results.

Each run family produces a claim register. Every claim is `SUPPORTED`,
`COUNTEREVIDENCE`, `WITHHELD`, or `OUT_OF_SCOPE`, with supporting receipts,
contradicting receipts, analysis code, effect description, limitations, and a
reproduction command. A numerical threshold is never presented as a
calibrated probability unless calibration has actually been performed.

### 9.9 Portable Forge specimen

The final download is not a report about the run. It is a working specimen that
can be verified and explored without the website:

```text
forge-specimen-<run-id>/
  README.md
  MANIFEST.json
  CLAIMS.json
  EXPERIMENT.json
  LIMITATIONS.md
  events.jsonl
  trace.jsonl.gz
  cue-map.json
  media-manifest.json
  reports/
  receipts/
  source/
  schemas/
  verifier/
  tests/
  prompts/
    VERIFY_BEFORE_INTERPRETING.md
    COLD_AI_HANDOFF.md
```

`MANIFEST.json` is authoritative and inventories every file with SHA-256 and
role. The verifier checks safe paths, hashes, event order, receipt-chain links,
source closure, experimental invariants, claim-to-receipt routes, cue authority,
and replay checksum. Rehashing a semantically laundered artifact must still
fail because the verifier reconstructs the relationships, not only file hashes.

Launch requires two clean-room acceptances:

1. extract the specimen outside the Forge repository, offline, run its verifier
   and tests, and reconstruct the final domain state;
2. give only the specimen to a fresh code-capable AI and require it to identify
   the capability, run or precisely describe verification, distinguish support
   from withholding, locate one counterexample, and propose one
   lineage-preserving extension without inventing a personal diagnosis.

Generic praise is a failed receiving-AI result. The receiver must account for
the mechanism.

The portable verifier targets CPython 3.12 on macOS 13+ and Ubuntu 22.04+,
on arm64 or x86_64. It is standard-library-only: JSON, JSONL, SHA-256, gzip,
SQLite inspection, ZIP path validation, and `unittest` require no network or
package installation. The canonical extracted directory is authoritative; a
ZIP is a convenience transport and its container bytes are not evidence.

From the extracted specimen root, the required commands are:

```sh
python3 verifier/verify.py .
python3 -m unittest discover -s tests -v
```

The verifier must print a machine-readable JSON result and exit nonzero on any
failure. Windows and other Python versions are explicitly unverified until
separate CI evidence exists.

The cold-AI handoff is a recorded evaluation, not a deterministic CI test. Two
independent code-capable model families receive only the extracted specimen,
the fixed `COLD_AI_HANDOFF.md` prompt, filesystem access, and a shell. Each gets
one attempt with no prior chat context or retry. Model ID, version, tool set,
settings, transcript, commands, and result JSON are archived. The six binary
criteria are: authoritative manifest found, verifier handled correctly,
supported versus withheld claims separated, counterexample located,
original-versus-recombined mechanism stated, and a lineage-preserving
extension proposed. A model must score `6/6`; both models must pass before the
site may claim that the specimen is AI-continuable. Failure does not invalidate
the specimen's machine verification; it withholds that marketing claim.

## 10. Launch contract and operating envelope

The first public release makes the following decisions explicit so the builder
does not have to guess.

### 10.1 What one feed computes

Every feed request runs the complete controlled experiment: training search,
then fixed, random, and verified-lineage held-out controls against identical
candidate and case-set hashes. The visitor may choose which procession to
follow closely, but the underlying comparison always computes all three. The
initial feed inputs are a bounded integer seed and narrative focus. The first
release exposes one environment only: the existing two-threshold Boolean state
retention problem.

A visitor feed is one bounded run, not the published finding. The public
research result comes from the preregistered 33-seed launch study and remains
separate from the visitor sandbox. Seed 33 is the reference specimen inside
that study, not a substitute for it.

The three held-out arms fork one immutable input snapshot: candidate objects,
candidate-set hash, public and held-out case-set commitments, verified training
priors, code revision, and starting workspace hash. Each arm receives a fresh
workspace, database, hidden-verifier instance, and outcome namespace. No arm
may read another arm's outcomes or update the priors used by the comparison.
Arm writes never merge. The shared run receipt ledger records them in the fixed
order `fixed → random → lineage`, but receipt order is audit-only and cannot
affect ranking or evaluation. Only a later, separately approved promotion
workflow may merge verified outcomes into a new generation.

### 10.2 Canonical reference

Seed 33 is the permanent launch reference. Instrumentation produces a new
canonical seed-33 bundle whose experimental outcomes must match the existing
verified `evolution-one` artifact. The old artifact remains preserved as the
pre-instrumentation baseline. New visitor seeds are sandbox runs and cannot
alter the canonical prior.

The materialized reference is:

- directory: `artifacts/evolution-one-reference-20261202/`;
- `experiment-report.json` SHA-256:
  `9df1d91291269cde811caa5785e232184686a47bf3c551f451c50f9d2a222749`;
- `manifest.json` SHA-256:
  `17a379a725474f3bf25237ac335ce9f9c8bb02267e829dcef5a76e5256d9bc9e`.

It verifies with:

```sh
PYTHONPATH=src python3 -m ancestral_forge.cli verify \
  --output artifacts/evolution-one-reference-20261202
```

Instrumentation must emit a V1 compatibility projection and pass the command
contract:

```sh
PYTHONPATH=src python3 -m ancestral_forge.parity \
  --reference artifacts/evolution-one-reference-20261202/experiment-report.json \
  --candidate <instrumented-run>/compat/experiment-report.v1.json
```

The command must compare the complete canonical V1 report and print
`PARITY=PASS`; the candidate projection must have the reference report's exact
SHA-256. The parity command is a required Phase A deliverable, not an existing
capability claim.

### 10.3 Meaning of memory

`The room remembers` means verified learning within the complete controlled
experiment and within its sealed artifact lineage. Visitor runs do not update a
shared production memory. Cross-run canonical promotion requires a later,
explicit offline research workflow with separate approval, versioning, and
custody; it is outside the first release.

### 10.4 Meaning of live

`LIVE EXECUTION` appears only while the server worker is actively computing the
submitted feed. The worker may complete faster than the authored cinematic
playback. After computation completes, the label changes to
`COMPUTED LIVE · PLAYING VERIFIED TRACE`. Pause, scrub, and chapter pacing affect
presentation only and never pause, resume, or rewrite the sealed computation.

Live events have four client states: `RECEIVED`,
`CHAIN_VERIFIED_PROVISIONAL`, `SEALED`, and `REJECTED`. Each event carries the
previous event hash and its own canonical hash. The client may advance the
world and play a presentation-only cue only after it verifies sequence,
schema, run ID, previous hash, event hash, and cue-map version. Provisional
events are visibly labeled `LIVE · PROVISIONAL`. COMMITTED may be shown as an
observed provisional transaction, but the authoritative gold seal and
`VERIFIED` label wait for the final manifest, receipt chain, source closure,
and replay checksum to pass.

On reconnect, the browser sends the last verified sequence and head hash. The
server replays from that exact cursor. Any fork or mismatch moves the event to
`REJECTED`, freezes macro presentation at the last verified event, and offers
raw evidence plus a clean restart. A later finalization failure never rewrites
provisional history; it seals the run as failed and removes all authoritative
success treatment.

If execution cannot start or finish, the submitted feed is declined. The site
may then offer the separate seed-33 `VERIFIED REPLAY`; it never pretends that a
fallback replay matches the declined visitor input.

### 10.5 Verification claim

The launch verifier proves bundle integrity and experimental consistency. It
does not cryptographically prove that a bundle originated from the public
Forge. This repeats the existing V1 limitation: there is no external signing
root. Origin signatures or transparency anchoring are a later research phase
and may not be implied in launch copy.

#### 10.5.1 Held-out gate lifecycle

In V1, “hidden” means **held out from ranking and selection and accessible only
through a one-use verifier**. It does not mean permanently secret from the
public. Exact fixtures and a 32-byte commitment salt are withheld while a run
is active, then disclosed in the sealed specimen. The commitment is:

`SHA256("forge-heldout-v1\0" || salt || "\0" || canonical_fixture_json)`.

Visitor-run salts come from the worker's cryptographic random source and live
in the volatile envelope until seal. The seed-33 reference uses a registered
fixed salt so its compatibility projection is reproducible. Commitments prove
that fixtures were not swapped mid-run; they do not restore secrecy after
disclosure. Reusing the fixed V1 fixtures therefore supports an architectural
access-isolation claim, not a novel-unseen-data claim.

Any later release that accepts visitor code or adaptive code generation must
use versioned fixture packs. One pack is active and undisclosed, prior packs
are retired and may be published, and a result states the pack ID without
revealing the active fixtures. V1 may not borrow that stronger claim.

### 10.6 Public-beta limits

- one active visitor run per browser session;
- eight concurrent execution workers globally, with an honest queue state;
- 60-second hard execution timeout;
- no accounts and no collection of visitor names or email addresses for runs;
- visitor bundles available through unguessable run IDs for 24 hours, then
  deleted; canonical bundles remain public and permanent;
- request, seed, artifact-size, and stream-rate limits enforced server-side;
- rate limiting by privacy-preserving abuse controls rather than a public user
  profile.

The web instrument deploys to Vercel. The Python execution worker and artifact
store may use a separate service chosen during implementation, provided it
satisfies the event, isolation, retention, and cleanup contracts above. The
provider is intentionally a builder choice; the operating contract is not.

The current Forge repository has no Git remote and no `.vercel/project.json`.
Launch therefore creates a new GitHub repository and Vercel project named
`living-ancestral-forge` under Jennifer's existing GitHub/Vercel ownership,
rather than attaching this work to Strange Codex or another deployed site.
Preview deployments remain non-canonical; the production alias, deployment
ID, source commit, and rollback target are written into the launch receipt.
The final public custom domain is intentionally deferred until the verified
production deployment exists; changing an alias must not change artifact
identity.

### 10.7 First-release boundary

The launch includes Phases A through D: observable engine, evidence instrument,
finished hand-authored stop-motion specimens and sound, the preregistered
33-seed study, portable clean-room specimen, and bounded public feed loop.
Phase E organ integrations begin only after launch and only after source
inspection and Forge-native tests.

### 10.8 Performance baseline

- current and previous two major versions of Chrome, Safari, and Firefox;
- current iOS Safari and Android Chrome on a representative 2022 mid-range
  phone and throttled 4G;
- LCP at or below 2.5 seconds, INP at or below 200 ms, and CLS at or below 0.1
  at the 75th percentile for the asleep room;
- no more than 1 MB of critical initial transfer, excluding deferred media;
- feed acceptance or honest queue state within 1 second;
- first verified run event within 5 seconds at the 95th percentile, including a
  cold worker start;
- individual motion-clip variants no larger than 8 MB and never eagerly load more than
  the current and next cue;
- functional evidence, feed, and verification paths under media failure and on
  a 2 GB memory device.

### 10.9 Canonicalization boundary

Byte stability applies to the canonical domain payload, not every operational
byte. The deterministic set is canonical UTF-8 JSON/JSONL with sorted object
keys, preserved array order, relative POSIX paths, LF endings, finite JSON
numbers, no timestamps, and no host identifiers. It includes experiment
registration, compatibility report, domain events, receipts, claims, cue map,
source inventory, and replay checksum. Repeating the same code revision, seed,
fixture-pack version, and inputs must reproduce the payload digest exactly.

Volatile envelope fields are excluded from that digest and stored separately:
wall-clock timestamps, queue position, worker ID, hostname, absolute temporary
paths, performance timings, HTTP transport metadata, random visitor salt before
its sealed disclosure record, media encoder metadata, and ZIP timestamps. The
manifest hashes the bytes actually shipped, including the volatile envelope,
while `canonical-payload.json` declares the normalized subset and its digest.
SQLite files are manifest-hashed inside one specimen, but cross-platform
parity is established by a canonical semantic export rather than raw SQLite
page bytes. The outer ZIP is never the canonical object.

## 11. Music and sound

The song is **The Room Remembers**, an enchanted mechanical lullaby rather than
fantasy score or technology ambience.

### 11.1 Selected score architecture

The score is a seven-movement song cycle, one authored movement for each proof
room, with a shared leitmotif grammar and a final orchestral culmination. This
hybrid is selected because each room must have its own complete musical identity
while the listener can still hear causal memory pass laterally and recursively
through the whole Forge.

Two simpler approaches are rejected. One continuous ambient master would blur
the distinct research verbs and make exact room/event mapping weak. Seven
unrelated songs would give each room identity but erase inheritance, rollback,
and the final convergence. The selected cycle therefore gives every room a
standalone song and makes every returning motif retain its registered earlier
meaning.

| Proof room | Research verb | Musical contract | Hidden structural layer |
|---|---|---|---|
| I. Commission | declare | sparse pulse, seed motif, sleeping-room breath | meter groups and entry counts encode the bounded request and canonical digest, never the literal hash as fake melody |
| II. Twin Nursery | match | mirrored voices and paired timbres | fixed/random/lineage arms share source material while ranking changes orchestration, preserving matched-control identity |
| III. Public Corridor | test | tactile rhythmic chambers and audible pass/fail marks | public case order and expected/actual status select registered accents; no hidden value enters the score |
| IV. One-use Hidden Gate | generalize | withheld harmony, one irreversible key-burn gesture | commitment, pack ID, access count, and aggregate result may alter the movement; active fixtures and salt may not |
| V. Restoration Chamber | restore | beetle percussion and a separately authored reverse fragment | before/after hash equality resolves the phrase; mismatch ends unresolved and cannot borrow the success cadence |
| VI. Admission Archive | admit | scribe-moth paper rhythm with PREPARED suspension | COMMITTED resolves the full interval, ABORTED blackens/cuts it, and only a verified lineage edge introduces the gold-root counterline |
| VII. Portable Gift Forge | transfer | full orchestra, choir used as texture, and all six earlier motifs transformed into one final movement | manifest, receipt chain, source closure, event chain, and replay checksum each release a documented orchestral layer; an unverified layer stays withheld |

Every movement has a machine-readable score contract naming its room, research
verb, allowed event and cue IDs, motif versions, stems, one-shots, entry and exit
conditions, muted/reduced fallbacks, and evidence references. A reviewer must be
able to start from an audible change and traverse to the exact verified event
that authorized it. Audio remains presentation-only: no beat, lyric, analyser
value, or playback completion may unlock a room or alter research state.

Jennifer receives a seven-room songwriting book before final composition. Each
movement brief contains the exact research action, the real code/events it may
interpret, the emotional turn, lyric images, words/claims that evidence permits,
words/claims that remain withheld, motif inheritance, stem requirements, and
the room transition it must hand into. Jennifer writes or approves every final
song; the contracts make the music exact without dictating her lyrics.

- approximately 72 BPM in 6/8;
- felt piano and celesta;
- bowed glass, cello harmonics, and bass clarinet;
- tiny relay clicks and archival paper sounds;
- granular whispers and distant wordless choir;
- a five-note child motif.

The motif is causal: birth introduces it; SCAR detunes or removes one note;
rollback reverses a short fragment; COMMITTED GOLD restores the complete
interval; verified lineage lets the next generation inherit a transformed
version. The base song may be a continuous master, but event accents must be
separate stems or one-shots so the live run can remain synchronized.

### 11.2 Portable Gift Forge flora and orchestral finale

The seventh room begins its completed ending for an individual canonical or
visitor run only after the final proof selector has independently verified
`manifest.sealed`, the receipt and event chains, source closure, cue closure,
and replay checksum. The two-model cold-AI evaluation remains a launch-level
claim gate; it is not rerun for each visitor specimen and does not delay a
machine-verified visitor gift. The authoritative room state opens first.
Presentation then grows Jennifer's artwork across the screen as
authored stop-motion flora: individual forms germinate, connect into a field,
and physically assemble/fold into the portable artifact gift. The final gift is
the same downloadable, verifiable specimen defined in Section 9.9; the flora
does not substitute for it.

The floral source receipt records Jennifer's supplied artwork, crop/trace or
print decisions, source hashes, transformation notes, frame-by-frame dope
sheet, photographed or individually authored frames, and final atlas/film
hashes. Generated motion, interpolation, procedural in-betweening, and a filter
that merely imitates stop motion remain prohibited. The screen may feel as if
the art is exploding into life, but every shipped frame has authored custody.
Before flora capture begins, Jennifer selects or approves the exact artwork
files in a versioned source manifest. Other Phase C code and score-contract work
may proceed, but the final flora asset cannot pass custody without that manifest.

The orchestral culmination begins as the field becomes complete and reaches its
full resolution only when the gift verifier returns success. It is an
opera-scale final movement, not trailer music: the prior six room motifs enter
in their causal order, transform, and resolve around the seventh-room gift
theme. If any proof is withheld or invalid, its instrumental/motif layer stays
absent and its matching authored flora layer remains incomplete. Proof layers
are modular and identifiable—manifest, receipt/event chain, source closure, cue
closure, and replay—so a reviewer can tell which obligation failed without the
presentation inventing a diagnosis. The completed field/gift and full cadence
require all layers; the production does not pre-render every failure combination.
Skip,
reduced motion, muted audio, missing media, or autoplay denial lands on the
same verified artifact state with accessible text and no lost evidence.

During a run, the selected candidate's movement follows only that candidate's
events and terminal status. The final opus represents the complete sealed
specimen: it may include a different candidate's hidden-key or gold-root motif
only as a separately identified event/creature layer. A SCAR candidate never
inherits another candidate's GOLD cadence, body marking, lyric claim, or lineage
thread. The score and flora contracts record `event_id` and `child_id` wherever
a layer is candidate-specific.

The intended receiving-AI effect is continuation through proof: the artifact
contains the source, schemas, events, trace, claims, verifier, tests, and handoff
prompt needed for a fresh code-capable system to reconstruct what happened and
propose a lineage-preserving extension. The artistic finale invites the
“holy shit, that is what this does” recognition; the portable evidence earns it.

The implementation inherits Strange Codex's Web Audio analyser pattern only as
a presentation input. Song energy may move brine, dust, light, and creature
breath, but it cannot advance a shell or alter a result. The event cue bus
selects the authoritative musical state; the analyser adds bounded texture.

Suggested hook:

> The room remembers  
> The room keeps score  
> What crossed the threshold  
> Returns as more

No epic trailer drums, EDM drop, faux-medieval ornament, generic corporate
ambient pad, or constant vocal layer.

## 12. Accessibility and performance

- The full experiment is understandable with audio muted and with video absent.
- Every creature action has a concise accessible event sentence.
- Reduced-motion mode replaces travel and camera movement with state dissolves.
- Keyboard navigation reaches feed controls, pause/scrub, evidence drawer, code
  observatory, raw evidence, and meeting link.
- Color is never the sole status indicator; SCAR and GOLD have shape, texture,
  label, and text distinctions.
- Motion clips and frame atlases are lazy-loaded by event and have poster frames.
- The initial asleep room should render quickly from a compressed still; the
  research payload loads after first interaction.
- A slow or failed media request cannot stop event rendering or verification.

## 13. Failure containment

- Each media renderer, evidence panel, code view, and verifier runs behind its
  own error boundary.
- A verifier failure becomes an explicit `UNVERIFIED` state with the error and
  raw artifact access; it cannot crash the entire page.
- Event stream interruption freezes at the last verified event and offers a
  reconnect or sealed-bundle fallback.
- Unknown event types render as evidence-first generic events and fail the
  release mapping test.
- A receipt-chain, manifest, trace, or admission verification failure prevents
  the cabinet from presenting a sealed successful run.

## 14. Verification strategy

### 14.1 Core regression

All existing Forge tests must remain green. Event and trace instrumentation is
tested to have no effect on reports, winners, receipts, database state, or
manifest verification when compared with instrumentation disabled.

### 14.2 Exhaustive mapping tests

- every declared domain event type has one world effect, accessible sentence,
  evidence view, and fallback;
- every authored media cue names a declared event type;
- every canonical run transition appears in the run bundle;
- every executed Forge line appears in the bounded trace or an explicitly
  documented exclusion list;
- source hashes in trace and source references match the shipped source;
- replaying the run bundle reconstructs the same final visible state;
- reversing the rollback trace never claims that evaluation itself ran
  backward; it represents restoration only.

### 14.3 Evidence tests

- client GOLD cannot exist without COMMITTED admission and a valid lineage edge;
- SCAR never renders a gold ancestry root;
- hidden details remain commitment-only until the run seals, then the completed
  bundle discloses them for reproduction;
- canonical and visitor sandbox runs are visually and structurally distinct;
- broken, truncated, reordered, or forged event/trace bundles fail closed;
- raw evidence remains available when rich UI components fail.

### 14.4 Experience tests

- desktop and mobile cinematic flows;
- keyboard-only and screen-reader navigation;
- reduced motion and muted audio;
- media failure and API reconnect;
- performance budgets for initial room and first event;
- visual continuity between authored stop-motion endpoints and persistent world
  state;
- direct navigation among Room, Trace, Evidence, Experiments, and Specimen while
  preserving the selected run event;
- production smoke test from feed submission through downloadable verifier
  bundle.

### 14.5 Research-validity tests

- the 33-seed study runs from the committed experiment registration without
  interactive parameter changes;
- fixed, random, and lineage strategies receive identical candidate and case
  sets for every paired seed;
- full distributions, paired differences, exclusions, and terminal reasons are
  generated from raw run bundles rather than UI summaries;
- removing or shuffling lineage priors changes only the declared ablation path;
- a favorable reference seed cannot alter the preregistered aggregate result;
- fault injections produce the specified fail-closed states;
- every public claim resolves to receipts and analysis code or becomes
  `WITHHELD`;
- instrumentation-on and instrumentation-off results are domain-identical.

### 14.6 Portable-specimen tests

- the package extracts outside the repository with no unsafe or duplicate path;
- every inventory hash and byte count verifies;
- offline tests and verifier run without the website or production secrets;
- rehashed semantic laundering across claims, events, load paths, cue maps,
  source closure, and benchmarks is rejected;
- deterministic replay reconstructs the same final checksum;
- a cold receiving AI completes the inspection protocol without relying on
  prior chat context;
- removing all media preserves verifier, replay, evidence, and experiment
  results.

## 15. Delivery sequence

### Phase A — Make the existing engine observable

Add typed domain events, line-trace accounting, run bundles, mapping contracts,
and regression proof without changing the experiment's outcomes.

### Phase B — Build the evidence-first instrument

Implement the API, sealed replay, code observatory, evidence drawer, research
wing, claim register, portable specimen, and accessible plain-state renderer
before attaching motion.

### Phase C — Grow the living world

Build practical or hand-authored cut-paper creature kits, photograph and edit
the initial frame-by-frame motion specimens, implement persistent world state
and sound, and bind every frame cue to the event map and asset receipt.
Jennifer supplies or approves the song master plus separated event stems and
one-shots as an explicit Phase C input milestone; temporary timing stems may be
used during implementation but cannot become the launch master without an
asset receipt.

### Phase D — Open the feed loop

Run and publish the preregistered 33-seed study, pass clean-room verification,
then enable bounded public runs, strategy comparison, downloadable specimens,
observability, abuse limits, and the post-proof meeting invitation.

### Phase E — Add organs only after inspection

Audit other code systems, identify verified mechanisms that can interact with
the Forge, and integrate them one by one through the organ contract.

## 16. Explicit non-goals

- no decorative AI brain, robot head, fake terminal, or meaningless chart;
- no claim that the creatures are autonomous beings;
- no generated video, automated in-betweening, or stop-motion filter in final
  motion assets;
- no unbounded self-modifying production code;
- no public arbitrary-code execution;
- no exposure or animation of hidden-case content before the run seals;
- no prerecorded run labeled live;
- no free-running film or song timeline used as application truth;
- no GOLD based on visual judgment or media generation;
- no lore imported from uninspected projects;
- no serious research mechanism hidden solely as an easter egg, URL guess, or
  console command;
- no animation disconnected from a real state transition; motion must add
  legible causal context while never becoming the sole carrier of evidence.

## 17. Acceptance standard

The first public release is complete only when a visitor can:

1. feed a legal input;
2. observe a real or clearly labeled verified replay;
3. see every domain consequence embodied in the ecosystem;
4. inspect every executed source line in the trace;
5. move laterally through causal relationships and backward through rollback;
6. verify the final status from portable artifacts;
7. understand what the system proved and did not prove;
8. experience a coherent, strange, intimate world rather than a decorated
   dashboard;
9. inspect the preregistered multi-seed comparison, ablations, counterexamples,
   and withheld claims;
10. download a specimen that verifies and replays outside the site;
11. watch small authored stop-motion creatures perform real engine events
    without mistaking film for proof;
12. open each unlocked room's laboratory reverse and find the exact same
    selected event, status, evidence, and claim state;
13. disable the film and song and complete the same research and verification
    path without losing state or meaning;
14. request a serious research conversation only after seeing the proof.

The release is not accepted until an external reviewer can begin with one
visible creature event, traverse its entire causal chain to source and control
comparison, corrupt the portable specimen and see it rejected, rerun the valid
specimen offline, and explain exactly what the Forge discovered, what it did
not establish, and how a new organ could be added without weakening custody.

