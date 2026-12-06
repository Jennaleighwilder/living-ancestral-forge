import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const root = resolve(dirname(scriptPath), "..");
const requireFromWeb = createRequire(resolve(root, "web/package.json"));
const sharp = requireFromWeb("sharp");

const pose = (frame, mechanism, witness, scar, archive) => ({
  frame,
  mechanism,
  witness,
  scar,
  archive,
  interpolated: false,
});

export const SCAR_APPLIED_FRAME_POSES = [
  pose(0, 0, 0, 0, 0), pose(1, 0, 0, 0, 0), pose(2, 0, 0, 0, 0),
  pose(3, 1, 0, 0, 0), pose(4, 1, 0, 0, 0), pose(5, 1, 1, 0, 0),
  pose(6, 2, 1, 0, 0), pose(7, 2, 1, 0, 0), pose(8, 2, 2, 0, 0),
  pose(9, 3, 2, 0, 0), pose(10, 3, 2, 0, 0), pose(11, 3, 3, 0, 0),
  pose(12, 4, 3, 0, 0), pose(13, 4, 3, 0, 0), pose(14, 4, 4, 0, 0),
  pose(15, 5, 4, 0, 0), pose(16, 5, 4, 0, 0), pose(17, 5, 5, 1, 0),
  pose(18, 5, 5, 2, 0), pose(19, 5, 5, 2, 0), pose(20, 4, 4, 3, 0),
  pose(21, 4, 4, 3, 0), pose(22, 3, 3, 4, 0), pose(23, 3, 3, 4, 0),
  pose(24, 2, 2, 5, 0), pose(25, 2, 2, 5, 0), pose(26, 1, 1, 5, 1),
  pose(27, 1, 1, 5, 1), pose(28, 0, 0, 5, 2), pose(29, 0, 0, 5, 2),
  pose(30, 0, 0, 5, 3), pose(31, 0, 0, 5, 3), pose(32, 0, 0, 5, 4),
  pose(33, 0, 0, 5, 4), pose(34, 0, 0, 5, 5), pose(35, 0, 0, 5, 6),
];

function worldState(frame) {
  if (frame < 17) return "PUBLIC_CASE_ACTIVE";
  if (frame < 35) return "SCAR_APPLIED";
  return "SCAR_ARCHIVED";
}

function scarState(frame) {
  if (frame < 17) return "absent";
  if (frame < 35) return "applied";
  return "archived";
}

function candidate() {
  return `<g data-candidate="one" data-candidate-harm="none" transform="translate(576 534)" filter="url(#paperShadow)">
    <path d="M 5 23 C 68 16 106 37 132 71" fill="none" stroke="#d8cbb5" stroke-width="9" stroke-linecap="round"/>
    <circle cx="136" cy="74" r="9" fill="#e8ddc8" stroke="#655845" stroke-width="3"/>
    <path d="M -8 5 C -82 -70 -142 -54 -128 -2 C -80 25 -35 28 -2 18 Z M 8 5 C 82 -70 142 -54 128 -2 C 80 25 35 28 2 18 Z" fill="#e9dfc9" fill-opacity=".88" stroke="#5f5445" stroke-width="4"/>
    <ellipse cx="0" cy="48" rx="50" ry="70" fill="#ece2cf" stroke="#5b5043" stroke-width="5"/>
    <path d="M -25 96 L -36 142 M 25 96 L 36 142" stroke="#ded2bc" stroke-width="15" stroke-linecap="round"/>
    <path d="M -24 4 C -46 -46 -34 -91 -12 -104 C 5 -67 4 -33 2 -6 Z M 24 4 C 46 -46 34 -91 12 -104 C -5 -67 -4 -33 -2 -6 Z" fill="#e8ddc8" stroke="#5b5043" stroke-width="4"/>
    <ellipse cx="0" cy="-5" rx="47" ry="38" fill="#f0e6d4" stroke="#5b5043" stroke-width="5"/>
    <circle cx="-16" cy="-10" r="7" fill="#d0a449"/><circle cx="16" cy="-10" r="7" fill="#d0a449"/><circle cx="0" cy="-31" r="7" fill="#d0a449"/>
    <circle cx="0" cy="55" r="18" fill="#171b16" stroke="#b58a48" stroke-width="4"/>
  </g>`;
}

