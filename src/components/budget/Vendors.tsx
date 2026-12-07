import { FormTitle } from '../FormTitle';
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { FullScreenTable, editNewRow, useTableFullScreen } from '../FullScreenTable';
import { ItemHistory } from '../ItemHistory';
import { NewItemForm } from '../NewItemForm';
import { Icon } from '../Icon';
import { LatticeGrid, gridDropdown, gridHeight, gridMapLink } from '../LatticeGrid';
import { Section } from '../Section';
import { TableHint } from '../TableHint';
import { api, type Vendor, type VendorInput } from '../../lib/api';
import { emailProblem, formatPhone } from '../../lib/contact';
import { errorText } from '../../lib/format';
import { mapsLinkProps } from '../../lib/maps';
import { scrollToForm, useOpenFromLink } from '../../lib/reveal';
import { confirmDiscard, useFollowSaved, useUnsaved } from '../../lib/unsaved';
import { CardsOrTable, MoneyCards } from './MoneyCards';
import { CardSearch } from '../../components/CardSearch';
import { useCardSearch } from '../../lib/cardSearch';

type Run = (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;

interface VendorRow { id: string; name: string; supplies: string; contact: string; email: string; phone: string; address: string; w9: string; expenses: number }

/** The company's vendors: who gets paid, shared by every project. Budget managers change them. */
export function Vendors({ companyId, vendors, isManager, isAdmin, reload, intro }: {
  companyId: string; vendors: Vendor[]; isManager: boolean; isAdmin: boolean; reload: () => Promise<void>;
  /** More about vendors, behind More tips. */
  intro?: string;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Cards every visit; Table is the switch (a link that opens a vendor keeps cards).
  const [view, setView] = useState<'cards' | 'table'>('cards');
  const run: Run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try { await fn(); } catch (e) { setError(errorText(e)); await reload(); return false; }
    await reload();
    return true;
  };
  const gridRef = useRef<unknown>(null);
  // Full screen and Refresh, the standard for every major table; full screen's + adds a vendor to name in the row.
  const fs = useTableFullScreen('mp-vendors-full', {
    what: 'vendors', section: 'company.vendors', refresh: reload,
    enter: () => { if (!confirmDiscard()) return false; setSelectedId(null); },
    ...(isManager ? { add: { label: 'Add vendor', onAdd: () => void addInTable() } } : {}),
    keep: { selected: selectedIdRef.current, select: (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); } },
  });
  async function addInTable() {
    let id = '';
    if (await run(async () => { id = (await api.createVendor(companyId, { name: 'New vendor' })).id; })) editNewRow(() => gridRef.current, id, 'name');
  }
  // A vendor link (?open=<id>) opens its form.
  useOpenFromLink((id) => vendors.some((v) => v.id === id), (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); scrollToForm(id); });
  const rows = useMemo<VendorRow[]>(() => vendors.map((v) => ({
    id: v.id, name: v.name, supplies: v.supplies ?? '', address: v.address ?? '', contact: v.contact_name ?? '', email: v.email ?? '', phone: v.phone ?? '', w9: v.w9_collected ? 'Yes' : 'No', expenses: v.expense_count,
  })), [vendors]);
  const options = useMemo(() => ({
    rowId: (r: VendorRow) => r.id,
    toolbar: { quickFilter: true }, searchPlaceholder: 'Search vendors', groupPanel: false, statusBar: false,
    toolbarButtons: fs.toolbarButtons,
    selection: fs.full ? null : 'single', rowClickSelection: true,
    emptyMessage: 'No vendors yet',
    columns: [
      { field: 'name', header: 'Vendor', width: 200, editable: isManager, cellClass: 'font-semibold' },
      { field: 'supplies', header: 'Supplies', width: 170, editable: isManager, filter: 'set', headerTooltip: 'What they supply, such as Camera rental' },
      { field: 'contact', header: 'Contact', width: 160, editable: isManager },
      { field: 'phone', header: 'Phone', width: 140, editable: isManager },
      { field: 'email', header: 'Email', width: 200, editable: isManager },
      { field: 'address', header: 'Address', width: 240, editable: isManager },
      { field: 'map', header: 'Map', width: 100, filter: false, sortable: false, render: ({ data }: { data: VendorRow }) => (data?.address ? gridMapLink('Open map', data.address) : '') },
      {
        field: 'w9', header: 'W-9 on file', width: 130, editable: isManager, editor: 'select', editorOptions: ['Yes', 'No'],
        render: ({ value }: { value: string }) => {
          const chip = value ? `<span class="chip-status ${value === 'Yes' ? 'ok' : 'warn'}">${value === 'Yes' ? 'On file' : 'Needs W-9'}</span>` : '';
          return isManager ? gridDropdown(chip) : chip;
        },
        headerTooltip: 'A W-9 (or the local equivalent) is on file. The tax ID itself is never kept here',
      },
      { field: 'expenses', header: 'Expenses', type: 'number', width: 110, filter: false },
    ],
  }), [isManager, fs.toolbarButtons, fs.full]);

  async function saveCell(e: { data: VendorRow; column: string; newValue: unknown }) {
    const v = String(e.newValue ?? '').trim();
    const patch: VendorInput = {};
    switch (e.column) {
      case 'name': if (!v) { await reload(); return; } patch.name = v; break;
      case 'contact': patch.contact_name = v || null; break;
      case 'supplies': patch.supplies = v || null; break;
      case 'address': patch.address = v || null; break;
      case 'phone': patch.phone = v || null; break;
      case 'email': { const p = emailProblem(v); if (p) { setError(p); await reload(); return; } patch.email = v || null; break; }
      case 'w9': patch.w9_collected = v === 'Yes'; break;
      default: await reload(); return;
    }
    await run(() => api.updateVendor(e.data.id, patch));
  }

  // Add opens a blank form (no name box beside the table); Create saves it and opens its full form.
  const [adding, setAdding] = useState(false);
  function startAdd() {
    if (!confirmDiscard()) return;
    setSelectedId(null);
    setAdding(true);
    window.setTimeout(() => scrollToForm('new'), 50);
  }
  async function create(v: Record<string, string>) {
    const name = v.name.trim();
    const bad = v.email.trim() ? emailProblem(v.email.trim()) : null;
    let id = '';
    const ok = await run(async () => {
      if (bad) throw new Error(bad);
      id = (await api.createVendor(companyId, {
        name, supplies: v.supplies.trim() || null, contact_name: v.contact_name.trim() || null,
        phone: v.phone.trim() ? formatPhone(v.phone) : null, email: v.email.trim() || null, address: v.address.trim() || null,
      })).id;
    });
    if (ok) { setAdding(false); setSelectedId(id); setReveal({ id, n: Date.now() }); scrollToForm(id); }
    return !!ok;
  }

  const selected = vendors.find((v) => v.id === selectedId) ?? null;
  // The Cards view's search, shared with the table's: the row and the vendor itself.
  const vendorById = new Map(vendors.map((v) => [v.id, v]));
  const search = useCardSearch('company.vendors', rows, (r) => vendorById.get(r.id));
  return (
    <Section id="company.vendors" title="Vendors" summary={vendors.length || undefined} bodyClassName="flex flex-col gap-2" headless>
      {isManager && <button type="button" className="btn gap-2 !w-auto" data-fab="New vendor" onClick={startAdd}><Icon name="add" size={18} />New vendor</button>}
      {error && <p className="error">{error}</p>}
      {rows.length > 0 && !fs.full && <CardsOrTable label="Show vendors as" value={view} onChange={setView} />}
      {view === 'cards' && !fs.full && rows.length > 0 && (
        <CardSearch text={search.text} onChange={search.setText} shown={search.shown.length} total={rows.length} what="vendors" placeholder="Search vendors" />
      )}
      {view === 'cards' && !fs.full && search.shown.length > 0 && (
        <MoneyCards items={search.shown} resetKey={search.text} selectedId={selectedId} onOpen={(id) => { if (confirmDiscard()) { setAdding(false); setSelectedId(id); } }}
          render={(r) => (<>
            <span className="flex items-start gap-3">
              <span className="min-w-0 flex-1"><b>{r.name}</b><small>{[r.supplies, r.contact].filter(Boolean).join(' · ') || 'No details yet'}</small></span>
              <span className={`chip-status ${r.w9 === 'Yes' ? 'ok' : 'warn'}`}>{r.w9 === 'Yes' ? 'W-9 on file' : 'Needs W-9'}</span>
            </span>
            <span className="stats">
              {r.phone && <span className="inline-flex items-center gap-1"><Icon name="call" size={16} />{r.phone}</span>}
              {r.email && <span className="inline-flex min-w-0 items-center gap-1 break-all"><Icon name="mail" size={16} />{r.email}</span>}
              <span>{r.expenses ? `${r.expenses} expense${r.expenses === 1 ? '' : 's'}` : 'No expenses yet'}</span>
            </span>
          </>)} />
      )}
      {rows.length > 0 && !fs.full && view === 'table' && (
        <TableHint more={`${intro ? `${intro} ` : ''}Tap W-9 on file to pick Yes or No. Tap an address's map link to open it in your maps app. A vendor that's on an expense or purchase order can't be deleted.`}>
          {isManager ? 'Double-tap (or double-click) a cell to change it, or tap a vendor to open its form below.' : 'Tap a vendor to see its details below.'}
        </TableHint>
      )}
      {(view === 'table' || fs.full || !rows.length) && <FullScreenTable fs={fs} title="Vendors" summary={`${vendors.length} vendor${vendors.length === 1 ? '' : 's'}`} messages={error && <p className="error">{error}</p>}>
        {(t) => (
          <LatticeGrid stateId="company.vendors" searchKey="company.vendors" options={options} rows={rows} reveal={reveal} columnsTarget={t.columnsTarget} onReady={(g) => { gridRef.current = g; }}
            height={t.height ?? gridHeight(136, rows.length, 520)}
            on={{
              cellValueChanged: saveCell,
              selectionChanged: (r: VendorRow[]) => { const id = r[0]?.id ?? null; if (id !== selectedId && confirmDiscard()) setSelectedId(id); },
            }} />
        )}
      </FullScreenTable>}
      {adding && !selected && !fs.full && (
        <NewItemForm title="New vendor" createLabel="Create vendor" onClose={() => setAdding(false)} onCreate={create}
          fields={[
            { key: 'name', label: 'Name', required: true, placeholder: 'e.g. Camera House Rentals', maxLength: 120 },
            { key: 'supplies', label: 'Supplies', placeholder: 'e.g. Camera rental', maxLength: 120 },
            { key: 'contact_name', label: 'Contact', maxLength: 120 },
            { key: 'phone', label: 'Phone', type: 'tel', maxLength: 40 },
            { key: 'email', label: 'Email', type: 'email', maxLength: 200 },
            { key: 'address', label: 'Address', maxLength: 300 },
          ]} />
      )}
      {selected && !fs.full && <VendorPanel key={selected.id} vendor={selected} companyId={companyId} isManager={isManager} isAdmin={isAdmin} run={run} onDeleted={() => setSelectedId(null)} onClose={() => { if (confirmDiscard()) setSelectedId(null); }} />}
    </Section>
  );
}

