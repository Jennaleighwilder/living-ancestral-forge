// @vitest-environment node

import { generateKeyPairSync } from "node:crypto";

import { describe, expect, it } from "vitest";

import { createEd25519Signer, verifySignedReceipt } from "../../server/murder/signing";
import { MURDER_RULES_SHA256, MurderRoomReceiptSchema } from "./contracts";
import { MURDER_CUE_IDS_BY_STATE } from "../media/cue-registry";
import { resolveMurderCue } from "./cue-resolver";
import { createSensoryRenderReceipt } from "./render-receipt";

const RUN_ID = `sha256:${"1".repeat(64)}`;
const SESSION_ID = `sha256:${"2".repeat(64)}`;
const EVENT_ID = `sha256:${"3".repeat(64)}`;
const MASTER = "f2dd744befbc95fec86d3de93b634ac7886dc43de1d2a81f46a2f69f990e8e22";
const LEAD = "d54e65be9613f210a5761de96b119642993dc24e82cf6c2d02b1cd90a43dda0a";
const FILM = "b8e8f111a03844462a065c4f172917aa8ffaa360a305ac11b9669707edb65167";

function harness(outcome: "ADMITTED" | "SCAR" | "LOCKJAW" = "ADMITTED") {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const signer = createEd25519Signer({ keyId: "murder-sensory-test-v1", privateKey });
  const receipt = MurderRoomReceiptSchema.parse(signer.sign({
    schema: "murder.receipt/v1",
    session_id: SESSION_ID,
    run_id: RUN_ID,
    prior_chain_head: "4".repeat(64),
    chain_head: "5".repeat(64),
    kernel_sha256: "6".repeat(64),
    rules_sha256: MURDER_RULES_SHA256,
    issued_at: "2026-12-05T20:00:00.000Z",
    room: 2,
    attempt: 1,
    outcome,
    strikes: outcome === "ADMITTED" ? 0 : outcome === "SCAR" ? 1 : 3,
    tumbler_labels: [6, 7, 8, 9, 10],
    input_sha256: "f".repeat(64),
    output_sha256: "7".repeat(64),
    verified_event_ids: [EVENT_ID],
    forge_replay_checksum: "8".repeat(64),
    forge_event_chain_head: "9".repeat(64),
    next_room: outcome === "ADMITTED" ? 3 : null,
    scramble_commitment_sha256: outcome === "ADMITTED" ? null : "a".repeat(64),
  }));
  return { signer, publicKey, receipt };
}

function roomTwoRequest(receipt: ReturnType<typeof harness>["receipt"]) {
  return {
    receipt,
    source_event: { event_id: EVENT_ID, event_type: "children.ranked" },
    cue_state: "ADMITTED" as const,
    cue_id: "twin-inspection",
    audio_assets: [
      { asset_id: "before-the-rhythm-master", sha256: MASTER },
      { asset_id: "room-two-lead", sha256: LEAD },
    ],
    video_assets: [{ asset_id: "twin-inspection-hero-film", sha256: FILM }],
  };
}

describe("receipt-bound Murder sensory cue resolver", () => {
  it("binds Room Two admission to the exact selected master, stem, and Grok film", async () => {
    const { signer, receipt } = harness();
    const plan = await resolveMurderCue(roomTwoRequest(receipt), signer.verificationKey);

    expect(plan.availability).toBe("READY");
    expect(plan.presentation_only).toBe(true);
    expect(plan.evidence_authority).toBe(false);
    expect(plan.unlock_authority).toBe(false);
    expect(plan.audio_assets.map((asset) => [asset.asset_id, asset.sha256])).toEqual([
      ["before-the-rhythm-master", MASTER],
      ["room-two-lead", LEAD],
    ]);
    expect(plan.video_assets).toEqual([expect.objectContaining({
      asset_id: "twin-inspection-hero-film",
      path: "web/public/media/twin-inspection/hero-twin-inspection-v1.mp4",
      sha256: FILM,
    })]);
  });

  it("rejects the wrong event ID, wrong stem, wrong film, and altered asset hash", async () => {
    const { signer, receipt } = harness();
    const base = roomTwoRequest(receipt);
    await expect(resolveMurderCue({
      ...base,
      source_event: { ...base.source_event, event_id: `sha256:${"f".repeat(64)}` },
    }, signer.verificationKey)).rejects.toThrow(/event/i);
    await expect(resolveMurderCue({
      ...base,
      audio_assets: [{ asset_id: "room-two-drums", sha256: LEAD }],
    }, signer.verificationKey)).rejects.toThrow(/hash|asset/i);
    await expect(resolveMurderCue({
      ...base,
      video_assets: [{ asset_id: "cabinet-wakes-hero-film", sha256: FILM }],
    }, signer.verificationKey)).rejects.toThrow(/film|asset|cue/i);
    await expect(resolveMurderCue({
      ...base,
      video_assets: [{ asset_id: "twin-inspection-hero-film", sha256: "0".repeat(64) }],
    }, signer.verificationKey)).rejects.toThrow(/hash/i);
  });

  it("rejects presentation input that attempts to claim room-unlock authority", async () => {
    const { signer, receipt } = harness();
    await expect(resolveMurderCue({
      ...roomTwoRequest(receipt),
      unlocks_room: 3,
    }, signer.verificationKey)).rejects.toThrow(/unrecognized|unlock/i);
  });

  it("maps every signed state and reports absent optional media without inventing it", async () => {
    expect(MURDER_CUE_IDS_BY_STATE).toEqual({
      ADMITTED: "murder-room-admitted",
      SCAR: "murder-scar",
      LOCKJAW: "murder-lockjaw",
      RECOVERY: "murder-recovery",
      SILENCE: "murder-silence",
      DISCORD: "murder-discord",
      HARMONY: "murder-harmony",
    });
    const { signer, receipt } = harness("SCAR");
    const plan = await resolveMurderCue({
      receipt,
      source_event: { event_id: EVENT_ID, event_type: "children.ranked" },
      cue_state: "SCAR",
      cue_id: "murder-scar",
      audio_assets: [],
      video_assets: [],
    }, signer.verificationKey);
    expect(plan.availability).toBe("MISSING_OPTIONAL");
    expect(plan.missing_render).toMatch(/not installed/i);
    expect(plan.audio_assets).toEqual([]);
    expect(plan.video_assets).toEqual([]);
  });

  it("emits a signed render receipt without changing or granting authority", async () => {
    const { signer, publicKey, receipt } = harness();
    const plan = await resolveMurderCue(roomTwoRequest(receipt), signer.verificationKey);
    const renderReceipt = createSensoryRenderReceipt({
      authorityReceipt: receipt,
      plan,
      signer,
      renderedAt: "2026-12-05T20:01:00.000Z",
    });

    expect(verifySignedReceipt(renderReceipt, publicKey)).toBe(true);
    expect(renderReceipt.authority_receipt_id).toBe(receipt.receipt_id);
    expect(renderReceipt.audio_asset_sha256).toEqual([MASTER, LEAD]);
    expect(renderReceipt.video_asset_sha256).toEqual([FILM]);
    expect(renderReceipt.presentation_only).toBe(true);
    expect(renderReceipt.unlock_authority).toBe(false);
    expect(renderReceipt.prior_chain_head).toBe(receipt.prior_chain_head);
    expect(renderReceipt.chain_head).toBe(receipt.chain_head);
  });
});
