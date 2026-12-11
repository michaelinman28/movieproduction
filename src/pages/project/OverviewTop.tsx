import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, type Location, type ProjectDetail, type ProjectMember, type ProjectPhase, type Scene, type ShootDay } from '../../lib/api';
import { clockLabel, errorText, pagesLabel, shortDate } from '../../lib/format';
import { itemPath } from '../../lib/links';
import { Icon } from '../../components/Icon';
import { DateTile, sceneHeading, stripColor } from '../../components/shoot/DayVisuals';

/** "AB" from a name, for the small round avatars. */
export const initials = (name: string | null | undefined) => (name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

/** "in 2 days", "tomorrow", "today" from today to a 'YYYY-MM-DD'. */
function inDays(date: string) {
  const n = Math.round((toDate(date).getTime() - toDate(iso(new Date())).getTime()) / DAY);
  return n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
}

/**
 * The Overview's "Up next" card: the next shoot day (or today's) with its location, crew call,
 * scenes and pages, weather and sunset, who has confirmed (and who we're waiting on), its scenes
 * as strips, and Call sheet / Edit day / Remind the people who haven't confirmed.
 */
export function UpNext({ day, scenes, places, projectId, team }: { day: ShootDay; scenes: Scene[]; places: Location[]; projectId: string; team: ProjectMember[] }) {
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const byId = new Map(scenes.map((s) => [s.id, s]));
  const dayScenes = day.scene_ids.map((id) => byId.get(id)).filter((s): s is Scene => !!s);
  const waiting = day.version ? day.called - day.confirmed : 0;
  // Who hasn't confirmed yet, for the little row of faces.
  const [unconfirmed, setUnconfirmed] = useState<string[]>([]);
  useEffect(() => {
    if (!day.version || !waiting) { setUnconfirmed([]); return; }
    let live = true;
    api.callSheet(day.id).then((cs) => {
      if (!live) return;
      setUnconfirmed(cs.calls.filter((c) => c.confirmed_version < day.version).map((c) => team.find((m) => m.user_id === c.user_id)?.profile.full_name ?? '?'));
    }, () => { if (live) setUnconfirmed([]); });
    return () => { live = false; };
  }, [day.id, day.version, waiting, team]);
  const remind = async () => {
    setBusy(true);
    try { const r = await api.remindUnconfirmed(day.id); setNote(r.reminded ? `Reminded ${r.reminded} ${r.reminded === 1 ? 'person' : 'people'}.` : 'Everyone who can be reminded already has been, or has no account yet.'); }
    catch (e) { setNote(errorText(e)); }
    setBusy(false);
  };
  const title = places[0]?.name ?? day.title ?? shortDate(day.shoot_date);
  return (
    <section className="up-next" aria-label="Up next">
      <DateTile date={day.shoot_date} filled size="lg" weekdayFirst />
      <div className="flex min-w-0 flex-col gap-2.5">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-accent"><Icon name="videocam" size={18} />
          Shoot day {day.day_number} of {day.total_days} · {inDays(day.shoot_date)}
        </span>
        <h2><Link to={itemPath.callSheet(projectId, day.id)} className="text-fg no-underline hover:text-accent">{title}</Link></h2>
        <div className="facts-row">
          {day.crew_call && <span><Icon name="schedule" size={18} />Crew call <b>{clockLabel(day.crew_call)}</b></span>}
          <span><Icon name="movie" size={18} />Scenes <b>{dayScenes.length ? dayScenes.map((s) => s.number).join(', ') : 'none yet'}</b>{day.pages_eighths ? ` · ${pagesLabel(day.pages_eighths)} pages` : ''}</span>
          {day.weather && <span><Icon name="partly_cloudy_day" size={18} />{day.weather}</span>}
          {day.sunset && <span><Icon name="wb_twilight" size={18} />Sunset {clockLabel(day.sunset)}</span>}
          {places.length > 1 && <span><Icon name="location_on" size={18} />Then {places.slice(1).map((l, i) => <span key={l.id}>{i > 0 && ', '}<Link to={itemPath.location(projectId, l.id)}>{l.name}</Link></span>)}</span>}
        </div>
        <div className="confirm-row">
          {day.version ? (
            <div className="flex min-w-44 flex-1 flex-col gap-1.5 text-sm">
              <span className="flex justify-between"><span>Call sheet confirmations</span><b>{day.confirmed} of {day.called}</b></span>
              <span className="meter"><i style={{ width: `${day.called ? (day.confirmed / day.called) * 100 : 0}%` }} /></span>
            </div>
          ) : <p className="flex items-center gap-1.5 text-sm text-muted"><Icon name="schedule_send" size={18} />Call sheet not sent yet</p>}
          {waiting > 0 && (
            <span className="waiting" title={unconfirmed.join(', ')}>
              {unconfirmed.slice(0, 3).map((n, i) => <span key={i} className="avatar sm">{initials(n)}</span>)}
              <small>Waiting on {waiting}</small>
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={itemPath.callSheet(projectId, day.id)} className="btn !w-auto no-underline"><Icon name="assignment" size={20} />Call sheet</Link>
          <Link to={itemPath.shootDayPage(projectId, day.id)} className="btn btn-tonal !w-auto no-underline"><Icon name="edit_calendar" size={20} />Edit day</Link>
          {waiting > 0 && <button type="button" className="btn-link gap-1.5 px-3" disabled={busy} onClick={remind}><Icon name="notifications_active" size={20} />Remind the {waiting}</button>}
        </div>
        {note && <p className="notice" role="status">{note}</p>}
      </div>
      <div className="strips">
        {dayScenes.length ? dayScenes.map((s) => (
          <Link key={s.id} to={itemPath.scene(projectId, s.id)} className="strip strip-2" style={{ background: stripColor(s) }}>
            <span className="sc">{s.number}</span>
            <span className="set">{sceneHeading(s)}{s.synopsis && <small>{s.synopsis}</small>}</span>
            <span className="pg">{pagesLabel(s.pages_eighths)}</span>
          </Link>
        )) : <p className="text-sm text-muted">No scenes scheduled for this day yet.</p>}
      </div>
    </section>
  );
}

const DAY = 86400000;
const toDate = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (s: string, n: number) => iso(new Date(toDate(s).getTime() + n * DAY));
const monthDay = (s: string) => toDate(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** The usual five phases around the shoot dates (or around today when there are none). */
export function usualPhases(project: ProjectDetail) {
  const start = project.start_date ?? addDays(iso(new Date()), 60);
  const end = project.end_date ?? addDays(start, 2);
  return [
    { name: 'Development', start_date: addDays(start, -120), end_date: addDays(start, -61) },
    { name: 'Pre-production', start_date: addDays(start, -60), end_date: addDays(start, -1) },
    { name: 'Shoot', start_date: start, end_date: end },
    { name: 'Post', start_date: addDays(end, 1), end_date: addDays(end, 90) },
    { name: 'Delivery', start_date: addDays(end, 91), end_date: addDays(end, 120) },
  ];
}

// One run per project at a time, shared by the Overview and Edit project buttons, so a
// double tap (or both buttons) can't add the five phases twice.
const addingUsual = new Map<string, Promise<void>>();

/**
 * Adds the usual five phases, skipping any the project already has (by name, checked
 * against the saved list just before adding). Safe to call twice: the second call waits
 * for the first and then finds nothing left to add.
 */
export function addUsualPhases(project: ProjectDetail): Promise<void> {
  const running = addingUsual.get(project.id);
  if (running) return running;
  const run = (async () => {
    const have = new Set((await api.phases(project.id)).map((p) => p.name.trim().toLowerCase()));
    for (const [i, p] of usualPhases(project).entries()) {
      if (!have.has(p.name.toLowerCase())) await api.addPhase(project.id, { ...p, sort_order: i + 1 });
    }
  })().finally(() => addingUsual.delete(project.id));
  addingUsual.set(project.id, run);
  return run;
}

/**
 * The project's phases on one line, with today marked. Company admins add the usual five
 * (dated around the shoot) or edit the list: name, start and end.
 */
export function PhaseTimeline({ project, isAdmin }: { project: ProjectDetail; isAdmin: boolean }) {
  const [phases, setPhases] = useState<ProjectPhase[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const load = () => api.phases(project.id).then(setPhases, () => setPhases([]));
  useEffect(() => {
    load();
    const again = () => { load(); };
    window.addEventListener('mp:phases-changed', again);
    return () => window.removeEventListener('mp:phases-changed', again);
  }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!phases) return null;
  if (!phases.length && !isAdmin) return null;
  const addUsual = async () => {
    if (adding) return;
    setError(null); setAdding(true);
    try { await addUsualPhases(project); await load(); window.dispatchEvent(new Event('mp:phases-changed')); }
    catch (e) { setError(errorText(e)); }
    finally { setAdding(false); }
  };
  if (!phases.length) {
    return (
      <section className="timeline timeline-empty" aria-label="Project timeline">
        <p className="m-0 text-sm text-muted">No timeline yet. Add the usual phases (development, prep, shoot, post, delivery), then change them in Edit project.</p>
        <button type="button" className="btn btn-tonal !w-auto self-start" disabled={adding} onClick={addUsual}>{adding ? 'Adding…' : 'Add the usual phases'}</button>
        {error && <p className="error">{error}</p>}
      </section>
    );
  }
  const today = iso(new Date());
  const first = phases.reduce((a, p) => (p.start_date < a ? p.start_date : a), phases[0].start_date);
  const last = phases.reduce((a, p) => (p.end_date > a ? p.end_date : a), phases[0].end_date);
  const span = Math.max(1, (toDate(last).getTime() - toDate(first).getTime()) / DAY + 1);
  const at = (s: string) => ((toDate(s).getTime() - toDate(first).getTime()) / DAY / span) * 100;
  // A label for each month the timeline runs through (every other one when there are many).
  const months: string[] = [];
  for (let d = new Date(toDate(first).getFullYear(), toDate(first).getMonth(), 1); d <= toDate(last); d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    months.push(d.toLocaleDateString(undefined, { month: 'short' }));
  }
  const step = Math.ceil(months.length / 8);
  return (
    <section className="timeline" aria-label="Project timeline">
      <div className="tl-track">
        {phases.map((p) => (
          <div key={p.id} className={`tl-seg ${p.end_date < today ? 'done' : p.start_date <= today && today <= p.end_date ? 'now' : ''}`}
            style={{ left: `${at(p.start_date)}%`, width: `${((toDate(p.end_date).getTime() - toDate(p.start_date).getTime()) / DAY + 1) / span * 100}%` }}
            title={`${p.name}: ${monthDay(p.start_date)} – ${monthDay(p.end_date)}`}><span>{p.name}</span></div>
        ))}
        {today >= first && today <= last && <span className="tl-today" style={{ left: `${at(today)}%` }}><i>Today</i></span>}
      </div>
      <div className="tl-labels">{months.filter((_, i) => i % step === 0).map((m, i) => <span key={i}>{m}</span>)}</div>
    </section>
  );
}

export function PhaseEditor({ projectId, phases, onChange }: { projectId: string; phases: ProjectPhase[]; onChange: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(''); const [start, setStart] = useState(''); const [end, setEnd] = useState('');
  const [adding, setAdding] = useState(false);
  const save = async (p: ProjectPhase, patch: Partial<ProjectPhase>) => {
    setError(null);
    try { await api.updatePhase(p.id, patch); onChange(); } catch (e) { setError(errorText(e)); }
  };
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (adding) return;
    setError(null); setAdding(true);
    try { await api.addPhase(projectId, { name, start_date: start, end_date: end || start }); setName(''); setStart(''); setEnd(''); onChange(); } catch (err) { setError(errorText(err)); }
    finally { setAdding(false); }
  };
  return (
    <div className="flex flex-col gap-2 pt-2">
      {phases.map((p) => (
        <div key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_9.5rem_9.5rem_auto]">
          <label className="label col-span-2 sm:col-span-1">Phase<input className="field" defaultValue={p.name} onBlur={(e) => e.target.value.trim() && e.target.value !== p.name && save(p, { name: e.target.value })} /></label>
          <label className="label">Starts<input type="date" className="field" defaultValue={p.start_date} onBlur={(e) => e.target.value && e.target.value !== p.start_date && save(p, { start_date: e.target.value })} /></label>
          <label className="label">Ends<input type="date" className="field" defaultValue={p.end_date} onBlur={(e) => e.target.value && e.target.value !== p.end_date && save(p, { end_date: e.target.value })} /></label>
          <button type="button" className="icon-btn" aria-label={`Delete ${p.name}`} onClick={async () => { try { await api.deletePhase(p.id); onChange(); } catch (e) { setError(errorText(e)); } }}><Icon name="delete" /></button>
        </div>
      ))}
      <form onSubmit={add} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_9.5rem_9.5rem_auto]">
        <label className="label col-span-2 sm:col-span-1">New phase<input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Reshoots" required /></label>
        <label className="label">Starts<input type="date" className="field" value={start} onChange={(e) => setStart(e.target.value)} required /></label>
        <label className="label">Ends<input type="date" className="field" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
        <button type="submit" className="btn col-span-2 sm:col-span-1" disabled={adding}>{adding ? 'Adding…' : 'Add'}</button>
      </form>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
