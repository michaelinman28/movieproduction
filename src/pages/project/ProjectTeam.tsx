import { PageError } from '../../components/PageError';
import { EmptyStart } from '../../components/EmptyStart';
import { Avatar } from '../../components/Avatar';
import { usePageAdds } from '../../lib/pageAdds';
import { goToAddForm } from '../../components/shell/PageFab';
import { PickManyMenu } from '../../components/PickManyMenu';
import { FormClose } from '../../components/FormTitle';
import { Icon } from '../../components/Icon';
import { FullScreenTable, useTableFullScreen } from '../../components/FullScreenTable';
import { Segmented } from '../../components/Segmented';
import { RolesPage } from '../RolesPage';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ItemJournal } from '../../components/ItemJournal';
import { Link } from 'react-router-dom';
import { InmanGrid, type PickMany, gridDropdown, gridEsc, gridLinkList, gridHeight, gridPersonHtml } from '../../components/InmanGrid';
import { characterChoices, characterIdsPlayedBy, characterLabel, setCharactersPlayed } from '../../lib/casting';
import { OpenLink } from '../../components/OpenLink';
import { TeamNotes } from '../../components/TeamNotes';
import { useAuth } from '../../lib/auth';
import { Section } from '../../components/Section';
import { PersonContacts } from '../../components/PersonContacts';
import { api, type Character, type ProjectMember, type TeamNoteType } from '../../lib/api';
import { displayName, errorText, roleIdsFor, roleNames } from '../../lib/format';
import type { Role } from '../../lib/database.types';
import type { Run } from '../CompanyPage';
import { confirmDiscard, useUnsaved } from '../../lib/unsaved';
import { scrollToForm, useOpenFromLink } from '../../lib/reveal';
import { itemPath } from '../../lib/links';
import { emailProblem, phoneOrThrow } from '../../lib/contact';
import { InviteAllButton, InviteButtons } from '../../components/InviteButtons';
import { useProject } from './ProjectLayout';
import { ItemMentions } from '../../components/ItemMentions';
import { ItemHistory } from '../../components/ItemHistory';
import { SearchSelect } from '../../components/SearchSelect';
import { CardSearch } from '../../components/CardSearch';
import { useCardSearch } from '../../lib/cardSearch';

interface TeamRow { id: string; name: string; nickname: string; roles: string; dept: string; email: string; phone: string; joined: string; signin: string; dietary: string; allergy: string; plays: string }

/** Where someone stands with signing in: Joined, Invited (sent from the app) or No login. */
const signIn = (m: ProjectMember) => (m.profile.has_account !== false ? 'Joined' : m.profile.invited_at ? 'Invited' : 'No login');
const SIGN_IN_CLASS: Record<string, string> = { Joined: 'ok', Invited: 'info', 'No login': 'warn' };
/** Their departments, from their project roles (standard roles have one). */
const departmentsOf = (roleIds: string[], roles: Role[]) =>
  [...new Set(roleIds.map((id) => roles.find((r) => r.id === id)).filter((r): r is Role => !!r).map((r) => (r.company_id ? '' : r.department ?? '')).filter(Boolean))].join(', ');

/** Dietary needs picked from a short list on the form; anything else goes under Other. */
const DIETS = ['Vegetarian', 'Vegan', 'Gluten free', 'Dairy free', 'Nut allergy', 'Halal', 'Kosher'];
function splitDiet(text: string) {
  const parts = text.split(',').map((x) => x.trim()).filter(Boolean);
  const picked = DIETS.filter((d) => parts.some((p) => p.toLowerCase() === d.toLowerCase()));
  const other = parts.filter((p) => !DIETS.some((d) => d.toLowerCase() === p.toLowerCase())).join(', ');
  return { picked, other };
}
const joinDiet = (picked: string[], other: string) => [...DIETS.filter((d) => picked.includes(d)), other.trim()].filter(Boolean).join(', ');

