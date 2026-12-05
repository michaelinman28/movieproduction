import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useKeepSelection } from './FullScreenTable';
import { EmptyStart } from './EmptyStart';
import { Icon } from './Icon';
import { ItemJournal } from './ItemJournal';
import { LatticeGrid, gridDropdown, gridEsc, gridHeight } from './LatticeGrid';
import { Section } from './Section';
import { ItemHistory } from './ItemHistory';
import { TagPicker } from './TagPicker';
import { TaskNotes } from './Notes';
import { TaskSummaryBar } from './TaskSummaryBar';
import { TaskCalendar, isoDate } from './TaskCalendar';
import { TaskGantt, type GanttRow } from './TaskGantt';
import { FilterChips, Segmented } from './Segmented';
import { useQuickFilters, type FilterModel } from '../lib/quickFilters';
import { confirmDiscard, useUnsaved } from '../lib/unsaved';
import { scrollToForm, useOpenFromLink } from '../lib/reveal';
import { itemPath } from '../lib/links';
import { OpenLink } from './OpenLink';
import { useAuth } from '../lib/auth';
import { mapsLinkProps } from '../lib/maps';
import {
  api, refreshing, type DayPart, type Location, type ProjectMember, type Task, type TaskCategory, type TaskInput, type TaskPriority, type TaskStatus, type TaskTag,
} from '../lib/api';
import {
  DAY_PARTS, HALF_HOURS, TASK_PRIORITIES, TASK_STATUSES, displayName, dueWhen, errorText, startWhen, isOverdue, labelOf, timeLabel, valueOf,
} from '../lib/format';
import type { LatticeGridInstance } from '../vendor/lattice-grid/lattice-grid';
import { ItemMentions } from './ItemMentions';
import { FULL_ICON, MAIL_ICON, PLUS_ICON, REFRESH_ICON, TASKS_FULL_KEY, TRASH_ICON, useFullScreen } from '../lib/fullScreen';

interface TaskRow {
  id: string;
  path: string[];
  title: string;
  description: string;
  parent: string;
  status: string;
  priority: string;
  assignee: string;
  start: string;
  startWhen: string;
  due: string;
  when: string;
  subtasks: string;
  category: string;
  location: string;
  tags: string;
}

const UNASSIGNED = 'Unassigned';
/** 'YYYY-MM-DD' to e.g. 'Mon, Nov 23'. */
const dayName = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }); };

// How tasks are shown: the sub-task tree, a month calendar by due date, only the overdue tasks, a flat list grouped
// by a column, or only the tasks assigned to you.
const VIEWS = [
  { value: '', label: 'Sub-task tree' },
  { value: 'calendar', label: 'Calendar' },
  { value: 'assignee', label: 'Grouped by person' },
  { value: 'category', label: 'Grouped by category' },
  { value: 'location', label: 'Grouped by location' },
  { value: 'status', label: 'Grouped by status' },
  { value: 'priority', label: 'Grouped by priority' },
  { value: 'due', label: 'Grouped by due date' },
] as const;
const VIEW_KEY = 'mp-task-view';
// The quick filters above the table. Each one only sets the table's own column filters
// (Mine: Assigned to; Overdue: Due before today and Status not Done; Blocked: Status), so
// the column headers show what's filtered and can change it.
const QUICK = ['mine', 'overdue', 'blocked'] as const;
type Quick = typeof QUICK[number];
// A link may ask for a quick filter (?show=mine from the Overview's "All your tasks").
const readQuick = (): Quick | '' => {
  const asked = new URLSearchParams(window.location.search).get('show');
  return asked && QUICK.includes(asked as Quick) ? asked as Quick : '';
};
function quickModel(q: Quick | '', myName: string | undefined): FilterModel {
  const today = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const iso = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  if (q === 'mine') return { assignee: { type: 'set', values: [myName ?? '(nobody)'] } };
  if (q === 'blocked') return { status: { type: 'set', values: [labelOf(TASK_STATUSES, 'blocked')] } };
  if (q === 'overdue') return {
    due: { type: 'date', op: 'lt', value: iso },
    status: { type: 'set', values: TASK_STATUSES.filter((x) => x.value !== 'done').map((x) => x.label) },
  };
  return {};
}
// The calendar shows a month, or a Gantt chart of every task over time.
const CAL_MODE_KEY = 'mp-calendar-mode';
const readCalMode = (): 'month' | 'gantt' => { try { return localStorage.getItem(CAL_MODE_KEY) === 'gantt' ? 'gantt' : 'month'; } catch { return 'month'; } };
// A view that no longer exists (e.g. the old "Grouped by tags") falls back to the tree.
// A link may ask for a view (?show=mine from the Overview's "All your tasks").
const readView = () => {
  const asked = new URLSearchParams(window.location.search).get('show');
  if (asked && VIEWS.some((x) => x.value === asked)) return asked;
  if (asked && QUICK.includes(asked as Quick)) return '';
  try { const v = localStorage.getItem(VIEW_KEY) ?? ''; return VIEWS.some((x) => x.value === v) ? v : ''; } catch { return ''; }
};

// Columns edited by picking from a list (editor: 'select') show a caret and open with one click.
const dropdown = gridDropdown;
const esc = gridEsc;
const NO_CATEGORY = 'No category';
const TOP_LEVEL = 'Top level';
const NO_LOCATION = 'No location';
const ANY_TIME = 'Any time';
// Choices for the grid's Time cell: a part of the day, or a half hour.
const WHEN_OPTIONS = [ANY_TIME, ...DAY_PARTS.map((p) => p.label), ...HALF_HOURS.map(timeLabel)];

/** A Time cell choice back to the task fields. */
function parseWhen(label: string): Pick<TaskInput, 'due_part' | 'due_time'> {
  const part = DAY_PARTS.find((p) => p.label === label);
  if (part) return { due_part: part.value, due_time: null };
  const time = HALF_HOURS.find((t) => timeLabel(t) === label);
  return { due_part: null, due_time: time ?? null };
}
// Invisible character used to tell apart sibling tasks that share a title, since
// lattice-grid builds the tree from title paths.
const ZWSP = '​';

/** Children of each task (key '' = top level), siblings in display order. */
function childrenOf(tasks: Task[]) {
  const ids = new Set(tasks.map((t) => t.id));
  const map = new Map<string, Task[]>();
  for (const t of tasks) {
    const key = t.parent_id && ids.has(t.parent_id) ? t.parent_id : '';
    map.set(key, [...(map.get(key) ?? []), t]);
  }
  for (const list of map.values()) list.sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
  return map;
}

/** Ids of a task and everything below it. */
function subtree(id: string, kids: Map<string, Task[]>): Set<string> {
  const out = new Set<string>([id]);
  const walk = (pid: string) => { for (const c of kids.get(pid) ?? []) { out.add(c.id); walk(c.id); } };
  walk(id);
  return out;
}

const chip = (text: string, tone: string) => `<span class="task-chip task-chip-${tone}">${text}</span>`;
/** A person in a table cell: their initials in a circle, then their name. */
const personHtml = (name: string) => `<span class="cell-person"><i aria-hidden="true">${gridEsc(name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join(''))}</i>${gridEsc(name)}</span>`;

