import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Icon } from '../Icon';
import { findHere, subPageTitle, lastShellNav, useShellNav, type NavHub, type ShellNav } from '../../lib/shellNav';
import { AlertBell } from '../AlertBell';
import { HeaderAccount } from '../HeaderAccount';
import { useTheme } from '../../lib/theme';
import { GlobalSearch } from './GlobalSearch';
import { QuickAdd } from './QuickAdd';

// Whether the full drawer (1100px and wider) is collapsed to the rail, remembered on this device.
const MINI_KEY = 'mp-nav-mini';
const readMini = () => { try { return localStorage.getItem(MINI_KEY) === '1'; } catch { return false; } };
// Which drawer groups are folded, remembered on this device.
const FOLD_KEY = 'mp-nav-folded';
const readFolded = (): string[] => { try { return JSON.parse(localStorage.getItem(FOLD_KEY) || '[]'); } catch { return []; } };

/**
 * The app's frame (Material 3): a top app bar (title, search, light/dark, Alerts, account) with the
 * area's tabs under it, and the project's five areas in a bottom bar on phones (under 600px), a nav
 * rail on iPads (600-1099px) and a full drawer from 1100px (which can be collapsed to the rail).
 * Phones and the rail open the full drawer as a sheet from the menu button.
 */
export function AppShell({ email, children }: { email: string | undefined; children: ReactNode }) {
  const { pathname } = useLocation();
  // Your profile and Alerts keep the last project's menu, so the drawer stays where it was.
  const account = pathname === '/profile' ? 'Your profile' : pathname === '/alerts' ? 'Alerts' : null;
  const nav = useShellNav() ?? (account ? lastShellNav() : null);
  const [mini, setMini] = useState(readMini);
  const [sheet, setSheet] = useState(false);
  useEffect(() => { setSheet(false); }, [pathname]);
  useEffect(() => {
    if (!sheet) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setSheet(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [sheet]);
  const toggleMini = () => { const v = !mini; try { localStorage.setItem(MINI_KEY, v ? '1' : '0'); } catch { /* private mode */ } setMini(v); };
  const here = nav ? findHere(nav.hubs, pathname) : null;
  const hasNav = !!nav;
  const inProject = !!nav && nav.hubs.length > 0;
  const pad = hasNav ? (mini ? 'rail:pl-[88px]' : 'rail:pl-[88px] nav:pl-[300px]') : '';

  return (
    <div className={`min-h-dvh ${pad} ${inProject ? 'pb-20 rail:pb-0' : ''}`}>
      {hasNav && (
        <>
          <NavRail nav={nav} here={here?.hub} className={mini ? 'rail:flex' : 'rail:flex nav:hidden'} onMenu={() => (mini ? toggleMini() : setSheet(true))} />
          <aside aria-label="Main menu" className={`no-print fixed inset-y-0 left-0 z-20 hidden w-[300px] flex-col overflow-y-auto bg-surface-low ${mini ? '' : 'nav:flex'}`}>
            <Drawer nav={nav} onCollapse={toggleMini} />
          </aside>
        </>
      )}
      {sheet && nav && (
        <div className="no-print fixed inset-0 z-40">
          <div className="absolute inset-0 bg-black/40" onClick={() => setSheet(false)} />
          <aside aria-label="Main menu" className="absolute inset-y-0 left-0 flex w-[min(320px,88vw)] flex-col overflow-y-auto rounded-r-2xl bg-surface-low shadow-[var(--shadow-3)]">
            <Drawer nav={nav} onClose={() => setSheet(false)} />
          </aside>
        </div>
      )}
      <TopBar email={email} nav={nav} here={here} account={account} drawer={hasNav && !mini} onMenu={() => setSheet(true)} />
      {children}
      {inProject && <BottomBar hubs={nav.hubs} here={here?.hub} />}
    </div>
  );
}

function TopBar({ email, nav, here, account, drawer, onMenu }: { email: string | undefined; nav: ShellNav | null; here: ReturnType<typeof findHere>; account: string | null;
  /** The full drawer shows from 1100px, listing every page, so the tabs are left out there. */
  drawer: boolean; onMenu: () => void }) {
  const { pathname } = useLocation();
  // On a company page: the company's name over the page's name, like a project page.
  const companyPage = nav && !here ? [...(nav.company ?? [])].sort((a, b) => b.to.length - a.to.length).find((p) => (p.end ? pathname.replace(/\/$/, '') === p.to : pathname.startsWith(p.to))) ?? null : null;
  const { theme, setChoice } = useTheme();
  const dark = theme === 'dark';
  const tabs = here && here.hub.pages.length > 1 ? here.hub.pages : null;
  // The header's height, for a form opened as a full-screen sheet on a phone to sit under it (--header-h).
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const h = headerRef.current;
    if (!h) return;
    // Where the header ends on screen, not just its height: on a Deploy Preview the preview
    // banner sits above it until the page scrolls, and the sheet must start below both.
    let frame = 0;
    const set = () => { frame = 0; document.documentElement.style.setProperty('--header-h', `${Math.max(h.offsetHeight, Math.round(h.getBoundingClientRect().bottom))}px`); };
    const soon = () => { if (!frame) frame = requestAnimationFrame(set); };
    set();
    const ro = new ResizeObserver(soon);
    ro.observe(h);
    window.addEventListener('scroll', soon, { passive: true });
    window.addEventListener('resize', soon);
    return () => { ro.disconnect(); window.removeEventListener('scroll', soon); window.removeEventListener('resize', soon); if (frame) cancelAnimationFrame(frame); };
  }, []);
  // On a phone the tab row scrolls sideways: keep the current tab in view.
  const tabsRef = useRef<HTMLElement>(null);
  const onTab = here?.page.to;
  useEffect(() => {
    const row = tabsRef.current, t = row?.querySelector<HTMLElement>('.tab.on');
    if (row && t && (t.offsetLeft < row.scrollLeft || t.offsetLeft + t.offsetWidth > row.scrollLeft + row.clientWidth)) row.scrollLeft = t.offsetLeft - 16;
  }, [onTab]);
  // The header is z-[25]: above the pinned bar and a phone's form sheet, so its menus open over them.
  return (
    <header ref={headerRef} className="no-print sticky top-0 z-[25] bg-bg">
      <div className="flex min-h-16 items-center gap-1 px-2 rail:gap-2 rail:px-4">
        {nav && (
          <button type="button" onClick={onMenu} aria-label="Open the menu" className="icon-btn rail:hidden">
            <Icon name="menu" />
          </button>
        )}
        <Link to="/" className={`mr-auto flex min-w-0 flex-col justify-center px-1 leading-tight text-fg no-underline ${nav ? '' : 'font-bold'}`} title="Home: your projects">
          {nav && here ? (
            <>
              <span className="truncate text-xs text-muted">{nav.title}{here.hub.pages.length > 1 ? ` · ${here.hub.label}` : ''}</span>
              <span className="truncate text-[19px] font-medium">{subPageTitle(pathname) ?? here.page.label}</span>
            </>
          ) : nav && account ? (
            <>
              <span className="truncate text-xs text-muted">{nav.title}</span>
              <span className="truncate text-[19px] font-medium">{account}</span>
            </>
          ) : nav && companyPage ? (
            <>
              <span className="truncate text-xs text-muted">{nav.title}</span>
              <span className="truncate text-[19px] font-medium">{companyPage.label}</span>
            </>
          ) : nav ? (
            <span className="truncate text-[19px] font-medium">{nav.title}</span>
          ) : (
            <span className="flex items-center gap-2 text-[19px]"><Icon name="movie" className="text-accent" />Movie Production</span>
          )}
        </Link>
        {nav && <GlobalSearch />}
        <button type="button" className="icon-btn" onClick={() => setChoice(dark ? 'light' : 'dark')} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'}>
          <Icon name={dark ? 'light_mode' : 'dark_mode'} />
        </button>
        <AlertBell />
        <HeaderAccount email={email} />
      </div>
      {tabs && (
        <nav ref={tabsRef} aria-label={here!.hub.label} className={`tabs-row ${drawer ? 'nav:hidden' : ''}`}>
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => `tab ${t === here!.page || (isActive && !here) ? 'on' : ''}`}>
              <Icon name={t.icon} size={20} />{t.label}
            </NavLink>
          ))}
        </nav>
      )}
    </header>
  );
}

