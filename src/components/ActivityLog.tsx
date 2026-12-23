import { Avatar } from './Avatar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { InmanGrid, gridEsc, gridLinkHtml, gridPersonHtml } from './InmanGrid';
import { Icon } from './Icon';
import { Segmented } from './Segmented';
import { TableHint } from './TableHint';
import { FeedMore, useServerFeed } from '../lib/lazyFeed';
import { postedWhen } from '../lib/format';
import { Section } from './Section';
import { FullScreenTable, useTableFullScreen } from './FullScreenTable';
import { api, type AuditEntry, type CompanyMember } from '../lib/api';
import { setValues, useServerPages, type PageRequest } from '../lib/serverPages';
import { ACTION_LABELS, KIND_LABELS, changesText, entryLink, friendlyTime, itemText, kindLabel, sortableTime } from '../lib/activity';
import { displayName, errorText } from '../lib/format';
import { CardSearch } from '../components/CardSearch';
import { useSharedSearchText } from '../lib/cardSearch';

interface Row { id: string; at: string; who: string; action: string; kind: string; item: string; to: string; title: string; changes: string; project: string }

/**
 * The activity log (audit trail) for a company or one project, newest first, for
 * company admins. The log keeps growing, so the server pages it: the grid's dropdown
 * filters, sort by When and quick search go to the API and cover every entry.
 */
/** The tag colour for each action, as the design shows them. */
const ACTION_TONE: Record<string, string> = { Added: 'ok', Changed: 'info', Deleted: 'bad', 'Cleaned up': 'warn' };
const actionTag = (label: string) => `<span class="chip-status ${ACTION_TONE[label] ?? ''}">${gridEsc(label)}</span>`;

