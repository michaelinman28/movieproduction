import { PageError } from '../../components/PageError';
import { useDragOrder } from '../../lib/dragOrder';
import { FullScreenTable, editNewRow, openSubFull, subFullButton, useTableFullScreen } from '../../components/FullScreenTable';
import { FormClose } from '../../components/FormTitle';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/Icon';
import { Segmented } from '../../components/Segmented';
import { StripLegend, stripColor } from '../../components/shoot/DayVisuals';
import { EmptyStart } from '../../components/EmptyStart';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ItemJournal } from '../../components/ItemJournal';
import { TableHint } from '../../components/TableHint';
import { InmanGrid, type PickMany, gridDropdown, gridEsc, gridLinkList, gridHeight } from '../../components/InmanGrid';
import { OpenLink } from '../../components/OpenLink';
import { SceneNotes } from '../../components/Notes';
import { itemPath } from '../../lib/links';
import { Section } from '../../components/Section';
import { ItemHistory } from '../../components/ItemHistory';
import { BreakdownPrintButton } from '../../components/BreakdownSheets';
import { TagPicker } from '../../components/TagPicker';
import { api, type Character, type Element, type Location, type Scene, type SceneInput, type ShootDay, type ShootDayItem, type Shot, type ShotInput } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import {
  NONE, SCENE_BREAKDOWNS, SCENE_INT_EXT, SCENE_STATUSES, SCENE_TIMES, SHOT_ANGLES, SHOT_MOVEMENTS, SHOT_SIZES,
  errorText, labelOf, minutesLabel, pagesLabel, parsePages, valueOf,
  type SceneBreakdown, type SceneIntExt, type SceneStatus, type SceneTime,
} from '../../lib/format';
import { scrollToForm, useOpenFromLink } from '../../lib/reveal';
import { confirmDiscard, useUnsaved, useFollowSaved } from '../../lib/unsaved';
import type { InmanGridInstance } from '../../vendor/inman-grid/inman-grid';
import { showScript, useProject } from './ProjectLayout';
import { NoteBox } from '../../components/NoteBox';
import { gridNoteHtml, notePlain, relinkMentions, useNoteMentionables } from '../../lib/mentions';
import { ItemMentions } from '../../components/ItemMentions';
import { CardSearch } from '../../components/CardSearch';
import { useCardSearch } from '../../lib/cardSearch';

/** A value's label, or '' for none. */
const lab = <T extends string>(list: { value: T; label: string }[], v: string | null | undefined) => (v ? list.find((x) => x.value === v)?.label ?? '' : '');

