import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';

const KEY = 'mp-fab-pos';
/** How far the finger moves before a press becomes a drag. */
const SLOP = 6;
type Pos = { right: number; bottom: number };
const read = (): Pos | null => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return v && typeof v.right === 'number' && typeof v.bottom === 'number' ? v : null; } catch { return null; } };
const clamp = (p: Pos, w: number, h: number): Pos => ({
  right: Math.min(Math.max(p.right, 8), Math.max(8, window.innerWidth - w - 8)),
  bottom: Math.min(Math.max(p.bottom, 8), Math.max(8, window.innerHeight - h - 8)),
});

/**
 * Makes the floating button (Quick add, New task, New scene…) movable: press and drag it
 * anywhere on the screen. Where it's left is kept on this device and used on every page;
 * a plain tap still does what the button does. Spread the result onto the button.
 */
export function useDraggableFab() {
  const [pos, setPos] = useState<Pos | null>(read);
  const drag = useRef<{ x: number; y: number; start: Pos; moved: boolean; w: number; h: number } | null>(null);
  const justDragged = useRef(false);
  // Another page's button moved: follow it. Keep it on screen when the window shrinks.
  useEffect(() => {
    const sync = () => setPos(read());
    window.addEventListener('mp:fab-moved', sync);
    window.addEventListener('resize', sync);
    return () => { window.removeEventListener('mp:fab-moved', sync); window.removeEventListener('resize', sync); };
  }, []);
  const onPointerDown = useCallback((e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const r = e.currentTarget.getBoundingClientRect();
    drag.current = { x: e.clientX, y: e.clientY, start: { right: window.innerWidth - r.right, bottom: window.innerHeight - r.bottom }, moved: false, w: r.width, h: r.height };
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);
  const onPointerMove = useCallback((e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < SLOP) return;
    d.moved = true;
    setPos(clamp({ right: d.start.right - dx, bottom: d.start.bottom - dy }, d.w, d.h));
  }, []);
  const onPointerUp = useCallback((e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (!d?.moved) return;
    justDragged.current = true;
    const r = e.currentTarget.getBoundingClientRect();
    const p = clamp({ right: window.innerWidth - r.right, bottom: window.innerHeight - r.bottom }, r.width, r.height);
    try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage unavailable */ }
    window.dispatchEvent(new Event('mp:fab-moved'));
  }, []);
  // The click that ends a drag isn't a tap.
  const onClickCapture = useCallback((e: MouseEvent<HTMLButtonElement>) => {
    if (justDragged.current) { justDragged.current = false; e.preventDefault(); e.stopPropagation(); }
  }, []);
  const style: CSSProperties | undefined = pos ? { right: pos.right, bottom: pos.bottom, touchAction: 'none' } : { touchAction: 'none' };
  return { style, onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onClickCapture, title: 'Tap to add. Press and drag to move it.' };
}
