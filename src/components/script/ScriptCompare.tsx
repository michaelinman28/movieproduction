import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { ScriptLine, ScriptVersion } from '../../lib/api';
import { itemPath } from '../../lib/links';
import { draftChanges, sceneLines, type DraftScene } from '../../lib/script/carry';
import { revisionLabel, revisionPaper } from '../../lib/script/revisions';

/** The longest common subsequence of two lists, as pairs of indexes. */
function lcs<T>(a: T[], b: T[], same: (x: T, y: T) => boolean): [number, number][] {
  const n = a.length, m = b.length;
  // Long scenes: keep the table small (lines rarely pass a few hundred per scene).
  if (n * m > 4_000_000) return [];
  const t = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = same(a[i], b[j]) ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out: [number, number][] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (same(a[i], b[j])) { out.push([i, j]); i++; j++; } else if (t[i + 1][j] >= t[i][j + 1]) i++; else j++;
  }
  return out;
}

type Part = { text: string; kind: 'same' | 'del' | 'ins' };
/** Word by word: what was cut and what was added in one line. */
function wordDiff(was: string, now: string): Part[] {
  const a = was.split(/(\s+)/), b = now.split(/(\s+)/);
  const pairs = lcs(a, b, (x, y) => x === y);
  const out: Part[] = [];
  const push = (text: string, kind: Part['kind']) => { if (!text) return; const last = out[out.length - 1]; if (last?.kind === kind) last.text += text; else out.push({ text, kind }); };
  let i = 0, j = 0;
  for (const [pi, pj] of [...pairs, [a.length, b.length] as [number, number]]) {
    push(a.slice(i, pi).join(''), 'del');
    push(b.slice(j, pj).join(''), 'ins');
    if (pi < a.length) push(a[pi], 'same');
    i = pi + 1; j = pj + 1;
  }
  return out;
}

const norm = (l: ScriptLine) => `${l.kind}:${l.text.replace(/\s+/g, ' ').trim()}`;
const words = (parts: Part[]) => parts.map((p, k) => (p.kind === 'same' ? <Fragment key={k}>{p.text}</Fragment> : p.kind === 'del' ? <del key={k}>{p.text}</del> : <ins key={k}>{p.text}</ins>));

function Line({ line, children, cls = '' }: { line: ScriptLine; children: ReactNode; cls?: string }) {
  return (
    <div className={`script-line script-${line.kind} ${cls}`}>
      {line.kind === 'heading' && <span className="script-num" aria-hidden="true">{line.scene_number}</span>}
      <span className="script-words">{children}</span>
    </div>
  );
}

/**
 * The draft that's showing marked up against an earlier one, scene by scene: words cut are
 * struck through in red and words added underlined in green. Only scenes that changed show.
 */
export function ScriptRedline({ projectId, oldLines, lines, old, current }: {
  projectId: string; oldLines: ScriptLine[]; lines: ScriptLine[]; old: ScriptVersion; current: ScriptVersion;
}) {
  const ch = draftChanges(oldLines, lines);
  const a = sceneLines(oldLines), b = sceneLines(lines);
  const touched = new Set([...ch.added, ...ch.changed].map((s) => s.sceneId));
  const chip = (v: ScriptVersion) => (
    <span className="rev-chip" style={{ background: revisionPaper(v.color) ?? undefined }}>{v.label}{v.color ? ` · ${revisionLabel(v.color)}` : ''}</span>
  );
  // The new draft's scenes in order, with cut ones where they were.
  const order = [...b.keys()].filter((k) => k && touched.has(k));
  return (
    <div className="script-text script-compare">
      <div className="cmp-head">{chip(old)}<span aria-hidden="true">→</span>{chip(current)}</div>
      {!order.length && !ch.cut.length && <p className="hint">No scene changed between {old.label} and {current.label}.</p>}
      {order.map((id) => {
        const now = (b.get(id) ?? []).map((i) => lines[i]);
        const was = (a.get(id) ?? []).map((i) => oldLines[i]);
        if (!was.length) return <div key={id} className="cmp-scene">{now.map((l) => <Line key={l.id} line={l} cls="cmp-added"><ins>{l.text}</ins></Line>)}</div>;
        const pairs = lcs(was, now, (x, y) => norm(x) === norm(y));
        const rows: ReactNode[] = [];
        let i = 0, j = 0;
        for (const [pi, pj] of [...pairs, [was.length, now.length] as [number, number]]) {
          const gone = was.slice(i, pi), came = now.slice(j, pj);
          // A changed line: the same kind of line cut and added in one place.
          const n = Math.min(gone.length, came.length);
          for (let k = 0; k < n; k++) {
            if (gone[k].kind === came[k].kind) rows.push(<Line key={came[k].id} line={came[k]}>{words(wordDiff(gone[k].text, came[k].text))}</Line>);
            else { rows.push(<Line key={`x${gone[k].id}`} line={gone[k]}><del>{gone[k].text}</del></Line>); rows.push(<Line key={came[k].id} line={came[k]}><ins>{came[k].text}</ins></Line>); }
          }
          for (const g of gone.slice(n)) rows.push(<Line key={`x${g.id}`} line={g}><del>{g.text}</del></Line>);
          for (const c of came.slice(n)) rows.push(<Line key={c.id} line={c}><ins>{c.text}</ins></Line>);
          if (pj < now.length) rows.push(<Line key={now[pj].id} line={now[pj]}>{now[pj].text}</Line>);
          i = pi + 1; j = pj + 1;
        }
        return <div key={id} className="cmp-scene">{rows}</div>;
      })}
      {ch.cut.map((s) => {
        const head = oldLines.find((l) => l.id === s.headId);
        return (
          <div key={s.sceneId} className="script-line script-heading cmp-cut">
            <span className="script-num" aria-hidden="true">{s.number}</span>
            <span className="script-words"><del>{head?.text ?? ''}</del> <Link to={itemPath.scene(projectId, s.sceneId)}>OMITTED</Link></span>
          </div>
        );
      })}
    </div>
  );
}

/** What changed between the two drafts, for the card beside the marked-up script. */
export function compareSummary(oldLines: ScriptLine[], lines: ScriptLine[]) {
  const ch = draftChanges(oldLines, lines);
  return ch;
}
export type { DraftScene };
