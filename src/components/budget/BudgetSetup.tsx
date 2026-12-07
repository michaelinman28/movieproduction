import { FormTitle } from '../FormTitle';
import { usePageAdds } from '../../lib/pageAdds';
import { goToAddForm } from '../shell/PageFab';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { LatticeGrid, gridDropdown, gridEsc, gridHeight } from '../LatticeGrid';
import { ItemHistory } from '../ItemHistory';
import { RenameForm } from '../RenameForm';
import { Section } from '../Section';
import { TableHint } from '../TableHint';
import { api, type BudgetGlobal, type BudgetLevel, type BudgetMarkup, type BudgetSection, type ProjectMember } from '../../lib/api';
import { BUDGET_LEVELS, globalValue, parseCell, parseMoney, plainNumber } from '../../lib/budgetMath';
import { displayName, errorText } from '../../lib/format';
import { confirmDiscard, useUnsaved, useFollowSaved } from '../../lib/unsaved';
import { scrollToForm } from '../../lib/reveal';
import type { BudgetCtx } from './context';
import { DEFAULT_BUDGET_ALERTS } from '../../lib/costReport';

const byOrder = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order;
const SHOOT_DAYS = 'Shoot days on the schedule';
const TYPED = 'Typed';

/** Selecting a row: asks before leaving unsaved changes, then opens its form. */
function useSelect() {
  const [id, setId] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const open = (x: string) => { setId(x); setReveal({ id: x, n: Date.now() }); scrollToForm(x); };
  const pick = (x: string | null) => { if (x !== id && confirmDiscard()) setId(x); };
  return { id, setId, reveal, open, pick };
}

// ---- Categories --------------------------------------------------------------------------

/**
 * Add a category to the budget (every version shares it). The new category shows
 * highlighted in the budget table, where its accounts are added from its + menu.
 */
export function BudgetCategories({ onAdded, ...ctx }: BudgetCtx & { onAdded: (id: string) => void }) {
  const { projectId, data, canEdit, run } = ctx;
  const sections = useMemo(() => [...data.sections].sort(byOrder), [data.sections]);
  const [section, setSection] = useState(sections[0]?.id ?? '');
  const [number, setNumber] = useState('');
  const [name, setName] = useState('');
  useEffect(() => { if (!section && sections[0]) setSection(sections[0].id); }, [sections, section]);
  const categories = data.accounts.filter((a) => !a.parent_id).length;
  usePageAdds(canEdit ? [{ key: 'budget-category', label: 'New category', menuLabel: 'Category', sub: 'Such as Camera, under a top sheet section', icon: 'category', go: () => goToAddForm('budget.categories', 'new-budget-category') }] : []);
  if (!canEdit) return null;

  async function add(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n || !confirmDiscard()) return;
    const order = Math.max(0, ...data.accounts.filter((a) => !a.parent_id).map((a) => a.sort_order)) + 1;
    let id = '';
    if (await run(async () => {
      id = (await api.createBudgetAccount(projectId, { name: n, number: number.trim() || null, section_id: section || null, sort_order: order })).id;
    }, `Added the ${n} category. It's highlighted in the budget table; add its accounts from its + menu.`)) {
      setNumber('');
      setName('');
      onAdded(id);
    }
  }

  return (
    <Section id="budget.categories" title="Categories and accounts" summary={`An account can be deleted only when no version uses it and nothing was spent on it · ${categories} categor${categories === 1 ? 'y' : 'ies'}`} bodyClassName="flex flex-col gap-2" startClosed>
      <TableHint more="Every version of the budget shares its categories and accounts. Rename, renumber or move a category in Budget detail; add its accounts from the + by its name there.">
        A new category, such as Camera, under one of the top sheet's sections.
      </TableHint>
      <form id="new-budget-category" className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,7rem)_minmax(0,2fr)_auto] md:items-end" onSubmit={add}>
        <label className="label">Section
          <select className="field" value={section} onChange={(e) => setSection(e.target.value)}>
            {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            <option value="">No section</option>
          </select>
        </label>
        <label className="label">Number
          <input className="field" value={number} maxLength={20} placeholder="e.g. 37-00" onChange={(e) => setNumber(e.target.value)} />
        </label>
        <label className="label">New category
          <input className="field" value={name} maxLength={120} required placeholder="e.g. Camera" onChange={(e) => setName(e.target.value)} />
        </label>
        <button type="submit" className="btn" data-pin>Add category</button>
      </form>
    </Section>
  );
}

