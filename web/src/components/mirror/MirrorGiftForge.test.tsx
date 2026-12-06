import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";

import { ROOMS } from "../room/room-contracts";
import { MirrorGiftForge } from "./MirrorGiftForge";

const runId = `sha256:${"a".repeat(64)}`;
const eventChainHead = "b".repeat(64);
const answers = Object.fromEntries(ROOMS.map((room) => [room.number, {
  room: room.number,
  questionId: room.mirrorKey,
  questionText: room.mirrorQuestion,
  answerText: `Room ${room.number} answer preserves the exact human observation and names the collaboration pattern without inventing a diagnosis.`,
  eventId: `sha256:${String(room.number).repeat(64)}`,
}])) as never;

const batch = {
  schema: "chimera_foundry.mirror_reflection_batch/v1",
  runId,
  eventChainHead,
  observationsDigest: `sha256:${"c".repeat(64)}`,
  protocol: "mirror_dyad_phase_two/v1",
  authorIdentityDigest: `sha256:${"d".repeat(64)}`,
  model: {
    requestedModelId: "openai/gpt-5.4",
    requestedProviderId: "openai",
    responseModelId: "gpt-5.4-2026-03-05",
    responseId: "response-1",
    generatedAt: "2026-12-05T03:00:00.000Z",
    inputTokens: 3200,
    outputTokens: 2100,
    zeroDataRetentionRequired: true,
    promptTrainingDisallowed: true,
  },
  reflections: ROOMS.map((room) => ({
    room: room.number,
    openingQuote: `Room ${room.number} answer`,
    surfaceTruth: `Surface truth for Room ${room.number}.`,
    sensoryMetaphor: `Sensory read for Room ${room.number}.`,
    hiddenCost: `Hidden cost for Room ${room.number}.`,
    riskIfUnchanged: `Conditional risk for Room ${room.number}.`,
    symbols: ["mirror"],
    confidenceBp: 7600,
    narrativeParagraphs: [
      [`Room ${room.number} answer begins here.`, "Sentence two.", "Sentence three.", "Sentence four."],
      ["Second paragraph.", "Sentence two.", "Sentence three.", "Sentence four."],
    ],
  })),
  collaborationContract: [{
    claimId: "receipts_before_interpretation",
    classification: "USER_DECLARED",
    statement: "Show the receipt before interpretation.",
    evidenceRooms: [1, 5],
    confidenceBp: 10000,
  }],
  batchDigest: `sha256:${"e".repeat(64)}`,
};

afterEach(() => vi.unstubAllGlobals());

