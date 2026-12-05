import { describe, expect, it, vi } from "vitest";

import { ROOMS } from "../../components/room/room-contracts";
import {
  generateMirrorReflectionBatch,
  type MirrorModelGeneration,
  type MirrorReflectionRequest,
} from "./reflection-engine";

const DIGEST = (value: string) => `sha256:${value.repeat(64)}`;

function request(): MirrorReflectionRequest {
  return {
    runId: DIGEST("1"),
    eventChainHead: "2".repeat(64),
    observations: ROOMS.map((room) => ({
      room: room.number,
      questionId: room.mirrorKey,
      questionText: room.mirrorQuestion,
      answerText: `Room ${room.number} answer preserves the exact human observation and names the collaboration pattern without inventing a diagnosis.`,
      eventId: DIGEST(String(room.number)),
    })),
  };
}

function generated(): MirrorModelGeneration {
  return {
    output: {
      reflections: ROOMS.map((room) => ({
        room: room.number,
        openingQuote: `Room ${room.number} answer`,
        surfaceTruth: `The answer explicitly names the collaboration pattern in Room ${room.number}.`,
        sensoryMetaphor: "The exchange moves like a hinged door that can close without trapping either side.",
        hiddenCost: "When evidence arrives after interpretation, repair work replaces forward motion.",
        riskIfUnchanged: "The next collaboration may repeat the same rupture without the recorded repair condition.",
        symbols: ["mirror", "threshold"],
        confidenceBp: 7600,
        narrativeParagraphs: [
          [`Room ${room.number} answer preserves the exact language.`, "It names a visible pattern.", "The pattern is treated as an observation.", "It is not turned into a diagnosis."],
          ["A mirror holds the explicit statement.", "A threshold marks the choice point.", "The hidden cost remains an interpretation.", "The future risk remains conditional."],
        ],
      })),
      collaborationContract: [{
        claimId: "receipts_before_interpretation",
        classification: "USER_DECLARED",
        statement: "Show the evidence receipt before offering an interpretation.",
        evidenceRooms: [1, 5],
        confidenceBp: 10000,
      }],
    },
    receipt: {
      responseId: "gateway-response-1",
      responseModelId: "gpt-5.4-2026-03-05",
      generatedAt: "2026-12-05T02:00:00.000Z",
      inputTokens: 3200,
      outputTokens: 2100,
    },
  };
}

describe("Mirror Phase Two reflection engine", () => {
  it("pins the real model and privacy route, then returns a content-addressed seven-room batch", async () => {
    const runner = vi.fn().mockResolvedValue(generated());

    const batch = await generateMirrorReflectionBatch(request(), runner);

    expect(runner).toHaveBeenCalledWith(expect.objectContaining({
      model: "openai/gpt-5.4",
      provider: "openai",
      zeroDataRetention: true,
      disallowPromptTraining: true,
    }));
    expect(runner.mock.calls[0][0].prompt).toContain("Do not diagnose");
    expect(batch.reflections.map((reflection) => reflection.room)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(batch.authorIdentityDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(batch.batchDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(batch.model.requestedModelId).toBe("openai/gpt-5.4");
    expect(batch.model.requestedProviderId).toBe("openai");
    expect(batch.model.responseId).toBe("gateway-response-1");
    expect(batch.eventChainHead).toBe("2".repeat(64));
  });

  it("fails closed when the model reorders or duplicates a room", async () => {
    const invalid = generated();
    invalid.output.reflections[1] = { ...invalid.output.reflections[1], room: 1 };

    await expect(generateMirrorReflectionBatch(request(), async () => invalid))
      .rejects.toThrow(/room order/);
  });

  it("rejects a reworded question before any model call", async () => {
    const invalid = request();
    invalid.observations[0] = { ...invalid.observations[0], questionText: "A shorter substitute question?" };
    const runner = vi.fn();

    await expect(generateMirrorReflectionBatch(invalid, runner)).rejects.toThrow(/question wording/);
    expect(runner).not.toHaveBeenCalled();
  });
});
