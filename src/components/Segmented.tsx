import { Icon } from './Icon';
import type { IconName } from '../lib/iconPaths';

/**
 * Material segmented buttons: two to four ways of showing the same thing (Table / Calendar /
 * Gantt, Cards / Table, Expenses / POs / Petty cash). The chosen one shows a tick.
 */
export function Segmented<T extends string>({ value, options, onChange, label, className = '' }: {
  value: T; options: { value: T; label: string; icon?: IconName }[]; onChange: (v: T) => void; label: string; className?: string;
}) {
  return (
    <div className={`seg ${className}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => { if (value !== o.value) onChange(o.value); }}>
          {value === o.value ? <Icon name="check" size={18} /> : o.icon ? <Icon name={o.icon} size={18} /> : null}
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Material filter chips: quick filters over a list (All, Mine, Overdue, Blocked). One is on at a time. */
export function FilterChips<T extends string>({ value, options, onChange, label, className = '' }: {
  value: T; options: { value: T; label: string; count?: number; color?: string | null }[]; onChange: (v: T) => void; label: string; className?: string;
}) {
  return (
    <div className={`chips ${className}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className="chip" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {value === o.value && <Icon name="check" size={18} />}
          {o.color && <span className="chip-dot" style={{ background: o.color }} aria-hidden="true" />}
          {o.label}{o.count != null && <span className="text-muted">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}
