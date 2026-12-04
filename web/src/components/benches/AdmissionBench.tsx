import type { EvidenceCorpus } from "../../lib/evidence/types";
import { eventPayload, textValue } from "../../lib/evidence/types";
import type { VerifiedRunState } from "../../lib/run-store/reducer";
import { representativeEvent, receiptForEvent } from "../evidence/EvidencePrimitives";
import { BenchFrame } from "./BenchFrame";

export function AdmissionBench({ state, evidence }: Readonly<{ state: VerifiedRunState; evidence: EvidenceCorpus }>) {
  const event = representativeEvent(state.events, 6);
  const payload = event ? eventPayload(event) : {};
  const receipt = event ? receiptForEvent(event, evidence) : null;
  const childId = textValue(payload.child_id);
  const edge = state.events.find((candidate) =>
    candidate.event_type === "lineage.edge_created" && eventPayload(candidate).child_id === childId,
  );
  return (
    <BenchFrame
      name="Admission Archive"
      verb="admit"
      obligation="GOLD requires COMMITTED storage plus a lineage edge"
      invalid="GOLD without COMMITTED storage and a lineage edge is forbidden."
      event={event}
    >
      <dl>
        <div><dt>Admission state</dt><dd>{textValue(receipt?.payload.admission_state)}</dd></div>
        <div><dt>Outcome</dt><dd>{textValue(payload.outcome_status)}</dd></div>
        <div><dt>Receipt-chain position</dt><dd>{receipt ? `#${receipt.seq}` : "UNKNOWN"}</dd></div>
        <div><dt>Lineage edge</dt><dd><code>{edge?.event_id ?? "UNKNOWN"}</code></dd></div>
      </dl>
    </BenchFrame>
  );
}
