import type { CounterfactualLauncher, EvidenceCorpus } from "../../lib/evidence/types";
import { asRecord } from "../../lib/evidence/types";
import {
  resolveRequestedSelection,
  type FieldBookTab,
  type VerifiedRunState,
} from "../../lib/run-store/reducer";
import { selectSelectedShell } from "../../lib/run-store/selectors";
import { BenchRouter } from "../benches/BenchRouter";

const SHELLS = ["Commission", "Twin Nursery", "Public Corridor", "Hidden Gate", "Restoration", "Admission", "Portable Gift"] as const;

export function ExperimentsProjection({ state, evidence, onCounterfactual, onNavigate, onStateChange }: Readonly<{
  state: VerifiedRunState;
  evidence: EvidenceCorpus;
  onCounterfactual?: CounterfactualLauncher;
  onNavigate: (tab: FieldBookTab) => void;
  onStateChange: (state: VerifiedRunState) => void;
}>) {
  const shell = selectSelectedShell(state) ?? 1;
  const controls = asRecord(evidence.report.controls);
  return (
    <div className="instrument-projection experiments-projection">
      <p className="eyebrow">MATCHED CONTROL ARMS</p>
      <h2>Experiments</h2>
      <p>The selected run is inspected read-only. A counterfactual must receive a new run ID.</p>
      <div className="strategy-grid">
        {["fixed", "random", "lineage"].map((strategy) => {
          const record = asRecord(controls[strategy]);
          return (
          <article key={strategy}>
            <h3>{strategy}</h3>
            <strong>{typeof record.trial_count === "number" ? record.trial_count : "?"}</strong>
            <span>sealed trials · matched candidate and hidden-case sets</span>
          </article>
          );
        })}
      </div>
      <nav className="bench-selector" aria-label="Local research benches">
        {SHELLS.map((name, index) => (
          <button
            type="button"
            key={name}
            aria-pressed={shell === index + 1}
            onClick={() => onStateChange(resolveRequestedSelection(state, { shell: index + 1 }))}
          >
            {index + 1}. {name}
          </button>
        ))}
      </nav>
      <BenchRouter
        shell={shell}
        state={state}
        evidence={evidence}
        onCounterfactual={onCounterfactual}
        onSelectClaim={(claimId) => onStateChange(resolveRequestedSelection(state, { claimId }))}
      />
      <button type="button" className="path-button" onClick={() => onNavigate("Specimen")}>Open portable specimen</button>
    </div>
  );
}
