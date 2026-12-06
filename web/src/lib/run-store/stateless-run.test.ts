import { describe, expect, it } from "vitest";

import {
  pythonProducedBundle,
  pythonProducedEvidenceEnvelope,
  pythonProducedEvents,
} from "../schemas/fixtures";
import { verifyStatelessRun, type StatelessRunResponse } from "./stateless-run";

const sealed = {
  run_id: pythonProducedEvents[0].run_id,
  request_digest: pythonProducedEvents[0].run_id.slice(7),
  request: { seed: 33, narrative_focus: "lineage" as const },
  status: "SEALED" as const,
  events: pythonProducedEvents,
  bundle: pythonProducedBundle,
  evidence: pythonProducedEvidenceEnvelope,
  download_url: `/api/forge_runtime?seed=33&narrative_focus=lineage&run_id=${encodeURIComponent(pythonProducedEvents[0].run_id)}&download=1`,
} as unknown as StatelessRunResponse;

describe("stateless sealed runs", () => {
  it("re-verifies the full event chain and evidence seal in the browser", async () => {
    const verified = await verifyStatelessRun(sealed);

    expect(verified.state.lifecycle).toBe("SEALED");
    expect(verified.state.events).toHaveLength(132);
    expect(verified.evidence.replayState?.run_id).toBe(sealed.run_id);
    expect(verified.semanticSealEventId).toBe(
      "sha256:4201ac27db9bab812a82aff68f2fe7eb338a033a2c4c68c2cdc207c170a5b422",
    );
    expect(verified.semanticSealEventHash).toBe(
      "c1c6ebc10b939e8fbf8fd60ac85718f2b3388e103b42f32c42f032fe2aed6c8c",
    );
    expect(verified.downloadHref).toBe(sealed.download_url);
  });

  it("rejects an unsafe archive URL even when the evidence is otherwise valid", async () => {
    await expect(verifyStatelessRun({ ...sealed, download_url: "https://attacker.invalid/bundle.zip" }))
      .rejects.toThrow("download URL");
  });
});
