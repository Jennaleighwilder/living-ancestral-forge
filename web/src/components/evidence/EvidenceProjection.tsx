import type { EvidenceCorpus } from "../../lib/evidence/types";
import type { FieldBookTab, VerifiedRunState } from "../../lib/run-store/reducer";
import { EvidenceDrawer } from "./EvidenceDrawer";

export function EvidenceProjection({ state, evidence, onNavigate }: Readonly<{
  state: VerifiedRunState;
  evidence: EvidenceCorpus;
  onNavigate: (tab: FieldBookTab) => void;
}>) {
  return <EvidenceDrawer state={state} evidence={evidence} onNavigate={onNavigate} />;
}
