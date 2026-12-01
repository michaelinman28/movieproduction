import { Suspense, lazy, type ComponentProps } from 'react';
import { notePlain, useNoteMentionables } from '../lib/mentions';

const NoteEditor = lazy(() => import('./NoteEditor').then((m) => ({ default: m.NoteEditor })));

type Props = Omit<ComponentProps<typeof import('./NoteEditor').NoteEditor>, 'mentionables' | 'onMentionStart'>;

/**
 * A note box on a project page: plain words, and @ to mention anything on the project
 * (people get an alert). Use it for every note field instead of a textarea or input; it
 * holds the note's text with mention tokens (src/lib/mentions.ts).
 */
export function NoteBox(props: Props) {
  const { mentionables, refresh } = useNoteMentionables();
  // The editor loads on demand; until then the words show in a plain box.
  const fallback = props.singleLine
    ? <input className="field" readOnly aria-label={props.label} value={notePlain(props.value)} placeholder={props.placeholder} />
    : <textarea className="field" readOnly aria-label={props.label} rows={props.rows ?? 2} value={notePlain(props.value)} placeholder={props.placeholder} />;
  return (
    <Suspense fallback={fallback}>
      <NoteEditor {...props} mentionables={mentionables} onMentionStart={refresh} />
    </Suspense>
  );
}
