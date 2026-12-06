import { Icon } from './Icon';
import { unselectFormRow } from '../lib/gridRegistry';

/**
 * The × that closes a row's form (marked `data-form-close`, so the pinned bar's × presses it).
 * It also unselects the form's row in its table, so tapping the row again reopens the form.
 */
export function FormClose({ onClose, label = 'Close' }: { onClose: () => void; label?: string }) {
  return (
    <button type="button" className="icon-btn" data-form-close aria-label={label} title={label}
      onClick={(e) => { const form = e.currentTarget.closest<HTMLElement>('[data-form-for]'); onClose(); unselectFormRow(form); }}>
      <Icon name="close" />
    </button>
  );
}

/**
 * A row form's title with a × that closes it and goes back to the row in its table. `actions`
 * (small links, such as Print) sit just left of the ×.
 */
export function FormTitle({ children, onClose, actions }: { children: React.ReactNode; onClose: () => void; actions?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h3 className="m-0 min-w-0 break-words">{children}</h3>
      <div className="flex shrink-0 items-center gap-2">
        {actions}
        <FormClose onClose={onClose} />
      </div>
    </div>
  );
}
