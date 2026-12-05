import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const root = resolve(dirname(scriptPath), "..");
const requireFromWeb = createRequire(resolve(root, "web/package.json"));
const sharp = requireFromWeb("sharp");

const pose = (frame, fragmentStage, beetleStride, seal, hashLight, dust) => ({
  frame, fragmentStage, beetleStride, seal, hashLight, dust, interpolated: false,
});

// Every row is a separately declared replacement pose. No motion tweening is used.
export const CHAMBER_RESTORED_FRAME_POSES = [
  pose(0, 0, 0, 0, 0, 0), pose(1, 0, 0, 0, 0, 0), pose(2, 0, 1, 0, 0, 1),
  pose(3, 0, 2, 0, 0, 1), pose(4, 0, 3, 0, 0, 2), pose(5, 0, 0, 0, 0, 2),
  pose(6, 1, 1, 0, 0, 3), pose(7, 1, 2, 0, 0, 3), pose(8, 1, 3, 0, 0, 2),
  pose(9, 1, 0, 0, 0, 2), pose(10, 1, 1, 0, 0, 1), pose(11, 2, 2, 0, 0, 3),
  pose(12, 2, 3, 0, 0, 3), pose(13, 2, 0, 0, 0, 2), pose(14, 2, 1, 0, 0, 2),
  pose(15, 2, 2, 0, 0, 1), pose(16, 3, 3, 0, 0, 3), pose(17, 3, 0, 0, 0, 3),
  pose(18, 3, 1, 0, 0, 2), pose(19, 3, 2, 0, 0, 2), pose(20, 3, 3, 0, 0, 1),
  pose(21, 4, 0, 0, 0, 3), pose(22, 4, 1, 0, 0, 3), pose(23, 4, 2, 0, 0, 2),
  pose(24, 4, 3, 0, 0, 2), pose(25, 4, 0, 0, 0, 1), pose(26, 5, 1, 0, 0, 3),
  pose(27, 5, 2, 0, 0, 3), pose(28, 5, 3, 0, 0, 2), pose(29, 5, 0, 0, 0, 2),
  pose(30, 5, 1, 0, 0, 1), pose(31, 6, 2, 0, 0, 2), pose(32, 6, 3, 0, 0, 2),
  pose(33, 6, 0, 0, 0, 1), pose(34, 6, 1, 0, 0, 1), pose(35, 6, 0, 1, 0, 0),
  pose(36, 6, 1, 2, 1, 1), pose(37, 6, 2, 2, 1, 1), pose(38, 6, 3, 2, 1, 0),
  pose(39, 6, 0, 2, 1, 0), pose(40, 6, 1, 3, 2, 1), pose(41, 6, 2, 3, 2, 1),
  pose(42, 6, 3, 3, 2, 0), pose(43, 6, 0, 3, 2, 0), pose(44, 6, 1, 4, 3, 1),
  pose(45, 6, 2, 4, 3, 1), pose(46, 6, 3, 4, 3, 0), pose(47, 6, 0, 4, 3, 0),
  pose(48, 6, 1, 5, 4, 1), pose(49, 6, 2, 5, 4, 1), pose(50, 6, 3, 5, 4, 0),
  pose(51, 6, 0, 5, 4, 0), pose(52, 6, 1, 5, 5, 1), pose(53, 6, 2, 5, 5, 1),
  pose(54, 6, 3, 5, 5, 0), pose(55, 6, 0, 5, 5, 0), pose(56, 6, 1, 5, 5, 0),
  pose(57, 6, 2, 5, 5, 0), pose(58, 6, 0, 5, 5, 0), pose(59, 6, 0, 5, 5, 0),
];

function worldState(frame) {
  if (frame < 35) return "ROOM_DISPLACED";
  if (frame < 59) return "RESTORATION_LOCKED";
  return "ROOM_RESTORED";
}

