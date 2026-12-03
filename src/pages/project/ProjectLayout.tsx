import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useOutletContext, useParams } from 'react-router-dom';
import { api, type CompanyMember, type Location, type ProjectDetail, type ProjectMember } from '../../lib/api';
import { errorText, statusLabel } from '../../lib/format';
import type { Role } from '../../lib/database.types';
import { NavIcon, type NavIconName } from '../../components/NavIcon';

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

// (The nav sits at z 8: its minimized names show over the page, under the pinned bar at 9 and the header at 10.)
// Whether the left nav is minimized to icons, remembered on this device.
const NAV_KEY = 'mp-nav-mini';
function readMini() {
  try { return localStorage.getItem(NAV_KEY) === '1'; } catch { return false; }
}

const navClass = (mini: boolean) => ({ isActive }: { isActive: boolean }) =>
  `group relative flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-md px-3 no-underline md:whitespace-normal md:py-2 md:leading-tight ${mini ? 'md:justify-center md:px-0' : 'md:gap-3'} ${isActive ? 'bg-accent-soft font-semibold text-accent-strong' : 'text-fg hover:bg-bg'}`;

/**
 * One nav entry: its icon, then its name. When the left nav is minimized the name is
 * kept for screen readers and shown beside the icon on hover or keyboard focus.
 */
function NavItem({ to, end, icon, label, mini }: { to: string; end?: boolean; icon: NavIconName; label: string; mini: boolean }) {
  return (
    <li className="shrink-0">
      <NavLink to={to} end={end} className={navClass(mini)}>
        <NavIcon name={icon} />
        <span className={mini ? 'md:sr-only' : undefined}>{label}</span>
        {mini && <NavTip label={label} />}
      </NavLink>
    </li>
  );
}

/** The name beside a minimized nav icon, on hover or focus (md and up only). */
function NavTip({ label }: { label: string }) {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute left-full top-1/2 z-30 ml-2 hidden -translate-y-1/2 whitespace-nowrap rounded-md border border-line bg-surface px-2 py-1 text-sm font-normal text-fg shadow-md md:group-hover:block md:group-focus-visible:block">
      {label}
    </span>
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

  const [mini, setMini] = useState(readMini);
  const toggleMini = () => setMini((m) => {
    try { localStorage.setItem(NAV_KEY, m ? '0' : '1'); } catch { /* private mode */ }
    return !m;
  });

  const reloadLocations = useCallback(async () => {
    try { setLocations(await api.locations(projectId)); } catch (e) { setError(errorText(e)); }
  }, [projectId]);

  // Phones: keep the open tab in view, and fade the edges that have more tabs past them.
  const tabs = useRef<HTMLUListElement>(null);
  const { pathname } = useLocation();
  const fade = useCallback(() => {
    const el = tabs.current;
    if (!el) return;
    el.dataset.left = String(el.scrollLeft > 4);
    el.dataset.right = String(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);
  useEffect(() => {
    const el = tabs.current;
    const open = el?.querySelector<HTMLElement>('a[aria-current="page"]');
    if (el && open && el.scrollWidth > el.clientWidth) el.scrollLeft = open.offsetLeft - (el.clientWidth - open.offsetWidth) / 2;
    fade();
  }, [pathname, loaded, fade]);

  if (!loaded) return <p className="text-muted">Loading…</p>;
  if (!project) return <p>{error ?? "That project doesn't exist or you aren't assigned to it."} <Link to="/">Back to companies</Link></p>;

  const base = `/projects/${projectId}`;
  const ctx: ProjectContext = { project, projectId, isAdmin: Boolean(project.can_manage), team, companyMembers, roles, locations, reload, reloadLocations };
  const company = `/companies/${project.company_id}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="no-print flex flex-col gap-1">
        <p className="text-sm text-muted">
          <Link to="/">Companies</Link> / <Link to={company}>{project.company.name}</Link>
        </p>
        <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {project.name}
          <span className="rounded-full bg-line px-2 py-0.5 text-xs font-normal text-fg">{statusLabel(project.status)}</span>
        </h1>
      </div>
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:gap-6">
        {/* Wider screens: the nav stays put and scrolls on its own when it's taller than the screen. */}
        <nav aria-label="Project" className={`-mx-4 md:sticky md:top-16 md:z-[8] md:mx-0 md:shrink-0 ${mini ? 'md:w-11' : 'project-nav-scroll md:w-44'}`}>
          {/* Wider screens: minimize the left nav to its icons, or bring the names back. */}
          <button
            type="button"
            onClick={toggleMini}
            aria-expanded={!mini}
            aria-label={mini ? 'Expand menu' : 'Minimize menu'}
            className={`group relative mb-1 hidden min-h-11 w-full cursor-pointer items-center gap-3 rounded-md px-3 text-sm text-muted hover:bg-bg hover:text-fg md:flex ${mini ? 'justify-center px-0' : ''}`}
          >
            <NavIcon name={mini ? 'expand' : 'collapse'} />
            {!mini && <span>Minimize</span>}
            {mini && <NavTip label="Expand menu" />}
          </button>
          {/* Phones: one row of tabs that scrolls sideways inside itself, never the page. */}
          {/* Each tab stays on one line; the open one scrolls into view, and the edges fade while there's more to scroll to. */}
          <ul ref={tabs} onScroll={fade} className="project-tabs relative flex gap-1 overflow-x-auto border-b border-line px-4 pb-2 md:flex-col md:overflow-visible md:border-b-0 md:px-0 md:pb-0">
            {navAreas(ctx).map((a) => (
              <Fragment key={a.label}>
                {/* A group's label on wider screens (a thin line when minimized); the phone tabs run straight on. */}
                {a.group && (mini
                  ? <li aria-hidden="true" className="mx-2 my-1 hidden border-t border-line md:block" />
                  : <li aria-hidden="true" className="hidden px-3 pt-3 pb-0.5 text-xs font-semibold uppercase tracking-wide text-muted md:block">{a.group}</li>)}
                <NavItem to={a.to ? `${base}/${a.to}` : base} end={a.end} icon={a.icon} label={a.label} mini={mini} />
              </Fragment>
            ))}
          </ul>
          <div className="hidden md:mt-4 md:block md:border-t md:border-line md:pt-3">
            {mini
              ? <p className="sr-only">{project.company.name}</p>
              : <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-muted">{project.company.name}</p>}
            <ul className="flex flex-col gap-1">
              <NavItem to={company} end icon="company" label="Projects and people" mini={mini} />
              <NavItem to={`${company}/roles`} icon="roles" label="Roles" mini={mini} />
              <NavItem to={`${company}/task-settings`} icon="task-settings" label="Task settings" mini={mini} />
              {showSpending(ctx.project) && <NavItem to={`${company}/vendors`} icon="vendors" label="Vendors" mini={mini} />}
              {ctx.isAdmin && <NavItem to={`${company}/activity`} icon="history" label="Company activity" mini={mini} />}
            </ul>
          </div>
        </nav>
        <div className="flex min-w-0 flex-1 flex-col gap-6">
          {error && <p className="error">{error}</p>}
          <Outlet context={ctx} />
        </div>
      </div>
    </div>
  );
}
