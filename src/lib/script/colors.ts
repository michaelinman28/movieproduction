// Highlight colors on the Script page. Characters and locations have one color each;
// every element category has its own (the usual breakdown sheet colors to start with,
// which company admins can change to another from HIGHLIGHT_COLORS).

export const CHARACTER_COLOR = '#dc2626';
export const LOCATION_COLOR = '#0d9488';
/** A category with no color, or an element with no category. */
export const PLAIN_COLOR = '#64748b';

/** The colors an admin can give an element category (red and teal are characters' and locations'). */
export const HIGHLIGHT_COLORS: { value: string; label: string }[] = [
  { value: '#ea580c', label: 'Orange' },
  { value: '#d97706', label: 'Amber' },
  { value: '#ca8a04', label: 'Yellow' },
  { value: '#a16207', label: 'Mustard' },
  { value: '#92400e', label: 'Brown' },
  { value: '#65a30d', label: 'Lime' },
  { value: '#16a34a', label: 'Green' },
  { value: '#0891b2', label: 'Cyan' },
  { value: '#2563eb', label: 'Blue' },
  { value: '#4f46e5', label: 'Indigo' },
  { value: '#8b5cf6', label: 'Violet' },
  { value: '#9333ea', label: 'Purple' },
  { value: '#f472b6', label: 'Pink' },
  { value: '#db2777', label: 'Rose' },
  { value: '#475569', label: 'Slate' },
  { value: '#64748b', label: 'Gray' },
];

export const colorName = (hex: string) => HIGHLIGHT_COLORS.find((c) => c.value === hex.toLowerCase())?.label ?? hex;
