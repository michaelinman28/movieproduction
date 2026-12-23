import { PageError } from './PageError';
import { useQuickFilters } from '../lib/quickFilters';
import { Segmented } from './Segmented';
import { FormClose } from './FormTitle';
import { LocationMap } from './LocationMap';
import { Icon } from './Icon';
import { FullScreenTable, editNewRow, useTableFullScreen } from './FullScreenTable';
import { EmptyStart } from './EmptyStart';
import { useMemo, useState, type FormEvent, useRef } from 'react';
import { ItemJournal } from './ItemJournal';
import { TableHint } from './TableHint';
import { InmanGrid, gridDropdown, gridEsc, gridMapLink, gridHeight } from './InmanGrid';
import { mapsLinkProps } from '../lib/maps';
import { Section } from './Section';
import { ItemHistory } from './ItemHistory';
import { useProject } from '../pages/project/ProjectLayout';
import { api, type Location, type LocationInput, type LocationStatus } from '../lib/api';
import { emailOrThrow, emailProblem, formatPhone, phoneOrThrow } from '../lib/contact';

/** A location field ready to save: phones in the standard format, emails checked; blank is null. */
const tidyContact = (f: string, v: string): string | null =>
  f === 'contact_phone' ? phoneOrThrow(v) : f === 'contact_email' ? emailOrThrow(v) : v.trim() || null;
import { useAuth } from '../lib/auth';
import { confirmDiscard, useUnsaved, useFollowSaved } from '../lib/unsaved';
import { scrollToForm, useOpenFromLink } from '../lib/reveal';
import { LOCATION_STATUSES, errorText, labelOf, valueOf } from '../lib/format';
import { ItemMentions } from './ItemMentions';
import { ScriptAppearances } from './script/ScriptAppearances';
import { CardSearch } from '../components/CardSearch';
import { useCardSearch } from '../lib/cardSearch';

interface LocationRow {
  id: string; name: string; description: string; address: string;
  contact_name: string; contact_email: string; contact_phone: string; parking: string; nearest_hospital: string; status: string; tasks: number; map: string;
}
type Field = keyof Omit<LocationRow, 'id' | 'tasks' | 'status' | 'map'>;
const FIELDS: Field[] = ['name', 'description', 'address', 'contact_name', 'contact_email', 'contact_phone', 'parking', 'nearest_hospital'];

const toRow = (l: Location): LocationRow => ({
  id: l.id, name: l.name, description: l.description ?? '', address: l.address ?? '',
  contact_name: l.contact_name ?? '', contact_email: l.contact_email ?? '', contact_phone: l.contact_phone ?? '',
  parking: l.parking ?? '', nearest_hospital: l.nearest_hospital ?? '', status: labelOf(LOCATION_STATUSES, l.status), tasks: l.tasks,
  map: l.address ? 'Open map' : '',
});

/** A location's status as a coloured pill. */
const LOC_TONE: Record<string, string> = { confirmed: 'ok', considering: 'info', not_using: '' };
const pill = (label: string) =>
  `<span class="chip-status ${LOC_TONE[valueOf(LOCATION_STATUSES, label) ?? 'considering'] ?? ''}">${gridEsc(label)}</span>`;

// Whether to list the locations marked "Not using"; remembered on this device.
const SHOW_KEY = 'mp-locations-show-unused';
const readShow = () => { try { return localStorage.getItem(SHOW_KEY) === '1'; } catch { return false; } };

/**
 * A project's locations: where it shoots or works, with an address and an on-site
 * contact. Anyone on the project adds and edits them; whoever added one, or an
 * admin, deletes it. Tasks are assigned to a location in the task grid or panel.
 */
