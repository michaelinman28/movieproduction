import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { openSection, Section } from '../../components/Section';
import { helpUrl } from '../../components/HelpLink';
import { ScriptImport } from '../../components/script/ScriptImport';
import { ScriptReader } from '../../components/script/ScriptReader';
import { ScriptRedline } from '../../components/script/ScriptCompare';
import { Icon } from '../../components/Icon';
import { Menu, MenuItem } from '../../components/Menu';
import { Link } from 'react-router-dom';
import { draftChanges } from '../../lib/script/carry';
import { ScriptProgress } from '../../components/script/ScriptProgress';
import { ScriptSets, setsOf } from '../../components/script/ScriptSets';
import { carryHighlights } from '../../lib/script/carry';
import { api, refreshing, type Character, type Element, type ElementCategory, type Location, type Scene, type ScriptLine, type ScriptPass, type ScriptColor, type ScriptTag, type ScriptVersion } from '../../lib/api';
import { REVISION_COLORS, revisionLabel, revisionPaper } from '../../lib/script/revisions';
import { errorText, longDate, shortDate } from '../../lib/format';
import { showScript, useProject } from './ProjectLayout';

const FORMAT_NAMES = { fdx: 'Final Draft', fountain: 'Fountain', pdf: 'PDF', docx: 'Word', text: 'Plain text' } as const;

/**
 * The project's script, when script import is on: company admins import a draft with
 * the import wizard (which builds the scenes and characters), and admins and crew read
 * it here with each scene's breakdown beside it.
 */
