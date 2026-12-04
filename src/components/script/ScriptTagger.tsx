import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { NoteBox } from '../NoteBox';
import { FloatingWindow, forgetPlace } from './FloatingNotes';
import { NoteText } from '../NoteText';
import { useUnsaved } from '../../lib/unsaved';
import { Link } from 'react-router-dom';
import type { Character, Element, ElementCategory, Location, ScriptTag, ScriptTagKind } from '../../lib/api';
import { itemPath } from '../../lib/links';
import { titleCase } from '../../lib/script';
import { CHARACTER_COLOR, LOCATION_COLOR, PLAIN_COLOR } from '../../lib/script/colors';

/** Where a popover sits, in pixels from the top left of the script. */
/** Where a card opens: in the script (top, left), and on screen (x, y) for the floating card. */
export interface PopoverAt { top: number; left: number; x?: number; y?: number }

export const KIND_NAMES: Record<ScriptTagKind, string> = { character: 'Character', location: 'Location', element: 'Element' };

/** The things a highlight can mark, by kind, for pick lists and labels. */
export interface TagItems {
  characters: Character[];
  locations: Location[];
  elements: Element[];
  categories: ElementCategory[];
}

export function itemOf(items: TagItems, t: Pick<ScriptTag, 'kind' | 'character_id' | 'location_id' | 'element_id'>) {
  if (t.kind === 'character') {
    const c = items.characters.find((x) => x.id === t.character_id);
    return c ? { id: c.id, name: c.name, to: itemPath.character(c.project_id, c.id), page: 'Characters' } : null;
  }
  if (t.kind === 'location') {
    const l = items.locations.find((x) => x.id === t.location_id);
    return l ? { id: l.id, name: l.name, to: itemPath.location(l.project_id, l.id), page: 'Locations' } : null;
  }
  const e = items.elements.find((x) => x.id === t.element_id);
  return e ? { id: e.id, name: e.name, to: itemPath.element(e.project_id, e.id), page: 'Elements' } : null;
}

/** A highlight's color: red for characters, teal for locations, the element's category color. */
export function colorFor(items: TagItems, t: Pick<ScriptTag, 'kind' | 'element_id'>) {
  if (t.kind === 'character') return CHARACTER_COLOR;
  if (t.kind === 'location') return LOCATION_COLOR;
  const e = items.elements.find((x) => x.id === t.element_id);
  return items.categories.find((c) => c.id === e?.category_id)?.color ?? PLAIN_COLOR;
}

/** "Prop: Hero drone" for a highlight's tooltip and its card. */
export function tagLabel(items: TagItems, t: ScriptTag) {
  const name = itemOf(items, t)?.name ?? '(deleted)';
  if (t.kind !== 'element') return `${KIND_NAMES[t.kind]}: ${name}`;
  const e = items.elements.find((x) => x.id === t.element_id);
  const cat = items.categories.find((c) => c.id === e?.category_id)?.name ?? 'Element';
  return `${cat}: ${name}`;
}

const PINNED_KEY = 'mp-script-card-pinned';
function readPinned() { try { return localStorage.getItem(PINNED_KEY) === '1'; } catch { return false; } }
function writePinned(on: boolean) { try { if (on) localStorage.setItem(PINNED_KEY, '1'); else localStorage.removeItem(PINNED_KEY); } catch { /* private mode */ } }

/**
 * The small card beside the script: placed under the words it's about, kept on screen.
 * On iPads and computers (`floating`) it's a window that can be moved and resized, until
 * it's pinned: then it goes back to its first size and sits under the words again, scrolling
 * with the script. Pinned or floating is kept on this device.
 */
