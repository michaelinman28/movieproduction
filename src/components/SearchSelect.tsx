import { useRef, useState } from 'react';
import { PickManyMenu, type PickChoice } from './PickManyMenu';

/**
 * A pick-list for a form when the list is long (accounts, vendors, budget lines): looks
 * like a `.field` select, and a tap opens the list with a search box over it. The choice
 * with id '' is "none". Like a select, the pick is only held in the form until Save.
 */
export function SearchSelect({ value, choices, onChange, disabled, placeholder = '—', id, label }: {
  /** What it picks, for screen readers (the visible label sits beside it). */
  label?: string;
  value: string; choices: PickChoice[]; onChange: (id: string) => void; disabled?: boolean; placeholder?: string; id?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const current = choices.find((c) => c.id === value);
  return (
    <>
      <button ref={ref} id={id} type="button" className="field search-select" disabled={disabled} aria-haspopup="listbox" aria-expanded={!!rect} aria-label={label ? `${label}: ${current?.name ?? placeholder}` : undefined}
        onClick={() => setRect(ref.current?.getBoundingClientRect() ?? null)}>
        <span className={`min-w-0 flex-1 truncate text-left ${current && current.id ? '' : 'text-muted'}`}>{current?.name ?? placeholder}</span>
        <span aria-hidden="true" className="shrink-0 text-muted">▾</span>
      </button>
      {rect && (
        <PickManyMenu single rect={rect} choices={choices} selected={[value]}
          done={(ids) => { setRect(null); ref.current?.focus({ preventScroll: true }); if (ids && ids[0] !== value) onChange(ids[0]); }} />
      )}
    </>
  );
}
