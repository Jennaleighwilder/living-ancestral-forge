"use client";

import { useEffect, useRef } from "react";

import type { MediaBus } from "../../lib/audio/media-bus";

export function AudioControls({ bus, onMutedChange, onRequestAudio }: Readonly<{
  bus: MediaBus;
  onMutedChange: (muted: boolean) => void;
  onRequestAudio: () => void;
}>) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const accentRef = useRef<HTMLAudioElement>(null);
  const master = bus.movement?.asset_status === "APPROVED_MASTER" ? bus.movement.master_asset : undefined;
  const source = master?.path.startsWith("web/public/") ? `/${master.path.slice("web/public/".length)}` : null;
  const accent = bus.accents.at(-1) ?? null;
  const accentAssets = accent?.assetKind === "stem" ? bus.movement?.stem_assets : bus.movement?.one_shot_assets;
  const accentAsset = bus.movement?.asset_status === "APPROVED_MASTER"
    ? accentAssets?.find((asset) => asset.asset_id === accent?.assetId)
    : undefined;
  const accentSource = accentAsset?.path.startsWith("web/public/")
    ? `/${accentAsset.path.slice("web/public/".length)}`
    : null;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (bus.muted || bus.autoplay === "DENIED") {
      audio.pause();
      return;
    }
    void audio.play().catch(() => undefined);
  }, [bus.autoplay, bus.muted, source]);

  useEffect(() => {
    const audio = accentRef.current;
    if (!audio) return;
    if (bus.muted || bus.autoplay === "DENIED") {
      audio.pause();
      return;
    }
    audio.currentTime = 0;
    void audio.play().catch(() => undefined);
  }, [accent?.token, accentSource, bus.autoplay, bus.muted]);

  return (
    <section className="audio-controls" aria-label="Presentation audio controls">
      <button type="button" aria-pressed={bus.muted} onClick={() => onMutedChange(!bus.muted)}>
        {bus.muted ? "Unmute authored score" : "Mute authored score"}
      </button>
      {bus.autoplay === "DENIED" ? (
        <button type="button" onClick={() => {
          onRequestAudio();
          void audioRef.current?.play().catch(() => undefined);
          void accentRef.current?.play().catch(() => undefined);
        }}>
          Enable authored score
        </button>
      ) : null}
      <p role="status">
        {bus.muted
          ? "Score muted; evidence and room state are unchanged."
          : bus.autoplay === "DENIED"
            ? "Autoplay denied; use the audio button if wanted."
            : accentSource
              ? "Authored event accent enabled over the room master."
              : source
                ? "Authored room master enabled."
              : "Audio permission enabled; an approved room master is not installed."}
      </p>
      {source && bus.movement ? (
        <audio
          ref={audioRef}
          src={source}
          aria-label={`Authored score: ${bus.movement.room_name}`}
          muted={bus.muted}
          preload="none"
          loop
          data-asset-sha256={master?.sha256}
        />
      ) : null}
      {accentSource && accent ? (
        <audio
          key={accent.token}
          ref={accentRef}
          src={accentSource}
          aria-label={`Authored event accent: ${accent.assetId}`}
          muted={bus.muted}
          preload="none"
          data-asset-sha256={accentAsset?.sha256}
        />
      ) : null}
      <small>Audio is presentation-only and cannot unlock a room.</small>
    </section>
  );
}