export function Popover({ at, onClose, label, children, floating = false }: {
  at: PopoverAt; onClose: () => void; label: string; children: ReactNode;
  /** iPads and computers: a window that can be moved and resized (like the notes window). */
  floating?: boolean;
}) {
  const [pinned, setPinned] = useState(readPinned);
  const pinnedRef = useRef<HTMLDivElement>(null);
  const justPinned = useRef(false);
  // After Pin, scroll the page to where the card now sits, under the words it's about.
  useEffect(() => {
    if (!pinned || !justPinned.current) return;
    justPinned.current = false;
    pinnedRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [pinned]);
  const pin = (on: boolean) => {
    justPinned.current = on;
    // Pinning (and floating again) starts from where the card first opens, at its first size.
    forgetPlace('card');
    writePinned(on);
    setPinned(on);
  };
  // Keep the selection on a laptop while a button is pressed.
  const keepSelection = (e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest('input, select, textarea, [contenteditable="true"], .floating-window-bar, .floating-window-grow')) e.preventDefault(); };
  if (floating && !pinned) {
    return (
      <FloatingWindow store="card" title={label} onClose={onClose} closeLabel="Close" onMouseDown={keepSelection}
        start={at.x != null && at.y != null ? { x: at.x, y: at.y } : undefined}
        barActions={<button type="button" className="btn-link min-h-11 px-2 text-sm" onClick={() => pin(true)}
          title="Put the card back at its first size, under the words it's about">📌 Pin</button>}>
        {children}
      </FloatingWindow>
    );
  }
  return (
    <div ref={pinnedRef} className="script-popover" role="dialog" aria-label={label} style={{ top: at.top, left: at.left }}
      // Keep the selection on a laptop while a button is pressed.
      onMouseDown={(e) => { if (!(e.target as HTMLElement).closest('input, select, textarea, [contenteditable="true"]')) e.preventDefault(); }}>
      {floating && (
        <div className="-mt-2 mb-1 flex justify-end">
          <button type="button" className="btn-link min-h-11 px-2 text-sm" onClick={() => pin(false)}
            title="Unpin the card so you can move and resize it">Unpin ↗</button>
        </div>
      )}
      <button type="button" className="script-popover-close" aria-label="Close" onClick={onClose}>×</button>
      {children}
    </div>
  );
}

/**
 * Highlighting chosen words: pick what they are (character, location or element), then
 * pick it from the project's list or add it.
 */
