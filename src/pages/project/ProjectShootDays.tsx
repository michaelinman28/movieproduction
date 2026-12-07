import { FullScreenTable, editNewRow, openSubFull, subFullButton, useTableFullScreen } from '../../components/FullScreenTable';
import { FormClose } from '../../components/FormTitle';
import { EmptyStart } from '../../components/EmptyStart';
import { DayRow as DayRowCard } from '../../components/shoot/DayVisuals';
import { PickManyMenu } from '../../components/PickManyMenu';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useDragOrder } from '../../lib/dragOrder';
import { CardsOrTable } from '../../components/budget/MoneyCards';
import { createPortal } from 'react-dom';
import { ItemJournal } from '../../components/ItemJournal';
import { TableHint } from '../../components/TableHint';
import { Link, Navigate, useParams } from 'react-router-dom';
import { Segmented } from '../../components/Segmented';
import { Icon, type IconName } from '../../components/Icon';
import { Avatar } from '../../components/Avatar';
import { NewItemForm } from '../../components/NewItemForm';
import { LatticeGrid, ROW_H, type PickMany, gridDropdown, gridEsc, gridLink, gridLinkHtml, gridLinkList, gridHeight } from '../../components/LatticeGrid';
import { OpenLink } from '../../components/OpenLink';
import { TagPicker } from '../../components/TagPicker';
import { characterChoices, characterIdsPlayedBy, characterLabel, setCharactersPlayed } from '../../lib/casting';
import { Section } from '../../components/Section';
import { ItemHistory } from '../../components/ItemHistory';
import {
  api, type Character, type Location, type Scene, type ShootDay, type ShootDayCall, type ShootDayCallInput, type ShootDayInput, type ShootDayItem, type ShootItemKind,
} from '../../lib/api';
import { useAuth } from '../../lib/auth';
import {
  NONE, SCENE_INT_EXT, SCENE_TIMES, SHOOT_ITEM_KINDS, castLabel, clockLabel, dateRange, clockValue, displayName, errorText, labelOf, pagesLabel, parseTime, shortDate, longDate,
} from '../../lib/format';
import type { Role } from '../../lib/database.types';
import { scrollToForm, useOpenFromLink } from '../../lib/reveal';
import { itemPath } from '../../lib/links';
import { confirmDiscard, useUnsaved, useFollowSaved } from '../../lib/unsaved';
import type { LatticeGridInstance } from '../../vendor/lattice-grid/lattice-grid';
import { useProject } from './ProjectLayout';
import { NoteBox } from '../../components/NoteBox';
import { gridNoteHtml, notePlain, relinkMentions, useNoteMentionables } from '../../lib/mentions';
import { ItemMentions } from '../../components/ItemMentions';
import { CardSearch } from '../../components/CardSearch';
import { useCardSearch } from '../../lib/cardSearch';

