// @vitest-environment node

import { describe, expect, it } from "vitest";

import { useIsolatedMurderE2eRuntime } from "./api-runtime";

describe("Murder API runtime selection", () => {
  it("allows the isolated browser authority only in an explicit development E2E run", () => {
    expect(useIsolatedMurderE2eRuntime({ NODE_ENV: "development", MURDER_E2E_MODE: "1" })).toBe(true);
    expect(useIsolatedMurderE2eRuntime({ NODE_ENV: "production", MURDER_E2E_MODE: "1" })).toBe(false);
    expect(useIsolatedMurderE2eRuntime({ NODE_ENV: "development" })).toBe(false);
  });
});
