import type { KeyboardEvent } from "react";

import type { FieldBookTab } from "../../lib/run-store/reducer";

export const FIELD_BOOK_TABS = ["Room", "Trace", "Evidence", "Experiments", "Specimen"] as const;

export function FieldBookTabs({
  selected,
  onSelect,
}: Readonly<{ selected: FieldBookTab; onSelect: (tab: FieldBookTab) => void }>) {
  const focusAt = (index: number) => {
    document.getElementById(`field-book-tab-${FIELD_BOOK_TABS[index]}`)?.focus();
  };
  const handleKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let target: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") target = (index + 1) % FIELD_BOOK_TABS.length;
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") target = (index - 1 + FIELD_BOOK_TABS.length) % FIELD_BOOK_TABS.length;
    if (event.key === "Home") target = 0;
    if (event.key === "End") target = FIELD_BOOK_TABS.length - 1;
    if (target !== null) {
      event.preventDefault();
      focusAt(target);
    }
  };
  return (
    <nav className="field-tabs" aria-label="Forge field book">
      <div role="tablist" aria-label="Forge field book">
        {FIELD_BOOK_TABS.map((tab, index) => (
          <button
            id={`field-book-tab-${tab}`}
            key={tab}
            type="button"
            role="tab"
            aria-selected={selected === tab}
            aria-controls={`field-book-panel-${tab}`}
            tabIndex={selected === tab ? 0 : -1}
            onClick={() => onSelect(tab)}
            onKeyDown={(event) => handleKey(event, index)}
          >
            {tab}
          </button>
        ))}
      </div>
    </nav>
  );
}
