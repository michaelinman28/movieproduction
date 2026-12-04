import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigationType, useSearchParams } from 'react-router-dom';
import { ScriptText } from './ScriptText';
import { BreakdownPrintButton, PrintIcon } from '../BreakdownSheets';
import { SceneNotes } from '../Notes';
import { Section } from '../Section';
import { FloatingWindow } from './FloatingNotes';
import { useProject } from '../../pages/project/ProjectLayout';
import { colorFor, CueInfo, itemOf, KIND_NAMES, Popover, TagInfo, tagLabel, TagPicker, typing, useKeyboard, type PopoverAt, type TagItems } from './ScriptTagger';
import { api, type Scene, type ScriptLine, type ScriptPass, type ScriptTag, type ScriptTagKind, type ScriptTagSpan, type SceneBreakdown } from '../../lib/api';
import { errorText, labelOf, SCENE_BREAKDOWNS, SCENE_INT_EXT, SCENE_TIMES } from '../../lib/format';
import { itemPath } from '../../lib/links';
import { eighthsText, readHeading } from '../../lib/script';
import { CHARACTER_COLOR, LOCATION_COLOR, PLAIN_COLOR } from '../../lib/script/colors';
import { departments, passProgress } from '../../lib/script/passes';
import { lineSegments, otherMentions, sceneAt, snapSpan, taggable } from '../../lib/script/tags';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const lab = <T extends string>(list: { value: T; label: string }[], v: T | null) => (v ? labelOf(list, v) : '');
const HIDDEN_KEY = 'mp-script-hidden';
const PASS_KEY = 'mp-script-pass';
const DETAILS_KEY = 'mp-collapsed:project.script.scene-details';
const NOTES_OUT_KEY = 'mp-script-notes-out';
/** Sent by the Script heading's Add a note link: open the notes window, ready to type. */
export const ADD_SCENE_NOTE = 'mp:script-add-note';

/** Which group of the key a highlight belongs to: characters, locations, or an element category. */
const groupOf = (items: TagItems, t: ScriptTag) =>
  t.kind !== 'element' ? t.kind : `cat:${items.elements.find((e) => e.id === t.element_id)?.category_id ?? 'none'}`;

type Pop =
  | { mode: 'pick'; at: PopoverAt; span: ScriptTagSpan }
  | { mode: 'info'; at: PopoverAt; ids: string[] }
  | { mode: 'cue'; at: PopoverAt; characterId: string; sceneId: string | null }
  | { mode: 'more'; at: PopoverAt; kind: ScriptTagKind; itemId: string; name: string; quote: string; spans: ScriptTagSpan[] };

/**
 * Reading the script: the scene list (to jump to a scene), the script with its
 * highlights, and the breakdown of the scene you're reading. On an iPad or a computer
 * admins and crew highlight words to mark a character, location or element; on a phone
 * the script and its highlights are for reading.
 */
