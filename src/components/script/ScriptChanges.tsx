import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type ScriptLine, type ScriptVersion } from '../../lib/api';
import { errorText } from '../../lib/format';
import { itemPath } from '../../lib/links';
import { draftChanges, type DraftChanges, type DraftScene } from '../../lib/script/carry';

/**
 * What changed in the draft that's showing since an earlier one: the scenes it added,
 * cut and changed. Added and changed scenes jump to them in the script; cut ones open
 * on the Scenes page (the scene stays there).
 */
export function ScriptChanges({ projectId, current, lines, earlier }: {
  projectId: string; current: ScriptVersion; lines: ScriptLine[];
  /** The other finished drafts, newest first. */
  earlier: ScriptVersion[];
}) {
  const [otherId, setOtherId] = useState(earlier[0]?.id ?? '');
  const [changes, setChanges] = useState<DraftChanges | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setChanges(null); }, [otherId, current.id, lines]);
  useEffect(() => { if (!earlier.some((v) => v.id === otherId)) setOtherId(earlier[0]?.id ?? ''); }, [earlier, otherId]);
  if (!earlier.length) return null;

  async function compare() {
    setError(null); setBusy(true);
    try { setChanges(draftChanges(await api.scriptLines(otherId), lines)); }
    catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }

  const jump = (s: DraftScene) => document.getElementById(`line-${s.headId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const Chips = ({ list, cut }: { list: DraftScene[]; cut?: boolean }) => (
    <span className="flex flex-wrap gap-1">
      {list.map((s) => cut
        ? <Link key={s.sceneId} to={itemPath.scene(projectId, s.sceneId)} className="script-scene-chip inline-flex items-center justify-center no-underline" title={`Open scene ${s.number} on the Scenes page`}>{s.number || '?'}</Link>
        : <button key={s.sceneId} type="button" className="script-scene-chip" onClick={() => jump(s)} title={`Go to scene ${s.number} in the script`}>{s.number || '?'}</button>)}
    </span>
  );
  const other = earlier.find((v) => v.id === otherId);
  const rows = changes ? [
    { label: 'Added', list: changes.added, none: 'No new scenes' },
    { label: 'Changed', list: changes.changed, none: 'No scene changed' },
    { label: 'Cut', list: changes.cut, none: 'No scene cut', cut: true },
  ] : [];

  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      <div className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <label className="label">See what changed in {current.label} since
          <select className="field" value={otherId} onChange={(e) => setOtherId(e.target.value)}>
            {earlier.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
          </select>
        </label>
        <button type="button" className="btn btn-secondary" disabled={busy || !otherId} onClick={compare}>{busy ? 'Comparing…' : 'Compare'}</button>
      </div>
      {error && <p className="error">{error}</p>}
      {changes && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={`Changes since ${other?.label ?? ''}`}>
          {rows.map((r) => (
            <li key={r.label} className="flex flex-col gap-1">
              <span className="text-sm"><span className="font-semibold">{r.label}</span>{r.list.length ? ` (${r.list.length})` : <span className="text-muted">: {r.none}</span>}</span>
              {r.list.length > 0 && <Chips list={r.list} cut={r.cut} />}
            </li>
          ))}
          <li className="hint">{changes.same} {changes.same === 1 ? 'scene is' : 'scenes are'} word for word the same. Scenes are matched by number.</li>
        </ul>
      )}
    </div>
  );
}
