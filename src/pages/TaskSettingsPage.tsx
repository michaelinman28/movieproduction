import { FormTitle } from '../components/FormTitle';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { TableHint } from '../components/TableHint';
import { Link, useParams } from 'react-router-dom';
import { RenameForm } from '../components/RenameForm';
import { confirmDiscard } from '../lib/unsaved';
import { scrollToForm, useOpenFromLink } from '../lib/reveal';
import { LatticeGrid, gridHeight } from '../components/LatticeGrid';
import { Section } from '../components/Section';
import { api, type Company, type TaskCategory, type TaskTag } from '../lib/api';
import { errorText } from '../lib/format';
import { CardSearch } from '../components/CardSearch';
import { useCardSearch } from '../lib/cardSearch';
import { CardsOrTable } from '../components/budget/MoneyCards';
import { Icon } from '../components/Icon';
import { useDragOrder } from '../lib/dragOrder';
import { usePageAdds } from '../lib/pageAdds';
import { goToAddForm } from '../components/shell/PageFab';

interface LabelRow { id: string; name: string; tasks: number; entries?: number }

const plural = (n: number) => `${n} task${n === 1 ? '' : 's'}`;
const entryPlural = (n: number) => `${n} journal ${n === 1 ? 'entry' : 'entries'}`;
/** "3 tasks and 2 journal entries", leaving out whichever is none. */
const tagUse = (t: TaskTag) => [t.tasks ? plural(t.tasks) : '', t.entries ? entryPlural(t.entries) : ''].filter(Boolean).join(' and ');

/**
 * Categories or tags as cards: name and how much uses it; tap a card to open its form. With
 * `onOrder` (admins, categories) each card has a handle to drag it to a new place in the order.
 */
