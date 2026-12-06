import { PageHead } from '../lib/pageHead';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ActivityLog } from '../components/ActivityLog';
import { api, type Company, type Project } from '../lib/api';
import { errorText } from '../lib/format';

/** The company's activity log (audit trail), for its admins. */
export function ActivityPage({ setup = false }: { setup?: boolean } = {}) {
  const [slot, setSlot] = useState<HTMLParagraphElement | null>(null);
  const { companyId = '' } = useParams();
  const [company, setCompany] = useState<Company | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    Promise.all([api.company(companyId), api.projects(companyId)])
      .then(([c, p]) => { setCompany(c); setProjects(p); }, (e) => setError(errorText(e)))
      .finally(() => setLoaded(true));
  }, [companyId]);

  if (!loaded) return <p className="text-muted">Loading…</p>;
  if (!company) return <p>{error ?? "That company doesn't exist or you aren't in it."} <Link to="/">Back to your projects</Link></p>;

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1>{setup ? 'Activity setup' : 'Company activity'}</h1>
        <p ref={setSlot} className="page-sub empty:hidden" />
      </div>
      {/* The log's own section is the page's main one: its summary sits under the heading. */}
      <PageHead.Provider value={{ title: 'Activity', slot }}>
        {company.is_admin
          ? <ActivityLog companyId={companyId} projects={projects} setup={setup} setupPath={`/companies/${companyId}/activity/setup`} />
          : <p>Only company admins can see the activity log.</p>}
      </PageHead.Provider>
    </section>
  );
}
