import { useSyncExternalStore } from 'react';
import type { IconName } from './iconPaths';

/**
 * What the app shell (top bar, drawer, nav rail, bottom bar, tabs) shows. A project's
 * layout publishes its areas here; the company pages publish the company's links.
 */
export interface NavPage { to: string; label: string; icon: IconName; end?: boolean; count?: number; /** Other addresses that are this page (a day's call sheet under Shoot days is the Call sheet tab). */ also?: string[] }
export interface NavHub { id: string; label: string; icon: IconName; pages: NavPage[] }
export interface ShellNav {
  /** "Signal Lost" (a project) or the company name. */
  title: string;
  /** Under the title in the drawer's switcher: "Short · Pre-production". */
  subtitle?: string;
  companyName?: string;
  /** The project's five areas (Overview, Plan, Story, Shoot, Money), each with its pages (tabs). */
  hubs: NavHub[];
  /** The company's pages, at the foot of the drawer. */
  company: NavPage[];
  /** Other projects to switch to from the drawer. */
  projects?: { to: string; name: string; sub?: string }[];
}

let nav: ShellNav | null = null;
// The last project's menu, kept for Your profile and Alerts (the drawer stays where it was).
let last: ShellNav | null = null;
export const lastShellNav = () => last;
const subs = new Set<() => void>();
export function setShellNav(next: ShellNav | null) {
  if (next?.hubs.length) last = next;
  nav = next;
  subs.forEach((f) => f());
}
export function useShellNav() {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => nav);
}

/** The hub and page the address is on: the longest page path it starts with. */
export function findHere(hubs: NavHub[], pathname: string) {
  let best: { hub: NavHub; page: NavPage } | null = null;
  let bestLen = 0;
  for (const hub of hubs) for (const page of hub.pages) {
    const on = page.end ? pathname === page.to || pathname === page.to + '/' : pathname === page.to || pathname.startsWith(page.to + '/');
    if (on && (!best || page.to.length > bestLen)) { best = { hub, page }; bestLen = page.to.length; }
    for (const prefix of page.also ?? []) {
      const hit = prefix.endsWith('/') ? pathname.startsWith(prefix) && pathname.length > prefix.length : pathname === prefix || pathname.startsWith(prefix + '/');
      if (hit && (!best || prefix.length > bestLen)) { best = { hub, page }; bestLen = prefix.length; }
    }
  }
  return best;
}

/** Pages inside a page (a setup page, the Breakdown sheets): their own title, shown in the top bar and as the page heading. */
const SUB_TITLES: [string, string][] = [['/elements/setup', 'Element setup'], ['/team/setup', 'Team setup'], ['/activity/setup', 'Activity setup'], ['/script/setup', 'Script setup'], ['/budget/setup', 'Budget setup'], ['/budget/top-sheet', 'Top sheet'], ['/breakdown', 'Breakdown sheets']];
export function subPageTitle(pathname: string) {
  const p = pathname.replace(/\/$/, '');
  if (/\/shoot-day\/[^/]+$/.test(p)) return 'Shoot day';
  return SUB_TITLES.find(([end]) => p.endsWith(end))?.[1] ?? null;
}