// ---- Globals -----------------------------------------------------------------------------

interface GlobalRow { id: string; name: string; source: string; value: number; used: number }

/** Named numbers (Shoot weeks, Prep weeks…) that lines use in place of an amount. */
export function BudgetGlobals(ctx: BudgetCtx) {
  const { detail, data, linesEditable, run, isAdmin, companyId } = ctx;
  usePageAdds(linesEditable ? [{ key: 'budget-global', label: 'New global', menuLabel: 'Global', sub: 'A number many lines share, such as Shoot weeks', icon: 'tune', go: () => goToAddForm('budget.globals', 'new-budget-global') }] : []);
  const sel = useSelect();
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const globals = useMemo(() => [...detail.globals].sort(byOrder), [detail.globals]);
  const rows = useMemo<GlobalRow[]>(() => globals.map((g) => ({
    id: g.id, name: g.name, source: g.source === 'shoot_days' ? SHOOT_DAYS : TYPED, value: globalValue(g, data.shoot_days),
    used: detail.lines.filter((l) => l.global_id === g.id).length,
  })), [globals, data.shoot_days, detail.lines]);
  const options = useMemo(() => ({
    rowId: (r: GlobalRow) => r.id,
    toolbar: false, groupPanel: false, statusBar: false,
    selection: 'single', rowClickSelection: true,
    readOnly: !linesEditable,
    emptyMessage: 'No globals yet',
    columns: [
      { field: 'name', header: 'Global', width: 200, editable: linesEditable },
      {
        field: 'source', header: 'Comes from', width: 210, editor: 'select', editable: linesEditable, editorOptions: [TYPED, SHOOT_DAYS],
        render: ({ value: v }: { value: string }) => (linesEditable ? gridDropdown(gridEsc(v)) : gridEsc(v)),
      },
      { field: 'value', header: 'Value', type: 'number', width: 100, parse: parseCell, inputMode: 'text', editable: (d: GlobalRow) => linesEditable && d.source === TYPED, format: (v: unknown) => plainNumber(Number(v)) },
      { field: 'used', header: 'Lines using it', type: 'number', width: 130, filter: false },
    ],
  }), [linesEditable]);

  async function add(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n || !confirmDiscard()) return;
    let id = '';
    if (await run(async () => {
      id = (await api.createBudgetGlobal(detail.version.id, { name: n, value: parseMoney(value) ?? 0, sort_order: Math.max(0, ...globals.map((g) => g.sort_order)) + 1 })).id;
    }, `Added the ${n} global.`)) { setName(''); setValue(''); sel.open(id); }
  }

  const selected = globals.find((g) => g.id === sel.id) ?? null;
  return (
    <Section id="budget.globals" title="Globals" summary={`Numbers lines can use in place of an amount, such as Shoot weeks · ${globals.length}`} bodyClassName="flex flex-col gap-2" startClosed>
      <TableHint more="A line that uses a global takes the global's value in place of its amount, so changing Shoot weeks here updates every line that uses it. Shoot days on the schedule counts the project's shoot days. Each version has its own globals.">
        Numbers many lines share, such as Shoot weeks. Double-tap (or double-click) a cell to change it.
      </TableHint>
      {linesEditable && (
        <form id="new-budget-global" className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end" onSubmit={add}>
          <label className="label">New global
            <input className="field" value={name} maxLength={60} required placeholder="e.g. Shoot weeks" onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="label">Value
            <input className="field" value={value} placeholder="0" onChange={(e) => setValue(e.target.value)} />
          </label>
          <button type="submit" className="btn btn-secondary" data-pin>Add global</button>
        </form>
      )}
      <LatticeGrid stateId="budget.globals" options={options} rows={rows} reveal={sel.reveal} height={gridHeight(80, rows.length, 320)}
        on={{
          selectionChanged: (r: GlobalRow[]) => sel.pick(r[0]?.id ?? null),
          cellValueChanged: (e: { data: GlobalRow; column: string; newValue: unknown }) => {
            const v = String(e.newValue ?? '').trim();
            if (e.column === 'name') { if (v) run(() => api.updateBudgetGlobal(e.data.id, { name: v })); else ctx.reload(); }
            else if (e.column === 'source') run(() => api.updateBudgetGlobal(e.data.id, { source: v === SHOOT_DAYS ? 'shoot_days' : 'manual' }));
            else if (e.column === 'value') run(() => api.updateBudgetGlobal(e.data.id, { value: parseMoney(v) ?? 0 }));
          },
        }} />
      {selected && (
        <GlobalForm key={selected.id} ctx={ctx} global={selected} used={rows.find((r) => r.id === selected.id)?.used ?? 0}
          onDeleted={() => sel.setId(null)} onClose={() => sel.pick(null)} isAdmin={isAdmin} companyId={companyId} />
      )}
    </Section>
  );
}

