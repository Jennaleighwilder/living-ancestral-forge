import type { ThreadConnection } from "../../lib/world/world-state";

export function Threadkeeper({ connections, inheritedFamilies }: Readonly<{
  connections: readonly ThreadConnection[];
  inheritedFamilies: readonly string[];
}>) {
  return (
    <section className="semantic-actor threadkeeper" aria-label="Threadkeeper">
      <span aria-hidden="true">⌁──◎──⌁</span>
      <strong>Threadkeeper · {connections.length} verified roots</strong>
      {connections.length ? (
        <ul>{connections.map((connection) => (
          <li key={connection.eventId} data-child-id={connection.childId}>
            {connection.parentIds.join(" + ")} → {connection.childId}
          </li>
        ))}</ul>
      ) : <p>No database-accepted lineage edge is connected.</p>}
      <p>Inherited verified memory: {inheritedFamilies.join(", ") || "none"}.</p>
    </section>
  );
}
