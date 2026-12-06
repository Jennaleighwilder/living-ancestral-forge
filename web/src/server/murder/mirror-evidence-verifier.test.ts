// @vitest-environment node

import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import { MirrorEvidenceVerifier } from "./mirror-evidence-verifier";

const sha = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");
const encoder = new TextEncoder();

function partResponse(input: {
  readonly part: Uint8Array;
  readonly index: number;
  readonly all: Uint8Array;
  readonly dossier: string;
  readonly root: string;
  readonly forgeBundle: string;
}): Response {
  const body = new ArrayBuffer(input.part.byteLength);
  new Uint8Array(body).set(input.part);
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "application/vnd.wrentech.wren-gift-part",
      "x-wren-gift-part-index": String(input.index),
      "x-wren-gift-part-count": "2",
      "x-wren-gift-total-bytes": String(input.all.byteLength),
      "x-wren-gift-part-sha256": `sha256:${sha(input.part)}`,
      "x-wren-gift-sha256": `sha256:${sha(input.all)}`,
      "x-wren-gift-root": `sha256:${input.root}`,
      "x-mirror-dossier-sha256": `sha256:${input.dossier}`,
      "x-forge-bundle-sha256": `sha256:${input.forgeBundle}`,
    },
  });
}

describe("server-owned Mirror pre-seal verifier", () => {
  it("recompiles every artifact part and admits only the exact dossier and manifest root", async () => {
    const first = encoder.encode("first verified part");
    const second = encoder.encode("second verified part");
    const all = new Uint8Array([...first, ...second]);
    const dossier = "a".repeat(64);
    const root = "b".repeat(64);
    const forgeBundle = "c".repeat(64);
    const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const index = Number((init?.headers as Record<string, string>)["x-wren-gift-part"]);
      return partResponse({ part: index === 0 ? first : second, index, all, dossier, root, forgeBundle });
    });
    const verifier = new MirrorEvidenceVerifier({ origin: "https://engine.example", fetcher });

    await expect(verifier.verify({
      runId: `sha256:${"1".repeat(64)}`,
      roomReceiptIds: Array.from({ length: 6 }, () => `sha256:${"2".repeat(64)}`),
      mirrorDossierSha256: dossier,
      giftManifestSha256: root,
      mirrorPreseal: { exact: "request" },
    })).resolves.toEqual({
      mirrorDossierValid: true,
      giftManifestValid: true,
      forgeBundleSha256: forgeBundle,
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("fails closed when a part or claimed evidence digest changes", async () => {
    const first = encoder.encode("first verified part");
    const second = encoder.encode("second verified part");
    const all = new Uint8Array([...first, ...second]);
    const dossier = "a".repeat(64);
    const root = "b".repeat(64);
    const forgeBundle = "c".repeat(64);
    const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const index = Number((init?.headers as Record<string, string>)["x-wren-gift-part"]);
      const response = partResponse({ part: index === 0 ? first : second, index, all, dossier, root, forgeBundle });
      if (index === 1) response.headers.set("x-wren-gift-part-sha256", `sha256:${"0".repeat(64)}`);
      return response;
    });
    const verifier = new MirrorEvidenceVerifier({ origin: "https://engine.example", fetcher });

    await expect(verifier.verify({
      runId: `sha256:${"1".repeat(64)}`,
      roomReceiptIds: Array.from({ length: 6 }, () => `sha256:${"2".repeat(64)}`),
      mirrorDossierSha256: dossier,
      giftManifestSha256: root,
      mirrorPreseal: { exact: "request" },
    })).resolves.toEqual({
      mirrorDossierValid: false,
      giftManifestValid: false,
      forgeBundleSha256: null,
    });
  });
});
