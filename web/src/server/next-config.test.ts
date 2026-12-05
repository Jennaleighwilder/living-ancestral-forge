// @vitest-environment node

import { afterEach, describe, expect, it } from "vitest";

import nextConfig from "../../next.config";

const originalOrigin = process.env.FORGE_ENGINE_ORIGIN;

afterEach(() => {
  if (originalOrigin === undefined) delete process.env.FORGE_ENGINE_ORIGIN;
  else process.env.FORGE_ENGINE_ORIGIN = originalOrigin;
});

describe("Python Forge rewrites", () => {
  it("sends both the sealed run and Mirror gift compiler to the configured engine", async () => {
    process.env.FORGE_ENGINE_ORIGIN = "https://engine.example";

    const rewrites = await (nextConfig.rewrites as () => Promise<readonly { source: string; destination: string }[]>)();

    expect(rewrites).toEqual([
      { source: "/api/forge_runtime", destination: "https://engine.example/api/forge_runtime" },
      { source: "/api/mirror_runtime", destination: "https://engine.example/api/mirror_runtime" },
    ]);
  });
});
