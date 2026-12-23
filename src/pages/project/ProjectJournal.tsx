import { PageError } from '../../components/PageError';
import { Avatar } from '../../components/Avatar';
import { FullScreenTable, editNewRow, useTableFullScreen } from '../../components/FullScreenTable';
import { FormClose } from '../../components/FormTitle';
import { EmptyStart } from '../../components/EmptyStart';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Icon } from '../../components/Icon';
import type { IconName } from '../../lib/iconPaths';
import { FilterChips, Segmented } from '../../components/Segmented';
import { Menu, MenuItem } from '../../components/Menu';
import { useQuickFilters } from '../../lib/quickFilters';
import { FeedMore, useFeedCount } from '../../lib/lazyFeed';
import { CardSearch } from '../../components/CardSearch';
import { useCardSearch } from '../../lib/cardSearch';
import { ItemHistory } from '../../components/ItemHistory';
import { JournalText } from '../../components/JournalText';
import { InmanGrid, type PickMany, gridDropdown, gridEsc, gridHeight, gridLinkList } from '../../components/InmanGrid';
import { OpenLink } from '../../components/OpenLink';
import { Section } from '../../components/Section';
import { TableHint } from '../../components/TableHint';
import { TagPicker } from '../../components/TagPicker';
import { api, type JournalEntry, type JournalEntryInput, type TaskTag } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { displayName, errorText, longDate, postedWhen, tableDate } from '../../lib/format';
import {
  AUDIENCES, audienceFor, audienceLabel, audienceOf, entryName, isBlank, kindInfo, mentionName, mentionPath, mentionsIn, plainText, useMentionables,
  type Audience, type Mentionable,
} from '../../lib/journal';
import { scrollToForm, useOpenFromLink } from '../../lib/reveal';
import { confirmDiscard, useUnsaved, useFollowSaved } from '../../lib/unsaved';
import { useProject } from './ProjectLayout';
import { usePageAdds } from '../../lib/pageAdds';
import { goToAddForm } from '../../components/shell/PageFab';

// The editor is big, so it loads only when someone opens their own entry.
const JournalEditor = lazy(() => import('../../components/JournalEditor').then((m) => ({ default: m.JournalEditor })));

type Run = (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;
type Person = { id: string; name: string };
type Show = 'all' | 'public' | 'private' | 'mentions';
const SHOWS: { value: Show; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'public', label: 'Public' },
  { value: 'private', label: 'Private and shared' },
  { value: 'mentions', label: 'Mentions me' },
];
/** Who sees an entry, as the feed's tag says it. */
const visTag = (e: JournalEntry, me: string): { text: string; icon: IconName; cls: string } => (e.visibility === 'public'
  ? { text: 'Public', icon: 'public', cls: 'ok' }
  : e.author_id !== me ? { text: 'Shared with you', icon: 'group', cls: 'info' }
    : e.shared_with.length ? { text: `Shared with ${e.shared_with.length}`, icon: 'group', cls: 'info' }
      : { text: 'Private', icon: 'lock', cls: '' });

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** The start of an entry's text that mentions `m`, so a new entry from an item already names it. */
const mentionHtml = (m: Mentionable) => `<p><span data-type="mention" data-id="${esc(m.key)}" data-label="${esc(m.label)}">@${esc(m.label)}</span> </p>`;

interface EntryRow {
  id: string; date: string; title: string; audience: string; shared: string; author: string; tags: string; mentions: string; text: string;
  mine: boolean; sharedIds: string[]; mentionKeys: { key: string; kind: string; id: string; label: string }[];
}

/**
 * The project journal: a free log. Each entry is only its author's, shared with people
 * they choose from the team, or for everyone on the project (company admins too). Only
 * the author changes an entry; the author, or an admin for a project-wide one, deletes
 * it. Entries mention scenes, days, people and the rest with @, and those items list the
 * entries that mention them (src/components/ItemJournal.tsx).
 */
