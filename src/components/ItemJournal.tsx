import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Section } from './Section';
import { api, DATA_CHANGED, type JournalEntry } from '../lib/api';
import { displayName, tableDate } from '../lib/format';
import { audienceFor, entryName, type MentionKind } from '../lib/journal';
import { useAuth } from '../lib/auth';
import { itemPath } from '../lib/links';

/**
 * On a scene, shoot day, location, task, character, element or person's form: the
 * journal entries that mention it (only those the person may read), each linking to
 * the Journal, and "Add journal entry" to start one that already mentions it.
 */
export function ItemJournal({ projectId, kind, id }: { projectId: string; kind: MentionKind; id: string }) {
  // Nothing loads until the section is opened.
  return (
    <Section id={`journal.${kind}`} title="Journal" level="h4" startClosed>
      <JournalList projectId={projectId} kind={kind} id={id} />
    </Section>
  );
}

function JournalList({ projectId, kind, id }: { projectId: string; kind: MentionKind; id: string }) {
  const [entries, setEntries] = useState<JournalEntry[] | null>(null);
  const me = useAuth().session?.user.id;
  useEffect(() => {
    let live = true;
    const load = () => api.journal(projectId, { mention: `${kind}:${id}` }).then((e) => { if (live) setEntries(e); }).catch(() => { if (live) setEntries([]); });
    load();
    window.addEventListener(DATA_CHANGED, load);
    return () => { live = false; window.removeEventListener(DATA_CHANGED, load); };
  }, [projectId, kind, id]);

  return (
      <div className="flex flex-col gap-2">
        {entries === null ? <p className="hint">Loading…</p>
          : entries.length === 0 ? <p className="hint">No journal entries mention this yet.</p>
          : (
            <ul className="section-scroll flex flex-col divide-y divide-line">
              {entries.map((e) => (
                <li key={e.id} className="flex min-w-0 flex-col py-1">
                  <Link to={itemPath.journal(projectId, e.id)} className="inline-flex min-h-11 items-center font-medium sm:min-h-0">{entryName(e)}</Link>
                  <span className="text-sm text-muted">{tableDate(e.entry_date)} · {displayName(e.author)} · {audienceFor(e, me)}</span>
                </li>
              ))}
            </ul>
          )}
        <Link to={`/projects/${projectId}/journal?new=${encodeURIComponent(`${kind}:${id}`)}`} className="btn btn-secondary no-underline sm:self-start">Add journal entry</Link>
      </div>
  );
}
