import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useOutletContext, useParams } from 'react-router-dom';
import { api, type CompanyMember, type Location, type ProjectDetail, type ProjectMember } from '../../lib/api';
import { errorText, statusLabel } from '../../lib/format';
import type { Role } from '../../lib/database.types';
import { NavIcon, type NavIconName } from '../../components/NavIcon';
import { rememberProject } from '../../lib/recent';

/** What every project page gets from the layout: the project and what's shared between pages. */
export interface ProjectContext {
  project: ProjectDetail;
  projectId: string;
  isAdmin: boolean;
  team: ProjectMember[];
  companyMembers: CompanyMember[];
  roles: Role[];
  locations: Location[];
  /** Reloads the project, team and locations. */
  reload: () => Promise<void>;
  /** Reloads only the locations (their task counts change with tasks). */
  reloadLocations: () => Promise<void>;
}
export const useProject = () => useOutletContext<ProjectContext>();

// The project's areas, in the left nav. `end` keeps Overview from matching every page.
// In the order a production works: the day-to-day first, then the script's breakdown, the shoot,
// the money, and the record. `group` starts a labelled group in the left nav (not in the phone tabs).
const AREAS: { to: string; label: string; icon: NavIconName; end?: boolean; admin?: boolean; budget?: boolean; spending?: boolean; script?: boolean; group?: string }[] = [
  { to: '', label: 'Overview', icon: 'overview', end: true },
  { to: 'tasks', label: 'Tasks', icon: 'tasks' },
  { to: 'team', label: 'Team', icon: 'team' },
  // Only while script import is on, for company admins and crew.
  { to: 'script', label: 'Script', icon: 'script', script: true, group: 'Script' },
  { to: 'scenes', label: 'Scenes', icon: 'scenes', group: 'Script' },
  { to: 'characters', label: 'Characters', icon: 'characters' },
  { to: 'elements', label: 'Elements', icon: 'elements' },
  { to: 'locations', label: 'Locations', icon: 'locations', group: 'Shoot' },
  { to: 'shoot-days', label: 'Shoot days', icon: 'shoot-days' },
  // Only for company admins and people given access, while budgeting is on.
  { to: 'budget', label: 'Budget', icon: 'budget', budget: true, group: 'Money' },
  // Also for submitters, who add their own expenses there.
  { to: 'spending', label: 'Spending', icon: 'spending', spending: true },
  // Funding and the cash position: budget managers and viewers (viewers see totals only).
  { to: 'money-in', label: 'Money in', icon: 'money-in', budget: true },
  { to: 'journal', label: 'Journal', icon: 'journal', group: 'Notes and history' },
  { to: 'notes', label: 'Project notes', icon: 'notes' },
  { to: 'activity', label: 'Activity', icon: 'activity', admin: true },
];

/** The areas this person sees, in order; a group's label goes with its first area they can see. */
function navAreas(ctx: { isAdmin: boolean; project: ProjectDetail }) {
  let group: string | undefined;
  return AREAS.map((a) => { if (a.group) group = a.group; return { ...a, group }; })
    .filter((a) => (!a.admin || ctx.isAdmin) && (!a.budget || showBudget(ctx.project)) && (!a.spending || showSpending(ctx.project)) && (!a.script || showScript(ctx.project)))
    .map((a, i, list) => ({ ...a, group: i > 0 && a.group !== list[i - 1].group ? a.group : undefined }));
}

/** The Budget area shows while budgeting is on and the person may see the budget. */
export const showBudget = (p: ProjectDetail) =>
  !!p.company.budgeting_enabled && !!p.budgeting_enabled && (p.budget_level === 'manager' || p.budget_level === 'viewer');

/** The Script area shows while script import is on, to company admins and crew (cast don't see the script). */
export const showScript = (p: ProjectDetail) =>
  !!p.company.script_enabled && !!p.script_enabled && (p.can_manage || p.view === 'crew' || p.view === 'both');

/** The Spending area shows while budgeting is on and the person has any budget access (submitters too). */
export const showSpending = (p: ProjectDetail) => !!p.company.budgeting_enabled && !!p.budgeting_enabled && !!p.budget_level;

// (The nav sits at z 8, under the pinned bar at 9 and the header at 10.)
// Whether the left nav is minimized to a narrow rail (icons with small names under them), remembered on this device.
const NAV_KEY = 'mp-nav-mini';
/** '1' minimized, '0' expanded, null when they've never chosen (then it follows the screen width). */
function readMini(): string | null {
  try { return localStorage.getItem(NAV_KEY); } catch { return null; }
}
/** Below this width (an iPad held upright) the menu starts as icons so tables get the room. */
const NARROW = '(max-width: 1023px)';
function useNarrow() {
  const [narrow, setNarrow] = useState(() => window.matchMedia?.(NARROW).matches ?? false);
  useEffect(() => {
    const m = window.matchMedia?.(NARROW);
    const on = () => setNarrow(m.matches);
    m?.addEventListener('change', on);
    return () => m?.removeEventListener('change', on);
  }, []);
  return narrow;
}

