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
  callSheet: (projectId: string, dayId: string) => `/projects/${projectId}/shoot-days/${dayId}`,
  location: (projectId: string, id: string) => `/projects/${projectId}/locations${open(id)}`,
  /**
   * A budget category, account or line: its row in the project's Budget detail (only for
   * people who can read the budget). A line is in one version, which the page switches to.
   */
  budget: (projectId: string, id: string, versionId?: string) =>
    `/projects/${projectId}/budget${open(id)}${versionId ? `&version=${encodeURIComponent(versionId)}` : ''}`,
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
