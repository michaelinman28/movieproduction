import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Icon, type IconName } from '../Icon';
import { useShellNav } from '../../lib/shellNav';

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
 * Quick add (the + at the top of the nav rail): one list of everything you can add to the
 * project. Each opens its page and starts its Add, the same as that page's own + button.
 */
export function QuickAdd({ variant }: { variant: 'rail' }) {
  const [open, setOpen] = useState(false);
  const nav = useShellNav();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const base = pathname.match(/^\/projects\/[^/]+/)?.[0];
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open]);
  if (!base || !nav) return null;
  // Only what this person can reach (Spending only with budget access, and so on).
  const reachable = new Set(nav.hubs.flatMap((h) => h.pages.map((p) => p.to)));
  const adds = ADDS.filter((a) => reachable.has(`${base}/${a.page}`));
  return (
    <>
      <button type="button" className={variant === 'rail' ? 'rail-fab' : 'fab'} onClick={() => setOpen(true)} aria-label="Quick add" title="Add to this project">
        <Icon name="add" />
      </button>
      {open && (
        <div className="fixed inset-0 z-40 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label="Quick add">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <div className="relative flex w-full max-w-md flex-col gap-2 rounded-[28px] bg-surface-high p-6 shadow-[var(--shadow-3)]">
            <h2 className="mb-0 text-2xl font-normal">Add to {nav.title}</h2>
            <p className="text-sm text-muted">Each opens its page, ready to type.</p>
            <div className="grid grid-cols-2 gap-2 pt-2">
              {adds.map((a) => (
                <button key={a.page} type="button" className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-line bg-surface px-3 text-left text-fg hover:bg-accent-soft"
                  onClick={() => { setOpen(false); navigate(`${base}/${a.page}?add=1`); }}>
                  <Icon name={a.icon} className="text-accent" />{a.label}
                </button>
              ))}
            </div>
            <div className="flex justify-end pt-2"><button type="button" className="btn-link" onClick={() => setOpen(false)}>Cancel</button></div>
          </div>
        </div>
      )}
    </>
  );
}
