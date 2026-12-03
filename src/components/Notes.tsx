import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Section } from './Section';
import { api, type Note } from '../lib/api';
import { useAuth } from '../lib/auth';
import { displayName, errorText } from '../lib/format';
import { useUnsaved } from '../lib/unsaved';
import { NoteBox } from './NoteBox';
import { NoteText } from './NoteText';

/** What an empty note box says. */
export const NOTE_PLACEHOLDER = 'Add a note… (type @ to mention someone or something)';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Loads, adds, edits and deletes one item's notes. */
interface NoteStore {
  list: () => Promise<Note[]>;
  add: (body: string) => Promise<unknown>;
  update: (id: string, body: string) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
}

/** The notes on one task: anyone on the project adds them, authors edit their own. */
export function TaskNotes({ taskId, canManage }: { taskId: string; canManage: boolean }) {
  const store = useMemo<NoteStore>(() => ({
    list: () => api.taskNotes(taskId),
    add: (body) => api.addTaskNote(taskId, body),
    update: api.updateTaskNote,
    remove: api.deleteTaskNote,
  }), [taskId]);
  return <Notes sectionId="task.notes" store={store} canManage={canManage} />;
}

/** The notes on one scene, kept apart from its details and shot list. */
export function SceneNotes({ sceneId, canManage, bare, actions }: { sceneId: string; canManage: boolean; bare?: boolean; actions?: ReactNode }) {
  const store = useMemo<NoteStore>(() => ({
    list: () => api.sceneNotes(sceneId),
    add: (body) => api.addSceneNote(sceneId, body),
    update: api.updateSceneNote,
    remove: api.deleteSceneNote,
  }), [sceneId]);
  return <Notes sectionId="project.scenes.notes" store={store} canManage={canManage} bare={bare} actions={actions} />;
}

/** The notes on one character. */
export function CharacterNotes({ characterId, canManage }: { characterId: string; canManage: boolean }) {
  const store = useMemo<NoteStore>(() => ({
    list: () => api.characterNotes(characterId),
    add: (body) => api.addCharacterNote(characterId, body),
    update: api.updateCharacterNote,
    remove: api.deleteCharacterNote,
  }), [characterId]);
  return <Notes sectionId="project.characters.notes" store={store} canManage={canManage} />;
}

/**
 * An item's notes, oldest first: anyone who can see the item adds them, authors edit
 * their own, and the author or an admin (canManage) deletes one. Adding happens at once.
 */
function Notes({ sectionId, store, canManage, bare, actions }: {
  sectionId: string; store: NoteStore; canManage: boolean;
  /** Without the collapsible Notes heading, for a window that has its own title. */
  bare?: boolean;
  /** Links beside the Notes heading. */
  actions?: ReactNode;
}) {
  const { session } = useAuth();
  const me = session?.user.id;
  const [notes, setNotes] = useState<Note[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A half-written note, or an edit in progress, counts as unsaved.
  useUnsaved(Boolean(draft.trim()) || Boolean(editing && editing.body.trim() !== notes.find((n) => n.id === editing.id)?.body));

  const load = useCallback(async () => {
    try { setNotes(await store.list()); } catch (e) { setError(errorText(e)); }
    setLoaded(true);
  }, [store]);
  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try { await fn(); } catch (e) { setError(errorText(e)); return false; }
    await load();
    return true;
  };

  async function add(e: FormEvent) {
    e.preventDefault();
    const body = draft.trim();
    if (body && await run(() => store.add(body))) setDraft('');
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (editing && await run(() => store.update(editing.id, editing.body.trim()))) setEditing(null);
  }

  async function remove(n: Note) {
    if (window.confirm('Delete this note?')) await run(() => store.remove(n.id));
  }

  const body = (
    <>
      {error && <p className="error">{error}</p>}
      {!loaded ? <p className="hint">Loading notes…</p> : !notes.length && <p className="hint">No notes yet.</p>}
      {/* In a form the list scrolls in its own box; the floating notes window scrolls as a whole. */}
      <ul className={`flex flex-col gap-2 ${bare ? '' : 'section-scroll'}`}>
        {notes.map((n) => (
          <li key={n.id} className="rounded-lg border border-line p-2">
            <p className="text-xs text-muted">
              {displayName(n.author)} · {when(n.created_at)}{n.updated_at > n.created_at ? ' · edited' : ''}
            </p>
            {editing?.id === n.id ? (
              <form className="mt-1 flex flex-col gap-2" onSubmit={saveEdit}>
                <NoteBox rows={3} value={editing.body} maxLength={5000} autoFocus label="Edit note"
                  onChange={(body) => setEditing({ id: n.id, body })} />
                <div className="flex gap-2">
                  <button type="submit" className="btn" disabled={!editing.body.trim()}>Save</button>
                  <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
                </div>
              </form>
            ) : (
              <>
                <p className="mt-1"><NoteText text={n.body} /></p>
                {(n.author_id === me || canManage) && (
                  <div className="mt-1 flex gap-3 text-sm">
                    {n.author_id === me && <button type="button" className="btn-link" onClick={() => setEditing({ id: n.id, body: n.body })}>Edit</button>}
                    <button type="button" className="btn-link" onClick={() => remove(n)}>Delete</button>
                  </div>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
      <form className="flex flex-col gap-2" onSubmit={add}>
        <NoteBox rows={2} placeholder={NOTE_PLACEHOLDER} label="New note" value={draft} maxLength={5000} onChange={setDraft} />
        <button type="submit" className="btn btn-secondary" disabled={!draft.trim()}>Add note</button>
      </form>
    </>
  );
  if (bare) return <div className="flex flex-col gap-2">{body}</div>;
  return (
    <Section id={sectionId} title="Notes" level="h4" summary={notes.length || undefined} actions={actions} bodyClassName="flex flex-col gap-2">
      {body}
    </Section>
  );
}
