import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { openSection, Section } from '../../components/Section';
import { helpUrl } from '../../components/HelpLink';
import { ScriptImport } from '../../components/script/ScriptImport';
import { ADD_SCENE_NOTE, ScriptReader } from '../../components/script/ScriptReader';
import { ScriptProgress } from '../../components/script/ScriptProgress';
import { ScriptSets, setsOf } from '../../components/script/ScriptSets';
import { ScriptChanges } from '../../components/script/ScriptChanges';
import { carryHighlights, draftChanges } from '../../lib/script/carry';
import { api, refreshing, type Character, type Element, type ElementCategory, type Location, type Scene, type ScriptLine, type ScriptPass, type ScriptColor, type ScriptTag, type ScriptVersion } from '../../lib/api';
import { REVISION_COLORS, revisionLabel, revisionPaper } from '../../lib/script/revisions';
import { errorText, longDate } from '../../lib/format';
import { showScript, useProject } from './ProjectLayout';

const FORMAT_NAMES = { fdx: 'Final Draft', fountain: 'Fountain', pdf: 'PDF', docx: 'Word', text: 'Plain text' } as const;

/**
 * The project's script, when script import is on: company admins import a draft with
 * the import wizard (which builds the scenes and characters), and admins and crew read
 * it here with each scene's breakdown beside it.
 */
