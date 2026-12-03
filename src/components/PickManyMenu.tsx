import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';

/** A choice in the list. `group` starts a heading (Vendors, People…) above it; `indent` nests it;
 * `note` shows small at the right (e.g. "$40 left"), styled with `noteClass`. */
export interface PickChoice { id: string; name: string; group?: string; indent?: boolean; note?: string; noteClass?: string }

export interface PickManyOpen {
  /** The cell's place on screen, to open under (or above) it. */
  rect: DOMRect;
  choices: PickChoice[];
  selected: string[];
  /** Pick one: a search box over the list, and tapping a choice picks it and closes. */
  single?: boolean;
  /** Called once when it closes: the picked ids, or null when cancelled. */
  done: (ids: string[] | null) => void;
}

/**
 * The dropdown of tick boxes for a table cell that holds several picks (LatticeGrid's
 * `pickMany` columns). Ticks are kept until it closes: Done, Enter, a click outside or
 * scrolling saves; Escape cancels.
 */
export function PickManyMenu({ rect, choices, selected, done, single }: PickManyOpen) {
  if (single) return <PickOneMenu rect={rect} choices={choices} selected={selected} done={done} />;
  return <PickManyList rect={rect} choices={choices} selected={selected} done={done} />;
}

/** Where the menu goes: under the box, or above it when there's more room there. */
function placeMenu(rect: DOMRect, minWidth = 220): CSSProperties {
  const gap = 4;
  const below = window.innerHeight - rect.bottom - gap * 2;
  const above = rect.top - gap * 2;
  const up = below < 200 && above > below;
  const width = Math.min(Math.max(rect.width, minWidth), window.innerWidth - 16);
  return {
    position: 'fixed', left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)), width,
    ...(up ? { bottom: window.innerHeight - rect.top + gap } : { top: rect.bottom + gap }),
    maxHeight: Math.min(360, Math.max(up ? above : below, 160)),
  };
}

/** Closes on a tap outside (`onOutside`). Not on scrolling or resizing: on phones the
 * keyboard opening for the search box does both. */
function useCloseOutside(boxRef: React.RefObject<HTMLDivElement | null>, onOutside: () => void) {
  useEffect(() => {
    const outside = (e: Event) => { if (!boxRef.current?.contains(e.target as Node)) onOutside(); };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * Pick one from a long list: type to narrow it (by any word of the name or its group),
 * tap a choice (or arrow down and Enter) to pick it. Escape or a tap outside cancels.
 */
function PickOneMenu({ rect, choices, selected, done }: Omit<PickManyOpen, 'single'>) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const closed = useRef(false);
  const close = (ids: string[] | null) => {
    if (closed.current) return;
    closed.current = true;
    done(ids);
  };
  useCloseOutside(boxRef, () => close(null));
  // Touch screens don't open the keyboard straight away (it would cover the list); tap the box to type.
  useEffect(() => { if (!window.matchMedia('(pointer: coarse)').matches) boxRef.current?.querySelector('input')?.focus({ preventScroll: true }); }, []);

  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = choices.filter((c) => words.every((w) => `${c.name} ${c.group ?? ''}`.toLowerCase().includes(w)));
  useEffect(() => { setActive(0); }, [q]);
  useEffect(() => { listRef.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' }); }, [active]);
  // Headings show above the first shown choice of each group.
  let lastGroup: string | undefined;

  return createPortal(
    <div ref={boxRef} className="tag-menu flex flex-col" style={placeMenu(rect, 260)} role="dialog" aria-label="Pick one"
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.preventDefault(); close(null); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, shown.length - 1)); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
        else if (e.key === 'Enter') { e.preventDefault(); if (shown[active]) close([shown[active].id]); }
      }}>
      <input className="field mb-1" type="search" placeholder="Type to search…" aria-label="Search the list" value={q}
        onChange={(e) => setQ(e.target.value)} />
      <div ref={listRef} className="min-h-0 flex-1 overflow-auto" role="listbox">
        {shown.length ? shown.map((c, i) => {
          const heading = c.group && c.group !== lastGroup ? c.group : null;
          lastGroup = c.group;
          const on = selected.includes(c.id);
          return (
            <div key={c.id || '__none'}>
              {heading && <p className="px-3 pt-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted">{heading}</p>}
              <button type="button" role="option" aria-selected={on} data-i={i}
                className={`tag-option flex min-h-11 w-full items-center gap-2 text-left ${c.indent ? 'pl-7' : ''} ${i === active ? 'tag-option-active' : ''} ${on ? 'font-semibold' : ''}`}
                onMouseEnter={() => setActive(i)} onClick={() => close([c.id])}>
                <span className="min-w-0 flex-1">{on ? '✓ ' : ''}{c.name}</span>
                {c.note && <span className={`shrink-0 text-sm ${c.noteClass || 'text-muted font-normal'}`}>{c.note}</span>}
              </button>
            </div>
          );
        }) : <p className="hint p-2">Nothing matches “{q.trim()}”.</p>}
      </div>
    </div>,
    document.body,
  );
}

function PickManyList({ rect, choices, selected, done }: Omit<PickManyOpen, 'single'>) {
  const [picked, setPicked] = useState(selected);
  const pickedRef = useRef(picked);
  pickedRef.current = picked;
  const boxRef = useRef<HTMLDivElement>(null);
  const closed = useRef(false);
  const close = (save: boolean) => {
    if (closed.current) return;
    closed.current = true;
    done(save ? pickedRef.current : null);
  };

  useEffect(() => {
    boxRef.current?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
    const outside = (e: Event) => { if (!boxRef.current?.contains(e.target as Node)) close(true); };
    const scrolled = (e: Event) => { if (!boxRef.current?.contains(e.target as Node)) close(true); };
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', () => close(true), { once: true });
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('scroll', scrolled, true);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const gap = 4;
  const below = window.innerHeight - rect.bottom - gap * 2;
  const above = rect.top - gap * 2;
  const up = below < 200 && above > below;
  const width = Math.min(Math.max(rect.width, 220), window.innerWidth - 16);
  const style: CSSProperties = {
    position: 'fixed', left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)), width,
    ...(up ? { bottom: window.innerHeight - rect.top + gap } : { top: rect.bottom + gap }),
    maxHeight: Math.min(320, Math.max(up ? above : below, 140)),
  };

  return createPortal(
    <div ref={boxRef} className="tag-menu flex flex-col" style={style} role="dialog" aria-label="Pick one or more"
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.preventDefault(); close(false); }
        else if (e.key === 'Enter') { e.preventDefault(); close(true); }
      }}>
      <div className="min-h-0 flex-1 overflow-auto">
        {choices.length ? choices.map((c) => (
          <label key={c.id} className="check tag-option min-h-11">
            <input type="checkbox" checked={picked.includes(c.id)}
              onChange={(e) => setPicked((p) => (e.target.checked ? [...p, c.id] : p.filter((id) => id !== c.id)))} />
            {c.name}
          </label>
        )) : <p className="hint p-2">Nothing to pick yet.</p>}
      </div>
      <div className="flex gap-2 border-t border-line p-1 pt-2">
        <button type="button" className="btn flex-1" onClick={() => close(true)}>Done</button>
        <button type="button" className="btn btn-secondary" onClick={() => close(false)}>Cancel</button>
      </div>
    </div>,
    document.body,
  );
}
