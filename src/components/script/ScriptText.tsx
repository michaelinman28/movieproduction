import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { ScriptLine } from '../../lib/api';
import { itemPath } from '../../lib/links';
import { cueName } from '../../lib/script';

/** "(V.O.)" from "ELLIE (V.O.)". */
const extension = (cue: string) => cue.match(/\(.*$/)?.[0] ?? '';

/**
 * The script set out like a printed screenplay: headings in bold, names and dialogue
 * indented, page numbers in the margin. Headings link to their scene and names to
 * their character once the import has linked them. `action` adds a button to each
 * line (the import uses it to fix scene headings).
 */
export function ScriptText({ lines, projectId, sceneNumber, action, compact = false }: {
  lines: ScriptLine[];
  projectId: string;
  /** The number each heading line shows (the scene's number once linked). */
  sceneNumber?: (line: ScriptLine) => string | null;
  action?: (line: ScriptLine) => ReactNode;
  /** Smaller type, for the import's check step. */
  compact?: boolean;
}) {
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
            <div id={`line-${l.id}`} data-line={l.id} className={`script-line script-${l.kind}`}>
              {num && <span className="script-num" aria-hidden="true">{num}</span>}
              <span className="script-words">
                {l.kind === 'heading' && l.scene_id
                  ? <Link to={itemPath.scene(projectId, l.scene_id)} title={`Open scene ${num ?? ''} on the Scenes page`}>{l.text}</Link>
                  : l.kind === 'character' && l.character_id
                    ? <><Link to={itemPath.character(projectId, l.character_id)} title={`Open ${cueName(l.text)} on the Characters page`}>{cueName(l.text)}</Link>{extension(l.text) && <> {extension(l.text)}</>}</>
                    : l.text}
              </span>
              {action && <span className="script-action">{action(l)}</span>}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
