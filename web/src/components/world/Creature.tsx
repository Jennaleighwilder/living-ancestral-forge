import type { CreatureProjection } from "../../lib/world/world-state";

function statusDecoration(creature: CreatureProjection) {
  if (creature.status === "SCAR") {
    return <path d="M42 25l8 8-7 10 9 8" className="creature-scar-notch" aria-hidden="true" />;
  }
  if (creature.status === "GOLD") {
    return <path d="M48 44c18 3 27 15 34 28" className="creature-gold-thread" aria-hidden="true" />;
  }
  return <circle cx="48" cy="39" r="4" className="creature-candidate-light" aria-hidden="true" />;
}

function anatomyDecoration(creature: CreatureProjection) {
  switch (creature.anatomy.organ) {
    case "ear-geometry":
      return <path d="M35 24L30 5l13 16M58 24L66 5 53 21" className="creature-anatomy-mark" aria-hidden="true" />;
    case "tail-filament":
      return <path d="M67 54c19 2 18 17 5 20" className="creature-anatomy-mark" aria-hidden="true" />;
    case "wing-vein":
      return <path d="M34 38L12 26l9 25 13-6M61 38l22-12-9 25-13-6" className="creature-anatomy-mark" aria-hidden="true" />;
    case "eye-arrangement":
      return <><circle cx="41" cy="33" r="2" /><circle cx="55" cy="33" r="2" /><circle cx="48" cy="28" r="2" /></>;
  }
}

export function Creature({ creature, selected = false, onSelect }: Readonly<{
  creature: CreatureProjection;
  selected?: boolean;
  onSelect?: (childId: string) => void;
}>) {
  const label = `${creature.status} candidate ${creature.childId}; ${creature.anatomy.description}`;
  const drawing = (
    <svg
      viewBox="0 0 96 84"
      role="img"
      aria-label={label}
      data-anatomy={creature.anatomy.token}
      data-status={creature.status}
      data-alive="true"
      className={`world-creature world-creature--${creature.status.toLowerCase()}`}
    >
      <path d="M31 30c3-12 31-12 34 0 8 10 7 27-2 34-8 7-22 7-30 0-9-7-10-24-2-34z" className="creature-body" />
      {anatomyDecoration(creature)}
      {statusDecoration(creature)}
      <title>{label}</title>
    </svg>
  );
  if (!onSelect) return <figure aria-current={selected || undefined}>{drawing}<figcaption>{creature.status}</figcaption></figure>;
  return (
    <button type="button" aria-pressed={selected} aria-label={`Inspect ${label}`} onClick={() => onSelect(creature.childId)}>
      {drawing}
      <span>{creature.status}</span>
    </button>
  );
}