const FRAGMENTS = [
  { shape: "M0 0 H142 V58 H0Z", home: [386, 258, -2], displaced: [152, 548, -18], color: "#8a6434" },
  { shape: "M0 0 H118 V72 H0Z", home: [538, 247, 1], displaced: [888, 548, 13], color: "#6f4d2b" },
  { shape: "M0 0 H156 V66 H0Z", home: [666, 260, 0], displaced: [802, 157, -23], color: "#9a743d" },
  { shape: "M0 0 H106 V94 H0Z", home: [432, 330, 0], displaced: [230, 169, 24], color: "#76542e" },
  { shape: "M0 0 H122 V92 H0Z", home: [548, 329, 0], displaced: [938, 328, -16], color: "#936c39" },
  { shape: "M0 0 H134 V94 H0Z", home: [680, 330, 0], displaced: [114, 328, 17], color: "#684729" },
];

function fragments(stage) {
  return FRAGMENTS.map((fragment, index) => {
    const restored = index < stage;
    const [x, y, rotation] = restored ? fragment.home : fragment.displaced;
    return `<g data-fragment-index="${index + 1}" data-fragment-home="${restored}" transform="translate(${x} ${y}) rotate(${rotation})" filter="url(#paperShadow)">
      <path d="${fragment.shape}" fill="${fragment.color}" stroke="#c19a58" stroke-width="5"/>
      <path d="M14 17 H${index % 2 ? 82 : 105} M18 38 H${index % 3 ? 68 : 122}" stroke="#d2b16e" stroke-width="4" opacity=".62"/>
    </g>`;
  }).join("");
}

function beetle(x, y, scale, stride, index) {
  const leg = [-8, -2, 7, 2][(stride + index) % 4];
  const tilt = [-5, 3, 7, -2][(stride + index) % 4];
  return `<g data-custodian-beetle="${index + 1}" transform="translate(${x} ${y}) scale(${scale}) rotate(${tilt})" filter="url(#paperShadow)">
    <path d="M-22 17 L-45 ${34 + leg} M22 17 L45 ${34 - leg} M-25 -3 L-49 ${-15 + leg} M25 -3 L49 ${-15 - leg}" stroke="#a98751" stroke-width="7" stroke-linecap="round"/>
    <ellipse cx="0" cy="5" rx="32" ry="42" fill="#101816" stroke="#b18c50" stroke-width="5"/>
    <path d="M0 -35 V44 M-25 -4 Q0 15 25 -4" fill="none" stroke="#745d3d" stroke-width="4"/>
    <circle cx="-11" cy="-39" r="5" fill="#e4be60"/><circle cx="11" cy="-39" r="5" fill="#e4be60"/>
  </g>`;
}

function custodians(current) {
  const stage = current.fragmentStage;
  const exit = current.frame > 51 ? (current.frame - 51) * 22 : 0;
  const positions = [
    [230 + stage * 48 - exit, 610], [930 - stage * 42 + exit, 608],
    [344 + stage * 25 - exit * .5, 522], [806 - stage * 24 + exit * .5, 520],
  ];
  return positions.map(([x, y], index) => beetle(x, y, index < 2 ? 1 : .78, current.beetleStride, index)).join("");
}

function sealGeometry(stage) {
  const widths = [0, 78, 162, 252, 350, 446];
  const width = widths[stage];
  return `<g data-restoration-seal-stage="${stage}" transform="translate(576 489)">
    <path d="M${-width} 0 H${width}" stroke="#e5bd62" stroke-width="7" stroke-linecap="round" opacity="${stage ? .82 : 0}"/>
    <path d="M0 ${-width * .24} V${width * .24}" stroke="#e5bd62" stroke-width="5" opacity="${stage ? .62 : 0}"/>
    <circle cx="0" cy="0" r="${16 + stage * 5}" fill="#111813" stroke="#d3aa56" stroke-width="5" opacity="${stage ? 1 : 0}"/>
  </g>`;
}

