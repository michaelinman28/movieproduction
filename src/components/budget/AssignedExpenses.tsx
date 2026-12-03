import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Section } from '../Section';
import { api, DATA_CHANGED, type Expense, type Spending } from '../../lib/api';
import { EXPENSE_STATUSES, money } from '../../lib/budgetMath';
import { displayName, errorText, labelOf, shortDate } from '../../lib/format';
import { itemPath } from '../../lib/links';
import type { ProjectMember } from '../../lib/api';

/**
 * The expenses coded to a budget category or account (and a category's accounts), or
 * tagged to a line, in its form on the Budget page. Like History: starts closed, loads
 * when opened, and reloads while open whenever a change is saved. Each links to its form
 * on the Spending page; approved and paid ones are what make up the Actual.
 */
export function AssignedExpenses({ projectId, accountId, childIds = [], lineKeys, name, team, addExpense }: {
  projectId: string;
  accountId: string;
  /** A category's accounts, whose expenses count in it too. */
  childIds?: string[];
  /** For a line: the keys of the lines its expenses are tagged to (a group's lines). */
  lineKeys?: string[];
  /** What the row is called, for the Spending link. */
  name: string;
  team: ProjectMember[];
  /** Link to the Spending page's Add expense form, filled in from this row (budget managers). */
  addExpense?: string;
}) {
  return (
    <Section id="budget.assigned-expenses" title="Assigned expenses" level="h4" startClosed>
      {addExpense && <div className="mb-2"><Link className="btn btn-secondary no-underline" to={addExpense}>Add expense</Link></div>}
      <ExpenseList projectId={projectId} accountId={accountId} childIds={childIds} lineKeys={lineKeys} name={name} team={team} />
    </Section>
  );
}

const counts = (e: Expense) => e.status === 'approved' || e.status === 'paid';

function ExpenseList({ projectId, accountId, childIds, lineKeys, name, team }: {
  projectId: string; accountId: string; childIds: string[]; lineKeys?: string[]; name: string; team: ProjectMember[];
}) {
  const [data, setData] = useState<Spending | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(0);
  useEffect(() => {
    const bump = () => setSaved((n) => n + 1);
    window.addEventListener(DATA_CHANGED, bump);
    return () => window.removeEventListener(DATA_CHANGED, bump);
  }, []);
  useEffect(() => {
    let live = true;
    api.spending(projectId).then((d) => { if (live) { setData(d); setError(null); } }, (e) => live && setError(errorText(e)));
    return () => { live = false; };
  }, [projectId, saved]);

  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="text-muted">Loading…</p>;
  const mine = data.expenses
    .filter((e) => (lineKeys ? !!e.line_key && lineKeys.includes(e.line_key) : !!e.account_id && (e.account_id === accountId || childIds.includes(e.account_id))))
    .sort((a, b) => b.spent_on.localeCompare(a.spent_on));
  if (!mine.length) {
    return <p className="hint">{lineKeys ? 'No expenses are tagged to this line yet.' : 'No expenses are coded here yet.'} Add them on the <Link to={`/projects/${projectId}/spending`}>Spending</Link> page.</p>;
  }
  const vendor = new Map(data.vendors.map((v) => [v.id, v.name]));
  const person = new Map(team.map((m) => [m.user_id, displayName(m.profile)]));
  const inActual = mine.filter(counts);
  const total = inActual.reduce((s, e) => s + Number(e.amount), 0);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm">
        {inActual.length} of {mine.length} {mine.length === 1 ? 'expense' : 'expenses'} approved or paid, {money(total)} in the Actual.{' '}
        {inActual.length > 0 && <Link to={itemPath.actual(projectId, accountId, name, lineKeys)}>See them in the Spending table</Link>}
      </p>
      <ul className="section-scroll m-0 flex list-none flex-col gap-2 p-0">
        {mine.map((e) => {
          const paidTo = e.vendor_id ? vendor.get(e.vendor_id) : e.person_id ? person.get(e.person_id) : null;
          return (
            <li key={e.id} className="flex flex-col gap-0.5 border-b border-line pb-2 last:border-b-0">
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm">
                <Link className="min-w-0 break-words font-semibold" to={itemPath.expense(projectId, e.id)}>{e.description}</Link>
                <span className={`ml-auto ${counts(e) ? 'font-semibold' : 'text-muted'} ${e.status === 'rejected' ? 'line-through' : ''}`}>{money(Number(e.amount))}</span>
              </span>
              <span className="text-xs text-muted">
                {shortDate(e.spent_on)} · {labelOf(EXPENSE_STATUSES, e.status)}{counts(e) ? '' : ' (not in the Actual)'}{paidTo ? ` · ${paidTo}` : ''}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