/** Something done here that Undo takes back: highlights added (by id), or one removed (made again). */
type Undo = { what: 'added'; ids: string[]; text: string; isNew: string | null } | { what: 'removed'; tag: ScriptTag; text: string };
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export function ScriptReader({ lines, versionId, projectId, scenes, items, tags, passes, canTag, onChanged }: {
  lines: ScriptLine[]; versionId: string; projectId: string; scenes: Scene[]; items: TagItems; tags: ScriptTag[];
  /** The scenes each department has checked. */
  passes: ScriptPass[];
  /** Whether this person may highlight (admins and crew). Phones read only either way. */
  canTag: boolean;
  /** Reload the script's highlights, scenes and items after a change. */
  onChanged: () => Promise<void>;
}) {
  const { project, isAdmin } = useProject();
  const heads = useMemo(() => lines.filter((l) => l.kind === 'heading'), [lines]);
  const sceneOf = useMemo(() => new Map(scenes.map((s) => [s.id, s])), [scenes]);
  const number = (l: ScriptLine) => (l.scene_id ? sceneOf.get(l.scene_id)?.number ?? l.scene_number : l.scene_number);
  // Scenes a later draft dropped: "12 OMITTED" just before the first heading whose scene comes after them.
  const omittedBefore = useMemo(() => {
    const map = new Map<string, { id: string; number: string }[]>();
    for (const o of scenes.filter((s) => s.status === 'omitted').sort((a, b) => a.sort_order - b.sort_order)) {
      const h = heads.find((x) => x.scene_id && (sceneOf.get(x.scene_id)?.sort_order ?? Infinity) > o.sort_order);
      const key = h?.id ?? '';
      map.set(key, [...(map.get(key) ?? []), { id: o.id, number: o.number }]);
    }
    return map;
  }, [scenes, heads, sceneOf]);
  // Scenes with lines new or changed in this draft (an asterisk beside them in the list).
  const revisedScenes = useMemo(() => {
    const out = new Set<string>();
    let head = '';
    for (const l of lines) { if (l.kind === 'heading') head = l.id; if (l.revised && head) out.add(head); }
    return out;
  }, [lines]);
  const omittedRow = (o: { id: string; number: string }) => (
    <li key={o.id}>
      <span className="flex min-h-11 w-full items-center gap-2 px-2 text-sm text-muted" title={`Scene ${o.number} was dropped by a later draft`}>
        <span className="w-8 shrink-0">{o.number}</span><span className="min-w-0 flex-1 truncate tracking-wide">OMITTED</span>
      </span>
    </li>
  );
  const [at, setAt] = useState<string | null>(heads[0]?.id ?? null);
  const media = (q: string) => window.matchMedia(q);
  // At 1180px and up the scene's details sit under its name in the scene list.
  const [wide, setWide] = useState(() => media('(min-width: 1180px)').matches);
  // Highlighting is for iPads and computers; phones read.
  const [big, setBig] = useState(() => media('(min-width: 640px)').matches);
  useEffect(() => {
    const w = media('(min-width: 1180px)'); const b = media('(min-width: 640px)');
    const on = () => { setWide(w.matches); setBig(b.matches); };
    w.addEventListener('change', on); b.addEventListener('change', on);
    return () => { w.removeEventListener('change', on); b.removeEventListener('change', on); };
  }, []);
  const tagging = canTag && big;
  // Wide screens: whether the scene's details are folded up into its green header, kept per device.
  const [detailsOpen, setDetailsOpen] = useState(() => { try { return localStorage.getItem(DETAILS_KEY) !== '1'; } catch { return true; } });
  const toggleDetails = () => setDetailsOpen((o) => { try { if (o) localStorage.setItem(DETAILS_KEY, '1'); else localStorage.removeItem(DETAILS_KEY); } catch { /* private mode */ } return !o; });
  // The scene's notes in a window floating over the script (iPads and computers), kept per device.
  const [notesOut, setNotesOutState] = useState(() => { try { return localStorage.getItem(NOTES_OUT_KEY) === '1'; } catch { return false; } });
  const setNotesOut = (v: boolean) => { setNotesOutState(v); try { if (v) localStorage.setItem(NOTES_OUT_KEY, '1'); else localStorage.removeItem(NOTES_OUT_KEY); } catch { /* private mode */ } };
  const floating = notesOut && big;
  useEffect(() => {
    const open = () => {
      setNotesOut(true);
      // Once the window shows, put the cursor in its note box.
      window.setTimeout(() => (document.querySelector('.floating-window textarea, .floating-window [contenteditable="true"]') as HTMLElement | null)?.focus(), 150);
    };
    window.addEventListener(ADD_SCENE_NOTE, open);
    return () => window.removeEventListener(ADD_SCENE_NOTE, open);
  }, []);

  // ---- The key: which kinds of highlight show ----
  const [hidden, setHidden] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]') as string[]); } catch { return new Set(); }
  });
  const toggle = (g: string) => setHidden((h) => {
    const n = new Set(h); if (n.has(g)) n.delete(g); else n.add(g);
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...n])); } catch { /* private window */ }
    return n;
  });
  const groups = useMemo(() => {
    const count = new Map<string, number>();
    for (const t of tags) { const g = groupOf(items, t); count.set(g, (count.get(g) ?? 0) + 1); }
    const out: { key: string; label: string; color: string; n: number }[] = [];
    out.push({ key: 'character', label: 'Characters', color: CHARACTER_COLOR, n: count.get('character') ?? 0 });
    out.push({ key: 'location', label: 'Locations', color: LOCATION_COLOR, n: count.get('location') ?? 0 });
    for (const c of items.categories) if (count.get(`cat:${c.id}`)) out.push({ key: `cat:${c.id}`, label: c.name, color: c.color, n: count.get(`cat:${c.id}`)! });
    if (count.get('cat:none')) out.push({ key: 'cat:none', label: 'Other elements', color: PLAIN_COLOR, n: count.get('cat:none')! });
    return out;
  }, [tags, items]);
  // ---- A department pass: only its highlights show, and its scenes are ticked off ----
  const depts = useMemo(() => departments(items.categories), [items.categories]);
  const [passOn, setPassOn] = useState<string>(() => { try { return localStorage.getItem(PASS_KEY) ?? ''; } catch { return ''; } });
  const dept = depts.find((d) => d.key === passOn) ?? null;
  const choosePass = (k: string) => { setPassOn(k); try { localStorage.setItem(PASS_KEY, k); } catch { /* private window */ } };
  const sceneIds = useMemo(() => new Set(heads.map((h) => h.scene_id).filter((x): x is string => !!x)), [heads]);
  const checked = useMemo(() => (dept ? passProgress(passes, sceneIds).get(dept.key) : null) ?? new Map<string, ScriptPass>(), [dept, passes, sceneIds]);
  const shown = useMemo(() => tags.filter((t) => (dept ? groupOf(items, t) === dept.key : !hidden.has(groupOf(items, t)))), [tags, hidden, items, dept]);
  const segments = useMemo(() => lineSegments(lines, shown), [lines, shown]);
  const tagById = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);

  // ---- Which scene you're reading ----
  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        let current: string | null = heads[0]?.id ?? null;
        // A heading counts as reached a little below the header, or below the pinned bar while it shows.
        const line = Math.max(160, (document.querySelector('.pinned-action')?.getBoundingClientRect().bottom ?? 0) + 48);
        for (const h of heads) {
          const el = document.getElementById(`line-${h.id}`);
          if (el && el.getBoundingClientRect().top < line) current = h.id; else if (el) break;
        }
        setAt(current);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame); };
  }, [heads]);
  // Coming back (‹ Back to Script, or the browser's Back) returns to the scene you were reading:
  // the page loads its lines after the browser has already tried to put the scroll back.
  const navType = useNavigationType();
  const readKey = `mp-script-at:${versionId}`;
  // Read before this visit's scrolling overwrites it.
  const [savedAt] = useState(() => { try { return sessionStorage.getItem(readKey); } catch { return null; } });
  const restored = useRef(false);
  useEffect(() => { if (at && restored.current) try { sessionStorage.setItem(readKey, at); } catch { /* private mode */ } }, [at, readKey]);
  useEffect(() => {
    if (restored.current || !heads.length) return;
    restored.current = true;
    const saved = savedAt;
    if (navType !== 'POP' || !saved || saved === heads[0].id || !heads.some((h) => h.id === saved)) return;
    window.setTimeout(() => document.getElementById(`line-${saved}`)?.scrollIntoView({ block: 'start' }), 50);
  }, [heads, navType, savedAt]);
  // A link to a line (?line=<id>, from an item's "In the script"): scroll there and flash it, once.
  const [params] = useSearchParams();
  const wantLine = params.get('line');
  const shownLine = useRef<string | null>(null);
  useEffect(() => {
    if (!wantLine || shownLine.current === wantLine || !lines.some((l) => l.id === wantLine)) return;
    const t = window.setTimeout(() => {
      const el = document.getElementById(`line-${wantLine}`);
      if (!el) return;
      shownLine.current = wantLine;
      el.scrollIntoView({ block: 'center' });
      el.classList.add('script-line-flash');
      window.setTimeout(() => el.classList.remove('script-line-flash'), 2600);
    }, 200);
    return () => window.clearTimeout(t);
  }, [wantLine, lines]);
  const jump = (id: string) => {
    setAt(id);
    document.getElementById(`line-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const jumpRef = useRef(jump); jumpRef.current = jump;
  // Wide screens: keep the scene you're reading, and its details under it, at the top of the scene list.
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const ol = list.current;
    const row = ol?.querySelector('[aria-current="location"]')?.closest('li');
    if (!ol || !row || !wide) return;
    ol.scrollTo({ top: row.offsetTop - 4 }); // the list is sticky, so rows measure from its top
  }, [at, wide]);

  // ---- Highlighting ----
  const wrap = useRef<HTMLDivElement>(null);
  const [pop, setPop] = useState<Pop | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Undo: the highlights made or removed here, newest last (this visit only).
  const [undo, setUndo] = useState<Undo[]>([]);
  const lastUndo = undo[undo.length - 1] ?? null;
  const keys = useKeyboard();
  const [showKeys, setShowKeys] = useState(false);
  const lineIndex = useMemo(() => new Map(lines.map((l, i) => [l.id, i])), [lines]);

  /** A point in the page as (line, offset in its text), or null if it's not in the script. */
  const pointOf = useCallback((node: Node, offset: number, side: 'start' | 'end') => {
    let el = (node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement)?.closest('[data-line]') ?? null;
    if (!el && node.nodeType === Node.ELEMENT_NODE) {
      // Between lines (e.g. on a page break): use the next line for the start, the one before for the end.
      let n: Node | null = side === 'start' ? node.childNodes[offset] ?? null : node.childNodes[offset - 1] ?? null;
      while (n && !(n instanceof Element && n.matches('[data-line]'))) n = side === 'start' ? n.nextSibling : n.previousSibling;
      if (!n) return null;
      const id = (n as Element).getAttribute('data-line')!;
      return { id, offset: side === 'start' ? 0 : lines[lineIndex.get(id) ?? 0]?.text.length ?? 0 };
    }
    if (!el) return null;
    const id = el.getAttribute('data-line')!;
    const words = el.querySelector('.script-words');
    if (!words) return null;
    if (!words.contains(node)) {
      const before = words.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING;
      return { id, offset: before ? 0 : words.textContent?.length ?? 0 };
    }
    const r = document.createRange();
    r.setStart(words, 0);
    r.setEnd(node, offset);
    return { id, offset: r.toString().length };
  }, [lines, lineIndex]);

  const placeAt = useCallback((rect: DOMRect): PopoverAt => {
    const box = wrap.current!.getBoundingClientRect();
    const width = Math.min(352, box.width - 16);
    const left = Math.max(8, Math.min(rect.left - box.left, box.width - width - 8));
    return { top: rect.bottom - box.top + 8, left, x: box.left + left, y: rect.bottom + 8 };
  }, []);

  // A new selection in the script opens the highlight card under it.
  useEffect(() => {
    if (!tagging) return;
    let timer = 0;
    const onChange = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed || !sel.rangeCount || !wrap.current) return;
        const range = sel.getRangeAt(0);
        const text = wrap.current.querySelector('.script-text');
        if (!text || !text.contains(range.commonAncestorContainer)) return;
        const a = pointOf(range.startContainer, range.startOffset, 'start');
        const b = pointOf(range.endContainer, range.endOffset, 'end');
        if (!a || !b) return;
        const s = snapSpan(lines, { start: lineIndex.get(a.id)!, startOffset: a.offset, end: lineIndex.get(b.id)!, endOffset: b.offset });
        if (!s) return;
        const touched = lines.slice(s.start, s.end + 1);
        if (!touched.every(taggable)) {
          setError('The names above dialogue are linked to their characters already, so leave them out of a highlight.');
          return;
        }
        if (touched.some((l, k) => k > 0 && l.kind === 'heading')) {
          setError('Keep a highlight inside one scene.');
          return;
        }
        setError(null);
        const rects = range.getClientRects();
        setPop({
          mode: 'pick', at: placeAt(rects[rects.length - 1] ?? range.getBoundingClientRect()),
          span: { scene_id: sceneAt(lines, s.start), start_line_id: lines[s.start].id, start_offset: s.startOffset, end_line_id: lines[s.end].id, end_offset: s.endOffset, quote: s.quote },
        });
      }, 300);
    };
    document.addEventListener('selectionchange', onChange);
    return () => { document.removeEventListener('selectionchange', onChange); window.clearTimeout(timer); };
  }, [tagging, lines, lineIndex, pointOf, placeAt]);

  // Tapping a highlight shows what it marks; tapping elsewhere closes the card.
  function onScriptClick(e: React.MouseEvent) {
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    const mark = (e.target as HTMLElement).closest('mark[data-tags]');
    if (mark) {
      e.preventDefault();
      setPop({ mode: 'info', at: placeAt(mark.getBoundingClientRect()), ids: mark.getAttribute('data-tags')!.split(',') });
      return;
    }
    const cue = (e.target as HTMLElement).closest<HTMLElement>('[data-cue]');
    if (cue) {
      e.preventDefault();
      const lineId = cue.closest<HTMLElement>('[data-line]')?.dataset.line;
      const i = lineId ? lineIndex.get(lineId) : undefined;
      setPop({ mode: 'cue', at: placeAt(cue.getBoundingClientRect()), characterId: cue.dataset.cue!, sceneId: i == null ? null : sceneAt(lines, i) });
      return;
    }
    if (pop && pop.mode !== 'more') setPop(null);
  }

  async function pick(span: ScriptTagSpan, kind: ScriptTagKind, choice: { item_id: string } | { new_name: string; category_id: string | null }) {
    const scene = span.scene_id ? sceneOf.get(span.scene_id) : null;
    if (kind === 'location' && 'item_id' in choice && scene?.location_id && scene.location_id !== choice.item_id) {
      const was = items.locations.find((l) => l.id === scene.location_id)?.name ?? 'another location';
      const now = items.locations.find((l) => l.id === choice.item_id)?.name ?? 'this one';
      if (!window.confirm(`Scene ${scene.number} is at ${was}. Change its location to ${now}?`)) return;
    }
    if (kind === 'location' && 'new_name' in choice && scene?.location_id) {
      const was = items.locations.find((l) => l.id === scene.location_id)?.name ?? 'another location';
      if (!window.confirm(`Scene ${scene.number} is at ${was}. Change its location to ${choice.new_name}?`)) return;
    }
    setBusy(true); setError(null);
    try {
      const res = await api.addScriptTags(versionId, { kind, ...choice, spans: [span] });
      window.getSelection()?.removeAllRanges();
      const made = 'new_name' in choice ? choice.new_name : itemOf(items, { kind, character_id: res.item_id, location_id: res.item_id, element_id: res.item_id })?.name ?? span.quote;
      setUndo((u) => [...u.slice(-19), { what: 'added', ids: res.tags.map((t) => t.id), text: `Highlighted “${span.quote}” as ${made}`, isNew: 'new_name' in choice ? `${KIND_NAMES[kind].toLowerCase()} ${made}` : null }]);
      await onChanged();
      const all = [...tags, ...res.tags];
      const same = (t: ScriptTag) => t.kind === kind && (t.character_id ?? t.location_id ?? t.element_id) === res.item_id;
      let more = otherMentions(lines, all, span.quote, same, { lineId: span.start_line_id, from: span.start_offset });
      // A location only goes on scenes that have none yet (or this one already).
      if (kind === 'location') more = more.filter((m) => { const s = m.scene_id ? sceneOf.get(m.scene_id) : null; return s && (!s.location_id || s.location_id === res.item_id); });
      const name = 'new_name' in choice ? choice.new_name : itemOf(items, { kind, character_id: res.item_id, location_id: res.item_id, element_id: res.item_id })?.name ?? span.quote;
      setPop(more.length && pop ? { mode: 'more', at: pop.at, kind, itemId: res.item_id, name, quote: span.quote, spans: more } : null);
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  async function tagMore(p: Extract<Pop, { mode: 'more' }>) {
    setBusy(true); setError(null);
    try {
      const res = await api.addScriptTags(versionId, { kind: p.kind, item_id: p.itemId, spans: p.spans });
      setUndo((u) => [...u.slice(-19), { what: 'added', ids: res.tags.map((t) => t.id), text: `Highlighted ${plural(res.tags.length, 'more mention')} of “${p.quote}”`, isNew: null }]);
      await onChanged();
      setPop(null);
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  async function saveLook(sceneId: string, characterId: string, note: string | null) {
    setError(null);
    try { await api.setLookNote(sceneId, characterId, note); await onChanged(); } catch (e) { setError(errorText(e)); throw e; }
  }

  async function remove(t: ScriptTag) {
    setBusy(true); setError(null);
    try {
      await api.deleteScriptTag(t.id);
      setUndo((u) => [...u.slice(-19), { what: 'removed', tag: t, text: `Removed the highlight on “${t.quote}”` }]);
      await onChanged();
      setPop((p) => (p?.mode === 'info' && p.ids.length > 1 ? { ...p, ids: p.ids.filter((x) => x !== t.id) } : null));
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  /** Takes back the last highlight made or removed here. */
  async function undoLast() {
    const u = lastUndo;
    if (!u || busy) return;
    setBusy(true); setError(null);
    try {
      if (u.what === 'added') { for (const id of u.ids) await api.deleteScriptTag(id); }
      else {
        const t = u.tag;
        await api.addScriptTags(versionId, { kind: t.kind, item_id: (t.character_id ?? t.location_id ?? t.element_id)!,
          spans: [{ scene_id: t.scene_id, start_line_id: t.start_line_id, start_offset: t.start_offset, end_line_id: t.end_line_id, end_offset: t.end_offset, quote: t.quote }] });
      }
      setUndo((list) => list.slice(0, -1));
      setPop(null);
      await onChanged();
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  async function togglePass(sceneId: string) {
    if (!dept) return;
    setError(null);
    const done = checked.get(sceneId);
    try {
      if (done) await api.uncheckScriptPass(done.id);
      else await api.checkScriptPass({ scene_id: sceneId, kind: dept.kind, category_id: dept.category_id });
      await onChanged();
    } catch (e) { setError(errorText(e)); }
  }

  async function setBreakdown(scene: Scene, value: SceneBreakdown) {
    setError(null);
    try { await api.updateScene(scene.id, { breakdown: value }); await onChanged(); } catch (e) { setError(errorText(e)); }
  }

  // Esc closes the card.
  useEffect(() => {
    if (!pop) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPop(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pop]);

  // Shortcuts on a computer: Ctrl or ⌘ Z undoes, ] and [ (or J and K) go to the next and
  // previous scene, N adds a note, ? lists them. Not while typing in a box.
  const undoRef = useRef(undoLast); undoRef.current = undoLast;
  useEffect(() => {
    if (!keys) return;
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        if (!tagging) return;
        e.preventDefault(); undoRef.current();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const i = heads.findIndex((h) => h.id === at);
      if (e.key === ']' || e.key === 'j') { const n = heads[Math.min(i + 1, heads.length - 1)]; if (n) { e.preventDefault(); jumpRef.current(n.id); } }
      else if (e.key === '[' || e.key === 'k') { const n = heads[Math.max(i - 1, 0)]; if (n) { e.preventDefault(); jumpRef.current(n.id); } }
      else if (e.key === 'n' && !pop) { e.preventDefault(); window.dispatchEvent(new Event(ADD_SCENE_NOTE)); }
      else if (e.key === '?') { e.preventDefault(); setShowKeys((v) => !v); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [keys, tagging, heads, at, pop]);

  const head = heads.find((h) => h.id === at) ?? null;
  const scene = head?.scene_id ? sceneOf.get(head.scene_id) ?? null : null;
  const label = (h: ScriptLine) => {
    const s = h.scene_id ? sceneOf.get(h.scene_id) : null;
    return `${number(h) ?? ''} ${s?.set_name || readHeading(h.text).set_name || h.text}`.trim();
  };
  // The next scene this pass hasn't checked, after the one you're reading (then from the top).
  const nextToCheck = (() => {
    if (!dept) return null;
    const i = heads.findIndex((h) => h.id === at);
    const order = [...heads.slice(i + 1), ...heads.slice(0, Math.max(i, 0))];
    return order.find((h) => h.scene_id && !checked.has(h.scene_id)) ?? null;
  })();
  const location = scene?.location_id ? items.locations.find((l) => l.id === scene.location_id) ?? null : null;
  // The scene's elements, grouped by category in the company's order.
  const sceneElements = scene ? scene.element_ids.map((id) => items.elements.find((e) => e.id === id)).filter((e): e is NonNullable<typeof e> => !!e) : [];
  const catOrder = new Map(items.categories.map((c, i) => [c.id, i]));
  sceneElements.sort((a, b) => (catOrder.get(a.category_id ?? '') ?? 99) - (catOrder.get(b.category_id ?? '') ?? 99) || a.name.localeCompare(b.name));

  const detailsSummary = scene ? `${plural(scene.character_ids.length, 'character')} · ${plural(scene.element_ids.length, 'element')}` : 'not linked to a scene yet';
  // The scene's details: on wide screens under its name in the scene list, otherwise in the bar at the bottom.
  const details = head && (
    <div className={`flex flex-col gap-2 ${wide ? '' : 'pt-2'}`}>
      <div className="flex items-start gap-2">
      <p className="m-0 min-w-0 flex-1 text-sm text-muted">
        {[lab(SCENE_INT_EXT, scene?.int_ext ?? null), scene?.set_name ?? readHeading(head.text).set_name, lab(SCENE_TIMES, scene?.time_of_day ?? null),
          scene?.pages_eighths != null ? `${eighthsText(scene.pages_eighths)} pg` : ''].filter(Boolean).join(' · ')}
      </p>
      {scene && (
        <Link to={itemPath.scene(projectId, scene.id)} className="script-open -mt-2" title={`Open scene ${scene.number} on the Scenes page`} aria-label={`Open scene ${scene.number} on the Scenes page`}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M6 3h7v7M13 3 4 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </Link>
      )}
      {scene && (
        <BreakdownPrintButton project={project} sceneIds={[scene.id]} label={<PrintIcon />} ariaLabel={`Print scene ${scene.number}`}
          title={`Print scene ${scene.number}'s breakdown sheet, or save it as a PDF`}
          className="-mt-2 -mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-accent hover:bg-accent-soft disabled:text-muted" />
      )}
      </div>
      {!scene && <p className="hint m-0">This heading isn't linked to a scene yet.</p>}
      {scene && dept && (
        <div className="script-pass-box">
          {tagging
            ? <button type="button" className={`btn ${checked.has(scene.id) ? 'btn-secondary' : ''}`} onClick={() => togglePass(scene.id)}>
              {checked.has(scene.id) ? `✓ ${dept.label} checked` : `Mark ${dept.label} checked`}
            </button>
            : <p className="m-0 text-sm">{dept.label}: {checked.has(scene.id) ? 'checked' : 'not checked yet'}</p>}
          {nextToCheck
            ? <button type="button" className="btn-link min-h-11 text-sm" onClick={() => jump(nextToCheck.id)}>Next to check: scene {number(nextToCheck)} ›</button>
            : <p className="hint m-0">Every scene is checked for {dept.label}.</p>}
        </div>
      )}
      {scene && (
        <>
          {tagging ? (
            <label className="label">Breakdown
              <select className="field" value={scene.breakdown ?? 'not_started'} onChange={(e) => setBreakdown(scene, e.target.value as SceneBreakdown)}>
                {SCENE_BREAKDOWNS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
              </select>
            </label>
          ) : <p className="m-0 text-sm">Breakdown: {lab(SCENE_BREAKDOWNS, scene.breakdown ?? 'not_started')}</p>}
          <Breakdown title="Location" empty="No location yet"
            items={location ? [{ id: location.id, text: location.name, color: LOCATION_COLOR, to: itemPath.location(projectId, location.id) }] : []} />
          <Breakdown title="Characters" empty="No characters linked"
            items={scene.character_ids.map((id) => items.characters.find((c) => c.id === id)).filter(Boolean).map((c) => ({ id: c!.id, text: c!.cast_number ? `${c!.cast_number}. ${c!.name}` : c!.name, color: CHARACTER_COLOR, to: itemPath.character(projectId, c!.id) }))} />
          <Breakdown title="Elements" empty="No elements linked"
            items={sceneElements.map((e) => {
              const cat = items.categories.find((c) => c.id === e.category_id);
              return { id: e.id, text: e.name, hint: cat?.name, color: cat?.color ?? PLAIN_COLOR, to: itemPath.element(projectId, e.id) };
            })} />
          {floating ? (
            <p className="m-0 flex flex-wrap items-center gap-x-2 text-sm text-muted">Notes are in the floating window.
              <button type="button" className="btn-link min-h-11" onClick={() => setNotesOut(false)}>Put them back here</button>
            </p>
          ) : (
            <>
              <SceneNotes key={scene.id} sceneId={scene.id} canManage={isAdmin}
                actions={big ? <button type="button" className="btn-link min-h-11" onClick={() => setNotesOut(true)} title="Open the notes in a window you can move and resize">Pop out ↗</button> : undefined} />
            </>
          )}
        </>
      )}
    </div>
  );

  return (
    <div className="script-reader">
      {/* The pass, highlight key and tips sit above both the scene list and the script, so the two start level. */}
      <div className="script-tools min-w-0">
        <div className="script-pass-bar">
          <label className="label">Department pass
            <select className="field" value={dept?.key ?? ''} onChange={(e) => choosePass(e.target.value)}>
              <option value="">None: show everything</option>
              {depts.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
            </select>
          </label>
          {dept && (
            <p className="m-0 text-sm">
              <span className="color-chip" style={{ background: dept.color }} aria-hidden="true" />
              <span className="font-semibold">{checked.size} of {sceneIds.size} scenes checked</span>
              <span className="text-muted"> for {dept.label}. Only {dept.label} highlights show.</span>
            </p>
          )}
        </div>
        {!dept && <div className="script-key" role="group" aria-label="Show highlights">
          <span className="text-sm text-muted">Show</span>
          {groups.map((g) => (
            <button key={g.key} type="button" aria-pressed={!hidden.has(g.key)} onClick={() => toggle(g.key)}
              className={`script-key-chip ${hidden.has(g.key) ? 'script-key-off' : ''}`}>
              <span className="color-chip" style={{ background: g.color }} aria-hidden="true" />{g.label}<span className="text-muted">{g.n}</span>
            </button>
          ))}
        </div>}
        {tagging
          ? <p className="hint mb-2 mt-0">Select words to highlight them as a character, location or element. Tap a highlight to see or remove it.</p>
          : <p className="hint mb-2 mt-0">Tap a highlight to see what it marks.{canTag ? ' Highlight on an iPad or computer.' : ''}</p>}
        {tagging && lastUndo && (
          <p className="script-undo m-0 mb-2 flex flex-wrap items-center gap-x-2 text-sm" role="status">
            <span>{lastUndo.text}.{lastUndo.what === 'added' && lastUndo.isNew ? ` Undo leaves the new ${lastUndo.isNew}; delete it on its page if you don't need it.` : ''}</span>
            <button type="button" className="btn-link min-h-11" disabled={busy} onClick={undoLast} aria-keyshortcuts="Control+Z Meta+Z">Undo</button>
            {keys && <span className="text-muted"><kbd className="kbd">{isMac ? '⌘' : 'Ctrl'}</kbd> <kbd className="kbd">Z</kbd></span>}
          </p>
        )}
        {keys && (
          <p className="hint m-0 mb-2">
            <button type="button" className="btn-link" onClick={() => setShowKeys((v) => !v)} aria-expanded={showKeys}>Keyboard shortcuts</button>
            {!showKeys && <span> (press <kbd className="kbd">?</kbd>)</span>}
          </p>
        )}
        {keys && showKeys && (
          <dl className="script-keys">
            {tagging && <><dt><kbd className="kbd">C</kbd> <kbd className="kbd">L</kbd> <kbd className="kbd">E</kbd></dt><dd>After selecting words: highlight them as a Character, Location or Element</dd></>}
            {tagging && <><dt><kbd className="kbd">Enter</kbd></dt><dd>Pick the match, or add the name as a new one</dd></>}
            {tagging && <><dt><kbd className="kbd">{isMac ? '⌘' : 'Ctrl'}</kbd> <kbd className="kbd">Z</kbd></dt><dd>Undo the last highlight made or removed</dd></>}
            <dt><kbd className="kbd">]</kbd> <kbd className="kbd">[</kbd></dt><dd>Next or previous scene (or <kbd className="kbd">J</kbd> <kbd className="kbd">K</kbd>)</dd>
            <dt><kbd className="kbd">N</kbd></dt><dd>Add a note to the scene you're reading</dd>
            <dt><kbd className="kbd">Esc</kbd></dt><dd>Close the card</dd>
            <dt><kbd className="kbd">?</kbd></dt><dd>Show or hide this list</dd>
          </dl>
        )}
        {error && <p className="error">{error}</p>}
      </div>
      {/* Not a <nav>: links in a nav skip "‹ Back to …", and the scene's details here link out to its items. */}
      <div role="navigation" className="script-scenes" aria-label="Scenes in the script">
        <label className="label md:hidden">Go to scene
          <select className="field" value={at ?? ''} onChange={(e) => jump(e.target.value)}>
            {heads.map((h) => <option key={h.id} value={h.id}>{label(h)}{dept && h.scene_id && checked.has(h.scene_id) ? ' ✓' : ''}</option>)}
          </select>
        </label>
        <ol ref={list} className="hidden md:flex md:flex-col md:gap-0.5">
          {heads.map((h) => {
            const s = h.scene_id ? sceneOf.get(h.scene_id) : null;
            return (
              <Fragment key={h.id}>
              {omittedBefore.get(h.id)?.map(omittedRow)}
              {/* Wide screens: the scene you're reading is one card, its green name on top and its details under it. */}
              <li className={wide && h.id === at ? 'script-scene-card' : undefined}>
                <div className={wide && h.id === at ? `script-scene-card-head flex bg-accent-soft ${detailsOpen ? 'script-scene-card-open' : ''}` : 'flex'}>
                <button type="button" onClick={() => jump(h.id)} aria-current={h.id === at ? 'location' : undefined}
                  className={`flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 px-2 text-left text-sm ${wide && h.id === at ? '' : 'rounded-md'} ${h.id === at ? 'bg-accent-soft font-semibold text-accent-strong' : 'hover:bg-bg'}`}>
                  <span className="w-8 shrink-0 text-muted">{number(h)}</span>
                  <span className="min-w-0 flex-1 truncate">{s?.set_name || readHeading(h.text).set_name || h.text}</span>
                  {revisedScenes.has(h.id) && <span className="shrink-0 font-bold" title="Has lines new or changed in this draft">*</span>}
                  {dept ? (s && checked.has(s.id) ? <span className="shrink-0 text-xs text-accent-strong" title={`${dept.label} checked`}>✓</span> : null)
                    : s?.breakdown === 'done' ? <span className="shrink-0 text-xs text-accent-strong" title="Broken down">✓</span>
                    : s?.pages_eighths != null && <span className="shrink-0 text-xs text-muted">{eighthsText(s.pages_eighths)}</span>}
                </button>
                {wide && h.id === at && (
                  // The green header folds the scene's details up into it.
                  <button type="button" className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center text-accent-strong hover:bg-accent-soft"
                    aria-expanded={detailsOpen} aria-controls="script-scene-details" onClick={() => toggleDetails()}
                    title={detailsOpen ? `Fold scene ${number(h) ?? ''}'s details` : `Show scene ${number(h) ?? ''}'s details`}>
                    <span className={`section-chevron ${detailsOpen ? 'section-chevron-open' : ''}`} style={{ color: 'inherit' }} aria-hidden="true">▸</span>
                    <span className="sr-only">Scene details</span>
                  </button>
                )}
                </div>
                {wide && h.id === at && detailsOpen && (
                  <div className="script-scene-details" id="script-scene-details">{details}</div>
                )}
              </li>
              </Fragment>
            );
          })}
          {omittedBefore.get('')?.map(omittedRow)}
        </ol>
      </div>
      <div className="script-page-wrap relative min-w-0" ref={wrap}>
        <div onClick={onScriptClick}>
          <ScriptText cueCards revisions omittedBefore={omittedBefore} lines={lines} projectId={projectId} sceneNumber={number} segments={segments}
            colorOf={(t) => colorFor(items, t)} labelOf={(t) => tagLabel(items, t)} />
        </div>
        {pop?.mode === 'pick' && (
          <Popover floating={big} at={pop.at} label="Highlight" onClose={() => setPop(null)}>
            <TagPicker key={`${pop.span.start_line_id}:${pop.span.start_offset}:${pop.span.end_offset}`} quote={pop.span.quote} items={items} busy={busy}
              onPick={(kind, choice) => pick(pop.span, kind, choice)} />
          </Popover>
        )}
        {pop?.mode === 'info' && (
          <Popover floating={big} at={pop.at} label="Highlight" onClose={() => setPop(null)}>
            <TagInfo tags={pop.ids.map((id) => tagById.get(id)).filter((t): t is ScriptTag => !!t)} items={items} canEdit={tagging} busy={busy} onRemove={remove}
              onLook={saveLook} sceneName={(id) => `scene ${sceneOf.get(id)?.number ?? ''}`.trim()} />
          </Popover>
        )}
        {pop?.mode === 'cue' && (
          <Popover floating={big} at={pop.at} label="Character" onClose={() => setPop(null)}>
            <CueInfo items={items} characterId={pop.characterId} sceneId={pop.sceneId} canEdit={tagging} onLook={saveLook}
              sceneName={pop.sceneId ? `scene ${sceneOf.get(pop.sceneId)?.number ?? ''}`.trim() : 'this scene'} />
          </Popover>
        )}
        {pop?.mode === 'more' && (
          <Popover floating={big} at={pop.at} label="Highlight the other mentions" onClose={() => setPop(null)}>
            <div className="flex flex-col gap-2">
              <p className="m-0 text-sm">
                <q className="font-semibold">{pop.quote}</q> appears {plural(pop.spans.length, 'more time')}
                {' '}in {plural(new Set(pop.spans.map((s) => s.scene_id)).size, 'scene')}. Highlight {pop.spans.length === 1 ? 'it' : 'them'} as {pop.name} too?
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn" disabled={busy} onClick={() => tagMore(pop)}>Highlight {pop.spans.length === 1 ? 'it' : `all ${pop.spans.length}`}</button>
                <button type="button" className="btn btn-secondary" onClick={() => setPop(null)}>No thanks</button>
              </div>
            </div>
          </Popover>
        )}
      </div>
      {!wide && (
        <aside className="script-breakdown" aria-label="This scene's breakdown">
          {head && (
            // iPad portrait and phones: a bar pinned to the bottom of the screen that opens to show the scene's details.
            <details className="script-breakdown-card">
              <summary className="script-breakdown-summary">
                <span className="font-semibold">Scene {scene?.number ?? number(head) ?? ''}{dept && scene && checked.has(scene.id) ? ' ✓' : ''}</span>
                <span className="min-w-0 flex-1 truncate text-muted">{scene ? ` · ${detailsSummary}` : ' · not linked to a scene yet'}</span>
              </summary>
              {details}
            </details>
          )}
        </aside>
      )}
      {floating && (
        <FloatingWindow title={scene ? `Scene ${scene.number} notes` : "Scene notes"} onClose={() => setNotesOut(false)}>
          {scene ? <SceneNotes key={scene.id} sceneId={scene.id} canManage={isAdmin} bare />
            : <p className="hint m-0">Scroll to a scene to see its notes.</p>}
        </FloatingWindow>
      )}
    </div>
  );
}

function Breakdown({ title, items, empty }: { title: string; items: { id: string; text: string; hint?: string; color: string; to: string }[]; empty: string }) {
  return (
    <Section id={`project.script.scene.${title.toLowerCase()}`} level="h4" title={title} summary={items.length || 'None'}>
      {items.length
        ? <ul className="m-0 flex list-none flex-col p-0 text-sm">{items.map((i) => (
          <li key={i.id} className="flex min-h-9 items-center">
            <span className="color-chip" style={{ background: i.color }} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{i.text}</span>
            {i.hint && <span className="pl-2 text-xs text-muted">{i.hint}</span>}
            {/* The green arrow, as on every link out to an item's own page. */}
            <Link to={i.to} className="script-open" title={`Open ${i.text} on the ${title === 'Location' ? 'Locations' : title} page`} aria-label={`Open ${i.text} on the ${title === 'Location' ? 'Locations' : title} page`}>
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M6 3h7v7M13 3 4 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </Link>
          </li>
        ))}</ul>
        : <p className="hint m-0">{empty}</p>}
    </Section>
  );
}
