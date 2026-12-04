import { describe, expect, it } from "vitest";

import { pythonProducedEvents } from "../schemas/fixtures";
import { canonicalJson, verifyNextEvent } from "./verify-event";

const clone = <T,>(value: T): T => structuredClone(value);

describe("Phase A event-chain verification", () => {
  it("matches Python canonical JSON ordering without changing array order", () => {
    expect(canonicalJson({ z: [3, { b: 2, a: 1 }], a: "é" })).toBe(
      '{"a":"é","z":[3,{"a":1,"b":2}]}',
    );
  });

  it("accepts the exact first two Python-produced events", async () => {
    const first = await verifyNextEvent({
      event: pythonProducedEvents[0],
      expectedRunId: pythonProducedEvents[0].run_id,
      expectedSeq: 0,
      expectedPrevHash: "0".repeat(64),
      seenEventIds: new Set(),
      cueMapVersion: 1,
    });
    expect(first.ok).toBe(true);

    const second = await verifyNextEvent({
      event: pythonProducedEvents[1],
      expectedRunId: pythonProducedEvents[0].run_id,
      expectedSeq: 1,
      expectedPrevHash: pythonProducedEvents[0].event_hash,
      seenEventIds: new Set([pythonProducedEvents[0].event_id]),
      cueMapVersion: 1,
    });
    expect(second.ok).toBe(true);
  });

  it.each([
    ["sequence", (event: Record<string, unknown>) => { event.seq = 7; }],
    ["previous hash", (event: Record<string, unknown>) => { event.prev_hash = "f".repeat(64); }],
    ["payload", (event: Record<string, unknown>) => { event.payload = { tampered: true }; }],
    ["run ID", (event: Record<string, unknown>) => { event.run_id = `sha256:${"f".repeat(64)}`; }],
  ])("rejects a mutated %s while preserving the verified prefix", async (_name, mutate) => {
    const event = clone(pythonProducedEvents[1]) as unknown as Record<string, unknown>;
    mutate(event);
    const result = await verifyNextEvent({
      event,
      expectedRunId: pythonProducedEvents[0].run_id,
      expectedSeq: 1,
      expectedPrevHash: pythonProducedEvents[0].event_hash,
      seenEventIds: new Set([pythonProducedEvents[0].event_id]),
      cueMapVersion: 1,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects an unsupported cue-map version before hashing", async () => {
    const result = await verifyNextEvent({
      event: pythonProducedEvents[0],
      expectedRunId: pythonProducedEvents[0].run_id,
      expectedSeq: 0,
      expectedPrevHash: "0".repeat(64),
      seenEventIds: new Set(),
      cueMapVersion: 2,
    });
    expect(result).toEqual({ ok: false, reason: "unsupported cue-map version 2" });
  });
});
