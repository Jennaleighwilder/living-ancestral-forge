"use client";

import { useState } from "react";

const RECOVERY = ["C", "E", "G"] as const;

export function LockjawRecovery({ busy, onRecover }: Readonly<{
  busy: boolean;
  onRecover: () => void;
}>) {
  const [notes, setNotes] = useState<string[]>([]);
  const complete = notes.join("") === RECOVERY.join("");
  const strike = (note: string) => {
    const expected = RECOVERY[notes.length];
    setNotes(note === expected ? [...notes, note] : note === "C" ? ["C"] : []);
  };
  return (
    <section className="lockjaw-recovery" role="region" aria-label="LOCKJAW recovery">
      <header>
        <span aria-hidden="true">╳</span>
        <div>
          <p>THREE SCARS · MECHANISM SEIZED</p>
          <h3>LOCKJAW</h3>
        </div>
      </header>
      <p>The room remains here. Nothing ahead has been mounted. Strike the declared recovery chord without erasing the ledger.</p>
      <div className="recovery-keys" aria-label="C E G recovery keys">
        {RECOVERY.map((note) => (
          <button key={note} type="button" aria-label={`Strike ${note}`} onClick={() => strike(note)}>
            {note}
          </button>
        ))}
      </div>
      <output aria-live="polite">{notes.length ? notes.join(" — ") : "silence"}</output>
      <button type="button" disabled={!complete || busy} onClick={onRecover}>Release LOCKJAW</button>
    </section>
  );
}
