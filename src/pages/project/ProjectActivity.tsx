import { ActivityLog } from '../../components/ActivityLog';
import { useProject } from './ProjectLayout';

/** The project's activity log (audit trail), for company admins; `setup` is its Setup page (Clean up the log). */
export function ProjectActivity({ setup = false }: { setup?: boolean } = {}) {
  const { project, projectId, isAdmin } = useProject();
  if (!isAdmin) return <p>Only company admins can see the activity log.</p>;
  return <ActivityLog companyId={project.company_id} projectId={projectId} setup={setup} setupPath={`/projects/${projectId}/activity/setup`} />;
}
