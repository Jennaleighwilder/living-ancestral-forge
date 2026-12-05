import type { DomainEventV1 } from "../../lib/schemas/forge";
import { roomContract, type RoomNumber } from "./room-contracts";

function payload(event: DomainEventV1): Record<string, unknown> {
  return event.payload as Record<string, unknown>;
}

function text(value: unknown, fallback = "not admitted by this event"): string {
  if (typeof value === "string" && value.length) return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return fallback;
}

function strings(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function CommissionMechanism({ event }: Readonly<{ event: DomainEventV1 }>) {
  const evidence = payload(event);
  return (
    <div className="mechanism-stage seed-latch-stage">
      <div className="seed-dial" aria-label={`Locked seed ${text(evidence.seed)}`}>
        <span aria-hidden="true">✦</span>
        <strong>{text(evidence.seed, "—")}</strong>
      </div>
      <div className="mechanism-ledger">
        <span>request</span>
        <code>{text(evidence.request_sha256)}</code>
        <span>environment</span>
        <code>{text(evidence.environment_id)}</code>
      </div>
    </div>
  );
}

function TwinSorterMechanism({ event }: Readonly<{ event: DomainEventV1 }>) {
  const evidence = payload(event);
  const childIds = strings(evidence.child_ids);
  return (
    <div className="mechanism-stage twin-sorter-stage">
      <div className="twin-inspectors" aria-hidden="true"><span>◖</span><i /><span>◗</span></div>
      <p>{text(evidence.strategy)} order · seed {text(evidence.seed)}</p>
      <ol aria-label="Verified candidate order" className="candidate-order-rail">
        {childIds.map((childId, index) => (
          <li key={childId}><span>{index + 1}</span><code>{childId}</code></li>
        ))}
      </ol>
    </div>
  );
}

function PublicCorridorMechanism({ event }: Readonly<{ event: DomainEventV1 }>) {
  const evidence = payload(event);
  const expected = text(evidence.expected);
  const actual = text(evidence.actual);
  return (
    <div className="mechanism-stage threshold-corridor-stage">
      <div className="threshold-track" aria-label={`Expected ${expected}; actual ${actual}`}>
        <span><small>EXPECTED</small><strong>{expected}</strong></span>
        <i aria-hidden="true" />
        <span><small>ACTUAL</small><strong>{actual}</strong></span>
      </div>
      <p><code>{text(evidence.case_id)}</code></p>
      <strong>{expected === actual ? "AGREEMENT RECORDED" : "SCAR RECORDED"}</strong>
    </div>
  );
}

function SpentKeyMechanism({ event }: Readonly<{ event: DomainEventV1 }>) {
  const evidence = payload(event);
  return (
    <div className="mechanism-stage spent-key-stage">
      <div className="spent-key" aria-hidden="true"><span>◇</span><i /><b>×</b></div>
      <strong>0 → {text(evidence.access_count, "?")} access</strong>
      <p>commitment <code>{text(evidence.heldout_commitment_sha256)}</code></p>
    </div>
  );
}

function RestoreBalanceMechanism({ event }: Readonly<{ event: DomainEventV1 }>) {
  const evidence = payload(event);
  const before = text(evidence.before_sha256);
  const after = text(evidence.after_sha256);
  const exact = evidence.restored === true && before === after;
  return (
    <div className="mechanism-stage restore-balance-stage">
      <div className="balance-beam" aria-hidden="true"><span /><i /><span /></div>
      <div className="hash-pan"><small>BEFORE</small><code>{before}</code></div>
      <div className="hash-pan"><small>AFTER</small><code>{after}</code></div>
      <strong>{exact ? "EXACT RESTORE" : "RESTORE WITHHELD"}</strong>
    </div>
  );
}

function LineagePressMechanism({ event }: Readonly<{ event: DomainEventV1 }>) {
  const evidence = payload(event);
  const parents = strings(evidence.parent_ids);
  return (
    <div className="mechanism-stage lineage-press-stage">
      <div className="lineage-roots">
        <div>{parents.map((parent) => <code key={parent}>{parent}</code>)}</div>
        <span aria-hidden="true">↓</span>
        <strong><code>{text(evidence.child_id)}</code></strong>
      </div>
      <p>edge <code>{text(evidence.edge_hash)}</code></p>
    </div>
  );
}

function GiftForgeMechanism({ event }: Readonly<{ event: DomainEventV1 }>) {
  const evidence = payload(event);
  return (
    <div className="mechanism-stage gift-forge-stage">
      <div className="proof-flora" aria-hidden="true">
        {Array.from({ length: 5 }, (_, index) => <span key={index}>✤</span>)}
      </div>
      <strong>SEALED SPECIMEN</strong>
      <p>manifest <code>{text(evidence.manifest_sha256)}</code></p>
      <p>receipt head <code>{text(evidence.receipt_chain_head)}</code></p>
    </div>
  );
}

const MECHANISMS = {
  1: CommissionMechanism,
  2: TwinSorterMechanism,
  3: PublicCorridorMechanism,
  4: SpentKeyMechanism,
  5: RestoreBalanceMechanism,
  6: LineagePressMechanism,
  7: GiftForgeMechanism,
} as const;

export function RoomMechanism({ shell, event }: Readonly<{
  shell: RoomNumber;
  event: DomainEventV1;
}>) {
  const room = roomContract(shell);
  const Mechanism = MECHANISMS[shell];
  return (
    <section
      className={`room-mechanism room-mechanism--${room.mechanism}`}
      role="region"
      aria-label={`${room.name} verified mechanism`}
      data-room={shell}
      data-mechanism={room.mechanism}
      data-event-id={event.event_id}
    >
      <header>
        <p>ROOM {room.numeral} · {room.verb}</p>
        <h2>{room.name}</h2>
        <code>{event.event_type}</code>
      </header>
      <Mechanism event={event} />
      <footer>
        <span>{room.action}</span>
        <code>{event.event_id}</code>
      </footer>
    </section>
  );
}
