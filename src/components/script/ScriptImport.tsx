import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { LatticeGrid, gridDropdown, gridEsc, gridHeight } from '../LatticeGrid';
import { Section } from '../Section';
import { TableHint } from '../TableHint';
import { ScriptText } from './ScriptText';
import {
  api, type Character, type CharacterKind, type Scene, type ScriptCharacterInput, type ScriptColor, type ScriptLine, type ScriptSceneInput, type ScriptVersion,
} from '../../lib/api';
import { CHARACTER_KINDS, NONE, SCENE_INT_EXT, SCENE_TIMES, errorText, labelOf, valueOf } from '../../lib/format';

/** A pick list's label for a value, or '' for none. */
const lab = <T extends string>(list: { value: T; label: string }[], v: T | null) => (v ? labelOf(list, v) : '');
import { REVISION_COLORS, defaultDraftLabel, nextRevisionColor, omittedScenes, revisedLines, revisionPaper } from '../../lib/script/revisions';
import { SCRIPT_ACCEPT, cueName, eighthsText, parseScriptFile, readHeading, sceneEighths, titleCase, type ParsedScript } from '../../lib/script';
import { confirmDiscard, useUnsaved } from '../../lib/unsaved';

const FORMAT_NAMES = { fdx: 'Final Draft', fountain: 'Fountain', pdf: 'PDF', docx: 'Word', text: 'plain text' } as const;
const STEPS = ['Upload', 'Check scenes', 'Confirm characters'];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The import's steps, with the one you're on marked. */
function Steps({ at }: { at: number }) {
  return (
    <ol className="flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Import steps">
      {STEPS.map((s, i) => (
        <li key={s} aria-current={i === at ? 'step' : undefined} className={i === at ? 'font-semibold text-accent-strong' : i < at ? 'text-muted' : 'text-muted'}>
          {i < at ? '✓ ' : `${i + 1}. `}{s}
        </li>
      ))}
    </ol>
  );
}

/**
 * The import wizard, for company admins: upload a script file (read here in the
 * browser; only its lines are sent), check the scenes found from its headings, then
 * confirm the characters found from the names above dialogue. Each step writes to the
 * project when you finish it, so you can leave and pick up at the same step later.
 */
export function ScriptImport({ projectId, version, firstDraft, previous, scenes, characters, onChanged, onCancel }: {
  projectId: string;
  /** The draft being imported, once it's uploaded. */
  version: ScriptVersion | null;
  /** No draft has been imported before (the name defaults to "White draft"). */
  firstDraft: boolean;
  /** The draft showing now, and its lines: a new draft is compared with it (scenes it drops, lines it changes). */
  previous: { version: ScriptVersion; lines: ScriptLine[] } | null;
  scenes: Scene[];
  characters: Character[];
  /** Reload the page's data after a step. */
  onChanged: () => Promise<void>;
  /** Leave before uploading. */
  onCancel: () => void;
}) {
  const [lines, setLines] = useState<ScriptLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!version) { setLines(null); return; }
    let live = true;
    api.scriptLines(version.id).then((l) => { if (live) setLines(l); }).catch((e) => setError(errorText(e)));
    return () => { live = false; };
  }, [version]);

  async function cancelImport() {
    if (!version || !window.confirm(`Stop importing ${version.label}? The scenes and characters you've already confirmed stay.`)) return;
    try { await api.deleteScriptVersion(version.id); } catch (e) { setError(errorText(e)); return; }
    await onChanged();
  }

  const step = !version ? 0 : version.import_step === 'scenes' ? 1 : 2;
  return (
    <Section id="project.script.import" title={version ? `Import: ${version.label}` : 'Import a script'} summary={STEPS[step]} bodyClassName="flex flex-col gap-4">
      <Steps at={step} />
      {error && <p className="error">{error}</p>}
      {step === 0 && <Upload projectId={projectId} firstDraft={firstDraft} previous={previous} onUploaded={onChanged} onCancel={onCancel} />}
      {step > 0 && !lines && !error && <p className="text-muted">Loading the script…</p>}
      {step === 1 && lines && version && (
        <CheckScenes version={version} lines={lines} previousLines={previous?.lines ?? []} scenes={scenes} projectId={projectId} setLines={setLines} onDone={onChanged} onCancel={cancelImport} />
      )}
      {step === 2 && lines && version && (
        <ConfirmCharacters version={version} lines={lines} characters={characters} onDone={onChanged} onCancel={cancelImport} />
      )}
    </Section>
  );
}