export function ProjectScript() {
  const { project, projectId, isAdmin, reloadLocations } = useProject();
  // The Script heading's Add a note: open the section if folded, then the notes window.
  // Notes float over the script on iPads and computers; phones add them in the scene card.
  const [big, setBig] = useState(() => window.matchMedia('(min-width: 640px)').matches);
  useEffect(() => {
    const m = window.matchMedia('(min-width: 640px)');
    const on = () => setBig(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  // A link to a line opens the Script section if it was folded (the reader then scrolls there).
  const [params] = useSearchParams();
  const lineLink = params.get('line');
  useEffect(() => { if (lineLink) openSection('project.script'); }, [lineLink]);
  const addNote = () => { openSection('project.script'); window.setTimeout(() => window.dispatchEvent(new Event(ADD_SCENE_NOTE)), 0); };
  const [versions, setVersions] = useState<ScriptVersion[] | null>(null);
  const [lines, setLines] = useState<ScriptLine[]>([]);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [elements, setElements] = useState<Element[]>([]);
  const [categories, setCategories] = useState<ElementCategory[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [tags, setTags] = useState<ScriptTag[]>([]);
  const [passes, setPasses] = useState<ScriptPass[]>([]);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const on = showScript(project);

  const load = useCallback(async () => {
    if (!on) return;
    try {
      const [v, s, c, e, cats, locs, ps] = await Promise.all([api.scriptVersions(projectId), api.scenes(projectId), api.characters(projectId), api.elements(projectId),
        api.elementCategories(project.company.id), api.locations(projectId), api.scriptPasses(projectId)]);
      const current = v.find((x) => x.is_current);
      const [l, t] = current ? await Promise.all([api.scriptLines(current.id), api.scriptTags(current.id)]) : [[], []];
      setLines(l);
      setTags(t);
      setVersions(v);
      setScenes(s);
      setCharacters(c);
      setElements(e);
      setCategories(cats);
      setLocations(locs);
      setPasses(ps);
    } catch (err) { setError(errorText(err)); setVersions((v) => v ?? []); }
  }, [projectId, on, project.company.id]);
  useEffect(() => { load(); }, [load]);

  // After a highlight: its tags, and the scenes and items it may have changed (not the lines).
  const currentId = versions?.find((x) => x.is_current)?.id ?? null;
  const afterTag = useCallback(async () => {
    if (!currentId) return;
    const [t, s, c, e, locs, ps] = await Promise.all([api.scriptTags(currentId), api.scenes(projectId), api.characters(projectId), api.elements(projectId), api.locations(projectId), api.scriptPasses(projectId)]);
    setTags(t); setScenes(s); setCharacters(c); setElements(e); setLocations(locs); setPasses(ps);
    // A highlight or a set may have added a location: the project's other pages read the shared list.
    await reloadLocations();
  }, [currentId, projectId, reloadLocations]);

  if (!on) {
    return (
      <Section id="project.script" title="Script">
        <p className="m-0">
          {!project.company.script_enabled ? `Script import is off for ${project.company.name}. A company admin can turn it on in the company's details.`
            : !project.script_enabled ? 'Script import is off for this project. A company admin can turn it on in the project\'s details on the Overview.'
              : 'Only company admins and crew read the script.'}
        </p>
      </Section>
    );
  }
  if (!versions) return <p className="text-muted">Loading…</p>;

  const current = versions.find((v) => v.is_current) ?? null;
  // A draft still in the wizard (the newest one not finished).
  const pending = versions.find((v) => v.import_step !== 'done') ?? null;
  const importing = isAdmin && (starting || !!pending);

  async function finished() {
    setStarting(false);
    const before = pending;
    const previous = current && current.id !== before?.id ? current : null;
    let carried = '';
    // A new draft just finished: carry the last draft's highlights over to it.
    if (before?.import_step === 'characters' && previous) {
      try { carried = await carryOver(previous, before.id); }
      catch (e) { setError(`Imported ${before.label}, but couldn't carry the highlights over: ${errorText(e)}`); }
    }
    await load();
    if (before?.import_step === 'characters') setNotice(`Imported ${before.label}. Its scenes and characters are on the Scenes and Characters pages.${carried}`);
  }

  /** Adds the previous draft's highlights to the new one; says how many, and which couldn't be placed. */
  async function carryOver(previous: ScriptVersion, newId: string) {
    const [oldLines, oldTags, newLines, ps] = await Promise.all([api.scriptLines(previous.id), api.scriptTags(previous.id), api.scriptLines(newId), api.scriptPasses(projectId)]);
    // Scenes the new draft changed need checking again in every department's pass.
    const changed = new Set(draftChanges(oldLines, newLines).changed.map((x) => x.sceneId));
    const stale = ps.filter((p) => changed.has(p.scene_id));
    for (const p of stale) await api.uncheckScriptPass(p.id);
    const n = new Set(stale.map((p) => p.scene_id)).size;
    const recheck = n ? ` ${n === 1 ? 'One changed scene needs' : `${n} changed scenes need`} checking again in the department passes.` : '';
    if (!oldTags.length) return recheck;
    const r = carryHighlights(oldLines, oldTags, newLines);
    for (const g of r.groups) await api.addScriptTags(newId, g);
    const number = (id: string | null) => scenes.find((s) => s.id === id)?.number;
    const lost = r.lost.map((t) => `“${t.quote}”${number(t.scene_id) ? ` (scene ${number(t.scene_id)})` : ''}`);
    return ` Carried ${r.placed} of ${oldTags.length} highlights over from ${previous.label}.`
      + (lost.length ? ` ${lost.length} couldn't be placed, because the scene was cut or the words are gone: ${lost.slice(0, 10).join(', ')}${lost.length > 10 ? ` and ${lost.length - 10} more` : ''}. Their items stay on the scenes; check them there.` : '')
      + recheck;
  }

  // A draft's color is changed at once, like a table cell.
  async function setColor(v: ScriptVersion, color: ScriptColor | null) {
    setError(null);
    try { await api.updateScriptVersion(v.id, { color }); } catch (e) { setError(errorText(e)); return; }
    await load();
  }

  async function removeDraft(v: ScriptVersion) {
    if (!window.confirm(`Delete the draft ${v.label}? The scenes and characters it made stay.`)) return;
    try { await api.deleteScriptVersion(v.id); } catch (e) { setError(errorText(e)); return; }
    await load();
  }

  async function removeScript() {
    if (!window.confirm('Delete the whole script, every draft? The scenes and characters it made stay. This can\'t be undone.')) return;
    try { await api.deleteScript(projectId); } catch (e) { setError(errorText(e)); return; }
    setNotice('Deleted the script.');
    await load();
  }

  const done = versions.filter((v) => v.import_step === 'done');
  const revisedCount = lines.filter((l) => l.revised).length;
  // The scenes the script's headings are linked to.
  const scriptScenes = new Set(lines.filter((l) => l.kind === 'heading' && l.scene_id).map((l) => l.scene_id!));
  return (
    <div className="flex flex-col gap-6">
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
      {importing && (
        <ScriptImport projectId={projectId} version={pending} firstDraft={!current} previous={current && current.id !== pending?.id ? { version: current, lines } : null} scenes={scenes} characters={characters}
          onChanged={finished} onCancel={() => setStarting(false)} />
      )}
      {!importing && !current && (
        <Section id="project.script" title="Script">
          <div className="flex flex-col gap-3">
            <p className="m-0">
              {isAdmin
                ? 'Import the script to build this project\'s scenes from its scene headings and its characters from the names above dialogue. You can then read it here, with each scene\'s breakdown beside it.'
                : 'There\'s no script yet. A company admin imports it.'}
            </p>
            {isAdmin && <button type="button" className="btn sm:self-start" data-pin onClick={() => setStarting(true)}>Import script</button>}
            <p className="hint m-0"><a href={helpUrl('project/script')} target="_blank" rel="noopener">How script import works</a></p>
          </div>
        </Section>
      )}
      {current && (
        <ScriptProgress projectId={projectId} lines={lines} scenes={scenes} elements={elements} categories={categories} passes={passes}
          setsWithout={setsOf(scenes.filter((s) => scriptScenes.has(s.id)), locations).filter((r) => !r.locationId && !r.mixed).length} />
      )}
      {current && (
        <div id="script-sets" className="scroll-mt-24">
          <ScriptSets projectId={projectId} scenes={scenes.filter((s) => scriptScenes.has(s.id))} locations={locations} onChanged={afterTag} />
        </div>
      )}
      {current && (
        <Section id="project.script" title="Script" summary={`${current.label} · ${current.page_count ?? '?'} pages${revisedCount ? ` · ${revisedCount} revised ${revisedCount === 1 ? 'line' : 'lines'}` : ''}`} bodyClassName="flex flex-col gap-3"
          titleAction={big && <button type="button" data-pin className="btn-link min-h-11" onClick={addNote}
            title="Add a note to the scene you're reading, in a window you can move and resize">Add a note</button>}>
          <div className="flex flex-wrap items-center gap-2">
            <p className="hint m-0 flex-1">
              Read the script with each scene's breakdown alongside it. Tap a scene heading or a name to open it.
            </p>
            <button type="button" data-pin-also className="btn btn-secondary" onClick={() => refreshing(load)}>Refresh</button>
          </div>
          <ScriptReader lines={lines} versionId={current.id} projectId={projectId} scenes={scenes} tags={tags} passes={passes} canTag onChanged={afterTag}
            items={{ characters, elements, categories, locations }} />
        </Section>
      )}
      {done.length > 0 && (
        <Section id="project.script.drafts" title="Drafts" summary={done.length} bodyClassName="flex flex-col gap-3">
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {done.map((v) => (
              <li key={v.id} className="flex flex-col gap-1 rounded-lg border border-line p-3 sm:flex-row sm:items-center sm:gap-3">
                <span className="min-w-0 flex-1">
                  {v.color && <span className="color-chip revision-chip" style={{ background: revisionPaper(v.color) ?? undefined }} title={`${revisionLabel(v.color)} pages`} aria-hidden="true" />}
                  <span className="font-semibold">{v.label}</span>{v.is_current && <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent-strong">Showing</span>}
                  <span className="block text-sm text-muted">{FORMAT_NAMES[v.format]}{v.file_name ? ` · ${v.file_name}` : ''} · imported {longDate(v.created_at.slice(0, 10))}</span>
                </span>
                {isAdmin && (
                  <label className="label sm:w-40">Revision color
                    <select className="field" value={v.color ?? ''} onChange={(e) => setColor(v, (e.target.value || null) as ScriptColor | null)}>
                      <option value="">None</option>
                      {REVISION_COLORS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </select>
                  </label>
                )}
                {isAdmin && !v.is_current && <button type="button" className="btn btn-danger sm:self-end" onClick={() => removeDraft(v)}>Delete draft</button>}
              </li>
            ))}
          </ul>
          {isAdmin && !importing && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <button type="button" className="btn btn-secondary" onClick={() => setStarting(true)}>Import a new draft</button>
              <button type="button" className="btn btn-danger sm:ml-auto" onClick={removeScript}>Delete script</button>
            </div>
          )}
          {isAdmin && <p className="hint m-0">A new draft matches scenes by number and characters by name, so the links you've made stay, and the highlights carry over. The file you pick is read on your device and isn't kept.</p>}
          {current && <ScriptChanges projectId={projectId} current={current} lines={lines} earlier={done.filter((v) => v.id !== current.id)} />}
        </Section>
      )}
    </div>
  );
}
