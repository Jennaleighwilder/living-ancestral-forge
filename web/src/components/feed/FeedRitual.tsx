"use client";

import { useState, type FormEvent } from "react";

import { FeedRequestV1Schema, type FeedRequestV1 } from "../../lib/schemas/forge";

export function FeedRitual({
  disabled,
  externalError,
  onFeed,
  onUseReplay,
}: Readonly<{
  disabled: boolean;
  externalError: string | null;
  onFeed: (request: FeedRequestV1) => Promise<void>;
  onUseReplay: () => void;
}>) {
  const [seed, setSeed] = useState("33");
  const [strategy, setStrategy] = useState<FeedRequestV1["narrative_focus"]>("lineage");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const numericSeed = Number(seed);
    const parsed = FeedRequestV1Schema.safeParse({ seed: numericSeed, narrative_focus: strategy });
    if (!parsed.success || !Number.isInteger(numericSeed)) {
      setValidationError("Seed must be an integer from 0 to 4294967295.");
      return;
    }
    setValidationError(null);
    setSubmitting(true);
    try {
      await onFeed(parsed.data);
    } finally {
      setSubmitting(false);
    }
  };

  const error = validationError ?? externalError;
  return (
    <section className="feed-cabinet" aria-labelledby="feed-title">
      <div>
        <p className="eyebrow">THE OUTER KEY</p>
        <h2 id="feed-title">Wind the cabinet</h2>
        <p>Place a seed in the first room. The inner mechanism still runs all three matched controls.</p>
      </div>
      <form aria-label="Feed the room" onSubmit={(event) => void submit(event)}>
        <label>
          <span>Seed key</span>
          <input
            name="seed"
            inputMode="numeric"
            value={seed}
            onChange={(event) => setSeed(event.target.value)}
            disabled={disabled || submitting}
          />
        </label>
        <label>
          <span>Ranking lens</span>
          <select
            name="narrative_focus"
            value={strategy}
            onChange={(event) => setStrategy(event.target.value as FeedRequestV1["narrative_focus"])}
            disabled={disabled || submitting}
          >
            <option value="fixed">Fixed</option>
            <option value="random">Random</option>
            <option value="lineage">Verified lineage</option>
          </select>
        </label>
        <label>
          <span>World</span>
          <select name="environment" defaultValue="two-threshold" disabled={disabled || submitting}>
            <option value="two-threshold">Two-threshold state retention · V1</option>
          </select>
        </label>
        <button type="submit" aria-label="Feed the room" disabled={disabled || submitting}>Turn the seed key</button>
      </form>
      <details className="feed-limit">
        <summary>What the outer key permits</summary>
        <p>No executable code · hidden fixtures immutable · visitor results isolated for 24 hours</p>
      </details>
      {error ? (
        <div className="feed-error" role="alert">
          <strong>{externalError ? "Visitor feed declined" : "Invalid feed"}</strong>
          <span>{error}</span>
          {externalError ? <button type="button" onClick={onUseReplay}>Use verified seed-33 replay</button> : null}
        </div>
      ) : null}
    </section>
  );
}
