import { FormTitle } from './FormTitle';
import { usePageAdds } from '../lib/pageAdds';
import { goToAddForm } from './shell/PageFab';
import { useMemo, useState, type FormEvent } from 'react';
import { LatticeGrid, gridHeight } from './LatticeGrid';
import { ItemHistory } from './ItemHistory';
import { RenameForm } from './RenameForm';
import { Section } from './Section';
import { TableHint } from './TableHint';
import { api, type ProjectType } from '../lib/api';
import { errorText } from '../lib/format';
import { confirmDiscard } from '../lib/unsaved';
import { scrollToForm, useOpenFromLink } from '../lib/reveal';

interface TypeRow { id: string; name: string; projects: number }

const plural = (n: number) => `${n} project${n === 1 ? '' : 's'}`;

/**
 * The company's project types (Short, Feature, Commercial…), for admins: add, rename,
 * reorder (the order people see in the pick list) and delete. A link such as
 * /companies/<id>?open=<type id> (a project's type) opens that type's form.
 */
export function ProjectTypes({ companyId, types, reload }: { companyId: string; types: ProjectType[]; reload: () => Promise<void> }) {
  const [newName, setNewName] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  usePageAdds([{ key: 'project-type', label: 'New project type', menuLabel: 'Project type', sub: 'Such as Documentary', icon: 'label', order: 60, go: () => goToAddForm('company.projectTypes', 'new-project-type') }]);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setError(null);
    setNotice(null);
    try { await fn(); } catch (e) { setError(errorText(e)); await reload(); return false; }
    if (ok) setNotice(ok);
    await reload();
    return true;
  };

  const open = (id: string) => { setSelectedId(id); setReveal({ id, n: Date.now() }); scrollToForm(id); };
  useOpenFromLink((id) => types.some((t) => t.id === id), open);

  const rows = useMemo<TypeRow[]>(() => types.map(({ id, name, projects }) => ({ id, name, projects })), [types]);
  const options = useMemo(() => ({
    rowId: (r: TypeRow) => r.id,
    toolbar: false, groupPanel: false, statusBar: false,
    selection: 'single', rowClickSelection: true,
    // Drag the handle (or Alt + arrow keys) to change the order people see in the pick list.
    rowReorder: true,
    emptyMessage: 'No project types yet',
    columns: [
      { field: 'name', header: 'Project type', width: 220, editable: true, sortable: false },
      { field: 'projects', header: 'Projects', type: 'number', width: 110, sortable: false, filter: false },
    ],
  }), []);

  async function add(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name || !confirmDiscard()) return;
    let id = '';
    if (await run(async () => { id = (await api.createProjectType(companyId, name)).id; }, `Added the ${name} project type.`)) {
      setNewName('');
      open(id);
    }
  }

  async function reorder(e: { ids: string[]; toIndex: number }) {
    const ids = types.map((t) => t.id).filter((id) => !e.ids.includes(id));
    ids.splice(e.toIndex, 0, ...e.ids);
    const changes = ids.map((id, i) => ({ id, sort_order: i + 1 }))
      .filter(({ id, sort_order }) => types.find((t) => t.id === id)?.sort_order !== sort_order);
    await run(() => Promise.all(changes.map((c) => api.updateProjectType(c.id, { sort_order: c.sort_order }))));
  }

  const selected = types.find((t) => t.id === selectedId) ?? null;
  async function remove(t: ProjectType) {
    const msg = t.projects ? `Delete the ${t.name} project type? ${plural(t.projects)} will have no type.` : `Delete the ${t.name} project type?`;
    if (window.confirm(msg) && await run(() => api.deleteProjectType(t.id), `Deleted the ${t.name} project type.`)) setSelectedId(null);
  }

  return (
    <Section id="company.projectTypes" title="Project types" summary={types.length} defaultCollapsed bodyClassName="flex flex-col gap-2">
      <TableHint className="" more="Drag the handle on the left to change the order people see when they pick a type. Deleting a type leaves its projects with no type.">
        The types you pick from for each project. Double-tap (or double-click) a name to rename it, or select it to edit it below.
      </TableHint>
      <form id="new-project-type" className="form-row" onSubmit={add}>
        <input className="field" placeholder="New type, e.g. Documentary" aria-label="New project type" value={newName} maxLength={60} required
          onChange={(e) => setNewName(e.target.value)} />
        <button type="submit" className="btn btn-secondary" data-pin>Add type</button>
      </form>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
      <LatticeGrid stateId="company.projectTypes" options={options} rows={rows} reveal={reveal} height={gridHeight(80, rows.length, 320)}
        on={{
          selectionChanged: (r: TypeRow[]) => { const id = r[0]?.id ?? null; if (id !== selectedId && confirmDiscard()) setSelectedId(id); },
          cellValueChanged: (e: { data: TypeRow; newValue: unknown }) => {
            const v = String(e.newValue ?? '').trim();
            if (v) run(() => api.updateProjectType(e.data.id, { name: v })); else reload();
          },
          rowsReordered: reorder,
        }} />
      {selected && (
        <div className="card gap-2" data-form-for={selected.id} data-form-label={selected.name}>
          <FormTitle onClose={() => { if (confirmDiscard()) setSelectedId(null); }}>{selected.name}</FormTitle>
          <span className="hint">{selected.name}: used by {plural(selected.projects)}.</span>
          <RenameForm key={selected.id} label="Project type name" value={selected.name} maxLength={60}
            onSave={(name) => run(() => api.updateProjectType(selected.id, { name }), `Renamed to ${name}.`)} />
          <ItemHistory companyId={companyId} kind="project_types" id={selected.id} refresh={selected.name + selected.sort_order} />
          <button className="btn btn-danger sm:self-start" onClick={() => remove(selected)}>Delete type</button>
        </div>
      )}
    </Section>
  );
}
