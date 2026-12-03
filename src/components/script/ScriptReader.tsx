import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ScriptText } from './ScriptText';
import type { Character, Element, Scene, ScriptLine } from '../../lib/api';
import { labelOf, SCENE_INT_EXT, SCENE_TIMES } from '../../lib/format';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const lab = <T extends string>(list: { value: T; label: string }[], v: T | null) => (v ? labelOf(list, v) : '');
import { itemPath } from '../../lib/links';
import { eighthsText, readHeading } from '../../lib/script';

/**
 * Reading the script: the scene list (to jump to a scene), the script itself, and the
 * breakdown of the scene you're reading (its characters and elements, from the Scenes
 * page). On phones the scene list is a picker above the script and the breakdown sits
 * under it. Reading only: nothing here changes the project.
 */
export function ScriptReader({ lines, projectId, scenes, characters, elements }: {
  lines: ScriptLine[]; projectId: string; scenes: Scene[]; characters: Character[]; elements: Element[];
}) {
  const heads = useMemo(() => lines.filter((l) => l.kind === 'heading'), [lines]);
  const sceneOf = useMemo(() => new Map(scenes.map((s) => [s.id, s])), [scenes]);
  const number = (l: ScriptLine) => (l.scene_id ? sceneOf.get(l.scene_id)?.number ?? l.scene_number : l.scene_number);
  const [at, setAt] = useState<string | null>(heads[0]?.id ?? null);
  // At 1180px and up the breakdown is a card beside the script, always open.
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 1180px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1180px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // The breakdown follows the heading you've scrolled past.
  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        let current: string | null = heads[0]?.id ?? null;
        for (const h of heads) {
          const el = document.getElementById(`line-${h.id}`);
          if (el && el.getBoundingClientRect().top < 160) current = h.id; else if (el) break;
        }
        setAt(current);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame); };
  }, [heads]);

  const jump = (id: string) => {
    setAt(id);
    document.getElementById(`line-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const head = heads.find((h) => h.id === at) ?? null;
  const scene = head?.scene_id ? sceneOf.get(head.scene_id) ?? null : null;
  const label = (h: ScriptLine) => {
    const s = h.scene_id ? sceneOf.get(h.scene_id) : null;
    return `${number(h) ?? ''} ${s?.set_name || readHeading(h.text).set_name || h.text}`.trim();
  };

  return (
    <div className="script-reader">
      <nav className="script-scenes" aria-label="Scenes in the script">
        <label className="label md:hidden">Go to scene
          <select className="field" value={at ?? ''} onChange={(e) => jump(e.target.value)}>
            {heads.map((h) => <option key={h.id} value={h.id}>{label(h)}</option>)}
          </select>
        </label>
        <ol className="hidden md:flex md:flex-col md:gap-0.5">
          {heads.map((h) => {
            const s = h.scene_id ? sceneOf.get(h.scene_id) : null;
            return (
              <li key={h.id}>
                <button type="button" onClick={() => jump(h.id)} aria-current={h.id === at ? 'location' : undefined}
                  className={`flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left text-sm ${h.id === at ? 'bg-accent-soft font-semibold text-accent-strong' : 'hover:bg-bg'}`}>
                  <span className="w-8 shrink-0 text-muted">{number(h)}</span>
                  <span className="min-w-0 flex-1 truncate">{s?.set_name || readHeading(h.text).set_name || h.text}</span>
                  {s?.pages_eighths != null && <span className="shrink-0 text-xs text-muted">{eighthsText(s.pages_eighths)}</span>}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <div className="script-page-wrap min-w-0">
        <ScriptText lines={lines} projectId={projectId} sceneNumber={number} />
      </div>
      <aside className="script-breakdown" aria-label="This scene's breakdown">
        {head && (
          // Wide screens: a card beside the script. iPad portrait and phones: a bar pinned to
          // the bottom of the screen that opens to show the same.
          <details className="script-breakdown-card" open={wide || undefined} onToggle={(e) => { if (wide) (e.currentTarget as HTMLDetailsElement).open = true; }}>
            <summary className="script-breakdown-summary">
              <span className="font-semibold">Scene {scene?.number ?? number(head) ?? ''}</span>
              <span className="min-w-0 flex-1 truncate text-muted">
                {scene ? ` · ${plural(scene.character_ids.length, 'character')} · ${plural(scene.element_ids.length, 'element')}` : ' · not linked to a scene yet'}
              </span>
            </summary>
            <div className="flex flex-col gap-2 pt-2">
              <p className="m-0 text-sm text-muted">
                {scene ? <Link to={itemPath.scene(projectId, scene.id)}>Open scene {scene.number}</Link> : null}
                {scene ? ' · ' : ''}
                {[lab(SCENE_INT_EXT, scene?.int_ext ?? null), scene?.set_name ?? readHeading(head.text).set_name, lab(SCENE_TIMES, scene?.time_of_day ?? null),
                  scene?.pages_eighths != null ? `${eighthsText(scene.pages_eighths)} pg` : ''].filter(Boolean).join(' · ')}
              </p>
              {!scene && <p className="hint m-0">This heading isn't linked to a scene yet.</p>}
              {scene && (
                <>
                  <Breakdown title="Characters" empty="No characters linked"
                    items={scene.character_ids.map((id) => characters.find((c) => c.id === id)).filter(Boolean).map((c) => ({ id: c!.id, text: c!.cast_number ? `${c!.cast_number}. ${c!.name}` : c!.name, to: itemPath.character(projectId, c!.id) }))} />
                  <Breakdown title="Elements" empty="No elements linked"
                    items={scene.element_ids.map((id) => elements.find((e) => e.id === id)).filter(Boolean).map((e) => ({ id: e!.id, text: e!.name, to: itemPath.element(projectId, e!.id) }))} />
                </>
              )}
            </div>
          </details>
        )}
      </aside>
    </div>
  );
}

function Breakdown({ title, items, empty }: { title: string; items: { id: string; text: string; to: string }[]; empty: string }) {
  return (
    <div>
      <h4 className="m-0 text-sm font-semibold">{title}</h4>
      {items.length
        ? <ul className="m-0 flex list-none flex-col p-0 text-sm">{items.map((i) => <li key={i.id}><Link to={i.to} className="inline-flex min-h-9 items-center">{i.text}</Link></li>)}</ul>
        : <p className="hint m-0">{empty}</p>}
    </div>
  );
}
