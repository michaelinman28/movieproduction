/** A row form's title with a Close button that goes back to the row in its table (Budget, Spending). */
export function FormTitle({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <h3 className="min-w-0">{children}</h3>
      <button type="button" className="btn btn-secondary w-auto shrink-0" onClick={onClose}>Close</button>
    </div>
  );
}
