# Creature previsual shotbook

This book controls the Midjourney-to-Grok exploration pass. Generated work is
previsual by default. A generated film may enter the runtime only through a
separate presentation receipt that binds its source and output hashes, marks it
`presentation_only: true`, denies it evidence authority, and preserves the
independently authored fallback. It never becomes an authoritative source frame
or a substitute for the research event.

## Identity lock

The candidate child is one recurring bone-white hare-moth replacement puppet:
three gold bead eyes in a triangle, two long asymmetrical ears, four stable
vellum wings with black veins, narrow paper-clay limbs, and one pearl-tipped
tail. The selected Midjourney identity frame is
`media/stop-motion/preproduction/midjourney/candidate-child-identity-lock-v1.png`.

Every later frame must preserve the actor's countable anatomy. A visually
beautiful result still fails if the eye layout, ear count, wing count, vein map,
limb count, or pearl tail changes.

## Room I — Commission

Research verb: **declare**.

Authoritative transition: `run.opened` records the frozen seed and canonical
request digest before the cabinet can wake.

Previsual motion contract:

1. Hold the selected sleeping frame for 2.0 seconds.
2. Etch one stable, readable `33` into the amber-glass cradle.
3. Twitch the ears once and unfold all four wings in two discrete held poses.
4. Lift the head and open the three gold eyes in their original triangular
   positions.
5. Hold the awake end state for at least 0.8 seconds with a locked camera.

Reject camera travel, anatomy drift, mutable text, new decoration, extra
creatures, liquid morphing, generated sound, or a final frame that cannot hand
cleanly into the Commission room.

### Precision micro-shot method

The full six-second V1 and V2 motion attempts are rejected. Both changed the
locked eye count; both also returned audio despite the silent-video request.
V2 additionally reduced the frame to 688x464. The room therefore advances
through independently gated, screen-legible actions rather than one long
generated motion:

1. etch `33` while the sleeping actor is frozen;
2. wake the actor with a large four-wing opening and head lift;
3. reveal the locked three-eye triangle as the cabinet visibly changes state.

Do not spend generation credit on isolated ear-tip, blink, dust, or lighting
micro-edits that will not register to an audience. Those details may be added
later in practical stop motion or omitted. Paid generations are reserved for
large state changes that carry story or research meaning.

Each action begins from the accepted prior endpoint. A raw generation may be
trimmed, retimed, frozen, or muted only when the edit removes drift and the
manifest records both the raw source and authored derivative. It may not hide
an anatomy failure, invent an unrendered action, or turn generated media into
production media by relabeling it.

The first accepted segment is
`media/stop-motion/preproduction/grok/room-01-etching-microshot-authored-v1.mp4`.
It contains a two-second hold, one clean etching interval, a stable final hold,
and no audio stream. Its status is `PREVISUAL_ACCEPTED`, not production-ready.

The accepted major awakening segment is
`media/stop-motion/preproduction/grok/room-01-major-awakening-authored-v1.mp4`.
Its exact source chain is the accepted Midjourney Room I sleeping still, uploaded
to Grok as the animation source, followed by an authored cut before Grok changes
the creature from the locked three-eye identity to four eyes. The retained beat
lights the gold root circuitry, keeps `33` readable, raises the actor, and opens
exactly four wings. The final pre-eye frame holds through the end and the audio
stream is removed.

This segment does **not** pass the complete awakening contract. It is accepted
only for cabinet illumination and four-wing awakening. The three-eye triangular
reveal is handled as a separate major identity beat sourced from the Midjourney
still that passed the eye, ear, wing, tail, and room gates. That reveal was large
enough to justify a paid generation; isolated twitches, dust, and other invisible
micro-edits are not.

The separate identity reveal now exists at
`media/stop-motion/preproduction/grok/room-01-three-eye-reveal-authored-v1.mp4`.
It was generated in Grok from the accepted Midjourney identity still, not from a
text-only prompt. Across the sampled sequence, the actor retains three gold eyes
in a triangle, two ears, four vellum wings, and one pearl-tipped tail. Grok added
an AAC track against instruction; the authored derivative preserves the full
primary picture stream and removes the audio and attached-picture streams.

The reveal is accepted as a standalone identity beat. Its opening pose did not
match the held endpoint of the cabinet awakening segment, so the final assembly
does not conceal the mismatch under a crossfade. Thirty individually rendered
replacement frames now break the seated endpoint into nine irregular paper
fragments, reassemble the standing three-quarter endpoint, and close on the
exact first frame of the reveal.

The original honest review assembly is
`media/stop-motion/preproduction/grok/room-01-full-review-assembly-v1.mp4`.
It concatenates the three accepted beats with visible hard cuts, normalizes them
to 1152x768, and contains no audio. Its status is `SUPERSEDED_REVIEW_ONLY`. The cut
from the frontal seated awakening endpoint to the standing three-quarter reveal
was deliberately exposed so the bridge could be designed against the evidence.

The repaired Room I film is
`media/stop-motion/preproduction/authored/room-01-collage-bridge-v1/room-01-collage-film-authored-v2.mp4`.
It removes the 1.5-second awakening lead-in that made `33` disappear and then
reappear, inserts the 2.5-second torn-paper replacement bridge, normalizes all
four segments to 1152x768, and contains no audio. The bridge begins on the exact
scaled awakening endpoint and ends on the exact scaled reveal frame; both raw
pixel endpoint pairs match. Its generator and integration checks live in
`scripts/media/build_collage_bridge.py` and `tests/test_collage_bridge.py`.

### Room I hero-film promotion

The promoted Room I presentation film begins from Midjourney job
`6fd13b16-eefc-4414-b98f-bb02b23d381c`, candidate 0. Grok received the room's
research meaning, the creature's witness role, the identity lock, the exact
motion beat, the failed-attempt history, and an invitation to preserve the good
work collaboratively. The first result retained the room and action but grew
five eyes during the head turn, so it remains hashed and rejected.

The follow-up asked Grok to keep the same film and repair only face continuity.
Grok inspected seven frames before regenerating. Review at 0.1, 2.75, 4.75,
and 5.9 seconds confirms three eyes through the turn and ignition, two ears,
four wings, one pearl-tail, a locked cabinet, and readable `33`. The accepted
raw output is
`media/stop-motion/preproduction/grok/room-01-hero-awakening-three-eye-accepted-v2.mp4`.
The runtime export removes Grok's AAC and attached-picture streams and is
`web/public/media/cabinet-wakes/hero-awakening-three-eye-v1.mp4`.

The controlling receipt is
`media-production/presentation-receipts/cabinet-wakes-hero-film-v1.json`. The
runtime plays this film when Room I opens. If it fails or reduced motion is
chosen, the 48-frame authored cut-paper atlas remains the deterministic path to
`CABINET_AWAKE`.

## Selection rule

Generate enough variants to reject drift; do not lower the acceptance gate to
save a generation. A motion test advances only when every identity, scene,
action, and endpoint gate in `previsual-manifest-v1.json` passes on the rendered
file. A passing motion test remains previsual-only unless it also receives the
separate presentation receipt described above. That promotion changes only the
runtime presentation layer; it does not change evidence authority.
