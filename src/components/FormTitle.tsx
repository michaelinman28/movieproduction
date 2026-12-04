/**
 * A row form's title with a Close button that goes back to the row in its table (Budget,
 * Spending). `actions` (small links, such as Print) sit just left of Close.
 */
export function FormTitle({ children, onClose, actions }: { children: React.ReactNode; onClose: () => void; actions?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <h3 className="min-w-0">{children}</h3>
      <div className="flex shrink-0 items-center gap-2">
        {actions}
        <button type="button" className="btn btn-secondary w-auto shrink-0" data-form-close onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
