"use client";

import { useRef } from "react";

import type { MediaBus } from "../../lib/audio/media-bus";
import type { SensoryRenderReceipt } from "../../lib/murder/contracts";
import type { MurderCuePlan } from "../../lib/murder/cue-resolver";

function publicSource(path: string): string | null {
  return path.startsWith("web/public/") ? `/${path.slice("web/public/".length)}` : null;
}

export function MurderSensoryStage({
  plan,
  receipt,
  mediaBus,
  error,
  onRendered,
}: Readonly<{
  plan: MurderCuePlan;
  receipt: SensoryRenderReceipt | null;
  mediaBus?: MediaBus;
  error: string | null;
  onRendered: () => void;
}>) {
  const reported = useRef(false);
  const report = () => {
    if (reported.current) return;
    reported.current = true;
    onRendered();
  };
  const muted = mediaBus?.muted ?? true;
  const autoplay = mediaBus?.autoplay === "ALLOWED" && !muted;
  if (plan.availability === "MISSING_OPTIONAL") {
    return (
      <section className="murder-sensory-stage missing" aria-label={`Sensory receipt for ${plan.cue_id}`}>
        <p role="status">{plan.missing_render}</p>
        <small>The signed room remains admitted; missing presentation media has no authority.</small>
        {receipt ? <code>{receipt.receipt_id}</code> : null}
      </section>
    );
  }
  return (
    <section
      className="murder-sensory-stage"
      aria-label={`Receipt-bound sensory state ${plan.cue_id}`}
      data-presentation-only="true"
      data-evidence-authority="false"
      data-unlock-authority="false"
      data-asset-manifest-sha256={plan.asset_manifest_sha256}
    >
      {plan.video_assets.map((asset) => {
        const src = publicSource(asset.path);
        const poster = asset.poster_path ? publicSource(asset.poster_path) : null;
        return src ? (
          <video
            key={asset.asset_id}
            controls
            autoPlay
            muted
            playsInline
            preload="metadata"
            src={src}
            poster={poster ?? undefined}
            aria-label={`Receipt-bound film: ${asset.asset_id}`}
            data-asset-sha256={asset.sha256}
            data-poster-sha256={asset.poster_sha256}
            onPlaying={report}
          />
        ) : null;
      })}
      <div className="murder-sensory-audio">
        {plan.audio_assets.map((asset) => {
          const src = publicSource(asset.path);
          return src ? (
            <audio
              key={asset.asset_id}
              controls
              autoPlay={autoplay}
              muted={muted}
              loop={asset.kind === "master"}
              preload="none"
              src={src}
              aria-label={`Receipt-bound audio: ${asset.asset_id}`}
              data-asset-sha256={asset.sha256}
              onPlaying={report}
            />
          ) : null;
        })}
      </div>
      <p role="status">
        {error
          ? `Sensory receipt defect: ${error}. The signed room remains admitted.`
          : receipt
            ? `SIGNED RENDER · ${receipt.receipt_id}`
            : "Media started; awaiting the signed render receipt."}
      </p>
    </section>
  );
}