/** The project's areas: the first page of each, and whether we're in it. */
const hubTo = (h: NavHub) => h.pages[0]?.to ?? '/';

function NavRail({ nav, here, className, onMenu }: { nav: ShellNav; here?: NavHub; className: string; onMenu: () => void }) {
  return (
    <nav aria-label="Main" className={`no-print fixed inset-y-0 left-0 z-20 hidden w-[88px] flex-col items-center gap-1 bg-surface-low pt-3 pb-4 ${className}`}>
      <button type="button" onClick={onMenu} aria-label="Open the menu" className="icon-btn mb-1"><Icon name="menu" /></button>
      {nav.hubs.length > 0 && <QuickAdd variant="rail" />}
      {nav.hubs.map((h) => {
        const on = h === here;
        return (
          <Link key={h.id} to={hubTo(h)} className={`rail-item ${on ? 'on' : ''}`} aria-current={on ? 'page' : undefined}>
            <span className="pill"><Icon name={h.icon} fill={on} /></span>
            <span className="text-xs font-medium">{h.label}</span>
          </Link>
        );
      })}
      {nav.hubs.length === 0 && nav.company.map((c) => (
        <NavLink key={c.to} to={c.to} end={c.end} className={({ isActive }) => `rail-item ${isActive ? 'on' : ''}`}>
          {({ isActive }) => (<><span className="pill"><Icon name={c.icon} fill={isActive} /></span><span className="text-center text-xs font-medium leading-tight">{c.label}</span></>)}
        </NavLink>
      ))}
      <span className="flex-1" />
      <Link to="/alerts" className="rail-item"><span className="pill"><Icon name="notifications" /></span><span className="text-xs font-medium">Alerts</span></Link>
    </nav>
  );
}

