import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, type Location, type ProjectDetail, type ProjectPhase, type Scene, type ShootDay } from '../../lib/api';
import { errorText, pagesLabel, shortDate } from '../../lib/format';
import { itemPath } from '../../lib/links';
import { Icon } from '../../components/Icon';
import { Confirmations, DateTile, DayFacts, sceneHeading, stripColor } from '../../components/shoot/DayVisuals';

/**
 * The Overview's "Up next" card: the next shoot day (or today's) with its location, call and
 * wrap, pages and weather, who has confirmed, its scenes as strips, and Call sheet / Edit day /
 * Remind the people who haven't confirmed.
 */
export function UpNext({ day, scenes, places, projectId }: { day: ShootDay; scenes: Scene[]; places: Location[]; projectId: string }) {
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const byId = new Map(scenes.map((s) => [s.id, s]));
  const dayScenes = day.scene_ids.map((id) => byId.get(id)).filter((s): s is Scene => !!s);
  const today = new Date(); const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const waiting = day.version ? day.called - day.confirmed : 0;
  const remind = async () => {
    setBusy(true);
    try { const r = await api.remindUnconfirmed(day.id); setNote(r.reminded ? `Reminded ${r.reminded} ${r.reminded === 1 ? 'person' : 'people'}.` : 'Everyone who can be reminded already has been, or has no account yet.'); }
    catch (e) { setNote(errorText(e)); }
    setBusy(false);
  };
  return (
    <section className="up-next" aria-label="Up next">
      <DateTile date={day.shoot_date} filled size="lg" />
      <div className="flex min-w-0 flex-col gap-2.5">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-accent"><Icon name="videocam" size={18} />
          {day.shoot_date === iso ? 'Shooting today' : 'Up next'} · Shoot day {day.day_number} of {day.total_days}
        </span>
        <h2><Link to={itemPath.callSheet(projectId, day.id)} className="text-fg no-underline hover:text-accent">{day.title || places[0]?.name || shortDate(day.shoot_date)}</Link></h2>
        {places.length > 0 && (
          <p className="text-sm text-muted">
            {places.map((l, i) => <span key={l.id}>{i > 0 && ', '}<Link to={itemPath.location(projectId, l.id)}>{l.name}</Link></span>)}
          </p>
        )}
        <DayFacts day={day} />
        <div className="flex max-w-xl flex-wrap items-center gap-x-5 gap-y-3"><Confirmations day={day} />
          {waiting > 0 && <span className="text-sm text-muted">{waiting} still to confirm</span>}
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
          <Link key={s.id} to={itemPath.scene(projectId, s.id)} className="strip" style={{ background: stripColor(s) }}>
            <span className="sc">{s.number}</span><span className="set">{sceneHeading(s)}</span><span className="pg">{pagesLabel(s.pages_eighths)}</span>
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
function usualPhases(project: ProjectDetail) {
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

/**
 * The project's phases on one line, with today marked. Company admins add the usual five
 * (dated around the shoot) or edit the list: name, start and end.
 */
export function PhaseTimeline({ project, isAdmin }: { project: ProjectDetail; isAdmin: boolean }) {
  const [phases, setPhases] = useState<ProjectPhase[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = () => api.phases(project.id).then(setPhases, () => setPhases([]));
  useEffect(() => { load(); }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!phases) return null;
  if (!phases.length && !isAdmin) return null;
  const today = iso(new Date());
  const first = phases.length ? phases.reduce((a, p) => (p.start_date < a ? p.start_date : a), phases[0].start_date) : today;
  const last = phases.length ? phases.reduce((a, p) => (p.end_date > a ? p.end_date : a), phases[0].end_date) : today;
  const span = Math.max(1, (toDate(last).getTime() - toDate(first).getTime()) / DAY + 1);
  const at = (s: string) => ((toDate(s).getTime() - toDate(first).getTime()) / DAY / span) * 100;
  const now = phases.find((p) => p.start_date <= today && today <= p.end_date);
  const addUsual = async () => {
    setError(null);
    try { for (const [i, p] of usualPhases(project).entries()) await api.addPhase(project.id, { ...p, sort_order: i + 1 }); await load(); }
    catch (e) { setError(errorText(e)); }
  };
  return (
    <section className="timeline" aria-label="Project timeline">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b className="text-sm">{now ? `${now.name}: day ${Math.round((toDate(today).getTime() - toDate(now.start_date).getTime()) / DAY) + 1} of ${Math.round((toDate(now.end_date).getTime() - toDate(now.start_date).getTime()) / DAY) + 1}` : phases.length ? 'Timeline' : 'No timeline yet'}</b>
        {isAdmin && (phases.length
          ? <button type="button" className="btn-link min-h-9 text-sm" onClick={() => setEditing((e) => !e)}>{editing ? 'Done' : 'Edit phases'}</button>
          : <button type="button" className="btn-link min-h-9 text-sm" onClick={addUsual}>Add the usual phases</button>)}
      </div>
      {phases.length > 0 && (
        <>
          <div className="tl-track">
            {phases.map((p) => (
              <div key={p.id} className={`tl-seg ${p.end_date < today ? 'done' : p === now ? 'now' : ''}`}
                style={{ left: `${at(p.start_date)}%`, width: `${((toDate(p.end_date).getTime() - toDate(p.start_date).getTime()) / DAY + 1) / span * 100}%` }}
                title={`${p.name}: ${monthDay(p.start_date)} – ${monthDay(p.end_date)}`}><span>{p.name}</span></div>
            ))}
            {today >= first && today <= last && <i className="tl-today" style={{ left: `${at(today)}%` }} aria-hidden="true" />}
          </div>
          <div className="flex justify-between text-xs text-muted"><span>{monthDay(first)}</span><span>Today, {monthDay(today)}</span><span>{monthDay(last)}</span></div>
        </>
      )}
      {editing && <PhaseEditor projectId={project.id} phases={phases} onChange={load} />}
      {error && <p className="error">{error}</p>}
    </section>
  );
}

function PhaseEditor({ projectId, phases, onChange }: { projectId: string; phases: ProjectPhase[]; onChange: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(''); const [start, setStart] = useState(''); const [end, setEnd] = useState('');
  const save = async (p: ProjectPhase, patch: Partial<ProjectPhase>) => {
    setError(null);
    try { await api.updatePhase(p.id, patch); onChange(); } catch (e) { setError(errorText(e)); }
  };
  const add = async (e: FormEvent) => {
    e.preventDefault(); setError(null);
    try { await api.addPhase(projectId, { name, start_date: start, end_date: end || start }); setName(''); setStart(''); setEnd(''); onChange(); } catch (err) { setError(errorText(err)); }
  };
  return (
    <div className="flex flex-col gap-2 pt-2">
      {phases.map((p) => (
        <div key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
          <label className="label col-span-2 sm:col-span-1">Phase<input className="field" defaultValue={p.name} onBlur={(e) => e.target.value.trim() && e.target.value !== p.name && save(p, { name: e.target.value })} /></label>
          <label className="label">Starts<input type="date" className="field" defaultValue={p.start_date} onBlur={(e) => e.target.value && e.target.value !== p.start_date && save(p, { start_date: e.target.value })} /></label>
          <label className="label">Ends<input type="date" className="field" defaultValue={p.end_date} onBlur={(e) => e.target.value && e.target.value !== p.end_date && save(p, { end_date: e.target.value })} /></label>
          <button type="button" className="icon-btn" aria-label={`Delete ${p.name}`} onClick={async () => { try { await api.deletePhase(p.id); onChange(); } catch (e) { setError(errorText(e)); } }}><Icon name="delete" /></button>
        </div>
      ))}
      <form onSubmit={add} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
        <label className="label col-span-2 sm:col-span-1">New phase<input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Reshoots" required /></label>
        <label className="label">Starts<input type="date" className="field" value={start} onChange={(e) => setStart(e.target.value)} required /></label>
        <label className="label">Ends<input type="date" className="field" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
        <button type="submit" className="btn col-span-2 sm:col-span-1">Add</button>
      </form>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
