import type { FieldBookTab, VerifiedRunState } from "../../lib/run-store/reducer";
import { selectSelectedEvent } from "../../lib/run-store/selectors";
import type { EvidenceCorpus } from "../../lib/evidence/types";
import { EvidenceFact, RawRecord, receiptForEvent } from "./EvidencePrimitives";

export function EvidenceDrawer({
  state,
  evidence,
  onNavigate,
}: Readonly<{
  state: VerifiedRunState;
  evidence: EvidenceCorpus;
  onNavigate?: (tab: FieldBookTab) => void;
}>) {
  const event = selectSelectedEvent(state);
  if (!event) return <p>UNKNOWN — no verified evidence has arrived.</p>;
  const receipt = receiptForEvent(event, evidence);
  return (
    <div className="instrument-projection evidence-projection">
      <p className="eyebrow">ARTIFACT REVERSE</p>
      <h2>Evidence drawer</h2>
      <p>Every displayed fact below is copied from the selected event or its sealed evidence record.</p>
      <dl>
        <EvidenceFact label="Event"><code>{event.event_id}</code></EvidenceFact>
        <EvidenceFact label="Event type">{event.event_type}</EvidenceFact>
        <EvidenceFact label="Causal parent"><code>{event.caused_by ?? "GENESIS"}</code></EvidenceFact>
        <EvidenceFact label="Source span">
          <code>{event.source_ref.path}:{event.source_ref.start_line}–{event.source_ref.end_line}</code>
        </EvidenceFact>
        <EvidenceFact label="File SHA-256"><code>{event.source_ref.file_sha256}</code></EvidenceFact>
        <EvidenceFact label="Evidence references">
          {event.evidence_refs.length ? event.evidence_refs.join(" · ") : "UNKNOWN"}
        </EvidenceFact>
      </dl>
      {receipt ? (
        <section className="joined-record" aria-label="Chained receipt record">
          <p className="eyebrow">RECEIPT #{receipt.seq}</p>
          <h3>Chained receipt</h3>
          <p><code>{receipt.entry_hash}</code></p>
          <RawRecord label="Raw chained receipt" value={receipt} />
        </section>
      ) : <p>Receipt: UNKNOWN — this event carries no receipt reference.</p>}
      <RawRecord label="Raw verified event" value={event} />
      {onNavigate ? (
        <nav className="evidence-path" aria-label="Evidence traversal">
          <button type="button" onClick={() => onNavigate("Trace")}>Open executed source</button>
          <button type="button" onClick={() => onNavigate("Experiments")}>Compare strategies</button>
          <button type="button" onClick={() => onNavigate("Specimen")}>Open specimen</button>
        </nav>
      ) : null}
    </div>
  );
}
