import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Section, openSection } from '../Section';
import { BreakdownPrintButton } from '../BreakdownSheets';
import { useProject } from '../../pages/project/ProjectLayout';
import type { Element, ElementCategory, Scene, ScriptLine, ScriptPass } from '../../lib/api';
import { departments, passProgress } from '../../lib/script/passes';
import { itemPath } from '../../lib/links';

/**
 * How far the breakdown has got: scenes broken down out of the script's scenes, and the
 * loose ends still to tidy (scenes with no location or characters, elements with no
 * category, sets with no location). Each scene number jumps to it in the script.
 */
export function ScriptProgress({ projectId, lines, scenes, elements, categories, passes, setsWithout, card = false }: {
  /** In a card beside the script: a smaller heading, folded until opened. */
  card?: boolean;
  projectId: string; lines: ScriptLine[]; scenes: Scene[]; elements: Element[]; categories: ElementCategory[];
  /** The scenes each department has checked. */
  passes: ScriptPass[];
  /** Sets with no location (from Sets and locations). */
  setsWithout: number;
}) {
  const { project } = useProject();
  // The script's scenes, in script order, with the heading each starts at.
  const byId = new Map(scenes.map((s) => [s.id, s]));
  const inScript: { scene: Scene; headId: string }[] = [];
  const seen = new Set<string>();
  for (const l of lines) {
    if (l.kind !== 'heading' || !l.scene_id || seen.has(l.scene_id)) continue;
    const s = byId.get(l.scene_id);
    if (s) { inScript.push({ scene: s, headId: l.id }); seen.add(s.id); }
  }
  const total = inScript.length;
  const done = inScript.filter((x) => x.scene.breakdown === 'done').length;
  const started = inScript.filter((x) => x.scene.breakdown === 'in_progress').length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const noLocation = inScript.filter((x) => !x.scene.location_id);
  const noCast = inScript.filter((x) => !x.scene.character_ids.length);
  const notDone = inScript.filter((x) => x.scene.breakdown !== 'done');
  const catIds = new Set(categories.map((c) => c.id));
  const uncategorised = elements.filter((e) => !e.category_id || !catIds.has(e.category_id));

  // Department passes: only the ones started, Cast and Locations first.
  const progress = passProgress(passes, new Set(inScript.map((x) => x.scene.id)));
  const passing = departments(categories).filter((d) => progress.get(d.key)?.size);

  const jump = (headId: string) => document.getElementById(`line-${headId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const Scenes = ({ list }: { list: { scene: Scene; headId: string }[] }) => (
    <span className="flex flex-wrap gap-1">
      {list.map((x) => (
        <button key={x.scene.id} type="button" className="script-scene-chip" onClick={() => jump(x.headId)} title={`Go to scene ${x.scene.number} in the script`}>
          {x.scene.number}
        </button>
      ))}
    </span>
  );

  const items: { ok: boolean; label: string; body?: ReactNode }[] = [
    { ok: !notDone.length, label: notDone.length ? `${notDone.length} ${notDone.length === 1 ? 'scene isn\'t' : 'scenes aren\'t'} broken down yet` : 'Every scene is broken down', body: notDone.length ? <Scenes list={notDone} /> : undefined },
    { ok: !noLocation.length, label: noLocation.length ? `${noLocation.length} ${noLocation.length === 1 ? 'scene has' : 'scenes have'} no location` : 'Every scene has a location', body: noLocation.length ? <Scenes list={noLocation} /> : undefined },
    { ok: !noCast.length, label: noCast.length ? `${noCast.length} ${noCast.length === 1 ? 'scene has' : 'scenes have'} no characters` : 'Every scene has characters', body: noCast.length ? <Scenes list={noCast} /> : undefined },
    {
      ok: !setsWithout, label: setsWithout ? `${setsWithout} ${setsWithout === 1 ? 'set has' : 'sets have'} no location` : 'Every set has a location',
      body: setsWithout ? <button type="button" className="btn-link text-sm" onClick={() => { openSection('project.script.sets'); document.getElementById('script-sets')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>Pick them in Sets and locations</button> : undefined,
    },
    {
      ok: !uncategorised.length, label: uncategorised.length ? `${uncategorised.length} ${uncategorised.length === 1 ? 'element has' : 'elements have'} no category` : 'Every element has a category',
      body: uncategorised.length ? (
        <span className="flex flex-wrap gap-x-3">
          {uncategorised.map((e) => <Link key={e.id} to={itemPath.element(projectId, e.id)} className="inline-flex min-h-9 items-center text-sm">{e.name}</Link>)}
        </span>
      ) : undefined,
    },
  ];

  return (
    <Section id="project.script.progress" title="Breakdown progress" level={card ? 'h4' : 'h2'} defaultCollapsed={card} summary={total ? `${done} of ${total} scenes broken down` : undefined} bodyClassName="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <div className="script-progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Scenes broken down">
          <span style={{ width: `${pct}%` }} />
        </div>
        <p className="m-0 text-sm text-muted">{done} of {total} scenes broken down{started ? `, ${started} in progress` : ''}. Mark a scene Broken down in its breakdown card when you've been through it.</p>
      </div>
      {total > 0 && (
        <div className="flex justify-end">
          <BreakdownPrintButton project={project} sceneIds={inScript.map((x) => x.scene.id)} label="Print all scenes"
            title="Breakdown sheets for every scene in the script, one page each, in one PDF" />
        </div>
      )}
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {items.map((i) => (
          <li key={i.label} className="flex flex-col gap-1">
            <span className="flex items-center gap-2 text-sm">
              <span aria-hidden="true" className={i.ok ? 'text-accent-strong' : 'text-muted'}>{i.ok ? '✓' : '○'}</span>
              <span className={i.ok ? 'text-muted' : 'font-semibold'}>{i.label}</span>
            </span>
            {i.body && <span className="pl-6">{i.body}</span>}
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-1">
        <h4 className="m-0 text-sm font-semibold">Department passes</h4>
        {passing.length ? (
          <ul className={`m-0 grid list-none grid-cols-1 gap-x-4 gap-y-1 p-0 ${card ? '' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
            {passing.map((d) => {
              const n = progress.get(d.key)!.size;
              return (
                <li key={d.key} className="flex min-w-0 items-center gap-2 text-sm">
                  <span className="color-chip m-0" style={{ background: d.color }} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{d.label}</span>
                  <span className={n >= total ? 'text-accent-strong' : 'text-muted'}>{n >= total ? '✓ ' : ''}{n} of {total}</span>
                </li>
              );
            })}
          </ul>
        ) : <p className="hint m-0">No department has started a pass. Pick one in Department pass above the script.</p>}
      </div>
    </Section>
  );
}
