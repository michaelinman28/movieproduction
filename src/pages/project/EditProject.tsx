import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type CallSheetLayout, type ProjectDetail, type ProjectPhase, type ProjectType } from '../../lib/api';
import { CALL_SHEET_LAYOUTS, PROJECT_STATUSES, errorText } from '../../lib/format';
import type { ProjectStatus } from '../../lib/database.types';
import { confirmDiscard, useUnsaved } from '../../lib/unsaved';
import { itemPath } from '../../lib/links';
import { OpenLink } from '../../components/OpenLink';
import { Icon } from '../../components/Icon';
import { PhaseEditor, addUsualPhases } from './OverviewTop';

/**
 * Edit project (the Overview heading's button): a dialog with the project's details, its
 * phases (the timeline), the call sheet and page switches, and Delete project. Fields are
 * held until Save; phases save as you go, like the rest of a list inside a form.
 */
export function EditProject({ project, types, onClose, onSaved }: {
  project: ProjectDetail; types: ProjectType[]; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const initial = useMemo(() => ({
    name: project.name, logline: project.logline ?? '', description: project.description ?? '',
    status: project.status as ProjectStatus, project_type_id: project.project_type_id ?? '', start_date: project.start_date ?? '', end_date: project.end_date ?? '',
    call_sheet_layout: (project.call_sheet_layout ?? 'modern') as CallSheetLayout,
    call_sheet_phones: Boolean(project.call_sheet_phones),
    budgeting_enabled: Boolean(project.budgeting_enabled),
    script_enabled: Boolean(project.script_enabled),
  }), [project]);
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const changed = (Object.keys(initial) as (keyof typeof initial)[]).some((k) => draft[k] !== initial[k]);
  useUnsaved(changed);
  const close = () => { if (!changed || confirmDiscard()) onClose(); };

  // The timeline's phases, edited here (they save as you go).
  const [phases, setPhases] = useState<ProjectPhase[] | null>(null);
  const loadPhases = () => api.phases(project.id).then(setPhases, () => setPhases([]));
  useEffect(() => { loadPhases(); }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [addingPhases, setAddingPhases] = useState(false);
  const addUsual = async () => {
    if (addingPhases) return;
    setError(null); setAddingPhases(true);
    try { await addUsualPhases(project); await loadPhases(); window.dispatchEvent(new Event('mp:phases-changed')); }
    catch (e) { setError(errorText(e)); }
    finally { setAddingPhases(false); }
  };

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  });

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.updateProject(project.id, {
        name: draft.name.trim(), logline: draft.logline.trim() || null, description: draft.description.trim() || null,
        status: draft.status, start_date: draft.start_date || null, end_date: draft.end_date || null,
        call_sheet_layout: draft.call_sheet_layout, call_sheet_phones: draft.call_sheet_phones,
        budgeting_enabled: draft.budgeting_enabled, script_enabled: draft.script_enabled,
        ...(draft.project_type_id !== initial.project_type_id ? { project_type_id: draft.project_type_id || null } : {}),
      });
    } catch (err) { setError(errorText(err)); return; }
    await onSaved();
    onClose();
  }
  async function deleteProject() {
    if (!window.confirm(`Delete ${project.name}? Its tasks and journal are deleted too.`)) return;
    try { await api.deleteProject(project.id); navigate(`/companies/${project.company_id}`); } catch (err) { setError(errorText(err)); }
  }

  return (
    <div className="dialog-wrap" role="dialog" aria-modal="true" aria-labelledby="edit-project-title">
      <div className="dialog-scrim" onClick={close} />
      <form className="dialog-box" onSubmit={save}>
        <div className="flex items-center gap-2">
          <h2 id="edit-project-title" className="m-0 flex-1 text-2xl font-normal">Edit project</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={close}><Icon name="close" /></button>
        </div>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto pr-1">
          <label className="label">Name<input className="field" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="label min-w-0">Type
              <select className="field" value={draft.project_type_id} onChange={(e) => setDraft({ ...draft, project_type_id: e.target.value })}>
                <option value="">No type</option>
                {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                {draft.project_type_id && !types.some((t) => t.id === draft.project_type_id) && <option value={draft.project_type_id}>(deleted type)</option>}
              </select>
              {(() => {
                const t = types.find((x) => x.id === draft.project_type_id);
                return t ? <OpenLink to={itemPath.projectType(project.company_id, t.id)}>Open the {t.name} project type</OpenLink> : null;
              })()}
            </label>
            <label className="label min-w-0">Phase
              <select className="field" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as ProjectStatus })}>
                {PROJECT_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </label>
          </div>
          <label className="label">Logline<textarea className="field" rows={2} value={draft.logline} onChange={(e) => setDraft({ ...draft, logline: e.target.value })} /></label>
          <label className="label">Description<textarea className="field" rows={3} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="label min-w-0">Shoot starts<input className="field" type="date" value={draft.start_date} onChange={(e) => setDraft({ ...draft, start_date: e.target.value })} /></label>
            <label className="label min-w-0">Shoot ends<input className="field" type="date" value={draft.end_date} min={draft.start_date || undefined} onChange={(e) => setDraft({ ...draft, end_date: e.target.value })} /></label>
          </div>

          <fieldset className="flex flex-col gap-2 rounded-2xl border border-line p-4">
            <legend className="px-1 text-sm font-semibold">Timeline</legend>
            <p className="hint m-0">The phases on the Overview's timeline. Changes here save at once.</p>
            {phases === null ? <p className="hint m-0">Loading…</p> : phases.length
              ? <PhaseEditor projectId={project.id} phases={phases} onChange={() => { loadPhases(); window.dispatchEvent(new Event('mp:phases-changed')); }} />
              : <button type="button" className="btn btn-tonal self-start" disabled={addingPhases} onClick={addUsual}>{addingPhases ? 'Adding…' : 'Add the usual phases'}</button>}
          </fieldset>

          <label className="label">Call sheet print
            <select className="field" value={draft.call_sheet_layout} onChange={(e) => setDraft({ ...draft, call_sheet_layout: e.target.value as CallSheetLayout })}>
              {CALL_SHEET_LAYOUTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
            <span className="hint">Modern has the full header and cards (usually two pages). One page fits the whole day on one sheet. Both gives a print button for each.</span>
          </label>
          <div className="switches">
            <label className="switch-row">
              <span className="t"><b>Phone numbers on call sheets</b><small>The project's call sheet, everyone's personal link, the shared link and both printed layouts.</small></span>
              <input type="checkbox" role="switch" checked={draft.call_sheet_phones} onChange={(e) => setDraft({ ...draft, call_sheet_phones: e.target.checked })} /><span className="sw" aria-hidden="true" />
            </label>
            {project.company.budgeting_enabled ? (
              <label className="switch-row">
                <span className="t"><b>Budget and spending</b><small>Turns the Money area on for company admins and the people you give access. Off hides it but keeps it.</small></span>
                <input type="checkbox" role="switch" checked={draft.budgeting_enabled} onChange={(e) => setDraft({ ...draft, budgeting_enabled: e.target.checked })} /><span className="sw" aria-hidden="true" />
              </label>
            ) : <p className="hint m-0 px-4 py-2">Budgeting is off for {project.company.name}. A company admin can turn it on in the company's details.</p>}
            {project.company.script_enabled ? (
              <label className="switch-row">
                <span className="t"><b>Script import</b><small>Adds the Script page: import the script and build the scenes and characters from it. Off hides it but keeps it.</small></span>
                <input type="checkbox" role="switch" checked={draft.script_enabled} onChange={(e) => setDraft({ ...draft, script_enabled: e.target.checked })} /><span className="sw" aria-hidden="true" />
              </label>
            ) : <p className="hint m-0 px-4 py-2">Script import is off for {project.company.name}. A company admin can turn it on in the company's details.</p>}
          </div>
          <button type="button" className="btn btn-danger self-start" onClick={deleteProject}>Delete project</button>
        </div>
        {error && <p className="error">{error}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {changed && <span className="hint mr-auto">Unsaved changes</span>}
          <button type="button" className="btn-link min-h-11 px-3" onClick={close}>Cancel</button>
          <button type="submit" className="btn !w-auto" disabled={!changed}>Save</button>
        </div>
      </form>
    </div>
  );
}
