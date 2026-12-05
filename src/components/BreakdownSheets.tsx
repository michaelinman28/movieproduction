import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import {
  api, DATA_CHANGED, type Character, type ProjectNote, type Element, type ElementCategory, type Location, type ProjectDetail, type Scene, type ShootDay,
} from '../lib/api';
import { displayName, errorText, labelOf, longDate, SCENE_BREAKDOWNS, SCENE_INT_EXT, SCENE_TIMES, shortDate } from '../lib/format';
import { eighthsText } from '../lib/script';
import { CHARACTER_COLOR, PLAIN_COLOR } from '../lib/script/colors';
import { notePlain } from '../lib/mentions';

/** A printer, for a print button that's only an icon. */
export function PrintIcon() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 9V3h12v6" /><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><path d="M6 14h12v7H6z" />
    </svg>
  );
}

/** Safari's engine (iPad, iPhone, Mac Safari) keeps its own page margins when printing (see PrintButtons). */
const isWebKit = () => /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Firefox|Edg\//.test(navigator.userAgent);

export interface BreakdownData {
  scenes: Scene[]; characters: Character[]; elements: Element[]; categories: ElementCategory[]; locations: Location[]; days: ShootDay[];
  /** The scenes' notes (from the scene's Notes, on the Scenes page or the Script page). */
  notes: ProjectNote[];
}

// One read of the project's data shared by every print button on the page, read again after any change.
const shared = new Map<string, Promise<BreakdownData>>();
export function readBreakdownData(project: ProjectDetail): Promise<BreakdownData> {
  let p = shared.get(project.id);
  if (!p) {
    p = Promise.all([
      api.scenes(project.id), api.characters(project.id), api.elements(project.id), api.elementCategories(project.company.id),
      api.locations(project.id), api.shootDays(project.id).catch(() => [] as ShootDay[]),
      api.projectNotes(project.id).then((n) => n.filter((x) => x.source === 'scene')).catch(() => [] as ProjectNote[]),
    ]).then(([scenes, characters, elements, categories, locations, days, notes]) => ({ scenes, characters, elements, categories, locations, days, notes }));
    p.catch(() => shared.delete(project.id));
    shared.set(project.id, p);
  }
  return p;
}
if (typeof window !== 'undefined') window.addEventListener(DATA_CHANGED, () => shared.clear());

/** Get the page ready to print breakdown sheets: only they go to paper (html[data-print='breakdown']). */
function setPrint() {
  const root = document.documentElement;
  root.dataset.print = 'breakdown';
  root.dataset.printEngine = isWebKit() ? 'webkit' : 'standard';
  let style = document.getElementById('breakdown-page');
  if (!style) {
    style = document.createElement('style');
    style.id = 'breakdown-page';
    document.head.appendChild(style);
  }
  style.textContent = isWebKit() ? '@page { size: letter; margin: 0.4in; }' : '@page { size: letter; margin: 0; }';
}
function clearPrint() {
  const root = document.documentElement;
  if (root.dataset.print === 'breakdown') { delete root.dataset.print; delete root.dataset.printEngine; }
  document.getElementById('breakdown-page')?.remove();
}

/**
 * A link-style button (like every Print or save as PDF action) that prints (or saves as PDF) breakdown sheets: one page per scene with its
 * details, location, shoot days, cast and how they look, elements by category, other
 * needs and room for notes. It reads the project's latest data when it shows and after
 * every change, so printing needs no wait (an iPad only prints straight from a tap).
 */
export function BreakdownPrintButton({ project, sceneIds, label, ariaLabel, className = 'btn-link min-h-11 underline disabled:text-muted disabled:no-underline', title = 'Print, or save as a PDF' }: {
  project: ProjectDetail;
  /** The scenes to print, in this order; all the project's scenes when left out. */
  sceneIds?: string[];
  /** The words, or an icon with `ariaLabel`. */
  label: ReactNode; className?: string; title?: string; ariaLabel?: string;
}) {
  const [data, setData] = useState<BreakdownData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [printing, setPrinting] = useState<Scene[] | null>(null);
  const load = useCallback(async () => {
    try { setData(await readBreakdownData(project)); setError(null); } catch (e) { setError(errorText(e)); }
  }, [project]);
  useEffect(() => {
    void load();
    // After the shared copy is cleared (the listener above runs first, being added first).
    const again = () => void load();
    window.addEventListener(DATA_CHANGED, again);
    return () => window.removeEventListener(DATA_CHANGED, again);
  }, [load]);
  useEffect(() => {
    if (!printing) return;
    const done = () => { setPrinting(null); clearPrint(); };
    window.addEventListener('afterprint', done);
    return () => window.removeEventListener('afterprint', done);
  }, [printing]);

  function print() {
    if (!data) return;
    const list = sceneIds ? sceneIds.map((id) => data.scenes.find((s) => s.id === id)).filter((s): s is Scene => !!s) : data.scenes.filter((s) => s.status !== 'omitted');
    if (!list.length) return;
    flushSync(() => setPrinting(list));
    setPrint();
    window.print();
  }

  return (
    <>
      <button type="button" className={className} disabled={!data} onClick={print} title={title} aria-label={ariaLabel}>{label}</button>
      {error && <span className="error text-sm">{error}</span>}
      {printing && data && <BreakdownSheets project={project} scenes={printing} data={data} />}
    </>
  );
}

