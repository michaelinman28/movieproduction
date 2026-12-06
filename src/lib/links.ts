/**
 * Where each kind of item lives: its home page, opened with the item selected and its
 * form open. Anywhere else an item is shown (a scene on a shoot day, a location on a
 * task, a person on a call sheet), it links here. The home page reads ?open=<id> with
 * useOpenFromLink (src/lib/reveal.ts).
 */
const open = (id: string) => `?open=${encodeURIComponent(id)}`;

export const itemPath = {
  task: (projectId: string, id: string) => `/projects/${projectId}/tasks${open(id)}`,
  scene: (projectId: string, id: string) => `/projects/${projectId}/scenes${open(id)}`,
  character: (projectId: string, id: string) => `/projects/${projectId}/characters${open(id)}`,
  element: (projectId: string, id: string) => `/projects/${projectId}/elements${open(id)}`,
  shootDay: (projectId: string, id: string) => `/projects/${projectId}/shoot-days${open(id)}`,
  /** A shoot day's own page: its details, schedule and calls (Edit day). */
  /** A shoot day's one form, on Shoot days (the old /shoot-day/<id> page redirects there). */
  shootDayPage: (projectId: string, id: string) => `/projects/${projectId}/shoot-days${open(id)}`,
  callSheet: (projectId: string, dayId: string) => `/projects/${projectId}/shoot-days/${dayId}`,
  location: (projectId: string, id: string) => `/projects/${projectId}/locations${open(id)}`,
  /** A line of the project's script (the current draft), scrolled to and flashed. */
  scriptLine: (projectId: string, lineId: string) => `/projects/${projectId}/script?line=${encodeURIComponent(lineId)}`,
  /**
   * A budget category, account or line: its row in the project's Budget detail (only for
   * people who can read the budget). A line is in one version, which the page switches to.
   */
  budget: (projectId: string, id: string, versionId?: string) =>
    `/projects/${projectId}/budget${open(id)}${versionId ? `&version=${encodeURIComponent(versionId)}` : ''}`,
  /** An account's row in the Budget page's cost report (a budget alert opens it). */
  costReport: (projectId: string, accountId: string) => `/projects/${projectId}/cost-report?report=${encodeURIComponent(accountId)}`,
  /**
   * The Budget detail table filtered to an account (its row and lines), with the account,
   * or a line in it (by its key, in whichever version is showing), selected. From an expense.
   * `full`: open it in full screen (as the expenses table is).
   */
  budgetFor: (projectId: string, accountId: string, lineKey?: string | null, full = false) =>
    `/projects/${projectId}/budget?account=${encodeURIComponent(accountId)}${lineKey ? `&line=${encodeURIComponent(lineKey)}` : ''}&full=${full ? 1 : 0}`,
  /** An expense: its form on the project's Spending page (budget managers and viewers, and whoever submitted it). */
  expense: (projectId: string, id: string) => `/projects/${projectId}/spending${open(id)}`,
  /**
   * The approved and paid expenses that make up a budget row's Actual: those on a category
   * or account (and the accounts in a category), or tagged to some of its lines. `name` is
   * what the Spending page says it's showing. `full`: open it in full screen (as the budget table is).
   */
  actual: (projectId: string, accountId: string, name: string, lineKeys?: string[], full = false) =>
    `/projects/${projectId}/spending?actual=${encodeURIComponent(accountId)}${lineKeys?.length ? `&lines=${lineKeys.map(encodeURIComponent).join(',')}` : ''}&name=${encodeURIComponent(name)}&full=${full ? 1 : 0}`,
  /**
   * A new expense for a budget row: the Spending page opens its Add expense form filled in
   * (nothing is saved until Save). `left`: what's left on the row, shown beside Amount.
   * `full`: the budget is in full screen, so Spending opens full screen with a new row
   * filled in from it instead (a table saves as you go), ready to type the amount.
   * `po`: a purchase order it pays (from the PO's form).
   */
  newExpense: (projectId: string, p: { account?: string | null; line?: string | null; description?: string; paidTo?: string | null; left?: number | null; name?: string; po?: string; float?: string }, full = false) => {
    const q = new URLSearchParams({ add: '1' });
    if (p.account) q.set('account', p.account);
    if (p.po) q.set('forpo', p.po);
    if (p.float) q.set('forfloat', p.float);
    if (p.line) q.set('line', p.line);
    if (p.description) q.set('desc', p.description);
    if (p.paidTo) q.set('paid', p.paidTo);
    if (p.left != null) q.set('left', String(Math.round(p.left * 100) / 100));
    if (p.name) q.set('name', p.name);
    return `/projects/${projectId}/spending?${q.toString()}&full=${full ? 1 : 0}`;
  },
  /**
   * A purchase order: its form in Purchase orders on the project's Spending page, or (`full`,
   * from a full screen table) its row highlighted in the purchase orders' full screen.
   */
  /** A petty cash float: its form under Petty cash on the project's Spending page. */
  pettyCash: (projectId: string, id: string) => `/projects/${projectId}/spending?float=${encodeURIComponent(id)}`,
  /** A funding source: its form on the project's Money in page. */
  funding: (projectId: string, id: string) => `/projects/${projectId}/money-in?source=${encodeURIComponent(id)}`,
  purchaseOrder: (projectId: string, id: string, full = false) => `/projects/${projectId}/spending?po=${encodeURIComponent(id)}&pofull=${full ? 1 : 0}`,
  /**
   * The approved purchase orders that make up a budget row's Committed: on a category or
   * account (and the accounts in a category), or tagged to some of its lines.
   */
  committed: (projectId: string, accountId: string, name: string, lineKeys?: string[], full = false) =>
    `/projects/${projectId}/spending?committed=${encodeURIComponent(accountId)}${lineKeys?.length ? `&lines=${lineKeys.map(encodeURIComponent).join(',')}` : ''}&name=${encodeURIComponent(name)}&pofull=${full ? 1 : 0}`,
  /** A vendor: its form on the company's Vendors page (people with budget access). */
  vendor: (companyId: string, id: string) => `/companies/${companyId}/vendors${open(id)}`,
  /** A journal entry: its form on the project's Journal page (only if the person may read it). */
  journal: (projectId: string, id: string) => `/projects/${projectId}/journal${open(id)}`,
  /** A person on a project: their line on the project's Team page (which links on to the company's People). */
  teamMember: (projectId: string, userId: string) => `/projects/${projectId}/team${open(userId)}`,
  /** A person in the company: their form on the company's People list. */
  person: (companyId: string, userId: string) => `/companies/${companyId}${open(userId)}`,
  /** A project type: its form in the Project types list on the company page. */
  projectType: (companyId: string, id: string) => `/companies/${companyId}${open(id)}`,
  /** A task category or tag: its form on the company's task settings page. */
  taskSetting: (companyId: string, id: string) => `/companies/${companyId}/task-settings${open(id)}`,
};
