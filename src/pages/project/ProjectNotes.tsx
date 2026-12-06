import { FullScreenTable, useTableFullScreen } from '../../components/FullScreenTable';
import { EmptyStart } from '../../components/EmptyStart';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/Icon';
import { NoteText } from '../../components/NoteText';
import { Segmented } from '../../components/Segmented';
import { FeedMore, useServerFeed } from '../../lib/lazyFeed';
import { LatticeGrid, gridEsc, gridLinkHtml, gridPersonHtml } from '../../components/LatticeGrid';
import { TableHint } from '../../components/TableHint';
import { Section } from '../../components/Section';
import { api, type NoteSource, type ProjectNote, type ProjectNotePage } from '../../lib/api';
import { setValues, useServerPages, type PageRequest } from '../../lib/serverPages';
import { displayName, postedWhen } from '../../lib/format';
import { itemPath } from '../../lib/links';
import { useProject } from './ProjectLayout';
import { gridNoteHtml, notePlain } from '../../lib/mentions';

/** Where each kind of note was taken, as shown in the Where column. */
export const NOTE_SOURCES: Record<NoteSource, string> = {
  task: 'Task notes',
  scene: 'Scene notes',
  character: 'Character notes',
  team: 'Team member notes',
  shot: 'Shot list',
  shoot_day: 'Shoot day',
  schedule: 'Day schedule',
  call: 'Call',
  element: 'Element notes',
  look: 'Look notes',
  budget: 'Budget notes',
  expense: 'Expense notes',
  purchase_order: 'Purchase order notes',
  petty_cash: 'Petty cash notes',
  funding: 'Funding notes',
};

interface NoteRow { id: string; at: string; where: string; item: string; detail: string; note: string; raw: string; by: string; to: string; title: string }

const pad = (n: number) => String(n).padStart(2, '0');
/** A sortable local time, 'YYYY-MM-DD HH:mm'. */
const sortable = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
/** e.g. 'Nov 25, 4:30 PM', with the year only when it isn't this year. */
const friendly = (iso: string) => {
  const d = new Date(iso);
  const year = d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' as const } : {};
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', ...year, hour: 'numeric', minute: '2-digit' });
};

/** The page that holds the note, opened with its item's form. */
export function linkFor(projectId: string, n: ProjectNote) {
  switch (n.item.kind) {
    case 'task': return { to: itemPath.task(projectId, n.item.id), page: 'Tasks' };
    case 'scene': return { to: itemPath.scene(projectId, n.item.id), page: 'Scenes' };
    case 'character': return { to: itemPath.character(projectId, n.item.id), page: 'Characters' };
    case 'team_member': return { to: itemPath.teamMember(projectId, n.item.id), page: 'Team' };
    case 'element': return { to: itemPath.element(projectId, n.item.id), page: 'Elements' };
    case 'expense': return { to: itemPath.expense(projectId, n.item.id), page: 'Spending' };
    case 'purchase_order': return { to: itemPath.purchaseOrder(projectId, n.item.id), page: 'Spending' };
    case 'petty_cash': return { to: itemPath.pettyCash(projectId, n.item.id), page: 'Spending' };
    case 'funding': return { to: itemPath.funding(projectId, n.item.id), page: 'Money in' };
    case 'budget': return { to: itemPath.budget(projectId, n.item.id, n.item.version_id), page: 'Budget' };
    default: return { to: itemPath.shootDay(projectId, n.item.id), page: 'Shoot days' };
  }
}

/**
 * Every note on the project in one place: task and scene notes, shot notes, a shoot
 * day's title note, call sheet notes, notes in a day's schedule and notes on
 * people's calls. Each links back to
 * where it was taken, which opens with that item's form. Notes are edited there.
 * The journal is a separate thing with its own page.
 */