/** The project's team: who's assigned, and their project roles. */
export function ProjectTeam({ setup = false }: { setup?: boolean } = {}) {
  const { project, projectId, isAdmin, team, companyMembers, roles, reload } = useProject();
  const { session } = useAuth();
  const me = session?.user.id;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [types, setTypes] = useState<TeamNoteType[]>([]);
  const loadTypes = useCallback(async () => {
    try { setTypes(await api.teamNoteTypes(project.company_id)); } catch (e) { setError(errorText(e)); }
  }, [project.company_id]);
  useEffect(() => { loadTypes(); }, [loadTypes]);
  // The characters each person plays (set on the Characters page).
  const [characters, setCharacters] = useState<Character[]>([]);
  const loadCharacters = useCallback(async () => {
    try { setCharacters(await api.characters(projectId)); } catch (e) { setError(errorText(e)); }
  }, [projectId]);
  useEffect(() => { loadCharacters(); }, [loadCharacters, team]);
  const playsOf = useCallback((userId: string) => characters.filter((c) => c.actor_id === userId), [characters]);
  const nameOf = useCallback((id: string) => {
    const m = team.find((t) => t.user_id === id);
    return m ? displayName(m.profile) : undefined;
  }, [team]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const load = reload;

  const run: Run = async (fn, ok) => {
    setError(null);
    setNotice(null);
    let done = true;
    try { await fn(); } catch (e) { setError(errorText(e)); done = false; }
    if (done && ok) setNotice(ok);
    await Promise.all([load(), loadCharacters()]);
    return done;
  };

  // ---- Team ----------------------------------------------------------------
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const onTeam = new Set(team.map((t) => t.user_id));
  const available = companyMembers
    .filter((m) => !onTeam.has(m.user_id))
    .map((m) => ({ id: m.user_id, name: displayName(m.profile) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  // Add people (the floating button) opens a blank form with every field a person's form has.
  const [adding, setAdding] = useState(false);
  // Cards or the table (the design's default), like the Characters page; every visit opens on the feed or cards (Michael, 2026-12-06).
  const [view, setViewState] = useState<'cards' | 'table'>('cards');
  const setView = (v: 'cards' | 'table') => { setViewState(v); };
  function startAdd() {
    if (!confirmDiscard()) return;
    fs.setFull(false);
    setSelectedId(null);
    setAdding(true);
    window.setTimeout(() => scrollToForm('new'), 50);
  }
  function opened(id: string) {
    setAdding(false);
    setSelectedId(id);
    setReveal({ id, n: Date.now() });
    scrollToForm(id);
  }
  /** Adds someone from the company (full screen's Add to project list). */
  async function assignPerson(id: string) {
    if (!id || !confirmDiscard()) return;
    const name = available.find((a) => a.id === id)?.name ?? 'them';
    const hasCompanyRoles = (companyMembers.find((m) => m.user_id === id)?.role_ids.length ?? 0) > 0;
    if (await run(() => api.assign(projectId, id), hasCompanyRoles
      ? `Added ${name} to the project with their company roles. Change their project roles in the form if needed.`
      : `Added ${name} to the project. Pick their project roles in the form.`)) opened(id);
  }

  // Full screen and Refresh, the standard for every major table.
  const fs = useTableFullScreen('mp-team-full', { what: 'team', section: 'project.team', refresh: async () => { await Promise.all([reload(), loadCharacters()]); }, enter: () => { if (!confirmDiscard()) return false; setSelectedId(null); setAdding(false); },
    // Full screen: "+ Add to project" in the toolbar opens a searchable list of company members not on it yet.
    add: isAdmin && available.length ? { label: 'Add to project', onAdd: () => {
      const b = document.querySelector('.budget-full .fs-add');
      setPickAt(b ? b.getBoundingClientRect() : null);
    } } : undefined, keep: { selected: selectedId, select: (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); } } });
  const [pickAt, setPickAt] = useState<DOMRect | null>(null);
  const teamRows = useMemo<TeamRow[]>(() => team.map((t) => ({
    id: t.user_id, name: displayName(t.profile), nickname: t.profile.nickname ?? '', email: t.profile.email ?? '', phone: t.profile.phone ?? '',
    roles: roleNames(t.role_ids, roles), dept: departmentsOf(t.role_ids, roles), joined: t.joined_at.slice(0, 10), signin: signIn(t),
    dietary: t.dietary ?? '', allergy: t.dietary_allergy ? 'Yes' : 'No',
    plays: playsOf(t.user_id).map(characterLabel).join(', '),
  })).sort((a, b) => a.name.localeCompare(b.name)), [team, roles, playsOf]); // eslint-disable-line react-hooks/exhaustive-deps

  const teamOptions = useMemo(() => ({
    rowId: (r: TeamRow) => r.id,
    toolbar: {}, groupPanel: false, statusBar: false, searchPlaceholder: 'Search people',
    // Refresh and Full screen sit at the right of the toolbar (the full screen standard).
    toolbarButtons: fs.toolbarButtons,
    selection: fs.full ? null : 'single', rowClickSelection: true,
    emptyMessage: 'Nobody is assigned yet',
    // Name, email and phone belong to each person's own profile. Admins set roles;
    // admins and each person set their own dietary needs.
    columns: [
      { field: 'name', header: 'Name', width: 210, render: ({ value, data }: { value: string; data: TeamRow }) => gridPersonHtml(value, data?.id) },
      {
        field: 'roles', header: 'Project roles', width: 200, editable: isAdmin, filter: 'set', filterSplit: ',',
        tooltip: () => 'Role names separated by commas. Select the person to pick roles from the list.',
      },
      { field: 'dept', header: 'Department', width: 130, filter: 'set', filterSplit: ',', tooltip: () => 'From their project roles' },
      {
        // The same link as each character's actor on the Characters page.
        field: 'plays', header: 'Plays', width: 140,
        pickMany: {
          choices: (r: TeamRow) => characterChoices(r.id, characters, nameOf),
          selected: (r: TeamRow) => characterIdsPlayedBy(r.id, characters),
        } satisfies PickMany<TeamRow>,
        tooltip: () => 'The characters they play. Picking here casts them on the Characters page too.',
        render: ({ data }: { data: TeamRow }) => {
          const plays = playsOf(data.id);
          return gridDropdown(plays.length ? gridLinkList(plays.map((c) => ({
            text: characterLabel(c), to: itemPath.character(projectId, c.id), title: `Open ${c.name} on the Characters page`,
          }))) : '');
        },
      },
      { field: 'phone', header: 'Phone', width: 130 },
      { field: 'email', header: 'Email', width: 220 },
      {
        field: 'signin', header: 'Sign-in', width: 120, filter: 'set',
        tooltip: (r: TeamRow) => (r.signin === 'Joined' ? 'Signed up' : r.signin === 'Invited' ? 'Sent an invite; not signed up yet' : 'Added before signing up. They join when they sign up with this email.'),
        render: ({ value }: { value: string }) => `<span class="chip-status ${SIGN_IN_CLASS[value] ?? ''}">${gridEsc(value)}</span>`,
      },
      // More, under Columns.
      { field: 'nickname', header: 'Nickname', width: 130, hidden: true },
      {
        field: 'dietary', header: 'Dietary needs', width: 200, hidden: true, editable: (r: TeamRow) => isAdmin || r.id === me,
        tooltip: () => 'Shown on the call sheet for catering',
        render: ({ value, data }: { value: string; data: TeamRow }) => (data.allergy === 'Yes' && value ? `<span class="task-overdue">${gridEsc(value)}</span>` : gridEsc(value)),
      },
      {
        field: 'allergy', header: 'Allergy', width: 100, hidden: true, editable: (r: TeamRow) => isAdmin || r.id === me, editor: 'select', editorOptions: ['No', 'Yes'],
        render: ({ value }: { value: string }) => gridDropdown(gridEsc(value)),
      },
      { field: 'joined', header: 'Assigned', type: 'date', width: 120, hidden: true },
    ],
  }), [isAdmin, me, playsOf, projectId, characters, nameOf, fs.toolbarButtons, fs.full]); // eslint-disable-line react-hooks/exhaustive-deps

  async function saveTeamCell(e: { data: TeamRow; column: string; newValue: unknown }) {
    if (e.column === 'plays') {
      await run(() => setCharactersPlayed(e.data.id, e.newValue as string[], characters));
      return;
    }
    if (e.column === 'dietary' || e.column === 'allergy') {
      const m = team.find((t) => t.user_id === e.data.id);
      const needs = e.column === 'dietary' ? String(e.newValue ?? '').trim() : m?.dietary ?? '';
      const allergy = e.column === 'allergy' ? e.newValue === 'Yes' : Boolean(m?.dietary_allergy);
      if (e.column === 'allergy' && allergy && !needs) { setError('Type their dietary needs first, then mark it as an allergy.'); await load(); return; }
      await run(() => api.setDietary(projectId, e.data.id, needs || null, allergy));
      return;
    }
    if (e.column !== 'roles') { await load(); return; }
    const { ids, unknown } = roleIdsFor(String(e.newValue ?? ''), roles);
    if (unknown.length) {
      setError(`There's no role called ${unknown.join(', ')}. Select the person to pick roles from the list.`);
      await load();
      return;
    }
    await run(() => api.setTeamRoles(projectId, e.data.id, ids));
  }

  const selected = team.find((t) => t.user_id === selectedId) ?? null;
  // A link from elsewhere (?open=<person>, e.g. from a call sheet or a task) opens their form.
  useOpenFromLink((id) => team.some((t) => t.user_id === id), (id) => {
    fs.setFull(false);
    setAdding(false);
    setSelectedId(id);
    setReveal({ id, n: Date.now() });
    scrollToForm(id);
  });

  // The Cards view's search, shared with the table's: the row and the person's own details.
  const memberById = new Map(team.map((t) => [t.user_id, t]));
  const search = useCardSearch('project.team', teamRows, (r) => memberById.get(r.id));

  const notJoined = team.filter((t) => t.profile.has_account === false).map((t) => ({ id: t.user_id, name: displayName(t.profile), email: t.profile.email ?? '' }));
  const panel = { projectId, companyId: project.company_id, companyName: project.company?.name ?? '', projectName: project.name, roles, types, characters, nameOf, isAdmin, run };

  // Setup (the heading's Setup button): the company's team note types.
  if (setup) {
    return (
      <div className="setup-cards">
        {error && <p className="error">{error}</p>}
        <RolesPage companyId={project.company_id} embedded />
        {isAdmin ? <NoteTypes companyId={project.company_id} types={types} reload={loadTypes} open /> : <p className="hint">Only company admins can change the team note types.</p>}
        <nav className="flex gap-5 text-sm"><Link to={`/projects/${projectId}/team`}>Team ›</Link></nav>
      </div>
    );
  }

  return (
    <>
      <PageError error={error} />
      {notice && <p className="notice">{notice}</p>}

      <Section id="project.team" title="Team" summary={`${team.length} ${team.length === 1 ? 'person' : 'people'} on ${project.name}${notJoined.length ? ` · ${notJoined.length} ${notJoined.length === 1 ? 'has' : 'have'} no login yet` : ''}`}
        actions={<>
          {teamRows.length > 0 && !fs.full && (
            <Segmented label="Show the team as" value={view} onChange={setView}
              options={[{ value: 'cards', label: 'Cards', icon: 'grid_view' }, { value: 'table', label: 'Table', icon: 'table_rows' }]} />
          )}
          <Link to={`/projects/${projectId}/team/setup`} className="btn btn-secondary !w-auto no-underline" title="Roles and team note types"><Icon name="tune" size={18} />Setup</Link>
          {isAdmin && <InviteAllButton people={notJoined} company={project.company?.name ?? ''} project={project.name} sentFor={{ project_id: projectId }} onInvited={() => void load()} />}
          {isAdmin && <button type="button" className="btn gap-2 !w-auto" data-fab="Add people" data-fab-icon="person_add" onClick={startAdd}><Icon name="person_add" size={18} />Add people</button>}
        </>}>
        {/* The form opens under the table, which keeps the full width. */}
        <div className="flex flex-col gap-4">
          {!team.length && !fs.full && (
            <EmptyStart title="No one on the team yet" help="project/team" helpLabel="How the team works">
              <p>The people working on {project.name}: their roles, who they play, and how to reach them. Call sheets, tasks and the budget pick people from here.</p>
              <p>{isAdmin ? <>Tap <strong>Add people</strong> at the bottom right to add people from the company, or someone new by name and email.</> : 'A company admin adds people to the team.'}</p>
            </EmptyStart>
          )}
          {view === 'cards' && !fs.full && teamRows.length > 0 && (
            <CardSearch text={search.text} onChange={search.setText} shown={search.shown.length} total={teamRows.length} what="people" placeholder="Search people" />
          )}
          {view === 'cards' && !fs.full && search.shown.length > 0 && (
            <div className="char-cards">
              {search.shown.map((r) => (
                <button key={r.id} type="button" className={`card char-card ${selectedId === r.id ? 'on' : ''}`} aria-pressed={selectedId === r.id}
                  onClick={() => { if (selectedId !== r.id && confirmDiscard()) opened(r.id); }}>
                  <span className="top">
                    <Avatar id={r.id} name={r.name} className="avatar-lg" />
                    <span className="min-w-0"><b>{r.name}{r.id === me ? ' (you)' : ''}</b>
                      <small>{r.roles || 'No project role yet'}</small></span>
                  </span>
                  {(r.dept || r.plays) && <span className="desc">{[r.dept, r.plays && `Plays ${r.plays}`].filter(Boolean).join(' · ')}</span>}
                  <span className="stats">
                    {r.phone && <span className="inline-flex items-center gap-1"><Icon name="call" size={16} />{r.phone}</span>}
                    <span className={`chip-status ${SIGN_IN_CLASS[r.signin] ?? ''}`}>{r.signin}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
          {(view === 'table' || fs.full) && (
          <FullScreenTable fs={fs} title="Team" summary={`${team.length} ${team.length === 1 ? 'person' : 'people'}`} messages={<>{error && <p className="error">{error}</p>}{notice && <p className="notice">{notice}</p>}</>}>
            {(t) => (
            <InmanGrid
              stateId="project.team"
              searchKey="project.team"
              options={teamOptions}
              rows={teamRows}
              reveal={reveal}
              columnsTarget={t.columnsTarget} height={t.height ?? gridHeight(80, teamRows.length, 560)}
              on={{ selectionChanged: (rows: TeamRow[]) => { const id = rows[0]?.id ?? null; if (id !== selectedId && confirmDiscard()) { setAdding(false); setSelectedId(id); } }, cellValueChanged: saveTeamCell }}
            />
            )}
          </FullScreenTable>
          )}
          {pickAt && fs.full && (
            <PickManyMenu single rect={pickAt} choices={available.map((a) => ({ id: a.id, name: a.name }))} selected={[]}
              done={(ids) => { setPickAt(null); if (ids?.[0]) void assignPerson(ids[0]); }} />
          )}
          {adding && !selected && !fs.full && (
            <TeamPanel key="new" {...panel} member={null} isMe={false} available={available} companyMembers={companyMembers}
              onClose={() => setAdding(false)} onCreated={opened} setNotice={setNotice} />
          )}
          {selected && !fs.full && (
            <TeamPanel key={selected.user_id} {...panel} member={selected} isMe={selected.user_id === me}
              onClose={() => setSelectedId(null)} onRemoved={() => setSelectedId(null)} />
          )}
        </div>
      </Section>


    </>
  );
}

/**
 * A person's form on the Team page (or, with no member, the blank Add people form with the
 * same fields): who they are, their project roles, the characters they play, how to reach
 * them and their dietary needs, held until Save; then their notes, mentions and history.
 */
function TeamPanel({ projectId, companyId, companyName, projectName, member, roles, types, characters, nameOf, isMe, isAdmin, run, onClose, onRemoved, onCreated, available = [], companyMembers = [], setNotice }: {
  projectId: string; companyId: string; companyName: string; projectName: string; member: ProjectMember | null; roles: Role[];
  types: TeamNoteType[]; characters: Character[]; nameOf: (id: string) => string | undefined; isMe: boolean; isAdmin: boolean; run: Run;
  onClose: () => void; onRemoved?: () => void; onCreated?: (id: string) => void;
  available?: { id: string; name: string }[]; companyMembers?: { user_id: string; role_ids: string[] }[]; setNotice?: (s: string | null) => void;
}) {
  const isNew = !member;
  const name = member ? displayName(member.profile) : '';
  const userId = member?.user_id ?? '';
  // Who they are (new only), project roles, the characters they play and dietary needs are held until Save.
  const playsKey = userId ? characterIdsPlayedBy(userId, characters).sort().join() : '';
  const initial = useMemo(() => ({
    person: '', email: '', name: '', phone: '',
    roles: [...(member?.role_ids ?? [])].sort(), plays: playsKey ? playsKey.split(',') : [] as string[],
    dietary: member?.dietary ?? '', allergy: member?.dietary_allergy ?? false,
  }), [member, playsKey]);
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const rolesChanged = draft.roles.join() !== initial.roles.join();
  const playsChanged = [...draft.plays].sort().join() !== initial.plays.join();
  const foodChanged = draft.dietary.trim() !== initial.dietary || draft.allergy !== initial.allergy;
  const whoChanged = isNew && Boolean(draft.person || draft.email.trim() || draft.name.trim() || draft.phone.trim());
  const changed = rolesChanged || playsChanged || foodChanged || whoChanged;
  const canSave = isNew ? Boolean(draft.person || draft.email.trim()) : changed;
  useUnsaved(changed);
  // When the saved values reload (after Save, or a change in the table or elsewhere),
  // take in the new ones for every field the person hasn't changed, and keep their edits.
  const shown = useRef(initial);
  useEffect(() => {
    const before = shown.current;
    shown.current = initial;
    if (before === initial) return;
    setDraft((d) => {
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
      const next = { ...d };
      for (const k of Object.keys(initial) as (keyof typeof initial)[]) {
        if (same(k === 'plays' ? [...d.plays].sort() : k === 'dietary' ? d.dietary.trim() : d[k], before[k])) (next as Record<string, unknown>)[k] = initial[k];
      }
      return next;
    });
  }, [initial]);
  const set = <K extends keyof typeof draft>(k: K, v: (typeof draft)[K]) => setDraft((d) => ({ ...d, [k]: v }));
  // Picking someone from the company starts with their company roles (as the database does).
  function pickPerson(id: string) {
    const m = companyMembers.find((x) => x.user_id === id);
    setDraft((d) => ({ ...d, person: id, roles: d.roles.length || !m ? d.roles : [...m.role_ids].sort() }));
  }
  const canFood = isAdmin || isMe || isNew;
  const canRoles = isAdmin;
  const diet = splitDiet(draft.dietary);
  const setDiet = (picked: string[], other: string) => set('dietary', joinDiet(picked, other));
  const [menu, setMenu] = useState<{ what: 'roles' | 'plays'; rect: DOMRect } | null>(null);
  const rolesById = new Map(roles.map((r) => [r.id, r]));
  const roleChoices = useMemo(() => [...roles].sort((a, b) => {
    const ga = a.company_id ? 'Custom roles' : a.department || 'Other';
    const gb = b.company_id ? 'Custom roles' : b.department || 'Other';
    return ga === gb ? 0 : ga === 'Custom roles' ? 1 : gb === 'Custom roles' ? -1 : ga.localeCompare(gb);
  }).map((r, i, all) => {
    const g = r.company_id ? 'Custom roles' : r.department || 'Other';
    const prev = all[i - 1];
    const pg = prev ? (prev.company_id ? 'Custom roles' : prev.department || 'Other') : '';
    return { id: r.id, name: r.name, ...(g !== pg ? { group: g } : {}) };
  }), [roles]);
  const playChoices = characterChoices(userId || '-', characters, nameOf);
  const plays = draft.plays.map((id) => characters.find((c) => c.id === id)).filter((c): c is Character => Boolean(c));
  const depts = departmentsOf(member?.role_ids ?? [], roles);
  const status = member ? signIn(member) : '';

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const needs = draft.dietary.trim();
    if (isNew) {
      let id = draft.person;
      let who = available.find((a) => a.id === id)?.name ?? '';
      if (!id) {
        const problem = emailProblem(draft.email);
        if (problem) { setError(problem); return; }
        let phone: string | null = null;
        try { phone = phoneOrThrow(draft.phone); } catch (x) { setError(errorText(x)); return; }
        who = draft.name.trim() || draft.email.trim();
        let result = '';
        if (!await run(async () => {
          const r = await api.addProjectPerson(projectId, { email: draft.email.trim(), name: draft.name.trim() || null, phone });
          id = r.user_id; result = r.result;
          if (r.result === 'already_member') return;
          if (draft.roles.length) await api.setTeamRoles(projectId, id, draft.roles);
          if (draft.plays.length) await setCharactersPlayed(id, draft.plays, characters);
          if (needs) await api.setDietary(projectId, id, needs, draft.allergy);
        })) return;
        setNotice?.(result === 'already_member' ? `${who} is already on this project.`
          : result === 'invited' ? `Added ${who} to the company and this project. They don't have a login yet: send them an invite from their form.`
          : `Added ${who} to this project.`);
      } else if (!await run(async () => {
        await api.assign(projectId, id);
        if (draft.roles.length) await api.setTeamRoles(projectId, id, draft.roles);
        if (draft.plays.length) await setCharactersPlayed(id, draft.plays, characters);
        if (needs) await api.setDietary(projectId, id, needs, draft.allergy);
      }, `Added ${who} to the project.`)) return;
      onCreated?.(id);
      return;
    }
    await run(async () => {
      if (rolesChanged) await api.setTeamRoles(projectId, userId, draft.roles);
      if (playsChanged) await setCharactersPlayed(userId, draft.plays, characters);
      if (foodChanged) await api.setDietary(projectId, userId, needs || null, draft.allergy && Boolean(needs));
    }, `Saved ${isMe ? 'your' : `${name}'s`} details.`);
  }

  async function remove() {
    if (!window.confirm(`Remove ${name} from this project? They stay in the company.`)) return;
    if (await run(() => api.unassign(projectId, userId), `Removed ${name} from the project.`)) onRemoved?.();
  }
  function close() {
    if (isNew && changed && !confirmDiscard()) return;
    onClose();
  }

  const chipX = (label: string, onRemove: (() => void) | null, key: string) => (
    <span key={key} className="chip" aria-pressed="true">
      {label}
      {onRemove && <button type="button" className="-mr-2 inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-black/10" aria-label={`Remove ${label}`} onClick={onRemove}><Icon name="close" size={18} /></button>}
    </span>
  );
  const addChip = (label: string, what: 'roles' | 'plays') => (
    <button type="button" className="chip" onClick={(e) => setMenu({ what, rect: (e.currentTarget as HTMLElement).getBoundingClientRect() })}><Icon name="add" size={18} />{label}</button>
  );

  return (
    <aside data-pin-scope data-form-for={member?.user_id ?? 'new'} data-form-label={member ? name : 'Add people'} className="item-form">
      <div className="item-form-head">
        {member && <Avatar id={member.user_id} name={name} className="avatar-lg" />}
        <div className="min-w-0 flex-1">
          <h3 className="m-0 truncate text-xl font-semibold">{member ? name : 'Add people'}</h3>
          <p className="m-0 text-sm text-muted">
            {member
              ? [member.profile.nickname ? `Goes by ${member.profile.nickname}` : '', depts, plays.length ? `plays ${plays.map((c) => c.name).join(', ')}` : ''].filter(Boolean).join(' · ') || 'No department yet'
              : `Pick someone from ${companyName || 'the company'}, or add someone new by email.`}
          </p>
          {member && <span className={`chip-status mt-1 ${SIGN_IN_CLASS[status] ?? ''}`}>{status}</span>}
        </div>
        <FormClose onClose={close} label={member ? 'Close' : 'Cancel'} />
      </div>
      <form onSubmit={save} className="flex flex-col">
        <div className="team-form">
          <div className="flex min-w-0 flex-col gap-4">
            {isNew && (
              <div className="item-form-grid !p-0">
                <div className="label col-span-full min-w-0">Someone from {companyName || 'the company'}
                  <SearchSelect label="Someone from the company" value={draft.person} placeholder={available.length ? 'Someone new (fill in below)' : 'Everyone is already on the project'}
                    choices={[{ id: '', name: 'Someone new (fill in below)' }, ...available]} disabled={!available.length} onChange={pickPerson} />
                </div>
                {!draft.person && (<>
                  <label className="label col-span-2 min-w-0">Email<input className="field" type="email" value={draft.email} maxLength={254} autoComplete="off" placeholder="They sign in with this" onChange={(e) => set('email', e.target.value)} /></label>
                  <label className="label col-span-2 min-w-0">Name<input className="field" value={draft.name} maxLength={120} onChange={(e) => set('name', e.target.value)} /></label>
                  <label className="label col-span-2 min-w-0">Phone<input className="field" type="tel" value={draft.phone} maxLength={40} onChange={(e) => set('phone', e.target.value)} /></label>
                  <p className="hint col-span-full m-0">Someone new is added to the company too, and joins when they sign up with that email.</p>
                </>)}
              </div>
            )}
            {member && member.profile.has_account === false && isAdmin && (
              <InviteButtons info={{ name, email: member.profile.email ?? '', company: companyName, project: projectName }} sentFor={{ project_id: projectId }}
                userId={member.user_id} invitedAt={member.profile.invited_at} onInvited={() => void run(async () => undefined)} />
            )}
            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold text-muted">Project roles</span>
              <div className="chips">
                {draft.roles.map((id) => rolesById.get(id)).filter((r): r is Role => !!r).map((r) =>
                  chipX(r.name, canRoles ? () => set('roles', draft.roles.filter((x) => x !== r.id)) : null, r.id))}
                {!draft.roles.length && !canRoles && <span className="text-muted">No project roles</span>}
                {canRoles && addChip('Role', 'roles')}
              </div>
              {isNew && draft.person && <span className="hint">Their company roles, to start with.</span>}
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold text-muted">Plays</span>
              <div className="chips">
                {plays.map((c) => chipX(characterLabel(c), () => set('plays', draft.plays.filter((x) => x !== c.id)), c.id))}
                {characters.length > 0 ? addChip('Character', 'plays') : <span className="hint">Add characters on the Characters page.</span>}
              </div>
              {plays.length > 0 && (
                <p className="hint m-0">
                  The same casting as the Characters page and shoot days.{' '}
                  {plays.map((c) => <OpenLink key={c.id} to={itemPath.character(projectId, c.id)} title={`Open ${c.name} on the Characters page`}>Open {c.name}</OpenLink>)}
                </p>
              )}
            </div>
            {member && (
              <div className="flex flex-col gap-1">
                <ul className="ov-list contact-list">
                  {member.profile.phone && (
                    <li><a className="ov-row" href={`tel:${member.profile.phone}`}><span className="ov-lead"><Icon name="call" /></span><span className="t"><b>{member.profile.phone}</b><small>Mobile</small></span></a></li>
                  )}
                  {member.profile.email && (
                    <li><a className="ov-row" href={`mailto:${member.profile.email}`}><span className="ov-lead"><Icon name="mail" /></span><span className="t"><b className="break-all">{member.profile.email}</b><small>{member.profile.has_account === false ? 'Email' : 'Sign-in email'}</small></span></a></li>
                  )}
                </ul>
                <PersonContacts userId={member.user_id} name={name} canEdit={false} />
                <p className="hint m-0">Name and phone are edited on the company's People list. <OpenLink to={itemPath.person(companyId, member.user_id)} title={`Open ${name} in the company's people`}>Open People</OpenLink></p>
              </div>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-3">
            <Section id="project.person.dietary" title="Dietary needs" level="h4" summary="Shown to catering on the call sheet">
              {canFood ? (
                <div className="flex flex-col gap-3">
                  <div className="chips" role="group" aria-label="Dietary needs">
                    {DIETS.map((d) => (
                      <button key={d} type="button" className="chip" aria-pressed={diet.picked.includes(d)}
                        onClick={() => setDiet(diet.picked.includes(d) ? diet.picked.filter((x) => x !== d) : [...diet.picked, d], diet.other)}>
                        {diet.picked.includes(d) && <Icon name="check" size={18} />}{d}
                      </button>
                    ))}
                  </div>
                  <label className="label">Other
                    <input className="field" value={diet.other} maxLength={400} placeholder="e.g. No shellfish" onChange={(e) => setDiet(diet.picked, e.target.value)} />
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={draft.allergy} disabled={!draft.dietary.trim()} onChange={(e) => set('allergy', e.target.checked)} />
                    This is an allergy (shown in red)
                  </label>
                  <p className="hint m-0">Shown on the call sheet for catering, and on {isMe ? 'your' : 'their'} own call sheet link. Never on the shared link.</p>
                </div>
              ) : (
                <p className={member?.dietary_allergy ? 'font-semibold text-danger' : ''}>{member?.dietary ? `${member.dietary_allergy ? 'Allergy: ' : ''}${member.dietary}` : <span className="text-muted">None given</span>}</p>
              )}
            </Section>
            {member && (isAdmin || isMe) && <TeamNotes projectId={projectId} userId={member.user_id} name={name} types={types} isAdmin={isAdmin} />}
            {member && <ItemMentions projectId={projectId} kind="person" id={member.user_id} />}
            {member && <ItemJournal projectId={projectId} kind="person" id={member.user_id} />}
            {member && isAdmin && <ItemHistory companyId={companyId} kind="person" id={member.user_id} />}
            {member && isAdmin && <button type="button" className="btn btn-danger self-start" onClick={remove}>Remove from project</button>}
            {isNew && <p className="hint m-0">Notes about them are added once they're on the project.</p>}
          </div>
        </div>
        {error && <p className="error mx-4 sm:mx-6">{error}</p>}
        <div className="item-form-foot">
          {isNew
            ? <button type="button" className="btn-link min-h-11 px-3" onClick={close}>Cancel</button>
            : <button type="button" className="btn-link inline-flex min-h-11 items-center gap-1.5 px-3" disabled={!changed} onClick={() => setDraft(initial)}><Icon name="undo" size={20} />Undo changes</button>}
          {changed && !isNew && <span className="hint">Unsaved changes</span>}
          <button type="submit" className="btn ml-auto !w-auto" disabled={!canSave} data-pin="2"><Icon name="check" size={20} />{isNew ? 'Add to project' : 'Save'}</button>
        </div>
      </form>
      {menu && (
        <PickManyMenu rect={menu.rect}
          choices={menu.what === 'roles' ? roleChoices : playChoices}
          selected={menu.what === 'roles' ? draft.roles : draft.plays}
          done={(ids) => { const w = menu.what; setMenu(null); if (ids) set(w, w === 'roles' ? [...ids].sort() : ids); }} />
      )}
    </aside>
  );
}

/** The company's team note types (admins): add, rename, delete. */
function NoteTypes({ companyId, types, reload, open = false }: { companyId: string; types: TeamNoteType[]; reload: () => Promise<void>; open?: boolean }) {
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  usePageAdds([{ key: 'note-type', label: 'New note type', menuLabel: 'Team note type', sub: 'A kind of note about people, such as Pets', icon: 'sticky_note_2', order: 60, go: () => goToAddForm('project.team.noteTypes', 'new-note-type') }]);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try { await fn(); } catch (e) { setError(errorText(e)); await reload(); return false; }
    await reload();
    return true;
  };

  async function add(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    if (await run(() => api.createTeamNoteType(companyId, name))) setNewName('');
  }
  async function rename(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const name = editing.name.trim();
    if (!name) return;
    if (await run(() => api.renameTeamNoteType(editing.id, name))) setEditing(null);
  }
  async function remove(t: TeamNoteType) {
    const msg = t.notes ? `Delete the ${t.name} note type? Its ${t.notes === 1 ? 'note stays' : `${t.notes} notes stay`}, with no type.` : `Delete the ${t.name} note type?`;
    if (window.confirm(msg)) await run(() => api.deleteTeamNoteType(t.id));
  }

  return (
    <Section id="project.team.noteTypes" title="Team note types" summary={`${types.length} ${types.length === 1 ? 'type' : 'types'} · used to sort notes about people`} startClosed={!open} bodyClassName="flex flex-col gap-3">
      <p className="hint m-0">The kinds of notes you can keep about people, shared by every project in the company.</p>
      {error && <p className="error">{error}</p>}
      <ul className="ov-list section-scroll">
        {types.map((t) => (
          <li key={t.id} className="ov-row">
            <span className="ov-lead"><Icon name="sticky_note_2" size={20} /></span>
            {editing?.id === t.id ? (
              <form className="flex min-w-0 flex-1 flex-wrap items-center gap-2" onSubmit={rename}>
                <input className="field min-w-0 flex-1" aria-label={`New name for ${t.name}`} value={editing.name} maxLength={40} autoFocus
                  onChange={(e) => setEditing({ id: t.id, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') setEditing(null); }} />
                <button type="submit" className="btn !w-auto" disabled={!editing.name.trim() || editing.name.trim() === t.name}>Save</button>
                <button type="button" className="btn-link min-h-11 px-2" onClick={() => setEditing(null)}>Cancel</button>
              </form>
            ) : (<>
              <span className="t"><b>{t.name}</b><small>{t.notes ? `${t.notes} ${t.notes === 1 ? 'note' : 'notes'}` : 'Not used yet'}</small></span>
              <button type="button" className="icon-btn" aria-label={`Rename ${t.name}`} title="Rename" onClick={() => setEditing({ id: t.id, name: t.name })}><Icon name="edit" size={20} /></button>
              <button type="button" className="icon-btn" aria-label={`Delete ${t.name}`} title="Delete" onClick={() => void remove(t)}><Icon name="delete" size={20} /></button>
            </>)}
          </li>
        ))}
        {!types.length && <li className="hint">No note types yet.</li>}
      </ul>
      <form id="new-note-type" className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={add}>
        <label className="label min-w-0 flex-1">New note type
          <input className="field" placeholder="e.g. Pets" value={newName} maxLength={40} onChange={(e) => setNewName(e.target.value)} />
        </label>
        <button type="submit" className="btn gap-2 sm:!w-auto" disabled={!newName.trim()}><Icon name="add" size={18} />Add</button>
      </form>
    </Section>
  );
}