export function ActivityLog({ companyId, projectId, projects, setup = false, setupPath }: {
  companyId: string;
  /** The Setup page (Clean up the log) instead of the log. */
  setup?: boolean;
  /** Where the heading's Setup button goes. */
  setupPath?: string;
  /** One project's log; leave out for the whole company. */
  projectId?: string;
  /** The company's projects, for the Project filter and the clean-up tool's project choice (company log only). */
  projects?: { id: string; name: string }[];
}) {
  const stateId = projectId ? 'project.activity' : 'company.activity';
  const [members, setMembers] = useState<CompanyMember[]>([]);
  useEffect(() => { api.members(companyId).then(setMembers, () => setMembers([])); }, [companyId]);

  const fetchPage = useCallback(({ offset, limit, query: q }: PageRequest) => {
    const f = {
      offset, limit, q: q.quick || undefined,
      order: q.sorts[0]?.id === 'at' && q.sorts[0].dir === 'asc' ? 'oldest' as const : 'newest' as const,
      person_ids: setValues(q, 'who')?.join(',') ?? undefined,
      actions: setValues(q, 'action')?.join(',') ?? undefined,
      kinds: setValues(q, 'kind')?.join(',') ?? undefined,
      project_ids: projectId ? undefined : setValues(q, 'project')?.join(',') ?? undefined,
    };
    // An empty tick list matches nothing; the API reads an empty value as "any", so send a value no entry has.
    for (const k of ['person_ids', 'actions', 'kinds', 'project_ids'] as const) if (f[k] === '') f[k] = 'none';
    return (projectId ? api.projectActivity(projectId, f) : api.companyActivity(companyId, f)).then((p) => ({ items: p.entries, total: p.total }));
  }, [companyId, projectId]);
  const { items: entries, total, loaded, error, paging, reload } = useServerPages<AuditEntry>(stateId, fetchPage, { sorts: [{ id: 'at', dir: 'desc' }] });

  // A ref, so a new page doesn't rebuild the grid (which would drop its filters).
  const byId = useRef(new Map<string, AuditEntry>());
  byId.current = useMemo(() => new Map(entries.map((e) => [String(e.id), e])), [entries]);
  const rows = useMemo<Row[]>(() => entries.map((e) => {
    const link = entryLink(e, companyId);
    return {
      id: String(e.id), at: sortableTime(e.at), who: e.actor.name ?? 'Someone', action: ACTION_LABELS[e.action],
      kind: kindLabel(e.kind), item: itemText(e), to: link?.to ?? '', title: link?.title ?? '',
      changes: changesText(e), project: e.project_name ?? '',
    };
  }), [entries, companyId]);

  // Choices for the dropdown filters, since only one page of entries is loaded.
  const choices = useRef({ who: [] as Choice[], project: [] as Choice[] });
  choices.current.who = [...members.map((m) => ({ key: m.user_id, label: displayName(m.profile) })).sort((a, b) => a.label.localeCompare(b.label)), { key: 'system', label: 'System' }];
  choices.current.project = (projects ?? []).map((p) => ({ key: p.id, label: p.name }));

  // Full screen and Refresh, the standard for every major table.
  const fs = useTableFullScreen(`mp-${stateId}-full`, { what: 'activity', section: stateId, refresh: reload });
  // The feed (each entry as a post, loaded 5 at a time) or the table; every visit opens on the feed or cards (Michael, 2026-12-06).
  const [view, setViewState] = useState<'feed' | 'table'>('feed');
  const setView = (v: 'feed' | 'table') => { setViewState(v); };
  const options = useMemo(() => ({
    rowId: (r: Row) => r.id,
    toolbar: { quickFilter: true }, searchPlaceholder: 'Search activity',
    // Refresh and Full screen sit at the right of the toolbar (the full screen standard).
    toolbarButtons: fs.toolbarButtons,
    groupPanel: false, statusBar: false,
    emptyMessage: 'Nothing logged',
    columns: [
      // As the design: When, Who, Action, Item, Change (taking the spare width); then What kind of item.
      {
        field: 'at', header: 'When', width: 150, sort: 'desc', filter: false,
        render: ({ data }: { data: Row }) => { const e = byId.current.get(data.id); return e ? gridEsc(friendlyTime(e.at)) : ''; },
      },
      {
        field: 'who', header: 'Who', width: 170, filter: 'set', sortable: false, setValues: () => choices.current.who,
        render: ({ value }: { value: string }) => (value === 'System' ? gridEsc(value) : gridPersonHtml(value)),
      },
      {
        field: 'action', header: 'Action', width: 120, filter: 'set', sortable: false, setValues: () => Object.entries(ACTION_LABELS).map(([key, label]) => ({ key, label })),
        render: ({ value }: { value: string }) => actionTag(value),
      },
      {
        field: 'item', header: 'Item', width: 220, wrap: true, filter: false, sortable: false,
        render: ({ data }: { data: Row }) => (data.to ? gridLinkHtml(data.item, data.to, data.title) : gridEsc(data.item)),
      },
      { field: 'changes', header: 'Change', width: 360, flex: 1, minWidth: 220, wrap: true, filter: false, sortable: false },
      {
        field: 'kind', header: 'What', width: 140, filter: 'set', sortable: false,
        setValues: () => Object.entries(KIND_LABELS).map(([key, label]) => ({ key, label })).sort((a, b) => a.label.localeCompare(b.label)),
      },
      ...(projectId ? [] : [{ field: 'project', header: 'Project', width: 160, filter: 'set', sortable: false, setValues: () => choices.current.project }]),
    ],
  }), [projectId]);

  // The feed's search, shared with the table's; the server searches the whole log, as for the table.
  const [searchText, setSearchText, searched] = useSharedSearchText(stateId);

  if (setup) {
    return (
      <div className="flex flex-col gap-4">
        <ActivityCleanup companyId={companyId} projectId={projectId} projects={projects} onDone={reload} open />
        {setupPath && <nav className="flex gap-5 text-sm"><Link to={setupPath.replace(/\/setup$/, '')}>Activity ›</Link></nav>}
      </div>
    );
  }
  if (!loaded) return <p className="text-muted">Loading…</p>;
  const count = total ? ` · ${total.toLocaleString()} ${total === 1 ? 'entry' : 'entries'}` : '';
  const summary = `Who changed what, and when. Only admins see this page.${count}`;

  return (
    <Section id={stateId} title="Activity" summary={summary} bodyClassName="flex flex-col gap-2"
      actions={!fs.full ? <>
        {total > 0 && (
          <Segmented label="Show activity as" value={view} onChange={setView}
            options={[{ value: 'feed', label: 'Feed', icon: 'view_agenda' }, { value: 'table', label: 'Table', icon: 'table_rows' }]} />
        )}
        {setupPath && <Link to={setupPath} className="btn btn-secondary !w-auto no-underline" title="Clean up the log"><Icon name="tune" size={18} />Setup</Link>}
      </> : undefined}>
      {error && <p className="error">{error}</p>}
      {view === 'feed' && !fs.full ? (
        <ActivityFeed fetchPage={fetchPage} companyId={companyId} showProject={!projectId} resetKey={`${companyId}:${projectId ?? ''}`}
          q={searched} text={searchText} onText={setSearchText} />
      ) : <>
        <TableHint more={<>Every add, change and delete{projectId ? ' in this project' : ' in the company and its projects, plus sign-ins'}, and each time a call sheet is opened. Private journal entries show only that something happened, never what they say. Filters and search cover the whole log; the search looks in item names, who did it and the changes.</>}>
          Newest first. Tap an item to open it, if it still exists.
        </TableHint>
        <FullScreenTable fs={fs} title="Activity" summary={count.replace(' · ', '') || undefined} messages={error && <p className="error">{error}</p>}>
          {(t) => (
            <InmanGrid stateId={stateId} searchKey={stateId} options={options} rows={rows} paging={paging} columnsTarget={t.columnsTarget}
              height={t.height ?? Math.min(140 + Math.max(rows.length, 3) * 56, 640)} />
          )}
        </FullScreenTable>
      </>}
    </Section>
  );
}


