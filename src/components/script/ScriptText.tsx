import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { ScriptLine, ScriptTag } from '../../lib/api';
import { itemPath } from '../../lib/links';
import { cueName } from '../../lib/script';
import { markBackground, type Segment } from '../../lib/script/tags';

/** "(V.O.)" from "ELLIE (V.O.)". */
const extension = (cue: string) => cue.match(/\(.*$/)?.[0] ?? '';

/**
 * The script set out like a printed screenplay: headings in bold, names and dialogue
 * indented, page numbers in the margin. Headings link to their scene and names to
 * their character once the import has linked them. `action` adds a button to each
 * line (the import uses it to fix scene headings).
 */
export function ScriptText({ lines, projectId, sceneNumber, action, compact = false, segments, colorOf, labelOf, cueCards = false, omittedBefore, revisions = false }: {
  lines: ScriptLine[];
  projectId: string;
  /**
   * A linked character's name above their lines opens the same card as a highlight
   * (its look in the scene, a link to the character) instead of going straight to the
   * Characters page. The reader handles the tap (`data-cue`).
   */
  cueCards?: boolean;
  /** The number each heading line shows (the scene's number once linked). */
  sceneNumber?: (line: ScriptLine) => string | null;
  action?: (line: ScriptLine) => ReactNode;
  /** Smaller type, for the import's check step. */
  compact?: boolean;
  /** Omitted scenes ("12 OMITTED") shown just before a heading line, by its id; key '' for after the last line. */
  omittedBefore?: Map<string, { id: string; number: string }[]>;
  /** Mark revised lines with an asterisk in the right margin. */
  revisions?: boolean;
  /** Highlights: each line's text cut at their edges (from `lineSegments`). */
  segments?: Map<string, Segment[]>;
  /** A highlight's color, and what it marks (for its tooltip). */
  colorOf?: (t: ScriptTag) => string;
  labelOf?: (t: ScriptTag) => string;
}) {
  // A line's words, with its highlights marked.
  const words = (l: ScriptLine) => {
    const segs = segments?.get(l.id);
    if (!segs) return l.text;
    return segs.map((g) => g.tags.length
      ? <mark key={g.from} className="script-mark" data-tags={g.tags.map((t) => t.id).join(',')}
          title={labelOf ? g.tags.map(labelOf).join(' · ') : undefined}
          style={{ background: markBackground(g.tags.map((t) => colorOf?.(t) ?? '#64748b')), borderBottomColor: colorOf?.(g.tags[0]) }}>
          {l.text.slice(g.from, g.to)}
        </mark>
      : <Fragment key={g.from}>{l.text.slice(g.from, g.to)}</Fragment>);
  };
  let page: number | null = null;
  return (
    <div className={`script-text ${compact ? 'script-text-compact' : ''}`}>
      {lines.map((l) => {
        const newPage = l.page != null && l.page !== page && page !== null;
        page = l.page ?? page;
        const num = l.kind === 'heading' ? (sceneNumber?.(l) ?? l.scene_number) : null;
        return (
          <Fragment key={l.id}>
            {newPage && <div className="script-page" aria-label={`Page ${l.page}`}><span>{l.page}.</span></div>}
            {omittedBefore?.get(l.id)?.map((o) => <Omitted key={o.id} projectId={projectId} scene={o} />)}
            <div id={`line-${l.id}`} data-line={l.id} className={`script-line script-${l.kind}${revisions && l.revised ? ' script-revised' : ''}`}>
              {num && <span className="script-num" aria-hidden="true">{num}</span>}
              <span className="script-words">
                {l.kind === 'heading' && l.scene_id
                  ? <Link to={itemPath.scene(projectId, l.scene_id)} title={`Open scene ${num ?? ''} on the Scenes page`}>{words(l)}</Link>
                  : l.kind === 'character' && l.character_id
                    ? <>{cueCards
                      ? <button type="button" className="script-cue" data-cue={l.character_id} title={`${cueName(l.text)}: look in this scene, open the character`}>{cueName(l.text)}</button>
                      : <Link to={itemPath.character(projectId, l.character_id)} title={`Open ${cueName(l.text)} on the Characters page`}>{cueName(l.text)}</Link>}{extension(l.text) && <> {extension(l.text)}</>}</>
                    : words(l)}
              </span>
              {action && <span className="script-action">{action(l)}</span>}
              {revisions && l.revised && <span className="script-star" title="New or changed in this draft">*</span>}
            </div>
          </Fragment>
        );
      })}
      {omittedBefore?.get('')?.map((o) => <Omitted key={o.id} projectId={projectId} scene={o} />)}
    </div>
  );
}

/** A scene a later draft dropped: its number kept, "OMITTED" in place of the scene. */
function Omitted({ projectId, scene }: { projectId: string; scene: { id: string; number: string } }) {
  return (
    <div className="script-line script-heading script-omitted" id={`omitted-${scene.id}`}>
      <span className="script-num" aria-hidden="true">{scene.number}</span>
      <span className="script-words"><Link to={itemPath.scene(projectId, scene.id)} title={`Open scene ${scene.number} on the Scenes page`}>OMITTED</Link></span>
    </div>
  );
}