// ---- Step 1: upload ------------------------------------------------------------------------

function Upload({ projectId, firstDraft, previous, onUploaded, onCancel }: {
  projectId: string; firstDraft: boolean; previous: { version: ScriptVersion; lines: ScriptLine[] } | null; onUploaded: () => Promise<void>; onCancel: () => void;
}) {
  // White first, then the color after the draft showing now's (Blue, Pink, Yellow…).
  const [color, setColor] = useState<ScriptColor>(() => (firstDraft || !previous ? 'white' : nextRevisionColor(previous.version.color)));
  const [label, setLabel] = useState(() => defaultDraftLabel(color, firstDraft));
  // The name follows the color until it's typed over.
  const [named, setNamed] = useState(false);
  const pickColor = (c: ScriptColor) => { setColor(c); if (!named) setLabel(defaultDraftLabel(c, firstDraft)); };
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedScript | null>(null);
  const [reading, setReading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(f: File | null) {
    setFile(f);
    setParsed(null);
    setError(null);
    if (!f) return;
    setReading(true);
    try { setParsed(await parseScriptFile(f)); } catch (e) { setError(errorText(e)); }
    setReading(false);
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!parsed || !file) return;
    setSending(true);
    setError(null);
    try {
      // Lines new or changed since the draft showing now get an asterisk.
      const revised = revisedLines(parsed.lines, previous?.lines ?? []);
      await api.importScript(projectId, {
        label: label.trim(), format: parsed.format, file_name: file.name, page_count: parsed.pageCount, color,
        lines: parsed.lines.map((l, i) => ({ kind: l.kind, text: l.text, page: l.page, page_y: Math.round(l.page_y * 1000) / 1000, scene_number: l.scene_number ?? null, revised: revised[i] })),
      });
    } catch (err) { setError(errorText(err)); setSending(false); return; }
    await onUploaded();
  }

  const heads = parsed?.lines.filter((l) => l.kind === 'heading').length ?? 0;
  const cues = parsed ? new Set(parsed.lines.filter((l) => l.kind === 'character').map((l) => cueName(l.text))).size : 0;
  return (
    <form className="flex flex-col gap-3" onSubmit={send}>
      <p className="hint m-0">
        Pick the script file. It's read here on your device, and only its text is saved: the file itself isn't uploaded or kept.
        Final Draft (.fdx), Fountain, PDF, Word (.docx) and plain text work. For a Google Doc, choose File, Download, Microsoft Word first.
      </p>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
        <label className="label">Revision color
          <span className="flex items-center gap-2">
            <span className="color-chip revision-chip" style={{ background: revisionPaper(color) ?? undefined }} aria-hidden="true" />
            <select className="field" value={color} onChange={(e) => pickColor(e.target.value as ScriptColor)}>
              {REVISION_COLORS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </span>
        </label>
        <label className="label">Draft name
          <input className="field" value={label} maxLength={80} required placeholder="e.g. White draft or Blue revision" onChange={(e) => { setLabel(e.target.value); setNamed(true); }} />
        </label>
      </div>
      {previous && <p className="hint m-0">Lines new or changed since {previous.version.label} get an asterisk (*) in the margin, and scenes it has that this draft doesn't are marked Omitted.</p>}
      <label className="label">Script file
        <input className="field" type="file" accept={SCRIPT_ACCEPT} onChange={(e) => pick(e.target.files?.[0] ?? null)} />
      </label>
      {reading && <p className="text-muted">Reading the script…</p>}
      {error && <p className="error">{error}</p>}
      {parsed && (
        <div className="card gap-1 p-4 sm:p-4">
          <p className="m-0 font-semibold">{file?.name}</p>
          <p className="m-0 text-sm">
            {FORMAT_NAMES[parsed.format]} · {plural(parsed.pageCount, 'page')}{parsed.pagesEstimated ? ' (estimated: this kind of file has no fixed pages)' : ''} · {plural(heads, 'scene')} · {plural(cues, 'speaking character')}
          </p>
          {!heads && <p className="error m-0">No scene headings found (lines starting INT. or EXT.). You can still continue and mark them in the next step.</p>}
        </div>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <button type="submit" className="btn" data-pin disabled={!parsed || sending || !label.trim()}>{sending ? 'Saving…' : 'Next: check scenes'}</button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

// ---- Step 2: check scenes ------------------------------------------------------------------


interface SceneRow {
  id: string; // the heading line
  heading: string;
  number: string;
  int_ext: string;
  set_name: string;
  time: string;
  pages: string;
  match: string;
}
type SceneEdit = Partial<Pick<ScriptSceneInput, 'number' | 'set_name' | 'int_ext' | 'time_of_day' | 'scene_id'>>;
const NEW_SCENE = 'New scene';
const sceneLabel = (s: Pick<Scene, 'number' | 'set_name'>) => `Scene ${s.number}${s.set_name ? ` · ${s.set_name}` : ''}`;

function CheckScenes({ version, lines, previousLines, scenes, projectId, setLines, onDone, onCancel }: {
  version: ScriptVersion; lines: ScriptLine[]; previousLines: ScriptLine[]; scenes: Scene[]; projectId: string;
  setLines: (l: ScriptLine[]) => void; onDone: () => Promise<void>; onCancel: () => void;
}) {
  const [edits, setEdits] = useState<Record<string, SceneEdit>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useUnsaved(Object.keys(edits).length > 0);

  // What the script proposes for each heading: its number, its parts, and a scene with the same number.
  const proposed = useMemo<ScriptSceneInput[]>(() => {
    const eighths = sceneEighths(lines);
    const numbered = lines.some((l) => l.kind === 'heading' && l.scene_number);
    const byNumber = new Map(scenes.map((s) => [s.number.toLowerCase(), s.id]));
    let n = 0;
    return lines.flatMap((l, i) => {
      if (l.kind !== 'heading') return [];
      n++;
      const number = l.scene_id ? (scenes.find((s) => s.id === l.scene_id)?.number ?? l.scene_number) : l.scene_number;
      const num = number || (numbered ? '' : String(n));
      const h = readHeading(l.text);
      const base: ScriptSceneInput = {
        line_id: l.id, number: num, set_name: h.set_name || null, int_ext: h.int_ext, time_of_day: h.time_of_day,
        pages_eighths: eighths.get(i) ?? null, scene_id: l.scene_id ?? (num ? byNumber.get(num.toLowerCase()) ?? null : null),
      };
      return [{ ...base, ...edits[l.id] }];
    });
  }, [lines, scenes, edits]);

  const taken = new Map<string, number>();
  for (const p of proposed) if (p.scene_id) taken.set(p.scene_id, (taken.get(p.scene_id) ?? 0) + 1);
  const problems = [
    proposed.some((p) => !p.number.trim()) && 'Give every scene a number.',
    [...taken.values()].some((n) => n > 1) && 'Two headings match the same scene: change one to New scene or another scene.',
    new Set(proposed.map((p) => p.number.trim().toLowerCase())).size < proposed.length && 'Two scenes have the same number.',
  ].filter(Boolean) as string[];

  const omit = useMemo(() => omittedScenes(proposed, previousLines, scenes), [proposed, previousLines, scenes]);
  const newlyOmitted = omit.filter((o) => scenes.find((s) => s.id === o.scene_id)?.status !== 'omitted')
    .map((o) => scenes.find((s) => s.id === o.scene_id)!);

  const rows = useMemo<SceneRow[]>(() => proposed.map((p) => {
    const s = scenes.find((x) => x.id === p.scene_id);
    return {
      id: p.line_id, heading: lines.find((l) => l.id === p.line_id)?.text ?? '', number: p.number,
      int_ext: lab(SCENE_INT_EXT, p.int_ext) || NONE, set_name: p.set_name ?? '', time: lab(SCENE_TIMES, p.time_of_day) || NONE,
      pages: eighthsText(p.pages_eighths), match: s ? sceneLabel(s) : NEW_SCENE,
    };
  }), [proposed, scenes, lines]);

  const matchNames = useMemo(() => [NEW_SCENE, ...scenes.map(sceneLabel)], [scenes]);
  const options = useMemo(() => ({
    rowId: (r: SceneRow) => r.id,
    toolbar: false, groupPanel: false, statusBar: false, selection: 'none',
    emptyMessage: 'No scene headings yet: mark them in the script below',
    columns: [
      { field: 'number', header: '#', width: 70, editable: true, sortable: false },
      { field: 'heading', header: 'Heading in the script', width: 300, sortable: false },
      { field: 'int_ext', header: 'INT/EXT', width: 110, editable: true, editor: 'select', editorOptions: [NONE, ...SCENE_INT_EXT.map((x) => x.label)], render: ({ value }: { value: string }) => gridDropdown(gridEsc(value)), sortable: false },
      { field: 'set_name', header: 'Set', width: 200, editable: true, sortable: false },
      { field: 'time', header: 'Time', width: 100, editable: true, editor: 'select', editorOptions: [NONE, ...SCENE_TIMES.map((x) => x.label)], render: ({ value }: { value: string }) => gridDropdown(gridEsc(value)), sortable: false },
      { field: 'pages', header: 'Pages', width: 80, sortable: false, filter: false },
      { field: 'match', header: 'Adds or matches', width: 220, editable: true, editor: 'select', editorOptions: matchNames, render: ({ value }: { value: string }) => gridDropdown(gridEsc(value)), sortable: false },
    ],
  }), [matchNames]);

  function editCell(e: { data: SceneRow; column: string; newValue: unknown }) {
    const v = String(e.newValue ?? '').trim();
    const patch: SceneEdit = {};
    switch (e.column) {
      case 'number': patch.number = v; break;
      case 'set_name': patch.set_name = v || null; break;
      case 'int_ext': patch.int_ext = valueOf(SCENE_INT_EXT, v) ?? null; break;
      case 'time': patch.time_of_day = valueOf(SCENE_TIMES, v) ?? null; break;
      case 'match': {
        const s = scenes.find((x) => sceneLabel(x) === v);
        patch.scene_id = s?.id ?? null;
        if (s) patch.number = s.number;
        break;
      }
      default: return;
    }
    setEdits((all) => ({ ...all, [e.data.id]: { ...all[e.data.id], ...patch } }));
  }

  // Fixing headings saves at once: the table above follows the script.
  async function toggleHeading(l: ScriptLine) {
    setError(null);
    try {
      const next = await api.updateScriptLine(l.id, { kind: l.kind === 'heading' ? 'action' : 'heading' });
      setLines(lines.map((x) => (x.id === l.id ? next : x)));
    } catch (e) { setError(errorText(e)); }
  }

  async function save() {
    setSaving(true);
    setError(null);
    try { await api.applyScriptScenes(version.id, proposed, omit); } catch (e) { setError(errorText(e)); setSaving(false); return; }
    setEdits({});
    await onDone();
  }

  const adding = proposed.filter((p) => !p.scene_id).length;
  const matching = proposed.length - adding;
  return (
    <div className="flex flex-col gap-3">
      <TableHint className="" more={<>Scenes are matched to the project's scenes by number. Pick another scene in Adds or matches to change that, or New scene to add one. A matched scene takes the script's number, set, INT/EXT, time and pages; its synopsis, notes and links stay. Pages come from where each heading falls in the script.</>}>
        The scenes found from the script's headings. Double-tap (or double-click) a number or set to change it; tap a dropdown to pick.
      </TableHint>
      <LatticeGrid stateId="project.script.checkScenes" options={options} rows={rows} height={gridHeight(80, rows.length, 520)} on={{ cellValueChanged: editCell }} />
      {newlyOmitted.length > 0 && (
        <div className="notice flex flex-col gap-1">
          <p className="m-0 font-semibold">{newlyOmitted.length === 1 ? 'One scene isn\'t' : `${newlyOmitted.length} scenes aren't`} in this draft, so {newlyOmitted.length === 1 ? 'it' : 'they'}'ll be marked Omitted:</p>
          <ul className="m-0 pl-5">
            {newlyOmitted.map((s) => <li key={s.id}>{sceneLabel(s)}{s.status === 'scheduled' ? ' (on a shoot day: take it off the day\'s schedule)' : s.status === 'shot' ? ' (already shot)' : ''}</li>)}
          </ul>
          <p className="m-0 text-sm">An omitted scene keeps its number, its breakdown and its notes, and shows as "OMITTED" in the script. If a heading here is really one of them, pick it in Adds or matches instead.</p>
        </div>
      )}
      {problems.map((p) => <p key={p} className="error m-0">{p}</p>)}
      {error && <p className="error m-0">{error}</p>}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <button type="button" className="btn" data-pin="2" disabled={saving || !proposed.length || problems.length > 0} onClick={save}>
          {saving ? 'Saving…' : `Save scenes and continue (${[adding && `add ${adding}`, matching && `match ${matching}`, newlyOmitted.length && `omit ${newlyOmitted.length}`].filter(Boolean).join(', ') || 'none'})`}
        </button>
        {Object.keys(edits).length > 0 && <button type="button" className="btn btn-secondary" onClick={() => setEdits({})}>Undo changes</button>}
        <button type="button" className="btn btn-danger sm:ml-auto" onClick={() => { if (confirmDiscard()) onCancel(); }}>Cancel import</button>
      </div>
      <Section id="project.script.fixHeadings" title="Fix scene headings" level="h4" summary={`${plural(proposed.length, 'heading')} in ${plural(version.page_count ?? 0, 'page')}`} defaultCollapsed bodyClassName="flex flex-col gap-2">
        <p className="hint m-0">If a scene is missing or a line isn't really a heading, tap the button beside the line. It saves straight away.</p>
        <div className="max-h-[32rem] overflow-y-auto rounded-lg border border-line p-2">
          <ScriptText compact lines={lines.filter((l) => l.kind === 'heading' || l.kind === 'action' || l.kind === 'shot' || l.kind === 'transition')} projectId={projectId}
            action={(l) => (
              <button type="button" className="btn btn-secondary min-h-11 px-2 py-0 text-xs" onClick={() => toggleHeading(l)}>
                {l.kind === 'heading' ? 'Not a heading' : 'Make heading'}
              </button>
            )} />
        </div>
      </Section>
    </div>
  );
}

// ---- Step 3: confirm characters ------------------------------------------------------------

interface CueRow { id: string; cue: string; speeches: number; scenes: number; use: string; character: string; name: string; kind: string }
interface CueEdit { use?: boolean; character_id?: string | null; name?: string; kind?: CharacterKind | null }
const NEW_CHARACTER = 'New character';
const USE = 'Add';
const SKIP = 'Leave out';

function ConfirmCharacters({ version, lines, characters, onDone, onCancel }: {
  version: ScriptVersion; lines: ScriptLine[]; characters: Character[]; onDone: () => Promise<void>; onCancel: () => void;
}) {
  const [edits, setEdits] = useState<Record<string, CueEdit>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useUnsaved(Object.keys(edits).length > 0);

  // Each name above dialogue, how often they speak and in how many scenes.
  const cues = useMemo(() => {
    const map = new Map<string, { speeches: number; scenes: Set<string> }>();
    let scene = '';
    for (const l of lines) {
      if (l.kind === 'heading') scene = l.id;
      if (l.kind !== 'character') continue;
      const c = cueName(l.text);
      if (!c) continue;
      const e = map.get(c) ?? { speeches: 0, scenes: new Set<string>() };
      e.speeches++;
      if (scene) e.scenes.add(scene);
      map.set(c, e);
    }
    const byName = new Map(characters.map((ch) => [ch.name.toUpperCase(), ch.id]));
    const linked = new Map(lines.filter((l) => l.kind === 'character' && l.character_id).map((l) => [cueName(l.text), l.character_id!]));
    return [...map.entries()].sort((a, b) => b[1].speeches - a[1].speeches || a[0].localeCompare(b[0])).map(([cue, e]) => {
      const existing = linked.get(cue) ?? byName.get(cue) ?? null;
      const ed = edits[cue] ?? {};
      const character_id = ed.character_id !== undefined ? ed.character_id : existing;
      return {
        cue, speeches: e.speeches, scenes: e.scenes.size, use: ed.use ?? true, character_id,
        name: ed.name ?? titleCase(cue), kind: ed.kind !== undefined ? ed.kind : null as CharacterKind | null,
      };
    });
  }, [lines, characters, edits]);

  const rows = useMemo<CueRow[]>(() => cues.map((c) => ({
    id: c.cue, cue: c.cue, speeches: c.speeches, scenes: c.scenes, use: c.use ? USE : SKIP,
    character: c.character_id ? characters.find((ch) => ch.id === c.character_id)?.name ?? NEW_CHARACTER : NEW_CHARACTER,
    name: c.character_id ? '' : c.name, kind: c.character_id ? '' : lab(CHARACTER_KINDS, c.kind) || NONE,
  })), [cues, characters]);

  const characterNames = useMemo(() => [NEW_CHARACTER, ...characters.map((c) => c.name)], [characters]);
  const options = useMemo(() => ({
    rowId: (r: CueRow) => r.id,
    toolbar: false, groupPanel: false, statusBar: false, selection: 'none',
    emptyMessage: 'Nobody speaks in this script',
    columns: [
      { field: 'cue', header: 'Name in the script', width: 190, sortable: false },
      { field: 'speeches', header: 'Speeches', type: 'number', width: 100, filter: false },
      { field: 'scenes', header: 'Scenes', type: 'number', width: 90, filter: false },
      { field: 'use', header: 'Use', width: 120, editable: true, editor: 'select', editorOptions: [USE, SKIP], render: ({ value }: { value: string }) => gridDropdown(gridEsc(value)), sortable: false },
      { field: 'character', header: 'Character', width: 190, editable: true, editor: 'select', editorOptions: characterNames, render: ({ value }: { value: string }) => gridDropdown(gridEsc(value)), sortable: false },
      { field: 'name', header: 'New character\'s name', width: 190, editable: (r: CueRow) => r.character === NEW_CHARACTER, sortable: false },
      { field: 'kind', header: 'Type', width: 140, editable: (r: CueRow) => r.character === NEW_CHARACTER, editor: 'select', editorOptions: [NONE, ...CHARACTER_KINDS.map((x) => x.label)], render: ({ data, value }: { data: CueRow; value: string }) => (data.character === NEW_CHARACTER ? gridDropdown(gridEsc(value)) : ''), sortable: false },
    ],
  }), [characterNames]);

  function editCell(e: { data: CueRow; column: string; newValue: unknown }) {
    const v = String(e.newValue ?? '').trim();
    const patch: CueEdit = {};
    switch (e.column) {
      case 'use': patch.use = v !== SKIP; break;
      case 'character': patch.character_id = characters.find((c) => c.name === v)?.id ?? null; break;
      case 'name': patch.name = v; break;
      case 'kind': patch.kind = (valueOf(CHARACTER_KINDS, v) ?? null) as CharacterKind | null; break;
      default: return;
    }
    setEdits((all) => ({ ...all, [e.data.id]: { ...all[e.data.id], ...patch } }));
  }

  const used = cues.filter((c) => c.use);
  const newNames = new Set(used.filter((c) => !c.character_id).map((c) => c.name.trim().toLowerCase()).filter(Boolean));
  const problems = [used.some((c) => !c.character_id && !c.name.trim()) && 'Give each new character a name, or leave them out.'].filter(Boolean) as string[];
  const unlinkedScenes = lines.filter((l) => l.kind === 'heading' && !l.scene_id).length;

  async function save() {
    setSaving(true);
    setError(null);
    const body: ScriptCharacterInput[] = used.map((c) => (c.character_id
      ? { cue: c.cue, character_id: c.character_id }
      : { cue: c.cue, character_id: null, name: c.name.trim(), kind: c.kind }));
    try { await api.applyScriptCharacters(version.id, body); } catch (e) { setError(errorText(e)); setSaving(false); return; }
    setEdits({});
    await onDone();
  }

  async function back() {
    if (!confirmDiscard()) return;
    try { await api.updateScriptVersion(version.id, { import_step: 'scenes' }); } catch (e) { setError(errorText(e)); return; }
    await onDone();
  }

  return (
    <div className="flex flex-col gap-3">
      <TableHint className="" more={<>Each character is linked to every scene they speak in; silent characters you add on the Characters page or the scene. A name the project already has is matched to that character. To make two names one character (DALE and RANGER DALE), give them the same new name, or pick the same character.</>}>
        The people who speak, from the names above dialogue. Tap a dropdown to match an existing character or leave a name out.
      </TableHint>
      <LatticeGrid stateId="project.script.confirmCharacters" options={options} rows={rows} height={gridHeight(80, rows.length, 520)} on={{ cellValueChanged: editCell }} />
      {unlinkedScenes > 0 && <p className="hint m-0">{unlinkedScenes === 1 ? "1 heading has no scene yet: go back to add it, or its speakers won't be linked to it." : `${unlinkedScenes} headings have no scene yet: go back to add them, or their speakers won't be linked to them.`}</p>}
      {problems.map((p) => <p key={p} className="error m-0">{p}</p>)}
      {error && <p className="error m-0">{error}</p>}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <button type="button" className="btn" data-pin="2" disabled={saving || problems.length > 0} onClick={save}>
          {saving ? 'Saving…' : `Save characters and finish (${[newNames.size && `add ${newNames.size}`, used.filter((c) => c.character_id).length && `match ${new Set(used.filter((c) => c.character_id).map((c) => c.character_id)).size}`].filter(Boolean).join(', ') || 'none'})`}
        </button>
        {Object.keys(edits).length > 0 && <button type="button" className="btn btn-secondary" onClick={() => setEdits({})}>Undo changes</button>}
        <button type="button" className="btn btn-secondary" onClick={back}>Back to scenes</button>
        <button type="button" className="btn btn-danger sm:ml-auto" onClick={() => { if (confirmDiscard()) onCancel(); }}>Cancel import</button>
      </div>
    </div>
  );
}
