import { Avatar } from '../../components/Avatar';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Section } from '../../components/Section';
import { Icon, type IconName } from '../../components/Icon';
import { ALERTS_CHANGED } from '../../components/AlertBell';
import { api, type Alert, type AuditEntry, type JournalEntry, type Location, type ProjectMember, type Scene, type ShootDay, type Task } from '../../lib/api';
import { clockLabel, displayName, dueWhen, isOverdue, roleNames } from '../../lib/format';
import { itemPath } from '../../lib/links';
import type { Role } from '../../lib/database.types';
import { audienceFor, plainText } from '../../lib/journal';
import { changesText, entryLink, friendlyTime, sentence as activitySentence } from '../../lib/activity';
import { pathOf, sentence } from '../AlertsPage';

/** 'YYYY-MM-DD' to e.g. 'Mon, Dec 7'. */
const dayLabel = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }); };

interface MyCall { day: ShootDay; time: string | null; place: string | null }

/** Today as 'YYYY-MM-DD' in the person's own time zone, and n days on. */
const isoDay = (n = 0) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** One row of an Overview list: a round icon or avatar, a bold line and a small one, and a link. */
export function OvRow({ to, lead, title, sub, bad = false, chevron = true, onClick }: {
  to?: string; lead: ReactNode; title: ReactNode; sub?: ReactNode; bad?: boolean; chevron?: boolean; onClick?: () => void;
}) {
  const body = (
    <>
      {lead !== null && <span className={`ov-lead ${bad ? 'bad' : ''}`}>{lead}</span>}
      <span className="t"><b>{title}</b>{sub && <small>{sub}</small>}</span>
      {to && chevron && <Icon name="chevron_right" className="text-muted" />}
    </>
  );
  return <li>{to ? <Link to={to} className="ov-row" onClick={onClick}>{body}</Link> : <div className="ov-row">{body}</div>}</li>;
}

const ALERT_ICON: Partial<Record<Alert['kind'], IconName>> = {
  mentioned: 'alternate_email', journal_shared: 'menu_book', call_reminder: 'notifications_active',
  expense_submitted: 'request_quote', expense_reviewed: 'receipt_long', budget_warning: 'warning', budget_over: 'warning', budget_projected: 'warning',
};

/**
 * For you (Overview): this person's next call as a green banner, then what needs them: their
 * open tasks (overdue first) and their unread alerts on this project (mentions, expenses to
 * approve, budget lines going over). Each row opens where it's dealt with.
 */
