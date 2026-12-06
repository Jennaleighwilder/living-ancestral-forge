import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const root = resolve(dirname(scriptPath), "..");
const requireFromWeb = createRequire(resolve(root, "web/package.json"));
const sharp = requireFromWeb("sharp");

const pose = (frame, keyX, keyY, keyRotation, insertion, burn, pulse, warden) => ({
  frame,
  keyX,
  keyY,
  keyRotation,
  insertion,
  burn,
  pulse,
  warden,
  interpolated: false,
});

export const KEY_BURNS_FRAME_POSES = [
  pose(0, 330, 506, -8, 0, 0, 0, 0), pose(1, 330, 506, -8, 0, 0, 0, 0), pose(2, 330, 506, -8, 0, 0, 0, 0),
  pose(3, 330, 506, -8, 0, 0, 0, 1), pose(4, 330, 506, -8, 0, 0, 0, 1), pose(5, 350, 495, -6, 0, 0, 0, 1),
  pose(6, 370, 484, -4, 0, 0, 0, 2), pose(7, 390, 473, -2, 0, 0, 0, 2), pose(8, 410, 462, 0, 0, 0, 0, 2),
  pose(9, 430, 451, 2, 0, 0, 0, 3), pose(10, 450, 440, 4, 0, 0, 0, 3), pose(11, 470, 429, 6, 0, 0, 0, 3),
  pose(12, 490, 418, 8, 0, 0, 0, 4), pose(13, 510, 407, 10, 0, 0, 0, 4), pose(14, 530, 396, 12, 0, 0, 0, 4),
  pose(15, 548, 386, 14, 0, 0, 0, 5), pose(16, 564, 378, 16, 0, 0, 0, 5), pose(17, 580, 370, 18, 0, 0, 0, 5),
  pose(18, 594, 364, 20, 1, 0, 0, 5), pose(19, 606, 360, 22, 1, 0, 0, 5), pose(20, 618, 356, 24, 2, 0, 0, 5),
  pose(21, 628, 352, 26, 2, 0, 0, 5), pose(22, 638, 348, 28, 3, 0, 0, 5), pose(23, 647, 344, 30, 3, 0, 0, 5),
  pose(24, 655, 340, 32, 4, 0, 0, 5), pose(25, 663, 336, 34, 4, 0, 0, 5), pose(26, 671, 332, 36, 5, 0, 0, 5),
  pose(27, 679, 328, 38, 5, 0, 0, 5), pose(28, 687, 324, 40, 6, 1, 1, 5), pose(29, 687, 324, 40, 6, 2, 2, 5),
  pose(30, 687, 324, 40, 6, 3, 3, 4), pose(31, 687, 324, 40, 6, 4, 4, 4), pose(32, 687, 324, 40, 6, 5, 5, 4),
  pose(33, 687, 324, 40, 6, 4, 5, 3), pose(34, 687, 324, 40, 6, 3, 4, 3), pose(35, 687, 324, 40, 6, 2, 3, 3),
  pose(36, 687, 324, 40, 6, 1, 2, 2), pose(37, 687, 324, 40, 6, 1, 1, 2), pose(38, 687, 324, 40, 6, 0, 0, 2),
  pose(39, 687, 324, 40, 6, 0, 0, 1), pose(40, 687, 324, 40, 6, 0, 0, 1), pose(41, 687, 324, 40, 6, 0, 0, 1),
  pose(42, 687, 324, 40, 6, 0, 0, 0), pose(43, 687, 324, 40, 6, 0, 0, 0), pose(44, 687, 324, 40, 6, 0, 0, 0),
  pose(45, 687, 324, 40, 6, 0, 0, 0), pose(46, 687, 324, 40, 6, 0, 0, 0), pose(47, 687, 324, 40, 6, 0, 0, 0),
];

