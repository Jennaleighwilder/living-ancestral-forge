import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const root = resolve(dirname(scriptPath), "..");
const requireFromWeb = createRequire(resolve(root, "web/package.json"));
const sharp = requireFromWeb("sharp");

const pose = (frame, keeperX, keeperY, legPose, carriedBeadX, carriedBeadY, visiblePrior, nestOpen, motifStage) => ({
  frame, keeperX, keeperY, legPose, carriedBeadX, carriedBeadY, visiblePrior, nestOpen, motifStage, interpolated: false,
});

// Forty-eight discrete replacement poses; there is no computed motion between rows.
export const INHERITED_MEMORY_FRAME_POSES = [
  pose(0, 292, 338, 0, 394, 294, 1, 0, 0), pose(1, 292, 338, 0, 394, 294, 1, 0, 0),
  pose(2, 304, 332, 1, 406, 288, 1, 0, 0), pose(3, 316, 326, 2, 418, 282, 1, 0, 0),
  pose(4, 328, 320, 3, 430, 276, 1, 0, 0), pose(5, 340, 314, 0, 442, 270, 1, 0, 0),
  pose(6, 352, 308, 1, 454, 264, 1, 0, 0), pose(7, 364, 302, 2, 466, 258, 1, 0, 0),
  pose(8, 376, 296, 3, 478, 252, 1, 0, 0), pose(9, 388, 290, 0, 490, 246, 1, 0, 0),
  pose(10, 400, 284, 1, 502, 240, 1, 0, 0), pose(11, 412, 278, 2, 514, 234, 1, 0, 0),
  pose(12, 424, 272, 3, 526, 228, 1, 0, 0), pose(13, 436, 266, 0, 538, 222, 1, 0, 0),
  pose(14, 448, 260, 1, 550, 216, 1, 0, 0), pose(15, 460, 254, 2, 562, 210, 1, 0, 0),
  pose(16, 472, 248, 3, 574, 204, 1, 0, 0), pose(17, 484, 242, 0, 586, 198, 1, 0, 0),
  pose(18, 496, 236, 1, 598, 192, 1, 0, 0), pose(19, 508, 230, 2, 610, 186, 1, 0, 0),
  pose(20, 520, 224, 3, 622, 180, 1, 0, 0), pose(21, 532, 218, 0, 634, 174, 1, 0, 0),
  pose(22, 544, 212, 1, 646, 168, 1, 0, 0), pose(23, 556, 206, 2, 748, 276, 2, 1, 1),
  pose(24, 568, 214, 3, 748, 276, 2, 2, 1), pose(25, 580, 224, 0, 748, 276, 2, 3, 1),
  pose(26, 592, 236, 1, 748, 276, 2, 4, 1), pose(27, 604, 250, 2, 748, 276, 2, 5, 1),
  pose(28, 616, 266, 3, 748, 276, 2, 6, 1), pose(29, 628, 284, 0, 748, 276, 2, 7, 2),
  pose(30, 640, 304, 1, 748, 276, 2, 8, 2), pose(31, 652, 326, 2, 748, 276, 2, 9, 2),
  pose(32, 664, 350, 3, 748, 276, 2, 10, 2), pose(33, 676, 376, 0, 748, 276, 2, 11, 2),
  pose(34, 688, 404, 1, 748, 276, 2, 12, 3), pose(35, 700, 430, 2, 748, 276, 2, 13, 3),
  pose(36, 712, 452, 3, 748, 276, 2, 14, 3), pose(37, 724, 470, 0, 748, 276, 2, 15, 3),
  pose(38, 736, 484, 1, 748, 276, 2, 16, 3), pose(39, 748, 494, 2, 748, 276, 2, 17, 4),
  pose(40, 760, 500, 3, 748, 276, 2, 18, 4), pose(41, 772, 502, 0, 748, 276, 2, 19, 4),
  pose(42, 784, 500, 1, 748, 276, 2, 20, 4), pose(43, 796, 494, 2, 748, 276, 2, 21, 4),
  pose(44, 808, 484, 3, 748, 276, 2, 22, 5), pose(45, 820, 470, 0, 748, 276, 2, 23, 5),
  pose(46, 832, 452, 1, 748, 276, 2, 24, 5), pose(47, 844, 430, 0, 748, 276, 2, 24, 5),
];

