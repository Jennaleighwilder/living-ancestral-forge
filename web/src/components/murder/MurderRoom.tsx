"use client";

import { ROOM_TUMBLERS } from "../../lib/murder/contracts";
import { roomContract, type RoomNumber } from "../room/room-contracts";
import { TumblerRing } from "./TumblerRing";

const RULE_INSTRUCTIONS = [
  "Preserve the sentence exactly.", "Raise every letter.", "Lower every letter.",
  "Read the sentence backward.", "Turn letters through ROT13.", "Seal the bytes as Base64.",
  "Keep only the vowels.", "Lift the vowels away.", "Sum every ASCII byte.",
  "Cut the CRC-32 mark.", "Cut the SHA-256 mark.", "Count the words.",
  "Count total and non-space characters.", "Measure the UTF-8 bytes.", "Count letters, vowels, and consonants.",
  "Compress spaces into canonical JSON.", "Measure every word.", "Keep first-seen letters.",
  "Sort the unique letters.", "Count digits and punctuation.", "Reverse the word procession.",
  "Set every word in title case.", "Alternate the case inside each word.", "Substitute the leet glyphs.",
  "Keep only consonants.", "Build adjacent word pairs.", "Build adjacent word triples.",
  "Locate the first repeated word.", "Test the letter-only palindrome.", "Parse head, pivot, and tail.",
  "Find the first longest word.", "Measure letters against their reversal.", "Emit the completion marker.",
] as const;

export function MurderRoom({
  room,
  sentence,
  outputs,
  aligned,
  scrambleCommitment,
  busy,
  error,
  onSentenceChange,
  onWind,
  onTurn,
  onSubmit,
}: Readonly<{
  room: RoomNumber;
  sentence: string;
  outputs: readonly string[] | null;
  aligned: ReadonlySet<number>;
  scrambleCommitment: string | null;
  busy: boolean;
  error: string | null;
  onSentenceChange: (sentence: string) => void;
  onWind: () => void;
  onTurn: (label: number) => void;
  onSubmit: () => void;
}>) {
  const contract = roomContract(room);
  const labels = ROOM_TUMBLERS[room];
  return (
    <section
      className="murder-room"
      role="region"
      aria-label={`Murder room ${contract.numeral}: ${contract.name}`}
      data-room={room}
    >
      <header>
        <p>ROOM {contract.numeral} · {contract.verb}</p>
        <h3>{contract.name}</h3>
        <span aria-hidden="true">{contract.sigil}</span>
        <blockquote>{contract.question}</blockquote>
      </header>
      <label className="murder-sentence">
        Sentence in the cylinder
        <textarea
          value={sentence}
          rows={3}
          spellCheck={false}
          disabled={busy}
          onChange={(event) => onSentenceChange(event.currentTarget.value)}
        />
      </label>
      {!outputs ? (
        <button type="button" className="murder-wind" disabled={busy} onClick={onWind}>
          Wind the 33-voice cylinder
        </button>
      ) : (
        <>
          <div className="murder-tumbler-bank" aria-label={`Room ${contract.numeral} tumbler bank`}>
            {labels.map((label) => {
              const correct = outputs[label - 1] ?? "";
              const isAligned = aligned.has(label);
              return (
                <TumblerRing
                  key={label}
                  label={label}
                  instruction={RULE_INSTRUCTIONS[label - 1]}
                  output={isAligned ? correct : `${correct}~`}
                  aligned={isAligned}
                  scrambleCommitment={scrambleCommitment}
                  onTurn={() => onTurn(label)}
                />
              );
            })}
          </div>
          <button
            type="button"
            className="murder-submit"
            disabled={busy}
            onClick={onSubmit}
          >
            Submit Room {contract.numeral} alignment
          </button>
        </>
      )}
      {error ? <p className="murder-error" role="alert">{error}</p> : null}
    </section>
  );
}
