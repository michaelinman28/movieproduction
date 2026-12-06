import { useEffect } from 'react';
import { Outlet, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { setShellNav } from '../lib/shellNav';

/**
 * The company's pages (projects and people, roles, task settings, vendors, company activity)
 * share this frame: the app shell lists them in its drawer and rail while one is open.
 */
export function CompanyShell() {
  const { companyId = '' } = useParams();
  useEffect(() => {
    let live = true;
    api.company(companyId).then((c) => {
      if (!live) return;
      const base = `/companies/${c.id}`;
      setShellNav({
        title: c.name, companyName: c.name, hubs: [],
        company: [
          { to: base, end: true, icon: 'business', label: 'Projects and people' },
          { to: `${base}/roles`, icon: 'badge', label: 'Roles' },
          { to: `${base}/task-settings`, icon: 'tune', label: 'Task settings' },
          ...(c.budgeting_enabled && c.budget_level ? [{ to: `${base}/vendors`, icon: 'storefront' as const, label: 'Vendors' }] : []),
          ...(c.is_admin ? [{ to: `${base}/activity`, icon: 'manage_history' as const, label: 'Company activity' }] : []),
        ],
      });
    }).catch(() => {});
    return () => { live = false; setShellNav(null); };
  }, [companyId]);
  return <Outlet />;
}