function witness(side, gesture) {
  const left = side === "left";
  const x = left ? 218 : 934;
  const direction = left ? 1 : -1;
  const hand = [0, 4, 8, 13, 8, 4][gesture];
  return `<g data-witness="${side}" transform="translate(${x} 445) scale(${direction} 1)" filter="url(#paperShadow)">
    <path d="M -32 112 L -42 156 M 28 112 L 38 156" stroke="#c8b897" stroke-width="13" stroke-linecap="round"/>
    <ellipse cx="0" cy="68" rx="42" ry="58" fill="#cfc0a2" stroke="#665640" stroke-width="5"/>
    <circle cx="0" cy="4" r="34" fill="#dacbac" stroke="#665640" stroke-width="5"/>
    <path d="M -22 -17 L -42 -62 L -7 -30 Z M 22 -17 L 42 -62 L 7 -30 Z" fill="#cfc0a2" stroke="#665640" stroke-width="4"/>
    <circle cx="-12" cy="0" r="6" fill="#a77a32"/><circle cx="12" cy="0" r="6" fill="#a77a32"/>
    <path d="M 31 54 Q ${70 + hand} ${46 - hand} ${92 + hand} 20" fill="none" stroke="#c8b897" stroke-width="12" stroke-linecap="round"/>
    <circle cx="${94 + hand}" cy="18" r="8" fill="#dacbac" stroke="#665640" stroke-width="3"/>
  </g>`;
}

function casePlate(frame, scarStage) {
  const state = scarState(frame);
  const opacity = state === "absent" ? 0 : Math.min(1, 0.34 + scarStage * 0.13);
  const archive = state === "archived";
  return `<g data-case-plate="one" data-scar-surface="case-plate" data-scar-state="${state}" transform="translate(576 270)" filter="url(#paperShadow)">
    <path d="M -170 -78 L 170 -78 L 188 62 L 0 104 L -188 62 Z" fill="#131914" stroke="${archive ? "#92705e" : "#a17b43"}" stroke-width="8"/>
    <path d="M -126 -38 L -20 -38 M 20 -38 L 126 -38 M -136 8 L -30 8 M 30 8 L 136 8 M -96 51 L -24 51 M 24 51 L 96 51" stroke="#75664a" stroke-width="6"/>
    <path d="M -118 -53 L 112 68" fill="none" stroke="#7f2527" stroke-width="18" stroke-linecap="round" opacity="${opacity}"/>
    <path d="M -118 -53 L 112 68" fill="none" stroke="#cf5950" stroke-width="6" stroke-linecap="round" opacity="${opacity}"/>
    <circle cx="0" cy="84" r="11" fill="${archive ? "#aa6a58" : "#514a38"}"/>
  </g>`;
}

function scarMechanism(stage) {
  const y = [86, 112, 142, 170, 198, 224][stage];
  const rotation = [-8, -5, -2, 1, 4, 7][stage];
  return `<g data-scar-mechanism="one" transform="translate(576 ${y}) rotate(${rotation})" filter="url(#paperShadow)">
    <path d="M 0 -118 L 0 -22" stroke="#7a5a36" stroke-width="9"/>
    <circle cx="0" cy="-18" r="26" fill="#251b17" stroke="#a27743" stroke-width="6"/>
    <circle cx="0" cy="-18" r="12" fill="#7f2527" stroke="#cf5950" stroke-width="4"/>
    <path d="M 0 8 L -29 54" stroke="#a23132" stroke-width="8" stroke-linecap="round"/>
    <circle cx="-31" cy="57" r="8" fill="#cf5950"/>
  </g>`;
}

function archiveRail(stage) {
  return Array.from({ length: 6 }, (_, index) => {
    const active = index < stage;
    return `<g transform="translate(${431 + index * 58} 676)"><rect x="-20" y="-12" width="40" height="24" rx="5" fill="${active ? "#5e3530" : "#24221a"}" stroke="#967340" stroke-width="3"/><path d="M -8 -5 L 8 5" stroke="${active ? "#cf6c60" : "#5b513d"}" stroke-width="4"/></g>`;
  }).join("");
}