type Run = (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;


/** Where a day can be: every location not marked Not using, plus the ones it's already at. */
const locationChoices = (locations: Location[], currentIds: string[] = []) =>
  locations.filter((l) => l.status !== 'not_using' || currentIds.includes(l.id));

/** Where someone stands with the sent call sheet. */
export function callStatus(day: Pick<ShootDay, 'version'>, c: Pick<ShootDayCall, 'viewed_version' | 'confirmed_version'>) {
  if (!day.version) return 'Not sent';
  if (c.confirmed_version === day.version) return 'Confirmed';
  if (c.viewed_version === day.version) return 'Viewed';
  return c.confirmed_version ? 'Confirmed an old version' : 'Waiting';
}

/** A person's department, from their first project role that has one. */
export function departmentOf(roleIds: string[], roles: Role[]) {
  for (const id of roleIds) { const r = roles.find((x) => x.id === id); if (r?.department) return r.department; }
  return '';
}

const TIME_FIELDS = ['crew_call', 'shooting_call', 'lunch', 'wrap'] as const;
/** Lunch defaults to 6 hours after the general crew call ('07:00' -> '13:00'). */
const lunchAfter = (crew: string | null | undefined) => {
  const m = crew?.match(/^(\d{1,2}):(\d{2})/);
  return m ? `${String((Number(m[1]) + 6) % 24).padStart(2, '0')}:${m[2]}` : '';
};
/** The lunch to set when the crew call changes: 6 hours later, unless someone has picked a different lunch. */
const followLunch = (oldCrew: string | null | undefined, newCrew: string | null | undefined, lunch: string | null | undefined) =>
  !clockValue(lunch) || clockValue(lunch) === lunchAfter(oldCrew) ? lunchAfter(newCrew) : null;

// ---- Days ---------------------------------------------------------------------

interface DayRow {
  id: string; day: string; date: string; title: string; note: string; noteRaw: string; locations: string;
  crew_call: string; shooting_call: string; lunch: string; wrap: string;
  scenes: string; pages: string; sent: string; confirmed: string; open: string;
  locationIds: string[]; sceneIds: string[];
}

/**
 * A project's shoot days, by date. Each day has one or more locations, times, a schedule of
 * scenes and breaks, and the people called; its call sheet is built from all that.
 */
export function ProjectShootDays() {
  const { project, projectId, isAdmin, locations, reloadLocations } = useProject();
  const { mentionables } = useNoteMentionables();
  const mentionRef = useRef(mentionables);
  mentionRef.current = mentionables;
  // Cast only read the days and open their own call sheet; crew plan them.
  const readOnly = project.view === 'cast';
  const { session } = useAuth();
  const me = session?.user.id;
  const [days, setDays] = useState<ShootDay[]>([]);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [d, s] = await Promise.all([api.shootDays(projectId), api.scenes(projectId)]);
      setDays(d);
      setScenes(s);
    } catch (e) { setError(errorText(e)); }
    setLoaded(true);
  }, [projectId]);
  useEffect(() => { load(); reloadLocations(); }, [load, reloadLocations]);

  const run: Run = async (fn, ok) => {
    setError(null);
    setNotice(null);
    try { await fn(); } catch (e) { setError(errorText(e)); await load(); return false; }
    if (ok) setNotice(ok);
    await load();
    return true;
  };

  const sceneNumber = useCallback((id: string) => scenes.find((s) => s.id === id)?.number ?? '?', [scenes]);
  // From Shoot days' full screen, a row's Schedule button opens its schedule in full screen;
  // leaving that comes back here, still in full screen.
  const [scheduleFrom, setScheduleFrom] = useState<string | null>(null);
  function openSchedule(id: string) {
    openSubFull('mp-schedule-full');
    setScheduleFrom(id);
    setSelectedId(id);
    fs.setFull(false);
  }
  function backFromSchedule() {
    const id = scheduleFrom;
    setScheduleFrom(null);
    setSelectedId(null);
    fs.setFull(true);
    if (id) setReveal({ id, n: Date.now() });
  }
  function onTableDown(ev: React.MouseEvent<HTMLDivElement>) {
    const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-open-schedule]');
    if (!b || ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    openSchedule(b.dataset.openSchedule!);
  }

  // Cards every visit (not remembered); Table is the switch. Both open the same day form below.
  const [view, setView] = useState<'cards' | 'table'>('cards');
  /** Selects a day, highlights it and opens its form. */
  function open(id: string) {
    fs.setFull(false);
    setSelectedId(id);
    setReveal({ id, n: Date.now() });
    scrollToForm(id);
  }
  // A link from elsewhere (?open=<day>) opens that day's form.
  useOpenFromLink((id) => days.some((d) => d.id === id), open);
  const rows = useMemo(() => days.map((d): DayRow => ({
    id: d.id, day: `${d.day_number} of ${d.total_days}`, date: d.shoot_date, title: d.title ?? '', note: notePlain(d.note), noteRaw: d.note ?? '',
    locations: d.location_ids.map((id) => locations.find((l) => l.id === id)?.name).filter(Boolean).join(', '),
    crew_call: clockLabel(d.crew_call), shooting_call: clockLabel(d.shooting_call), lunch: clockLabel(d.lunch), wrap: clockLabel(d.wrap),
    scenes: d.scene_ids.map(sceneNumber).join(', '), pages: pagesLabel(d.pages_eighths || null),
    sent: d.version ? `Version ${d.version}` : 'Not sent', confirmed: d.version ? `${d.confirmed} of ${d.called}` : '', open: 'Call sheet',
    locationIds: d.location_ids, sceneIds: d.scene_ids,
  })), [days, locations, sceneNumber]);
  // Full screen and Refresh, the standard for every major table.
  const fs = useTableFullScreen('mp-shoot-days-full', { what: 'shoot days', section: 'project.shootDays', refresh: load, enter: () => { if (!confirmDiscard()) return false; setSelectedId(null); }, add: { label: 'Add shoot day', onAdd: () => void addInTable() },
    keep: { selected: selectedId, select: (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); } } });
  // The table, for starting to type in a row added in full screen.
  const fsGrid = useRef<unknown>(null);

  // Master/detail: the arrow in each day's Day cell opens its schedule as a table inside the row.
  // lattice-grid draws the detail box; React fills it through a portal (ScheduleDetail).
  // Which days are open is kept here, so it survives the table being rebuilt (full screen on or off).
  const [openDays, setOpenDays] = useState<Set<string>>(new Set());
  const openDaysRef = useRef(openDays);
  openDaysRef.current = openDays;
  const [detailBoxes, setDetailBoxes] = useState<Map<string, HTMLElement>>(new Map());
  // Each open day's detail height, once its schedule has loaded (until then a guess from its scenes).
  const detailHeights = useRef(new Map<string, number>());
  const [, setSized] = useState(0);
  type MdGrid = { detailOpen: Set<string>; toggleDetail: (n: { id: string }) => void; _flatten: () => void; _afterModelChange: () => void; _rendered: unknown };
  const mdGrid = useRef<MdGrid | null>(null);
  const masterReady = useCallback((g: unknown) => {
    fsGrid.current = g;
    const m = g as MdGrid;
    if (readOnly || !m.detailOpen) return;
    mdGrid.current = m;
    const toggle = m.toggleDetail.bind(m);
    m.toggleDetail = (n) => { toggle(n); setOpenDays(new Set(m.detailOpen)); };
    if (openDaysRef.current.size) {
      openDaysRef.current.forEach((id) => m.detailOpen.add(id));
      m._flatten();
      m._afterModelChange();
    }
  }, [readOnly]);
  const sizeDetail = useCallback((id: string, items: number) => {
    const h = detailHeight(items);
    const m = mdGrid.current;
    if (detailHeights.current.get(id) === h || !m) return;
    detailHeights.current.set(id, h);
    setSized((n) => n + 1);
    m._rendered = null;
    m._afterModelChange();
  }, []);

  const locationById = useMemo(() => new Map(locations.map((l) => [l.id, l])), [locations]);

  const options = useMemo(() => ({
    rowId: (r: DayRow) => r.id,
    toolbar: {}, groupPanel: false, statusBar: false,
    // Refresh and Full screen sit at the right of the toolbar (the full screen standard).
    toolbarButtons: fs.toolbarButtons, searchPlaceholder: 'Search shoot days',
    selection: fs.full ? null : 'single', rowClickSelection: true,
    emptyMessage: 'No shoot days yet',
    // Only full screen, which has no forms: the normal table has the day's Schedule in its form.
    ...(readOnly || !fs.full ? {} : {
      masterDetail: true,
      detailHeight: (r: DayRow) => detailHeights.current.get(r.id) ?? detailHeight(r.sceneIds.length + 1),
      detailRenderer: ({ data, container }: { data: DayRow; container: HTMLElement }) => {
        // Called while the grid draws: hand the box to React just after.
        container.dataset.n = String(++detailBoxCount);
        queueMicrotask(() => setDetailBoxes((m) => new Map(m).set(data.id, container)));
      },
    }),
    columns: [
      { field: 'day', header: 'Day', width: readOnly || !fs.full ? 90 : 112, filter: false, sortable: false, pinned: 'left' },
      // Full screen has no forms: this opens the day's schedule in full screen instead.
      ...(fs.full && !readOnly ? [{
        field: 'scheduleOpen', header: 'Schedule', width: 130, filter: false, sortable: false,
        render: ({ data }: { data: DayRow }) => (data ? subFullButton('open-schedule', data.id, 'Schedule', `Open day ${data.day}'s schedule in full screen`) : ''),
      }] : []),
      { field: 'date', header: 'Date', type: 'date', width: 130, editable: true, render: ({ value }: { value: string }) => gridEsc(value ? shortDate(value) : '') },
      { field: 'open', header: '', width: 110, sortable: false, filter: false, render: ({ data }: { data: DayRow }) => gridLink('Call sheet', `/projects/${projectId}/shoot-days/${data.id}`) },
      { field: 'title', header: 'Title', width: 160, editable: true },
      {
        field: 'note', header: 'Title note', width: 220, editable: true, editor: 'textarea', wrap: true,
        render: ({ data }: { data: DayRow }) => gridNoteHtml(data.noteRaw, projectId),
      },
      {
        // The same list as the Locations box in the day's form; the first is the main one.
        field: 'locations', header: 'Locations', width: 220,
        pickMany: {
          choices: (r: DayRow) => locationChoices(locations, r.locationIds).map((l) => ({ id: l.id, name: l.name })),
          selected: (r: DayRow) => r.locationIds,
          editable: !readOnly,
        } satisfies PickMany<DayRow>,
        tooltip: () => 'Where the day shoots, in order. The first is the main one: the crew call is there and the weather is looked up for it.',
        render: ({ data }: { data: DayRow }) => {
          const list = gridLinkList(data.locationIds.map((id) => locationById.get(id)).filter(Boolean).map((l) => ({
            text: l!.name, to: itemPath.location(projectId, l!.id), title: `Open ${l!.name} on the Locations page`,
          })));
          return readOnly ? (list || gridEsc(NONE)) : gridDropdown(data.locationIds.length ? list : gridEsc(NONE));
        },
      },
      { field: 'crew_call', header: 'Crew call', width: 110, editable: true },
      { field: 'shooting_call', header: 'Shooting call', width: 120, editable: true },
      { field: 'lunch', header: 'Lunch', width: 100, editable: true },
      { field: 'wrap', header: 'Est. wrap', width: 110, editable: true },
      {
        field: 'scenes', header: 'Scenes', width: 150, filterSplit: ',',
        render: ({ data }: { data: DayRow }) => gridLinkList(data.sceneIds.map((id) => ({
          text: sceneNumber(id), to: itemPath.scene(projectId, id), title: `Open scene ${sceneNumber(id)} on the Scenes page`,
        }))),
      },
      { field: 'pages', header: 'Pages', width: 90, filter: false },
      { field: 'sent', header: 'Call sheet', width: 130, filter: 'set', render: ({ value }: { value: string }) => (value ? `<span class="chip-status ${value === 'Not sent' ? '' : 'ok'}">${gridEsc(value === 'Not sent' ? 'Draft' : `Sent ${value.replace('Version ', 'v')}`)}</span>` : '') },
      ...(readOnly ? [] : [{ field: 'confirmed', header: 'Confirmed', width: 110, filter: false }]),
    ].map((c) => (readOnly ? { ...c, editable: false } : c)),
  }), [locations, locationById, projectId, sceneNumber, readOnly, fs.full]);

  async function saveCell(e: { data: DayRow; column: string; newValue: unknown }) {
    const v = Array.isArray(e.newValue) ? '' : String(e.newValue ?? '').trim();
    const patch: ShootDayInput = {};
    if (e.column === 'date') { if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) { await load(); return; } patch.shoot_date = v; }
    else if (e.column === 'title') patch.title = v || null;
    else if (e.column === 'note') patch.note = relinkMentions(v, e.data.noteRaw, mentionRef.current) || null;
    else if (e.column === 'locations') {
      // Keep the order the day already has; newly ticked locations go at the end.
      const picked = Array.isArray(e.newValue) ? e.newValue as string[] : [];
      patch.location_ids = [...e.data.locationIds.filter((id) => picked.includes(id)), ...picked.filter((id) => !e.data.locationIds.includes(id))];
    }
    else if ((TIME_FIELDS as readonly string[]).includes(e.column)) { /* parsed below */ }
    else { await load(); return; }
    await run(async () => {
      if ((TIME_FIELDS as readonly string[]).includes(e.column)) patch[e.column as typeof TIME_FIELDS[number]] = parseTime(v);
      // A new crew call moves a blank (or still default) lunch to 6 hours after it.
      const was = days.find((d) => d.id === e.data.id);
      if (e.column === 'crew_call' && was) { const l = followLunch(was.crew_call, patch.crew_call, was.lunch); if (l !== null) patch.lunch = l || null; }
      return api.updateShootDay(e.data.id, patch);
    });
  }

  // Full screen has no forms: add the day after the last shoot day (or today) as a row and start on its date.
  async function addInTable() {
    const last = days.map((d) => d.shoot_date).sort().at(-1);
    const d = last ? new Date(`${last}T12:00:00`) : new Date();
    if (last) d.setDate(d.getDate() + 1);
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    let id = '';
    if (await run(async () => { id = (await api.createShootDay(projectId, { shoot_date: date })).id; }, `Added ${shortDate(date)}. Change its date if you need to, then fill in the rest of the row.`)) {
      setReveal({ id, n: Date.now() });
      editNewRow(() => fsGrid.current, id, 'date');
    }
  }
  // Add opens a blank form (no date box beside the table); Create saves it and opens its full form.
  const [adding, setAdding] = useState(false);
  function startAdd() {
    if (!confirmDiscard()) return;
    fs.setFull(false);
    setSelectedId(null);
    setAdding(true);
    window.setTimeout(() => scrollToForm('new'), 50);
  }
  async function create(v: Record<string, string>) {
    let id = '';
    const ok = await run(async () => {
      id = (await api.createShootDay(projectId, {
        shoot_date: v.shoot_date, title: v.title.trim() || null, crew_call: v.crew_call || null,
        ...(v.location ? { location_ids: [v.location] } : {}),
      })).id;
    }, `Added ${shortDate(v.shoot_date)}. Add its scenes and call people in its form.`);
    if (ok) { setAdding(false); open(id); }
    return ok;
  }
  // A new day starts on the day after the last one (or today).
  const nextDate = (() => {
    const last = [...days].map((d) => d.shoot_date).sort().pop();
    const d = last ? new Date(`${last}T12:00:00`) : new Date();
    if (last) d.setDate(d.getDate() + 1);
    return d.toLocaleDateString('en-CA');
  })();

  // The table grows by its open row details (up to a cap, then it scrolls inside).
  const openDetailsHeight = !fs.full ? 0 : Math.min(900, days.filter((d) => openDays.has(d.id))
    .reduce((h, d) => h + (detailHeights.current.get(d.id) ?? detailHeight(d.scene_ids.length + 1)), 0));
  const selected = days.find((d) => d.id === selectedId) ?? null;
  const sent = days.filter((d) => d.version).length;
  const sortedDates = days.map((d) => d.shoot_date).sort();
  const allPages = days.reduce((n, d) => n + (d.pages_eighths || 0), 0);
  const summary = days.length ? [sortedDates.length > 1 ? dateRange(sortedDates[0], sortedDates[sortedDates.length - 1]) : shortDate(sortedDates[0]),
    `${days.length} ${days.length === 1 ? 'day' : 'days'}`, allPages ? `${pagesLabel(allPages)} pages` : '', sent ? `${sent} sent` : ''].filter(Boolean).join(' · ') : undefined;

  // The Cards view's search, shared with the table's: the day, its row, and its scenes' and locations' names.
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const search = useCardSearch('project.shootDays', days, (d) => [rowById.get(d.id),
    d.scene_ids.map((id) => scenes.find((sc) => sc.id === id)?.set_name), d.location_ids.map((id) => locations.find((l) => l.id === id)?.address)]);

  if (!loaded) return <p className="text-muted">Loading…</p>;

  // The days as rows (date tile, location, call/wrap, scenes as strips, confirmations); the next is highlighted.
  const todayIso = new Date().toLocaleDateString('en-CA');
  const nextId = [...days].sort((a, b) => a.shoot_date.localeCompare(b.shoot_date)).find((d) => d.shoot_date >= todayIso)?.id;
  const sceneById = new Map(scenes.map((sc) => [sc.id, sc]));
  const cards = view === 'cards' && !fs.full;
  return (
    <Section id="project.shootDays" title="Shoot days" summary={summary}
      actions={<>
        {days.length > 0 && !fs.full && (
          <Segmented label="Show the days as" value={view} onChange={setView}
            options={[{ value: 'cards', label: 'Cards', icon: 'grid_view' }, { value: 'table', label: 'Table', icon: 'table_rows' }]} />
        )}
        {!readOnly && <button type="button" className="btn gap-2 !w-auto" data-fab="New shoot day" onClick={startAdd}><Icon name="add" size={18} />New shoot day</button>}
      </>}>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
      {!rows.length && !fs.full && (
        <EmptyStart title="No shoot days yet" help="project/shoot-days" helpLabel="How shoot days work">
          {readOnly ? <p>The days of the shoot show here once the crew plans them. Your call for each day is on its call sheet.</p> : <>
            <p>Each day of the shoot: where you are, which scenes you shoot, and who's called when. Each day's call sheet is built from it, ready to send.</p>
            <p>Tap <strong>New shoot day</strong> (the floating button at the bottom right) to fill in the first one.</p>
          </>}
        </EmptyStart>
      )}
      {rows.length > 0 && readOnly && <p className="hint mb-2">Open a day's Call sheet to see your call. Crew plan the days.</p>}
      {cards && days.length > 0 && (
        <CardSearch text={search.text} onChange={search.setText} shown={search.shown.length} total={days.length} what="shoot days" placeholder="Search shoot days" />
      )}
      {cards && search.shown.length > 0 && (
        <div className="day-rows">
          {[...search.shown].sort((a, b) => a.shoot_date.localeCompare(b.shoot_date)).map((d) => (
            <DayRowCard key={d.id} day={d} projectId={projectId} next={d.id === nextId} selected={d.id === selectedId}
              onEdit={readOnly ? undefined : () => { if (d.id !== selectedId && confirmDiscard()) open(d.id); }}
              scenes={d.scene_ids.map((id) => sceneById.get(id)).filter((sc): sc is Scene => !!sc)}
              places={d.location_ids.map((id) => locations.find((l) => l.id === id)).filter((l): l is NonNullable<typeof l> => !!l)} />
          ))}
        </div>
      )}
      {rows.length > 0 && !readOnly && !cards && (
        <TableHint more="Type times like 4:30 PM. Days are numbered by date. Scenes come from the Scenes page.">
          Double-tap (or double-click) a cell to change it, or select a day to plan it.
        </TableHint>
      )}
      <div className="flex flex-col gap-4">
        {!cards && <FullScreenTable fs={fs} title="Shoot days" summary={summary} messages={<>{error && <p className="error">{error}</p>}{notice && <p className="notice">{notice}</p>}</>}>
          {(t) => (
          <div onMouseDownCapture={onTableDown} onClick={(e) => { if ((e.target as HTMLElement).closest('[data-open-schedule]')) e.preventDefault(); }}>
          <LatticeGrid stateId="project.shootDays" searchKey="project.shootDays" options={options} rows={rows} columnsTarget={t.columnsTarget} onReady={masterReady} height={t.height ?? gridHeight(136, rows.length, 420 + 56) + openDetailsHeight} reveal={reveal}
            on={{
              cellValueChanged: saveCell,
              selectionChanged: (r: DayRow[]) => { const id = r[0]?.id ?? null; if (id !== selectedId && confirmDiscard()) setSelectedId(id); },
            }} />
          </div>
          )}
        </FullScreenTable>}
        {[...detailBoxes].map(([id, box]) => {
          const day = fs.full && openDays.has(id) ? days.find((d) => d.id === id) : undefined;
          return day ? createPortal(
            <ScheduleDetail day={day} scenes={scenes} onSize={sizeDetail} onEdit={() => openSchedule(day.id)} />,
            box, `${id}:${box.dataset.n ?? ''}`,
          ) : null;
        })}
        {adding && !selected && !fs.full && !readOnly && (
          <NewItemForm title="New shoot day" createLabel="Create shoot day" onClose={() => setAdding(false)} onCreate={create}
            hint="You add its scenes, schedule and calls in its form once it's created."
            fields={[
              { key: 'shoot_date', label: 'Date', type: 'date', required: true, initial: nextDate },
              { key: 'title', label: 'Title', placeholder: 'e.g. Home: kitchen and backyard', maxLength: 120 },
              { key: 'location', label: 'Main location', type: 'select', options: [['', '—'], ...locations.filter((l) => l.status !== 'not_using').map((l) => [l.id, l.name] as [string, string])] },
              { key: 'crew_call', label: 'Crew call', type: 'time' },
            ]} />
        )}
        {selected && !fs.full && !readOnly && (
          <DayPanel key={selected.id} day={selected} scenes={scenes} run={run} onChanged={load}
            canDelete={isAdmin || selected.created_by === me} onDeleted={() => setSelectedId(null)}
            onScheduleBack={scheduleFrom === selected.id ? backFromSchedule : undefined}
            onClose={() => { if (confirmDiscard()) setSelectedId(null); }} />
        )}
      </div>
    </Section>
  );
}

