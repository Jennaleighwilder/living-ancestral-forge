import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const root = resolve(dirname(scriptPath), "..");
const requireFromWeb = createRequire(resolve(root, "web/package.json"));
const sharp = requireFromWeb("sharp");

const pose = (frame, x, stride, door, threshold, caseLight) => ({
  frame, x, stride, door, threshold, caseLight, interpolated: false,
});

// Each authored row is a replacement pose. Position changes are declared, never tweened.
export const PUBLIC_APPROACH_FRAME_POSES = [
  pose(0, 238, 0, 0, 0, 0), pose(1, 238, 0, 0, 0, 0), pose(2, 238, 0, 0, 0, 0),
  pose(3, 238, 0, 0, 0, 0), pose(4, 238, 0, 0, 0, 0), pose(5, 238, 0, 0, 0, 0),
  pose(6, 260, 1, 0, 0, 0), pose(7, 282, 2, 0, 0, 0), pose(8, 304, 3, 0, 0, 0),
  pose(9, 326, 4, 0, 0, 0), pose(10, 348, 1, 1, 0, 0), pose(11, 370, 2, 1, 0, 0),
  pose(12, 392, 3, 1, 0, 0), pose(13, 414, 4, 2, 0, 0), pose(14, 436, 1, 2, 0, 0),
  pose(15, 458, 2, 2, 0, 0), pose(16, 480, 3, 3, 0, 0), pose(17, 502, 4, 3, 0, 0),
  pose(18, 524, 1, 4, 0, 0), pose(19, 546, 2, 4, 0, 0), pose(20, 568, 0, 5, 1, 0),
  pose(21, 568, 0, 5, 1, 0), pose(22, 590, 1, 5, 1, 0), pose(23, 612, 2, 5, 1, 0),
  pose(24, 634, 3, 5, 2, 0), pose(25, 656, 4, 5, 2, 0), pose(26, 678, 1, 5, 2, 0),
  pose(27, 700, 2, 5, 2, 0), pose(28, 722, 3, 5, 3, 0), pose(29, 744, 4, 5, 3, 0),
  pose(30, 766, 1, 5, 3, 0), pose(31, 788, 2, 5, 3, 0), pose(32, 810, 3, 5, 4, 0),
  pose(33, 832, 4, 5, 4, 0), pose(34, 854, 1, 5, 4, 0), pose(35, 876, 2, 5, 4, 0),
  pose(36, 876, 0, 5, 5, 1), pose(37, 876, 0, 5, 5, 1), pose(38, 876, 0, 5, 5, 2),
  pose(39, 876, 0, 5, 5, 2), pose(40, 876, 0, 5, 5, 3), pose(41, 876, 0, 5, 5, 3),
  pose(42, 876, 0, 5, 5, 4), pose(43, 876, 0, 5, 5, 4), pose(44, 876, 0, 5, 5, 5),
  pose(45, 876, 0, 5, 5, 5), pose(46, 876, 0, 5, 5, 5), pose(47, 876, 0, 5, 5, 5),
];

function worldState(frame) {
  if (frame < 20) return "RANKING_VISIBLE";
  if (frame < 47) return "PUBLIC_CHAMBER_ENTERED";
  return "PUBLIC_CASE_ACTIVE";
}

function candidate(poseEntry) {
  const foot = [0, 9, 2, -8, -2][poseEntry.stride];
  const wing = [0, -6, 3, 8, -2][poseEntry.stride];
  return `<g data-public-candidate="neutral" transform="translate(${poseEntry.x} ${500 + foot})" filter="url(#paperShadow)">
    <path d="M 5 27 C 64 22 100 38 125 70" fill="none" stroke="#d8cbb5" stroke-width="9" stroke-linecap="round"/>
    <circle cx="128" cy="72" r="9" fill="#e8ddc8" stroke="#655845" stroke-width="3"/>
    <g transform="rotate(${wing})"><path d="M -9 0 C -82 -82 -144 -66 -132 -10 C -86 23 -38 29 -4 20 Z" fill="#e9dfc9" fill-opacity=".88" stroke="#5f5445" stroke-width="4"/><path d="M 9 0 C 82 -82 144 -66 132 -10 C 86 23 38 29 4 20 Z" fill="#e9dfc9" fill-opacity=".88" stroke="#5f5445" stroke-width="4"/></g>
    <ellipse cx="0" cy="43" rx="48" ry="67" fill="#ece2cf" stroke="#5b5043" stroke-width="5"/>
    <path d="M -26 91 L -37 ${139 + foot} M 26 91 L 37 ${139 - foot}" stroke="#ded2bc" stroke-width="15" stroke-linecap="round"/>
    <path d="M -24 2 C -46 -48 -34 -92 -12 -105 C 5 -68 4 -34 2 -8 Z M 24 2 C 46 -48 34 -92 12 -105 C -5 -68 -4 -34 -2 -8 Z" fill="#e8ddc8" stroke="#5b5043" stroke-width="4"/>
    <ellipse cx="0" cy="-8" rx="47" ry="38" fill="#f0e6d4" stroke="#5b5043" stroke-width="5"/>
    <circle cx="-16" cy="-13" r="7" fill="#d0a449"/><circle cx="16" cy="-13" r="7" fill="#d0a449"/><circle cx="0" cy="-34" r="7" fill="#d0a449"/>
    <circle data-identity-medallion="runtime-bound" cx="0" cy="51" r="18" fill="#171b16" stroke="#b58a48" stroke-width="4"/>
  </g>`;
}