/** Breakdown sheets for print, off screen until printed (like a purchase order). */
function BreakdownSheets({ project, scenes, data }: { project: ProjectDetail; scenes: Scene[]; data: BreakdownData }) {
  const colors = !!project.company.script_enabled && !!project.script_enabled;
  const today = new Date();
  const printed = longDate(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`);
  return createPortal(
    <div className="po-print bd-print" aria-hidden="true">
      {scenes.map((s) => <Sheet key={s.id} project={project} scene={s} data={data} colors={colors} printed={printed} />)}
    </div>,
    document.body,
  );
}

function Sheet({ project, scene, data, colors, printed }: { project: ProjectDetail; scene: Scene; data: BreakdownData; colors: boolean; printed: string }) {
  const location = data.locations.find((l) => l.id === scene.location_id) ?? null;
  const days = data.days.filter((d) => d.scene_ids.includes(scene.id)).sort((a, b) => a.shoot_date.localeCompare(b.shoot_date));
  const cast = scene.character_ids.map((id) => data.characters.find((c) => c.id === id)).filter((c): c is Character => !!c)
    .map((c) => ({ c, look: c.scenes.find((x) => x.scene_id === scene.id)?.look_note ?? null }));
  const els = scene.element_ids.map((id) => data.elements.find((e) => e.id === id)).filter((e): e is Element => !!e);
  // Elements by category, in the company's order; ones with no category last.
  const groups = [...data.categories.map((cat) => ({ key: cat.id, name: cat.name, color: cat.color })), { key: '', name: 'Other elements', color: PLAIN_COLOR }]
    .map((g) => ({ ...g, items: els.filter((e) => (e.category_id && data.categories.some((c) => c.id === e.category_id) ? e.category_id : '') === g.key).sort((a, b) => a.name.localeCompare(b.name)) }))
    .filter((g) => g.items.length);
  const notes = data.notes.filter((n) => n.item.id === scene.id).sort((a, b) => a.at.localeCompare(b.at));
  const noteFor = (e: Element) => e.scenes.find((x) => x.scene_id === scene.id)?.note ?? null;
  const facts: [string, string][] = [
    ['Int / Ext', scene.int_ext ? labelOf(SCENE_INT_EXT, scene.int_ext) : ''],
    ['Set', scene.set_name ?? ''],
    ['Time', scene.time_of_day ? labelOf(SCENE_TIMES, scene.time_of_day) : ''],
    ['Pages', scene.pages_eighths != null ? eighthsText(scene.pages_eighths) : ''],
    ['Breakdown', labelOf(SCENE_BREAKDOWNS, scene.breakdown ?? 'not_started')],
  ];
  const box = (color: string) => (colors ? { borderTopColor: color } : undefined);
  return (
    <section className="po-doc bd-doc">
      <header className="po-doc-head">
        <div>
          <p className="po-doc-company">{project.company.name}</p>
          <p>{project.name}</p>
        </div>
        <div className="po-doc-title">
          <h1>Breakdown sheet</h1>
          <p className="bd-scene">Scene {scene.number}</p>
        </div>
      </header>
      <table className="bd-facts">
        <tbody>
          <tr>{facts.map(([k]) => <th key={k}>{k}</th>)}</tr>
          <tr>{facts.map(([k, v]) => <td key={k}>{v || '–'}</td>)}</tr>
        </tbody>
      </table>
      <div className="bd-row">
        <div className="bd-box">
          <h2>Location</h2>
          {location ? <><p className="bd-strong">{location.name}</p>{location.address && <p>{location.address}</p>}</> : <p className="bd-none">Not picked yet</p>}
        </div>
        <div className="bd-box">
          <h2>Shoot {days.length === 1 ? 'day' : 'days'}</h2>
          {days.length ? days.map((d) => <p key={d.id}><span className="bd-strong">Day {d.day_number}</span> · {shortDate(d.shoot_date)}{d.title ? ` · ${d.title}` : ''}</p>) : <p className="bd-none">Not scheduled yet</p>}
        </div>
      </div>
      {scene.synopsis && <div className="bd-box"><h2>Synopsis</h2><p>{scene.synopsis}</p></div>}
      <div className="bd-grid">
        <div className="bd-box bd-cat" style={box(CHARACTER_COLOR)}>
          <h2>Cast</h2>
          {cast.length ? (
            <ul>{cast.map(({ c, look }) => (
              <li key={c.id}><span className="bd-strong">{c.cast_number ? `${c.cast_number}. ` : ''}{c.name}</span>{look && <span className="bd-note"> · {look}</span>}</li>
            ))}</ul>
          ) : <p className="bd-none">None</p>}
        </div>
        {groups.map((g) => (
          <div key={g.key || 'none'} className="bd-box bd-cat" style={box(g.color)}>
            <h2>{g.name}</h2>
            <ul>{g.items.map((e) => (
              <li key={e.id}>{e.name}{e.quantity != null && e.quantity !== 1 ? ` (${e.quantity})` : ''}{noteFor(e) && <span className="bd-note"> · {noteFor(e)}</span>}</li>
            ))}</ul>
          </div>
        ))}
        {scene.needs && <div className="bd-box bd-cat"><h2>Other needs</h2><p>{scene.needs}</p></div>}
      </div>
      <div className="bd-box bd-notes">
        <h2>Notes</h2>
        {notes.map((n) => (
          <p key={n.key} className="bd-note-line">{notePlain(n.body)}<span className="bd-note"> · {n.author ? displayName(n.author) : 'Someone'}, {shortDate(n.at.slice(0, 10))}</span></p>
        ))}
      </div>
      <footer className="po-doc-foot">
        <p>{project.name} · Breakdown sheet · Scene {scene.number} · Printed {printed}</p>
      </footer>
    </section>
  );
}
