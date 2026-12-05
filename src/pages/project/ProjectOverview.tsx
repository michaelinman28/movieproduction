import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { PhaseTimeline, UpNext } from './OverviewTop';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Section, openSection } from '../../components/Section';
import { scrollToForm } from '../../lib/reveal';
import { TaskTree } from '../../components/TaskTree';
import { ProjectLocations } from '../../components/ProjectLocations';
import { api, type CallSheetLayout, type JournalEntry, type Location, type ProjectType, type Scene, type ShootDay, type Task } from '../../lib/api';
import { OpenLink } from '../../components/OpenLink';
import { CALL_SHEET_LAYOUTS, PROJECT_STATUSES, clockLabel, dateRange, displayName, dueWhen, errorText, isOverdue, minutesLabel, pagesLabel } from '../../lib/format';
import type { ProjectStatus } from '../../lib/database.types';
import { useUnsaved } from '../../lib/unsaved';
import { itemPath } from '../../lib/links';
import { showBudget, useProject } from './ProjectLayout';
import { budgetTotals, money } from '../../lib/budgetMath';
import { cashSummary } from '../../lib/moneyIn';
import { today as todayIso } from '../../lib/spending';
import { audienceFor, entryName, plainText } from '../../lib/journal';
import { useAuth } from '../../lib/auth';
import { ForYou, GettingStarted } from './OverviewForYou';

/** 'YYYY-MM-DD' to e.g. 'Mon, Nov 23'. */
const shortDate = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }); };