const navClass = (mini: boolean) => ({ isActive }: { isActive: boolean }) =>
  `group relative flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-md px-3 no-underline md:whitespace-normal md:py-2 md:leading-tight ${mini ? 'md:flex-col md:justify-center md:gap-0.5 md:px-0.5 md:py-1.5 md:text-center' : 'md:gap-3'} ${isActive ? 'bg-accent-soft font-semibold text-accent-strong' : 'text-fg hover:bg-bg'}`;

/**
 * One nav entry: its icon, then its name (small, under the icon, when the left nav is minimized).
 */
function NavItem({ to, end, icon, label, mini }: { to: string; end?: boolean; icon: NavIconName; label: string; mini: boolean }) {
  return (
    <li className="shrink-0">
      <NavLink to={to} end={end} className={navClass(mini)}>
        <NavIcon name={icon} />
        {/* Minimized, the name still shows, small, under the icon: an iPad has no hover to reveal it. */}
        <span className={mini ? 'text-[11px] leading-tight' : undefined}>{label}</span>
      </NavLink>
    </li>
  );
}


/**
 * A project's pages share this frame: the project's name, and a nav to each area
 * (a left column on wider screens, a row of tabs that scrolls sideways on phones).
 * It loads what several pages need once, and hands it to them through the outlet.
 */
