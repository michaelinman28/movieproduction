import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Section } from '../Section';
import { api, DATA_CHANGED, type Scene, type ScriptLine, type ScriptTag } from '../../lib/api';
import { itemPath } from '../../lib/links';
import { showScript, useProject } from '../../pages/project/ProjectLayout';

interface Read { tags: ScriptTag[]; scenes: Scene[]; lines: Map<string, ScriptLine>; label: string }

// One read of the current draft's highlights per project, shared by every form, read again after any change.
const shared = new Map<string, Promise<Read | null>>();
function readTags(projectId: string): Promise<Read | null> {
  let p = shared.get(projectId);
  if (!p) {
    p = api.scriptVersions(projectId).then(async (versions) => {
      const current = versions.find((v) => v.is_current);
      if (!current) return null;
      const [tags, scenes, lines] = await Promise.all([api.scriptTags(current.id), api.scenes(projectId), api.scriptLines(current.id)]);
      return { tags, scenes, lines: new Map(lines.map((l) => [l.id, l])), label: current.label };
    });
    p.catch(() => shared.delete(projectId));
    shared.set(projectId, p);
  }
  return p;
}
if (typeof window !== 'undefined') window.addEventListener(DATA_CHANGED, () => shared.clear());

/** The highlighted words with a little of the line around them, the words in bold. */
function Snippet({ line, tag }: { line: ScriptLine | undefined; tag: ScriptTag }) {
  if (!line || tag.end_line_id !== tag.start_line_id) return <strong>{tag.quote}</strong>;
  const text = line.text;
  const a = Math.max(0, tag.start_offset - 40);
  const b = Math.min(text.length, tag.end_offset + 40);
  return (
    <>
      {a > 0 ? '…' : ''}{text.slice(a, tag.start_offset)}<strong>{text.slice(tag.start_offset, tag.end_offset)}</strong>{text.slice(tag.end_offset, b)}{b < text.length ? '…' : ''}
    </>
  );
}

const sceneOrder = (a: Scene | undefined, b: Scene | undefined) =>
  (a?.sort_order ?? 1e9) - (b?.sort_order ?? 1e9) || (a?.number ?? '').localeCompare(b?.number ?? '', undefined, { numeric: true });

/**
 * On a character, element or location's form: every place it's highlighted in the script
 * (the current draft), by scene, each opening the Script page at that line. Shown only
 * while script import is on, to the people who can read the script.
 */
export function ScriptAppearances({ kind, id }: { kind: 'character' | 'element' | 'location'; id: string }) {
  const { project, projectId } = useProject();
  if (!showScript(project)) return null;
  // Nothing loads until the section is opened.
  return (
    <Section id={`script.appearances.${kind}`} title="In the script" level="h4" startClosed>
      <AppearanceList projectId={projectId} kind={kind} id={id} />
    </Section>
  );
}

function AppearanceList({ projectId, kind, id }: { projectId: string; kind: 'character' | 'element' | 'location'; id: string }) {
  const [data, setData] = useState<Read | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const load = () => readTags(projectId).then((d) => { if (live) setData(d); }).catch(() => { if (live) setData(null); });
    load();
    // After the shared copy is cleared (that listener was added first).
    window.addEventListener(DATA_CHANGED, load);
    return () => { live = false; window.removeEventListener(DATA_CHANGED, load); };
  }, [projectId]);
  if (data === null) return <p className="hint">No script has been imported yet. Import one on the <Link to={`/projects/${projectId}/script`}>Script</Link> page.</p>;

  const field = kind === 'character' ? 'character_id' : kind === 'element' ? 'element_id' : 'location_id';
  const mine = (data?.tags ?? []).filter((t) => t[field] === id);
  const sceneOf = new Map((data?.scenes ?? []).map((s) => [s.id, s]));
  // By scene, in script order; highlights outside any scene last.
  const groups = new Map<string, ScriptTag[]>();
  for (const t of mine) groups.set(t.scene_id ?? '', [...(groups.get(t.scene_id ?? '') ?? []), t]);
  const rows = [...groups.entries()].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : sceneOrder(sceneOf.get(a), sceneOf.get(b))));

  return (
    <>
      {data === undefined ? <p className="hint">Loading…</p>
        : !mine.length ? <p className="hint">Not highlighted in the {data.label} yet. Highlight it on the <Link to={`/projects/${projectId}/script`}>Script</Link> page.</p>
        : (
          <ul className="section-scroll m-0 flex list-none flex-col divide-y divide-line p-0 text-sm">
            {rows.map(([sceneId, tags]) => {
              const scene = sceneOf.get(sceneId);
              return (
                <li key={sceneId || 'none'} className="flex flex-col gap-1 py-2">
                  <span className="font-semibold">
                    {scene ? <>Scene {scene.number}{scene.set_name ? <span className="font-normal text-muted"> · {scene.set_name}</span> : null}</> : 'Before the first scene'}
                  </span>
                  <ul className="m-0 flex list-none flex-col p-0">
                    {tags.map((t) => {
                      const line = data.lines.get(t.start_line_id);
                      return (
                        <li key={t.id}>
                          <Link to={itemPath.scriptLine(projectId, t.start_line_id)} className="flex min-h-11 items-center gap-2 font-normal no-underline hover:underline"
                            title="Open the script at this line">
                            {line?.page != null && <span className="shrink-0 text-xs text-muted">p. {line.page}</span>}
                            <span className="min-w-0 text-fg"><Snippet line={line} tag={t} /></span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}
      {data && mine.length > 0 && <p className="hint m-0 mt-1">From the {data.label}. Tap a line to open the script there.</p>}
    </>
  );
}
