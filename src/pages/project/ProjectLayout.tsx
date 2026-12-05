import { useCallback, useEffect, useState } from 'react';
import { PageHead } from '../../lib/pageHead';
import { Link, Outlet, useLocation, useOutletContext, useParams } from 'react-router-dom';
import { api, DATA_CHANGED, type CompanyMember, type Location, type Project, type ProjectDetail, type ProjectMember, type ProjectType } from '../../lib/api';
import { errorText, statusLabel } from '../../lib/format';
import type { Role } from '../../lib/database.types';
import type { IconName } from '../../lib/iconPaths';
import { subPageTitle, findHere, setShellNav, type NavHub, type NavPage } from '../../lib/shellNav';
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

// The project's five areas (Material: bottom bar on phones, rail on iPads, drawer on laptops),
// each with its pages as tabs. `admin`, `budget`, `spending`, `script`: who sees the page.
type PageDef = { to: string; label: string; icon: IconName; end?: boolean; also?: string[]; admin?: boolean; budget?: boolean; spending?: boolean; script?: boolean };
const HUBS: { id: string; label: string; icon: IconName; pages: PageDef[] }[] = [
  { id: 'overview', label: 'Overview', icon: 'space_dashboard', pages: [{ to: '', label: 'Overview', icon: 'space_dashboard', end: true }] },
  { id: 'plan', label: 'Plan', icon: 'task_alt', pages: [
    { to: 'tasks', label: 'Tasks', icon: 'checklist' },
    { to: 'team', label: 'Team', icon: 'groups' },
    { to: 'journal', label: 'Journal', icon: 'menu_book' },
    { to: 'notes', label: 'Notes', icon: 'sticky_note_2' },
    { to: 'activity', label: 'Activity', icon: 'history', admin: true },
  ] },
  { id: 'story', label: 'Story', icon: 'auto_stories', pages: [
    // Only while script import is on, for company admins and crew.
    { to: 'script', label: 'Script', icon: 'description', script: true, also: ['breakdown'] },
    { to: 'scenes', label: 'Scenes', icon: 'movie', also: ['breakdown'] },
    { to: 'characters', label: 'Characters', icon: 'theater_comedy' },
    { to: 'elements', label: 'Elements', icon: 'category' },
  ] },
  { id: 'shoot', label: 'Shoot', icon: 'videocam', pages: [
    { to: 'stripboard', label: 'Stripboard', icon: 'view_timeline' },
    { to: 'shoot-days', label: 'Shoot days', icon: 'calendar_month', also: ['shoot-day/'] },
    { to: 'call-sheet', label: 'Call sheet', icon: 'assignment', also: ['shoot-days/'] },
    { to: 'locations', label: 'Locations', icon: 'location_on' },
  ] },
  { id: 'money', label: 'Money', icon: 'payments', pages: [
    // Only for company admins and people given access, while budgeting is on.
    { to: 'budget', label: 'Budget', icon: 'account_balance_wallet', budget: true },
    // Also for submitters, who add their own expenses there.
    { to: 'spending', label: 'Spending', icon: 'receipt_long', spending: true },
    // Funding and the cash position: budget managers and viewers (viewers see totals only).
    { to: 'money-in', label: 'Money in', icon: 'savings', budget: true },
    { to: 'cost-report', label: 'Cost report', icon: 'bar_chart', budget: true },
  ] },
];

/** The areas and pages this person sees, with full paths; an area with no pages is left out. */
function navHubs(ctx: { isAdmin: boolean; project: ProjectDetail }, base: string): NavHub[] {
  const sees = (a: PageDef) => (!a.admin || ctx.isAdmin) && (!a.budget || showBudget(ctx.project)) && (!a.spending || showSpending(ctx.project)) && (!a.script || showScript(ctx.project));
  return HUBS.map((h) => ({ ...h, pages: h.pages.filter(sees).map((p) => ({ to: p.to ? `${base}/${p.to}` : base, label: p.label, icon: p.icon, end: p.end, also: p.also?.map((a) => `${base}/${a}`) })) }))
    .filter((h) => h.pages.length);
}

/** The Budget area shows while budgeting is on and the person may see the budget. */
export const showBudget = (p: ProjectDetail) =>
  !!p.company.budgeting_enabled && !!p.budgeting_enabled && (p.budget_level === 'manager' || p.budget_level === 'viewer');

/** The Script area shows while script import is on, to company admins and crew (cast don't see the script). */
export const showScript = (p: ProjectDetail) =>
  !!p.company.script_enabled && !!p.script_enabled && (p.can_manage || p.view === 'crew' || p.view === 'both');

/** The Spending area shows while budgeting is on and the person has any budget access (submitters too). */
export const showSpending = (p: ProjectDetail) => !!p.company.budgeting_enabled && !!p.budgeting_enabled && !!p.budget_level;

/**
 * A project's pages share this frame: the project's name, and a nav to each area
 * (a left column on wider screens, a row of tabs that scrolls sideways on phones).
 * It loads what several pages need once, and hands it to them through the outlet.
 */
