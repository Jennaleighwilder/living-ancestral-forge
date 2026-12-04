export const MUTATION_FAMILIES = [
  "high_threshold_only",
  "low_threshold_only",
  "ordered_threshold_state_retention",
  "inverted_state_retention",
  "always_retain",
] as const;

export type MutationFamily = (typeof MUTATION_FAMILIES)[number];

export interface CreatureAnatomy {
  readonly token: string;
  readonly organ: "ear-geometry" | "tail-filament" | "wing-vein" | "eye-arrangement";
  readonly description: string;
}

const ANATOMY: Readonly<Record<MutationFamily, CreatureAnatomy>> = {
  high_threshold_only: {
    token: "ears-high-threshold",
    organ: "ear-geometry",
    description: "paired high-set threshold ears",
  },
  low_threshold_only: {
    token: "tail-low-threshold",
    organ: "tail-filament",
    description: "one low-hook tail filament",
  },
  ordered_threshold_state_retention: {
    token: "wings-ordered-memory",
    organ: "wing-vein",
    description: "two ordered memory veins",
  },
  inverted_state_retention: {
    token: "eyes-inverted-memory",
    organ: "eye-arrangement",
    description: "one mirrored inverted eye pair",
  },
  always_retain: {
    token: "ears-retention-loop",
    organ: "ear-geometry",
    description: "closed-loop retention ears",
  },
};

export function isMutationFamily(value: string): value is MutationFamily {
  return Object.hasOwn(ANATOMY, value);
}

export function anatomyForFamily(family: string): CreatureAnatomy {
  if (!isMutationFamily(family)) {
    throw new TypeError(`unknown mutation family ${family}`);
  }
  return ANATOMY[family];
}
