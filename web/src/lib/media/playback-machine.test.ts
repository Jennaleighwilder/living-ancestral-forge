import { describe, expect, it } from "vitest";

import {
  FINAL_PROOFS,
  initialMediaCueRegistry,
  mediaCueForEvent,
  terminalCueEventForShell,
} from "./cue-registry";
import { pythonProducedEvents } from "../schemas/fixtures";
import type { DomainEventV1 } from "../schemas/forge";
import {
  beginCue,
  completeCue,
  createPlaybackState,
  failCue,
  reduceCue,
  skipCue,
  type CandidateCueIdentity,
  type FinalProofSelection,
} from "./playback-machine";

const EVENT_ID = `sha256:${"a".repeat(64)}`;
const GOLD_EVENT_ID = `sha256:${"b".repeat(64)}`;

function validProofs(): FinalProofSelection {
  return Object.fromEntries(FINAL_PROOFS.map((proof) => [proof, true])) as unknown as FinalProofSelection;
}

function started(cueId = "public-case-pass") {
  const cue = initialMediaCueRegistry.byCueId[cueId];
  return beginCue(createPlaybackState("run-fixture"), {
    token: "cue-token-1",
    runId: "run-fixture",
    eventId: EVENT_ID,
    eventType: cue.event_type,
    childId: "child-fixture",
    cueId,
    eventChainVerified: true,
  });
}