export function ProjectNotes() {
  const { projectId } = useProject();
  // Notes keep growing, so the server pages them: the Where and By filters, sort by When
  // and the quick search go to the API and cover every note.
  const facets = useRef<ProjectNotePage['facets']>({ sources: [], authors: [] });
  const fetchPage = useCallback(({ offset, limit, query: q }: PageRequest) => {
    const pick = (col: string) => { const v = setValues(q, col); return v ? v.join(',') || 'nothing' : undefined; };
    return api.projectNotesPage(projectId, {
      offset, limit, q: q.quick || undefined, sources: pick('where'), author_ids: pick('by'),
      order: q.sorts[0]?.id === 'at' && q.sorts[0].dir === 'asc' ? 'oldest' : 'newest',
    }).then((p) => { facets.current = p.facets; setAll(p.facets.sources.reduce((n, x) => n + x.count, 0)); return { items: p.notes, total: p.total }; });
  }, [projectId]);
  const [all, setAll] = useState(0);
  const { items: notes, total, loaded, error, paging, reload } = useServerPages<ProjectNote>('project.notes', fetchPage, { sorts: [{ id: 'at', dir: 'desc' }] });

  const rows = useMemo<NoteRow[]>(() => notes.map((n) => {
    const { to, page } = linkFor(projectId, n);
    return {
      id: n.key, at: sortable(n.at), where: NOTE_SOURCES[n.source], item: n.item.label, detail: n.item.detail ?? '',
      note: notePlain(n.body), raw: n.body, by: n.author ? displayName(n.author) : '', to, title: `Open ${n.item.label} on the ${page} page`,
    };
  }), [notes, projectId]);
  // A ref, so a new page doesn't rebuild the grid (which would drop its filters).
  const byAt = useRef(new Map<string, ProjectNote>());
  const projectIdRef = useRef(projectId);
  projectIdRef.current = projectId;
  byAt.current = useMemo(() => new Map(notes.map((n) => [n.key, n])), [notes]);

  // Full screen and Refresh, the standard for every major table.
  // The feed (each note as a post, loaded 5 at a time) or the table; kept on this device.
  const [view, setViewState] = useState<'feed' | 'table'>(() => { try { return localStorage.getItem('mp-notes-view') === 'feed' ? 'feed' : 'table'; } catch { return 'table'; } });
  const setView = (v: 'feed' | 'table') => { setViewState(v); try { localStorage.setItem('mp-notes-view', v); } catch { /* storage unavailable */ } };
  const fs = useTableFullScreen('mp-project-notes-full', { what: 'notes', section: 'project.notes', refresh: reload });
  const options = useMemo(() => ({
    rowId: (r: NoteRow) => r.id,
    toolbar: { quickFilter: true }, searchPlaceholder: 'Search notes',
    // Refresh and Full screen sit at the right of the toolbar (the full screen standard).
    toolbarButtons: fs.toolbarButtons,
    groupPanel: false, statusBar: false,
    emptyMessage: 'No notes yet',
    columns: [
      // As the design: the note (taking the spare width), what it's about, who wrote it, when.
      // The note comes first so it's what a phone shows; the rest scrolls sideways.
      {
        field: 'note', header: 'Note', width: 300, flex: 1, minWidth: 260, wrap: true, filter: false, sortable: false,
        render: ({ data }: { data: NoteRow }) => gridNoteHtml(data.raw, projectIdRef.current),
      },
      {
        field: 'item', header: 'About', width: 210, filter: false, sortable: false,
        render: ({ data }: { data: NoteRow }) => gridLinkHtml(data.item, data.to, data.title) + (data.detail ? `<span class="text-muted"> · ${gridEsc(data.detail)}</span>` : ''),
      },
      {
        field: 'by', header: 'By', width: 170, filter: 'set', sortable: false,
        render: ({ value }: { value: string }) => (value ? gridPersonHtml(value) : ''),
        setValues: () => facets.current.authors.map((x) => ({ key: x.id, label: x.author ? displayName(x.author) : '(Not recorded)', count: x.count }))
          .sort((a, b) => a.label.localeCompare(b.label)),
      },
      {
        field: 'at', header: 'Date', width: 160, sort: 'desc', filter: false,
        render: ({ data }: { data: NoteRow }) => {
          const n = byAt.current.get(data.id);
          return n ? gridEsc(`${friendly(n.at)}${n.edited ? ' (edited)' : ''}`) : '';
        },
      },
      {
        field: 'where', header: 'Kind', width: 150, filter: 'set', sortable: false,
        setValues: () => facets.current.sources.map((x) => ({ key: x.source, label: NOTE_SOURCES[x.source], count: x.count })),
      },
    ],
  }), []);

  const sources = facets.current.sources.length;
  const count = all ? ` · ${all} ${all === 1 ? 'note' : 'notes'}${sources > 1 ? ` from ${sources} places` : ''}${total !== all ? `, ${total} shown by the filters` : ''}` : '';
  const summary = `Every note from tasks, scenes, characters, people, shoot days, elements and money, in one list${count}`;

  if (!loaded) return <p className="text-muted">Loading…</p>;

  return (
    <Section id="project.notes" title="Notes" summary={summary}
      actions={all > 0 && !fs.full ? (
        <Segmented label="Show notes as" value={view} onChange={setView}
          options={[{ value: 'feed', label: 'Feed', icon: 'view_agenda' }, { value: 'table', label: 'Table', icon: 'table_rows' }]} />
      ) : undefined}>
      {error && <p className="error">{error}</p>}
      {!all && !fs.full && (
        <EmptyStart title="No notes yet" help="project/project-notes-and-journal" helpLabel="How notes work">
          <p>Notes are written where the work is: on a task, a scene or shot, a shoot day or a person's call. Every one of them gathers here, newest first, so nothing gets lost.</p>
          <p>Open a task or scene and add a note there. Type @ in a note to mention someone and they'll get an alert.</p>
        </EmptyStart>
      )}
      {!!all && view === 'feed' && !fs.full && <NotesFeed projectId={projectId} />}
      {!!all && (view === 'table' || fs.full) && <TableHint more={<>It gathers notes on tasks and scenes, shot notes, a shoot day's title note, call sheet notes, notes in a day's schedule and notes on people's calls. Filters and search cover every note.</>}>
        Newest first. Tap what a note is about to open it there and edit the note.
      </TableHint>}
      {(view === 'table' || fs.full) && <FullScreenTable fs={fs} title="Notes" summary={count.replace(' · ', '') || undefined} messages={error && <p className="error">{error}</p>}>
        {(t) => (
          <LatticeGrid stateId="project.notes" options={options} rows={rows} paging={paging} columnsTarget={t.columnsTarget}
            height={t.height ?? Math.min(140 + Math.max(rows.length, 3) * 56, 640)} />
        )}
      </FullScreenTable>}
    </Section>
  );
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');

/** Every note as a post, newest first, 5 at a time: more load as you scroll to the bottom. */
function NotesFeed({ projectId }: { projectId: string }) {
  const fetch = useCallback((offset: number, limit: number) => api.projectNotesPage(projectId, { offset, limit, order: 'newest' })
    .then((p) => ({ items: p.notes, total: p.total })), [projectId]);
  const feed = useServerFeed<ProjectNote>(fetch, projectId);
  if (!feed.loaded) return <p className="text-muted">Loading…</p>;
  return (
    <div className="flex flex-col gap-3">
      {feed.error && <p className="error">{feed.error}</p>}
      {feed.items.map((n) => {
        const { to, page } = linkFor(projectId, n);
        const by = n.author ? displayName(n.author) : 'Not recorded';
        return (
          <article key={n.key} className="card journal-post">
            <header className="flex items-center gap-3">
              <span className="avatar-sm" aria-hidden="true">{initials(by)}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <b>{by}</b>
                <small className="text-muted">{postedWhen(n.at)}{n.edited ? ' (edited)' : ''}</small>
              </span>
              <span className="chip-status">{NOTE_SOURCES[n.source]}</span>
            </header>
            <div className="journal-body"><NoteText text={n.body} /></div>
            <span className="flex flex-wrap gap-2">
              <Link to={to} className="chip no-underline" title={`Open ${n.item.label} on the ${page} page`}>
                <Icon name="link" size={16} />{n.item.label}{n.item.detail ? ` · ${n.item.detail}` : ''}
              </Link>
            </span>
          </article>
        );
      })}
      <FeedMore sentinel={feed.sentinel} hasMore={feed.hasMore} loading={feed.loading} onMore={feed.more} shown={feed.items.length} total={feed.total} />
    </div>
  );
}
