export type CausalMode = "Forward" | "Reverse" | "Lateral" | "Recursive";

export function CausalModes({
  selected,
  onSelect,
}: Readonly<{ selected: CausalMode; onSelect: (mode: CausalMode) => void }>) {
  const modes: readonly CausalMode[] = ["Forward", "Reverse", "Lateral", "Recursive"];
  return (
    <div className="causal-modes" role="group" aria-label="Causal trace modes">
      {modes.map((mode) => (
        <button
          type="button"
          key={mode}
          aria-pressed={selected === mode}
          onClick={() => onSelect(mode)}
        >
          {mode}
        </button>
      ))}
    </div>
  );
}
