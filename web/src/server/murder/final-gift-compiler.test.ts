// @vitest-environment node

import { createHash } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import { FinalGiftCompiler } from "./final-gift-compiler";

function sha(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function response(input: {
  readonly index: number;
  readonly part: Uint8Array;
  readonly all: Uint8Array;
  readonly partCount: number;
}): Response {
  return new Response(new Uint8Array(input.part).buffer, {
    status: 200,
    headers: {
      "content-type": "application/vnd.wrentech.wren-gift-part",
      "content-disposition": "attachment; filename=\"full-murder-fixture.wren-gift\"",
      "x-wren-gift-part-index": String(input.index),
      "x-wren-gift-part-count": String(input.partCount),
      "x-wren-gift-total-bytes": String(input.all.byteLength),
      "x-wren-gift-part-sha256": `sha256:${sha(input.part)}`,
      "x-wren-gift-sha256": `sha256:${sha(input.all)}`,
      "x-wren-gift-root": `sha256:${"1".repeat(64)}`,
      "x-wren-gift-generation": "1",
      "x-mirror-dossier-sha256": `sha256:${"2".repeat(64)}`,
      "x-parent-wren-gift-sha256": `sha256:${"3".repeat(64)}`,
      "x-parent-wren-gift-root": `sha256:${"4".repeat(64)}`,
      "x-murder-capsule-sha256": `sha256:${"5".repeat(64)}`,
    },
  });
}

describe("final Murder gift compiler", () => {
  it("reassembles every hash-bound descendant part and returns its lineage receipt", async () => {
    const all = new TextEncoder().encode("generation-one-descendant-gift");
    const parts = [all.slice(0, 9), all.slice(9, 19), all.slice(19)];
    const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const index = Number((init?.headers as Record<string, string>)["x-wren-gift-part"]);
      return response({ index, part: parts[index], all, partCount: parts.length });
    });
    const request = {
      mirror_preseal: { run_id: `sha256:${"6".repeat(64)}` },
      murder: { transcript: [] },
    };

    const result = await new FinalGiftCompiler({
      origin: "https://forge.example",
      fetcher: fetcher as typeof fetch,
    }).compile(request);

    expect(result.bytes).toEqual(all);
    expect(result).toMatchObject({
      filename: "full-murder-fixture.wren-gift",
      archiveSha256: sha(all),
      giftRootSha256: "1".repeat(64),
      mirrorDossierSha256: "2".repeat(64),
      parentArchiveSha256: "3".repeat(64),
      parentGiftRootSha256: "4".repeat(64),
      murderCapsuleSha256: "5".repeat(64),
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls.every((call) => call[0] === "https://forge.example/api/mirror_final")).toBe(true);
    expect(fetcher.mock.calls.every((call) => call[1]?.body === JSON.stringify(request))).toBe(true);
  });

  it("rejects a changed part while preserving the final artifact boundary", async () => {
    const all = new TextEncoder().encode("generation-one-descendant-gift");
    const parts = [all.slice(0, 9), all.slice(9)];
    const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const index = Number((init?.headers as Record<string, string>)["x-wren-gift-part"]);
      const result = response({ index, part: parts[index], all, partCount: parts.length });
      if (index === 1) result.headers.set("x-wren-gift-part-sha256", `sha256:${"0".repeat(64)}`);
      return result;
    });

    await expect(new FinalGiftCompiler({
      origin: "https://forge.example",
      fetcher: fetcher as typeof fetch,
    }).compile({ mirror_preseal: {}, murder: {} })).rejects.toThrow(/part digest/i);
  });
});
