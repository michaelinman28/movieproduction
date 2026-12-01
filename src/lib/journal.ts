// The project journal: who can see an entry, the items an entry can mention, and
// reading an entry's formatted text (HTML from the editor) as plain words.
import { useEffect, useState } from 'react';
import { api, type JournalEntry, type Location, type ProjectMember } from './api';
import { displayName, shortDate } from './format';
import { itemPath } from './links';

/** Who sees an entry, as the person picks it. Stored as private (with or without shares) or public. */
export type Audience = 'me' | 'chosen' | 'project';
export const AUDIENCES: { value: Audience; label: string; hint: string }[] = [
  { value: 'me', label: 'Only me', hint: 'Nobody else sees it, not even company admins.' },
  { value: 'chosen', label: 'Me and people I choose', hint: 'Pick people from the project team. They see who else has it.' },
  { value: 'project', label: 'Everyone on the project', hint: 'The project team and company admins.' },
];
export const audienceOf = (e: Pick<JournalEntry, 'visibility' | 'shared_with'>): Audience =>
  e.visibility === 'public' ? 'project' : e.shared_with.length ? 'chosen' : 'me';
export const audienceLabel = (a: Audience) => AUDIENCES.find((x) => x.value === a)!.label;
/** Who sees an entry, said from where the reader stands: someone else's private entry is "Shared with you". */
export const audienceFor = (e: Pick<JournalEntry, 'visibility' | 'shared_with' | 'author_id'>, me: string | undefined) =>
  e.author_id !== me && e.visibility === 'private' ? 'Shared with you' : audienceLabel(audienceOf(e));

/** What can be mentioned with @, and the page each lives on. */
export type MentionKind = 'scene' | 'shoot_day' | 'location' | 'task' | 'character' | 'element' | 'person';
export const MENTION_KINDS: { kind: MentionKind; label: string; page: string }[] = [
  { kind: 'scene', label: 'Scene', page: 'Scenes' },
  { kind: 'shoot_day', label: 'Shoot day', page: 'Shoot days' },
  { kind: 'location', label: 'Location', page: 'Locations' },
  { kind: 'task', label: 'Task', page: 'Tasks' },
  { kind: 'character', label: 'Character', page: 'Characters' },
  { kind: 'element', label: 'Element', page: 'Elements' },
  { kind: 'person', label: 'Person', page: 'Team' },
];
export const kindInfo = (k: string) => MENTION_KINDS.find((x) => x.kind === k);

export interface Mentionable { key: string; kind: MentionKind; id: string; label: string }

/** "Scene 3: Kitchen", "Day 2, Tue, Dec 8", "Person: Rosa Diaz": the kind first unless the name already says it. */
export function mentionName(kind: string, label: string) {
  const k = kindInfo(kind)?.label ?? '';
  return !k || label.startsWith(k) || (kind === 'shoot_day' && label.startsWith('Day ')) ? label : `${k}: ${label}`;
}

/** The address of a mentioned item's home page. */
export function mentionPath(projectId: string, kind: string, id: string): string | null {
  switch (kind) {
    case 'scene': return itemPath.scene(projectId, id);
    case 'shoot_day': return itemPath.shootDay(projectId, id);
    case 'location': return itemPath.location(projectId, id);
    case 'task': return itemPath.task(projectId, id);
    case 'character': return itemPath.character(projectId, id);
    case 'element': return itemPath.element(projectId, id);
    case 'person': return itemPath.teamMember(projectId, id);
    default: return null;
  }
}

const keyOf = (kind: MentionKind, id: string) => `${kind}:${id}`;

type Loaded<F extends (...a: never[]) => Promise<unknown>> = Awaited<ReturnType<F>>;

/** The scenes, shoot days, tasks, characters and elements that can be mentioned, with today's names. */
export function mentionableItems(
  scenes: Loaded<typeof api.scenes>, days: Loaded<typeof api.shootDays>, tasks: Loaded<typeof api.tasks>,
  characters: Loaded<typeof api.characters>, elements: Loaded<typeof api.elements>,
): Mentionable[] {
  return [
    ...scenes.map((s) => ({ key: keyOf('scene', s.id), kind: 'scene' as const, id: s.id, label: `Scene ${s.number}${s.set_name ? `: ${s.set_name}` : ''}` })),
    ...days.map((d) => ({ key: keyOf('shoot_day', d.id), kind: 'shoot_day' as const, id: d.id, label: `Day ${d.day_number}, ${shortDate(d.shoot_date)}${d.title ? `: ${d.title}` : ''}` })),
    ...tasks.map((t) => ({ key: keyOf('task', t.id), kind: 'task' as const, id: t.id, label: t.title })),
    ...characters.map((c) => ({ key: keyOf('character', c.id), kind: 'character' as const, id: c.id, label: c.name })),
    ...elements.map((e) => ({ key: keyOf('element', e.id), kind: 'element' as const, id: e.id, label: e.name })),
  ];
}

/** The project's locations and team, which come from the project layout. */
export function peopleAndPlaces(team: ProjectMember[], locations: Location[]): Mentionable[] {
  return [
    ...locations.map((l) => ({ key: keyOf('location', l.id), kind: 'location' as const, id: l.id, label: l.name })),
    ...team.map((m) => ({ key: keyOf('person', m.user_id), kind: 'person' as const, id: m.user_id, label: displayName(m.profile) })),
  ];
}

/**
 * Everything on the project that can be mentioned, with today's names. The team and
 * locations come from the project layout; the rest is loaded here.
 */
export function useMentionables(projectId: string, team: ProjectMember[], locations: Location[]) {
  const [loaded, setLoaded] = useState<Mentionable[] | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([
      api.scenes(projectId), api.shootDays(projectId), api.tasks(projectId), api.characters(projectId), api.elements(projectId),
    ]).then((all) => { if (live) setLoaded(mentionableItems(...all)); })
      .catch(() => { if (live) setLoaded([]); });
    return () => { live = false; };
  }, [projectId]);
  return loaded ? [...loaded, ...peopleAndPlaces(team, locations)] : null;
}

/** The items an entry's text mentions, in the order they first appear: [kind:id, the name it was written with]. */
export function mentionsIn(html: string): { key: string; kind: string; id: string; label: string }[] {
  const seen = new Map<string, { key: string; kind: string; id: string; label: string }>();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll<HTMLElement>('span[data-type="mention"]').forEach((el) => {
    const key = el.dataset.id ?? '';
    const [kind, id] = key.split(':');
    if (kind && id && !seen.has(key)) seen.set(key, { key, kind, id, label: el.dataset.label || el.textContent?.replace(/^@/, '') || '' });
  });
  return [...seen.values()];
}

/** An entry's text as plain words on one line (for tables and lists). */
export function plainText(html: string): string {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(html.replace(/<\/(p|h\d|li|blockquote)>/g, ' </$1>').replace(/<br\s*\/?>/g, ' '), 'text/html');
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** A name for an entry: its title, else the start of its text. */
export function entryName(e: Pick<JournalEntry, 'title' | 'body'>): string {
  if (e.title) return e.title;
  const t = plainText(e.body);
  return t ? (t.length > 60 ? `${t.slice(0, 57).trimEnd()}…` : t) : 'Untitled entry';
}

/** Whether the editor's HTML holds no words or mentions (an empty paragraph). */
export const isBlank = (html: string) => !plainText(html);