export function renderScarAppliedFrameSvg(frame) {
  const current = SCAR_APPLIED_FRAME_POSES[frame];
  if (!current || current.frame !== frame) throw new RangeError(`unknown authored scar-applied frame ${frame}`);
  const state = worldState(frame);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1152" height="768" viewBox="0 0 1152 768" role="img" data-authored-frame="${frame}" data-world-state="${state}" data-authoritative-event="public.case_failed" data-status-authority="failure-only" aria-label="Authored cut-paper SCAR archive frame ${frame + 1} of 36">
  <defs>
    <linearGradient id="night" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#07100f"/><stop offset="1" stop-color="#15120e"/></linearGradient>
    <linearGradient id="wood" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#49301e"/><stop offset=".5" stop-color="#211810"/><stop offset="1" stop-color="#604124"/></linearGradient>
    <filter id="paperShadow"><feDropShadow dx="0" dy="7" stdDeviation="6" flood-color="#000" flood-opacity=".55"/></filter>
    <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".68" numOctaves="2" seed="17" result="n"/><feColorMatrix in="n" values="0 0 0 0 .34 0 0 0 0 .28 0 0 0 0 .18 0 0 0 .1 0"/><feBlend in="SourceGraphic" mode="multiply"/></filter>
  </defs>
  <rect width="1152" height="768" fill="url(#night)"/>
  <path d="M 43 711 L 43 171 Q 43 75 144 49 L 1008 49 Q 1109 75 1109 171 L 1109 711 Z" fill="url(#wood)" stroke="#8d6939" stroke-width="12"/>
  <path d="M 88 680 L 88 193 Q 88 112 170 92 L 982 92 Q 1064 112 1064 193 L 1064 680 Z" fill="#08110f" stroke="#ad8548" stroke-width="7"/>
  <g filter="url(#grain)">
    ${casePlate(frame, current.scar)}
    ${scarMechanism(current.mechanism)}
    ${candidate()}
    ${witness("left", current.witness)}
    ${witness("right", current.witness)}
    <path d="M 338 639 L 814 639" stroke="#8f6e3b" stroke-width="10"/>
    ${archiveRail(current.archive)}
  </g>
  <path d="M 120 121 Q 576 66 1032 121" fill="none" stroke="#a37b42" stroke-width="6"/>
  <circle cx="576" cy="113" r="17" fill="#101713" stroke="#9c664e" stroke-width="4"/>
  </svg>`;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function frameAction(entry) {
  const state = worldState(entry.frame);
  const phase = entry.frame === 0 ? "beginning" : entry.frame === 17 ? "irreversible" : entry.frame === 35 ? "end" : "transition";
  const safeCutId = entry.frame === 0 ? "beginning" : entry.frame === 17 ? "scar-applied" : entry.frame === 35 ? "end" : null;
  return {
    frame: entry.frame,
    event_phase: phase,
    state_id: state,
    pose: entry.frame < 17
      ? `archival mechanism approaches at stage ${entry.mechanism}; case plate unmarked`
      : entry.frame < 35
        ? `single diagonal registry mark remains on case plate; archive rail stage ${entry.archive}`
        : "marked case plate archived; candidate remains unharmed and unchanged",
    action: entry.frame === 17
      ? "Apply exactly one durable red wax-and-thread registry mark to the case plate, never the candidate."
      : entry.frame === 35
        ? "Archive the marked plate without erasure, punishment, GOLD, hidden proof, or lineage."
        : "Replace only the declared plate, mechanism, witness, scar-opacity, or archive-rail layer; never interpolate.",
    ...(safeCutId ? { safe_cut_id: safeCutId } : {}),
  };
}

async function writeDopeSheet() {
  const referencePath = "web/public/media/public-case-pass-evidence-v1/still-beginning.webp";
  const referenceBytes = await readFile(resolve(root, referencePath));
  const sheet = {
    schema: "living_ancestral_forge_dope_sheet/v1",
    production_status: "ACCEPTED",
    contract_id: "scar-applied-archived",
    cue_id: "scar-applied",
    event_type: "public.case_failed",
    actor: "candidate",
    frame_count: 36,
    fps: 12,
    capture: {
      method: "authored_cut_paper",
      camera: "locked macro body 02",
      exposure: "authored fixed paper palette",
      lighting: "registered red side light",
    },
    safe_cuts: [
      { cut_id: "beginning", frame: 0, state_id: "PUBLIC_CASE_ACTIVE" },
      { cut_id: "scar-applied", frame: 17, state_id: "SCAR_APPLIED" },
      { cut_id: "end", frame: 35, state_id: "SCAR_ARCHIVED" },
    ],
    source_frame_directory: "media/stop-motion/production/scar-applied/frames",
    references: [{
      reference_id: "room-03-active-case-handoff",
      role: "previsual-identity",
      path: referencePath,
      sha256: sha256(referenceBytes),
      status: "PREVISUAL_ONLY",
      note: "The public-pass beginning still registers the active-case geometry only; the failure archive cue is independently authored.",
    }],
    identity_checklist: [
      "exactly one neutral three-eye candidate remains unchanged and physically unharmed",
      "exactly one public case plate receives exactly one diagonal wax-and-thread SCAR",
      "exactly two witnesses make one restrained mirrored archival gesture",
      "the SCAR persists through the final archived state and never migrates onto the candidate",
      "GOLD, victory, hidden proof, lineage, blood, injury, punishment, and generated or interpolated pixels remain absent",
    ],
    evidence_mapping: {
      evidence_view: "public-case",
      evidence_refs: ["event:public.case_failed", "field:expected", "field:actual"],
    },
    frame_actions: SCAR_APPLIED_FRAME_POSES.map(frameAction),
  };
  const path = resolve(root, "media-production/dope-sheets/scar-applied.json");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(sheet, null, 2)}\n`);
  return path;
}