export function ForYou({ me, projectId, tasks, daysAhead, locations, team, roles }: {
  me: string | undefined; projectId: string; tasks: Task[] | null; daysAhead: ShootDay[]; locations: Location[]; team: ProjectMember[]; roles: Role[];
}) {
  // The next call: look through the next few days ahead, in order, for one that calls them.
  const [call, setCall] = useState<MyCall | null | undefined>(undefined);
  const dayKey = daysAhead.slice(0, 6).map((d) => d.id).join(',');
  useEffect(() => {
    if (!me) { setCall(null); return; }
    let live = true;
    (async () => {
      for (const day of daysAhead.slice(0, 6)) {
        const sheet = await api.callSheet(day.id).catch(() => null);
        const mine = sheet?.calls.find((c) => c.user_id === me);
        if (mine) {
          const place = day.location_ids.map((id) => locations.find((l) => l.id === id)?.name).find(Boolean) ?? null;
          if (live) setCall({ day, time: mine.call_time ?? day.crew_call, place });
          return;
        }
      }
      if (live) setCall(null);
    })();
    return () => { live = false; };
  }, [me, dayKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Unread alerts about this project (tasks given to you show as tasks below instead).
  const [alerts, setAlerts] = useState<Alert[]>([]);
  useEffect(() => {
    let live = true;
    api.alerts({ unread: true, limit: 30 }).then((r) => { if (live) setAlerts(r.alerts.filter((a) => a.project_id === projectId && a.kind !== 'task_assigned')); }, () => {});
    return () => { live = false; };
  }, [projectId]);
  const readAlert = (a: Alert) => { api.markAlert(a.id, true).then(() => window.dispatchEvent(new Event(ALERTS_CHANGED)), () => {}); };

  const today = isoDay();
  const mine = (tasks ?? []).filter((t) => t.assignee_id === me && t.status !== 'done')
    .sort((a, b) => Number(isOverdue(b)) - Number(isOverdue(a)) || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'));
  const taskRows = mine.slice(0, alerts.length ? 4 : 6);
  const alertRows = alerts.slice(0, 3);
  const count = mine.length + alerts.length;
  const myRoles = roleNames(team.find((m) => m.user_id === me)?.role_ids ?? [], roles);
  const summary = [call ? 'Your next call' : '', count ? `${count} ${count === 1 ? 'thing needs' : 'things need'} you` : 'nothing needs you right now'].filter(Boolean).join(' and ');

  return (
    <Section id="project.for-you" title="For you" className="ov-sec" summary={summary.charAt(0).toUpperCase() + summary.slice(1)}>
      {call && (
        <div className="mycall">
          <Icon name="badge" />
          <span className="min-w-40 flex-1"><b>Your call: {dayLabel(call.day.shoot_date)}{call.time ? ` · ${clockLabel(call.time)}` : ''}</b>
            <small>{[myRoles, call.place].filter(Boolean).join(' · ') || `Shoot day ${call.day.day_number}`}{call.day.version ? '' : ' · call sheet not sent yet'}</small>
          </span>
          <Link to={itemPath.callSheet(projectId, call.day.id)} className="btn-link min-h-11 px-3">Your call sheet</Link>
        </div>
      )}
      {tasks === null ? <p className="hint px-4 pb-3">Loading…</p> : count ? (
        <ul className="ov-list">
          {taskRows.map((t) => {
            const late = isOverdue(t);
            const when = !t.due_date ? 'no due date' : late ? `overdue since ${dayLabel(t.due_date)}` : t.due_date === today ? `due today${dueWhen(t) ? `, ${dueWhen(t)}` : ''}` : `due ${dayLabel(t.due_date)}`;
            return <OvRow key={t.id} to={itemPath.task(projectId, t.id)} bad={late} lead={<Icon name={late ? 'priority_high' : 'checklist'} />} title={t.title} sub={`Task · ${when}`} />;
          })}
          {alertRows.map((a) => (
            <OvRow key={a.id} to={pathOf(a)} onClick={() => readAlert(a)} bad={a.kind === 'budget_over' || a.kind === 'budget_projected'}
              lead={<Icon name={ALERT_ICON[a.kind] ?? 'notifications'} />} title={sentence(a)} sub={a.item_label} />
          ))}
          {mine.length > taskRows.length && <OvRow to={`/projects/${projectId}/tasks?show=mine`} lead={<Icon name="checklist" />} title={`All ${mine.length} of your tasks`} />}
        </ul>
      ) : <p className="hint px-4 pb-3">Nothing assigned to you and no new alerts. You're all caught up.</p>}
    </Section>
  );
}

/** Latest in the journal: the two newest entries you can see, with who wrote them and for whom. */
export function JournalLatest({ projectId, journal, me }: { projectId: string; journal: JournalEntry[] | null; me: string | undefined }) {
  const since = isoDay(-1);
  const fresh = journal?.filter((e) => e.entry_date >= since).length ?? 0;
  return (
    <Section id="project.journal-latest" title="Latest in the journal" className="ov-sec"
      summary={journal === null ? undefined : !journal.length ? 'No entries yet' : fresh ? `${fresh} new ${fresh === 1 ? 'entry' : 'entries'} since yesterday` : 'The newest entries'}
      actions={<Link to={`/projects/${projectId}/journal`} className="btn-link min-h-11 px-3">All entries</Link>}>
      {journal === null ? <p className="hint px-4 pb-3">Loading…</p> : journal.length ? (
        <ul className="ov-list">
          {journal.slice(0, 2).map((e) => (
            <li key={e.id}>
              <Link to={itemPath.journal(projectId, e.id)} className="ov-entry">
                <span className="flex items-center gap-3">
                  <Avatar id={e.author_id} name={displayName(e.author)} className="avatar" />
                  <span className="flex min-w-0 flex-col"><b className="font-medium">{displayName(e.author)}</b><small className="text-sm text-muted">{dayLabel(e.entry_date)} · {audienceFor(e, me)}</small></span>
                </span>
                {e.title && <b className="font-semibold">{e.title}</b>}
                {plainText(e.body) && <p className="m-0 line-clamp-3">{plainText(e.body)}</p>}
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="hint px-4 pb-3">No journal entries yet, or none you can see.</p>}
    </Section>
  );
}

/** This week: every task due and every shoot day in the next seven days, by date. */
export function ThisWeek({ projectId, tasks, days, locations, scenes, team }: {
  projectId: string; tasks: Task[] | null; days: ShootDay[] | null; locations: Location[]; scenes: Scene[] | null; team: ProjectMember[];
}) {
  const from = isoDay(), to = isoDay(6);
  const weekday = (d: string) => toDate(d).toLocaleDateString(undefined, { weekday: 'short' });
  const sceneNo = new Map((scenes ?? []).map((s) => [s.id, s.number]));
  const name = (id: string | null) => team.find((m) => m.user_id === id)?.profile.full_name ?? null;
  const rows: { date: string; key: string; title: string; sub: string; to: string; bad: boolean }[] = [
    ...(tasks ?? []).filter((t) => t.status !== 'done' && t.due_date && t.due_date >= from && t.due_date <= to).map((t) => ({
      date: t.due_date!, key: t.id, title: t.title, to: itemPath.task(projectId, t.id), bad: isOverdue(t),
      sub: [name(t.assignee_id) ?? 'Not assigned', dueWhen(t)].filter(Boolean).join(' · '),
    })),
    ...(days ?? []).filter((d) => d.shoot_date >= from && d.shoot_date <= to).map((d) => ({
      date: d.shoot_date + ' ', key: d.id, title: `Shoot day ${d.day_number}${d.title ? `: ${d.title}` : ''}`, to: itemPath.shootDayPage(projectId, d.id), bad: false,
      sub: [locations.find((l) => l.id === d.location_ids[0])?.name, d.scene_ids.length ? `Sc ${d.scene_ids.map((id) => sceneNo.get(id)).filter(Boolean).join(', ')}` : 'No scenes yet'].filter(Boolean).join(' · '),
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const shootDays = (days ?? []).filter((d) => d.shoot_date >= from && d.shoot_date <= to).sort((a, b) => a.shoot_date.localeCompare(b.shoot_date));
  const due = rows.length - shootDays.length;
  const summary = [
    due ? `${due} ${due === 1 ? 'task' : 'tasks'} due` : '',
    shootDays.length ? `shoot ${weekday(shootDays[0].shoot_date)}${shootDays.length > 1 ? ` to ${weekday(shootDays[shootDays.length - 1].shoot_date)}` : ''}` : '',
  ].filter(Boolean).join('; ');
  return (
    <Section id="project.this-week" title="This week" className="ov-sec" summary={summary ? summary.charAt(0).toUpperCase() + summary.slice(1) : 'The next seven days'}>
      {tasks === null || days === null ? <p className="hint px-4 pb-3">Loading…</p> : rows.length ? (
        <ul className="ov-list">
          {rows.slice(0, 10).map((r) => (
            <OvRow key={r.key} to={r.to} chevron={false} lead={<span className="ov-date">{dayLabel(r.date.trim())}</span>}
              title={r.title} sub={r.bad ? <span className="task-overdue">{r.sub} · overdue</span> : r.sub} />
          ))}
        </ul>
      ) : <p className="hint px-4 pb-3">Nothing due and no shoot days in the next seven days.</p>}
    </Section>
  );
}

/** Recent activity (admins): the last few changes on the project. Folded; loads when opened. */
export function RecentActivity({ projectId, companyId }: { projectId: string; companyId: string }) {
  return (
    <Section id="project.recent-activity" title="Recent activity" className="ov-sec" summary="Changes by the team" startClosed
      actions={<Link to={`/projects/${projectId}/activity`} className="btn-link min-h-11 px-3">All activity</Link>}>
      <ActivityList projectId={projectId} companyId={companyId} />
    </Section>
  );
}
function ActivityList({ projectId, companyId }: { projectId: string; companyId: string }) {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  useEffect(() => { api.projectActivity(projectId, { limit: 5 }).then((p) => setEntries(p.entries.slice(0, 5)), () => setEntries([])); }, [projectId]);
  if (!entries) return <p className="hint px-4 pb-3">Loading…</p>;
  if (!entries.length) return <p className="hint px-4 pb-3">No changes yet.</p>;
  return (
    <ul className="ov-list">
      {entries.map((e) => {
        const link = entryLink(e, companyId);
        const detail = changesText(e);
        return <OvRow key={e.id} to={link?.to} chevron={false} lead={<Avatar id={e.actor.id} name={e.actor.name} className="avatar sm" />}
          title={activitySentence(e, false)} sub={[friendlyTime(e.at), detail.length > 90 ? `${detail.slice(0, 90)}…` : detail].filter(Boolean).join(' · ')} />;
      })}
    </ul>
  );
}

const toDate = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

const HIDE_KEY = (projectId: string) => `mp-getting-started-hidden:${projectId}`;

/**
 * For admins of a project still being set up: the first steps, each ticked off on its own
 * as the project fills in, with a link to where it's done. Hidden for good (on this device)
 * with Hide, and gone by itself once every step is done.
 */
export function GettingStarted({ projectId, hasDetails, teamSize, tasks, scenes, days, locations, budget, onEditDetails }: {
  projectId: string; hasDetails: boolean; teamSize: number; tasks: Task[] | null; scenes: Scene[] | null; days: ShootDay[] | null;
  locations: Location[]; budget?: boolean | null;
  /** Opens Edit project on this same page (the details step has nowhere else to go). */
  onEditDetails: () => void;
}) {
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(HIDE_KEY(projectId)) === '1'; } catch { return false; } });
  if (hidden || tasks === null || scenes === null || days === null) return null;
  const base = `/projects/${projectId}`;
  const steps: { done: boolean; label: string; to: string; hint?: string; onClick?: () => void }[] = [
    { done: hasDetails, label: 'Add a logline and dates', to: base, hint: 'Opens Edit project', onClick: onEditDetails },
    { done: teamSize > 1, label: 'Add your team', to: `${base}/team`, hint: 'People join from the company list' },
    { done: scenes.length > 0, label: 'Add your scenes', to: `${base}/scenes`, hint: 'Or import the script to build them for you' },
    { done: locations.length > 0, label: 'Add locations', to: `${base}/locations` },
    { done: days.length > 0, label: 'Plan your shoot days', to: `${base}/shoot-days`, hint: 'Then send call sheets from each day' },
    { done: tasks.length > 0, label: 'Add the first tasks', to: `${base}/tasks` },
    ...(budget === undefined ? [] : [{ done: !!budget, label: 'Start the budget', to: `${base}/budget` }]),
  ];
  const doneCount = steps.filter((s) => s.done).length;
  if (doneCount === steps.length) return null;
  const hide = () => { try { localStorage.setItem(HIDE_KEY(projectId), '1'); } catch { /* private mode */ } setHidden(true); };
  return (
    <Section id="project.getting-started" title="Getting started" summary={`${doneCount} of ${steps.length} done`}>
      <p className="hint m-0">The first steps for a new project. Each one ticks itself off as you do it.</p>
      <ul className="flex flex-col">
        {steps.map((s) => (
          <li key={s.label} className="border-b border-line last:border-b-0">
            <Link to={s.to} className="flex min-h-11 items-center gap-3 py-1.5 text-fg no-underline hover:text-accent"
              data-no-back={s.onClick ? '' : undefined}
              onClick={s.onClick ? (e) => { e.preventDefault(); s.onClick!(); } : undefined}>
              <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-full border text-sm ${s.done ? 'border-accent bg-accent text-accent-fg' : 'border-field-line'}`}>{s.done ? '✓' : ''}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className={s.done ? 'text-muted line-through' : 'font-medium'}>{s.label}<span className="sr-only">{s.done ? ' (done)' : ''}</span></span>
                {!s.done && s.hint && <span className="text-sm text-muted">{s.hint}</span>}
              </span>
              {!s.done && <span aria-hidden="true" className="text-muted">›</span>}
            </Link>
          </li>
        ))}
      </ul>
      <button type="button" className="btn-link self-start text-sm" onClick={hide}>Hide these steps</button>
    </Section>
  );
}
