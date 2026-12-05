import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Icon } from '../Icon';

/**
 * The page's floating action button (Material's FAB): "+ New task", "+ New scene"… It stands for
 * the page's main Add (the button marked data-fab="<label>"), so it does exactly what that does:
 * it brings the Add box into view and puts the cursor in it (or presses it when there's nothing
 * to type). Hidden while a form is open, in full screen, and on pages with no main Add.
 */
export function PageFab() {
  const { pathname, search } = useLocation();
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    const find = () => {
      const b = document.querySelector<HTMLElement>('main [data-fab]');
      const formOpen = !!document.querySelector('main [data-form-for]');
      const full = !!document.querySelector('.budget-full');
      setLabel(b && !formOpen && !full ? b.dataset.fab || 'Add' : null);
    };
    find();
    const mo = new MutationObserver(find);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [pathname, search]);
  // Quick add opens a page with ?add=1: start its Add as if the FAB was pressed.
  useEffect(() => {
    if (!new URLSearchParams(search).get('add')) return;
    let tries = 0;
    const t = window.setInterval(() => { if (startAdd() || ++tries > 40) window.clearInterval(t); }, 100);
    return () => window.clearInterval(t);
  }, [pathname, search]);
  if (!label) return null;
  return (
    <button type="button" className="fab no-print" onClick={startAdd}>
      <Icon name="add" />{label}
    </button>
  );
}

/** Do what the page's main Add does: open its section, show it, and type in it or press it. */
export function startAdd() {
  const b = document.querySelector<HTMLButtonElement>('main [data-fab]');
  if (!b) return false;
  // A folded section opens first.
  const sec = b.closest('section');
  const toggle = sec?.querySelector<HTMLButtonElement>(':scope > header button[aria-expanded="false"], :scope > div > button[aria-expanded="false"]');
  toggle?.click();
  const form = b.closest('form');
  const box = form?.querySelector<HTMLInputElement>('input[type="text"]:not([disabled]), input:not([type]):not([disabled]), textarea:not([disabled])');
  (form ?? b).scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (box) window.setTimeout(() => box.focus({ preventScroll: true }), 250);
  else if (!b.disabled) b.click();
  return true;
}