/** The project's details (editable by admins) and a summary of each area. */
export function ProjectOverview() {
  const { project, projectId, isAdmin, team, locations, reload } = useProject();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [scenes, setScenes] = useState<Scene[] | null>(null);
  const [journal, setJournal] = useState<JournalEntry[] | null>(null);
  const me = useAuth().session?.user.id;
  const [days, setDays] = useState<ShootDay[] | null>(null);
  const [types, setTypes] = useState<ProjectType[]>([]);
  useEffect(() => { api.projectTypes(project.company_id).then(setTypes, () => setTypes([])); }, [project.company_id]);
  useEffect(() => {
    api.tasks(projectId).then(setTasks, () => setTasks([]));
    api.scenes(projectId).then(setScenes, () => setScenes([]));
    api.shootDays(projectId).then(setDays, () => setDays([]));
    api.journal(projectId, { limit: 5 }).then(setJournal, () => setJournal([]));
  }, [projectId]);
  // The budget at a glance, for people who can see it: the baseline version (or the first).
  const seesBudget = showBudget(project);
  const [budget, setBudget] = useState<{ name: string; baseline: boolean; currency: string; estimate: number; actual: number } | null | undefined>(undefined);
  useEffect(() => {
    if (!seesBudget) { setBudget(undefined); return; }
    let live = true;
    (async () => {
      const b = await api.budget(projectId);
      const v = b.versions.find((x) => x.is_baseline) ?? b.versions[0];
      if (!v) { if (live) setBudget(null); return; }
      const d = await api.budgetVersion(v.id);
      const t = budgetTotals({ sections: b.sections, accounts: b.accounts, lines: d.lines, globals: d.globals, markups: d.markups, shootDays: b.shoot_days });
      if (live) setBudget({ name: v.name, baseline: v.is_baseline, currency: v.currency, estimate: t.grandTotal, actual: t.actualTotal });
    })().catch(() => { if (live) setBudget(null); });
    return () => { live = false; };
  }, [projectId, seesBudget]);

  // Money in at a glance, for the same people as the Money in page (viewers get totals only:
  // money_in_flow never names a source).
  const [cash, setCash] = useState<{ onHand: number; free: number; soon: number; overdue: number; later: number } | null | undefined>(undefined);
  useEffect(() => {
    if (!seesBudget) { setCash(undefined); return; }
    let live = true;
    api.moneyIn(projectId).then((m) => {
      if (!live) return;
      const s = cashSummary(m.flow);
      const now = todayIso();
      const [y, mo, d] = now.split('-').map(Number);
      const in30 = new Date(Date.UTC(y, mo - 1, d + 30)).toISOString().slice(0, 10);
      const exp = m.flow.filter((f) => f.kind === 'expected' && f.on_date);
      const sum = (ok: (on: string) => boolean) => exp.filter((f) => ok(f.on_date!)).reduce((n, f) => n + Number(f.amount), 0);
      setCash({ onHand: s.onHand, free: s.free, overdue: sum((on) => on < now), soon: sum((on) => on >= now && on <= in30), later: s.expectedDated + s.expectedUndated });
    }, () => { if (live) setCash(null); });
    return () => { live = false; };
  }, [projectId, seesBudget]);

  // ---- Details form (held until Save) ---------------------------------------
  const initial = useMemo(() => ({
    name: project.name, logline: project.logline ?? '', description: project.description ?? '',
    status: project.status as ProjectStatus, project_type_id: project.project_type_id ?? '', start_date: project.start_date ?? '', end_date: project.end_date ?? '',
    call_sheet_layout: (project.call_sheet_layout ?? 'modern') as CallSheetLayout,
    call_sheet_phones: Boolean(project.call_sheet_phones),
    budgeting_enabled: Boolean(project.budgeting_enabled),
    script_enabled: Boolean(project.script_enabled),
  }), [project]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(initial);
  const changed = editing && (Object.keys(initial) as (keyof typeof initial)[]).some((k) => draft[k] !== initial[k]);
  useUnsaved(changed);
  function startEdit() { setDraft(initial); setEditing(true); }
  // Getting started's "Add a logline and dates": open Edit project and bring it into view.
  function editFromSteps() {
    openSection('project.details');
    if (!editing) startEdit();
    scrollToForm(projectId);
  }
  // A project just created opens its details form, to fill in the rest.
  useEffect(() => {
    if ((location.state as { created?: boolean } | null)?.created) {
      startEdit();
      navigate(location.pathname, { replace: true, state: null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function saveDetails(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await api.updateProject(projectId, {
        name: draft.name.trim(), logline: draft.logline.trim() || null, description: draft.description.trim() || null,
        status: draft.status, start_date: draft.start_date || null, end_date: draft.end_date || null,
        call_sheet_layout: draft.call_sheet_layout, call_sheet_phones: draft.call_sheet_phones,
        budgeting_enabled: draft.budgeting_enabled, script_enabled: draft.script_enabled,
        ...(draft.project_type_id !== initial.project_type_id ? { project_type_id: draft.project_type_id || null } : {}),
      });
    } catch (err) { setError(errorText(err)); return; }
    setEditing(false);
    setNotice('Project saved.');
    await reload();
  }
  async function deleteProject() {
    if (!window.confirm(`Delete ${project.name}? Its tasks and journal are deleted too.`)) return;
    try { await api.deleteProject(projectId); navigate(`/companies/${project.company_id}`); } catch (err) { setError(errorText(err)); }
  }

  const typeName = types.find((t) => t.id === project.project_type_id)?.name ?? '';

  // ---- At a glance ------------------------------------------------------------
  const base = `/projects/${projectId}`;
  const open = tasks?.filter((t) => t.status !== 'done') ?? [];
  const late = open.filter(isOverdue);
  const upcoming = open.filter((t) => t.due_date && !isOverdue(t))
    .sort((a, b) => (a.due_date! + (a.due_time ?? '')).localeCompare(b.due_date! + (b.due_time ?? ''))).slice(0, 5);
  const inUse = locations.filter((l) => l.status !== 'not_using');
  const confirmed = locations.filter((l) => l.status === 'confirmed').length;
  const shotCount = scenes?.reduce((n, sc) => n + sc.shots, 0) ?? 0;
  const shotsDone = scenes?.reduce((n, sc) => n + sc.shots_done, 0) ?? 0;
  const scenesShot = scenes?.filter((sc) => sc.status === 'shot').length ?? 0;
  const liveScenes = scenes?.filter((sc) => sc.status !== 'omitted').length ?? 0;
  const today = localToday();
  const daysAhead = days?.filter((d) => d.shoot_date >= today).sort((a, b) => a.shoot_date.localeCompare(b.shoot_date)) ?? [];
  const nextDay = daysAhead[0];

  return (
    <>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}

      {isAdmin && (
        <GettingStarted projectId={projectId} onEditDetails={editFromSteps} hasDetails={!!(project.logline || project.start_date)} teamSize={team.length}
          tasks={tasks} scenes={scenes} days={days} locations={locations}
          budget={seesBudget ? (budget === undefined ? true : !!budget) : undefined} />
      )}
      {nextDay && (
        <UpNext day={nextDay} scenes={scenes ?? []} projectId={projectId}
          places={nextDay.location_ids.map((id) => locations.find((l) => l.id === id)).filter((l): l is Location => !!l)} />
      )}
      <PhaseTimeline project={project} isAdmin={isAdmin} />

      <Section id="project.glance" title="At a glance">
        <div className="glance-grid">
          <Link to={`${base}/tasks`} className="card card-link gap-1 text-fg no-underline hover:border-accent">
            <span className="text-sm font-semibold text-muted">Tasks</span>
            {tasks === null ? <span className="text-muted">Loading…</span> : (
              <>
                <span className="text-2xl font-bold">{open.length} open</span>
                <span className={late.length ? 'task-overdue' : 'hint'}>{late.length ? `${late.length} overdue` : 'Nothing overdue'}</span>
              </>
            )}
          </Link>
          <Link to={`${base}/scenes`} className="card card-link gap-1 text-fg no-underline hover:border-accent">
            <span className="text-sm font-semibold text-muted">Scenes</span>
            {scenes === null ? <span className="text-muted">Loading…</span> : (
              <>
                <span className="text-2xl font-bold">{liveScenes} {liveScenes === 1 ? 'scene' : 'scenes'}</span>
                <span className="hint">{scenes.length ? `${scenesShot} shot, ${shotsDone} of ${shotCount} shots done` : 'No scenes yet'}</span>
              </>
            )}
          </Link>
          <Link to={nextDay ? `${base}/shoot-days/${nextDay.id}` : `${base}/shoot-days`} className="card card-link gap-1 text-fg no-underline hover:border-accent">
            <span className="text-sm font-semibold text-muted">Shoot days</span>
            {days === null ? <span className="text-muted">Loading…</span> : (
              <>
                <span className="text-2xl font-bold">{days.length} {days.length === 1 ? 'day' : 'days'}</span>
                <span className="hint">{nextDay ? `Next: ${shortDate(nextDay.shoot_date)}${nextDay.shoot_date === today ? ' (today)' : ''}` : days.length ? 'No shoot days ahead' : 'None planned yet'}</span>
              </>
            )}
          </Link>
          <Link to={`${base}/locations`} className="card card-link gap-1 text-fg no-underline hover:border-accent">
            <span className="text-sm font-semibold text-muted">Locations</span>
            <span className="text-2xl font-bold">{inUse.length} in use</span>
            <span className="hint">{confirmed} confirmed</span>
          </Link>
          {seesBudget && (
            <Link to={`${base}/budget`} className="card card-link gap-1 text-fg no-underline hover:border-accent">
              <span className="text-sm font-semibold text-muted">Budget</span>
              {budget === undefined ? <span className="text-muted">Loading…</span> : budget === null ? (
                <>
                  <span className="text-2xl font-bold">Not started</span>
                  <span className="hint">Start a budget on the Budget page</span>
                </>
              ) : (
                <>
                  <span className="text-2xl font-bold">{money(budget.estimate, budget.currency)}</span>
                  <span className={budget.actual > budget.estimate ? 'budget-over' : 'hint'}>
                    {money(budget.actual, budget.currency)} spent{budget.estimate ? ` (${Math.round((budget.actual / budget.estimate) * 100)}%)` : ''}
                    {budget.actual > budget.estimate ? `, ${money(budget.actual - budget.estimate, budget.currency)} over` : `, ${money(budget.estimate - budget.actual, budget.currency)} left`}
                  </span>
                  <span className="hint">{budget.name}{budget.baseline ? ' (baseline)' : ''}</span>
                </>
              )}
            </Link>
          )}
          {seesBudget && (
            <Link to={`${base}/money-in`} className="card card-link gap-1 text-fg no-underline hover:border-accent">
              <span className="text-sm font-semibold text-muted">Money in</span>
              {cash === undefined ? <span className="text-muted">Loading…</span> : cash === null ? <span className="hint">Couldn't load the cash position</span> : (
                <>
                  <span className={`text-2xl font-bold ${cash.onHand < 0 ? 'budget-over' : ''}`}>{money(cash.onHand)} on hand</span>
                  <span className={cash.free < 0 ? 'budget-over' : 'hint'}>{money(cash.free)} free after bills and open POs</span>
                  <span className="hint">
                    {cash.overdue ? <span className="task-overdue">{money(cash.overdue)} overdue, </span> : null}{cash.soon ? `${money(cash.soon)} due in the next 30 days` : cash.later ? `${money(cash.later)} still expected` : 'Nothing more expected'}
                  </span>
                </>
              )}
            </Link>
          )}
          <Link to={`${base}/team`} className="card card-link gap-1 text-fg no-underline hover:border-accent">
            <span className="text-sm font-semibold text-muted">Team</span>
            <span className="text-2xl font-bold">{team.length} {team.length === 1 ? 'person' : 'people'}</span>
            <span className="hint">See who's on the project</span>
          </Link>
        </div>
      </Section>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <div className="card"><ForYou me={me} projectId={projectId} tasks={tasks} daysAhead={daysAhead} locations={locations} /></div>
        <div className="card">
          <Section id="project.upcoming" title="This week and after" summary={upcoming.length ? `next ${upcoming.length}` : undefined}>
            {upcoming.length ? (
              <ul className="flex flex-col">
                {upcoming.map((t) => (
                  <li key={t.id} className="border-b border-line last:border-b-0">
                    <Link to={itemPath.task(projectId, t.id)} className="flex min-h-11 items-center gap-3 text-fg no-underline hover:text-accent">
                      <span className="w-32 shrink-0 text-sm text-muted">{shortDate(t.due_date!)}{dueWhen(t) ? `, ${dueWhen(t)}` : ''}</span>
                      <span className="min-w-0 flex-1 truncate">{t.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="hint">No tasks with a due date coming up.</p>}
            <Link to={`${base}/tasks`} className="btn-link self-start">All tasks</Link>
          </Section>
        </div>
      </div>


      <Section id="project.details" title="Details">
        {editing ? (
          <form className="card w-full max-w-2xl" onSubmit={saveDetails} data-form-for={projectId}>
            <label className="label">Project name<input className="field" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required /></label>
            <label className="label">Logline<input className="field" value={draft.logline} onChange={(e) => setDraft({ ...draft, logline: e.target.value })} /></label>
            <label className="label">Description<textarea className="field" rows={3} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="label">Type
                <select className="field" value={draft.project_type_id} onChange={(e) => setDraft({ ...draft, project_type_id: e.target.value })}>
                  <option value="">No type</option>
                  {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  {/* A type deleted while the form is open still shows until Save. */}
                  {draft.project_type_id && !types.some((t) => t.id === draft.project_type_id) && <option value={draft.project_type_id}>(deleted type)</option>}
                </select>
                {(() => {
                  const t = types.find((x) => x.id === draft.project_type_id);
                  return t ? <OpenLink to={itemPath.projectType(project.company_id, t.id)}>Open the {t.name} project type</OpenLink> : null;
                })()}
                <span className="hint">Add or rename types under Project types on the company page.</span>
              </label>
              <label className="label">Status
                <select className="field" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as ProjectStatus })}>
                  {PROJECT_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </label>
              <label className="label">Start date<input className="field" type="date" value={draft.start_date} onChange={(e) => setDraft({ ...draft, start_date: e.target.value })} /></label>
              <label className="label">End date<input className="field" type="date" value={draft.end_date} min={draft.start_date || undefined} onChange={(e) => setDraft({ ...draft, end_date: e.target.value })} /></label>
            </div>
            <label className="label">Call sheet print
              <select className="field" value={draft.call_sheet_layout} onChange={(e) => setDraft({ ...draft, call_sheet_layout: e.target.value as CallSheetLayout })}>
                {CALL_SHEET_LAYOUTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
              <span className="hint">Modern has the full header and cards (usually two pages). One page fits the whole day on one sheet. Both gives a print button for each.</span>
            </label>
            <label className="flex min-h-11 items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={draft.call_sheet_phones} onChange={(e) => setDraft({ ...draft, call_sheet_phones: e.target.checked })} />
              <span>Show phone numbers on all call sheets
                <span className="hint block">On the project's call sheet, everyone's personal link (My call adds Key contacts with their phones), the shared link, and both printed layouts.</span>
              </span>
            </label>
            {project.company.budgeting_enabled ? (
              <label className="flex min-h-11 items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={draft.budgeting_enabled} onChange={(e) => setDraft({ ...draft, budgeting_enabled: e.target.checked })} />
                <span>Use budgeting
                  <span className="hint block">Adds a Budget page for company admins and the people you give access. Turning it off hides the budget but keeps it.</span>
                </span>
              </label>
            ) : (
              <p className="hint m-0">Budgeting is off for {project.company.name}. A company admin can turn it on in the company's details.</p>
            )}
            {project.company.script_enabled ? (
              <label className="flex min-h-11 items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={draft.script_enabled} onChange={(e) => setDraft({ ...draft, script_enabled: e.target.checked })} />
                <span>Use script import
                  <span className="hint block">Adds a Script page for company admins and crew: import the script and build the scenes and characters from it. Turning it off hides the script but keeps it.</span>
                </span>
              </label>
            ) : (
              <p className="hint m-0">Script import is off for {project.company.name}. A company admin can turn it on in the company's details.</p>
            )}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <button type="submit" className="btn" disabled={!changed} data-pin="2">Save</button>
              <button type="button" className="btn btn-secondary" data-form-close onClick={() => setEditing(false)}>Cancel</button>
              <button type="button" className="btn btn-danger sm:ml-auto" onClick={deleteProject}>Delete project</button>
            </div>
            {changed && <p className="hint">Unsaved changes.</p>}
          </form>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex flex-col gap-2">
              {project.logline ? <p className="m-0 italic">{project.logline}</p> : <p className="hint m-0">No logline yet.</p>}
              {(typeName || project.start_date) && (
                <p className="hint m-0">{[typeName, project.start_date ? dateRange(project.start_date, project.end_date) : ''].filter(Boolean).join(' · ')}</p>
              )}
              {project.description && <p className="m-0">{project.description}</p>}
            </div>
            {isAdmin && <button className="btn btn-secondary sm:w-auto" onClick={startEdit}>Edit project</button>}
          </div>
        )}
      </Section>

      <Section id="project.scenes" title="Scenes and shots" summary={scenes?.length ? `${shotsDone} of ${shotCount} shots done` : undefined}>
        {scenes === null ? <p className="hint">Loading…</p> : scenes.length ? <ScenesSummary scenes={scenes} /> : <p className="hint">No scenes yet. Add them on the Scenes page to build shot lists.</p>}
        <Link to={`${base}/scenes`} className="btn-link self-start">All scenes</Link>
      </Section>

      <Section id="project.shootdays" title="Shoot days" summary={days?.length ? `${daysAhead.length} ahead of ${days.length}` : undefined}>
        {days === null ? <p className="hint">Loading…</p> : !days.length ? <p className="hint">No shoot days yet. Plan them on the Shoot days page.</p> : (
          <>
            {nextDay ? <NextShootDay day={nextDay} today={today} base={base} projectId={projectId} scenes={scenes ?? []}
              places={nextDay.location_ids.map((id) => locations.find((l) => l.id === id)).filter((l): l is Location => !!l)} />
              : <p className="hint">All {days.length} shoot days are behind you.</p>}
            {daysAhead.length > 1 && (
              <ul className="flex flex-col">
                {daysAhead.slice(1, 6).map((d) => (
                  <li key={d.id} className="border-b border-line last:border-b-0">
                    <Link to={`${base}/shoot-days/${d.id}`} className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 py-2 text-fg no-underline hover:text-accent">
                      <span className="flex min-w-0 basis-full items-baseline gap-3 sm:flex-1 sm:basis-auto">
                        <span className="w-24 shrink-0 text-sm text-muted sm:w-28">{shortDate(d.shoot_date)}</span>
                        <span className="min-w-0 flex-1 truncate">Day {d.day_number}{d.title ? `: ${d.title}` : ''}</span>
                      </span>
                      <span className="flex flex-wrap items-center gap-2 pl-27 sm:pl-0">
                        <span className="text-sm text-muted">{d.scene_ids.length} {d.scene_ids.length === 1 ? 'scene' : 'scenes'}</span>
                        <SheetPill day={d} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        <Link to={`${base}/shoot-days`} className="btn-link self-start">All shoot days</Link>
      </Section>


      <Section id="project.journal-latest" title="Latest journal entries" summary={journal?.length ? `last ${journal.length}` : undefined}>
        {journal === null ? <p className="hint">Loading…</p> : journal.length ? (
          <ul className="flex flex-col">
            {journal.map((e) => (
              <li key={e.id} className="border-b border-line last:border-b-0">
                <Link to={itemPath.journal(projectId, e.id)} className="flex min-h-11 flex-col gap-0.5 py-2 text-fg no-underline hover:text-accent sm:flex-row sm:items-baseline sm:gap-3">
                  <span className="w-28 shrink-0 text-sm text-muted">{shortDate(e.entry_date)}</span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{entryName(e)}</span>
                    {e.title && plainText(e.body) && <span className="truncate text-sm text-muted">{plainText(e.body)}</span>}
                  </span>
                  <span className="shrink-0 text-sm text-muted">{displayName(e.author)} · {audienceFor(e, me)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="hint">No journal entries yet, or none you can see.</p>}
        <Link to={`${base}/journal`} className="btn-link self-start">All journal entries</Link>
      </Section>
    </>
  );
}

/** Today as 'YYYY-MM-DD' in the person's own time zone. */
function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function Bar({ label, done, total, detail }: { label: string; done: number; total: number; detail?: string }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-medium">{label}</span>
        <span className="text-sm text-muted">{detail ?? `${done} of ${total}`} ({pct}%)</span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Progress through the scenes and their shot lists. */
function ScenesSummary({ scenes: all }: { scenes: Scene[] }) {
  // Omitted scenes (dropped by a later draft) don't count.
  const scenes = all.filter((sc) => sc.status !== 'omitted');
  const count = (s: Scene['status']) => scenes.filter((sc) => sc.status === s).length;
  const shots = scenes.reduce((n, sc) => n + sc.shots, 0);
  const shotsDone = scenes.reduce((n, sc) => n + sc.shots_done, 0);
  const pages = scenes.reduce((n, sc) => n + (sc.pages_eighths ?? 0), 0);
  const pagesShot = scenes.filter((sc) => sc.status === 'shot').reduce((n, sc) => n + (sc.pages_eighths ?? 0), 0);
  const minutes = scenes.reduce((n, sc) => n + sc.est_minutes, 0);
  const noShots = scenes.filter((sc) => !sc.shots).length;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 divide-x divide-line text-center">
        {([['not_scheduled', 'Not scheduled'], ['scheduled', 'Scheduled'], ['shot', 'Shot']] as const).map(([s, label]) => (
          <div key={s} className="px-2 py-1">
            <div className="text-xl font-bold">{count(s)}</div>
            <div className="text-xs text-muted sm:text-sm">{label}</div>
          </div>
        ))}
      </div>
      <Bar label="Scenes shot" done={count('shot')} total={scenes.length} />
      {pages > 0 && <Bar label="Pages shot" done={pagesShot} total={pages} detail={`${pagesLabel(pagesShot) || '0'} of ${pagesLabel(pages)}`} />}
      <Bar label="Shots done" done={shotsDone} total={shots} />
      <p className="hint m-0">
        {minutes ? `About ${minutesLabel(minutes)} of shooting planned. ` : ''}
        {noShots ? `${noShots} ${noShots === 1 ? 'scene has' : 'scenes have'} no shot list yet.` : 'Every scene has a shot list.'}
      </p>
    </div>
  );
}

/** Call sheet state for a day: not sent, or which version and how many confirmed. */
function SheetPill({ day }: { day: ShootDay }) {
  if (!day.version) return <span className="task-pill">Call sheet not sent</span>;
  const all = day.called > 0 && day.confirmed === day.called;
  return <span className={`task-pill ${all ? 'task-pill-done' : ''}`}>Sent v{day.version}, {day.confirmed} of {day.called} confirmed</span>;
}

/** The next shoot day, in more detail. */
function NextShootDay({ day, today, base, projectId, scenes, places }: {
  day: ShootDay; today: string; base: string; projectId: string; scenes: Scene[]; places: Location[];
}) {
  const byId = new Map(scenes.map((sc) => [sc.id, sc]));
  const dayScenes = day.scene_ids.map((id) => byId.get(id)).filter((sc): sc is Scene => !!sc);
  const times = ([['Crew call', day.crew_call], ['Shooting call', day.shooting_call], ['Lunch', day.lunch], ['Wrap', day.wrap]] as const).filter(([, t]) => t);
  return (
    // The day opens its call sheet; its locations and scenes open on their own pages.
    <div className="card gap-2">
      <span className="text-sm font-semibold text-muted">{day.shoot_date === today ? 'Shooting today' : 'Next shoot day'}</span>
      <Link to={`${base}/shoot-days/${day.id}`} className="text-xl font-bold text-fg no-underline hover:text-accent">
        {shortDate(day.shoot_date)}: Day {day.day_number} of {day.total_days}
      </Link>
      {(day.title || places.length > 0) && (
        <span>
          {day.title}{day.title && places.length ? ' at ' : ''}
          {places.map((l, i) => (
            <span key={l.id}>
              {i > 0 && (i === places.length - 1 ? ' and ' : ', ')}
              <Link to={itemPath.location(projectId, l.id)} title={`Open ${l.name} on the Locations page`}>{l.name}</Link>
            </span>
          ))}
        </span>
      )}
      {times.length > 0 && (
        <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {times.map(([label, t]) => <span key={label}><span className="text-muted">{label}</span> {clockLabel(t)}</span>)}
        </span>
      )}
      <span className="text-sm">
        {dayScenes.length ? (
          <>
            {dayScenes.length === 1 ? 'Scene' : 'Scenes'}{' '}
            {dayScenes.map((sc, i) => (
              <span key={sc.id}>{i > 0 && ', '}<Link to={itemPath.scene(projectId, sc.id)} title={`Open scene ${sc.number} on the Scenes page`}>{sc.number}</Link></span>
            ))}
          </>
        ) : 'No scenes scheduled yet'}
        {day.pages_eighths ? ` (${pagesLabel(day.pages_eighths)} ${day.pages_eighths <= 8 ? 'page' : 'pages'})` : ''}
      </span>
      <span className="flex flex-wrap items-center gap-2">
        <SheetPill day={day} />
        <span className="text-sm text-muted">{day.called} called</span>
        <Link to={`${base}/shoot-days/${day.id}`} className="btn-link text-sm">Open call sheet</Link>
      </span>
    </div>
  );
}

/** The project's tasks page. */
export function ProjectTasks() {
  const { project, projectId, isAdmin, team, locations, reloadLocations } = useProject();
  return <TaskTree projectId={projectId} projectName={project.name} companyId={project.company_id} team={team} locations={locations} canManage={isAdmin} onTasksChanged={reloadLocations} />;
}

/** The project's locations page. */
export function ProjectLocationsPage() {
  const { projectId, isAdmin, locations, reloadLocations } = useProject();
  return <ProjectLocations projectId={projectId} locations={locations} canManage={isAdmin} onChanged={reloadLocations} />;
}