function DayPanel({ day, scenes, run, onChanged, canDelete, onDeleted, onScheduleBack, onClose }: {
  day: ShootDay; scenes: Scene[]; run: Run; onChanged: () => Promise<void>; canDelete: boolean; onDeleted: () => void; onClose: () => void;
  /** Set when the schedule was opened from Shoot days' full screen: leaving its full screen goes back there. */
  onScheduleBack?: () => void;
}) {
  const { projectId, locations, project, isAdmin } = useProject();
  const where = day.location_ids.map((id) => locations.find((l) => l.id === id)?.name).filter(Boolean).join(', ');
  async function remove() {
    if (window.confirm(`Delete day ${day.day_number} (${shortDate(day.shoot_date)}) with its schedule and calls?`)
      && await run(() => api.deleteShootDay(day.id), `Deleted day ${day.day_number}.`)) onDeleted();
  }
  return (
    <aside data-pin-scope data-form-for={day.id} data-form-label={`Day ${day.day_number}, ${shortDate(day.shoot_date)}`} className="card item-form gap-3">
      <div className="item-form-head">
        <span className="scene-badge" aria-hidden="true">{day.day_number}</span>
        <div className="min-w-0 flex-1">
          <h3 className="m-0 break-words text-xl font-semibold">Shoot day {day.day_number} of {day.total_days}{day.title ? `: ${day.title}` : ''}</h3>
          <p className="m-0 text-sm text-muted">{longDate(day.shoot_date)}{where ? ` · ${where}` : ''}</p>
          <span className={`chip-status mt-1 ${day.version ? 'ok' : ''}`}>{day.version ? `Call sheet v${day.version} sent · ${day.confirmed} of ${day.called} confirmed` : 'Call sheet not sent yet'}</span>
        </div>
        <FormClose onClose={onClose} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link to={itemPath.callSheet(projectId, day.id)} className="btn btn-tonal !w-auto no-underline"><Icon name="assignment" size={20} />Call sheet</Link>
        <Link to={`${itemPath.callSheet(projectId, day.id)}?send=1`} className="btn btn-secondary !w-auto no-underline" title="Send the call sheet or share its link"><Icon name="send" size={20} />Send</Link>
        <span className="hint">{day.version ? 'Changes here reach people when you send the call sheet again.' : 'Check the call sheet, then send it.'}</span>
      </div>
      <DayDetails day={day} locations={locations} run={run} />
      <DaySchedule day={day} scenes={scenes} onChanged={onChanged} onBack={onScheduleBack} />
      <DayCalls day={day} onChanged={onChanged} />
      <ItemMentions projectId={day.project_id} kind="shoot_day" id={day.id} />
      <ItemJournal projectId={day.project_id} kind="shoot_day" id={day.id} />
      {isAdmin && <ItemHistory companyId={project.company_id} kind="shoot_days" id={day.id} refresh={day.updated_at} />}
      {canDelete && <button className="btn btn-danger sm:w-auto sm:self-start" onClick={remove}>Delete shoot day</button>}
    </aside>
  );
}

