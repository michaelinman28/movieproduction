import { useEffect, useState, useSyncExternalStore } from 'react';
import { tableDate } from './format';

/**
 * One search text per list, shared by its Cards (or Feed) view and its table's own search
 * box, so switching views keeps the filter (Michael, 2026-12-07). The table reads and writes
 * it through LatticeGrid's `searchKey`; the cards through `useCardSearch`. It lasts while the
 * page is open: leaving the page clears it, like the table's search box always has.
 */
const texts = new Map<string, string>();
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

export function getSharedSearch(key: string) { return texts.get(key) ?? ''; }
export function setSharedSearch(key: string, text: string) {
  const t = text.trim() ? text : '';
  if ((texts.get(key) ?? '') === t) return;
  if (t) texts.set(key, t); else texts.delete(key);
  emit();
}
/** Calls `l` on every change to any shared search. */
export function subscribeSharedSearch(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }
const subscribe = subscribeSharedSearch;

/** The search words, as the table splits them: every word must be found somewhere. */
export function searchWords(text: string) { return text.toLowerCase().split(/\s+/).filter(Boolean); }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T|$)/;
// Keys that hold ids or links, not anything a person reads.
const idKey = (k: string) => k === 'id' || /(_id|Id|_ids|Ids|_token|_url|_path)$/.test(k);

/**
 * Everything about an item as one lower-case string: every text, number and date in it,
 * nested lists and objects included (a scene's characters, a day's locations), dates also as
 * the table shows them ('Dec 7, 2026'). Ids are left out, so a search never matches by an id.
 */
export function searchTextOf(value: unknown, depth = 0): string {
  if (value == null || depth > 4) return '';
  if (typeof value === 'string') {
    if (UUID.test(value)) return '';
    return ISO_DATE.test(value) ? `${value} ${tableDate(value)}` : value;
  }
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return '';
  if (Array.isArray(value)) return value.map((v) => searchTextOf(v, depth + 1)).join('\u0001');
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .filter(([k]) => !idKey(k))
      .map(([, v]) => searchTextOf(v, depth + 1)).join('\u0001');
  }
  return '';
}

/** Whether an item has every search word somewhere in it. */
export function matchesSearch(words: string[], ...parts: unknown[]) {
  if (!words.length) return true;
  const hay = parts.map((p) => searchTextOf(p)).join('\u0001').toLowerCase();
  return words.every((w) => hay.includes(w));
}

/**
 * A Cards view's search: the shared text for `key` (the table's `searchKey`), and the items
 * that match it. `extra(item)` adds what the table shows but the item doesn't hold (names
 * looked up from ids, the row the table builds for it), so the cards find what the table finds.
 * With `extraOnly`, only what `extra` returns is searched (an item holding HTML, like a journal entry).
 */
export function useCardSearch<T>(key: string, items: T[], extra?: (item: T) => unknown, extraOnly = false) {
  const [text] = useSharedSearchText(key);
  // Worked out on every render (lists are short), so names looked up by `extra` stay current.
  const words = searchWords(text);
  const shown = words.length ? items.filter((i) => (extraOnly ? matchesSearch(words, extra?.(i)) : matchesSearch(words, i, extra?.(i)))) : items;
  return { text, setText: (t: string) => setSharedSearch(key, t), shown, searching: !!text.trim() };
}

/**
 * Just the shared search text for `key`, for a feed the server searches (Notes, Activity):
 * `[text, setText, settled]`, where `settled` follows `text` once typing pauses, for the request.
 * Leaving the page clears it.
 */
export function useSharedSearchText(key: string) {
  const text = useSyncExternalStore(subscribe, () => getSharedSearch(key));
  useEffect(() => () => setSharedSearch(key, ''), [key]);
  const [settled, setSettled] = useState(text.trim());
  useEffect(() => {
    const t = window.setTimeout(() => setSettled(text.trim()), 300);
    return () => window.clearTimeout(t);
  }, [text]);
  return [text, (t: string) => setSharedSearch(key, t), settled] as const;
}
