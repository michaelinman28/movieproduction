// The projects this person opened most recently on this device, newest first, so Home can
// put the one they're working on at the top. Kept in localStorage; losing it only changes the order.
const KEY = 'mp-recent-projects';
const MAX = 10;

export function recentProjects(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch { return []; }
}

export function rememberProject(id: string) {
  try { localStorage.setItem(KEY, JSON.stringify([id, ...recentProjects().filter((x) => x !== id)].slice(0, MAX))); }
  catch { /* private mode */ }
}