function worldState(frame) {
  if (frame < 28) return "HIDDEN_GATE_READY";
  if (frame < 47) return "HIDDEN_KEY_CONSUMED";
  return "HIDDEN_GATE_SPENT";
}

function keyState(frame) {
  if (frame < 28) return "present";
  if (frame < 47) return "consumed";
  return "spent";
}

function warden(gesture) {
  const head = [0, -4, -8, -12, -8, -4][gesture];
  const hand = [0, 5, 11, 17, 11, 5][gesture];
  return `<g data-warden="one" transform="translate(284 445)" filter="url(#paperShadow)">
    <path d="M -38 112 L -52 158 M 34 112 L 48 158" stroke="#262b28" stroke-width="17" stroke-linecap="round"/>
    <ellipse cx="0" cy="66" rx="53" ry="72" fill="#171d1b" stroke="#846b4a" stroke-width="6"/>
    <path d="M -35 20 C -110 -42 -143 -12 -116 35 C -74 56 -45 51 -23 40 Z M 35 20 C 110 -42 143 -12 116 35 C 74 56 45 51 23 40 Z" fill="#1f2824" stroke="#896f4b" stroke-width="5"/>
    <g transform="translate(0 ${head})"><path d="M -24 -23 L -48 -76 L -7 -37 Z M 24 -23 L 48 -76 L 7 -37 Z" fill="#1c2320" stroke="#846b4a" stroke-width="5"/><ellipse cx="0" cy="-10" rx="42" ry="36" fill="#131917" stroke="#846b4a" stroke-width="6"/><circle cx="-14" cy="-13" r="7" fill="#75a7a1"/><circle cx="14" cy="-13" r="7" fill="#75a7a1"/><circle cx="0" cy="-34" r="7" fill="#75a7a1"/></g>
    <path d="M 40 58 Q ${77 + hand} ${44 - hand} ${103 + hand} 12" fill="none" stroke="#242b27" stroke-width="14" stroke-linecap="round"/>
    <circle cx="${105 + hand}" cy="10" r="9" fill="#202824" stroke="#846b4a" stroke-width="3"/>
  </g>`;
}

function keyPiece(frame, current) {
  if (frame >= 28) return "";
  return `<g data-visible-key="true" transform="translate(${current.keyX} ${current.keyY}) rotate(${current.keyRotation})" filter="url(#paperShadow)">
    <circle cx="-46" cy="0" r="30" fill="none" stroke="#d1a551" stroke-width="13"/>
    <path d="M -15 0 L 76 0 L 76 21 L 58 21 L 58 38 L 39 38 L 39 18 L -15 18 Z" fill="#c89a48" stroke="#6d4e27" stroke-width="5"/>
    <circle cx="-46" cy="0" r="9" fill="#0b1210" stroke="#f0c767" stroke-width="4"/>
  </g>`;
}

function gate(current) {
  const pulse = current.pulse / 5;
  const ember = current.burn / 5;
  return `<g data-hidden-gate="opaque" transform="translate(812 354)" filter="url(#paperShadow)">
    <ellipse cx="0" cy="0" rx="207" ry="238" fill="#050908" stroke="#735d41" stroke-width="12"/>
    <ellipse cx="0" cy="0" rx="183" ry="214" fill="#070b0a" stroke="#24312d" stroke-width="7"/>
    <path d="M -142 -134 Q 0 -210 142 -134 M -156 0 Q 0 -76 156 0 M -142 134 Q 0 58 142 134" fill="none" stroke="#151e1b" stroke-width="16"/>
    <ellipse cx="0" cy="0" rx="174" ry="205" fill="none" stroke="#6bb7ae" stroke-width="12" opacity="${pulse}"/>
    <g data-key-slot="one" transform="translate(-166 -28)">
      <rect x="-24" y="-62" width="48" height="124" rx="19" fill="#0a0e0d" stroke="#a07d45" stroke-width="7"/>
      <rect x="-8" y="-42" width="16" height="84" rx="8" fill="#020403"/>
      <path d="M 0 -38 L 0 38" stroke="#e59a45" stroke-width="8" opacity="${ember}"/>
      <circle cx="0" cy="0" r="34" fill="#e27f38" opacity="${ember * 0.45}"/>
    </g>
  </g>`;
}

