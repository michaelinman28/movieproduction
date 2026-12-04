import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, type Company, type Project } from '../lib/api';
import { dateRange, errorText, statusLabel } from '../lib/format';
import { recentProjects } from '../lib/recent';
import { helpUrl } from '../components/HelpLink';

/** Projects that are over or paused sort after the ones being made. */
const RESTING = new Set(['released', 'on_hold', 'cancelled']);

interface CompanyProjects { company: Company; projects: Project[] }

/**
 * Home: the projects you're on, so the work is one tap away. The project you opened last
 * comes first (on this device), then the rest of each company's projects as cards, with a
 * link to each company's page. Someone in no company yet gets a short welcome with the
 * two ways in. Starting a new company is at the bottom: most people join one, few start one.
 */
export function Home() {
  const navigate = useNavigate();
  const [data, setData] = useState<CompanyProjects[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const companies = await api.companies();
        const lists = await Promise.all(companies.map((c) => api.projects(c.id).catch(() => [] as Project[])));
        if (live) setData(companies.map((company, i) => ({ company, projects: lists[i] })));
      } catch (e) { if (live) setError(errorText(e)); }
    })();
    return () => { live = false; };
  }, []);

  async function createCompany(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const c = await api.createCompany({ name: name.trim() });
      // The new company opens with its details form, to add a description.
      navigate(`/companies/${c.id}`, { state: { created: true } });
    } catch (err) { setError(errorText(err)); setBusy(false); }
  }

  const startForm = (
    <form className="form-row" onSubmit={createCompany}>
      <label className="label">
        <span>Company name</span>
        <input className="field" placeholder="e.g. Lost Drone Films" value={name} onChange={(e) => setName(e.target.value)} required autoFocus={starting} />
      </label>
      <button type="submit" className="btn shrink-0 sm:self-end" disabled={busy}>Create company</button>
    </form>
  );

  if (!data) return <section className="flex flex-col gap-5"><h1>Your projects</h1>{error ? <p className="error">{error}</p> : <p className="text-muted">Loading…</p>}</section>;

  // No company yet: say what happens next, both ways.
  if (!data.length)
    return (
      <section className="mx-auto flex w-full max-w-2xl flex-col gap-5">
        <h1>Welcome to Movie Production</h1>
        {error && <p className="error">{error}</p>}
        <div className="card">
          <h2 className="text-lg font-semibold">Joining a production?</h2>
          <p>
            Ask the producer or production manager to add you with the email you signed up with. Your projects show here as soon as they do.
            Meanwhile, add your phone number on <Link to="/profile">your profile</Link> so the team can reach you.
          </p>
          <p className="hint"><a href={helpUrl('getting-started/joining-a-production')} target="_blank" rel="noopener">How joining works</a></p>
        </div>
        <div className="card">
          <h2 className="text-lg font-semibold">Running a production?</h2>
          <p>Start your company. You become its admin, then add projects and invite your team.</p>
          {startForm}
          <p className="hint"><a href={helpUrl('getting-started/quick-start-producers')} target="_blank" rel="noopener">Quick start for producers</a></p>
        </div>
      </section>
    );

  const recent = recentProjects();
  const rank = (p: Project) => {
    const r = recent.indexOf(p.id);
    return (RESTING.has(p.status) ? 1000 : 0) + (r < 0 ? 100 : r);
  };
  const all = data.flatMap((d) => d.projects);
  const last = all.find((p) => p.id === recent[0] && !RESTING.has(p.status));

  return (
    <section className="flex flex-col gap-6">
      <h1>Your projects</h1>
      {error && <p className="error">{error}</p>}
      {last && (
        <Link to={`/projects/${last.id}`} className="card flex-row items-center gap-4 border-accent no-underline hover:bg-accent-soft">
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm text-muted">Pick up where you left off</span>
            <span className="truncate text-xl font-bold text-fg">{last.name}</span>
          </span>
          <span aria-hidden="true" className="text-2xl text-accent">›</span>
        </Link>
      )}
      {data.map(({ company, projects }) => (
        <div key={company.id} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <h2 className="text-lg font-semibold">{company.name}</h2>
            <Link to={`/companies/${company.id}`} className="inline-flex min-h-11 items-center text-sm">
              {company.is_admin ? 'Company page: projects, people and settings ›' : 'Company page ›'}
            </Link>
          </div>
          {projects.length ? (
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {[...projects].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)).map((p) => (
                <li key={p.id}>
                  <Link to={`/projects/${p.id}`}
                    className={`card h-full flex-row items-center gap-3 no-underline hover:bg-accent-soft ${RESTING.has(p.status) ? 'opacity-75' : ''}`}>
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="font-semibold text-fg">{p.name}</span>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                        <span className="rounded-full bg-line px-2 py-0.5 text-xs text-fg">{statusLabel(p.status)}</span>
                        {p.start_date && <span>{dateRange(p.start_date, p.end_date)}</span>}
                      </span>
                      {p.logline && <span className="line-clamp-2 text-sm text-muted">{p.logline}</span>}
                    </span>
                    <span aria-hidden="true" className="text-xl text-muted">›</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">
              {company.is_admin
                ? <>No projects yet. <Link to={`/companies/${company.id}`}>Create the first one on the company page</Link>.</>
                : "You aren't on any of this company's projects yet. An admin adds you to the ones you work on."}
            </p>
          )}
        </div>
      ))}
      <div className="flex flex-col gap-3 border-t border-line pt-4">
        {starting ? startForm : (
          <button type="button" className="btn-link self-start" onClick={() => setStarting(true)}>+ Start another production company</button>
        )}
      </div>
    </section>
  );
}
