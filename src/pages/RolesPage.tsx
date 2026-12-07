import { FormTitle } from '../components/FormTitle';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { TableHint } from '../components/TableHint';
import { Link, useParams } from 'react-router-dom';
import { LatticeGrid, gridHeight } from '../components/LatticeGrid';
import { Section } from '../components/Section';
import { Segmented } from '../components/Segmented';
import { Icon } from '../components/Icon';
import { api, type Company, type RoleWithUsage } from '../lib/api';
import { errorText } from '../lib/format';
import { confirmDiscard, useUnsaved } from '../lib/unsaved';
import { scrollToForm } from '../lib/reveal';
import { CardSearch } from '../components/CardSearch';
import { useCardSearch } from '../lib/cardSearch';

const NEW_DEPT = '__new__';

interface RoleRow { id: string; name: string; department: string; description: string; people: number }

const toRow = (r: RoleWithUsage): RoleRow => ({
  id: r.id, name: r.name, department: r.department ?? '', description: r.description ?? '', people: r.people,
});

/**
 * The company's roles. Also shown inside a project's Team setup (`embedded`): there it's one
 * section, without its own page heading or floating button.
 */
export function RolesPage({ companyId: given, embedded = false }: { companyId?: string; embedded?: boolean } = {}) {
  const { companyId: fromPath = '' } = useParams();
  const companyId = given ?? fromPath;
  const [company, setCompany] = useState<Company | null>(null);
  const [roles, setRoles] = useState<RoleWithUsage[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState({ name: '', department: '', description: '' });
  // The department is picked from a list of the ones already in use, or typed in
  // when "New department…" is chosen.
  const [newDept, setNewDept] = useState(false);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);

  const load = useCallback(async () => {
    try {
      const [c, r] = await Promise.all([api.company(companyId), api.roles(companyId)]);
      setCompany(c);
      setRoles(r);
    } catch (e) { setError(errorText(e)); }
    setLoaded(true);
  }, [companyId]);

  useEffect(() => { load(); }, [load]);

  const isAdmin = Boolean(company?.is_admin);
  const custom = useMemo(() => roles.filter((r) => r.is_custom).map(toRow).sort((a, b) => a.name.localeCompare(b.name)), [roles]);
  const standard = useMemo(() => roles.filter((r) => !r.is_custom).map(toRow), [roles]);
  const departments = useMemo(() => [...new Set(roles.map((r) => r.department).filter(Boolean) as string[])].sort(), [roles]);

  const [adding, setAdding] = useState(false);
  // Cards (chips by department) or the custom and standard roles tables; every visit opens on the feed or cards (Michael, 2026-12-06).
  const [view, setViewState] = useState<'cards' | 'table'>('cards');
  const setView = (v: 'cards' | 'table') => { if (v !== view && !confirmDiscard()) return; setSelectedId(null); setViewState(v); };
  const OTHER = 'Other';
  // Departments in the order the standard roles list them, then any new ones, then Other.
  const groupsByDept = useMemo(() => {
    const order: string[] = [];
    const map = new Map<string, RoleWithUsage[]>();
    for (const r of roles) {
      const d = r.department || OTHER;
      if (!map.has(d)) { map.set(d, []); order.push(d); }
      map.get(d)!.push(r);
    }
    const sorted = order.filter((d) => d !== OTHER).sort((x, y) => {
      const sx = roles.findIndex((r) => !r.is_custom && r.department === x), sy = roles.findIndex((r) => !r.is_custom && r.department === y);
      return (sx < 0 ? 1e6 : sx) - (sy < 0 ? 1e6 : sy) || x.localeCompare(y);
    });
    if (map.has(OTHER)) sorted.push(OTHER);
    return sorted.map((d) => [d, map.get(d)!.sort((a, b) => Number(a.is_custom) - Number(b.is_custom))] as const);
  }, [roles]);
  function startAdd(dept: string) {
    if (!confirmDiscard()) return;
    setSelectedId(null);
    setNewDept(false);
    setDraft({ name: '', department: dept, description: '' });
    setAdding(true);
    window.setTimeout(() => { const el = document.getElementById('new-role-name'); el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 30);
  }
  function openRole(id: string) {
    if (id === selectedId || !confirmDiscard()) return;
    setAdding(false);
    setSelectedId(id);
    setReveal({ id, n: Date.now() });
    scrollToForm(id);
  }
  async function removeRole(id: string) {
    const r = roles.find((x) => x.id === id);
    if (!r) return;
    const n = r.people ?? 0;
    if (!window.confirm(n ? `Delete ${r.name}? ${n === 1 ? '1 person' : `${n} people`} will lose this role in the company and on its projects.` : `Delete ${r.name}?`)) return;
    setError(null);
    try {
      await api.deleteRole(id);
      setNotice(`Deleted ${r.name}.`);
      if (selectedId === id) setSelectedId(null);
      await load();
    } catch (err) { setError(errorText(err)); }
  }

  async function addRole(e: FormEvent) {
    e.preventDefault();
    if (!confirmDiscard()) return;
    setError(null);
    setNotice(null);
    try {
      const r = await api.createRole(companyId, {
        name: draft.name.trim(), department: draft.department.trim() || null, description: draft.description.trim() || null,
      });
      setNotice(`Added ${r.name}. Assign it to people from the company or project pages.`);
      setDraft({ name: '', department: '', description: '' });
      setNewDept(false);
      setAdding(false);
      await load();
      // Open the new role's form.
      setSelectedId(r.id);
      setReveal({ id: r.id, n: Date.now() });
      scrollToForm(r.id);
    } catch (err) { setError(errorText(err)); }
  }

  async function saveEdit(e: { data: RoleRow; column: string; newValue: unknown }) {
    if (!['name', 'department', 'description'].includes(e.column)) return;
    const value = typeof e.newValue === 'string' ? e.newValue.trim() : '';
    if (e.column === 'name' && !value) { setError('A role needs a name.'); return load(); }
    setError(null);
    setNotice(null);
    try {
      await api.updateRole(e.data.id, { [e.column]: value || null });
      setNotice('Saved.');
    } catch (err) { setError(errorText(err)); }
    await load(); // shows the saved value, or puts back the old one if saving failed
  }

  const selected = custom.find((r) => r.id === selectedId) ?? null;
  const [form, setForm] = useState({ name: '', department: '', description: '' });
  useEffect(() => {
    if (selected) setForm({ name: selected.name, department: selected.department, description: selected.description });
    // Reset the form only when a different role is selected, or after a save reloads it.
  }, [selected?.id, selected?.name, selected?.department, selected?.description]); // eslint-disable-line react-hooks/exhaustive-deps
  const formChanged = Boolean(selected) && (form.name.trim() !== selected!.name
    || form.department.trim() !== selected!.department || form.description.trim() !== selected!.description);
  useUnsaved(formChanged);
  async function saveForm(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setError(null);
    setNotice(null);
    try {
      await api.updateRole(selected.id, {
        name: form.name.trim(), department: form.department.trim() || null, description: form.description.trim() || null,
      });
      setNotice(`Saved ${form.name.trim()}.`);
    } catch (err) { setError(errorText(err)); }
    await load();
  }
  async function deleteRole() {
    if (!selected) return;
    const who = selected.people === 1 ? '1 person' : `${selected.people} people`;
    const msg = selected.people
      ? `Delete ${selected.name}? ${who} will lose this role in the company and on its projects.`
      : `Delete ${selected.name}?`;
    if (!window.confirm(msg)) return;
    setError(null);
    try {
      await api.deleteRole(selected.id);
      setNotice(`Deleted ${selected.name}.`);
      setSelectedId(null);
      await load();
    } catch (err) { setError(errorText(err)); }
  }

  const customOptions = useMemo(() => ({
    rowId: (r: RoleRow) => r.id,
    toolbar: {}, searchPlaceholder: 'Search custom roles', groupPanel: false, statusBar: false,
    selection: 'single', rowClickSelection: true, readOnly: !isAdmin,
    emptyMessage: isAdmin ? 'No custom roles yet. Tap New role to add one.' : 'This company has no custom roles',
    columns: [
      { field: 'name', header: 'Role', width: 220, editable: true },
      { field: 'department', header: 'Department', width: 160, editable: true, filter: 'set' },
      { field: 'description', header: 'Description', width: 320, editable: true, editor: 'textarea' },
      { field: 'people', header: 'People', type: 'number', width: 90 },
    ],
  }), [isAdmin]);

  const standardOptions = useMemo(() => ({
    rowId: (r: RoleRow) => r.id,
    toolbar: {}, searchPlaceholder: 'Search standard roles', groupPanel: false, statusBar: false, readOnly: true,
    columns: [
      { field: 'name', header: 'Role', width: 220 },
      { field: 'department', header: 'Department', width: 160, filter: 'set' },
      { field: 'description', header: 'Description', width: 320 },
      { field: 'people', header: 'People', type: 'number', width: 90 },
    ],
  }), []);

  // The cards' search, shared with both tables': a role's name, department and description.
  const search = useCardSearch('roles', roles, (r) => (r.is_custom ? 'custom' : 'standard'));
  const matched = new Set(search.shown.map((r) => r.id));

  if (!loaded) return <p className="text-muted">Loading…</p>;
  if (!company) return <p>{error ?? "That company doesn't exist or you don't have access."} <Link to="/">Back to your projects</Link></p>;

  const subline = `${standard.length} standard roles and ${custom.length} of your own · grouped by department${isAdmin ? '' : ' · admins add custom roles'}`;
  const body = (
    <>
      {!embedded && <header>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1>Roles</h1>
            <p className="page-sub mt-1">{subline}</p>
          </div>
          {isAdmin && <button type="button" className="btn gap-2 shrink-0 sm:w-auto" data-pin data-fab="New role" onClick={() => startAdd('')}><Icon name="add" size={18} />New role</button>}
        </div>
      </header>}

      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}

      <Segmented label="Show roles as" value={view} onChange={setView} className="self-start"
        options={[{ value: 'cards', label: 'Cards', icon: 'grid_view' }, { value: 'table', label: 'Table', icon: 'table_rows' }]} />

      {/* Every role, grouped by department, as chips (Material design). */}
      {view === 'cards' && roles.length > 0 && (
        <CardSearch text={search.text} onChange={search.setText} shown={search.shown.length} total={roles.length} what="roles" placeholder="Search roles" />
      )}
      {view === 'cards' && <div className="flex flex-col gap-3">
        {groupsByDept.map(([dept, all]) => {
          // While searching, only the groups with a match show, open, with just the matches.
          const list = search.searching ? all.filter((r) => matched.has(r.id)) : all;
          if (!list.length) return null;
          return (
          <Section key={dept} id={`roles.dept.${dept}`} level="h4" defaultCollapsed forceOpen={search.searching} title={dept} summary={`${list.length} ${list.length === 1 ? 'role' : 'roles'}`}>
            <div className="flex flex-wrap gap-2">
              {list.map((r) => r.is_custom ? (
                <span key={r.id} className={`chip role-chip-custom ${selectedId === r.id ? 'chip-on' : ''}`} title={r.description ?? undefined}>
                  <span>{r.name} <span className="text-muted">· custom</span></span>
                  {isAdmin && <>
                    <button type="button" className="role-chip-btn" aria-label={`Edit ${r.name}`} onClick={() => openRole(r.id)}><Icon name="edit" size={16} /></button>
                    <button type="button" className="role-chip-btn" aria-label={`Delete ${r.name}`} onClick={() => removeRole(r.id)}><Icon name="delete" size={16} /></button>
                  </>}
                </span>
              ) : (
                <span key={r.id} className="chip" title={r.description ?? undefined}>{r.name}</span>
              ))}
              {isAdmin && <button type="button" className="chip" onClick={() => startAdd(dept === OTHER ? '' : dept)}><Icon name="add" size={16} />Custom role</button>}
            </div>
          </Section>
          );
        })}
      </div>}

        {isAdmin && adding && (
          <form className="card form-row" onSubmit={addRole} id="new-role">
            <input id="new-role-name" className="field" placeholder="Role name, e.g. Drone Pilot" value={draft.name} maxLength={80}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })} required />
            <input className="field" placeholder="Description (optional)" aria-label="Description" value={draft.description} maxLength={500}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
            {newDept ? (
              <div className="flex gap-2">
                <input className="field" placeholder="New department name" value={draft.department} maxLength={60} autoFocus
                  aria-label="New department" onChange={(e) => setDraft({ ...draft, department: e.target.value })} />
                <button type="button" className="btn btn-secondary" onClick={() => { setNewDept(false); setDraft({ ...draft, department: '' }); }}>
                  Back to list
                </button>
              </div>
            ) : (
              <select className="field" aria-label="Department" value={draft.department}
                onChange={(e) => {
                  if (e.target.value === NEW_DEPT) { setNewDept(true); setDraft({ ...draft, department: '' }); }
                  else setDraft({ ...draft, department: e.target.value });
                }}>
                <option value="">No department</option>
                {departments.map((d) => <option key={d} value={d}>{d}</option>)}
                <option value={NEW_DEPT}>New department…</option>
              </select>
            )}
            <button type="submit" className="btn">Add role</button>
            <button type="button" className="btn btn-secondary" onClick={() => { setAdding(false); setDraft({ name: '', department: '', description: '' }); }}>Cancel</button>
          </form>
        )}
      {isAdmin && (selected ? (
            <aside data-pin-scope data-form-for={selected.id} data-form-label={selected.name} className="card gap-2">
              <FormTitle onClose={() => { if (confirmDiscard()) setSelectedId(null); }}>{selected.name}</FormTitle>
              <p className="hint">
                {selected.people ? `${selected.people === 1 ? '1 person holds' : `${selected.people} people hold`} this role.` : 'Nobody holds this role yet.'}
              </p>
              <form className="flex flex-col gap-2" onSubmit={saveForm}>
                <label className="label">Name
                  <input className="field" value={form.name} maxLength={80} required onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </label>
                <label className="label">Department
                  <input className="field" value={form.department} maxLength={60} list="role-departments"
                    onChange={(e) => setForm({ ...form, department: e.target.value })} />
                  <datalist id="role-departments">{departments.map((d) => <option key={d} value={d} />)}</datalist>
                </label>
                <label className="label">Description
                  <textarea className="field" rows={3} value={form.description} maxLength={500}
                    onChange={(e) => setForm({ ...form, description: e.target.value })} />
                </label>
                <div className="flex gap-2">
                  <button type="submit" className="btn flex-1 sm:flex-none" disabled={!formChanged} data-pin="2">Save</button>
                  <button type="button" className="btn btn-secondary" disabled={!formChanged} onClick={() => selected && setForm({ name: selected.name, department: selected.department, description: selected.description })}>Undo changes</button>
                </div>
                {formChanged && <p className="hint">Unsaved changes.</p>}
              </form>
              <button className="btn btn-danger" onClick={deleteRole}>Delete role</button>
            </aside>
      ) : null)}

      {view === 'table' && <>
      <Section id="roles.custom" title="Custom roles" summary={`${custom.length} of your own`}>
        {isAdmin && custom.length > 0 && (
          <TableHint>Double-tap (or double-click) a cell to rename a role or change its department or description. Select a role to delete it.</TableHint>
        )}
        {/* The form opens under the table, which keeps the full width. */}
        <div className="flex flex-col gap-4">
          <LatticeGrid stateId="roles.custom" searchKey="roles" options={customOptions} rows={custom} height={gridHeight(150, custom.length, 450)} reveal={reveal}
            on={{
              cellValueChanged: saveEdit,
              selectionChanged: (rows: RoleRow[]) => { const id = rows[0]?.id ?? null; if (id !== selectedId && confirmDiscard()) setSelectedId(id); },
            }} />
        </div>
      </Section>

      <Section id="roles.standard" title="Standard roles" summary={`${standard.length} built in`}>
        <LatticeGrid stateId="roles.standard" searchKey="roles" options={standardOptions} rows={standard} height={420} />
      </Section>
      </>}
    </>
  );
  if (embedded) {
    return (
      <Section id="team.setup.roles" title="Roles" summary={subline} bodyClassName="flex flex-col gap-6"
        actions={isAdmin ? <button type="button" className="btn gap-2 !w-auto" data-fab="New role" data-fab-menu="Role" onClick={() => startAdd('')}><Icon name="add" size={18} />New role</button> : undefined}>
        {body}
      </Section>
    );
  }
  return <section className="flex flex-col gap-6">{body}</section>;
}
