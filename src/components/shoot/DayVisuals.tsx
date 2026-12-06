import { Link } from 'react-router-dom';
import type { Location, Scene, ShootDay } from '../../lib/api';
import { clockLabel, pagesLabel, shortDate, SCENE_INT_EXT, SCENE_TIMES } from '../../lib/format';
import { itemPath } from '../../lib/links';
import { Icon } from '../Icon';

/** A scene's strip colour (stripboard convention): interior/exterior by day/night, and dusk/dawn. */
export function stripColor(s: Pick<Scene, 'int_ext' | 'time_of_day'>) {
  if (s.time_of_day === 'dusk' || s.time_of_day === 'dawn') return 'var(--color-strip-dusk)';
  const night = s.time_of_day === 'night';
  if (s.int_ext === 'int') return night ? 'var(--color-strip-int-night)' : 'var(--color-strip-int-day)';
  return night ? 'var(--color-strip-ext-night)' : 'var(--color-strip-ext-day)';
}
/** "INT. KITCHEN - NIGHT" from a scene's parts. */
export function sceneHeading(s: Pick<Scene, 'int_ext' | 'set_name' | 'time_of_day'>) {
  const set = (s.set_name ?? '').trim().toUpperCase();
  const ie = SCENE_INT_EXT.find((x) => x.value === s.int_ext)?.label;
  const tod = SCENE_TIMES.find((x) => x.value === s.time_of_day)?.label.toUpperCase();
  // An imported set name may already be a whole heading ("INT. HOME - KITCHEN").
  const head = /^(INT|EXT|I\/E|INT\/EXT|EST)\b/.test(set) || !ie ? set : `${ie}. ${set}`;
  return tod && !head.endsWith(` ${tod}`) ? `${head} - ${tod}` : head;
}

/** A date as a Material tile: DEC / 7 / MON. The next day is filled. */
export function DateTile({ date, filled = false, size = 'md', weekdayFirst = false }: { date: string; filled?: boolean; size?: 'md' | 'lg'; /** MON / 7 / DEC (the Overview) instead of DEC / 7 / MON. */ weekdayFirst?: boolean }) {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const mon = dt.toLocaleDateString(undefined, { month: 'short' }).toUpperCase();
  const wd = dt.toLocaleDateString(undefined, { weekday: 'short' }).toUpperCase();
  return (
    <span aria-hidden="true" className={`date-tile ${filled ? 'filled' : ''} ${size}`}>
      <small>{weekdayFirst ? wd : mon}</small><b>{d}</b><small>{weekdayFirst ? mon : wd}</small>
    </span>
  );
}

/** The day's scenes as one bar of coloured strips, each as wide as its pages. */
export function SceneStripBar({ scenes, projectId }: { scenes: Scene[]; projectId: string }) {
  if (!scenes.length) return <p className="text-sm text-muted">No scenes scheduled yet</p>;
  return (
    <div className="strip-bar" aria-label={`Scenes ${scenes.map((s) => s.number).join(', ')}`}>
      {scenes.map((s) => (
        <Link key={s.id} to={itemPath.scene(projectId, s.id)} style={{ flex: Math.max(s.pages_eighths ?? 4, 2), background: stripColor(s) }}
          title={`Scene ${s.number} · ${sceneHeading(s)}${s.pages_eighths ? ` · ${pagesLabel(s.pages_eighths)} pages` : ''}`}>{s.number}</Link>
      ))}
    </div>
  );
}

/** Call, wrap, pages and weather on one line. */
export function DayFacts({ day }: { day: ShootDay }) {
  return (
    <div className="facts-row">
      {day.crew_call && <span><Icon name="alarm" size={18} />Call <b>{clockLabel(day.crew_call)}</b></span>}
      {day.wrap && <span><Icon name="bedtime" size={18} />Wrap <b>{clockLabel(day.wrap)}</b></span>}
      <span><Icon name="description" size={18} /><b>{pagesLabel(day.pages_eighths) || '0'}</b> pages</span>
      {day.weather && <span><Icon name="partly_cloudy_day" size={18} />{day.weather.split(',')[0]}</span>}
      {day.sunset && <span><Icon name="wb_twilight" size={18} />Sunset {clockLabel(day.sunset)}</span>}
    </div>
  );
}

