import { render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";

import { referenceEvidence } from "../../lib/evidence/reference-evidence";
import { pythonProducedBundle, pythonProducedEvents } from "../../lib/schemas/fixtures";
import {
  acceptEvent,
  createVerifiedRunState,
  sealRun,
  type VerifiedRunState,
} from "../../lib/run-store/reducer";
import { ResearchWalkthroughLink } from "./ResearchWalkthroughLink";

let sealed: VerifiedRunState;

beforeAll(async () => {
  sealed = createVerifiedRunState({ runId: pythonProducedEvents[0].run_id, cueMapVersion: 1 });
  for (const event of pythonProducedEvents) sealed = await acceptEvent(sealed, event);
  sealed = sealRun(sealed, { valid: true, bundle: pythonProducedBundle });
});

describe("research handoff gating", () => {
  it("suppresses the handoff for an explicitly selected non-supported claim", () => {
    const withheldEvidence = {
      ...referenceEvidence,
      claims: {
        ...referenceEvidence.claims,
        claims: [
          ...referenceEvidence.claims.claims,
          {
            ...referenceEvidence.claims.claims[0],
            claim_id: "withheld-claim",
            status: "WITHHELD",
          },
        ],
      },
    };
    const selected = {
      ...sealed,
      selection: { ...sealed.selection, claimId: "withheld-claim" },
    };
    render(<ResearchWalkthroughLink state={selected} evidence={withheldEvidence} />);
    expect(screen.queryByRole("link", { name: "Request a research walkthrough" })).not.toBeInTheDocument();
  });

  it("builds a public URL with only the run locator", async () => {
    window.history.replaceState(null, "", "/?private=secret#fragment");
    render(<ResearchWalkthroughLink state={sealed} evidence={referenceEvidence} />);
    const link = await screen.findByRole("link", { name: "Request a research walkthrough" });
    const body = new URL(link.getAttribute("href")!).searchParams.get("body")!;
    expect(body).toContain(`Public run URL: http://localhost:3000/?run=${encodeURIComponent(sealed.runId)}`);
    expect(body).not.toContain("private=secret");
    expect(body).not.toContain("fragment");
  });
});