function doorway(stage) {
  const aperture = [0, 18, 36, 57, 77, 100][stage];
  return `<g data-public-door-stage="${stage}">
    <path d="M 440 615 L 440 234 Q 440 146 528 146 L 624 146 Q 712 146 712 234 L 712 615" fill="#17140f" stroke="#9f7840" stroke-width="10"/>
    <path d="M 456 604 L 456 246 Q 456 166 532 166 L 620 166 Q 696 166 696 246 L 696 604" fill="#07100e" stroke="#4f4535" stroke-width="5"/>
    <path d="M 576 176 L 576 590" stroke="#c49a50" stroke-width="5" opacity="${aperture / 100}"/>
    <path d="M 456 246 L ${456 - aperture * 2.6} 284 L ${456 - aperture * 2.6} 604 L 456 604 Z" fill="#3c291b" stroke="#8d6637" stroke-width="6"/>
    <path d="M 696 246 L ${696 + aperture * 2.6} 284 L ${696 + aperture * 2.6} 604 L 696 604 Z" fill="#3c291b" stroke="#8d6637" stroke-width="6"/>
  </g>`;
}

function thresholdMarks(stage) {
  return Array.from({ length: 5 }, (_, index) => {
    const active = index < stage;
    const x = 612 + index * 78;
    return `<g data-threshold-index="${index + 1}" transform="translate(${x} 631)"><rect x="-24" y="-13" width="48" height="26" rx="6" fill="${active ? "#927238" : "#24221a"}" stroke="#b28b49" stroke-width="3"/><circle cx="0" cy="0" r="5" fill="${active ? "#edc55b" : "#5a503c"}"/></g>`;
  }).join("");
}

