import { createContext, useContext } from 'react';

/**
 * The page's heading (h1) and the slot under it for a one-line summary. A page's main
 * section with the same title as the page (Tasks on Tasks) shows no heading of its own:
 * its summary moves up under the page heading, as in the Material design.
 */
export const PageHead = createContext<{ title: string; slot: HTMLElement | null; actionsSlot?: HTMLElement | null } | null>(null);
export const usePageHead = () => useContext(PageHead);
