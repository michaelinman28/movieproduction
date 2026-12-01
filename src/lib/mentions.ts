// @ mentions in notes. A note is plain text; a mention inside it is kept as a short
// token, `@[Scene 3: Kitchen](scene:<id>)`: the name it was written with and the item
// it points to. The app shows a token as a link to the item under its name today
// (src/components/NoteText.tsx); call sheets, the public call sheet links and print
// show it as plain words ("@Scene 3: Kitchen"). The Journal keeps its mentions in its
// own formatted text (src/lib/journal.ts); both offer the same things to mention.
import { useEffect, useState } from 'react';
import { api, DATA_CHANGED } from './api';
import { gridEsc, gridLinkHtml } from '../components/LatticeGrid';
import { MENTION_KINDS, mentionPath, mentionableItems, peopleAndPlaces, type MentionKind, type Mentionable } from './journal';
import { useProject } from '../pages/project/ProjectLayout';

const KINDS = MENTION_KINDS.map((k) => k.kind).join('|');
/** One mention token. Group 1: the name written, 2: the kind, 3: the item's id. */
const TOKEN = new RegExp(`@\\[([^\\]\\n]{0,200})\\]\\((${KINDS}):([\\w-]{1,64})\\)`, 'g');

export interface NoteMention { key: string; kind: MentionKind; id: string; label: string }
export type NotePart = string | NoteMention;

/** The token for one mention. */
export function mentionToken(kind: string, id: string, label: string) {
  return `@[${label.replace(/[\]\n]/g, ' ').trim().slice(0, 200)}](${kind}:${id})`;
}

/** A note split into its words and its mentions, in order. */
export function noteParts(text: string | null | undefined): NotePart[] {
  const out: NotePart[] = [];
  if (!text) return out;
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index! > at) out.push(text.slice(at, m.index));
    out.push({ key: `${m[2]}:${m[3]}`, kind: m[2] as MentionKind, id: m[3], label: m[1] });
    at = m.index! + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/** Whether a note has any mention in it. */
export const hasMentions = (text: string | null | undefined) => Boolean(text && noteParts(text).some((p) => typeof p !== 'string'));

/** A note as plain words: each mention as "@" and the name it was written with. */
export function notePlain(text: string | null | undefined): string {
  return noteParts(text).map((p) => (typeof p === 'string' ? p : `@${p.label}`)).join('');
}

/** The items a note mentions, each once, in the order they first appear. */
export function noteMentions(text: string | null | undefined): NoteMention[] {
  const seen = new Map<string, NoteMention>();
  for (const p of noteParts(text)) if (typeof p !== 'string' && !seen.has(p.key)) seen.set(p.key, p);
  return [...seen.values()];
}

/**
 * A note edited as plain words (in a table cell) back into a note with mentions: an
 * "@Name" still in the words keeps the mention it had, and "@" followed by the exact
 * name of something on the project becomes a new mention (when only one thing has
 * that name). Anything else stays as typed.
 */
export function relinkMentions(plain: string, before: string | null | undefined, mentionables: Mentionable[] | null): string {
  const byLabel = new Map<string, string>();
  // Names on the project that more than one thing shares can't be told apart.
  const counts = new Map<string, number>();
  for (const m of mentionables ?? []) counts.set(m.label, (counts.get(m.label) ?? 0) + 1);
  for (const m of mentionables ?? []) if (counts.get(m.label) === 1 && m.label.trim()) byLabel.set(m.label, mentionToken(m.kind, m.id, m.label));
  // The mentions the note already had win over a name match.
  for (const m of noteMentions(before)) if (m.label.trim()) byLabel.set(m.label, mentionToken(m.kind, m.id, m.label));
  if (!byLabel.size || !plain.includes('@')) return plain;
  const labels = [...byLabel.keys()].sort((a, b) => b.length - a.length);
  let out = '';
  let i = 0;
  while (i < plain.length) {
    const prev = i ? plain[i - 1] : ' ';
    if (plain[i] === '@' && !/[\w@]/.test(prev)) {
      const label = labels.find((l) => plain.startsWith(l, i + 1) && !/[\w]/.test(plain[i + 1 + l.length] ?? ' '));
      if (label) { out += byLabel.get(label); i += 1 + label.length; continue; }
    }
    out += plain[i];
    i += 1;
  }
  return out;
}

/** How long a note reads (mentions count as their names), for "N of max characters". */
export const noteLength = (text: string) => notePlain(text).length;

// ---- What can be mentioned on the project ---------------------------------------

// The scenes, shoot days, tasks, characters and elements of a project, loaded once and
// shared by every note box and note on the page; loaded again after a change.
type Loaded = { list: Mentionable[] | null; stale: boolean; loading: boolean; subs: Set<() => void> };
const cache = new Map<string, Loaded>();
let listening = false;

function entry(projectId: string) {
  let e = cache.get(projectId);
  if (!e) { e = { list: null, stale: true, loading: false, subs: new Set() }; cache.set(projectId, e); }
  if (!listening) {
    listening = true;
    // A change anywhere may add, rename or delete something; reload when next needed.
    window.addEventListener(DATA_CHANGED, () => { for (const c of cache.values()) c.stale = true; });
  }
  return e;
}

function load(projectId: string) {
  const e = entry(projectId);
  if (e.loading || !e.stale) return;
  e.loading = true;
  e.stale = false;
  Promise.all([api.scenes(projectId), api.shootDays(projectId), api.tasks(projectId), api.characters(projectId), api.elements(projectId)])
    .then(([scenes, days, tasks, characters, elements]) => {
      e.list = mentionableItems(scenes, days, tasks, characters, elements);
    })
    .catch(() => { e.list = e.list ?? []; })
    .finally(() => { e.loading = false; e.subs.forEach((s) => s()); });
}

/**
 * Everything on the project that a note can mention, with today's names, or null while
 * loading. `refresh()` loads it again if anything changed since (note boxes call it when
 * they get the cursor, so something added a moment ago can be mentioned).
 */
export function useNoteMentionables(): { mentionables: Mentionable[] | null; refresh: () => void } {
  const { projectId, team, locations } = useProject();
  const [, redraw] = useState(0);
  useEffect(() => {
    const e = entry(projectId);
    const sub = () => redraw((n) => n + 1);
    e.subs.add(sub);
    if (!e.list) load(projectId);
    return () => { e.subs.delete(sub); };
  }, [projectId]);
  const e = entry(projectId);
  return {
    mentionables: e.list ? [...e.list, ...peopleAndPlaces(team, locations)] : null,
    refresh: () => load(projectId),
  };
}


// ---- Notes in tables -------------------------------------------------------------------

/**
 * A note's table cell: its words, with each mention linking to the item (shown with the
 * name it was written with). The cell itself edits the plain words (notePlain), and
 * relinkMentions puts the mentions back on save.
 */
export function gridNoteHtml(text: string | null | undefined, projectId: string): string {
  return noteParts(text).map((p) => {
    if (typeof p === 'string') return gridEsc(p);
    const to = mentionPath(projectId, p.kind, p.id);
    return to ? gridLinkHtml(`@${p.label}`, to, `Open ${p.label}`) : gridEsc(`@${p.label}`);
  }).join('');
}