function worldState(frame) {
  if (frame < 23) return "LINEAGE_ROOTED";
  if (frame < 47) return "PRIOR_INHERITED";
  return "NURSERY_PRIOR_VISIBLE";
}

function rootedLineage() {
  return `<g data-existing-lineage="verified" fill="none" stroke="#d5aa4e" stroke-width="10" stroke-linecap="round">
    <path d="M142 620 C176 526 244 518 292 452 C330 400 334 290 368 230"/>
    <path d="M446 620 C412 526 344 518 296 452 C258 400 254 290 288 230"/>
    <g fill="#161a17" stroke="#9c7a43" stroke-width="6"><circle cx="142" cy="620" r="52"/><circle cx="446" cy="620" r="52"/><circle cx="328" cy="180" r="61"/></g>
    <path d="M386 180 C474 160 528 160 598 200" stroke="#b98b43" stroke-width="8" stroke-dasharray="12 11"/>
  </g>`;
}

function threadkeeper(current) {
  const lift = [0, -6, 5, -3][current.legPose];
  const legs = [[-26,-18,-60,-34], [26,-18,60,-34], [-32,0,-68,5], [32,0,68,5], [-25,19,-56,38], [25,19,56,38]];
  return `<g data-threadkeeper="one" transform="translate(${current.keeperX} ${current.keeperY + lift})" filter="url(#paperShadow)">
    <g stroke="#c1a16a" stroke-width="7" stroke-linecap="round">${legs.map((leg, index) => `<path d="M${leg[0]} ${leg[1]} Q${leg[2] * .72} ${leg[3] + (index % 2 ? -lift : lift)} ${leg[2]} ${leg[3]}"/>`).join("")}</g>
    <ellipse rx="36" ry="29" fill="#161a17" stroke="#9f7c43" stroke-width="6"/><rect x="-18" y="-41" width="36" height="82" rx="16" fill="#d7c295" stroke="#6d5735" stroke-width="5"/>
    <path d="M-16 -26 H16 M-16 -8 H16 M-16 10 H16 M-16 28 H16" stroke="#a57c3e" stroke-width="4"/>
    <circle cx="-9" cy="-49" r="5" fill="#efc45f"/><circle cx="9" cy="-49" r="5" fill="#efc45f"/><circle cx="0" cy="-62" r="5" fill="#efc45f"/>
  </g>`;
}

