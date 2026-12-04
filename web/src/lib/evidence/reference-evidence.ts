import { pythonProducedEvidence, pythonProducedReplayState } from "../schemas/fixtures";
import type { EvidenceCorpus } from "./types";

export const referenceEvidence: EvidenceCorpus = {
  receipts: pythonProducedEvidence.receipts,
  report: pythonProducedEvidence.report,
  claims: pythonProducedEvidence.claims,
  replayState: pythonProducedReplayState,
  sourceInventory: pythonProducedEvidence.source_inventory,
  sourceFiles: pythonProducedEvidence.source_files,
  heldoutCommitments: pythonProducedEvidence.heldout_commitments,
  heldoutDisclosure: pythonProducedEvidence.heldout_disclosure,
  traceBatch: pythonProducedEvidence.trace_batch,
} as unknown as EvidenceCorpus;
