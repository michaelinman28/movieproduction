import { PickManyMenu } from '../../components/PickManyMenu';
import { SearchSelect } from '../../components/SearchSelect';
import { FullScreenTable, useTableFullScreen } from '../../components/FullScreenTable';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ItemJournal } from '../../components/ItemJournal';
import { TableHint } from '../../components/TableHint';
import { Link } from 'react-router-dom';
import { LatticeGrid, type PickMany, gridDropdown, gridEsc, gridLinkList, gridHeight } from '../../components/LatticeGrid';
import { TagPicker } from '../../components/TagPicker';
import { characterChoices, characterIdsPlayedBy, characterLabel, setCharactersPlayed } from '../../lib/casting';
import { OpenLink } from '../../components/OpenLink';
import { TeamNotes } from '../../components/TeamNotes';
import { RenameForm } from '../../components/RenameForm';
import { useAuth } from '../../lib/auth';
import { Section } from '../../components/Section';
import { RolePicker } from '../../components/RolePicker';
import { PersonContacts } from '../../components/PersonContacts';
import { api, type Character, type ProjectMember, type TeamNoteType } from '../../lib/api';
import { NONE, displayName, errorText, roleIdsFor, roleNames } from '../../lib/format';
import type { Role } from '../../lib/database.types';
import type { Run } from '../CompanyPage';
import { confirmDiscard, useUnsaved } from '../../lib/unsaved';
import { scrollToForm, useOpenFromLink } from '../../lib/reveal';
import { itemPath } from '../../lib/links';
import { emailProblem, formatPhone, phoneOrThrow } from '../../lib/contact';
import { InviteAllButton, InviteButtons } from '../../components/InviteButtons';
import { useProject } from './ProjectLayout';
import { ItemMentions } from '../../components/ItemMentions';

interface TeamRow { id: string; name: string; nickname: string; roles: string; email: string; phone: string; joined: string; account: string; dietary: string; allergy: string; plays: string }

