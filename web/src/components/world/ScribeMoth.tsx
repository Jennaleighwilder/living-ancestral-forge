import type { ScribeMothProjection } from "../../lib/world/world-state";

export function ScribeMoth({ moth }: Readonly<{ moth: ScribeMothProjection }>) {
  return (
    <section className="semantic-actor scribe-moth" aria-label="Scribe moth" data-lifecycle={moth.lifecycle} data-position={moth.position}>
      <span aria-hidden="true">◜◉◝</span>
      <strong>Scribe moth · {moth.lifecycle}</strong>
      <p>
        {moth.lifecycle === "PREPARED" && "The page is unsealed at the archive threshold."}
        {moth.lifecycle === "COMMITTED" && "The recorded outcome is in the sealed ledger."}
        {moth.lifecycle === "ABORTED" && "The failed receipt remains on the blackened ledge."}
        {moth.lifecycle === "IDLE" && "No admission receipt has reached the archive."}
      </p>
    </section>
  );
}
