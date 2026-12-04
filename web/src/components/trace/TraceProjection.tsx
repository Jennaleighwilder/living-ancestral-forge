import type { EvidenceCorpus } from "../../lib/evidence/types";
import type { FieldBookTab, VerifiedRunState } from "../../lib/run-store/reducer";
import { TraceObservatory } from "./TraceObservatory";

export function TraceProjection({ state, evidence, onNavigate, onStateChange }: Readonly<{
  state: VerifiedRunState;
  evidence: EvidenceCorpus;
  onNavigate: (tab: FieldBookTab) => void;
  onStateChange: (state: VerifiedRunState) => void;
}>) {
  return <TraceObservatory state={state} evidence={evidence} onNavigate={onNavigate} onStateChange={onStateChange} />;
}
