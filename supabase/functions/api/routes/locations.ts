import { createRoute, z } from '@hono/zod-openapi';
import { authed, found, must } from '../context.ts';
import { IdParam, Location, LocationInput, LocationUpdate } from '../schemas.ts';
import { body, errors, ok, router, secured, send } from './common.ts';

// A project's locations. Everyone on the project can add and edit them; the person
// who added one or a company admin can delete it.
export const locations = router();
const tags = ['Locations'];

// deno-lint-ignore no-explicit-any
type Row = any;

/** How many tasks are at each location of a project. */
// deno-lint-ignore no-explicit-any
async function usage(db: any, projectId: string) {
  const rows = must<{ location_id: string | null }[]>(
    await db.from('tasks').select('location_id').eq('project_id', projectId).not('location_id', 'is', null));
  const n = new Map<string, number>();
  for (const r of rows) if (r.location_id) n.set(r.location_id, (n.get(r.location_id) ?? 0) + 1);
  return n;
}

/** Blank strings are stored as null. */
const clean = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === '' ? null : v]));

locations.openapi(createRoute({
  method: 'get', path: '/projects/{id}/locations', tags, security: secured,
  summary: 'The project\'s locations, A to Z',
  request: { params: IdParam },
  responses: { 200: ok(z.array(Location)), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  const { id } = c.req.valid('param');
  const [rows, used] = await Promise.all([
    db.from('project_locations').select('*').eq('project_id', id).order('name'),
    usage(db, id),
  ]);
  return send(c, must<Row[]>(rows).map((r) => ({ ...r, tasks: used.get(r.id) ?? 0 })), 200);
});

locations.openapi(createRoute({
  method: 'post', path: '/projects/{id}/locations', tags, security: secured,
  summary: 'Add a location (anyone on the project)',
  request: { params: IdParam, ...body(LocationInput) },
  responses: { 201: ok(Location, 'Created'), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const { id } = c.req.valid('param');
  const row = must<Row>(await db.from('project_locations').insert({ ...clean(c.req.valid('json')), project_id: id }).select('*').single());
  return send(c, { ...row, tasks: 0 }, 201);
});

locations.openapi(createRoute({
  method: 'patch', path: '/locations/{id}', tags, security: secured,
  summary: 'Change a location (anyone on the project)',
  request: { params: IdParam, ...body(LocationUpdate) },
  responses: { 200: ok(Location), 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const { id } = c.req.valid('param');
  const row = found(must<Row[]>(await db.from('project_locations').update(clean(c.req.valid('json'))).eq('id', id).select('*')));
  return send(c, { ...row, tasks: (await usage(db, row.project_id)).get(row.id) ?? 0 }, 200);
});

locations.openapi(createRoute({
  method: 'delete', path: '/locations/{id}', tags, security: secured,
  summary: 'Delete a location (whoever added it, or a company admin)',
  description: 'Tasks at this location are left without one.',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' }, 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const { id } = c.req.valid('param');
  found(must(await db.from('project_locations').delete().eq('id', id).select('id')));
  return c.body(null, 204);
});

// ---- Where locations are on the map (the Locations page's map) ---------------------------------
const LocationPlace = z.object({
  location_id: z.string().uuid(),
  latitude: z.number().nullable(), longitude: z.number().nullable(),
}).openapi('LocationPlace');

const UA = { 'User-Agent': 'MovieProductionManagement/1.0 (+https://movie-prod.netlify.app)', 'Accept-Language': 'en' };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Where an address is: OpenStreetMap's Nominatim for the full address, else the town through Open-Meteo. */
async function geocode(address: string): Promise<{ lat: number; lng: number } | null> {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(address)}`, { headers: UA });
    if (r.ok) {
      const j = await r.json() as { lat: string; lon: string }[];
      if (j[0]) return { lat: Number(j[0].lat), lng: Number(j[0].lon) };
    }
  } catch { /* try the town */ }
  const parts = address.split(/[,\n]/).map((p) => p.replace(/\b\d{5}(-\d{4})?\b/g, '').replace(/\b[A-Z]{2}\b/g, '').trim()).filter((p) => p && !/^\d/.test(p));
  for (const name of parts.length > 1 ? parts.slice(1) : parts) {
    try {
      const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(name)}`);
      const j = r.ok ? await r.json() as { results?: { latitude: number; longitude: number }[] } : null;
      if (j?.results?.[0]) return { lat: j.results[0].latitude, lng: j.results[0].longitude };
    } catch { /* next */ }
  }
  return null;
}

locations.openapi(createRoute({
  method: 'get', path: '/projects/{id}/location-places', tags, security: secured,
  summary: 'Where each of the project\'s locations is on a map',
  description: 'Worked out from each location\'s address (OpenStreetMap Nominatim, else the town through Open-Meteo) '
    + 'and kept until the address changes. A few new addresses are looked up per call; call again for the rest. '
    + 'A location with no address, or one that couldn\'t be found, has no latitude or longitude.',
  request: { params: IdParam },
  responses: { 200: ok(z.array(LocationPlace)), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  const { id } = c.req.valid('param');
  const locs = must<Row[]>(await db.from('project_locations').select('id, address').eq('project_id', id));
  const cached = new Map(must<Row[]>(await db.from('location_places').select('*').eq('project_id', id)).map((p: Row) => [p.location_id, p]));
  const out: { location_id: string; latitude: number | null; longitude: number | null }[] = [];
  let looked = 0;
  for (const l of locs) {
    const address = (l.address ?? '').trim();
    const have = cached.get(l.id);
    if (!address) { out.push({ location_id: l.id, latitude: null, longitude: null }); continue; }
    if (have && have.address === address) { out.push({ location_id: l.id, latitude: have.latitude, longitude: have.longitude }); continue; }
    if (looked >= 4) { out.push({ location_id: l.id, latitude: have?.latitude ?? null, longitude: have?.longitude ?? null }); continue; }
    if (looked) await pause(1100); // Nominatim asks for at most one request a second
    looked++;
    const at = await geocode(address);
    must(await db.from('location_places').upsert({ location_id: l.id, project_id: id, address, latitude: at?.lat ?? null, longitude: at?.lng ?? null, found_at: new Date().toISOString() }));
    out.push({ location_id: l.id, latitude: at?.lat ?? null, longitude: at?.lng ?? null });
  }
  return send(c, out, 200);
});