describe("presentation-only authored cue choreography", () => {
  it("opens Commission from the registered run-opened cue rather than an uncued later declaration", () => {
    const commission = terminalCueEventForShell(pythonProducedEvents as unknown as readonly DomainEventV1[], 1);
    expect(commission?.event.event_type).toBe("run.opened");
    expect(commission?.cue?.cue_id).toBe("cabinet-wakes");
  });

  it("orders terminal event, proof selector, real unlock, cue, registered end, and focused next room", () => {
    const playing = started();
    expect(playing.roomUnlocked).toBe(true);
    expect(playing.selectedEventId).toBe(EVENT_ID);
    expect(playing.history).toEqual(["terminal-event", "proof-selector", "room-unlocked", "cue-started"]);

    const landed = completeCue(playing, { token: "cue-token-1", runId: "run-fixture" });
    expect(landed.history).toEqual([
      "terminal-event", "proof-selector", "room-unlocked", "cue-started",
      "cue-completed", "registered-end-state", "next-room-focus",
    ]);
    expect(landed.authoritativeState).toBe("PUBLIC_CASE_RECORDED");
    expect(landed.selectedEventId).toBe(EVENT_ID);
  });

  it("unlocks without waiting for media and converges complete, skip, reduced, and failure", () => {
    const playing = started();
    const terminal = [
      completeCue(playing, { token: "cue-token-1", runId: "run-fixture" }),
      skipCue(playing, { token: "cue-token-1", runId: "run-fixture" }),
      reduceCue(playing, { token: "cue-token-1", runId: "run-fixture" }),
      failCue(playing, { token: "cue-token-1", runId: "run-fixture", reason: "missing media" }),
    ];
    expect(new Set(terminal.map((state) => state.authoritativeState))).toEqual(new Set(["PUBLIC_CASE_RECORDED"]));
    expect(terminal.every((state) => state.roomUnlocked && state.selectedEventId === EVENT_ID)).toBe(true);
    expect(terminal.map((state) => state.playbackMode)).toEqual(["FULL", "SKIPPED", "REDUCED", "FAILED"]);
  });

  it("ignores callbacks from stale cues or another run", () => {
    const playing = started();
    expect(completeCue(playing, { token: "old-token", runId: "run-fixture" })).toBe(playing);
    expect(failCue(playing, { token: "cue-token-1", runId: "other-run", reason: "late" })).toBe(playing);
  });

  it("uses a forward authored restoration cue instead of reverse playback", () => {
    const rollback = started("chamber-restored");
    expect(rollback.playbackDirection).toBe("FORWARD_AUTHORED_RESTORATION");
    expect(rollback.allowsArbitraryReverse).toBe(false);
  });

  it("will not begin from an unverified event, wrong event type, or unregistered cue", () => {
    const cue = initialMediaCueRegistry.byCueId["public-case-pass"];
    const base = createPlaybackState("run-fixture");
    expect(() => beginCue(base, {
      token: "bad-1", runId: "run-fixture", eventId: EVENT_ID, eventType: cue.event_type,
      childId: "child-fixture", cueId: cue.cue_id, eventChainVerified: false,
    })).toThrow(/chain-verified/);
    expect(() => beginCue(base, {
      token: "bad-2", runId: "run-fixture", eventId: EVENT_ID, eventType: "public.case_failed",
      childId: "child-fixture", cueId: cue.cue_id, eventChainVerified: true,
    })).toThrow(/event type/);
    expect(() => beginCue(base, {
      token: "bad-3", runId: "run-fixture", eventId: EVENT_ID, eventType: cue.event_type,
      childId: "child-fixture", cueId: "invented-cue", eventChainVerified: true,
    })).toThrow(/registered/);
  });

  it("releases finale flora layers independently but completes no bloom with any proof withheld", () => {
    for (const missing of FINAL_PROOFS) {
      const proofs = { ...validProofs(), [missing]: false };
      const cue = initialMediaCueRegistry.byCueId["portable-gift-assembly"];
      const playing = beginCue(createPlaybackState("run-fixture"), {
        token: `finale-${missing}`,
        runId: "run-fixture",
        eventId: EVENT_ID,
        eventType: cue.event_type,
        childId: null,
        cueId: cue.cue_id,
        eventChainVerified: true,
        finalProofs: proofs,
      });
      expect(playing.roomUnlocked).toBe(true);
      expect(playing.finaleLayers.filter((layer) => layer.released)).toHaveLength(4);
      expect(playing.finaleLayers.find((layer) => layer.proof === missing)?.released).toBe(false);
      const landed = skipCue(playing, { token: `finale-${missing}`, runId: "run-fixture" });
      expect(landed.completedBloom).toBe(false);
      expect(landed.authoritativeState).toBe("MANIFEST_SEALED");
    }
  });

  it("completes a machine-verified visitor gift without adding a cold-AI run gate", () => {
    const cue = mediaCueForEvent("manifest.sealed", "portable-gift-assembly");
    const playing = beginCue(createPlaybackState("visitor-run"), {
      token: "visitor-finale",
      runId: "visitor-run",
      eventId: EVENT_ID,
      eventType: "manifest.sealed",
      childId: null,
      cueId: cue.cue_id,
      eventChainVerified: true,
      finalProofs: validProofs(),
    });
    const landed = completeCue(playing, { token: "visitor-finale", runId: "visitor-run" });
    expect(landed.completedBloom).toBe(true);
    expect(landed.authoritativeState).toBe("GIFT_VERIFIED");
    expect(Object.keys(validProofs())).not.toContain("cold_ai_evaluation");
  });

  it("keeps a selected SCAR identity separate from another child's GOLD returning layer", () => {
    const selected: CandidateCueIdentity = { childId: "child-scar", eventId: EVENT_ID, status: "SCAR" };
    const returning: CandidateCueIdentity = { childId: "child-gold", eventId: GOLD_EVENT_ID, status: "GOLD" };
    const cue = initialMediaCueRegistry.byCueId["public-case-pass"];
    const playing = beginCue(createPlaybackState("run-fixture"), {
      token: "candidate-distinction",
      runId: "run-fixture",
      eventId: EVENT_ID,
      eventType: cue.event_type,
      childId: selected.childId,
      cueId: cue.cue_id,
      eventChainVerified: true,
      selectedCandidate: selected,
      returningCandidates: [returning],
    });
    expect(playing.selectedCandidate).toEqual(selected);
    expect(playing.returningCandidates).toEqual([returning]);
    expect(playing.selectedCandidate).not.toMatchObject({ childId: returning.childId, eventId: returning.eventId, status: "GOLD" });
  });
});
