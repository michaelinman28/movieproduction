import type { ReactNode } from 'react';
import { FeedMore, useFeedCount } from '../../lib/lazyFeed';
import { Segmented } from '../Segmented';

/** Cards / Table for a money list (expenses, POs). Cards show every visit; Table is the switch. */
export function CardsOrTable({ value, onChange, label }: { value: 'cards' | 'table'; onChange: (v: 'cards' | 'table') => void; label: string }) {
  return (
    <Segmented label={label} value={value} onChange={onChange} className="self-start"
      options={[{ value: 'cards', label: 'Cards', icon: 'grid_view' }, { value: 'table', label: 'Table', icon: 'table_rows' }]} />
  );
}

/**
 * A list of money items as cards, newest first, 5 at a time and 5 more as the bottom comes
 * into view (lazyFeed). Tapping a card opens its form, like tapping its row in the table.
 */
export function MoneyCards<T extends { id: string }>({ items, selectedId, onOpen, render, resetKey }: {
  items: T[]; selectedId: string | null; onOpen: (id: string) => void; render: (item: T) => ReactNode; resetKey?: unknown;
}) {
  const feed = useFeedCount(items.length, resetKey);
  // The open item always shows, even when it's further down than what has loaded.
  const at = selectedId ? items.findIndex((i) => i.id === selectedId) : -1;
  const shown = Math.max(feed.count, at + 1);
  return (
    <>
      <div className="char-cards">
        {items.slice(0, shown).map((i) => (
          <button key={i.id} type="button" className={`card char-card money-card ${selectedId === i.id ? 'on' : ''}`} aria-pressed={selectedId === i.id}
            onClick={() => { if (selectedId !== i.id) onOpen(i.id); }}>
            {render(i)}
          </button>
        ))}
      </div>
      <FeedMore sentinel={feed.sentinel} hasMore={shown < items.length} onMore={feed.more} shown={shown} total={items.length} />
    </>
  );
}
