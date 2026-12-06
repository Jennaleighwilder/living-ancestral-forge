export interface RuntimeCueIdentity {
  readonly cue_id: string;
  readonly event_type: string;
  readonly frame_count: number;
  readonly purpose?: string;
}

export type RuntimeFinalProof = "manifest" | "receipt_event_chain" | "source_closure" | "cue_closure" | "replay";

export interface RuntimeProofLayerSource {
  readonly proof: RuntimeFinalProof;
  readonly src: string;
  readonly accessibleText: string;
}

export interface HeroFilmSource {
  readonly src: string;
  readonly posterSrc: string;
  readonly sha256: string;
  readonly posterSha256: string;
}

export interface FrameAtlasSource {
  readonly src: string;
  readonly posterSrc: string;
  readonly reducedStillSrcs: readonly string[];
  readonly columns: number;
  readonly rows: number;
  readonly width: number;
  readonly height: number;
  readonly accessibleEventText: string;
  readonly heroFilm?: HeroFilmSource;
  readonly proofLayerSrcs: readonly RuntimeProofLayerSource[];
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError(`${label} must be an object`);
  return value as Record<string, unknown>;
}

function positiveInteger(value: unknown, label: string): number {
  if (!Number.isInteger(value) || Number(value) <= 0) throw new TypeError(`${label} must be a positive integer`);
  return Number(value);
}

function publicUrl(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^media\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(value)) {
    throw new TypeError(`${label} must be a safe public-relative media path`);
  }
  return `/${value}`;
}

function digest(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/.test(value)) {
    throw new TypeError(`${label} must be a lowercase SHA-256 digest`);
  }
  return value;
}

export function runtimeAtlasForCue(value: unknown, cue: RuntimeCueIdentity): FrameAtlasSource | null {
  const manifest = record(value, "runtime manifest");
  if (manifest.schema !== "living_ancestral_forge_runtime_media/v1") throw new TypeError("runtime manifest schema mismatch");
  if (!Array.isArray(manifest.assets)) throw new TypeError("runtime manifest assets must be an array");
  const matches = manifest.assets.map((asset, index) => record(asset, `runtime asset ${index}`))
    .filter((asset) => asset.cue_id === cue.cue_id);
  if (matches.length === 0) return null;
  if (matches.length !== 1) throw new TypeError(`runtime manifest repeats cue ${cue.cue_id}`);
  const asset = matches[0];
  if (asset.event_type !== cue.event_type) throw new TypeError(`${cue.cue_id} runtime event type does not match its contract`);
  if (asset.loading !== "lazy") throw new TypeError(`${cue.cue_id} runtime media must be lazy loaded`);
  if (typeof asset.accessible_event_text !== "string" || !asset.accessible_event_text.trim()) {
    throw new TypeError(`${cue.cue_id} runtime media needs accessible event text`);
  }
  if (!Array.isArray(asset.variants)) throw new TypeError(`${cue.cue_id} runtime variants must be an array`);
  const variants = asset.variants.map((variant, index) => record(variant, `${cue.cue_id} variant ${index}`));
  const variant = variants.find((candidate) => candidate.codec === "webp-atlas");
  if (!variant) return null;
  const columns = positiveInteger(variant.columns, "atlas columns");
  const rows = positiveInteger(variant.rows, "atlas rows");
  const width = positiveInteger(variant.frame_width, "atlas frame width");
  const height = positiveInteger(variant.frame_height, "atlas frame height");
  if (columns * rows < cue.frame_count) throw new TypeError(`${cue.cue_id} atlas frame capacity is smaller than its contract`);
  if (!Array.isArray(asset.reduced_stills) || asset.reduced_stills.length < 3) {
    throw new TypeError(`${cue.cue_id} runtime media needs three reduced-motion stills`);
  }
  const expectedProofs: readonly RuntimeFinalProof[] = ["manifest", "receipt_event_chain", "source_closure", "cue_closure", "replay"];
  const proofLayers = Array.isArray(asset.proof_layers)
    ? asset.proof_layers.map((layer, index) => record(layer, `${cue.cue_id} proof layer ${index}`))
    : [];
  const heroFilm = asset.hero_film === undefined ? null : record(asset.hero_film, `${cue.cue_id} hero film`);
  if (heroFilm) {
    if (heroFilm.codec !== "h264") throw new TypeError(`${cue.cue_id} hero film must use h264`);
    if (heroFilm.presentation_only !== true) throw new TypeError(`${cue.cue_id} hero film must be presentation only`);
    if (heroFilm.evidence_authority !== false) throw new TypeError(`${cue.cue_id} hero film cannot claim evidence authority`);
  }
  if (cue.purpose === "flora_portable_gift"
    && (proofLayers.length !== expectedProofs.length
      || expectedProofs.some((proof) => !proofLayers.some((layer) => layer.proof === proof)))) {
    throw new TypeError(`${cue.cue_id} runtime media needs five modular proof layers`);
  }
  return {
    src: publicUrl(variant.path, "atlas path"),
    posterSrc: publicUrl(asset.poster, "poster path"),
    reducedStillSrcs: asset.reduced_stills.slice(0, 3).map((path, index) => publicUrl(path, `reduced still ${index}`)),
    columns,
    rows,
    width,
    height,
    accessibleEventText: asset.accessible_event_text.trim(),
    ...(heroFilm ? {
      heroFilm: {
        src: publicUrl(heroFilm.path, "hero film path"),
        posterSrc: publicUrl(heroFilm.poster, "hero film poster path"),
        sha256: digest(heroFilm.sha256, "hero film SHA-256"),
        posterSha256: digest(heroFilm.poster_sha256, "hero film poster SHA-256"),
      },
    } : {}),
    proofLayerSrcs: proofLayers.map((layer, index) => {
      if (!expectedProofs.includes(layer.proof as RuntimeFinalProof)) throw new TypeError(`proof layer ${index} has an unknown proof`);
      if (typeof layer.accessible_text !== "string" || !layer.accessible_text.trim()) throw new TypeError(`proof layer ${index} needs accessible text`);
      return {
        proof: layer.proof as RuntimeFinalProof,
        src: publicUrl(layer.path, `proof layer ${index}`),
        accessibleText: layer.accessible_text.trim(),
      };
    }),
  };
}