export function ProjectLayout() {
  const { projectId = '' } = useParams();
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [companyMembers, setCompanyMembers] = useState<CompanyMember[]>([]);
  const [team, setTeam] = useState<ProjectMember[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    try {
      const p = await api.project(projectId);
      const [cm, t, r, l] = await Promise.all([api.members(p.company_id), api.team(projectId), api.roles(p.company_id), api.locations(projectId)]);
      setProject(p);
      rememberProject(p.id);
      setCompanyMembers(cm);
      setTeam(t);
      setRoles(r);
      setLocations(l);
    } catch (e) {
      setError(errorText(e));
    }
    setLoaded(true);
  }, [projectId]);
  useEffect(() => { reload(); }, [reload]);

  const [miniChoice, setMiniChoice] = useState(readMini);
  const narrow = useNarrow();
  const mini = miniChoice === null ? narrow : miniChoice === '1';
  const toggleMini = () => {
    const next = mini ? '0' : '1';
    try { localStorage.setItem(NAV_KEY, next); } catch { /* private mode */ }
    setMiniChoice(next);
  };

  const reloadLocations = useCallback(async () => {
    try { setLocations(await api.locations(projectId)); } catch (e) { setError(errorText(e)); }
  }, [projectId]);

  const { pathname } = useLocation();

  if (!loaded) return <p className="text-muted">Loading…</p>;
  if (!project) return <p>{error ?? "That project doesn't exist or you aren't assigned to it."} <Link to="/">Back to your projects</Link></p>;

  const base = `/projects/${projectId}`;
  const ctx: ProjectContext = { project, projectId, isAdmin: Boolean(project.can_manage), team, companyMembers, roles, locations, reload, reloadLocations };
  const company = `/companies/${project.company_id}`;
  const areas = navAreas(ctx);
  // The area open now: the longest nav path the address starts with (Overview only on its own).
  const here = areas.filter((a) => a.to && (pathname === `${base}/${a.to}` || pathname.startsWith(`${base}/${a.to}/`)))[0] ?? areas[0];
  const onOverview = here === areas[0];
  const companyLinks = [
    { to: company, end: true, icon: 'company' as const, label: 'Projects and people' },
    { to: `${company}/roles`, icon: 'roles' as const, label: 'Roles' },
    { to: `${company}/task-settings`, icon: 'task-settings' as const, label: 'Task settings' },
    ...(showSpending(ctx.project) ? [{ to: `${company}/vendors`, icon: 'vendors' as const, label: 'Vendors' }] : []),
    ...(ctx.isAdmin ? [{ to: `${company}/activity`, icon: 'history' as const, label: 'Company activity' }] : []),
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="no-print flex flex-col gap-1">
        <p className="text-sm text-muted">
          <Link to="/">Your projects</Link> / <Link to={company}>{project.company.name}</Link>
        </p>
        {/* The project's name is the page heading; on its inner pages it's smaller, so the area's own content starts higher. */}
        <h1 className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${onOverview ? '' : 'text-xl sm:text-2xl'}`}>
          {project.name}
          {onOverview && <span className="rounded-full bg-line px-2 py-0.5 text-xs font-normal text-fg">{statusLabel(project.status)}</span>}
        </h1>
      </div>
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:gap-6">
        {/* Wider screens: the nav stays put and scrolls on its own when it's taller than the screen. */}
        <PhoneMenu here={here} areas={areas} base={base} companyName={project.company.name} companyLinks={companyLinks} />
        <nav aria-label="Project" className={`hidden md:block -mx-4 md:sticky md:top-16 md:z-[8] md:mx-0 md:shrink-0 project-nav-scroll ${mini ? 'md:w-[4.5rem]' : 'md:w-44'}`}>
          {/* Wider screens: minimize the left nav to its icons, or bring the names back. */}
          <button
            type="button"
            onClick={toggleMini}
            aria-expanded={!mini}
            aria-label={mini ? 'Expand menu' : 'Minimize menu'}
            className={`group relative mb-1 hidden min-h-11 w-full cursor-pointer items-center gap-3 rounded-md px-3 text-sm text-muted hover:bg-bg hover:text-fg md:flex ${mini ? 'flex-col justify-center gap-0.5 px-0 py-1.5' : ''}`}
          >
            <NavIcon name={mini ? 'expand' : 'collapse'} />
            {mini ? <span className="text-[11px] leading-tight">Expand</span> : <span>Minimize</span>}
          </button>
          <ul className="flex flex-col gap-1">
            {areas.map((a) => (
              <Fragment key={a.label}>
                {/* A group's label (a thin line when minimized). */}
                {a.group && (mini
                  ? <li aria-hidden="true" className="mx-2 my-1 border-t border-line" />
                  : <li aria-hidden="true" className="px-3 pt-3 pb-0.5 text-xs font-semibold uppercase tracking-wide text-muted">{a.group}</li>)}
                <NavItem to={a.to ? `${base}/${a.to}` : base} end={a.end} icon={a.icon} label={a.label} mini={mini} />
              </Fragment>
            ))}
          </ul>
          <div className="mt-4 border-t border-line pt-3">
            {mini
              ? <p className="sr-only">{project.company.name}</p>
              : <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-muted">{project.company.name}</p>}
            <ul className="flex flex-col gap-1">
              {companyLinks.map((c) => <NavItem key={c.label} to={c.to} end={c.end} icon={c.icon} label={c.label} mini={mini} />)}
            </ul>
          </div>
        </nav>
        <div className="flex min-w-0 flex-1 flex-col gap-6" data-work-area>
          {error && <p className="error">{error}</p>}
          <Outlet context={ctx} />
        </div>
      </div>
    </div>
  );
}

type Area = ReturnType<typeof navAreas>[number];

/**
 * Phones: the project menu is one button naming the area you're in ("Tasks ▾"). It opens
 * every area in its groups, and the company's pages, so nothing hides off the edge of a
 * row of tabs. It sits just under the project name, on every project page.
 */
function PhoneMenu({ here, areas, base, companyName, companyLinks }: {
  here: Area; areas: Area[]; base: string; companyName: string;
  companyLinks: { to: string; end?: boolean; icon: NavIconName; label: string }[];
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc); };
  }, [open]);
  const item = (to: string, end: boolean | undefined, icon: NavIconName, label: string) => (
    <li key={to + label}>
      <NavLink to={to} end={end} className={navClass(false)}><NavIcon name={icon} /><span>{label}</span></NavLink>
    </li>
  );
  return (
    <nav ref={box} aria-label="Project" className="relative md:hidden">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-lg border border-field-line bg-surface px-3 text-left text-base font-semibold text-fg">
        <NavIcon name={here.icon} />
        <span className="flex-1">{here.label}</span>
        <span className="text-sm font-normal text-muted">{open ? 'Close' : 'Menu'}</span>
        <span aria-hidden="true" className="text-muted">{open ? '\u25B4' : '\u25BE'}</span>
      </button>
      {open && (
        <div className="menu-list absolute inset-x-0 top-full z-30 mt-1 max-h-[70dvh] overflow-y-auto px-2 pb-2">
          <ul className="flex flex-col gap-0.5">
            {areas.map((a) => (
              <Fragment key={a.label}>
                {a.group && <li aria-hidden="true" className="px-3 pt-3 pb-0.5 text-xs font-semibold uppercase tracking-wide text-muted">{a.group}</li>}
                {item(a.to ? `${base}/${a.to}` : base, a.end, a.icon, a.label)}
              </Fragment>
            ))}
            <li aria-hidden="true" className="mt-2 border-t border-line px-3 pt-3 pb-0.5 text-xs font-semibold uppercase tracking-wide text-muted">{companyName}</li>
            {companyLinks.map((c) => item(c.to, c.end, c.icon, c.label))}
          </ul>
        </div>
      )}
    </nav>
  );
}
