"use client";

export function Conductor({ ready, busy, verdict, onConduct }: Readonly<{
  ready: boolean;
  busy: boolean;
  verdict?: "SILENCE" | "DISCORD" | "HARMONY" | null;
  onConduct: () => void;
}>) {
  return (
    <section className="murder-conductor" role="region" aria-label="Gate 33 Conductor">
      <div className="conductor-orbit" aria-hidden="true"><i /><i /><i /><span>33</span></div>
      <p>THE SEVENTH ROOM DOES NOT TAKE A CLIENT CLAIM</p>
      <h3>The Conductor</h3>
      <p>Six signed rooms, the Forge chain, five proof layers, the Mirror dossier, and the gift manifest must agree on the server.</p>
      <button type="button" disabled={!ready || busy} onClick={onConduct}>Conduct the sealed chain</button>
      {!ready ? <small>The proof verifier has not admitted the final stack.</small> : null}
      {verdict ? <strong role="status">{verdict}</strong> : null}
    </section>
  );
}
