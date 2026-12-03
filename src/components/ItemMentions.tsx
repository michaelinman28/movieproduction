import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Section } from './Section';
import { api, DATA_CHANGED, type ProjectNote } from '../lib/api';
import { shortDate } from '../lib/format';
import { notePlain } from '../lib/mentions';
import type { MentionKind } from '../lib/journal';
import { linkFor } from '../pages/project/ProjectNotes';
import type { NoteSource } from '../lib/api';

// What kind of note it is, in a word or two.
const NOTE_KIND: Record<NoteSource, string> = {
  task: 'Task note', scene: 'Scene note', shot: 'Shot note', shoot_day: 'Day note', schedule: 'Schedule', call: 'Call note',
  character: 'Character note', team: 'Team note', element: 'Element note', look: 'Look note', budget: 'Budget note', expense: 'Expense note', purchase_order: 'Purchase order note', petty_cash: 'Petty cash note', funding: 'Funding note',
};

/**
 * On a scene, shoot day, location, task, character, element or person's form: every
 * note that mentions it with @ (only notes the person may read), each with a link to
 * where it was written. Journal entries that mention it are in the Journal section.
 */
export function ItemMentions({ projectId, kind, id }: { projectId: string; kind: MentionKind; id: string }) {
  // Nothing loads until the section is opened.
  return (
    <Section id={`mentions.${kind}`} title="Mentioned in" level="h4" startClosed>
      <MentionList projectId={projectId} kind={kind} id={id} />
    </Section>
  );
}

function MentionList({ projectId, kind, id }: { projectId: string; kind: MentionKind; id: string }) {
  const [notes, setNotes] = useState<ProjectNote[] | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => api.mentionedIn(projectId, `${kind}:${id}`).then((n) => { if (live) setNotes(n); }).catch(() => { if (live) setNotes([]); });
    load();
    window.addEventListener(DATA_CHANGED, load);
    return () => { live = false; window.removeEventListener(DATA_CHANGED, load); };
  }, [projectId, kind, id]);

  return (
    <>
      {notes === null ? <p className="hint">Loading…</p>
        : notes.length === 0 ? <p className="hint">No notes mention this yet. Type @ in any note to mention it.</p>
        : (
          <ul className="section-scroll flex flex-col divide-y divide-line text-sm">
            {notes.map((n) => {
              const { to, page } = linkFor(projectId, n);
              const where = `${n.item.label}${n.item.detail ? `, ${n.item.detail}` : ''}`;
              return (
                <li key={n.key} className="min-w-0 py-1">
                  {/* One short line each: where it was written (a link there), then the start of the note. */}
                  <div className="flex min-w-0 items-baseline gap-2">
                    <Link to={to} title={`Open ${n.item.label} on the ${page} page`} className="inline-flex min-h-11 min-w-0 items-center truncate font-medium sm:min-h-0">
                      <span className="truncate">{where}</span>
                    </Link>
                    <span className="ml-auto shrink-0 text-xs text-muted">{shortDate(n.at.slice(0, 10))}</span>
                  </div>
                  <p className="truncate text-muted" title={notePlain(n.body)}>{NOTE_KIND[n.source]} · {notePlain(n.body)}</p>
                </li>
              );
            })}
          </ul>
        )}
    </>
  );
}
