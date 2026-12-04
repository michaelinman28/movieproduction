import type { ReactNode } from 'react';
import { helpUrl } from './HelpLink';

/**
 * What an empty area is for, and how to start, in place of a bare "No … yet". Shown under a
 * main table's Add box while the table has no rows: a title, a sentence or two on what goes
 * here and where it's used, any other ways to start (links or buttons, such as Import a
 * script), and a link to the area's help page (opens in a new tab).
 */
export function EmptyStart({ title, children, actions, help, helpLabel }: {
  title: string; children: ReactNode; actions?: ReactNode; help?: string; helpLabel?: string;
}) {
  return (
    <div className="empty-start" role="note">
      <p className="text-base font-semibold text-fg">{title}</p>
      <div className="flex flex-col gap-1 text-muted">{children}</div>
      {(actions || help) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {actions}
          {help && <a href={helpUrl(help)} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center text-sm">{helpLabel ?? 'How this works'}</a>}
        </div>
      )}
    </div>
  );
}
