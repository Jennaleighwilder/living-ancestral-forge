import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { access, readFile, readdir, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve, sep } from "node:path";

import {
  validateCapturePacketSet,
  validatePresentationFilmReceipt,
  validateReceiptPacketBinding,
  validateSourceFrameCustody,
} from "./media_provenance.mjs";
import { validateHeroFilmRegistration } from "./runtime_media.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const requireFromWeb = createRequire(resolve(root, "web/package.json"));
const Ajv2020 = requireFromWeb("ajv/dist/2020").default;

async function json(path) {
  return JSON.parse(await readFile(resolve(root, path), "utf8"));
}

function formatAjvErrors(errors) {
  return (errors ?? []).map((error) => `${error.instancePath || "/"} ${error.message}`).join("; ");
}

function assertion(condition, message) {
  if (!condition) throw new Error(message);
}

function unique(values) {
  return new Set(values).size === values.length;
}

function within(base, path) {
  const absoluteBase = resolve(root, base);
  const absolute = resolve(absoluteBase, path);
  if (absolute !== absoluteBase && !absolute.startsWith(`${absoluteBase}${sep}`)) {
    throw new Error(`path escapes ${base || "repository"}: ${path}`);
  }
  return absolute;
}

async function verifyHashedFile(path, expectedSha256, base = "") {
  const bytes = await readFile(within(base, path));
  const actual = createHash("sha256").update(bytes).digest("hex");
  assertion(actual === expectedSha256, `${path} hash does not match its receipt`);
  return bytes;
}

