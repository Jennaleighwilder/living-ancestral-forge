import { describe, expect, it } from "vitest";

import initialCues from "../../../../media-production/contracts/initial-cues.json" with { type: "json" };
import finaleLayers from "../../../../media-production/contracts/finale-proof-layers.json" with { type: "json" };
import { pythonProducedCueMap } from "../schemas/fixtures";
import * as AssetSchemas from "./asset-schema";
import {
  ArtworkSourceManifestV1Schema,
  AssetReceiptV1Schema,
  FinaleProofLayerRegistryV1Schema,
  FinaleProofLayerV1Schema,
  MAX_MEDIA_BYTES,
  MotionContractRegistryV1Schema,
  validateAssetReceiptAgainstRegistry,
  validateMotionRegistry,
} from "./asset-schema";

const HASH = "a".repeat(64);
const OTHER_HASH = "b".repeat(64);

function validCabinetDopeSheet() {
  return {
    schema: "living_ancestral_forge_dope_sheet/v1",
    production_status: "AWAITING_SOURCE_FRAME_AUTHORING",
    contract_id: "nursery-waking-cabinet-wakes-cut-paper-v2",
    cue_id: "cabinet-wakes",
    event_type: "run.opened",
    actor: "cabinet",
    frame_count: 48,
    fps: 12,
    capture: {
      method: "authored_cut_paper",
      camera: "locked digital copy stand 01",
      exposure: "authored fixed paper palette",
      lighting: "authored warm key and cool fill layers",
    },
    safe_cuts: [
      { cut_id: "beginning", frame: 0, state_id: "CABINET_ASLEEP" },
      { cut_id: "seed-etched", frame: 23, state_id: "SEED_ETCHED" },
      { cut_id: "end", frame: 47, state_id: "CABINET_AWAKE" },
    ],
    source_frame_directory: "media/stop-motion/production/cabinet-wakes/frames",
    references: [{
      reference_id: "room-01-collage-film",
      role: "previsual-timing",
      path: "media/stop-motion/preproduction/review/room-01/contact-sheet-collage-film-authored-v2-2fps.png",
      sha256: "7c6f7566bcffeff0ba1d3bff1e5ea6bb9297162b2073e66a86f30a93ebbd6ac0",
      status: "PREVISUAL_ONLY",
      note: "Timing and pose reference only; never a production source frame.",
    }],
    identity_checklist: [
      "one cabinet",
      "one hare-moth actor",
      "three gold bead eyes in one triangle",
      "two ears",
      "four wings",
      "one pearl-tipped tail",
      "one readable 33",
    ],
    evidence_mapping: {
      evidence_view: "run-receipt",
      evidence_refs: ["event:run.opened", "field:seed"],
    },
    frame_actions: Array.from({ length: 48 }, (_, frame) => ({
      frame,
      event_phase: frame === 0 ? "beginning" : frame === 23 ? "irreversible" : frame === 47 ? "end" : "transition",
      state_id: frame < 23 ? "CABINET_ASLEEP" : frame < 47 ? "SEED_ETCHED" : "CABINET_AWAKE",
      pose: frame < 23 ? "sleeping" : frame < 47 ? "waking" : "awake",
      action: frame < 23 ? "Hold the practical cabinet and actor while the seed etches." : frame < 47 ? "Wake in discrete replacement poses." : "Hold the awake endpoint.",
      ...(frame === 0 ? { safe_cut_id: "beginning" } : frame === 23 ? { safe_cut_id: "seed-etched" } : frame === 47 ? { safe_cut_id: "end" } : {}),
    })),
  };
}

