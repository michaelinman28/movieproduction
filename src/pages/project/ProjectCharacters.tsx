import { PageError } from '../../components/PageError';
import { FullScreenTable, editNewRow, useTableFullScreen } from '../../components/FullScreenTable';
import { FormClose } from '../../components/FormTitle';
import { Icon } from '../../components/Icon';
import { EmptyStart } from '../../components/EmptyStart';
import { Segmented } from '../../components/Segmented';
import { CardSearch } from '../../components/CardSearch';
import { useCardSearch } from '../../lib/cardSearch';

/** A cast number's colour on a character card (repeats every eight). */
const CAST_COLORS = ['#1b6d3c', '#7a4f9a', '#b04a2f', '#2f6aa6', '#8a6d00', '#00796b', '#a33a6b', '#5d6b2f'];
const castColor = (n: number | null) => (n == null ? '#717970' : CAST_COLORS[(n - 1) % CAST_COLORS.length]);
import { useCallback, useEffect, useMemo, useState, type FormEvent, useRef } from 'react';
import { ItemJournal } from '../../components/ItemJournal';
import { TableHint } from '../../components/TableHint';
import { InmanGrid, gridDropdown, gridEsc, gridLinkList, gridHeight } from '../../components/InmanGrid';
import { OpenLink } from '../../components/OpenLink';
import { CharacterNotes } from '../../components/Notes';
import { Section } from '../../components/Section';
import { ItemHistory } from '../../components/ItemHistory';
import { TagPicker } from '../../components/TagPicker';
import { api, type Character, type CharacterInput, type Element, type Scene } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import {
  CASTING_STATUSES, CHARACTER_KINDS, NONE, displayName, errorText, labelOf, valueOf,
  type CastingStatus, type CharacterKind,
} from '../../lib/format';
import { itemPath } from '../../lib/links';
import { scrollToForm, useOpenFromLink } from '../../lib/reveal';
import { confirmDiscard, useFollowSaved, useUnsaved } from '../../lib/unsaved';
import { useProject } from './ProjectLayout';
import { NoteBox } from '../../components/NoteBox';
import { ItemMentions } from '../../components/ItemMentions';
import { ScriptAppearances } from '../../components/script/ScriptAppearances';

