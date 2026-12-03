// Highlight colors on the Script page. Characters and locations have one color each;
// every element category has its own (the usual breakdown sheet colors to start with,
// which company admins can change to another from HIGHLIGHT_COLORS).

export const CHARACTER_COLOR = '#dc2626';
export const LOCATION_COLOR = '#0d9488';
/** A category with no color, or an element with no category. */
export const PLAIN_COLOR = '#64748b';

/**
 * The colors an admin can give an element category (red and teal are characters' and
 * locations'). Each color is used by one category in a company; Gray is the color for
 * having none of its own and can be shared. Keep in step with highlight_palette() in
 * the database.
 */
export const HIGHLIGHT_COLORS: { value: string; label: string }[] = [
  { value: '#ea580c', label: 'Orange' },
  { value: '#fdba74', label: 'Peach' },
  { value: '#d97706', label: 'Amber' },
  { value: '#ca8a04', label: 'Yellow' },
  { value: '#a16207', label: 'Mustard' },
  { value: '#92400e', label: 'Brown' },
  { value: '#65a30d', label: 'Lime' },
  { value: '#4d7c0f', label: 'Olive' },
  { value: '#16a34a', label: 'Green' },
  { value: '#0891b2', label: 'Cyan' },
  { value: '#0ea5e9', label: 'Sky' },
  { value: '#2563eb', label: 'Blue' },
  { value: '#1e3a8a', label: 'Navy' },
  { value: '#4f46e5', label: 'Indigo' },
  { value: '#8b5cf6', label: 'Violet' },
  { value: '#9333ea', label: 'Purple' },
  { value: '#c026d3', label: 'Fuchsia' },
  { value: '#f472b6', label: 'Pink' },
  { value: '#fb7185', label: 'Coral' },
  { value: '#db2777', label: 'Rose' },
  { value: '#9f1239', label: 'Maroon' },
  { value: '#78716c', label: 'Stone' },
  { value: '#475569', label: 'Slate' },
  { value: PLAIN_COLOR, label: 'Gray' },
];

export const colorName = (hex: string) => HIGHLIGHT_COLORS.find((c) => c.value === hex.toLowerCase())?.label ?? hex;

/** Which category uses each color (Gray can be shared, so it's never taken). */
export function colorsTaken(categories: { id: string; name: string; color: string }[], except: string | null) {
  const out = new Map<string, string>();
  for (const c of categories) if (c.id !== except && c.color !== PLAIN_COLOR) out.set(c.color, c.name);
  return out;
}