export function ProjectLocations({ projectId, locations, canManage, onChanged }: {
  projectId: string; locations: Location[]; canManage: boolean; onChanged: () => Promise<void>;
}) {
  const { session } = useAuth();
  const me = session?.user.id;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Cards or the table; every visit opens on the cards (Michael, 2026-12-06).
  const [view, setView] = useState<'cards' | 'table'>('cards');
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Hiding the ones not in use is the table's own Status filter (everything but Not using).
  const unusedFilter = useQuickFilters({
    all: {},
    hide: { status: { type: 'set', values: LOCATION_STATUSES.filter((x) => x.value !== 'not_using').map((x) => x.label) } },
  }, readShow() ? 'all' : 'hide');
  const showUnused = unusedFilter.value !== 'hide';
  const setShowUnused = (on: boolean) => unusedFilter.pick(on ? 'all' : 'hide');
  function toggleUnused(on: boolean) {
    setShowUnused(on);
    try { if (on) localStorage.setItem(SHOW_KEY, '1'); else localStorage.removeItem(SHOW_KEY); } catch { /* storage unavailable */ }
  }

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setError(null);
    setNotice(null);
    try { await fn(); } catch (e) { setError(errorText(e)); await onChanged(); return false; }
    if (ok) setNotice(ok);
    await onChanged();
    return true;
  };

  const unused = locations.filter((l) => l.status === 'not_using').length;
  // Full screen and Refresh, the standard for every major table.
  const fs = useTableFullScreen('mp-locations-full', { what: 'locations', section: 'project.locations', refresh: onChanged, enter: () => { if (!confirmDiscard()) return false; setSelectedId(null); }, add: { label: 'Add location', onAdd: () => void addInTable() }, keep: { selected: selectedId, select: (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); } } });
  // The table, for starting to type in a row added in full screen.
  const fsGrid = useRef<unknown>(null);
  const rows = useMemo(() => locations.map(toRow), [locations]);
  const options = useMemo(() => ({
    rowId: (r: LocationRow) => r.id,
    toolbar: {}, groupPanel: false, statusBar: false, searchPlaceholder: 'Search locations',
    // Refresh and Full screen sit at the right of the toolbar (the full screen standard).
    toolbarButtons: fs.toolbarButtons,
    selection: fs.full ? null : 'single', rowClickSelection: true,
    emptyMessage: locations.length ? 'Every location is marked Not using' : 'No locations yet',
    columns: [
      { field: 'name', header: 'Location', width: 200, editable: true, pinned: 'left', render: ({ value }: { value: string }) => `<b class="cell-strong">${gridEsc(value ?? '')}</b>` },
      {
        field: 'status', header: 'Status', width: 140, editable: true, editor: 'select',
        editorOptions: LOCATION_STATUSES.map((s) => s.label),
        render: ({ value }: { value: string }) => gridDropdown(pill(value)),
      },
      { field: 'address', header: 'Address', width: 240, editable: true, editor: 'textarea' },
      // Opens the address in the phone's or computer's own maps app.
      {
        field: 'map', header: 'Map', width: 100, sortable: false, filter: false, groupable: false,
        render: ({ data }: { data: LocationRow }) => (data.address ? gridMapLink('Open map', data.address) : ''),
      },
      { field: 'contact_name', header: 'Contact', width: 160, editable: true },
      { field: 'contact_email', header: 'Contact email', width: 200, editable: true },
      { field: 'contact_phone', header: 'Contact phone', width: 150, editable: true },
      { field: 'parking', header: 'Parking', width: 200, editable: true, editor: 'textarea' },
      { field: 'nearest_hospital', header: 'Nearest hospital', width: 220, editable: true, editor: 'textarea' },
      { field: 'description', header: 'Description', flex: 1, minWidth: 260, editable: true, editor: 'textarea' },
      { field: 'tasks', header: 'Tasks', type: 'number', width: 90 },
    ],
  }), [locations.length, fs.full]);

  async function saveCell(e: { data: LocationRow; column: string; newValue: unknown }) {
    const v = String(e.newValue ?? '').trim();
    if (e.column === 'status') {
      const status = valueOf(LOCATION_STATUSES, v) as LocationStatus | undefined;
      if (status) await run(() => api.updateLocation(e.data.id, { status }), status === 'not_using' && !showUnused ? `${e.data.name} is hidden now. Tick "Show the ones we're not using" to see it.` : undefined);
      else await onChanged();
      return;
    }
    if (!FIELDS.includes(e.column as Field) || (e.column === 'name' && !v)) { await onChanged(); return; }
    await run(() => api.updateLocation(e.data.id, { [e.column]: tidyContact(e.column, v) }));
  }

  // Full screen has no forms: add a row and start typing its name.
  async function addInTable() {
    let id = '';
    if (await run(async () => { id = (await api.createLocation(projectId, { name: 'New location' })).id; }, 'Added a new location. Type its name, then fill in the rest of the row.')) {
      setReveal({ id, n: Date.now() });
      editNewRow(() => fsGrid.current, id, 'name');
    }
  }
  // Add opens a blank form (no name box beside the table); Create saves it and opens its full form.
  const [adding, setAdding] = useState(false);
  function startAdd() {
    if (!confirmDiscard()) return;
    fs.setFull(false);
    setSelectedId(null);
    setAdding(true);
    window.setTimeout(() => scrollToForm('new'), 50);
  }
  function created(id: string) { setAdding(false); open(id); }

  /** Selects a location, highlights it and opens its form. */
  function open(id: string) {
    fs.setFull(false);
    setSelectedId(id);
    setReveal({ id, n: Date.now() });
    scrollToForm(id);
  }
  // A link from elsewhere (?open=<location>, e.g. from a task or shoot day) opens its
  // form, showing the ones not in use too if it's one of them.
  useOpenFromLink((id) => locations.some((l) => l.id === id), (id) => {
    if (!showUnused && locations.find((l) => l.id === id)?.status === 'not_using') setShowUnused(true);
    open(id);
  });

  // The Cards view's search, shared with the table's: everything about the location and its row.
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const listed = locations.filter((l) => showUnused || l.status !== 'not_using');
  const search = useCardSearch('project.locations', listed, (l) => rowById.get(l.id));

  const selected = locations.find((l) => l.id === selectedId) ?? null;
  const count = (v: string) => locations.filter((l) => l.status === v).length;
  const summary = locations.length ? [count('confirmed') && `${count('confirmed')} confirmed`, count('considering') && `${count('considering')} being considered`,
    unused && `${unused} not using`, view === 'cards' ? 'tap a pin or a card for details' : 'tap a pin or a row for details'].filter(Boolean).join(' · ') : undefined;

  return (
    <Section id="project.locations" title="Locations"
      summary={summary}
      actions={<>
        {locations.length > 0 && !fs.full && (
          <Segmented label="Show locations as" value={view} onChange={setView}
            options={[{ value: 'cards', label: 'Cards', icon: 'grid_view' }, { value: 'table', label: 'Table', icon: 'table_rows' }]} />
        )}
        <button type="button" className="btn gap-2 !w-auto" data-pin data-fab="New location" onClick={startAdd}><Icon name="add" size={18} />New location</button>
      </>}>
      {!fs.full && locations.length > 0 && <LocationMap projectId={projectId} locations={locations} selectedId={selectedId}
        onOpen={(id) => { if (id === selectedId) { scrollToForm(id); return; } if (confirmDiscard()) open(id); }} />}
      {unused > 0 && (
        <label className="check my-2">
          <input type="checkbox" checked={showUnused} onChange={(e) => toggleUnused(e.target.checked)} />
          Show the ones we're not using ({unused})
        </label>
      )}
      <PageError error={error} />
      {notice && <p className="notice">{notice}</p>}
      {/* The form opens under the table, which keeps the full width. */}
      {!locations.length && !fs.full && (
        <EmptyStart title="No locations yet" help="project/locations" helpLabel="How locations work">
          <p>Where you shoot, with the address and who to call there. Scenes, shoot days and call sheets pick from this list, and each address opens in maps.</p>
          <p>Tap <strong>New location</strong> (the floating button at the bottom right) to fill in the first one. Mark places you're still scouting as Considering.</p>
        </EmptyStart>
      )}
      {rows.length > 0 && view === 'table' && (
        <TableHint more="Assign tasks to a location on the Tasks page.">Double-tap (or double-click) a cell to change it, or select a location to edit it in a form.</TableHint>
      )}
      <div className="flex flex-col gap-4">
        {view === 'cards' && !fs.full && locations.length > 0 && (
          <CardSearch text={search.text} onChange={search.setText} shown={search.shown.length} total={listed.length} what="locations" placeholder="Search locations" />
        )}
        {view === 'cards' && !fs.full && search.shown.length > 0 && (
          <div className="char-cards">
            {search.shown.map((l) => (
              <button key={l.id} type="button" className={`card char-card ${selectedId === l.id ? 'on' : ''}`} aria-pressed={selectedId === l.id}
                onClick={() => { if (selectedId === l.id) { scrollToForm(l.id); return; } if (confirmDiscard()) open(l.id); }}>
                <span className="top">
                  <span className={`badge loc-badge ${l.status}`}><Icon name="location_on" size={22} /></span>
                  <span className="min-w-0"><b>{l.name}</b><small>{l.address || 'No address yet'}</small></span>
                </span>
                {l.description && <span className="desc">{l.description}</span>}
                <span className="stats">
                  {l.contact_name && <span><Icon name="person" size={16} />{l.contact_name}{l.contact_phone ? ` · ${formatPhone(l.contact_phone)}` : ''}</span>}
                  <span><b>{l.tasks}</b>{l.tasks === 1 ? 'task' : 'tasks'}</span>
                  <span className={`chip-status ${LOC_TONE[l.status] ?? ''}`}>{labelOf(LOCATION_STATUSES, l.status)}</span>
                </span>
              </button>
            ))}
          </div>
        )}
        {(view === 'table' || fs.full) && (
        <FullScreenTable fs={fs} title="Locations" summary={summary} messages={<>{error && <p className="error">{error}</p>}{notice && <p className="notice">{notice}</p>}</>}>
          {(t) => (
          <InmanGrid stateId="project.locations" searchKey="project.locations" options={options} rows={rows} columnsTarget={t.columnsTarget} onReady={(g) => { fsGrid.current = g; unusedFilter.onReady(g); }} height={t.height ?? gridHeight(136, rows.length, 360 + 56)} reveal={reveal}
            on={{ filterChanged: unusedFilter.onFilterChanged, cellValueChanged: saveCell, selectionChanged: (r: LocationRow[]) => { const id = r[0]?.id ?? null; if (id !== selectedId && confirmDiscard()) setSelectedId(id); } }} />
          )}
        </FullScreenTable>
        )}
        {adding && !selected && !fs.full && (
          <LocationPanel key="new" location={null} projectId={projectId} run={run} canDelete={false} onDeleted={() => undefined}
            onCreated={created} onClose={() => setAdding(false)} />
        )}
        {selected && !fs.full && (
          <LocationPanel key={selected.id} location={selected} projectId={projectId} run={run}
            canDelete={canManage || selected.created_by === me} onDeleted={() => setSelectedId(null)} onClose={() => { if (confirmDiscard()) setSelectedId(null); }} />
        )}
      </div>
    </Section>
  );
}

