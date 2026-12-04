import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

/**
 * A button that opens a small list of actions under it (the header's account menu, a page's
 * "More ▾" menu). Tapping outside, pressing Escape or picking an item closes it; arrow keys
 * move between items. Put `MenuItem`s (or links styled with `menu-item`) inside.
 */
export function Menu({ label, button, children, align = 'right', className = '', buttonClass, title, listClass }: {
  /** What a screen reader hears for the button (and its tooltip, unless `title` says otherwise). */
  label: string;
  /** What the button shows; defaults to the label with a ▾. */
  button?: ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  /** Which edge of the button the list lines up with. */
  align?: 'left' | 'right';
  className?: string;
  buttonClass?: string;
  title?: string;
  /** Replaces the list's width and placement classes (e.g. a full-width panel). */
  listClass?: string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); box.current?.querySelector<HTMLElement>('button')?.focus(); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const items = [...(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
      if (!items.length) return;
      e.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLElement);
      items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key);
    // Bring the first item into focus for keyboards, without scrolling the page.
    list.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key); };
  }, [open]);

  return (
    <div ref={box} className={`relative ${className}`}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={id} aria-label={label} title={title ?? label}
        onClick={() => setOpen((o) => !o)}
        className={buttonClass ?? 'btn btn-secondary gap-2'}>
        {button ?? <>{label} <span aria-hidden="true">▾</span></>}
      </button>
      {open && (
        <div ref={list} id={id} role="menu" data-no-back
          // A click on an item (a link or a button) closes the menu once its own action has run.
          onClick={(e) => { if ((e.target as HTMLElement).closest('[role="menuitem"]')) setTimeout(close); }}
          className={`menu-list absolute top-full z-30 mt-1 ${listClass ?? `min-w-56 max-w-[calc(100vw-2rem)] ${align === 'right' ? 'right-0' : 'left-0'}`}`}>
          {typeof children === 'function' ? children(close) : children}
        </div>
      )}
    </div>
  );
}

/** One action in a `Menu`. `danger` colours it red (Delete); `hint` adds a small grey line under it. */
export function MenuItem({ onSelect, children, danger, hint, disabled }: {
  onSelect: () => void; children: ReactNode; danger?: boolean; hint?: ReactNode; disabled?: boolean;
}) {
  return (
    <button type="button" role="menuitem" disabled={disabled} onClick={onSelect}
      className={`menu-item ${danger ? 'text-danger' : ''}`}>
      <span>{children}</span>
      {hint && <span className="block text-xs font-normal text-muted">{hint}</span>}
    </button>
  );
}

/** A thin line between groups of items in a `Menu`. */
export const MenuDivider = () => <div role="separator" className="my-1 border-t border-line" />;
