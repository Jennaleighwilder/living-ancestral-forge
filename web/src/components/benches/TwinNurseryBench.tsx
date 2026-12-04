"use client";

import { useState } from "react";

import type { CounterfactualLauncher, EvidenceCorpus } from "../../lib/evidence/types";
import { asRecord, textValue } from "../../lib/evidence/types";
import type { VerifiedRunState } from "../../lib/run-store/reducer";
import { representativeEvent } from "../evidence/EvidencePrimitives";
import { BenchFrame } from "./BenchFrame";

export function TwinNurseryBench({
  state,
  evidence,
  onCounterfactual,
}: Readonly<{
  state: VerifiedRunState;
  evidence: EvidenceCorpus;
  onCounterfactual?: CounterfactualLauncher;
}>) {
  const [forkId, setForkId] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const event = representativeEvent(state.events, 2);
  const controls = asRecord(evidence.report.controls);
  const rows = ["fixed", "random", "lineage"].map((strategy) => ({
    strategy,
    record: asRecord(controls[strategy]),
  }));
  const launch = async () => {
    if (!onCounterfactual || launching) return;
    setLaunching(true);
    try {
      setForkId(await onCounterfactual({
        seed: (evidence.replayState?.request.seed ?? 32) + 1,
        narrative_focus: "lineage",
      }));
    } finally {
      setLaunching(false);
    }
  };
  return (
    <BenchFrame
      name="Twin Nursery"
      verb="match"
      obligation="Candidate and case sets match across fixed, random, and lineage arms"
      invalid="Mismatched candidate or case-set hashes invalidate the comparison."
      event={event}
    >
      <div className="strategy-table" role="table" aria-label="Matched strategy arms">
        {rows.map(({ strategy, record }) => (
          <div role="row" key={strategy}>
            <strong role="cell">{strategy}</strong>
            <span role="cell">candidates <code>{textValue(record.candidate_set_sha256)}</code></span>
            <span role="cell">cases <code>{textValue(record.hidden_case_set_sha256)}</code></span>
            <span role="cell">{textValue(record.trial_count)} trials</span>
          </div>
        ))}
      </div>
      <button type="button" disabled={!onCounterfactual || launching} onClick={() => void launch()}>
        Try this counterfactual
      </button>
      {forkId ? (
        <div className="fork-receipt" role="status">
          <p>New isolated run</p>
          <code>{forkId}</code>
          <p>Inspected run remains {state.runId} · {state.events.length} immutable events</p>
        </div>
      ) : null}
    </BenchFrame>
  );
}
