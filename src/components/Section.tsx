import { useEffect, useId, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { usePageHead } from '../lib/pageHead';
import { Icon } from './Icon';

// '1' closed, '0' opened by hand; nothing stored means the section's default.
const read = (key: string, byDefault: boolean) => {
  try { const v = localStorage.getItem(key); return v === '1' ? true : v === '0' ? false : byDefault; } catch { return byDefault; }
};
const write = (key: string, collapsed: boolean, byDefault: boolean) => {
  try {
    if (collapsed === byDefault) localStorage.removeItem(key);
    else localStorage.setItem(key, collapsed ? '1' : '0');
  } catch { /* storage unavailable */ }
};

/**
 * Opens a section (by its `id`) that the person had folded, because something is about to
 * open inside it, such as a form started from a link elsewhere on the page.
 */
export function openSection(id: string) {
  window.dispatchEvent(new CustomEvent('mp:open-section', { detail: id }));
}

/**
 * A page section whose heading opens and closes it. Whether it's closed is
 * remembered on this device, per `id` (e.g. "project.tasks").
 */
export function Section({ id, title, summary, actions, titleAction, children, level = 'h2', bodyClassName = '', className = '', defaultCollapsed = false, printOpen = false, startClosed = false, headless = false, forceOpen = false }: {
  id: string; title: string; summary?: ReactNode; children: ReactNode;
  /** Small links beside the heading (outside the toggle), such as Pop out. */
  actions?: ReactNode;
  /** A link right beside the title (before the summary), such as the Script's Add a note. */
  titleAction?: ReactNode;
  /** Start closed until the person opens it (e.g. long lists in a form). */
  defaultCollapsed?: boolean;
  /**
   * Start closed every time, without remembering being opened: for lists on an item's form
   * that load their own data (History, Mentioned in, Journal, In the script, Sub-tasks,
   * Project roles), so nothing loads until it's tapped open. Put the list in `.section-scroll`.
   */
  startClosed?: boolean;
  /** h2 for page sections, h4 for smaller sections such as those in a side panel. */
  level?: 'h2' | 'h4';
  bodyClassName?: string;
  className?: string;
  /** Print (and save as PDF) with the section open even when it's closed on screen, e.g. on a call sheet. */
  printOpen?: boolean;
  /** No heading of its own: a view picked by a switch in the page heading (Spending's Expenses / POs / Petty cash), which names it. */
  headless?: boolean;
  /** Shown open for now, whatever was chosen (e.g. folded groups while a search finds things in them). */
  forceOpen?: boolean;
}) {
  const Heading = level;
  const key = `mp-collapsed:${id}`;
  const [folded, setCollapsed] = useState(() => startClosed || read(key, defaultCollapsed));
  const collapsed = folded && !forceOpen;
  const bodyId = useId();
  const toggle = () => { setCollapsed(!collapsed); if (!startClosed) write(key, !collapsed, defaultCollapsed); };
  useEffect(() => {
    const open = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== id) return;
      setCollapsed(false);
      if (!startClosed) write(key, false, defaultCollapsed);
    };
    window.addEventListener('mp:open-section', open);
    return () => window.removeEventListener('mp:open-section', open);
  }, [id, key, defaultCollapsed, startClosed]);

  // The page's main section (same title as the page): no heading of its own, always open,
  // its summary and actions under the page heading.
  const head = usePageHead();
  // Space between the things stacked in a section (cards, maps, tables, forms), unless the
  // section lays out its own body (a flex or grid bodyClassName with its own gap).
  const body = `${/\b(flex|grid)\b/.test(bodyClassName) ? '' : 'section-body'} ${bodyClassName}`;
  if (headless) {
    return (
      <section className={`mp-sec flex flex-col ${className}`} data-pin-scope aria-label={title}>
        <div className={body}>{children}</div>
      </section>
    );
  }

  if (head && level === 'h2' && head.title.trim().toLowerCase() === title.trim().toLowerCase()) {
    return (
      <section className={`mp-sec mp-sec-lead flex flex-col ${className}`} data-pin-scope aria-label={title}>
        {head.slot && (summary != null || titleAction || (actions && !head.actionsSlot)) && createPortal(
          <>{summary != null && <span>{summary}</span>}{titleAction}{actions && !head.actionsSlot && <span className="flex items-center gap-2">{actions}</span>}</>, head.slot)}
        {head.actionsSlot && actions && createPortal(actions, head.actionsSlot)}
        <div className={body}>{children}</div>
      </section>
    );
  }

  return (
    <section className={`mp-sec mp-sec-${level} flex flex-col ${className}`} data-pin-scope>
      <Heading className={`m-0 ${actions || titleAction ? 'flex items-center gap-2' : ''}`}>
        <button type="button" className={`section-toggle ${level === 'h4' ? 'section-toggle-sm' : ''} ${titleAction ? 'shrink-0' : ''}`} style={titleAction ? { width: 'auto' } : undefined} aria-expanded={!collapsed} aria-controls={bodyId} onClick={toggle}>
          <span className={`section-chevron ${collapsed ? '' : 'section-chevron-open'}`} aria-hidden="true"><Icon name="expand_more" size={level === 'h4' ? 20 : 24} /></span>
          <span>{title}</span>
          {!titleAction && summary != null && <span className="section-summary">{summary}</span>}
        </button>
        {titleAction && (
          <>
            <span className="flex shrink-0 items-center text-base font-normal">{titleAction}</span>
            {/* The rest of the row still folds the section, as without a title link. */}
            <button type="button" tabIndex={-1} aria-hidden="true" className={`section-toggle ${level === 'h4' ? 'section-toggle-sm' : ''} min-w-0 flex-1`} onClick={toggle}>
              {summary != null && <span className="section-summary">{summary}</span>}
            </button>
          </>
        )}
        {actions && <span className="flex shrink-0 items-center gap-2 text-sm font-normal">{actions}</span>}
      </Heading>
      {!collapsed && <div id={bodyId} className={`mt-2 ${body}`}>{children}</div>}
      {/* Closed on screen, but still on paper: kept in the page, shown only when printing. */}
      {collapsed && printOpen && <div className={`mt-2 section-print-only ${body}`}>{children}</div>}
    </section>
  );
}
