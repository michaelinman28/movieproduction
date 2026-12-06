import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Icon, type IconName } from '../Icon';
import { useDraggableFab } from '../../lib/dragFab';

/**
 * The page's floating action button (Material's FAB): "+ New task", "+ New scene"… It stands for
 * the page's main Add (the button marked data-fab="<label>"), so it does exactly what that does:
 * the page's own button is hidden, so this is the only Add. Press and drag it to move it
 * (useDraggableFab). Hidden while a form is open, in full screen, and on pages with no main Add.
 */
export function PageFab() {
  const { pathname, search } = useLocation();
  const [label, setLabel] = useState<string | null>(null);
  const [icon, setIcon] = useState<IconName>('add');
  const fab = useDraggableFab();
  useEffect(() => {
    const find = () => {
      const b = pageAdd();
      const formOpen = !!document.querySelector('main [data-form-for]');
      const full = !!document.querySelector('.budget-full');
      setLabel(b && !formOpen && !full ? b.dataset.fab || 'Add' : null);
      setIcon((b?.dataset.fabIcon as IconName | undefined) ?? 'add');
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
    <button type="button" className="fab no-print" onClick={startAdd} {...fab}>
      <Icon name={icon} />{label}
    </button>
  );
}

/** Do what the page's main Add does: open its section, show it, and type in it or press it. */
export function startAdd() {
  const b = pageAdd();
  if (!b) return false;
  // A folded section opens first.
  const sec = b.closest('section');
  const toggle = sec?.querySelector<HTMLButtonElement>(':scope > header button[aria-expanded="false"], :scope > div > button[aria-expanded="false"]');
  toggle?.click();
  const form = b.closest('form');
  const box = form?.querySelector<HTMLInputElement>('input[type="text"]:not([disabled]), input:not([type]):not([disabled]), textarea:not([disabled])');
  (form ?? b).scrollIntoView({ behavior: 'smooth', block: 'center' });
  // No box gets the cursor: on a phone or iPad that would pop up the keyboard over the form.
  if (!box && !b.disabled) b.click();
  return true;
}

/** The page's main Add: the first data-fab button that isn't in a hidden view (Spending's POs and Petty cash each have their own). */
function pageAdd() {
  return [...document.querySelectorAll<HTMLButtonElement>('main [data-fab]')].find((el) => !el.closest('[hidden]')) ?? null;
}
