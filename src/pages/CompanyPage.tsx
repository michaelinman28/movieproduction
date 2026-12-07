import { FormTitle } from '../components/FormTitle';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { TableHint } from '../components/TableHint';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { usePageAdds } from '../lib/pageAdds';
import { goToAddForm } from '../components/shell/PageFab';
import { LatticeGrid, gridDropdown, gridEsc, gridLink, gridHeight, gridPersonHtml } from '../components/LatticeGrid';
import { Section } from '../components/Section';
import { ItemHistory } from '../components/ItemHistory';
import { PersonContacts } from '../components/PersonContacts';
import { RolePicker } from '../components/RolePicker';
import { useAuth } from '../lib/auth';
import { confirmDiscard, useUnsaved, useFollowSaved } from '../lib/unsaved';
import { scrollToForm, useOpenFromLink } from '../lib/reveal';
import { api, type Company, type CompanyMember, type Project, type ProjectType } from '../lib/api';
import { emailOrThrow, emailProblem, formatPhone, phoneOrThrow } from '../lib/contact';
import { InviteButtons } from '../components/InviteButtons';
import { ProjectTypes } from '../components/ProjectTypes';
import { itemPath } from '../lib/links';
import { CALL_SHEET_LAYOUTS, PROJECT_STATUSES, displayName, layoutLabel, layoutValue, errorText, roleIdsFor, roleNames, statusLabel, statusValue } from '../lib/format';
import type { Role } from '../lib/database.types';

interface PersonRow {
  id: string; name: string; nickname: string; email: string; phone: string; title: string; roles: string; admin: boolean; account: string; pending: boolean;
}
interface ProjectRow { id: string; name: string; type: string; status: string; layout: string; phones: string; start_date: string; end_date: string; logline: string; description: string }

const NO_TYPE = 'No type';

