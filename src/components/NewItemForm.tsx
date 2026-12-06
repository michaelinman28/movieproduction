import { FormClose } from './FormTitle';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { confirmDiscard, useUnsaved } from '../lib/unsaved';

/** One box on a blank "New …" form. */
export interface NewField {
  key: string;
  label: string;
  type?: 'text' | 'textarea' | 'select' | 'date' | 'time' | 'number' | 'email' | 'tel';
  /** For a select: [value, label] pairs (the first is picked to start with unless `initial` says otherwise). */
  options?: [string, string][];
  required?: boolean;
  placeholder?: string;
  initial?: string;
  maxLength?: number;
  /** Takes the whole row from md: up (long text). */
  wide?: boolean;
}

/**
 * The blank form an Add button opens (Material design: no name box beside the table). It opens
 * where the item's own form opens (under the table; a full-screen sheet on phones), holds what's
 * typed until Create, and Cancel or × closes it. `onCreate` saves and returns true; the page then
 * opens the new item's full form, as after any add.
 */
export function NewItemForm({ title, fields, onCreate, onClose, createLabel = 'Create', hint }: {
  title: string;
  fields: NewField[];
  onCreate: (values: Record<string, string>) => Promise<boolean>;
  onClose: () => void;
  createLabel?: string;
  hint?: string;
}) {
  const start = () => Object.fromEntries(fields.map((f) => [f.key, f.initial ?? (f.type === 'select' ? f.options?.[0]?.[0] ?? '' : '')]));
  const [values, setValues] = useState<Record<string, string>>(start);
  const [busy, setBusy] = useState(false);
  const initial = useRef(start());
  const changed = fields.some((f) => (values[f.key] ?? '').trim() !== (initial.current[f.key] ?? '').trim());
  useUnsaved(changed);
  const ready = fields.every((f) => !f.required || (values[f.key] ?? '').trim());
  const first = useRef<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null>(null);
  useEffect(() => { window.setTimeout(() => first.current?.focus({ preventScroll: true }), 80); }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    try {
      if (await onCreate(values)) { initial.current = values; onClose(); }
    } finally { setBusy(false); }
  }
  const close = () => { if (!changed || confirmDiscard()) onClose(); };

  return (
    <aside data-pin-scope data-form-for="new" data-form-label={title} className="card new-item-form">
      <form className="flex flex-col gap-3" onSubmit={submit}>
        <div className="flex items-center gap-2">
          <h3 className="m-0 min-w-0 flex-1 text-lg font-medium">{title}</h3>
          <FormClose onClose={close} label="Cancel" />
        </div>
        {hint && <p className="hint m-0">{hint}</p>}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-x-4">
          {fields.map((f, i) => {
            const common = {
              className: 'field', value: values[f.key] ?? '', required: f.required, placeholder: f.placeholder, maxLength: f.maxLength,
              onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [f.key]: e.target.value })),
              ref: i === 0 ? (el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null) => { first.current = el; } : undefined,
            };
            return (
              <label key={f.key} className={`label min-w-0 ${f.wide || f.type === 'textarea' ? 'md:col-span-2' : ''}`}>
                <span>{f.label}{f.required ? '' : <span className="font-normal text-muted"> (optional)</span>}</span>
                {f.type === 'select'
                  ? <select {...common}>{f.options?.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                  : f.type === 'textarea'
                    ? <textarea {...common} rows={3} />
                    : <input {...common} type={f.type ?? 'text'} inputMode={f.type === 'number' ? 'decimal' : undefined} />}
              </label>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="btn flex-1 sm:flex-none" disabled={!ready || busy} data-pin="2">{busy ? 'Creating…' : createLabel}</button>
          <button type="button" className="btn btn-secondary" onClick={close}>Cancel</button>
        </div>
      </form>
    </aside>
  );
}
