import { describe, expect, it } from "vitest";

import {
  pythonProducedBundle,
  pythonProducedEvents,
} from "../schemas/fixtures";
import {
  acceptEvent,
  changeTab,
  createVerifiedRunState,
  rejectRun,
  resolveRequestedSelection,
  setPresentationCursor,
  setPresentationPaused,
  sealRun,
} from "./reducer";
import {
  selectCandidatePresentation,
  selectSelectedEvent,
} from "./selectors";

async function acceptThrough(lastIndex: number) {
  let state = createVerifiedRunState({
    runId: pythonProducedEvents[0].run_id,
    cueMapVersion: 1,
  });
  for (const event of pythonProducedEvents.slice(0, lastIndex + 1)) {
    state = await acceptEvent(state, event);
    if (state.lifecycle === "REJECTED") {
      throw new Error(`event ${event.seq} (${event.event_type}): ${state.rejectionReason}`);
    }
  }
  return state;
}

describe("verified run reducer", () => {
  it("moves RECEIVED to CHAIN_VERIFIED_PROVISIONAL only after verification", async () => {
    const initial = createVerifiedRunState({
      runId: pythonProducedEvents[0].run_id,
      cueMapVersion: 1,
    });
    expect(initial.lifecycle).toBe("RECEIVED");
    const accepted = await acceptEvent(initial, pythonProducedEvents[0]);
    expect(accepted.lifecycle).toBe("CHAIN_VERIFIED_PROVISIONAL");
    expect(accepted.events).toHaveLength(1);
  });

  it("is idempotent only for a byte-identical duplicate", async () => {
    const accepted = await acceptThrough(0);
    expect(await acceptEvent(accepted, pythonProducedEvents[0])).toBe(accepted);

    const fork = structuredClone(pythonProducedEvents[0]) as Record<string, unknown>;
    fork.payload = { forged: true };
    const rejected = await acceptEvent(accepted, fork);
    expect(rejected.lifecycle).toBe("REJECTED");
    expect(rejected.events).toEqual(accepted.events);
  });

  it("rejects a foreign run without discarding the last valid event", async () => {
    const accepted = await acceptThrough(0);
    const foreign = structuredClone(pythonProducedEvents[1]) as Record<string, unknown>;
    foreign.run_id = `sha256:${"f".repeat(64)}`;
    const rejected = await acceptEvent(accepted, foreign);
    expect(rejected.lifecycle).toBe("REJECTED");
    expect(rejected.events).toEqual(accepted.events);
    expect(rejected.rejectionReason).toContain("run ID");
  });

  it("requires the complete verified manifest event and matching bundle to seal", async () => {
    const prefix = await acceptThrough(pythonProducedEvents.length - 2);
    const early = sealRun(prefix, { valid: true, bundle: pythonProducedBundle });
    expect(early.lifecycle).toBe("REJECTED");

    const complete = await acceptThrough(pythonProducedEvents.length - 1);
    const sealed = sealRun(complete, { valid: true, bundle: pythonProducedBundle });
    expect(sealed.lifecycle, sealed.rejectionReason ?? "").toBe("SEALED");

    const corruptBundle = structuredClone(pythonProducedBundle) as unknown as Record<string, unknown>;
    corruptBundle.event_chain_head = "0".repeat(64);
    const corrupt = sealRun(complete, { valid: true, bundle: corruptBundle });
    expect(corrupt.lifecycle).toBe("REJECTED");
    expect(corrupt.events).toEqual(complete.events);
  });

  it("withholds authoritative GOLD until seal plus COMMITTED admission and lineage edge", async () => {
    const committedIndex = pythonProducedEvents.findIndex(
      (event) => event.event_type === "admission.committed" && event.payload.outcome_status === "GOLD",
    );
    const committed = pythonProducedEvents[committedIndex];
    const childId = (committed.payload as Record<string, unknown>).child_id as string;
    const throughCommit = await acceptThrough(committedIndex);
    expect(selectCandidatePresentation(throughCommit, childId)).toEqual({
      status: "CANDIDATE",
      authoritative: false,
    });

    const edgeIndex = pythonProducedEvents.findIndex(
      (event, index) => index > committedIndex && event.event_type === "lineage.edge_created"
        && event.payload.child_id === childId,
    );
    const throughEdge = await acceptThrough(edgeIndex);
    expect(selectCandidatePresentation(throughEdge, childId).authoritative).toBe(false);

    const complete = await acceptThrough(pythonProducedEvents.length - 1);
    const sealed = sealRun(complete, { valid: true, bundle: pythonProducedBundle });
    expect(selectCandidatePresentation(sealed, childId)).toEqual({
      status: "GOLD",
      authoritative: true,
    });
  });

  it("keeps verified selection stable across tab changes and explains bad direct links", async () => {
    const state = await acceptThrough(3);
    const selected = resolveRequestedSelection(state, {
      eventId: pythonProducedEvents[1].event_id,
      creatureId: "child-requested-but-not-yet-verified",
      causalFocus: "source",
    });
    const changed = changeTab(selected, "Evidence");
    expect(selectSelectedEvent(changed)?.event_id).toBe(pythonProducedEvents[1].event_id);
    expect(changed.selection.causalFocus).toBe("source");
    expect(changed.presentation.paused).toBe(true);

    const badLink = resolveRequestedSelection(state, { eventId: `sha256:${"f".repeat(64)}` });
    expect(selectSelectedEvent(badLink)?.event_id).toBe(pythonProducedEvents[3].event_id);
    expect(badLink.selectionNotice).toContain("not in the verified run");
  });

  it("supports an explicit fail-closed rejection without rewriting history", async () => {
    const accepted = await acceptThrough(1);
    const rejected = rejectRun(accepted, "stream fork");
    expect(rejected.lifecycle).toBe("REJECTED");
    expect(rejected.events).toEqual(accepted.events);
  });

  it("scrubs the presentation without rewriting the verified seal", async () => {
    const complete = await acceptThrough(pythonProducedEvents.length - 1);
    const sealed = sealRun(complete, { valid: true, bundle: pythonProducedBundle });
    const paused = setPresentationPaused(sealed, true);
    const scrubbed = setPresentationCursor(paused, 40);
    expect(scrubbed.presentation.paused).toBe(true);
    expect(scrubbed.presentation.cursor).toBe(40);
    expect(selectSelectedEvent(scrubbed)?.event_id).toBe(pythonProducedEvents[39].event_id);
    expect(scrubbed.headHash).toBe(sealed.headHash);
    expect(scrubbed.bundle).toBe(sealed.bundle);
  });

  it("rejects a mutated admission state and preserves the prefix", async () => {
    const admissionIndex = pythonProducedEvents.findIndex(
      (event) => event.event_type === "admission.committed",
    );
    const prefix = await acceptThrough(admissionIndex - 1);
    const admission = structuredClone(pythonProducedEvents[admissionIndex]) as Record<string, unknown>;
    admission.payload = {
      ...(admission.payload as Record<string, unknown>),
      outcome_status: "CLIENT_GOLD",
    };
    const rejected = await acceptEvent(prefix, admission);
    expect(rejected.lifecycle).toBe("REJECTED");
    expect(rejected.events).toEqual(prefix.events);
  });
});
