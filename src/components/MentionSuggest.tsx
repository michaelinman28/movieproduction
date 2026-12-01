import { useMemo, useRef, useState, type CSSProperties } from 'react';
import Mention from '@tiptap/extension-mention';
import type { SuggestionKeyDownProps, SuggestionProps } from '@tiptap/suggestion';
import { kindInfo, type Mentionable } from '../lib/journal';
import { visibleArea } from '../lib/viewport';

// Typing @ in a text box (the Journal's, or any note's) lists what on the project can be
// mentioned; picking one puts it in the text. Shared by JournalEditor and NoteEditor.

type Suggest = { items: Mentionable[]; place: CSSProperties; command: (m: Mentionable) => void };

/** The best matches for what's typed after @: names that start with it first, at most 8. */
export function matches(all: Mentionable[], query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return all.slice(0, 8);
  const hits = all.filter((m) => m.label.toLowerCase().includes(q) || kindInfo(m.kind)!.label.toLowerCase().startsWith(q));
  const starts = (m: Mentionable) => (m.label.toLowerCase().startsWith(q) ? 0 : 1);
  return hits.sort((a, b) => starts(a) - starts(b)).slice(0, 8);
}

/** Where the list of matches goes: under the typed @, or above it when there's more room there. */
function placeFor(rect: DOMRect | null | undefined): CSSProperties {
  if (!rect) return { display: 'none' };
  const width = Math.min(320, window.innerWidth - 16);
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  // Only the part of the page above the keyboard counts.
  const view = visibleArea();
  const below = view.bottom - rect.bottom;
  const above = rect.top - view.top;
  return below > 260 || below > above
    ? { position: 'fixed', top: rect.bottom + 4, left, width, maxHeight: Math.max(120, below - 16) }
    : { position: 'fixed', bottom: window.innerHeight - rect.top + 4, left, width, maxHeight: Math.max(120, above - 16) };
}

/**
 * The @ mention extension for a TipTap editor and the list of matches to show under
 * the typed @. The extension is made once; it always sees the latest `mentionables`.
 */
export function useMentionSuggest(mentionables: Mentionable[] | null, onStart?: () => void) {
  const all = useRef<Mentionable[]>([]);
  all.current = mentionables ?? [];
  const started = useRef(onStart);
  started.current = onStart;
  const [suggest, setSuggest] = useState<Suggest | null>(null);
  const [active, setActive] = useState(0);
  const state = useRef({ suggest: null as Suggest | null, active: 0 });
  state.current = { suggest, active };

  const extension = useMemo(() => (
      Mention.configure({
        HTMLAttributes: { class: 'mention' },
        suggestion: {
          char: '@',
          allowSpaces: true,
          items: ({ query }) => matches(all.current, query),
          command: ({ editor: ed, range, props }) => {
            const m = props as unknown as Mentionable;
            ed.chain().focus().insertContentAt(range, [
              { type: 'mention', attrs: { id: m.key, label: m.label } },
              { type: 'text', text: ' ' },
            ]).run();
          },
          render: () => {
            const show = (p: SuggestionProps<Mentionable>) => {
              setSuggest({ items: p.items, place: placeFor(p.clientRect?.()), command: (m) => p.command(m as never) });
              setActive(0);
            };
            return {
              onStart: (p: SuggestionProps<Mentionable>) => { started.current?.(); show(p); },
              onUpdate: show,
              onKeyDown: ({ event }: SuggestionKeyDownProps) => {
                const { suggest: s, active: i } = state.current;
                if (!s?.items.length) return false;
                if (event.key === 'ArrowDown') { setActive((i + 1) % s.items.length); return true; }
                if (event.key === 'ArrowUp') { setActive((i + s.items.length - 1) % s.items.length); return true; }
                if (event.key === 'Enter' || event.key === 'Tab') { s.command(s.items[i]); return true; }
                if (event.key === 'Escape') { setSuggest(null); return true; }
                return false;
              },
              onExit: () => setSuggest(null),
            };
          },
        },
      })
  ), []);

  const popup = (
    <>
      {suggest && (
        <ul role="listbox" aria-label="Mention" className="mention-list" style={suggest.place}>
          {suggest.items.length ? suggest.items.map((m, i) => (
            <li key={m.key} role="option" aria-selected={i === active}>
              <button type="button" className={`mention-choice ${i === active ? 'mention-choice-active' : ''}`}
                onMouseDown={(e) => e.preventDefault()} onClick={() => suggest.command(m)}>
                <span className="text-xs text-muted">{kindInfo(m.kind)!.label}</span>
                <span className="truncate">{m.label}</span>
              </button>
            </li>
          )) : <li className="px-3 py-2 text-sm text-muted">{mentionables ? 'Nothing on the project matches.' : 'Loading…'}</li>}
        </ul>
      )}
    </>
  );
  return { extension, popup };
}