function LabelCards({ rows, only, what, selectedId, onOpen, onOrder }: {
  /** While searching: the ones that match (the rest are hidden, and the order can't be changed). */
  only?: Set<string> | null;
  rows: LabelRow[]; what: string; selectedId: string | null; onOpen: (id: string) => void; onOrder?: (ids: string[]) => unknown;
}) {
  const { order, drag, listRef, handle } = useDragOrder(rows.map((r) => r.id), onOrder ?? (() => undefined));
  const byId = new Map(rows.map((r) => [r.id, r]));
  if (!rows.length) return <p className="hint">No {what} yet.</p>;
  return (
    <ol ref={listRef} className={`sched-cards ${onOrder ? '' : 'label-grid'}`} aria-label={onOrder ? `The ${what}, in order` : `The ${what}`}>
      {(onOrder ? order : rows.map((r) => r.id)).map((id) => {
        const r = byId.get(id);
        if (!r || (only && !only.has(id))) return null;
        const use = [r.tasks ? plural(r.tasks) : '', r.entries ? entryPlural(r.entries) : ''].filter(Boolean).join(' · ') || 'Not used yet';
        return (
          <li key={id} className={`card sched-card ${selectedId === id ? 'on' : ''} ${drag === id ? 'dragging' : ''}`}>
            {onOrder && !only && (
              <button type="button" className="sched-handle" {...handle(id)} aria-label={`Move ${r.name} (drag, or use the up and down arrow keys)`} title="Drag to move">
                <Icon name="drag_indicator" />
              </button>
            )}
            <button type="button" className="sched-body" aria-pressed={selectedId === id} onClick={() => onOpen(id)}>
              <span className="min-w-0 flex-1"><b className="block">{r.name}</b><small className="block text-muted">{use}</small></span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** Company task categories (admins set the list and its order) and task tags. */
export function TaskSettingsPage() {
  const { companyId = '' } = useParams();
  const [company, setCompany] = useState<Company | null>(null);
  const [categories, setCategories] = useState<TaskCategory[]>([]);
  const [tags, setTags] = useState<TaskTag[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newCategory, setNewCategory] = useState('');
  const [newTag, setNewTag] = useState('');
  const [selCat, setSelCat] = useState<string | null>(null);
  const [selTag, setSelTag] = useState<string | null>(null);
  const [revealCat, setRevealCat] = useState<{ id: string; n: number } | null>(null);
  const [revealTag, setRevealTag] = useState<{ id: string; n: number } | null>(null);
  // Cards every visit; Table is the switch.
  const [catView, setCatView] = useState<'cards' | 'table'>('cards');
  const [tagView, setTagView] = useState<'cards' | 'table'>('cards');

  const load = useCallback(async () => {
    try {
      const [c, cats, tg] = await Promise.all([api.company(companyId), api.taskCategories(companyId), api.taskTags(companyId)]);
      setCompany(c);
      setCategories(cats);
      setTags(tg);
    } catch (e) { setError(errorText(e)); }
    setLoaded(true);
  }, [companyId]);
  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setError(null);
    setNotice(null);
    try { await fn(); } catch (e) { setError(errorText(e)); await load(); return false; }
    if (ok) setNotice(ok);
    await load();
    return true;
  };

  const isAdmin = Boolean(company?.is_admin);
  const catRows = useMemo<LabelRow[]>(() => categories.map(({ id, name, tasks }) => ({ id, name, tasks })), [categories]);
  const tagRows = useMemo<LabelRow[]>(() => tags.map(({ id, name, tasks, entries }) => ({ id, name, tasks, entries: entries ?? 0 })), [tags]);
  // The cards' searches, shared with the tables'.
  const catSearch = useCardSearch('taskSettings.categories', catRows);
  const tagSearch = useCardSearch('taskSettings.tags', tagRows);

  const catOptions = useMemo(() => ({
    rowId: (r: LabelRow) => r.id,
    toolbar: { quickFilter: true }, searchPlaceholder: 'Search categories', groupPanel: false, statusBar: false,
    selection: 'single', rowClickSelection: true, readOnly: !isAdmin,
    // Drag the handle (or Alt + arrow keys) to change the order people see in the picker.
    rowReorder: isAdmin,
    emptyMessage: 'No categories yet',
    columns: [
      { field: 'name', header: 'Category', width: 240, flex: 1, minWidth: 180, editable: true, sortable: false },
      { field: 'tasks', header: 'Tasks', type: 'number', width: 90, sortable: false },
    ],
  }), [isAdmin]);

  const tagOptions = useMemo(() => ({
    rowId: (r: LabelRow) => r.id,
    toolbar: { quickFilter: true }, searchPlaceholder: 'Search tags', groupPanel: false, statusBar: false,
    selection: 'single', rowClickSelection: true, readOnly: !isAdmin,
    emptyMessage: 'No tags yet. People add them while tagging tasks and journal entries.',
    columns: [
      { field: 'name', header: 'Tag', width: 240, flex: 1, minWidth: 180, editable: true },
      { field: 'tasks', header: 'Tasks', type: 'number', width: 90 },
      { field: 'entries', header: 'Journal entries', type: 'number', width: 140 },
    ],
  }), [isAdmin]);

  async function addCategory(e: FormEvent) {
    e.preventDefault();
    const name = newCategory.trim();
    if (!name || !confirmDiscard()) return;
    let id = '';
    if (await run(async () => { id = (await api.createTaskCategory(companyId, name)).id; }, `Added the ${name} category.`)) {
      setNewCategory('');
      setSelCat(id); setRevealCat({ id, n: Date.now() }); scrollToForm(id);
    }
  }

  async function addTag(e: FormEvent) {
    e.preventDefault();
    const name = newTag.trim();
    if (!name || !confirmDiscard()) return;
    let id = '';
    if (await run(async () => { id = (await api.createTaskTag(companyId, name)).id; }, `Added the ${name} tag.`)) {
      setNewTag('');
      setSelTag(id); setRevealTag({ id, n: Date.now() }); scrollToForm(id);
    }
  }

  /** Save a new order of all the categories (from dragging a card). */
  async function orderCategories(ids: string[]) {
    const changes = ids.map((id, i) => ({ id, sort_order: i + 1 }))
      .filter(({ id, sort_order }) => categories.find((c) => c.id === id)?.sort_order !== sort_order);
    if (changes.length) await run(() => Promise.all(changes.map((c) => api.updateTaskCategory(c.id, { sort_order: c.sort_order }))));
  }

  async function reorder(e: { ids: string[]; toIndex: number }) {
    // Work out the new order and save the sort positions that changed.
    const ids = categories.map((c) => c.id).filter((id) => !e.ids.includes(id));
    ids.splice(e.toIndex, 0, ...e.ids);
    const changes = ids.map((id, i) => ({ id, sort_order: i + 1 }))
      .filter(({ id, sort_order }) => categories.find((c) => c.id === id)?.sort_order !== sort_order);
    await run(() => Promise.all(changes.map((c) => api.updateTaskCategory(c.id, { sort_order: c.sort_order }))));
  }

  // A link from elsewhere (?open=<id>, e.g. a task's category) opens that category or tag.
  useOpenFromLink((id) => categories.some((c) => c.id === id) || tags.some((t) => t.id === id), (id) => {
    if (categories.some((c) => c.id === id)) { setSelCat(id); setRevealCat({ id, n: Date.now() }); }
    else { setSelTag(id); setRevealTag({ id, n: Date.now() }); }
    scrollToForm(id);
  });

  const selectedCat = categories.find((c) => c.id === selCat) ?? null;
  const selectedTag = tags.find((t) => t.id === selTag) ?? null;

  async function deleteCategory(c: TaskCategory) {
    const msg = c.tasks ? `Delete ${c.name}? ${plural(c.tasks)} will have no category.` : `Delete ${c.name}?`;
    if (window.confirm(msg) && await run(() => api.deleteTaskCategory(c.id), `Deleted the ${c.name} category.`)) setSelCat(null);
  }
  async function deleteTag(t: TaskTag) {
    const msg = tagUse(t) ? `Delete the ${t.name} tag? It comes off ${tagUse(t)}.` : `Delete the ${t.name} tag?`;
    if (window.confirm(msg) && await run(() => api.deleteTaskTag(t.id), `Deleted the ${t.name} tag.`)) setSelTag(null);
  }

  // The floating Add asks which: a category (admins) or a tag (anyone).
  usePageAdds(!loaded || !company ? [] : [
    ...(isAdmin ? [{ key: 'category', label: 'New category', menuLabel: 'Category', sub: 'The one kind each task is, such as Locations', icon: 'category' as const, go: () => goToAddForm('settings.categories', 'new-task-category') }] : []),
    { key: 'tag', label: 'New tag', menuLabel: 'Tag', sub: 'A label a task can have any number of, such as night shoot', icon: 'label', go: () => goToAddForm('settings.tags', 'new-task-tag') },
  ]);

  if (!loaded) return <p className="text-muted">Loading…</p>;
  if (!company) return <p>{error ?? "That company doesn't exist or you don't have access."} <Link to="/">Back to your projects</Link></p>;

  return (
    <section className="flex flex-col gap-6">
      <header>
        <h1>Task settings</h1>
        <p className="page-sub mt-1">
          Categories and tags shared by every project at {company.name}: each task has one category and any number of tags.
        </p>
      </header>

      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}

      <div className="setup-cards">
        <Section id="settings.categories" title="Categories" summary={`${categories.length} categor${categories.length === 1 ? 'y' : 'ies'} · admins manage these`} bodyClassName="flex flex-col gap-2">
          {catRows.length > 0 && <CardsOrTable label="Show categories as" value={catView} onChange={setCatView} />}
          {isAdmin
            ? catView === 'cards'
              ? <p className="hint">Tap a category to rename or delete it. Drag the handle on the left to change the order people see.</p>
              : <TableHint className="" more="Drag the handle on the left to change the order people see.">Double-tap (or double-click) a name to rename it, or select it to edit it below.</TableHint>
            : <p className="hint">Only admins can change the categories.</p>}
          {catView === 'cards' && catRows.length > 0 && (
            <CardSearch text={catSearch.text} onChange={catSearch.setText} shown={catSearch.shown.length} total={catRows.length} what="categories" placeholder="Search categories" />
          )}
          {catView === 'cards' && (!catSearch.searching || catSearch.shown.length > 0) && (
            <LabelCards rows={catRows} only={catSearch.searching ? new Set(catSearch.shown.map((r) => r.id)) : null} what="categories" selectedId={isAdmin ? selCat : null}
              onOpen={(id) => { if (isAdmin && id !== selCat && confirmDiscard()) setSelCat(id); }}
              onOrder={isAdmin ? (ids) => orderCategories(ids) : undefined} />
          )}
          {catView === 'table' && <LatticeGrid stateId="taskSettings.categories" searchKey="taskSettings.categories" options={catOptions} rows={catRows} height={gridHeight(136, catRows.length, 480)} reveal={revealCat}
            on={{
              cellValueChanged: (e: { data: LabelRow; newValue: unknown }) =>
                run(() => api.updateTaskCategory(e.data.id, { name: String(e.newValue ?? '').trim() })),
              rowsReordered: reorder,
              selectionChanged: (rows: LabelRow[]) => setSelCat(rows[0]?.id ?? null),
            }} />}
          {isAdmin && (
            <form id="new-task-category" className="form-row" onSubmit={addCategory}>
              <input className="field" placeholder="New category, e.g. Stunts" value={newCategory} maxLength={60}
                onChange={(e) => setNewCategory(e.target.value)} required />
              <button type="submit" className="btn" data-pin>Add category</button>
            </form>
          )}
          {isAdmin && selectedCat && (
            <div className="card gap-2" data-form-for={selectedCat.id} data-form-label={selectedCat.name}>
              <FormTitle onClose={() => { if (confirmDiscard()) setSelCat(null); }}>{selectedCat.name}</FormTitle>
              <span className="hint">{selectedCat.name}: used by {plural(selectedCat.tasks)}.</span>
              <RenameForm key={selectedCat.id} label="Category name" value={selectedCat.name} maxLength={60}
                onSave={(name) => run(() => api.updateTaskCategory(selectedCat.id, { name }), `Renamed to ${name}.`)} />
              <button className="btn btn-danger sm:self-start" onClick={() => deleteCategory(selectedCat)}>Delete category</button>
            </div>
          )}
        </Section>

        <Section id="settings.tags" title="Tags" summary={`${tags.length} tag${tags.length === 1 ? '' : 's'} · anyone can add one while editing a task; admins rename or delete them here`} bodyClassName="flex flex-col gap-2">
          {tagRows.length > 0 && <CardsOrTable label="Show tags as" value={tagView} onChange={setTagView} />}
          {tagView === 'cards'
            ? <p className="hint">{isAdmin ? 'Tap a tag to rename or delete it.' : 'Type a new tag under the list to add it.'} A tag added while editing a task shows up here too.</p>
            : <TableHint className="" more="A tag added while editing a task shows up here too, with how many tasks and journal entries use it.">
                {isAdmin ? 'Double-tap (or double-click) a tag to rename it, or select it to rename or delete it below.' : 'Type a new tag under the table to add it.'}
              </TableHint>}
          {tagView === 'cards' && tagRows.length > 0 && (
            <CardSearch text={tagSearch.text} onChange={tagSearch.setText} shown={tagSearch.shown.length} total={tagRows.length} what="tags" placeholder="Search tags" />
          )}
          {tagView === 'cards' && (!tagSearch.searching || tagSearch.shown.length > 0) && (
            <LabelCards rows={tagRows} only={tagSearch.searching ? new Set(tagSearch.shown.map((r) => r.id)) : null} what="tags" selectedId={isAdmin ? selTag : null}
              onOpen={(id) => { if (isAdmin && id !== selTag && confirmDiscard()) setSelTag(id); }} />
          )}
          {tagView === 'table' && <LatticeGrid stateId="taskSettings.tags" searchKey="taskSettings.tags" options={tagOptions} rows={tagRows} height={gridHeight(136, tagRows.length, 480)} reveal={revealTag}
            on={{
              cellValueChanged: (e: { data: LabelRow; newValue: unknown }) =>
                run(() => api.updateTaskTag(e.data.id, String(e.newValue ?? '').trim())),
              selectionChanged: (rows: LabelRow[]) => setSelTag(rows[0]?.id ?? null),
            }} />}
          <form id="new-task-tag" className="form-row" onSubmit={addTag}>
            <input className="field" placeholder="New tag, e.g. night shoot" value={newTag} maxLength={40}
              onChange={(e) => setNewTag(e.target.value)} required />
            <button type="submit" className="btn btn-secondary" data-pin>Add tag</button>
          </form>
          {isAdmin && selectedTag && (
            <div className="card gap-2" data-form-for={selectedTag.id} data-form-label={selectedTag.name}>
              <FormTitle onClose={() => { if (confirmDiscard()) setSelTag(null); }}>{selectedTag.name}</FormTitle>
              <span className="hint">{selectedTag.name}: used by {tagUse(selectedTag) || plural(0)}.</span>
              <RenameForm key={selectedTag.id} label="Tag name" value={selectedTag.name} maxLength={40}
                onSave={(name) => run(() => api.updateTaskTag(selectedTag.id, name), `Renamed to ${name}.`)} />
              <button className="btn btn-danger sm:self-start" onClick={() => deleteTag(selectedTag)}>Delete tag</button>
            </div>
          )}
        </Section>
      </div>
    </section>
  );
}
