import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';

/**
 * Drag-to-reorder for a list of cards (a shoot day's schedule, task categories, a scene's
 * shots). Cards may sit in one column or wrap into several (a grid). Put `listRef`
 * on the list (its children are the cards, in `order`) and spread `handle(id)` on each card's
 * handle button. Works with a finger, pen or mouse (the page scrolls when you drag near the
 * top or bottom), and the handle's up and down arrow keys move a card one place. The new
 * order goes to `onOrder` when you let go, only if it changed.
 */
export function useDragOrder(saved: string[], onOrder: (ids: string[]) => unknown) {
  const savedKey = saved.join();
  const [order, setOrder] = useState(saved);
  useEffect(() => { setOrder(savedKey ? savedKey.split(',') : []); }, [savedKey]);
  const [drag, setDrag] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement | null>(null);
  const orderRef = useRef(order);
  orderRef.current = order;

  function place(id: string, x: number, y: number) {
    const items = [...(listRef.current?.children ?? [])] as HTMLElement[];
    // Cards that wrap into columns: a card is before the pointer when its row is above it, or
    // it's in the pointer's row and left of it. One column: only the height counts.
    const tops = new Set(items.map((el) => Math.round(el.getBoundingClientRect().top)));
    const columns = tops.size < items.length;
    const before = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      if (!columns) return r.top + r.height / 2 < y;
      return r.bottom < y || (r.top <= y && r.left + r.width / 2 < x);
    };
    setOrder((was) => {
      const others = items.filter((_, i) => was[i] !== id);
      const at = others.filter(before).length;
      const rest = was.filter((x) => x !== id);
      rest.splice(at, 0, id);
      return rest.join() === was.join() ? was : rest;
    });
    // Near the top or bottom of what's on screen (or of a phone's form sheet), scroll so a card can go further.
    const sheet = listRef.current?.closest<HTMLElement>('aside[data-form-for]');
    const box = sheet && sheet.scrollHeight > sheet.clientHeight && getComputedStyle(sheet).overflowY !== 'visible' ? sheet : null;
    const top = box ? box.getBoundingClientRect().top : 0, bottom = box ? box.getBoundingClientRect().bottom : window.innerHeight;
    const step = y < top + 90 ? -12 : y > bottom - 90 ? 12 : 0;
    if (step) (box ?? window).scrollBy(0, step);
  }
  function finish(next: string[]) {
    setDrag(null);
    if (next.join() !== savedKey) void onOrder(next);
  }
  // Follow the pointer on the whole window: moving a card in the list moves its element,
  // which drops pointer capture, so the handle alone would lose the drag.
  function start(e: ReactPointerEvent<HTMLElement>, id: string) {
    if (e.button > 0) return;
    e.preventDefault();
    setDrag(id);
    const onMove = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) { ev.preventDefault(); place(id, ev.clientX, ev.clientY); } };
    const onEnd = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      // Let the last move's new order land before saving it.
      requestAnimationFrame(() => finish(orderRef.current));
    };
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  }
  function key(e: KeyboardEvent<HTMLElement>, id: string) {
    const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!d) return;
    e.preventDefault();
    const at = order.indexOf(id), to = at + d;
    if (to < 0 || to >= order.length) return;
    const next = [...order];
    next.splice(at, 1);
    next.splice(to, 0, id);
    setOrder(next);
    finish(next);
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-handle="${id}"]`)?.focus());
  }
  const handle = (id: string) => ({
    'data-handle': id,
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => start(e, id),
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => key(e, id),
  });
  return { order, drag, listRef, handle };
}