async function optionalJson(path) {
  try {
    return await json(path);
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

const [motionSchema, receiptSchema, dopeSheetSchema, artworkSchema, scoreSchema, registry, finale, score, phaseACueSchema] = await Promise.all([
  json("media-production/contracts/motion-contract.schema.json"),
  json("media-production/contracts/asset-receipt.schema.json"),
  json("media-production/contracts/dope-sheet.schema.json"),
  json("media-production/contracts/artwork-source-manifest.schema.json"),
  json("media-production/audio/score-contract.json"),
  json("media-production/contracts/initial-cues.json"),
  json("media-production/contracts/finale-proof-layers.json"),
  json("media-production/audio/seven-room-score.json"),
  json("schemas/cue-map-v1.schema.json"),
]);

const ajv = new Ajv2020({ allErrors: true, strict: true });
const validateMotionShape = ajv.compile(motionSchema);
const validateReceiptShape = ajv.compile(receiptSchema);
const validateDopeSheetShape = ajv.compile(dopeSheetSchema);
const validateArtworkShape = ajv.compile(artworkSchema);
const validateScoreShape = ajv.compile(scoreSchema);

assertion(validateMotionShape(registry), `motion registry schema failed: ${formatAjvErrors(validateMotionShape.errors)}`);
assertion(validateScoreShape(score), `score registry schema failed: ${formatAjvErrors(validateScoreShape.errors)}`);
assertion(score.movements.length === 7, "score registry must contain seven movements");
assertion(unique(score.movements.map((movement) => movement.room_number)), "score room numbers must be unique");
assertion(unique(score.movements.map((movement) => movement.movement_id)), "score movement IDs must be unique");
for (const movement of score.movements) {
  assertion(unique(movement.accent_routes.map((route) => route.event_type)), `${movement.movement_id} repeats an event accent route`);
  for (const route of movement.accent_routes) {
    assertion(movement.allowed_event_types.includes(route.event_type), `${movement.movement_id} routes an event outside its allowlist`);
    assertion(
      (route.asset_kind === "stem" ? movement.stems : movement.one_shots).includes(route.asset_id),
      `${movement.movement_id} routes ${route.event_type} to an undeclared ${route.asset_kind}`,
    );
  }
}

const expectedPurposes = [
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
];
const phaseAEvents = new Set(phaseACueSchema.properties.entries.propertyNames.enum);

assertion(registry.cue_map_version === 1, "motion registry must target cue map v1");
assertion(
  expectedPurposes.every((purpose) => registry.contracts.some((contract) => contract.purpose === purpose)),
  "motion registry does not cover all twelve purposes",
);
for (const field of ["contract_id", "cue_id", "purpose"]) {
  assertion(unique(registry.contracts.map((contract) => contract[field])), `${field} values must be unique`);
}

for (const contract of registry.contracts) {
  assertion(phaseAEvents.has(contract.event_type), `${contract.contract_id} uses an event outside Phase A`);
  const cuts = [...contract.safe_cuts].sort((left, right) => left.frame - right.frame);
  assertion(cuts[0].frame === 0, `${contract.contract_id} must begin at frame 0`);
  assertion(cuts[0].state_id === contract.states.beginning, `${contract.contract_id} beginning state mismatch`);
  assertion(cuts.at(-1).frame === contract.frame_count - 1, `${contract.contract_id} final-frame mismatch`);
  assertion(cuts.at(-1).state_id === contract.states.end, `${contract.contract_id} end state mismatch`);
  assertion(cuts.some((cut) => cut.state_id === contract.states.irreversible), `${contract.contract_id} omits its irreversible state`);
  assertion(unique(cuts.map((cut) => cut.cut_id)), `${contract.contract_id} has duplicate safe-cut IDs`);
  assertion(cuts.every((cut) => cut.frame < contract.frame_count), `${contract.contract_id} has an out-of-range safe cut`);
  if (contract.purpose === "flora_portable_gift") {
    for (const cutId of ["germination", "full-field", "artifact-assembly", "completed-gift"]) {
      assertion(cuts.some((cut) => cut.cut_id === cutId), `flora contract omits ${cutId}`);
    }
  }
}

const expectedProofs = ["manifest", "receipt_event_chain", "source_closure", "cue_closure", "replay"];
assertion(finale.schema === "living_ancestral_forge_finale_proof_registry/v1", "finale registry schema mismatch");
assertion(finale.layers.length === 5, "finale must contain exactly five proof layers");
assertion(
  JSON.stringify(finale.layers.map((layer) => layer.proof)) === JSON.stringify(expectedProofs),
  "finale proof layers are missing or out of order",
);
for (const layer of finale.layers) {
  assertion(layer.flora_layer_id && layer.orchestral_layer_id, `${layer.layer_id} lacks an identifiable layer pair`);
  assertion(layer.withheld_state === "LAYER_WITHHELD" && layer.released_state === "LAYER_RELEASED", `${layer.layer_id} lacks proof-gated states`);
  assertion(layer.candidate_specific === false && !("event_id" in layer) && !("child_id" in layer), `${layer.layer_id} improperly carries candidate identity`);
}

function receiptErrors(receipt) {
  const errors = [];
  if (!validateReceiptShape(receipt)) errors.push(formatAjvErrors(validateReceiptShape.errors));
  const contract = registry.contracts.find((entry) => entry.cue_id === receipt.cue_id);
  if (!contract) {
    errors.push(`cue ${receipt.cue_id} is not registered`);
    return errors;
  }
  if (receipt.contract_id !== contract.contract_id) errors.push("contract identity mismatch");
  if (receipt.event_type !== contract.event_type) errors.push("event identity mismatch");
  if (receipt.actor !== contract.actor) errors.push("actor identity mismatch");
  if (JSON.stringify(receipt.states) !== JSON.stringify(contract.states)) errors.push("state transition mismatch");
  if (receipt.frame_count !== contract.frame_count) errors.push("frame count mismatch");
  if (receipt.fps !== contract.fps) errors.push("frame rate mismatch");
  if (JSON.stringify(receipt.safe_cuts) !== JSON.stringify(contract.safe_cuts)) errors.push("safe-cut mismatch");
  if (JSON.stringify(receipt.capture) !== JSON.stringify(contract.capture)) errors.push("capture declaration mismatch");
  if (receipt.dope_sheet?.path !== contract.dope_sheet_path) errors.push("dope-sheet path mismatch");
  const sourceFrames = receipt.source_frames ?? [];
  if (sourceFrames.length !== contract.frame_count) errors.push("one hashed source image is required for every declared frame");
  if (!unique(sourceFrames.map((frame) => frame.frame))) errors.push("source frame numbers must be unique");
  if (!unique(sourceFrames.map((frame) => frame.path))) errors.push("source frame paths must be unique");
  const orderedFrames = [...sourceFrames].sort((left, right) => left.frame - right.frame);
  if (orderedFrames.some((frame, index) => frame.frame !== index)) errors.push("source frames must cover every index from zero through frame_count - 1");
  if (!unique((receipt.exports ?? []).map((asset) => asset.path))) errors.push("export paths must be unique");
  for (const asset of receipt.exports ?? []) {
    if (asset.width * asset.height > 24_000_000) errors.push(`export ${asset.path} exceeds the decoded-pixel cap`);
    const expectedMotionStates = [contract.states.beginning, contract.states.irreversible, contract.states.end];
    if (asset.kind === "motion" && JSON.stringify(asset.represented_states) !== JSON.stringify(expectedMotionStates)) {
      errors.push(`motion export ${asset.path} state coverage mismatch`);
    } else if ((asset.kind === "poster" || asset.kind === "reduced_still")
      && asset.represented_states.some((state) => !contract.safe_cuts.some((cut) => cut.state_id === state))) {
      errors.push(`still export ${asset.path} state is not a registered safe cut`);
    } else if (asset.kind === "proof_layer" && !asset.represented_states.includes("LAYER_RELEASED")) {
      errors.push(`proof-layer export ${asset.path} does not represent LAYER_RELEASED`);
    }
  }
  return errors.filter(Boolean);
}

function dopeSheetErrors(sheet) {
  const errors = [];
  if (!validateDopeSheetShape(sheet)) errors.push(formatAjvErrors(validateDopeSheetShape.errors));
  const contract = registry.contracts.find((entry) => entry.cue_id === sheet.cue_id);
  if (!contract) {
    errors.push(`cue ${sheet.cue_id} is not registered`);
    return errors.filter(Boolean);
  }
  if (sheet.contract_id !== contract.contract_id) errors.push("contract identity mismatch");
  if (sheet.event_type !== contract.event_type) errors.push("event identity mismatch");
  if (sheet.actor !== contract.actor) errors.push("actor identity mismatch");
  if (sheet.frame_count !== contract.frame_count) errors.push("frame count mismatch");
  if (sheet.fps !== contract.fps) errors.push("frame rate mismatch");
  if (JSON.stringify(sheet.capture) !== JSON.stringify(contract.capture)) errors.push("capture declaration mismatch");
  if (JSON.stringify(sheet.safe_cuts) !== JSON.stringify(contract.safe_cuts)) errors.push("safe-cut mismatch");
  if (JSON.stringify(sheet.evidence_mapping) !== JSON.stringify(contract.evidence_mapping)) errors.push("evidence mapping mismatch");
  const actions = [...(sheet.frame_actions ?? [])].sort((left, right) => left.frame - right.frame);
  if (actions.length !== contract.frame_count || actions.some((action, index) => action.frame !== index)) {
    errors.push("frame actions must cover every index from zero through frame_count - 1");
  }
  for (const cut of contract.safe_cuts) {
    const action = actions.find((candidate) => candidate.frame === cut.frame);
    if (!action || action.safe_cut_id !== cut.cut_id || action.state_id !== cut.state_id) {
      errors.push(`safe cut ${cut.cut_id} is not bound to its exact frame action`);
    }
    const expectedPhase = cut.state_id === contract.states.beginning
      ? "beginning"
      : cut.state_id === contract.states.irreversible
        ? "irreversible"
        : cut.state_id === contract.states.end
          ? "end"
          : "transition";
    if (!action || action.event_phase !== expectedPhase) {
      errors.push(`safe cut ${cut.cut_id} does not carry its registered ${expectedPhase} event phase`);
    }
  }
  if (actions.filter((action) => action.event_phase === "irreversible").length !== 1) {
    errors.push("dope sheet must name exactly one irreversible frame");
  }
  if (!unique((sheet.references ?? []).map((reference) => reference.reference_id))) errors.push("previsual reference IDs must be unique");
  if (!unique((sheet.references ?? []).map((reference) => reference.path))) errors.push("previsual reference paths must be unique");
  return errors.filter(Boolean);
}

let dopeSheetNames = [];
try {
  dopeSheetNames = (await readdir(resolve(root, "media-production/dope-sheets"))).filter((name) => name.endsWith(".json")).sort();
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}
const dopeSheets = [];
const dopePackets = [];
for (const name of dopeSheetNames) {
  const path = `dope-sheets/${name}`;
  const bytes = await readFile(within("media-production", path));
  const sheet = JSON.parse(bytes.toString("utf8"));
  const errors = dopeSheetErrors(sheet);
  assertion(errors.length === 0, `${name}: ${errors.join("; ")}`);
  for (const reference of sheet.references) {
    await verifyHashedFile(reference.path, reference.sha256);
  }
  dopeSheets.push(sheet);
  dopePackets.push({
    path,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    sheet,
  });
}
const packetSetErrors = validateCapturePacketSet(dopePackets);
assertion(packetSetErrors.length === 0, `capture-packet set rejected: ${packetSetErrors.join("; ")}`);

if (process.argv.includes("--fixtures")) {
  const contract = registry.contracts[0];
  const hash = "a".repeat(64);
  const receipt = {
    schema: "living_ancestral_forge_asset_receipt/v1",
    contract_id: contract.contract_id,
    cue_map_version: 1,
    cue_id: contract.cue_id,
    event_type: contract.event_type,
    actor: contract.actor,
    states: contract.states,
    frame_count: contract.frame_count,
    fps: contract.fps,
    safe_cuts: contract.safe_cuts,
    dope_sheet: { path: contract.dope_sheet_path, sha256: hash },
    capture: contract.capture,
    source_frames: Array.from({ length: contract.frame_count }, (_, frame) => ({
      frame,
      path: `source/cabinet-${String(frame).padStart(3, "0")}.png`,
      sha256: frame === 0 ? hash : createHash("sha256").update(`frame-${frame}`).digest("hex"),
    })),
    exports: [{
      kind: "motion", path: "runtime/cabinet-wakes.webp", sha256: hash, width: 1920, height: 1080,
      byte_count: 1024, codec: "webp-atlas",
      represented_states: [contract.states.beginning, contract.states.irreversible, contract.states.end],
    }],
    licenses: [{ asset: "cabinet miniature", holder: "Wren Research", terms: "original work" }],
    evidence_mapping: { event_ids: [`sha256:${hash}`], evidence_refs: ["run:fixture"] },
  };
  assertion(receiptErrors(receipt).length === 0, `valid receipt fixture failed: ${receiptErrors(receipt).join("; ")}`);

  const fixtures = [];
  const missingHash = structuredClone(receipt);
  delete missingHash.source_frames[1].sha256;
  fixtures.push(["missing hash", missingHash]);
  const oversized = structuredClone(receipt);
  oversized.exports[0].byte_count = 8388609;
  fixtures.push(["oversized export", oversized]);
  const generated = structuredClone(receipt);
  generated.capture.method = "generated_motion";
  fixtures.push(["forbidden method", generated]);
  const unknownCue = structuredClone(receipt);
  unknownCue.cue_id = "invented-cue";
  fixtures.push(["unregistered cue", unknownCue]);
  const endpointMismatch = structuredClone(receipt);
  endpointMismatch.exports[0].represented_states.pop();
  fixtures.push(["endpoint mismatch", endpointMismatch]);
  const incompleteFrames = structuredClone(receipt);
  incompleteFrames.source_frames.pop();
  fixtures.push(["incomplete source frame chain", incompleteFrames]);
  const decodedOversize = structuredClone(receipt);
  decodedOversize.exports[0].width = 10_000;
  decodedOversize.exports[0].height = 3_000;
  fixtures.push(["decoded-pixel oversize", decodedOversize]);

  for (const [name, fixture] of fixtures) {
    assertion(receiptErrors(fixture).length > 0, `${name} fixture was incorrectly accepted`);
  }

  const approvedArtwork = {
    schema: "living_ancestral_forge_artwork_source_manifest/v1",
    manifest_id: "flora-fixture",
    approval: { status: "APPROVED", approved_by: "fixture approver" },
    sources: [{ source_id: "flora-01", path: "artwork/flora-01.tif", sha256: hash, transformation_notes: "Printed, hand-cut, and photographed." }],
  };
  assertion(validateArtworkShape(approvedArtwork), `approved artwork fixture failed: ${formatAjvErrors(validateArtworkShape.errors)}`);
  const pendingArtwork = structuredClone(approvedArtwork);
  pendingArtwork.approval.status = "PENDING";
  assertion(!validateArtworkShape(pendingArtwork), "pending artwork was incorrectly accepted");

  const lockedSheet = structuredClone(dopeSheets[0]);
  assertion(lockedSheet && dopeSheetErrors(lockedSheet).length === 0, "valid dope-sheet fixture failed");
  lockedSheet.frame_actions.splice(21, 1);
  assertion(dopeSheetErrors(lockedSheet).length > 0, "incomplete dope-sheet fixture was incorrectly accepted");
  const launderedReference = structuredClone(dopeSheets[0]);
  launderedReference.references[0].status = "PRODUCTION_SOURCE";
  assertion(!validateDopeSheetShape(launderedReference), "laundered previsual reference was incorrectly accepted");
  const shiftedIrreversible = structuredClone(dopeSheets[0]);
  const registeredIrreversible = shiftedIrreversible.frame_actions.find((action) => action.event_phase === "irreversible");
  const replacementIrreversible = shiftedIrreversible.frame_actions.find((action) => action.event_phase === "transition");
  assertion(registeredIrreversible && replacementIrreversible, "irreversible fixture requires both registered and transition frames");
  registeredIrreversible.event_phase = "transition";
  replacementIrreversible.event_phase = "irreversible";
  assertion(dopeSheetErrors(shiftedIrreversible).length > 0, "misbound irreversible phase was incorrectly accepted");

  console.log("media contracts valid; 7 invalid receipt fixtures, 3 invalid dope-sheet fixtures, and 1 pending artwork fixture rejected");
} else if (process.argv.includes("--launch")) {
  const failures = [];
  if (dopeSheetNames.length !== 12) failures.push(`expected 12 frame-complete dope sheets, found ${dopeSheetNames.length}`);
  const artwork = await optionalJson("media-production/contracts/artwork-source-manifest.json");
  if (!artwork) failures.push("approved artwork source manifest is absent");
  else if (!validateArtworkShape(artwork)) failures.push(`artwork source manifest is not approved: ${formatAjvErrors(validateArtworkShape.errors)}`);
  else {
    for (const source of artwork.sources) {
      try {
        await verifyHashedFile(source.path, source.sha256);
      } catch (error) {
        failures.push(`artwork ${source.source_id}: ${error.message}`);
      }
    }
  }

  let receiptNames = [];
  try {
    receiptNames = (await readdir(resolve(root, "media-production/receipts"))).filter((name) => name.endsWith(".json")).sort();
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  if (receiptNames.length !== 12) failures.push(`expected 12 authored asset receipts, found ${receiptNames.length}`);
  const receipts = [];
  for (const name of receiptNames) {
    const receipt = await json(`media-production/receipts/${name}`);
    receipts.push(receipt);
    const errors = receiptErrors(receipt);
    if (errors.length) failures.push(`${name}: ${errors.join("; ")}`);
    try {
      await verifyHashedFile(receipt.dope_sheet.path, receipt.dope_sheet.sha256, "media-production");
    } catch (error) {
      failures.push(`${name}: ${error.message}`);
    }
    for (const error of validateReceiptPacketBinding(receipt, dopePackets)) {
      failures.push(`${name}: ${error}`);
    }
    const capturePacket = dopePackets.find((packet) => packet.path === receipt.dope_sheet?.path);
    if (capturePacket) {
      for (const error of await validateSourceFrameCustody({
        root,
        declaredDirectory: capturePacket.sheet.source_frame_directory,
        sourceFrames: receipt.source_frames ?? [],
      })) {
        failures.push(`${name}: ${error}`);
      }
    }
    for (const frame of receipt.source_frames ?? []) {
      try {
        await verifyHashedFile(frame.path, frame.sha256);
      } catch (error) {
        failures.push(`${name}: ${error.message}`);
      }
    }
    for (const asset of receipt.exports ?? []) {
      const assetPath = within("web/public", asset.path);
      try {
        const [info, bytes] = await Promise.all([stat(assetPath), readFile(assetPath)]);
        if (info.size !== asset.byte_count) failures.push(`${name}: ${asset.path} byte count does not match its receipt`);
        if (info.size > 8388608) failures.push(`${name}: ${asset.path} exceeds 8 MB`);
        if (createHash("sha256").update(bytes).digest("hex") !== asset.sha256) failures.push(`${name}: ${asset.path} hash does not match its receipt`);
      } catch (error) {
        if (error?.code === "ENOENT") failures.push(`${name}: ${asset.path} is absent from web/public`);
        else throw error;
      }
    }
  }
  const receiptCueIds = receipts.map((receipt) => receipt.cue_id);
  const contractCueIds = registry.contracts.map((contract) => contract.cue_id);
  if (!unique(receiptCueIds) || contractCueIds.some((cueId) => !receiptCueIds.includes(cueId))) {
    failures.push("asset receipts must cover each of the 12 registered cues exactly once");
  }

  const runtimeManifest = await optionalJson("web/public/media/runtime-manifest.json");
  if (!runtimeManifest) failures.push("runtime media manifest with posters and reduced-motion stills is absent");
  else {
    if (runtimeManifest.schema !== "living_ancestral_forge_runtime_media/v1") failures.push("runtime media manifest schema mismatch");
    if (!Array.isArray(runtimeManifest.assets) || runtimeManifest.assets.length !== 12) {
      failures.push("runtime media manifest must cover all 12 cues");
    }
    const runtimeCueIds = (runtimeManifest.assets ?? []).map((asset) => asset.cue_id);
    if (!unique(runtimeCueIds) || contractCueIds.some((cueId) => !runtimeCueIds.includes(cueId))) {
      failures.push("runtime media manifest must register each cue exactly once");
    }
    if (!Array.isArray(runtimeManifest.initial_preloads) || runtimeManifest.initial_preloads.length > 2
      || runtimeManifest.initial_preloads.some((cueId) => !contractCueIds.includes(cueId))) {
      failures.push("runtime media may preload at most two registered cues (current and next)");
    }
    for (const asset of runtimeManifest.assets ?? []) {
      const contract = registry.contracts.find((entry) => entry.cue_id === asset.cue_id);
      const receipt = receipts.find((entry) => entry.cue_id === asset.cue_id);
      if (!contract || !receipt) continue;
      if (asset.event_type !== contract.event_type) failures.push(`${asset.cue_id}: runtime event type mismatch`);
      if (typeof asset.accessible_event_text !== "string" || !asset.accessible_event_text.trim()) {
        failures.push(`${asset.cue_id}: accessible event text is required`);
      }
      if (asset.loading !== "lazy") failures.push(`${asset.cue_id}: runtime media must be lazy loaded`);
      if (!Array.isArray(asset.variants) || asset.variants.length < 1) failures.push(`${asset.cue_id}: at least one supported runtime variant is required`);
      const variants = Array.isArray(asset.variants) ? asset.variants : [];
      const atlas = variants.find((variant) => variant?.codec === "webp-atlas");
      if (!atlas) failures.push(`${asset.cue_id}: a WebP atlas runtime variant is required`);
      else if (![atlas.columns, atlas.rows, atlas.frame_width, atlas.frame_height].every((value) => Number.isInteger(value) && value > 0)
        || atlas.columns * atlas.rows < contract.frame_count) {
        failures.push(`${asset.cue_id}: WebP atlas geometry cannot contain every contracted frame`);
      } else if (atlas.columns * atlas.rows * atlas.frame_width * atlas.frame_height > 24_000_000) {
        failures.push(`${asset.cue_id}: WebP atlas exceeds the 24-million decoded-pixel cap`);
      }
      if (!asset.poster || !Array.isArray(asset.reduced_stills) || asset.reduced_stills.length < 3) {
        failures.push(`${asset.cue_id ?? "unknown cue"}: poster and three reduced-motion stills are required`);
      }
      const proofLayers = Array.isArray(asset.proof_layers) ? asset.proof_layers : [];
      if (contract.purpose === "flora_portable_gift"
        && (proofLayers.length !== expectedProofs.length
          || expectedProofs.some((proof) => !proofLayers.some((layer) => layer?.proof === proof)))) {
        failures.push(`${asset.cue_id}: five modular flora proof-layer assets are required`);
      }
      const receiptExports = new Map((receipt.exports ?? []).map((entry) => [entry.path, entry]));
      for (const variant of variants) {
        if (!variant || typeof variant.path !== "string" || !receiptExports.has(variant.path)) {
          failures.push(`${asset.cue_id}: runtime variant is not hash-bound by its receipt`);
        } else if (receiptExports.get(variant.path).kind !== "motion") {
          failures.push(`${asset.cue_id}: runtime variant is not declared as motion in its receipt`);
        } else if (receiptExports.get(variant.path).codec !== variant.codec) {
          failures.push(`${asset.cue_id}: runtime variant codec does not match its receipt`);
        }
      }
      const posterExport = receiptExports.get(asset.poster);
      if (!posterExport || posterExport.kind !== "poster") failures.push(`${asset.cue_id}: runtime poster is not bound to a poster receipt export`);
      for (const path of (asset.reduced_stills ?? []).filter(Boolean)) {
        const receiptExport = receiptExports.get(path);
        if (!receiptExport || !["poster", "reduced_still"].includes(receiptExport.kind)) {
          failures.push(`${asset.cue_id}: reduced still ${path} is not bound to a still receipt export`);
        }
      }
      for (const layer of proofLayers) {
        const receiptExport = receiptExports.get(layer?.path);
        if (!receiptExport || receiptExport.kind !== "proof_layer") {
          failures.push(`${asset.cue_id}: proof layer ${layer?.proof ?? "unknown"} is not bound to a proof-layer receipt export`);
        }
        if (typeof layer?.accessible_text !== "string" || !layer.accessible_text.trim()) {
          failures.push(`${asset.cue_id}: proof layer ${layer?.proof ?? "unknown"} needs accessible text`);
        }
      }
      if (asset.hero_film) {
        if (typeof asset.hero_film.receipt !== "string") {
          failures.push(`${asset.cue_id}: hero film needs a presentation receipt path`);
        } else {
          const presentationReceipt = await optionalJson(asset.hero_film.receipt);
          if (!presentationReceipt) failures.push(`${asset.cue_id}: hero-film presentation receipt is absent`);
          else {
            failures.push(...validateHeroFilmRegistration(asset, presentationReceipt));
            failures.push(...await validatePresentationFilmReceipt({ root, receipt: presentationReceipt }));
          }
        }
      }
    }
  }

  if (score.launch_audio_status !== "APPROVED") failures.push("seven-room score is still awaiting approved masters");
  for (const movement of score.movements) {
    if (movement.asset_status !== "APPROVED_MASTER" || movement.timing_watermark.includes("TEMPORARY")) {
      failures.push(`${movement.movement_id}: temporary timing audio cannot launch`);
    }
    const stemIds = (movement.stem_assets ?? []).map((asset) => asset.asset_id);
    const oneShotIds = (movement.one_shot_assets ?? []).map((asset) => asset.asset_id);
    if (!movement.master_asset || !unique(stemIds) || movement.stems.some((assetId) => !stemIds.includes(assetId))
      || !unique(oneShotIds) || movement.one_shots.some((assetId) => !oneShotIds.includes(assetId))) {
      failures.push(`${movement.movement_id}: approved master, every declared stem, and every declared one-shot need hashed assets`);
    }
    if ((movement.proof_layers ?? []).some((layer) => !stemIds.includes(layer.orchestral_layer_id))) {
      failures.push(`${movement.movement_id}: every modular orchestral proof layer needs its own hashed stem asset`);
    }
    for (const asset of [movement.master_asset, ...(movement.stem_assets ?? []), ...(movement.one_shot_assets ?? [])].filter(Boolean)) {
      if (!asset.path.startsWith("web/public/media/audio/")) {
        failures.push(`${movement.movement_id}: ${asset.asset_id} must be a browser-playable asset under web/public/media/audio`);
        continue;
      }
      try {
        await verifyHashedFile(asset.path, asset.sha256);
      } catch (error) {
        failures.push(`${movement.movement_id}: ${error.message}`);
      }
    }
  }
  try {
    await access(resolve(root, "web/public/media"));
  } catch {
    failures.push("web/public/media launch directory is absent");
  }

  if (failures.length) {
    throw new Error(`launch media rejected:\n- ${failures.join("\n- ")}`);
  }
  console.log("launch media valid");
} else {
  console.log(`media contracts valid; ${dopeSheets.length} frame-complete capture packet${dopeSheets.length === 1 ? "" : "s"} locked`);
}
