import { useMemo, useState } from 'react';
import { FullScreenTable, useTableFullScreen } from '../FullScreenTable';
import { LatticeGrid, gridDropdown, gridEsc, gridHeight, gridLinkList, type PickMany } from '../LatticeGrid';
import { Section } from '../Section';
import { TableHint } from '../TableHint';
import { api, refreshing, type Location, type Scene } from '../../lib/api';
import { NONE, errorText } from '../../lib/format';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
import { itemPath } from '../../lib/links';
import { titleCase } from '../../lib/script';

const NEW = 'new';

/** "CABIN - KITCHEN" → "Cabin": the place a set is in, for a new location's name. */
export const placeOf = (set: string) => titleCase(set.replace(/^(INT|EXT|I\/E|INT\.?\/EXT)\.?\s+/i, '').split(/\s+[-–—]\s+/)[0].trim());

/** The longer words of a name, to suggest locations that share one with a set ("Umstead Trails" and "Umstead State Park trails"). */
const wordsOf = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9']+/).filter((w) => w.length >= 4));

interface SetRow {
  key: string; set: string; scenes: Scene[]; sceneNumbers: string;
  location: string; locationId: string | null; mixed: boolean;
}

/** Groups scenes by their set (the place in the heading), with the location they share, if any. */
export function setsOf(scenes: Scene[], locations: Location[]): SetRow[] {
  const groups = new Map<string, Scene[]>();
  for (const s of scenes) {
    const set = s.set_name?.trim();
    if (!set) continue;
    const key = set.toUpperCase();
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups.entries()].map(([key, list]) => {
    const ids = [...new Set(list.map((s) => s.location_id))];
    const mixed = ids.length > 1;
    const locationId = mixed ? null : ids[0] ?? null;
    return {
      key, set: list[0].set_name!.trim(), scenes: list, sceneNumbers: list.map((s) => s.number).join(', '),
      location: mixed ? 'Mixed' : locations.find((l) => l.id === locationId)?.name ?? '', locationId, mixed,
    };
  }).sort((a, b) => (a.scenes[0].sort_order - b.scenes[0].sort_order));
}

/**
 * Sets and locations: every set named in the scene headings, and the location where it's
 * shot. Picking a location for a set gives it to all the set's scenes (the scene's own
 * location, as on the Scenes page); "Add … as a new location" adds one first.
 */
export function ScriptSets({ projectId, scenes, locations, onChanged }: {
  projectId: string; scenes: Scene[]; locations: Location[]; onChanged: () => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const rows = useMemo(() => setsOf(scenes, locations), [scenes, locations]);
  const unmatched = rows.filter((r) => !r.locationId && !r.mixed).length;
  const fs = useTableFullScreen('mp-script-sets-full', { what: 'sets', section: 'project.script.sets', refresh: () => refreshing(onChanged) });

  const options = useMemo(() => {
    const usable = locations.filter((l) => l.status !== 'not_using');
    return {
      rowId: (r: SetRow) => r.key,
      toolbar: {}, toolbarButtons: fs.toolbarButtons, groupPanel: false, statusBar: false,
      emptyMessage: 'No sets yet: they come from the scene headings',
      columns: [
        { field: 'set', header: 'Set (from the script)', width: 280, render: ({ value }: { value: string }) => value ? `<span class="grid-mono">${gridEsc(value)}</span>` : '' },
        {
          field: 'sceneNumbers', header: 'Scenes', width: 100,
          render: ({ data: r }: { data: SetRow }) => gridLinkList(r.scenes.map((s) => ({ text: s.number, to: itemPath.scene(projectId, s.id), title: `Open scene ${s.number} on the Scenes page` }))),
        },
        {
          field: 'location', header: 'Location', flex: 1, minWidth: 220,
          pickMany: {
            single: true,
            choices: (r: SetRow) => {
              const words = wordsOf(placeOf(r.set));
              const matches = (l: Location) => [...wordsOf(l.name)].some((w) => words.has(w));
              return [
                { id: NEW, name: `+ Add “${placeOf(r.set)}” as a new location` },
                { id: '', name: NONE },
                ...[...usable].sort((a, b) => Number(matches(b)) - Number(matches(a)) || a.name.localeCompare(b.name))
                  .map((l) => ({ id: l.id, name: l.name, note: matches(l) ? 'Matches' : undefined })),
              ];
            },
            selected: (r: SetRow) => [r.locationId ?? ''],
          } satisfies PickMany<SetRow>,
          tooltip: () => 'Where the set is shot. Picking one gives it to every scene on the set.',
          render: ({ value, data: r }: { value: string; data: SetRow }) => gridDropdown(value ? gridEsc(value) : r?.mixed ? NONE : '<span class="text-bad">Pick a location</span>',
            r?.locationId ? { to: itemPath.location(projectId, r.locationId), title: `Open ${value} on the Locations page` } : null),
        },
      ],
    };
  }, [locations, projectId, fs.toolbarButtons]);

  async function pick(r: SetRow, id: string) {
    setError(null); setNotice(null);
    try {
      let locationId: string | null = id || null;
      if (id === NEW) {
        const name = placeOf(r.set);
        locationId = locations.find((l) => l.name.toLowerCase() === name.toLowerCase())?.id
          ?? (await api.createLocation(projectId, { name })).id;
      }
      const change = r.scenes.filter((s) => s.location_id !== locationId);
      for (const s of change) await api.updateScene(s.id, { location_id: locationId });
      await onChanged();
      if (id === NEW) setNotice(`Added ${placeOf(r.set)} to Locations. Fill in its address and contact there.`);
    } catch (e) { setError(errorText(e)); await onChanged(); }
  }

  const summary = rows.length ? `${plural(rows.length, 'set')} · ${unmatched ? `${unmatched} not linked to a location` : 'all linked to a location'}` : undefined;
  return (
    <Section id="project.script.sets" className="sec-card" title="Sets and locations" summary={summary} bodyClassName="flex flex-col gap-2">
      <TableHint more="A set is the place named in a scene heading, like CABIN - KITCHEN. Every scene on the set gets the location you pick, just as if you'd picked it on the Scenes page; a scene can still be changed on its own there. Mixed means the set's scenes are at different locations.">
        Tap a set's location to pick where it's shot, or add it as a new location.
      </TableHint>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
      <FullScreenTable fs={fs} title="Sets and locations" summary={summary} messages={<>{error && <p className="error">{error}</p>}{notice && <p className="notice">{notice}</p>}</>}>
        {(t) => (
          <LatticeGrid stateId="project.script.sets" options={options} rows={rows} columnsTarget={t.columnsTarget}
            height={t.height ?? gridHeight(136, rows.length, 420)}
            on={{
              cellValueChanged: (e: { data: SetRow; column: string; newValue: unknown }) => {
                if (e.column !== 'location') return;
                const id = Array.isArray(e.newValue) ? String(e.newValue[0] ?? '') : '';
                void pick(e.data, id);
              },
            }} />
        )}
      </FullScreenTable>
    </Section>
  );
}
