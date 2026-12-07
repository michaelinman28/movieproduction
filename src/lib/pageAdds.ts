import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { IconName } from '../components/Icon';

/**
 * One thing the page's floating Add button can add. `label` is the button's text when it's the
 * page's only add ("New category"); `menuLabel` names it in the "What do you want to add?" list
 * when the page has more than one ("Category"). `go` opens its blank form.
 */
export type PageAdd = { key: string; label: string; menuLabel?: string; sub?: string; icon?: IconName; go: () => void;
  /** Where it goes in the list (lower first; default 50, then the order they registered). */
  order?: number };

let entries: { id: number; adds: PageAdd[] }[] = [];
let snapshot: PageAdd[] = [];
const listeners = new Set<() => void>();
let next = 1;
const publish = () => {
  snapshot = entries.flatMap((e) => e.adds).map((a, i) => ({ a, i })).sort((x, y) => (x.a.order ?? 50) - (y.a.order ?? 50) || x.i - y.i).map((x) => x.a);
  listeners.forEach((l) => l());
};

/**
 * Puts adds on the page's floating Add button (PageFab), for as long as the calling component is
 * on screen. Use it where the add's form sits in a section that may be folded (a folded section
 * renders nothing, so a hidden data-fab button inside it would be missing): `go` should open the
 * section (openSection) and then its New form. Pass [] (or nothing) when the person can't add.
 * Several components may register; the button lists them all, in the order they registered.
 */
export function usePageAdds(adds: PageAdd[] | null | undefined) {
  const id = useRef(0);
  const latest = useRef(adds);
  latest.current = adds;
  // Register once; the list's goes always call the latest handlers.
  const sig = (adds ?? []).map((a) => `${a.key}|${a.label}|${a.menuLabel ?? ''}|${a.sub ?? ''}|${a.icon ?? ''}|${a.order ?? ''}`).join('\n');
  useEffect(() => {
    if (!id.current) id.current = next++;
    const mine = id.current;
    const wrapped = (latest.current ?? []).map((a) => ({ ...a, go: () => (latest.current ?? []).find((x) => x.key === a.key)?.go() }));
    entries = [...entries.filter((e) => e.id !== mine), { id: mine, adds: wrapped }].sort((a, b) => a.id - b.id);
    publish();
    return () => { entries = entries.filter((e) => e.id !== mine); publish(); };
  }, [sig]);
}

/** The adds registered right now (outside React). */
export const registeredAdds = () => snapshot;

/** Every add the page registered with usePageAdds. */
export function useRegisteredAdds() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => snapshot);
}