export function ProjectJournal() {
  const { projectId, project, isAdmin, team, locations } = useProject();
  const { session } = useAuth();
  const me = session?.user.id ?? '';
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [tags, setTags] = useState<TaskTag[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newWho, setNewWho] = useState<'project' | 'me' | 'some'>('project');
  const [composeKey, setComposeKey] = useState(0);
  // The title box shows once someone starts writing a new entry.
  const [composing, setComposing] = useState(false);
  const composer = useRef<{ mention: () => void } | null>(null);
  // The feed (the Material design's default: each entry as a post) or the table; every visit opens on the feed or cards (Michael, 2026-12-06).
  const [view, setViewState] = useState<'feed' | 'table'>('feed');
  const setView = (v: 'feed' | 'table') => { if (v === 'feed') quick.detach(); setViewState(v); };
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const mentionables = useMentionables(projectId, team, locations);
  const byKey = useMemo(() => new Map((mentionables ?? []).map((m) => [m.key, m])), [mentionables]);

  const load = useCallback(async () => {
    try {
      const [e, t] = await Promise.all([api.journal(projectId), api.taskTags(project.company_id)]);
      setEntries(e);
      setTags(t);
    } catch (e) { setError(errorText(e)); }
    setLoaded(true);
  }, [projectId, project.company_id]);
  useEffect(() => { load(); }, [load]);

  const run: Run = async (fn, ok) => {
    setError(null);
    setNotice(null);
    try { await fn(); } catch (e) { setError(errorText(e)); await load(); return false; }
    if (ok) setNotice(ok);
    await load();
    return true;
  };

  const people: Person[] = useMemo(() => team.map((m) => ({ id: m.user_id, name: displayName(m.profile) }))
    .sort((a, b) => a.name.localeCompare(b.name)), [team]);
  const nameOf = useMemo(() => new Map(people.map((p) => [p.id, p.name])), [people]);
  const tagName = useMemo(() => new Map(tags.map((t) => [t.id, t.name])), [tags]);
  // The Show chips: in the table they set its column filters (Who sees it, Mentions);
  // the feed shows the same entries.
  const myKey = `person:${me}`;
  const myLabel = byKey.get(myKey)?.label ?? nameOf.get(me) ?? '';
  const quick = useQuickFilters({
    all: {},
    public: { audience: { type: 'set', values: [audienceLabel('project')] } },
    private: { audience: { type: 'set', values: [audienceLabel('me'), audienceLabel('chosen'), 'Shared with you'] } },
    mentions: { mentions: { type: 'set', values: [myLabel] } },
  }, 'all');
  const show = (quick.value ?? 'all') as Show;
  const setShow = quick.pick;

  const shown = useMemo(() => entries.filter((e) => show === 'all'
    || (show === 'public' && e.visibility === 'public')
    || (show === 'private' && e.visibility === 'private')
    || (show === 'mentions' && mentionsIn(e.body).some((m) => m.key === myKey)))
    .sort((a, b) => b.entry_date.localeCompare(a.entry_date) || b.created_at.localeCompare(a.created_at)), [entries, show, myKey]);

  // Full screen and Refresh, the standard for every major table.
  const fs = useTableFullScreen('mp-journal-full', { what: 'journal entries', section: 'project.journal', refresh: load, enter: () => { if (!confirmDiscard()) return false; setSelectedId(null); }, add: { label: 'Add entry', onAdd: () => void addInTable() }, keep: { selected: selectedId, select: (id) => { setSelectedId(id); setReveal({ id, n: Date.now() }); } } });
  // The table, for starting to type in a row added in full screen.
  const fsGrid = useRef<unknown>(null);
  const rows = useMemo<EntryRow[]>(() => entries.map((e) => {
    const mentions = mentionsIn(e.body);
    const text = plainText(e.body);
    return {
      id: e.id, date: e.entry_date, title: e.title ?? '', audience: audienceFor(e, me),
      shared: e.shared_with.map((id) => nameOf.get(id) ?? 'Left the project').sort().join(', '),
      author: e.author_id === me ? `${displayName(e.author)} (you)` : displayName(e.author),
      tags: e.tag_ids.map((id) => tagName.get(id)).filter(Boolean).sort().join(', '),
      mentions: mentions.map((m) => byKey.get(m.key)?.label ?? `${m.label} (deleted)`).join(', '),
      // The whole text, so the quick filter finds words anywhere in it; the cell shows the start.
      text,
      mine: e.author_id === me, sharedIds: e.shared_with, mentionKeys: mentions,
    };
  }), [entries, nameOf, tagName, byKey, me]);
  // The feed's search, shared with the table's: every column of the entry's row (its whole text,
  // title, author, tags, mentions, who sees it), not the HTML it's stored as.
  const rowById = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const search = useCardSearch('project.journal', shown, (e) => rowById.get(e.id), true);
  // The feed shows 5 posts at a time, and 5 more as you scroll to the bottom.
  const feed = useFeedCount(search.shown.length, `${show}|${search.text}`);

  const options = useMemo(() => ({
    rowId: (r: EntryRow) => r.id,
    toolbar: { quickFilter: true }, groupPanel: false, statusBar: false,
    // Refresh and Full screen sit at the right of the toolbar (the full screen standard).
    toolbarButtons: fs.toolbarButtons,
    selection: fs.full ? null : 'single', rowClickSelection: true,
    emptyMessage: 'No entries to show',
    columns: [
      { field: 'date', header: 'Date', type: 'date', width: 130, editable: (r: EntryRow) => r.mine, sort: 'desc' },
      { field: 'title', header: 'Title', width: 200, editable: (r: EntryRow) => r.mine, render: ({ value }: { value: string }) => (value ? gridEsc(value) : '<span class="text-muted">Untitled</span>') },
      {
        field: 'audience', header: 'Who sees it', width: 200, editor: 'select', editable: (r: EntryRow) => r.mine,
        editorOptions: AUDIENCES.map((a) => a.label),
        render: ({ value, data }: { value: string; data: EntryRow }) => (data.mine ? gridDropdown(gridEsc(value)) : gridEsc(value)),
      },
      {
        field: 'shared', header: 'Shared with', width: 200,
        pickMany: {
          choices: () => people.filter((p) => p.id !== me), selected: (r: EntryRow) => r.sharedIds,
          editable: (r: EntryRow) => r.mine && r.audience !== audienceLabel('project'),
        } satisfies PickMany<EntryRow>,
        tooltip: () => 'Who else sees a private entry. Picking someone makes it "Me and people I choose".',
        render: ({ value, data }: { value: string; data: EntryRow }) => (data.mine && data.audience !== audienceLabel('project') ? gridDropdown(gridEsc(value || 'Nobody')) : gridEsc(value)),
      },
      { field: 'author', header: 'Written by', width: 170, filter: 'set' },
      {
        field: 'tags', header: 'Tags', width: 180, editable: (r: EntryRow) => r.mine, filter: 'set', filterSplit: ',',
        tooltip: () => 'Separate tags with commas. New names are added to the company\'s tags.',
      },
      {
        field: 'mentions', header: 'Mentions', width: 240, filter: 'set', filterSplit: ',',
        render: ({ data }: { data: EntryRow }) => gridLinkList(data.mentionKeys.map((m) => {
          const now = byKey.get(m.key);
          const to = now ? mentionPath(projectId, m.kind, m.id) : null;
          return to ? { text: now!.label, to, title: `Open ${now!.label} on the ${kindInfo(m.kind)?.page} page` } : null;
        }).filter(Boolean) as { text: string; to: string; title: string }[])
          + (data.mentionKeys.some((m) => !byKey.has(m.key)) && mentionables ? `${data.mentionKeys.some((m) => byKey.has(m.key)) ? ', ' : ''}<span class="text-muted">deleted item</span>` : ''),
      },
      {
        field: 'text', header: 'Text', width: 320,
        render: ({ value }: { value: string }) => gridEsc(value.length > 160 ? `${value.slice(0, 157).trimEnd()}…` : value),
      },
    ],
  }), [people, me, byKey, projectId, mentionables, fs.full]);

  /** Tag names (comma-separated) to tag ids, adding names the company doesn't have yet. */
  async function tagIdsFor(text: string) {
    const names = [...new Set(text.split(',').map((n) => n.trim()).filter(Boolean))];
    const ids: string[] = [];
    for (const name of names) {
      const found = tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
      ids.push(found ? found.id : (await api.createTaskTag(project.company_id, name)).id);
    }
    return ids;
  }

  async function saveCell(e: { data: EntryRow; column: string; newValue: unknown }) {
    const v = typeof e.newValue === 'string' ? e.newValue.trim() : '';
    const entry = entries.find((x) => x.id === e.data.id);
    if (!entry || !e.data.mine) { await load(); return; }
    await run(async () => {
      let patch: JournalEntryInput | null = null;
      switch (e.column) {
        case 'date': patch = v ? { entry_date: v } : null; break;
        case 'title': patch = { title: v || null }; break;
        case 'tags': patch = { tag_ids: await tagIdsFor(v) }; break;
        case 'shared': {
          const ids = e.newValue as string[];
          patch = { visibility: 'private', shared_with: ids };
          break;
        }
        case 'audience': {
          const a = AUDIENCES.find((x) => x.label === v)?.value;
          if (a === 'chosen' && !entry.shared_with.length) {
            // Who to share it with is picked in the form.
            open(entry.id);
            setNotice('Pick who to share it with under Who sees it in the form below, then save.');
            return;
          }
          patch = a === 'project' ? { visibility: 'public' } : a === 'me' ? { visibility: 'private', shared_with: [] } : null;
          break;
        }
      }
      if (patch) await api.updateJournalEntry(entry.id, patch);
      else await load();
    });
  }

  // Full screen has no forms: add a private entry dated today as a row and start typing its title.
  async function addInTable() {
    let id = '';
    if (await run(async () => { id = (await api.createJournalEntry(projectId, { title: null, entry_date: today(), visibility: 'private', body: '' })).id; },
      'Added an entry. Type its title here; write it, and choose who else sees it, in its form once you leave full screen.')) {
      setShow('all');
      setReveal({ id, n: Date.now() });
      editNewRow(() => fsGrid.current, id, 'title');
    }
  }
  async function add(e?: FormEvent, start?: Mentionable) {
    e?.preventDefault();
    if (!confirmDiscard()) return false;
    let id = '';
    const title = newTitle.trim();
    if (await run(async () => {
      id = (await api.createJournalEntry(projectId, { title: title || null, entry_date: today(), visibility: 'private', body: start ? mentionHtml(start) : '' })).id;
    }, 'Added an entry. Only you can see it until you choose who else sees it.')) {
      setNewTitle('');
      setShow('all');
      open(id);
      return true;
    }
    return false;
  }

  /** Posts the composer's entry; Share with… opens it so its people can be picked. */
  async function post(e: FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    const empty = !newBody.replace(/<[^>]*>/g, '').trim();
    if (!title && empty) return add();
    if (newWho === 'some' && !confirmDiscard()) return;
    let id = '';
    const who = newWho;
    if (await run(async () => {
      id = (await api.createJournalEntry(projectId, { title: title || null, entry_date: today(), visibility: who === 'project' ? 'public' : 'private', body: newBody })).id;
    }, who === 'project' ? 'Posted. Everyone on the project can read it.' : who === 'me' ? 'Posted. Only you can see it.' : 'Posted. Pick who else sees it under Who sees it.')) {
      setNewTitle(''); setNewBody(''); setComposeKey((k) => k + 1); setComposing(false);
      setShow('all');
      if (who === 'some') open(id); else setReveal({ id, n: Date.now() });
    }
  }

  async function removeEntry(e: JournalEntry) {
    if (window.confirm(`Delete "${entryName(e)}"? This can't be undone.`) && await run(() => api.deleteJournalEntry(e.id), 'Deleted the entry.')) {
      if (selectedId === e.id) setSelectedId(null);
    }
  }

  function open(id: string) {
    fs.setFull(false);
    setSelectedId(id);
    setReveal({ id, n: Date.now() });
    scrollToForm(id);
  }
  useOpenFromLink((id) => entries.some((x) => x.id === id), open);

  // "Add journal entry" on a scene, day, person… (?new=<kind>:<id>) starts an entry that mentions it.
  const [params, setParams] = useSearchParams();
  const startKey = params.get('new');
  const starting = useRef(false);
  useEffect(() => {
    if (!startKey || !loaded || !mentionables || starting.current) return;
    starting.current = true;
    const next = new URLSearchParams(params);
    next.delete('new');
    setParams(next, { replace: true, state: window.history.state?.usr });
    const m = byKey.get(startKey);
    (m ? add(undefined, m) : Promise.resolve(false)).finally(() => { starting.current = false; });
  }, [startKey, loaded, mentionables]); // eslint-disable-line react-hooks/exhaustive-deps

  const selected = entries.find((x) => x.id === selectedId) ?? null;
  // The floating Add brings the New entry box (at the top of the feed) into view, ready to type.
  usePageAdds(loaded ? [{ key: 'journal-entry', label: 'New entry', icon: 'edit_note', go: () => goToAddForm(null, 'journal-compose') }] : []);

  if (!loaded) return <p className="text-muted">Loading…</p>;

  return (
    <div className="flex flex-col gap-4">
      <Section id="project.journal" title="Journal"
        summary="The production's diary. Public entries reach the whole team; private ones only you, or who you share with."
        actions={entries.length > 0 && !fs.full ? (
          <Segmented label="Show entries as" value={view} onChange={(v) => { if (confirmDiscard()) { setSelectedId(null); setView(v); } }}
            options={[{ value: 'feed', label: 'Feed', icon: 'view_agenda' }, { value: 'table', label: 'Table', icon: 'table_rows' }]} />
        ) : undefined}>
        {/* Write an entry straight into the feed: who sees it is picked here; Share with… opens it to pick the people. */}
        <form id="journal-compose" className="card journal-compose" onSubmit={post} onFocus={() => setComposing(true)}>
          <span className="label" id="journal-new-label">New entry</span>
          <Suspense fallback={<textarea className="field" readOnly rows={3} aria-labelledby="journal-new-label" />}>
            <JournalEditor key={composeKey} value={newBody} onChange={setNewBody} mentionables={mentionables} compact control={composer}
              placeholder="What happened today? Type @ to mention someone." label="New entry: what happened today? Type @ to mention someone." />
          </Suspense>
          {(composing || newTitle) && (
            <label className="label">Title (optional)
              <input className="field" placeholder="e.g. Day 2 wrap" value={newTitle} maxLength={200} onChange={(e) => setNewTitle(e.target.value)} />
            </label>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Segmented label="Who sees the new entry" value={newWho} onChange={setNewWho}
              options={[{ value: 'project', label: 'Public', icon: 'public' }, { value: 'me', label: 'Private', icon: 'lock' }, { value: 'some', label: 'Share with…', icon: 'group' }]} />
            <span className="flex-1" />
            <button type="button" className="btn-link inline-flex min-h-11 items-center gap-1.5 px-3" title="Mention a scene, shoot day, location, task, character, element or person"
              onMouseDown={(e) => e.preventDefault()} onClick={() => composer.current?.mention()}>
              <Icon name="attach_file" size={18} />Link an item
            </button>
            <button type="submit" className="btn !w-auto" data-pin><Icon name="send" size={18} />Post</button>
          </div>
        </form>
        <PageError error={error} />
        {notice && <p className="notice">{notice}</p>}
        <div className="mb-3">
          <FilterChips label="Show" value={view === 'feed' && !fs.full ? show : quick.value ?? 'custom'} onChange={setShow} options={SHOWS} />
        </div>
        {entries.length > 0 && view === 'feed' && !fs.full ? null : entries.length > 0 ? (
          <TableHint more="Select an entry to read it, or to write and format it if it's yours. Tap Who sees it or Shared with to pick from its list. Double-tap (or double-click) a date, title or tags to type a change. You can only change your own entries. Filter Mentions to see every entry about one scene, day or person.">
            Type in Search to find entries by any word, or select one to read it.
          </TableHint>
        ) : !fs.full && (
          <EmptyStart title="No journal entries yet" help="project/journal" helpLabel="How the journal works">
            <p>A log of how the production is going: what happened on a day, decisions, things to remember. Public entries reach the whole team; private ones only you, or who you share with.</p>
            <p>Write the first one in New entry above, pick who sees it, and tap Post.</p>
          </EmptyStart>
        )}
        {view === 'feed' && !fs.full && entries.length > 0 && (
          <CardSearch text={search.text} onChange={search.setText} shown={search.shown.length} total={shown.length} what="entries" placeholder="Search entries" />
        )}
        {view === 'feed' && !fs.full && entries.length > 0 && (
          <div className="flex flex-col gap-3">
            {!shown.length && <p className="text-muted">No entries to show.</p>}
            {search.shown.slice(0, Math.max(feed.count, search.shown.findIndex((x) => x.id === selectedId) + 1)).map((e) => {
              const tag = visTag(e, me);
              const mine = e.author_id === me;
              const toggle = () => { if (selectedId === e.id) { if (confirmDiscard()) setSelectedId(null); } else if (confirmDiscard()) open(e.id); };
              return (
              <div key={e.id} className="flex flex-col gap-3">
                {/* Tapping the post (not a link or button in it) opens it. */}
                <article className={`card journal-post ${selectedId === e.id ? 'on' : ''}`}
                  onClick={(ev) => { if (!(ev.target as HTMLElement).closest('a, button, [role="menu"]')) toggle(); }}>
                  <header className="flex items-center gap-3">
                    <Avatar id={e.author_id} name={displayName(e.author)} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <b>{displayName(e.author)}{mine ? ' (you)' : ''}</b>
                      <small className="text-muted">{postedWhen(e.created_at, e.entry_date)}</small>
                    </span>
                    <span className={`chip-status gap-1 ${tag.cls}`}><Icon name={tag.icon} size={16} />{tag.text}</span>
                    <Menu label={`More for ${entryName(e)}`} buttonClass="icon-btn" button={<Icon name="more_vert" />}>
                      {(close) => (
                        <>
                          <MenuItem onSelect={() => { close(); toggle(); }}>{selectedId === e.id ? 'Close' : mine ? 'Edit' : 'Open'}</MenuItem>
                          {(mine || (isAdmin && e.visibility === 'public')) && <MenuItem danger onSelect={() => { close(); void removeEntry(e); }}>Delete</MenuItem>}
                        </>
                      )}
                    </Menu>
                  </header>
                  {e.title && <h3 className="m-0 text-lg font-semibold">{e.title}</h3>}
                  <div className="journal-body"><JournalText html={e.body} projectId={projectId} mentionables={mentionables} /></div>
                  {e.tag_ids.length > 0 && <p className="m-0 text-sm text-muted">{e.tag_ids.map((id) => tagName.get(id)).filter(Boolean).join(', ')}</p>}
                  <MentionChips html={e.body} projectId={projectId} mentionables={mentionables} />
                </article>
                {selected?.id === e.id && (
                  <EntryPanel key={selected.id} entry={selected} me={me} isAdmin={isAdmin} companyId={project.company_id} projectId={projectId}
                    people={people} tags={tags} mentionables={mentionables} run={run} onDeleted={() => setSelectedId(null)} onClose={() => { if (confirmDiscard()) setSelectedId(null); }} />
                )}
              </div>
              );
            })}
            <FeedMore sentinel={feed.sentinel} hasMore={feed.hasMore} onMore={feed.more} shown={feed.count} total={search.shown.length} />
          </div>
        )}
        {(view === 'table' || fs.full) && (
        <div className="flex flex-col gap-4">
          <FullScreenTable fs={fs} title="Journal" summary={entries.length ? `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}` : undefined} messages={<>{error && <p className="error">{error}</p>}{notice && <p className="notice">{notice}</p>}</>}>
            {(t) => (
            <InmanGrid stateId="project.journal" searchKey="project.journal" options={options} rows={rows} columnsTarget={t.columnsTarget} onReady={(g) => { fsGrid.current = g; quick.onReady(g); }} height={t.height ?? gridHeight(124, rows.length, 460)} reveal={reveal}
              on={{
                filterChanged: quick.onFilterChanged,
                cellValueChanged: saveCell,
                selectionChanged: (r: EntryRow[]) => { const id = r[0]?.id ?? null; if (id !== selectedId && confirmDiscard()) setSelectedId(id); },
              }} />
            )}
          </FullScreenTable>
          {selected && !fs.full && (
            <EntryPanel key={selected.id} entry={selected} me={me} isAdmin={isAdmin} companyId={project.company_id} projectId={projectId}
              people={people} tags={tags} mentionables={mentionables} run={run} onDeleted={() => setSelectedId(null)} onClose={() => { if (confirmDiscard()) setSelectedId(null); }} />
          )}
        </div>
        )}
      </Section>
    </div>
  );
}

function EntryPanel({ entry: e, me, isAdmin, companyId, projectId, people, tags, mentionables, run, onDeleted, onClose }: {
  entry: JournalEntry; me: string; isAdmin: boolean; companyId: string; projectId: string; people: Person[]; tags: TaskTag[];
  mentionables: Mentionable[] | null; run: Run; onDeleted: () => void; onClose: () => void;
}) {
  const mine = e.author_id === me;
  const name = entryName(e);
  const canDelete = mine || (isAdmin && e.visibility === 'public');
  async function remove() {
    if (window.confirm(`Delete "${name}"? This can't be undone.`) && await run(() => api.deleteJournalEntry(e.id), 'Deleted the entry.')) onDeleted();
  }
  return (
    <aside data-pin-scope data-form-for={e.id} data-form-label={name} className="item-form">
      <div className="item-form-head">
        <Avatar id={e.author_id} name={displayName(e.author)} className="avatar-lg" />
        <div className="min-w-0 flex-1">
          <h3 className="m-0 break-words text-xl font-semibold">{name}</h3>
          <p className="m-0 text-sm text-muted">{displayName(e.author)}{mine ? ' (you)' : ''} · {postedWhen(e.created_at, e.entry_date)}</p>
          <span className={`chip-status mt-1 gap-1 ${visTag(e, me).cls}`}><Icon name={visTag(e, me).icon} size={16} />{visTag(e, me).text}</span>
        </div>
        <FormClose onClose={onClose} />
      </div>
      {mine
        ? <EntryForm entry={e} projectId={projectId} companyId={companyId} people={people} tags={tags} mentionables={mentionables} run={run}
          after={<>
            {isAdmin && e.visibility === 'public' && <ItemHistory companyId={companyId} kind="journal_entries" id={e.id} refresh={e.updated_at} />}
            {canDelete && <button type="button" className="btn btn-danger sm:w-auto sm:self-start" onClick={remove}>Delete entry</button>}
          </>} />
        : (
          <div className="flex flex-col gap-2 p-4 sm:px-6">
            <EntryView entry={e} projectId={projectId} people={people} tags={tags} mentionables={mentionables} />
            {isAdmin && e.visibility === 'public' && <ItemHistory companyId={companyId} kind="journal_entries" id={e.id} refresh={e.updated_at} />}
            {canDelete && <button type="button" className="btn btn-danger sm:w-auto sm:self-start" onClick={remove}>Delete entry</button>}
          </div>
        )}
    </aside>
  );
}

/** The items an entry mentions, each linking to its page. */

/** What an entry mentions, as small link chips under a post in the feed. */
function MentionChips({ html, projectId, mentionables }: { html: string; projectId: string; mentionables: Mentionable[] | null }) {
  const byKey = new Map((mentionables ?? []).map((m) => [m.key, m]));
  const list = mentionsIn(html).filter((m) => m.kind !== 'person' && byKey.has(m.key));
  if (!list.length) return <span />;
  return (
    <span className="flex flex-wrap gap-2">
      {list.map((m) => {
        const to = mentionPath(projectId, m.kind, m.id);
        const label = byKey.get(m.key)!.label;
        // Short, like the design: "Scene 5", "Day 2", "Hollow Creek Trailhead"; the full name is the tooltip.
        const short = m.kind === 'scene' ? label.split(':')[0] : m.kind === 'shoot_day' ? label.split(',')[0] : label;
        return to ? <Link key={m.key} to={to} className="chip no-underline" title={`Open ${mentionName(m.kind, label)}`}><Icon name="link" size={16} />{short}</Link> : null;
      })}
    </span>
  );
}

function MentionList({ html, projectId, mentionables }: { html: string; projectId: string; mentionables: Mentionable[] | null }) {
  const list = mentionsIn(html);
  const byKey = new Map((mentionables ?? []).map((m) => [m.key, m]));
  if (!list.length) return <p className="hint">Nothing mentioned yet. Type @ in the text to mention a scene, shoot day, location, task, character, element or person.</p>;
  return (
    <ul className="flex flex-wrap gap-x-4">
      {list.map((m) => {
        const now = byKey.get(m.key);
        const to = now ? mentionPath(projectId, m.kind, m.id) : null;
        return (
          <li key={m.key} className="min-w-0">
            {to
              ? <OpenLink to={to} title={`Open ${now!.label} on the ${kindInfo(m.kind)?.page} page`}>{mentionName(m.kind, now!.label)}</OpenLink>
              : <span className="inline-flex min-h-11 items-center text-sm text-muted sm:min-h-0">{m.label} {mentionables ? '(deleted)' : ''}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/** Someone else's entry, to read. */
function EntryView({ entry: e, projectId, people, tags, mentionables }: {
  entry: JournalEntry; projectId: string; people: Person[]; tags: TaskTag[]; mentionables: Mentionable[] | null;
}) {
  const shared = e.shared_with.map((id) => people.find((p) => p.id === id)?.name ?? 'Someone who left the project');
  const tagNames = e.tag_ids.map((id) => tags.find((t) => t.id === id)?.name).filter(Boolean);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted">
        {longDate(e.entry_date)} · Written by {displayName(e.author)} · {e.visibility === 'public' ? audienceLabel('project') : 'Shared with you'}
      </p>
      <Section id="project.journal.text" title="Entry" level="h4">
        <JournalText html={e.body} projectId={projectId} mentionables={mentionables} />
      </Section>
      <Section id="project.journal.mentions" title="Mentions" level="h4" summary={mentionsIn(e.body).length || undefined}>
        <MentionList html={e.body} projectId={projectId} mentionables={mentionables} />
      </Section>
      {(e.visibility === 'private' || tagNames.length > 0) && (
        <Section id="project.journal.about" title="Who sees it and tags" level="h4">
          <div className="flex flex-col gap-1 text-sm">
            {e.visibility === 'private' && <p>Shared with: {shared.join(', ')}</p>}
            <p>Tags: {tagNames.length ? tagNames.join(', ') : 'none'}</p>
          </div>
        </Section>
      )}
    </div>
  );
}

/** The author's form: every change is held until Save. */
function EntryForm({ entry: e, projectId, companyId, people, tags, mentionables, run, after }: {
  entry: JournalEntry; projectId: string; companyId: string; people: Person[]; tags: TaskTag[]; mentionables: Mentionable[] | null; run: Run;
  /** History and Delete, under the form's sections. */
  after?: React.ReactNode;
}) {
  const initial = useMemo(() => ({
    entry_date: e.entry_date, title: e.title ?? '', audience: audienceOf(e) as Audience, shared: e.shared_with,
    tags: e.tag_ids, body: e.body,
  }), [e]);
  const [draft, setDraft] = useState(initial);
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
  const changed = draft.entry_date !== initial.entry_date || draft.title.trim() !== initial.title || draft.audience !== initial.audience
    || (draft.audience === 'chosen' && !same(draft.shared, initial.shared)) || !same(draft.tags, initial.tags) || draft.body !== initial.body;
  useUnsaved(changed);
  // Show changes made in the table unless something here is unsaved.
  useFollowSaved(initial, draft, () => setDraft(initial));
  const set = <K extends keyof typeof initial>(k: K, v: (typeof initial)[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const choices = useMemo(() => people.filter((p) => p.id !== e.author_id), [people, e.author_id]);

  async function createTag(name: string) {
    // A new tag joins the company's list straight away; it goes on this entry when you save.
    let made: TaskTag | null = null;
    await run(async () => { made = await api.createTaskTag(companyId, name); });
    return made;
  }

  async function save(ev: FormEvent) {
    ev.preventDefault();
    await run(async () => {
      if (!draft.entry_date) throw new Error('An entry needs a date.');
      if (draft.audience === 'chosen' && !draft.shared.length) throw new Error('Pick at least one person to share it with, or choose Only me.');
      // People newly mentioned in a private entry who can't see it: ask whether to share it with them too.
      // (Mentioning someone never shares an entry by itself: it may be a private note about them.)
      let audience = draft.audience;
      let shared = draft.audience === 'chosen' ? draft.shared : [];
      if (audience !== 'project') {
        const before = new Set(mentionsIn(initial.body).map((m) => m.key));
        const newcomers = mentionsIn(draft.body)
          .filter((m) => m.kind === 'person' && !before.has(m.key) && m.id !== e.author_id && !shared.includes(m.id))
          .map((m) => choices.find((p) => p.id === m.id))
          .filter((p): p is Person => !!p);
        if (newcomers.length) {
          const names = newcomers.map((p) => p.name);
          const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
          if (window.confirm(`You mentioned ${list}, who can't see this entry. Also share it with ${newcomers.length === 1 ? 'them' : 'them all'}?\n\nOK shares it. Cancel saves it without sharing.`)) {
            audience = 'chosen';
            shared = [...shared, ...newcomers.map((p) => p.id)];
            setDraft((d) => ({ ...d, audience: 'chosen', shared }));
          }
        }
      }
      const patch: JournalEntryInput = {};
      if (draft.entry_date !== initial.entry_date) patch.entry_date = draft.entry_date;
      if (draft.title.trim() !== initial.title) patch.title = draft.title.trim() || null;
      if (draft.body !== initial.body) patch.body = isBlank(draft.body) && !mentionsIn(draft.body).length ? '' : draft.body;
      if (!same(draft.tags, initial.tags)) patch.tag_ids = draft.tags;
      if (audience !== initial.audience || (audience === 'chosen' && !same(shared, initial.shared))) {
        patch.visibility = audience === 'project' ? 'public' : 'private';
        if (audience !== 'project') patch.shared_with = audience === 'chosen' ? shared : [];
      }
      await api.updateJournalEntry(e.id, patch);
    }, 'Saved the entry.');
  }

  return (
    <form className="flex flex-col" onSubmit={save}>
      <div className="flex flex-col gap-2 p-4 sm:px-6">
      <Section id="project.journal.entry" title="Entry" level="h4">
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] md:gap-x-4">
            <label className="label">Date
              <input type="date" className="field" value={draft.entry_date} required onChange={(x) => set('entry_date', x.target.value)} />
            </label>
            <label className="label">Title
              <input className="field" value={draft.title} maxLength={200} placeholder="Optional, e.g. Day 2 wrap" onChange={(x) => set('title', x.target.value)} />
            </label>
          </div>
          <div className="label">
            <span id={`text-${e.id}`}>Text</span>
            <Suspense fallback={<p className="hint">Loading the editor…</p>}>
              <JournalEditor value={draft.body} onChange={(html) => set('body', html)} mentionables={mentionables} label="Entry text" />
            </Suspense>
          </div>
        </div>
      </Section>
      <Section id="project.journal.mentions" title="Mentions" level="h4" summary={mentionsIn(draft.body).length || undefined}>
        <MentionList html={draft.body} projectId={projectId} mentionables={mentionables} />
      </Section>
      <Section id="project.journal.who" title="Who sees it" level="h4" summary={audienceLabel(draft.audience)}>
        <fieldset className="flex flex-col gap-1">
          <legend className="sr-only">Who sees it</legend>
          {AUDIENCES.map((a) => (
            <label key={a.value} className="check items-start py-1">
              <input type="radio" name={`audience-${e.id}`} className="mt-0.5" checked={draft.audience === a.value} onChange={() => set('audience', a.value)} />
              <span className="flex flex-col"><span className="font-medium">{a.label}</span><span className="hint">{a.hint}</span></span>
            </label>
          ))}
        </fieldset>
        {draft.audience === 'chosen' && (
          <div className="mt-2">
            <TagPicker tags={choices} selected={draft.shared} onChange={(ids) => set('shared', ids)} noun="person" listLabel="Shared with" maxLength={80} />
          </div>
        )}
      </Section>
      <Section id="project.journal.tags" title="Tags" level="h4" summary={draft.tags.length || undefined}>
        <TagPicker tags={tags} selected={draft.tags} onChange={(ids) => set('tags', ids)} onCreate={createTag} listLabel="Tags on this entry" />
      </Section>
      <p className="hint">Added {tableDate(e.created_at)}{e.updated_at !== e.created_at ? `, last changed ${tableDate(e.updated_at)}` : ''}.</p>
      {after}
      </div>
      <div className="item-form-foot">
        <button type="button" className="btn-link inline-flex min-h-11 items-center gap-1.5 px-3" disabled={!changed} onClick={() => setDraft(initial)}><Icon name="undo" size={20} />Undo changes</button>
        {changed && <span className="hint">Unsaved changes</span>}
        <button type="submit" className="btn ml-auto !w-auto" disabled={!changed} data-pin="2"><Icon name="check" size={20} />Save</button>
      </div>
    </form>
  );
}
