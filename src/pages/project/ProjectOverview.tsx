import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { PhaseTimeline, UpNext } from './OverviewTop';
import { EditProject } from './EditProject';
import { api, type JournalEntry, type Location, type ProjectType, type Scene, type ShootDay, type Task } from '../../lib/api';
import { isOverdue } from '../../lib/format';
import { showBudget, showScript, useProject } from './ProjectLayout';
import { budgetTotals, money } from '../../lib/budgetMath';
import { cashSummary } from '../../lib/moneyIn';
import { useAuth } from '../../lib/auth';
import { usePageHead } from '../../lib/pageHead';
import { Icon, type IconName } from '../../components/Icon';
import { QuickAdd } from '../../components/shell/QuickAdd';
import { TaskTree } from '../../components/TaskTree';
import { ProjectLocations } from '../../components/ProjectLocations';
import { ForYou, GettingStarted, JournalLatest, RecentActivity, ThisWeek } from './OverviewForYou';

/**
 * The project's Overview: the heading (type, company, director, Edit project), Up next (the next
 * shoot day), the timeline, four tiles (script breakdown, open tasks, budget used, money in),
 * then For you and the journal beside This week and Recent activity. Quick add floats at the
 * bottom right.
 */
export function ProjectOverview() {
  const { project, projectId, isAdmin, team, roles, locations, reload } = useProject();
  const navigate = useNavigate();
  const location = useLocation();
  const head = usePageHead();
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

  // Budget used (actual + committed against the baseline version), for people who can see it.
  const seesBudget = showBudget(project);
  const [budget, setBudget] = useState<{ currency: string; estimate: number; actual: number; committed: number } | null | undefined>(undefined);
  useEffect(() => {
    if (!seesBudget) { setBudget(undefined); return; }
    let live = true;
    (async () => {
      const b = await api.budget(projectId);
      const v = b.versions.find((x) => x.is_baseline) ?? b.versions[0];
      if (!v) { if (live) setBudget(null); return; }
      const d = await api.budgetVersion(v.id);
      const t = budgetTotals({ sections: b.sections, accounts: b.accounts, lines: d.lines, globals: d.globals, markups: d.markups, shootDays: b.shoot_days });
      const leaves = b.accounts.filter((a) => !b.accounts.some((c) => c.parent_id === a.id));
      const committed = leaves.reduce((n, a) => n + (Number(a.committed) || 0), 0);
      if (live) setBudget({ currency: v.currency, estimate: t.grandTotal, actual: t.actualTotal, committed });
    })().catch(() => { if (live) setBudget(null); });
    return () => { live = false; };
  }, [projectId, seesBudget]);
  // Money in: received so far, of everything pledged.
  const [cash, setCash] = useState<{ received: number; pledged: number; sources: number | null } | null | undefined>(undefined);
  useEffect(() => {
    if (!seesBudget) { setCash(undefined); return; }
    let live = true;
    api.moneyIn(projectId).then((m) => {
      if (!live) return;
      const s = cashSummary(m.flow);
      setCash({ received: s.received, pledged: s.received + s.expectedDated + s.expectedUndated, sources: m.level === 'manager' ? m.sources.length : null });
    }, () => { if (live) setCash(null); });
    return () => { live = false; };
  }, [projectId, seesBudget]);

  // Edit project: a dialog. A project just created opens it, to fill in the rest.
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if ((location.state as { created?: boolean } | null)?.created) {
      setEditing(true);
      navigate(location.pathname, { replace: true, state: null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The heading's line: type, company and director.
  const typeName = types.find((t) => t.id === project.project_type_id)?.name ?? '';
  const directorRole = roles.find((r) => /^director$/i.test(r.name));
  const director = directorRole ? team.find((m) => m.role_ids.includes(directorRole.id))?.profile.full_name : undefined;
  const headLine = [typeName, project.company.name, director ? `Director ${director}` : ''].filter(Boolean).join(' · ');

  const today = localToday();
  const daysAhead = days?.filter((d) => d.shoot_date >= today).sort((a, b) => a.shoot_date.localeCompare(b.shoot_date)) ?? [];
  const nextDay = daysAhead[0];

  // ---- The four tiles ----
  const base = `/projects/${projectId}`;
  const leafTasks = (tasks ?? []).filter((t) => !(tasks ?? []).some((c) => c.parent_id === t.id));
  const openTasks = leafTasks.filter((t) => t.status !== 'done');
  const lateTasks = openTasks.filter(isOverdue);
  const doneTasks = leafTasks.length - openTasks.length;
  const beforeDay1 = nextDay ? openTasks.filter((t) => t.due_date && t.due_date < nextDay.shoot_date).length : 0;
  const live = (scenes ?? []).filter((s) => s.status !== 'omitted');
  const brokenDown = live.filter((s) => s.breakdown === 'done').length;
  const inProgress = live.filter((s) => s.breakdown === 'in_progress').length;
  const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
  const tiles: Tile[] = [];
  if (showScript(project)) {
    tiles.push({ to: `${base}/script`, icon: 'auto_stories', label: 'Script breakdown', value: scenes === null ? '…' : `${pct(brokenDown, live.length)}%`, bar: pct(brokenDown, live.length),
      note: live.length ? `${brokenDown} of ${live.length} scenes broken down${inProgress ? ` · ${inProgress} under way` : ''}` : 'No scenes yet: import the script' });
  } else {
    const shot = live.filter((s) => s.status === 'shot').length;
    tiles.push({ to: `${base}/scenes`, icon: 'movie', label: 'Scenes shot', value: scenes === null ? '…' : `${shot}`, small: `of ${live.length}`, bar: pct(shot, live.length),
      note: `${live.reduce((n, s) => n + s.shots_done, 0)} of ${live.reduce((n, s) => n + s.shots, 0)} shots done` });
  }
  tiles.push({ to: `${base}/tasks`, icon: 'checklist', label: 'Open tasks', value: tasks === null ? '…' : `${openTasks.length}`, small: lateTasks.length ? `${lateTasks.length} overdue` : undefined,
    bar: pct(doneTasks, leafTasks.length), warn: lateTasks.length > 0,
    note: `${doneTasks} of ${leafTasks.length} done${beforeDay1 ? ` · ${beforeDay1} due before Day ${nextDay!.day_number}` : ''}` });
  if (seesBudget) {
    const used = budget ? budget.actual + budget.committed : 0;
    tiles.push(budget ? {
      to: `${base}/budget`, icon: 'account_balance_wallet', label: 'Budget used', value: `${pct(used, budget.estimate)}%`, small: `of ${money(budget.estimate, budget.currency)}`,
      bar: Math.min(100, pct(used, budget.estimate)), bad: used > budget.estimate,
      note: `${money(budget.actual, budget.currency)} spent · ${money(budget.committed, budget.currency)} committed`,
    } : { to: `${base}/budget`, icon: 'account_balance_wallet', label: 'Budget used', value: budget === undefined ? '…' : 'Not started', note: budget === undefined ? '' : 'Start a budget on the Budget page' });
    tiles.push(cash ? {
      to: `${base}/money-in`, icon: 'savings', label: 'Money in', value: money(cash.received), bar: pct(cash.received, cash.pledged),
      note: `of ${money(cash.pledged)} pledged${cash.sources != null ? ` · ${cash.sources} ${cash.sources === 1 ? 'source' : 'sources'}` : ''}`,
    } : { to: `${base}/money-in`, icon: 'savings', label: 'Money in', value: cash === undefined ? '…' : '—', note: cash === null ? "Couldn't load the money in" : '' });
  } else {
    const ahead = daysAhead.length, all = days?.length ?? 0;
    tiles.push({ to: `${base}/shoot-days`, icon: 'calendar_month', label: 'Shoot days', value: days === null ? '…' : `${all}`, small: ahead ? `${ahead} ahead` : undefined, bar: pct(all - ahead, all),
      note: nextDay ? `Next: Day ${nextDay.day_number}` : all ? 'All behind you' : 'None planned yet' });
    tiles.push({ to: `${base}/team`, icon: 'groups', label: 'Team', value: `${team.length}`, small: team.length === 1 ? 'person' : 'people', note: `${locations.filter((l) => l.status === 'confirmed').length} locations confirmed` });
  }

  return (
    <>
      {head?.slot && headLine && createPortal(<span>{headLine}</span>, head.slot)}
      {head?.actionsSlot && isAdmin && createPortal(
        <button type="button" className="btn btn-tonal !w-auto" onClick={() => setEditing(true)}><Icon name="edit" size={20} />Edit project</button>, head.actionsSlot)}
      {editing && <EditProject project={project} types={types} onClose={() => setEditing(false)} onSaved={reload} />}

      {isAdmin && (
        <GettingStarted projectId={projectId} onEditDetails={() => setEditing(true)} hasDetails={!!(project.logline || project.start_date)} teamSize={team.length}
          tasks={tasks} scenes={scenes} days={days} locations={locations}
          budget={seesBudget ? (budget === undefined ? true : !!budget) : undefined} />
      )}
      {nextDay && (
        <UpNext day={nextDay} scenes={scenes ?? []} projectId={projectId} team={team}
          places={nextDay.location_ids.map((id) => locations.find((l) => l.id === id)).filter((l): l is Location => !!l)} />
      )}
      <PhaseTimeline project={project} isAdmin={isAdmin} />

      <div className="kpi-grid">
        {tiles.map((t) => (
          <Link key={t.label} to={t.to} className="kpi">
            <span className="lbl"><Icon name={t.icon} size={18} />{t.label}</span>
            <span className="val">{t.value}{t.small && <small> {t.small}</small>}</span>
            {t.bar != null && <span className={`meter ${t.bad ? 'bad' : t.warn ? 'warn' : ''}`}><i style={{ width: `${t.bar}%` }} /></span>}
            {t.note && <span className="note">{t.note}</span>}
          </Link>
        ))}
      </div>

      <div className="ov-cols">
        <div className="flex min-w-0 flex-col gap-4">
          <ForYou me={me} projectId={projectId} tasks={tasks} daysAhead={daysAhead} locations={locations} team={team} roles={roles} />
          <JournalLatest projectId={projectId} journal={journal} me={me} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <ThisWeek projectId={projectId} tasks={tasks} days={days} locations={locations} scenes={scenes} team={team} />
          {isAdmin && <RecentActivity projectId={projectId} companyId={project.company_id} />}
        </div>
      </div>
      <QuickAdd variant="fab" />
    </>
  );
}

interface Tile { to: string; icon: IconName; label: string; value: string; small?: string; bar?: number; warn?: boolean; bad?: boolean; note: string }

/** Today as 'YYYY-MM-DD' in the person's own time zone. */
function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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