function DayDetails({ day, locations, run }: { day: ShootDay; locations: Location[]; run: Run }) {
  const { projectId } = useProject();
  const initial = useMemo(() => ({
    shoot_date: day.shoot_date, title: day.title ?? '', note: day.note ?? '',
    crew_call: clockValue(day.crew_call), shooting_call: clockValue(day.shooting_call), lunch: clockValue(day.lunch), wrap: clockValue(day.wrap),
    weather: day.weather ?? '', sunrise: clockValue(day.sunrise), sunset: clockValue(day.sunset), notes: day.notes ?? '',
  }), [day]);
  type Draft = typeof initial;
  const [draft, setDraft] = useState(initial);
  // The day's locations, in order, held until Save like the other fields.
  const [places, setPlaces] = useState<string[]>(day.location_ids);
  const placesChanged = places.join() !== day.location_ids.join();
  const [looking, setLooking] = useState(false);
  const [weatherNote, setWeatherNote] = useState<string | null>(null);
  const keys = Object.keys(initial) as (keyof Draft)[];
  const changed = placesChanged || keys.some((k) => draft[k].trim() !== initial[k]);
  useUnsaved(changed);
  // When the day reloads (after Save, a weather lookup, or a change elsewhere), take in
  // the new saved values for every field the person hasn't changed, and keep their edits.
  const shown = useRef(initial);
  const shownPlaces = useRef(day.location_ids);
  useEffect(() => {
    const before = shownPlaces.current;
    shownPlaces.current = day.location_ids;
    if (before === day.location_ids) return;
    setPlaces((p) => (p.join() === before.join() ? day.location_ids : p));
  }, [day.location_ids]);
  useEffect(() => {
    const before = shown.current;
    shown.current = initial;
    if (before === initial) return;
    setDraft((d) => {
      const next = { ...d };
      for (const k of Object.keys(initial) as (keyof Draft)[]) if (d[k].trim() === before[k]) next[k] = initial[k];
      return next;
    });
  }, [initial]);
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });

  async function save(e: FormEvent) {
    e.preventDefault();
    const d = Object.fromEntries(keys.map((k) => [k, draft[k].trim()])) as Draft;
    const patch: ShootDayInput = {};
    for (const k of keys) {
      if (d[k] === initial[k]) continue;
      if (k === 'shoot_date') { if (d.shoot_date) patch.shoot_date = d.shoot_date; }
      else (patch as Record<string, string | null>)[k] = d[k] || null;
    }
    if (placesChanged) patch.location_ids = places;
    if (await run(() => api.updateShootDay(day.id, patch), `Saved day ${day.day_number}.`)) setDraft(d);
  }

  async function lookUp() {
    setLooking(true);
    setWeatherNote(null);
    if (!places.length) { setWeatherNote('Add a location first.'); setLooking(false); return; }
    try {
      // Looks up the date and main location shown in the form; the result waits for Save day.
      const w = await api.lookUpWeather(day.id, { shoot_date: draft.shoot_date || undefined, location_id: places[0] });
      setDraft((d) => ({ ...d, weather: w.weather, sunrise: clockValue(w.sunrise), sunset: clockValue(w.sunset) }));
      setWeatherNote(`Forecast for ${w.place} filled in. Press Save day to keep it.`);
    } catch (e) { setWeatherNote(errorText(e)); }
    setLooking(false);
  }

  const timeInput = (k: 'crew_call' | 'shooting_call' | 'lunch' | 'wrap' | 'sunrise' | 'sunset', label: string) => (
    <label className="label">{label}
      <input className="field" type="time" value={draft[k]} onChange={k === 'crew_call'
        // Lunch follows the crew call (6 hours later) until someone picks a different lunch.
        ? (e) => { const crew = e.target.value; setDraft((d) => { const l = followLunch(d.crew_call, crew, d.lunch); return { ...d, crew_call: crew, ...(l != null ? { lunch: l } : {}) }; }); }
        : set(k)} />
    </label>
  );

  return (
    <Section id="project.shootDays.details" title="Day details" level="h4" summary="Date, times, locations and weather">
      <form className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-x-4" onSubmit={save}>
        <label className="label">Date
          <input className="field" type="date" value={draft.shoot_date} required onChange={set('shoot_date')} />
        </label>
        <label className="label">Title
          <input className="field" value={draft.title} maxLength={120} placeholder="Diner nights" onChange={set('title')} />
        </label>
        <div className="label md:col-span-2">Title note
          <NoteBox rows={3} label="Title note" value={draft.note} maxLength={1500} placeholder="Night shoot; company move after lunch" onChange={(note) => setDraft({ ...draft, note })} />
        </div>
        <div className="md:col-span-2">
          <DayLocations projectId={projectId} locations={locations} ids={places} saved={day.location_ids} onChange={setPlaces} />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-x-4 lg:grid-cols-4 md:col-span-2">
          {timeInput('crew_call', 'General crew call')}
          {timeInput('shooting_call', 'Shooting call')}
          {timeInput('lunch', 'Lunch')}
          {timeInput('wrap', 'Estimated wrap')}
          <span className="hint sm:col-span-2 lg:col-span-4">Lunch defaults to six hours after crew call.</span>
        </div>
        <div className="weather-card md:col-span-2">
          <Icon name="partly_cloudy_day" size={40} />
          <div className="grid min-w-0 flex-1 grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-x-4 lg:grid-cols-4">
            <label className="label sm:col-span-2">Weather
              <input className="field" value={draft.weather} maxLength={200} placeholder="Rain likely, 48°F to 55°F" onChange={set('weather')} />
            </label>
            {timeInput('sunrise', 'Sunrise')}
            {timeInput('sunset', 'Sunset')}
            <div className="flex flex-col gap-1 sm:col-span-2 lg:col-span-4">
              <button type="button" className="btn-link inline-flex min-h-11 items-center gap-1.5 self-start" disabled={looking} onClick={lookUp}
                title="Fills in the weather, sunrise and sunset for this date at the main (first) location, from its address, up to about 16 days ahead.">
                <Icon name="refresh" size={20} />{looking ? 'Looking up…' : 'Look up weather, sunrise and sunset'}
              </button>
              {weatherNote && <span className="hint">{weatherNote}</span>}
            </div>
          </div>
        </div>
        <div className="label md:col-span-2">Notes for the call sheet
          <NoteBox rows={3} label="Notes for the call sheet" value={draft.notes} maxLength={3000} placeholder="Safety, stunts, special equipment, police on set" onChange={(notes) => setDraft({ ...draft, notes })} />
        </div>
        <div className="flex flex-wrap items-center gap-2 md:col-span-2">
          <button type="button" className="btn-link inline-flex min-h-11 items-center gap-1.5 px-3" disabled={!changed} onClick={() => { setDraft(initial); setPlaces(day.location_ids); }}><Icon name="undo" size={20} />Undo changes</button>
          {changed && <span className="hint">Unsaved changes</span>}
          <button type="submit" className="btn ml-auto !w-auto" disabled={!changed} data-pin="2"><Icon name="check" size={20} />Save day</button>
        </div>
      </form>
    </Section>
  );
}

/**
 * The day's locations in order, in the day's form: the first is the main one (the crew
 * call is there and the weather is looked up for it). Add from a list, move one up, or
 * take it off the day. Each location's details are edited on the Locations page.
 */