/** The log as posts, newest first, 5 at a time: more load as you scroll to the bottom. */
function ActivityFeed({ fetchPage, companyId, showProject, resetKey, q, text, onText }: {
  fetchPage: (r: PageRequest) => Promise<{ items: AuditEntry[]; total: number }>; companyId: string; showProject: boolean; resetKey: string;
  /** The search sent to the server (settled), and the box's text. */
  q: string; text: string; onText: (t: string) => void;
}) {
  const fetch = useCallback((offset: number, limit: number) => fetchPage({
    offset, limit, query: { quick: q, sorts: [{ id: 'at', dir: 'desc' }], filters: {} },
  }), [fetchPage, q]);
  const feed = useServerFeed<AuditEntry>(fetch, `${resetKey}|${q}`);
  if (!feed.loaded) return <p className="text-muted">Loading…</p>;
  if (!feed.total && !q && !text.trim()) return <p className="text-muted">Nothing logged yet.</p>;
  // Typed but not sent yet, or sent and not answered yet: the entries below are the last search's.
  const searching = feed.stale || text.trim() !== q.trim();
  return (
    <div className={`flex flex-col gap-3 ${searching ? '[&>article]:opacity-50' : ''}`} aria-busy={searching}>
      <CardSearch text={text} onChange={onText} shown={feed.total} total={-1} what="entries" placeholder="Search activity" busy={searching} />
      {feed.error && <p className="error">{feed.error}</p>}
      {feed.items.map((e) => {
        const link = entryLink(e, companyId);
        const who = e.actor.name ?? 'Someone';
        const action = ACTION_LABELS[e.action];
        const change = changesText(e);
        return (
          <article key={e.id} className="card journal-post">
            <header className="flex items-center gap-3">
              <Avatar id={e.actor.id} name={who} />
              <span className="flex min-w-0 flex-1 flex-col">
                <b>{who}</b>
                <small className="text-muted">{postedWhen(e.at)}{showProject && e.project_name ? ` · ${e.project_name}` : ''}</small>
              </span>
              <span className={`chip-status ${ACTION_TONE[action] ?? ''}`}>{action}</span>
            </header>
            <p className="m-0">
              {kindLabel(e.kind).replace(/^./, (c) => c.toUpperCase())}: {link ? <Link to={link.to} title={link.title}>{itemText(e)}</Link> : itemText(e)}
            </p>
            {change && <p className="m-0 text-sm text-muted">{change}</p>}
          </article>
        );
      })}
      <FeedMore sentinel={feed.sentinel} hasMore={feed.hasMore} loading={feed.loading} onMore={feed.more} shown={feed.items.length} total={feed.total} />
    </div>
  );
}