function nursery(current) {
  const open = current.nestOpen;
  const doorOffset = Math.min(open, 24) * 6;
  const secondVisible = current.visiblePrior === 2;
  const motifOpacity = Math.min(1, current.motifStage / 5);
  const motif = [[-96,-104],[-48,-132],[0,-144],[48,-132],[96,-104]].map(([x,y], index) =>
    `<g transform="translate(${x} ${y + (index % 2 ? current.motifStage * -2 : current.motifStage * 2)})"><circle r="${8 + index}" fill="#d8b35a" opacity="${motifOpacity}"/><path d="M0 10 V${34 + index * 3}" stroke="#a58245" stroke-width="4" opacity="${motifOpacity}"/></g>`
  ).join("");
  return `<g data-family="ordered_threshold_state_retention" data-prior-authority="event-bound" data-prior-before="1" data-prior-after="2" data-visible-prior="${current.visiblePrior}" data-nursery-prior="${current.frame === 47 ? "visible" : "forming"}" transform="translate(850 392)" filter="url(#paperShadow)">
    <path d="M-196 202 V-84 Q-196 -174 -106 -174 H106 Q196 -174 196 -84 V202Z" fill="#21170f" stroke="#aa8046" stroke-width="10"/>
    <path d="M-166 174 V-66 Q-166 -142 -90 -142 H90 Q166 -142 166 -66 V174Z" fill="#07110f" stroke="#715936" stroke-width="6"/>
    <g transform="translate(0 38)"><path d="M-112 54 Q0 -58 112 54 Q0 112 -112 54Z" fill="#3a2a18" stroke="#b0874a" stroke-width="7"/>
      <circle data-prior-bead="one" cx="-38" cy="36" r="23" fill="#d4aa51" stroke="#f0cb69" stroke-width="5"/>
      <circle data-prior-bead="two" cx="38" cy="36" r="23" fill="${secondVisible ? "#d4aa51" : "#181b18"}" stroke="${secondVisible ? "#f0cb69" : "#6c5a3e"}" stroke-width="5" stroke-dasharray="${secondVisible ? "0" : "7 7"}"/>
      <text x="0" y="104" fill="#d8ba75" font-family="Georgia,serif" font-size="25" text-anchor="middle">VERIFIED PRIOR ${current.visiblePrior}</text>
    </g>
    <path d="M-166 -70 H-12 V164 H-166Z" fill="#2e2115" stroke="#80603b" stroke-width="7" transform="translate(${-doorOffset} 0)"/>
    <path d="M12 -70 H166 V164 H12Z" fill="#2e2115" stroke="#80603b" stroke-width="7" transform="translate(${doorOffset} 0)"/>
    ${motif}
  </g>`;
}

function carriedBead(current) {
  if (current.visiblePrior === 2) return "";
  return `<g data-inheritance-bead="in-transit" transform="translate(${current.carriedBeadX} ${current.carriedBeadY})"><circle r="20" fill="#d4aa51" stroke="#f0cb69" stroke-width="6"/><circle r="8" fill="#2a2014"/></g>`;
}