function DayLocations({ projectId, locations, ids, saved, onChange }: {
  projectId: string; locations: Location[]; ids: string[]; saved: string[]; onChange: (ids: string[]) => void;
}) {
  const byId = new Map(locations.map((l) => [l.id, l]));
  const list = ids.map((id) => byId.get(id)).filter((l): l is Location => !!l);
  const addable = locationChoices(locations, saved).filter((l) => !ids.includes(l.id));
  const move = (i: number) => onChange(ids.map((id, j) => (j === i - 1 ? ids[i] : j === i ? ids[i - 1] : id)));
  return (
    <div className="flex flex-col gap-2">
      <span className="label">Locations</span>
      {list.length > 0 ? (
        <ol className="flex flex-col divide-y divide-line rounded-md border border-line" aria-label="The day's locations, in order">
          {list.map((l, i) => (
            <li key={l.id} className="flex min-w-0 items-start gap-2 py-1.5 pr-1 pl-3">
              <span className="flex min-w-0 flex-1 items-baseline gap-2 pt-2.5">
                <span className="w-5 shrink-0 text-sm font-semibold text-muted">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{l.name}</span>
                  {i === 0 && list.length > 1 && <span className="ml-2 text-xs font-semibold uppercase tracking-wide text-accent">Main</span>}
                  {l.address && <span className="block break-words text-sm text-muted">{l.address}</span>}
                  <span className="block"><OpenLink to={itemPath.location(projectId, l.id)} title={`Open ${l.name} on the Locations page`}>Open on the Locations page</OpenLink></span>
                </span>
              </span>
              <span className="flex shrink-0 gap-1">
                {i > 0 && <button type="button" className="icon-btn" aria-label={`Move ${l.name} up`} title="Move up" onClick={() => move(i)}><Icon name="expand_less" /></button>}
                <button type="button" className="icon-btn" aria-label={`Take ${l.name} off this day`} title="Take off this day (the location itself isn't deleted)"
                  onClick={() => onChange(ids.filter((id) => id !== l.id))}><Icon name="delete" /></button>
              </span>
            </li>
          ))}
        </ol>
      ) : <p className="hint">No location yet.</p>}
      {addable.length > 0 && (
        <select className="field" aria-label="Add a location to this day" value=""
          onChange={(e) => { if (e.target.value) onChange([...ids, e.target.value]); }}>
          <option value="">{list.length ? 'Add another location…' : 'Add a location…'}</option>
          {addable.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      )}
      <span className="hint">
        {list.length > 1 ? 'In the order the day goes. The first is the main one: the crew call is there and the weather is looked up for it. ' : ''}
        Each location's address, parking and nearest hospital go on the call sheet; edit them on the Locations page.
      </span>
    </div>
  );
}

// ---- A day's schedule inside its Shoot days row (master/detail) ----------------

let detailBoxCount = 0;
/** Rows a row detail's schedule table shows before it scrolls inside its box. */
const DETAIL_MAX_ROWS = 8;
/** The schedule table's height inside a row detail, for `items` items (header row, rows, border). */
const detailGridHeight = (items: number) => (ROW_H === 34 ? 38 : 44) + Math.min(Math.max(items, 2), DETAIL_MAX_ROWS) * ROW_H + 2;
/** A row detail's whole height: padding, its title line and the schedule table. */
const detailHeight = (items: number) => 16 + 44 + 4 + detailGridHeight(items);

/**
 * A day's schedule shown inside its row of the Shoot days table in full screen (the arrow in the Day cell):
 * the same rows and columns as the day's Schedule section, with times and break or move
 * words editable in place. Adding, reordering and deleting stay in the day's schedule
 * ("Edit schedule" opens it in full screen, like the row's Schedule button).
 */
function ScheduleDetail({ day, scenes, onSize, onEdit }: {
  day: ShootDay; scenes: Scene[];
  onSize: (dayId: string, items: number) => void; onEdit: () => void;
}) {
  const { projectId } = useProject();
  const { mentionables } = useNoteMentionables();
  const mentionRef = useRef(mentionables);
  mentionRef.current = mentionables;
  const [items, setItems] = useState<ShootDayItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [colsAt, setColsAt] = useState<HTMLElement | null>(null);
  const load = useCallback(async () => {
    try { setItems((await api.callSheet(day.id)).items); } catch (e) { setError(errorText(e)); }
  }, [day.id]);
  useEffect(() => { load(); }, [load, day.updated_at]);
  useEffect(() => { if (items) onSize(day.id, items.length); }, [items, day.id, onSize]);
  const rows = useMemo(() => scheduleRows(items ?? [], scenes), [items, scenes]);
  const options = useMemo(() => ({
    rowId: (r: ItemRow) => r.id,
    toolbar: false, groupPanel: false, statusBar: false, floatingFilters: false, selection: null,
    emptyMessage: items ? 'Nothing scheduled yet' : 'Loading…',
    // The synopsis takes up what's left of the row's width.
    columns: scheduleColumns(projectId).map((c) => (c.field === 'synopsis' ? { ...c, flex: 1, minWidth: 240 } : c)),
  }), [projectId, items === null]); // eslint-disable-line react-hooks/exhaustive-deps
  async function saveCell(e: { data: ItemRow; column: string; newValue: unknown }) {
    setError(null);
    try { await saveScheduleCell(e, mentionRef.current); } catch (err) { setError(errorText(err)); }
    await load();
  }
  const scenesOn = items?.filter((i) => i.kind === 'scene').length ?? 0;
  const summary = items ? `${items.length} ${items.length === 1 ? 'item' : 'items'}${scenesOn ? `, ${scenesOn} ${scenesOn === 1 ? 'scene' : 'scenes'}` : ''}` : '';
  return (
    <div className="sd-detail flex h-full min-w-0 flex-col gap-1">
      <div className="flex h-11 min-w-0 items-center gap-3">
        <span className="min-w-0 truncate text-sm">
          <span className="font-semibold">Day {day.day_number} schedule</span>
          {summary && <span className="text-muted">, {summary}</span>}
        </span>
        <span className="flex-1" />
        {error && <span className="error truncate text-sm" title={error}>{error}</span>}
        <button type="button" className="btn-link min-h-11 shrink-0 text-sm underline"
          title={`Open day ${day.day_number}'s schedule in full screen to add, reorder or delete`}
          onClick={onEdit}>Edit schedule</button>
        <div ref={setColsAt} className="shrink-0" />
      </div>
      <LatticeGrid stateId="project.shootDays.detail" options={options} rows={rows} columnsTarget={colsAt}
        height={`${detailGridHeight(items?.length ?? 0)}px`} on={{ cellValueChanged: saveCell }} />
    </div>
  );
}

// ---- The day's schedule -------------------------------------------------------

interface ItemRow { id: string; time: string; what: string; labelRaw: string; set_name: string; dn: string; pages: string; cast: string; synopsis: string; kind: ShootItemKind; sceneId: string | null }

/** A day's schedule as table rows: the same rows in the Schedule section and in Shoot days' row details. */
function scheduleRows(items: ShootDayItem[], scenes: Scene[]): ItemRow[] {
  return items.map((i): ItemRow => {
    const s = scenes.find((x) => x.id === i.scene_id);
    const what = i.kind === 'scene' ? `Scene ${s?.number ?? '?'}` : `${labelOf(SHOOT_ITEM_KINDS, i.kind)}${i.label ? `: ${notePlain(i.label)}` : ''}`;
    return {
      id: i.id, kind: i.kind, labelRaw: i.label ?? '', sceneId: i.scene_id, time: clockLabel(i.at_time), what,
      set_name: s?.set_name ?? '', dn: s ? [s.int_ext ? labelOf(SCENE_INT_EXT, s.int_ext) : '', s.time_of_day ? labelOf(SCENE_TIMES, s.time_of_day) : ''].filter(Boolean).join(' / ') : '',
      pages: pagesLabel(s?.pages_eighths), cast: s?.characters ?? '', synopsis: s?.synopsis ?? '',
    };
  });
}

/** The schedule table's columns (Schedule section and Shoot days' row details). */
function scheduleColumns(projectId: string) {
  return [
    { field: 'time', header: 'Time', width: 100, editable: true, filter: false },
    {
      // A scene links to it on the Scenes page; breaks and moves are typed here.
      field: 'what', header: 'What', width: 220, editable: (r: ItemRow) => r.kind !== 'scene',
      render: ({ value, data }: { value: string; data: ItemRow }) => data.kind === 'scene' && data.sceneId
        ? gridLinkHtml(value, itemPath.scene(projectId, data.sceneId), `Open ${value.toLowerCase()} on the Scenes page`)
        : data.labelRaw ? `${gridEsc(labelOf(SHOOT_ITEM_KINDS, data.kind))}: ${gridNoteHtml(data.labelRaw, projectId)}` : gridEsc(value),
    },
    { field: 'set_name', header: 'Set', width: 200 },
    { field: 'dn', header: 'I/E, D/N', width: 120, filter: 'set' },
    { field: 'pages', header: 'Pages', width: 80, filter: false },
    { field: 'cast', header: 'Characters', width: 180, filterSplit: ',' },
    { field: 'synopsis', header: 'Synopsis', width: 240 },
  ];
}

/** Saves a schedule cell (a time, or a break's or move's words); false when nothing changed. */
async function saveScheduleCell(e: { data: ItemRow; column: string; newValue: unknown }, mentionables: Parameters<typeof relinkMentions>[2]) {
  const v = String(e.newValue ?? '').trim();
  if (e.column === 'time') { await api.updateShootDayItem(e.data.id, { at_time: parseTime(v) }); return true; }
  if (e.column === 'what' && e.data.kind !== 'scene') {
    // The kind's name is shown in front of the words; keep only the words.
    const prefix = `${labelOf(SHOOT_ITEM_KINDS, e.data.kind)}:`;
    const words = (v.startsWith(prefix) ? v.slice(prefix.length) : v).trim();
    await api.updateShootDayItem(e.data.id, { label: relinkMentions(words, e.data.labelRaw, mentionables) || null });
    return true;
  }
  return false;
}

function DaySchedule({ day, scenes, onChanged, onBack }: { day: ShootDay; scenes: Scene[]; onChanged: () => Promise<void>; onBack?: () => void }) {
  const { projectId } = useProject();
  const { mentionables } = useNoteMentionables();
  const mentionRef = useRef(mentionables);
  mentionRef.current = mentionables;
  const [items, setItems] = useState<ShootDayItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [kind, setKind] = useState<ShootItemKind>('scene');
  const [sceneId, setSceneId] = useState('');
  const [label, setLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const gridRef = useRef<LatticeGridInstance<ItemRow> | null>(null);
  // Cards every time the form opens (drag to reorder); Table is the switch.
  const [view, setView] = useState<'cards' | 'table'>('cards');

  const load = useCallback(async () => {
    try { setItems((await api.callSheet(day.id)).items); } catch (e) { setError(errorText(e)); }
  }, [day.id]);
  useEffect(() => { load(); }, [load]);

  const run: Run = async (fn) => {
    setError(null);
    let ok = true;
    try { await fn(); } catch (e) { setError(errorText(e)); ok = false; }
    await load();
    await onChanged();
    return ok;
  };

  const sceneOf = (id: string | null) => scenes.find((s) => s.id === id);
  // Full screen: just the schedule (no forms). + Add to day opens a list of the scenes not on the
  // day and the other kinds of item; the picked one is added at the end and you type its time
  // (or a move's or note's details) in the new row.
  const [pickAt, setPickAt] = useState<DOMRect | null>(null);
  const fs = useTableFullScreen('mp-schedule-full', {
    what: 'schedule', section: 'project.shootDays.schedule',
    refresh: load,
    enter: () => { if (!confirmDiscard()) return false; setSelectedId(null); },
    add: { label: 'Add to day', onAdd: () => { const b = document.querySelector('.budget-full .fs-add'); setPickAt(b ? b.getBoundingClientRect() : null); } },
    back: onBack ? { label: 'Shoot days', onBack } : undefined, keep: { selected: selectedId, select: (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); } } });
  async function addInTable(pick: string) {
    const [k, sid] = pick.split(':') as [ShootItemKind, string | undefined];
    let id = '';
    if (await run(async () => { id = (await api.addShootDayItem(day.id, k === 'scene' ? { kind: k, scene_id: sid } : { kind: k, label: k === 'move' ? 'New move' : k === 'note' ? 'New note' : null })).id; })) {
      setReveal({ id, n: Date.now() });
      editNewRow(() => gridRef.current, id, k === 'move' || k === 'note' ? 'what' : 'time');
    }
  }

  const rows = useMemo(() => scheduleRows(items, scenes), [items, scenes]);

  const options = useMemo(() => ({
    rowId: (r: ItemRow) => r.id,
    toolbar: {}, toolbarButtons: fs.toolbarButtons, groupPanel: false, statusBar: false, searchPlaceholder: 'Search schedule',
    selection: fs.full ? null : 'single', rowClickSelection: true, rowReorder: true,
    emptyMessage: 'Nothing scheduled yet',
    columns: scheduleColumns(projectId),
  }), [projectId, fs.toolbarButtons, fs.full]);

  async function saveCell(e: { data: ItemRow; column: string; newValue: unknown }) {
    await run(() => saveScheduleCell(e, mentionRef.current));
  }

  async function reordered() {
    const ids = gridRef.current?.getRows().map((r) => r.id) ?? [];
    if (ids.length) await run(() => api.orderShootDayItems(day.id, ids));
  }

  const onDay = new Set(items.map((i) => i.scene_id));
  // Omitted scenes (dropped by a later draft) aren't offered.
  const free = scenes.filter((s) => !onDay.has(s.id) && s.status !== 'omitted');

  async function add(e: FormEvent) {
    e.preventDefault();
    if (kind === 'scene' ? !sceneId : kind !== 'meal' && !label.trim()) return;
    if (!confirmDiscard()) return;
    let id = '';
    if (await run(async () => {
      id = (await api.addShootDayItem(day.id, kind === 'scene' ? { kind, scene_id: sceneId } : { kind, label: label.trim() || null })).id;
    })) {
      setSceneId('');
      setLabel('');
      setSelectedId(id);
      setReveal({ id, n: Date.now() });
      scrollToForm(id);
    }
  }

  const selected = items.find((i) => i.id === selectedId) ?? null;
  const cardsView = view === 'cards' && !fs.full;
  // The cards' search, shared with the table's (per day); while searching the order can't be dragged.
  const search = useCardSearch(`project.shootDays.schedule.${day.id}`, rows);
  const summary = day.scene_ids.length ? `${day.scene_ids.length} ${day.scene_ids.length === 1 ? 'scene' : 'scenes'}, ${pagesLabel(day.pages_eighths)} pages` : undefined;

  return (
    <Section id="project.shootDays.schedule" title="Schedule" level="h4" summary={summary}>
      {rows.length > 0 && <div className="mb-2"><CardsOrTable label="Show the schedule as" value={view} onChange={(v) => { if (v === 'table' || confirmDiscard()) setView(v); }} /></div>}
      <form className="mb-2 flex flex-col gap-2 sm:flex-row" onSubmit={add}>
        <select className="field sm:w-44" aria-label="What to add" value={kind} onChange={(e) => setKind(e.target.value as ShootItemKind)}>
          {SHOOT_ITEM_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
        </select>
        {kind === 'scene' ? (
          <select className="field flex-1" aria-label="Scene" value={sceneId} onChange={(e) => setSceneId(e.target.value)} required>
            <option value="">{free.length ? 'Pick a scene…' : 'Every scene is on this day (add scenes on the Scenes page)'}</option>
            {free.map((s) => <option key={s.id} value={s.id}>{s.number}{s.set_name ? `  ${s.set_name}` : ''}{s.status === 'shot' ? ' (shot)' : ''}</option>)}
          </select>
        ) : (
          <div className="min-w-0 flex-1">
            <NoteBox singleLine label="Details" value={label} maxLength={300} onChange={setLabel}
              placeholder={kind === 'meal' ? 'Hot meal, 1 hour (optional)' : kind === 'move' ? 'Move to the parking lot' : 'Rain tower test (@ to mention)'} />
          </div>
        )}
        <button type="submit" className="btn" data-pin>Add to day</button>
      </form>
      {!fs.full && error && <p className="error">{error}</p>}
      <div className="flex flex-col gap-4">
        {cardsView && rows.length > 0 && (
          <CardSearch text={search.text} onChange={search.setText} shown={search.shown.length} total={rows.length} what="items" placeholder="Search schedule" />
        )}
        {cardsView && search.shown.length > 0 && (
          <ScheduleCards rows={rows} only={search.searching ? new Set(search.shown.map((r) => r.id)) : null} selectedId={selectedId}
            onOpen={(id) => { if (id !== selectedId && confirmDiscard()) setSelectedId(id); }}
            onOrder={(ids) => run(() => api.orderShootDayItems(day.id, ids))} />
        )}
        {!cardsView && <FullScreenTable fs={fs} title={`Schedule, ${shortDate(day.shoot_date)}`} summary={summary} messages={error && <p className="error">{error}</p>}>
          {(t) => (
            <LatticeGrid stateId="project.shootDays.schedule" searchKey={`project.shootDays.schedule.${day.id}`} options={options} rows={rows} columnsTarget={t.columnsTarget}
              height={t.height ?? gridHeight(136, rows.length, 360 + 56)} reveal={reveal}
              onReady={(g) => { gridRef.current = g; }}
              on={{
                cellValueChanged: saveCell,
                rowsReordered: reordered,
                selectionChanged: (r: ItemRow[]) => { if (fs.full) return; const id = r[0]?.id ?? null; if (id !== selectedId && confirmDiscard()) setSelectedId(id); },
              }} />
          )}
        </FullScreenTable>}
        {pickAt && fs.full && (
          <PickManyMenu single rect={pickAt} selected={[]}
            choices={[
              ...SHOOT_ITEM_KINDS.filter((k) => k.value !== 'scene').map((k) => ({ id: k.value, name: k.label })),
              ...free.map((s) => ({ id: `scene:${s.id}`, name: `Scene ${s.number}${s.set_name ? `  ${s.set_name}` : ''}${s.status === 'shot' ? ' (shot)' : ''}` })),
            ]}
            done={(ids) => { setPickAt(null); if (ids?.[0]) void addInTable(ids[0]); }} />
        )}
        {selected && !fs.full && <ItemForm key={selected.id} item={selected} scene={sceneOf(selected.scene_id)} run={run} onDeleted={() => setSelectedId(null)} onClose={() => { if (confirmDiscard()) setSelectedId(null); }} />}
      </div>
      {rows.length > 0 && <p className="hint mt-2">Drag the handle at the left of {cardsView ? 'a card' : 'a row'} to change the order{cardsView ? ', and tap a card to change its time' : ''}. Times are optional, like 10:00 PM for the meal break.</p>}
    </Section>
  );
}

/**
 * A day's schedule as cards, in order. Drag a card by its handle (finger, pen or mouse) to
 * move it; the new order saves when you let go. On a keyboard, the handle's up and down
 * arrow keys move it one place. Tapping a card opens its form, like tapping its row.
 */
function ScheduleCards({ rows, only, selectedId, onOpen, onOrder }: {
  /** While searching: the items that match (the rest are hidden, and the order can't be changed). */
  only: Set<string> | null;
  rows: ItemRow[]; selectedId: string | null; onOpen: (id: string) => void; onOrder: (ids: string[]) => Promise<unknown>;
}) {
  const { order, drag, listRef, handle } = useDragOrder(rows.map((r) => r.id), onOrder);
  const byId = new Map(rows.map((r) => [r.id, r]));

  return (
    <ol ref={listRef} className="sched-cards" aria-label="The day's schedule, in order">
      {order.map((id, i) => {
        const r = byId.get(id);
        if (!r || (only && !only.has(id))) return null;
        const facts = r.kind === 'scene' ? [r.dn, r.pages ? `${r.pages} pg` : '', r.cast].filter(Boolean).join(' · ') : '';
        return (
          <li key={id} className={`card sched-card ${selectedId === id ? 'on' : ''} ${drag === id ? 'dragging' : ''}`}>
            {!only && (
              <button type="button" className="sched-handle" {...handle(id)} aria-label={`Move ${r.what} (drag, or use the up and down arrow keys)`} title="Drag to move">
                <Icon name="drag_indicator" />
              </button>
            )}
            <button type="button" className="sched-body" aria-pressed={selectedId === id} onClick={() => onOpen(id)}>
              <span className="sched-time">{r.time || <span className="text-muted">{i + 1}</span>}</span>
              <span className="min-w-0 flex-1">
                <b className="block">{r.kind === 'scene' ? r.what : labelOf(SHOOT_ITEM_KINDS, r.kind)}{r.kind === 'scene' && r.set_name ? <span className="font-normal">{`  ${r.set_name}`}</span> : null}</b>
                {r.kind !== 'scene' && r.labelRaw && <span className="block text-sm">{notePlain(r.labelRaw)}</span>}
                {facts && <small className="block text-muted">{facts}</small>}
                {r.synopsis && <small className="block truncate text-muted">{r.synopsis}</small>}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function ItemForm({ item, scene, run, onDeleted, onClose }: { item: ShootDayItem; scene?: Scene; run: Run; onDeleted: () => void; onClose: () => void }) {
  const { projectId } = useProject();
  const initial = useMemo(() => ({ time: clockValue(item.at_time), label: item.label ?? '' }), [item]);
  const [draft, setDraft] = useState(initial);
  const changed = draft.time !== initial.time || draft.label.trim() !== initial.label;
  useUnsaved(changed);
  useFollowSaved(initial, draft, () => setDraft(initial));
  const name = item.kind === 'scene' ? `Scene ${scene?.number ?? ''}` : labelOf(SHOOT_ITEM_KINDS, item.kind);

  async function save(e: FormEvent) {
    e.preventDefault();
    await run(() => api.updateShootDayItem(item.id, {
      ...(draft.time !== initial.time ? { at_time: draft.time || null } : {}),
      ...(item.kind !== 'scene' && draft.label.trim() !== initial.label ? { label: draft.label.trim() || null } : {}),
    }));
  }
  async function remove() {
    if (window.confirm(`Delete ${name} from this day's schedule?`) && await run(() => api.deleteShootDayItem(item.id))) onDeleted();
  }

  return (
    <div data-pin-scope data-form-for={item.id} data-form-label={name} className="flex flex-col gap-2 rounded-md border border-line p-3">
      <div className="flex items-center gap-2">
        <p className="m-0 min-w-0 flex-1 font-semibold">{name}{scene?.set_name ? `  ${scene.set_name}` : ''}</p>
        <FormClose onClose={onClose} />
      </div>
      <form className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-x-4" onSubmit={save}>
        <label className="label">Time
          <input className="field" type="time" value={draft.time} onChange={(e) => setDraft({ ...draft, time: e.target.value })} />
        </label>
        {item.kind !== 'scene' && (
          <div className="label">Details
            <NoteBox singleLine label="Details" value={draft.label} maxLength={300} onChange={(label) => setDraft({ ...draft, label })} />
          </div>
        )}
        {scene && (
          <p className="hint flex flex-col md:col-span-2">
            Change the scene itself (set, pages, characters) on the Scenes page.
            <OpenLink to={itemPath.scene(projectId, scene.id)}>Open scene {scene.number} on the Scenes page</OpenLink>
          </p>
        )}
        <div className="flex gap-2 md:col-span-2">
          <button type="submit" className="btn flex-1 whitespace-nowrap md:flex-none" disabled={!changed} data-pin="2">Save item</button>
          <button type="button" className="btn btn-secondary" disabled={!changed} onClick={() => setDraft(initial)}>Undo changes</button>
        </div>
        {changed && <p className="hint md:col-span-2">Unsaved changes.</p>}
      </form>
      <button className="btn btn-danger sm:w-auto sm:self-start" onClick={remove}>Delete from schedule</button>
    </div>
  );
}

// ---- Who is called ------------------------------------------------------------

interface CallRow {
  id: string; name: string; department: string; roles: string; character: string; call: string;
  pickup: string; makeup: string; note: string; noteRaw: string; status: string;
}

function DayCalls({ day, onChanged }: { day: ShootDay; onChanged: () => Promise<void> }) {
  const { projectId, team, roles } = useProject();
  const { mentionables } = useNoteMentionables();
  const mentionRef = useRef(mentionables);
  mentionRef.current = mentionables;
  const [calls, setCalls] = useState<ShootDayCall[]>([]);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [addId, setAddId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  // Cards every visit; Table is the switch.
  const [view, setView] = useState<'cards' | 'table'>('cards');

  const load = useCallback(async () => {
    try {
      const [c, ch] = await Promise.all([api.shootDayCalls(day.id), api.characters(projectId)]);
      setCalls(c);
      setCharacters(ch);
    } catch (e) { setError(errorText(e)); }
  }, [day.id, projectId]);
  useEffect(() => { load(); }, [load]);

  const run: Run = async (fn) => {
    setError(null);
    let ok = true;
    try { await fn(); } catch (e) { setError(errorText(e)); ok = false; }
    await load();
    await onChanged();
    return ok;
  };

  const nameOf = useCallback((id: string) => {
    const m = team.find((t) => t.user_id === id);
    return m ? displayName(m.profile) : undefined;
  }, [team]);

  const crewCall = clockLabel(day.crew_call);
  const rows = useMemo(() => calls.map((c): CallRow => ({
    id: c.user_id, name: displayName(c.profile), department: castLabel(c) ? 'Cast' : departmentOf(c.role_ids, roles),
    roles: roles.filter((r) => c.role_ids.includes(r.id)).map((r) => r.name).join(', '),
    character: characters.filter((ch) => ch.actor_id === c.user_id).map(characterLabel).join(', ') || (c.character_name ?? ''),
    call: clockLabel(c.call_time), pickup: clockLabel(c.pickup_time), makeup: clockLabel(c.makeup_time), note: notePlain(c.note), noteRaw: c.note ?? '',
    status: callStatus(day, c),
  })).sort((a, b) => Number(b.department === 'Cast') - Number(a.department === 'Cast') || a.department.localeCompare(b.department) || a.name.localeCompare(b.name)),
  [calls, roles, day, characters]);

  const options = useMemo(() => ({
    rowId: (r: CallRow) => r.id,
    toolbar: {}, groupPanel: false, statusBar: false, searchPlaceholder: 'Search calls',
    selection: 'single', rowClickSelection: true,
    emptyMessage: 'Nobody called yet',
    columns: [
      {
        field: 'name', header: 'Name', width: 170, pinned: 'left',
        render: ({ value, data }: { value: string; data: CallRow }) => gridLinkHtml(value, itemPath.teamMember(projectId, data.id), `Open ${value} on the Team page`),
      },
      { field: 'department', header: 'Department', width: 130, filter: 'set' },
      { field: 'roles', header: 'Roles', width: 180, filterSplit: ',' },
      {
        // The characters they play: the same link as each character's actor on the
        // Characters page, so picking here casts them there too.
        field: 'character', header: 'Characters', width: 190,
        pickMany: {
          choices: (r: CallRow) => characterChoices(r.id, characters, nameOf),
          selected: (r: CallRow) => characterIdsPlayedBy(r.id, characters),
        } satisfies PickMany<CallRow>,
        render: ({ value, data }: { value: string; data: CallRow }) => {
          const plays = characters.filter((c) => c.actor_id === data.id);
          return gridDropdown(plays.length
            ? gridLinkList(plays.map((c) => ({ text: characterLabel(c), to: itemPath.character(projectId, c.id), title: `Open ${c.name} on the Characters page` })))
            : gridEsc(value || NONE));
        },
        tooltip: () => 'Pick the characters they play. It casts them on the Characters page too.',
      },
      { field: 'call', header: 'Call', width: 110, editable: true, render: ({ value }: { value: string }) => gridEsc(value || (crewCall ? `${crewCall} (crew)` : '')) },
      { field: 'pickup', header: 'Pickup', width: 100, editable: true },
      { field: 'makeup', header: 'Makeup', width: 100, editable: true },
      { field: 'note', header: 'Note', width: 200, editable: true, render: ({ data }: { data: CallRow }) => gridNoteHtml(data.noteRaw, projectId) },
      { field: 'status', header: 'Call sheet', width: 130, filter: 'set', render: ({ value }: { value: string }) => `<span class="chip-status ${CALL_STATUS_CLASS[value] ?? ''}">${gridEsc(value)}</span>` },
    ],
  }), [crewCall, projectId, characters, nameOf]);

  async function saveCell(e: { data: CallRow; column: string; newValue: unknown }) {
    const v = String(e.newValue ?? '').trim();
    const timeKey = ({ call: 'call_time', pickup: 'pickup_time', makeup: 'makeup_time' } as const)[e.column as 'call' | 'pickup' | 'makeup'];
    await run(async () => {
      const patch: ShootDayCallInput = {};
      if (timeKey) patch[timeKey] = parseTime(v);
      else if (e.column === 'character') return castAs(e.data.id, e.newValue as string[]);
      else if (e.column === 'note') patch.note = relinkMentions(v, e.data.noteRaw, mentionRef.current) || null;
      else return;
      return api.setShootDayCall(day.id, e.data.id, patch);
    });
  }

  /**
   * Cast someone as exactly these characters: they become each one's actor on the
   * Characters page (and are taken off the others). A character typed on their call by
   * an older version of the app is cleared, so there's only the one link.
   */
  async function castAs(userId: string, ids: string[]) {
    await setCharactersPlayed(userId, ids, characters);
    if (calls.find((c) => c.user_id === userId)?.character_name) await api.setShootDayCall(day.id, userId, { character_name: null });
  }

  const called = new Set(calls.map((c) => c.user_id));
  const notCalled = team.filter((m) => !called.has(m.user_id));

  async function addOne(e: FormEvent) {
    e.preventDefault();
    if (!addId || !confirmDiscard()) return;
    const id = addId;
    if (await run(() => api.setShootDayCall(day.id, id, {}))) {
      setAddId('');
      setSelectedId(id);
      setReveal({ id, n: Date.now() });
      scrollToForm(id);
    }
  }

  const selected = calls.find((c) => c.user_id === selectedId) ?? null;
  const cast = calls.filter((c) => castLabel(c)).length;
  const summary = calls.length ? `${calls.length} called${cast ? ` (${cast} cast)` : ''}${day.version ? `, ${day.confirmed} confirmed` : ''}` : undefined;
  // The cards' search, shared with the table's (per day): the row and the call itself.
  const callById = new Map(calls.map((c) => [c.user_id, c]));
  const search = useCardSearch(`project.shootDays.calls.${day.id}`, rows, (r) => callById.get(r.id));

  return (
    <Section id="project.shootDays.calls" title="Calls" level="h4" summary={summary ? `Who comes when · ${summary}` : 'Who comes when'}
      actions={rows.length > 0 ? <CardsOrTable label="Show the calls as" value={view} onChange={setView} /> : undefined}>
      <div className="mb-2 flex flex-col gap-2 sm:flex-row">
        <form className="flex flex-1 flex-col gap-2 sm:flex-row" onSubmit={addOne}>
          <select className="field flex-1" aria-label="Person to call" value={addId} onChange={(e) => setAddId(e.target.value)} required>
            <option value="">{notCalled.length ? 'Pick someone on the team…' : 'Everyone on the team is called'}</option>
            {notCalled.map((m) => <option key={m.user_id} value={m.user_id}>{displayName(m.profile)}</option>)}
          </select>
          <button type="submit" className="btn" data-pin>Call</button>
        </form>
        {notCalled.length > 1 && (
          <button type="button" className="btn btn-secondary" onClick={() => run(() => api.callEveryone(day.id))}>Call everyone ({notCalled.length})</button>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      <div className="flex flex-col gap-4">
        {view === 'cards' && rows.length > 0 && (
          <CardSearch text={search.text} onChange={search.setText} shown={search.shown.length} total={rows.length} what="people" placeholder="Search calls" />
        )}
        {view === 'cards' && search.shown.length > 0 && (
          <CallCards rows={search.shown} crewCall={crewCall} selectedId={selectedId}
            onOpen={(id) => { if (id !== selectedId && confirmDiscard()) setSelectedId(id); }} />
        )}
        {(view === 'table' || !rows.length) && (
          <LatticeGrid stateId="project.shootDays.calls" searchKey={`project.shootDays.calls.${day.id}`} options={options} rows={rows} height={gridHeight(136, rows.length, 456)} reveal={reveal}
            on={{
              cellValueChanged: saveCell,
              selectionChanged: (r: CallRow[]) => { const id = r[0]?.id ?? null; if (id !== selectedId && confirmDiscard()) setSelectedId(id); },
            }} />
        )}
        {selected && <CallForm key={selected.user_id} day={day} call={selected} characters={characters} nameOf={nameOf} castAs={castAs} run={run} onRemoved={() => setSelectedId(null)} onClose={() => { if (confirmDiscard()) setSelectedId(null); }} />}
      </div>
      {rows.length > 0 && (
        <p className="hint mt-2">
          {view === 'cards' ? 'Tap a card to change their times, characters or note. ' : ''}A blank call means the general crew call{crewCall ? ` (${crewCall})` : ''}. Pick an actor's characters and they're listed as cast; it's the same casting as on the Characters and Team pages.
          Add people to the project on the Team page first.
        </p>
      )}
    </Section>
  );
}

const CALL_STATUS_CLASS: Record<string, string> = { Confirmed: 'ok', Viewed: 'info', Waiting: 'warn', 'Confirmed an old version': 'warn' };

/**
 * Who is called, as cards (cast first, then by department, like the table): avatar, name,
 * the characters they play or their roles, their times and where they stand with the sent
 * call sheet. Tapping a card opens its form, like tapping its row.
 */
function CallCards({ rows, crewCall, selectedId, onOpen }: {
  rows: CallRow[]; crewCall: string; selectedId: string | null; onOpen: (id: string) => void;
}) {
  return (
    <div className="char-cards" role="list" aria-label="Who is called">
      {rows.map((r) => {
        const times = ([
          { icon: 'schedule', label: 'Call', value: r.call || (crewCall ? `${crewCall} (crew)` : '') },
          { icon: 'person_pin_circle', label: 'Pickup', value: r.pickup },
          { icon: 'theater_comedy', label: 'Makeup', value: r.makeup },
        ] as { icon: IconName; label: string; value: string }[]).filter((t) => t.value);
        return (
          <button key={r.id} type="button" role="listitem" className={`card char-card ${selectedId === r.id ? 'on' : ''}`} aria-pressed={selectedId === r.id}
            onClick={() => onOpen(r.id)}>
            <span className="top">
              <Avatar id={r.id} name={r.name} className="avatar-lg" />
              <span className="min-w-0">
                <b>{r.name}</b>
                <small>{[r.department, r.character ? `plays ${r.character}` : r.roles].filter(Boolean).join(' · ') || 'No role yet'}</small>
              </span>
            </span>
            <span className="stats">
              {times.map((t) => <span key={t.label} className="inline-flex items-center gap-1" title={t.label}><Icon name={t.icon} size={16} />{t.label} {t.value}</span>)}
              <span className={`chip-status ${CALL_STATUS_CLASS[r.status] ?? ''}`}>{r.status}</span>
            </span>
            {r.note && <span className="desc">{r.note}</span>}
          </button>
        );
      })}
    </div>
  );
}

function CallForm({ day, call, characters, nameOf, castAs, run, onRemoved, onClose }: {
  onClose: () => void;
  day: ShootDay; call: ShootDayCall; characters: Character[]; nameOf: (id: string) => string | undefined;
  castAs: (userId: string, ids: string[]) => Promise<void>; run: Run; onRemoved: () => void;
}) {
  const { projectId } = useProject();
  // The characters they play, held until Save like the rest of the form.
  const playsKey = characterIdsPlayedBy(call.user_id, characters).join();
  const playsInitial = useMemo(() => (playsKey ? playsKey.split(',') : []), [playsKey]);
  const [plays, setPlays] = useState(playsInitial);
  const playsShown = useRef(playsInitial);
  useEffect(() => {
    // After a reload, take in the saved characters unless the person has changed them.
    const before = playsShown.current;
    playsShown.current = playsInitial;
    setPlays((p) => (p.join() === before.join() ? playsInitial : p));
  }, [playsInitial]);
  const playsChanged = [...plays].sort().join() !== [...playsInitial].sort().join();
  const initial = useMemo(() => ({
    call: clockValue(call.call_time), pickup: clockValue(call.pickup_time), makeup: clockValue(call.makeup_time), note: call.note ?? '',
  }), [call]);
  type Draft = typeof initial;
  const [draft, setDraft] = useState(initial);
  const keys = Object.keys(initial) as (keyof Draft)[];
  const changed = playsChanged || keys.some((k) => draft[k].trim() !== initial[k]);
  useUnsaved(changed);
  // When the day reloads (after Save, a weather lookup, or a change elsewhere), take in
  // the new saved values for every field the person hasn't changed, and keep their edits.
  const shown = useRef(initial);
  useEffect(() => {
    const before = shown.current;
    shown.current = initial;
    if (before === initial) return;
    setDraft((d) => {
      const next = { ...d };
      for (const k of Object.keys(initial) as (keyof Draft)[]) if (d[k].trim() === before[k]) next[k] = initial[k];
      return next;
    });
  }, [initial]);
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });
  const name = displayName(call.profile);

  async function save(e: FormEvent) {
    e.preventDefault();
    const d = Object.fromEntries(keys.map((k) => [k, draft[k].trim()])) as Draft;
    const patch: ShootDayCallInput = {};
    if (d.call !== initial.call) patch.call_time = d.call || null;
    if (d.pickup !== initial.pickup) patch.pickup_time = d.pickup || null;
    if (d.makeup !== initial.makeup) patch.makeup_time = d.makeup || null;
    if (d.note !== initial.note) patch.note = d.note || null;
    if (await run(async () => {
      if (playsChanged) await castAs(call.user_id, plays);
      if (Object.keys(patch).length) await api.setShootDayCall(day.id, call.user_id, patch);
    })) { setDraft(d); playsShown.current = plays; }
  }
  async function remove() {
    if (window.confirm(`Remove ${name} from day ${day.day_number}? They won't be on its call sheet.`) && await run(() => api.removeShootDayCall(day.id, call.user_id))) onRemoved();
  }

  return (
    <div data-pin-scope data-form-for={call.user_id} data-form-label={name} className="flex flex-col gap-2 rounded-md border border-line p-3">
      <div className="flex items-center gap-2">
        <p className="m-0 min-w-0 flex-1 font-semibold">
          <Link to={itemPath.teamMember(projectId, call.user_id)} title={`Open ${name} on the Team page`}>{name}</Link>
          {' '}<span className="font-normal text-muted">({callStatus(day, call)})</span>
        </p>
        <FormClose onClose={onClose} />
      </div>
      <form className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-x-4" onSubmit={save}>
        <div className="label md:col-span-2">Characters they play (cast only)
          <TagPicker tags={characterChoices(call.user_id, characters, nameOf)} selected={plays} onChange={setPlays}
            noun="character" listLabel="Characters they play" maxLength={80} />
          {plays.length > 0 && (
            <span className="flex flex-wrap gap-x-4">
              {plays.map((id) => characters.find((c) => c.id === id)).filter((c): c is Character => Boolean(c)).map((c) => (
                <OpenLink key={c.id} to={itemPath.character(projectId, c.id)}>Open {c.name} on the Characters page</OpenLink>
              ))}
            </span>
          )}
          {!plays.length && call.character_name && <span className="hint font-normal">Typed in earlier: {call.character_name}. Pick the character to link it.</span>}
          <span className="hint font-normal">The same casting as on the Characters and Team pages: a character played by someone else moves to {displayName(call.profile)}.</span>
        </div>
        <label className="label">Call time
          <input className="field" type="time" value={draft.call} onChange={set('call')} />
          <span className="hint font-normal">Blank means the crew call{day.crew_call ? ` (${clockLabel(day.crew_call)})` : ''}.</span>
        </label>
        <label className="label">Pickup
          <input className="field" type="time" value={draft.pickup} onChange={set('pickup')} />
        </label>
        <label className="label">Makeup and wardrobe
          <input className="field" type="time" value={draft.makeup} onChange={set('makeup')} />
        </label>
        <div className="label md:col-span-2">Note (on their line of the call sheet)
          <NoteBox singleLine label="Note" value={draft.note} maxLength={500} placeholder="Bring the 85mm" onChange={(note) => setDraft({ ...draft, note })} />
        </div>
        <div className="flex gap-2 md:col-span-2">
          <button type="submit" className="btn flex-1 whitespace-nowrap md:flex-none" disabled={!changed} data-pin="2">Save call</button>
          <button type="button" className="btn btn-secondary" disabled={!changed} onClick={() => { setDraft(initial); setPlays(playsInitial); }}>Undo changes</button>
        </div>
        {changed && <p className="hint md:col-span-2">Unsaved changes.</p>}
      </form>
      <button className="btn btn-danger sm:w-auto sm:self-start" onClick={remove}>Remove from this day</button>
    </div>
  );
}

/**
 * A shoot day's own page (Edit day on the day rows and the Overview): its details, schedule,
 * calls, mentions, journal and history, with its call sheet and Send at the top.
 */
/** The old page for one shoot day (/shoot-day/<id>): a day has one form, on Shoot days, so it opens there. */
export function ShootDayPage() {
  const { projectId } = useProject();
  const { dayId } = useParams();
  return <Navigate to={itemPath.shootDay(projectId, dayId ?? '')} replace />;
}
