import { describe, expect, it } from "vitest";

import {
  pythonProducedBundle,
  pythonProducedEvidenceEnvelope,
  pythonProducedEvents,
} from "../schemas/fixtures";
import { acceptEvent, createVerifiedRunState } from "../run-store/reducer";
import { verifyEvidenceSeal } from "./verify-seal";
import type { SealedEvidenceEnvelope } from "./types";
import type { RunBundleV1 } from "../schemas/forge";

const envelopeFixture = pythonProducedEvidenceEnvelope as unknown as SealedEvidenceEnvelope;

async function completeState() {
  let state = createVerifiedRunState({
    runId: pythonProducedEvents[0].run_id,
    cueMapVersion: 1,
  });
  for (const event of pythonProducedEvents) state = await acceptEvent(state, event);
  return state;
}

describe("sealed evidence closure", () => {
  it("accepts the complete Python verifier result and artifact closure", async () => {
    const result = await verifyEvidenceSeal(
      await completeState(),
      pythonProducedBundle,
      envelopeFixture,
    );
    expect(result.valid, result.reason ?? undefined).toBe(true);
    expect(result.semanticSealEventId).toBe(
      "sha256:4201ac27db9bab812a82aff68f2fe7eb338a033a2c4c68c2cdc207c170a5b422",
    );
    expect(result.semanticSealEventHash).toBe(
      "c1c6ebc10b939e8fbf8fd60ac85718f2b3388e103b42f32c42f032fe2aed6c8c",
    );
  });

  it("rejects a replay checksum that remains schema-valid", async () => {
    const bundle = structuredClone(pythonProducedBundle) as unknown as RunBundleV1;
    bundle.replay_checksum = "f".repeat(64);
    const result = await verifyEvidenceSeal(
      await completeState(),
      bundle,
      envelopeFixture,
    );
    expect(result.valid).toBe(false);
    expect(result.reason).toContain("replay checksum");
  });

  it("rejects evidence whose canonical payload no longer matches its digest", async () => {
    const envelope = structuredClone(pythonProducedEvidenceEnvelope) as unknown as {
      canonicalPayload: { payload: Record<string, unknown> };
    };
    envelope.canonicalPayload.payload.report = { forged: true };
    const result = await verifyEvidenceSeal(
      await completeState(),
      pythonProducedBundle,
      envelope as unknown as SealedEvidenceEnvelope,
    );
    expect(result.valid).toBe(false);
    expect(result.reason).toContain("canonical payload");
  });
});
