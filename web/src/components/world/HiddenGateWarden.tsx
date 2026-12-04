import type { WardenKeyProjection } from "../../lib/world/world-state";

export function HiddenGateWarden({ keys }: Readonly<{ keys: Readonly<Record<string, WardenKeyProjection>> }>) {
  const entries = Object.values(keys);
  return (
    <section className="semantic-actor hidden-warden" aria-label="Hidden-gate warden">
      <span aria-hidden="true">⌬</span>
      <strong>Hidden-gate warden</strong>
      <ul>
        {entries.length ? entries.map((key) => (
          <li key={key.trialId} data-consumed={key.consumed}>
            {key.childId}: {key.available ? "one-use key ready" : key.consumed ? "key consumed" : "key withheld"}
          </li>
        )) : <li>No public suite has earned a hidden key.</li>}
      </ul>
    </section>
  );
}
