import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { Icon, type IconName } from '../Icon';
import { useShellNav } from '../../lib/shellNav';
import { useDraggableFab } from '../../lib/dragFab';

const ADDS: { page: string; label: string; icon: IconName }[] = [
  { page: 'tasks', label: 'Task', icon: 'checklist' },
  { page: 'scenes', label: 'Scene', icon: 'movie' },
  { page: 'characters', label: 'Character', icon: 'theater_comedy' },
  { page: 'elements', label: 'Element', icon: 'category' },
  { page: 'shoot-days', label: 'Shoot day', icon: 'calendar_month' },
  { page: 'locations', label: 'Location', icon: 'location_on' },
  { page: 'team', label: 'Person on the team', icon: 'person_add' },
  { page: 'journal', label: 'Journal entry', icon: 'menu_book' },
  { page: 'spending', label: 'Expense', icon: 'receipt_long' },
];

/**
 * Quick add (the + at the top of the nav rail, and the floating "Quick add" on the Overview):
 * one list of everything you can add to the project. Each opens its page with its blank
 * New form open, the same as that page's own New button.
 */
export function QuickAdd({ variant }: { variant: 'rail' | 'fab' }) {
  const [open, setOpen] = useState(false);
  const fab = useDraggableFab();
  const nav = useShellNav();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const base = pathname.match(/^\/projects\/[^/]+/)?.[0];
  useEffect(() => { setOpen(false); }, [pathname]);
  if (!base || !nav) return null;
  // Notes and Activity only gather what's written elsewhere: nothing is added there, so no +.
  if (/^\/projects\/[^/]+\/(notes|activity)(\/|$)/.test(pathname)) return null;
  // Only what this person can reach (Spending only with budget access, and so on).
  const reachable = new Set(nav.hubs.flatMap((h) => h.pages.map((p) => p.to)));
  const adds = ADDS.filter((a) => reachable.has(`${base}/${a.page}`));
  return (
    <>
      {variant === 'rail' ? (
        <button type="button" className="rail-fab" onClick={() => setOpen(true)} aria-label="Quick add" title="Add to this project"><Icon name="add" /></button>
      ) : (
        <button type="button" className="fab no-print" onClick={() => setOpen(true)} {...fab}><Icon name="add" />Quick add</button>
      )}
      {open && (
        <AddDialog title={`Add to ${nav.title}`} hint="Everything opens its form, ready to fill in." onClose={() => setOpen(false)}
          items={adds.map((a) => ({ key: a.page, label: a.label, icon: a.icon, go: () => navigate(`${base}/${a.page}?add=1`) }))} />
      )}
    </>
  );
}

/**
 * A short list of things to add, in a dialog (Quick add, the Budget's Add): each row has an
 * icon, a name and an optional line under it; a pick closes it and runs that row's `go`.
 * Closes on Cancel, a tap outside or Escape. Rendered on <body> so no parent's stacking
 * context (the nav rail is z-20, under the z-25 header) can put it behind the header.
 */
export function AddDialog({ title, hint, items, onClose }: {
  title: string; hint?: string; onClose: () => void;
  items: { key: string; label: string; sub?: string; icon: IconName; go: () => void }[];
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-40 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative flex max-h-[90vh] w-full max-w-md flex-col gap-2 overflow-y-auto rounded-[28px] bg-surface-high p-6 shadow-[var(--shadow-3)]">
        <h2 className="mb-0 text-2xl font-normal">{title}</h2>
        {hint && <p className="text-sm text-muted">{hint}</p>}
        <ul className="ov-list quick-add-list">
          {items.map((a) => (
            <li key={a.key}>
              <button type="button" className="ov-row w-full" onClick={() => { onClose(); a.go(); }}>
                <span className="ov-lead"><Icon name={a.icon} /></span>
                <span className="t"><b>{a.label}</b>{a.sub && <small>{a.sub}</small>}</span>
                <Icon name="chevron_right" className="text-muted" />
              </button>
            </li>
          ))}
        </ul>
        <div className="flex justify-end pt-2"><button type="button" className="btn-link min-h-11 px-3" onClick={onClose}>Cancel</button></div>
      </div>
    </div>,
    document.body,
  );
}
