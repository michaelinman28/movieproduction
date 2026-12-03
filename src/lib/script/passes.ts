// Department passes: each department (cast, locations, or an element category) goes
// through every scene for its own things and ticks it off.
import type { ElementCategory, ScriptPass, ScriptTagKind } from '../api';
import { CHARACTER_COLOR, LOCATION_COLOR } from './colors';

/** A department, keyed like the Show key's groups: 'character', 'location' or 'cat:<category id>'. */
export interface Department { key: string; label: string; color: string; kind: ScriptTagKind; category_id: string | null }

export const passKey = (p: Pick<ScriptPass, 'kind' | 'category_id'>) => (p.kind === 'element' ? `cat:${p.category_id}` : p.kind);

/** Cast and Locations, then the company's element categories in their order. */
export function departments(categories: ElementCategory[]): Department[] {
  return [
    { key: 'character', label: 'Cast', color: CHARACTER_COLOR, kind: 'character', category_id: null },
    { key: 'location', label: 'Locations', color: LOCATION_COLOR, kind: 'location', category_id: null },
    ...categories.map((c) => ({ key: `cat:${c.id}`, label: c.name, color: c.color, kind: 'element' as const, category_id: c.id })),
  ];
}

/** Each department's checked scenes (only scenes in `sceneIds`, the script's). */
export function passProgress(passes: ScriptPass[], sceneIds: Set<string>) {
  const out = new Map<string, Map<string, ScriptPass>>();
  for (const p of passes) {
    if (!sceneIds.has(p.scene_id)) continue;
    const k = passKey(p);
    const m = out.get(k) ?? new Map<string, ScriptPass>();
    m.set(p.scene_id, p);
    out.set(k, m);
  }
  return out;
}