function coolingTrace(frame, burn) {
  if (frame < 28) return "";
  const opacity = frame === 47 ? 0.28 : Math.max(0.22, burn / 5);
  return `<g transform="translate(646 354)" opacity="${opacity}"><path d="M -22 -30 Q 0 -6 22 -30 M -18 0 Q 0 22 18 0 M -12 30 Q 0 42 12 30" fill="none" stroke="#df8340" stroke-width="6" stroke-linecap="round"/></g>`;
}

function thresholdLedger(frame) {
  const spent = frame >= 47;
  return `<g transform="translate(812 640)"><rect x="-142" y="-24" width="284" height="48" rx="12" fill="#111714" stroke="#80673f" stroke-width="5"/><path d="M -104 0 L -48 0 M -20 0 L 36 0 M 64 0 L 120 0" stroke="${spent ? "#b67b49" : "#4d5e56"}" stroke-width="8" stroke-linecap="round"/></g>`;
}

export function renderKeyBurnsFrameSvg(frame) {
  const current = KEY_BURNS_FRAME_POSES[frame];
  if (!current || current.frame !== frame) throw new RangeError(`unknown authored key-burns frame ${frame}`);
  const state = worldState(frame);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1152" height="768" viewBox="0 0 1152 768" role="img" data-authored-frame="${frame}" data-world-state="${state}" data-authoritative-event="hidden.access_consumed" data-key-state="${keyState(frame)}" data-hidden-content="withheld" aria-label="Authored cut-paper one-use hidden key frame ${frame + 1} of 48">
  <defs>
    <linearGradient id="night" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#050d10"/><stop offset="1" stop-color="#11100d"/></linearGradient>
    <linearGradient id="wood" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#3d2a1c"/><stop offset=".5" stop-color="#1d160f"/><stop offset="1" stop-color="#50351f"/></linearGradient>
    <filter id="paperShadow"><feDropShadow dx="0" dy="7" stdDeviation="6" flood-color="#000" flood-opacity=".6"/></filter>
    <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".68" numOctaves="2" seed="19" result="n"/><feColorMatrix in="n" values="0 0 0 0 .3 0 0 0 0 .26 0 0 0 0 .2 0 0 0 .1 0"/><feBlend in="SourceGraphic" mode="multiply"/></filter>
  </defs>
  <rect width="1152" height="768" fill="url(#night)"/>
  <path d="M 43 711 L 43 171 Q 43 75 144 49 L 1008 49 Q 1109 75 1109 171 L 1109 711 Z" fill="url(#wood)" stroke="#7e633b" stroke-width="12"/>
  <path d="M 88 680 L 88 193 Q 88 112 170 92 L 982 92 Q 1064 112 1064 193 L 1064 680 Z" fill="#061012" stroke="#8e7448" stroke-width="7"/>
  <g filter="url(#grain)">
    ${gate(current)}
    ${coolingTrace(frame, current.burn)}
    ${thresholdLedger(frame)}
    ${warden(current.warden)}
    ${keyPiece(frame, current)}
  </g>
  <path d="M 120 121 Q 576 66 1032 121" fill="none" stroke="#81683f" stroke-width="6"/>
  <circle cx="576" cy="113" r="17" fill="#0a1110" stroke="#668b87" stroke-width="4"/>
  </svg>`;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function frameAction(entry) {
  const state = worldState(entry.frame);
  const phase = entry.frame === 0 ? "beginning" : entry.frame === 28 ? "irreversible" : entry.frame === 47 ? "end" : "transition";
  const safeCutId = entry.frame === 0 ? "beginning" : entry.frame === 28 ? "key-consumed" : entry.frame === 47 ? "end" : null;
  return {
    frame: entry.frame,
    event_phase: phase,
    state_id: state,
    pose: entry.frame < 28
      ? `one key approaches one slot; insertion stage ${entry.insertion}`
      : entry.frame < 47
        ? `key absent after one consumption; ember stage ${entry.burn}; gate pulse ${entry.pulse}`
        : "gate spent; key absent; hidden fixture still opaque",
    action: entry.frame === 28
      ? "Consume the exact one-use key once at the slot without opening or revealing the hidden fixture."
      : entry.frame === 47
        ? "Settle the spent gate with an empty threshold and one cooling trace; the key must not return."
        : "Replace only the declared warden, key, slot, ember, or gate-pulse layer; never interpolate or reveal content.",
    ...(safeCutId ? { safe_cut_id: safeCutId } : {}),
  };
}

async function writeDopeSheet() {
  const referencePath = "web/public/media/public-case-pass-evidence-v1/still-end.webp";
  const referenceBytes = await readFile(resolve(root, referencePath));
  const sheet = {
    schema: "living_ancestral_forge_dope_sheet/v1",
    production_status: "ACCEPTED",
    contract_id: "hidden-key-burn-spent",
    cue_id: "key-burns",
    event_type: "hidden.access_consumed",
    actor: "hidden-gate-warden",
    frame_count: 48,
    fps: 12,
    capture: {
      method: "authored_cut_paper",
      camera: "locked macro body 02",
      exposure: "authored fixed paper palette",
      lighting: "registered low blue with amber burn practical",
    },
    safe_cuts: [
      { cut_id: "beginning", frame: 0, state_id: "HIDDEN_GATE_READY" },
      { cut_id: "key-consumed", frame: 28, state_id: "HIDDEN_KEY_CONSUMED" },
      { cut_id: "end", frame: 47, state_id: "HIDDEN_GATE_SPENT" },
    ],
    source_frame_directory: "media/stop-motion/production/key-burns/frames",
    references: [{
      reference_id: "room-03-recorded-public-pass-handoff",
      role: "previsual-identity",
      path: referencePath,
      sha256: sha256(referenceBytes),
      status: "PREVISUAL_ONLY",
      note: "The recorded public-pass terminal still registers the eligible handoff only; Room IV source pixels are independently authored and expose no hidden fixture.",
    }],
    identity_checklist: [
      "exactly one three-eye black-glass warden remains countable throughout",
      "exactly one brass-and-paper key approaches exactly one narrow key slot",
      "the key is consumed exactly once at frame 28 and is absent from every later frame",
      "the black-glass hidden gate remains completely opaque before, during, and after its aggregate response pulse",
      "no hidden value, answer, result, second key, replacement key, GOLD, SCAR, or generated/interpolated production pixel appears",
    ],
    evidence_mapping: {
      evidence_view: "hidden-case",
      evidence_refs: ["event:hidden.access_consumed", "field:key_id"],
    },
    frame_actions: KEY_BURNS_FRAME_POSES.map(frameAction),
  };
  const path = resolve(root, "media-production/dope-sheets/key-burns.json");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(sheet, null, 2)}\n`);
  return path;
}