describe("Mirror gift forge", () => {
  it("shows the complete model read before a separate AI handoff approval creates the gift", async () => {
    const fullGift = new Uint8Array([80, 75, 3, 4]);
    const firstPart = fullGift.slice(0, 2);
    const secondPart = fullGift.slice(2);
    const sha256 = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
    const partResponse = (bytes: Uint8Array, index: number) => new Response(new Uint8Array(bytes).buffer, {
      status: 200,
      headers: {
        "content-type": "application/vnd.wrentech.wren-gift-part",
        "content-disposition": 'attachment; filename="mirror-test.wren-gift"',
        "x-wren-gift-sha256": sha256(fullGift),
        "x-wren-gift-root": `sha256:${"a".repeat(64)}`,
        "x-mirror-dossier-sha256": `sha256:${"b".repeat(64)}`,
        "x-wren-gift-part-index": String(index),
        "x-wren-gift-part-count": "2",
        "x-wren-gift-total-bytes": "4",
        "x-wren-gift-part-sha256": sha256(bytes),
      },
    });
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(batch))
      .mockResolvedValueOnce(partResponse(firstPart, 0))
      .mockResolvedValueOnce(partResponse(secondPart, 1));
    let assembledBlob: Blob | undefined;
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn((blob: Blob) => {
        assembledBlob = blob;
        return "blob:mirror-gift";
      }),
      revokeObjectURL: vi.fn(),
    });
    vi.stubGlobal("crypto", { randomUUID: () => "session-token", subtle: crypto.subtle });
    const onPresealReady = vi.fn();

    render(
      <MirrorGiftForge
        runId={runId}
        eventChainHead={eventChainHead}
        request={{ seed: 33, narrative_focus: "lineage" }}
        answers={answers}
        captureAuthorized
        onPresealReady={onPresealReady}
      />,
    );

    const reflect = screen.getByRole("button", { name: "Generate seven Mirror reflections" });
    expect(reflect).toBeDisabled();
    fireEvent.click(screen.getByLabelText("Include my seven verbatim answers"));
    fireEvent.click(screen.getByLabelText("Include the seven derived Mirror reflections"));
    fireEvent.click(reflect);

    expect(await screen.findByRole("heading", { name: "Seven-room Mirror read" })).toBeVisible();
    expect(screen.getByText("Surface truth for Room 7.")).toBeVisible();
    expect(fetch).toHaveBeenNthCalledWith(1, "/api/mirror/reflections", expect.objectContaining({ method: "POST" }));

    const seal = screen.getByRole("button", { name: "Seal descendant-only .wren-gift" });
    expect(seal).toBeDisabled();
    fireEvent.click(screen.getByLabelText("Authorize this dossier for AI-to-AI handoff"));
    fireEvent.click(seal);

    const download = await screen.findByRole("link", { name: "Download .wren-gift" });
    expect(download).toHaveAttribute("href", "blob:mirror-gift");
    expect(download).toHaveAttribute("download", "mirror-test.wren-gift");
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    expect(fetch).toHaveBeenNthCalledWith(2, "/api/mirror_runtime", expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ "x-wren-gift-part": "0" }),
    }));
    expect(fetch).toHaveBeenNthCalledWith(3, "/api/mirror_runtime", expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ "x-wren-gift-part": "1" }),
    }));
    expect(fetch.mock.calls[2][1].body).toBe(fetch.mock.calls[1][1].body);
    expect(assembledBlob).toBeDefined();
    expect(assembledBlob?.type).toBe("application/vnd.wrentech.wren-gift+zip");
    const assembledBytes = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener("load", () => resolve(reader.result as ArrayBuffer));
      reader.addEventListener("error", () => reject(reader.error));
      reader.readAsArrayBuffer(assembledBlob!);
    });
    expect(new Uint8Array(assembledBytes)).toEqual(fullGift);
    const giftBody = JSON.parse(fetch.mock.calls[1][1].body as string);
    expect(giftBody.reflection_batch).toEqual(batch);
    expect(giftBody.consent).toEqual({
      displayed_before_capture: true,
      verbatim_export_authorized: true,
      derived_export_authorized: true,
      ai_handoff_authorized: true,
    });
    expect(onPresealReady).toHaveBeenCalledWith(expect.objectContaining({
      request: giftBody,
      mirrorDossierSha256: "b".repeat(64),
      giftManifestSha256: "a".repeat(64),
      archiveSha256: sha256(fullGift).slice("sha256:".length),
    }));
  });

  it("withholds the download when any numbered part fails its SHA-256 receipt", async () => {
    const fullGift = new Uint8Array([80, 75, 3, 4]);
    const sha256 = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
    const partResponse = (bytes: Uint8Array, index: number, partDigest = sha256(bytes)) => new Response(
      new Uint8Array(bytes).buffer,
      {
        status: 200,
        headers: {
          "content-type": "application/vnd.wrentech.wren-gift-part",
          "content-disposition": 'attachment; filename="mirror-test.wren-gift"',
          "x-wren-gift-sha256": sha256(fullGift),
          "x-wren-gift-root": `sha256:${"a".repeat(64)}`,
          "x-mirror-dossier-sha256": `sha256:${"b".repeat(64)}`,
          "x-wren-gift-part-index": String(index),
          "x-wren-gift-part-count": "2",
          "x-wren-gift-total-bytes": "4",
          "x-wren-gift-part-sha256": partDigest,
        },
      },
    );
    const createObjectURL = vi.fn(() => "blob:must-not-exist");
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json(batch))
      .mockResolvedValueOnce(partResponse(fullGift.slice(0, 2), 0))
      .mockResolvedValueOnce(partResponse(new Uint8Array([9, 9]), 1, sha256(fullGift.slice(2)))));
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL: vi.fn() });
    vi.stubGlobal("crypto", { randomUUID: () => "session-token", subtle: crypto.subtle });

    render(
      <MirrorGiftForge
        runId={runId}
        eventChainHead={eventChainHead}
        request={{ seed: 33, narrative_focus: "lineage" }}
        answers={answers}
        captureAuthorized
      />,
    );
    fireEvent.click(screen.getByLabelText("Include my seven verbatim answers"));
    fireEvent.click(screen.getByLabelText("Include the seven derived Mirror reflections"));
    fireEvent.click(screen.getByRole("button", { name: "Generate seven Mirror reflections" }));
    await screen.findByRole("heading", { name: "Seven-room Mirror read" });
    fireEvent.click(screen.getByLabelText("Authorize this dossier for AI-to-AI handoff"));
    fireEvent.click(screen.getByRole("button", { name: "Seal descendant-only .wren-gift" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Mirror gift part 1 failed its SHA-256 receipt");
    expect(screen.queryByRole("link", { name: "Download .wren-gift" })).not.toBeInTheDocument();
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});
