import type { ReactNode } from "react";

import type { DomainEventV1 } from "../../lib/schemas/forge";
import type { EvidenceCorpus, ReceiptRecord } from "../../lib/evidence/types";

export function receiptForEvent(
  event: DomainEventV1,
  evidence: EvidenceCorpus,
): ReceiptRecord | null {
  const hash = event.evidence_refs
    .find((reference) => reference.startsWith("receipt:"))
    ?.slice("receipt:".length);
  return hash ? evidence.receipts.find((receipt) => receipt.entry_hash === hash) ?? null : null;
}

export function representativeEvent(
  events: readonly DomainEventV1[],
  shell: number,
): DomainEventV1 | null {
  const kind = shell === 1 ? "run.opened"
    : shell === 2 ? "children.ranked"
      : shell === 3 ? "public.case_passed"
        : shell === 4 ? "hidden.access_consumed"
          : shell === 5 ? "rollback.restored"
            : shell === 6 ? "admission.committed"
              : "manifest.sealed";
  const matches = events.filter((event) => event.event_type === kind);
  return matches.at(-1) ?? null;
}

export function EvidenceFact({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}

export function EventEvidence({ event }: Readonly<{ event: DomainEventV1 | null }>) {
  if (!event) return <p>UNKNOWN — no verified event supports this bench.</p>;
  return (
    <section className="event-evidence" aria-label="Event evidence">
      <dl>
        <EvidenceFact label="Source span">
          <code>{event.source_ref.path}:{event.source_ref.start_line}–{event.source_ref.end_line}</code>
        </EvidenceFact>
        <EvidenceFact label="File SHA-256"><code>{event.source_ref.file_sha256}</code></EvidenceFact>
        <EvidenceFact label="Causal parent"><code>{event.caused_by ?? "GENESIS"}</code></EvidenceFact>
        <EvidenceFact label="Evidence references">
          {event.evidence_refs.length ? event.evidence_refs.join(" · ") : "UNKNOWN"}
        </EvidenceFact>
      </dl>
      <details open>
        <summary>Raw supported event</summary>
        <pre>{JSON.stringify(event, null, 2)}</pre>
      </details>
    </section>
  );
}

export function RawRecord({ label, value }: Readonly<{ label: string; value: unknown }>) {
  return (
    <details open>
      <summary>{label}</summary>
      <pre>{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}
