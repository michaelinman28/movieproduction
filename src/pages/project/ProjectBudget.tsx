import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../components/Icon';
import { usePageHead } from '../../lib/pageHead';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { itemPath } from '../../lib/links';
import { Menu, MenuDivider, MenuItem } from '../../components/Menu';
import { Section } from '../../components/Section';
import { ItemHistory } from '../../components/ItemHistory';
import { BudgetTree } from '../../components/budget/BudgetTree';
import { BudgetTopSheet } from '../../components/budget/BudgetTopSheet';
import { CostReport } from '../../components/budget/CostReport';
import { BudgetAccess, BudgetAlerts, BudgetCategories, BudgetGlobals, BudgetMarkups, BudgetSections } from '../../components/budget/BudgetSetup';
import type { BudgetCtx } from '../../components/budget/context';
import { api, type BudgetStatus, type BudgetTemplateInfo, type BudgetTemplateKey, type BudgetVersion, type BudgetVersionDetail, type ProjectBudget as Budget, type Vendor } from '../../lib/api';
import { BUDGET_STATUSES, budgetTotals, money } from '../../lib/budgetMath';
import { errorText, longDate } from '../../lib/format';
import { confirmDiscard, useUnsaved } from '../../lib/unsaved';
import { useProject } from './ProjectLayout';

const versionKey = (projectId: string) => `mp-budget-version-${projectId}`;
const readVersion = (projectId: string) => { try { return localStorage.getItem(versionKey(projectId)); } catch { return null; } };
const statusLabel = (s: BudgetStatus) => BUDGET_STATUSES.find((x) => x.value === s)?.label ?? s;

/**
 * The project's budget (only for company admins and people given access): pick a
 * version, then the top sheet, the budget itself as a tree, its globals and markups,
 * the top sheet's sections, and who can see it.
 */
