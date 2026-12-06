import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { BackTo } from './BackLink';
import type { LinkState } from '../lib/backLink';
import { onViewportChange, visibleArea } from '../lib/viewport';
import { gridForForm, neighbours, selectRow, unselectRow } from '../lib/gridRegistry';

/**
 * Keeps one action button in reach while scrolling.
 *
 * Mark a button with `data-pin` (or `data-pin="2"` to take priority, like a form's
 * Save over the section's Add). When a marked button scrolls up past the top while
 * the section or panel it belongs to (`data-pin-scope`) is still on screen, a copy of
 * it is pinned under the header. A priority button (an open form's Save) is pinned for as
 * long as its form is open, wherever the form is on the page, disabled until there's
 * something to save; it replaces the section's Add. The same on every page.
 * Only one button is pinned at a time: the highest priority, then the one nearest the top. The copy clicks the real button, and
 * mirrors its label and whether it is disabled.
 *
 * Buttons in the same section or panel marked `data-pin-also` (such as the Script's
 * Refresh beside its Add a note) are pinned with it, to its left, and work the same way.
 *
 * While a button is pinned, a spacer of the bar's height sits in the page above `main`,
 * so the bar never covers the top of the page. Its height is also kept in the CSS variable
 * --pin-h, for sticky things to sit below it. When the bar appears or goes away while
 * scrolled down, the page scrolls by the same amount, so what's on screen stays put.
 *
 * A page reached by an item link has "‹ Back to …" at its top (BackLink); once that
 * scrolls out of sight, the bar shows a copy of it on the left, beside any pinned button.
 *
 * While a form is open the bar is its title bar: the form's name (its data-form-label;
 * tap it to go to the form, with ↓ while the form is out of sight), Previous and Next to
 * step to the rows before and after in its table (as shown, sorted and filtered), Save,
 * and × to close the form (its own [data-form-close] button, or unselecting the row). A
 * disabled Save reads "No changes" in grey, so it doesn't look like a button you can press.
 */
/** Just under the header, or at the top of what's on screen when the header is off it. */
function barTop(viewTop: number) {
  const header = document.querySelector('body header');
  return Math.max(header ? header.getBoundingClientRect().bottom : 0, viewTop);
}

/** The cards (`.char-card`, or a tappable card marked `data-card`) of a Cards view on the page, before and after the open one (`.on`). */
function cardsNear(form: HTMLElement) {
  // Not for a blank New form, or a form inside another item's form (a source's payment).
  if ((form.dataset.formFor ?? '').startsWith('new') || form.parentElement?.closest('[data-form-for]')) return null;
  const main = form.closest('main') ?? document;
  const on = [...main.querySelectorAll<HTMLElement>('.char-card.on, .sched-card.on, [data-card].on')].find((c) => !form.contains(c) && !c.closest('[data-form-for]') && c.offsetParent);
  if (!on) return null;
  // Only the cards of the same list (Money in has two lists of cards).
  const list = on.closest('.char-cards, .day-rows, .sched-cards') ?? main;
  const cards = [...list.querySelectorAll<HTMLElement>('.char-card, .sched-card, [data-card]')].filter((c) => !c.closest('[data-form-for]') && c.offsetParent);
  const at = cards.indexOf(on);
  return { prev: cards[at - 1] ?? null, next: cards[at + 1] ?? null };
}
/** Open a card's form, as tapping it would. */
function pressCard(card: HTMLElement) {
  const el = card.matches('button, [role="button"], [data-card]') ? card : card.querySelector<HTMLElement>('button:not(.sched-handle)');
  el?.click();
  card.scrollIntoView({ block: 'nearest' });
}

