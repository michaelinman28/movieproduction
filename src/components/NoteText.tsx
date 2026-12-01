import { Link } from 'react-router-dom';
import { kindInfo, mentionPath } from '../lib/journal';
import { noteParts, useNoteMentionables } from '../lib/mentions';
import { useProject } from '../pages/project/ProjectLayout';

/**
 * A note for reading on a project page: its words as written (lines kept), and each
 * mention as a link to the item's home page under its name today, or "(deleted)"
 * when the item is gone. Call sheets and other plain places use notePlain instead.
 */
export function NoteText({ text, className = '' }: { text: string | null | undefined; className?: string }) {
  const { projectId } = useProject();
  const { mentionables } = useNoteMentionables();
  const byKey = new Map((mentionables ?? []).map((m) => [m.key, m]));
  return (
    <span className={`whitespace-pre-wrap break-words ${className}`}>
      {noteParts(text).map((p, i) => {
        if (typeof p === 'string') return p;
        const now = byKey.get(p.key);
        const to = mentionPath(projectId, p.kind, p.id);
        if (!now || !to) return <span key={i} className="mention mention-gone">@{p.label}{mentionables ? ' (deleted)' : ''}</span>;
        return <Link key={i} to={to} className="mention" title={`Open ${now.label} on the ${kindInfo(p.kind)?.page ?? ''} page`}>@{now.label}</Link>;
      })}
    </span>
  );
}