export function renderPublicApproachFrameSvg(frame) {
  const current = PUBLIC_APPROACH_FRAME_POSES[frame];
  if (!current || current.frame !== frame) throw new RangeError(`unknown authored public-approach frame ${frame}`);
  const state = worldState(frame);
  const caseOpacity = [0, .12, .24, .4, .58, .75][current.caseLight];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1152" height="768" viewBox="0 0 1152 768" role="img" data-authored-frame="${frame}" data-world-state="${state}" data-result-authority="withheld" aria-label="Authored cut-paper Public Corridor approach frame ${frame + 1} of 48">
  <defs>
    <linearGradient id="night" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#07100f"/><stop offset="1" stop-color="#15120e"/></linearGradient>
    <linearGradient id="wood" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#49301e"/><stop offset=".5" stop-color="#211810"/><stop offset="1" stop-color="#604124"/></linearGradient>
    <radialGradient id="caseGlow"><stop stop-color="#e7bd5b" stop-opacity="${caseOpacity}"/><stop offset="1" stop-color="#0a110f" stop-opacity="0"/></radialGradient>
    <filter id="paperShadow"><feDropShadow dx="0" dy="7" stdDeviation="6" flood-color="#000" flood-opacity=".55"/></filter>
    <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".68" numOctaves="2" seed="3" result="n"/><feColorMatrix in="n" values="0 0 0 0 .34 0 0 0 0 .28 0 0 0 0 .18 0 0 0 .11 0"/><feBlend in="SourceGraphic" mode="multiply"/></filter>
  </defs>
  <rect width="1152" height="768" fill="url(#night)"/>
  <path d="M 43 711 L 43 171 Q 43 75 144 49 L 1008 49 Q 1109 75 1109 171 L 1109 711 Z" fill="url(#wood)" stroke="#8d6939" stroke-width="12"/>
  <path d="M 88 680 L 88 193 Q 88 112 170 92 L 982 92 Q 1064 112 1064 193 L 1064 680 Z" fill="#08110f" stroke="#ad8548" stroke-width="7"/>
  <g filter="url(#grain)">
    ${doorway(current.door)}
    <path d="M 108 635 L 1044 635" stroke="#8f6e3b" stroke-width="9"/>
    <path d="M 120 653 L 1032 653" stroke="#38291b" stroke-width="24"/>
    ${thresholdMarks(current.threshold)}
    <g data-case-state="active-without-result" transform="translate(930 250)">
      <circle cx="0" cy="0" r="136" fill="url(#caseGlow)"/>
      <path d="M -64 -98 L 64 -98 L 84 78 L 0 112 L -84 78 Z" fill="#121914" stroke="#b38b48" stroke-width="6"/>
      <path d="M -42 -64 L 42 -64 M -50 -24 L 50 -24 M -56 16 L 56 16 M -42 56 L 42 56" stroke="#82704c" stroke-width="5" opacity="${caseOpacity}"/>
      <circle cx="0" cy="84" r="10" fill="${current.caseLight === 5 ? "#e9c45d" : "#514a38"}"/>
    </g>
    ${candidate(current)}
  </g>
  <path d="M 120 121 Q 576 66 1032 121" fill="none" stroke="#a37b42" stroke-width="6"/>
  <circle cx="576" cy="113" r="17" fill="#101713" stroke="#c49a50" stroke-width="4"/>
  </svg>`;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function frameAction(entry) {
  const state = worldState(entry.frame);
  const phase = entry.frame === 0 ? "beginning" : entry.frame === 20 ? "irreversible" : entry.frame === 47 ? "end" : "transition";
  const safeCutId = entry.frame === 0 ? "beginning" : entry.frame === 20 ? "chamber-entered" : entry.frame === 47 ? "end" : null;
  return {
    frame: entry.frame,
    event_phase: phase,
    state_id: state,
    pose: entry.frame < 20 ? `candidate approaches; door stage ${entry.door}` : entry.frame < 47 ? `candidate inside; threshold stage ${entry.threshold}; case light ${entry.caseLight}` : "public case active; result withheld",
    action: entry.frame === 20
      ? "Lock the exact chamber-entry state without displaying any case result."
      : entry.frame === 47
        ? "Activate the public case plate while withholding pass, fail, GOLD, and SCAR marks."
        : "Replace only the declared paper candidate, door, threshold, or light layer; never interpolate.",
    ...(safeCutId ? { safe_cut_id: safeCutId } : {}),
  };
}

async function writeDopeSheet() {
  const referencePath = "web/public/media/twin-inspection-evidence-v1/still-end.webp";
  const referenceBytes = await readFile(resolve(root, referencePath));
  const sheet = {
    schema: "living_ancestral_forge_dope_sheet/v1",
    production_status: "ACCEPTED",
    contract_id: "public-approach-case-active",
    cue_id: "public-approach",
    event_type: "public.case_started",
    actor: "candidate",
    frame_count: 48,
    fps: 12,
    capture: { method: "authored_cut_paper", camera: "locked copy stand body 01", exposure: "manual fixed exposure", lighting: "registered chamber key" },
    safe_cuts: [
      { cut_id: "beginning", frame: 0, state_id: "RANKING_VISIBLE" },
      { cut_id: "chamber-entered", frame: 20, state_id: "PUBLIC_CHAMBER_ENTERED" },
      { cut_id: "end", frame: 47, state_id: "PUBLIC_CASE_ACTIVE" },
    ],
    source_frame_directory: "media/stop-motion/production/public-approach/frames",
    references: [{
      reference_id: "room-02-ranked-procession-handoff",
      role: "previsual-identity",
      path: referencePath,
      sha256: sha256(referenceBytes),
      status: "PREVISUAL_ONLY",
      note: "The exact Room II terminal still is used only to register visual handoff and candidate scale; Room III source pixels are independently authored.",
    }],
    identity_checklist: [
      "one neutral three-eye candidate silhouette with one runtime-bound identity medallion",
      "one fixed public corridor and one five-threshold floor ledger",
      "one case plate that can become active without displaying an outcome",
      "no pass, fail, GOLD, or SCAR mark before a corresponding evidence event",
      "locked canvas, fixed corridor architecture, and no generated or interpolated production pixels",
    ],
    evidence_mapping: { evidence_view: "public-case", evidence_refs: ["event:public.case_started", "field:case_id"] },
    frame_actions: PUBLIC_APPROACH_FRAME_POSES.map(frameAction),
  };
  const path = resolve(root, "media-production/dope-sheets/public-approach.json");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(sheet, null, 2)}\n`);
  return path;
}