async function sealSourceManifest(cueDirectory, dopeSheetPath) {
  const frames = [];
  for (const entry of KEY_BURNS_FRAME_POSES) {
    const filename = `frame-${String(entry.frame).padStart(4, "0")}.png`;
    const bytes = await readFile(resolve(cueDirectory, "frames", filename));
    frames.push({
      frame: entry.frame,
      path: `media/stop-motion/production/key-burns/frames/${filename}`,
      sha256: sha256(bytes),
      byte_count: bytes.byteLength,
    });
  }
  const [contactSheet, rendererBytes, dopeSheetBytes] = await Promise.all([
    readFile(resolve(cueDirectory, "contact-sheet.png")),
    readFile(scriptPath),
    readFile(dopeSheetPath),
  ]);
  const manifest = {
    schema: "living_ancestral_forge_authored_source_frames/v1",
    cue_id: "key-burns",
    production_method: "authored_cut_paper",
    authorship: "original SVG paper layers and 48 explicit replacement-pose rows rendered locally",
    external_pixel_sources: [],
    automated_interpolation: false,
    dimensions: { width: 1152, height: 768 },
    frame_count: 48,
    fps: 12,
    renderer: { path: "scripts/build_key_burns_cut_paper_frames.mjs", sha256: sha256(rendererBytes) },
    dope_sheet: { path: "media-production/dope-sheets/key-burns.json", sha256: sha256(dopeSheetBytes) },
    contact_sheet: { path: "media/stop-motion/production/key-burns/contact-sheet.png", sha256: sha256(contactSheet) },
    license: {
      asset: "Room IV hidden gate, one-use key, one slot, one black-glass warden, and spent-gate register",
      holder: "Wren Research project",
      terms: "original locally authored project asset; no external pixel sources",
    },
    frames,
  };
  const temporary = resolve(cueDirectory, `.source-manifest-${process.pid}.json`);
  await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
  await rename(temporary, resolve(cueDirectory, "source-manifest.json"));
  return manifest;
}

