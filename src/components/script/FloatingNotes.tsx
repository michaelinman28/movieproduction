import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';

/** Where each window's place and size are kept on this device ('notes' by default). */
const keys = (store: string) => ({ pos: store === 'notes' ? 'mp-script-notes-pos' : `mp-script-${store}-pos`, size: store === 'notes' ? 'mp-script-notes-size' : `mp-script-${store}-size` });
const MIN_W = 240;
const MIN_H = 160;
const MARGIN = 8;
// Below the app header, so the window's bar can always be grabbed again.
const TOP = 60;

interface Pos { x: number; y: number }
interface Size { w: number; h: number }

function readSize(store: string): Size | null {
  try { const s = JSON.parse(localStorage.getItem(keys(store).size) ?? 'null'); return s && typeof s.w === 'number' && typeof s.h === 'number' ? s : null; } catch { return null; }
}
function writeSize(store: string, s: Size) {
  try { localStorage.setItem(keys(store).size, JSON.stringify(s)); } catch { /* private mode */ }
}
/** No smaller than a few lines, no bigger than the screen beside where the window sits. */
function fitSize(s: Size, p: Pos): Size {
  return {
    w: Math.round(Math.min(Math.max(MIN_W, s.w), Math.max(MIN_W, window.innerWidth - p.x - MARGIN))),
    h: Math.round(Math.min(Math.max(MIN_H, s.h), Math.max(MIN_H, window.innerHeight - p.y - MARGIN))),
  };
}

function readPos(store: string): Pos | null {
  try { const p = JSON.parse(localStorage.getItem(keys(store).pos) ?? 'null'); return p && typeof p.x === 'number' && typeof p.y === 'number' ? p : null; } catch { return null; }
}
function writePos(store: string, p: Pos) {
  try { localStorage.setItem(keys(store).pos, JSON.stringify(p)); } catch { /* private mode */ }
}
/** Forget where a window was put and its size, so it next opens where and as big as it first did. */
export function forgetPlace(store: string) {
  try { localStorage.removeItem(keys(store).pos); localStorage.removeItem(keys(store).size); } catch { /* private mode */ }
}

/** Keep the window on screen: all of it when it fits, else at least its bar. */
function clamp(p: Pos, el: HTMLElement | null): Pos {
  const w = el?.offsetWidth ?? 320;
  return {
    x: Math.min(Math.max(MARGIN, p.x), Math.max(MARGIN, window.innerWidth - w - MARGIN)),
    // The whole window on screen when it fits; otherwise at least its bar.
    y: Math.min(Math.max(TOP, p.y), Math.max(TOP, window.innerHeight - (el?.offsetHeight ?? 56) - MARGIN)),
  };
}

/**
 * A small window that floats over the page and can be dragged by its bar (finger, pen or
 * mouse) anywhere on screen, and made bigger or smaller by dragging its bottom right
 * corner. It remembers where it was put, and its size, on this device.
 */
export function FloatingWindow({ title, onClose, children, store = 'notes', start, closeLabel = 'Put notes back in the card', onMouseDown, barActions }: {
  title: ReactNode; onClose: () => void; children: ReactNode;
  /** More buttons in the top bar, before the close button. */
  barActions?: ReactNode;
  /** Which window this is, for where its place and size are kept ('notes', 'card'). */
  store?: string;
  /** Where it first opens (on screen) until it's been moved. */
  start?: Pos;
  closeLabel?: string;
  onMouseDown?: (e: React.MouseEvent<HTMLDivElement>) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Pos>(() => readPos(store) ?? start ?? { x: window.innerWidth - 360, y: 140 });
  const [size, setSize] = useState<Size | null>(() => readSize(store));
  const drag = useRef<{ dx: number; dy: number; id: number } | null>(null);
  const grow = useRef<{ x: number; y: number; w: number; h: number; id: number } | null>(null);

  // Fit the screen when it opens and when the screen turns or resizes.
  useEffect(() => {
    const fit = () => setPos((p) => {
      const q = clamp(p, ref.current);
      setSize((s) => (s ? fitSize(s, q) : s));
      return q;
    });
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  function down(e: ReactPointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest('button')) return;
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  }
  function move(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    setPos(clamp({ x: e.clientX - d.dx, y: e.clientY - d.dy }, ref.current));
  }
  function up(e: ReactPointerEvent<HTMLDivElement>) {
    if (!drag.current || drag.current.id !== e.pointerId) return;
    drag.current = null;
    setPos((p) => { writePos(store, p); return p; });
  }

  function growDown(e: ReactPointerEvent<HTMLDivElement>) {
    const el = ref.current;
    if (!el) return;
    grow.current = { x: e.clientX, y: e.clientY, w: el.offsetWidth, h: el.offsetHeight, id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
    e.stopPropagation();
  }
  function growMove(e: ReactPointerEvent<HTMLDivElement>) {
    const g = grow.current;
    if (!g || g.id !== e.pointerId) return;
    setSize(fitSize({ w: g.w + e.clientX - g.x, h: g.h + e.clientY - g.y }, pos));
  }
  function growUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (!grow.current || grow.current.id !== e.pointerId) return;
    grow.current = null;
    setSize((s) => { if (s) writeSize(store, s); return s; });
  }

  return (
    <div ref={ref} role="dialog" aria-label={typeof title === 'string' ? title : 'Notes'} className="floating-window" onMouseDown={onMouseDown} style={{ left: pos.x, top: pos.y, ...(size ? { width: size.w, height: size.h, maxHeight: 'none' } : {}) }}>
      <div className="floating-window-bar" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} title="Drag to move">
        <span aria-hidden="true" className="floating-window-grip">⠿</span>
        <span className="min-w-0 flex-1 truncate font-semibold">{title}</span>
        {barActions}
        <button type="button" className="floating-window-close" onClick={onClose} aria-label={closeLabel} title={closeLabel}>×</button>
      </div>
      <div className="floating-window-body">{children}</div>
      <div className="floating-window-grow" onPointerDown={growDown} onPointerMove={growMove} onPointerUp={growUp} onPointerCancel={growUp}
        title="Drag to make bigger or smaller" aria-hidden="true" />
    </div>
  );
}