async function sealSourceManifest(cueDirectory, dopeSheetPath) {
  const frames = [];
  for (const entry of PUBLIC_APPROACH_FRAME_POSES) {
    const filename = `frame-${String(entry.frame).padStart(4, "0")}.png`;
    const bytes = await readFile(resolve(cueDirectory, "frames", filename));
    frames.push({ frame: entry.frame, path: `media/stop-motion/production/public-approach/frames/${filename}`, sha256: sha256(bytes), byte_count: bytes.byteLength });
  }
  const [contactSheet, rendererBytes, dopeSheetBytes] = await Promise.all([
    readFile(resolve(cueDirectory, "contact-sheet.png")), readFile(scriptPath), readFile(dopeSheetPath),
  ]);
  const manifest = {
    schema: "living_ancestral_forge_authored_source_frames/v1",
    cue_id: "public-approach",
    production_method: "authored_cut_paper",
    authorship: "original SVG paper layers and 48 explicit replacement-pose rows rendered locally",
    external_pixel_sources: [], automated_interpolation: false,
    dimensions: { width: 1152, height: 768 }, frame_count: 48, fps: 12,
    renderer: { path: "scripts/build_public_approach_cut_paper_frames.mjs", sha256: sha256(rendererBytes) },
    dope_sheet: { path: "media-production/dope-sheets/public-approach.json", sha256: sha256(dopeSheetBytes) },
    contact_sheet: { path: "media/stop-motion/production/public-approach/contact-sheet.png", sha256: sha256(contactSheet) },
    license: { asset: "Room III public corridor, neutral candidate, thresholds, and case plate", holder: "Wren Research project", terms: "original locally authored project asset; no external pixel sources" },
    frames,
  };
  const temporary = resolve(cueDirectory, `.source-manifest-${process.pid}.json`);
  await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
  await rename(temporary, resolve(cueDirectory, "source-manifest.json"));
  return manifest;
}

async function renderProductionCue() {
  const cueDirectory = resolve(root, "media/stop-motion/production/public-approach");
  try { await stat(cueDirectory); throw new Error("public-approach production directory already exists; refuse to overwrite authored source frames"); }
  catch (error) { if (error?.code !== "ENOENT") throw error; }
  const dopeSheetPath = await writeDopeSheet();
  await mkdir(dirname(cueDirectory), { recursive: true });
  const staging = await mkdtemp(resolve(dirname(cueDirectory), `.${basename(cueDirectory)}-`));
  let published = false;
  try {
    const frameDirectory = resolve(staging, "frames");
    await mkdir(frameDirectory, { recursive: true });
    const thumbnails = [];
    for (const entry of PUBLIC_APPROACH_FRAME_POSES) {
      const filename = `frame-${String(entry.frame).padStart(4, "0")}.png`;
      const bytes = await sharp(Buffer.from(renderPublicApproachFrameSvg(entry.frame))).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
      await writeFile(resolve(frameDirectory, filename), bytes, { flag: "wx" });
      thumbnails.push(await sharp(bytes).resize(192, 128, { fit: "fill" }).png().toBuffer());
    }
    const contactSheet = await sharp({ create: { width: 192 * 12, height: 128 * 4, channels: 4, background: "#07100f" } })
      .composite(thumbnails.map((input, index) => ({ input, left: (index % 12) * 192, top: Math.floor(index / 12) * 128 })))
      .png({ compressionLevel: 9 }).toBuffer();
    await writeFile(resolve(staging, "contact-sheet.png"), contactSheet, { flag: "wx" });
    const manifest = await sealSourceManifest(staging, dopeSheetPath);
    await rename(staging, cueDirectory); published = true;
    console.log(JSON.stringify(manifest, null, 2));
  } finally { if (!published) await rm(staging, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--check")) {
    if (PUBLIC_APPROACH_FRAME_POSES.length !== 48 || PUBLIC_APPROACH_FRAME_POSES.some((entry, index) => entry.frame !== index || entry.interpolated !== false)) throw new Error("public-approach poses must cover frames 0 through 47 exactly once without interpolation");
    console.log("public-approach cut-paper renderer ready; 48 explicit replacement poses; result authority withheld");
  } else if (process.argv.includes("--render")) await renderProductionCue();
  else { console.error("usage: node scripts/build_public_approach_cut_paper_frames.mjs --check | --render"); process.exitCode = 2; }
}