function GlobalForm({ ctx, global, used, onDeleted, onClose, isAdmin, companyId }: { ctx: BudgetCtx; global: BudgetGlobal; used: number; onDeleted: () => void; onClose: () => void; isAdmin: boolean; companyId: string }) {
  const { linesEditable, run, data } = ctx;
  const initial = useMemo(() => ({ name: global.name, source: global.source as string, value: String(global.value ?? 0) }), [global]);
  const [draft, setDraft] = useState(initial);
  const changed = draft.name.trim() !== initial.name || draft.source !== initial.source || draft.value.trim() !== initial.value;
  useUnsaved(changed);
  useFollowSaved(initial, draft, () => setDraft(initial));
  async function save(e: FormEvent) {
    e.preventDefault();
    await run(() => api.updateBudgetGlobal(global.id, {
      name: draft.name.trim(), source: draft.source as BudgetGlobal['source'], ...(draft.source === 'manual' ? { value: parseMoney(draft.value) ?? 0 } : {}),
    }), `Saved ${draft.name.trim()}.`);
  }
  async function remove() {
    if (window.confirm(`Delete the ${global.name} global?${used ? ` ${used} line${used === 1 ? '' : 's'} using it go back to their own amount.` : ''}`)
      && await run(() => api.deleteBudgetGlobal(global.id), `Deleted ${global.name}.`)) onDeleted();
  }
  return (
    <aside data-pin-scope data-form-for={global.id} data-form-label={global.name} className="card gap-2">
      <FormTitle onClose={onClose}>{global.name}</FormTitle>
      <p className="hint">Used by {used} line{used === 1 ? '' : 's'} in this version.</p>
      <form className="grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-x-4" onSubmit={save}>
        <label className="label">Name
          <input className="field" value={draft.name} maxLength={60} required disabled={!linesEditable} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </label>
        <label className="label">Comes from
          <select className="field" value={draft.source} disabled={!linesEditable} onChange={(e) => setDraft({ ...draft, source: e.target.value })}>
            <option value="manual">{TYPED}</option>
            <option value="shoot_days">{SHOOT_DAYS}</option>
          </select>
        </label>
        <label className="label">Value
          {draft.source === 'shoot_days'
            ? <input className="field" value={String(data.shoot_days)} disabled aria-describedby={`gd-${global.id}`} />
            : <input className="field" value={draft.value} disabled={!linesEditable} onChange={(e) => setDraft({ ...draft, value: e.target.value })} />}
          {draft.source === 'shoot_days' && <span id={`gd-${global.id}`} className="hint font-normal">The project has {data.shoot_days} shoot day{data.shoot_days === 1 ? '' : 's'}.</span>}
        </label>
        {linesEditable && (
          <div className="flex gap-2 md:col-span-3">
            <button type="submit" className="btn flex-1 md:flex-none" disabled={!changed} data-pin="2">Save</button>
            <button type="button" className="btn btn-secondary" disabled={!changed} onClick={() => setDraft(initial)}>Undo changes</button>
          </div>
        )}
        {changed && <p className="hint md:col-span-3">Unsaved changes.</p>}
      </form>
      {isAdmin && <ItemHistory companyId={companyId} kind="budget_globals" id={global.id} refresh={JSON.stringify(global)} />}
      {linesEditable && <button type="button" className="btn btn-danger sm:self-start" onClick={remove}>Delete global</button>}
    </aside>
  );
}

// ---- Markups -----------------------------------------------------------------------------

interface MarkupRow { id: string; name: string; percent: number; on: string; amount: number }