/** Who has confirmed their call, as a bar (or "not sent yet"). */
export function Confirmations({ day }: { day: ShootDay }) {
  if (!day.version) return <p className="flex items-center gap-1.5 text-sm text-muted"><Icon name="schedule_send" size={18} />Call sheet not sent yet</p>;
  return (
    <div className="flex min-w-40 flex-1 flex-col gap-1 text-sm">
      <span className="flex justify-between"><span className="flex items-center gap-1.5"><Icon name="how_to_reg" size={18} />Confirmed</span><b>{day.confirmed} of {day.called}</b></span>
      <span className="meter"><i style={{ width: `${day.called ? (day.confirmed / day.called) * 100 : 0}%` }} /></span>
    </div>
  );
}

export function SheetChip({ day }: { day: ShootDay }) {
  return day.version
    ? <span className="chip-status ok">Sent v{day.version}</span>
    : <span className="chip-status">Draft</span>;
}

/**
 * One shoot day as a row (Shoot days page): date tile, location, call/wrap/pages/weather,
 * its scenes as a strip bar, confirmations, and a Call sheet button. Tapping the card opens its form (Shoot days). The next day is highlighted.
 */
/** A shoot day as a card row. With onEdit (Shoot days), tapping the card opens its form below the cards; otherwise Edit day links there. */
export function DayRow({ day, scenes, places, projectId, next, selected, onEdit }: { day: ShootDay; scenes: Scene[]; places: Location[]; projectId: string; next: boolean; selected?: boolean; onEdit?: () => void }) {
  const base = `/projects/${projectId}`;
  return (
    <article className={`day-row ${next ? 'is-next' : ''} ${selected ? 'is-selected on' : ''} ${onEdit ? 'cursor-pointer' : ''}`}
      data-card={onEdit ? '' : undefined} aria-current={selected || undefined}
      onClick={onEdit ? (e) => { if (!(e.target as HTMLElement).closest('a, button')) onEdit(); } : undefined}>
      <DateTile date={day.shoot_date} filled={next} />
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-muted">
          <span>Shoot day {day.day_number}</span>{next && <span className="text-accent">Next up</span>}<SheetChip day={day} />
        </div>
        <h3 className="m-0 text-xl leading-tight font-semibold">
          {onEdit ? (day.title || places[0]?.name || shortDate(day.shoot_date))
            : <Link to={itemPath.callSheet(projectId, day.id)} className="text-fg no-underline hover:text-accent">{day.title || places[0]?.name || shortDate(day.shoot_date)}</Link>}
        </h3>
        {places.length > (day.title ? 0 : 1) && (
          <p className="text-sm text-muted">{places.slice(day.title ? 0 : 1).map((l, i) => <span key={l.id}>{i > 0 && ', '}<Link to={itemPath.location(projectId, l.id)}>{l.name}</Link></span>)}</p>
        )}
        <DayFacts day={day} />
        <SceneStripBar scenes={scenes} projectId={projectId} />
      </div>
      <div className="day-side">
        <Confirmations day={day} />
        <div className="flex flex-wrap gap-1">
          <Link to={`${base}/shoot-days/${day.id}`} className="btn btn-tonal !w-auto no-underline"><Icon name="assignment" size={20} />Call sheet</Link>
          {!onEdit && <Link to={itemPath.shootDay(projectId, day.id)} className="btn-link gap-1.5 px-3 no-underline"><Icon name="edit" size={18} />Edit day</Link>}
          {onEdit && <button type="button" className="sr-only" aria-pressed={selected} onClick={onEdit}>Open {day.title || shortDate(day.shoot_date)}'s details</button>}
        </div>
      </div>
    </article>
  );
}

/** The strip colours, as a small key (Scenes, Stripboard). */
export function StripLegend() {
  const items: [string, string][] = [['INT day', 'var(--color-strip-int-day)'], ['EXT day', 'var(--color-strip-ext-day)'], ['Dawn or dusk', 'var(--color-strip-dusk)'], ['INT night', 'var(--color-strip-int-night)'], ['EXT night', 'var(--color-strip-ext-night)']];
  return (
    <ul className="strip-legend" aria-label="Strip colours">
      {items.map(([label, c]) => <li key={label}><i style={{ background: c }} />{label}</li>)}
    </ul>
  );
}