function VendorPanel({ vendor: v, companyId, isManager, isAdmin, run, onDeleted, onClose }: {
  onClose: () => void;
  vendor: Vendor; companyId: string; isManager: boolean; isAdmin: boolean; run: Run; onDeleted: () => void;
}) {
  const initial = useMemo(() => ({
    name: v.name, supplies: v.supplies ?? '', contact_name: v.contact_name ?? '', phone: v.phone ?? '', email: v.email ?? '', address: v.address ?? '', w9: v.w9_collected ? 'yes' : 'no',
  }), [v]);
  type Draft = typeof initial;
  const [draft, setDraft] = useState(initial);
  const keys = Object.keys(initial) as (keyof Draft)[];
  const changed = keys.some((k) => draft[k].trim() !== initial[k].trim());
  useUnsaved(changed);
  useFollowSaved(initial, draft, () => setDraft(initial));
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });

  async function save(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      const name = draft.name.trim();
      if (!name) throw new Error('A vendor needs a name.');
      const problem = emailProblem(draft.email.trim());
      if (problem) throw new Error(problem);
      await api.updateVendor(v.id, {
        name, supplies: draft.supplies.trim() || null, address: draft.address.trim() || null, contact_name: draft.contact_name.trim() || null, phone: draft.phone.trim() ? formatPhone(draft.phone.trim()) : null,
        email: draft.email.trim() || null, w9_collected: draft.w9 === 'yes',
      });
    });
  }

  async function remove() {
    if (window.confirm(`Delete the vendor ${v.name}?`) && await run(() => api.deleteVendor(v.id))) onDeleted();
  }

  return (
    <aside data-pin-scope data-form-for={v.id} data-form-label={v.name} className="card gap-2">
      <FormTitle onClose={onClose}>{v.name}</FormTitle>
      <p className="hint">{v.expense_count ? `Paid on ${v.expense_count} ${v.expense_count === 1 ? 'expense' : 'expenses'}.` : 'Not paid on any expense yet.'}</p>
      <form className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-x-4" onSubmit={save}>
        <label className="label">Name
          <input className="field" value={draft.name} maxLength={120} required disabled={!isManager} onChange={set('name')} />
        </label>
        <label className="label">Supplies
          <input className="field" value={draft.supplies} maxLength={120} placeholder="e.g. Camera rental" disabled={!isManager} onChange={set('supplies')} />
        </label>
        <label className="label">Contact
          <input className="field" value={draft.contact_name} maxLength={120} disabled={!isManager} onChange={set('contact_name')} />
        </label>
        <label className="label">Phone
          <input className="field" type="tel" value={draft.phone} maxLength={30} disabled={!isManager} onChange={set('phone')} />
        </label>
        <label className="label">Email
          <input className="field" type="email" value={draft.email} maxLength={254} disabled={!isManager} onChange={set('email')} />
        </label>
        <label className="label md:col-span-2">Address
          <input className="field" value={draft.address} maxLength={300} disabled={!isManager} onChange={set('address')} />
          {v.address && <a className="text-sm font-normal" {...mapsLinkProps(v.address)}>Open in maps</a>}
        </label>
        <label className="label">W-9 on file
          <select className="field" value={draft.w9} disabled={!isManager} onChange={set('w9')}>
            <option value="no">No</option>
            <option value="yes">Yes</option>
          </select>
          <span className="hint font-normal">Only whether you have one. The tax ID itself is never kept here.</span>
        </label>
        {isManager && (
          <div className="flex gap-2 md:col-span-2">
            <button type="submit" className="btn flex-1 whitespace-nowrap md:flex-none" disabled={!changed} data-pin="2">Save vendor</button>
            <button type="button" className="btn btn-secondary" disabled={!changed} onClick={() => setDraft(initial)}>Undo changes</button>
          </div>
        )}
        {changed && <p className="hint md:col-span-2">Unsaved changes.</p>}
      </form>
      {isAdmin && <ItemHistory companyId={companyId} kind="vendors" id={v.id} refresh={v.updated_at} />}
      {isManager && <button className="btn btn-danger sm:w-auto sm:self-start" onClick={remove} disabled={v.expense_count > 0}
        title={v.expense_count ? 'It\'s on expenses. Pick another vendor on those first.' : undefined}>Delete vendor</button>}
    </aside>
  );
}
