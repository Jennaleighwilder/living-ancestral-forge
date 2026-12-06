import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FINAL_PROOFS, initialMediaCueRegistry } from "../../lib/media/cue-registry";
import type { FinalProofSelection } from "../../lib/media/playback-machine";
import { pythonProducedEvents } from "../../lib/schemas/fixtures";
import type { DomainEventV1 } from "../../lib/schemas/forge";
import { UnlockTransition } from "./UnlockTransition";

function eventOfType(eventType: string): DomainEventV1 {
  const event = pythonProducedEvents.find((candidate) => candidate.event_type === eventType);
  if (!event) throw new TypeError(`fixture does not contain ${eventType}`);
  return event as unknown as DomainEventV1;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("finale visual proof gate", () => {
  it("shows the four released modular layers but never offers the completed gift while any proof is withheld", async () => {
    const cue = initialMediaCueRegistry.byCueId["portable-gift-assembly"];
    const all = Object.fromEntries(FINAL_PROOFS.map((proof) => [proof, true])) as unknown as FinalProofSelection;
    for (const missing of FINAL_PROOFS) {
      cleanup();
      const fetchMedia = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          schema: "living_ancestral_forge_runtime_media/v1",
          initial_preloads: [],
          assets: [{
            cue_id: cue.cue_id,
            event_type: cue.event_type,
            accessible_event_text: "Completed verified gift.",
            loading: "lazy",
            variants: [{ path: "media/gift/atlas.webp", codec: "webp-atlas", columns: 8, rows: 12, frame_width: 1, frame_height: 1 }],
            poster: "media/gift/poster.webp",
            reduced_stills: ["media/gift/a.webp", "media/gift/b.webp", "media/gift/c.webp"],
            proof_layers: FINAL_PROOFS.map((proof) => ({
              proof,
              path: `media/gift/${proof}.webp`,
              accessible_text: `${proof} released flora layer.`,
            })),
          }],
        }),
      });
      vi.stubGlobal("fetch", fetchMedia);
      render(
        <UnlockTransition
          runId="run-fixture"
          shell={7}
          event={eventOfType(cue.event_type)}
          cue={cue}
          finalProofs={{ ...all, [missing]: false }}
          onDismiss={() => undefined}
        />,
      );
      await waitFor(() => expect(fetchMedia).toHaveBeenCalledTimes(1));
      expect(screen.getByRole("status")).toHaveTextContent("withheld");
      expect(screen.queryByRole("button", { name: "Use authored stills" })).not.toBeInTheDocument();
      expect(screen.getAllByText(/RELEASED|WITHHELD/)).toHaveLength(5);
      await waitFor(() => expect(screen.getAllByRole("img", { name: /released flora layer/ })).toHaveLength(4));
      expect(screen.queryByRole("img", { name: `${missing} released flora layer.` })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Skip authored cue" }));
      expect(screen.getByText("MANIFEST_SEALED")).toBeInTheDocument();
      expect(screen.queryByText("GIFT_VERIFIED")).not.toBeInTheDocument();
    }
  });
});

