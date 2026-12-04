import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { beforeAll, describe, expect, it } from "vitest";

import { referenceEvidence } from "../../lib/evidence/reference-evidence";
import { pythonProducedBundle, pythonProducedEvents } from "../../lib/schemas/fixtures";
import {
  acceptEvent,
  createVerifiedRunState,
  resolveRequestedSelection,
  sealRun,
  type VerifiedRunState,
} from "../../lib/run-store/reducer";
import { EvidenceDrawer } from "../evidence/EvidenceDrawer";
import { TraceObservatory } from "../trace/TraceObservatory";
import { BenchRouter } from "./BenchRouter";

let provisional: VerifiedRunState;
let sealed: VerifiedRunState;

function ControlledTrace({ initial }: Readonly<{ initial: VerifiedRunState }>) {
  const [state, setState] = useState(initial);
  return <TraceObservatory state={state} evidence={referenceEvidence} onStateChange={setState} />;
}

beforeAll(async () => {
  provisional = createVerifiedRunState({
    runId: pythonProducedEvents[0].run_id,
    cueMapVersion: 1,
  });
  for (const event of pythonProducedEvents) {
    provisional = await acceptEvent(provisional, event);
  }
  sealed = sealRun(provisional, { valid: true, bundle: pythonProducedBundle });
});

const SHELL_CONTRACTS = [
  {
    shell: 1,
    name: "Commission",
    obligation: "Canonical request digest exists",
    invalid: "A mutable request cannot remain the same declared experiment.",
  },
  {
    shell: 2,
    name: "Twin Nursery",
    obligation: "Candidate and case sets match across fixed, random, and lineage arms",
    invalid: "Mismatched candidate or case-set hashes invalidate the comparison.",
  },
  {
    shell: 3,
    name: "Public Corridor",
    obligation: "Every public case has a terminal receipt",
    invalid: "A non-terminal public case cannot unlock the corridor.",
  },
  {
    shell: 4,
    name: "One-use Hidden Gate",
    obligation: "Public suite passed and hidden access changed exactly 0 → 1",
    invalid: "A second hidden access is forbidden.",
  },
  {
    shell: 5,
    name: "Restoration Chamber",
    obligation: "Restored hash equals the captured snapshot",
    invalid: "A before/after mismatch fails closed.",
  },
  {
    shell: 6,
    name: "Admission Archive",
    obligation: "GOLD requires COMMITTED storage plus a lineage edge",
    invalid: "GOLD without COMMITTED storage and a lineage edge is forbidden.",
  },
  {
    shell: 7,
    name: "Portable Gift Forge",
    obligation: "Source closure, event chain, receipts, claims, and replay all verify",
    invalid: "A bundle without source closure or replay verification remains unsealed.",
  },
] as const;

