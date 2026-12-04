import type { EvidenceCorpus } from "../../lib/evidence/types";
import { asRecord, asRecords, eventPayload, textValue } from "../../lib/evidence/types";
import { selectSelectedEvent } from "../../lib/run-store/selectors";
import type { VerifiedRunState } from "../../lib/run-store/reducer";
import { representativeEvent } from "../evidence/EvidencePrimitives";
import { BenchFrame } from "./BenchFrame";

export function PublicCorridorBench({ state, evidence }: Readonly<{ state: VerifiedRunState; evidence: EvidenceCorpus }>) {
  const selected = selectSelectedEvent(state);
  const event = selected?.event_type.startsWith("public.") ? selected : representativeEvent(state.events, 3);
  const payload = event ? eventPayload(event) : {};
  const preparedEvent = state.events.find((candidate) => {
    const candidatePayload = eventPayload(candidate);
    return candidate.event_type === "admission.prepared"
      && candidatePayload.trial_id === payload.trial_id
      && candidatePayload.child_id === payload.child_id;
  });
  const preparedHash = preparedEvent ? eventPayload(preparedEvent).prepared_receipt_hash : null;
  const prepared = evidence.receipts.find((receipt) => receipt.entry_hash === preparedHash);
  const terminal = evidence.receipts.find(
    (receipt) => receipt.payload.prepared_receipt_hash === prepared?.entry_hash,
  );
  const cases = asRecords(asRecord(prepared?.payload.public).cases);
  return (
    <BenchFrame
      name="Public Corridor"
      verb="test"
      obligation="Every public case has a terminal receipt"
      invalid="A non-terminal public case cannot unlock the corridor."
      event={event}
    >
      <div className="case-matrix" aria-label="Public expected and actual matrix">
        {cases.map((testCase) => (
          <p key={textValue(testCase.case_id)}>
            <code>{textValue(testCase.case_id)}</code> · expected {textValue(testCase.expected)} · actual {textValue(testCase.actual)} · {testCase.passed === true ? "PASS" : "FAIL"}
          </p>
        ))}
      </div>
      <p>Creature <code>{textValue(payload.child_id)}</code></p>
      <p>Prepared receipt <code>{prepared?.entry_hash ?? "UNKNOWN"}</code></p>
      <p>Terminal receipt <code>{terminal?.entry_hash ?? "UNKNOWN"}</code></p>
    </BenchFrame>
  );
}