/** Percent lines under the subtotal: contingency, production fee, insurance… */
export function BudgetMarkups(ctx: BudgetCtx) {
  const { detail, data, totals, linesEditable, run, fmt, isAdmin, companyId } = ctx;
  usePageAdds(linesEditable ? [{ key: 'budget-markup', label: 'New markup', menuLabel: 'Markup', sub: 'Contingency, fees or insurance on top', icon: 'request_quote', go: () => goToAddForm('budget.markups', 'new-budget-markup') }] : []);
  const sel = useSelect();
  const [name, setName] = useState('');
  const [percent, setPercent] = useState('');
  const sections = useMemo(() => [...data.sections].sort(byOrder), [data.sections]);
  const markups = useMemo(() => [...detail.markups].sort(byOrder), [detail.markups]);
  const sectionName = useMemo(() => new Map(sections.map((s) => [s.id, s.name])), [sections]);
  const onText = (m: BudgetMarkup) => (m.section_ids?.length ? m.section_ids.map((id) => sectionName.get(id)).filter(Boolean).join(', ') : 'All sections');
  const rows = useMemo<MarkupRow[]>(() => markups.map((m) => ({ id: m.id, name: m.name, percent: Number(m.percent), on: onText(m), amount: totals.markup.get(m.id) ?? 0 })),
    [markups, totals, sectionName]); // eslint-disable-line react-hooks/exhaustive-deps
  const markupsRef = useRef(markups);
  markupsRef.current = markups;
  const sectionsRef = useRef(sections);
  sectionsRef.current = sections;
  const fmtRef = useRef(fmt);
  fmtRef.current = fmt;
  const options = useMemo(() => ({
    rowId: (r: MarkupRow) => r.id,
    toolbar: false, groupPanel: false, statusBar: false,
    selection: 'single', rowClickSelection: true,
    readOnly: !linesEditable,
    emptyMessage: 'No markups',
    columns: [
      { field: 'name', header: 'Markup', width: 200, editable: linesEditable },
      { field: 'percent', header: 'Percent', type: 'number', width: 100, parse: parseCell, inputMode: 'text', editable: linesEditable, format: (v: unknown) => `${plainNumber(Number(v))}%` },
      {
        field: 'on', header: 'Percent of', width: 260,
        pickMany: {
          editable: () => linesEditable,
          choices: () => sectionsRef.current.map((s) => ({ id: s.id, name: s.name })),
          selected: (r: MarkupRow) => markupsRef.current.find((m) => m.id === r.id)?.section_ids ?? [],
        },
        render: ({ value }: { value: string }) => (linesEditable ? gridDropdown(gridEsc(value)) : gridEsc(value)),
      },
      { field: 'amount', header: 'Amount', type: 'number', width: 130, format: (v: unknown) => fmtRef.current(Number(v)), filter: false },
    ],
  }), [linesEditable]);

  async function add(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n || !confirmDiscard()) return;
    let id = '';
    if (await run(async () => {
      id = (await api.createBudgetMarkup(detail.version.id, { name: n, percent: parseMoney(percent) ?? 0, section_ids: [], sort_order: Math.max(0, ...markups.map((m) => m.sort_order)) + 1 })).id;
    }, `Added the ${n} markup.`)) { setName(''); setPercent(''); sel.open(id); }
  }

  const selected = markups.find((m) => m.id === sel.id) ?? null;
  return (
    <Section id="budget.markups" title="Markups" summary={`Fringes, contingency and fees added on top of lines · ${markups.length ? fmt(totals.markupTotal) : 'none'}`} bodyClassName="flex flex-col gap-2" startClosed>
      <TableHint more="Each markup is a percent of the sections you pick (all sections when none are picked) and shows on the top sheet under the subtotal. Each version has its own markups.">
        Contingency, fees and insurance added on top. Tap Percent of to pick sections.
      </TableHint>
      {linesEditable && (
        <form id="new-budget-markup" className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end" onSubmit={add}>
          <label className="label">New markup
            <input className="field" value={name} maxLength={60} required placeholder="e.g. Contingency" onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="label">Percent
            <input className="field" value={percent} placeholder="10" onChange={(e) => setPercent(e.target.value)} />
          </label>
          <button type="submit" className="btn btn-secondary" data-pin>Add markup</button>
        </form>
      )}
      <LatticeGrid stateId="budget.markups" options={options} rows={rows} reveal={sel.reveal} height={gridHeight(80, rows.length, 320)}
        on={{
          selectionChanged: (r: MarkupRow[]) => sel.pick(r[0]?.id ?? null),
          cellValueChanged: (e: { data: MarkupRow; column: string; newValue: unknown }) => {
            if (e.column === 'on') { run(() => api.updateBudgetMarkup(e.data.id, { section_ids: (e.newValue as string[]) ?? [] })); return; }
            const v = String(e.newValue ?? '').trim();
            if (e.column === 'name') { if (v) run(() => api.updateBudgetMarkup(e.data.id, { name: v })); else ctx.reload(); }
            else if (e.column === 'percent') run(() => api.updateBudgetMarkup(e.data.id, { percent: parseMoney(v) ?? 0 }));
          },
        }} />
      {selected && <MarkupForm key={selected.id} ctx={ctx} markup={selected} sections={sections} onDeleted={() => sel.setId(null)} onClose={() => sel.pick(null)} isAdmin={isAdmin} companyId={companyId} />}
    </Section>
  );
}

