import type { EvidenceCorpus } from "../../lib/evidence/types";
import { asRecord, asRecords, textValue } from "../../lib/evidence/types";
import {
  resolveRequestedSelection,
  type FieldBookTab,
  type VerifiedRunState,
} from "../../lib/run-store/reducer";
import { selectSelectedEvent } from "../../lib/run-store/selectors";
import { CausalModes, type CausalMode } from "./CausalModes";

export function TraceObservatory({
  state,
  evidence,
  onNavigate,
  onStateChange,
}: Readonly<{
  state: VerifiedRunState;
  evidence: EvidenceCorpus;
  onNavigate?: (tab: FieldBookTab) => void;
  onStateChange?: (state: VerifiedRunState) => void;
}>) {
  const mode: CausalMode = ["Forward", "Reverse", "Lateral", "Recursive"].includes(
    state.selection.causalFocus ?? "",
  ) ? state.selection.causalFocus as CausalMode : "Forward";
  const event = selectSelectedEvent(state);
  if (!event) return <p>No executed source pulse is available until the first event verifies.</p>;
  const eventPulses = evidence.traceBatch.filter((pulse) => pulse.event_id === event.event_id);
  const eventPayload = event.payload as Record<string, unknown>;
  const restoration = event.event_type === "rollback.restored" ? event : [...state.events].reverse().find((candidate) => {
    if (candidate.event_type !== "rollback.restored") return false;
    const payload = candidate.payload as Record<string, unknown>;
    return payload.trial_id === eventPayload.trial_id && payload.child_id === eventPayload.child_id;
  });
  const rollbackPulses = restoration
    ? evidence.traceBatch.filter((pulse) => pulse.event_id === restoration.event_id)
    : [];
  const rankings = asRecords(asRecord(evidence.replayState).rankings);
  const lineage = rankings.find((ranking) => ranking.strategy === "lineage");
  const verifiedPriors = asRecord(lineage?.verified_priors);
  const pulses = mode === "Reverse" ? rollbackPulses : eventPulses;
  const source = evidence.sourceFiles[event.source_ref.path];
  const sourceLines = source?.split("\n").slice(
    event.source_ref.start_line - 1,
    event.source_ref.end_line,
  ).map((line, index) => `${event.source_ref.start_line + index}: ${line}`).join("\n");

  return (
    <div className="instrument-projection trace-observatory">
      <p className="eyebrow">FORWARD · REVERSE · LATERAL · RECURSIVE</p>
      <h2>Trace observatory</h2>
      <p>Executed source pulses remain projections of the immutable trace artifact.</p>
      <CausalModes
        selected={mode}
        onSelect={(nextMode) => onStateChange?.(
          resolveRequestedSelection(state, { causalFocus: nextMode }),
        )}
      />
      <dl>
        <div><dt>Selected source</dt><dd><code>{event.source_ref.path}:{event.source_ref.start_line}–{event.source_ref.end_line}</code></dd></div>
        <div><dt>File SHA-256</dt><dd><code>{event.source_ref.file_sha256}</code></dd></div>
        <div><dt>Event</dt><dd><code>{event.event_id}</code></dd></div>
      </dl>
      <section aria-label="Executed source excerpt">
        <h3>Executed source excerpt</h3>
        {sourceLines ? <pre>{sourceLines}</pre> : <p>UNKNOWN — source body is withheld until the bundle seals.</p>}
      </section>
      {mode === "Forward" ? (
        <section aria-label="Forward execution pulses">
          <h3>Forward execution</h3>
          <p>{eventPulses.length || "UNKNOWN"} bounded opening/closing pulse records for this event.</p>
          {eventPulses.map((pulse) => (
            <code className="trace-pulse" key={pulse.trace_hash}>{pulse.seq} · {pulse.path}:{pulse.line}</code>
          ))}
        </section>
      ) : null}
      {mode === "Reverse" ? (
        <section aria-label="Restoration trace" data-restoration-event={restoration?.event_id ?? "UNKNOWN"}>
          <h3>Reverse restoration</h3>
          <p>Restoration order only; evaluation did not run backward.</p>
          {pulses.map((pulse) => (
            <code className="trace-pulse" key={pulse.trace_hash}>{pulse.seq} · {pulse.path}:{pulse.line}</code>
          ))}
        </section>
      ) : null}
      {mode === "Lateral" ? (
        <section aria-label="Lateral causal links">
          <h3>Lateral custody</h3>
          <p>event → receipt → library follows cross-component evidence without changing the run.</p>
          <code>{event.caused_by ?? "GENESIS"}</code>
          <p>{event.evidence_refs.join(" · ") || "UNKNOWN"}</p>
        </section>
      ) : null}
      {mode === "Recursive" ? (
        <section aria-label="Recursive verified priors">
          <h3>Recursive memory inside this experiment</h3>
          <p>A verified prior can change later lineage ranking; persistent cross-run learning is not claimed.</p>
          {Object.entries(verifiedPriors).map(([family, value]) => (
            <p key={family}><code>{family}</code> · verified prior {textValue(value)}</p>
          ))}
        </section>
      ) : null}
      {onNavigate ? <button type="button" onClick={() => onNavigate("Experiments")}>Compare strategies</button> : null}
    </div>
  );
}
