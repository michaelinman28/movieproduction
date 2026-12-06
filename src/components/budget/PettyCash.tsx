import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { FormTitle } from '../FormTitle';
import { NewItemForm } from '../NewItemForm';
import { Icon } from '../Icon';
import { FullScreenTable, editNewRow, useTableFullScreen } from '../FullScreenTable';
import { ItemHistory } from '../ItemHistory';
import { LatticeGrid, gridDropdown, gridEsc, gridHeight, gridLinkHtml } from '../LatticeGrid';
import { NoteBox } from '../NoteBox';
import { NoteText } from '../NoteText';
import { OpenLink } from '../OpenLink';
import { PickManyMenu } from '../PickManyMenu';
import { SearchSelect } from '../SearchSelect';
import { Section, openSection } from '../Section';
import { Segmented } from '../Segmented';
import { TableHint } from '../TableHint';
import { api, type Expense, type PettyCashFloat, type PettyCashFloatInput, type PettyCashMove, type PettyCashMoveInput } from '../../lib/api';
import { EXPENSE_STATUSES, money, parseCell, parseMoney } from '../../lib/budgetMath';
import { NONE, labelOf, longDate, shortDate, valueOf } from '../../lib/format';
import { DETAILS_ICON, TRASH_ICON } from '../../lib/fullScreen';
import { itemPath } from '../../lib/links';
import { gridNoteHtml, notePlain, relinkMentions, useNoteMentionables } from '../../lib/mentions';
import { scrollToForm, useOpenFromLink } from '../../lib/reveal';
import { FLOAT_STATUSES, floatNumber, floatStatusPill, today } from '../../lib/spending';
import { confirmDiscard, useFollowSaved, useUnsaved } from '../../lib/unsaved';

