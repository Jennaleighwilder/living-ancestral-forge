import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

async function provenanceModule() {
  const loaded = await import("./media_provenance.mjs").catch(() => null);
  assert.ok(loaded, "media provenance validator must exist");
  return loaded;
}

test("source-frame custody rejects previsual paths and symlink escapes", async (context) => {
  const { validateSourceFrameCustody } = await provenanceModule();
  const root = await mkdtemp(join(tmpdir(), "forge-media-custody-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const production = "media/stop-motion/production/cabinet-wakes/frames";
  const productionAbsolute = join(root, production);
  await mkdir(productionAbsolute, { recursive: true });
  await mkdir(join(root, "media/stop-motion/preproduction"), { recursive: true });
  await writeFile(join(productionAbsolute, "frame-0000.png"), "practical frame");
  await writeFile(join(root, "media/stop-motion/preproduction/generated.png"), "generated frame");
  await symlink(
    join(root, "media/stop-motion/preproduction/generated.png"),
    join(productionAbsolute, "frame-0001.png"),
  );
  const linkedProduction = "media/stop-motion/production/cabinet-wakes-linked";
  await symlink(
    join(root, "media/stop-motion/preproduction"),
    join(root, linkedProduction),
  );

  assert.deepEqual(await validateSourceFrameCustody({
    root,
    declaredDirectory: production,
    sourceFrames: [{ frame: 0, path: `${production}/frame-0000.png` }],
  }), []);
  assert.match((await validateSourceFrameCustody({
    root,
    declaredDirectory: production,
    sourceFrames: [{ frame: 0, path: "media/stop-motion/preproduction/generated.png" }],
  })).join("; "), /outside declared production directory/);
  assert.match((await validateSourceFrameCustody({
    root,
    declaredDirectory: production,
    sourceFrames: [{ frame: 1, path: `${production}/frame-0001.png` }],
  })).join("; "), /must not be a symbolic link/);
  assert.match((await validateSourceFrameCustody({
    root,
    declaredDirectory: linkedProduction,
    sourceFrames: [{ frame: 0, path: `${linkedProduction}/generated.png` }],
  })).join("; "), /declared production directory must not traverse symbolic links/);
});

test("receipt custody binds the exact accepted packet bytes and rejects duplicate cue packets", async () => {
  const { validateCapturePacketSet, validateReceiptPacketBinding } = await provenanceModule();
  const exactPacket = {
    path: "dope-sheets/cabinet-wakes.json",
    sha256: "a".repeat(64),
    sheet: {
      cue_id: "cabinet-wakes",
      contract_id: "nursery-waking-cabinet-wakes",
      production_status: "AWAITING_PRACTICAL_CAPTURE",
      source_frame_directory: "media/stop-motion/production/cabinet-wakes/frames",
    },
  };
  const maskingDuplicate = {
    path: "dope-sheets/cabinet-wakes-accepted-mask.json",
    sha256: "b".repeat(64),
    sheet: { ...exactPacket.sheet, production_status: "ACCEPTED" },
  };
  const receipt = {
    cue_id: "cabinet-wakes",
    contract_id: "nursery-waking-cabinet-wakes",
    dope_sheet: { path: exactPacket.path, sha256: exactPacket.sha256 },
  };

  assert.match(validateCapturePacketSet([exactPacket, maskingDuplicate]).join("; "), /duplicate cue_id cabinet-wakes/);
  assert.match(
    validateReceiptPacketBinding(receipt, [exactPacket, maskingDuplicate]).join("; "),
    /exact receipted capture packet is not accepted/,
  );
});

test("presentation-film custody binds every byte and cannot claim evidence authority", async (context) => {
  const { validatePresentationFilmReceipt } = await provenanceModule();
  const root = await mkdtemp(join(tmpdir(), "forge-presentation-film-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const files = {
    source: "media/stop-motion/preproduction/midjourney/source.jpeg",
    raw: "media/stop-motion/preproduction/grok/raw.mp4",
    film: "web/public/media/cabinet-wakes/hero.mp4",
    poster: "web/public/media/cabinet-wakes/hero.webp",
  };
  const bytes = {
    source: Buffer.from("three-eye source plate"),
    raw: Buffer.from("raw generated film"),
    film: Buffer.from("silent presentation film"),
    poster: Buffer.from("presentation poster"),
  };
  for (const [key, path] of Object.entries(files)) {
    await mkdir(join(root, path, ".."), { recursive: true });
    await writeFile(join(root, path), bytes[key]);
  }
  const digest = (value) => createHash("sha256").update(value).digest("hex");
  const receipt = {
    schema: "living_ancestral_forge_presentation_film_receipt/v1",
    cue_id: "cabinet-wakes",
    event_type: "run.opened",
    presentation_only: true,
    evidence_authority: false,
    source_plate: { path: files.source, sha256: digest(bytes.source) },
    raw_outputs: [{ path: files.raw, sha256: digest(bytes.raw), accepted: true }],
    export: { path: files.film, sha256: digest(bytes.film), audio_streams: 0 },
    poster: { path: files.poster, sha256: digest(bytes.poster) },
  };

  assert.deepEqual(await validatePresentationFilmReceipt({ root, receipt }), []);
  assert.match((await validatePresentationFilmReceipt({
    root,
    receipt: { ...receipt, evidence_authority: true },
  })).join("; "), /must not claim evidence authority/);
  assert.match((await validatePresentationFilmReceipt({
    root,
    receipt: { ...receipt, export: { ...receipt.export, sha256: "0".repeat(64) } },
  })).join("; "), /export hash differs/);
});
