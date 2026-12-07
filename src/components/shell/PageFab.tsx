import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Icon, type IconName } from '../Icon';
import { useDraggableFab } from '../../lib/dragFab';
import { registeredAdds, useRegisteredAdds, type PageAdd } from '../../lib/pageAdds';
import { openSection } from '../Section';
import { AddDialog } from './QuickAdd';

/**
 * The page's floating action button (Material's FAB): "+ New task", "+ New scene"… It stands for
 * the page's adds: buttons marked data-fab="<label>" (hidden by CSS, so this is the only Add) and
 * adds registered with usePageAdds. With one, it does exactly what that does; with more than one
 * it reads "New…" and asks what to add. Press and drag it to move it (useDraggableFab). Hidden
 * while a form is open and in full screen (full screen has its own + Add).
 */
export function PageFab() {
  const { pathname, search } = useLocation();
  const [domAdds, setDomAdds] = useState<PageAdd[]>([]);
  const [blocked, setBlocked] = useState(false);
  const [asking, setAsking] = useState(false);
  const [typing, setTyping] = useState(false);
  const registered = useRegisteredAdds();
  const fab = useDraggableFab();
  useEffect(() => {
    // A new page starts from nothing: no Add from the page before (Tasks' New task on Notes) may carry over.
    let sig: string | null = null;
    const find = () => {
      // One entry per label (a page can show the same Add twice, e.g. in a heading and an empty state).
      const els = pageAddButtons().filter((b, i, all) => all.findIndex((x) => x.dataset.fab === b.dataset.fab) === i);
      const next = els.map((b) => `${b.dataset.fab}|${b.dataset.fabIcon ?? ''}|${b.dataset.fabMenu ?? ''}|${b.dataset.fabSub ?? ''}`).join('\n');
      if (next !== sig) {
        sig = next;
        setDomAdds(els.map((b, i) => ({
          key: `dom-${i}-${b.dataset.fab}`, label: b.dataset.fab || 'Add', menuLabel: b.dataset.fabMenu, sub: b.dataset.fabSub,
          icon: (b.dataset.fabIcon as IconName | undefined) ?? 'add',
          // Find the button again: the page may have re-rendered it since.
          go: () => { const now = pageAddButtons().find((x) => x.dataset.fab === b.dataset.fab); if (now) pressAdd(now); },
        })));
      }
      setBlocked(!!document.querySelector('main [data-form-for]:not([data-fab-stays])') || !!document.querySelector('.budget-full'));
    };
    find();
    const mo = new MutationObserver(find);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'data-fab'] });
    return () => mo.disconnect();
  }, [pathname, search]);
  // In each add's order (data-fab buttons count as 50), then registered adds before data-fab buttons.
  const adds = useMemo(() => [...registered, ...domAdds].map((a, i) => ({ a, i })).sort((x, y) => (x.a.order ?? 50) - (y.a.order ?? 50) || x.i - y.i).map((x) => x.a), [domAdds, registered]);
  useEffect(() => { setAsking(false); }, [pathname]);
  // While someone types in a box on the page (the keyboard is up on a phone or iPad), the button
  // steps aside so it never covers the box or its Add button.
  useEffect(() => {
    const isBox = (el: Element | null) => !!el && !!el.closest('main') && el.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select, [contenteditable="true"]');
    const update = () => setTyping(isBox(document.activeElement));
    const later = () => window.setTimeout(update, 0);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', later);
    return () => { document.removeEventListener('focusin', update); document.removeEventListener('focusout', later); };
  }, []);
  const shown = adds.length > 0 && !blocked && !typing;
  // Room under the page's last things, so the button never sits on top of them for good.
  useEffect(() => {
    document.body.classList.toggle('has-fab', adds.length > 0);
    return () => document.body.classList.remove('has-fab');
  }, [adds.length]);
  // Quick add opens a page with ?add=1: start its Add as if the FAB was pressed.
  useEffect(() => {
    if (!new URLSearchParams(search).get('add')) return;
    let tries = 0;
    const t = window.setInterval(() => { if (startAdd() || ++tries > 40) window.clearInterval(t); }, 100);
    return () => window.clearInterval(t);
  }, [pathname, search]);
  const press = () => { if (adds.length === 1) adds[0].go(); else setAsking(true); };
  return (
    <>
      {shown && (
        <button type="button" className="fab no-print" onClick={press} {...fab} aria-haspopup={adds.length > 1 ? 'dialog' : undefined}>
          <Icon name={adds.length === 1 ? adds[0].icon ?? 'add' : 'add'} />{adds.length === 1 ? adds[0].label : 'New…'}
        </button>
      )}
      {asking && adds.length > 1 && (
        <AddDialog title="What do you want to add?" onClose={() => setAsking(false)}
          items={adds.map((a) => ({ key: a.key, label: a.menuLabel ?? a.label, sub: a.sub, icon: a.icon ?? 'add', go: a.go }))} />
      )}
    </>
  );
}

/** Do what the page's (first) Add does, as if the floating button was pressed. */
export function startAdd() {
  const b = pageAddButtons()[0];
  if (b) { pressAdd(b); return true; }
  const a = registeredAdds()[0];
  if (a) { a.go(); return true; }
  return false;
}

/** Open the button's section, show it, and press it (or, in a form with a box, just show the form). */
function pressAdd(b: HTMLButtonElement) {
  // A folded section opens first.
  const sec = b.closest('section');
  const toggle = sec?.querySelector<HTMLButtonElement>(':scope > header button[aria-expanded="false"], :scope > div > button[aria-expanded="false"]');
  toggle?.click();
  const form = b.closest('form');
  const box = form?.querySelector<HTMLInputElement>('input[type="text"]:not([disabled]), input:not([type]):not([disabled]), textarea:not([disabled])');
  (form ?? b).scrollIntoView({ behavior: 'smooth', block: 'center' });
  // No box gets the cursor: on a phone or iPad that would pop up the keyboard over the form.
  if (!box && !b.disabled) b.click();
}

/** The page's Add buttons (data-fab), leaving out those in a hidden view (Spending's POs and Petty cash each have their own). */
function pageAddButtons() {
  return [...document.querySelectorAll<HTMLButtonElement>('main [data-fab]')].filter((el) => !el.closest('[hidden]'));
}

/**
 * For an add whose blank form is a small inline form (a name box and an Add button, as in
 * Task settings): open its section, bring the form into view, light it up and, when it has just
 * one box, put the cursor in it. The person asked to add one, so the keyboard is what they want.
 */
export function goToAddForm(sectionId: string | null, formId: string) {
  if (sectionId) openSection(sectionId);
  let tries = 0;
  const go = () => {
    const form = document.getElementById(formId);
    if (!form) { if (++tries < 20) window.setTimeout(go, 50); return; }
    // A one-box form (a name, a journal entry) gets the cursor; a bigger form doesn't, so the
    // keyboard doesn't cover it on a phone or iPad.
    const boxes = form.querySelectorAll<HTMLElement>('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([disabled]), textarea:not([disabled]), [contenteditable="true"]');
    if (boxes.length === 1) boxes[0].focus({ preventScroll: true });
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    form.classList.remove('fab-flash');
    void form.offsetWidth;
    form.classList.add('fab-flash');
  };
  go();
}