type Run = (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;

/** A pick-list cell: the label with a caret, or a dash when nothing is picked. */
const dd = ({ value }: { value: string }) => gridDropdown(gridEsc(value || NONE));
/** Pick-list choices with a "nothing picked" choice first. */
const withNone = (labels: string[]) => [NONE, ...labels];
/** A picked label back to text to store: the dash means nothing. */
const picked = (v: string) => (v && v !== NONE ? v : null);

/** The locations a scene can be at: every one not marked Not using, plus its current one. */
const locationChoices = (locations: Location[], currentId?: string | null) =>
  locations.filter((l) => l.status !== 'not_using' || l.id === currentId);

// ---- Scenes -------------------------------------------------------------------

interface SceneRow {
  id: string; number: string; set_name: string; strip: string; int_ext: string; time_of_day: string; pages: string;
  synopsis: string; characters: string; location: string; status: string; breakdown: string; needs: string; shots: string; est: string;
  locationId: string | null; elementIds: string[];
  /** The shoot days it's on, as Day 1, Day 2 (by date). */
  days: { id: string; n: number }[]; dayText: string; nshots: number;
}

const sceneRow = (s: Scene, locations: Location[], days: { id: string; n: number }[] = []): SceneRow => ({
  id: s.id, number: s.number, set_name: s.set_name ?? '',
  strip: stripColor(s), int_ext: s.int_ext ? labelOf(SCENE_INT_EXT, s.int_ext) : '', time_of_day: s.time_of_day ? labelOf(SCENE_TIMES, s.time_of_day) : '',
  pages: pagesLabel(s.pages_eighths), synopsis: s.synopsis ?? '', characters: s.characters ?? '',
  location: locations.find((l) => l.id === s.location_id)?.name ?? '', locationId: s.location_id, status: labelOf(SCENE_STATUSES, s.status), breakdown: labelOf(SCENE_BREAKDOWNS, s.breakdown ?? 'not_started'), needs: s.needs ?? '',
  shots: s.shots ? `${s.shots_done} of ${s.shots}` : '', est: minutesLabel(s.est_minutes), elementIds: s.element_ids,
  days, dayText: days.map((d) => `Day ${d.n}`).join(', '), nshots: s.shots,
});

/** A scene's status as a coloured pill. */
const STATUS_TONE: Record<SceneStatus, string> = { not_scheduled: '', scheduled: 'warn', shot: 'ok', omitted: '' };
const statusPill = (label: string) =>
  `<span class="chip-status ${STATUS_TONE[(valueOf(SCENE_STATUSES, label) ?? 'not_scheduled') as SceneStatus]}">${gridEsc(label)}</span>`;

/**
 * A project's scenes, in shooting-script order, each with its shot list. Scenes are
 * typed in for now (script import can come later); they'll feed shoot days and call
 * sheets. Anyone on the project adds, edits and reorders scenes and shots; whoever
 * added a scene, or an admin, deletes it.
 */
export function ProjectScenes() {
  const { project, projectId, isAdmin, locations } = useProject();
  const { session } = useAuth();
  const me = session?.user.id;
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [elements, setElements] = useState<Element[]>([]);
  const [shootDays, setShootDays] = useState<ShootDay[]>([]);
  const [dayItems, setDayItems] = useState<ShootDayItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Cards (like the stripboard's strips) or the table; every visit opens on the cards (Michael, 2026-12-06).
  const [view, setView] = useState<'cards' | 'table'>('cards');
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const gridRef = useRef<InmanGridInstance<SceneRow> | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, c, el] = await Promise.all([api.scenes(projectId), api.characters(projectId), api.elements(projectId)]);
      setScenes(s);
      setCharacters(c);
      setElements(el);
      // Which shoot day each scene is on, for the Shoot day column and the form.
      const [d, i] = await Promise.all([api.shootDays(projectId), api.allShootDayItems(projectId)]).catch(() => [[], []] as [ShootDay[], ShootDayItem[]]);
      setShootDays(d); setDayItems(i);
    } catch (e) { setError(errorText(e)); }
    setLoaded(true);
  }, [projectId]);
  useEffect(() => { load(); }, [load]);

  const run: Run = async (fn, ok) => {
    setError(null);
    setNotice(null);
    try { await fn(); } catch (e) { setError(errorText(e)); await load(); return false; }
    if (ok) setNotice(ok);
    await load();
    return true;
  };

  const daysOf = useMemo(() => {
    const n = new Map([...shootDays].sort((a, b) => a.shoot_date.localeCompare(b.shoot_date)).map((d, i) => [d.id, i + 1]));
    const m = new Map<string, { id: string; n: number }[]>();
    for (const it of dayItems) {
      if (!it.scene_id || !n.has(it.shoot_day_id)) continue;
      const list = m.get(it.scene_id) ?? [];
      if (!list.some((x) => x.id === it.shoot_day_id)) list.push({ id: it.shoot_day_id, n: n.get(it.shoot_day_id)! });
      m.set(it.scene_id, list.sort((a, b) => a.n - b.n));
    }
    return m;
  }, [shootDays, dayItems]);
  const rows = useMemo(() => scenes.map((s) => sceneRow(s, locations, daysOf.get(s.id))), [scenes, locations, daysOf]);
  const locationNames = useMemo(() => locationChoices(locations).map((l) => l.name), [locations]);
  // Full screen and Refresh, the standard for every major table.
  const fs = useTableFullScreen('mp-scenes-full', { what: 'scenes', section: 'project.scenes', refresh: load, enter: () => { if (!confirmDiscard()) return false; setSelectedId(null); }, add: { label: 'Add scene', onAdd: () => void addInTable() }, keep: { selected: selectedId, select: (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); } } });
  // The table, for starting to type in a row added in full screen.
  const fsGrid = useRef<unknown>(null);
  const elementById = useMemo(() => new Map(elements.map((e) => [e.id, e])), [elements]);
  const options = useMemo(() => ({
    rowId: (r: SceneRow) => r.id,
    toolbar: {}, groupPanel: false, statusBar: false, searchPlaceholder: 'Search scenes',
    // Refresh and Full screen sit at the right of the toolbar (the full screen standard).
    toolbarButtons: fs.toolbarButtons,
    selection: fs.full ? null : 'single', rowClickSelection: true, rowReorder: true,
    emptyMessage: 'No scenes yet',
    columns: [
      { field: 'number', header: 'Scene', width: 90, editable: true, pinned: 'left' },
      // Full screen has no forms: this opens the scene's shot list in full screen instead.
      ...(fs.full ? [{
        field: 'shotList', header: 'Shot list', width: 130, filter: false, sortable: false,
        render: ({ data }: { data: SceneRow }) => (data ? subFullButton('open-shots', data.id, 'Shots', `Open scene ${data.number}'s shot list in full screen`) : ''),
      }] : []),
      { field: 'set_name', header: 'Scene heading', width: 280, editable: true,
        render: ({ value, data }: { value: string; data: SceneRow }) => (data ? `<span class="strip-cell"><i style="background:${data.strip}"></i>${gridEsc(value ?? '')}</span>` : gridEsc(value ?? '')) },
      { field: 'pages', header: 'Pages', width: 90, editable: true },
      {
        // Comma-separated; new names are added as characters on the Characters page.
        field: 'characters', header: 'Characters', width: 200, editable: true, filterSplit: ',',
        tooltip: () => 'Separate characters with commas. New names are added as characters.',
      },
      { field: 'shots', header: 'Shots', width: 100, filter: false, tooltip: () => 'Shots done of the shot list' },
      {
        // Read-only: scenes go on shoot days on the Stripboard or a shoot day's Schedule.
        field: 'dayText', header: 'Shoot day', width: 120, filter: 'set', filterSplit: ',',
        tooltip: () => 'Put scenes on shoot days on the Stripboard or a shoot day\'s Schedule.',
        render: ({ data }: { data: SceneRow }) => (data?.days.length ? gridLinkList(data.days.map((d) => ({ text: `Day ${d.n}`, to: itemPath.shootDayPage(projectId, d.id), title: `Open shoot day ${d.n}` }))) : ''),
      },
      {
        field: 'location', header: 'Location', width: 170, editable: true, editor: 'select', editorOptions: withNone(locationNames),
        render: ({ value, data }: { value: string; data: SceneRow }) => gridDropdown(gridEsc(value || NONE),
          data.locationId && value ? { to: itemPath.location(projectId, data.locationId), title: `Open ${value} on the Locations page` } : null),
      },
      { field: 'synopsis', header: 'Synopsis', flex: 1, minWidth: 280, editable: true, editor: 'textarea' },
      { field: 'int_ext', header: 'I/E', width: 100, editable: true, editor: 'select', editorOptions: withNone(SCENE_INT_EXT.map((x) => x.label)), render: dd },
      { field: 'time_of_day', header: 'D/N', width: 100, editable: true, editor: 'select', editorOptions: withNone(SCENE_TIMES.map((x) => x.label)), render: dd },
      {
        field: 'status', header: 'Status', width: 150, editable: true, editor: 'select',
        editorOptions: SCENE_STATUSES.map((s) => s.label), render: ({ value }: { value: string }) => gridDropdown(statusPill(value)),
      },
      {
        field: 'breakdown', header: 'Breakdown', width: 140, editable: true, editor: 'select',
        tooltip: () => 'How far the script breakdown of the scene has got. The first highlight on the Script page makes it In progress.',
        editorOptions: SCENE_BREAKDOWNS.map((s) => s.label), render: ({ value }: { value: string }) => gridDropdown(gridEsc(value)),
      },
      { field: 'est', header: 'Shot time', width: 110, filter: false },
      {
        // The same links as each element's scenes on the Elements page.
        field: 'elements', header: 'Elements', width: 240,
        pickMany: { choices: () => elements.map((e) => ({ id: e.id, name: e.name })), selected: (r: SceneRow) => r.elementIds } satisfies PickMany<SceneRow>,
        tooltip: () => 'Props, wardrobe, vehicles and other things the scene needs. Add new ones in the scene\'s form or on the Elements page.',
        render: ({ data }: { data: SceneRow }) => gridDropdown(data.elementIds.length ? gridLinkList(data.elementIds.map((id) => elementById.get(id)).filter(Boolean).map((e) => ({
          text: e!.name, to: itemPath.element(projectId, e!.id), title: `Open ${e!.name} on the Elements page`,
        }))) : gridEsc(NONE)),
      },
      { field: 'needs', header: 'Other needs', width: 240, editable: true, editor: 'textarea' },
    ],
  }), [locationNames, projectId, elements, elementById, fs.full]);

  async function saveCell(e: { data: SceneRow; column: string; newValue: unknown }) {
    const v = typeof e.newValue === 'string' ? e.newValue.trim() : '';
    const patch: SceneInput = {};
    switch (e.column) {
      case 'number': if (!v) { await load(); return; } patch.number = v; break;
      case 'set_name': case 'synopsis': case 'characters': case 'needs': patch[e.column] = v || null; break;
      case 'int_ext': patch.int_ext = (valueOf(SCENE_INT_EXT, v) ?? null) as SceneIntExt | null; break;
      case 'time_of_day': patch.time_of_day = (valueOf(SCENE_TIMES, v) ?? null) as SceneTime | null; break;
      case 'status': { const s = valueOf(SCENE_STATUSES, v); if (!s) { await load(); return; } patch.status = s; break; }
      case 'breakdown': { const b = valueOf(SCENE_BREAKDOWNS, v); if (!b) { await load(); return; } patch.breakdown = b; break; }
      case 'location': patch.location_id = locations.find((l) => l.name === v)?.id ?? null; break;
      case 'pages': case 'elements': break;
      default: await load(); return;
    }
    await run(async () => {
      if (e.column === 'elements') return api.setSceneElements(e.data.id, e.newValue as string[]);
      if (e.column === 'pages') patch.pages_eighths = parsePages(v);
      return api.updateScene(e.data.id, patch);
    });
  }

  async function reordered() {
    const ids = gridRef.current?.getRows().map((r) => r.id) ?? [];
    if (ids.length) await run(() => api.orderScenes(projectId, ids));
  }

  // Full screen has no forms: add the next scene number as a row and start typing its set.
  async function addInTable() {
    const top = Math.max(0, ...scenes.map((s) => parseInt(s.number, 10)).filter((n) => !Number.isNaN(n)));
    let number = String(top + 1);
    while (scenes.some((s) => s.number === number)) number = String(Number(number) + 1);
    let id = '';
    if (await run(async () => { id = (await api.createScene(projectId, { number })).id; }, `Added scene ${number}. Type its set, then fill in the rest of the row (change the number if you need to).`)) {
      setReveal({ id, n: Date.now() });
      editNewRow(() => fsGrid.current, id, 'set_name');
    }
  }
  // Add opens a blank form (no number box beside the table); Create saves it and opens its full form.
  const [adding, setAdding] = useState(false);
  function startAdd() {
    if (!confirmDiscard()) return;
    fs.setFull(false);
    setSelectedId(null);
    setAdding(true);
    window.setTimeout(() => scrollToForm('new'), 50);
  }
  function created(id: string) { setAdding(false); open(id); }
  const nextNumber = String((Math.max(0, ...scenes.map((x) => parseInt(x.number, 10)).filter((n) => !Number.isNaN(n))) || 0) + 1);

  // From Scenes' full screen, a row's Shots button opens its shot list in full screen; leaving
  // that comes back here, still in full screen.
  const [shotsFrom, setShotsFrom] = useState<string | null>(null);
  function openShots(id: string) {
    openSubFull('mp-shots-full');
    setShotsFrom(id);
    setSelectedId(id);
    fs.setFull(false);
  }
  function backFromShots() {
    const id = shotsFrom;
    setShotsFrom(null);
    setSelectedId(null);
    fs.setFull(true);
    if (id) setReveal({ id, n: Date.now() });
  }
  function onTableDown(ev: React.MouseEvent<HTMLDivElement>) {
    const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-open-shots]');
    if (!b || ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    openShots(b.dataset.openShots!);
  }

  /** Selects a scene, highlights it and opens its form. */
  function open(id: string) {
    fs.setFull(false);
    setSelectedId(id);
    setReveal({ id, n: Date.now() });
    scrollToForm(id);
  }
  // A link from elsewhere (?open=<scene>, e.g. from a shoot day) opens that scene's form.
  useOpenFromLink((id) => scenes.some((s) => s.id === id), open);

  const selected = scenes.find((s) => s.id === selectedId) ?? null;
  // Omitted scenes (dropped by a later draft) keep their row but don't count.
  const live = scenes.filter((s) => s.status !== 'omitted');
  const omitted = scenes.length - live.length;
  const pages = live.reduce((n, s) => n + (s.pages_eighths ?? 0), 0);
  const shots = live.reduce((n, s) => n + s.shots, 0);
  const summary = scenes.length
    ? `${live.length} ${live.length === 1 ? 'scene' : 'scenes'}${pages ? ` · ${pagesLabel(pages)} pages` : ''}${shots ? ` · ${shots} ${shots === 1 ? 'shot' : 'shots'}` : ''}${omitted ? ` · ${omitted} omitted` : ''} · open a scene to see its shot list`
    : undefined;

  // The Cards view's search, shared with the table's: everything in the row, as the table searches it.
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const search = useCardSearch('project.scenes', scenes, (sc) => rowById.get(sc.id));

  if (!loaded) return <p className="text-muted">Loading…</p>;

  return (
    <Section id="project.scenes" title="Scenes" summary={summary}
      actions={<>
        {rows.length > 0 && !fs.full && (
          <Segmented label="Show scenes as" value={view} onChange={setView}
            options={[{ value: 'cards', label: 'Cards', icon: 'grid_view' }, { value: 'table', label: 'Table', icon: 'table_rows' }]} />
        )}
        <Link to={`/projects/${projectId}/stripboard`} className="btn btn-tonal !w-auto no-underline"><Icon name="view_timeline" size={18} />Stripboard</Link>
        <button type="button" className="btn gap-2 !w-auto" data-pin data-fab="New scene" onClick={startAdd}><Icon name="add" size={18} />New scene</button>
      </>}>
      <PageError error={error} />
      {notice && <p className="notice">{notice}</p>}
      {rows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <StripLegend />
          <BreakdownPrintButton project={project} label="Print all scenes" title="Breakdown sheets for every scene, one page each, in one PDF" />
        </div>
      )}
      {!rows.length && !fs.full && (
        <EmptyStart title="No scenes yet" help="project/scenes" helpLabel="How scenes work"
          actions={showScript(project) ? <Link to={`/projects/${projectId}/script`} className="btn btn-secondary">Import the script</Link> : undefined}>
          <p>Scenes are the backbone of the project: shot lists, shoot days, call sheets, characters and elements all hang off them.</p>
          <p>{showScript(project) ? 'Import the script to build them all at once, or tap' : 'Tap'} <strong>New scene</strong> (the floating button at the bottom right) to fill in the first one.</p>
        </EmptyStart>
      )}
      {rows.length > 0 && view === 'table' && (
        <TableHint more="Drag the handle at the left of a row to change the order (clear any sort or filter first). Pages are in eighths, like 1 3/8.">
          Double-tap (or double-click) a cell to change it, or select a scene to edit it and its shot list.
        </TableHint>
      )}
      <div className="flex flex-col gap-4">
        {view === 'cards' && !fs.full && rows.length > 0 && (
          <CardSearch text={search.text} onChange={search.setText} shown={search.shown.length} total={scenes.length} what="scenes" placeholder="Search scenes" />
        )}
        {view === 'cards' && !fs.full && search.shown.length > 0 && (
          <div className="char-cards">
            {search.shown.map((sc) => {
              const r = rows.find((x) => x.id === sc.id)!;
              const omit = sc.status === 'omitted';
              return (
                <button key={sc.id} type="button" className={`card char-card scene-card ${selectedId === sc.id ? 'on' : ''} ${omit ? 'opacity-60' : ''}`} aria-pressed={selectedId === sc.id}
                  style={{ ['--strip' as string]: r.strip }}
                  onClick={() => { if (selectedId !== sc.id && confirmDiscard()) open(sc.id); }}>
                  <span className="top">
                    <span className="scene-badge" style={{ background: r.strip }}>{sc.number}</span>
                    <span className="min-w-0"><b className={omit ? 'line-through' : ''}>{sc.set_name ? `${r.int_ext && !/^(INT|EXT|I\/E)\b/i.test(sc.set_name) ? `${r.int_ext}. ` : ''}${sc.set_name}` : 'No heading yet'}</b>
                      <small>{[r.time_of_day, r.pages && `${r.pages} pg`, r.location].filter(Boolean).join(' · ')}</small></span>
                  </span>
                  {sc.synopsis && <span className="desc">{sc.synopsis}</span>}
                  {r.characters && <span className="text-[13px] text-muted">{r.characters}</span>}
                  <span className="stats">
                    {sc.shots ? <span><b>{sc.shots_done}/{sc.shots}</b>shots</span> : <span>No shots yet</span>}
                    {r.dayText && <span><b>{r.dayText}</b></span>}
                    <span className={`chip-status ${STATUS_TONE[sc.status] ?? ''}`}>{r.status}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {(view === 'table' || fs.full) && (
        <FullScreenTable fs={fs} title="Scenes" summary={summary} messages={<>{error && <p className="error">{error}</p>}{notice && <p className="notice">{notice}</p>}</>}>
          {(t) => (
          <div onMouseDownCapture={onTableDown} onClick={(e) => { if ((e.target as HTMLElement).closest('[data-open-shots]')) e.preventDefault(); }}>
          <InmanGrid stateId="project.scenes" searchKey="project.scenes" options={options} rows={rows} columnsTarget={t.columnsTarget} height={t.height ?? gridHeight(136, rows.length, 420 + 56)} reveal={reveal}
            onReady={(g) => { gridRef.current = g; fsGrid.current = g; }}
            on={{
              cellValueChanged: saveCell,
              rowsReordered: reordered,
              selectionChanged: (r: SceneRow[]) => { const id = r[0]?.id ?? null; if (id !== selectedId && confirmDiscard()) setSelectedId(id); },
            }} />
          </div>
          )}
        </FullScreenTable>
        )}
        {adding && !selected && !fs.full && (
          <ScenePanel key="new" scene={null} nextNumber={nextNumber} days={[]} locations={locations} characters={characters} elements={elements} run={run} reloadCharacters={load}
            isAdmin={isAdmin} canDelete={false} onDeleted={() => undefined} onShotsChanged={load} onCreated={created} onClose={() => setAdding(false)} />
        )}
        {selected && !fs.full && (
          <ScenePanel key={selected.id} scene={selected} days={daysOf.get(selected.id) ?? []} onClose={() => { if (confirmDiscard()) setSelectedId(null); }} locations={locations} characters={characters} elements={elements} run={run} reloadCharacters={load}
            isAdmin={isAdmin} canDelete={isAdmin || selected.created_by === me} onDeleted={() => setSelectedId(null)} onShotsChanged={load}
            onShotsBack={shotsFrom === selected.id ? backFromShots : undefined} />
        )}
      </div>
    </Section>
  );
}

const SCENE_TONE: Record<SceneStatus, string> = { not_scheduled: '', scheduled: 'warn', shot: 'ok', omitted: '' };

/** A scene's form (item-form layout), or a blank one for a new scene when `scene` is null. */
function ScenePanel({ scene, nextNumber = '', days, locations, characters, elements, run, reloadCharacters, isAdmin, canDelete, onDeleted, onShotsChanged, onShotsBack, onCreated, onClose }: {
  scene: Scene | null; nextNumber?: string; days: { id: string; n: number }[];
  locations: Location[]; characters: Character[]; elements: Element[]; run: Run; reloadCharacters: () => Promise<void>;
  isAdmin: boolean; canDelete: boolean; onDeleted: () => void; onShotsChanged: () => Promise<void>;
  /** Set when the shot list was opened from Scenes' full screen: leaving its full screen goes back there. */
  onShotsBack?: () => void;
  onCreated?: (id: string) => void; onClose: () => void;
}) {
  const { project, projectId } = useProject();
  const isNew = !scene;
  const formId = `scene-form-${scene?.id ?? 'new'}`;
  // Every field here is held until Save (or Create).
  const initial = useMemo(() => ({
    number: scene?.number ?? nextNumber, set_name: scene?.set_name ?? '', int_ext: scene?.int_ext ?? '', time_of_day: scene?.time_of_day ?? '',
    pages: pagesLabel(scene?.pages_eighths ?? null), synopsis: scene?.synopsis ?? '', needs: scene?.needs ?? '',
    location_id: scene?.location_id ?? '', status: (scene?.status ?? 'not_scheduled') as string, breakdown: (scene?.breakdown ?? 'not_started') as string,
  }), [scene, nextNumber]);
  type Draft = typeof initial;
  const [draft, setDraft] = useState(initial);
  const keys = Object.keys(initial) as (keyof Draft)[];
  const initialCast = useMemo(() => scene?.character_ids ?? [], [scene]);
  const [cast, setCast] = useState(initialCast);
  const castChanged = cast.length !== initialCast.length || cast.some((id) => !initialCast.includes(id));
  const initialElements = useMemo(() => scene?.element_ids ?? [], [scene]);
  const [elementIds, setElementIds] = useState(initialElements);
  const elementsChanged = elementIds.length !== initialElements.length || elementIds.some((id) => !initialElements.includes(id));
  const changed = keys.some((k) => draft[k].trim() !== initial[k]) || castChanged || elementsChanged;
  useUnsaved(changed);
  // Show changes made in the table unless something here is unsaved.
  useEffect(() => { if (!changed) { setDraft(initial); setCast(initialCast); setElementIds(initialElements); } }, [initial, initialCast, initialElements]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });

  // A new character or element is added to the project straight away; it goes in this scene when you save.
  async function createCharacter(name: string) {
    try { const made = await api.createCharacter(projectId, { name }); await reloadCharacters(); return made; } catch (e) { window.alert(errorText(e)); return null; }
  }
  async function createElement(name: string) {
    try { const made = await api.createElement(projectId, { name }); await reloadCharacters(); return made; } catch (e) { window.alert(errorText(e)); return null; }
  }

  function undo() {
    setDraft(initial);
    setCast(initialCast);
    setElementIds(initialElements);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const d = Object.fromEntries(keys.map((k) => [k, draft[k].trim()])) as Draft;
    if (!d.number) { window.alert('A scene needs a number.'); return; }
    if (isNew) {
      let id = '';
      const ok = await run(async () => {
        id = (await api.createScene(projectId, {
          number: d.number, set_name: d.set_name || null, int_ext: (d.int_ext || null) as SceneIntExt | null, time_of_day: (d.time_of_day || null) as SceneTime | null,
          pages_eighths: parsePages(d.pages), synopsis: d.synopsis || null, needs: d.needs || null, location_id: d.location_id || null,
          status: d.status as SceneStatus, breakdown: d.breakdown as SceneBreakdown,
        })).id;
        if (cast.length) await api.setSceneCharacters(id, cast);
        if (elementIds.length) await api.setSceneElements(id, elementIds);
      }, `Added scene ${d.number}. Add its shots below.`);
      if (ok) { setDraft(initial); setCast([]); setElementIds([]); onCreated?.(id); }
      return;
    }
    if (await run(async () => {
      const patch: SceneInput = {};
      if (d.number !== initial.number) patch.number = d.number;
      for (const k of ['set_name', 'synopsis', 'needs'] as const) if (d[k] !== initial[k]) patch[k] = d[k] || null;
      if (d.int_ext !== initial.int_ext) patch.int_ext = (d.int_ext || null) as SceneIntExt | null;
      if (d.time_of_day !== initial.time_of_day) patch.time_of_day = (d.time_of_day || null) as SceneTime | null;
      if (d.location_id !== initial.location_id) patch.location_id = d.location_id || null;
      if (d.status !== initial.status) patch.status = d.status as SceneStatus;
      if (d.breakdown !== initial.breakdown) patch.breakdown = d.breakdown as SceneBreakdown;
      if (d.pages !== initial.pages) patch.pages_eighths = parsePages(d.pages);
      if (Object.keys(patch).length) await api.updateScene(scene.id, patch);
      if (castChanged) await api.setSceneCharacters(scene.id, cast);
      if (elementsChanged) await api.setSceneElements(scene.id, elementIds);
    }, `Saved scene ${d.number}.`)) setDraft(d);
  }

  async function remove() {
    if (!scene) return;
    const msg = scene.shots ? `Delete scene ${scene.number} and its ${scene.shots === 1 ? 'shot' : `${scene.shots} shots`}?` : `Delete scene ${scene.number}?`;
    if (window.confirm(msg) && await run(() => api.deleteScene(scene.id), `Deleted scene ${scene.number}.`)) onDeleted();
  }

  const heading = [/^(INT|EXT|I\/E)\b/i.test(draft.set_name) ? '' : lab(SCENE_INT_EXT, draft.int_ext), draft.set_name, lab(SCENE_TIMES, draft.time_of_day)].filter(Boolean).join(' · ');
  const strip = stripColor({ int_ext: (draft.int_ext || null) as SceneIntExt | null, time_of_day: (draft.time_of_day || null) as SceneTime | null });
  const status = draft.status as SceneStatus;
  const label = isNew ? 'New scene' : `Scene ${scene.number}`;
  return (
    <aside data-pin-scope data-form-for={scene?.id ?? 'new'} data-form-label={label} className="item-form">
      <div className="item-form-head">
        <span className="scene-badge" style={{ background: strip }} aria-hidden="true">{draft.number || '?'}</span>
        <div className="min-w-0 flex-1">
          <h3 className="m-0 break-words text-xl font-semibold">{label}</h3>
          <p className="m-0 text-sm text-muted">{heading || (isNew ? 'Fill in what you know; the rest can wait.' : 'No heading yet')}{draft.pages ? ` · ${draft.pages} pg` : ''}</p>
          {!isNew && <span className={`chip-status mt-1 ${SCENE_TONE[status] ?? ''}`}>{lab(SCENE_STATUSES, status)}</span>}
        </div>
        {scene && (
          <BreakdownPrintButton project={project} sceneIds={[scene.id]} label={<Icon name="print" />} ariaLabel={`Print scene ${scene.number}`}
            title="This scene's breakdown sheet, to print or save as a PDF" className="icon-btn" />
        )}
        <FormClose onClose={onClose} />
      </div>
      <form id={formId} className="item-form-grid" onSubmit={save}>
        <label className="label">Interior or exterior
          <select className="field" value={draft.int_ext} onChange={set('int_ext')}>
            <option value="">{NONE}</option>
            {SCENE_INT_EXT.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>
        </label>
        <label className="label">Time of day
          <select className="field" value={draft.time_of_day} onChange={set('time_of_day')}>
            <option value="">{NONE}</option>
            {SCENE_TIMES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>
        </label>
        <label className="label col-span-2">Set
          <input className="field" value={draft.set_name} maxLength={200} placeholder="INT. DINER" onChange={set('set_name')} />
        </label>
        <label className="label col-span-full">Synopsis
          <textarea className="field" rows={2} value={draft.synopsis} maxLength={1000} placeholder="Maya confronts Leo about the money" onChange={set('synopsis')} />
        </label>
        <label className="label">Scene number
          <input className="field" value={draft.number} maxLength={20} required placeholder="e.g. 12A" onChange={set('number')} />
        </label>
        <label className="label">Pages (eighths)
          <input className="field" value={draft.pages} maxLength={12} placeholder="1 3/8" inputMode="text" onChange={set('pages')} />
        </label>
        <div className="label col-span-2">Shoot day
          <span className="flex min-h-11 flex-wrap items-center gap-x-4">
            {days.length
              ? days.map((d) => <OpenLink key={d.id} to={itemPath.shootDayPage(projectId, d.id)}>Day {d.n}</OpenLink>)
              : <span className="text-muted">Not on a shoot day yet</span>}
          </span>
          <span className="hint">Put it on a day on the <Link to={`/projects/${projectId}/stripboard`}>Stripboard</Link>.</span>
        </div>
        <label className="label">Status
          <select className="field" value={draft.status} onChange={set('status')}>
            {SCENE_STATUSES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>
        </label>
        <label className="label">Breakdown
          <select className="field" value={draft.breakdown} onChange={set('breakdown')}>
            {SCENE_BREAKDOWNS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>
        </label>
        <label className="label col-span-2">Location
          <select className="field" value={draft.location_id} onChange={set('location_id')}>
            <option value="">{NONE}</option>
            {locationChoices(locations, scene?.location_id).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          {(() => {
            const at = locations.find((l) => l.id === draft.location_id);
            return at ? <OpenLink to={itemPath.location(projectId, at.id)}>Open {at.name} on the Locations page</OpenLink> : null;
          })()}
        </label>
        <div className="label col-span-full">Cast
          <TagPicker tags={characters} selected={cast} onChange={setCast} onCreate={createCharacter} noun="character" listLabel="Characters in this scene" maxLength={100} />
          {cast.length > 0 && (
            <span className="flex flex-wrap gap-x-4">
              {cast.map((id) => {
                const ch = characters.find((x) => x.id === id);
                return ch ? <OpenLink key={id} to={itemPath.character(projectId, id)}>Open {ch.name}</OpenLink> : null;
              })}
            </span>
          )}
        </div>
        <div className="label col-span-full">Elements
          <TagPicker tags={elements} selected={elementIds} onChange={setElementIds} onCreate={createElement} noun="element" listLabel="Elements in this scene" maxLength={100} />
          {elementIds.length > 0 && (
            <span className="flex flex-wrap gap-x-4">
              {elementIds.map((id) => {
                const el = elements.find((x) => x.id === id);
                return el ? <OpenLink key={id} to={itemPath.element(projectId, id)}>Open {el.name}</OpenLink> : null;
              })}
            </span>
          )}
          <span className="hint">Props, wardrobe, vehicles, effects. Type a new one and press Enter to add it to the Elements page.</span>
        </div>
        <label className="label col-span-full">Other needs
          <textarea className="field" rows={2} value={draft.needs} maxLength={2000} placeholder="Anything else, e.g. train arrival timing" onChange={set('needs')} />
        </label>
      </form>
      {scene && (
        <div className="flex flex-col gap-2 px-4 pb-4 sm:px-6">
          {/* Notes have their own section, so they stay at hand with the shot list folded away. */}
          <SceneNotes sceneId={scene.id} canManage={isAdmin} />
          <ShotList scene={scene} onChanged={onShotsChanged} onBack={onShotsBack} />
          <ItemMentions projectId={projectId} kind="scene" id={scene.id} />
          <ItemJournal projectId={projectId} kind="scene" id={scene.id} />
          {isAdmin && <ItemHistory companyId={project.company_id} kind="scenes" id={scene.id} refresh={`${scene.updated_at}${scene.shots}`} />}
          {canDelete && <button type="button" className="btn btn-danger sm:w-auto sm:self-start" onClick={remove}>Delete scene</button>}
        </div>
      )}
      <div className="item-form-foot">
        {isNew ? <>
          <button type="button" className="btn btn-secondary !w-auto" onClick={onClose}>Cancel</button>
          <button type="submit" form={formId} className="btn ml-auto !w-auto" data-pin="2"><Icon name="check" size={20} />Create scene</button>
        </> : <>
          <button type="button" className="btn-link inline-flex min-h-11 items-center gap-1.5 px-3" disabled={!changed} onClick={undo}><Icon name="undo" size={20} />Undo changes</button>
          {changed && <span className="hint">Unsaved changes</span>}
          <button type="submit" form={formId} className="btn ml-auto !w-auto" disabled={!changed} data-pin="2"><Icon name="check" size={20} />Save</button>
        </>}
      </div>
    </aside>
  );
}

// ---- Shots --------------------------------------------------------------------

interface ShotRow {
  id: string; n: number; done: boolean; description: string; size: string; angle: string; movement: string;
  lens: string; equipment: string; est: string;
  /** The note as plain words (what the cell edits), and as stored (with its mentions). */
  notes: string; notesRaw: string;
}
const shotRow = (s: Shot, i: number): ShotRow => ({
  id: s.id, n: i + 1, done: s.done, description: s.description, size: s.size ?? '', angle: s.angle ?? '', movement: s.movement ?? '',
  lens: s.lens ?? '', equipment: s.equipment ?? '', est: s.est_minutes == null ? '' : String(s.est_minutes), notes: notePlain(s.notes), notesRaw: s.notes ?? '',
});

/** Estimated minutes as typed: blank is null; a whole number from 0 to 1440. */
function parseMinutes(text: string): number | null {
  const t = text.trim().replace(/\s*m(in(ute)?s?)?$/i, '');
  if (!t) return null;
  if (!/^\d+$/.test(t) || Number(t) > 1440) throw new Error('Estimated time is a number of minutes, like 30.');
  return Number(t);
}

/** A scene's shot list: shots in shooting order, ticked off on set. */
function ShotList({ scene, onChanged, onBack }: { scene: Scene; onChanged: () => Promise<void>; onBack?: () => void }) {
  const { projectId } = useProject();
  const { mentionables } = useNoteMentionables();
  const mentionRef = useRef(mentionables);
  mentionRef.current = mentionables;
  const [shots, setShots] = useState<Shot[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newShot, setNewShot] = useState('');
  // Cards or the table; opens on the cards every time (Michael, 2026-12-06).
  const [view, setView] = useState<'cards' | 'table'>('cards');
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const gridRef = useRef<InmanGridInstance<ShotRow> | null>(null);

  const load = useCallback(async () => {
    try { setShots(await api.shots(scene.id)); } catch (e) { setError(errorText(e)); }
  }, [scene.id]);
  useEffect(() => { load(); }, [load]);

  const run: Run = async (fn) => {
    setError(null);
    let ok = true;
    try { await fn(); } catch (e) { setError(errorText(e)); ok = false; }
    await load();
    await onChanged();
    return ok;
  };
  const runRef = useRef(run);
  runRef.current = run;

  // Full screen: just the shot list (no forms); + Add shot adds New shot and starts typing it.
  const fs = useTableFullScreen('mp-shots-full', {
    what: 'shots', section: 'project.scenes.shots', refresh: load,
    enter: () => { if (!confirmDiscard()) return false; setSelectedId(null); },
    add: { label: 'Add shot', onAdd: () => void addInTable() },
    back: onBack ? { label: 'Scenes', onBack } : undefined, keep: { selected: selectedId, select: (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); } } });
  async function addInTable() {
    let id = '';
    if (await run(async () => { id = (await api.createShot(scene.id, { description: 'New shot' })).id; })) {
      setReveal({ id, n: Date.now() });
      editNewRow(() => gridRef.current, id, 'description');
    }
  }

  const rows = useMemo(() => shots.map(shotRow), [shots]);
  const options = useMemo(() => ({
    rowId: (r: ShotRow) => r.id,
    toolbar: {}, toolbarButtons: fs.toolbarButtons, groupPanel: false, statusBar: false,
    selection: fs.full ? null : 'single', rowClickSelection: true, rowReorder: true,
    emptyMessage: 'No shots yet',
    columns: [
      { field: 'n', header: '#', type: 'number', width: 60, filter: false },
      {
        // One tap ticks a shot done, so it works on set from a phone.
        field: 'done', header: 'Done', width: 80, filter: 'set', sortable: true,
        render: ({ data }: { data: ShotRow }) => {
          const box = document.createElement('input');
          box.type = 'checkbox';
          box.checked = data.done;
          box.className = 'grid-check';
          box.setAttribute('aria-label', `Shot ${data.n} done`);
          // Keep the grid from selecting the row (and redrawing the box) under the tap.
          for (const ev of ['pointerdown', 'mousedown', 'dblclick'] as const) box.addEventListener(ev, (e) => e.stopPropagation());
          box.addEventListener('click', (e) => { e.stopPropagation(); runRef.current(() => api.updateShot(data.id, { done: box.checked })); });
          return box;
        },
      },
      { field: 'description', header: 'Shot', width: 260, editable: true, editor: 'textarea' },
      { field: 'size', header: 'Size', width: 150, editable: true, editor: 'select', editorOptions: withNone(SHOT_SIZES), render: dd },
      { field: 'angle', header: 'Angle', width: 130, editable: true, editor: 'select', editorOptions: withNone(SHOT_ANGLES), render: dd },
      { field: 'movement', header: 'Movement', width: 130, editable: true, editor: 'select', editorOptions: withNone(SHOT_MOVEMENTS), render: dd },
      { field: 'lens', header: 'Lens', width: 90, editable: true },
      { field: 'equipment', header: 'Equipment', width: 180, editable: true },
      { field: 'est', header: 'Est. minutes', width: 120, editable: true },
      {
        field: 'notes', header: 'Notes', width: 220, editable: true, editor: 'textarea',
        render: ({ data }: { data: ShotRow }) => gridNoteHtml(data.notesRaw, projectId),
      },
    ],
  }), [projectId, fs.toolbarButtons, fs.full]);

  async function saveCell(e: { data: ShotRow; column: string; newValue: unknown }) {
    const v = String(e.newValue ?? '').trim();
    const patch: ShotInput = {};
    switch (e.column) {
      case 'description': if (!v) { await load(); return; } patch.description = v; break;
      case 'size': case 'angle': case 'movement': patch[e.column] = picked(v); break;
      case 'lens': case 'equipment': patch[e.column] = v || null; break;
      case 'notes': patch.notes = relinkMentions(v, e.data.notesRaw, mentionRef.current) || null; break;
      case 'est': break;
      default: await load(); return;
    }
    await run(async () => {
      if (e.column === 'est') patch.est_minutes = parseMinutes(v);
      return api.updateShot(e.data.id, patch);
    });
  }

  async function reordered() {
    const ids = gridRef.current?.getRows().map((r) => r.id) ?? [];
    if (ids.length) await run(() => api.orderShots(scene.id, ids));
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    const description = newShot.trim();
    if (!description || !confirmDiscard()) return;
    let id = '';
    if (await run(async () => { id = (await api.createShot(scene.id, { description })).id; })) {
      setNewShot('');
      setSelectedId(id);
      setReveal({ id, n: Date.now() });
      scrollToForm(id);
    }
  }

  const index = shots.findIndex((s) => s.id === selectedId);
  const selected = index >= 0 ? shots[index] : null;
  const done = shots.filter((s) => s.done).length;
  const minutes = shots.reduce((n, s) => n + (s.est_minutes ?? 0), 0);
  const summary = shots.length ? `${done} of ${shots.length} done${minutes ? `, about ${minutesLabel(minutes)}` : ''}` : undefined;
  // The cards' search, shared with the table's (per scene); a shot keeps its number while searching.
  const search = useCardSearch(`project.scenes.shots.${scene.id}`, rows);

  return (
    <Section id="project.scenes.shots" title="Shot list" level="h4" summary={summary}
      actions={rows.length > 0 && !fs.full ? (
        <Segmented label="Show shots as" value={view} onChange={setView}
          options={[{ value: 'cards', label: 'Cards', icon: 'grid_view' }, { value: 'table', label: 'Table', icon: 'table_rows' }]} />
      ) : undefined}>
      <form className="form-row mb-2" onSubmit={add}>
        <input className="field" placeholder="New shot, e.g. Wide of diner, Maya enters" aria-label="New shot" value={newShot} maxLength={500}
          onChange={(e) => setNewShot(e.target.value)} required />
        <button type="submit" className="btn" data-pin>Add shot</button>
      </form>
      {!fs.full && error && <p className="error">{error}</p>}
      <div className="flex flex-col gap-4">
        {view === 'cards' && !fs.full && rows.length > 0 && (
          <CardSearch text={search.text} onChange={search.setText} shown={search.shown.length} total={shots.length} what="shots" />
        )}
        {view === 'cards' && !fs.full && search.shown.length > 0 && (
          <ShotCards shots={shots} only={search.searching ? new Set(search.shown.map((r) => r.id)) : null} selectedId={selectedId} run={run} onOrder={(ids) => run(() => api.orderShots(scene.id, ids))}
            onOpen={(id) => { if (selectedId !== id && confirmDiscard()) { setSelectedId(id); scrollToForm(id); } }} />
        )}
        {(view === 'table' || fs.full) && (
        <FullScreenTable fs={fs} title={`Shot list, scene ${scene.number}`} summary={summary} messages={error && <p className="error">{error}</p>}>
          {(t) => (
            <InmanGrid stateId="project.scenes.shots" searchKey={`project.scenes.shots.${scene.id}`} options={options} rows={rows} columnsTarget={t.columnsTarget}
              height={t.height ?? gridHeight(136, rows.length, 360 + 56)} reveal={reveal}
              onReady={(g) => { gridRef.current = g; }}
              on={{
                cellValueChanged: saveCell,
                rowsReordered: reordered,
                selectionChanged: (r: ShotRow[]) => { if (fs.full) return; const id = r[0]?.id ?? null; if (id !== selectedId && confirmDiscard()) setSelectedId(id); },
              }} />
          )}
        </FullScreenTable>
        )}
        {selected && !fs.full && <ShotForm key={selected.id} shot={selected} n={index + 1} run={run} onDeleted={() => setSelectedId(null)} onClose={() => { if (confirmDiscard()) setSelectedId(null); }} />}
      </div>
      {rows.length > 0 && <p className="hint mt-2">Tick Done as each shot is captured.{view === 'cards' && search.searching ? ' Clear the search to change the shooting order.' : ` Drag the handle at the left of a ${view === 'table' ? 'row' : 'card'} to change the shooting order; the shot numbers follow.`}{view === 'cards' ? ' Tap a shot to change it.' : ''}</p>}
    </Section>
  );
}

/**
 * A scene's shots as cards, in shooting order. Drag a card by its handle (finger, pen or
 * mouse) to move it; the new order saves when you let go and the numbers follow. On a
 * keyboard, the handle's up and down arrow keys move it one place. Tap a card to open it.
 */
function ShotCards({ shots, only, selectedId, run, onOpen, onOrder }: {
  /** While searching: the shots that match (the rest are hidden, and the order can't be changed). */
  only: Set<string> | null;
  shots: Shot[]; selectedId: string | null; run: Run; onOpen: (id: string) => void; onOrder: (ids: string[]) => Promise<unknown>;
}) {
  const { order, drag, listRef, handle } = useDragOrder(shots.map((s) => s.id), onOrder);
  const byId = new Map(shots.map((s) => [s.id, s]));
  return (
    <ol ref={listRef} className="char-cards shot-cards" aria-label="Shots, in shooting order">
      {order.map((id, i) => {
        const sh = byId.get(id);
        if (!sh || (only && !only.has(id))) return null;
        return (
          <li key={id} className={`card char-card shot-card ${selectedId === id ? 'on' : ''} ${drag === id ? 'dragging' : ''} ${sh.done ? 'is-done' : ''}`}>
            {!only && (
              <button type="button" className="sched-handle" {...handle(id)} aria-label={`Move shot ${i + 1} (drag, or use the up and down arrow keys)`} title="Drag to move">
                <Icon name="drag_indicator" />
              </button>
            )}
            <div role="button" tabIndex={0} className="shot-body" aria-pressed={selectedId === id}
              onClick={() => onOpen(id)}
              onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); onOpen(id); } }}>
              <span className="top">
                <span className="badge" style={{ background: sh.done ? 'var(--color-accent)' : '#5f6b62' }}>{i + 1}</span>
                <span className="min-w-0 flex-1"><b className={sh.done ? 'line-through' : ''}>{sh.description}</b>
                  <small>{[sh.size, sh.angle, sh.movement, sh.lens].filter(Boolean).join(' · ') || 'No size or angle yet'}</small></span>
                <label className="check shrink-0 text-sm" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" checked={sh.done} aria-label={`Shot ${i + 1} done`} onChange={(e) => run(() => api.updateShot(sh.id, { done: e.target.checked }))} />Done
                </label>
              </span>
              {sh.notes && <span className="desc">{notePlain(sh.notes)}</span>}
              {(sh.est_minutes != null || sh.equipment) && <span className="stats">
                {sh.est_minutes != null && <span><b>{sh.est_minutes}</b>min</span>}
                {sh.equipment && <span>{sh.equipment}</span>}
              </span>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function ShotForm({ shot, n, run, onDeleted, onClose }: { shot: Shot; n: number; run: Run; onDeleted: () => void; onClose: () => void }) {
  const initial = useMemo(() => ({
    description: shot.description, size: shot.size ?? '', angle: shot.angle ?? '', movement: shot.movement ?? '', lens: shot.lens ?? '',
    equipment: shot.equipment ?? '', est: shot.est_minutes == null ? '' : String(shot.est_minutes), notes: shot.notes ?? '', done: shot.done ? 'yes' : '',
  }), [shot]);
  type Draft = typeof initial;
  const [draft, setDraft] = useState(initial);
  const keys = Object.keys(initial) as (keyof Draft)[];
  const changed = keys.some((k) => draft[k].trim() !== initial[k]);
  useUnsaved(changed);
  useFollowSaved(initial, draft, () => setDraft(initial));
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });

  async function save(e: FormEvent) {
    e.preventDefault();
    const d = Object.fromEntries(keys.map((k) => [k, draft[k].trim()])) as Draft;
    if (await run(() => {
      const patch: ShotInput = {};
      if (d.description !== initial.description) { if (!d.description) throw new Error('Describe the shot.'); patch.description = d.description; }
      for (const k of ['size', 'angle', 'movement', 'lens', 'equipment', 'notes'] as const) if (d[k] !== initial[k]) patch[k] = d[k] || null;
      if (d.est !== initial.est) patch.est_minutes = parseMinutes(d.est);
      if (d.done !== initial.done) patch.done = d.done === 'yes';
      return api.updateShot(shot.id, patch);
    })) setDraft(d);
  }

  async function remove() {
    if (window.confirm(`Delete shot ${n}?`) && await run(() => api.deleteShot(shot.id))) onDeleted();
  }

  const pick = (k: 'size' | 'angle' | 'movement', label: string, list: string[]) => (
    <label className="label">{label}
      <select className="field" value={draft[k]} onChange={set(k)}>
        <option value="">{NONE}</option>
        {/* Keep a value that isn't in the list (a company's own) choosable. */}
        {[...list, ...(draft[k] && !list.includes(draft[k]) ? [draft[k]] : [])].map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
    </label>
  );

  return (
    <div data-pin-scope data-form-for={shot.id} data-form-label={`Shot ${n}`} className="flex flex-col gap-2 rounded-md border border-line p-3">
      <div className="flex items-center gap-2">
        <p className="m-0 min-w-0 flex-1 font-semibold">Shot {n}</p>
        <FormClose onClose={onClose} />
      </div>
      <form className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-x-4" onSubmit={save}>
        <label className="label md:col-span-2">Shot
          <textarea className="field" rows={2} value={draft.description} maxLength={500} required onChange={set('description')} />
        </label>
        {pick('size', 'Size', SHOT_SIZES)}
        {pick('angle', 'Angle', SHOT_ANGLES)}
        {pick('movement', 'Movement', SHOT_MOVEMENTS)}
        <label className="label">Lens
          <input className="field" value={draft.lens} maxLength={40} placeholder="35mm" onChange={set('lens')} />
        </label>
        <label className="label">Equipment
          <input className="field" value={draft.equipment} maxLength={300} placeholder="Dolly and track" onChange={set('equipment')} />
        </label>
        <label className="label">Estimated minutes
          <input className="field" value={draft.est} maxLength={5} inputMode="numeric" placeholder="30" onChange={set('est')} />
        </label>
        <div className="label md:col-span-2">Notes
          <NoteBox rows={2} label="Notes" value={draft.notes} maxLength={1500} placeholder="Type @ to mention someone or something" onChange={(notes) => setDraft({ ...draft, notes })} />
        </div>
        <label className="check md:col-span-2">
          <input type="checkbox" checked={draft.done === 'yes'} onChange={(e) => setDraft({ ...draft, done: e.target.checked ? 'yes' : '' })} />
          Done
        </label>
        <div className="flex gap-2 md:col-span-2">
          <button type="submit" className="btn flex-1 whitespace-nowrap md:flex-none" disabled={!changed} data-pin="2">Save shot</button>
          <button type="button" className="btn btn-secondary" disabled={!changed} onClick={() => setDraft(initial)}>Undo changes</button>
        </div>
        {changed && <p className="hint md:col-span-2">Unsaved changes.</p>}
      </form>
      <button className="btn btn-danger sm:w-auto sm:self-start" onClick={remove}>Delete shot</button>
    </div>
  );
}
