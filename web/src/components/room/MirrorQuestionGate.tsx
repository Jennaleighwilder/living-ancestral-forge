"use client";

import { useState, type FormEvent } from "react";

import type { MirrorSessionAnswer } from "../../lib/mirror/session";
import { roomContract, type RoomNumber } from "./room-contracts";

export function MirrorQuestionGate({
  room,
  eventId,
  consentGranted,
  existingAnswer,
  onAuthorize,
  onAnswer,
}: Readonly<{
  room: RoomNumber;
  eventId: string;
  consentGranted: boolean;
  existingAnswer?: MirrorSessionAnswer;
  onAuthorize: () => void;
  onAnswer: (answer: MirrorSessionAnswer) => void;
}>) {
  const contract = roomContract(room);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const verbatim = answer.trim();
    if (verbatim.split(/\s+/u).filter(Boolean).length < 12) {
      setError("Can you tell me a little more about that?");
      return;
    }
    setError(null);
    onAnswer({
      room,
      questionId: contract.mirrorKey,
      questionText: contract.mirrorQuestion,
      answerText: verbatim,
      eventId,
    });
  };

  return (
    <section className="mirror-question-gate" aria-labelledby={`mirror-question-${room}`} data-mirror-room={room}>
      <header>
        <p>THE MIRROR APERTURE · ROOM {contract.numeral}</p>
        <h3 id={`mirror-question-${room}`}>The room asks about the bond.</h3>
      </header>
      <p className="mirror-subject-key">
        In this instrument, “this person” means the AI or tool you are carrying through the cabinet.
      </p>
      <blockquote>{contract.mirrorQuestion}</blockquote>
      <p className="mirror-boundary">
        The Forge verdict cannot see or change this answer. Authorization here covers observation capture for this run only;
        portable inclusion and AI-to-AI handoff require a separate final approval.
      </p>
      {existingAnswer ? (
        <div className="mirror-answer-seal" role="status">
          <strong>BOUND IN THIS SESSION</strong>
          <blockquote>{existingAnswer.answerText}</blockquote>
          <code>{existingAnswer.eventId}</code>
        </div>
      ) : (
        <form onSubmit={submit}>
          <label>
            <span>Room {contract.numeral} Mirror answer</span>
            <textarea
              aria-label={`Room ${contract.numeral} Mirror answer`}
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
              disabled={!consentGranted}
              rows={5}
            />
          </label>
          {!consentGranted ? (
            <button type="button" onClick={onAuthorize}>Authorize Mirror observation capture</button>
          ) : (
            <button type="submit">Bind this answer to Room {contract.numeral}</button>
          )}
          {error ? <p role="alert">{error}</p> : null}
        </form>
      )}
    </section>
  );
}
