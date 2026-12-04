"use client";

import { useEffect, useState } from "react";

import type { EvidenceCorpus } from "../../lib/evidence/types";
import type { VerifiedRunState } from "../../lib/run-store/reducer";
import { buildPublicRunUrl, buildResearchMailto } from "../../lib/meeting/mailto";

const SUBJECT = "Living Ancestral Forge research walkthrough";

export function ResearchWalkthroughLink({
  state,
  evidence,
}: Readonly<{ state: VerifiedRunState; evidence: EvidenceCorpus }>) {
  const [publicRunUrl, setPublicRunUrl] = useState("");
  useEffect(() => {
    setPublicRunUrl(buildPublicRunUrl({
      origin: window.location.origin,
      pathname: window.location.pathname,
      runId: state.runId,
    }));
  }, [state.runId]);
  const selected = state.selection.claimId
    ? evidence.claims.claims.find(
      (claim) => claim.claim_id === state.selection.claimId && claim.status === "SUPPORTED",
    )
    : evidence.claims.claims.find((claim) => claim.status === "SUPPORTED");
  if (state.lifecycle !== "SEALED" || !selected || !publicRunUrl) return null;
  const href = buildResearchMailto({
    publicRunUrl,
    runId: state.runId,
    supportedClaim: `${selected.claim_id} — ${selected.effect}`,
    meetingSubject: SUBJECT,
  });
  return (
    <aside className="walkthrough-handoff" aria-label="Research walkthrough handoff">
      <p className="eyebrow">AFTER THE PROOF</p>
      <h2>Walk through the machinery with us.</h2>
      <p>Causal visualization, evidence custody, bounded evolutionary search, and adaptation to another system.</p>
      <a href={href}>Request a research walkthrough</a>
      <small>No form data is stored by this handoff. Your mail client opens for your review.</small>
    </aside>
  );
}
