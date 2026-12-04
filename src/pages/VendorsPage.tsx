import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Vendors } from '../components/budget/Vendors';
import { api, type Company, type Vendor } from '../lib/api';
import { errorText } from '../lib/format';

/**
 * The company's vendors: who gets paid (rental houses, stores, caterers), shared by every
 * project. People with budget access on any of its projects see it; budget managers change it.
 */
export function VendorsPage() {
  const { companyId = '' } = useParams();
  const [company, setCompany] = useState<Company | null>(null);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [c, v] = await Promise.all([api.company(companyId), api.vendors(companyId)]);
      setCompany(c);
      setVendors(v);
    } catch (e) { setError(errorText(e)); }
  }, [companyId]);
  useEffect(() => { void load(); }, [load]);

  if (!company) return error ? <p className="error">{error}</p> : <p className="text-muted">Loading…</p>;
  const level = company.budget_level ?? null;
  return (
    <section className="flex flex-col gap-6" data-page-label="Vendors">
      <p className="text-sm text-muted">
        <Link to="/">Your projects</Link> / <Link to={`/companies/${companyId}`}>{company.name}</Link> / Vendors
      </p>
      <header>
        <h1>Vendors</h1>
        <p className="mt-1 text-muted">
          Who gets paid: rental houses, stores, caterers. The list is shared by every project in {company.name}, for expenses and purchase orders. People on a project's team are picked as themselves, not as vendors.
        </p>
      </header>
      {error && <p className="error">{error}</p>}
      {!level
        ? <p className="hint">Vendors are for company admins and people given budget access on one of {company.name}'s projects, while budgeting is on.</p>
        : <Vendors companyId={companyId} vendors={vendors} isManager={level === 'manager'} isAdmin={company.is_admin} reload={load} />}
    </section>
  );
}
