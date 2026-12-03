import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';

const POS_KEY = 'mp-script-notes-pos';
const MARGIN = 8;
// Below the app header, so the window's bar can always be grabbed again.
const TOP = 60;

interface Pos { x: number; y: number }

function readPos(): Pos | null {
  try { const p = JSON.parse(localStorage.getItem(POS_KEY) ?? 'null'); return p && typeof p.x === 'number' && typeof p.y === 'number' ? p : null; } catch { return null; }
}
function writePos(p: Pos) {
  try { localStorage.setItem(POS_KEY, JSON.stringify(p)); } catch { /* private mode */ }
}

/** Keep the window on screen: at least its bar inside the viewport. */
function clamp(p: Pos, el: HTMLElement | null): Pos {
  const w = el?.offsetWidth ?? 320;
  return {
    x: Math.min(Math.max(MARGIN, p.x), Math.max(MARGIN, window.innerWidth - w - MARGIN)),
    y: Math.min(Math.max(TOP, p.y), Math.max(TOP, window.innerHeight - 56)),
  };
}

/**
 * A small window that floats over the page and can be dragged by its bar (finger, pen or
 * mouse) anywhere on screen. It remembers where it was put on this device.
 */
export function FloatingWindow({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Pos>(() => readPos() ?? { x: window.innerWidth - 360, y: 140 });
  const drag = useRef<{ dx: number; dy: number; id: number } | null>(null);

  // Fit the screen when it opens and when the screen turns or resizes.
  useEffect(() => {
    const fit = () => setPos((p) => clamp(p, ref.current));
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
    setPos((p) => { writePos(p); return p; });
  }

  return (
    <div ref={ref} role="dialog" aria-label={typeof title === 'string' ? title : 'Notes'} className="floating-window" style={{ left: pos.x, top: pos.y }}>
      <div className="floating-window-bar" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} title="Drag to move">
        <span aria-hidden="true" className="floating-window-grip">⠿</span>
        <span className="min-w-0 flex-1 truncate font-semibold">{title}</span>
        <button type="button" className="floating-window-close" onClick={onClose} aria-label="Put notes back in the card" title="Put notes back in the card">×</button>
      </div>
      <div className="floating-window-body">{children}</div>
    </div>
  );
}
