import type { EvidenceCorpus } from "../../lib/evidence/types";
import { eventPayload, textValue } from "../../lib/evidence/types";
import type { VerifiedRunState } from "../../lib/run-store/reducer";
import { representativeEvent } from "../evidence/EvidencePrimitives";
import { BenchFrame } from "./BenchFrame";

export function RestorationBench({ state }: Readonly<{ state: VerifiedRunState; evidence: EvidenceCorpus }>) {
  const event = representativeEvent(state.events, 5);
  const payload = event ? eventPayload(event) : {};
  const restored = payload.restored === true && payload.before_sha256 === payload.after_sha256;
  return (
    <BenchFrame
      name="Restoration Chamber"
      verb="restore"
      obligation="Restored hash equals the captured snapshot"
      invalid="A before/after mismatch fails closed."
      event={event}
    >
      <dl>
        <div><dt>Before tree</dt><dd><code>{textValue(payload.before_sha256)}</code></dd></div>
        <div><dt>After tree</dt><dd><code>{textValue(payload.after_sha256)}</code></dd></div>
        <div><dt>Rollback invariant</dt><dd>{restored ? "PASS · exact restoration" : "FAIL CLOSED"}</dd></div>
      </dl>
    </BenchFrame>
  );
}
