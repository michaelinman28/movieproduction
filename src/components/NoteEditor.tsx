import { useEffect, useRef } from 'react';
import { EditorContent, useEditor, type JSONContent } from '@tiptap/react';
import { Extension } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { Placeholder, UndoRedo } from '@tiptap/extensions';
import type { Mentionable } from '../lib/journal';
import { mentionToken, noteParts } from '../lib/mentions';
import { useMentionSuggest } from './MentionSuggest';

/** A note's text (with mention tokens) as the editor's lines. */
function toDoc(text: string): JSONContent {
  return {
    type: 'doc',
    content: (text || '').split('\n').map((line) => {
      const content: JSONContent[] = noteParts(line).flatMap((p): JSONContent[] => (typeof p === 'string'
        ? (p ? [{ type: 'text', text: p }] : [])
        : [{ type: 'mention', attrs: { id: p.key, label: p.label } }]));
      return content.length ? { type: 'paragraph', content } : { type: 'paragraph' };
    }),
  };
}

/** The editor's lines back as a note's text, each mention as a token. */
function fromDoc(doc: JSONContent): string {
  return (doc.content ?? []).map((para) => (para.content ?? []).map((n) => {
    if (n.type === 'text') return n.text ?? '';
    if (n.type === 'mention') {
      const [kind, id] = String(n.attrs?.id ?? '').split(':');
      return kind && id ? mentionToken(kind, id, String(n.attrs?.label ?? '')) : '';
    }
    return '';
  }).join('')).join('\n');
}

/**
 * A plain note box where typing @ mentions a scene, shoot day, location, task,
 * character, element or person on the project. No formatting: just words, lines and
 * mentions. Reports the note's text (mentions as tokens, see src/lib/mentions.ts) on
 * every change. `singleLine` makes it one line (Enter does nothing), for short notes.
 * Loaded on demand through NoteBox.
 */
export function NoteEditor({ value, onChange, mentionables, onMentionStart, label, placeholder, singleLine, rows = 2, autoFocus, maxLength }: {
  value: string;
  onChange: (text: string) => void;
  mentionables: Mentionable[] | null;
  /** Called when @ is typed (e.g. to load anything added since). */
  onMentionStart?: () => void;
  label: string;
  placeholder?: string;
  singleLine?: boolean;
  rows?: number;
  autoFocus?: boolean;
  /** The most it may read (mentions count as their names); typing stops there. */
  maxLength?: number;
}) {
  const change = useRef(onChange);
  change.current = onChange;
  const { extension: mention, popup } = useMentionSuggest(mentionables, onMentionStart);
  const lastSent = useRef(value);

  const editor = useEditor({
    extensions: [
      singleLine ? Document.extend({ content: 'paragraph' }) : Document,
      Paragraph, Text, UndoRedo, mention,
      Placeholder.configure({ placeholder: placeholder ?? '' }),
      // One line: Enter adds nothing (the @ list still takes Enter first).
      ...(singleLine ? [Extension.create({ name: 'oneLine', priority: 50, addKeyboardShortcuts: () => ({ Enter: () => true, 'Shift-Enter': () => true }) })] : []),
    ],
    content: toDoc(value),
    autofocus: autoFocus ? 'end' : false,
    editorProps: {
      attributes: {
        class: `note-editor ${singleLine ? 'note-editor-line' : ''}`,
        style: singleLine ? '' : `min-height: ${Math.max(1, rows) * 1.6 + 1}rem`,
        'aria-label': label, 'aria-multiline': singleLine ? 'false' : 'true', role: 'textbox',
      },
    },
    onUpdate: ({ editor: ed }) => {
      const text = fromDoc(ed.getJSON());
      if (maxLength && ed.getText({ blockSeparator: '\n' }).length > maxLength && text.length > lastSent.current.length) {
        ed.commands.undo();
        return;
      }
      lastSent.current = text;
      change.current(text);
    },
  });

  // Undo changes, a save or a cleared box sets the text from outside.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (fromDoc(editor.getJSON()) !== value) {
      lastSent.current = value;
      editor.commands.setContent(toDoc(value), { emitUpdate: false });
    }
  }, [value, editor]);

  return (
    <div className="note-box">
      <EditorContent editor={editor} />
      {popup}
    </div>
  );
}