async function sealSourceManifest(cueDirectory, dopeSheetPath) {
  const frames = [];
  for (const entry of SCAR_APPLIED_FRAME_POSES) {
    const filename = `frame-${String(entry.frame).padStart(4, "0")}.png`;
    const bytes = await readFile(resolve(cueDirectory, "frames", filename));
    frames.push({
      frame: entry.frame,
      path: `media/stop-motion/production/scar-applied/frames/${filename}`,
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
    cue_id: "scar-applied",
    production_method: "authored_cut_paper",
    authorship: "original SVG paper layers and 36 explicit replacement-pose rows rendered locally",
    external_pixel_sources: [],
    automated_interpolation: false,
    dimensions: { width: 1152, height: 768 },
    frame_count: 36,
    fps: 12,
    renderer: { path: "scripts/build_scar_applied_cut_paper_frames.mjs", sha256: sha256(rendererBytes) },
    dope_sheet: { path: "media-production/dope-sheets/scar-applied.json", sha256: sha256(dopeSheetBytes) },
    contact_sheet: { path: "media/stop-motion/production/scar-applied/contact-sheet.png", sha256: sha256(contactSheet) },
    license: {
      asset: "Room III failure archive, candidate, two witnesses, one case plate, and one SCAR mechanism",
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
  const cueDirectory = resolve(root, "media/stop-motion/production/scar-applied");
  try {
    await stat(cueDirectory);
    throw new Error("scar-applied production directory already exists; refuse to overwrite authored source frames");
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
    for (const entry of SCAR_APPLIED_FRAME_POSES) {
      const filename = `frame-${String(entry.frame).padStart(4, "0")}.png`;
      const bytes = await sharp(Buffer.from(renderScarAppliedFrameSvg(entry.frame)))
        .png({ compressionLevel: 9, adaptiveFiltering: true })
        .toBuffer();
      await writeFile(resolve(frameDirectory, filename), bytes, { flag: "wx" });
      thumbnails.push(await sharp(bytes).resize(192, 128, { fit: "fill" }).png().toBuffer());
    }
    const contactSheet = await sharp({
      create: { width: 192 * 9, height: 128 * 4, channels: 4, background: "#07100f" },
    })
      .composite(thumbnails.map((input, index) => ({
        input,
        left: (index % 9) * 192,
        top: Math.floor(index / 9) * 128,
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
    if (SCAR_APPLIED_FRAME_POSES.length !== 36
      || SCAR_APPLIED_FRAME_POSES.some((entry, index) => entry.frame !== index || entry.interpolated !== false)) {
      throw new Error("scar-applied poses must cover frames 0 through 35 exactly once without interpolation");
    }
    console.log("scar-applied cut-paper renderer ready; 36 explicit replacement poses; archival failure mark only");
  } else if (process.argv.includes("--render")) {
    await renderProductionCue();
  } else {
    console.error("usage: node scripts/build_scar_applied_cut_paper_frames.mjs --check | --render");
    process.exitCode = 2;
  }
}
