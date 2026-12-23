import { useCallback, useEffect, useRef, useState } from 'react';

/** How many posts a feed shows at a time (Michael, 2026-12-06: feeds load 5 at a time). */
export const FEED_STEP = 5;

/**
 * Calls `onMore` when the returned element scrolls into view (or near it), so a feed
 * loads its next posts as you reach the bottom. `enabled` stops it while loading or at the end.
 */
function useNearBottom(onMore: () => void, enabled: boolean, shown: number) {
  // A callback ref, so it works when the feed appears later (switching from Table to Feed).
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const cb = useRef(onMore);
  cb.current = onMore;
  // Watching again after each load checks once more whether the bottom is still in view
  // (a short feed on a tall screen keeps loading until it fills it).
  useEffect(() => {
    if (!el || !enabled || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((seen) => { if (seen.some((e) => e.isIntersecting)) cb.current(); }, { rootMargin: '200px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [el, enabled, shown]);
  return setEl;
}

/**
 * A feed of a list the page already has (the Journal): shows the first 5 and 5 more each
 * time the bottom comes into view. `resetKey` starts again from 5 (a new filter).
 */
export function useFeedCount(total: number, resetKey: unknown) {
  const [count, setCount] = useState(FEED_STEP);
  useEffect(() => { setCount(FEED_STEP); }, [resetKey]);
  const more = useCallback(() => setCount((c) => c + FEED_STEP), []);
  const hasMore = count < total;
  const sentinel = useNearBottom(more, hasMore, count);
  return { count, more, hasMore, sentinel };
}

/**
 * A feed loaded from the server 5 at a time (Notes): `fetch(offset, limit)` returns a page
 * and the total. `resetKey` reloads from the start (a new search or filter).
 */
export function useServerFeed<T>(fetch: (offset: number, limit: number) => Promise<{ items: T[]; total: number }>, resetKey: unknown) {
  const [items, setItems] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useRef(0);
  const get = useRef(fetch);
  get.current = fetch;
  // Which resetKey the items shown belong to, so a new search can say it's still loading.
  const key = JSON.stringify(resetKey ?? null);
  const keyNow = useRef(key);
  keyNow.current = key;
  const [shownKey, setShownKey] = useState<string | null>(null);

  const load = useCallback(async (offset: number) => {
    const n = ++run.current;
    const asked = keyNow.current;
    setLoading(true);
    try {
      const p = await get.current(offset, FEED_STEP);
      if (n !== run.current) return;
      setItems((was) => (offset ? [...was, ...p.items] : p.items));
      if (!offset) setShownKey(asked);
      setTotal(p.total);
      setError(null);
    } catch (e) {
      if (n === run.current) setError(e instanceof Error ? e.message : String(e));
    }
    if (n === run.current) { setLoading(false); setLoaded(true); }
  }, []);

  useEffect(() => { void load(0); }, [load, resetKey]);
  const hasMore = items.length < total;
  const more = useCallback(() => { if (!loading && hasMore) void load(items.length); }, [loading, hasMore, items.length, load]);
  const sentinel = useNearBottom(more, hasMore && !loading, items.length);
  /** The items are from an earlier resetKey (a search being answered): show them dimmed, or not at all. */
  const stale = loaded && shownKey !== key;
  return { items, total, loading, loaded, stale, error, hasMore, more, sentinel, reload: () => load(0) };
}

/** The bottom of a feed: loads more when it comes into view, with a Show more button for keyboards and old browsers. */
export function FeedMore({ sentinel, hasMore, loading = false, onMore, shown, total }: {
  sentinel: (el: HTMLDivElement | null) => void; hasMore: boolean; loading?: boolean; onMore: () => void; shown: number; total: number;
}) {
  if (!total) return null;
  return (
    <div ref={sentinel} className="flex flex-col items-center gap-1 py-2 text-sm text-muted">
      {hasMore
        ? <button type="button" className="btn-link min-h-11 px-3" disabled={loading} onClick={onMore}>{loading ? 'Loading…' : 'Show more'}</button>
        : total > FEED_STEP && <span>That's all {total}.</span>}
      {hasMore && <span>{Math.min(shown, total)} of {total}</span>}
    </div>
  );
}