export function ProjectLayout() {
  const { projectId = '' } = useParams();
  const [headSlot, setHeadSlot] = useState<HTMLParagraphElement | null>(null);
  // A page named after its item (a shoot day) sets its own heading.
  const [titleOverride, setTitleOverride] = useState<string | null>(null);
  const [actionsSlot, setActionsSlot] = useState<HTMLDivElement | null>(null);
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

  const reloadLocations = useCallback(async () => {
    try { setLocations(await api.locations(projectId)); } catch (e) { setError(errorText(e)); }
  }, [projectId]);

  const { pathname } = useLocation();
  const [projects, setProjects] = useState<Project[]>([]);
  const [types, setTypes] = useState<ProjectType[]>([]);
  useEffect(() => {
    if (!project) return;
    api.projects(project.company_id).then(setProjects).catch(() => {});
    api.projectTypes(project.company_id).then(setTypes).catch(() => {});
  }, [project?.company_id]); // eslint-disable-line react-hooks/exhaustive-deps
  const typeName = (id?: string | null) => types.find((t) => t.id === id)?.name;
  // The counts beside each page in the menu, refreshed after any change.
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    let live = true;
    const get = () => api.projectCounts(projectId).then((c) => { if (live) setCounts(c); }).catch(() => {});
    get();
    let timer = 0;
    const later = () => { window.clearTimeout(timer); timer = window.setTimeout(get, 1500); };
    window.addEventListener(DATA_CHANGED, later);
    return () => { live = false; window.clearTimeout(timer); window.removeEventListener(DATA_CHANGED, later); };
  }, [projectId]);

  const base = `/projects/${projectId}`;
  const ctx: ProjectContext | null = project && { project, projectId, isAdmin: Boolean(project.can_manage), team, companyMembers, roles, locations, reload, reloadLocations };
  const hubs = ctx ? navHubs(ctx, base).map((h) => ({ ...h, pages: h.pages.map((pg) => {
    const k = pg.to.slice(base.length + 1).replace(/-/g, '_') as keyof typeof counts;
    return counts && counts[k] != null ? { ...pg, count: counts[k] } : pg;
  }) })) : [];
  // The app shell (drawer, rail, bottom bar, tabs) shows this project's areas while it's open.
  useEffect(() => {
    if (!ctx) return;
    const company = `/companies/${ctx.project.company_id}`;
    setShellNav({
      title: ctx.project.name,
      subtitle: [typeName(ctx.project.project_type_id), statusLabel(ctx.project.status)].filter(Boolean).join(' · '),
      companyName: ctx.project.company.name,
      hubs,
      company: companyLinks(ctx, company),
      projects: projects.filter((p) => p.id !== projectId).map((p) => ({ to: `/projects/${p.id}`, name: p.name, sub: [typeName(p.project_type_id), statusLabel(p.status)].filter(Boolean).join(' · ') })),
    });
  }, [project, projects, types, ctx?.isAdmin, counts]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setShellNav(null), []);

  if (!loaded) return <p className="text-muted">Loading…</p>;
  if (!project || !ctx) return <p>{error ?? "That project doesn't exist or you aren't assigned to it."} <Link to="/">Back to your projects</Link></p>;

  const here = findHere(hubs, pathname);
  const onOverview = !here || here.page.to === base;

  const pageTitle = onOverview ? project.name : titleOverride ?? subPageTitle(pathname) ?? here.page.label;

  return (
    <div className="flex min-w-0 flex-col gap-5" data-work-area>
      {/* The page's heading: the project on its Overview, else the page's name (the top bar names the project). */}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {pageTitle}
          {onOverview && <span className="rounded-lg bg-secondary-c px-2.5 py-1 text-sm font-medium tracking-normal text-on-secondary-c" style={{ fontStretch: '100%' }}>{statusLabel(project.status)}</span>}
        </h1>
        <p ref={setHeadSlot} className="page-sub empty:hidden" />
      </div>
        <div ref={setActionsSlot} className="flex flex-wrap items-center gap-2 empty:hidden" />
      </div>
      {error && <p className="error">{error}</p>}
      <PageHead.Provider value={{ title: onOverview ? '' : pageTitle, slot: headSlot, actionsSlot, setTitle: setTitleOverride }}>
        <Outlet context={ctx} />
      </PageHead.Provider>
    </div>
  );
}

/** The company's pages, at the foot of the drawer. */
function companyLinks(ctx: ProjectContext, company: string): NavPage[] {
  return [
    { to: company, end: true, icon: 'business', label: 'Projects and people' },
    { to: `${company}/roles`, icon: 'badge', label: 'Roles' },
    { to: `${company}/task-settings`, icon: 'tune', label: 'Task settings' },
    ...(showSpending(ctx.project) ? [{ to: `${company}/vendors`, icon: 'storefront' as const, label: 'Vendors' }] : []),
    ...(ctx.isAdmin ? [{ to: `${company}/activity`, icon: 'manage_history' as const, label: 'Company activity' }] : []),
  ];
}
