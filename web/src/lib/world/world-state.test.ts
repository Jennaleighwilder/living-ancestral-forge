import { describe, expect, it } from "vitest";

import {
  pythonProducedEvents,
  pythonProducedReplayState,
} from "../schemas/fixtures";
import { DomainEventV1Schema, type DomainEventV1 } from "../schemas/forge";
import { anatomyForFamily } from "./creature-registry";
import { projectVerifiedEvent } from "./project-event";
import { createWorldProjection, type WorldProjection } from "./world-state";

const events = pythonProducedEvents.map((event) => DomainEventV1Schema.parse(event));

function replay(selected: readonly DomainEventV1[] = events): WorldProjection {
  return selected.reduce(projectVerifiedEvent, createWorldProjection({
    runId: pythonProducedReplayState.run_id,
    replayChecksum: pythonProducedReplayState.checksum,
  }));
}

function prefixThrough(eventType: DomainEventV1["event_type"], occurrence = 0) {
  let seen = -1;
  const index = events.findIndex((event) => {
    if (event.event_type === eventType) seen += 1;
    return seen === occurrence;
  });
  expect(index).toBeGreaterThanOrEqual(0);
  return events.slice(0, index + 1);
}

function injectedEvent(
  base: DomainEventV1,
  eventType: DomainEventV1["event_type"],
  payload: Record<string, unknown>,
): DomainEventV1 {
  return {
    ...base,
    seq: base.seq + 1,
    event_id: `sha256:${"d".repeat(64)}`,
    event_hash: "e".repeat(64),
    event_type: eventType,
    payload,
  } as DomainEventV1;
}

