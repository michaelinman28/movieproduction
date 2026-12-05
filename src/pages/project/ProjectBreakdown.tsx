import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Section } from '../../components/Section';
import { BreakdownPrintButton, readBreakdownData, type BreakdownData } from '../../components/BreakdownSheets';
import { stripColor } from '../../components/shoot/DayVisuals';
import { EmptyStart } from '../../components/EmptyStart';
import { DATA_CHANGED, type Character, type Element } from '../../lib/api';
import { displayName, errorText, labelOf, SCENE_INT_EXT, SCENE_TIMES, shortDate } from '../../lib/format';
import { itemPath } from '../../lib/links';
import { eighthsText } from '../../lib/script';
import { CHARACTER_COLOR, LOCATION_COLOR, PLAIN_COLOR } from '../../lib/script/colors';
import { notePlain } from '../../lib/mentions';
import { useProject } from './ProjectLayout';

/**
 * Breakdown sheets on screen: one sheet per scene, built from the scene's characters, location and
 * elements (the script's highlights add them). Pick a scene above the sheet; print one or all.
 */
export function ProjectBreakdown() {
  const { project, projectId } = useProject();
  const [data, setData] = useState<BreakdownData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const load = useCallback(async () => {
    try { setData(await readBreakdownData(project)); setError(null); } catch (e) { setError(errorText(e)); }
  }, [project]);
  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener(DATA_CHANGED, again);
    return () => window.removeEventListener(DATA_CHANGED, again);
  }, [load]);

  const scenes = (data?.scenes ?? []).filter((s) => s.status !== 'omitted');
  const sceneId = params.get('scene') && scenes.some((s) => s.id === params.get('scene')) ? params.get('scene')! : scenes[0]?.id ?? null;
  const scene = scenes.find((s) => s.id === sceneId) ?? null;
  const pick = (id: string) => setParams((p) => { const n = new URLSearchParams(p); n.set('scene', id); return n; }, { replace: true });

  return (
    <Section id="project.breakdown" title="Breakdown sheets" summary="One sheet per scene, from the script's highlights and each scene's links"
      actions={scenes.length ? <BreakdownPrintButton project={project} label={<><span className="hidden sm:inline">Print all scenes or save as PDF</span><span className="sm:hidden">Print all / PDF</span></>}
        title="Breakdown sheets for every scene, one page each, in one PDF" /> : undefined}
      bodyClassName="flex flex-col gap-4">
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="text-muted">Loading…</p>}
      {data && !scenes.length && (
        <EmptyStart title="No scenes yet" help="project/script">
          A breakdown sheet lists everything a scene needs: its cast, location and elements by department. Add scenes on the <Link to={`/projects/${projectId}/scenes`}>Scenes</Link> page or import the script.
        </EmptyStart>
      )}
      {scenes.length > 0 && (
        <div className="chips" role="group" aria-label="Scene">
          {scenes.map((s) => <button key={s.id} type="button" className="chip" aria-pressed={s.id === sceneId} onClick={() => pick(s.id)}>Sc {s.number}</button>)}
        </div>
      )}
      {data && scene && <Sheet data={data} sceneId={scene.id} projectId={projectId} printButton={
        <BreakdownPrintButton project={project} sceneIds={[scene.id]} label={`Print scene ${scene.number}`} title={`Print scene ${scene.number}'s breakdown sheet, or save it as a PDF`} />} />}
    </Section>
  );
}

