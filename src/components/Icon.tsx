import { ICONS, type IconName } from '../lib/iconPaths';

/**
 * A Material Symbols (Rounded) icon, drawn inline as SVG in the current text colour.
 * `fill` uses the filled version where one is bundled (the selected item in a nav).
 * Icons are decorative: give the button or link its own label.
 */
export function Icon({ name, size = 24, fill = false, className = '' }: { name: IconName; size?: number; fill?: boolean; className?: string }) {
  const d = (fill && ICONS[name + '-fill']) || ICONS[name];
  return (
    <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 -960 960 960" fill="currentColor" className={`ms-icon shrink-0 ${className}`}>
      <path d={d} />
    </svg>
  );
}
export type { IconName };
