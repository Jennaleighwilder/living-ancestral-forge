"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import type { MotionContractV1 } from "../../lib/media/asset-schema";
import type { FrameAtlasSource } from "../../lib/media/runtime-manifest";

export function FrameAtlasPlayer({ cue, atlas = null, availability = "ABSENT", reducedMotion = false, onComplete, onFailure }: Readonly<{
  cue: MotionContractV1;
  atlas?: FrameAtlasSource | null;
  availability?: "LOADING" | "ABSENT" | "READY" | "WITHHELD";
  reducedMotion?: boolean;
  onComplete?: () => void;
  onFailure?: (reason: string) => void;
}>) {
  const [frame, setFrame] = useState(0);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const completed = useRef(false);
  const safeCuts = useMemo(
    () => [...cue.safe_cuts].sort((left, right) => left.frame - right.frame),
    [cue.safe_cuts],
  );

  useEffect(() => {
    setFrame(0);
    setFailed(false);
    setLoaded(false);
    completed.current = false;
  }, [atlas?.src]);

  useEffect(() => {
    if (!atlas || reducedMotion || failed || !loaded) return;
    const interval = window.setInterval(() => {
      setFrame((current) => {
        if (current >= cue.frame_count - 1) {
          window.clearInterval(interval);
          if (!completed.current) {
            completed.current = true;
            queueMicrotask(() => onComplete?.());
          }
          return current;
        }
        return current + 1;
      });
    }, 1000 / cue.fps);
    return () => window.clearInterval(interval);
  }, [atlas, cue.fps, cue.frame_count, failed, loaded, onComplete, reducedMotion]);

  if (reducedMotion) {
    const reducedCuts = safeCuts.filter((cut, index) => index === 0 || index === safeCuts.length - 1 || cut.state_id === cue.states.irreversible);
    return (
      <figure className="authored-still-sequence" aria-label={`Reduced-motion authored states for ${cue.cue_id}`}>
        {reducedCuts.map((cut, index) => (
          <div key={cut.cut_id} data-frame={cut.frame} data-state={cut.state_id}>
            {atlas ? <img src={atlas.reducedStillSrcs[index] ?? atlas.posterSrc} alt="" onError={() => onFailure?.("reduced still request failed")} /> : <span aria-hidden="true">◌</span>}
            <figcaption>{cut.state_id}</figcaption>
          </div>
        ))}
        {atlas ? <p>{atlas.accessibleEventText}</p> : null}
      </figure>
    );
  }

  if (!atlas || failed) {
    return (
      <p className="media-fallback" role="status">
        {availability === "LOADING" && !failed
          ? `Checking for the authored ${cue.cue_id} atlas; the verified room is already open at ${cue.states.beginning}.`
          : availability === "WITHHELD" && !failed
            ? `Completed authored media is withheld because a final proof layer is unavailable; the verified room remains at ${cue.states.beginning}.`
            : `Authored atlas unavailable; the verified room remains open at ${cue.states.beginning}.`}
      </p>
    );
  }

  const column = frame % atlas.columns;
  const row = Math.floor(frame / atlas.columns);
  return (
    <figure className="frame-atlas-player" aria-label={`Authored frame atlas ${cue.cue_id}`} data-frame={frame}>
      <img
        src={atlas.src}
        alt=""
        hidden
        onLoad={() => setLoaded(true)}
        onError={() => {
          setFailed(true);
          onFailure?.("atlas request failed");
        }}
      />
      <div
        role="img"
        aria-label={`Frame ${frame + 1} of ${cue.frame_count}; ${cue.states.beginning} to ${cue.states.end}`}
        style={{
          width: atlas.width,
          height: atlas.height,
          backgroundImage: `url(${atlas.src})`,
          backgroundPosition: `${-column * atlas.width}px ${-row * atlas.height}px`,
        }}
      />
      <figcaption>{cue.cue_id} · frame {frame + 1}/{cue.frame_count}</figcaption>
      <p>{atlas.accessibleEventText}</p>
    </figure>
  );
}