type Run = (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;
type Person = { id: string; name: string };

const sceneName = (s: Pick<Scene, 'number' | 'set_name'>) => `Scene ${s.number}${s.set_name ? `: ${s.set_name}` : ''}`;
const withNone = (labels: string[]) => [NONE, ...labels];

/** A cast number as typed: blank is none; otherwise a whole number from 1 to 9999. */
function parseCastNumber(text: string): number | null {
  const t = text.trim().replace(/^#/, '');
  if (!t) return null;
  if (!/^\d+$/.test(t) || Number(t) < 1 || Number(t) > 9999) throw new Error('A cast number is a whole number, like 1 or 12.');
  return Number(t);
}

/** Scene numbers as typed in the table ("1, 4, 12A") to scene ids. */
function sceneIdsFor(text: string, scenes: Scene[]) {
  const ids: string[] = [];
  const unknown: string[] = [];
  for (const raw of text.split(',').map((x) => x.trim().replace(/^scene\s+/i, '')).filter(Boolean)) {
    const s = scenes.find((x) => x.number.toLowerCase() === raw.toLowerCase());
    if (s) { if (!ids.includes(s.id)) ids.push(s.id); } else unknown.push(raw);
  }
  if (unknown.length) throw new Error(`There's no scene ${unknown.join(', ')} in this project. Add it on the Scenes page first.`);
  return ids;
}

interface CharRow {
  id: string; cast: string; name: string; kind: string; casting: string; actor: string; stand_in: string; double: string;
  age_range: string; gender: string; scenes: string; description: string; traits: string;
  elements: string; continuity: string;
  actorId: string | null; standInId: string | null; doubleId: string | null;
}

const LEFT = 'Left the project';

/** A casting status as a coloured pill. */
const castingPill = (label: string) =>
  `<span class="task-pill task-pill-cast-${valueOf(CASTING_STATUSES, label) ?? 'open'}">${gridEsc(label)}</span>`;

/**
 * A project's characters: who they are, who plays them, how they look and which
 * scenes they're in. Anyone on the project adds and edits them; whoever added a
 * character, or an admin, deletes it. A character's scenes are the same links the
 * Scenes page shows, so they can be changed from either page.
 */
export function ProjectCharacters() {
  const { projectId, project, isAdmin, team } = useProject();
  const { session } = useAuth();
  const me = session?.user.id;
  const [chars, setChars] = useState<Character[]>([]);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [elements, setElements] = useState<Element[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Cards (the Material design's default) or the table; every visit opens on the feed or cards (Michael, 2026-12-06).
  const [view, setViewState] = useState<'cards' | 'table'>('cards');
  const setView = (v: 'cards' | 'table') => { setViewState(v); };
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [c, s, el] = await Promise.all([api.characters(projectId), api.scenes(projectId), api.elements(projectId)]);
      setChars(c);
      setScenes(s);
      setElements(el);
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

  const people: Person[] = useMemo(() => team.map((m) => ({ id: m.user_id, name: displayName(m.profile) }))
    .sort((a, b) => a.name.localeCompare(b.name)), [team]);
  const nameOf = useMemo(() => new Map(people.map((p) => [p.id, p.name])), [people]);
  const sceneById = useMemo(() => new Map(scenes.map((s) => [s.id, s])), [scenes]);
  const who = useCallback((id: string | null) => (id ? nameOf.get(id) ?? LEFT : ''), [nameOf]);

  const rows = useMemo<CharRow[]>(() => chars.map((c) => ({
    id: c.id, cast: c.cast_number == null ? '' : String(c.cast_number), name: c.name,
    kind: c.kind ? labelOf(CHARACTER_KINDS, c.kind) : '', casting: labelOf(CASTING_STATUSES, c.casting_status),
    actor: who(c.actor_id), stand_in: who(c.stand_in_id), double: who(c.double_id),
    age_range: c.age_range ?? '', gender: c.gender ?? '',
    scenes: c.scenes.map((l) => sceneById.get(l.scene_id)?.number).filter(Boolean).join(', '),
    description: c.description ?? '', traits: c.traits ?? '',
    elements: elements.filter((e) => e.character_id === c.id).map((e) => e.name).join(', '), continuity: c.continuity ?? '',
    actorId: c.actor_id, standInId: c.stand_in_id, doubleId: c.double_id,
  })), [chars, who, sceneById, elements]);

  // The Cards view's search, shared with the table's: everything in the row, as the table searches it.
  const rowById = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const search = useCardSearch('project.characters', chars, (c) => rowById.get(c.id));

  // Full screen and Refresh, the standard for every major table.
  const fs = useTableFullScreen('mp-characters-full', { what: 'characters', section: 'project.characters', refresh: load, enter: () => { if (!confirmDiscard()) return false; setSelectedId(null); }, add: { label: 'Add character', onAdd: () => void addInTable() }, keep: { selected: selectedId, select: (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); } } });
  // The table, for starting to type in a row added in full screen.
  const fsGrid = useRef<unknown>(null);
  const options = useMemo(() => {
    const names = withNone(people.map((p) => p.name));
    const personCol = (field: 'actor' | 'stand_in' | 'double', header: string, idKey: 'actorId' | 'standInId' | 'doubleId') => ({
      field, header, width: 170, editable: true, editor: 'select', editorOptions: names,
      render: ({ value, data }: { value: string; data: CharRow }) => {
        const id = data[idKey];
        return gridDropdown(gridEsc(value || NONE), id && nameOf.has(id) ? { to: itemPath.teamMember(projectId, id), title: `Open ${value} on the Team page` } : null);
      },
    });
    return {
      rowId: (r: CharRow) => r.id,
      toolbar: {}, groupPanel: false, statusBar: false,
      // Refresh and Full screen sit at the right of the toolbar (the full screen standard).
      toolbarButtons: fs.toolbarButtons,
      selection: fs.full ? null : 'single', rowClickSelection: true,
      emptyMessage: 'No characters yet',
      columns: [
        { field: 'cast', header: '#', width: 70, editable: true, comparator: (a: string, b: string) => (Number(a) || 1e9) - (Number(b) || 1e9) },
        { field: 'name', header: 'Character', width: 160, editable: true, pinned: 'left' },
        { field: 'kind', header: 'Type', width: 140, editable: true, editor: 'select', editorOptions: withNone(CHARACTER_KINDS.map((x) => x.label)), render: ({ value }: { value: string }) => gridDropdown(gridEsc(value || NONE)) },
        {
          field: 'casting', header: 'Casting', width: 140, editable: true, editor: 'select',
          editorOptions: CASTING_STATUSES.map((x) => x.label), render: ({ value }: { value: string }) => gridDropdown(castingPill(value)),
        },
        personCol('actor', 'Actor', 'actorId'),
        { field: 'scenes', header: 'Scenes', width: 150, editable: true, filterSplit: ',', tooltip: () => 'Scene numbers, separated by commas' },
        { field: 'age_range', header: 'Age', width: 90, editable: true },
        { field: 'gender', header: 'Gender', width: 110, editable: true },
        { field: 'description', header: 'Description', width: 240, editable: true, editor: 'textarea' },
        { field: 'traits', header: 'Traits and arc', width: 220, editable: true, editor: 'textarea' },
        personCol('stand_in', 'Stand-in', 'standInId'),
        personCol('double', 'Stunt double', 'doubleId'),
        {
          // Each element's own Character; it's picked on the Elements page.
          field: 'elements', header: 'Elements', width: 220, filterSplit: ',',
          tooltip: () => 'Their wardrobe, props and other elements. Pick an element\'s character on the Elements page.',
          render: ({ data }: { data: CharRow }) => gridLinkList(elements.filter((e) => e.character_id === data.id).map((e) => ({
            text: e.name, to: itemPath.element(projectId, e.id), title: `Open ${e.name} on the Elements page`,
          }))),
        },
        { field: 'continuity', header: 'Continuity', width: 220, editable: true, editor: 'textarea' },
      ],
    };
  }, [people, nameOf, projectId, elements, fs.full]);

  async function saveCell(e: { data: CharRow; column: string; newValue: unknown }) {
    const v = String(e.newValue ?? '').trim();
    const personId = (name: string) => (name && name !== NONE ? people.find((p) => p.name === name)?.id ?? null : null);
    const patch: CharacterInput = {};
    switch (e.column) {
      case 'name': if (!v) { await load(); return; } patch.name = v; break;
      case 'kind': patch.kind = (valueOf(CHARACTER_KINDS, v) ?? null) as CharacterKind | null; break;
      case 'casting': { const s = valueOf(CASTING_STATUSES, v); if (!s) { await load(); return; } patch.casting_status = s; break; }
      case 'actor': patch.actor_id = personId(v); break;
      case 'stand_in': patch.stand_in_id = personId(v); break;
      case 'double': patch.double_id = personId(v); break;
      case 'age_range': case 'gender': case 'description': case 'traits': case 'continuity':
        patch[e.column] = v || null; break;
      case 'cast': case 'scenes': break;
      default: await load(); return;
    }
    await run(async () => {
      if (e.column === 'scenes') return api.setCharacterScenes(e.data.id, sceneIdsFor(v, scenes));
      if (e.column === 'cast') patch.cast_number = parseCastNumber(v);
      return api.updateCharacter(e.data.id, patch);
    });
  }

  // Full screen has no forms: add a row and start typing its name.
  async function addInTable() {
    let id = '';
    if (await run(async () => { id = (await api.createCharacter(projectId, { name: 'New character' })).id; }, 'Added a new character. Type their name, then fill in the rest of the row.')) {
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
  useOpenFromLink((id) => chars.some((c) => c.id === id), open);

  const selected = chars.find((c) => c.id === selectedId) ?? null;
  const cast = chars.filter((c) => c.casting_status === 'cast').length;
  const summary = chars.length ? `${chars.length} ${chars.length === 1 ? 'character' : 'characters'} · ${cast} cast · cast numbers match the call sheet` : undefined;

  if (!loaded) return <p className="text-muted">Loading…</p>;

  return (
    <Section id="project.characters" title="Characters" summary={summary}
      actions={<>
        {rows.length > 0 && !fs.full && (
          <Segmented label="Show characters as" value={view} onChange={setView}
            options={[{ value: 'cards', label: 'Cards', icon: 'grid_view' }, { value: 'table', label: 'Table', icon: 'table_rows' }]} />
        )}
        <button type="button" className="btn gap-2 !w-auto" data-pin data-fab="New character" onClick={startAdd}><Icon name="add" size={18} />New character</button>
      </>}>
      <PageError error={error} />
      {notice && <p className="notice">{notice}</p>}
      {!rows.length && !fs.full && (
        <EmptyStart title="No characters yet" help="project/characters" helpLabel="How characters work">
          <p>Each part in the script, who plays them, and the scenes they're in. Cast members' calls on a shoot day come from here.</p>
          <p>Tap <strong>New character</strong> (the floating button at the bottom right) to fill in the first one. Characters typed into a scene on the Scenes page, or found when you import the script, show up here too.</p>
        </EmptyStart>
      )}
      {rows.length > 0 && view === 'table' && (
        <TableHint more="Tap a type, casting status or person to pick from its list. Double-tap (or double-click) any other cell to type a change; type scenes as their numbers, like 1, 4, 12A.">
          Select a character to edit everything about them, including how they look in each scene.
        </TableHint>
      )}
      <div className="flex flex-col gap-4">
        {view === 'cards' && !fs.full && rows.length > 0 && (
          <CardSearch text={search.text} onChange={search.setText} shown={search.shown.length} total={chars.length} what="characters" />
        )}
        {view === 'cards' && !fs.full && search.shown.length > 0 && (
          <div className="char-cards">
            {search.shown.map((c) => {
              const r = rows.find((x) => x.id === c.id)!;
              const els = elements.filter((e) => e.character_id === c.id).length;
              return (
                <button key={c.id} type="button" className={`card char-card ${selectedId === c.id ? 'on' : ''}`} aria-pressed={selectedId === c.id}
                  onClick={() => { if (selectedId !== c.id && confirmDiscard()) open(c.id); }}>
                  <span className="top">
                    <span className="badge" style={{ background: castColor(c.cast_number) }}>{c.cast_number ?? '–'}</span>
                    <span className="min-w-0"><b>{c.name}</b>
                      <small>{[c.age_range && `Age ${c.age_range}`, r.actor ? `played by ${r.actor}` : labelOf(CASTING_STATUSES, c.casting_status)].filter(Boolean).join(' · ')}</small></span>
                  </span>
                  {c.description && <span className="desc">{c.description}</span>}
                  <span className="stats"><span><b>{c.scenes.length}</b>{c.scenes.length === 1 ? 'scene' : 'scenes'}</span><span><b>{els}</b>{els === 1 ? 'element' : 'elements'}</span>
                    {c.kind && <span className="chip-status">{labelOf(CHARACTER_KINDS, c.kind)}</span>}</span>
                </button>
              );
            })}
          </div>
        )}
        {(view === 'table' || fs.full) && (
        <FullScreenTable fs={fs} title="Characters" summary={summary} messages={<>{error && <p className="error">{error}</p>}{notice && <p className="notice">{notice}</p>}</>}>
          {(t) => (
          <InmanGrid stateId="project.characters" searchKey="project.characters" options={options} rows={rows} columnsTarget={t.columnsTarget} onReady={(g) => { fsGrid.current = g; }} height={t.height ?? gridHeight(136, rows.length, 420 + 56)} reveal={reveal}
            on={{
              cellValueChanged: saveCell,
              selectionChanged: (r: CharRow[]) => { const id = r[0]?.id ?? null; if (id !== selectedId && confirmDiscard()) setSelectedId(id); },
            }} />
          )}
        </FullScreenTable>
        )}
        {adding && !selected && !fs.full && (
          <CharacterPanel key="new" character={null} nextCast={String((Math.max(0, ...chars.map((c) => c.cast_number ?? 0))) + 1)} scenes={scenes} elements={[]} people={people} run={run}
            isAdmin={isAdmin} canDelete={false} companyId={project.company_id} onDeleted={() => undefined} onCreated={created} onClose={() => setAdding(false)} />
        )}
        {selected && !fs.full && (
          <CharacterPanel key={selected.id} character={selected} scenes={scenes} elements={elements.filter((e) => e.character_id === selected.id)} people={people} run={run}
            isAdmin={isAdmin} canDelete={isAdmin || selected.created_by === me} companyId={project.company_id}
            onDeleted={() => setSelectedId(null)} onClose={() => { if (confirmDiscard()) setSelectedId(null); }} />
        )}
      </div>
    </Section>
  );
}

/** A character's form (item-form layout), or a blank one for a new character when `character` is null. */
function CharacterPanel({ character: c, nextCast = '', scenes, elements, people, run, isAdmin, canDelete, companyId, onDeleted, onCreated, onClose }: {
  character: Character | null; nextCast?: string; scenes: Scene[]; elements: Element[]; people: Person[]; run: Run; isAdmin: boolean; canDelete: boolean; companyId: string; onDeleted: () => void;
  onCreated?: (id: string) => void; onClose: () => void;
}) {
  const { projectId } = useProject();
  const isNew = !c;
  const formId = `char-form-${c?.id ?? 'new'}`;
  // Every field, the scene picks and the look notes are held until Save (or Create).
  const initial = useMemo(() => ({
    name: c?.name ?? '', cast: c ? (c.cast_number == null ? '' : String(c.cast_number)) : nextCast, kind: c?.kind ?? '', age_range: c?.age_range ?? '', gender: c?.gender ?? '',
    description: c?.description ?? '', traits: c?.traits ?? '', casting_status: (c?.casting_status ?? 'open') as string,
    actor_id: c?.actor_id ?? '', stand_in_id: c?.stand_in_id ?? '', double_id: c?.double_id ?? '',
    continuity: c?.continuity ?? '',
  }), [c, nextCast]);
  const initialScenes = useMemo(() => c?.scenes.map((l) => l.scene_id) ?? [], [c]);
  const initialLooks = useMemo(() => Object.fromEntries((c?.scenes ?? []).map((l) => [l.scene_id, l.look_note ?? ''])), [c]);
  type Draft = typeof initial;
  const [draft, setDraft] = useState(initial);
  const [sceneIds, setSceneIds] = useState(initialScenes);
  const [looks, setLooks] = useState<Record<string, string>>(initialLooks);
  const keys = Object.keys(initial) as (keyof Draft)[];
  const scenesChanged = sceneIds.length !== initialScenes.length || sceneIds.some((id) => !initialScenes.includes(id));
  const looksChanged = sceneIds.some((id) => (looks[id] ?? '').trim() !== (initialLooks[id] ?? ''));
  const changed = keys.some((k) => draft[k].trim() !== initial[k]) || scenesChanged || looksChanged;
  useUnsaved(changed);
  // Show changes made in the table unless something here is unsaved.
  const follow = useFollowSaved([initial, initialScenes, initialLooks], [draft, sceneIds, looks], () => undo());
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });

  function undo() {
    setDraft(initial);
    setSceneIds(initialScenes);
    setLooks(initialLooks);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const d = Object.fromEntries(keys.map((k) => [k, draft[k].trim()])) as Draft;
    if (!d.name) { window.alert('A character needs a name.'); return; }
    if (!c) {
      let id = '';
      const ok = await run(async () => {
        id = (await api.createCharacter(projectId, {
          name: d.name, cast_number: parseCastNumber(d.cast), kind: (d.kind || null) as CharacterKind | null, age_range: d.age_range || null,
          gender: d.gender || null, description: d.description || null, traits: d.traits || null, continuity: d.continuity || null,
          casting_status: d.casting_status as CastingStatus, actor_id: d.actor_id || null, stand_in_id: d.stand_in_id || null, double_id: d.double_id || null,
        })).id;
        if (sceneIds.length) await api.setCharacterScenes(id, sceneIds);
        for (const sid of sceneIds) { const note = (looks[sid] ?? '').trim(); if (note) await api.setLookNote(sid, id, note); }
      }, `Added ${d.name}.`);
      if (ok) { undo(); onCreated?.(id); }
      return;
    }
    follow.saving(true);
    const ok = await run(async () => {
      const patch: CharacterInput = {};
      if (d.name !== initial.name) patch.name = d.name;
      if (d.cast !== initial.cast) patch.cast_number = parseCastNumber(d.cast);
      if (d.kind !== initial.kind) patch.kind = (d.kind || null) as CharacterKind | null;
      if (d.casting_status !== initial.casting_status) patch.casting_status = d.casting_status as CastingStatus;
      for (const k of ['actor_id', 'stand_in_id', 'double_id'] as const) if (d[k] !== initial[k]) patch[k] = d[k] || null;
      for (const k of ['age_range', 'gender', 'description', 'traits', 'continuity'] as const) {
        if (d[k] !== initial[k]) patch[k] = d[k] || null;
      }
      if (Object.keys(patch).length) await api.updateCharacter(c.id, patch);
      if (scenesChanged) await api.setCharacterScenes(c.id, sceneIds);
      for (const id of sceneIds) {
        const note = (looks[id] ?? '').trim();
        if (note !== (initialLooks[id] ?? '')) await api.setLookNote(id, c.id, note || null);
      }
    }, `Saved ${d.name}.`);
    if (!ok) follow.saving(false);
  }

  async function remove() {
    if (!c) return;
    const n = c.scenes.length;
    const msg = n ? `Delete ${c.name}? They'll be taken out of ${n === 1 ? 'the scene' : `${n} scenes`} they're in.` : `Delete ${c.name}?`;
    if (window.confirm(msg) && await run(() => api.deleteCharacter(c.id), `Deleted ${c.name}.`)) onDeleted();
  }

  const picks = useMemo(() => scenes.map((s) => ({ id: s.id, name: sceneName(s) })), [scenes]);
  const sceneOf = (id: string) => scenes.find((s) => s.id === id);
  const personPick = (k: 'actor_id' | 'stand_in_id' | 'double_id', label: string) => {
    const p = people.find((x) => x.id === draft[k]);
    return (
      <label className="label">{label}
        <select className="field" value={draft[k]} onChange={set(k)}>
          <option value="">{NONE}</option>
          {people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          {draft[k] && !p && <option value={draft[k]}>{LEFT}</option>}
        </select>
        {p && <OpenLink to={itemPath.teamMember(projectId, p.id)}>Open {p.name} on the Team page</OpenLink>}
      </label>
    );
  };
  const text = (k: keyof Draft, label: string, max: number, placeholder?: string, rows = 2) => (
    <label className="label md:col-span-2">{label}
      <textarea className="field" rows={rows} value={draft[k]} maxLength={max} placeholder={placeholder} onChange={set(k)} />
    </label>
  );
  const actor = people.find((x) => x.id === draft.actor_id);
  const castNo = draft.cast.trim() ? Number(draft.cast) : null;
  const label = isNew ? 'New character' : c.name;
  return (
    <aside data-pin-scope data-form-for={c?.id ?? 'new'} data-form-label={label} className="item-form">
      <div className="item-form-head">
        <span className="scene-badge !text-white" style={{ background: castColor(Number.isFinite(castNo) ? castNo : null), borderRadius: 999 }} aria-hidden="true">{draft.cast || '–'}</span>
        <div className="min-w-0 flex-1">
          <h3 className="m-0 break-words text-xl font-semibold">{isNew ? 'New character' : `${c.cast_number != null ? `${c.cast_number}. ` : ''}${c.name}`}</h3>
          <p className="m-0 text-sm text-muted">{[draft.age_range && `Age ${draft.age_range}`, actor ? `Played by ${actor.name}` : labelOf(CASTING_STATUSES, draft.casting_status as CastingStatus)].filter(Boolean).join(' · ')}</p>
          {draft.kind && <span className="chip-status mt-1">{labelOf(CHARACTER_KINDS, draft.kind as CharacterKind)}</span>}
        </div>
        <FormClose onClose={onClose} />
      </div>
      {/* One form across the sections, so Save keeps everything together. */}
      <div className="flex flex-col gap-2 p-4 sm:px-6">
      <form id={formId} className="flex flex-col gap-2" onSubmit={save}>
        <Section id="project.characters.basics" title="Basics" level="h4">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-x-4">
            <label className="label">Name
              <input className="field" value={draft.name} maxLength={100} required onChange={set('name')} />
            </label>
            <label className="label">Cast number
              <input className="field" value={draft.cast} maxLength={5} inputMode="numeric" placeholder="1" onChange={set('cast')} />
            </label>
            <label className="label">Type
              <select className="field" value={draft.kind} onChange={set('kind')}>
                <option value="">{NONE}</option>
                {CHARACTER_KINDS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
              </select>
            </label>
            <label className="label">Age range
              <input className="field" value={draft.age_range} maxLength={40} placeholder="30s" onChange={set('age_range')} />
            </label>
            <label className="label">Gender
              <input className="field" value={draft.gender} maxLength={40} onChange={set('gender')} />
            </label>
            {text('description', 'Description', 2000, 'Who they are, in a line or two')}
            {text('traits', 'Traits and arc', 4000, 'What they want, how they change')}
          </div>
        </Section>
        <Section id="project.characters.casting" title="Casting" level="h4"
          summary={`${labelOf(CASTING_STATUSES, draft.casting_status as CastingStatus)}${draft.actor_id ? `, ${people.find((p) => p.id === draft.actor_id)?.name ?? LEFT}` : ''}`}>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-x-4">
            <label className="label">Casting status
              <select className="field" value={draft.casting_status} onChange={set('casting_status')}>
                {CASTING_STATUSES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
              </select>
            </label>
            {personPick('actor_id', 'Actor')}
            {personPick('stand_in_id', 'Stand-in')}
            {personPick('double_id', 'Stunt double')}
            <p className="hint md:col-span-2">Pick from the project's team; add people on the Team page first. Picking an actor marks the character cast.</p>
          </div>
        </Section>
        <Section id="project.characters.scenes" title="Scenes" level="h4" summary={sceneIds.length || undefined}>
          <div className="flex flex-col gap-2">
            <TagPicker tags={picks} selected={sceneIds} onChange={setSceneIds} noun="scene" listLabel="Scenes they're in" maxLength={60} />
            {sceneIds.length > 0 && <p className="hint">How they look in each scene, for wardrobe, hair and makeup and continuity:</p>}
            <ul className="flex flex-col gap-2">
              {sceneIds.map((id) => {
                const s = sceneOf(id);
                return (
                  <li key={id} className="flex flex-col gap-1 rounded-md border border-line p-2">
                    <OpenLink to={itemPath.scene(projectId, id)}>{s ? sceneName(s) : 'Scene'}</OpenLink>
                    <NoteBox singleLine label={`Look in ${s ? sceneName(s) : 'this scene'}`} value={looks[id] ?? ''} maxLength={1000}
                      placeholder="e.g. Jacket torn, mud on face" onChange={(note) => setLooks({ ...looks, [id]: note })} />
                  </li>
                );
              })}
            </ul>
          </div>
        </Section>
        <Section id="project.characters.look" title="Look and continuity" level="h4" summary={elements.length ? `${elements.length} ${elements.length === 1 ? 'element' : 'elements'}` : undefined}>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-x-4">
            <div className="label md:col-span-2">Elements
              {elements.length ? (
                <ul className="flex flex-col gap-1">
                  {elements.map((e) => <li key={e.id}><OpenLink to={itemPath.element(projectId, e.id)}>{e.name}</OpenLink></li>)}
                </ul>
              ) : <span className="text-muted">None yet</span>}
              <span className="hint">Their wardrobe, hair and makeup, props and anything else they need are elements. Add them on the Elements page and pick {draft.name || "them"} as the character.</span>
            </div>
            {text('continuity', 'Continuity', 4000, 'Things that must match from shot to shot')}
          </div>
        </Section>
      </form>
      {c && <>
        <CharacterNotes characterId={c.id} canManage={isAdmin} />
        <ScriptAppearances kind="character" id={c.id} />
        <ItemMentions projectId={projectId} kind="character" id={c.id} />
        <ItemJournal projectId={projectId} kind="character" id={c.id} />
        {isAdmin && <ItemHistory companyId={companyId} kind="characters" id={c.id} refresh={c.updated_at} />}
        {canDelete && <button type="button" className="btn btn-danger sm:w-auto sm:self-start" onClick={remove}>Delete character</button>}
      </>}
      </div>
      <div className="item-form-foot">
        {isNew ? <>
          <button type="button" className="btn btn-secondary !w-auto" onClick={onClose}>Cancel</button>
          <button type="submit" form={formId} className="btn ml-auto !w-auto" data-pin="2"><Icon name="check" size={20} />Create character</button>
        </> : <>
          <button type="button" className="btn-link inline-flex min-h-11 items-center gap-1.5 px-3" disabled={!changed} onClick={undo}><Icon name="undo" size={20} />Undo changes</button>
          {changed && <span className="hint">Unsaved changes</span>}
          <button type="submit" form={formId} className="btn ml-auto !w-auto" disabled={!changed} data-pin="2"><Icon name="check" size={20} />Save</button>
        </>}
      </div>
    </aside>
  );
}