type Run = (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;

interface FloatRow {
  id: string; number: string; holder: string; holderId: string; purpose: string; given: number; spent: number; returned: number; onHand: number;
  status: string; opened: string; notes: string; notesRaw: string;
}

/** The link that starts a receipt on an open float, as a new expense paid from it. */
export function receiptForFloat(f: PettyCashFloat, holder: string | null): string | null {
  if (f.status !== 'open') return null;
  return itemPath.newExpense(f.project_id, { float: f.id, name: `${floatNumber(f)}${holder ? ` (${holder})` : ''}`, left: f.on_hand });
}

/**
 * Petty cash: cash handed to one person on the production to pay for small things. A
 * budget manager gives it, tops it up and takes back what's left; each receipt the holder
 * turns in is an expense on the float (Paid by: Petty cash), coded to the budget like any
 * other. On hand is what the holder should still have: cash given, less cash returned,
 * less receipts. A float closes once nothing is on hand.
 */
export function PettyCash({ projectId, companyId, level, me, floats, expenses, people, budgetPeople, nameOf, isAdmin, run, reload, onEnterFull, messages, headless = false }: {
  /** No heading of its own (Spending's Expenses / POs / Petty cash switch names it). */
  headless?: boolean;
  projectId: string; companyId: string; level: string | null; me: string | undefined; floats: PettyCashFloat[]; expenses: Expense[];
  people: { id: string; name: string }[];
  /** Who has budget access (managers only know this): only they can hold a float. */
  budgetPeople: Set<string>;
  nameOf: Map<string, string>; isAdmin: boolean; run: Run;
  /** Reloads the Spending page's data (Refresh). */
  reload: () => Promise<unknown>;
  /** Going full screen here leaves the page's other full screen tables. */
  onEnterFull?: () => void;
  /** The page's error and notice, shown in the full screen bar (the page's own are behind it). */
  messages?: ReactNode;
}) {
  const isManager = level === 'manager';
  const { mentionables } = useNoteMentionables();
  const mentionRef = useRef(mentionables);
  mentionRef.current = mentionables;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const tableBoxRef = useRef<HTMLDivElement>(null);
  const holders = useMemo(() => people.filter((p) => budgetPeople.has(p.id)), [people, budgetPeople]);
  const holderName = (id: string | null) => (id ? nameOf.get(id) ?? 'Someone who left the project' : '');

  const rows = useMemo<FloatRow[]>(() => floats.map((f) => ({
    id: f.id, number: floatNumber(f), holder: holderName(f.holder_id), holderId: f.holder_id ?? '', purpose: f.purpose,
    given: Number(f.given), spent: Number(f.spent), returned: Number(f.returned), onHand: Number(f.on_hand),
    status: labelOf(FLOAT_STATUSES, f.status), opened: f.created_at.slice(0, 10), notes: notePlain(f.notes), notesRaw: f.notes ?? '',
  })), [floats, nameOf]); // eslint-disable-line react-hooks/exhaustive-deps

  // Full screen has no forms: + Give float opens a list of who can hold one, adds the float
  // for them and starts typing what it's for in the new row.
  const [pickAt, setPickAt] = useState<DOMRect | null>(null);
  const gridRef = useRef<unknown>(null);
  // Cards every visit (not remembered); Table is the switch.
  const [view, setView] = useState<'cards' | 'table'>('cards');
  const fs = useTableFullScreen('mp-pettycash-full', {
    what: 'petty cash floats', section: 'project.spending.pettycash', refresh: reload,
    enter: () => { if (!confirmDiscard()) return false; setSelectedId(null); onEnterFull?.(); },
    add: isManager && holders.length ? {
      label: 'Give float',
      onAdd: () => { const b = document.querySelector('.budget-full .fs-add'); setPickAt(b ? b.getBoundingClientRect() : null); },
    } : undefined, keep: { selected: selectedId, select: (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); } } });
  async function addInTable(holderId: string) {
    let id = '';
    if (await run(async () => { id = (await api.createFloat(projectId, { holder_id: holderId, purpose: 'New float' })).id; },
      `Gave ${holderName(holderId)} a float. Type what it's for, then add the cash given in its details.`)) {
      setReveal({ id, n: Date.now() });
      editNewRow(() => gridRef.current, id, 'purpose');
    }
  }

  const options = useMemo(() => {
    const holderChoices = [...holders.map((p) => ({ id: p.id, name: p.name }))];
    const sum = (field: 'given' | 'spent' | 'returned' | 'onHand') => (list: FloatRow[]) => list.reduce((s, r) => s + r[field], 0);
    const cash = (field: 'given' | 'spent' | 'returned' | 'onHand', header: string, tip: string) => ({
      field, header, type: 'number', width: 120, format: (v: number) => money(v), totalValue: sum(field), headerTooltip: tip,
    });
    return {
      rowId: (r: FloatRow) => r.id,
      toolbar: { quickFilter: true }, searchPlaceholder: 'Search floats', groupPanel: false, statusBar: false,
      // Refresh and Full screen sit at the right of the table's toolbar.
      toolbarButtons: fs.toolbarButtons,
      // As with expenses and POs, the Details icon at the left opens a float's form.
      selection: null,
      totalsRow: true, totalsLabel: 'Total',
      emptyMessage: 'No petty cash floats yet',
      columns: [
        {
          field: 'open', header: '', width: 52, pinned: 'left', filter: false, sortable: false, resizable: false, headerTooltip: 'Open a float\'s details below the table',
          render: ({ data: r }: { data: FloatRow }) => (r
            ? `<button type="button" class="budget-icon" data-float-open="${gridEsc(r.id)}" title="Open details below" aria-label="Details for ${gridEsc(r.number)}">${DETAILS_ICON}</button>` : ''),
        },
        { field: 'number', header: 'Float', width: 90, sort: 'desc', filter: 'set' },
        {
          field: 'holder', header: 'Held by', width: 170, filter: 'set',
          pickMany: { single: true, editable: () => isManager, choices: () => holderChoices, selected: (r: FloatRow) => [r.holderId] },
          render: ({ value, data: r }: { value: string; data: FloatRow }) => {
            const to = r?.holderId ? { to: itemPath.teamMember(projectId, r.holderId), title: `Open ${value} on the Team page` } : undefined;
            if (isManager) return gridDropdown(gridEsc(value || NONE), to);
            return to ? gridLinkHtml(value, to.to, to.title) : gridEsc(value);
          },
        },
        { field: 'purpose', header: 'What it\'s for', width: 200, editable: isManager },
        cash('given', 'Given', 'Cash given to the holder, top-ups included'),
        cash('spent', 'Receipts', 'Expenses on the float (not counting rejected ones)'),
        cash('returned', 'Returned', 'Cash handed back'),
        cash('onHand', 'On hand', 'What the holder should still have: given, less receipts, less returned'),
        {
          field: 'status', header: 'Status', width: 110, editable: isManager, editor: 'select', editorOptions: FLOAT_STATUSES.map((x) => x.label),
          render: ({ value }: { value: string }) => (isManager ? gridDropdown(floatStatusPill(value)) : floatStatusPill(value)),
          headerTooltip: 'A float closes once nothing is on hand',
        },
        { field: 'opened', header: 'Opened', type: 'date', width: 130 },
        {
          field: 'notes', header: 'Notes', width: 220, editable: isManager, editor: 'textarea',
          render: ({ data: r }: { data: FloatRow }) => gridNoteHtml(r.notesRaw, projectId),
        },
      ],
    };
  }, [holders, isManager, projectId, fs.toolbarButtons]);

  async function saveCell(ev: { data: FloatRow; column: string; newValue: unknown }) {
    const text = typeof ev.newValue === 'string' ? ev.newValue.trim() : '';
    const picked = Array.isArray(ev.newValue) ? String(ev.newValue[0] ?? '') : '';
    const patch: PettyCashFloatInput = {};
    switch (ev.column) {
      case 'holder': if (!picked) return; patch.holder_id = picked; break;
      case 'purpose': if (!text) return void run(async () => {}); patch.purpose = text; break;
      case 'status': { const s = valueOf(FLOAT_STATUSES, text); if (!s) return; patch.status = s; break; }
      case 'notes': patch.notes = relinkMentions(text, ev.data.notesRaw, mentionRef.current) || null; break;
      default: return;
    }
    await run(() => api.updateFloat(ev.data.id, patch));
  }

  // A float link (?float=<id>), from an expense, an alert or the activity log: its form.
  useOpenFromLink((id) => floats.some((f) => f.id === id), (id) => {
    fs.setFull(false);
    openSection('project.spending.pettycash');
    setSelectedId(id);
    setReveal({ id, n: Date.now() });
    scrollToForm(id);
  }, 'float');

  // Give float opens a blank form (no boxes above the table); Give float there creates it.
  const [adding, setAdding] = useState(false);
  function startAdd() {
    if (!confirmDiscard()) return;
    if (fs.full) fs.setFull(false);
    setSelectedId(null);
    setAdding(true);
    window.setTimeout(() => scrollToForm('new'), 50);
  }
  async function create(v: Record<string, string>) {
    const p = v.purpose.trim();
    const n = v.amount.trim() ? parseMoney(v.amount) : null;
    let id = '';
    const ok = await run(async () => {
      if (!v.holder) throw new Error('Pick who holds the cash.');
      if (n != null && (Number.isNaN(n) || n < 0)) throw new Error('Type the cash given as a number, like 500.');
      id = (await api.createFloat(projectId, { holder_id: v.holder, purpose: p, ...(n ? { amount: n, given_on: today() } : {}) })).id;
    }, `Gave ${holderName(v.holder)} a float for ${p}${n ? ` (${money(n)})` : ''}.`);
    if (ok) { setAdding(false); setSelectedId(id); setReveal({ id, n: Date.now() }); scrollToForm(id); }
    return !!ok;
  }

  function openDetails(id: string) {
    if (fs.full) fs.setFull(false);
    if (id === selectedId) { scrollToForm(id); return; }
    if (!confirmDiscard()) return;
    setSelectedId(id);
    setReveal({ id, n: Date.now() });
  }
  function closeDetails() {
    if (!confirmDiscard()) return;
    const id = selectedId;
    setSelectedId(null);
    if (id) setReveal({ id, n: Date.now() });
    setTimeout(() => tableBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
  }
  function onTableDown(ev: React.MouseEvent<HTMLDivElement>) {
    const btn = (ev.target as HTMLElement).closest<HTMLElement>('[data-float-open]');
    if (!btn || ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    openDetails(btn.dataset.floatOpen!);
  }

  const selected = floats.find((f) => f.id === selectedId) ?? null;
  const open = floats.filter((f) => f.status === 'open');
  const cards = view === 'cards' && !fs.full;
  const onHand = floats.reduce((s, f) => s + Number(f.on_hand), 0);
  const summary = floats.length ? `${open.length} open, ${money(onHand)} on hand` : undefined;
  const mine = !isManager && level !== 'viewer';

  // Nothing to show a holder with no float, or anyone else without one.
  if (!floats.length && !isManager) return null;

  return (
    <Section id="project.spending.pettycash" title={mine ? 'My petty cash' : 'Petty cash'} summary={summary} headless={headless} bodyClassName="flex flex-col gap-2">
      {isManager && (
        <div className="flex justify-end">
          <button type="button" className="btn gap-2 sm:w-auto" data-fab="Give a float" onClick={startAdd}><Icon name="add" size={18} />Give a float</button>
        </div>
      )}
      {isManager && <p className="hint">Only people with budget access can hold a float (Submitter is enough), so they can add their receipts. Give it under Who can see the budget on the Budget page.</p>}
      {mine && <p className="hint">Cash you hold for the production. Add each receipt as an expense on your float; a budget manager approves them.</p>}
      {rows.length > 0 && !fs.full && (
        <Segmented label="Show the floats as" value={view} onChange={setView} className="self-start"
          options={[{ value: 'cards', label: 'Cards', icon: 'grid_view' }, { value: 'table', label: 'Table', icon: 'table_rows' }]} />
      )}
      {cards && rows.length > 0 && (
        <div className="char-cards">
          {floats.map((f) => {
            const holder = holderName(f.holder_id);
            const given = Number(f.given), spent = Number(f.spent);
            const pct = given > 0 ? Math.min(100, Math.round((spent / given) * 100)) : 0;
            const add = f.status === 'open' ? receiptForFloat(f, holder || null) : null;
            return (
              <article key={f.id} className={`card char-card float-card ${selectedId === f.id ? 'on' : ''}`}>
                <button type="button" className="top text-left" onClick={() => openDetails(f.id)} title={`Open ${floatNumber(f)}'s cash and receipts`}>
                  <span className="avatar-sm" aria-hidden="true">{(holder || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</span>
                  <span className="min-w-0 flex-1"><b>{holder || 'No one'}</b><small>{floatNumber(f)} · {f.purpose}</small></span>
                  <b className="float-on-hand">{money(Number(f.on_hand))}</b>
                </button>
                <span className={`used-cell ${pct >= 80 ? 'warn' : ''}`}><span className="track"><i style={{ width: `${pct}%` }} /></span></span>
                <small className="text-muted">{money(spent)} spent of a {money(given)} float · {f.receipt_count ? `${f.receipt_count} receipt${f.receipt_count === 1 ? '' : 's'}` : 'no receipts yet'}{f.status === 'closed' ? ' · closed' : ''}</small>
                <span className="flex flex-wrap gap-2">
                  {add && <Link to={add} className="btn btn-tonal gap-2 !w-auto no-underline"><Icon name="add" size={18} />Add receipt</Link>}
                  <button type="button" className="btn btn-secondary !w-auto" onClick={() => openDetails(f.id)}>Details</button>
                </span>
              </article>
            );
          })}
        </div>
      )}
      {!cards && rows.length > 0 && (
        <TableHint more={isManager ? 'Tap Held by or Status to pick from its list; double-tap (or double-click) What it\'s for or Notes to type a change. On hand is cash given, less receipts (not counting rejected ones), less cash returned. A float closes only when nothing is on hand.' : 'On hand is cash given, less receipts (not counting rejected ones), less cash returned.'}>
          Tap the Details icon at the left of a float to see its cash and receipts{isManager ? ', top it up or close it' : ' and add a receipt'}.
        </TableHint>
      )}
      {!cards && <FullScreenTable fs={fs} title={mine ? 'My petty cash' : 'Petty cash'} summary={summary} messages={messages}>
        {(t) => (
          <div ref={tableBoxRef} onMouseDownCapture={onTableDown}
            onClick={(e) => { if ((e.target as HTMLElement).closest('[data-float-open]')) e.preventDefault(); }}>
            <LatticeGrid stateId="project.spending.pettycash" options={options} rows={rows} reveal={reveal} columnsTarget={t.columnsTarget}
              onReady={(g: unknown) => { gridRef.current = g; }}
              height={t.height ?? gridHeight(165, rows.length + 1, 400)} on={{ cellValueChanged: saveCell }} />
          </div>
        )}
      </FullScreenTable>}
      {pickAt && fs.full && (
        <PickManyMenu single rect={pickAt} choices={holders.map((p) => ({ id: p.id, name: p.name }))} selected={[]}
          done={(ids) => { setPickAt(null); if (ids?.[0]) void addInTable(ids[0]); }} />
      )}
      {adding && !selected && !fs.full && (
        <NewItemForm title="New float" createLabel="Give float" onClose={() => setAdding(false)} onCreate={create}
          fields={[
            { key: 'holder', label: 'Held by', type: 'select', required: true, options: [['', 'Pick someone'], ...holders.map((h) => [h.id, h.name] as [string, string])] },
            { key: 'purpose', label: "What's it for?", required: true, placeholder: 'e.g. Art department', maxLength: 200 },
            { key: 'amount', label: 'Cash given', placeholder: '0.00' },
          ]} />
      )}
      {selected && !fs.full && (
        <div className="mt-2">
          <FloatPanel key={selected.id} f={selected} companyId={companyId} holders={holders} nameOf={nameOf} me={me}
            receipts={expenses.filter((x) => x.float_id === selected.id)} isManager={isManager} isAdmin={isAdmin} run={run}
            onDeleted={() => setSelectedId(null)} onClose={closeDetails} />
        </div>
      )}
    </Section>
  );
}

function FloatPanel({ f, companyId, holders, nameOf, me, receipts, isManager, isAdmin, run, onDeleted, onClose }: {
  f: PettyCashFloat; companyId: string; holders: { id: string; name: string }[]; nameOf: Map<string, string>; me: string | undefined;
  receipts: Expense[]; isManager: boolean; isAdmin: boolean; run: Run; onDeleted: () => void; onClose: () => void;
}) {
  const initial = useMemo(() => ({ holder_id: f.holder_id ?? '', purpose: f.purpose, notes: f.notes ?? '' }), [f]);
  type Draft = typeof initial;
  const [draft, setDraft] = useState(initial);
  const keys = Object.keys(initial) as (keyof Draft)[];
  const changed = keys.some((k) => draft[k].trim() !== initial[k].trim());
  useUnsaved(changed);
  useFollowSaved(initial, draft, () => setDraft(initial));
  const holder = f.holder_id ? nameOf.get(f.holder_id) ?? 'someone who left the project' : null;
  const label = `${floatNumber(f)} ${f.purpose}`;
  const disabled = !isManager;
  const isOpen = f.status === 'open';
  const onHand = Number(f.on_hand);

  async function save(e: FormEvent) {
    e.preventDefault();
    const d = Object.fromEntries(keys.map((k) => [k, draft[k].trim()])) as Draft;
    await run(async () => {
      if (!d.purpose) throw new Error('Say what the float is for.');
      const patch: PettyCashFloatInput = {};
      if (d.holder_id !== initial.holder_id && d.holder_id) patch.holder_id = d.holder_id;
      if (d.purpose !== initial.purpose) patch.purpose = d.purpose;
      if (d.notes !== initial.notes) patch.notes = d.notes || null;
      if (Object.keys(patch).length) await api.updateFloat(f.id, patch);
    }, `Saved ${label}.`);
  }
  async function remove() {
    if (window.confirm(`Delete the float ${label}? Its cash given and returned go with it.`) && await run(() => api.deleteFloat(f.id), `Deleted ${label}.`)) onDeleted();
  }
  const setStatus = (status: 'open' | 'closed') => run(() => api.updateFloat(f.id, { status }), `${status === 'closed' ? 'Closed' : 'Reopened'} ${label}.`);
  const receipt = isManager || f.holder_id === me ? receiptForFloat(f, holder) : null;

  return (
    <aside data-pin-scope data-form-for={f.id} data-form-label={floatNumber(f)} className="card gap-2">
      <FormTitle onClose={onClose}>{label}</FormTitle>
      <p className="hint">
        Held by {holder ?? 'nobody'}. {money(Number(f.given))} given, {money(Number(f.spent))} in receipts, {money(Number(f.returned))} returned:{' '}
        <strong className="text-text">{money(onHand)} on hand</strong>.
        {!isOpen && f.closed_at && ` Closed on ${longDate(f.closed_at.slice(0, 10))}.`}
      </p>
      {isManager && (
        <div className="flex flex-wrap gap-2">
          {isOpen
            ? <button type="button" className="btn btn-secondary" disabled={changed || onHand !== 0} onClick={() => setStatus('closed')}
              title="Done with it: no more receipts or cash">Close float</button>
            : <button type="button" className="btn btn-secondary" disabled={changed} onClick={() => setStatus('open')}>Reopen float</button>}
          {isOpen && onHand !== 0 && <span className="hint self-center">{onHand > 0 ? `To close it, record the ${money(onHand)} returned, or add the missing receipts.` : `Receipts are ${money(-onHand)} over the cash given. Record a top-up (the holder was paid back) to close it.`}</span>}
          {changed && <span className="hint self-center">Save or undo your changes first.</span>}
        </div>
      )}
      <form className="flex flex-col gap-2" onSubmit={save}>
        <Section id="project.spending.float" title="Details" level="h4">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-x-4">
            <div className="label">Held by
              <SearchSelect label="Held by" value={draft.holder_id} disabled={disabled}
                choices={[...holders, ...(f.holder_id && !holders.some((h) => h.id === f.holder_id) ? [{ id: f.holder_id, name: holder ?? 'Someone' }] : [])]}
                onChange={(id) => setDraft({ ...draft, holder_id: id })} />
              {draft.holder_id && <OpenLink to={itemPath.teamMember(f.project_id, draft.holder_id)}>Open {nameOf.get(draft.holder_id) ?? 'them'} on the Team page</OpenLink>}
            </div>
            <label className="label">What it's for
              <input className="field" value={draft.purpose} maxLength={200} required disabled={disabled} onChange={(e) => setDraft({ ...draft, purpose: e.target.value })} />
            </label>
            <div className="label md:col-span-2">Notes
              {disabled
                ? <span className="font-normal"><NoteText text={draft.notes || '—'} /></span>
                : <NoteBox rows={2} label="Notes" value={draft.notes} maxLength={3000} placeholder="Where the cash and receipts are kept (type @ to mention)" onChange={(notes) => setDraft({ ...draft, notes })} />}
            </div>
          </div>
        </Section>
        {isManager && (
          <>
            <div className="flex gap-2">
              <button type="submit" className="btn flex-1 whitespace-nowrap md:flex-none" disabled={!changed} data-pin="2">Save float</button>
              <button type="button" className="btn btn-secondary" disabled={!changed} onClick={() => setDraft(initial)}>Undo changes</button>
            </div>
            {changed && <p className="hint">Unsaved changes.</p>}
          </>
        )}
      </form>
      <Section id="project.spending.float.cash" title="Cash given and returned" level="h4" summary={f.moves.length || undefined}>
        <CashMoves f={f} isManager={isManager} run={run} />
      </Section>
      <Section id="project.spending.float.receipts" title="Receipts" level="h4" summary={receipts.length || undefined}>
        {receipts.length
          ? (
            <ul className="flex flex-col gap-1">
              {receipts.map((x) => (
                <li key={x.id} className="flex min-w-0 flex-wrap gap-x-2">
                  <Link to={itemPath.expense(f.project_id, x.id)} className="min-w-0">{x.description}</Link>
                  <span className="text-muted">{shortDate(x.spent_on)}, {money(Number(x.amount))}, {labelOf(EXPENSE_STATUSES, x.status).toLowerCase()}</span>
                </li>
              ))}
            </ul>
          )
          : <p className="hint">None yet. Each receipt is an expense on this float.</p>}
        {receipt && <Link to={receipt} className="btn btn-secondary mt-2 sm:w-auto sm:self-start">Add a receipt</Link>}
        {!isOpen && <p className="hint mt-1">It's closed, so it takes no more receipts.</p>}
      </Section>
      {isAdmin && <ItemHistory companyId={companyId} kind="petty_cash_floats" id={f.id} refresh={f.updated_at} />}
      {isManager && (
        <button className="btn btn-danger sm:w-auto sm:self-start" onClick={remove} disabled={f.receipt_count > 0}
          title={f.receipt_count ? 'It has receipts. Close it instead.' : undefined}>Delete float</button>
      )}
    </aside>
  );
}

const MOVE_KINDS: { value: 'given' | 'returned'; label: string }[] = [
  { value: 'given', label: 'Cash given' },
  { value: 'returned', label: 'Cash returned' },
];

interface MoveRow { id: string; date: string; kind: string; amount: number; description: string }

/** The float's cash given and returned, oldest first: a table that saves as you go, and an add row. */
function CashMoves({ f, isManager, run }: { f: PettyCashFloat; isManager: boolean; run: Run }) {
  const [kind, setKind] = useState<'given' | 'returned'>('given');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [what, setWhat] = useState('');
  const edit = isManager && f.status === 'open';
  const rows = useMemo<MoveRow[]>(() => f.moves.map((m: PettyCashMove) => ({
    id: m.id, date: m.moved_on, kind: labelOf(MOVE_KINDS, m.kind), amount: Number(m.amount), description: m.description ?? '',
  })), [f.moves]);
  const options = useMemo(() => ({
    rowId: (r: MoveRow) => r.id,
    toolbar: false, groupPanel: false, statusBar: false, selection: null,
    emptyMessage: 'No cash given yet',
    columns: [
      ...(edit ? [{
        field: 'del', header: '', width: 52, pinned: 'left', filter: false, sortable: false, resizable: false,
        render: ({ data: r }: { data: MoveRow }) => (r ? `<button type="button" class="budget-icon budget-icon-danger" data-move-delete="${gridEsc(r.id)}" title="Delete this" aria-label="Delete ${gridEsc(r.kind)} ${gridEsc(money(r.amount))}">${TRASH_ICON}</button>` : ''),
      }] : []),
      { field: 'date', header: 'Date', type: 'date', width: 130, editable: edit },
      {
        field: 'kind', header: 'Cash', width: 150, editable: edit, editor: 'select', editorOptions: MOVE_KINDS.map((k) => k.label),
        render: ({ value }: { value: string }) => (edit ? gridDropdown(gridEsc(value)) : gridEsc(value)),
      },
      { field: 'amount', header: 'Amount', type: 'number', width: 120, format: (v: number) => money(v), parse: parseCell, inputMode: 'text', editable: edit },
      { field: 'description', header: 'Note', width: 240, editable: edit },
    ],
  }), [edit]);

  async function saveCell(ev: { data: MoveRow; column: string; newValue: unknown }) {
    const v = typeof ev.newValue === 'string' ? ev.newValue.trim() : ev.newValue;
    const text = typeof v === 'string' ? v : '';
    const patch: PettyCashMoveInput = {};
    switch (ev.column) {
      case 'date': if (!text) return; patch.moved_on = text.slice(0, 10); break;
      case 'kind': { const k = valueOf(MOVE_KINDS, text); if (!k) return; patch.kind = k; break; }
      case 'amount': { const n = typeof v === 'number' ? v : parseMoney(text); if (n == null || Number.isNaN(n) || n <= 0) return void run(async () => { throw new Error('Type an amount above zero.'); }); patch.amount = n; break; }
      case 'description': patch.description = text || null; break;
      default: return;
    }
    await run(() => api.updateFloatMove(ev.data.id, patch));
  }
  async function add(e: FormEvent) {
    e.preventDefault();
    const n = parseMoney(amount);
    if (n == null || Number.isNaN(n) || n <= 0) return void run(async () => { throw new Error('Type the amount, like 200.'); });
    if (await run(() => api.addFloatMove(f.id, { kind, amount: n, moved_on: date || today(), description: what.trim() || null }),
      `${kind === 'given' ? 'Gave' : 'Took back'} ${money(n)} on ${floatNumber(f)}.`)) {
      setAmount('');
      setWhat('');
    }
  }
  function onDown(ev: React.MouseEvent<HTMLDivElement>) {
    const del = (ev.target as HTMLElement).closest<HTMLElement>('[data-move-delete]');
    if (!del || ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const m = f.moves.find((x) => x.id === del.dataset.moveDelete);
    if (m && window.confirm(`Delete ${labelOf(MOVE_KINDS, m.kind).toLowerCase()} of ${money(Number(m.amount))} on ${shortDate(m.moved_on)}?`)) {
      void run(() => api.deleteFloatMove(m.id), 'Deleted.');
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {rows.length > 0 && (
        <div onMouseDownCapture={onDown} onClick={(e) => { if ((e.target as HTMLElement).closest('[data-move-delete]')) e.preventDefault(); }}>
          <LatticeGrid stateId="project.spending.float.cash" options={options} rows={rows} height={gridHeight(60, rows.length, 300)} on={{ cellValueChanged: saveCell }} />
        </div>
      )}
      {!rows.length && <p className="hint">No cash given yet.</p>}
      {edit && (
        <form className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1.4fr)_auto] lg:items-end" onSubmit={add}>
          <label className="label">Cash
            <select className="field" value={kind} onChange={(e) => setKind(e.target.value as 'given' | 'returned')}>
              {MOVE_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
            </select>
          </label>
          <label className="label">Amount
            <input className="field" placeholder="0.00" inputMode="text" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label className="label">Date
            <input className="field" type="date" value={date} required onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="label">Note (optional)
            <input className="field" placeholder="e.g. Top-up for this week's receipts" value={what} maxLength={200} onChange={(e) => setWhat(e.target.value)} />
          </label>
          <button type="submit" className="btn whitespace-nowrap sm:col-span-2 lg:col-span-1">Add</button>
        </form>
      )}
      {isManager && f.status === 'open' && <p className="hint">A top-up is more cash given, usually the amount of the receipts the holder turned in, so they're back to the full float.</p>}
    </div>
  );
}