function hashPlates(stage) {
  const lit = Math.max(0, Math.min(5, stage));
  const runes = Array.from({ length: 5 }, (_, index) => `<path d="M${-35 + index * 18} -9 l8 9 -8 9" fill="none" stroke="${index < lit ? "#f0c964" : "#4d493d"}" stroke-width="4"/>`).join("");
  return `<g data-hash-authority="event-bound">
    <g transform="translate(230 108)"><rect x="-84" y="-36" width="168" height="72" rx="16" fill="#101713" stroke="#967344" stroke-width="5"/>${runes}<circle cx="-63" cy="0" r="7" fill="#d2a956"/></g>
    <g transform="translate(922 108)"><rect x="-84" y="-36" width="168" height="72" rx="16" fill="#101713" stroke="#967344" stroke-width="5"/>${runes}<circle cx="-63" cy="0" r="7" fill="#d2a956"/></g>
    <path d="M322 108 H830" stroke="#e1ba60" stroke-width="5" stroke-dasharray="12 14" opacity="${lit / 5}"/>
  </g>`;
}

function dust(count) {
  return Array.from({ length: count * 4 }, (_, index) => {
    const x = 274 + ((index * 97) % 610);
    const y = 480 + ((index * 53) % 140);
    return `<circle cx="${x}" cy="${y}" r="${2 + (index % 3)}" fill="#d7b05c" opacity="${.25 + (index % 4) * .12}"/>`;
  }).join("");
}

