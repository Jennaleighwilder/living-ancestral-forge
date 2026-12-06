"use client";

import type { CSSProperties } from "react";

export function TumblerRing({
  label,
  instruction,
  output,
  aligned,
  scrambleCommitment,
  onTurn,
}: Readonly<{
  label: number;
  instruction: string;
  output: string;
  aligned: boolean;
  scrambleCommitment: string | null;
  onTurn: () => void;
}>) {
  const pair = scrambleCommitment?.slice((label * 2) % 62, ((label * 2) % 62) + 2) ?? "00";
  const scrambleDegrees = Math.round((Number.parseInt(pair, 16) / 255) * 300) - 150;
  const style = { "--scramble-turn": `${scrambleDegrees}deg` } as CSSProperties;
  return (
    <article
      className="murder-tumbler"
      data-aligned={aligned}
      data-scramble-offset={scrambleDegrees}
      style={style}
    >
      <button
        type="button"
        aria-label={`Turn tumbler ${label}`}
        aria-pressed={aligned}
        onClick={onTurn}
      >
        <span aria-hidden="true">{String(label).padStart(2, "0")}</span>
        <i aria-hidden="true" />
      </button>
      <div>
        <strong>VOICE_{String(label).padStart(2, "0")}</strong>
        <p>{instruction}</p>
        <output aria-label={`Tumbler ${label} selected payload`}>{output}</output>
      </div>
    </article>
  );
}
