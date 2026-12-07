import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';

const KEY = 'mp-fab-pos';
/** How far the finger moves before a press becomes a drag. */
const SLOP = 6;
type Pos = { right: number; bottom: number };
const read = (): Pos | null => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return v && typeof v.right === 'number' && typeof v.bottom === 'number' ? v : null; } catch { return null; } };
/**
 * Keeps the button on screen and clear of the bars: above the phone's bottom bar (80px, under 600px), below the top app bar (--header-h). A spot saved on a
 * bigger or turned screen (iPad portrait, then landscape) is pulled back in, so it never ends up
 * off screen or hidden behind a bar.
 */
const clamp = (p: Pos, w: number, h: number): Pos => {
  const vw = window.innerWidth, vh = window.innerHeight;
  const root = getComputedStyle(document.documentElement);
  const header = parseFloat(root.getPropertyValue('--header-h')) || 64;
  const minBottom = vw < 600 ? 96 : 8;
  return {
    right: Math.min(Math.max(p.right, 8), Math.max(8, vw - w - 8)),
    bottom: Math.min(Math.max(p.bottom, minBottom), Math.max(minBottom, vh - header - h - 8)),
  };
};

/**
 * Makes the floating button (Quick add, New task, New scene…) movable: press and drag it
 * anywhere on the screen. Where it's left is kept on this device and used on every page;
 * a plain tap still does what the button does. Spread the result onto the button.
 */
export function useDraggableFab() {
  const [pos, setPos] = useState<Pos | null>(read);
  const [, setTick] = useState(0);
  const el = useRef<HTMLButtonElement | null>(null);
  const ref = useCallback((b: HTMLButtonElement | null) => { el.current = b; if (b) setTick((n) => n + 1); }, []);
  const drag = useRef<{ x: number; y: number; start: Pos; moved: boolean; w: number; h: number } | null>(null);
  const justDragged = useRef(false);
  // Another page's button moved: follow it. Keep it on screen when the window shrinks.
  useEffect(() => {
    const sync = () => { setPos(read()); setTick((n) => n + 1); };
    window.addEventListener('mp:fab-moved', sync);
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    return () => { window.removeEventListener('mp:fab-moved', sync); window.removeEventListener('resize', sync); window.removeEventListener('orientationchange', sync); };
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
  // The saved spot, pulled back on screen for this screen's size (the button's own size once it's drawn).
  const shown = pos ? clamp(pos, el.current?.offsetWidth ?? 160, el.current?.offsetHeight ?? 56) : pos;
  const style: CSSProperties | undefined = shown ? { right: shown.right, bottom: shown.bottom, touchAction: 'none' } : { touchAction: 'none' };
  return { ref, style, onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onClickCapture, title: 'Tap to add. Press and drag to move it.' };
}
