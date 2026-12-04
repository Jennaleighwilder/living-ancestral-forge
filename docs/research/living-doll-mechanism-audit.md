# Living Doll mechanism audit for the Living Ancestral Forge

**Date:** 2026-12-02  
**Source authority:** Jennifer's authoritative iMac  
**Snapshot:** `source-archive/prior-art/living-doll/`  
**Source worktree HEAD:** `d7e2291e8a7596cdd88b20f3b8ac746ee64bcdca`

## Audit result

The deeper prior build is **The Living Doll**, not the public Innermost Room.
The useful inheritance is its causal and artifact machinery. The rejected
graphic-novel/frontend treatment is not an implementation target.

The snapshot contains 45 selected source, test, and design files. Local and
remote SHA-256 output is byte-identical. The source worktree was not clean:
two selected files were modified and five were untracked. Those states are
recorded in `PROVENANCE.json`; no clean-commit claim is made for them.

## Mechanisms worth carrying forward

| Mechanism | Source evidence | Audit status | Forge decision |
|---|---|---|---|
| Append-only deterministic world log | `src/sim/EventStore.ts`, `Simulation.ts`, `events.ts` | **[VERIFIED]** Code inspection confirms monotonic sequence/tick checks, seed retention, hash chaining, typed replay, and mismatch rejection. | Reuse the contract, then implement it against cryptographic run hashes and the Forge's Python event stream. |
| Law of the Twin | `src/puzzle/TwinSystem.ts` | **[VERIFIED]** Player-caused carry/rotate/shade/strike changes deterministically create a remote counterpart mutation and visible, sound, reflection, and witness hooks. | Turn every important Forge transition into a paired ritual face and artifact reverse; never allow presentation to author truth. |
| Seven nested research districts | `src/puzzle/PuzzleBoxEngine.ts`, `ResearchQuestEngine.ts`, `ChamberJourney.ts` | **[PARTIAL]** The source defines receipt-gated districts and three ordered layers, but these files are untracked in the source worktree and did not receive a fresh passing test result. | Carry the nesting grammar and receipt gate, not the code as a production dependency. Rebuild it test-first around the Forge experiment. |
| Receive-before-classify evidence gate | `src/evidence/ObservationGate.ts` | **[VERIFIED]** Code inspection confirms semantic matching, independent origin and channel requirements, counterevidence, zero-weight exclusions, bounded review state, and `WITHHELD` output. | Use as the claim-admission model for public R&D conclusions; do not treat the numerical threshold as a calibrated probability. |
| Two coequal witnesses | `src/evidence/TwinWitnessProjection.ts` | **[PARTIAL]** Both projections retain the complete ledger while changing salience only. The file is untracked and lacks a fresh passing run. | Reimplement as two independent views over one immutable ledger: manifestation and pressure/countercurrent. Neither may change admission. |
| Privacy projection from world trace | `src/evidence/GiftTrace.ts` | **[VERIFIED]** The adapter verifies the event chain and witness ledger, exports receipt-bound causal operations, excludes raw movement/preferences, and rejects extra fields. | Apply the same boundary to public run bundles: export causal experiment facts, not incidental visitor telemetry. |
| Connected code-organ compiler | `src/gift/GiftCompiler.ts`, `OrganCatalog.ts`, `GiftRuntime.ts` | **[VERIFIED]** Code inspection confirms dependency ports, evidence-routed organ selection, positive/adversarial/withheld benchmarks, rejected disconnected graphs, and a declared source closure. | Make Forge expansions executable organs with typed ports, evidence routes, tests, and explicit rejection reasons. Names and lore alone do not qualify. |
| Portable offline gift | `src/gift/GiftPackager.ts`, `GiftVerifier.ts`, portability and packager tests | **[PARTIAL]** Packaging, SHA-256 inventory, path safety, semantic-laundering attacks, offline execution, and receiver protocols exist in code/tests. `GiftPackager.ts` and its test were modified, and the fresh suite stalled. | Rebuild the run specimen around the same standard and require an independent clean-room extraction test before launch. |
| Bounded mutation and repair | `MutationCauldron.ts`, `RepairHarness.ts`, `ReplayLoom.ts`, `MissingRoomMiner.ts` | **[VERIFIED]** The modules preserve rejected candidates, restore only from verified checkpoints, withhold incomplete drift checks, replay verified prefixes, and expose missing transitions. | Use them as experimental methods: ablation, fault injection, deterministic replay, missing-transition discovery, and bounded candidate search. |
| Authored stop-motion authority boundary | `src/puzzle/PuzzleBoxEngine.ts` | **[PARTIAL]** The source already marks cinematics `presentation-only`, skippable, replayable, receipt-bound, and 12 fps. It does not contain finished stop-motion media. | Keep the authority boundary. Replace generated-video plans with photographed or frame-authored stop motion whose cue sheets are hashed and event-bound. |

## What the prior build was trying to achieve

The strongest design claim is not “seven pretty rooms.” It is a two-faced
instrument:

- a ritual face that makes a hard system emotionally legible;
- an artifact reverse that records the exact technical meaning;
- a deterministic encounter that can be replayed;
- a forged capability that works outside the experience;
- a verifier that can refuse unsupported meaning;
- a receiving-AI protocol that requires inspection before interpretation.

That structure belongs in the Forge. The Living Doll's incomplete and rejected
presentation does not.

## Fresh verification boundary

**[PARTIAL]** Two fresh Vitest attempts were made on the authoritative iMac.
The runner launched but returned no test result before being manually stopped.
Therefore:

- the source and tests are preserved and inspected;
- no fresh green-suite claim is made;
- no copied module may enter the production Forge unchanged;
- each selected mechanism must first receive a Forge-native failing test,
  implementation, adversarial test, and portable verification result.

## Carry-forward rule

The snapshot is prior art, not a vendor library. Every adopted mechanism must
retain its origin and SHA-256, state what changed, name its new invariant, and
pass the Forge's own clean-room verifier. If a source file is modified or
untracked, that fact remains in its lineage rather than being cleaned out of
the story.
