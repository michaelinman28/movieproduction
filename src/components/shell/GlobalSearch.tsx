import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../../lib/api';
import { itemPath } from '../../lib/links';
import { shortDate } from '../../lib/format';
import { Icon, type IconName } from '../Icon';

interface Hit { kind: string; icon: IconName; label: string; sub: string; to: string }

/**
 * Search the whole project from the top bar (press / to jump to it): tasks, scenes, characters,
 * elements, shoot days, locations and people. It loads them the first time it's opened, and
 * each result opens the item on its own page with its form open.
 */
export function GlobalSearch() {
  const { pathname } = useLocation();
  const projectId = pathname.match(/^\/projects\/([^/]+)/)?.[1];
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [all, setAll] = useState<Hit[] | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => { setOpen(false); setQ(''); }, [pathname]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === '/' && !t.closest('input, textarea, select, [contenteditable="true"]')) { e.preventDefault(); setOpen(true); setTimeout(() => input.current?.focus()); }
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open]);

  useEffect(() => {
    if (!open || !projectId || loadedFor === projectId) return;
    setLoadedFor(projectId);
    const p = projectId;
    const safe = <T,>(x: Promise<T[]>) => x.catch(() => [] as T[]);
    Promise.all([safe(api.tasks(p)), safe(api.scenes(p)), safe(api.characters(p)), safe(api.elements(p)), safe(api.shootDays(p)), safe(api.locations(p)), safe(api.team(p))])
      .then(([tasks, scenes, chars, els, days, locs, team]) => setAll([
        ...scenes.map((s) => ({ kind: 'Scene', icon: 'movie' as const, label: `Scene ${s.number}${s.set_name ? ` · ${s.set_name}` : ''}`, sub: [s.int_ext, s.time_of_day].filter(Boolean).join(' · '), to: itemPath.scene(p, s.id) })),
        ...tasks.map((t) => ({ kind: 'Task', icon: 'checklist' as const, label: t.title, sub: t.due_date ? `Due ${shortDate(t.due_date)}` : 'Task', to: itemPath.task(p, t.id) })),
        ...chars.map((c) => ({ kind: 'Character', icon: 'theater_comedy' as const, label: c.cast_number ? `${c.cast_number}. ${c.name}` : c.name, sub: 'Character', to: itemPath.character(p, c.id) })),
        ...team.map((m) => ({ kind: 'Person', icon: 'person' as const, label: m.profile.full_name || m.profile.email || 'Someone', sub: 'Team', to: itemPath.teamMember(p, m.user_id) })),
        ...els.map((e) => ({ kind: 'Element', icon: 'category' as const, label: e.name, sub: 'Element', to: itemPath.element(p, e.id) })),
        ...days.map((d) => ({ kind: 'Shoot day', icon: 'calendar_month' as const, label: d.title || `Shoot day, ${shortDate(d.shoot_date)}`, sub: shortDate(d.shoot_date), to: itemPath.callSheet(p, d.id) })),
        ...locs.map((l) => ({ kind: 'Location', icon: 'location_on' as const, label: l.name, sub: l.address ?? 'Location', to: itemPath.location(p, l.id) })),
      ]));
  }, [open, projectId, loadedFor]);

  const hits = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length || !all) return [];
    return all.filter((h) => { const t = `${h.label} ${h.sub} ${h.kind}`.toLowerCase(); return words.every((w) => t.includes(w)); }).slice(0, 12);
  }, [q, all]);

  if (!projectId) return null;
  return (
    <div ref={box} className={`relative ${open ? 'max-rail:absolute max-rail:inset-x-2 max-rail:top-2 max-rail:z-30' : ''}`}>
      {!open && (
        <button type="button" className="icon-btn rail:hidden" aria-label="Search the project" onClick={() => { setOpen(true); setTimeout(() => input.current?.focus()); }}>
          <Icon name="search" />
        </button>
      )}
      <label className={`${open ? 'flex' : 'hidden rail:flex'} h-12 w-full items-center gap-2 rounded-full bg-surface-high px-4 text-muted rail:w-[min(420px,36vw)]`}>
        <Icon name="search" size={22} />
        <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
          placeholder="Search scenes, people, tasks…" aria-label="Search the project"
          className="min-w-0 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-muted" />
        {q || open ? (
          <button type="button" className={`-mr-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted hover:bg-accent-soft ${q ? '' : 'rail:hidden'}`}
            aria-label={q ? 'Clear the search' : 'Close the search'} title={q ? 'Clear the search' : 'Close the search'}
            onClick={(e) => { e.preventDefault(); setQ(''); setOpen(false); input.current?.blur(); }}>
            <Icon name="close" size={20} />
          </button>
        ) : null}
        {!q && <kbd className="hidden rounded border border-line px-1.5 text-xs nav:inline">/</kbd>}
      </label>
      {open && q.trim() && (
        <div className="menu-list absolute inset-x-0 top-full z-30 mt-1 max-h-[70dvh] overflow-y-auto">
          {!all && <p className="px-4 py-3 text-sm text-muted">Searching…</p>}
          {all && !hits.length && <p className="px-4 py-3 text-sm text-muted">Nothing matches “{q.trim()}”.</p>}
          {hits.map((h) => (
            <Link key={h.to + h.label} to={h.to} className="menu-item !flex-row !items-center !justify-start gap-3" onClick={() => setOpen(false)}>
              <Icon name={h.icon} size={20} className="text-muted" />
              <span className="flex min-w-0 flex-col"><b className="truncate font-medium">{h.label}</b><small className="truncate text-muted">{h.kind}{h.sub && h.sub !== h.kind ? ` · ${h.sub}` : ''}</small></span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
