import { describe, expect, it } from "vitest";

import {
  CueMapV1Schema,
  DomainEventV1Schema,
  FeedRequestV1Schema,
  ReplayStateV1Schema,
  RunBundleV1Schema,
  RunLifecycleSchema,
} from "./forge";
import {
  pythonProducedBundle,
  pythonProducedCueMap,
  pythonProducedDomainEvent,
  pythonProducedReplayState,
} from "./fixtures";

function changed<T>(value: T, update: (copy: Record<string, unknown>) => void): unknown {
  const copy = structuredClone(value) as Record<string, unknown>;
  update(copy);
  return copy;
}

describe("generated Forge V1 schema bindings", () => {
  it("accepts artifacts emitted by the Phase A Python Forge", () => {
    expect(DomainEventV1Schema.parse(pythonProducedDomainEvent)).toEqual(
      pythonProducedDomainEvent,
    );
    expect(RunBundleV1Schema.parse(pythonProducedBundle)).toEqual(
      pythonProducedBundle,
    );
    expect(CueMapV1Schema.parse(pythonProducedCueMap)).toEqual(
      pythonProducedCueMap,
    );
    expect(ReplayStateV1Schema.parse(pythonProducedReplayState)).toEqual(
      pythonProducedReplayState,
    );
  });

  it("rejects a missing event field", () => {
    const event = changed(pythonProducedDomainEvent, (copy) => delete copy.event_hash);
    expect(DomainEventV1Schema.safeParse(event).success).toBe(false);
  });

  it("rejects an extra client-authored authority field", () => {
    const event = changed(pythonProducedDomainEvent, (copy) => {
      copy.authoritative_status = "GOLD";
    });
    expect(DomainEventV1Schema.safeParse(event).success).toBe(false);
  });

  it("rejects invalid digest and identifier formats", () => {
    const event = changed(pythonProducedDomainEvent, (copy) => {
      copy.event_hash = "f".repeat(63);
      copy.run_id = `sha256:${"A".repeat(64)}`;
    });
    expect(DomainEventV1Schema.safeParse(event).success).toBe(false);

    const bundle = changed(pythonProducedBundle, (copy) => {
      copy.canonical_payload_sha256 = "not-a-digest";
    });
    expect(RunBundleV1Schema.safeParse(bundle).success).toBe(false);
  });

  it("rejects noninteger event sequences", () => {
    const event = changed(pythonProducedDomainEvent, (copy) => {
      copy.seq = 0.5;
    });
    expect(DomainEventV1Schema.safeParse(event).success).toBe(false);
  });

  it("rejects wrong schema versions", () => {
    const event = changed(pythonProducedDomainEvent, (copy) => {
      copy.schema = "ancestral_program_forge_event/v2";
    });
    expect(DomainEventV1Schema.safeParse(event).success).toBe(false);
  });

  it("rejects nonfinite JSON numbers anywhere in an event payload", () => {
    const event = changed(pythonProducedDomainEvent, (copy) => {
      copy.payload = { ...(copy.payload as object), seed: Number.NaN };
    });
    expect(DomainEventV1Schema.safeParse(event).success).toBe(false);
  });

  it("accepts only the four specified client lifecycle states", () => {
    for (const state of [
      "RECEIVED",
      "CHAIN_VERIFIED_PROVISIONAL",
      "SEALED",
      "REJECTED",
    ]) {
      expect(RunLifecycleSchema.parse(state)).toBe(state);
    }
    expect(RunLifecycleSchema.safeParse("VERIFIED").success).toBe(false);
  });

  it("binds feed requests to Phase A's integer and focus limits", () => {
    expect(FeedRequestV1Schema.parse({ seed: 33, narrative_focus: "lineage" })).toEqual({
      seed: 33,
      narrative_focus: "lineage",
    });
    expect(FeedRequestV1Schema.safeParse({ seed: true, narrative_focus: "lineage" }).success).toBe(false);
    expect(FeedRequestV1Schema.safeParse({ seed: -1, narrative_focus: "lineage" }).success).toBe(false);
    expect(FeedRequestV1Schema.safeParse({ seed: 1, narrative_focus: "unknown" }).success).toBe(false);
  });

  it("binds replay requests and terminal outcomes to the versioned Phase A domains", () => {
    const negativeSeed = structuredClone(pythonProducedReplayState) as Record<string, unknown>;
    negativeSeed.request = { seed: -1, narrative_focus: "lineage" };
    expect(ReplayStateV1Schema.safeParse(negativeSeed).success).toBe(false);

    const unknownFocus = structuredClone(pythonProducedReplayState) as Record<string, unknown>;
    unknownFocus.request = { seed: 33, narrative_focus: "oracle" };
    expect(ReplayStateV1Schema.safeParse(unknownFocus).success).toBe(false);

    const unknownOutcome = structuredClone(pythonProducedReplayState) as unknown as {
      trials: Array<Record<string, unknown>>;
    };
    unknownOutcome.trials[0].status = "MAGIC";
    expect(ReplayStateV1Schema.safeParse(unknownOutcome).success).toBe(false);
  });
});
