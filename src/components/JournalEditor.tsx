import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import type { Mentionable } from '../lib/journal';
import { useMentionSuggest } from './MentionSuggest';

/**
 * The journal's text box: bold, italics, headings, lists and links, and @ to mention a
 * scene, shoot day, location, task, character, element or person on the project. It
 * reports its text as HTML on every change; the form holds it until Save.
 */
export function JournalEditor({ value, onChange, mentionables, label, placeholder, compact = false, control }: {
  value: string;
  onChange: (html: string) => void;
  /** null while they're loading. */
  mentionables: Mentionable[] | null;
  label: string;
  /** Shown in the empty box. */
  placeholder?: string;
  /** A short box whose formatting buttons show only once it's in use (the Journal's New entry). */
  compact?: boolean;
  /** Lets a button outside the box start a mention ("Link an item"). */
  control?: React.MutableRefObject<{ mention: () => void } | null>;
}) {
  const change = useRef(onChange);
  change.current = onChange;
  const { extension: mention, popup } = useMentionSuggest(mentionables);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [3, 4] },
        code: false, codeBlock: false, horizontalRule: false, strike: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https', HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' } },
      }),
      mention,
      Placeholder.configure({ placeholder: placeholder ?? 'Write your entry. Type @ to mention a scene, shoot day, person…' }),
    ],
    content: value,
    editorProps: { attributes: { class: `rich-text journal-editor ${compact ? 'journal-editor-compact' : ''}`, 'aria-label': label, 'aria-multiline': 'true', role: 'textbox' } },
    onUpdate: ({ editor: ed }) => change.current(ed.isEmpty ? '' : ed.getHTML()),
  });

  // Undo changes (or a newer save) replaces the text from outside.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const now = editor.isEmpty ? '' : editor.getHTML();
    if (now !== value) editor.commands.setContent(value || '', { emitUpdate: false });
  }, [value, editor]);

  // A compact box shows its buttons while it's in use: focused, or holding text.
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!editor || !compact) return;
    const on = () => setFocused(true);
    const off = () => setFocused(false);
    editor.on('focus', on);
    editor.on('blur', off);
    return () => { editor.off('focus', on); editor.off('blur', off); };
  }, [editor, compact]);
  if (control) control.current = editor ? { mention: () => startMention(editor) } : null;

  return (
    <div className="flex flex-col gap-1">
      {!compact && <Toolbar editor={editor} />}
      <EditorContent editor={editor} />
      {/* Under the box, so the text doesn't jump down when the buttons appear. */}
      {compact && (focused || !!value) && <Toolbar editor={editor} />}
      {popup}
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
  const mention = () => startMention(editor);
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

/** Types the @ that starts a mention (after a space, so it's seen as one), which opens the list to pick from. */
function startMention(editor: Editor) {
  if (editor.isDestroyed) return;
  const { from } = editor.state.selection;
  const before = editor.state.doc.textBetween(Math.max(0, from - 1), from);
  editor.chain().focus().insertContent(before && !/\s/.test(before) ? ' @' : '@').run();
}