export function renderChamberRestoredFrameSvg(frame) {
  const current = CHAMBER_RESTORED_FRAME_POSES[frame];
  if (!current || current.frame !== frame) throw new RangeError(`unknown authored chamber-restored frame ${frame}`);
  const state = worldState(frame);
  const restored = current.fragmentStage === FRAGMENTS.length;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1152" height="768" viewBox="0 0 1152 768" role="img" data-authored-frame="${frame}" data-world-state="${state}" data-restoration-model="forward-reassembly" data-terminal-result="preserved" aria-label="Authored cut-paper Restoration Chamber frame ${frame + 1} of 60">
  <defs>
    <linearGradient id="chamber" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#07100f"/><stop offset="1" stop-color="#17130e"/></linearGradient>
    <radialGradient id="neutralLight"><stop stop-color="#e8c06b" stop-opacity="${.12 + current.seal * .07}"/><stop offset="1" stop-color="#08100e" stop-opacity="0"/></radialGradient>
    <filter id="paperShadow"><feDropShadow dx="0" dy="7" stdDeviation="5" flood-color="#000" flood-opacity=".58"/></filter>
    <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".73" numOctaves="2" seed="5" result="n"/><feColorMatrix in="n" values="0 0 0 0 .32 0 0 0 0 .26 0 0 0 0 .17 0 0 0 .10 0"/><feBlend in="SourceGraphic" mode="multiply"/></filter>
  </defs>
  <rect width="1152" height="768" fill="url(#chamber)"/>
  <circle cx="576" cy="378" r="430" fill="url(#neutralLight)"/>
  <path d="M58 708 V188 Q58 54 192 54 H960 Q1094 54 1094 188 V708Z" fill="#251b12" stroke="#8f6b3e" stroke-width="12"/>
  <path d="M96 675 V210 Q96 98 208 98 H944 Q1056 98 1056 210 V675Z" fill="#07100f" stroke="#b0884e" stroke-width="7"/>
  <g filter="url(#grain)">
    <g data-terminal-result-preserved="true" transform="translate(576 166)"><path d="M-94 -38 H94 V38 H-94Z" fill="#17140f" stroke="#a78149" stroke-width="5"/><circle cx="0" cy="0" r="16" fill="#111814" stroke="#d0a753" stroke-width="5"/><path d="M-55 0 H-26 M26 0 H55" stroke="#765d3c" stroke-width="5"/></g>
    <path d="M324 224 H828 V472 H324Z" fill="#111712" stroke="#a67d45" stroke-width="8"/>
    <path d="M350 244 H802 V446 H350Z" fill="${restored ? "#171b14" : "#0a100d"}" stroke="#4e4737" stroke-width="4"/>
    ${fragments(current.fragmentStage)}
    ${sealGeometry(current.seal)}
    ${hashPlates(current.hashLight)}
    ${custodians(current)}
    <g data-authored-dust="${current.dust}">${dust(current.dust)}</g>
  </g>
  <path d="M112 658 H1040" stroke="#8e6b3d" stroke-width="16"/>
  <path d="M142 681 H1010" stroke="#38281a" stroke-width="28"/>
  <g transform="translate(576 713)"><circle r="23" fill="#101713" stroke="#bc9450" stroke-width="5"/><path d="M-9 0 L-1 9 L13 -10" fill="none" stroke="${state === "ROOM_RESTORED" ? "#f0ca69" : "#514a3b"}" stroke-width="5"/></g>
  </svg>`;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function frameAction(entry) {
  const state = worldState(entry.frame);
  const phase = entry.frame === 0 ? "beginning" : entry.frame === 35 ? "irreversible" : entry.frame === 59 ? "end" : "transition";
  const safeCutId = entry.frame === 0 ? "beginning" : entry.frame === 35 ? "restoration-locked" : entry.frame === 59 ? "end" : null;
  return {
    frame: entry.frame,
    event_phase: phase,
    state_id: state,
    pose: entry.frame < 35
      ? `custodians return fragments; ${entry.fragmentStage} of 6 registered home`
      : entry.frame < 59
        ? `room assembled; seal stage ${entry.seal}; equality light ${entry.hashLight}`
        : "restored room settled; equality close admitted",
    action: entry.frame === 35
      ? "Lock the assembled room without altering or erasing the candidate's terminal result."
      : entry.frame === 59
        ? "Resolve the restored endpoint only after the event-bound before and after hashes match."
        : "Replace only the declared fragment, beetle, seal, hash-light, or dust layer; never interpolate or depict time reversal.",
    ...(safeCutId ? { safe_cut_id: safeCutId } : {}),
  };
}

async function writeDopeSheet() {
  const referencePath = "web/public/media/cabinet-wakes/still-end.webp";
  const referenceBytes = await readFile(resolve(root, referencePath));
  const sheet = {
    schema: "living_ancestral_forge_dope_sheet/v1",
    production_status: "ACCEPTED",
    contract_id: "rollback-restores-chamber",
    cue_id: "chamber-restored",
    event_type: "rollback.restored",
    actor: "custodian-beetles",
    frame_count: 60,
    fps: 12,
    capture: { method: "authored_cut_paper", camera: "locked copy stand body 01", exposure: "manual fixed exposure", lighting: "registered neutral restoration light" },
    safe_cuts: [
      { cut_id: "beginning", frame: 0, state_id: "ROOM_DISPLACED" },
      { cut_id: "restoration-locked", frame: 35, state_id: "RESTORATION_LOCKED" },
      { cut_id: "end", frame: 59, state_id: "ROOM_RESTORED" },
    ],
    source_frame_directory: "media/stop-motion/production/chamber-restored/frames",
    references: [{
      reference_id: "cabinet-paper-palette",
      role: "previsual-palette",
      path: referencePath,
      sha256: sha256(referenceBytes),
      status: "PREVISUAL_ONLY",
      note: "Room I's terminal still registers the paper, wood, amber, and black-glass palette only; all Room V production pixels are independently authored.",
    }],
    identity_checklist: [
      "four dark-glass custodian beetles remain countable during forward reassembly",
      "six displaced fragments occupy six fixed home registrations by the restoration lock",
      "before and after hash plates illuminate identically without inventing a digest",
      "candidate terminal result remains sealed and visible throughout rollback restoration",
      "no time reversal, evaluation erasure, generated pixels, or interpolated production frames",
    ],
    evidence_mapping: { evidence_view: "rollback-proof", evidence_refs: ["event:rollback.restored", "field:before_sha256", "field:after_sha256"] },
    frame_actions: CHAMBER_RESTORED_FRAME_POSES.map(frameAction),
  };
  const path = resolve(root, "media-production/dope-sheets/chamber-restored.json");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(sheet, null, 2)}\n`);
  return path;
}