type Choice = { key: string; label: string };

/**
 * Temporary: lets admins remove log entries while the platform is being set up.
 * Each clean-up leaves its own entry, which is never removed.
 */
function ActivityCleanup({ companyId, projectId, projects, onDone, open = false }: {
  companyId: string; projectId?: string; projects?: { id: string; name: string }[]; onDone: () => void; open?: boolean;
}) {
  const [project, setProject] = useState(projectId ?? '');
  const [kind, setKind] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Dates are the person's own days: from the start of `from` to the end of `to`.
  const dayStart = (d: string, plus = 0) => { const [y, m, day] = d.split('-').map(Number); return new Date(y, m - 1, day + plus).toISOString(); };

  const remove = async () => {
    setBusy(true); setError(null); setMessage(null);
    try {
      const r = await api.cleanUpActivity(companyId, {
        project_id: project || null, kind: kind || null, from: from ? dayStart(from) : null, to: to ? dayStart(to, 1) : null,
      });
      setMessage(`Removed ${r.removed} ${r.removed === 1 ? 'entry' : 'entries'}.`);
      setAsking(false);
      onDone();
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  };

  const scope = [
    project ? `in ${projects?.find((p) => p.id === project)?.name ?? 'this project'}` : projectId ? '' : 'in the whole company (and its people\'s sign-ins)',
    kind ? `about ${kindLabel(kind).toLowerCase()}s` : '',
    from ? `from ${from}` : '', to ? `up to ${to}` : '',
  ].filter(Boolean).join(' ');

  return (
    <Section id="activity.cleanup" title="Clean up the log" summary="Temporary" defaultCollapsed={!open} bodyClassName="flex flex-col gap-3">
      <p className="hint">
        Remove log entries while you're setting up and testing. Once your team starts using the log for real, this will be switched off so the record can't be changed.
        Removing entries can't be undone. Each clean-up adds its own entry saying who removed how many, and those stay.
      </p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {!projectId && projects && (
          <label className="label">Project
            <select className="field" value={project} onChange={(e) => { setProject(e.target.value); setAsking(false); }}>
              <option value="">All, and company-wide entries</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        <label className="label">Kind of item
          <select className="field" value={kind} onChange={(e) => { setKind(e.target.value); setAsking(false); }}>
            <option value="">Every kind</option>
            {Object.entries(KIND_LABELS).filter(([k]) => k !== 'audit_log').sort((a, b) => a[1].localeCompare(b[1])).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label className="label">From
          <input className="field" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setAsking(false); }} />
        </label>
        <label className="label">Up to and including
          <input className="field" type="date" value={to} onChange={(e) => { setTo(e.target.value); setAsking(false); }} />
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      {message && <p className="hint">{message}</p>}
      {asking ? (
        <div className="flex flex-col gap-2 rounded-md border border-line p-3">
          <p className="m-0">Remove every entry {scope || 'in this project'}? This can't be undone.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-danger" disabled={busy} onClick={remove}>{busy ? 'Removing…' : 'Yes, remove them'}</button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn-danger sm:self-start" onClick={() => setAsking(true)}>Remove entries…</button>
      )}
    </Section>
  );
}