export type Run = (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;

import { ProjectCard } from '../components/ProjectCard';
import { Icon } from '../components/Icon';
import { FullScreenTable, useTableFullScreen } from '../components/FullScreenTable';
import { CardsOrTable } from '../components/budget/MoneyCards';
import { Avatar } from '../components/Avatar';
import { CardSearch } from '../components/CardSearch';
import { useCardSearch } from '../lib/cardSearch';

const ACCOUNT_CLASS: Record<string, string> = { Joined: 'ok', Invited: 'info', 'Not invited': 'warn' };

export function CompanyPage() {
  const { companyId = '' } = useParams();
  const { session } = useAuth();
  const me = session?.user.id;
  const navigate = useNavigate();

  const [company, setCompany] = useState<Company | null>(null);
  const [members, setMembers] = useState<CompanyMember[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [types, setTypes] = useState<ProjectType[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const [c, m, r, p, t] = await Promise.all([
        api.company(companyId), api.members(companyId), api.roles(companyId), api.projects(companyId), api.projectTypes(companyId),
      ]);
      setCompany(c);
      setMembers(m);
      setRoles(r);
      setProjects(p);
      setTypes(t);
    } catch (e) {
      setError(errorText(e));
    }
    setLoaded(true);
  }, [companyId]);

  useEffect(() => { load(); }, [load]);

  const isAdmin = Boolean(company?.is_admin);

  const run: Run = async (fn, ok) => {
    setError(null);
    setNotice(null);
    try { await fn(); } catch (e) { setError(errorText(e)); return false; }
    if (ok) setNotice(ok);
    await load();
    return true;
  };

  // ---- Company details -----------------------------------------------------
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ name: '', description: '', budgeting_enabled: false, script_enabled: false, email_from_name: '', email_reply_to: '' });
  function startEdit() {
    setDraft({ name: company?.name ?? '', description: company?.description ?? '', budgeting_enabled: Boolean(company?.budgeting_enabled), script_enabled: Boolean(company?.script_enabled), email_from_name: company?.email_from_name ?? '', email_reply_to: company?.email_reply_to ?? '' });
    setEditing(true);
  }
  // A company just created opens its details form, to add a description.
  const location = useLocation();
  useEffect(() => {
    if (company && (location.state as { created?: boolean } | null)?.created) {
      startEdit();
      navigate(location.pathname, { replace: true, state: null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company]);
  async function saveCompany(e: FormEvent) {
    e.preventDefault();
    let replyTo: string | null;
    try { replyTo = emailOrThrow(draft.email_reply_to); } catch (err) { setError(errorText(err)); return; }
    const ok = await run(() => api.updateCompany(companyId, {
      name: draft.name.trim(), description: draft.description.trim() || null, budgeting_enabled: draft.budgeting_enabled, script_enabled: draft.script_enabled,
      email_from_name: draft.email_from_name.trim() || null, email_reply_to: replyTo,
    }));
    if (ok) setEditing(false);
  }
  async function deleteCompany() {
    if (!company) return;
    const typed = window.prompt(`This deletes ${company.name} and all of its projects, tasks and journals. Type the company name to confirm.`);
    if (typed?.trim() !== company.name) return;
    try { await api.deleteCompany(companyId); navigate('/'); } catch (e) { setError(errorText(e)); }
  }

  // ---- Projects ------------------------------------------------------------
  const [projectName, setProjectName] = useState('');
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  async function createProject(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const p = await api.createProject(companyId, { name: projectName.trim() });
      // The new project opens with its details form, to fill in the rest.
      navigate(`/projects/${p.id}`, { state: { created: true } });
    } catch (err) { setError(errorText(err)); }
  }
  const typeName = useMemo(() => new Map(types.map((t) => [t.id, t.name])), [types]);
  const projectRows = useMemo<ProjectRow[]>(() => projects.map((p) => ({
    id: p.id, name: p.name, type: p.project_type_id ? typeName.get(p.project_type_id) ?? '' : '', status: statusLabel(p.status), layout: layoutLabel(p.call_sheet_layout), phones: p.call_sheet_phones ? 'Yes' : 'No', logline: p.logline ?? '',
    start_date: p.start_date ?? '', end_date: p.end_date ?? '', description: p.description ?? '',
  })), [projects, typeName]);
  const projectOptions = useMemo(() => ({
    rowId: (r: ProjectRow) => r.id,
    toolbar: false, groupPanel: false, statusBar: false, readOnly: !isAdmin,
    emptyMessage: 'No projects yet',
    // Admins edit every field in place, so the name can't double as the link; Open is the link.
    columns: [
      ...(isAdmin ? [
        { field: 'open', header: '', width: 80, sortable: false, filter: false, render: ({ data }: { data: ProjectRow }) => gridLink('Open', `/projects/${data.id}`) },
        { field: 'name', header: 'Project', width: 220, editable: true },
      ] : [
        { field: 'name', header: 'Project', width: 240, render: ({ data }: { data: ProjectRow }) => gridLink(data.name, `/projects/${data.id}`) },
      ]),
      {
        field: 'type', header: 'Type', width: 150, editable: true, editor: 'select',
        editorOptions: [NO_TYPE, ...types.map((t) => t.name)],
        render: ({ value }: { value: string }) => {
          const html = value ? gridEsc(value) : '<span class="text-muted">None</span>';
          if (!isAdmin) return html;
          const t = value ? types.find((x) => x.name === value) : undefined;
          return gridDropdown(html, t ? { to: itemPath.projectType(companyId, t.id), title: `Open the ${t.name} project type` } : null);
        },
      },
      {
        field: 'status', header: 'Status', width: 160, editable: true, editor: 'select',
        editorOptions: PROJECT_STATUSES.map((x) => x.label),
        render: ({ value }: { value: string }) => (isAdmin ? gridDropdown(gridEsc(value)) : gridEsc(value)),
      },
      { field: 'start_date', header: 'Start', type: 'date', width: 120, editable: true },
      { field: 'end_date', header: 'End', type: 'date', width: 120, editable: true },
      { field: 'logline', header: 'Logline', width: 320, editable: true, editor: 'textarea' },
      {
        field: 'layout', header: 'Call sheet print', width: 160, editable: true, editor: 'select',
        editorOptions: CALL_SHEET_LAYOUTS.map((x) => x.label),
        render: ({ value }: { value: string }) => (isAdmin ? gridDropdown(gridEsc(value)) : gridEsc(value)),
      },
      {
        field: 'phones', header: 'Phones on call sheets', width: 170, editable: true, editor: 'select',
        editorOptions: ['Yes', 'No'],
        render: ({ value }: { value: string }) => (isAdmin ? gridDropdown(gridEsc(value)) : gridEsc(value)),
      },
      { field: 'description', header: 'Description', width: 320, editable: true, editor: 'textarea' },
    ],
  }), [isAdmin, types, companyId]);

  async function saveProjectCell(e: { data: ProjectRow; column: string; newValue: unknown }) {
    const v = e.newValue == null ? '' : String(e.newValue).trim();
    const b = e.column === 'name' ? (v ? { name: v } : null)
      : e.column === 'type' ? (v === NO_TYPE || !v ? { project_type_id: null } : types.some((t) => t.name === v) ? { project_type_id: types.find((t) => t.name === v)!.id } : null)
      : e.column === 'status' ? (statusValue(v) ? { status: statusValue(v) } : null)
      : e.column === 'layout' ? (layoutValue(v) ? { call_sheet_layout: layoutValue(v) } : null)
      : e.column === 'phones' ? (v === 'Yes' || v === 'No' ? { call_sheet_phones: v === 'Yes' } : null)
      : e.column === 'start_date' || e.column === 'end_date' || e.column === 'logline' || e.column === 'description'
        ? { [e.column]: v || null }
      : null;
    if (!b) { await load(); return; }
    await run(() => api.updateProject(e.data.id, b));
  }

  // ---- People --------------------------------------------------------------
  const [addOpen, setAddOpen] = useState(false);
  const [newPerson, setNewPerson] = useState({ email: '', name: '', phone: '', title: '', admin: false });
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  // A link such as ?open=<id> (from a project's team) opens that person's form;
  // ?person=<id> is the older form of the same link.
  const openPerson = (id: string) => { setSelectedId(id); setReveal({ id, n: Date.now() }); scrollToForm(id); };
  const isMember = (id: string) => members.some((m) => m.user_id === id);
  useOpenFromLink(isMember, openPerson);
  useOpenFromLink(isMember, openPerson, 'person');
  async function addPerson(e: FormEvent) {
    e.preventDefault();
    const email = newPerson.email.trim();
    const problem = emailProblem(email);
    if (problem) { setError(problem); return; }
    if (!confirmDiscard()) return;
    let result = '';
    let userId = '';
    const who = newPerson.name.trim() || email;
    const ok = await run(async () => {
      const r = await api.addMember(companyId, {
        email, name: newPerson.name.trim() || null, phone: phoneOrThrow(newPerson.phone),
        is_admin: newPerson.admin, title: newPerson.title.trim() || null,
      });
      result = r.result;
      userId = r.user_id;
    });
    if (ok) {
      setNotice(result === 'already_member' ? `${email} is already in this company.`
        : result === 'invited' ? `Added ${who}. They don't have an account yet, so send them an invite from their form. Pick their roles there too.`
        : `Added ${who}. Pick their roles in the form.`);
      setNewPerson({ email: '', name: '', phone: '', title: '', admin: false });
      // Open the person's form, to pick their roles.
      if (userId) { setSelectedId(userId); setReveal({ id: userId, n: Date.now() }); scrollToForm(userId); }
    }
  }

  // Cards every visit; Table is the switch.
  const [peopleView, setPeopleView] = useState<'cards' | 'table'>('cards');
  const peopleRows = useMemo<PersonRow[]>(() => members
    .map((m) => ({
      id: m.user_id, name: displayName(m.profile), nickname: m.profile.nickname ?? '', email: m.profile.email ?? '', phone: m.profile.phone ?? '',
      title: m.title ?? '', roles: roleNames(m.role_ids, roles), admin: m.is_admin,
      account: m.profile.has_account !== false ? 'Joined' : m.profile.invited_at ? 'Invited' : 'Not invited', pending: m.profile.has_account === false,
    }))
    .sort((a, b) => a.name.localeCompare(b.name)), [members, roles]);

  const peopleFs = useTableFullScreen('mp-company-people-full', {
    what: 'people', section: 'company.people', refresh: load,
    enter: () => { if (!confirmDiscard()) return false; setSelectedId(null); },
    ...(isAdmin ? { add: { label: 'Add person', onAdd: () => { peopleFs.setFull(false); setAddOpen(true); } } } : {}),
    keep: { selected: selectedId, select: (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); } },
  });
  const peopleOptions = useMemo(() => ({
    rowId: (r: PersonRow) => r.id,
    toolbar: { quickFilter: true }, searchPlaceholder: 'Search people', groupPanel: false, statusBar: false,
    toolbarButtons: peopleFs.toolbarButtons,
    selection: peopleFs.full ? null : 'single', rowClickSelection: true, readOnly: !isAdmin,
    // Admins change a person's name and phone; the email is their sign-in, which only
    // they change (on their profile). Someone without an account yet has no sign-in,
    // so an admin can correct their email.
    columns: [
      { field: 'name', header: 'Name', width: 210, editable: true, render: ({ value, data }: { value: string; data: PersonRow }) => gridPersonHtml(value, data?.id) },
      { field: 'nickname', header: 'Nickname', width: 130, editable: true, hidden: true },
      { field: 'title', header: 'Title', width: 170, editable: true, hidden: true },
      {
        field: 'roles', header: 'Company roles', width: 240, editable: true, filter: 'set', filterSplit: ',',
        tooltip: () => 'Role names separated by commas. Select the person to tick roles from the list.',
      },
      { field: 'phone', header: 'Phone', width: 140, editable: true },
      { field: 'email', header: 'Sign-in email', width: 240, flex: 1, minWidth: 220, editable: (r: PersonRow) => r.pending,
        tooltip: (r: PersonRow) => r.pending ? 'No account yet: double-tap to correct the email they\'ll sign up with.' : 'Their sign-in email. Only they can change it.' },
      { field: 'account', header: 'Sign-in', width: 120, filter: 'set',
        render: ({ value }: { value: string }) => (value ? `<span class="chip-status ${value === 'Joined' ? 'ok' : value === 'Invited' ? 'info' : ''}">${gridEsc(value)}</span>` : ''),
        tooltip: (r: PersonRow) => r.pending ? 'Added before signing up. They join when they sign up with this email.' : 'Signed up' },
      { field: 'admin', header: 'Admin', type: 'boolean', width: 90, editable: true },
    ],
  }), [isAdmin, peopleFs.full]); // eslint-disable-line react-hooks/exhaustive-deps

  async function savePersonCell(e: { data: PersonRow; column: string; newValue: unknown }) {
    const userId = e.data.id;
    if (e.column === 'title') {
      const v = String(e.newValue ?? '').trim();
      await run(() => api.updateMember(companyId, userId, { title: v || null }));
    } else if (e.column === 'name') {
      const v = String(e.newValue ?? '').trim();
      if (v) await run(() => api.updatePerson(userId, { full_name: v }));
      else await load();
    } else if (e.column === 'nickname') {
      const v = String(e.newValue ?? '').trim();
      await run(() => api.updatePerson(userId, { nickname: v || null }));
    } else if (e.column === 'email') {
      const v = String(e.newValue ?? '');
      await run(() => { const email = emailOrThrow(v); if (!email) throw new Error('An email is needed, so they can be invited'); return api.updatePerson(userId, { email }); });
    } else if (e.column === 'phone') {
      const v = String(e.newValue ?? '');
      await run(() => api.updatePerson(userId, { phone: phoneOrThrow(v) }));
    } else if (e.column === 'admin') {
      await run(() => api.updateMember(companyId, userId, { is_admin: Boolean(e.newValue) }));
    } else if (e.column === 'roles') {
      const { ids, unknown } = roleIdsFor(String(e.newValue ?? ''), roles);
      if (unknown.length) {
        setError(`There's no role called ${unknown.join(', ')}. Add it on the roles page first, or select the person to pick from the list.`);
        await load();
        return;
      }
      await run(() => api.setMemberRoles(companyId, userId, ids));
    } else await load();
  }

  const selected = members.find((m) => m.user_id === selectedId) ?? null;
  // The Cards view's search, shared with the table's: the row and the member's own details.
  const memberById = new Map(members.map((m) => [m.user_id, m]));
  const peopleSearch = useCardSearch('company.people', peopleRows, (r) => memberById.get(r.id));

  // The floating Add asks what to add: a project, a person, or (ProjectTypes adds it) a project type.
  const startProject = () => { setNewProjectOpen(true); goToAddForm(null, 'new-project-form'); };
  usePageAdds(loaded && isAdmin ? [
    { key: 'project', label: 'New project', menuLabel: 'Project', icon: 'movie', order: 10, go: startProject },
    { key: 'person', label: 'Add person', menuLabel: 'Person', sub: 'By email, with or without a login', icon: 'person_add', order: 20, go: () => { if (!confirmDiscard()) return; peopleFs.setFull(false); setAddOpen(true); goToAddForm(null, 'new-person-form'); } },
  ] : []);
  // Home's floating Add (New project) opens this page with ?new=project.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (!loaded || !isAdmin || params.get('new') !== 'project') return;
    const next = new URLSearchParams(params); next.delete('new');
    setParams(next, { replace: true, state: window.history.state?.usr });
    startProject();
  }, [loaded, isAdmin, params]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!loaded) return <p className="text-muted">Loading…</p>;
  if (!company) return <p>{error ?? "That company doesn't exist or you don't have access."} <Link to="/">Back to your projects</Link></p>;

  return (
    <section className="flex flex-col gap-6">

      {editing ? (
        <form className="card w-full max-w-2xl" onSubmit={saveCompany}>
          <label className="label">Company name<input className="field" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required /></label>
          <label className="label">Description<textarea className="field" rows={3} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
          <label className="flex min-h-11 items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={draft.budgeting_enabled} onChange={(e) => setDraft({ ...draft, budgeting_enabled: e.target.checked })} />
            <span>Use budgeting
              <span className="hint block">Each project then turns it on in its own details. Turning it off hides every project's budget but keeps it.</span>
            </span>
          </label>
          <label className="flex min-h-11 items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={draft.script_enabled} onChange={(e) => setDraft({ ...draft, script_enabled: e.target.checked })} />
            <span>Use script import
              <span className="hint block">Import a project's script and build its scenes and characters from it. Each project then turns it on in its own details. Turning it off hides every project's script but keeps it.</span>
            </span>
          </label>
          <Section id="company.emails" level="h4" title="Emails" summary={draft.email_from_name.trim() || draft.email_reply_to.trim() ? 'Set' : 'App defaults'}>
            <p className="hint m-0">How invites, call sheets and task summaries sent from the app look for this company. They still go out from the app's email address.</p>
            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <label className="label">Send emails as<input className="field" value={draft.email_from_name} maxLength={80} placeholder={`e.g. ${company.name}`} onChange={(e) => setDraft({ ...draft, email_from_name: e.target.value })} />
                <span className="hint">Shown as "Dana Lee via {draft.email_from_name.trim() || 'Movie Production'}". Leave empty for Movie Production.</span></label>
              <label className="label">Replies go to<input className="field" type="email" value={draft.email_reply_to} placeholder="e.g. office@yourcompany.com" autoComplete="off" onChange={(e) => setDraft({ ...draft, email_reply_to: e.target.value })} />
                <span className="hint">Leave empty to send replies to whoever sent the email.</span></label>
            </div>
          </Section>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <button type="submit" className="btn">Save</button>
            <button type="button" className="btn btn-secondary" onClick={() => setEditing(false)}>Cancel</button>
            <button type="button" className="btn btn-danger sm:ml-auto" onClick={deleteCompany}>Delete company</button>
          </div>
        </form>
      ) : (
        <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1>{company.name}</h1>
            <p className="page-sub mt-1">{[company.description, `${projects.length} ${projects.length === 1 ? 'project' : 'projects'}`, `${members.length} people`, isAdmin ? 'you are an admin' : ''].filter(Boolean).join(' · ')}</p>
          </div>
          {isAdmin && (
            <div className="flex shrink-0 flex-wrap gap-2">
              <button className="btn btn-tonal gap-2 !w-auto" onClick={startEdit}><Icon name="edit" size={18} />Edit company</button>
            </div>
          )}
        </header>
      )}
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}

      {/* The company's projects as cards, then its people (Material design: no section headings). */}
      {projects.length > 0 && (
        <div className="project-cards">
          {projects.map((p) => <ProjectCard key={p.id} project={p} typeName={types.find((t) => t.id === p.project_type_id)?.name} />)}
        </div>
      )}
      {isAdmin && (newProjectOpen || !projects.length) && (
        <form id="new-project-form" className="card flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={createProject}>
          <label className="label min-w-0 flex-1">New project
            <input id="new-project-name" className="field" placeholder="Project name" value={projectName} onChange={(e) => setProjectName(e.target.value)} required />
          </label>
          <button type="submit" className="btn sm:w-auto">Create project</button>
          {projects.length > 0 && <button type="button" className="btn btn-secondary sm:w-auto" onClick={() => { setNewProjectOpen(false); setProjectName(''); }}>Cancel</button>}
        </form>
      )}
      {!isAdmin && <p className="hint">You see the projects you're assigned to. Company admins see all of them.</p>}

      <div className="flex flex-col gap-2" data-pin-scope aria-label="People">
        {isAdmin && addOpen && (
          <form id="new-person-form" className="card grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-x-4" onSubmit={addPerson}>
            <div className="md:col-span-2"><FormTitle onClose={() => setAddOpen(false)}>Add person</FormTitle></div>
            <label className="label">Email
              <input className="field" type="email" value={newPerson.email}
                onChange={(e) => setNewPerson({ ...newPerson, email: e.target.value })} required />
            </label>
            <label className="label">Name (if they haven't signed up)
              <input className="field" value={newPerson.name} maxLength={120}
                onChange={(e) => setNewPerson({ ...newPerson, name: e.target.value })} />
            </label>
            <label className="label">Phone (optional)
              <input className="field" type="tel" value={newPerson.phone} maxLength={40}
                onChange={(e) => setNewPerson({ ...newPerson, phone: e.target.value })} onBlur={() => setNewPerson((n) => ({ ...n, phone: formatPhone(n.phone) }))} />
            </label>
            <label className="label">Title (optional)
              <input className="field" value={newPerson.title}
                onChange={(e) => setNewPerson({ ...newPerson, title: e.target.value })} />
            </label>
            <label className="check-field md:col-span-2 sm:self-start">
              <input type="checkbox" checked={newPerson.admin}
                onChange={(e) => setNewPerson({ ...newPerson, admin: e.target.checked })} />
              Make admin
            </label>
            <div className="flex flex-col gap-2 sm:flex-row md:col-span-2">
              <button type="submit" className="btn sm:w-auto" data-pin>Add person</button>
              <button type="button" className="btn btn-secondary sm:w-auto" onClick={() => setAddOpen(false)}>Cancel</button>
            </div>
          </form>
        )}
        {isAdmin && addOpen && <p className="hint">Add someone by email. If they haven't signed up yet, add their name too: they're added now, you can give them tasks, and they join automatically when they sign up with that email. Their form has an invite you can send.</p>}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          {peopleRows.length > 0 && <CardsOrTable label="Show people as" value={peopleView} onChange={setPeopleView} />}
          {peopleRows.length > 0 && peopleView === 'table' && (
            <TableHint className="m-0" more={isAdmin ? 'Double-tap (or double-click) a title or roles cell to type a change.' : undefined}>
              Select a person to see their details{isAdmin ? ' and change their roles' : ''}.
            </TableHint>
          )}
        </div>
        {/* The form opens under the table, which keeps the full width. */}
        <div className="flex flex-col gap-4">
          {peopleView === 'cards' && !peopleFs.full && peopleRows.length > 0 && (
            <CardSearch text={peopleSearch.text} onChange={peopleSearch.setText} shown={peopleSearch.shown.length} total={peopleRows.length} what="people" placeholder="Search people" className="mt-2" />
          )}
          {peopleView === 'cards' && !peopleFs.full && peopleSearch.shown.length > 0 && (
            <div className="char-cards">
              {peopleSearch.shown.map((r) => (
                <button key={r.id} type="button" className={`card char-card ${selectedId === r.id ? 'on' : ''}`} aria-pressed={selectedId === r.id}
                  onClick={() => { if (selectedId !== r.id && confirmDiscard()) setSelectedId(r.id); }}>
                  <span className="top">
                    <Avatar id={r.id} name={r.name} className="avatar-lg" />
                    <span className="min-w-0"><b>{r.name}{r.id === me ? ' (you)' : ''}</b>
                      <small>{[r.title, r.roles].filter(Boolean).join(' · ') || 'No role yet'}</small></span>
                  </span>
                  <span className="stats">
                    {r.phone && <span className="inline-flex items-center gap-1"><Icon name="call" size={16} />{r.phone}</span>}
                    {r.email && <span className="inline-flex min-w-0 items-center gap-1 break-all"><Icon name="mail" size={16} />{r.email}</span>}
                    {r.admin && <span className="chip-status info">Admin</span>}
                    <span className={`chip-status ${ACCOUNT_CLASS[r.account] ?? ''}`}>{r.account}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
          {(peopleView === 'table' || peopleFs.full) && <FullScreenTable fs={peopleFs} title="People" summary={`${peopleRows.length} people`} messages={error && <p className="error">{error}</p>}>
            {(t) => (
              <LatticeGrid
                stateId="company.people"
                searchKey="company.people"
                options={peopleOptions}
                rows={peopleRows}
                reveal={reveal}
                columnsTarget={t.columnsTarget}
                height={t.height ?? gridHeight(130, peopleRows.length, 560)}
                on={{ selectionChanged: (rows: PersonRow[]) => { const id = rows[0]?.id ?? null; if (id !== selectedId && confirmDiscard()) setSelectedId(id); }, cellValueChanged: savePersonCell }}
              />
            )}
          </FullScreenTable>}
          {selected && !peopleFs.full && (
            <MemberPanel
              key={selected.user_id}
              companyId={companyId}
              companyName={company?.name ?? ''}
              member={selected}
              roles={roles}
              isAdmin={isAdmin}
              isMe={selected.user_id === me}
              run={run}
              onRemoved={() => { setSelectedId(null); if (selected.user_id === me) navigate('/'); }}
              onClose={() => { if (confirmDiscard()) setSelectedId(null); }}
            />
          )}
        </div>
      </div>

      {isAdmin && <ProjectTypes companyId={companyId} types={types} reload={load} />}

      {/* Every project's details in a table, to change them in place. */}
      <Section id="company.projects" title="All projects" summary={projectRows.length} defaultCollapsed>
        {isAdmin && projectRows.length > 0 && <TableHint>Double-tap (or double-click) a cell to change it, or tap a type or status to pick one.</TableHint>}
        <LatticeGrid stateId="company.projects" options={projectOptions} rows={projectRows} height={gridHeight(80, projectRows.length, 320)}
          on={{ cellValueChanged: saveProjectCell }} />
      </Section>
    </section>
  );
}

function MemberPanel({ companyId, companyName, member, roles, isAdmin, isMe, run, onRemoved, onClose }: {
  companyId: string; companyName: string; member: CompanyMember; roles: Role[]; isAdmin: boolean; isMe: boolean; run: Run; onRemoved: () => void; onClose: () => void;
}) {
  const name = displayName(member.profile);
  const pending = member.profile.has_account === false;
  const roleIds = new Set(member.role_ids);
  // Name, phone, title, admin and roles are held until Save.
  const initial = useMemo(() => ({
    name: member.profile.full_name ?? '', nickname: member.profile.nickname ?? '', phone: member.profile.phone ?? '',
    email: member.profile.email ?? '', title: member.title ?? '', admin: member.is_admin, roles: [...member.role_ids].sort(),
  }), [member]);
  const [draft, setDraft] = useState(initial);
  const profileChanged = draft.name.trim() !== initial.name || draft.nickname.trim() !== initial.nickname || draft.phone.trim() !== initial.phone
    || (pending && draft.email.trim().toLowerCase() !== initial.email);
  const titleChanged = draft.title.trim() !== initial.title || draft.admin !== initial.admin;
  const rolesChanged = draft.roles.join() !== initial.roles.join();
  const changed = profileChanged || titleChanged || rolesChanged;
  useUnsaved(changed);
  useFollowSaved(initial, draft, () => setDraft(initial));

  const toggleRole = (roleId: string, on: boolean) => setDraft((d) => ({
    ...d, roles: (on ? [...d.roles, roleId] : d.roles.filter((r) => r !== roleId)).sort(),
  }));

  async function save(e: FormEvent) {
    e.preventDefault();
    const ok = await run(async () => {
      if (profileChanged) {
        await api.updatePerson(member.user_id, {
          ...(draft.name.trim() ? { full_name: draft.name.trim() } : {}), nickname: draft.nickname.trim() || null, phone: phoneOrThrow(draft.phone),
          ...(pending && draft.email.trim().toLowerCase() !== initial.email ? { email: emailOrThrow(draft.email) ?? '' } : {}),
        });
      }
      if (titleChanged) await api.updateMember(companyId, member.user_id, { title: draft.title.trim() || null, is_admin: draft.admin });
      if (rolesChanged) await api.setMemberRoles(companyId, member.user_id, draft.roles);
    }, `Saved ${name}.`);
    if (ok) setDraft((d) => ({ ...d, name: d.name.trim(), nickname: d.nickname.trim(), phone: formatPhone(d.phone), email: d.email.trim().toLowerCase(), title: d.title.trim() }));
  }

  async function remove() {
    const msg = isMe ? 'Leave this company? You will lose access to its projects.'
      : `Remove ${name} from the company? They will also be removed from its projects.`;
    if (!window.confirm(msg)) return;
    if (await run(() => api.removeMember(companyId, member.user_id), isMe ? undefined : `Removed ${name}.`)) onRemoved();
  }

  return (
    <aside data-pin-scope data-form-for={member.user_id} data-form-label={name} className="card gap-2">
      <FormTitle onClose={onClose}>{name}{member.profile.nickname ? <span className="font-normal text-muted"> ({member.profile.nickname})</span> : null}</FormTitle>
      <p className="hint mt-2">
        {member.profile.email && <a href={`mailto:${member.profile.email}`}>{member.profile.email}</a>}
        {member.profile.phone ? <><br /><a href={`tel:${member.profile.phone.replace(/[^\d+]/g, '')}`}>{member.profile.phone}</a></> : null}
      </p>
      {pending ? (
        <InviteButtons info={{ name, email: member.profile.email ?? '', company: companyName }} sentFor={{ company_id: companyId }} />
      ) : (
        <p className="hint">
          {isMe
            ? <>Your sign-in email is changed on <Link to="/profile">your profile</Link>.</>
            : <>The email is {name}'s sign-in, so only they can change it, on their profile.</>}
        </p>
      )}
      {isAdmin ? (
        <>
          <form className="flex flex-col gap-2" onSubmit={save}>
            <label className="label">Name
              <input className="field" value={draft.name} required={!!initial.name} maxLength={120} autoComplete="off" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </label>
            {pending && (
              <label className="label">Email <span className="text-muted">(they'll sign up with this)</span>
                <input className="field" type="email" value={draft.email} required maxLength={254} autoComplete="off" onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
              </label>
            )}
            <label className="label">Nickname
              <input className="field" value={draft.nickname} maxLength={60} autoComplete="off" placeholder="Optional, e.g. Avi" onChange={(e) => setDraft({ ...draft, nickname: e.target.value })} />
            </label>
            <label className="label">Phone
              <input className="field" type="tel" value={draft.phone} maxLength={40} autoComplete="off" placeholder="Optional, e.g. 404-555-0123" onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                onBlur={() => setDraft((d) => ({ ...d, phone: formatPhone(d.phone) }))} />
            </label>
            <label className="label">Title
              <input className="field" placeholder="e.g. Line producer" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
            </label>
            <label className="check">
              <input type="checkbox" checked={draft.admin} onChange={(e) => setDraft({ ...draft, admin: e.target.checked })} />
              Company admin
            </label>
            <Section id="company.person.roles" title="Company roles" level="h4" summary={draft.roles.length ? `${draft.roles.length} picked` : 'None'}>
              <RolePicker id="company.person.roles" roles={roles} selected={new Set(draft.roles)} onToggle={toggleRole} />
            </Section>
            <div className="flex gap-2">
              <button type="submit" className="btn flex-1" disabled={!changed} data-pin="2">Save</button>
              <button type="button" className="btn btn-secondary" disabled={!changed} onClick={() => setDraft(initial)}>Undo changes</button>
            </div>
            {changed && <p className="hint">Unsaved changes.</p>}
          </form>
          <PersonContacts userId={member.user_id} name={name} canEdit />
          <ItemHistory companyId={companyId} kind="person" id={member.user_id} refresh={`${member.title}${member.is_admin}${member.role_ids.join()}${member.profile.full_name}${member.profile.phone}${member.profile.nickname}`} />
          <button className="btn btn-danger" onClick={remove}>{isMe ? 'Leave company' : 'Remove from company'}</button>
        </>
      ) : (
        <>
          {member.title && <p>{member.title}</p>}
          <p>{roleNames(roleIds, roles) || <span className="text-muted">No company roles</span>}</p>
          <PersonContacts userId={member.user_id} name={name} canEdit={isMe} />
          {isMe && <button className="btn btn-danger" onClick={remove}>Leave company</button>}
        </>
      )}
    </aside>
  );
}