function Drawer({ nav, onCollapse, onClose }: { nav: ShellNav; onCollapse?: () => void; onClose?: () => void }) {
  const { pathname } = useLocation();
  const here = findHere(nav.hubs, pathname);
  const [folded, setFolded] = useState(readFolded);
  const [switching, setSwitching] = useState(false);
  const fold = (id: string) => {
    const next = folded.includes(id) ? folded.filter((f) => f !== id) : [...folded, id];
    try { localStorage.setItem(FOLD_KEY, JSON.stringify(next)); } catch { /* private mode */ }
    setFolded(next);
  };
  return (
    <div className="flex min-h-full flex-col gap-1 px-3 pt-3 pb-6">
      <div className="flex items-center gap-3 px-2 pb-2">
        <span className="grid size-11 place-items-center rounded-xl bg-accent text-accent-fg"><Icon name="movie" /></span>
        <Link to="/" className="flex min-w-0 flex-1 flex-col leading-tight text-fg no-underline">
          <b className="truncate">Movie Production</b>
          {nav.companyName && <small className="truncate text-muted">{nav.companyName}</small>}
        </Link>
        {onCollapse && <button type="button" className="icon-btn" onClick={onCollapse} aria-label="Collapse the menu" title="Collapse the menu"><Icon name="left_panel_close" /></button>}
        {onClose && <button type="button" className="icon-btn" onClick={onClose} aria-label="Close the menu"><Icon name="close" /></button>}
      </div>
      {nav.hubs.length > 0 && (
        <div className="relative mb-2">
          <button type="button" onClick={() => setSwitching((s) => !s)} aria-expanded={switching}
            className="flex w-full cursor-pointer items-center gap-3 rounded-2xl bg-surface-high p-3 text-left text-fg">
            <span className="size-12 shrink-0 rounded-lg bg-gradient-to-br from-accent to-[#0b3d20]" aria-hidden="true" />
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <b className="truncate">{nav.title}</b>
              {nav.subtitle && <small className="truncate text-muted">{nav.subtitle}</small>}
            </span>
            <Icon name="unfold_more" size={20} className="text-muted" />
          </button>
          {switching && (
            <div className="menu-list absolute inset-x-0 top-full z-10 mt-1">
              {(nav.projects ?? []).map((p) => (
                <Link key={p.to} to={p.to} className="menu-item" onClick={() => setSwitching(false)}>
                  <b>{p.name}</b>{p.sub && <small className="text-muted">{p.sub}</small>}
                </Link>
              ))}
              <Link to="/" className="menu-item" onClick={() => setSwitching(false)}>All your projects</Link>
            </div>
          )}
        </div>
      )}
      {nav.hubs.map((h) => {
        const single = h.pages.length === 1;
        const open = !folded.includes(h.id);
        const on = here?.hub === h;
        return (
          <div key={h.id}>
            {single ? (
              <NavLink to={h.pages[0].to} end={h.pages[0].end} className={({ isActive }) => `drawer-item ${isActive ? 'on' : ''}`}>
                {({ isActive }) => (<><Icon name={h.icon} fill={isActive} />{h.label}</>)}
              </NavLink>
            ) : (
              <button type="button" onClick={() => fold(h.id)} aria-expanded={open} className={`drawer-item w-full ${on && !open ? 'on' : ''}`}>
                <Icon name={h.icon} fill={on} /><span className="flex-1 text-left">{h.label}</span><Icon name={open ? 'expand_less' : 'expand_more'} size={20} className="text-muted" />
              </button>
            )}
            {!single && open && (
              <div className="flex flex-col">
                {h.pages.map((p) => (
                  <NavLink key={p.to} to={p.to} end={p.end} className={({ isActive }) => `drawer-item sub ${(here ? here.page === p : isActive) ? 'on' : ''}`}>
                    <Icon name={p.icon} size={20} />
                    <span className="flex-1">{p.label}</span>
                    {p.count != null && <span className="text-xs text-muted">{p.count}</span>}
                  </NavLink>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {nav.company.length > 0 && (
        <>
          <p className="mt-3 border-t border-line px-4 pt-4 pb-1 text-xs font-semibold tracking-wide text-muted uppercase">{nav.companyName ?? 'Company'}</p>
          {nav.company.map((c) => (
            <NavLink key={c.to} to={c.to} end={c.end} className={({ isActive }) => `drawer-item sub ${isActive ? 'on' : ''}`}>
              <Icon name={c.icon} size={20} />{c.label}
            </NavLink>
          ))}
        </>
      )}
      <span className="flex-1" />
      <Link to="/help" className="drawer-item sub mt-3" data-no-back><Icon name="help" size={20} />Help</Link>
    </div>
  );
}

function BottomBar({ hubs, here }: { hubs: NavHub[]; here?: NavHub }) {
  return (
    <nav aria-label="Main" className="no-print fixed inset-x-0 bottom-0 z-20 flex h-20 items-stretch bg-surface-c pb-[env(safe-area-inset-bottom)] rail:hidden">
      {hubs.map((h) => {
        const on = h === here;
        return (
          <Link key={h.id} to={hubTo(h)} className={`bar-item ${on ? 'on' : ''}`} aria-current={on ? 'page' : undefined}>
            <span className="pill"><Icon name={h.icon} fill={on} /></span>
            <span className="text-xs font-medium">{h.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