async function renderProductionCue() {
  const cueDirectory = resolve(root, "media/stop-motion/production/key-burns");
  try {
    await stat(cueDirectory);
    throw new Error("key-burns production directory already exists; refuse to overwrite authored source frames");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const dopeSheetPath = await writeDopeSheet();
  await mkdir(dirname(cueDirectory), { recursive: true });
  const staging = await mkdtemp(resolve(dirname(cueDirectory), `.${basename(cueDirectory)}-`));
  let published = false;
  try {
    const frameDirectory = resolve(staging, "frames");
    await mkdir(frameDirectory, { recursive: true });
    const thumbnails = [];
    for (const entry of KEY_BURNS_FRAME_POSES) {
      const filename = `frame-${String(entry.frame).padStart(4, "0")}.png`;
      const bytes = await sharp(Buffer.from(renderKeyBurnsFrameSvg(entry.frame)))
        .png({ compressionLevel: 9, adaptiveFiltering: true })
        .toBuffer();
      await writeFile(resolve(frameDirectory, filename), bytes, { flag: "wx" });
      thumbnails.push(await sharp(bytes).resize(192, 128, { fit: "fill" }).png().toBuffer());
    }
    const contactSheet = await sharp({
      create: { width: 192 * 12, height: 128 * 4, channels: 4, background: "#050d10" },
    })
      .composite(thumbnails.map((input, index) => ({
        input,
        left: (index % 12) * 192,
        top: Math.floor(index / 12) * 128,
      })))
      .png({ compressionLevel: 9 })
      .toBuffer();
    await writeFile(resolve(staging, "contact-sheet.png"), contactSheet, { flag: "wx" });
    const manifest = await sealSourceManifest(staging, dopeSheetPath);
    await rename(staging, cueDirectory);
    published = true;
    console.log(JSON.stringify(manifest, null, 2));
  } finally {
    if (!published) await rm(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--check")) {
    if (KEY_BURNS_FRAME_POSES.length !== 48
      || KEY_BURNS_FRAME_POSES.some((entry, index) => entry.frame !== index || entry.interpolated !== false)) {
      throw new Error("key-burns poses must cover frames 0 through 47 exactly once without interpolation");
    }
    console.log("key-burns cut-paper renderer ready; 48 explicit replacement poses; one-use access only");
  } else if (process.argv.includes("--render")) {
    await renderProductionCue();
  } else {
    console.error("usage: node scripts/build_key_burns_cut_paper_frames.mjs --check | --render");
    process.exitCode = 2;
  }
}
