import type { EvidenceCorpus } from "../../lib/evidence/types";
import { eventPayload, textValue } from "../../lib/evidence/types";
import type { VerifiedRunState } from "../../lib/run-store/reducer";
import { representativeEvent } from "../evidence/EvidencePrimitives";
import { BenchFrame } from "./BenchFrame";

export function CommissionBench({ state }: Readonly<{ state: VerifiedRunState; evidence: EvidenceCorpus }>) {
  const event = representativeEvent(state.events, 1);
  const payload = event ? eventPayload(event) : {};
  return (
    <BenchFrame
      name="Commission"
      verb="declare"
      obligation="Canonical request digest exists"
      invalid="A mutable request cannot remain the same declared experiment."
      event={event}
    >
      <dl>
        <div><dt>Seed</dt><dd>{textValue(payload.seed)}</dd></div>
        <div><dt>Environment freeze</dt><dd>{textValue(payload.environment_id)}</dd></div>
        <div><dt>Request digest</dt><dd><code>{textValue(payload.request_sha256)}</code></dd></div>
        <div><dt>Declared limit</dt><dd>Bounded feed schema; no executable visitor code.</dd></div>
      </dl>
    </BenchFrame>
  );
}
