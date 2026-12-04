// Revision colors and revised lines. A production's drafts go through colored pages in
// the industry order (White, then Blue, Pink, Yellow…), and each revision marks its new
// or changed lines with an asterisk in the right margin.
import type { Scene, ScriptColor, ScriptLine, ScriptOmit, ScriptSceneInput } from '../api';

export const REVISION_COLORS: { value: ScriptColor; label: string; paper: string }[] = [
  { value: 'white', label: 'White', paper: '#ffffff' },
  { value: 'blue', label: 'Blue', paper: '#bcd7f5' },
  { value: 'pink', label: 'Pink', paper: '#f7c6d4' },
  { value: 'yellow', label: 'Yellow', paper: '#fbec8f' },
  { value: 'green', label: 'Green', paper: '#bfe8c4' },
  { value: 'goldenrod', label: 'Goldenrod', paper: '#eec463' },
  { value: 'buff', label: 'Buff', paper: '#efdcaa' },
  { value: 'salmon', label: 'Salmon', paper: '#f6ad97' },
  { value: 'cherry', label: 'Cherry', paper: '#e8798b' },
];

export const revisionLabel = (c: ScriptColor | null | undefined) => REVISION_COLORS.find((x) => x.value === c)?.label ?? '';
export const revisionPaper = (c: ScriptColor | null | undefined) => REVISION_COLORS.find((x) => x.value === c)?.paper ?? null;

/** The color after this one (after Cherry it goes round to White, for Double White). */
export function nextRevisionColor(c: ScriptColor | null | undefined): ScriptColor {
  if (!c) return 'blue';
  const i = REVISION_COLORS.findIndex((x) => x.value === c);
  return REVISION_COLORS[(i + 1) % REVISION_COLORS.length].value;
}

/** What a draft is called by default: "White draft" first, then "Blue revision" and so on. */
export const defaultDraftLabel = (c: ScriptColor, first: boolean) => (first ? `${revisionLabel(c)} draft` : `${revisionLabel(c)} revision`);

const key = (l: { kind: string; text: string }) => `${l.kind}|${l.text.replace(/\s+/g, ' ').trim().toLowerCase()}`;

/**
 * Which of a new draft's lines are new or changed since the draft before: a line is
 * unchanged if the old draft had the same line (same kind and words, ignoring spacing
 * and case) that no earlier line of the new draft has already claimed. Lines that only
 * moved aren't marked. With no draft before, nothing is.
 */
export function revisedLines(next: { kind: string; text: string }[], before: { kind: string; text: string }[]): boolean[] {
  if (!before.length) return next.map(() => false);
  const left = new Map<string, number>();
  for (const l of before) left.set(key(l), (left.get(key(l)) ?? 0) + 1);
  return next.map((l) => {
    const k = key(l);
    const n = left.get(k) ?? 0;
    if (n > 0) { left.set(k, n - 1); return false; }
    return l.text.trim() !== '';
  });
}

/**
 * The scenes the draft showing now has (and ones already omitted) that the new draft
 * doesn't: they're marked Omitted and keep their place, just after the scene before
 * them that the new draft still has. The new draft's scenes take sort orders 10, 20, 30…
 * in script order (as the API gives them).
 */
export function omittedScenes(proposed: Pick<ScriptSceneInput, 'scene_id'>[], previousLines: Pick<ScriptLine, 'kind' | 'scene_id'>[], scenes: Pick<Scene, 'id' | 'status' | 'sort_order'>[]): ScriptOmit[] {
  const order = new Map<string, number>();
  proposed.forEach((p, i) => { if (p.scene_id) order.set(p.scene_id, (i + 1) * 10); });
  const inPrevious = new Set(previousLines.filter((l) => l.kind === 'heading' && l.scene_id).map((l) => l.scene_id!));
  const before = scenes.filter((s) => inPrevious.has(s.id) || s.status === 'omitted').sort((a, b) => a.sort_order - b.sort_order);
  const out: ScriptOmit[] = [];
  let base = 0;
  let step = 0;
  for (const s of before) {
    const kept = order.get(s.id);
    if (kept != null) { base = kept; step = 0; continue; }
    step = Math.min(step + 1, 9);
    out.push({ scene_id: s.id, sort_order: base + step });
  }
  return out;
}
