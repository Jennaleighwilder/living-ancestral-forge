import { describe, expect, it } from "vitest";

import { buildPublicRunUrl, buildResearchMailto } from "./mailto";

describe("no-storage research handoff", () => {
  it("contains only the public run URL, run ID, supported claim, and meeting subject", () => {
    const href = buildResearchMailto({
      publicRunUrl: "https://forge.example/?run=sha256%3Aabc",
      runId: `sha256:${"a".repeat(64)}`,
      supportedClaim: "claim-1 — lineage took fewer trials",
      meetingSubject: "Forge walkthrough",
    });
    const url = new URL(href);
    expect(url.protocol).toBe("mailto:");
    expect(decodeURIComponent(url.pathname)).toBe("Wren@wrentech.net");
    expect(url.searchParams.get("subject")).toBe("Forge walkthrough");
    expect(url.searchParams.get("body")?.split("\n")).toEqual([
      "Public run URL: https://forge.example/?run=sha256%3Aabc",
      `Run ID: sha256:${"a".repeat(64)}`,
      "Supported claim: claim-1 — lineage took fewer trials",
      "Meeting subject: Forge walkthrough",
    ]);
  });

  it("removes unrelated query and fragment data from the public run URL", () => {
    const runId = `sha256:${"b".repeat(64)}`;
    expect(buildPublicRunUrl({
      origin: "https://forge.example",
      pathname: "/instrument",
      runId,
    })).toBe(`https://forge.example/instrument?run=${encodeURIComponent(runId)}`);
  });
});
