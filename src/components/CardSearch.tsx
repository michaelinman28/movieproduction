import { Icon } from './Icon';

/**
 * The search box above a Cards or Feed view, in the table toolbar's look (a pill box at the
 * left). It searches everything about each item, like the table's search, and shares its text
 * with the table (`useCardSearch` + InmanGrid `searchKey`), so switching views keeps it.
 * While searching it says how many match; with none it says so, with a way to clear it.
 */
export function CardSearch({ text, onChange, shown, total, what, placeholder = 'Search', className = '', busy = false }: {
  text: string; onChange: (t: string) => void; shown: number;
  /** The server is still answering this search: say so instead of the last search's count. */
  busy?: boolean;
  /** How many there are in all; -1 when the server searches and only the matches' count is known. */
  total: number;
  /** Plural, for the messages: 'characters'. */
  what: string;
  placeholder?: string;
  /** Extra classes, e.g. a margin where its parent spaces things differently. */
  className?: string;
}) {
  const searching = !!text.trim();
  return (
    <>
      <div className={`card-search ${className}`} role="search">
        <div className="card-search-box">
          <Icon name="search" size={20} className="card-search-icon" />
          <input type="text" className="card-search-input" value={text} placeholder={placeholder} aria-label={`Search the ${what}`}
            enterKeyHint="search" autoComplete="off" onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape' && text) { e.preventDefault(); onChange(''); } }} />
          {text && (
            <button type="button" className="card-search-clear" aria-label="Clear the search" title="Clear" onClick={() => onChange('')}>
              <Icon name="close" size={18} />
            </button>
          )}
        </div>
        {searching && <span className="card-search-count" aria-live="polite">{busy ? 'Searching…' : total < 0 ? `${shown.toLocaleString()} found` : `${shown} of ${total}`}</span>}
      </div>
      {searching && !busy && !shown && (
        <p className="text-muted card-search-none">
          No {what} match “{text.trim()}”. <button type="button" className="btn-link underline" onClick={() => onChange('')}>Clear the search</button>
        </p>
      )}
    </>
  );
}
