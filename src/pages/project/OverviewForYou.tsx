import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Section } from '../../components/Section';
import { api, type Location, type Scene, type ShootDay, type Task } from '../../lib/api';
import { clockLabel, dueWhen, isOverdue } from '../../lib/format';
import { itemPath } from '../../lib/links';

/** 'YYYY-MM-DD' to e.g. 'Mon, Dec 7'. */
const dayLabel = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }); };

interface MyCall { day: ShootDay; time: string | null; place: string | null }

/**
 * The top of the Overview: what this person needs from the project right now. Their next
 * call (the first shoot day ahead they're called on, with its time and place) and their open
 * tasks, overdue and soonest due first. Each links to where it's worked on.
 */
export function ForYou({ me, projectId, tasks, daysAhead, locations }: {
  me: string | undefined; projectId: string; tasks: Task[] | null; daysAhead: ShootDay[]; locations: Location[];
}) {
  const base = `/projects/${projectId}`;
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

  const mine = (tasks ?? []).filter((t) => t.assignee_id === me && t.status !== 'done')
    .sort((a, b) => Number(isOverdue(b)) - Number(isOverdue(a)) || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'));
  const late = mine.filter(isOverdue).length;
  const summary = [call ? `Called ${dayLabel(call.day.shoot_date)}` : '', tasks ? `${mine.length} open ${mine.length === 1 ? 'task' : 'tasks'}` : ''].filter(Boolean).join(' · ');

  return (
    <Section id="project.for-you" title="For you" summary={summary || undefined}>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card gap-1">
          <span className="text-sm font-semibold text-muted">Your next call</span>
          {call === undefined ? <span className="text-muted">Loading…</span> : call ? (
            <Link to={`${base}/shoot-days/${call.day.id}`} className="flex flex-col gap-0.5 text-fg no-underline hover:text-accent">
              <span className="text-2xl font-bold">{dayLabel(call.day.shoot_date)}{call.time ? `, ${clockLabel(call.time)}` : ''}</span>
              <span className="hint">
                Day {call.day.day_number}{call.place ? ` at ${call.place}` : ''}{call.day.version ? '' : ' · call sheet not sent yet'}
              </span>
              <span className="text-sm text-accent">Open the call sheet ›</span>
            </Link>
          ) : <span className="hint">You aren't called on any shoot day ahead yet.</span>}
        </div>
        <div className="card gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm font-semibold text-muted">Your tasks</span>
            {late > 0 && <span className="task-overdue text-sm">{late} overdue</span>}
          </div>
          {tasks === null ? <span className="text-muted">Loading…</span> : mine.length ? (
            <ul className="flex flex-col">
              {mine.slice(0, 5).map((t) => (
                <li key={t.id} className="border-b border-line last:border-b-0">
                  <Link to={itemPath.task(projectId, t.id)} className="flex min-h-11 items-center gap-3 text-fg no-underline hover:text-accent">
                    <span className="min-w-0 flex-1 truncate">{t.title}</span>
                    <span className={`shrink-0 text-sm ${isOverdue(t) ? 'task-overdue' : 'text-muted'}`}>
                      {t.due_date ? `${dayLabel(t.due_date)}${dueWhen(t) ? `, ${dueWhen(t)}` : ''}` : 'No due date'}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <span className="hint">Nothing assigned to you. You're all caught up.</span>}
          {mine.length > 0 && <Link to={`${base}/tasks?show=mine`} className="btn-link self-start">{mine.length > 5 ? `All ${mine.length} of your tasks` : 'Open your tasks'}</Link>}
        </div>
      </div>
    </Section>
  );
}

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
    { done: hasDetails, label: 'Add a logline and dates', to: base, hint: 'Opens Edit project, under Details', onClick: onEditDetails },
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
