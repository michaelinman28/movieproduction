// A new draft of the script: carrying the last draft's highlights over to it, and seeing
// which scenes were added, cut or changed. Pure functions, so they're tested on their own.
import type { ScriptLine, ScriptTag, ScriptTagKind, ScriptTagSpan } from '../api';
import { taggable } from './tags';

/** Each scene's lines (by line index), from its heading to the next; lines before the first heading are under ''. */
export function sceneLines(lines: ScriptLine[]): Map<string, number[]> {
  const out = new Map<string, number[]>();
  let key: string | null = '';
  lines.forEach((l, i) => {
    if (l.kind === 'heading') key = l.scene_id;
    if (key == null) return; // a heading that isn't linked to a scene
    out.set(key, [...(out.get(key) ?? []), i]);
  });
  return out;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordsRe = (quote: string, flags: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}'’-])${escapeRe(quote.trim()).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}'’-])`, `g${flags}u`);

interface Hit { line: number; from: number; to: number; text: string }

/** Where the words appear, whole words, in the given lines that can hold a highlight, in order. */
function hits(lines: ScriptLine[], indexes: number[], quote: string, flags: string): Hit[] {
  const re = wordsRe(quote, flags);
  const out: Hit[] = [];
  for (const i of indexes) {
    if (!taggable(lines[i])) continue;
    for (const m of lines[i].text.matchAll(re)) out.push({ line: i, from: m.index ?? 0, to: (m.index ?? 0) + m[0].length, text: m[0] });
  }
  return out;
}

const itemId = (t: Pick<ScriptTag, 'character_id' | 'location_id' | 'element_id'>) => t.character_id ?? t.location_id ?? t.element_id ?? '';

/** Highlights to add to the new draft, one group per item, as `addScriptTags` takes them. */
export interface CarryGroup { kind: ScriptTagKind; item_id: string; spans: ScriptTagSpan[] }
export interface CarryResult { groups: CarryGroup[]; placed: number; lost: ScriptTag[] }

/**
 * Finds each of the old draft's highlights in the new one: the same words, whole words,
 * in the same scene (scenes keep their link when a new draft matches them by number).
 * Where the words appear more than once in the scene, the highlight goes on the same one
 * (the second "drone" stays on the second), or the first one left. The same case is
 * preferred, then any case. Highlights whose scene was cut or whose words are gone are
 * lost, as are those running over more than one line whose words now break differently.
 */
export function carryHighlights(oldLines: ScriptLine[], oldTags: ScriptTag[], newLines: ScriptLine[]): CarryResult {
  const oldScenes = sceneLines(oldLines);
  const newScenes = sceneLines(newLines);
  const oldIndex = new Map(oldLines.map((l, i) => [l.id, i]));
  const ordered = [...oldTags].sort((a, b) => (oldIndex.get(a.start_line_id) ?? 0) - (oldIndex.get(b.start_line_id) ?? 0) || a.start_offset - b.start_offset);
  const used = new Set<string>();
  const groups = new Map<string, CarryGroup>();
  const lost: ScriptTag[] = [];
  let placed = 0;

  for (const t of ordered) {
    const start = oldIndex.get(t.start_line_id);
    const key = t.scene_id ?? '';
    const target = newScenes.get(key);
    const item = itemId(t);
    if (start == null || !target || !item || !t.quote.trim()) { lost.push(t); continue; }
    const slot = (h: Hit) => `${t.kind}:${item}:${h.line}:${h.from}`;
    let found: Hit | undefined;
    for (const flags of ['', 'i']) {
      // Which of the scene's matches the highlight was on in the old draft.
      const before = hits(oldLines, oldScenes.get(key) ?? [], t.quote, flags)
        .filter((h) => h.line < start || (h.line === start && h.from < t.start_offset)).length;
      const list = hits(newLines, target, t.quote, flags);
      found = list[before] && !used.has(slot(list[before])) ? list[before] : list.find((h) => !used.has(slot(h)));
      if (found) break;
    }
    if (!found) { lost.push(t); continue; }
    used.add(slot(found));
    const id = newLines[found.line].id;
    const g = groups.get(`${t.kind}:${item}`) ?? { kind: t.kind, item_id: item, spans: [] };
    g.spans.push({ scene_id: t.scene_id, start_line_id: id, start_offset: found.from, end_line_id: id, end_offset: found.to, quote: found.text });
    groups.set(`${t.kind}:${item}`, g);
    placed++;
  }
  return { groups: [...groups.values()], placed, lost };
}

/** A scene as a draft has it: its number and the heading it starts at. */
export interface DraftScene { sceneId: string; number: string; headId: string }
export interface DraftChanges { added: DraftScene[]; cut: DraftScene[]; changed: DraftScene[]; same: number }

const sceneText = (lines: ScriptLine[], indexes: number[]) =>
  indexes.map((i) => `${lines[i].kind}:${lines[i].text.replace(/\s+/g, ' ').trim()}`).join('\n');

function scenesOf(lines: ScriptLine[]) {
  const map = sceneLines(lines);
  map.delete('');
  const out = new Map<string, { scene: DraftScene; text: string }>();
  for (const [id, indexes] of map) {
    const head = lines[indexes[0]];
    out.set(id, { scene: { sceneId: id, number: head.scene_number ?? '', headId: head.id }, text: sceneText(lines, indexes) });
  }
  return out;
}

/** The scenes a new draft added, cut and changed (any word, line or heading) since the old one. */
export function draftChanges(oldLines: ScriptLine[], newLines: ScriptLine[]): DraftChanges {
  const a = scenesOf(oldLines);
  const b = scenesOf(newLines);
  const out: DraftChanges = { added: [], cut: [], changed: [], same: 0 };
  for (const [id, x] of b) {
    const was = a.get(id);
    if (!was) out.added.push(x.scene);
    else if (was.text !== x.text) out.changed.push(x.scene);
    else out.same++;
  }
  for (const [id, x] of a) if (!b.has(id)) out.cut.push(x.scene);
  return out;
}
