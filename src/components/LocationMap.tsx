import { useEffect, useMemo, useState } from 'react';
import { api, type Location as ProjectLocation } from '../lib/api';
import { Icon } from './Icon';

type Place = { location_id: string; latitude: number | null; longitude: number | null };

/**
 * The Locations page's map: a pin for each location in use, placed by its address (the API
 * works out where each address is and keeps it). A drawn map, not map tiles, so nothing loads
 * from an outside map service; the pins keep their real places relative to each other.
 * Tap a pin to open the location's form.
 */
export function LocationMap({ projectId, locations, selectedId, onOpen }: {
  projectId: string; locations: ProjectLocation[]; selectedId: string | null; onOpen: (id: string) => void;
}) {
  const [places, setPlaces] = useState<Place[]>([]);
  // Look again whenever an address changes (the API looks up a few new ones per call).
  const key = locations.map((l) => `${l.id}:${l.address ?? ''}`).join('|');
  useEffect(() => {
    let live = true;
    api.locationPlaces(projectId).then((p) => { if (live) setPlaces(p); }).catch(() => { /* no map then */ });
    return () => { live = false; };
  }, [projectId, key]);

  const pins = useMemo(() => {
    const at = new Map(places.map((p) => [p.location_id, p]));
    const list = locations.filter((l) => l.status !== 'not_using').map((l) => ({ l, p: at.get(l.id) }))
      .filter((x): x is { l: ProjectLocation; p: Place & { latitude: number; longitude: number } } => x.p?.latitude != null && x.p.longitude != null);
    if (!list.length) return [];
    const lats = list.map((x) => x.p.latitude), lngs = list.map((x) => x.p.longitude);
    const [s, n, w, e] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
    const dy = Math.max(n - s, 0.01), dx = Math.max(e - w, 0.01);
    return list.map(({ l, p }) => ({
      l,
      x: list.length === 1 ? 50 : 16 + ((p.longitude - w) / dx) * 68,
      y: list.length === 1 ? 50 : 24 + ((n - p.latitude) / dy) * 60,
    }));
  }, [places, locations]);

  if (!pins.length) return null;
  const missing = locations.filter((l) => l.status !== 'not_using').length - pins.length;
  return (
    <figure className="loc-map card" aria-label="Map of the locations">
      <svg viewBox="0 0 1000 260" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 210 C180 160 260 240 420 190 S700 120 1000 150 L1000 260 L0 260Z" className="water" />
        <path d="M-10 120 C150 90 260 170 360 140 S560 40 700 90 S900 170 1010 120" className="river" />
        <ellipse cx="330" cy="90" rx="190" ry="70" className="park" /><ellipse cx="610" cy="60" rx="130" ry="50" className="park" />
        <g className="road"><path d="M0 40 L1000 70" /><path d="M200 0 L260 260" /><path d="M700 0 C680 120 760 180 740 260" /><path d="M0 170 L460 240" /><path d="M820 40 L1000 230" /></g>
        <g className="street"><path d="M0 100 L1000 110" /><path d="M430 0 L450 260" /><path d="M560 0 L520 260" /><path d="M0 230 L1000 200" /></g>
      </svg>
      {pins.map(({ l, x, y }) => (
        <button key={l.id} type="button" className={`pin ${l.status} ${selectedId === l.id ? 'on' : ''}`} style={{ left: `${x}%`, top: `${y}%` }}
          onClick={() => onOpen(l.id)} title={`${l.name}${l.address ? `, ${l.address}` : ''}`}>
          <Icon name="location_on" fill size={30} /><span>{l.name}</span>
        </button>
      ))}
      {missing > 0 && <figcaption>{missing} {missing === 1 ? 'location has' : 'locations have'} no address we could find on the map.</figcaption>}
    </figure>
  );
}