function MarkupForm({ ctx, markup, sections, onDeleted, onClose, isAdmin, companyId }: { ctx: BudgetCtx; markup: BudgetMarkup; sections: BudgetSection[]; onDeleted: () => void; onClose: () => void; isAdmin: boolean; companyId: string }) {
  const { linesEditable, run, fmt, totals } = ctx;
  const initial = useMemo(() => ({ name: markup.name, percent: String(markup.percent ?? 0), ids: [...(markup.section_ids ?? [])].sort().join(',') }), [markup]);
  const [draft, setDraft] = useState(initial);
  const picked = draft.ids ? draft.ids.split(',') : [];
  const changed = draft.name.trim() !== initial.name || draft.percent.trim() !== initial.percent || draft.ids !== initial.ids;
  useUnsaved(changed);
  useFollowSaved(initial, draft, () => setDraft(initial));
  const toggle = (id: string) => {
    const next = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id];
    setDraft({ ...draft, ids: next.sort().join(',') });
  };
  async function save(e: FormEvent) {
    e.preventDefault();
    await run(() => api.updateBudgetMarkup(markup.id, { name: draft.name.trim(), percent: parseMoney(draft.percent) ?? 0, section_ids: picked }), `Saved ${draft.name.trim()}.`);
  }
  async function remove() {
    if (window.confirm(`Delete the ${markup.name} markup?`) && await run(() => api.deleteBudgetMarkup(markup.id), `Deleted ${markup.name}.`)) onDeleted();
  }
  return (
    <aside data-pin-scope data-form-for={markup.id} data-form-label={markup.name} className="card gap-2">
      <FormTitle onClose={onClose}>{markup.name}</FormTitle>
      <p className="hint">Adds {fmt(totals.markup.get(markup.id) ?? 0)} to this version.</p>
      <form className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-x-4" onSubmit={save}>
        <label className="label">Name
          <input className="field" value={draft.name} maxLength={60} required disabled={!linesEditable} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </label>
        <label className="label">Percent
          <input className="field" value={draft.percent} disabled={!linesEditable} onChange={(e) => setDraft({ ...draft, percent: e.target.value })} />
        </label>
        <fieldset className="md:col-span-2">
          <legend className="label">Percent of (none ticked means all sections)</legend>
          <div className="flex flex-wrap gap-x-4">
            {sections.map((s) => (
              <label key={s.id} className="flex min-h-11 items-center gap-2">
                <input type="checkbox" className="grid-check" checked={picked.includes(s.id)} disabled={!linesEditable} onChange={() => toggle(s.id)} />
                {s.name}
              </label>
            ))}
          </div>
        </fieldset>
        {linesEditable && (
          <div className="flex gap-2 md:col-span-2">
            <button type="submit" className="btn flex-1 md:flex-none" disabled={!changed} data-pin="2">Save</button>
            <button type="button" className="btn btn-secondary" disabled={!changed} onClick={() => setDraft(initial)}>Undo changes</button>
          </div>
        )}
        {changed && <p className="hint md:col-span-2">Unsaved changes.</p>}
      </form>
      {isAdmin && <ItemHistory companyId={companyId} kind="budget_markups" id={markup.id} refresh={JSON.stringify(markup)} />}
      {linesEditable && <button type="button" className="btn btn-danger sm:self-start" onClick={remove}>Delete markup</button>}
    </aside>
  );
}

