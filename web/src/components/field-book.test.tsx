import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { pythonProducedBundle, pythonProducedEvents } from "../lib/schemas/fixtures";
import { referenceEvidence } from "../lib/evidence/reference-evidence";
import {
  acceptEvent,
  createVerifiedRunState,
  rejectRun,
  sealRun,
  type VerifiedRunState,
} from "../lib/run-store/reducer";
import { FieldBook } from "./FieldBook";
import { ErrorBoundary } from "./shared/ErrorBoundary";

let provisional: VerifiedRunState;
let sealed: VerifiedRunState;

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

function ControlledBook({ initial }: { readonly initial: VerifiedRunState }) {
  const [state, setState] = useState(initial);
  return <FieldBook state={state} evidence={referenceEvidence} onStateChange={setState} />;
}

describe("five-tab field book", () => {
  it("invites an asleep room to receive only something it can prove", () => {
    const asleep = createVerifiedRunState({
      runId: pythonProducedEvents[0].run_id,
      cueMapVersion: 1,
    });
    render(<ControlledBook initial={asleep} />);
    expect(screen.getByText("Feed the room something it can prove.")).toBeVisible();
    expect(within(screen.getByRole("status", { name: "Run evidence state" }))
      .getByText("WITHHELD", { exact: true })).toBeVisible();
  });

  it("exposes all five linked projections in keyboard order", () => {
    render(<ControlledBook initial={sealed} />);
    const tabs = within(screen.getByRole("tablist", { name: "Forge field book" })).getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "Room",
      "Trace",
      "Evidence",
      "Experiments",
      "Specimen",
    ]);
    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(tabs[1]).toHaveFocus();
    fireEvent.keyDown(tabs[1], { key: "End" });
    expect(tabs[4]).toHaveFocus();
    fireEvent.keyDown(tabs[4], { key: "Home" });
    expect(tabs[0]).toHaveFocus();
  });

  it("renders seven distinct proof verbs from verified shell obligations", () => {
    render(<ControlledBook initial={sealed} />);
    const cabinet = screen.getByRole("region", { name: "Nested music-box treehouse cabinet" });
    expect(cabinet).toHaveAttribute("data-verified-roots");
    expect(within(cabinet).getByRole("img", { name: /verified lineage roots under the cabinet/ })).toBeVisible();
    const shells = screen.getAllByRole("article", { name: /proof shell/i });
    expect(shells).toHaveLength(7);
    expect(shells.map((shell) => shell.getAttribute("data-research-verb"))).toEqual([
      "declare",
      "match",
      "test",
      "generalize",
      "restore",
      "admit",
      "transfer",
    ]);
    expect(shells.map((shell) => shell.getAttribute("data-mechanism"))).toEqual([
      "seed-latch",
      "twin-sorter",
      "threshold-corridor",
      "spent-key",
      "restore-balance",
      "lineage-press",
      "gift-forge",
    ]);
    expect(shells.every((shell) => within(shell).getByText("OPEN", { exact: true }))).toBe(true);
  });

  it("opens a room shell's matching local bench and keeps it selected across tabs", () => {
    render(<ControlledBook initial={sealed} />);
    fireEvent.click(screen.getByRole("button", { name: "Open Public Corridor bench" }));
    expect(screen.getByRole("tabpanel", { name: "Experiments" })).toBeVisible();
    expect(screen.getByRole("region", { name: "Public Corridor research bench" })).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "Evidence" }));
    fireEvent.click(screen.getByRole("tab", { name: "Experiments" }));
    expect(screen.getByRole("region", { name: "Public Corridor research bench" })).toBeVisible();
  });

  it("hands the exact verified Room I event to the presentation bus when Commission opens", () => {
    const onRoomOpened = vi.fn();
    render(
      <FieldBook
        state={sealed}
        evidence={referenceEvidence}
        onStateChange={() => undefined}
        onRoomOpened={onRoomOpened}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open Commission bench" }));

    const roomOneEvent = pythonProducedEvents.find((event) => event.event_type === "run.opened");
    expect(roomOneEvent).toBeDefined();
    expect(onRoomOpened).toHaveBeenCalledWith(roomOneEvent, roomOneEvent!.seq);
  });

  it("binds the exact Room I Mirror answer to the same verified event without changing the Forge state", () => {
    const onMirrorAnswer = vi.fn();
    const onStateChange = vi.fn();
    render(
      <FieldBook
        state={sealed}
        evidence={referenceEvidence}
        onStateChange={onStateChange}
        mirrorConsent
        mirrorAnswers={{}}
        onMirrorAuthorize={() => undefined}
        onMirrorAnswer={onMirrorAnswer}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open Commission bench" }));
    const verbatim = "The tool became significant when it returned evidence I could inspect instead of asking me to trust its confidence.";
    fireEvent.change(screen.getByLabelText("Room I Mirror answer"), { target: { value: verbatim } });
    fireEvent.click(screen.getByRole("button", { name: "Bind this answer to Room I" }));

    const roomOneEvent = pythonProducedEvents.find((event) => event.event_type === "run.opened");
    expect(onMirrorAnswer).toHaveBeenCalledWith(expect.objectContaining({
      room: 1,
      questionId: "initial_activation",
      answerText: verbatim,
      eventId: roomOneEvent?.event_id,
    }));
    expect(onStateChange).toHaveBeenCalledTimes(1);
  });

  it("preserves the selected verified event when tabs change", () => {
    render(<ControlledBook initial={sealed} />);
    const selected = sealed.selection.eventId;
    fireEvent.click(screen.getByRole("tab", { name: "Trace" }));
    expect(within(screen.getByRole("region", { name: "Selected verified event" }))
      .getByText(selected!, { exact: true })).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "Evidence" }));
    expect(within(screen.getByRole("region", { name: "Selected verified event" }))
      .getByText(selected!, { exact: true })).toBeVisible();
  });

  it.each([
    ["WITHHELD", () => createVerifiedRunState({ runId: pythonProducedEvents[0].run_id, cueMapVersion: 1 })],
    ["PROVISIONAL", () => provisional],
    ["SEALED", () => sealed],
    ["REJECTED", () => rejectRun(provisional, "test fork")],
  ] as const)("renders the exact %s evidence state", (label, state) => {
    render(<ControlledBook initial={state()} />);
    expect(within(screen.getByRole("status", { name: "Run evidence state" }))
      .getByText(label, { exact: true })).toBeVisible();
  });

  it("communicates SCAR and GOLD with text and shape rather than color alone", () => {
    render(<ControlledBook initial={sealed} />);
    expect(screen.getAllByText("SCAR", { exact: true }).length).toBeGreaterThan(0);
    expect(screen.getAllByTestId("scar-notch").length).toBeGreaterThan(0);
    expect(screen.getAllByText("GOLD", { exact: true }).length).toBeGreaterThan(0);
    expect(screen.getAllByTestId("gold-thread").length).toBeGreaterThan(0);
  });

  it("retains raw evidence when a rich projection throws", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    function BrokenProjection(): never {
      throw new Error("broken rich view");
    }
    render(
      <ErrorBoundary rawEvidence={pythonProducedEvents[0]}>
        <BrokenProjection />
      </ErrorBoundary>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Rich view unavailable");
    expect(screen.getByText(/ancestral_program_forge_event\/v1/)).toBeVisible();
    errorSpy.mockRestore();
  });
});
