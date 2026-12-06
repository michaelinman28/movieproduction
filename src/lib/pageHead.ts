import { createContext, useContext, useEffect } from 'react';

/**
 * The page's heading (h1) and the slot under it for a one-line summary. A page's main
 * section with the same title as the page (Tasks on Tasks) shows no heading of its own:
 * its summary moves up under the page heading, as in the Material design.
 */
export const PageHead = createContext<{ title: string; slot: HTMLElement | null; actionsSlot?: HTMLElement | null;
  /** A page whose heading names its item (Shoot day 1 · Mon, Dec 7) sets it here. */
  setTitle?: (title: string | null) => void } | null>(null);
export const usePageHead = () => useContext(PageHead);
/** Names the page after its item, in the page heading and the top bar. */
export function usePageTitle(title: string | null) {
  const set = useContext(PageHead)?.setTitle;
  useEffect(() => { set?.(title); return () => set?.(null); }, [set, title]);
}