function Sheet({ data, sceneId, projectId, printButton }: { data: BreakdownData; sceneId: string; projectId: string; printButton: React.ReactNode }) {
  const scene = data.scenes.find((s) => s.id === sceneId)!;
  const location = data.locations.find((l) => l.id === scene.location_id) ?? null;
  const days = data.days.filter((d) => d.scene_ids.includes(scene.id)).sort((a, b) => a.shoot_date.localeCompare(b.shoot_date));
  const cast = scene.character_ids.map((id) => data.characters.find((c) => c.id === id)).filter((c): c is Character => !!c)
    .sort((a, b) => (a.cast_number ?? 999) - (b.cast_number ?? 999))
    .map((c) => ({ c, look: c.scenes.find((x) => x.scene_id === scene.id)?.look_note ?? null }));
  const els = scene.element_ids.map((id) => data.elements.find((e) => e.id === id)).filter((e): e is Element => !!e);
  const groups = [...data.categories.map((cat) => ({ key: cat.id, name: cat.name, color: cat.color })), { key: '', name: 'Other elements', color: PLAIN_COLOR }]
    .map((g) => ({ ...g, items: els.filter((e) => (e.category_id && data.categories.some((c) => c.id === e.category_id) ? e.category_id : '') === g.key).sort((a, b) => a.name.localeCompare(b.name)) }))
    .filter((g) => g.items.length || g.key);
  const notes = data.notes.filter((n) => n.item.id === scene.id).sort((a, b) => a.at.localeCompare(b.at));
  const noteFor = (e: Element) => e.scenes.find((x) => x.scene_id === scene.id)?.note ?? null;
  const heading = [scene.int_ext && !/^(INT|EXT|I\/E)\b/i.test(scene.set_name ?? '') ? labelOf(SCENE_INT_EXT, scene.int_ext) + '.' : '', scene.set_name ?? '', scene.time_of_day ? `- ${labelOf(SCENE_TIMES, scene.time_of_day)}` : ''].filter(Boolean).join(' ').toUpperCase();
  return (
    <div className="bdv">
      <div className="bdv-top" style={{ background: stripColor(scene) }}>
        <div><small>Scene</small><b><Link to={itemPath.scene(projectId, scene.id)}>{scene.number}</Link></b></div>
        <div className="bdv-set"><small>Set</small><b>{heading || '–'}</b>{scene.synopsis && <span>{scene.synopsis}</span>}</div>
        <div><small>Pages</small><b>{scene.pages_eighths != null ? eighthsText(scene.pages_eighths) : '–'}</b></div>
        <div><small>Shoot day</small><b>{days.length ? days.map((d) => `Day ${d.day_number}`).join(', ') : '–'}</b>{days[0] && <span>{shortDate(days[0].shoot_date)}</span>}</div>
      </div>
      <div className="bdv-grid">
        <Box title="Cast" color={CHARACTER_COLOR}>
          {cast.map(({ c, look }) => <li key={c.id}><Link to={itemPath.character(projectId, c.id)}>{c.cast_number ? `${c.cast_number}. ` : ''}{c.name}</Link>{look && <span className="text-muted"> · {look}</span>}</li>)}
        </Box>
        <Box title="Location" color={LOCATION_COLOR}>
          {location && <li><Link to={itemPath.location(projectId, location.id)}>{location.name}</Link>{location.address && <span className="block text-muted">{location.address}</span>}</li>}
        </Box>
        {groups.map((g) => (
          <Box key={g.key || 'none'} title={g.name} color={g.color}>
            {g.items.map((e) => <li key={e.id}><Link to={itemPath.element(projectId, e.id)}>{e.name}</Link>{e.quantity != null && e.quantity !== 1 ? ` (${e.quantity})` : ''}{noteFor(e) && <span className="text-muted"> · {noteFor(e)}</span>}</li>)}
          </Box>
        ))}
        {scene.needs && <Box title="Other needs" color={PLAIN_COLOR}><li>{scene.needs}</li></Box>}
        <Box title="Notes" color="var(--color-muted)">
          {notes.map((n) => <li key={n.key}>{notePlain(n.body)} <span className="text-muted">({n.author ? displayName(n.author) : 'Someone'}, {shortDate(n.at.slice(0, 10))})</span></li>)}
        </Box>
      </div>
      <div className="bdv-foot">{printButton}</div>
    </div>
  );
}

function Box({ title, color, children }: { title: string; color: string; children: React.ReactNode }) {
  const list = (Array.isArray(children) ? children.flat() : [children]).filter(Boolean);
  return (
    <div className="bdv-box">
      <div className="bdv-h" style={{ ['--c' as string]: color }}>{title}</div>
      <ul>{list.length ? children : <li className="text-muted">—</li>}</ul>
    </div>
  );
}
