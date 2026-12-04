import type { CounterfactualLauncher, EvidenceCorpus } from "../../lib/evidence/types";
import type { VerifiedRunState } from "../../lib/run-store/reducer";
import { AdmissionBench } from "./AdmissionBench";
import { CommissionBench } from "./CommissionBench";
import { HiddenGateBench } from "./HiddenGateBench";
import { PortableGiftBench } from "./PortableGiftBench";
import { PublicCorridorBench } from "./PublicCorridorBench";
import { RestorationBench } from "./RestorationBench";
import { TwinNurseryBench } from "./TwinNurseryBench";

export function BenchRouter({
  shell,
  state,
  evidence,
  onCounterfactual,
  onSelectClaim,
}: Readonly<{
  shell: number;
  state: VerifiedRunState;
  evidence: EvidenceCorpus;
  onCounterfactual?: CounterfactualLauncher;
  onSelectClaim?: (claimId: string) => void;
}>) {
  const props = { state, evidence };
  if (shell === 1) return <CommissionBench {...props} />;
  if (shell === 2) return <TwinNurseryBench {...props} onCounterfactual={onCounterfactual} />;
  if (shell === 3) return <PublicCorridorBench {...props} />;
  if (shell === 4) return <HiddenGateBench {...props} />;
  if (shell === 5) return <RestorationBench {...props} />;
  if (shell === 6) return <AdmissionBench {...props} />;
  return <PortableGiftBench {...props} onSelectClaim={onSelectClaim} />;
}
