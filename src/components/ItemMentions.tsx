import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Section } from './Section';
import { NoteText } from './NoteText';
import { api, DATA_CHANGED, type ProjectNote } from '../lib/api';
import { displayName, shortDate } from '../lib/format';
import type { MentionKind } from '../lib/journal';
import { NOTE_SOURCES, linkFor } from '../pages/project/ProjectNotes';

/**
 * On a scene, shoot day, location, task, character, element or person's form: every
 * note that mentions it with @ (only notes the person may read), each with a link to
 * where it was written. Journal entries that mention it are in the Journal section.
 */
export function ItemMentions({ projectId, kind, id }: { projectId: string; kind: MentionKind; id: string }) {
  const [notes, setNotes] = useState<ProjectNote[] | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => api.mentionedIn(projectId, `${kind}:${id}`).then((n) => { if (live) setNotes(n); }).catch(() => { if (live) setNotes([]); });
    load();
    window.addEventListener(DATA_CHANGED, load);
    return () => { live = false; window.removeEventListener(DATA_CHANGED, load); };
  }, [projectId, kind, id]);

  return (
    <Section id={`mentions.${kind}`} title="Mentioned in" level="h4" summary={notes?.length || undefined} defaultCollapsed>
      {notes === null ? <p className="hint">Loading…</p>
        : notes.length === 0 ? <p className="hint">No notes mention this yet. Type @ in any note to mention it.</p>
        : (
          <ul className="flex flex-col divide-y divide-line">
            {notes.map((n) => {
              const { to, page } = linkFor(projectId, n);
              const where = `${n.item.label}${n.item.detail ? `, ${n.item.detail}` : ''}`;
              return (
                <li key={n.key} className="flex min-w-0 flex-col gap-1 py-2">
                  <Link to={to} title={`Open ${n.item.label} on the ${page} page`} className="inline-flex min-h-11 items-center font-medium sm:min-h-0">
                    {NOTE_SOURCES[n.source]}: {where}
                  </Link>
                  <span className="text-sm"><NoteText text={n.body} /></span>
                  <span className="text-xs text-muted">{[n.author ? displayName(n.author) : null, shortDate(n.at.slice(0, 10))].filter(Boolean).join(' · ')}</span>
                </li>
              );
            })}
          </ul>
        )}
    </Section>
  );
}