describe("Room I hero film", () => {
  function roomOneManifest() {
    return {
      schema: "living_ancestral_forge_runtime_media/v1",
      initial_preloads: ["cabinet-wakes"],
      assets: [{
        cue_id: "cabinet-wakes",
        event_type: "run.opened",
        accessible_event_text: "The cabinet wakes around the locked seed 33.",
        loading: "lazy",
        variants: [{
          path: "media/cabinet-wakes/atlas.webp",
          codec: "webp-atlas",
          columns: 6,
          rows: 8,
          frame_width: 16,
          frame_height: 16,
        }],
        hero_film: {
          path: "media/cabinet-wakes/hero-awakening.mp4",
          sha256: "a".repeat(64),
          codec: "h264",
          poster: "media/cabinet-wakes/hero-awakening-poster.webp",
          poster_sha256: "b".repeat(64),
          presentation_only: true,
          evidence_authority: false,
        },
        poster: "media/cabinet-wakes/poster.webp",
        reduced_stills: [
          "media/cabinet-wakes/a.webp",
          "media/cabinet-wakes/b.webp",
          "media/cabinet-wakes/c.webp",
        ],
        proof_layers: [],
      }],
    };
  }

  it("lands on CABINET_AWAKE only when the optional hero film ends", async () => {
    const cue = initialMediaCueRegistry.byCueId["cabinet-wakes"];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => roomOneManifest() }));
    render(
      <UnlockTransition
        runId="run-room-one"
        shell={1}
        event={eventOfType(cue.event_type)}
        cue={cue}
        onDismiss={() => undefined}
      />,
    );

    const film = await screen.findByLabelText("Room I AI-assisted hero film");
    expect(screen.queryByText("CABINET_AWAKE")).not.toBeInTheDocument();
    fireEvent.ended(film);
    expect(await screen.findByText(/cue-completed/)).toBeInTheDocument();
    expect(screen.getByText("CABINET_AWAKE")).toBeInTheDocument();
  });

  it("falls back to the receipted authored atlas when the hero film request fails", async () => {
    const cue = initialMediaCueRegistry.byCueId["cabinet-wakes"];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => roomOneManifest() }));
    render(
      <UnlockTransition
        runId="run-room-one-fallback"
        shell={1}
        event={eventOfType(cue.event_type)}
        cue={cue}
        onDismiss={() => undefined}
      />,
    );

    fireEvent.error(await screen.findByLabelText("Room I AI-assisted hero film"));
    expect(await screen.findByRole("figure", { name: "Authored frame atlas cabinet-wakes" })).toBeInTheDocument();
  });

  it("keeps only the sensory lane withheld until the exact Mirror answer is bound", async () => {
    const cue = initialMediaCueRegistry.byCueId["cabinet-wakes"];
    const event = eventOfType(cue.event_type);
    const fetchMedia = vi.fn().mockResolvedValue({ ok: true, json: async () => roomOneManifest() });
    vi.stubGlobal("fetch", fetchMedia);
    const answer = "The tool became significant when it returned evidence I could inspect instead of asking me to trust its confidence.";
    const { rerender } = render(
      <UnlockTransition
        runId="run-room-one-mirror"
        shell={1}
        event={event}
        cue={cue}
        mirrorConsent
        onMirrorAuthorize={() => undefined}
        onMirrorAnswer={() => undefined}
        onDismiss={() => undefined}
      />,
    );

    expect(screen.getByText(/What made this person significant/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("sensory projection is withheld");
    expect(screen.queryByLabelText("Room I AI-assisted hero film")).not.toBeInTheDocument();
    expect(fetchMedia).not.toHaveBeenCalled();

    rerender(
      <UnlockTransition
        runId="run-room-one-mirror"
        shell={1}
        event={event}
        cue={cue}
        mirrorConsent
        mirrorAnswer={{
          room: 1,
          questionId: "initial_activation",
          questionText: "recorded exact question",
          answerText: answer,
          eventId: event.event_id,
        }}
        onMirrorAuthorize={() => undefined}
        onMirrorAnswer={() => undefined}
        onDismiss={() => undefined}
      />,
    );

    expect(await screen.findByLabelText("Room I AI-assisted hero film")).toBeInTheDocument();
    expect(screen.getByText(answer)).toBeInTheDocument();
  });
});

describe("Room VII Mirror binding", () => {
  it("binds the answer to the verified semantic seal while preserving the raw event for presentation", () => {
    const rawEvent = eventOfType("manifest.sealed");
    const semanticSealEventId = "sha256:4201ac27db9bab812a82aff68f2fe7eb338a033a2c4c68c2cdc207c170a5b422";
    const onAnswer = vi.fn();

    render(
      <UnlockTransition
        runId="run-room-seven-mirror"
        shell={7}
        event={rawEvent}
        cue={null}
        mirrorEventId={semanticSealEventId}
        mirrorConsent
        onMirrorAuthorize={() => undefined}
        onMirrorAnswer={onAnswer}
        onDismiss={() => undefined}
      />,
    );

    expect(screen.getByRole("region", { name: "Room unlock transition" }))
      .toHaveAttribute("data-event-id", rawEvent.event_id);
    fireEvent.change(screen.getByLabelText("Room VII Mirror answer"), {
      target: { value: "The final room changed when the verified evidence remained stable across the different physical storage engines." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Bind this answer to Room VII" }));

    expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ eventId: semanticSealEventId }));
  });
});
