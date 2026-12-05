import type { WorldProjection } from "../../lib/world/world-state";
import { Creature } from "./Creature";
import { CustodianBeetles } from "./CustodianBeetles";
import { HiddenGateWarden } from "./HiddenGateWarden";
import { ScribeMoth } from "./ScribeMoth";
import { Threadkeeper } from "./Threadkeeper";

export function WorldStage({ world, selectedCreatureId = null, onSelectCreature }: Readonly<{
  world: WorldProjection;
  selectedCreatureId?: string | null;
  onSelectCreature?: (childId: string) => void;
}>) {
  const order = [
    ...world.ranking.filter((childId) => world.creatures[childId]),
    ...Object.keys(world.creatures).filter((childId) => !world.ranking.includes(childId)),
  ];
  return (
    <section className="living-world-stage" aria-label="Verified living world" data-cabinet={world.cabinet}>
      <div className="world-canopy" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
      <header>
        <p className="eyebrow">VERIFIED EVENT WORLD</p>
        <h2>{world.cabinet === "ASLEEP" ? "The cabinet sleeps" : world.cabinet === "SEALED" ? "The cabinet holds a sealed run" : "The cabinet is awake"}</h2>
        <p role="status">{world.lastAccessibleSentence}</p>
      </header>
      <div className="creature-procession" aria-label="Candidate procession">
        {order.map((childId) => (
          <Creature
            key={childId}
            creature={world.creatures[childId]}
            selected={selectedCreatureId === childId}
            onSelect={onSelectCreature}
          />
        ))}
      </div>
      <details className="creature-workings">
        <summary>Open the creatures’ working ledger</summary>
        <div className="semantic-actor-grid">
          <CustodianBeetles beetles={world.beetles} />
          <ScribeMoth moth={world.scribeMoth} />
          <HiddenGateWarden keys={world.warden.keys} />
          <Threadkeeper connections={world.threadkeeper.connections} inheritedFamilies={world.threadkeeper.inheritedFamilies} />
        </div>
        <footer>
          <span>{world.eventCount} verified events projected</span>
          <code>{world.replayChecksum ?? "replay checksum pending"}</code>
        </footer>
      </details>
    </section>
  );
}