export function ProjectBudget({ mode = 'budget' }: { mode?: 'budget' | 'setup' | 'cost' | 'top' } = {}) {
  const { project, projectId, isAdmin, team, companyMembers, roles } = useProject();
  const navigate = useNavigate();
  const [data, setData] = useState<Budget | null>(null);
  const [detail, setDetail] = useState<BudgetVersionDetail | null>(null);
  // A link to a budget line (a note that mentions it, an alert) names its version.
  const [params, setParams] = useSearchParams();
  const [versionId, setVersionId] = useState<string | null>(() => params.get('version') ?? readVersion(projectId));
  useEffect(() => {
    if (!params.has('version')) return;
    const next = new URLSearchParams(params);
    next.delete('version');
    setParams(next, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [openRequest] = useState<{ id: string; n: number } | null>(null);
  const [vendors, setVendors] = useState<Vendor[]>([]);

  const on = !!project.company.budgeting_enabled && !!project.budgeting_enabled;
  const level = project.budget_level ?? null;
  const allowed = on && (level === 'manager' || level === 'viewer');

  const load = useCallback(async () => {
    if (!allowed) return;
    try {
      const [b, v] = await Promise.all([api.budget(projectId), api.vendors(project.company_id).catch(() => [] as Vendor[])]);
      setVendors(v);
      setData(b);
      const pick = b.versions.find((v) => v.id === versionId) ?? b.versions.find((v) => v.is_baseline) ?? b.versions[0];
      if (pick) {
        if (pick.id !== versionId) setVersionId(pick.id);
        setDetail(await api.budgetVersion(pick.id));
      } else setDetail(null);
    } catch (e) { setError(errorText(e)); }
  }, [projectId, versionId, allowed, project.company_id]);
  useEffect(() => { void load(); }, [load]);

  const chooseVersion = (id: string) => {
    if (id === versionId || !confirmDiscard()) return;
    try { localStorage.setItem(versionKey(projectId), id); } catch { /* storage unavailable */ }
    setVersionId(id);
  };

  const run = useCallback(async (fn: () => Promise<unknown>, ok?: string) => {
    setError(null);
    setNotice(null);
    try { await fn(); } catch (e) { setError(errorText(e)); await load(); return false; }
    if (ok) setNotice(ok);
    await load();
    return true;
  }, [load]);

  const totals = useMemo(() => (data && detail ? budgetTotals({
    sections: data.sections, accounts: data.accounts, lines: detail.lines, globals: detail.globals, markups: detail.markups, shootDays: data.shoot_days,
  }) : null), [data, detail]);

  if (!on) {
    return (
      <Section id="budget.off" title="Budget">
        <p className="hint">
          Budgeting is off for this project. {project.company.budgeting_enabled
            ? <>Turn on <strong>Use budgeting</strong> in the project's details on the <Link to={`/projects/${projectId}`}>Overview</Link>.</>
            : <>A company admin can turn on <strong>Use budgeting</strong> in the company's details, then in this project's.</>}
        </p>
      </Section>
    );
  }
  if (!allowed) {
    return (
      <Section id="budget.none" title="Budget">
        <p className="hint">Only company admins and the people they choose can see this project's budget.</p>
      </Section>
    );
  }
  if (!data) return <p className="hint">{error ?? 'Loading the budget…'}</p>;

  const canEdit = level === 'manager';
  if (!data.versions.length) {
    return canEdit
      ? <StartBudget projectId={projectId} companyId={project.company_id} typeId={project.project_type_id ?? null} onStarted={(v) => { chooseVersion(v.id); void load(); }} />
      : <Section id="budget.none" title="Budget"><p className="hint">No budget has been started for this project yet.</p></Section>;
  }
  if (!detail || !totals) return <p className="hint">{error ?? 'Loading the budget…'}</p>;

  const version = detail.version;
  const ctx: BudgetCtx = {
    projectId, companyId: project.company_id, isAdmin, data, detail, totals, canEdit,
    linesEditable: canEdit && !version.locked, run, reload: load, roles, team, vendors,
    fmt: (n) => money(n, version.currency),
  };
  const admins = new Set(companyMembers.filter((m) => m.is_admin).map((m) => m.user_id));

  const base = `/projects/${projectId}`;
  const links = (
    <nav className="flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Budget pages">
      {mode !== 'budget' && <Link to={`${base}/budget`}>Budget ›</Link>}
      {mode !== 'top' && <Link to={`${base}/budget/top-sheet`}>Top sheet ›</Link>}
      {mode !== 'setup' && !(mode === 'budget' && canEdit) && <Link to={`${base}/budget/setup`}>Budget setup ›</Link>}
      {mode !== 'cost' && <Link to={`${base}/cost-report`}>Cost report ›</Link>}
      <Link to={`${base}/spending`}>Spending ›</Link>
    </nav>
  );

  return (
    <div className="flex flex-col gap-4">
      <VersionBar ctx={ctx} versions={data.versions} onChoose={chooseVersion}
        extra={mode === 'setup' ? <Link to={`${base}/budget`} className="btn gap-2 !w-auto no-underline" title="Back to the budget"><Icon name="check" size={18} />Done</Link> : mode === 'budget' && canEdit && <Link to={`${base}/budget/setup`} className="btn btn-secondary gap-2 !w-auto no-underline" title="Categories, top sheet sections, globals, markups, alerts and who can see the budget"><Icon name="tune" size={18} />Setup</Link>} />
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
      {mode === 'budget' && <>
        {links}
        <BudgetKpis ctx={ctx} />
        <BudgetTree {...ctx} openRequest={openRequest} />
      </>}
      {mode === 'top' && <BudgetTopSheet ctx={ctx} onOpen={(id) => navigate(itemPath.budget(projectId, id))} />}
      {mode === 'cost' && <CostReport ctx={ctx} onOpen={(id) => navigate(itemPath.budget(projectId, id))} />}
      {mode === 'setup' && <div className="setup-cards">
        <BudgetCategories {...ctx} onAdded={(id) => navigate(itemPath.budget(projectId, id))} />
        <BudgetSections {...ctx} />
        <BudgetGlobals {...ctx} />
        <BudgetMarkups {...ctx} />
        <BudgetAlerts {...ctx} />
        {isAdmin && <BudgetAccess projectId={projectId} team={team} admins={admins} />}
      </div>}
      {mode !== 'budget' && links}
    </div>
  );
}

/** The budget at a glance (Material: four tiles above the budget). */
function BudgetKpis({ ctx }: { ctx: BudgetCtx }) {
  const { totals, data, fmt } = ctx;
  const leaves = data.accounts.filter((a) => !data.accounts.some((c) => c.parent_id === a.id));
  const committed = leaves.reduce((n, a) => n + (Number(a.committed) || 0), 0);
  const budget = totals.grandTotal, actual = totals.actualTotal;
  const left = budget - actual - committed;
  const pct = (n: number) => (budget ? `${Math.round((n / budget) * 100)}% of budget` : '');
  const tiles: [string, number, string, string?][] = [
    ['Budget', budget, `${ctx.detail.version.locked ? 'Locked ' : ''}${ctx.detail.version.name}`],
    ['Spent', actual, pct(actual)],
    ['Committed', committed, 'Still open on approved purchase orders'],
    ['Remaining', left, left < 0 ? 'Over budget' : 'Free to spend', left < 0 ? 'bad' : undefined],
  ];
  return (
    <div className="kpis">
      {tiles.map(([label, value, note, tone]) => (
        <div key={label} className={`kpi ${tone ?? ''}`}><span className="lbl">{label}</span><span className="val">{fmt(value)}</span><span className="note">{note}</span></div>
      ))}
    </div>
  );
}

/** Start a budget from a template: its sections, categories, accounts, globals and markups. */
function StartBudget({ projectId, companyId, typeId, onStarted }: { projectId: string; companyId: string; typeId: string | null; onStarted: (v: BudgetVersion) => void }) {
  const [templates, setTemplates] = useState<BudgetTemplateInfo[]>([]);
  const [template, setTemplate] = useState<BudgetTemplateKey>('indie');
  // Start from the template that fits the project's type (Feature, Commercial; otherwise Indie).
  useEffect(() => {
    if (!typeId) return;
    api.projectTypes(companyId).then((types) => {
      const name = types.find((t) => t.id === typeId)?.name ?? '';
      setTemplate(/commercial|spot|\bad\b/i.test(name) ? 'commercial' : /feature/i.test(name) ? 'feature' : 'indie');
    }, () => undefined);
  }, [companyId, typeId]);
  const [name, setName] = useState('First draft');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.budgetTemplates().then(setTemplates, (e) => setError(errorText(e))); }, []);
  async function start(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try { onStarted(await api.startBudget(projectId, template, name.trim() || undefined)); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  const chosen = templates.find((t) => t.key === template);
  return (
    <Section id="budget.start" title="Start the budget">
      <form className="card grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-x-4" onSubmit={start}>
        <p className="hint md:col-span-2">Pick a template to start from. It sets up the top sheet's sections, the categories and accounts, and globals such as Shoot weeks; you can change all of it afterwards.</p>
        <label className="label">Template
          <select className="field" value={template} onChange={(e) => setTemplate(e.target.value as BudgetTemplateKey)}>
            {templates.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
          </select>
          {chosen && <span className="hint font-normal">{chosen.description}</span>}
        </label>
        <label className="label">First version's name
          <input className="field" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </label>
        {error && <p className="error md:col-span-2">{error}</p>}
        <button type="submit" className="btn md:col-span-2 md:justify-self-start" disabled={busy || !templates.length} data-pin>{busy ? 'Starting…' : 'Start budget'}</button>
      </form>
    </Section>
  );
}

/** The version being looked at, its status, baseline and lock, and its details form. */
function VersionBar({ ctx, versions, onChoose, extra }: { ctx: BudgetCtx; versions: BudgetVersion[]; onChoose: (id: string) => void; extra?: ReactNode }) {
  const { detail, canEdit, run, totals, fmt, projectId, isAdmin, companyId } = ctx;
  const v = detail.version;
  const initial = useMemo(() => ({ name: v.name, status: v.status as string, estimate_date: v.estimate_date ?? '', currency: v.currency, notes: v.notes ?? '' }), [v]);
  const [draft, setDraft] = useState(initial);
  // The details form opens with Edit version, so its Save isn't pinned the whole time.
  const [editing, setEditing] = useState(false);
  const changed = (Object.keys(initial) as (keyof typeof initial)[]).some((k) => draft[k].trim() !== initial[k].trim());
  useUnsaved(changed);
  useEffect(() => { setDraft(initial); }, [initial]);
  useEffect(() => { setEditing(false); }, [v.id]);
  const set = (k: keyof typeof initial) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft.name.trim()) return;
    await run(() => api.updateBudgetVersion(v.id, {
      name: draft.name.trim(), status: draft.status as BudgetStatus, estimate_date: draft.estimate_date || null,
      currency: draft.currency.trim().toUpperCase() || 'USD', notes: draft.notes.trim() || null,
    }), `Saved ${draft.name.trim()}.`) && setEditing(false);
  }
  async function copy() {
    if (!confirmDiscard()) return;
    const name = window.prompt('Name for the new version', `${v.name} copy`);
    if (!name?.trim()) return;
    let id = '';
    if (await run(async () => { id = (await api.createBudgetVersion(projectId, { name: name.trim(), copy_from: v.id })).id; }, `Copied ${v.name} to ${name.trim()}.`)) onChoose(id);
  }
  async function remove() {
    if (versions.length < 2) { window.alert('This is the only version. Add another version before deleting this one.'); return; }
    if (!window.confirm(`Delete the ${v.name} version and all its lines? The categories and accounts stay for the other versions.`)) return;
    const next = versions.find((x) => x.id !== v.id)!;
    if (await run(() => api.deleteBudgetVersion(v.id), `Deleted ${v.name}.`)) onChoose(next.id);
  }

  const head = usePageHead();
  const [showDetails, setShowDetails] = useState(false);
  const chipText = `${v.name}${v.locked ? ' · Locked' : v.is_baseline ? ' · Baseline' : ''}`;
  // The version picker sits in the page heading, as a chip (Material design).
  const controls = (
    <>
      <Menu label="Budget version" align="right" buttonClass="chip chip-on gap-1.5" title={`Showing ${v.name}: ${statusLabel(v.status)}${v.is_baseline ? ', baseline' : ''}${v.locked ? ', locked' : ''} · ${fmt(totals.grandTotal)}`}
        button={<>{v.locked && <Icon name="lock" size={16} />}<span className="max-w-48 truncate">{chipText}</span> <span aria-hidden="true">▾</span></>}>
        {versions.map((x) => (
          <MenuItem key={x.id} onSelect={() => onChoose(x.id)} hint={`${statusLabel(x.status)}${x.is_baseline ? ' · baseline' : ''}${x.locked ? ' · locked' : ''}`}>
            {x.id === v.id ? '✓ ' : ''}{x.name}
          </MenuItem>
        ))}
        <MenuDivider />
        <MenuItem onSelect={() => (canEdit ? setEditing(true) : setShowDetails((o) => !o))}>{canEdit ? 'Edit version details' : 'Version details'}</MenuItem>
      </Menu>
      {canEdit && (
        <Menu label="Version actions" align="right" buttonClass="btn btn-tonal gap-2 !w-auto"
          button={<>Version actions <span aria-hidden="true">▾</span></>}>
          <MenuItem onSelect={copy} hint="Start a new version from this one">Copy to a new version</MenuItem>
          {!v.is_baseline && <MenuItem onSelect={() => run(() => api.updateBudgetVersion(v.id, { is_baseline: true }), `${v.name} is now the baseline.`)} hint="The version the Overview and cost report compare against">Make baseline</MenuItem>}
          <MenuItem onSelect={() => run(() => api.updateBudgetVersion(v.id, { locked: !v.locked }), v.locked ? `Unlocked ${v.name}.` : `Locked ${v.name}; its lines can't change until it's unlocked.`)}
            hint={v.locked ? 'Let its lines change again' : "Stop its lines changing"}>
            {v.locked ? 'Unlock' : 'Lock'}
          </MenuItem>
          <MenuDivider />
          <MenuItem danger onSelect={remove}>Delete version</MenuItem>
        </Menu>
      )}
      {extra}
    </>
  );
  const open = editing || showDetails;
  return (
    <>
      {head?.actionsSlot ? createPortal(controls, head.actionsSlot) : <div className="flex flex-wrap justify-end gap-2">{controls}</div>}
      {open && <Section id="budget.version" title="Version details" summary={`${v.name} · ${statusLabel(v.status)}${v.is_baseline ? ' · Baseline' : ''}${v.locked ? ' · Locked' : ''} · ${fmt(totals.grandTotal)}`} bodyClassName="flex flex-col gap-3">
      <form className="card grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-4 md:gap-x-4" data-pin-scope data-form-for={v.id} data-form-label={`Version ${v.name}`} onSubmit={save}>
        <label className="label">Version name
          <input className="field" value={draft.name} maxLength={80} required disabled={!canEdit} onChange={set('name')} />
        </label>
        <label className="label">Status
          <select className="field" value={draft.status} disabled={!canEdit} onChange={set('status')}>
            {BUDGET_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </label>
        <label className="label">Estimate date
          <input className="field" type="date" value={draft.estimate_date} disabled={!canEdit} onChange={set('estimate_date')} />
        </label>
        <label className="label">Currency
          <input className="field" value={draft.currency} maxLength={3} disabled={!canEdit} placeholder="USD" onChange={set('currency')} />
        </label>
        <label className="label md:col-span-2 lg:col-span-4">Notes
          <textarea className="field" rows={2} value={draft.notes} maxLength={2000} disabled={!canEdit} onChange={set('notes')} />
        </label>
        {canEdit && (
          <div className="flex gap-2 md:col-span-2 lg:col-span-4">
            <button type="submit" className="btn flex-1 md:flex-none" disabled={!changed} data-pin="2">Save</button>
            <button type="button" className="btn btn-secondary" disabled={!changed} onClick={() => setDraft(initial)}>Undo changes</button>
            <button type="button" className="btn btn-secondary" data-form-close onClick={() => { if (!changed || confirmDiscard()) { setDraft(initial); setEditing(false); } }}>Close</button>
          </div>
        )}
        {changed && <p className="hint md:col-span-2 lg:col-span-4">Unsaved changes.</p>}
        {!canEdit && <div className="flex gap-2 md:col-span-2 lg:col-span-4"><button type="button" className="btn btn-secondary" data-form-close onClick={() => setShowDetails(false)}>Close</button></div>}
      </form>
      <p className="hint">Added {longDate(v.created_at.slice(0, 10))}; last changed {longDate(v.updated_at.slice(0, 10))}.</p>
      {isAdmin && <ItemHistory companyId={companyId} kind="budgets" id={v.id} refresh={v.updated_at} />}
    </Section>}
    </>
  );
}