export function TaskTree({ projectId, projectName = 'Project', companyId, team, locations, canManage, onTasksChanged }: {
  projectId: string; projectName?: string; companyId: string; team: ProjectMember[];
  /** The project's locations, which a task can be assigned to. */
  locations: Location[];
  canManage: boolean;
  /** Called after tasks change, e.g. so location task counts can refresh. */
  onTasksChanged?: () => void;
}) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [categories, setCategories] = useState<TaskCategory[]>([]);
  const [tags, setTags] = useState<TaskTag[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Tasks ticked in the table, to email or copy a summary of.
  const [picked, setPicked] = useState<string[]>([]);
  const pickedRef = useRef<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // A task just added (or opened from the panel) is highlighted in the grid.
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  /** Selects a task, highlights it in the grid and shows its form. */
  function open(id: string) {
    // A task's form opens below the table, which full screen doesn't have.
    setFull(false);
    setSelectedId(id);
    setReveal({ id, n: Date.now() });
    scrollToForm(id);
  }
  const gridRef = useRef<LatticeGridInstance<TaskRow> | null>(null);

  // Full screen: just the table, filling the screen, edited in place (no forms), as on
  // the Budget and Spending pages. It stays on through a reload (kept for this browser tab).
  const { full: fullAsked, setFull, screenH } = useFullScreen(TASKS_FULL_KEY, 'full', 'project.tasks');
  const [columnsSlot, setColumnsSlot] = useState<HTMLElement | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const tableBoxRef = useRef<HTMLDivElement>(null);
  const [barH, setBarH] = useState(0);
  const [gridTop, setGridTop] = useState(0);
  const fullToggle = useRef<() => void>(() => {});
  const refreshRef = useRef<() => void>(() => {});
  const refreshBusy = useRef(false);
  const addRef = useRef<() => void>(() => {});
  const emailRef = useRef<() => void>(() => {});

  const load = useCallback(async () => {
    try {
      const [t, c, g] = await Promise.all([api.tasks(projectId), api.taskCategories(companyId), api.taskTags(companyId)]);
      setTasks(t);
      setCategories(c);
      setTags(g);
    } catch (e) { setError(errorText(e)); }
    setLoaded(true);
  }, [projectId, companyId]);
  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setError(null);
    setNotice(null);
    try { await fn(); } catch (e) { setError(errorText(e)); await load(); return false; }
    if (ok) setNotice(ok);
    await load();
    onTasksChanged?.();
    return true;
  };

  const people = useMemo(() => team.map((m) => ({ id: m.user_id, name: displayName(m.profile) }))
    .sort((a, b) => a.name.localeCompare(b.name)), [team]);
  const nameOf = useMemo(() => new Map(people.map((p) => [p.id, p.name])), [people]);
  const categoryName = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const tagName = useMemo(() => new Map(tags.map((t) => [t.id, t.name])), [tags]);
  const locationName = useMemo(() => new Map(locations.map((l) => [l.id, l.name])), [locations]);
  // Only the names matter to the grid; task counts changing shouldn't rebuild it.
  // Locations marked Not using aren't offered, except to a task already there.
  const locationList = locations.filter((l) => l.status !== 'not_using').map((l) => l.name).join('\n');
  const kids = useMemo(() => childrenOf(tasks), [tasks]);
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  // A unique label per task for the "Sub-task of" picker: tasks sharing a title get (2), (3)…
  const taskLabels = useMemo(() => {
    const seen = new Map<string, number>();
    return new Map([...tasks].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((t) => {
      const n = (seen.get(t.title) ?? 0) + 1;
      seen.set(t.title, n);
      return [t.id, n > 1 ? `${t.title} (${n})` : t.title];
    }));
  }, [tasks]);

  // Rows in tree order, each with its path of (made unique) titles.
  const rows = useMemo<TaskRow[]>(() => {
    const out: TaskRow[] = [];
    const walk = (pid: string, parentPath: string[]) => {
      const seen = new Map<string, number>();
      for (const t of kids.get(pid) ?? []) {
        const n = seen.get(t.title) ?? 0;
        seen.set(t.title, n + 1);
        const path = [...parentPath, t.title + ZWSP.repeat(n)];
        const sub = kids.get(t.id) ?? [];
        out.push({
          id: t.id, path, title: t.title,
          description: t.description ?? '',
          parent: t.parent_id ? taskLabels.get(t.parent_id) ?? '' : TOP_LEVEL,
          status: labelOf(TASK_STATUSES, t.status),
          priority: labelOf(TASK_PRIORITIES, t.priority),
          assignee: t.assignee_id ? nameOf.get(t.assignee_id) ?? 'Left the project' : UNASSIGNED,
          start: t.start_date ?? '',
          startWhen: startWhen(t),
          due: t.due_date ?? '',
          when: dueWhen(t),
          subtasks: sub.length ? `${sub.filter((s) => s.status === 'done').length} of ${sub.length} done` : '',
          category: t.category_id ? categoryName.get(t.category_id) ?? '' : '',
          location: t.location_id ? locationName.get(t.location_id) ?? '' : '',
          tags: t.tag_ids.map((id) => tagName.get(id)).filter(Boolean).sort().join(', '),
        });
        walk(t.id, path);
      }
    };
    walk('', []);
    return out;
  }, [kids, taskLabels, nameOf, categoryName, tagName, locationName]);

  const [view, setView] = useState<string>(readView);
  // The table view to go back to from the calendar or Gantt chart.
  const lastTableView = useRef(view === 'calendar' ? '' : view);
  const calendar = view === 'calendar';
  const [calMode, setCalModeState] = useState(readCalMode);
  const gantt = calendar && calMode === 'gantt';
  // Full screen is for the table; the calendar and Gantt chart show as usual.
  const full = fullAsked && !calendar;
  // Whatever was selected stays selected across full screen (see useKeepSelection).
  useKeepSelection(full, tableBoxRef, { selected: selectedId, select: (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); } });
  useEffect(() => { if (fullAsked && calendar) setFull(false); }, [fullAsked, calendar]); // eslint-disable-line react-hooks/exhaustive-deps
  function setCalMode(m: 'month' | 'gantt') {
    setCalModeState(m);
    try { localStorage.setItem(CAL_MODE_KEY, m); } catch { /* storage unavailable */ }
  }
  const me = useAuth().session?.user.id;
  const myName = me ? nameOf.get(me) : undefined;
  // The quick filters set the table's column filters (a link may ask for one).
  const quick = useQuickFilters(Object.fromEntries((['', ...QUICK] as const).map((q) => [q, quickModel(q, myName)])), readQuick());
  const mine = quick.value === 'mine';
  const overdue = quick.value === 'overdue';
  // The column the grid groups by ('' for none).
  const groupBy = calendar ? '' : view;
  // A flat list grouped by a column rather than the sub-task tree.
  const flat = !!groupBy;
  // The calendar's chosen day; tasks added while the calendar shows are due on it.
  const [day, setDay] = useState(() => isoDate(new Date()));
  /** Switching views closes the open task form (asking first if it has unsaved changes). */
  function changeView(v: string) {
    if (selectedId) {
      if (!confirmDiscard()) return;
      setSelectedId(null);
    }
    // Ticks belong to the list on screen, so a new view starts with none.
    setPicked([]);
    setSummaryAll(false);
    pickedRef.current = [];
    setView(v);
    if (v !== 'calendar') lastTableView.current = v;
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage unavailable */ }
  }

  const options = useMemo(() => {
    const overdueText = ({ value, text, data }: { value: string; text?: string; data: TaskRow }) => {
      const t = byIdRef.current.get(data.id);
      const shown = gridEsc(text ?? value);
      return value ? (t && isOverdue(t) ? `<span class="task-overdue">${shown}</span>` : shown) : '';
    };
    // A pick-list cell whose value is another item gets an open button to that item's page.
    const openTo = (data: TaskRow, key: 'assignee_id' | 'category_id' | 'location_id' | 'parent_id', name: string) => {
      const t = byIdRef.current.get(data.id);
      const id = t?.[key];
      if (!id) return null;
      if (key === 'assignee_id') return nameOf.has(id) ? { to: itemPath.teamMember(projectId, id), title: `Open ${name} on the Team page` } : null;
      if (key === 'category_id') return { to: itemPath.taskSetting(companyId, id), title: `Open the ${name} category` };
      if (key === 'location_id') return { to: itemPath.location(projectId, id), title: `Open ${name} on the Locations page` };
      return byIdRef.current.has(id) ? { to: itemPath.task(projectId, id), title: `Open ${name}` } : null;
    };
    const columns = [
      // Full screen has no forms, so a trash can at the left of each row deletes it.
      ...(full ? [{
        field: 'del', header: '', width: 52, pinned: 'left', filter: false, sortable: false, resizable: false, headerTooltip: 'Delete a task',
        render: ({ data: r }: { data: TaskRow }) => (r
          ? `<button type="button" class="budget-icon budget-icon-danger" data-task-delete="${gridEsc(r.id)}" title="Delete this task" aria-label="Delete ${gridEsc(r.title)}">${TRASH_ICON}</button>` : ''),
      }] : []),
      // In the tree the task's name is the tree column; a flat list needs its own.
      ...(flat ? [{ field: 'title', header: 'Task', width: window.innerWidth < 640 ? 170 : 240, editable: true }] : []),
      {
        field: 'status', header: 'Status', width: 130, editable: true, editor: 'select',
        editorOptions: TASK_STATUSES.map((s) => s.label),
        render: ({ value }: { value: string }) => dropdown(chip(value, valueOf(TASK_STATUSES, value) ?? 'todo')),
      },
      {
        field: 'assignee', header: 'Assigned to', width: 170, editable: true, editor: 'select',
        editorOptions: [UNASSIGNED, ...people.map((p) => p.name)],
        render: ({ value, data }: { value: string; data: TaskRow }) => dropdown(value === UNASSIGNED ? `<span class="text-muted">${esc(value)}</span>` : personHtml(value), openTo(data, 'assignee_id', value)),
      },
      { field: 'due', header: 'Due', type: 'date', width: 120, editable: true, render: overdueText },
      {
        field: 'category', header: 'Category', width: 150, editable: true, editor: 'select',
        editorOptions: [NO_CATEGORY, ...categories.map((c) => c.name)],
        render: ({ value, data }: { value: string; data: TaskRow }) => dropdown(value ? esc(value) : '<span class="text-muted">None</span>', value ? openTo(data, 'category_id', value) : null),
      },
      {
        field: 'priority', header: 'Priority', width: 115, editable: true, editor: 'select',
        editorOptions: TASK_PRIORITIES.map((s) => s.label),
        render: ({ value }: { value: string }) => dropdown(`<span class="task-pri-${valueOf(TASK_PRIORITIES, value) ?? 'medium'}">${esc(value)}</span>`),
      },
      {
        field: 'location', header: 'Location', width: 160, editable: true, editor: 'select',
        editorOptions: (d: TaskRow) => {
          const names = locationList.split('\n').filter(Boolean);
          return [NO_LOCATION, ...(d.location && !names.includes(d.location) ? [d.location] : []), ...names];
        },
        render: ({ value, data }: { value: string; data: TaskRow }) => dropdown(value ? esc(value) : '<span class="text-muted">None</span>', value ? openTo(data, 'location_id', value) : null),
      },
      { field: 'start', header: 'Start', type: 'date', width: 120, editable: true },
      {
        // A part of the day or a time on the start date.
        field: 'startWhen', header: 'Start time', width: 120, editor: 'select', editorOptions: WHEN_OPTIONS,
        editable: (d: TaskRow) => !!d.start,
        render: (a: { value: string; data: TaskRow }) => (a.data.start ? dropdown(esc(a.value || ANY_TIME)) : ''),
      },
      {
        // A part of the day or a time on the due date. More exact times are set in the task panel.
        field: 'when', header: 'Time', width: 120, editor: 'select', editorOptions: WHEN_OPTIONS,
        editable: (d: TaskRow) => !!d.due,
        render: (a: { value: string; data: TaskRow }) => (a.data.due ? dropdown(overdueText(a)) : ''),
      },
      {
        // Comma-separated; new names become new company tags.
        field: 'tags', header: 'Tags', width: 200, editable: true, filter: 'set', filterSplit: ',',
        tooltip: () => 'Separate tags with commas. New names are added as tags.',
      },
      { field: 'description', header: 'Description', width: 260, editable: true, editor: 'textarea' },
      {
        // Move a task under another one (not under itself or its own sub-tasks).
        // Filtered by typing part of a task name, not from a list (Michael's choice).
        field: 'parent', header: 'Sub-task of', width: 170, editable: true, editor: 'select', filter: 'text',
        editorOptions: (d: TaskRow) => {
          const below = subtree(d.id, kidsRef.current);
          return [TOP_LEVEL, ...[...labelsRef.current].filter(([id]) => !below.has(id)).map(([, label]) => label).sort()];
        },
        render: ({ value, data }: { value: string; data: TaskRow }) => dropdown(esc(value), openTo(data, 'parent_id', value)),
      },
      { field: 'subtasks', header: 'Sub-tasks', width: 120 },
    ];
    const common = {
      rowId: (r: TaskRow) => r.id,
      groupDefaultExpanded: -1,
      toolbar: { quickFilter: true },
      // Refresh and Full screen sit at the right of the table's toolbar, in normal and full screen alike;
      // full screen adds "+ Add task" before them (just + on phones), as every full screen table does.
      toolbarButtons: [
        {
          label: 'Email summary', title: 'Email or copy a summary of the ticked tasks (or of every task in the list when none is ticked)', className: 'tb-tonal',
          html: `${MAIL_ICON}<span class="fs-add-label">Email summary</span>`, onClick: () => emailRef.current(),
        },
        {
          label: 'Add task', title: 'Add task: a new row, then type its name in the table', className: 'budget-fs fs-add',
          html: `${PLUS_ICON}<span class="fs-add-label">Add task</span>`, onClick: () => addRef.current(),
        },
        { label: 'Refresh', title: 'Refresh: load the latest tasks, including changes other people made', className: 'budget-fs', html: REFRESH_ICON, onClick: () => refreshRef.current() },
        { label: 'Full screen', title: 'Full screen on or off (Esc leaves it)', className: 'budget-fs', html: FULL_ICON, onClick: () => fullToggle.current() },
      ],
      statusBar: false,
      // Tick boxes pick tasks to email or copy a summary of (ticking a parent ticks its
      // sub-tasks too). Opening a task's form still follows the focused cell.
      selection: 'multiple',
      emptyMessage: 'No tasks match these filters. Tap All to clear them.',
      columns,
    };
    return flat
      ? {
        ...common,
        // Grouped list: one group per value of the chosen column. More columns can be
        // dragged into the bar above the grid to group further (the overdue list too).
        groupBy: groupBy ? [groupBy] : [],
        groupPanel: true,
        groupColumnHeader: 'Group',
        groupColumnWidth: window.innerWidth < 640 ? 160 : 200,
      }
      : {
        ...common,
        treeData: true,
        getTreePath: (r: TaskRow) => r.path,
        treeColumnHeader: 'Task',
        // The tree column is the task's name, and edits it (a local lattice-grid option).
        treeColumnField: 'title',
        // Keep the pinned task column narrow enough on phones to leave room for the others.
        groupColumnWidth: window.innerWidth < 640 ? 190 : 260,
        groupPanel: false,
      };
  }, [people, categories, locationList, groupBy, flat, projectId, companyId, nameOf, full]);

  // The due-date renderer reads the latest tasks without rebuilding the grid.
  const byIdRef = useRef(byId);
  byIdRef.current = byId;
  // The Sub-task of picker reads the latest tasks the same way.
  const kidsRef = useRef(kids);
  kidsRef.current = kids;
  const labelsRef = useRef(taskLabels);
  labelsRef.current = taskLabels;

  /** Tag names (comma-separated) to tag ids, creating tags the company doesn't have yet. */
  async function tagIdsFor(text: string) {
    const names = [...new Set(text.split(',').map((n) => n.trim()).filter(Boolean))];
    const ids: string[] = [];
    for (const name of names) {
      const found = tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
      ids.push(found ? found.id : (await api.createTaskTag(companyId, name)).id);
    }
    return ids;
  }

  async function onCellChanged(e: { data: TaskRow; column: string; newValue: unknown }) {
    const v = e.newValue == null ? '' : String(e.newValue);
    if (e.column === 'tags') {
      await run(async () => api.updateTask(e.data.id, { tag_ids: await tagIdsFor(v) }));
      return;
    }
    if ((e.column === '__group' || e.column === 'title') && !v.trim()) { await load(); return; }
    const patch: TaskInput | null =
      e.column === '__group' || e.column === 'title' ? { title: v.trim() }
      : e.column === 'description' ? { description: v.trim() || null }
      : e.column === 'parent' ? { parent_id: v === TOP_LEVEL || !v ? null : [...taskLabels].find(([, l]) => l === v)?.[0] }
      : e.column === 'status' ? { status: valueOf(TASK_STATUSES, v) as TaskStatus | undefined }
      : e.column === 'priority' ? { priority: valueOf(TASK_PRIORITIES, v) as TaskPriority | undefined }
      : e.column === 'assignee' ? { assignee_id: v === UNASSIGNED || !v ? null : people.find((p) => p.name === v)?.id ?? null }
      // Clearing the date clears its time too.
      : e.column === 'due' ? (v ? { due_date: v } : { due_date: null, due_part: null, due_time: null })
      : e.column === 'when' ? parseWhen(v)
      // Clearing the start date clears its time too.
      : e.column === 'start' ? (v ? { start_date: v } : { start_date: null, start_part: null, start_time: null })
      : e.column === 'startWhen' ? (({ due_part, due_time }) => ({ start_part: due_part, start_time: due_time }))(parseWhen(v))
      : e.column === 'category' ? { category_id: v === NO_CATEGORY || !v ? null : categories.find((c) => c.name === v)?.id }
      : e.column === 'location' ? { location_id: v === NO_LOCATION || !v ? null : locations.find((l) => l.name === v)?.id }
      : null;
    if (!patch || Object.values(patch).some((x) => x === undefined)) { await load(); return; }
    await run(() => api.updateTask(e.data.id, patch));
  }

  // Selecting follows the focused cell, so parent tasks (tree groups) can be picked too.
  function onRange(r: { r1: number }) {
    // `display` is a lattice-grid internal that isn't in its type declarations.
    const g = gridRef.current as unknown as { display?: { node?: { data?: TaskRow } }[] } | null;
    const id: string | undefined = g?.display?.[r.r1]?.node?.data?.id;
    // Full screen has no form to open.
    if (full) return;
    // Moving to another task with unsaved changes in the panel asks first.
    if (id && id !== selectedId && confirmDiscard()) setSelectedId(id);
  }

  // Add opens a blank form (no name box above the table); Create saves it and opens its full form.
  const [adding, setAdding] = useState(false);
  function startAdd() {
    if (!confirmDiscard()) return;
    setFull(false);
    setSelectedId(null);
    setAdding(true);
    window.setTimeout(() => scrollToForm('new'), 50);
  }
  async function create(input: TaskInput & { title: string }) {
    let id = '';
    const ok = await run(async () => { id = (await api.createTask(projectId, input)).id; }, `Added "${input.title}".${overdue ? " It isn't overdue, so it won't show while the Overdue filter is on." : ''}`);
    if (ok) { setAdding(false); if (id) open(id); }
    return !!ok;
  }

  // Full screen adds a row named "New task" and starts typing its name in the table.
  async function addInTable() {
    let id = '';
    const meOnTeam = mine && !!me && people.some((p) => p.id === me);
    const input: TaskInput & { title: string } = { title: 'New task', ...(meOnTeam ? { assignee_id: me } : {}) };
    if (!await run(async () => { id = (await api.createTask(projectId, input)).id; },
      `Added a new task. Type its name, then fill in the rest of its row.${overdue ? " It isn't overdue, so it won't stay in the list while the Overdue filter is on." : ''}`)) return;
    setReveal({ id, n: Date.now() });
    // Wait for the table to show the new row, then edit its name. `display`, `visible`
    // and `startEdit` are lattice-grid internals.
    let tries = 0;
    const edit = () => {
      const now = gridRef.current;
      if (now && Object.keys(now.getFilterModel()).length) now.clearFilters();
      const g = now as unknown as { display?: { node?: { id?: unknown; data?: TaskRow } }[]; visible?: { id: string; special?: string }[]; startEdit?: (r: number, c: number) => boolean } | null;
      const r = g?.display?.findIndex((x) => x.node?.data?.id === id) ?? -1;
      const c = g?.visible?.findIndex((x) => x.id === 'title' || x.special === 'group') ?? -1;
      if (r >= 0 && c >= 0 && g?.startEdit?.(r, c) && document.activeElement?.classList.contains('lg-editor')) return;
      if (++tries < 15) setTimeout(edit, 100);
    };
    setTimeout(edit, 100);
  }
  // Full screen: the trash can on a row deletes it, with its sub-tasks (after asking).
  async function removeRow(id: string) {
    const t = byId.get(id);
    if (!t) return;
    const n = subtree(id, kids).size - 1;
    if (!window.confirm(n ? `Delete "${t.title}" and its ${n} sub-task${n === 1 ? '' : 's'}?` : `Delete "${t.title}"?`)) return;
    if (await run(() => api.deleteTask(id), `Deleted "${t.title}".`) && selectedId === id) setSelectedId(null);
  }
  function onTableDown(ev: React.MouseEvent<HTMLDivElement>) {
    const del = (ev.target as HTMLElement).closest<HTMLElement>('[data-task-delete]');
    if (!del || ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    void removeRow(del.dataset.taskDelete!);
  }
  function enterFull() {
    if (!confirmDiscard()) return;
    setSelectedId(null);
    setFull(true);
  }
  function exitFull() {
    setFull(false);
    setTimeout(() => tableBoxRef.current?.scrollIntoView({ block: 'nearest' }), 50);
  }
  fullToggle.current = () => (full ? exitFull() : enterFull());
  addRef.current = () => void addInTable();
  refreshRef.current = async () => {
    if (refreshBusy.current) return;
    refreshBusy.current = true;
    try { await refreshing(load); } finally { refreshBusy.current = false; }
  };
  useLayoutEffect(() => {
    if (!full) return;
    setBarH(barRef.current?.offsetHeight ?? 0);
    const box = tableBoxRef.current, g = box?.querySelector('.lg-root');
    if (box && g) setGridTop(Math.round(g.getBoundingClientRect().top - box.getBoundingClientRect().top));
  }, [full, screenH, error, notice, picked.length, groupBy]);

  /** Calendar: choosing another day closes the open task unless it's due that day. */
  function chooseDay(d: string) {
    if (d === day) return true;
    const sel = selectedId ? byId.get(selectedId) : null;
    // A task over several days stays open on any of its days.
    const first = sel?.start_date ?? sel?.due_date, last = sel?.due_date ?? sel?.start_date;
    if (sel && !(first && last && d >= first && d <= last)) {
      if (!confirmDiscard()) return false;
      setSelectedId(null);
    }
    setDay(d);
    return true;
  }
  /** Calendar: opens a task and moves the chosen day to its due date. */
  function openOnCalendar(id: string) {
    if (id !== selectedId && !confirmDiscard()) return;
    // The chosen day moves to the task's due date, unless the task already covers it.
    const t = byId.get(id);
    const first = t?.start_date ?? t?.due_date, last = t?.due_date ?? t?.start_date;
    if (last && !(first && day >= first && day <= last)) setDay(last);
    setSelectedId(id);
    scrollToForm(id);
  }

  /** Calendar and Gantt chart: a task dragged to other days. */
  function moveOnCalendar(id: string, to: { due_date?: string; start_date?: string }) {
    run(() => api.updateTask(id, to),
      to.start_date && to.due_date ? `Moved "${byId.get(id)?.title}" to ${dayName(to.start_date)} to ${dayName(to.due_date)}.` : `Moved "${byId.get(id)?.title}" to ${dayName((to.due_date ?? to.start_date)!)}.`);
  }
  // The Gantt chart lists every task in sub-task tree order.
  const ganttRows = useMemo<GanttRow[]>(() => rows.map((r) => ({ task: byId.get(r.id)!, depth: r.path.length - 1, kids: kids.get(r.id)?.length ?? 0 })).filter((r) => r.task), [rows, byId, kids]);

  // The overdue list shows only tasks past their due time.
  const overdueCount = tasks.filter(isOverdue).length;
  // Every task goes to the table; its column filters (set by the quick filters too) choose what shows.
  const shown = rows;

  // Group header rows take space too when the list is grouped.
  const groupCount = groupBy ? new Set(shown.map((r) => r[groupBy as keyof TaskRow] as string)).size : 0;
  const selected = selectedId ? byId.get(selectedId) ?? null : null;
  // A link from elsewhere (?open=<task>, e.g. from the Overview or a parent task's open
  // button) opens that task: on the calendar when it shows, otherwise in the list,
  // going back to the sub-task tree if the list on screen leaves the task out.
  useOpenFromLink((id) => byId.has(id), (id) => {
    if (calendar) { openOnCalendar(id); return; }
    if (!shown.some((r) => r.id === id)) changeView('');
    open(id);
  });
  const done = tasks.filter((t) => t.status === 'done').length;
  // Ticked tasks in tree order (rows), skipping any deleted since.
  // Email summary with nothing ticked summarises every task in the list on screen.
  const [summaryAll, setSummaryAll] = useState(false);
  const chosen = useMemo(() => {
    const set = new Set(picked);
    return (picked.length ? rows.filter((r) => set.has(r.id)) : summaryAll ? shown : []).map((r) => byId.get(r.id)!).filter(Boolean);
  }, [picked, rows, byId, summaryAll, shown]);
  emailRef.current = () => {
    setSummaryAll(true);
    window.setTimeout(() => document.querySelector('[aria-label="Send a summary of the ticked tasks"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  };
  const summaryCtx = useMemo(() => ({
    projectName, projectId, all: tasks, locations,
    people: new Map(team.map((m) => [m.user_id, { name: displayName(m.profile), email: m.profile.email }])),
    categories: categoryName, tags: tagName,
  }), [projectName, projectId, tasks, locations, team, categoryName, tagName]);

  return (
    <Section id="project.tasks" title="Tasks" summary={tasks.length ? `${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'} · ${overdueCount} overdue · ${done} done` : undefined}
      actions={<>
        <Segmented label="How to show tasks" value={calendar ? (gantt ? 'gantt' : 'calendar') : 'table'}
          options={[{ value: 'table', label: 'Table', icon: 'table_rows' }, { value: 'calendar', label: 'Calendar', icon: 'calendar_month' }, { value: 'gantt', label: 'Gantt', icon: 'view_timeline' }]}
          onChange={(v) => {
            if (v === 'table') changeView(lastTableView.current);
            else { setCalMode(v === 'gantt' ? 'gantt' : 'month'); if (!calendar) changeView('calendar'); }
          }} />
        <button type="button" className="btn gap-2 !w-auto" data-fab="New task" data-fab-icon="add_task" onClick={startAdd}><Icon name="add" size={18} />New task</button>
      </>}>
      <div className="flex flex-col gap-3">
        {!calendar && (
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <FilterChips label="Quick filters" value={quick.value ?? 'custom'}
              options={[{ value: '', label: 'All' }, { value: 'mine', label: 'Mine' }, { value: 'overdue', label: 'Overdue' }, { value: 'blocked', label: 'Blocked' }]}
              onChange={quick.pick} />
            <label className="label sm:ml-auto sm:flex-row sm:items-center sm:gap-2">Group by
              <select className="field sm:w-auto" value={groupBy} onChange={(e) => changeView(e.target.value)} aria-label="Group tasks by">
                <option value="">Sub-tasks (tree)</option>
                {VIEWS.filter((v) => v.label.startsWith('Grouped by')).map((v) => <option key={v.value} value={v.value}>{v.label.replace('Grouped by ', '')[0].toUpperCase() + v.label.replace('Grouped by ', '').slice(1)}</option>)}
              </select>
            </label>
          </div>
        )}
        {groupBy && <span className="hint">Drag more column headers into the bar above the grid to group further.</span>}
        {mine && <span className="hint">Filtered on Assigned to. Tasks you add now are assigned to you.</span>}
        {overdue && <span className="hint">Filtered on Due (before today) and Status (not Done).</span>}
      </div>
      {!full && error && <p className="error">{error}</p>}
      {!full && notice && <p className="notice">{notice}</p>}
      {!calendar && !full && loaded && chosen.length > 0 && (
        <TaskSummaryBar chosen={chosen} ctx={summaryCtx} all={!picked.length} onClear={() => { setSummaryAll(false); (gridRef.current as unknown as { deselectAll?: () => void } | null)?.deselectAll?.(); }} />
      )}
      {loaded && !tasks.length && !full && (
        <EmptyStart title="No tasks yet" help="project/tasks" helpLabel="How tasks work">
          <p>Everything that needs doing before, during and after the shoot, each with who's on it and when it's due. Break big jobs into sub-tasks, and see them on a Calendar or Gantt chart with the buttons above.</p>
          <p>Tap <strong>New task</strong> at the bottom right to fill in the first one. People see the tasks assigned to them on the Overview, under For you.</p>
        </EmptyStart>
      )}
      {/* The task's form opens under the table or calendar, which keeps the full width. */}
      <div className="flex flex-col gap-4">
        {!loaded ? <p className="text-muted">Loading tasks…</p> : calendar ? (
          <div className="flex min-w-0 flex-col gap-2">
            {gantt ? (
              <TaskGantt rows={ganttRows} selectedId={selectedId} day={day} onDay={chooseDay} nameOf={nameOf}
                onOpen={openOnCalendar} onMove={moveOnCalendar} />
            ) : (
              <TaskCalendar tasks={tasks} selectedId={selectedId} day={day} onDay={chooseDay} nameOf={nameOf}
                onOpen={openOnCalendar} onMove={moveOnCalendar} />
            )}
          </div>
        ) : (
          <div className={full ? 'budget-full fixed inset-0 z-30 flex flex-col bg-bg' : 'contents'} role={full ? 'dialog' : undefined}
            aria-modal={full || undefined} aria-label={full ? 'Tasks, full screen' : undefined}>
          {full && (
            <div ref={barRef} className="flex flex-col gap-2 border-b border-line bg-surface px-3 py-2 sm:px-4">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <p className="min-w-0 flex-1 truncate font-semibold">Tasks <span className="hidden font-normal text-muted sm:inline">{tasks.length ? `· ${done} of ${tasks.length} done` : ''}</span></p>
                {/* On phones Show takes its own row under the title and Columns. */}
                <select className="field order-last w-full sm:order-none sm:w-auto sm:max-w-[40%]" value={view} onChange={(e) => changeView(e.target.value)} aria-label="How to show tasks">
                  {VIEWS.filter((v) => v.value !== 'calendar').map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
                </select>
                <span ref={setColumnsSlot} className="shrink-0" />
              </div>
              {error && <p className="error">{error}</p>}
              {notice && <p className="notice">{notice}</p>}
              {chosen.length > 0 && <TaskSummaryBar chosen={chosen} ctx={summaryCtx} onClear={() => (gridRef.current as unknown as { deselectAll?: () => void } | null)?.deselectAll?.()} />}
            </div>
          )}
          <div ref={tableBoxRef} className={full ? 'min-h-0 flex-1 p-2 sm:p-3' : ''} onMouseDownCapture={onTableDown}
            onClick={(e) => { if ((e.target as HTMLElement).closest('[data-task-delete]')) e.preventDefault(); }}>
          <LatticeGrid
            stateId="project.tasks"
            options={options}
            rows={shown}
            columnsTarget={full ? columnsSlot : null}
            height={full ? Math.max(240, screenH - barH - gridTop - 12) : gridHeight(160 + (flat ? 44 : 0), shown.length + groupCount, 640)}
            on={{ filterChanged: quick.onFilterChanged, cellValueChanged: onCellChanged, rangeChanged: onRange, selectionChanged: (r: TaskRow[]) => { pickedRef.current = r.map((x) => x.id); setPicked(pickedRef.current); } }}
            reveal={reveal}
            onReady={(g) => {
              gridRef.current = g;
              quick.onReady(g);
              // A rebuilt grid (e.g. after the team changes) keeps the ticks.
              // `selected` and `_render*` are lattice-grid internals.
              const gi = g as unknown as { selected?: Set<string>; _renderHeader?: () => void; _renderRows?: () => void };
              if (pickedRef.current.length && gi.selected) {
                for (const id of pickedRef.current) gi.selected.add(id);
                gi._renderHeader?.(); gi._renderRows?.();
              }
            }}
          />
          </div>
          </div>
        )}
        {adding && !selected && !full && (
          <TaskPanel
            key="new"
            task={null}
            defaults={{ assignee: mine && me && people.some((p) => p.id === me) ? me : '', dueDate: calendar ? day : '' }}
            projectId={projectId}
            tasks={tasks}
            kids={kids}
            canManage={canManage}
            people={people}
            companyId={companyId}
            categories={categories}
            locations={locations}
            tags={tags}
            run={run}
            onDeleted={() => setAdding(false)}
            onClose={() => setAdding(false)}
            onAdded={(id) => open(id)}
            onCreate={create}
          />
        )}
        {selected && !full && (
          <TaskPanel
            key={selected.id}
            task={selected}
            projectId={projectId}
            tasks={tasks}
            kids={kids}
            canManage={canManage}
            people={people}
            companyId={companyId}
            categories={categories}
            locations={locations}
            tags={tags}
            run={run}
            onDeleted={() => setSelectedId(null)}
            onClose={() => { if (confirmDiscard()) setSelectedId(null); }}
            onAdded={(id) => { if (confirmDiscard()) open(id); }}
          />
        )}
      </div>
    </Section>
  );
}

/** A new task's starting values (the blank form). */
export interface TaskDefaults { assignee?: string; dueDate?: string }

function TaskPanel({ task, defaults, projectId, companyId, tasks, kids, categories, locations, tags, people, canManage, run, onDeleted, onAdded, onClose, onCreate }: {
  onClose: () => void;
  /** The task to edit, or null for a new one (Create instead of Save, no lists until it exists). */
  task: Task | null; defaults?: TaskDefaults;
  projectId: string; companyId: string; tasks: Task[]; kids: Map<string, Task[]>;
  categories: TaskCategory[]; locations: Location[]; tags: TaskTag[]; people: { id: string; name: string }[]; canManage: boolean;
  run: (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;
  onDeleted: () => void; onAdded: (id: string) => void;
  /** New task: creates it from every field; resolves to whether it worked. */
  onCreate?: (input: TaskInput & { title: string }) => Promise<boolean>;
}) {
  const isNew = !task;
  // Every field here is held until Save (the table saves each cell as it changes).
  const fromTask = (t: Task | null) => (t ? {
    title: t.title, description: t.description ?? '', dueDate: t.due_date ?? '',
    startDate: t.start_date ?? '', startWhen: t.start_part ?? (t.start_time ? 'time' : 'any'), startTime: t.start_time?.slice(0, 5) ?? '',
    // 'any', a part of the day, or 'time' for an exact time.
    when: t.due_part ?? (t.due_time ? 'time' : 'any'), dueTime: t.due_time?.slice(0, 5) ?? '',
    status: t.status, priority: t.priority, assignee: t.assignee_id ?? '', location: t.location_id ?? '',
    category: t.category_id ?? '', tags: t.tag_ids, parent: t.parent_id ?? '',
  } : {
    title: '', description: '', dueDate: defaults?.dueDate ?? '', startDate: '', startWhen: 'any', startTime: '', when: 'any', dueTime: '',
    status: 'todo' as TaskStatus, priority: 'medium' as TaskPriority, assignee: defaults?.assignee ?? '', location: '', category: '', tags: [] as string[], parent: '',
  });
  type Draft = ReturnType<typeof fromTask>;
  // `base` is what the form started from; Save sends only the fields that differ from it,
  // so a change made meanwhile in the table to another field isn't overwritten.
  const [base, setBase] = useState<Draft>(() => fromTask(task));
  const [draft, setDraft] = useState<Draft>(base);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const [subTitle, setSubTitle] = useState('');
  const below = useMemo(() => (task ? subtree(task.id, kids) : new Set<string>()), [task, kids]);
  const children = task ? kids.get(task.id) ?? [] : [];
  const parents = tasks.filter((t) => !below.has(t.id)).sort((a, b) => a.title.localeCompare(b.title));

  const dueOf = (d: Draft): Pick<TaskInput, 'due_date' | 'due_part' | 'due_time'> => !d.dueDate
    ? { due_date: null, due_part: null, due_time: null }
    : { due_date: d.dueDate, due_part: d.when === 'any' || d.when === 'time' ? null : d.when as DayPart, due_time: d.when === 'time' && d.dueTime ? d.dueTime : null };
  const startOf = (d: Draft): Pick<TaskInput, 'start_date' | 'start_part' | 'start_time'> => !d.startDate
    ? { start_date: null, start_part: null, start_time: null }
    : { start_date: d.startDate, start_part: d.startWhen === 'any' || d.startWhen === 'time' ? null : d.startWhen as DayPart, start_time: d.startWhen === 'time' && d.startTime ? d.startTime : null };
  const sameTags = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
  function patchOf(d: Draft): TaskInput {
    const p: TaskInput = {};
    if (d.title.trim() !== base.title) p.title = d.title.trim();
    if (d.description.trim() !== base.description) p.description = d.description.trim() || null;
    if (d.startDate !== base.startDate || d.startWhen !== base.startWhen || d.startTime !== base.startTime) Object.assign(p, startOf(d));
    if (d.dueDate !== base.dueDate || d.when !== base.when || d.dueTime !== base.dueTime) Object.assign(p, dueOf(d));
    if (d.status !== base.status) p.status = d.status;
    if (d.priority !== base.priority) p.priority = d.priority;
    if (d.assignee !== base.assignee) p.assignee_id = d.assignee || null;
    if (d.location !== base.location) p.location_id = d.location || null;
    if (d.category !== base.category) p.category_id = d.category || null;
    if (!sameTags(d.tags, base.tags)) p.tag_ids = d.tags;
    if (d.parent !== base.parent) p.parent_id = d.parent || null;
    return p;
  }
  const changes = patchOf(draft);
  const changed = Object.keys(changes).length > 0;
  useUnsaved(changed);

  // When the task changes elsewhere (the table, a reload) and nothing here is unsaved,
  // show the new values.
  useEffect(() => {
    if (task && !changed) { const f = fromTask(task); setBase(f); setDraft(f); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!task) {
      if (!draft.title.trim() || !onCreate) return;
      await onCreate({
        title: draft.title.trim(), description: draft.description.trim() || null, status: draft.status, priority: draft.priority,
        assignee_id: draft.assignee || null, location_id: draft.location || null, category_id: draft.category || null,
        tag_ids: draft.tags, parent_id: draft.parent || null, ...startOf(draft), ...dueOf(draft),
      });
      return;
    }
    if (!changed) return;
    if (await run(() => api.updateTask(task.id, changes), 'Task saved.')) {
      const f = { ...draft, title: draft.title.trim(), description: draft.description.trim() };
      setBase(f);
      setDraft(f);
    }
  }
  function discard() { setDraft(base); }

  async function addSub(e: FormEvent) {
    e.preventDefault();
    const t = subTitle.trim();
    if (!t || !task) return;
    let id = '';
    if (await run(async () => { id = (await api.createTask(projectId, { title: t, parent_id: task.id })).id; }, `Added "${t}" under "${task.title}".`)) {
      setSubTitle('');
      if (id) onAdded(id);
    }
  }
  async function createTag(name: string) {
    // A new tag is added to the company's list straight away; it goes on this task when you save.
    let made: TaskTag | null = null;
    await run(async () => { made = await api.createTaskTag(companyId, name); });
    return made;
  }

  async function remove() {
    if (!task) return;
    const n = below.size - 1;
    const msg = n ? `Delete "${task.title}" and its ${n} sub-task${n === 1 ? '' : 's'}?` : `Delete "${task.title}"?`;
    if (!window.confirm(msg)) return;
    if (await run(() => api.deleteTask(task.id), `Deleted "${task.title}".`)) onDeleted();
  }
  const close = () => { if (isNew && changed && !confirmDiscard()) return; onClose(); };
  const catName = categories.find((c) => c.id === (task?.category_id ?? ''))?.name;
  const canSave = isNew ? !!draft.title.trim() : changed;
  const who = people.find((p) => p.id === draft.assignee);
  const at = locations.find((l) => l.id === draft.location);
  const cat = categories.find((c) => c.id === draft.category);
  const up = tasks.find((t) => t.id === draft.parent);
  const whenSelect = (value: string, onChange: (v: string) => void, label: string, disabled = false) => (
    <label className="label min-w-0">{label}
      <select className="field" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        <option value="any">{ANY_TIME}</option>
        {DAY_PARTS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        <option value="time">Exact time</option>
      </select>
    </label>
  );
  return (
    <aside data-pin-scope data-form-for={task?.id ?? 'new'} data-form-label={task ? task.title : 'New task'} className="item-form">
      <div className="item-form-head">
        <div className="min-w-0 flex-1">
          <h3 className="m-0 truncate text-xl font-semibold">{task ? task.title : 'New task'}</h3>
          <p className="m-0 text-sm text-muted">{task ? [catName, labelOf(TASK_STATUSES, task.status)].filter(Boolean).join(' · ') : 'Fill in what you know; only the task name is needed.'}</p>
        </div>
        <button type="button" className="icon-btn" data-form-close aria-label={task ? 'Close' : 'Cancel'} title={task ? 'Close' : 'Cancel'} onClick={close}><Icon name="close" /></button>
      </div>
      <form onSubmit={save} className="flex flex-col">
        <div className="item-form-grid">
          <label className="label col-span-2 min-w-0">Task<input className="field" value={draft.title} maxLength={200} required autoFocus={isNew} placeholder={isNew ? 'e.g. Scout locations' : undefined} onChange={(e) => set('title', e.target.value)} /></label>
          <label className="label min-w-0">Status
            <select className="field" value={draft.status} onChange={(e) => set('status', e.target.value as TaskStatus)}>
              {TASK_STATUSES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </select>
          </label>
          <label className="label min-w-0">Priority
            <select className="field" value={draft.priority} onChange={(e) => set('priority', e.target.value as TaskPriority)}>
              {TASK_PRIORITIES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </select>
          </label>
          <label className="label col-span-2 min-w-0">Assigned to
            <select className="field" value={draft.assignee} onChange={(e) => set('assignee', e.target.value)}>
              <option value="">{UNASSIGNED}</option>
              {draft.assignee && !people.some((p) => p.id === draft.assignee) && <option value={draft.assignee}>Left the project</option>}
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {who && <OpenLink to={itemPath.teamMember(projectId, who.id)}>Open {who.name}</OpenLink>}
            {people.length <= 1 && <span className="hint">Only people on the project team can be assigned. Add more people on the Team page.</span>}
          </label>
          <label className="label col-span-2 min-w-0">Sub-task of
            <select className="field" value={draft.parent} onChange={(e) => set('parent', e.target.value)}>
              <option value="">Nothing (top-level task)</option>
              {parents.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
            {up && <OpenLink to={itemPath.task(projectId, up.id)}>Open {up.title}</OpenLink>}
          </label>
          <label className="label min-w-0">Start
            <input className="field" type="date" value={draft.startDate} max={draft.dueDate || undefined} onChange={(e) => set('startDate', e.target.value)} />
          </label>
          <label className="label min-w-0">Due<input className="field" type="date" value={draft.dueDate} min={draft.startDate || undefined} onChange={(e) => set('dueDate', e.target.value)} /></label>
          {whenSelect(draft.when, (v) => set('when', v), 'Due part of day', !draft.dueDate)}
          <label className="label min-w-0">Category
            <select className="field" value={draft.category} onChange={(e) => set('category', e.target.value)}>
              <option value="">{NO_CATEGORY}</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {cat && <OpenLink to={itemPath.taskSetting(companyId, cat.id)}>Open the {cat.name} category</OpenLink>}
          </label>
          {draft.startDate && whenSelect(draft.startWhen, (v) => set('startWhen', v), 'Start part of day')}
          {draft.startDate && draft.startWhen === 'time' && (
            <label className="label min-w-0">Start time<input className="field" type="time" value={draft.startTime} required onChange={(e) => set('startTime', e.target.value)} /></label>
          )}
          {draft.dueDate && draft.when === 'time' && (
            <label className="label min-w-0">Due time<input className="field" type="time" value={draft.dueTime} required onChange={(e) => set('dueTime', e.target.value)} /></label>
          )}
          <label className="label col-span-2 min-w-0">Location
            <select className="field" value={draft.location} onChange={(e) => set('location', e.target.value)}>
              <option value="">{NO_LOCATION}</option>
              {locations.filter((l) => l.status !== 'not_using' || l.id === draft.location).map((l) => (
                <option key={l.id} value={l.id}>{l.name}{l.status === 'not_using' ? ' (not using)' : ''}</option>
              ))}
            </select>
            {at && (
              <span className="flex flex-wrap gap-x-4">
                <OpenLink to={itemPath.location(projectId, at.id)}>Open {at.name}</OpenLink>
                {at.address && <a className="inline-flex min-h-11 items-center text-sm font-normal sm:min-h-0" {...mapsLinkProps(at.address)}>Open in maps</a>}
              </span>
            )}
            {!locations.length && <span className="hint">Add the project's locations on the Locations page.</span>}
          </label>
          <div className="label col-span-2 min-w-0">Tags
            <TagPicker tags={tags} selected={draft.tags} onChange={(ids) => set('tags', ids)} onCreate={createTag} />
          </div>
          <label className="label col-span-full min-w-0">Description<textarea className="field" rows={3} value={draft.description} maxLength={5000} onChange={(e) => set('description', e.target.value)} /></label>
        </div>

        {task && (
          <div className="flex flex-col gap-3 px-4 pb-4 sm:px-6">
            <Section id="task.subtasks" title="Sub-tasks" level="h4" bodyClassName="flex flex-col gap-2" startClosed
              summary={children.length ? `${children.filter((c) => c.status === 'done').length} of ${children.length} done` : undefined}>
              {children.length === 0 && <p className="hint m-0">No sub-tasks yet. Add one below.</p>}
              {children.length > 0 && (
                <ul className="section-scroll flex flex-col">
                  {children.map((c) => (
                    <li key={c.id} className="flex items-center gap-2 border-b border-line py-1 last:border-b-0">
                      <input type="checkbox" className="h-5 w-5 shrink-0 cursor-pointer accent-accent" checked={c.status === 'done'} aria-label={`Mark ${c.title} done`}
                        onChange={(e) => run(() => api.updateTask(c.id, { status: e.target.checked ? 'done' : 'todo' }))} />
                      <button type="button" className={`btn-link min-w-0 flex-1 truncate text-left ${c.status === 'done' ? 'line-through text-muted' : ''}`}
                        title="Open this sub-task" onClick={() => onAdded(c.id)}>
                        {c.title}
                      </button>
                      <span className={`task-pill task-pill-${c.status}`}>{labelOf(TASK_STATUSES, c.status)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <label className="label min-w-0 flex-1">Add a sub-task
                  <input className="field" placeholder="e.g. Visit the warehouse" value={subTitle} maxLength={200} onChange={(e) => setSubTitle(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addSub(e as unknown as FormEvent); } }} />
                </label>
                <button type="button" className="btn btn-secondary sm:w-auto" disabled={!subTitle.trim()} onClick={(e) => void addSub(e as unknown as FormEvent)}>Add sub-task</button>
              </div>
            </Section>
            <TaskNotes taskId={task.id} canManage={canManage} />
            <ItemMentions projectId={task.project_id} kind="task" id={task.id} />
            <ItemJournal projectId={task.project_id} kind="task" id={task.id} />
            {canManage && <ItemHistory companyId={companyId} kind="tasks" id={task.id} refresh={task.updated_at} />}
            <button type="button" className="btn btn-danger self-start" onClick={remove}>Delete task</button>
          </div>
        )}
        {isNew && <p className="hint m-0 px-4 pb-3 sm:px-6">Notes and sub-tasks are added once the task is created.</p>}

        <div className="item-form-foot">
          {isNew
            ? <button type="button" className="btn-link min-h-11 px-3" onClick={close}>Cancel</button>
            : <button type="button" className="btn-link inline-flex min-h-11 items-center gap-1.5 px-3" disabled={!changed} onClick={discard}><Icon name="undo" size={20} />Undo changes</button>}
          {changed && !isNew && <span className="hint">Unsaved changes</span>}
          <button type="submit" className="btn ml-auto !w-auto" disabled={!canSave} data-pin="2"><Icon name="check" size={20} />{isNew ? 'Create task' : 'Save'}</button>
        </div>
      </form>
    </aside>
  );
}
