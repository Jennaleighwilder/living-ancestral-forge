import { afterEach, describe, expect, it, vi } from "vitest";

import { HelixError } from "../helix/contracts";
import { murderErrorResponse } from "./http";

describe("murderErrorResponse", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("logs the safe Helix failure code without returning custody internals", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = murderErrorResponse(
      new HelixError("COLD_CUSTODY_FAILED", "provider detail that must stay server-side"),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "Murder authority unavailable" });
    expect(errorLog).toHaveBeenCalledWith("Murder API request failed", {
      name: "HelixError",
      code: "COLD_CUSTODY_FAILED",
      reason: "provider detail that must stay server-side",
    });
  });
});