function validReceipt() {
  return {
    schema: "living_ancestral_forge_asset_receipt/v1",
    contract_id: "nursery-waking-cabinet-wakes-cut-paper-v2",
    cue_map_version: 1,
    cue_id: "cabinet-wakes",
    event_type: "run.opened",
    actor: "cabinet",
    states: {
      beginning: "CABINET_ASLEEP",
      irreversible: "SEED_ETCHED",
      end: "CABINET_AWAKE",
    },
    frame_count: 3,
    fps: 12,
    safe_cuts: [
      { cut_id: "beginning", frame: 0, state_id: "CABINET_ASLEEP" },
      { cut_id: "irreversible", frame: 1, state_id: "SEED_ETCHED" },
      { cut_id: "end", frame: 2, state_id: "CABINET_AWAKE" },
    ],
    dope_sheet: { path: "dope-sheets/cabinet-wakes.json", sha256: HASH },
    capture: {
      method: "authored_cut_paper",
      camera: "locked digital copy stand 01",
      exposure: "authored fixed paper palette",
      lighting: "authored warm key and cool fill layers",
    },
    source_frames: [
      { frame: 0, path: "source/cabinet-000.png", sha256: HASH },
      { frame: 1, path: "source/cabinet-001.png", sha256: OTHER_HASH },
      { frame: 2, path: "source/cabinet-002.png", sha256: "c".repeat(64) },
    ],
    exports: [
      {
        kind: "motion",
        path: "runtime/cabinet-wakes.webp",
        sha256: HASH,
        width: 1920,
        height: 1080,
        byte_count: 1024,
        codec: "webp-atlas",
        represented_states: ["CABINET_ASLEEP", "SEED_ETCHED", "CABINET_AWAKE"],
      },
    ],
    licenses: [
      { asset: "cabinet miniature", holder: "Wren Research", terms: "original work" },
    ],
    evidence_mapping: {
      event_ids: [`sha256:${HASH}`],
      evidence_refs: ["run:fixture"],
    },
  };
}

