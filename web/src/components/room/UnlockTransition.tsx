"use client";

import { useEffect, useState } from "react";

import type { MediaBus } from "../../lib/audio/media-bus";
import { roomMovementRegistry } from "../../lib/audio/room-movement-registry";
import type { MotionContractV1 } from "../../lib/media/asset-schema";
import { FINAL_PROOFS, type FinalProof } from "../../lib/media/cue-registry";
import {
  beginCue,
  completeCue,
  createPlaybackState,
  failCue,
  reduceCue,
  skipCue,
  type FinalProofSelection,
} from "../../lib/media/playback-machine";
import { runtimeAtlasForCue, type FrameAtlasSource } from "../../lib/media/runtime-manifest";
import { FrameAtlasPlayer } from "../media/FrameAtlasPlayer";
import { ShellAperture } from "./ShellAperture";

export function UnlockTransition({ runId, eventId, eventType, childId, cue, finalProofs, mediaBus, onDismiss }: Readonly<{
  runId: string;
  eventId: string;
  eventType: string;
  childId: string | null;
  cue: MotionContractV1 | null;
  finalProofs?: FinalProofSelection;
  mediaBus?: MediaBus;
  onDismiss: () => void;
}>) {
  const token = `${eventId}:${cue?.cue_id ?? "no-cue"}`;
  const proofSelection = cue?.purpose === "flora_portable_gift"
    ? finalProofs ?? Object.fromEntries(FINAL_PROOFS.map((proof) => [proof, false])) as Record<FinalProof, boolean>
    : undefined;
  const finaleReady = cue?.purpose !== "flora_portable_gift"
    || FINAL_PROOFS.every((proof) => proofSelection?.[proof] === true);
  const finaleMovement = roomMovementRegistry.movements.find((movement) => movement.room_number === 7);
  const [reducedPreview, setReducedPreview] = useState(false);
  const [heroFilmFailed, setHeroFilmFailed] = useState(false);
  const [atlas, setAtlas] = useState<FrameAtlasSource | null>(null);
  const [availability, setAvailability] = useState<"LOADING" | "ABSENT" | "READY" | "WITHHELD">(
    cue ? finaleReady ? "LOADING" : "WITHHELD" : "ABSENT",
  );
  const [playback, setPlayback] = useState(() => cue ? beginCue(createPlaybackState(runId), {
    token,
    runId,
    eventId,
    eventType,
    childId,
    cueId: cue.cue_id,
    eventChainVerified: true,
    finalProofs: proofSelection,
  }) : createPlaybackState(runId));

  useEffect(() => {
    if (!cue) return;
    const controller = new AbortController();
    setAvailability(finaleReady ? "LOADING" : "WITHHELD");
    setAtlas(null);
    setHeroFilmFailed(false);
    void fetch("/media/runtime-manifest.json", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return null;
        return runtimeAtlasForCue(await response.json(), cue);
      })
      .then((source) => {
        if (controller.signal.aborted) return;
        setAtlas(source);
        setAvailability(finaleReady ? source ? "READY" : "ABSENT" : "WITHHELD");
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
        setAtlas(null);
        setAvailability(finaleReady ? "ABSENT" : "WITHHELD");
      });
    return () => controller.abort();
  }, [cue, finaleReady]);

  return (
    <section
      role="region"
      aria-label="Room unlock transition"
      className="unlock-transition"
      data-room-unlocked="true"
      data-event-id={eventId}
    >
      <ShellAperture open>
        <header>
          <p>Verified room unlocked before media playback.</p>
          <strong>{playback.authoritativeState ?? "REGISTERED ROOM STATE"}</strong>
        </header>
        {cue && atlas?.heroFilm && !reducedPreview && !heroFilmFailed ? (
          <figure
            className="hero-film-player"
            aria-label={`AI-assisted presentation film ${cue.cue_id}`}
            data-presentation-only="true"
            data-evidence-authority="false"
          >
            <video
              aria-label="Room I AI-assisted hero film"
              src={atlas.heroFilm.src}
              poster={atlas.heroFilm.posterSrc}
              muted
              playsInline
              autoPlay
              preload="metadata"
              onEnded={() => setPlayback((current) => completeCue(current, { token, runId }))}
              onError={() => setHeroFilmFailed(true)}
            />
            <figcaption>Room I awakening · AI-assisted presentation layer</figcaption>
            <p>{atlas.accessibleEventText}</p>
          </figure>
        ) : cue ? (
          <FrameAtlasPlayer
            cue={cue}
            atlas={finaleReady ? atlas : null}
            availability={availability}
            reducedMotion={reducedPreview}
            onComplete={() => setPlayback((current) => completeCue(current, { token, runId }))}
            onFailure={(reason) => setPlayback((current) => failCue(current, { token, runId, reason }))}
          />
        ) : <p>No authored cue is registered for this shell; the evidence room is still complete.</p>}
        {playback.finaleLayers.length ? (
          <ul aria-label="Finale proof layers">{playback.finaleLayers.map((layer) => (
            <li key={layer.layer_id} data-released={layer.released}>
              {layer.proof}: {layer.released ? "RELEASED" : "WITHHELD"} · {layer.orchestral_layer_id}
              {layer.released ? atlas?.proofLayerSrcs.filter((source) => source.proof === layer.proof).map((source) => (
                <img key={source.src} src={source.src} alt={source.accessibleText} />
              )) : null}
              {layer.released && mediaBus && finaleMovement?.asset_status === "APPROVED_MASTER" ? finaleMovement.stem_assets
                ?.filter((asset) => asset.asset_id === layer.orchestral_layer_id && asset.path.startsWith("web/public/"))
                .map((asset) => (
                  <audio
                    key={asset.asset_id}
                    src={`/${asset.path.slice("web/public/".length)}`}
                    aria-label={`Finale orchestral layer: ${layer.proof}`}
                    muted={mediaBus.muted}
                    autoPlay={!mediaBus.muted && mediaBus.autoplay === "ALLOWED"}
                    preload="none"
                    loop
                  />
                )) : null}
            </li>
          ))}</ul>
        ) : null}
        {cue && playback.phase === "PLAYING" ? (
          <div className="unlock-controls">
            <button type="button" onClick={() => setPlayback((current) => skipCue(current, { token, runId }))}>Skip authored cue</button>
            {finaleReady ? (
              <button
                type="button"
                onClick={() => {
                  setReducedPreview(true);
                  setPlayback((current) => reduceCue(current, { token, runId }));
                }}
              >
                Use authored stills
              </button>
            ) : null}
          </div>
        ) : null}
        {playback.phase === "LANDED" ? (
          <div>
            <p>{playback.history.join(" → ")}</p>
            <button type="button" onClick={onDismiss}>Enter verified room</button>
          </div>
        ) : cue ? null : <button type="button" onClick={onDismiss}>Enter verified room</button>}
      </ShellAperture>
    </section>
  );
}
