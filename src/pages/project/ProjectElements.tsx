import { PageError } from '../../components/PageError';
import { Link } from 'react-router-dom';
import { usePageAdds } from '../../lib/pageAdds';
import { goToAddForm } from '../../components/shell/PageFab';
import { FormClose, FormTitle } from '../../components/FormTitle';
import { Icon } from '../../components/Icon';
import { FullScreenTable, editNewRow, useTableFullScreen } from '../../components/FullScreenTable';
import { EmptyStart } from '../../components/EmptyStart';
import { useCallback, useEffect, useMemo, useState, type FormEvent, useRef } from 'react';
import { ItemJournal } from '../../components/ItemJournal';
import { TableHint } from '../../components/TableHint';
import { InmanGrid, type PickMany, gridDropdown, gridEsc, gridLinkList, gridHeight, gridPersonHtml } from '../../components/InmanGrid';
import { OpenLink } from '../../components/OpenLink';
import { FilterChips, Segmented } from '../../components/Segmented';
import { useQuickFilters } from '../../lib/quickFilters';
import { Section } from '../../components/Section';
import { ItemHistory } from '../../components/ItemHistory';
import { TagPicker } from '../../components/TagPicker';
import { api, type Character, type Element, type ElementCategory, type ElementInput, type Location, type Scene } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { ELEMENT_STATUSES, NONE, displayName, errorText, labelOf, valueOf, type ElementStatus } from '../../lib/format';
import { itemPath } from '../../lib/links';
import { scrollToForm, useOpenFromLink } from '../../lib/reveal';
import { confirmDiscard, useFollowSaved, useUnsaved } from '../../lib/unsaved';
import { useProject } from './ProjectLayout';
import { NoteBox } from '../../components/NoteBox';
import { gridNoteHtml, notePlain, relinkMentions, useNoteMentionables } from '../../lib/mentions';
import { ItemMentions } from '../../components/ItemMentions';
import { ScriptAppearances } from '../../components/script/ScriptAppearances';
import { HIGHLIGHT_COLORS, colorName, colorsTaken } from '../../lib/script/colors';
import { CardSearch } from '../../components/CardSearch';
import { useCardSearch } from '../../lib/cardSearch';