describe("seven local research benches", () => {
  it.each(SHELL_CONTRACTS)(
    "$name names its proof, inspected source, evidence, and tempting invalid state",
    ({ shell, name, obligation, invalid }) => {
      render(<BenchRouter shell={shell} state={sealed} evidence={referenceEvidence} />);
      const bench = screen.getByRole("region", { name: `${name} research bench` });
      expect(within(bench).getByRole("heading", { name })).toBeVisible();
      expect(within(bench).getByText("Proof obligation").closest("p")).toHaveTextContent(obligation);
      expect(within(bench).getByText(invalid)).toBeVisible();
      expect(within(bench).getByText("Source span")).toBeVisible();
      expect(within(bench).getByText(/src\/ancestral_forge\/.+\.py:\d+–\d+/)).toBeVisible();
      expect(within(bench).getByText("File SHA-256")).toBeVisible();
      expect(within(bench).getByText("Causal parent")).toBeVisible();
      expect(within(bench).getByText("Evidence references")).toBeVisible();
      expect(within(bench).getByText("Raw supported event")).toBeVisible();
      expect(within(bench).getByText(/ancestral_program_forge_event\/v1/)).toBeVisible();
    },
  );

  it("keeps hidden expected and actual values commitment-only until the run seals", () => {
    const { rerender } = render(
      <BenchRouter shell={4} state={provisional} evidence={referenceEvidence} />,
    );
    expect(screen.getByText("WITHHELD until bundle seal")).toBeVisible();
    expect(screen.queryByText("held-middle-true")).not.toBeInTheDocument();
    expect(screen.queryByText(/expected true · actual true/)).not.toBeInTheDocument();

    rerender(<BenchRouter shell={4} state={sealed} evidence={referenceEvidence} />);
    expect(screen.getByText("held-middle-true")).toBeVisible();
    expect(screen.getAllByText(/expected true · actual true/).length).toBeGreaterThan(0);
  });

  it("derives hidden access and fixture identity from the verified prefix", async () => {
    const empty = createVerifiedRunState({
      runId: pythonProducedEvents[0].run_id,
      cueMapVersion: 1,
    });
    const { rerender } = render(
      <BenchRouter shell={4} state={empty} evidence={referenceEvidence} />,
    );
    expect(screen.getByText("No verified hidden access")).toBeVisible();
    expect(screen.queryByText("0 → 1")).not.toBeInTheDocument();

    const firstAccessIndex = pythonProducedEvents.findIndex(
      (event) => event.event_type === "hidden.access_consumed",
    );
    let prefix = empty;
    for (const event of pythonProducedEvents.slice(0, firstAccessIndex + 1)) {
      prefix = await acceptEvent(prefix, event);
    }
    rerender(<BenchRouter shell={4} state={prefix} evidence={referenceEvidence} />);
    expect(screen.getByText("training-controller-20-80")).toBeVisible();
    expect(screen.getByText("0 → 1")).toBeVisible();
  });

  it("joins the public event to the same trial, creature, and terminal receipt", () => {
    const event = [...sealed.events].reverse().find((candidate) => candidate.event_type === "public.case_passed")!;
    const inspected = resolveRequestedSelection(sealed, { eventId: event.event_id });
    render(<BenchRouter shell={3} state={inspected} evidence={referenceEvidence} />);
    const attemptId = (event.payload as Record<string, unknown>).trial_id;
    const childId = (event.payload as Record<string, unknown>).child_id;
    const preparedEvent = sealed.events.find((candidate) =>
      candidate.event_type === "admission.prepared"
      && candidate.payload.trial_id === attemptId
      && candidate.payload.child_id === childId,
    )!;
    const preparedHash = preparedEvent.payload.prepared_receipt_hash;
    const prepared = referenceEvidence.receipts.find((receipt) => receipt.entry_hash === preparedHash)!;
    const terminal = referenceEvidence.receipts.find((receipt) =>
      receipt.payload.prepared_receipt_hash === prepared.entry_hash,
    )!;
    expect(screen.getByText(prepared.entry_hash)).toBeVisible();
    expect(screen.getByText(terminal.entry_hash)).toBeVisible();
    expect(screen.getByText(String(childId))).toBeVisible();
  });

  it("forks a counterfactual into a new run without appending to the inspected run", async () => {
    const originalCount = sealed.events.length;
    const forkId = `sha256:${"f".repeat(64)}`;
    render(
      <BenchRouter
        shell={2}
        state={sealed}
        evidence={referenceEvidence}
        onCounterfactual={async () => forkId}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Try this counterfactual" }));

    expect(await screen.findByText(forkId)).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent(`${originalCount} immutable events`);
    expect(sealed.events).toHaveLength(originalCount);
    expect(sealed.runId).not.toBe(forkId);
  });
});

describe("evidence and causal traversal", () => {
  it("joins a selected admission event to its exact chained receipt and raw record", () => {
    const admission = sealed.events.find((event) => event.event_type === "admission.committed");
    expect(admission).toBeDefined();
    const inspected = {
      ...sealed,
      selection: { ...sealed.selection, eventId: admission!.event_id },
    };
    render(<EvidenceDrawer state={inspected} evidence={referenceEvidence} />);

    expect(screen.getByText(admission!.event_id)).toBeVisible();
    expect(screen.getByText(admission!.source_ref.file_sha256)).toBeVisible();
    expect(screen.getByRole("heading", { name: "Chained receipt" })).toBeVisible();
    expect(screen.getByText(/ancestral_program_forge_admission\/v1/)).toBeVisible();
  });

  it("offers forward, reverse, lateral, and recursive views without calling rollback reverse execution", () => {
    render(<ControlledTrace initial={sealed} />);
    const modes = screen.getByRole("group", { name: "Causal trace modes" });
    for (const mode of ["Forward", "Reverse", "Lateral", "Recursive"]) {
      expect(within(modes).getByRole("button", { name: mode })).toBeVisible();
    }
    fireEvent.click(within(modes).getByRole("button", { name: "Reverse" }));
    expect(screen.getByText("Restoration order only; evaluation did not run backward.")).toBeVisible();
    fireEvent.click(within(modes).getByRole("button", { name: "Lateral" }));
    expect(screen.getByText(/event → receipt → library/)).toBeVisible();
    fireEvent.click(within(modes).getByRole("button", { name: "Recursive" }));
    expect(screen.getByRole("region", { name: "Recursive verified priors" })).toHaveTextContent("verified prior");
  });

  it("shows verified source lines and scopes reverse pulses to the selected restoration", () => {
    const restoration = [...sealed.events].reverse().find(
      (event) => event.event_type === "rollback.restored",
    )!;
    const inspected = resolveRequestedSelection(sealed, { eventId: restoration.event_id });
    render(<ControlledTrace initial={inspected} />);
    expect(screen.getByRole("region", { name: "Executed source excerpt" })).toHaveTextContent(
      "def ",
    );
    fireEvent.click(screen.getByRole("button", { name: "Reverse" }));
    const reverse = screen.getByRole("region", { name: "Restoration trace" });
    expect(reverse).toHaveAttribute("data-restoration-event", restoration.event_id);
    expect(within(reverse).getAllByText(/src\/ancestral_forge\/.+\.py:\d+/).length).toBeGreaterThan(0);
  });
});
