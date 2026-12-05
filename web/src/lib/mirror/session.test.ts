import { describe, expect, it } from "vitest";

import { bindMirrorSessionAnswer, mirrorSessionComplete, type MirrorSessionAnswer } from "./session";

function answer(room: MirrorSessionAnswer["room"]): MirrorSessionAnswer {
  return {
    room,
    questionId: `question-${room}`,
    questionText: `Question ${room}`,
    answerText: `Answer ${room} is long enough to remain an exact verbatim observation in the session.`,
    eventId: `sha256:${String(room).repeat(64)}`,
  };
}

describe("Mirror session ledger", () => {
  it("is append-only per room and idempotent for the exact same observation", () => {
    const first = bindMirrorSessionAnswer({}, answer(1));
    expect(bindMirrorSessionAnswer(first, answer(1))).toBe(first);
    expect(() => bindMirrorSessionAnswer(first, { ...answer(1), answerText: "A rewritten observation is forbidden." }))
      .toThrow(/append-only/);
  });

  it("does not report a complete handoff until all seven room observations exist", () => {
    let ledger = {};
    for (let room = 1; room <= 6; room += 1) ledger = bindMirrorSessionAnswer(ledger, answer(room as MirrorSessionAnswer["room"]));
    expect(mirrorSessionComplete(ledger)).toBe(false);
    expect(mirrorSessionComplete(bindMirrorSessionAnswer(ledger, answer(7)))).toBe(true);
  });
});