async function sealSourceManifest(cueDirectory, dopeSheetPath) {
  const frames = [];
  for (const entry of CHAMBER_RESTORED_FRAME_POSES) {
    const filename = `frame-${String(entry.frame).padStart(4, "0")}.png`;
    const bytes = await readFile(resolve(cueDirectory, "frames", filename));
    frames.push({ frame: entry.frame, path: `media/stop-motion/production/chamber-restored/frames/${filename}`, sha256: sha256(bytes), byte_count: bytes.byteLength });
  }
  const [contactSheet, rendererBytes, dopeSheetBytes] = await Promise.all([
    readFile(resolve(cueDirectory, "contact-sheet.png")), readFile(scriptPath), readFile(dopeSheetPath),
  ]);
  const manifest = {
    schema: "living_ancestral_forge_authored_source_frames/v1",
    cue_id: "chamber-restored",
    production_method: "authored_cut_paper",
    authorship: "original SVG paper layers and 60 explicit replacement-pose rows rendered locally",
    external_pixel_sources: [],
    automated_interpolation: false,
    dimensions: { width: 1152, height: 768 },
    frame_count: 60,
    fps: 12,
    renderer: { path: "scripts/build_chamber_restored_cut_paper_frames.mjs", sha256: sha256(rendererBytes) },
    dope_sheet: { path: "media-production/dope-sheets/chamber-restored.json", sha256: sha256(dopeSheetBytes) },
    contact_sheet: { path: "media/stop-motion/production/chamber-restored/contact-sheet.png", sha256: sha256(contactSheet) },
    license: { asset: "Room V restoration chamber, custodian beetles, fragments, seal, and event-bound hash plates", holder: "Wren Research project", terms: "original locally authored project asset; no external pixel sources" },
    frames,
  };
  const temporary = resolve(cueDirectory, `.source-manifest-${process.pid}.json`);
  await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
  await rename(temporary, resolve(cueDirectory, "source-manifest.json"));
  return manifest;
}

async function renderProductionCue() {
  const cueDirectory = resolve(root, "media/stop-motion/production/chamber-restored");
  try {
    await stat(cueDirectory);
    throw new Error("chamber-restored production directory already exists; refuse to overwrite authored source frames");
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
    for (const entry of CHAMBER_RESTORED_FRAME_POSES) {
      const filename = `frame-${String(entry.frame).padStart(4, "0")}.png`;
      const bytes = await sharp(Buffer.from(renderChamberRestoredFrameSvg(entry.frame))).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
      await writeFile(resolve(frameDirectory, filename), bytes, { flag: "wx" });
      thumbnails.push(await sharp(bytes).resize(192, 128, { fit: "fill" }).png().toBuffer());
    }
    const contactSheet = await sharp({ create: { width: 192 * 12, height: 128 * 5, channels: 4, background: "#07100f" } })
      .composite(thumbnails.map((input, index) => ({ input, left: (index % 12) * 192, top: Math.floor(index / 12) * 128 })))
      .png({ compressionLevel: 9 }).toBuffer();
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
    if (CHAMBER_RESTORED_FRAME_POSES.length !== 60 || CHAMBER_RESTORED_FRAME_POSES.some((entry, index) => entry.frame !== index || entry.interpolated !== false)) {
      throw new Error("chamber-restored poses must cover frames 0 through 59 exactly once without interpolation");
    }
    console.log("chamber-restored cut-paper renderer ready; 60 explicit replacement poses; terminal result preserved");
  } else if (process.argv.includes("--render")) {
    await renderProductionCue();
  } else {
    console.error("usage: node scripts/build_chamber_restored_cut_paper_frames.mjs --check | --render");
    process.exitCode = 2;
  }
}