describe("deterministic living-world projection", () => {
  it("replays the same verified events to the same world and retains the Phase A checksum", () => {
    const first = replay();
    const second = replay();
    expect(first).toEqual(second);
    expect(first.eventCount).toBe(events.length);
    expect(first.headHash).toBe(events.at(-1)?.event_hash);
    expect(first.replayChecksum).toBe(pythonProducedReplayState.checksum);
  });

  it("gives each mutation family one stable anatomical signature across runs and statuses", () => {
    const world = replay();
    for (const task of pythonProducedReplayState.tasks) {
      for (const child of task.children) {
        const creature = world.creatures[child.child_id];
        expect(creature.anatomy).toEqual(anatomyForFamily(child.mutation_family));
        expect(creature.alive).toBe(true);
      }
    }
    expect(new Set(Object.values(world.creatures).map((creature) => creature.anatomy.token)).size).toBe(5);
  });

  it("embodies CANDIDATE, permanent SCAR, and lineage-earned GOLD without killing failures", () => {
    const bred = replay(prefixThrough("child.bred"));
    const childId = String(prefixThrough("child.bred").at(-1)?.payload.child_id);
    expect(bred.creatures[childId]).toMatchObject({
      status: "CANDIDATE",
      statusShape: "open-pearl-ring",
      alive: true,
      scarPermanent: false,
      goldFilament: false,
    });

    const final = replay();
    const scar = Object.values(final.creatures).find((creature) => creature.status === "SCAR");
    const gold = Object.values(final.creatures).find((creature) => creature.status === "GOLD");
    expect(scar).toMatchObject({ statusShape: "charcoal-notch", alive: true, scarPermanent: true, goldFilament: false, lineageConnected: false });
    expect(gold).toMatchObject({ statusShape: "gold-thread-eye", alive: true, scarPermanent: false, goldFilament: true, lineageConnected: true });
  });

  it("keeps a SCAR after later unrelated events and refuses to root that child", () => {
    const failedPrefix = prefixThrough("public.case_failed");
    let world = replay(failedPrefix);
    const failed = failedPrefix.at(-1)!;
    const childId = String(failed.payload.child_id);
    expect(world.creatures[childId].status).toBe("SCAR");

    const fakeEdge = injectedEvent(failed, "lineage.edge_created", {
      child_id: childId,
      parent_ids: ["parent-a", "parent-b"],
      lineage_sha256: "a".repeat(64),
      edge_hash: "b".repeat(64),
    });
    world = projectVerifiedEvent(world, fakeEdge);
    expect(world.creatures[childId]).toMatchObject({ status: "SCAR", scarPermanent: true, goldFilament: false, lineageConnected: false });
    expect(world.threadkeeper.connections.some((connection) => connection.childId === childId)).toBe(false);
  });

  it("assigns rollback only to the custodian beetles and exposes hash equality", () => {
    const captured = replay(prefixThrough("rollback.snapshot_captured"));
    expect(captured.beetles).toMatchObject({ phase: "INVENTORY", completionVerified: false });
    expect(captured.beetles.beforeHash).toMatch(/^[0-9a-f]{64}$/);

    const restored = replay(prefixThrough("rollback.restored"));
    expect(restored.beetles).toMatchObject({ phase: "RESTORED", completionVerified: true });
    expect(restored.beetles.afterHash).toBe(restored.beetles.beforeHash);
  });

  it("places the scribe moth at PREPARED, COMMITTED, and ABORTED lifecycle positions", () => {
    const prepared = replay(prefixThrough("admission.prepared"));
    expect(prepared.scribeMoth).toMatchObject({ lifecycle: "PREPARED", position: "archive-threshold" });
    const committed = replay(prefixThrough("admission.committed"));
    expect(committed.scribeMoth).toMatchObject({ lifecycle: "COMMITTED", position: "sealed-ledger" });

    const base = prefixThrough("admission.prepared").at(-1)!;
    const abortedEvent = injectedEvent(base, "admission.aborted", {
      trial_id: "trial-injected",
      child_id: String(base.payload.child_id),
      prepared_receipt_hash: "a".repeat(64),
      aborted_receipt_hash: "b".repeat(64),
      error_code: "injected-storage-failure",
    });
    const aborted = projectVerifiedEvent(prepared, abortedEvent);
    expect(aborted.scribeMoth).toMatchObject({ lifecycle: "ABORTED", position: "blackened-ledge" });
  });

  it("gives the warden one key only after public success and consumes it once", () => {
    const passedEvents = prefixThrough("public.suite.passed");
    const passed = replay(passedEvents);
    const childId = String(passedEvents.at(-1)?.payload.child_id);
    const trialId = String(passedEvents.at(-1)?.payload.trial_id);
    expect(passed.warden.keys[trialId]).toEqual({ trialId, childId, available: true, consumed: false, accessCount: 0 });

    const accessIndex = events.findIndex((event, index) =>
      index >= passedEvents.length && event.event_type === "hidden.access_consumed" && event.payload.child_id === childId,
    );
    expect(accessIndex).toBeGreaterThanOrEqual(0);
    const consumed = replay(events.slice(0, accessIndex + 1));
    expect(consumed.warden.keys[trialId]).toEqual({ trialId, childId, available: false, consumed: true, accessCount: 1 });
    expect(projectVerifiedEvent(consumed, events[accessIndex])).toEqual(consumed);
  });

  it("connects the threadkeeper only after a committed GOLD lineage edge", () => {
    const edgeIndex = events.findIndex((event) => event.event_type === "lineage.edge_created");
    expect(edgeIndex).toBeGreaterThanOrEqual(0);
    const edge = events[edgeIndex];
    const childId = String(edge.payload.child_id);
    const before = replay(events.slice(0, edgeIndex));
    expect(before.creatures[childId].lineageConnected).toBe(false);
    expect(before.creatures[childId].goldFilament).toBe(false);

    const after = projectVerifiedEvent(before, edge);
    expect(after.creatures[childId]).toMatchObject({ status: "GOLD", lineageConnected: true, goldFilament: true });
    expect(after.threadkeeper.connections).toContainEqual(expect.objectContaining({ childId, eventId: edge.event_id }));
  });
});
