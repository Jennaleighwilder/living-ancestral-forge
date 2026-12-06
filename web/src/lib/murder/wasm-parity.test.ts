// @vitest-environment node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { instantiateMurderKernel } from "./wasm-loader";

const SENTENCE = "Four silver rivers cross four old valleys before sunrise.";

describe("native/WASM Murder kernel parity", () => {
  it("runs the exact release WASM and matches the native 33-rule vector", async () => {
    const [wasm, nativeVector] = await Promise.all([
      readFile(resolve(process.cwd(), "public/murder/murder_kernel.wasm")),
      readFile(resolve(process.cwd(), "../kernel/dist/native-golden-vector.json"), "utf8"),
    ]);
    const kernel = await instantiateMurderKernel(wasm);
    const response = kernel.call<string[]>("transform_all", { sentence: SENTENCE });

    expect(response.ok).toBe(true);
    if (!response.ok) throw new Error(response.error);
    expect(response.value).toEqual(JSON.parse(nativeVector));
    expect(response.value).toHaveLength(33);
    expect(response.value?.[32]).toBe("VERIFIED::RULES=33::COMPLETE");
  });

  it("returns a typed failure instead of trapping on invalid input", async () => {
    const wasm = await readFile(resolve(process.cwd(), "public/murder/murder_kernel.wasm"));
    const kernel = await instantiateMurderKernel(wasm);
    const response = kernel.call("transform_all", { sentence: "café" });

    expect(response).toEqual({
      ok: false,
      error: "the full Murder kernel accepts printable ASCII input only",
    });
  });
});