type Run = (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;
type Person = { id: string; name: string };

const sceneName = (s: Pick<Scene, 'number' | 'set_name'>) => `Scene ${s.number}${s.set_name ? `: ${s.set_name}` : ''}`;
const withNone = (labels: string[]) => [NONE, ...labels];
const characterName = (c: Pick<Character, 'name' | 'cast_number'>) => (c.cast_number != null ? `${c.cast_number}. ${c.name}` : c.name);
const LEFT = 'Left the project';

/** A quantity as typed: blank is none; otherwise a whole number from 1 up. */
function parseQuantity(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  if (!/^\d+$/.test(t) || Number(t) < 1 || Number(t) > 100000) throw new Error('A quantity is a whole number, like 1 or 20.');
  return Number(t);
}

/** An element's status as a coloured pill. */
const EL_TONE: Record<string, string> = { needed: 'bad', sourced: 'warn', ready: 'ok' };
const statusPill = (label: string) =>
  `<span class="task-pill task-pill-el-${valueOf(ELEMENT_STATUSES, label) ?? 'needed'}">${gridEsc(label)}</span>`;

interface ElementRow {
  id: string; name: string; category: string; status: string; quantity: string; character: string; scenes: string;
  owner: string; location: string; description: string; notes: string; notesRaw: string;
  characterId: string | null; ownerId: string | null; locationId: string | null; sceneIds: string[];
}

/**
 * A project's elements: everything the shoot needs from the script breakdown (props,
 * wardrobe, vehicles, effects…). Each is stored once and linked to the scenes that use
 * it; the Scenes page shows and changes the same links. An element can belong to one
 * character and stay at one location. Anyone on the project adds and edits them;
 * whoever added one, or an admin, deletes it. Admins manage the company's categories.
 */
export function ProjectElements({ setup = false }: { setup?: boolean } = {}) {
  const { projectId, project, isAdmin, team, locations } = useProject();
  const { session } = useAuth();
  const { mentionables } = useNoteMentionables();
  const mentionRef = useRef(mentionables);
  mentionRef.current = mentionables;
  const me = session?.user.id;
  const [elements, setElements] = useState<Element[]>([]);
  const [categories, setCategories] = useState<ElementCategory[]>([]);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Cards grouped by category, or the table; every visit opens on the cards (Michael, 2026-12-06).
  const [view, setView] = useState<'cards' | 'table'>('cards');
  const [cardCat, setCardCat] = useState('all');
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [e, cats, s, c] = await Promise.all([
        api.elements(projectId), api.elementCategories(project.company_id), api.scenes(projectId), api.characters(projectId),
      ]);
      setElements(e);
      setCategories(cats);
      setScenes(s);
      setCharacters(c);
    } catch (e) { setError(errorText(e)); }
    setLoaded(true);
  }, [projectId, project.company_id]);
  useEffect(() => { load(); }, [load]);

  const run: Run = async (fn, ok) => {
    setError(null);
    setNotice(null);
    try { await fn(); } catch (e) { setError(errorText(e)); await load(); return false; }
    if (ok) setNotice(ok);
    await load();
    return true;
  };

  const people: Person[] = useMemo(() => team.map((m) => ({ id: m.user_id, name: displayName(m.profile) }))
    .sort((a, b) => a.name.localeCompare(b.name)), [team]);
  const nameOf = useMemo(() => new Map(people.map((p) => [p.id, p.name])), [people]);
  const sceneById = useMemo(() => new Map(scenes.map((s) => [s.id, s])), [scenes]);
  const charById = useMemo(() => new Map(characters.map((c) => [c.id, c])), [characters]);
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const usable = useMemo(() => locations.filter((l) => l.status !== 'not_using'), [locations]);

  const rows = useMemo<ElementRow[]>(() => elements.map((e) => ({
    id: e.id, name: e.name, category: e.category_id ? catById.get(e.category_id)?.name ?? '' : '',
    status: labelOf(ELEMENT_STATUSES, e.status), quantity: e.quantity == null ? '' : String(e.quantity),
    character: e.character_id ? (charById.get(e.character_id) ? characterName(charById.get(e.character_id)!) : '') : '',
    scenes: e.scenes.map((l) => sceneById.get(l.scene_id)).filter(Boolean).map((s) => `Scene ${s!.number}`).join(', '),
    owner: e.owner_id ? nameOf.get(e.owner_id) ?? LEFT : '',
    location: e.location_id ? locations.find((l) => l.id === e.location_id)?.name ?? '' : '',
    description: e.description ?? '', notes: notePlain(e.notes), notesRaw: e.notes ?? '',
    characterId: e.character_id, ownerId: e.owner_id, locationId: e.location_id, sceneIds: e.scenes.map((l) => l.scene_id),
  })), [elements, catById, charById, sceneById, nameOf, locations]);

  // Category chips above the table set its Category column's filter to one category.
  const usedCats = useMemo(() => {
    const n = new Map<string, number>();
    for (const r of rows) n.set(r.category, (n.get(r.category) ?? 0) + 1);
    const order = categories.map((c) => c.name);
    return [...n.entries()].sort((a, b) => (a[0] ? order.indexOf(a[0]) : 1e6) - (b[0] ? order.indexOf(b[0]) : 1e6));
  }, [rows, categories]);
  const catChips = useQuickFilters(Object.fromEntries([['all', {}],
    ...usedCats.map(([name]) => [`c:${name}`, { category: { type: 'set', values: [name || '(Blanks)'] } }])]), 'all');
  // Full screen and Refresh, the standard for every major table.
  const fs = useTableFullScreen('mp-elements-full', { what: 'elements', section: 'project.elements', refresh: load, enter: () => { if (!confirmDiscard()) return false; setSelectedId(null); }, add: { label: 'Add element', onAdd: () => void addInTable() }, keep: { selected: selectedId, select: (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); } } });
  // The table, for starting to type in a row added in full screen.
  const fsGrid = useRef<unknown>(null);
  const options = useMemo(() => {
    const sceneChoices = scenes.map((s) => ({ id: s.id, name: sceneName(s) }));
    return {
      rowId: (r: ElementRow) => r.id,
      toolbar: {}, groupPanel: false, statusBar: false, searchPlaceholder: 'Search elements',
      // Refresh and Full screen sit at the right of the toolbar (the full screen standard).
      toolbarButtons: fs.toolbarButtons,
      selection: fs.full ? null : 'single', rowClickSelection: true,
      emptyMessage: 'No elements to show',
      // Grouped by category, as in the Material design.
      groupBy: ['category'], groupDefaultExpanded: -1, groupColumnHeader: 'Group', groupColumnWidth: window.innerWidth < 640 ? 140 : 170,
      // The Category column stays, so a category can still be picked in the table.
      hideGroupedColumns: false,
      columns: [
        { field: 'name', header: 'Element', width: 200, editable: true, pinned: 'left', render: ({ value }: { value: string }) => `<b class="cell-strong">${gridEsc(value ?? '')}</b>` },
        {
          field: 'category', header: 'Category', width: 150, editable: true, editor: 'select',
          editorOptions: withNone(categories.map((c) => c.name)), render: ({ value }: { value: string }) => gridDropdown(gridEsc(value || NONE)),
        },
        {
          field: 'status', header: 'Status', width: 120, editable: true, editor: 'select',
          editorOptions: ELEMENT_STATUSES.map((x) => x.label), render: ({ value }: { value: string }) => gridDropdown(statusPill(value)),
        },
        { field: 'quantity', header: 'Qty', width: 70, editable: true, comparator: (a: string, b: string) => (Number(a) || 0) - (Number(b) || 0) },
        {
          // The same links as the Elements on the Scenes page.
          field: 'scenes', header: 'Scenes', width: 180,
          pickMany: { choices: () => sceneChoices, selected: (r: ElementRow) => r.sceneIds } satisfies PickMany<ElementRow>,
          tooltip: () => 'The scenes that use it. Changing them here changes them on the Scenes page too.',
          render: ({ data }: { data: ElementRow }) => gridDropdown(data.sceneIds.length ? gridLinkList(data.sceneIds.map((id) => sceneById.get(id)).filter(Boolean).map((s) => ({
            text: s!.number, to: itemPath.scene(projectId, s!.id), title: `Open ${sceneName(s!)} on the Scenes page`,
          }))) : gridEsc(NONE)),
        },
        {
          field: 'character', header: 'Character', width: 160, editable: true, editor: 'select', editorOptions: withNone(characters.map(characterName)),
          render: ({ value, data }: { value: string; data: ElementRow }) => gridDropdown(gridEsc(value || NONE),
            data.characterId && value ? { to: itemPath.character(projectId, data.characterId), title: `Open ${value} on the Characters page` } : null),
        },
        {
          field: 'owner', header: 'Owner', width: 160, editable: true, editor: 'select', editorOptions: withNone(people.map((p) => p.name)),
          render: ({ value, data }: { value: string; data: ElementRow }) => gridDropdown(value ? gridPersonHtml(value, data.ownerId) : gridEsc(NONE),
            data.ownerId && nameOf.has(data.ownerId) ? { to: itemPath.teamMember(projectId, data.ownerId), title: `Open ${value} on the Team page` } : null),
        },
        {
          field: 'location', header: 'Location', width: 160, editable: true, editor: 'select', editorOptions: withNone(usable.map((l) => l.name)),
          render: ({ value, data }: { value: string; data: ElementRow }) => gridDropdown(gridEsc(value || NONE),
            data.locationId && value ? { to: itemPath.location(projectId, data.locationId), title: `Open ${value} on the Locations page` } : null),
        },
        { field: 'description', header: 'Description', flex: 1, minWidth: 240, editable: true, editor: 'textarea' },
        {
          field: 'notes', header: 'Notes', width: 220, editable: true, editor: 'textarea',
          render: ({ data }: { data: ElementRow }) => gridNoteHtml(data.notesRaw, projectId),
        },
      ],
    };
  }, [scenes, categories, characters, people, usable, sceneById, nameOf, projectId, fs.full]);

  async function saveCell(e: { data: ElementRow; column: string; newValue: unknown }) {
    const v = typeof e.newValue === 'string' ? e.newValue.trim() : '';
    const pick = (name: string) => (name && name !== NONE ? name : null);
    const patch: ElementInput = {};
    switch (e.column) {
      case 'name': if (!v) { await load(); return; } patch.name = v; break;
      case 'category': patch.category_id = categories.find((c) => c.name === pick(v))?.id ?? null; break;
      case 'status': { const s = valueOf(ELEMENT_STATUSES, v); if (!s) { await load(); return; } patch.status = s; break; }
      case 'character': patch.character_id = characters.find((c) => characterName(c) === pick(v))?.id ?? null; break;
      case 'owner': patch.owner_id = people.find((p) => p.name === pick(v))?.id ?? null; break;
      case 'location': patch.location_id = usable.find((l) => l.name === pick(v))?.id ?? null; break;
      case 'description': patch.description = v || null; break;
      case 'notes': patch.notes = relinkMentions(v, e.data.notesRaw, mentionRef.current) || null; break;
      case 'quantity': case 'scenes': break;
      default: await load(); return;
    }
    await run(async () => {
      if (e.column === 'scenes') return api.setElementScenes(e.data.id, e.newValue as string[]);
      if (e.column === 'quantity') patch.quantity = parseQuantity(v);
      return api.updateElement(e.data.id, patch);
    });
  }

  // Full screen has no forms: add a row and start typing its name.
  async function addInTable() {
    let id = '';
    if (await run(async () => { id = (await api.createElement(projectId, { name: 'New element' })).id; }, 'Added a new element. Type its name, then fill in the rest of the row.')) {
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

  function open(id: string) {
    fs.setFull(false);
    setSelectedId(id);
    setReveal({ id, n: Date.now() });
    scrollToForm(id);
  }
  useOpenFromLink((id) => elements.some((x) => x.id === id), open);

  const selected = elements.find((x) => x.id === selectedId) ?? null;
  const ready = elements.filter((x) => x.status === 'ready').length;
  const summary = elements.length ? `${elements.length} ${elements.length === 1 ? 'element' : 'elements'} · ${ready} ready · everything the script needs: props, wardrobe, vehicles, effects` : undefined;

  // The Cards view's search, shared with the table's: everything in the element and its row.
  const elById = new Map(elements.map((x) => [x.id, x]));
  const search = useCardSearch('project.elements', rows, (r) => elById.get(r.id));
  const matched = new Set(search.shown.map((r) => r.id));

  if (!loaded) return <p className="text-muted">Loading…</p>;

  const categoriesSection = <ElementCategories companyId={project.company_id} categories={categories} elements={elements} reload={load} colors={!!project.company.script_enabled && !!project.script_enabled} open={setup} />;
  if (setup) {
    return (
      <div className="setup-cards">
        <p className="text-muted">The categories every element is sorted into, shared by all the company's projects{project.company.script_enabled && project.script_enabled ? ', with the colour each one is highlighted in on the Script' : ''}.</p>
        {isAdmin ? categoriesSection : <p className="hint">Only company admins can change the element categories.</p>}
        <nav className="flex gap-5 text-sm"><Link to={`/projects/${projectId}/elements`}>Elements ›</Link></nav>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Section id="project.elements" title="Elements" summary={summary}
        actions={<>
          {rows.length > 0 && !fs.full && (
            <Segmented label="Show elements as" value={view} onChange={setView}
              options={[{ value: 'cards', label: 'Cards', icon: 'grid_view' }, { value: 'table', label: 'Table', icon: 'table_rows' }]} />
          )}
          {isAdmin && <Link to={`/projects/${projectId}/elements/setup`} className="btn btn-secondary !w-auto no-underline" title="Element categories and their colours"><Icon name="tune" size={18} />Setup</Link>}
          <button type="button" className="btn gap-2 !w-auto" data-pin data-fab="New element" onClick={startAdd}><Icon name="add" size={18} />New element</button>
        </>}>
        <PageError error={error} />
        {notice && <p className="notice">{notice}</p>}
        {rows.length > 0 ? view === 'table' && (
          <TableHint more="Tap a category, status, scene list, character, owner or location to pick from its list. Double-tap (or double-click) any other cell to type a change.">
            Select an element to edit everything about it, including a note for each scene.
          </TableHint>
        ) : !fs.full && (
          <EmptyStart title="No elements yet" help="project/elements" helpLabel="How elements work">
            <p>Elements are the things the shoot needs: props, wardrobe, vehicles, animals, effects. Each one lists its scenes, so the breakdown sheets and call sheets know what to bring.</p>
            <p>Tap <strong>New element</strong> (the floating button at the bottom right) to fill in the first one. You can also add them from a scene's form on the Scenes page, or by highlighting the script.</p>
          </EmptyStart>
        )}
        <div className="flex flex-col gap-4">
          {usedCats.length > 1 && !fs.full && (
            <FilterChips label="Show a category" value={view === 'cards' ? cardCat : catChips.value ?? 'custom'} onChange={view === 'cards' ? setCardCat : catChips.pick}
              options={[{ value: 'all', label: 'All', count: rows.length }, ...usedCats.map(([name, n]) => ({ value: `c:${name}`, label: name || 'No category', count: n, color: categories.find((c) => c.name === name)?.color }))]} />
          )}
          {view === 'cards' && !fs.full && rows.length > 0 && (
            <CardSearch text={search.text} onChange={search.setText} shown={search.shown.filter((r) => cardCat === 'all' || cardCat === `c:${r.category}`).length}
              total={cardCat === 'all' ? rows.length : rows.filter((r) => cardCat === `c:${r.category}`).length} what="elements" placeholder="Search elements" />
          )}
          {view === 'cards' && !fs.full && rows.length > 0 && (
            <div className="flex flex-col gap-4">
              {usedCats.filter(([name]) => cardCat === 'all' || cardCat === `c:${name}`).map(([name, all]) => {
                const inCat = rows.filter((r) => r.category === name && matched.has(r.id));
                const n = search.searching ? inCat.length : all;
                if (!n) return null;
                const color = categories.find((c) => c.name === name)?.color;
                return (
                  <section key={name || '-'} className="flex flex-col gap-2" aria-label={name || 'No category'}>
                    <h3 className="m-0 flex items-center gap-2 text-base font-semibold">
                      {color && <span className="color-chip" style={{ background: color }} aria-hidden="true" />}{name || 'No category'}<span className="text-sm font-normal text-muted">{n}</span>
                    </h3>
                    <div className="char-cards">
                      {inCat.map((r) => (
                        <button key={r.id} type="button" className={`card char-card ${selectedId === r.id ? 'on' : ''}`} aria-pressed={selectedId === r.id}
                          onClick={() => { if (selectedId !== r.id && confirmDiscard()) open(r.id); }}>
                          <span className="top">
                            <span className="min-w-0 flex-1"><b>{r.name}</b>
                              <small>{[r.sceneIds.length ? `Scenes ${r.sceneIds.map((id) => sceneById.get(id)?.number).filter(Boolean).join(', ')}` : 'No scenes yet', r.character].filter(Boolean).join(' · ')}</small></span>
                            <span className={`chip-status ${EL_TONE[valueOf(ELEMENT_STATUSES, r.status) ?? 'needed'] ?? ''}`}>{r.status}</span>
                          </span>
                          {r.description && <span className="desc">{r.description}</span>}
                          <span className="stats">
                            {r.quantity && <span><b>{r.quantity}</b>needed</span>}
                            {r.owner && <span>Owner <b className="!text-sm">{r.owner}</b></span>}
                            {r.location && <span>{r.location}</span>}
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
          {(view === 'table' || fs.full) && (
          <FullScreenTable fs={fs} title="Elements" summary={summary} messages={<>{error && <p className="error">{error}</p>}{notice && <p className="notice">{notice}</p>}</>}>
            {(t) => (
            <InmanGrid stateId="project.elements" searchKey="project.elements" options={options} rows={rows} columnsTarget={t.columnsTarget} onReady={(g) => { fsGrid.current = g; catChips.onReady(g); }} height={t.height ?? gridHeight(136, rows.length, 420 + 56)} reveal={reveal}
              on={{
                filterChanged: catChips.onFilterChanged,
                cellValueChanged: saveCell,
                selectionChanged: (r: ElementRow[]) => { const id = r[0]?.id ?? null; if (id !== selectedId && confirmDiscard()) setSelectedId(id); },
              }} />
            )}
          </FullScreenTable>
          )}
          {adding && !selected && !fs.full && (
            <ElementPanel key="new" element={null} categories={categories} scenes={scenes} characters={characters}
              locations={locations} people={people} run={run} isAdmin={isAdmin} canDelete={false}
              companyId={project.company_id} onDeleted={() => undefined} onCreated={created} onClose={() => setAdding(false)} />
          )}
          {selected && !fs.full && (
            <ElementPanel key={selected.id} element={selected} categories={categories} scenes={scenes} characters={characters}
              locations={locations} people={people} run={run} isAdmin={isAdmin} canDelete={isAdmin || selected.created_by === me}
              companyId={project.company_id} onDeleted={() => setSelectedId(null)} onClose={() => { if (confirmDiscard()) setSelectedId(null); }} />
          )}
        </div>
      </Section>
    </div>
  );
}

/** An element's form (item-form layout), or a blank one for a new element when `element` is null. */
function ElementPanel({ element: el, categories, scenes, characters, locations, people, run, isAdmin, canDelete, companyId, onDeleted, onCreated, onClose }: {
  element: Element | null; categories: ElementCategory[]; scenes: Scene[]; characters: Character[]; locations: Location[]; people: Person[];
  run: Run; isAdmin: boolean; canDelete: boolean; companyId: string; onDeleted: () => void;
  onCreated?: (id: string) => void; onClose: () => void;
}) {
  const { projectId } = useProject();
  const isNew = !el;
  const formId = `el-form-${el?.id ?? 'new'}`;
  // Every field, the scene picks and the scene notes are held until Save (or Create).
  const initial = useMemo(() => ({
    name: el?.name ?? '', category_id: el?.category_id ?? '', status: (el?.status ?? 'needed') as string, quantity: el?.quantity == null ? '' : String(el.quantity),
    owner_id: el?.owner_id ?? '', character_id: el?.character_id ?? '', location_id: el?.location_id ?? '',
    description: el?.description ?? '', notes: el?.notes ?? '',
  }), [el]);
  const initialScenes = useMemo(() => el?.scenes.map((l) => l.scene_id) ?? [], [el]);
  const initialNotes = useMemo(() => Object.fromEntries((el?.scenes ?? []).map((l) => [l.scene_id, l.note ?? ''])), [el]);
  type Draft = typeof initial;
  const [draft, setDraft] = useState(initial);
  const [sceneIds, setSceneIds] = useState(initialScenes);
  const [notes, setNotes] = useState<Record<string, string>>(initialNotes);
  const keys = Object.keys(initial) as (keyof Draft)[];
  const scenesChanged = sceneIds.length !== initialScenes.length || sceneIds.some((id) => !initialScenes.includes(id));
  const notesChanged = sceneIds.some((id) => (notes[id] ?? '').trim() !== (initialNotes[id] ?? ''));
  const changed = keys.some((k) => draft[k].trim() !== initial[k]) || scenesChanged || notesChanged;
  useUnsaved(changed);
  // Show changes made in the table unless something here is unsaved.
  useFollowSaved([initial, initialScenes, initialNotes], [draft, sceneIds, notes], () => undo());
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });

  function undo() {
    setDraft(initial);
    setSceneIds(initialScenes);
    setNotes(initialNotes);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const d = Object.fromEntries(keys.map((k) => [k, draft[k].trim()])) as Draft;
    if (!d.name) { window.alert('An element needs a name.'); return; }
    if (!el) {
      let id = '';
      const ok = await run(async () => {
        id = (await api.createElement(projectId, {
          name: d.name, category_id: d.category_id || null, status: d.status as ElementStatus, quantity: parseQuantity(d.quantity),
          owner_id: d.owner_id || null, character_id: d.character_id || null, location_id: d.location_id || null,
          description: d.description || null, notes: d.notes || null,
        })).id;
        if (sceneIds.length) await api.setElementScenes(id, sceneIds);
        for (const sid of sceneIds) { const note = (notes[sid] ?? '').trim(); if (note) await api.setSceneElementNote(sid, id, note); }
      }, `Added ${d.name}.`);
      if (ok) { undo(); onCreated?.(id); }
      return;
    }
    await run(async () => {
      const patch: ElementInput = {};
      if (d.name !== initial.name) patch.name = d.name;
      if (d.quantity !== initial.quantity) patch.quantity = parseQuantity(d.quantity);
      if (d.status !== initial.status) patch.status = d.status as ElementStatus;
      for (const k of ['category_id', 'owner_id', 'character_id', 'location_id', 'description', 'notes'] as const) if (d[k] !== initial[k]) patch[k] = d[k] || null;
      if (Object.keys(patch).length) await api.updateElement(el.id, patch);
      if (scenesChanged) await api.setElementScenes(el.id, sceneIds);
      for (const id of sceneIds) {
        const note = (notes[id] ?? '').trim();
        if (note !== (initialNotes[id] ?? '')) await api.setSceneElementNote(id, el.id, note || null);
      }
    }, `Saved ${d.name}.`);
  }

  async function remove() {
    if (!el) return;
    const n = el.scenes.length;
    const msg = n ? `Delete ${el.name}? It'll be taken out of ${n === 1 ? 'the scene' : `${n} scenes`} it's in.` : `Delete ${el.name}?`;
    if (window.confirm(msg) && await run(() => api.deleteElement(el.id), `Deleted ${el.name}.`)) onDeleted();
  }

  const picks = useMemo(() => scenes.map((s) => ({ id: s.id, name: sceneName(s) })), [scenes]);
  const sceneOf = (id: string) => scenes.find((s) => s.id === id);
  const owner = people.find((p) => p.id === draft.owner_id);
  const character = characters.find((c) => c.id === draft.character_id);
  const location = locations.find((l) => l.id === draft.location_id);
  const text = (k: 'description' | 'notes', label: string, placeholder?: string) => (k === 'notes' ? (
    <div className="label md:col-span-2">{label}
      <NoteBox rows={2} label={label} value={draft.notes} maxLength={3000} placeholder={`${placeholder} (type @ to mention)`} onChange={(notes) => setDraft({ ...draft, notes })} />
    </div>
  ) : (
    <label className="label md:col-span-2">{label}
      <textarea className="field" rows={2} value={draft[k]} maxLength={4000} placeholder={placeholder} onChange={set(k)} />
    </label>
  ));

  const cat = categories.find((c) => c.id === draft.category_id);
  const label = isNew ? 'New element' : el.name;
  return (
    <aside data-pin-scope data-form-for={el?.id ?? 'new'} data-form-label={label} className="item-form">
      <div className="item-form-head">
        <span className="scene-badge" style={{ background: cat?.color ?? 'var(--color-surface-high)', borderRadius: 999 }} aria-hidden="true"><Icon name="category" /></span>
        <div className="min-w-0 flex-1">
          <h3 className="m-0 break-words text-xl font-semibold">{label}</h3>
          <p className="m-0 text-sm text-muted">{[cat?.name ?? 'No category', character?.name, owner && `Owner ${owner.name}`].filter(Boolean).join(' · ')}</p>
          <span className={`chip-status mt-1 ${EL_TONE[draft.status] ?? ''}`}>{labelOf(ELEMENT_STATUSES, draft.status as ElementStatus)}</span>
        </div>
        <FormClose onClose={onClose} />
      </div>
      {/* One form across the sections, so Save keeps everything together. */}
      <div className="flex flex-col gap-2 p-4 sm:px-6">
      <form id={formId} className="flex flex-col gap-2" onSubmit={save}>
        <Section id="project.elements.details" title="Details" level="h4">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-x-4">
            <label className="label">Name
              <input className="field" value={draft.name} maxLength={100} required onChange={set('name')} />
            </label>
            <label className="label">Category
              <select className="field" value={draft.category_id} onChange={set('category_id')}>
                <option value="">{NONE}</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="label">Status
              <select className="field" value={draft.status} onChange={set('status')}>
                {ELEMENT_STATUSES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
              </select>
            </label>
            <label className="label">Quantity
              <input className="field" value={draft.quantity} maxLength={6} inputMode="numeric" placeholder="1" onChange={set('quantity')} />
            </label>
            <label className="label">Owner
              <select className="field" value={draft.owner_id} onChange={set('owner_id')}>
                <option value="">{NONE}</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                {draft.owner_id && !owner && <option value={draft.owner_id}>{LEFT}</option>}
              </select>
              {owner && <OpenLink to={itemPath.teamMember(projectId, owner.id)}>Open {owner.name} on the Team page</OpenLink>}
            </label>
            <label className="label">Character
              <select className="field" value={draft.character_id} onChange={set('character_id')}>
                <option value="">{NONE}</option>
                {characters.map((c) => <option key={c.id} value={c.id}>{characterName(c)}</option>)}
              </select>
              {character && <OpenLink to={itemPath.character(projectId, character.id)}>Open {character.name} on the Characters page</OpenLink>}
            </label>
            <label className="label md:col-span-2">Location
              <select className="field" value={draft.location_id} onChange={set('location_id')}>
                <option value="">{NONE}</option>
                {locations.filter((l) => l.status !== 'not_using' || l.id === el?.location_id).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
              {location && <OpenLink to={itemPath.location(projectId, location.id)}>Open {location.name} on the Locations page</OpenLink>}
            </label>
            <p className="hint md:col-span-2">Pick a character if it belongs to one (Ellie's backpack), and a location if it stays at one place (set dressing).</p>
            {text('description', 'Description', 'What it is, what it looks like')}
            {text('notes', 'Notes', 'Where it comes from, rental details, backups')}
          </div>
        </Section>
        <Section id="project.elements.scenes" title="Scenes" level="h4" summary={sceneIds.length || undefined}>
          <div className="flex flex-col gap-2">
            <TagPicker tags={picks} selected={sceneIds} onChange={setSceneIds} noun="scene" listLabel="Scenes that use it" maxLength={60} />
            {sceneIds.length > 0 && <p className="hint">Anything about it in each scene:</p>}
            <ul className="flex flex-col gap-2">
              {sceneIds.map((id) => {
                const s = sceneOf(id);
                return (
                  <li key={id} className="flex flex-col gap-1 rounded-md border border-line p-2">
                    <OpenLink to={itemPath.scene(projectId, id)}>{s ? sceneName(s) : 'Scene'}</OpenLink>
                    <NoteBox singleLine label={`Note for ${s ? sceneName(s) : 'this scene'}`} value={notes[id] ?? ''} maxLength={500}
                      placeholder="e.g. Broken by the end of the scene" onChange={(note) => setNotes({ ...notes, [id]: note })} />
                  </li>
                );
              })}
            </ul>
          </div>
        </Section>
      </form>
      {el && <>
        <ScriptAppearances kind="element" id={el.id} />
        <ItemMentions projectId={projectId} kind="element" id={el.id} />
        <ItemJournal projectId={projectId} kind="element" id={el.id} />
        {isAdmin && <ItemHistory companyId={companyId} kind="elements" id={el.id} refresh={el.updated_at} />}
        {canDelete && <button type="button" className="btn btn-danger sm:w-auto sm:self-start" onClick={remove}>Delete element</button>}
      </>}
      </div>
      <div className="item-form-foot">
        {isNew ? <>
          <button type="button" className="btn btn-secondary !w-auto" onClick={onClose}>Cancel</button>
          <button type="submit" form={formId} className="btn ml-auto !w-auto" data-pin="2"><Icon name="check" size={20} />Create element</button>
        </> : <>
          <button type="button" className="btn-link inline-flex min-h-11 items-center gap-1.5 px-3" disabled={!changed} onClick={undo}><Icon name="undo" size={20} />Undo changes</button>
          {changed && <span className="hint">Unsaved changes</span>}
          <button type="submit" form={formId} className="btn ml-auto !w-auto" disabled={!changed} data-pin="2"><Icon name="check" size={20} />Save</button>
        </>}
      </div>
    </aside>
  );
}

/** The company's element categories (admins): add, rename, delete, and (with script import on) their highlight colors. */
function ElementCategories({ companyId, categories, elements, reload, colors, open = false }: {
  companyId: string; categories: ElementCategory[];
  /** This project's elements, to count each category's here. */
  elements: Element[];
  reload: () => Promise<void>; colors: boolean; open?: boolean;
}) {
  const here = useMemo(() => {
    const n = new Map<string, number>();
    for (const e of elements) if (e.category_id) n.set(e.category_id, (n.get(e.category_id) ?? 0) + 1);
    return n;
  }, [elements]);
  const [newName, setNewName] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  usePageAdds(open ? [{ key: 'element-category', label: 'New category', menuLabel: 'Element category', icon: 'category', go: () => goToAddForm('project.elements.categories', 'new-element-category') }] : []);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try { await fn(); } catch (e) { setError(errorText(e)); await reload(); return false; }
    await reload();
    return true;
  };
  const rows = useMemo(() => categories.map((t) => ({ id: t.id, name: t.name, color: colorName(t.color), hex: t.color, elements: here.get(t.id) ?? 0 })), [categories, here]);
  const options = useMemo(() => ({
    rowId: (r: { id: string }) => r.id,
    toolbar: false, groupPanel: false, statusBar: false,
    selection: 'single', rowClickSelection: true,
    emptyMessage: 'No categories',
    columns: [
      { field: 'name', header: 'Category', width: 220, editable: true },
      ...(!colors ? [] : [{
        // Its highlight color on the Script page: one not used by another category.
        field: 'color', header: 'Color', width: 140, editable: true, editor: 'select',
        editorOptions: (r: { id: string }) => { const taken = colorsTaken(categories, r.id); return HIGHLIGHT_COLORS.filter((c) => !taken.has(c.value)).map((c) => c.label); },
        tooltip: () => 'Its highlight color on the Script page',
        render: ({ value, data }: { value: string; data: { hex: string } }) => gridDropdown(`<span class="color-chip" style="background:${gridEsc(data.hex)}"></span>${gridEsc(value)}`),
      }]),
      { field: 'elements', header: 'Elements in it', type: 'number', width: 130, filter: false, tooltip: () => 'How many of this project\'s elements are in this category' },
    ],
  }), [colors, categories]);

  async function add(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name || !confirmDiscard()) return;
    let id = '';
    if (await run(async () => { id = (await api.createElementCategory(companyId, name)).id; })) {
      setNewName('');
      setSelectedId(id);
      setReveal({ id, n: Date.now() });
      scrollToForm(id);
    }
  }

  const selected = categories.find((t) => t.id === selectedId) ?? null;
  async function remove(t: ElementCategory) {
    const msg = t.elements ? `Delete the ${t.name} category? Its ${t.elements === 1 ? 'element stays' : `${t.elements} elements stay`}, with no category.` : `Delete the ${t.name} category?`;
    if (window.confirm(msg) && await run(() => api.deleteElementCategory(t.id))) setSelectedId(null);
  }

  return (
    <Section id="project.elements.categories" title="Element categories" summary={categories.length} startClosed={!open} bodyClassName="flex flex-col gap-2">
      <p className="hint">{colors
        ? 'The kinds of elements, shared by every project in the company, each with its own highlight color on the Script page. Double-tap (or double-click) a category to rename it, tap its color to change it, or select it to change or delete it below.'
        : 'The kinds of elements, shared by every project in the company. Double-tap (or double-click) a category to rename it, or select it to change or delete it below.'}</p>
      <form id="new-element-category" className="form-row" onSubmit={add}>
        <input className="field" placeholder="New category, e.g. Drones" aria-label="New element category" value={newName} maxLength={60} required onChange={(e) => setNewName(e.target.value)} />
        <button type="submit" className="btn btn-secondary">Add category</button>
      </form>
      {error && <p className="error">{error}</p>}
      <InmanGrid stateId="project.elements.categories" options={options} rows={rows} reveal={reveal} height={gridHeight(80, rows.length, 320)}
        on={{
          selectionChanged: (r: { id: string }[]) => { const id = r[0]?.id ?? null; if (id !== selectedId && confirmDiscard()) setSelectedId(id); },
          cellValueChanged: (e: { data: { id: string }; column: string; newValue: unknown }) => {
            const v = String(e.newValue ?? '').trim();
            if (e.column === 'color') {
              const hex = HIGHLIGHT_COLORS.find((c) => c.label === v)?.value;
              if (hex) run(() => api.setElementCategoryColor(e.data.id, hex)); else reload();
              return;
            }
            if (v) run(() => api.renameElementCategory(e.data.id, v)); else reload();
          },
        }} />
      {selected && (
        <div className="card gap-2" data-pin-scope data-form-for={selected.id} data-form-label={selected.name}>
          <FormTitle onClose={() => { if (confirmDiscard()) setSelectedId(null); }}>{selected.name}</FormTitle>
          <span className="hint">{selected.name}: {here.get(selected.id) ?? 0} in this project, {selected.elements} across the company's projects.</span>
          <CategoryForm key={selected.id} category={selected} taken={colors ? colorsTaken(categories, selected.id) : null} onSave={async (patch) => {
            await run(async () => {
              if (patch.name) await api.renameElementCategory(selected.id, patch.name);
              if (patch.color) await api.setElementCategoryColor(selected.id, patch.color);
            });
          }} />
          <button className="btn btn-danger sm:self-start" onClick={() => remove(selected)}>Delete category</button>
        </div>
      )}
    </Section>
  );
}

/** A category's name and highlight color, held until Save. */
function CategoryForm({ category, taken, onSave }: {
  category: ElementCategory;
  /** Colors other categories use, by color (null while script import is off: no colors shown). */
  taken: Map<string, string> | null;
  onSave: (patch: { name?: string; color?: string }) => Promise<void>;
}) {
  const [name, setName] = useState(category.name);
  const [color, setColor] = useState(category.color);
  const nameChanged = name.trim() !== category.name;
  const colorChanged = color !== category.color;
  const changed = (nameChanged && !!name.trim()) || colorChanged;
  useUnsaved(nameChanged || colorChanged);
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!changed) return;
    onSave({ name: nameChanged ? name.trim() : undefined, color: colorChanged ? color : undefined });
  }
  return (
    <form className="flex flex-col gap-3" onSubmit={submit} data-form-label={category.name}>
      <label className="label">Category name
        <input className="field" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} />
      </label>
      {taken && <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
        <legend className="label mb-1">Highlight color on the Script page</legend>
        <div className="flex flex-wrap gap-1">
          {HIGHLIGHT_COLORS.map((c) => (
            <label key={c.value} className={`color-swatch ${color === c.value ? 'color-swatch-on' : ''}`} title={taken.has(c.value) ? `${c.label}: used by ${taken.get(c.value)}` : c.label}>
              <input type="radio" name={`color-${category.id}`} className="sr-only" value={c.value} checked={color === c.value} disabled={taken.has(c.value)} onChange={() => setColor(c.value)} />
              <span className="color-chip" style={{ background: c.value }} aria-hidden="true" />
              <span className="text-sm">{c.label}{taken.has(c.value) && <span className="text-muted"> · {taken.get(c.value)}</span>}</span>
            </label>
          ))}
        </div>
        <p className="hint m-0">Each color belongs to one category; faded ones are taken and show which category has them. Gray means no color of its own and can be shared.</p>
      </fieldset>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn" data-pin="2" disabled={!changed}>Save category</button>
        {(nameChanged || colorChanged) && <button type="button" className="btn btn-secondary" onClick={() => { setName(category.name); setColor(category.color); }}>Undo changes</button>}
        {(nameChanged || colorChanged) && <span className="hint">Unsaved changes</span>}
      </div>
    </form>
  );
}