export function ProjectScript({ setup = false }: { setup?: boolean } = {}) {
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
  // Comparing the draft that's showing with an earlier one: the earlier draft's lines, loaded when asked.
  const [comparing, setComparing] = useState(false);
  const [compareId, setCompareId] = useState<string | null>(null);
  const [oldLines, setOldLines] = useState<ScriptLine[] | null>(null);
  const [oldFor, setOldFor] = useState<string | null>(null);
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

  const wantOld = comparing ? (versions?.filter((v) => v.import_step === 'done' && !v.is_current).find((v) => v.id === compareId) ?? versions?.find((v) => v.import_step === 'done' && !v.is_current))?.id ?? null : null;
  useEffect(() => {
    if (!wantOld || wantOld === oldFor) return;
    let live = true;
    setOldLines(null);
    api.scriptLines(wantOld).then((l) => { if (live) { setOldLines(l); setOldFor(wantOld); } }).catch((e) => { if (live) { setError(errorText(e)); setComparing(false); } });
    return () => { live = false; };
  }, [wantOld, oldFor]);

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
  const earlier = done.filter((v) => !v.is_current);
  const compareWith = earlier.find((v) => v.id === compareId) ?? earlier[0] ?? null;
  const revisedCount = lines.filter((l) => l.revised).length;
  // The scenes the script's headings are linked to.
  const scriptScenes = new Set(lines.filter((l) => l.kind === 'heading' && l.scene_id).map((l) => l.scene_id!));
  // Script setup (the heading's Setup button): every draft, its revision colour, and deleting drafts or the script.
  if (setup) {
    return (
      <div className="setup-cards">
        {error && <p className="error">{error}</p>}
        {notice && <p className="notice">{notice}</p>}
        {done.length ? (
        <div id="script-drafts" className="scroll-mt-24">
        <Section id="project.script.drafts" title="Drafts and revision colours" summary={`${done.length} ${done.length === 1 ? 'draft' : 'drafts'}`} bodyClassName="flex flex-col gap-3">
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
              <button type="button" className="btn btn-danger sm:ml-auto" onClick={removeScript}>Delete script</button>
            </div>
          )}
          {isAdmin && <p className="hint m-0">A new draft matches scenes by number and characters by name, so the links you've made stay, and the highlights carry over. The file you pick is read on your device and isn't kept.</p>}
        </Section>
        </div>
        ) : <p className="text-muted">No script imported yet.</p>}
        <nav className="flex gap-5 text-sm"><Link to={`/projects/${projectId}/script`}>Script ›</Link></nav>
      </div>
    );
  }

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
            {isAdmin && <button type="button" className="btn sm:self-start" data-fab="Import script" data-fab-icon="upload_file" onClick={() => setStarting(true)}>Import script</button>}
            <p className="hint m-0"><a href={helpUrl('project/script')} target="_blank" rel="noopener">How script import works</a></p>
          </div>
        </Section>
      )}
      {current && (
        <Section id="project.script" title="Script" summary={`${project.name} · ${current.page_count ?? '?'} pages${revisedCount ? ` · ${revisedCount} revised ${revisedCount === 1 ? 'line' : 'lines'}` : ''}${big ? ' · highlight words to tag them' : ''}`}
          bodyClassName="flex flex-col gap-3"
          actions={<>
            {isAdmin && !importing && <button type="button" className="btn btn-tonal !w-auto" data-fab="Import new draft" data-fab-icon="upload_file" onClick={() => setStarting(true)}><Icon name="upload_file" size={20} />Import new draft</button>}
            <Link to={`/projects/${projectId}/breakdown`} className="btn btn-secondary !w-auto no-underline"><Icon name="description" size={20} />Breakdown sheets</Link>
            {isAdmin && <Link to={`/projects/${projectId}/script/setup`} className="btn btn-secondary !w-auto no-underline" title="Drafts, revision colours and deleting the script"><Icon name="tune" size={20} />Setup</Link>}
            <button type="button" className="icon-btn" onClick={() => refreshing(load)} title="Refresh: load the latest script, highlights and notes" aria-label="Refresh"><Icon name="refresh" size={22} /></button>
          </>}>
          <ScriptReader lines={lines} versionId={current.id} projectId={projectId} scenes={scenes} tags={tags} passes={passes} canTag onChanged={afterTag}
            items={{ characters, elements, categories, locations }}
            paper={{ color: current.color && current.color !== 'white' ? revisionPaper(current.color) : null, label: current.color && current.color !== 'white' ? `${revisionLabel(current.color)} revision · ${shortDate(current.created_at.slice(0, 10))}` : '' }}
            barStart={<>
              <Menu label="Drafts" align="left" buttonClass="chip chip-on" title="The draft you're reading, its revision colour and the other drafts"
                button={<><Icon name="history_edu" size={18} />{current.label}{current.color && <> · <span className="rev-dot" style={{ background: revisionPaper(current.color) ?? undefined }} />{revisionLabel(current.color)}</>}<Icon name="arrow_drop_down" size={18} /></>}>
                {earlier.map((v) => <MenuItem key={v.id} onSelect={() => { setCompareId(v.id); setComparing(true); }} hint={`${FORMAT_NAMES[v.format]} · imported ${longDate(v.created_at.slice(0, 10))}`}>Compare with {v.label}</MenuItem>)}
                {isAdmin && <Link to={`/projects/${projectId}/script/setup`} role="menuitem" className="menu-item no-underline">Drafts and revision colours</Link>}
                {isAdmin && !importing && <MenuItem onSelect={() => setStarting(true)}>Import a new draft</MenuItem>}
              </Menu>
              {compareWith && (
                <button type="button" className="chip" aria-pressed={comparing} onClick={() => setComparing((c) => !c)}
                  title={comparing ? 'Back to the script with its highlights' : `Mark up ${current.label} against ${compareWith.label}: words cut struck through, words added underlined`}>
                  <Icon name="compare" size={18} />Compare with {compareWith.label}
                </button>
              )}
            </>}
            compare={comparing && compareWith && oldLines ? <ScriptRedline projectId={projectId} oldLines={oldLines} lines={lines} old={compareWith} current={current} /> : undefined}
            sideTop={comparing && compareWith && oldLines ? <CompareCard oldLines={oldLines} lines={lines} old={compareWith} current={current} /> : undefined}
            sideBottom={<ScriptProgress card projectId={projectId} lines={lines} scenes={scenes} elements={elements} categories={categories} passes={passes}
                setsWithout={setsOf(scenes.filter((s) => scriptScenes.has(s.id)), locations).filter((r) => !r.locationId && !r.mixed).length} />} />
        </Section>
      )}
      {current && (
        <div id="script-sets" className="scroll-mt-24">
          <ScriptSets projectId={projectId} scenes={scenes.filter((s) => scriptScenes.has(s.id))} locations={locations} onChanged={afterTag} />
        </div>
      )}
    </div>
  );
}

/** Beside the marked-up script: which scenes the newer draft added, changed and cut. */
function CompareCard({ oldLines, lines, old, current }: { oldLines: ScriptLine[]; lines: ScriptLine[]; old: ScriptVersion; current: ScriptVersion }) {
  const ch = draftChanges(oldLines, lines);
  const row = (label: string, list: { sceneId: string; number: string }[], none: string) => (
    <li className="flex flex-col gap-0.5 text-sm">
      <span><b className="font-semibold">{label}</b>{list.length ? ` (${list.length})` : ''}</span>
      <span className="text-muted">{list.length ? list.map((x) => `Scene ${x.number || '?'}`).join(', ') : none}</span>
    </li>
  );
  return (
    <Section id="project.script.side.compare" level="h4" title={`${old.label} → ${current.label}`}
        summary={`${ch.changed.length + ch.added.length} ${ch.changed.length + ch.added.length === 1 ? 'scene' : 'scenes'} changed${ch.cut.length ? ` · ${ch.cut.length} cut` : ''}`}>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {row('Changed', ch.changed, 'No scene changed')}
          {row('Added', ch.added, 'No new scenes')}
          {row('Cut', ch.cut, 'No scene cut')}
          <li className="hint">{ch.same} {ch.same === 1 ? 'scene is' : 'scenes are'} word for word the same. Scenes are matched by number.</li>
        </ul>
      </Section>
  );
}
