import type { EvidenceCorpus } from "../../lib/evidence/types";
import { asRecord, asRecords, textValue } from "../../lib/evidence/types";
import type { VerifiedRunState } from "../../lib/run-store/reducer";
import { representativeEvent } from "../evidence/EvidencePrimitives";
import { BenchFrame } from "./BenchFrame";

export function PortableGiftBench({ state, evidence, onSelectClaim }: Readonly<{
  state: VerifiedRunState;
  evidence: EvidenceCorpus;
  onSelectClaim?: (claimId: string) => void;
}>) {
  const event = representativeEvent(state.events, 7);
  const inventoryFiles = asRecords(evidence.sourceInventory.files);
  const anchor = asRecord(evidence.sourceInventory.trace_anchor);
  return (
    <BenchFrame
      name="Portable Gift Forge"
      verb="transfer"
      obligation="Source closure, event chain, receipts, claims, and replay all verify"
      invalid="A bundle without source closure or replay verification remains unsealed."
      event={event}
    >
      <dl>
        <div><dt>Bundle state</dt><dd>{state.lifecycle}</dd></div>
        <div><dt>Inventoried source files</dt><dd>{inventoryFiles.length}</dd></div>
        <div><dt>Trace records</dt><dd>{textValue(anchor.record_count)}</dd></div>
        <div><dt>Supported claims</dt><dd>{evidence.claims.claims.filter((claim) => claim.status === "SUPPORTED").length}</dd></div>
        <div><dt>Replay checksum</dt><dd><code>{evidence.replayState?.checksum ?? "UNKNOWN"}</code></dd></div>
      </dl>
      <section aria-label="Verified claim register">
        <h4>Claim register</h4>
        {evidence.claims.claims.map((claim) => (
          <article key={claim.claim_id}>
            <code>{claim.claim_id}</code>
            <strong>{claim.status}</strong>
            <p>{claim.effect}</p>
            {claim.status === "SUPPORTED" && onSelectClaim ? (
              <button type="button" onClick={() => onSelectClaim(claim.claim_id)}>
                Select this supported claim for a meeting
              </button>
            ) : null}
          </article>
        ))}
      </section>
      <p>Integrity is verified. Origin authenticity is not externally signed in V1.</p>
    </BenchFrame>
  );
}