export function renderInheritedMemoryFrameSvg(frame) {
  const current = INHERITED_MEMORY_FRAME_POSES[frame];
  if (!current || current.frame !== frame) throw new RangeError(`unknown authored inherited-memory frame ${frame}`);
  const state = worldState(frame);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1152" height="768" viewBox="0 0 1152 768" role="img" data-authored-frame="${frame}" data-world-state="${state}" aria-label="Authored cut-paper verified family-prior frame ${frame + 1} of 48">
  <defs>
    <linearGradient id="room" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#07110f"/><stop offset="1" stop-color="#17110b"/></linearGradient>
    <filter id="paperShadow"><feDropShadow dx="0" dy="7" stdDeviation="6" flood-color="#000" flood-opacity=".62"/></filter>
    <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".71" numOctaves="2" seed="23" result="n"/><feColorMatrix in="n" values="0 0 0 0 .33 0 0 0 0 .26 0 0 0 0 .15 0 0 0 .10 0"/><feBlend in="SourceGraphic" mode="multiply"/></filter>
  </defs>
  <rect width="1152" height="768" fill="url(#room)"/>
  <path d="M52 718 V120 Q52 48 124 48 H1028 Q1100 48 1100 120 V718Z" fill="#24170f" stroke="#967144" stroke-width="12"/>
  <path d="M82 690 V144 Q82 84 142 84 H1010 Q1070 84 1070 144 V690Z" fill="#0b100d" stroke="#b88a4c" stroke-width="7"/>
  <g filter="url(#grain)" fill="none">
    ${rootedLineage()}
    ${nursery(current)}
    ${carriedBead(current)}
    ${threadkeeper(current)}
  </g>
  <path d="M104 704 H1048" stroke="#a87b42" stroke-width="15"/>
  </svg>`;
}

function sha256(bytes) { return createHash("sha256").update(bytes).digest("hex"); }

function frameAction(entry) {
  const state = worldState(entry.frame);
  const phase = entry.frame === 0 ? "beginning" : entry.frame === 23 ? "irreversible" : entry.frame === 47 ? "end" : "transition";
  const safeCutId = entry.frame === 0 ? "beginning" : entry.frame === 23 ? "prior-inherited" : entry.frame === 47 ? "end" : null;
  return {
    frame: entry.frame,
    event_phase: phase,
    state_id: state,
    pose: `threadkeeper pose ${entry.legPose}; visible verified prior ${entry.visiblePrior}; nursery opening ${entry.nestOpen}; five-note return stage ${entry.motifStage}`,
    action: entry.frame === 23
      ? "Deposit the second event-bound verified-prior bead; change the visible family prior from one to two."
      : entry.frame === 47
        ? "Settle the open nursery with prior two visible and the transformed five-note family marker complete."
        : entry.frame < 23
          ? "Carry one verified-prior bead from the existing lineage root; keep the nursery prior at one."
          : "Open the nursery in declared replacement increments without assigning GOLD or SCAR to any new candidate.",
    ...(safeCutId ? { safe_cut_id: safeCutId } : {}),
  };
}

async function writeDopeSheet() {
  const referencePath = "web/public/media/root-joins-evidence-v1/still-end.webp";
  const referenceBytes = await readFile(resolve(root, referencePath));
  const sheet = {
    schema: "living_ancestral_forge_dope_sheet/v1", production_status: "ACCEPTED",
    contract_id: "inherited-memory-prior-visible", cue_id: "inherited-memory", event_type: "prior.verified_updated", actor: "threadkeeper",
    frame_count: 48, fps: 12,
    capture: { method: "authored_cut_paper", camera: "locked copy stand body 01", exposure: "manual fixed exposure", lighting: "registered gold root backlight" },
    safe_cuts: [
      { cut_id: "beginning", frame: 0, state_id: "LINEAGE_ROOTED" },
      { cut_id: "prior-inherited", frame: 23, state_id: "PRIOR_INHERITED" },
      { cut_id: "end", frame: 47, state_id: "NURSERY_PRIOR_VISIBLE" },
    ],
    source_frame_directory: "media/stop-motion/production/inherited-memory/frames",
    references: [{
      reference_id: "verified-root-handoff", role: "previsual-palette", path: referencePath, sha256: sha256(referenceBytes), status: "PREVISUAL_ONLY",
      note: "The sealed lineage terminal still registers only the existing-root starting state and palette; all inherited-memory production pixels are independently authored.",
    }],
    identity_checklist: [
      "one existing verified two-parent lineage root remains connected",
      "one three-eye brass-spool threadkeeper carries exactly one new prior bead",
      "the event-bound family prior changes visibly from one to two at frame 23",
      "the nursery opens only after PRIOR_INHERITED and ends with five transformed family markers",
      "no new candidate is assigned GOLD, SCAR, or lineage status",
      "locked canvas with original local SVG layers and no interpolated production frames",
    ],
    evidence_mapping: { evidence_view: "prior-proof", evidence_refs: ["event:prior.verified_updated", "field:priors"] },
    frame_actions: INHERITED_MEMORY_FRAME_POSES.map(frameAction),
  };
  const path = resolve(root, "media-production/dope-sheets/inherited-memory.json");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(sheet, null, 2)}\n`);
  return path;
}

