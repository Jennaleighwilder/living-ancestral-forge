import { describe, expect, it } from "vitest";

import { ROOMS } from "./room-contracts";

describe("seven-room Mirror Dyad lock", () => {
  it("binds one exact Mirror question to every Forge room without replacing the proof question", () => {
    expect(ROOMS).toHaveLength(7);
    expect(ROOMS.map((room) => room.number)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(ROOMS.map((room) => room.mirrorKey)).toEqual([
      "initial_activation",
      "unspoken_exchange",
      "role_lock_pattern",
      "shame_and_salvation",
      "cycle_recognition",
      "unconscious_contract",
      "exit_gate",
    ]);
    expect(ROOMS[0].question).toBe("Can the request be frozen and named?");
    expect(ROOMS[0].mirrorQuestion).toBe(
      "What made this person significant to you—instantly or slowly? Was it comfort? Obsession? Familiarity? Power? Curiosity? Chaos? What was the first moment you felt it begin?",
    );
    expect(ROOMS[6].mirrorQuestion).toContain("what will it cost you long-term?");
  });
});
