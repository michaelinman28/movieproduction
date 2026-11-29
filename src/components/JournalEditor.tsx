import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Mention from '@tiptap/extension-mention';
import type { SuggestionKeyDownProps, SuggestionProps } from '@tiptap/suggestion';
import { kindInfo, type Mentionable } from '../lib/journal';
import { visibleArea } from '../lib/viewport';

type Suggest = { items: Mentionable[]; place: CSSProperties; command: (m: Mentionable) => void };

/** The best matches for what's typed after @: names that start with it first, at most 8. */
function matches(all: Mentionable[], query: string) {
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
 * The journal's text box: bold, italics, headings, lists and links, and @ to mention a
 * scene, shoot day, location, task, character, element or person on the project. It
 * reports its text as HTML on every change; the form holds it until Save.
 */
export function JournalEditor({ value, onChange, mentionables, label }: {
  value: string;
  onChange: (html: string) => void;
  /** null while they're loading. */
  mentionables: Mentionable[] | null;
  label: string;
}) {
  // The editor is made once; these refs let it see the latest list and callbacks.
  const all = useRef<Mentionable[]>([]);
  all.current = mentionables ?? [];
  const change = useRef(onChange);
  change.current = onChange;
  const [suggest, setSuggest] = useState<Suggest | null>(null);
  const [active, setActive] = useState(0);
  const state = useRef({ suggest: null as Suggest | null, active: 0 });
  state.current = { suggest, active };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [3, 4] },
        code: false, codeBlock: false, horizontalRule: false, strike: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https', HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' } },
      }),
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
              onStart: show,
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
      }),
    ],
    content: value,
    editorProps: { attributes: { class: 'rich-text journal-editor', 'aria-label': label, 'aria-multiline': 'true', role: 'textbox' } },
    onUpdate: ({ editor: ed }) => change.current(ed.isEmpty ? '' : ed.getHTML()),
  });

  // Undo changes (or a newer save) replaces the text from outside.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const now = editor.isEmpty ? '' : editor.getHTML();
    if (now !== value) editor.commands.setContent(value || '', { emitUpdate: false });
  }, [value, editor]);

  return (
    <div className="flex flex-col gap-1">
      <Toolbar editor={editor} />
      <EditorContent editor={editor} />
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
    </div>
  );
}

function Toolbar({ editor }: { editor: Editor | null }) {
  // Redraw on every change so the buttons show what's on where the cursor is.
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!editor) return;
    const r = () => redraw((n) => n + 1);
    editor.on('transaction', r);
    return () => { editor.off('transaction', r); };
  }, [editor]);
  if (!editor || editor.isDestroyed) return null;
  const chain = () => editor.chain().focus();
  const btn = (key: string, text: React.ReactNode, title: string, on: boolean, run: () => void, cls = '') => (
    <button key={key} type="button" className={`rt-btn ${on ? 'rt-btn-on' : ''} ${cls}`} title={title} aria-label={title} aria-pressed={on}
      onMouseDown={(e) => e.preventDefault()} onClick={run}>{text}</button>
  );
  function link() {
    const was = editor!.getAttributes('link').href as string | undefined;
    const href = window.prompt('Link address (leave empty to remove the link)', was ?? 'https://');
    if (href === null) return;
    if (!href.trim() || href.trim() === 'https://') chain().extendMarkRange('link').unsetLink().run();
    else chain().extendMarkRange('link').setLink({ href: href.trim() }).run();
  }
  // Type the @ that starts a mention (after a space, so it's seen as one).
  function mention() {
    const { from } = editor!.state.selection;
    const before = editor!.state.doc.textBetween(Math.max(0, from - 1), from);
    chain().insertContent(before && !/\s/.test(before) ? ' @' : '@').run();
  }
  return (
    <div className="flex flex-wrap gap-1" role="toolbar" aria-label="Formatting">
      {btn('b', <b>B</b>, 'Bold', editor.isActive('bold'), () => chain().toggleBold().run())}
      {btn('i', <i>I</i>, 'Italic', editor.isActive('italic'), () => chain().toggleItalic().run())}
      {btn('u', <u>U</u>, 'Underline', editor.isActive('underline'), () => chain().toggleUnderline().run())}
      {btn('h', 'Heading', 'Heading', editor.isActive('heading', { level: 3 }), () => chain().toggleHeading({ level: 3 }).run())}
      {btn('ul', '• List', 'Bulleted list', editor.isActive('bulletList'), () => chain().toggleBulletList().run())}
      {btn('ol', '1. List', 'Numbered list', editor.isActive('orderedList'), () => chain().toggleOrderedList().run())}
      {btn('q', '“ Quote', 'Quote', editor.isActive('blockquote'), () => chain().toggleBlockquote().run())}
      {btn('a', 'Link', 'Link', editor.isActive('link'), link)}
      {btn('m', '@ Mention', 'Mention a scene, day, person…', false, mention, 'rt-btn-accent')}
    </div>
  );
}