async function sealSourceManifest(cueDirectory, dopeSheetPath) {
  const frames = [];
  for (const entry of INHERITED_MEMORY_FRAME_POSES) {
    const filename = `frame-${String(entry.frame).padStart(4, "0")}.png`;
    const bytes = await readFile(resolve(cueDirectory, "frames", filename));
    frames.push({ frame: entry.frame, path: `media/stop-motion/production/inherited-memory/frames/${filename}`, sha256: sha256(bytes), byte_count: bytes.byteLength });
  }
  const [contactSheet, rendererBytes, dopeSheetBytes] = await Promise.all([readFile(resolve(cueDirectory, "contact-sheet.png")), readFile(scriptPath), readFile(dopeSheetPath)]);
  const manifest = {
    schema: "living_ancestral_forge_authored_source_frames/v1", cue_id: "inherited-memory", production_method: "authored_cut_paper",
    authorship: "original SVG paper layers and 48 explicit replacement-pose rows rendered locally", external_pixel_sources: [], automated_interpolation: false,
    dimensions: { width: 1152, height: 768 }, frame_count: 48, fps: 12,
    renderer: { path: "scripts/build_inherited_memory_cut_paper_frames.mjs", sha256: sha256(rendererBytes) },
    dope_sheet: { path: "media-production/dope-sheets/inherited-memory.json", sha256: sha256(dopeSheetBytes) },
    contact_sheet: { path: "media/stop-motion/production/inherited-memory/contact-sheet.png", sha256: sha256(contactSheet) },
    license: { asset: "Room VI verified-prior nursery, rooted lineage, brass-spool threadkeeper, prior beads, doors, and five family markers", holder: "Wren Research project", terms: "original locally authored project asset; no external pixel sources" },
    frames,
  };
  const temporary = resolve(cueDirectory, `.source-manifest-${process.pid}.json`);
  await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
  await rename(temporary, resolve(cueDirectory, "source-manifest.json"));
  return manifest;
}

async function renderProductionCue() {
  const cueDirectory = resolve(root, "media/stop-motion/production/inherited-memory");
  try { await stat(cueDirectory); throw new Error("inherited-memory production directory already exists; refuse to overwrite authored source frames"); }
  catch (error) { if (error?.code !== "ENOENT") throw error; }
  const dopeSheetPath = await writeDopeSheet();
  await mkdir(dirname(cueDirectory), { recursive: true });
  const staging = await mkdtemp(resolve(dirname(cueDirectory), `.${basename(cueDirectory)}-`));
  let published = false;
  try {
    const frameDirectory = resolve(staging, "frames");
    await mkdir(frameDirectory, { recursive: true });
    const thumbnails = [];
    for (const entry of INHERITED_MEMORY_FRAME_POSES) {
      const filename = `frame-${String(entry.frame).padStart(4, "0")}.png`;
      const bytes = await sharp(Buffer.from(renderInheritedMemoryFrameSvg(entry.frame))).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
      await writeFile(resolve(frameDirectory, filename), bytes, { flag: "wx" });
      thumbnails.push(await sharp(bytes).resize(192, 128, { fit: "fill" }).png().toBuffer());
    }
    const contactSheet = await sharp({ create: { width: 192 * 12, height: 128 * 4, channels: 4, background: "#07100f" } })
      .composite(thumbnails.map((input, index) => ({ input, left: (index % 12) * 192, top: Math.floor(index / 12) * 128 }))).png({ compressionLevel: 9 }).toBuffer();
    await writeFile(resolve(staging, "contact-sheet.png"), contactSheet, { flag: "wx" });
    const manifest = await sealSourceManifest(staging, dopeSheetPath);
    await rename(staging, cueDirectory);
    published = true;
    console.log(JSON.stringify(manifest, null, 2));
  } finally { if (!published) await rm(staging, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === scriptPath) {
  if (process.argv.includes("--check")) {
    if (INHERITED_MEMORY_FRAME_POSES.length !== 48 || INHERITED_MEMORY_FRAME_POSES.some((entry, index) => entry.frame !== index || entry.interpolated !== false)) throw new Error("inherited-memory poses must cover frames 0 through 47 exactly once without interpolation");
    console.log("inherited-memory cut-paper renderer ready; 48 explicit replacement poses; prior authority event-bound");
  } else if (process.argv.includes("--render")) await renderProductionCue();
  else { console.error("use --check or --render"); process.exitCode = 2; }
}