// ---- Sections ----------------------------------------------------------------------------

interface SectionRow { id: string; name: string; categories: number; estimate: number }

/** The top sheet's groups (Above the line, Production…), shared by every version. */
export function BudgetSections(ctx: BudgetCtx) {
  const { data, totals, canEdit, run, fmt, projectId, isAdmin, companyId } = ctx;
  usePageAdds(canEdit ? [{ key: 'budget-section', label: 'New section', menuLabel: 'Section', sub: 'A top sheet group, such as Above the line', icon: 'table_rows', go: () => goToAddForm('budget.sections', 'new-budget-section') }] : []);
  const sel = useSelect();
  const [name, setName] = useState('');
  const sections = useMemo(() => [...data.sections].sort(byOrder), [data.sections]);
  const rows = useMemo<SectionRow[]>(() => sections.map((s) => ({
    id: s.id, name: s.name, categories: data.accounts.filter((a) => !a.parent_id && a.section_id === s.id).length, estimate: totals.section.get(s.id)?.estimate ?? 0,
  })), [sections, data.accounts, totals]);
  const fmtRef = useRef(fmt);
  fmtRef.current = fmt;
  const options = useMemo(() => ({
    rowId: (r: SectionRow) => r.id,
    toolbar: false, groupPanel: false, statusBar: false,
    selection: 'single', rowClickSelection: true,
    rowReorder: canEdit,
    readOnly: !canEdit,
    emptyMessage: 'No sections yet',
    columns: [
      { field: 'name', header: 'Section', width: 240, editable: canEdit, sortable: false },
      { field: 'categories', header: 'Categories', type: 'number', width: 120, sortable: false, filter: false },
      { field: 'estimate', header: 'Estimate', type: 'number', width: 140, sortable: false, filter: false, format: (v: unknown) => fmtRef.current(Number(v)) },
    ],
  }), [canEdit]);

  async function add(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n || !confirmDiscard()) return;
    let id = '';
    if (await run(async () => { id = (await api.createBudgetSection(projectId, { name: n, sort_order: Math.max(0, ...sections.map((s) => s.sort_order)) + 1 })).id; }, `Added the ${n} section.`)) {
      setName('');
      sel.open(id);
    }
  }
  async function reorder(e: { ids: string[]; toIndex: number }) {
    const ids = sections.map((s) => s.id).filter((id) => !e.ids.includes(id));
    ids.splice(e.toIndex, 0, ...e.ids);
    const changes = ids.map((id, i) => ({ id, sort_order: i + 1 })).filter(({ id, sort_order }) => sections.find((s) => s.id === id)?.sort_order !== sort_order);
    await run(() => Promise.all(changes.map((c) => api.updateBudgetSection(c.id, { sort_order: c.sort_order }))));
  }
  const selected = sections.find((s) => s.id === sel.id) ?? null;
  const selRow = rows.find((r) => r.id === sel.id);
  async function remove(s: BudgetSection) {
    const n = selRow?.categories ?? 0;
    if (window.confirm(`Delete the ${s.name} section?${n ? ` Its ${n} categor${n === 1 ? 'y stays' : 'ies stay'} in the budget with no section until you pick another one.` : ''}`)
      && await run(() => api.deleteBudgetSection(s.id), `Deleted the ${s.name} section.`)) sel.setId(null);
  }

  return (
    <Section id="budget.sections" title="Sections" summary={`The top sheet's groups, such as Above the line · ${sections.length}`} bodyClassName="flex flex-col gap-2" startClosed>
      <TableHint more="Every version of the budget shares its sections and categories. Pick each category's section in Budget detail. Drag the handle on the left to change the order on the top sheet.">
        The groups on the top sheet, such as Above the line and Post production.
      </TableHint>
      {canEdit && (
        <form id="new-budget-section" className="form-row" onSubmit={add}>
          <input className="field" placeholder="New section, e.g. Marketing" aria-label="New section" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn btn-secondary" data-pin>Add section</button>
        </form>
      )}
      <LatticeGrid stateId="budget.sections" options={options} rows={rows} reveal={sel.reveal} height={gridHeight(80, rows.length, 320)}
        on={{
          selectionChanged: (r: SectionRow[]) => sel.pick(r[0]?.id ?? null),
          cellValueChanged: (e: { data: SectionRow; newValue: unknown }) => {
            const v = String(e.newValue ?? '').trim();
            if (v) run(() => api.updateBudgetSection(e.data.id, { name: v })); else ctx.reload();
          },
          rowsReordered: reorder,
        }} />
      {selected && (
        <div className="card gap-2" data-pin-scope data-form-for={selected.id} data-form-label={selected.name}>
          <FormTitle onClose={() => { if (confirmDiscard()) sel.pick(null); }}>{selected.name}</FormTitle>
          <span className="hint">{selected.name}: {selRow?.categories ?? 0} categories, {fmt(selRow?.estimate ?? 0)} in this version.</span>
          {canEdit && <RenameForm key={selected.id} label="Section name" value={selected.name} maxLength={60}
            onSave={(n) => run(() => api.updateBudgetSection(selected.id, { name: n }), `Renamed to ${n}.`)} />}
          {isAdmin && <ItemHistory companyId={companyId} kind="budget_sections" id={selected.id} refresh={selected.name + selected.sort_order} />}
          {canEdit && <button type="button" className="btn btn-danger sm:self-start" onClick={() => remove(selected)}>Delete section</button>}
        </div>
      )}
    </Section>
  );
}

