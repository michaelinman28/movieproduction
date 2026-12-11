import { useEffect, useState } from 'react';
import { openSection } from '../components/Section';

/**
 * A table shown full screen (the budget detail, Spending's expenses): just the table and a
 * slim bar, filling the screen, edited in place. Its toolbar's Full screen button shows
 * "enter" or "exit" by CSS (.budget-full around it), and Refresh sits beside it.
 */
const svg = (d: string, cls: string) => `<svg class="${cls}" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
export const FULL_ICON = svg('M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', 'fs-enter') + svg('M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5', 'fs-exit');
export const REFRESH_ICON = svg('M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7', '');
export const MAIL_ICON = svg('M4 6h16v12H4zM4 7l8 6 8-6', '');
export const DOWNLOAD_ICON = svg('M12 4v11M7 10l5 5 5-5M5 20h14', '');
export const UPLOAD_ICON = svg('M12 15V4M7 9l5-5 5 5M5 20h14', '');
export const PLUS_ICON = svg('M12 5v14M5 12h14', '');
/** Details: opens a row's form below its table (Budget, Spending). */
export const DETAILS_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 14h18M8 18h8"/></svg>';
export const TRASH_ICON = svg('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3', '');

/**
 * Budget and Spending share one full screen setting, so going between them (by a link,
 * Back to …, or the menu) keeps whichever mode you were last in.
 */
export const MONEY_FULL_KEY = 'mp-budget-full';
/**
 * Spending's purchase orders have their own full screen (only one table is full screen at
 * a time). Links to a PO ask for it with `?pofull=1` or `0`, matching the screen they're on.
 */
export const PO_FULL_KEY = 'mp-po-full';

/** The project's Tasks table has its own full screen (kept for this browser tab). */
export const TASKS_FULL_KEY = 'mp-tasks-full';

/**
 * Whether a full screen table starts in full screen: as the link asked (`?full=1` or `0`,
 * so Budget and Spending open each other in the same mode), else as it was in this tab.
 */
export function startFull(key: string, param = 'full'): boolean {
  const asked = new URLSearchParams(window.location.search).get(param);
  if (asked === '1' || asked === '0') return asked === '1';
  try { return sessionStorage.getItem(key) === '1'; } catch { return false; }
}

/**
 * Full screen on or off, kept for this browser tab under `key` (so a reload keeps it).
 * While on: the page behind doesn't scroll, Escape leaves (after any cell edit or open
 * list closes), and `screenH` follows the visible height (the on-screen keyboard too).
 */
/**
 * `section`: the id of the collapsible Section the table is in. Full screen opens it if the person
 * had folded it, since a folded section doesn't draw the table (it would lock the page and show nothing).
 */
export function useFullScreen(key: string, param = 'full', section?: string) {
  const [full, setFull] = useState(() => startFull(key, param));
  const [screenH, setScreenH] = useState(() => window.visualViewport?.height ?? window.innerHeight);
  useEffect(() => { try { if (full) sessionStorage.setItem(key, '1'); else sessionStorage.removeItem(key); } catch { /* storage unavailable */ } }, [full, key]);
  // Every render while full: the section may only appear once the page has loaded.
  useEffect(() => { if (full && section) openSection(section); });
  useEffect(() => {
    if (!full) return;
    const vv = window.visualViewport;
    const size = () => setScreenH(vv?.height ?? window.innerHeight);
    size();
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.ig-editor, .ig-popup, .tag-menu')) setFull(false);
    };
    const was = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    (vv ?? window).addEventListener('resize', size);
    document.addEventListener('keydown', esc);
    return () => {
      document.body.style.overflow = was;
      (vv ?? window).removeEventListener('resize', size);
      document.removeEventListener('keydown', esc);
    };
  }, [full]);
  return { full, setFull, screenH };
}
