import type { EvidenceCorpus } from "../../lib/evidence/types";
import { asRecord, asRecords, eventPayload, textValue } from "../../lib/evidence/types";
import { selectSelectedEvent } from "../../lib/run-store/selectors";
import type { VerifiedRunState } from "../../lib/run-store/reducer";
import { representativeEvent } from "../evidence/EvidencePrimitives";
import { BenchFrame } from "./BenchFrame";

export function HiddenGateBench({ state, evidence }: Readonly<{ state: VerifiedRunState; evidence: EvidenceCorpus }>) {
  const selected = selectSelectedEvent(state);
  const event = selected?.event_type.startsWith("hidden.") ? selected : representativeEvent(state.events, 4);
  const payload = event ? eventPayload(event) : {};
  const packId = typeof payload.fixture_pack_id === "string" ? payload.fixture_pack_id : null;
  const trialId = typeof payload.trial_id === "string" ? payload.trial_id : null;
  const accessCount = typeof payload.access_count === "number" ? payload.access_count : 0;
  const commitment = asRecord(packId ? evidence.heldoutCommitments[packId] : null);
  const disclosure = asRecord(packId ? evidence.heldoutDisclosure[packId] : null);
  const prepared = evidence.receipts.find((receipt) => {
    return receipt.payload.admission_state === "PREPARED"
      && receipt.payload.task_id === packId
      && state.events.some((candidate) => candidate.event_type === "admission.prepared"
        && eventPayload(candidate).trial_id === trialId
        && eventPayload(candidate).prepared_receipt_hash === receipt.entry_hash);
  });
  const actualByCase = new Map(
    asRecords(asRecord(prepared?.payload.hidden).cases)
      .map((testCase) => [textValue(testCase.case_id), testCase.actual]),
  );
  return (
    <BenchFrame
      name="One-use Hidden Gate"
      verb="generalize"
      obligation="Public suite passed and hidden access changed exactly 0 → 1"
      invalid="A second hidden access is forbidden."
      event={event}
    >
      <dl>
        <div><dt>Fixture pack</dt><dd>{packId ?? "UNKNOWN"}</dd></div>
        <div><dt>Commitment</dt><dd><code>{textValue(commitment.commitment_sha256)}</code></dd></div>
        <div><dt>Observed access</dt><dd>{event ? `0 → ${accessCount}` : "No verified hidden access"}</dd></div>
      </dl>
      {state.lifecycle === "SEALED" ? (
        <div className="case-matrix" aria-label="Sealed hidden disclosure">
          {asRecords(disclosure.fixtures).map((fixture) => {
            const caseId = textValue(fixture.case_id);
            return (
              <p key={caseId}>
                <code>{caseId}</code> · expected {textValue(fixture.expected)} · actual {textValue(actualByCase.get(caseId))}
              </p>
            );
          })}
        </div>
      ) : <p><strong>WITHHELD until bundle seal</strong> · only commitment and aggregate result are visible.</p>}
    </BenchFrame>
  );
}
