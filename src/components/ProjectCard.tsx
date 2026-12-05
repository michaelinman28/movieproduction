import { Link } from 'react-router-dom';
import type { Project } from '../lib/api';
import { dateRange, statusLabel } from '../lib/format';

// Each project gets one of these banner colours, the same every time (from its id).
const BANNERS = ['#1b6d3c', '#1f5fa8', '#b5531c', '#6a4c9c', '#8a6d00', '#00796b', '#a33a6b'];
const bannerOf = (id: string) => BANNERS[[...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % BANNERS.length];

/**
 * A project as a card (Home and the company page): a coloured banner with the name over a
 * clapperboard stripe, its type and status, and when it runs.
 */
export function ProjectCard({ project: p, typeName, resting = false }: { project: Project; typeName?: string; resting?: boolean }) {
  return (
    <Link to={`/projects/${p.id}`} className={`project-card no-underline ${resting ? 'opacity-75' : ''}`} style={{ ['--banner' as string]: bannerOf(p.id) }}>
      <span className="banner"><b>{p.name}</b></span>
      <span className="body">
        <span className="flex flex-wrap gap-2">
          {typeName && <span className="chip-status">{typeName}</span>}
          <span className="chip-status ok">{statusLabel(p.status)}</span>
        </span>
        {p.start_date && <span className="text-sm text-muted">{dateRange(p.start_date, p.end_date)}</span>}
        {p.logline && <span className="line-clamp-2 text-sm text-muted">{p.logline}</span>}
      </span>
    </Link>
  );
}