describe("authored motion custody contracts", () => {
  it("requires a frame-complete practical dope sheet while keeping generated references previsual-only", () => {
    const module = AssetSchemas as unknown as {
      DopeSheetV1Schema?: { safeParse: (value: unknown) => { success: boolean } };
      validateDopeSheetAgainstRegistry?: (sheet: unknown, registry: unknown) => { ok: boolean; errors: string[] };
    };
    expect(module.DopeSheetV1Schema).toBeDefined();
    expect(module.validateDopeSheetAgainstRegistry).toBeDefined();

    const sheet = validCabinetDopeSheet();
    expect(module.DopeSheetV1Schema!.safeParse(sheet).success).toBe(true);
    expect(module.validateDopeSheetAgainstRegistry!(sheet, initialCues)).toEqual({ ok: true, errors: [] });

    const incomplete = structuredClone(sheet);
    incomplete.frame_actions.splice(21, 1);
    expect(module.validateDopeSheetAgainstRegistry!(incomplete, initialCues).errors).toContain(
      "frame actions must cover every index from zero through frame_count - 1",
    );

    const shiftedIrreversible = structuredClone(sheet);
    shiftedIrreversible.frame_actions[23].event_phase = "transition";
    shiftedIrreversible.frame_actions[24].event_phase = "irreversible";
    expect(module.DopeSheetV1Schema!.safeParse(shiftedIrreversible).success).toBe(false);

    const launderedReference = structuredClone(sheet) as Record<string, unknown>;
    (launderedReference.references as Array<Record<string, unknown>>)[0].status = "PRODUCTION_SOURCE";
    expect(module.DopeSheetV1Schema!.safeParse(launderedReference).success).toBe(false);
  });

  it("registers exactly the twelve approved motion purposes against Phase A events", () => {
    expect(MotionContractRegistryV1Schema.parse(initialCues).contracts).toHaveLength(12);
    expect(validateMotionRegistry(initialCues, pythonProducedCueMap)).toEqual({ ok: true, errors: [] });
    expect(new Set(initialCues.contracts.map((contract) => contract.purpose))).toEqual(new Set([
      "nursery_waking",
      "twin_inspection",
      "public_approach",
      "case_pass",
      "scar",
      "hidden_key_burn",
      "rollback",
      "admission_prepared",
      "admission_aborted",
      "admission_committed_lineage",
      "flora_portable_gift",
      "inherited_memory",
    ]));
  });

  it("accepts a complete authored receipt whose endpoints match its contract", () => {
    const receipt = AssetReceiptV1Schema.parse(validReceipt());
    expect(validateAssetReceiptAgainstRegistry(receipt, initialCues)).toEqual({ ok: true, errors: [] });
  });

  it("rejects a receipt with a missing individual source-frame hash", () => {
    const receipt = validReceipt();
    delete (receipt.source_frames[1] as { sha256?: string }).sha256;
    expect(AssetReceiptV1Schema.safeParse(receipt).success).toBe(false);
  });

  it("rejects an export larger than the eight-megabyte per-variant limit", () => {
    const receipt = validReceipt();
    receipt.exports[0].byte_count = MAX_MEDIA_BYTES + 1;
    expect(AssetReceiptV1Schema.safeParse(receipt).success).toBe(false);
  });

  it("rejects generated, interpolated, filtered, and morph capture methods", () => {
    for (const method of ["generated_motion", "automated_interpolation", "stop_motion_filter", "generated_morph"]) {
      const receipt = validReceipt();
      receipt.capture.method = method;
      expect(AssetReceiptV1Schema.safeParse(receipt).success, method).toBe(false);
    }
  });

  it("rejects an unregistered cue and a motion export that omits its registered end state", () => {
    const unknown = AssetReceiptV1Schema.parse({ ...validReceipt(), cue_id: "invented-cue" });
    expect(validateAssetReceiptAgainstRegistry(unknown, initialCues).errors).toContain(
      "cue invented-cue is not registered",
    );

    const mismatch = AssetReceiptV1Schema.parse({
      ...validReceipt(),
      exports: [{ ...validReceipt().exports[0], represented_states: ["CABINET_ASLEEP", "SEED_ETCHED"] }],
    });
    expect(validateAssetReceiptAgainstRegistry(mismatch, initialCues).errors).toContain(
      "motion export runtime/cabinet-wakes.webp does not represent CABINET_ASLEEP → SEED_ETCHED → CABINET_AWAKE",
    );
  });

  it("allows each reduced still to represent only its actual registered state", () => {
    const receipt = validReceipt();
    receipt.exports.push({
      kind: "reduced_still",
      path: "runtime/cabinet-seed-etched.webp",
      sha256: OTHER_HASH,
      width: 640,
      height: 360,
      byte_count: 512,
      codec: "webp",
      represented_states: ["SEED_ETCHED"],
    });
    expect(AssetReceiptV1Schema.safeParse(receipt).success).toBe(true);
  });

  it("requires candidate-specific finale layers to carry both event and child identity", () => {
    const layer = {
      schema: "living_ancestral_forge_finale_proof_layer/v1",
      layer_id: "lineage-child",
      proof: "receipt_event_chain",
      flora_layer_id: "gold-root-flora",
      orchestral_layer_id: "gold-root-counterline",
      withheld_state: "LAYER_WITHHELD",
      released_state: "LAYER_RELEASED",
      candidate_specific: true,
      event_id: `sha256:${HASH}`,
      child_id: "child-fixture",
    };
    expect(FinaleProofLayerV1Schema.safeParse(layer).success).toBe(true);
    const missingChild = { ...layer } as Record<string, unknown>;
    delete missingChild.child_id;
    expect(FinaleProofLayerV1Schema.safeParse(missingChild).success).toBe(false);
  });

  it("registers one identifiable finale layer for every final proof obligation", () => {
    const registry = FinaleProofLayerRegistryV1Schema.parse(finaleLayers);
    expect(registry.layers.map((layer) => layer.proof)).toEqual([
      "manifest",
      "receipt_event_chain",
      "source_closure",
      "cue_closure",
      "replay",
    ]);
  });

  it("requires approved artwork sources, hashes, and transformation notes before capture", () => {
    const manifest = {
      schema: "living_ancestral_forge_artwork_source_manifest/v1",
      manifest_id: "flora-fixture",
      approval: { status: "APPROVED", approved_by: "fixture approver" },
      sources: [{
        source_id: "flora-01",
        path: "artwork/flora-01.tif",
        sha256: HASH,
        transformation_notes: "Printed, hand-cut, and photographed without generated in-betweens.",
      }],
    };
    expect(ArtworkSourceManifestV1Schema.safeParse(manifest).success).toBe(true);
    expect(ArtworkSourceManifestV1Schema.safeParse({
      ...manifest,
      approval: { status: "PENDING", approved_by: "" },
    }).success).toBe(false);
  });
});
