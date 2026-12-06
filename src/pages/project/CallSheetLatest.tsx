import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { errorText } from '../../lib/format';
import { itemPath } from '../../lib/links';
import { useProject } from './ProjectLayout';

/**
 * Shoot › Call sheet: opens the call sheet for the next shoot day (today's while it's on),
 * or the last one once shooting is over. Every day's call sheet is also on Shoot days.
 */
export function CallSheetLatest() {
  const { projectId } = useProject();
  const [to, setTo] = useState<string | null>(null);
  const [none, setNone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.shootDays(projectId).then((days) => {
      if (!days.length) { setNone(true); return; }
      const sorted = [...days].sort((a, b) => a.shoot_date.localeCompare(b.shoot_date));
      const n = new Date();
      const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
      const day = sorted.find((d) => d.shoot_date >= today) ?? sorted[sorted.length - 1];
      setTo(itemPath.callSheet(projectId, day.id));
    }).catch((e) => setError(errorText(e)));
  }, [projectId]);
  if (to) return <Navigate to={to} replace />;
  if (error) return <p className="error">{error}</p>;
  if (none) return (
    <div className="card flex flex-col gap-2 p-5">
      <h2 className="text-lg font-medium">No shoot days yet</h2>
      <p className="text-muted">Each shoot day gets its own call sheet: who's called when, the scenes, locations, weather and notes. Add your shoot days to start one.</p>
      <p><Link to={`/projects/${projectId}/shoot-days`}>Add shoot days ›</Link></p>
    </div>
  );
  return <p className="text-muted">Loading…</p>;
}
