import { describe, expect, it } from "vitest";

import scoreData from "../../../../media-production/audio/seven-room-score.json" with { type: "json" };
import { textureFromAnalyser } from "./analyser-texture";
import {
  changeMediaBusRun,
  createMediaBus,
  denyAutoplay,
  muteMediaBus,
  scheduleEventAccent,
} from "./media-bus";
import {
  resolveCandidateMotif,
  selectFinaleScoreLayers,
  validateMotifProvenance,
} from "./motif-provenance";
import {
  HIDDEN_MUSICAL_CONTROL_FIELDS,
  musicalFieldsForEvent,
  roomMovementRegistry,
} from "./room-movement-registry";

const HASH = "a".repeat(64);
const EVENT_ID = `sha256:${HASH}`;

describe("seven-room event-controlled score", () => {
  it("registers exactly seven room movements and seven evidence-bounded songwriting briefs", () => {
    expect(scoreData.movements).toHaveLength(7);
    expect(roomMovementRegistry.movements).toHaveLength(7);
    expect(scoreData.movements.map((movement) => movement.song_brief)).toHaveLength(7);
    for (const movement of scoreData.movements) {
      expect(movement.song_brief.research_action.length).toBeGreaterThan(20);
      expect(movement.song_brief.evidence_permitted.length).toBeGreaterThan(0);
      expect(movement.song_brief.withheld_claims.length).toBeGreaterThan(0);
      expect(movement.song_brief.stem_deliverables.length).toBeGreaterThan(0);
      expect(movement.song_brief.handoff.length).toBeGreaterThan(10);
      for (const route of movement.accent_routes) {
        expect(movement.allowed_event_types).toContain(route.event_type);
        expect(route.asset_kind === "stem" ? movement.stems : movement.one_shots).toContain(route.asset_id);
      }
    }
  });

  it("owns exact room, research verb, event, and cue allowlists", () => {
    expect(roomMovementRegistry.movements.map((movement) => [
      movement.room_number,
      movement.research_verb,
      movement.allowed_event_types,
      movement.allowed_cue_ids,
    ])).toEqual([
      [1, "declare", ["run.opened", "task.declared"], ["cabinet-wakes"]],
      [2, "match", ["parents.loaded", "child.bred", "children.ranked"], ["twin-inspection"]],
      [3, "test", ["public.case_started", "public.case_passed", "public.case_failed", "public.suite.passed", "public.suite.failed"], ["public-approach", "public-case-pass", "scar-applied"]],
      [4, "generalize", ["hidden.access_consumed", "hidden.suite.passed", "hidden.suite.failed"], ["key-burns"]],
      [5, "restore", ["rollback.snapshot_captured", "rollback.restored"], ["chamber-restored"]],
      [6, "admit", ["admission.prepared", "admission.committed", "admission.aborted", "lineage.edge_created", "prior.verified_updated"], ["scribe-arrives", "admission-aborted-page", "root-joins", "inherited-memory"]],
      [7, "transfer", ["manifest.sealed"], ["portable-gift-assembly"]],
    ]);
  });

  it("limits hidden-gate musical inputs to commitment, pack, access, and aggregate fields", () => {
    const payload = {
      child_id: "child-secret",
      trial_id: "trial-secret",
      fixture_pack_id: "held-out-pack",
      heldout_commitment_sha256: HASH,
      access_count: 1,
      passed_count: 3,
      total: 4,
      status: "SCAR",
      reason: "aggregate failure",
      expected: true,
      actual: false,
      active_fixture: "must-not-leak",
      salt: "must-not-leak",
    };
    expect(musicalFieldsForEvent("hidden.suite.failed", payload)).toEqual({
      fixture_pack_id: "held-out-pack",
      heldout_commitment_sha256: HASH,
      access_count: 1,
      passed_count: 3,
      total: 4,
      status: "SCAR",
      reason: "aggregate failure",
    });
    expect(HIDDEN_MUSICAL_CONTROL_FIELDS).not.toContain("expected");
    expect(HIDDEN_MUSICAL_CONTROL_FIELDS).not.toContain("actual");
  });

  it("preserves birth, SCAR, rollback, COMMITTED GOLD, and inherited motif meanings", () => {
    expect(resolveCandidateMotif({ eventType: "child.bred", status: "CANDIDATE" })).toMatchObject({ motifId: "child-five-v1", treatment: "BIRTH_COMPLETE" });
    expect(resolveCandidateMotif({ eventType: "public.case_failed", status: "SCAR" })).toMatchObject({ motifId: "child-five-v1", treatment: "SCAR_DETUNE_REMOVE_ONE" });
    expect(resolveCandidateMotif({ eventType: "rollback.restored", status: "SCAR" })).toMatchObject({ motifId: "restoration-fragment-v1", treatment: "AUTHORED_REVERSE_FRAGMENT" });
    expect(resolveCandidateMotif({ eventType: "lineage.edge_created", status: "GOLD" })).toMatchObject({ motifId: "gold-interval-v1", treatment: "COMMITTED_FULL_INTERVAL" });
    expect(resolveCandidateMotif({ eventType: "prior.verified_updated", status: "GOLD" })).toMatchObject({ motifId: "child-five-v1", treatment: "LINEAGE_INHERITANCE_VARIANT" });
    expect(resolveCandidateMotif({ eventType: "lineage.edge_created", status: "SCAR" }).treatment).not.toContain("GOLD");
  });

  it("mutes, survives autoplay denial, cancels on run change, and never mutates the research checksum", () => {
    const enabled = createMediaBus({ runId: "run-a", worldChecksum: HASH, autoplayAllowed: true });
    const scheduled = scheduleEventAccent(enabled, {
      runId: "run-a",
      eventId: EVENT_ID,
      eventType: "child.bred",
      childId: "child-a",
      evidenceRef: "child:child-a",
      presentationTime: 1.25,
      payload: { mutation_family: "high_threshold_only" },
    });
    expect(scheduled.accents).toHaveLength(1);
    expect(scheduled.accents[0]).toMatchObject({ assetId: "candidate-emergence", assetKind: "one_shot" });
    expect(scheduled.worldChecksum).toBe(HASH);
    expect("dispatch" in scheduled).toBe(false);
    expect(scheduleEventAccent(scheduled, {
      runId: "run-a", eventId: EVENT_ID, eventType: "child.bred", childId: "child-a",
      evidenceRef: "child:child-a", presentationTime: 1.25, payload: { mutation_family: "high_threshold_only" },
    }).accents).toHaveLength(1);

    const muted = scheduleEventAccent(muteMediaBus(enabled, true), {
      runId: "run-a", eventId: EVENT_ID, eventType: "child.bred", childId: "child-a",
      evidenceRef: "child:child-a", presentationTime: 1.25, payload: {},
    });
    expect(muted.accents).toHaveLength(0);
    expect(muted.worldChecksum).toBe(HASH);

    const denied = scheduleEventAccent(denyAutoplay(enabled), {
      runId: "run-a", eventId: EVENT_ID, eventType: "child.bred", childId: "child-a",
      evidenceRef: "child:child-a", presentationTime: 1.25, payload: {},
    });
    expect(denied.accents).toHaveLength(0);
    expect(denied.autoplay).toBe("DENIED");

    const changed = changeMediaBusRun(scheduled, "run-b", "b".repeat(64));
    expect(changed.accents).toEqual([]);
    expect(changed.cancelledTokens).toContain(scheduled.accents[0].token);
    expect(changed.worldChecksum).toBe("b".repeat(64));
  });

  it("bounds analyser texture and exposes no route to a run action", () => {
    const texture = textureFromAnalyser([-30, 0, 32, 128, 280]);
    expect(texture).toEqual({ energy: expect.any(Number), brine: expect.any(Number), dust: expect.any(Number), breath: expect.any(Number) });
    expect(Object.values(texture).every((value) => value >= 0 && value <= 1)).toBe(true);
    expect("dispatch" in texture).toBe(false);
    expect("shell" in texture).toBe(false);
  });

  it("resolves every returning finale motif to its origin and binds candidate-specific identities", () => {
    expect(validateMotifProvenance(roomMovementRegistry)).toEqual({ ok: true, errors: [] });
    const finale = roomMovementRegistry.movements[6];
    expect(finale.finale_returns).toHaveLength(6);
    for (const returning of finale.finale_returns) {
      const origin = roomMovementRegistry.movements.find((movement) => movement.movement_id === returning.origin_movement_id);
      expect(origin?.motif_ids).toContain(returning.motif_id);
      expect(returning.origin_event_types.every((eventType) => origin?.allowed_event_types.includes(eventType))).toBe(true);
      if (returning.candidate_specific) expect(returning.identity_fields).toEqual(["event_id", "child_id"]);
    }
  });

  it("withholds only the orchestral layer owned by each failed final proof", () => {
    const all = { manifest: true, receipt_event_chain: true, source_closure: true, cue_closure: true, replay: true } as const;
    for (const proof of Object.keys(all) as (keyof typeof all)[]) {
      const selected = selectFinaleScoreLayers({ ...all, [proof]: false });
      expect(selected.filter((layer) => layer.released)).toHaveLength(4);
      expect(selected.find((layer) => layer.proof === proof)?.released).toBe(false);
    }
  });

  it("rejects orphan audio changes with no evidence event or evidence reference", () => {
    const bus = createMediaBus({ runId: "run-a", worldChecksum: HASH, autoplayAllowed: true });
    expect(() => scheduleEventAccent(bus, {
      runId: "run-a", eventId: "", eventType: "child.bred", childId: "child-a",
      evidenceRef: "child:child-a", presentationTime: 0, payload: {},
    })).toThrow(/event ID/);
    expect(() => scheduleEventAccent(bus, {
      runId: "run-a", eventId: EVENT_ID, eventType: "child.bred", childId: "child-a",
      evidenceRef: "", presentationTime: 0, payload: {},
    })).toThrow(/evidence reference/);
  });
});