export function TagPicker({ quote, items, busy, onPick }: {
  quote: string; items: TagItems; busy: boolean;
  onPick: (kind: ScriptTagKind, choice: { item_id: string } | { new_name: string; category_id: string | null }) => void;
}) {
  const [kind, setKind] = useState<ScriptTagKind | null>(null);
  const [query, setQuery] = useState(() => titleCase(quote));
  const [categoryId, setCategoryId] = useState<string>(() => items.categories[0]?.id ?? '');
  // On a computer: C, L or E picks the kind, and the search box takes the typing.
  const keys = useKeyboard();
  useEffect(() => {
    if (kind || !keys) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      const k = e.key.toLowerCase();
      const next = k === 'c' ? 'character' : k === 'l' ? 'location' : k === 'e' ? 'element' : null;
      if (next) { e.preventDefault(); setKind(next); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [kind, keys]);

  const list = useMemo(() => {
    if (!kind) return [];
    const all = kind === 'character'
      ? items.characters.map((c) => ({ id: c.id, name: c.name, hint: c.cast_number ? `#${c.cast_number}` : '', color: CHARACTER_COLOR }))
      : kind === 'location'
        ? items.locations.filter((l) => l.status !== 'not_using').map((l) => ({ id: l.id, name: l.name, hint: '', color: LOCATION_COLOR }))
        : items.elements.map((e) => {
          const cat = items.categories.find((c) => c.id === e.category_id);
          return { id: e.id, name: e.name, hint: cat?.name ?? '', color: cat?.color ?? PLAIN_COLOR };
        });
    const q = query.trim().toLowerCase();
    const words = q.split(/\s+/).filter(Boolean);
    const score = (n: string) => { const x = n.toLowerCase(); return x === q ? 3 : x.startsWith(q) ? 2 : words.some((w) => x.includes(w)) ? 1 : 0; };
    return all.map((i) => ({ ...i, score: q ? score(i.name) : 1 })).filter((i) => i.score > 0)
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 8);
  }, [kind, items, query]);

  const exact = list.some((i) => i.name.toLowerCase() === query.trim().toLowerCase());

  // Enter picks the item with exactly that name, or else adds it as a new one.
  function addNew(e: FormEvent) {
    e.preventDefault();
    const name = query.trim();
    if (!kind || !name || busy) return;
    const same = list.find((i) => i.name.toLowerCase() === name.toLowerCase());
    if (same) { onPick(kind, { item_id: same.id }); return; }
    onPick(kind, { new_name: name, category_id: kind === 'element' ? categoryId || null : null });
  }

  if (!kind) {
    return (
      <div className="flex flex-col gap-2">
        <p className="m-0 text-sm"><span className="text-muted">Highlight </span><q className="font-semibold">{quote}</q><span className="text-muted"> as</span></p>
        <div className="flex flex-wrap gap-1">
          <KindButton color={CHARACTER_COLOR} onClick={() => setKind('character')} keyName={keys ? 'C' : undefined}>Character</KindButton>
          <KindButton color={LOCATION_COLOR} onClick={() => setKind('location')} keyName={keys ? 'L' : undefined}>Location</KindButton>
          <KindButton color={items.categories[0]?.color ?? PLAIN_COLOR} onClick={() => setKind('element')} keyName={keys ? 'E' : undefined}>Element</KindButton>
        </div>
      </div>
    );
  }
  return (
    <form className="flex flex-col gap-2" onSubmit={addNew}>
      <div className="flex items-center gap-2">
        <button type="button" className="btn-link text-sm" onClick={() => setKind(null)}>‹ {KIND_NAMES[kind]}</button>
        <span className="min-w-0 flex-1 truncate text-sm text-muted">for <q>{quote}</q></span>
      </div>
      <label className="label">Find or name it
        <input className="field" value={query} maxLength={200} autoFocus={keys} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape' && keys) { e.preventDefault(); e.stopPropagation(); setKind(null); } }} />
      </label>
      {keys && <p className="hint m-0 text-xs">Enter picks {exact ? 'the match' : `or adds “${query.trim()}”`}; Esc goes back.</p>}
      {list.length > 0 && (
        <ul className="m-0 flex max-h-56 list-none flex-col overflow-y-auto p-0" aria-label={`Matching ${KIND_NAMES[kind].toLowerCase()}s`}>
          {list.map((i) => (
            <li key={i.id}>
              <button type="button" disabled={busy} onClick={() => onPick(kind, { item_id: i.id })}
                className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left hover:bg-bg disabled:opacity-60">
                <span className="color-chip" style={{ background: i.color }} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{i.name}</span>
                {i.hint && <span className="shrink-0 text-xs text-muted">{i.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {!exact && query.trim() && (
        <div className="flex flex-col gap-2 border-t border-line pt-2">
          {kind === 'element' && (
            <label className="label">Category of the new element
              <select className="field" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                {items.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                <option value="">No category</option>
              </select>
            </label>
          )}
          <button type="submit" className="btn" disabled={busy}>Add “{query.trim()}” as a new {kind}</button>
        </div>
      )}
    </form>
  );
}

function KindButton({ color, onClick, children, keyName }: { color: string; onClick: () => void; children: ReactNode; keyName?: string }) {
  return (
    <button type="button" className="btn btn-secondary flex flex-auto items-center justify-center gap-1 px-3" onClick={onClick}
      aria-keyshortcuts={keyName} title={keyName ? `Shortcut: ${keyName}` : undefined}>
      <span className="color-chip m-0" style={{ background: color }} aria-hidden="true" />{children}
      {keyName && <kbd className="kbd ml-1">{keyName}</kbd>}
    </button>
  );
}

/** A computer with a mouse or trackpad (so a keyboard is likely): shortcuts show there, not on an iPad or phone. */
export function useKeyboard() {
  const [on, setOn] = useState(() => window.matchMedia('(pointer: fine)').matches);
  useEffect(() => {
    const m = window.matchMedia('(pointer: fine)');
    const f = () => setOn(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return on;
}

/** Whether a key press is someone typing in a box (shortcuts leave those alone). */
export const typing = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest('input, textarea, select, [contenteditable="true"]');

/** What a highlight marks, with a link to it and (where allowed) Remove. */
export function TagInfo({ tags, items, canEdit, busy, onRemove, onLook, sceneName }: {
  tags: ScriptTag[]; items: TagItems; canEdit: boolean; busy: boolean; onRemove: (t: ScriptTag) => void;
  /** Saves how a character looks in a scene (the same look note as on the Characters page). */
  onLook?: (sceneId: string, characterId: string, note: string | null) => Promise<void>;
  /** "scene 3", for the look note's label. */
  sceneName?: (sceneId: string) => string;
}) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {tags.map((t) => {
        const item = itemOf(items, t);
        return (
          <li key={t.id} className="flex flex-col gap-1">
            <span className="flex items-center text-sm">
              <span className="color-chip" style={{ background: colorFor(items, t) }} aria-hidden="true" />
              {tagLabel(items, t)}
            </span>
            {t.kind === 'character' && t.scene_id && t.character_id && (
              <LookNote key={`${t.scene_id}:${t.character_id}`} items={items} sceneId={t.scene_id} characterId={t.character_id}
                sceneName={sceneName?.(t.scene_id) ?? 'this scene'} canEdit={canEdit && !!onLook} onSave={onLook} />
            )}
            <span className="flex flex-wrap items-center gap-2">
              {item && <Link to={item.to} className="inline-flex min-h-11 items-center text-sm">Open {item.name}</Link>}
              {canEdit && <button type="button" className="btn btn-secondary ml-auto text-sm" disabled={busy} onClick={() => onRemove(t)}>Remove highlight</button>}
            </span>
          </li>
        );
      })}
      {canEdit && <li className="hint">Removing a highlight also takes the item off the scene, unless it was already there or is highlighted again in it.</li>}
    </ul>
  );
}

/**
 * How a character looks in a scene (costume, hair, makeup), from a tapped highlight: the
 * same look note as on the Characters page. Held until Save, like any form.
 */
export function LookNote({ items, sceneId, characterId, sceneName, canEdit, onSave }: {
  items: TagItems; sceneId: string; characterId: string; sceneName: string; canEdit: boolean;
  onSave?: (sceneId: string, characterId: string, note: string | null) => Promise<void>;
}) {
  const character = items.characters.find((c) => c.id === characterId);
  const link = character?.scenes.find((s) => s.scene_id === sceneId);
  const saved = link?.look_note ?? '';
  const [note, setNote] = useState(saved);
  const [busy, setBusy] = useState(false);
  const changed = note.trim() !== saved.trim();
  useUnsaved(changed);
  if (!character || !link) return null;
  if (!canEdit) {
    return saved ? <p className="m-0 text-sm"><span className="text-muted">Look in {sceneName}: </span><NoteText text={saved} /></p> : null;
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!onSave || !changed) return;
    setBusy(true);
    try { await onSave(sceneId, characterId, note.trim() || null); } catch { /* the page shows the error */ } finally { setBusy(false); }
  }
  return (
    <form className="flex flex-col gap-1" onSubmit={save}>
      <span className="label m-0">How {character.name} looks in {sceneName}</span>
      <NoteBox singleLine label={`How ${character.name} looks in ${sceneName}`} value={note} maxLength={1000}
        placeholder="e.g. Jacket torn, mud on face" onChange={setNote} />
      <span className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn text-sm" disabled={!changed || busy}>{busy ? 'Saving…' : 'Save look'}</button>
        {changed && <button type="button" className="btn-link min-h-11 text-sm" onClick={() => setNote(saved)}>Undo changes</button>}
        {changed && <span className="hint">Unsaved changes</span>}
      </span>
    </form>
  );
}

/** The card for a character's name above their lines: like a character highlight, without Remove. */
export function CueInfo({ items, characterId, sceneId, sceneName, canEdit, onLook }: {
  items: TagItems; characterId: string; sceneId: string | null; sceneName: string; canEdit: boolean;
  onLook: (sceneId: string, characterId: string, note: string | null) => Promise<void>;
}) {
  const t = { kind: 'character' as const, character_id: characterId, location_id: null, element_id: null };
  const item = itemOf(items, t);
  const character = items.characters.find((c) => c.id === characterId);
  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-center text-sm">
        <span className="color-chip" style={{ background: CHARACTER_COLOR }} aria-hidden="true" />
        Character: {character?.name ?? 'Unknown'}
      </span>
      {sceneId && <LookNote key={`${sceneId}:${characterId}`} items={items} sceneId={sceneId} characterId={characterId} sceneName={sceneName} canEdit={canEdit} onSave={onLook} />}
      {sceneId && character && !character.scenes.some((s) => s.scene_id === sceneId) && <p className="hint m-0">Not linked to this scene, so it has no look here.</p>}
      {item && <Link to={item.to} className="inline-flex min-h-11 items-center text-sm">Open {item.name}</Link>}
    </div>
  );
}