const BLANK: LocationRow = { id: '', name: '', description: '', address: '', contact_name: '', contact_email: '', contact_phone: '', parking: '', nearest_hospital: '', status: '', tasks: 0, map: '' };

/** A location's form (item-form layout), or a blank one for a new location when `location` is null. */
function LocationPanel({ location, projectId, run, canDelete, onDeleted, onCreated, onClose }: {
  location: Location | null; projectId: string;
  run: (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;
  canDelete: boolean; onDeleted: () => void; onCreated?: (id: string) => void; onClose: () => void;
}) {
  const { project, isAdmin } = useProject();
  const isNew = !location;
  const formId = `loc-form-${location?.id ?? 'new'}`;
  // Every field here, status included, is held until Save (or Create).
  const initial = useMemo(() => (location ? { ...toRow(location), status: location.status as string } : { ...BLANK, status: 'considering' }), [location]);
  const [draft, setDraft] = useState(initial);
  const changed = FIELDS.some((f) => draft[f].trim() !== initial[f]) || draft.status !== initial.status;
  useUnsaved(changed);
  // Show changes made elsewhere (the table) unless something here is unsaved.
  useFollowSaved(initial, draft, () => setDraft(initial));
  const set = (f: Field | 'status') => (e: { target: { value: string } }) => setDraft({ ...draft, [f]: e.target.value });

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft.name.trim()) { window.alert('A location needs a name.'); return; }
    if (!location) {
      let id = '';
      const ok = await run(async () => {
        const input: LocationInput & { name: string } = { name: draft.name.trim(), status: draft.status as LocationStatus };
        for (const f of FIELDS) if (f !== 'name' && draft[f].trim()) (input as Record<string, unknown>)[f] = tidyContact(f, draft[f]);
        id = (await api.createLocation(projectId, input)).id;
      }, `Added ${draft.name.trim()}.`);
      if (ok) { setDraft(initial); onCreated?.(id); }
      return;
    }
    const patch: LocationInput = {};
    if (await run(() => {
      for (const f of FIELDS) if (draft[f].trim() !== initial[f]) patch[f] = (f === 'name' ? draft[f].trim() || undefined : tidyContact(f, draft[f])) as never;
      if (draft.status !== initial.status) patch.status = draft.status as LocationStatus;
      return api.updateLocation(location.id, patch);
    }, `Saved ${draft.name.trim()}.`)) {
      setDraft((d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, typeof v === 'string' ? ((patch as Record<string, unknown>)[k] as string | null | undefined) ?? v.trim() : v])) as typeof d);
    }
  }

  async function remove() {
    if (!location) return;
    const msg = location.tasks
      ? `Delete ${location.name}? ${location.tasks === 1 ? '1 task' : `${location.tasks} tasks`} will have no location.`
      : `Delete ${location.name}?`;
    if (window.confirm(msg) && await run(() => api.deleteLocation(location.id), `Deleted ${location.name}.`)) onDeleted();
  }

  return (
    <aside data-pin-scope data-form-for={location?.id ?? 'new'} data-form-label={location?.name ?? 'New location'} className="item-form">
      <div className="item-form-head">
        <span className="scene-badge" style={{ background: 'var(--color-primary-c)', color: 'var(--color-on-primary-c)', borderRadius: 999 }} aria-hidden="true"><Icon name="location_on" /></span>
        <div className="min-w-0 flex-1">
          <h3 className="m-0 break-words text-xl font-semibold">{location ? (location.address ? <a {...mapsLinkProps(location.address)} title="Open the address in maps">{location.name}</a> : location.name) : 'New location'}</h3>
          <p className="m-0 text-sm text-muted">{[draft.address.split('\n')[0], location ? (location.tasks ? `${location.tasks === 1 ? '1 task' : `${location.tasks} tasks`} here` : 'No tasks here yet') : ''].filter(Boolean).join(' · ')}</p>
          <span className={`chip-status mt-1 ${LOC_TONE[draft.status] ?? ''}`}>{labelOf(LOCATION_STATUSES, draft.status as LocationStatus)}</span>
        </div>
        <FormClose onClose={onClose} />
      </div>
      <form id={formId} className="grid grid-cols-1 gap-2 p-4 sm:px-6 md:grid-cols-2 md:gap-x-4" onSubmit={save}>
        <label className="label">Name
          <input className="field" value={draft.name} maxLength={120} required onChange={set('name')} />
        </label>
        <label className="label">Status
          <select className="field" value={draft.status} onChange={set('status')}>
            {LOCATION_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </label>
        <label className="label md:col-span-2">Description
          <textarea className="field" rows={3} value={draft.description} maxLength={2000} onChange={set('description')} />
        </label>
        <label className="label md:col-span-2">Address
          <textarea className="field" rows={2} value={draft.address} maxLength={500} autoComplete="street-address" onChange={set('address')} />
          {initial.address && <a className="text-sm" {...mapsLinkProps(initial.address)}>Open in maps</a>}
        </label>
        <label className="label">Parking and basecamp
          <textarea className="field" rows={2} value={draft.parking} maxLength={500} placeholder="Lot behind the hardware store" onChange={set('parking')} />
        </label>
        <label className="label">Nearest hospital
          <textarea className="field" rows={2} value={draft.nearest_hospital} maxLength={500} placeholder="St. Mary's ER, 22 Elm St" onChange={set('nearest_hospital')} />
          {initial.nearest_hospital && <a className="text-sm" {...mapsLinkProps(initial.nearest_hospital)}>Open in maps</a>}
        </label>
        <label className="label">Contact name
          <input className="field" value={draft.contact_name} maxLength={120} onChange={set('contact_name')} />
        </label>
        <label className="label">Contact email
          <input className="field" type="email" value={draft.contact_email} maxLength={254} onChange={set('contact_email')} placeholder="name@example.com" />
          {draft.contact_email.trim() && draft.contact_email.trim() !== initial.contact_email && emailProblem(draft.contact_email) && <span className="error text-sm font-normal">Enter a full email address, like name@example.com</span>}
        </label>
        <label className="label">Contact phone
          <input className="field" type="tel" value={draft.contact_phone} maxLength={40} onChange={set('contact_phone')} placeholder="404-555-0123"
            onBlur={() => setDraft((d) => ({ ...d, contact_phone: formatPhone(d.contact_phone) }))} />
        </label>
      </form>
      {(initial.contact_email || initial.contact_phone) && (
        <p className="flex flex-wrap gap-3 text-sm">
          {initial.contact_phone && <a href={`tel:${initial.contact_phone.replace(/[^\d+]/g, '')}`}>Call {initial.contact_name || 'contact'}</a>}
          {initial.contact_email && <a href={`mailto:${initial.contact_email}`}>Email {initial.contact_name || 'contact'}</a>}
        </p>
      )}
      {location && (
        <div className="flex flex-col gap-2 px-4 pb-4 sm:px-6">
          <ScriptAppearances kind="location" id={location.id} />
          <ItemMentions projectId={location.project_id} kind="location" id={location.id} />
          <ItemJournal projectId={location.project_id} kind="location" id={location.id} />
          {isAdmin && <ItemHistory companyId={project.company_id} kind="project_locations" id={location.id} refresh={location.updated_at} />}
          {canDelete && <button type="button" className="btn btn-danger sm:w-auto sm:self-start" onClick={remove}>Delete location</button>}
        </div>
      )}
      <div className="item-form-foot">
        {isNew ? <>
          <button type="button" className="btn btn-secondary !w-auto" onClick={onClose}>Cancel</button>
          <button type="submit" form={formId} className="btn ml-auto !w-auto" data-pin="2"><Icon name="check" size={20} />Create location</button>
        </> : <>
          <button type="button" className="btn-link inline-flex min-h-11 items-center gap-1.5 px-3" disabled={!changed} onClick={() => setDraft(initial)}><Icon name="undo" size={20} />Undo changes</button>
          {changed && <span className="hint">Unsaved changes</span>}
          <button type="submit" form={formId} className="btn ml-auto !w-auto" disabled={!changed} data-pin="2"><Icon name="check" size={20} />Save</button>
        </>}
      </div>
    </aside>
  );
}
