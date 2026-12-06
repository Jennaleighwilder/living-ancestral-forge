import { describe, expect, it } from "vitest";

import { runtimeAtlasForCue } from "./runtime-manifest";

const cue = {
  cue_id: "portable-gift-assembly",
  event_type: "manifest.sealed",
  frame_count: 96,
  purpose: "flora_portable_gift",
} as const;

describe("runtime authored-media manifest", () => {
  it("resolves a hash-receipted WebP atlas and its three authored stills", () => {
    expect(runtimeAtlasForCue({
      schema: "living_ancestral_forge_runtime_media/v1",
      initial_preloads: ["portable-gift-assembly"],
      assets: [{
        cue_id: "portable-gift-assembly",
        event_type: "manifest.sealed",
        accessible_event_text: "The verified flora field assembles the portable gift.",
        loading: "lazy",
        variants: [{
          path: "media/portable-gift-assembly/atlas.webp",
          codec: "webp-atlas",
          columns: 8,
          rows: 12,
          frame_width: 320,
          frame_height: 180,
        }],
        hero_film: {
          path: "media/portable-gift-assembly/awakening.mp4",
          sha256: "a".repeat(64),
          codec: "h264",
          poster: "media/portable-gift-assembly/awakening-poster.webp",
          poster_sha256: "b".repeat(64),
          presentation_only: true,
          evidence_authority: false,
        },
        poster: "media/portable-gift-assembly/still-beginning.webp",
        reduced_stills: [
          "media/portable-gift-assembly/still-beginning.webp",
          "media/portable-gift-assembly/still-artifact-assembly.webp",
          "media/portable-gift-assembly/still-completed-gift.webp",
        ],
        proof_layers: ["manifest", "receipt_event_chain", "source_closure", "cue_closure", "replay"].map((proof) => ({
          proof,
          path: `media/portable-gift-assembly/layer-${proof}.webp`,
          accessible_text: `${proof} flora layer released.`,
        })),
      }],
    }, cue)).toEqual({
      src: "/media/portable-gift-assembly/atlas.webp",
      posterSrc: "/media/portable-gift-assembly/still-beginning.webp",
      reducedStillSrcs: [
        "/media/portable-gift-assembly/still-beginning.webp",
        "/media/portable-gift-assembly/still-artifact-assembly.webp",
        "/media/portable-gift-assembly/still-completed-gift.webp",
      ],
      columns: 8,
      rows: 12,
      width: 320,
      height: 180,
      accessibleEventText: "The verified flora field assembles the portable gift.",
      heroFilm: {
        src: "/media/portable-gift-assembly/awakening.mp4",
        posterSrc: "/media/portable-gift-assembly/awakening-poster.webp",
        sha256: "a".repeat(64),
        posterSha256: "b".repeat(64),
      },
      proofLayerSrcs: ["manifest", "receipt_event_chain", "source_closure", "cue_closure", "replay"].map((proof) => ({
        proof,
        src: `/media/portable-gift-assembly/layer-${proof}.webp`,
        accessibleText: `${proof} flora layer released.`,
      })),
    });
  });

  it("rejects the wrong event, unsafe paths, missing stills, and impossible atlas geometry", () => {
    const base = {
      schema: "living_ancestral_forge_runtime_media/v1",
      initial_preloads: [],
      assets: [{
        cue_id: cue.cue_id,
        event_type: cue.event_type,
        accessible_event_text: "Verified event projection.",
        loading: "lazy",
        variants: [{ path: "media/cue/atlas.webp", codec: "webp-atlas", columns: 1, rows: 96, frame_width: 16, frame_height: 16 }],
        poster: "media/cue/poster.webp",
        reduced_stills: ["media/cue/a.webp", "media/cue/b.webp", "media/cue/c.webp"],
        proof_layers: ["manifest", "receipt_event_chain", "source_closure", "cue_closure", "replay"].map((proof) => ({
          proof, path: `media/cue/${proof}.webp`, accessible_text: `${proof} released.`,
        })),
      }],
    };
    expect(() => runtimeAtlasForCue({ ...base, assets: [{ ...base.assets[0], event_type: "run.opened" }] }, cue)).toThrow(/event type/);
    expect(() => runtimeAtlasForCue({ ...base, assets: [{ ...base.assets[0], poster: "../escape.webp" }] }, cue)).toThrow(/public-relative/);
    expect(() => runtimeAtlasForCue({ ...base, assets: [{ ...base.assets[0], reduced_stills: ["media/cue/a.webp"] }] }, cue)).toThrow(/three reduced/);
    expect(() => runtimeAtlasForCue({ ...base, assets: [{ ...base.assets[0], variants: [{ ...base.assets[0].variants[0], rows: 1 }] }] }, cue)).toThrow(/frame capacity/);
    expect(() => runtimeAtlasForCue({ ...base, assets: [{ ...base.assets[0], proof_layers: base.assets[0].proof_layers.slice(1) }] }, cue)).toThrow(/five modular/);
    expect(() => runtimeAtlasForCue({
      ...base,
      assets: [{
        ...base.assets[0],
        hero_film: {
          path: "media/cue/awakening.mp4",
          sha256: "a".repeat(64),
          codec: "h264",
          poster: "media/cue/awakening.webp",
          poster_sha256: "b".repeat(64),
          presentation_only: true,
          evidence_authority: true,
        },
      }],
    }, cue)).toThrow(/evidence authority/);
  });
});