export function PinnedAction() {
  const [pin, setPin] = useState<{ label: string; disabled: boolean; className: string; top: number; save: boolean; goTo: string | null; title: string | null; prev: boolean; next: boolean; close: boolean } | null>(null);
  // The open form's table position, for Previous, Next and Close.
  const nav = useRef<{ prev: number; next: number; at: number } | null>(null);
  // In a Cards view (no table), the cards before and after the open one.
  const cardNav = useRef<{ prev: HTMLElement | null; next: HTMLElement | null } | null>(null);
  const target = useRef<HTMLButtonElement | null>(null);
  const [also, setAlso] = useState<{ label: string; disabled: boolean; className: string }[]>([]);
  const alsoEls = useRef<HTMLButtonElement[]>([]);
  const form = useRef<HTMLElement | null>(null);
  const location = useLocation();
  const { pathname } = location;
  const back = (location.state as LinkState)?.back;
  const [backHidden, setBackHidden] = useState(false);
  const [workCenter, setWorkCenter] = useState<number | null>(null);
  const showBar = !!pin || (!!back && backHidden);
  const bar = useRef<HTMLDivElement | null>(null);
  const [spaceH, setSpace] = useState(0);
  const space = useRef(0);
  space.current = spaceH;
  const shown = useRef(0);

  // Keep the spacer the bar's height, and keep the view still when it changes.
  useLayoutEffect(() => {
    const measure = () => {
      const h = showBar && bar.current ? bar.current.offsetHeight : 0;
      const delta = h - shown.current;
      if (!delta) return;
      shown.current = h;
      setSpace(h);
      if (window.scrollY > 0) window.scrollBy(0, delta);
    };
    measure();
    // The bar's height can change after it shows (fonts loading, Back appearing, wrapping),
    // and a phone's form sheet sits right under it (--pin-h), so keep measuring.
    const el = bar.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pin, showBar, back, backHidden]);
  // Where the bar ends on screen, for a phone's form sheet to start right there (styles.css),
  // so nothing from the page shows in a gap between them. Updated after every render.
  useLayoutEffect(() => {
    const b = showBar ? bar.current?.getBoundingClientRect() : null;
    if (b) document.documentElement.style.setProperty('--pin-bottom', `${Math.floor(b.bottom)}px`);
    else document.documentElement.style.removeProperty('--pin-bottom');
  });
  // Sticky things on a page (the Script's scene list) sit below the bar while it shows.
  useEffect(() => {
    document.documentElement.style.setProperty('--pin-h', `${spaceH}px`);
  }, [spaceH]);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      // With the keyboard open the header can be scrolled off the top of what's on
      // screen; the bar then sits at the top of what's on screen instead.
      const view = visibleArea();
      const top = barTop(view.top);
      const bottom = view.bottom;
      const backLink = document.querySelector('main [data-back-link]');
      setBackHidden(!!backLink && backLink.getBoundingClientRect().bottom < top + space.current);
      // The middle of the working area (beside the project's left menu), for the open form's ‹ name ›.
      const work = (document.querySelector('main [data-work-area]') ?? document.querySelector('main'))?.getBoundingClientRect();
      if (work) setWorkCenter(Math.round(work.left + work.width / 2));
      let best: { el: HTMLButtonElement; prio: number; dist: number } | null = null;
      for (const el of document.querySelectorAll<HTMLButtonElement>('main button[data-pin]:not([data-fab])')) {
        // Hidden buttons (a form that isn't open) never pin.
        if (!el.offsetParent) continue;
        const prio = Number(el.dataset.pin) || 1;
        const scope = el.closest<HTMLElement>('[data-pin-scope]');
        const s = scope?.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        // An open form's Save (priority 2) always takes the spot, disabled or not and
        // wherever the form is, so Save is always at the top while a form is open.
        if (prio < 2) {
          // A disabled ordinary button isn't worth the space.
          if (el.disabled) continue;
          // The section must still fill some of the screen below the header.
          if (s && (s.bottom < top + 48 || s.top > bottom - 48)) continue;
          // An ordinary button pins once it has scrolled up past the top of the screen
          // (or of its scrolling panel).
          const box = scope && scope.scrollHeight > scope.clientHeight + 1 ? s! : null;
          const visTop = Math.max(top, box ? box.top : top);
          if (r.top >= visTop) continue;
        }
        const dist = Math.abs(r.top - top);
        if (!best || prio > best.prio || (prio === best.prio && dist < best.dist)) best = { el, prio, dist };
      }
      target.current = best?.el ?? null;
      // Its companions in the same section or panel.
      const els = best ? [...(best.el.closest('[data-pin-scope]')?.querySelectorAll<HTMLButtonElement>('button[data-pin-also]') ?? [])].filter((b) => b.offsetParent) : [];
      alsoEls.current = els;
      const nextAlso = els.map((b) => ({ label: b.textContent?.trim() ?? '', disabled: b.disabled, className: b.className }));
      setAlso((cur) => (JSON.stringify(cur) === JSON.stringify(nextAlso) ? cur : nextAlso));
      // An open form's Save: offer a way to the form while it's out of sight.
      const save = !!best && best.prio >= 2;
      const formEl = save ? best!.el.closest<HTMLElement>('[data-form-for]') : null;
      form.current = formEl;
      let goTo: string | null = null;
      let title: string | null = null;
      let prev = false, nextRow = false, close = false;
      nav.current = null;
      if (formEl) {
        const f = formEl.getBoundingClientRect();
        const barH = space.current || 60;
        title = formEl.dataset.formLabel || null;
        if (f.top > bottom - 80 || f.bottom < top + barH + 40) goTo = title || 'the form';
        const grid = gridForForm(formEl);
        const nb = grid && formEl.dataset.formFor ? neighbours(grid, formEl.dataset.formFor) : null;
        if (nb && nb.at !== undefined) { nav.current = { prev: nb.prev, next: nb.next, at: nb.at }; prev = nb.prev >= 0; nextRow = nb.next >= 0; }
        cardNav.current = null;
        if (!nav.current) {
          const cards = cardsNear(formEl);
          if (cards) { cardNav.current = cards; prev = !!cards.prev; nextRow = !!cards.next; }
        }
        close = !!formEl.querySelector('[data-form-close]') || (!!nav.current && grid?.o?.selection === 'single');
      }
      const next = best ? { label: best.el.textContent?.trim() ?? '', disabled: best.el.disabled, className: best.el.className.replace(/(^|\s)(flex-1|grow|w-full|sm:flex-none)(?=\s|$)/g, ' '), top, save, goTo, title, prev, next: nextRow, close } : null;
      setPin((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next));
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    // Capture catches scrolling inside panels too. Clicks and typing can show, hide or
    // enable buttons, so check again after them.
    document.addEventListener('scroll', schedule, true);
    const stopViewport = onViewportChange(schedule);
    document.addEventListener('click', schedule, true);
    document.addEventListener('input', schedule, true);
    document.addEventListener('change', schedule, true);
    const observer = new MutationObserver(schedule);
    const main = document.querySelector('main');
    if (main) observer.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    schedule();
    return () => {
      document.removeEventListener('scroll', schedule, true);
      stopViewport();
      document.removeEventListener('click', schedule, true);
      document.removeEventListener('input', schedule, true);
      document.removeEventListener('change', schedule, true);
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [pathname]);

  /** Step the form to the row before (-1) or after (1) in its table. */
  function step(dir: -1 | 1) {
    const f = form.current, n = nav.current;
    const card = cardNav.current && (dir < 0 ? cardNav.current.prev : cardNav.current.next);
    if (!n && card) { pressCard(card); return; }
    const grid = f ? gridForForm(f) : null;
    if (!grid || !n) return;
    const r = dir < 0 ? n.prev : n.next;
    if (r >= 0) selectRow(grid, r);
  }
  function closeForm() {
    const f = form.current;
    if (!f) return;
    const own = f.querySelector<HTMLButtonElement>('[data-form-close]');
    if (own) { own.click(); return; }
    const grid = gridForForm(f);
    if (grid && nav.current) unselectRow(grid, nav.current.at);
  }

  function click() {
    const el = target.current;
    if (!el) return;
    // A form that still needs filling in (e.g. an empty "New task" name) scrolls to
    // the field and says what's missing, instead of submitting.
    if (el.type === 'submit' && el.form && !el.form.checkValidity()) {
      el.form.reportValidity();
      return;
    }
    el.click();
  }

  return (
    <>
      <div aria-hidden="true" style={{ height: spaceH }} />
      {showBar && (
    <div ref={bar} className="pinned-action" style={{ top: pin?.top ?? barTop(visibleArea().top) }}>
      <div className="mx-auto flex w-full max-w-screen-2xl items-center justify-end gap-1 px-3 sm:gap-3 sm:px-4">
        {back && backHidden && <BackTo back={back} className={pin?.save ? "shrink-0 sm:mr-auto" : "mr-auto"} />}
        {/* Previous ‹ the form's name › Next, centered over the working area (iPad and up). The name has a fixed width, so the arrows stay put as you step through rows with names of different lengths. */}
        {pin?.save && (pin.prev || pin.next || pin.goTo || pin.title) ? (
          <span className="pinned-center mr-auto flex min-w-0 items-center" style={workCenter != null ? { left: workCenter } : undefined}>
            {(pin.prev || pin.next) && <button type="button" className="pinned-icon shrink-0" disabled={!pin.prev} onClick={() => step(-1)} aria-label="Previous row" title="Previous row">‹</button>}
            {(pin.goTo || pin.title) && (
              <button type="button" className={`pinned-name btn-link min-w-0 text-sm font-medium ${back && backHidden ? 'hidden sm:inline-flex' : 'inline-flex'} ${pin.prev || pin.next ? 'justify-center' : ''}`}
                title={`Go to ${pin.goTo ?? pin.title}`} onClick={() => form.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
                <span className="truncate">{pin.goTo ?? pin.title}</span>{pin.goTo && <span aria-hidden="true" className="ml-1 shrink-0">↓</span>}
              </button>
            )}
            {(pin.prev || pin.next) && <button type="button" className="pinned-icon shrink-0" disabled={!pin.next} onClick={() => step(1)} aria-label="Next row" title="Next row">›</button>}
          </span>
        ) : pin?.save && <span className="mr-auto" />}
        {pin && also.map((a, i) => (
          <button key={i} type="button" className={`${a.className} w-auto shrink-0`} disabled={a.disabled} onClick={() => alsoEls.current[i]?.click()}>{a.label}</button>
        ))}
        {pin && (
          <button type="button" className={`${pin.className} ${(back && backHidden) || pin.save || also.length ? 'shrink-0' : 'w-full'} ${pin.save ? '!w-auto px-3 sm:px-4' : ''} sm:w-auto`} disabled={pin.disabled} onClick={click}>
            {pin.save && pin.disabled ? 'No changes' : pin.label}
          </button>
        )}
        {pin?.save && pin.close && (
          <button type="button" className="pinned-icon shrink-0 text-2xl" onClick={closeForm} aria-label="Close the form" title="Close the form">×</button>
        )}
      </div>
    </div>
      )}
    </>
  );
}
