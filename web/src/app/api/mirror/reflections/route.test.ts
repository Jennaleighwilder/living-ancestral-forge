import { describe, expect, it, vi } from "vitest";

import { ROOMS } from "../../../../components/room/room-contracts";
import { createMirrorReflectionPost } from "./route";

const DIGEST = (value: string) => `sha256:${value.repeat(64)}`;

function body() {
  return {
    runId: DIGEST("1"),
    eventChainHead: "2".repeat(64),
    observations: ROOMS.map((room) => ({
      room: room.number,
      questionId: room.mirrorKey,
      questionText: room.mirrorQuestion,
      answerText: `Room ${room.number} answer contains enough exact evidence for the configured Mirror reflection engine to process.`,
      eventId: DIGEST(String(room.number)),
    })),
  };
}

describe("Mirror reflection route", () => {
  it("returns only the validated reflection batch produced by the configured engine", async () => {
    const batch = { schema: "chimera_foundry.mirror_reflection_batch/v1", batchDigest: DIGEST("a") };
    const generate = vi.fn().mockResolvedValue(batch);
    const post = createMirrorReflectionPost(generate);

    const response = await post(new Request("http://local/api/mirror/reflections", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body()),
    }));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(batch);
    expect(generate).toHaveBeenCalledWith(body());
  });

  it("rejects malformed input before it can spend a model call", async () => {
    const generate = vi.fn();
    const post = createMirrorReflectionPost(generate);
    const response = await post(new Request("http://local/api/mirror/reflections", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body(), extra: true }),
    }));

    expect(response.status).toBe(400);
    expect(generate).not.toHaveBeenCalled();
  });

  it("fails closed without exposing provider internals", async () => {
    const post = createMirrorReflectionPost(async () => {
      throw new Error("secret provider credential and raw response");
    });
    const response = await post(new Request("http://local/api/mirror/reflections", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body()),
    }));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Mirror reflection engine did not produce a validated batch" });
  });
});
