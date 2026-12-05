import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MirrorQuestionGate } from "./MirrorQuestionGate";

afterEach(cleanup);

describe("Mirror question gate", () => {
  it("shows the exact question but captures nothing before explicit authorization", () => {
    const authorize = vi.fn();
    const answer = vi.fn();
    render(
      <MirrorQuestionGate
        room={1}
        eventId={`sha256:${"1".repeat(64)}`}
        consentGranted={false}
        onAuthorize={authorize}
        onAnswer={answer}
      />,
    );

    expect(screen.getByText(/What made this person significant to you—instantly or slowly/)).toBeInTheDocument();
    expect(screen.getByLabelText("Room I Mirror answer")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Authorize Mirror observation capture" }));
    expect(authorize).toHaveBeenCalledTimes(1);
    expect(answer).not.toHaveBeenCalled();
  });

  it("binds a sufficiently detailed verbatim answer to the exact room and event", () => {
    const answer = vi.fn();
    const eventId = `sha256:${"2".repeat(64)}`;
    render(
      <MirrorQuestionGate
        room={2}
        eventId={eventId}
        consentGranted
        onAuthorize={() => undefined}
        onAnswer={answer}
      />,
    );

    fireEvent.change(screen.getByLabelText("Room II Mirror answer"), { target: { value: "too short" } });
    fireEvent.click(screen.getByRole("button", { name: "Bind this answer to Room II" }));
    expect(screen.getByRole("alert")).toHaveTextContent("a little more");
    expect(answer).not.toHaveBeenCalled();

    const verbatim = "I offered speed before trust, then asked the tool to repair the uncertainty that speed created.";
    fireEvent.change(screen.getByLabelText("Room II Mirror answer"), { target: { value: verbatim } });
    fireEvent.click(screen.getByRole("button", { name: "Bind this answer to Room II" }));
    expect(answer).toHaveBeenCalledWith({
      room: 2,
      questionId: "unspoken_exchange",
      questionText: "What did you give them without being asked? What did you take from them without permission or full understanding? What part of you was offered before they earned it?",
      answerText: verbatim,
      eventId,
    });
  });

  it("locks an existing answer as an append-only session observation", () => {
    render(
      <MirrorQuestionGate
        room={5}
        eventId={`sha256:${"3".repeat(64)}`}
        consentGranted
        existingAnswer={{
          room: 5,
          questionId: "cycle_recognition",
          questionText: "recorded question",
          answerText: "This exact answer is already bound to the verified room event.",
          eventId: `sha256:${"3".repeat(64)}`,
        }}
        onAuthorize={() => undefined}
        onAnswer={() => undefined}
      />,
    );

    expect(screen.getByText("This exact answer is already bound to the verified room event.")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByText("BOUND IN THIS SESSION")).toBeInTheDocument();
  });
});
