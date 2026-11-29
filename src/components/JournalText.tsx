import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { kindInfo, mentionPath, type Mentionable } from '../lib/journal';

// Only what the editor makes is shown; anything else is dropped (its text kept).
const BLOCKS = new Set(['p', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'strong', 'em', 'u', 'br', 's']);

/**
 * An entry's formatted text, for reading. Built from the stored HTML element by
 * element (never inserted as HTML), so only the editor's formatting comes through.
 * Each mention links to the item's page under its name today, or reads "(deleted)"
 * when the item is gone.
 */
export function JournalText({ html, projectId, mentionables }: { html: string; projectId: string; mentionables: Mentionable[] | null }) {
  if (!html) return <p className="text-muted">No text yet.</p>;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const byKey = new Map((mentionables ?? []).map((m) => [m.key, m]));

  const walk = (node: Node, key: string): ReactNode => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    const kids = () => [...el.childNodes].map((c, i) => walk(c, `${key}.${i}`));
    if (tag === 'span' && el.dataset.type === 'mention') {
      const [kind, id] = (el.dataset.id ?? '').split(':');
      const written = el.dataset.label || el.textContent?.replace(/^@/, '') || '';
      const now = byKey.get(el.dataset.id ?? '');
      const to = mentionPath(projectId, kind, id);
      if (!now) {
        // Still loading: show the name it was written with; otherwise it's gone.
        return <span key={key} className="mention mention-gone">@{written}{mentionables ? ' (deleted)' : ''}</span>;
      }
      return to
        ? <Link key={key} to={to} className="mention" title={`Open ${now.label} on the ${kindInfo(kind)?.page ?? ''} page`}>@{now.label}</Link>
        : <span key={key} className="mention">@{now.label}</span>;
    }
    if (tag === 'a') {
      const href = el.getAttribute('href') ?? '';
      return /^(https?:|mailto:|tel:)/i.test(href)
        ? <a key={key} href={href} target="_blank" rel="noopener noreferrer">{kids()}</a>
        : <Fragment key={key}>{kids()}</Fragment>;
    }
    if (tag === 'br') return <br key={key} />;
    if (BLOCKS.has(tag)) {
      const Tag = tag as 'p';
      return <Tag key={key}>{kids()}</Tag>;
    }
    return <Fragment key={key}>{kids()}</Fragment>;
  };

  return <div className="rich-text">{[...doc.body.childNodes].map((c, i) => walk(c, String(i)))}</div>;
}