/** The project's team: who's assigned, and their project roles. */
export function ProjectTeam() {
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
  const [addUser, setAddUser] = useState('');
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const onTeam = new Set(team.map((t) => t.user_id));
  const available = companyMembers
    .filter((m) => !onTeam.has(m.user_id))
    .map((m) => ({ id: m.user_id, name: displayName(m.profile) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  async function assign(e: FormEvent) {
    e.preventDefault();
    await assignPerson(addUser);
  }
  /** Adds someone from the company (the form's Assign, or full screen's Add to project list). */
  async function assignPerson(id: string) {
    if (!id) return;
    const name = available.find((a) => a.id === id)?.name ?? 'them';
    const hasCompanyRoles = (companyMembers.find((m) => m.user_id === id)?.role_ids.length ?? 0) > 0;
    if (!confirmDiscard()) return;
    if (await run(() => api.assign(projectId, id), hasCompanyRoles
      ? `Added ${name} to the project with their company roles. Change their project roles in the form if needed.`
      : `Added ${name} to the project. Pick their project roles in the form.`)) {
      setAddUser('');
      // Their project roles start as their company roles (copied by the database).
      // Open their form, to check or change them.
      setSelectedId(id);
      setReveal({ id, n: Date.now() });
      scrollToForm(id);
    }
  }

  // Someone not in the company yet: added to the company and the project at once,
  // even without an account (they join when they sign up with that email).
  const [newPerson, setNewPerson] = useState({ email: '', name: '', phone: '' });
  async function addNew(e: FormEvent) {
    e.preventDefault();
    const problem = emailProblem(newPerson.email);
    if (problem) { setError(problem); return; }
    if (!confirmDiscard()) return;
    const who = newPerson.name.trim() || newPerson.email.trim();
    let r: { user_id: string; result: string } | null = null;
    const ok = await run(async () => {
      r = await api.addProjectPerson(projectId, { email: newPerson.email.trim(), name: newPerson.name.trim() || null, phone: phoneOrThrow(newPerson.phone) });
    });
    if (!ok || !r) return;
    const { user_id: id, result } = r;
    setNotice(result === 'already_member' ? `${who} is already on this project.`
      : result === 'invited' ? `Added ${who} to the company and this project. They don't have an account yet, so send them an invite from their form.`
      : `Added ${who} to this project.`);
    setNewPerson({ email: '', name: '', phone: '' });
    setSelectedId(id);
    setReveal({ id, n: Date.now() });
    scrollToForm(id);
  }

  // Full screen and Refresh, the standard for every major table.
  const fs = useTableFullScreen('mp-team-full', { what: 'team', section: 'project.team', refresh: async () => { await Promise.all([reload(), loadCharacters()]); }, enter: () => { if (!confirmDiscard()) return false; setSelectedId(null); },
    // Full screen: "+ Add to project" in the toolbar opens a searchable list of company members not on it yet.
    add: isAdmin && available.length ? { label: 'Add to project', onAdd: () => {
      const b = document.querySelector('.budget-full .fs-add');
      setPickAt(b ? b.getBoundingClientRect() : null);
    } } : undefined, keep: { selected: selectedId, select: (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); } } });
  const [pickAt, setPickAt] = useState<DOMRect | null>(null);
  const teamRows = useMemo<TeamRow[]>(() => team.map((t) => ({
    id: t.user_id, name: displayName(t.profile), nickname: t.profile.nickname ?? '', email: t.profile.email ?? '', phone: t.profile.phone ?? '',
    roles: roleNames(t.role_ids, roles), joined: t.joined_at.slice(0, 10), account: t.profile.has_account === false ? 'Not yet' : 'Yes',
    dietary: t.dietary ?? '', allergy: t.dietary_allergy ? 'Yes' : 'No',
    plays: playsOf(t.user_id).map(characterLabel).join(', '),
  })).sort((a, b) => a.name.localeCompare(b.name)), [team, roles, playsOf]); // eslint-disable-line react-hooks/exhaustive-deps

  const teamOptions = useMemo(() => ({
    rowId: (r: TeamRow) => r.id,
    toolbar: {}, groupPanel: false, statusBar: false,
    // Refresh and Full screen sit at the right of the toolbar (the full screen standard).
    toolbarButtons: fs.toolbarButtons,
    selection: fs.full ? null : 'single', rowClickSelection: true,
    emptyMessage: 'Nobody is assigned yet',
    // Name, email and phone belong to each person's own profile. Admins set roles;
    // admins and each person set their own dietary needs.
    columns: [
      { field: 'name', header: 'Name', width: 200 },
      { field: 'nickname', header: 'Nickname', width: 130 },
      {
        field: 'roles', header: 'Project roles', width: 280, editable: isAdmin, filter: 'set', filterSplit: ',',
        tooltip: () => 'Role names separated by commas. Select the person to tick roles from the list.',
      },
      {
        // The same link as each character's actor on the Characters page.
        field: 'plays', header: 'Plays', width: 190,
        pickMany: {
          choices: (r: TeamRow) => characterChoices(r.id, characters, nameOf),
          selected: (r: TeamRow) => characterIdsPlayedBy(r.id, characters),
        } satisfies PickMany<TeamRow>,
        tooltip: () => 'The characters they play. Picking here casts them on the Characters page too.',
        render: ({ data }: { data: TeamRow }) => {
          const plays = playsOf(data.id);
          return gridDropdown(plays.length ? gridLinkList(plays.map((c) => ({
            text: characterLabel(c), to: itemPath.character(projectId, c.id), title: `Open ${c.name} on the Characters page`,
          }))) : gridEsc(NONE));
        },
      },
      {
        field: 'dietary', header: 'Dietary needs', width: 200, editable: (r: TeamRow) => isAdmin || r.id === me,
        tooltip: () => 'Shown on the call sheet for catering',
        render: ({ value, data }: { value: string; data: TeamRow }) => (data.allergy === 'Yes' && value ? `<span class="task-overdue">${gridEsc(value)}</span>` : gridEsc(value)),
      },
      {
        field: 'allergy', header: 'Allergy', width: 100, editable: (r: TeamRow) => isAdmin || r.id === me, editor: 'select', editorOptions: ['No', 'Yes'],
        render: ({ value }: { value: string }) => gridDropdown(gridEsc(value)),
      },
      { field: 'email', header: 'Email', width: 220 },
      { field: 'phone', header: 'Phone', width: 140 },
      { field: 'account', header: 'Account', width: 100, filter: 'set',
        tooltip: (r: TeamRow) => r.account === 'Yes' ? 'Signed up' : 'Added before signing up. They join when they sign up with this email.' },
      { field: 'joined', header: 'Assigned', type: 'date', width: 120 },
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
    setSelectedId(id);
    setReveal({ id, n: Date.now() });
    scrollToForm(id);
  });

  const notJoined = team.filter((t) => t.profile.has_account === false).map((t) => ({ name: displayName(t.profile), email: t.profile.email ?? '' }));

  return (
    <>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}

      <Section id="project.team" title="Team" summary={`${team.length} ${team.length === 1 ? 'person' : 'people'}${notJoined.length ? ` · ${notJoined.length} ${notJoined.length === 1 ? 'has' : 'have'} no login yet` : ''}`}
        actions={<>
          <Link to={`/companies/${project.company_id}/roles`} className="btn btn-tonal !w-auto no-underline">Roles</Link>
          {isAdmin && <InviteAllButton people={notJoined} company={project.company?.name ?? ''} project={project.name} sentFor={{ project_id: projectId }} />}
        </>}>
        {isAdmin && (
          available.length ? (
            <form className="form-row mb-2" onSubmit={assign}>
              <SearchSelect value={addUser} choices={available} onChange={setAddUser}
                placeholder="Choose someone from the company…" label="Person to add" />
              <button type="submit" className="btn" data-pin data-fab="Add to team" disabled={!addUser}>Assign to project</button>
            </form>
          ) : (
            <p className="hint mt-2">Everyone in the company is on this project.</p>
          )
        )}
        {isAdmin && (
          <details className="mb-2">
            <summary className="flex min-h-11 cursor-pointer items-center text-accent">Add someone who isn't in the company yet</summary>
            <form className="form-row mt-1" onSubmit={addNew}>
              <label className="label">Email
                <input className="field" type="email" value={newPerson.email} maxLength={254} required
                  onChange={(e) => setNewPerson({ ...newPerson, email: e.target.value })} />
              </label>
              <label className="label">Name
                <input className="field" value={newPerson.name} maxLength={120}
                  onChange={(e) => setNewPerson({ ...newPerson, name: e.target.value })} />
              </label>
              <label className="label">Phone (optional)
                <input className="field" type="tel" value={newPerson.phone} maxLength={40}
                  onChange={(e) => setNewPerson({ ...newPerson, phone: e.target.value })} onBlur={() => setNewPerson((n) => ({ ...n, phone: formatPhone(n.phone) }))} />
              </label>
              <button type="submit" className="btn btn-secondary">Add to project</button>
            </form>
            <p className="hint mt-1">They're added to {project.company?.name ?? 'the company'} and this project. They don't need an account yet: you can give them tasks now, and they join when they sign up with this email.</p>
          </details>
        )}
        {teamRows.length > 0 && (
          <TableHint>
            Select a person to see their details{isAdmin ? ', set their project roles and dietary needs, and keep notes about them' : ''}.
            {!isAdmin && ' Select yourself to set your dietary needs and keep notes about yourself.'}
          </TableHint>
        )}
        {/* The form opens under the table, which keeps the full width. */}
        <div className="flex flex-col gap-4">
          <FullScreenTable fs={fs} title="Team" summary={`${team.length} ${team.length === 1 ? 'person' : 'people'}`} messages={<>{error && <p className="error">{error}</p>}{notice && <p className="notice">{notice}</p>}</>}>
            {(t) => (
            <LatticeGrid
              stateId="project.team"
              options={teamOptions}
              rows={teamRows}
              reveal={reveal}
              columnsTarget={t.columnsTarget} height={t.height ?? gridHeight(136, teamRows.length, 420 + 56)}
              on={{ selectionChanged: (rows: TeamRow[]) => { const id = rows[0]?.id ?? null; if (id !== selectedId && confirmDiscard()) setSelectedId(id); }, cellValueChanged: saveTeamCell }}
            />
            )}
          </FullScreenTable>
          {pickAt && fs.full && (
            <PickManyMenu single rect={pickAt} choices={available.map((a) => ({ id: a.id, name: a.name }))} selected={[]}
              done={(ids) => { setPickAt(null); if (ids?.[0]) void assignPerson(ids[0]); }} />
          )}
          {selected && !fs.full && (
            <TeamPanel
              key={selected.user_id}
              projectId={projectId}
              companyId={project.company_id}
              companyName={project.company?.name ?? ''}
              projectName={project.name}
              member={selected}
              roles={roles}
              types={types}
              characters={characters}
              nameOf={nameOf}
              isMe={selected.user_id === me}
              isAdmin={isAdmin}
              run={run}
              onRemoved={() => setSelectedId(null)}
            />
          )}
        </div>
      </Section>

      {isAdmin && <NoteTypes companyId={project.company_id} types={types} reload={loadTypes} />}

    </>
  );
}

function TeamPanel({ projectId, companyId, companyName, projectName, member, roles, types, characters, nameOf, isMe, isAdmin, run, onRemoved }: {
  projectId: string; companyId: string; companyName: string; projectName: string; member: ProjectMember; roles: Role[];
  types: TeamNoteType[]; characters: Character[]; nameOf: (id: string) => string | undefined; isMe: boolean; isAdmin: boolean; run: Run; onRemoved: () => void;
}) {
  const name = displayName(member.profile);
  const roleIds = new Set(member.role_ids);
  // Project roles, the characters they play and dietary needs are held until Save.
  const playsKey = characterIdsPlayedBy(member.user_id, characters).sort().join();
  const initial = useMemo(() => ({
    roles: [...member.role_ids].sort(), plays: playsKey ? playsKey.split(',') : [], dietary: member.dietary ?? '', allergy: member.dietary_allergy,
  }), [member, playsKey]);
  const [draft, setDraft] = useState(initial);
  const rolesChanged = draft.roles.join() !== initial.roles.join();
  const playsChanged = [...draft.plays].sort().join() !== initial.plays.join();
  const foodChanged = draft.dietary.trim() !== initial.dietary || draft.allergy !== initial.allergy;
  const changed = rolesChanged || playsChanged || foodChanged;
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
  const toggleRole = (roleId: string, on: boolean) =>
    setDraft((d) => ({ ...d, roles: (on ? [...d.roles, roleId] : d.roles.filter((r) => r !== roleId)).sort() }));
  const canFood = isAdmin || isMe;

  async function save(e: FormEvent) {
    e.preventDefault();
    const needs = draft.dietary.trim();
    await run(async () => {
      if (rolesChanged) await api.setTeamRoles(projectId, member.user_id, draft.roles);
      if (playsChanged) await setCharactersPlayed(member.user_id, draft.plays, characters);
      if (foodChanged) await api.setDietary(projectId, member.user_id, needs || null, draft.allergy && Boolean(needs));
    }, `Saved ${isMe ? 'your' : `${name}'s`} details.`);
  }

  async function remove() {
    if (!window.confirm(`Remove ${name} from this project? They stay in the company.`)) return;
    if (await run(() => api.unassign(projectId, member.user_id), `Removed ${name} from the project.`)) onRemoved();
  }

  const foodSummary = member.dietary ? `${member.dietary_allergy ? 'Allergy: ' : ''}${member.dietary}` : 'None';
  return (
    <aside data-pin-scope data-form-for={member.user_id} data-form-label={name} className="card gap-2">
      {/* The person's name opens them on the company's People list, with all their details. */}
      <h3><Link to={itemPath.person(companyId, member.user_id)} title={`Open ${name} in the company's people`}>{name}</Link></h3>
      <p className="hint mt-2">{member.profile.email}{member.profile.phone ? <><br />{member.profile.phone}</> : null}</p>
      {member.profile.has_account === false && isAdmin && (
        <InviteButtons info={{ name, email: member.profile.email ?? '', company: companyName, project: projectName }} sentFor={{ project_id: projectId }} />
      )}
      <PersonContacts userId={member.user_id} name={name} canEdit={false} />
      <form className="flex flex-col gap-2" onSubmit={save}>
        <Section id="project.person.roles" title="Project roles" level="h4" startClosed summary={isAdmin ? (draft.roles.length ? `${draft.roles.length} picked` : 'None') : undefined}>
          {isAdmin
            ? <div className="section-scroll"><RolePicker id="project.person.roles" roles={roles} selected={new Set(draft.roles)} onToggle={toggleRole} /></div>
            : <p>{roleNames(roleIds, roles) || <span className="text-muted">No project roles</span>}</p>}
        </Section>
        <Section id="project.person.characters" title="Characters" level="h4"
          summary={draft.plays.map((id) => characters.find((c) => c.id === id)?.name).filter(Boolean).join(', ') || 'None'}>
          <div className="flex flex-col gap-2">
            <TagPicker tags={characterChoices(member.user_id, characters, nameOf)} selected={draft.plays}
              onChange={(ids) => setDraft({ ...draft, plays: ids })} noun="character" listLabel={`Characters ${name} plays`} maxLength={80} />
            {draft.plays.length > 0 && (
              <span className="flex flex-wrap gap-x-4">
                {draft.plays.map((id) => characters.find((c) => c.id === id)).filter((c): c is Character => Boolean(c)).map((c) => (
                  <OpenLink key={c.id} to={itemPath.character(projectId, c.id)} title={`Open ${c.name} on the Characters page`}>Open {c.name}</OpenLink>
                ))}
              </span>
            )}
            <p className="hint">The same casting as on the Characters page and shoot days. A character played by someone else moves to {isMe ? 'you' : name}.</p>
          </div>
        </Section>
        <Section id="project.person.dietary" title="Dietary needs" level="h4" summary={foodSummary}>
          {canFood ? (
            <div className="flex flex-col gap-2">
              <label className="label">{isMe ? 'Your dietary needs on this project' : `${name}'s dietary needs on this project`}
                <textarea className="field" rows={2} value={draft.dietary} maxLength={500} placeholder="e.g. Vegetarian, no nuts"
                  onChange={(e) => setDraft({ ...draft, dietary: e.target.value })} />
              </label>
              <label className="check">
                <input type="checkbox" checked={draft.allergy} disabled={!draft.dietary.trim()} onChange={(e) => setDraft({ ...draft, allergy: e.target.checked })} />
                This is an allergy (shown in red)
              </label>
              <p className="hint">Shown on the call sheet for catering, and on {isMe ? 'your' : 'their'} own call sheet link. Never on the shared link.</p>
            </div>
          ) : (
            <p className={member.dietary_allergy ? 'font-semibold text-danger' : ''}>{member.dietary ? foodSummary : <span className="text-muted">None given</span>}</p>
          )}
        </Section>
        {(
          <>
            <div className="flex gap-2">
              <button type="submit" className="btn flex-1 md:flex-none" disabled={!changed} data-pin="2">Save</button>
              <button type="button" className="btn btn-secondary" disabled={!changed} onClick={() => setDraft(initial)}>Undo changes</button>
            </div>
            {changed && <p className="hint">Unsaved changes.</p>}
          </>
        )}
      </form>
      {(isAdmin || isMe) && <TeamNotes projectId={projectId} userId={member.user_id} name={name} types={types} isAdmin={isAdmin} />}
      <ItemMentions projectId={projectId} kind="person" id={member.user_id} />
      <ItemJournal projectId={projectId} kind="person" id={member.user_id} />
      {isAdmin && <button className="btn btn-danger" onClick={remove}>Remove from project</button>}
    </aside>
  );
}

/** The company's team note types (admins): add, rename, delete. */
function NoteTypes({ companyId, types, reload }: { companyId: string; types: TeamNoteType[]; reload: () => Promise<void> }) {
  const [newName, setNewName] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try { await fn(); } catch (e) { setError(errorText(e)); await reload(); return false; }
    await reload();
    return true;
  };
  const rows = useMemo(() => types.map((t) => ({ id: t.id, name: t.name, notes: t.notes })), [types]);
  const options = useMemo(() => ({
    rowId: (r: { id: string }) => r.id,
    toolbar: false, groupPanel: false, statusBar: false,
    selection: 'single', rowClickSelection: true,
    emptyMessage: 'No note types',
    columns: [
      { field: 'name', header: 'Note type', width: 220, editable: true },
      { field: 'notes', header: 'Notes', type: 'number', width: 100, filter: false },
    ],
  }), []);

  async function add(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name || !confirmDiscard()) return;
    let id = '';
    if (await run(async () => { id = (await api.createTeamNoteType(companyId, name)).id; })) {
      setNewName('');
      setSelectedId(id);
      setReveal({ id, n: Date.now() });
      scrollToForm(id);
    }
  }

  const selected = types.find((t) => t.id === selectedId) ?? null;
  async function remove(t: TeamNoteType) {
    const msg = t.notes ? `Delete the ${t.name} note type? Its ${t.notes === 1 ? 'note stays' : `${t.notes} notes stay`}, with no type.` : `Delete the ${t.name} note type?`;
    if (window.confirm(msg) && await run(() => api.deleteTeamNoteType(t.id))) setSelectedId(null);
  }

  return (
    <Section id="project.team.noteTypes" title="Team note types" summary={types.length} startClosed bodyClassName="flex flex-col gap-2">
      <p className="hint">The kinds of notes you can keep about people, shared by every project in the company. Double-tap (or double-click) a type to rename it, or select it to rename or delete it below.</p>
      <form className="form-row" onSubmit={add}>
        <input className="field" placeholder="New note type, e.g. Pets" aria-label="New note type" value={newName} maxLength={40} required onChange={(e) => setNewName(e.target.value)} />
        <button type="submit" className="btn btn-secondary">Add note type</button>
      </form>
      {error && <p className="error">{error}</p>}
      <LatticeGrid stateId="project.team.noteTypes" options={options} rows={rows} reveal={reveal} height={gridHeight(80, rows.length, 320)}
        on={{
          selectionChanged: (r: { id: string }[]) => { const id = r[0]?.id ?? null; if (id !== selectedId && confirmDiscard()) setSelectedId(id); },
          cellValueChanged: (e: { data: { id: string }; newValue: unknown }) => {
            const v = String(e.newValue ?? '').trim();
            if (v) run(() => api.renameTeamNoteType(e.data.id, v)); else reload();
          },
        }} />
      {selected && (
        <div className="card gap-2" data-form-for={selected.id}>
          <span className="hint">{selected.name}: used by {selected.notes} {selected.notes === 1 ? 'note' : 'notes'}.</span>
          <RenameForm key={selected.id} label="Note type name" value={selected.name} maxLength={40}
            onSave={(name) => run(() => api.renameTeamNoteType(selected.id, name))} />
          <button className="btn btn-danger sm:self-start" onClick={() => remove(selected)}>Delete note type</button>
        </div>
      )}
    </Section>
  );
}
