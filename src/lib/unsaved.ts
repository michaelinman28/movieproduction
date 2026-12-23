import { useEffect, useId, useRef } from 'react';

// Forms hold changes until Save. Forms with unsaved changes register here, so moving
// to another item or page can ask before throwing the changes away.
const dirty = new Set<string>();

/** Marks the calling form as having unsaved changes while `on` is true. */
export function useUnsaved(on: boolean) {
  const key = useId();
  useEffect(() => {
    if (on) dirty.add(key); else dirty.delete(key);
    return () => { dirty.delete(key); };
  }, [key, on]);
}

export const hasUnsaved = () => dirty.size > 0;

/** True when it's fine to move on: nothing unsaved, or the person agrees to discard it. */
export function confirmDiscard() {
  if (!dirty.size) return true;
  if (!window.confirm('You have changes you haven\'t saved. Discard them?')) return false;
  dirty.clear();
  return true;
}

/**
 * Keeps an open form in step with its saved record. When the record changes (a cell
 * edited in the table, Approve, a reload after Save) the form shows the new values,
 * unless the person has changed something in the form since it last matched. Compares
 * the form with the record as it was before the change, so a form that only looks
 * different because the record moved on is never mistaken for unsaved work.
 *   saved   what the form starts from (the record), e.g. initial, or [initial, initialScenes]
 *   current what the form holds now, in the same shape, e.g. draft, or [draft, sceneIds]
 *   reset   puts the form back to the saved record (usually the same as Undo changes)
 */
export function useFollowSaved(saved: unknown, current: unknown, reset: () => void) {
  const key = JSON.stringify(saved);
  const now = JSON.stringify(current);
  const prev = useRef(key);
  const latest = useRef(now);
  latest.current = now;
  const sent = useRef<string | null>(null);
  useEffect(() => {
    const was = prev.current;
    if (was === key) return;
    prev.current = key;
    if (now === was || now === sent.current) { sent.current = null; reset(); }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    /** Call just before this form's own Save (and with false if it fails): the record that comes
     * back is then shown as it is, even where the server filled in more (an actor picked marks
     * the character Cast), so a saved form doesn't keep saying "Unsaved changes". Anything
     * changed in the form after Save is still kept. */
    saving: (on: boolean) => { sent.current = on ? latest.current : null; },
  };
}
