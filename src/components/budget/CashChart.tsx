import { useEffect, useMemo, useRef, useState } from 'react';
import { money } from '../../lib/budgetMath';
import { shortDate } from '../../lib/format';
import { weekEnd, type CashWeek } from '../../lib/moneyIn';

const PAD = { l: 64, r: 12, t: 12, b: 26 };

/** Short money for the axis: $12k, $1.2M. */
function axisMoney(n: number) {
  const a = Math.abs(n), sign = n < 0 ? '−' : '';
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e3) return `${sign}$${Math.round(a / 1e3)}k`;
  return `${sign}$${Math.round(a)}`;
}

/** A tidy step for about four gridlines. */
function niceStep(span: number) {
  const raw = span / 4 || 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? raw;
}

/**
 * Cash at each week's end, as one line: solid up to last week (what happened), dashed from this
 * week on (the forecast, with money still expected and what's due now). The zero line is marked,
 * so a dip below it reads at a glance. Hover or tap a week for its numbers.
 */
export function CashChart({ weeks }: { weeks: CashWeek[] }) {
  const pts = useMemo(() => weeks.filter((w) => w.kind === 'week'), [weeks]);
  const [hover, setHover] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  // Drawn at the box's own width, so the labels stay readable on a phone.
  const [W, setW] = useState(720);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(Math.round(el.clientWidth), 280)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [pts.length]);
  if (pts.length < 2) return null;
  const H = W < 500 ? 180 : 220;

  const vals = pts.map((p) => p.balance);
  const lo0 = Math.min(0, ...vals), hi0 = Math.max(0, ...vals);
  const step = niceStep(hi0 - lo0);
  const lo = Math.floor(lo0 / step) * step, hi = Math.ceil(hi0 / step) * step || step;
  const x = (i: number) => PAD.l + (i * (W - PAD.l - PAD.r)) / (pts.length - 1);
  const y = (v: number) => PAD.t + ((hi - v) * (H - PAD.t - PAD.b)) / (hi - lo || 1);
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(v);
  const split = pts.findIndex((p) => p.forecast);
  const line = (from: number, to: number) => pts.slice(from, to + 1).map((p, k) => `${k ? 'L' : 'M'}${x(from + k).toFixed(1)},${y(p.balance).toFixed(1)}`).join('');
  const actualEnd = split === -1 ? pts.length - 1 : Math.max(split - 1, 0);
  const area = `${line(0, pts.length - 1)}L${x(pts.length - 1).toFixed(1)},${y(0).toFixed(1)}L${x(0).toFixed(1)},${y(0).toFixed(1)}Z`;
  const now = pts.findIndex((p) => p.current);
  // First and last week, and This week when there's room for it between them.
  const labels = [0, pts.length - 1];
  if (now > 0 && now < pts.length - 1 && x(now) - x(0) > 90 && x(pts.length - 1) - x(now) > 90) labels.push(now);
  const colW = (W - PAD.l - PAD.r) / (pts.length - 1);
  const h = hover == null ? null : pts[hover];

  return (
    <figure className="m-0 flex flex-col gap-1">
      <figcaption className="text-sm text-muted">
        Cash at each week's end: <span className="text-fg">solid</span> is what happened, <span className="text-fg">dashed</span> is the forecast.
      </figcaption>
      <div ref={boxRef} className="relative w-full" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img"
          aria-label={`Cash at each week's end, from ${money(vals[0])} to ${money(vals[vals.length - 1])}. The table below has every week.`}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="var(--color-line)" strokeWidth={v === 0 ? 1.5 : 1} strokeDasharray={v === 0 ? undefined : '2 4'} />
              <text x={PAD.l - 8} y={y(v)} dy="0.32em" textAnchor="end" fontSize="11" fill="var(--color-muted)">{axisMoney(v)}</text>
            </g>
          ))}
          <path d={area} fill="var(--color-accent)" opacity="0.08" />
          {actualEnd > 0 && <path d={line(0, actualEnd)} fill="none" stroke="var(--color-accent)" strokeWidth="2" strokeLinejoin="round" />}
          {split !== -1 && <path d={line(Math.max(split - 1, 0), pts.length - 1)} fill="none" stroke="var(--color-accent)" strokeWidth="2" strokeDasharray="6 4" strokeLinejoin="round" />}
          {now >= 0 && <line x1={x(now)} x2={x(now)} y1={PAD.t} y2={H - PAD.b} stroke="var(--color-muted)" strokeWidth="1" strokeDasharray="2 3" />}
          {labels.map((i) => (
            <text key={i} x={x(i)} y={H - 8} fontSize="11" fill="var(--color-muted)"
              textAnchor={i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle'}>
              {i === now ? 'This week' : shortDate(pts[i].week)}
            </text>
          ))}
          {pts.map((p, i) => p.balance < 0 && (
            <circle key={`n${i}`} cx={x(i)} cy={y(p.balance)} r="4" fill="var(--color-danger)" stroke="var(--color-surface)" strokeWidth="2" />
          ))}
          {h && hover != null && (
            <>
              <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H - PAD.b} stroke="var(--color-fg)" strokeWidth="1" opacity="0.4" />
              <circle cx={x(hover)} cy={y(h.balance)} r="5" fill="var(--color-accent)" stroke="var(--color-surface)" strokeWidth="2" />
            </>
          )}
          {pts.map((_, i) => (
            <rect key={`h${i}`} x={x(i) - colW / 2} y={0} width={colW} height={H} fill="transparent"
              onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />
          ))}
        </svg>
        {h && hover != null && (
          <div className="pointer-events-none absolute top-1 z-[1] rounded-md border border-line bg-surface px-2 py-1 text-xs shadow"
            style={{ left: `${Math.min(Math.max((x(hover) / W) * 100, 2), 70)}%` }}>
            <div className="font-medium">{shortDate(h.week)} to {shortDate(weekEnd(h.week))}{h.forecast ? ' (forecast)' : ''}</div>
            <div className="tabular-nums">Cash at week end: <strong className={h.balance < 0 ? 'text-danger' : ''}>{money(h.balance)}</strong></div>
            {h.received > 0 && <div className="tabular-nums">Received {money(h.received)}</div>}
            {h.paidOut !== 0 && <div className="tabular-nums">Paid out {money(h.paidOut)}</div>}
            {h.expected > 0 && <div className="tabular-nums">Expected in {money(h.expected)}</div>}
            {h.due > 0 && <div className="tabular-nums">Due now {money(h.due)}</div>}
          </div>
        )}
      </div>
    </figure>
  );
}
