import { useCallback, useEffect, useMemo, useState, type DragEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { usePageAdds } from '../../lib/pageAdds';
import { api, refreshing, type Character, type Scene, type ShootDay, type ShootDayItem } from '../../lib/api';
import { clockLabel, errorText, pagesLabel, shortDate, SCENE_INT_EXT, SCENE_TIMES } from '../../lib/format';
import { itemPath } from '../../lib/links';
import { useProject } from './ProjectLayout';
import { Icon } from '../../components/Icon';
import { Menu, MenuDivider, MenuItem } from '../../components/Menu';
import { TableHint } from '../../components/TableHint';
import { EmptyStart } from '../../components/EmptyStart';
import { Section } from '../../components/Section';
import { StripLegend, stripColor } from '../../components/shoot/DayVisuals';

const UNSCHEDULED = 'none';

/**
 * The Stripboard: the shooting schedule as a board of coloured strips, one per scene, under a
 * banner for each shoot day. Drag a strip (or use its ⋮ menu on an iPad) to move it within a day,
 * to another day, or off the schedule; each day's pages add up as you go. It's the same record
 * as each day's Schedule on the Shoot days page and its call sheet: moving a strip changes them.
 */
export function ProjectStripboard() {
  const { projectId, project, locations } = useProject();
  const readOnly = project.view === 'cast';
  const navigate = useNavigate();
  // A new day opens its blank form on the Shoot days page; its strips are then dragged in here.
  usePageAdds(readOnly ? [] : [{ key: 'shoot-day', label: 'New shoot day', icon: 'calendar_month', go: () => navigate(`/projects/${projectId}/shoot-days?add=1`) }]);
  const [days, setDays] = useState<ShootDay[] | null>(null);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [items, setItems] = useState<ShootDayItem[]>([]);
  const [chars, setChars] = useState<Character[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState<{ item?: ShootDayItem; scene: Scene } | null>(null);
  const [over, setOver] = useState<{ day: string; index: number } | null>(null);

  const load = useCallback(async () => {
    try {
      const [d, s, i, c] = await Promise.all([api.shootDays(projectId), api.scenes(projectId), api.allShootDayItems(projectId), api.characters(projectId)]);
      setDays(d.sort((a, b) => a.shoot_date.localeCompare(b.shoot_date))); setScenes(s); setItems(i); setChars(c);
    } catch (e) { setError(errorText(e)); setDays([]); }
  }, [projectId]);
  useEffect(() => { load(); }, [load]);

  const sceneById = useMemo(() => new Map(scenes.map((s) => [s.id, s])), [scenes]);
  const castNo = useMemo(() => new Map(chars.map((c) => [c.id, c.cast_number])), [chars]);
  const byDay = useMemo(() => {
    const m = new Map<string, ShootDayItem[]>();
    for (const it of [...items].sort((a, b) => a.sort_order - b.sort_order)) m.set(it.shoot_day_id, [...(m.get(it.shoot_day_id) ?? []), it]);
    return m;
  }, [items]);
  const onADay = new Set(items.filter((i) => i.scene_id).map((i) => i.scene_id!));
  const unscheduled = scenes.filter((s) => !onADay.has(s.id) && s.status !== 'omitted' && s.status !== 'shot')
    .sort((a, b) => a.sort_order - b.sort_order);

  /** Put a scene at `index` among the scene strips of `dayId` (or off the schedule). */
  async function move(scene: Scene, from: ShootDayItem | undefined, dayId: string, index: number) {
    setBusy(true); setError(null);
    try {
      if (dayId === UNSCHEDULED) {
        if (from) await api.deleteShootDayItem(from.id);
      } else {
        let item = from;
        if (!from || from.shoot_day_id !== dayId) {
          if (from) await api.deleteShootDayItem(from.id);
          item = await api.addShootDayItem(dayId, { kind: 'scene', scene_id: scene.id });
        }
        // The day's new order: its other items keep their places; the scene goes before the `index`-th scene strip.
        const list = (byDay.get(dayId) ?? []).filter((i) => i.id !== item!.id);
        const sceneSlots = list.filter((i) => i.kind === 'scene');
        const before = sceneSlots[index];
        const at = before ? list.indexOf(before) : list.length;
        const ids = [...list.slice(0, at).map((i) => i.id), item!.id, ...list.slice(at).map((i) => i.id)];
        await api.orderShootDayItems(dayId, ids);
      }
      await load();
    } catch (e) { setError(errorText(e)); }
    setBusy(false); setDrag(null); setOver(null);
  }

  const dropOn = (dayId: string, index: number) => (e: DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (drag) move(drag.scene, drag.item, dayId, index);
  };
  const overOn = (dayId: string, index: number) => (e: DragEvent) => {
    if (!drag) return; e.preventDefault(); e.stopPropagation();
    if (over?.day !== dayId || over.index !== index) setOver({ day: dayId, index });
  };

  if (!days) return <p className="text-muted">Loading…</p>;
  const total = scenes.filter((s) => s.status !== 'omitted').reduce((n, s) => n + (s.pages_eighths ?? 0), 0);

  const strip = (scene: Scene, item: ShootDayItem | undefined, dayId: string, index: number) => {
    const ie = SCENE_INT_EXT.find((x) => x.value === scene.int_ext)?.label ?? '';
    const tod = SCENE_TIMES.find((x) => x.value === scene.time_of_day)?.label ?? '';
    const cast = scene.character_ids.map((id) => castNo.get(id)).filter((n): n is number => n != null).sort((a, b) => a - b);
    return (
      <div key={item?.id ?? scene.id} className={`board-strip ${over?.day === dayId && over.index === index ? 'drop-before' : ''} ${drag?.scene.id === scene.id ? 'dragging' : ''}`}
        style={{ background: stripColor(scene) }} draggable={!readOnly && !busy}
        onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', scene.id); setDrag({ item, scene }); }}
        onDragEnd={() => { setDrag(null); setOver(null); }}
        onDragOver={overOn(dayId, index)} onDrop={dropOn(dayId, index)}>
        {!readOnly && <span className="grip" aria-hidden="true"><Icon name="drag_indicator" size={20} /></span>}
        <Link to={itemPath.scene(projectId, scene.id)} className="sc" title={`Open scene ${scene.number}`}>{scene.number}</Link>
        <span className="set">{[/^(INT|EXT|I\/E)\b/i.test(scene.set_name ?? '') ? scene.set_name : [ie && `${ie}.`, scene.set_name].filter(Boolean).join(' '), tod.toUpperCase()].filter(Boolean).join(' · ')}{scene.synopsis && <small>{scene.synopsis}</small>}</span>
        <span className="cast" title="Cast numbers">{cast.map((n) => <i key={n}>{n}</i>)}</span>
        <span className="pg">{pagesLabel(scene.pages_eighths)}</span>
        {!readOnly && (<span className="grid">
          <Menu label={`Move scene ${scene.number}`} button={<Icon name="more_vert" size={20} />} buttonClass="icon-btn !h-10 !w-10">
            {(close) => (<>
              {dayId !== UNSCHEDULED && index > 0 && <MenuItem onSelect={() => { close(); move(scene, item, dayId, index - 1); }}>Move up</MenuItem>}
              {dayId !== UNSCHEDULED && index < (byDay.get(dayId) ?? []).filter((i) => i.kind === 'scene').length - 1 && <MenuItem onSelect={() => { close(); move(scene, item, dayId, index + 2); }}>Move down</MenuItem>}
              <MenuDivider />
              {days.filter((d) => d.id !== dayId).map((d) => (
                <MenuItem key={d.id} onSelect={() => { close(); move(scene, item, d.id, 9999); }}>Move to Day {d.day_number} · {shortDate(d.shoot_date)}</MenuItem>
              ))}
              {dayId !== UNSCHEDULED && <MenuItem onSelect={() => { close(); move(scene, item, UNSCHEDULED, 0); }}>Take off the schedule</MenuItem>}
            </>)}
          </Menu>
        </span>)}
      </div>
    );
  };

  const dropZone = (dayId: string, count: number) => (
    <div className={`board-drop ${over?.day === dayId && over.index === count ? 'on' : ''}`} onDragOver={overOn(dayId, count)} onDrop={dropOn(dayId, count)}>
      {count === 0 ? (dayId === UNSCHEDULED ? 'Every scene is on a day' : 'Drop scenes here') : ''}
    </div>
  );

  return (
    <Section id="project.stripboard" title="Stripboard" bodyClassName="flex flex-col gap-4"
      summary={`${days.length} shoot ${days.length === 1 ? 'day' : 'days'} · ${pagesLabel(total) || 0} pages · ${unscheduled.length} not scheduled · drag strips to reschedule`}
      actions={<>
        <Link to={`/projects/${projectId}/shoot-days`} className="btn btn-tonal !w-auto no-underline"><Icon name="calendar_month" size={20} />Shoot days</Link>
        <button type="button" className="btn-link min-h-11 underline" title="Print the stripboard, or save it as a PDF" onClick={() => window.print()}>
          <span className="hidden sm:inline">Print or save as PDF</span><span className="sm:hidden">Print / PDF</span>
        </button>
        <button type="button" className="icon-btn" aria-label="Refresh" title="Refresh" onClick={() => refreshing(load)}><Icon name="refresh" /></button>
      </>}>
      <StripLegend />
      {!readOnly && <TableHint more="The numbers on the right are the cast numbers. Tap a scene number to open the scene.">
        Drag a strip to move it, or tap its ⋮ to move it to another day.
      </TableHint>}
      {error && <p className="error">{error}</p>}
      {!days.length && (
        <EmptyStart title="No shoot days yet" help="project/stripboard" helpLabel="How the stripboard works">
          <p>The stripboard lays every scene out as a coloured strip under the day you shoot it. Add your shoot days first, then drag scenes onto them.</p>
          <p><Link to={`/projects/${projectId}/shoot-days`}>Add shoot days</Link></p>
        </EmptyStart>
      )}
      <div className={`board ${busy ? 'opacity-70' : ''}`} aria-busy={busy}>
        {days.map((d) => {
          const dayItems = (byDay.get(d.id) ?? []);
          const sceneItems = dayItems.filter((i) => i.kind === 'scene' && i.scene_id && sceneById.has(i.scene_id));
          const pages = sceneItems.reduce((n, i) => n + (sceneById.get(i.scene_id!)!.pages_eighths ?? 0), 0);
          const place = locations.find((l) => l.id === d.location_ids[0]);
          return (
            <section key={d.id} className="board-day" aria-label={`Day ${d.day_number}`}>
              <Link to={itemPath.callSheet(projectId, d.id)} className="day-break">
                <Icon name="movie" size={20} />
                <b>Day {d.day_number} · {shortDate(d.shoot_date)}</b>
                <span className="opacity-75 text-[13px]">{[place?.name, d.crew_call && `call ${clockLabel(d.crew_call)}`, `day ${d.day_number} of ${d.total_days}`].filter(Boolean).join(' · ')}</span>
                <b className="ml-auto">{pagesLabel(pages) || 0} pages</b>
              </Link>
              {sceneItems.map((i, k) => strip(sceneById.get(i.scene_id!)!, i, d.id, k))}
              {!readOnly && dropZone(d.id, sceneItems.length)}
            </section>
          );
        })}
        <section className="board-day" aria-label="Not scheduled">
          <div className="day-break off"><b>Not scheduled</b><span>{unscheduled.length} {unscheduled.length === 1 ? 'scene' : 'scenes'}</span>
            <span className="ml-auto">{pagesLabel(unscheduled.reduce((n, s) => n + (s.pages_eighths ?? 0), 0)) || 0} pages</span></div>
          {unscheduled.map((s, k) => strip(s, undefined, UNSCHEDULED, k))}
          {!readOnly && dropZone(UNSCHEDULED, unscheduled.length)}
        </section>
      </div>
    </Section>
  );
}