// ---- Who can see the budget --------------------------------------------------------------

const NO_ACCESS = 'No access';
const ADMIN = 'Manager (company admin)';
interface AccessRow { id: string; name: string; level: string; admin: boolean }

/**
 * Company admins choose who on the project sees the budget: Manager, Viewer or
 * Submitter. Company admins are always managers.
 */
export function BudgetAccess({ projectId, team, admins }: { projectId: string; team: ProjectMember[]; admins: Set<string> }) {
  const [levels, setLevels] = useState<Map<string, BudgetLevel> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const load = async () => {
    try { setLevels(new Map((await api.budgetAccess(projectId)).map((a) => [a.user_id, a.level]))); } catch (e) { setError(errorText(e)); }
  };
  useEffect(() => { void load(); }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps
  const label = (l: BudgetLevel | undefined) => BUDGET_LEVELS.find((x) => x.value === l)?.label ?? NO_ACCESS;
  const rows = useMemo<AccessRow[]>(() => team.map((m) => ({
    id: m.user_id, name: displayName(m.profile), admin: admins.has(m.user_id),
    level: admins.has(m.user_id) ? ADMIN : label(levels?.get(m.user_id)),
  })).sort((a, b) => a.name.localeCompare(b.name)), [team, levels, admins]);
  const options = useMemo(() => ({
    rowId: (r: AccessRow) => r.id,
    toolbar: { quickFilter: true }, groupPanel: false, statusBar: false,
    emptyMessage: 'No one on the project yet',
    columns: [
      { field: 'name', header: 'Person', width: 220 },
      {
        field: 'level', header: 'Budget access', width: 230, editor: 'select', editable: (d: AccessRow) => !d.admin,
        editorOptions: [NO_ACCESS, ...BUDGET_LEVELS.map((l) => l.label)],
        render: ({ value, data }: { value: string; data: AccessRow }) => (data.admin ? gridEsc(value) : gridDropdown(gridEsc(value))),
      },
    ],
  }), []);
  async function change(e: { data: AccessRow; newValue: unknown }) {
    const v = String(e.newValue ?? '');
    const level = BUDGET_LEVELS.find((l) => l.label === v)?.value ?? null;
    setError(null);
    setNotice(null);
    try {
      setLevels(new Map((await api.setBudgetAccess(projectId, e.data.id, level)).map((a) => [a.user_id, a.level])));
      setNotice(`${e.data.name}: ${level ? label(level) : NO_ACCESS.toLowerCase()}.`);
    } catch (err) { setError(errorText(err)); await load(); }
  }
  const counted = rows.filter((r) => r.level !== NO_ACCESS).length;
  return (
    <Section id="budget.access" title="Who can see the budget" summary={`${counted} of ${rows.length} people`} bodyClassName="flex flex-col gap-2" startClosed>
      <TableHint more={<ul className="list-disc pl-5">{BUDGET_LEVELS.map((l) => <li key={l.value}><strong>{l.label}</strong>: {l.hint}.</li>)}<li>Company admins always manage the budget.</li></ul>}>
        Only company admins and the people you pick here see any money. Tap a person's access to change it.
      </TableHint>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
      <LatticeGrid stateId="budget.access" options={options} rows={rows} height={gridHeight(110, rows.length, 420)} on={{ cellValueChanged: change }} />
    </Section>
  );
}

/**
 * Budget alerts: when budget managers (and company admins) get an alert under the bell about an
 * account, as a percent of its baseline budget used by actual + committed, and whether a
 * projection over the budget alerts too. Managers change them; viewers see them.
 */
export function BudgetAlerts(ctx: BudgetCtx) {
  const { projectId, canEdit, run } = ctx;
  const saved = ctx.data.alerts ?? DEFAULT_BUDGET_ALERTS;
  const initial = useMemo(() => ({ warn: saved.warn == null ? '' : String(saved.warn), over: String(saved.over), projected: saved.projected }), [saved.warn, saved.over, saved.projected]);
  const [draft, setDraft] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { setDraft(initial); }, [initial]);
  const changed = draft.warn.trim() !== initial.warn || draft.over.trim() !== initial.over || draft.projected !== initial.projected;
  useUnsaved(changed);

  async function save(e: FormEvent) {
    e.preventDefault();
    const warn = draft.warn.trim() ? Number(draft.warn) : null;
    const over = Number(draft.over);
    if (warn != null && (!Number.isInteger(warn) || warn < 1 || warn > 999)) { setProblem('Give the warning level as a whole percent, such as 80, or leave it empty for no warning.'); return; }
    if (!Number.isInteger(over) || over < 1 || over > 999) { setProblem('Give the over-budget level as a whole percent, such as 100.'); return; }
    if (warn != null && warn >= over) { setProblem('The warning level must be below the over-budget level.'); return; }
    setProblem(null);
    await run(() => api.setBudgetAlerts(projectId, { warn, over, projected: draft.projected }), 'Saved the budget alerts.');
  }

  const summary = `${saved.warn != null ? `${saved.warn}% and ` : ''}${saved.over}%${saved.projected ? ', projected over' : ''}`;
  return (
    <Section id="budget.alerts" title="Budget alerts" summary={`Who hears when a line or section runs hot · ${summary}`} bodyClassName="flex flex-col gap-2" startClosed>
      <p className="hint">
        Budget managers and company admins get an alert under the bell when an account's actual and committed reach these shares of its budget
        (in the baseline version), once for each level; it goes away if the account drops back below. In Budget and the cost report, accounts at the
        warning level show amber, and over red.
      </p>
      <form className="card grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-x-4" data-pin-scope data-form-for="budget-alerts" data-fab-stays data-form-label="Budget alerts" onSubmit={save}>
        <label className="label">Warn at (% of budget)
          <input className="field" inputMode="numeric" value={draft.warn} disabled={!canEdit} placeholder="No warning"
            onChange={(e) => setDraft({ ...draft, warn: e.target.value.replace(/[^\d]/g, '') })} />
          <span className="hint font-normal">Leave empty for no warning.</span>
        </label>
        <label className="label">Over budget at (% of budget)
          <input className="field" inputMode="numeric" value={draft.over} disabled={!canEdit} required
            onChange={(e) => setDraft({ ...draft, over: e.target.value.replace(/[^\d]/g, '') })} />
        </label>
        <label className="flex min-h-11 items-center gap-2 md:col-span-2">
          <input type="checkbox" className="grid-check" checked={draft.projected} disabled={!canEdit} onChange={(e) => setDraft({ ...draft, projected: e.target.checked })} />
          <span>Also alert when an account's projected cost (on the cost report) goes over its budget</span>
        </label>
        {problem && <p className="error md:col-span-2">{problem}</p>}
        {canEdit ? (
          <div className="flex gap-2 md:col-span-2">
            <button type="submit" className="btn flex-1 md:flex-none" disabled={!changed} data-pin="2">Save</button>
            <button type="button" className="btn btn-secondary" disabled={!changed} onClick={() => { setDraft(initial); setProblem(null); }}>Undo changes</button>
          </div>
        ) : <p className="hint md:col-span-2">Only budget managers can change these.</p>}
        {changed && <p className="hint md:col-span-2">Unsaved changes.</p>}
      </form>
    </Section>
  );
}
