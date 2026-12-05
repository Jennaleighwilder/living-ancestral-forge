import type { RoomNumber } from "../../components/room/room-contracts";

export interface MirrorSessionAnswer {
  readonly room: RoomNumber;
  readonly questionId: string;
  readonly questionText: string;
  readonly answerText: string;
  readonly eventId: string;
}

export type MirrorSessionAnswers = Readonly<Partial<Record<RoomNumber, MirrorSessionAnswer>>>;

export function bindMirrorSessionAnswer(
  current: MirrorSessionAnswers,
  answer: MirrorSessionAnswer,
): MirrorSessionAnswers {
  const existing = current[answer.room];
  if (!existing) return { ...current, [answer.room]: answer };
  if (JSON.stringify(existing) === JSON.stringify(answer)) return current;
  throw new TypeError(`Mirror answer for Room ${answer.room} is append-only`);
}

export function mirrorSessionComplete(answers: MirrorSessionAnswers): boolean {
  return Array.from({ length: 7 }, (_, index) => answers[(index + 1) as RoomNumber]).every(Boolean);
}
