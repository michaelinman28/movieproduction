// Client for the Movie Production API (supabase/functions/api). The app reads and
// writes all data through the API; Supabase is used here only to keep the user
// signed in and supply their access token.
import { supabase } from './supabase';
import type { CastingStatus, CharacterKind, ElementStatus, SceneBreakdown, SceneIntExt, SceneStatus, SceneTime } from './format';
import type { DayPart, ProjectStatus, Role, Task as TaskRow, TaskPriority, TaskStatus } from './database.types';

const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || 'http://localhost:8787';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

/** Reads give up after 30 seconds, saves after 2 minutes (a big script import takes a while). */
const TIMEOUT_MS = { read: 30_000, write: 120_000 };

async function send(method: string, path: string, body: unknown, token: string | undefined): Promise<Response> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), method === 'GET' ? TIMEOUT_MS.read : TIMEOUT_MS.write);
  try {
    return await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const done = method === 'GET' ? null : startWork(method === 'DELETE' ? 'delete' : path === '/emails' ? 'send' : 'save');
  let res: Response;
  try {
    try {
      res = await send(method, path, body, data.session?.access_token);
    } catch (e) {
      // A dropped connection (patchy Wi-Fi on set): try a read once more. Saves aren't
      // repeated, since the first one may have gone through.
      if (method !== 'GET') throw e;
      await new Promise((r) => setTimeout(r, 1000));
      res = await send(method, path, body, data.session?.access_token);
    }
    // The access token ran out (e.g. the iPad slept): get a fresh one and try once more.
    if (res.status === 401 && data.session) {
      const fresh = await supabase.auth.refreshSession();
      if (fresh.data.session) res = await send(method, path, body, fresh.data.session.access_token);
    }
  } catch (e) {
    done?.(false);
    const timedOut = e instanceof DOMException && e.name === 'AbortError';
    throw new ApiError(timedOut
      ? 'The server took too long to answer. Check your connection and try again.'
      : import.meta.env.DEV ? `Can't reach the API at ${BASE}. Is it running?` : 'Can\'t reach the server. Check your connection and try again.', 0);
  }
  if (res.ok && method !== 'GET') announceChange(path);
  if (res.status === 204) { done?.(true); return undefined as T; }
  const json = await res.json().catch(() => ({}));
  done?.(res.ok);
  if (!res.ok) throw new ApiError(json.error ?? `Request failed (${res.status})`, res.status);
  return json as T;
}

/**
 * Saves and deletes in progress, for the app-wide "Saving…" status (`SaveStatus`).
 * Every change goes through `call()`, so every page gets it without doing anything.
 */
export type WorkKind = 'save' | 'delete' | 'refresh' | 'send';
export interface WorkState { saving: number; deleting: number; refreshing: number; sending: number; /** How the last piece of work ended, and when. */ last: { ok: boolean; kind: WorkKind; at: number } | null }
let work: WorkState = { saving: 0, deleting: 0, refreshing: 0, sending: 0, last: null };
const workListeners = new Set<(w: WorkState) => void>();
function setWork(next: WorkState) {
  work = next;
  workListeners.forEach((f) => f(work));
}
function startWork(kind: WorkKind): (ok: boolean) => void {
  const key = kind === 'delete' ? 'deleting' : kind === 'refresh' ? 'refreshing' : kind === 'send' ? 'sending' : 'saving';
  setWork({ ...work, [key]: work[key] + 1 });
  let ended = false;
  return (ok) => {
    if (ended) return;
    ended = true;
    setWork({ ...work, [key]: Math.max(0, work[key] - 1), last: { ok, kind, at: Date.now() } });
  };
}
/** Shows "Refreshing…" in the app-wide status while `fn` reloads a page's data (a Refresh button). */
export async function refreshing<T>(fn: () => Promise<T>): Promise<T> {
  const done = startWork('refresh');
  try { const r = await fn(); done(true); return r; } catch (e) { done(false); throw e; }
}
export function watchWork(f: (w: WorkState) => void): () => void {
  workListeners.add(f);
  f(work);
  return () => { workListeners.delete(f); };
}

/** Fired on window after any change the API accepts (a save, add, delete…), e.g. so an open History reloads.
 * The event's `detail` is the API path that changed (e.g. `/me`). */
export const DATA_CHANGED = 'mp:data-changed';
function announceChange(path: string) {
  window.dispatchEvent(new CustomEvent(DATA_CHANGED, { detail: path }));
}

export interface Profile { id: string; full_name: string | null; nickname: string | null; email: string | null; phone: string | null; has_account: boolean; /** When someone without an account was last sent an invite from the app. */ invited_at?: string | null }
/** Your own profile, with your own settings. */
export type AlertGroup = 'mentioned' | 'task_assigned' | 'journal_shared' | 'expenses' | 'budget' | 'call_reminder';
export interface MyProfile extends Profile { /** Whether your alerts also come to you by email. */ email_alerts: boolean; /** The kinds of alert turned off. */ alert_mutes?: AlertGroup[] }
/** An email the app sends itself (plain text), to people on your projects. */
export interface EmailMessage { to: string[]; subject: string; text: string }
export interface EmailResult { sent: number; failed: { to: string[]; error: string }[] }
/** The outcome of adding someone: 'invited' means they have no account yet and join when they sign up with that email. */
export interface AddPersonResult { user_id: string; result: 'added' | 'already_member' | 'invited' }
/** An extra email address or phone number for someone, e.g. a work email. */
export interface PersonContact { id: string; user_id: string; kind: 'email' | 'phone'; value: string; label: string | null; created_by: string | null; created_at: string }
export interface Company { id: string; name: string; description: string | null; created_by: string; created_at: string; is_admin: boolean; /** The name its emails come from ("<sender> via <this>"). */ email_from_name?: string | null; /** Where replies to its emails go. */ email_reply_to?: string | null; /** Whether the company uses budgeting (projects then turn it on). */ budgeting_enabled?: boolean;
  /** Whether the company uses script import (projects then turn it on). */ script_enabled?: boolean;
  /** One company: your highest budget access on any of its projects (admins: manager); null for none. */
  budget_level?: BudgetLevel | null }
export interface RoleWithUsage extends Role { is_custom: boolean; people: number }
export type RoleInput = { name?: string; department?: string | null; description?: string | null };
export interface CompanyMember { user_id: string; is_admin: boolean; title: string | null; joined_at: string; profile: Profile; role_ids: string[] }
/** How the call sheet prints: the modern design, a compact one-page sheet, or both (each prints on its own). */
export type CallSheetLayout = 'modern' | 'one_page' | 'both';
export interface Project {
  id: string; company_id: string; name: string; logline: string | null; description: string | null;
  status: ProjectStatus; start_date: string | null; end_date: string | null;
  /** One of the company's project types (Short, Feature, Commercial…), or none. */
  project_type_id?: string | null;
  /** Missing until the database has it: treat as modern. */
  call_sheet_layout?: CallSheetLayout;
  /** Show phone numbers on all call sheets (My call gains key contacts; the shared link always shows them). */
  call_sheet_phones?: boolean;
  /** Whether the project uses budgeting (only while its company does too). */
  budgeting_enabled?: boolean;
  /** Whether the project uses script import (only while its company does too). */
  script_enabled?: boolean;
  created_by: string; created_at: string;
}
/** The caller on a project: crew (an admin, or a role outside Cast), cast (plays a character, has a Cast role, or no roles), or both. Cast only see their own call. */
export type ProjectView = 'crew' | 'cast' | 'both';
export interface ProjectDetail extends Project {
  company: { id: string; name: string; budgeting_enabled?: boolean; script_enabled?: boolean }; can_manage: boolean; view: ProjectView;
  /** The caller's access to the budget; null when they have none or budgeting is off. */
  budget_level?: BudgetLevel | null;
}
export interface ProjectMember {
  user_id: string; joined_at: string; profile: Profile; role_ids: string[];
  /** Dietary needs on this project (for catering and the call sheet); dietary_allergy shows it as an allergy. */
  dietary: string | null; dietary_allergy: boolean;
}
export type ProjectInput = Partial<Pick<Project, 'name' | 'logline' | 'description' | 'status' | 'project_type_id' | 'start_date' | 'end_date' | 'call_sheet_layout' | 'call_sheet_phones' | 'budgeting_enabled' | 'script_enabled'>>;

export type { DayPart, TaskPriority, TaskStatus };
export interface Task extends TaskRow { tag_ids: string[] }
/** A kind of project (Short, Feature…), from the company's list that admins manage. */
export interface ProjectPhase { id: string; project_id: string; name: string; start_date: string; end_date: string; sort_order: number; created_at: string }
export type ProjectPhaseInput = { name: string; start_date: string; end_date: string; sort_order?: number };
export interface ProjectType { id: string; company_id: string; name: string; sort_order: number; projects: number }
export interface TaskCategory { id: string; company_id: string; name: string; sort_order: number; tasks: number }
export interface TaskTag { id: string; company_id: string; name: string; tasks: number; /** How many journal entries use it. */ entries?: number }
export type TaskInput = Partial<Pick<Task, 'title' | 'description' | 'status' | 'priority' | 'assignee_id' | 'start_date' | 'start_part' | 'start_time' | 'due_date' | 'due_part' | 'due_time' | 'parent_id' | 'sort_order' | 'category_id' | 'tag_ids' | 'location_id'>>;

/** Who sees a journal entry: private (its author and anyone in shared_with) or public (everyone on the project). */
export type JournalVisibility = 'private' | 'public';
export interface JournalEntry {
  id: string; project_id: string; author_id: string; author: Profile;
  title: string | null;
  /** Formatted text as HTML, from the journal editor. Mentions are <span data-type="mention" data-id="kind:id">. */
  body: string;
  visibility: JournalVisibility; entry_date: string; tag_ids: string[]; shared_with: string[];
  created_at: string; updated_at: string;
}
export type JournalEntryInput = Partial<Pick<JournalEntry, 'title' | 'body' | 'visibility' | 'entry_date' | 'tag_ids' | 'shared_with'>>;

/** A budget account reached the warning level, the over level, or is projected to go over (budget managers). */
export type BudgetAlertKind = 'budget_warning' | 'budget_over' | 'budget_projected';
/** When budget managers get budget alerts: percent of an account's budget used (actual + committed). */
export interface BudgetAlertSettings { warn: number | null; over: number; projected: boolean }
/** One of your alerts: a journal entry someone shared with you, or a task given to you. */
export interface Alert {
  id: string; kind: 'journal_shared' | 'task_assigned' | 'mentioned' | 'expense_submitted' | 'expense_reviewed' | 'call_reminder' | BudgetAlertKind; project_id: string | null; project_name: string | null;
  item_id: string; item_label: string;
  /** What it opens: a journal entry, or the item a note is on (person: the team member a team note is about). */
  open?: { kind: 'journal' | 'task' | 'scene' | 'character' | 'element' | 'shoot_day' | 'person' | 'budget' | 'expense' | 'purchase_order' | 'petty_cash' | 'funding'; id: string };
  /** For expense alerts: the expense's status now. */
  expense_status?: ExpenseStatus;
  /** For budget alerts: the account's figures now and the project's alert levels (percent). */
  budget?: { budget: number; actual: number; committed: number; projected: number; warn: number | null; over: number };
  actor: { id: string | null; name: string | null };
  created_at: string; read_at: string | null;
}

// ---- Budgeting ----
export type BudgetLevel = 'manager' | 'viewer' | 'submitter';
export type BudgetTemplateKey = 'feature' | 'indie' | 'commercial' | 'blank';
export interface BudgetTemplateInfo { key: BudgetTemplateKey; name: string; description: string }
export interface BudgetSection { id: string; project_id: string; name: string; sort_order: number }
/** A category (section_id set, no parent) or an account (parent_id = its category). */
export interface BudgetAccount {
  id: string; project_id: string; section_id: string | null; parent_id: string | null;
  number: string | null; name: string; sort_order: number; quick_actual: number | null; notes: string | null;
  /** Estimate to complete on the cost report; null = automatic. */
  to_complete?: number | null;
  /** Lines in every version (from the project budget); it deletes only with none and no actual. */
  line_count?: number;
  /** What approved and paid expenses add to its Actual (from the project budget). */
  spent?: number;
  /** Expenses coded to it, any status (from the project budget); it deletes only with none. */
  expense_count?: number;
  /** What approved purchase orders coded to it still have open (from the project budget). */
  committed?: number;
  /** Purchase orders coded to it, any status; it deletes only with none. */
  po_count?: number;
}
export type BudgetAccountInput = Partial<Pick<BudgetAccount, 'section_id' | 'parent_id' | 'number' | 'name' | 'sort_order' | 'quick_actual' | 'notes' | 'to_complete'>>;
export type BudgetStatus = 'draft' | 'bid' | 'approved' | 'revised';
export interface BudgetVersion {
  id: string; project_id: string; name: string; status: BudgetStatus; is_baseline: boolean; locked: boolean;
  currency: string; estimate_date: string | null; notes: string | null; created_by: string | null; created_at: string; updated_at: string;
}
export type BudgetVersionInput = Partial<Pick<BudgetVersion, 'name' | 'status' | 'is_baseline' | 'locked' | 'currency' | 'estimate_date' | 'notes'>>;
export type BudgetPhase = 'development' | 'prep' | 'shoot' | 'wrap' | 'post' | 'delivery';
export interface BudgetLine {
  id: string; budget_id: string; project_id: string; account_id: string; parent_id: string | null;
  kind: 'detail' | 'group' | 'note'; description: string; amount: number; unit: string | null; x: number; rate: number;
  global_id: string | null; phase: BudgetPhase | null; notes: string | null; sort_order: number;
  /** The role this line pays for (who fills it comes from the project team). */
  role_id?: string | null;
  /** Who this line pays, when more than one person holds its role (blank: anyone in the role). */
  person_id?: string | null;
  /** The vendor this line pays, instead of a person in its role. */
  vendor_id?: string | null;
  /** What approved purchase orders tagged to this line still have open. */
  committed?: number;
  /** Kept by this line's copies in other versions; an expense names a line by it. */
  line_key?: string;
  /** Approved and paid expenses tagged to this line. */
  spent?: number;
}
export type BudgetLineInput = Partial<Pick<BudgetLine, 'account_id' | 'parent_id' | 'kind' | 'description' | 'amount' | 'unit' | 'x' | 'rate' | 'global_id' | 'phase' | 'notes' | 'sort_order' | 'role_id' | 'person_id' | 'vendor_id'>>;
export interface BudgetGlobal { id: string; budget_id: string; name: string; value: number; source: 'manual' | 'shoot_days'; sort_order: number }
export type BudgetGlobalInput = Partial<Pick<BudgetGlobal, 'name' | 'value' | 'source' | 'sort_order'>>;
export interface BudgetMarkup { id: string; budget_id: string; name: string; percent: number; section_ids: string[]; sort_order: number }
export type BudgetMarkupInput = Partial<Pick<BudgetMarkup, 'name' | 'percent' | 'section_ids' | 'sort_order'>>;
export interface ProjectBudget { level: BudgetLevel | null; shoot_days: number; sections: BudgetSection[]; accounts: BudgetAccount[]; versions: BudgetVersion[]; alerts?: BudgetAlertSettings }
export interface BudgetVersionDetail { version: BudgetVersion; lines: BudgetLine[]; globals: BudgetGlobal[]; markups: BudgetMarkup[] }
// ---- Spending ----
export type ExpenseStatus = 'submitted' | 'approved' | 'paid' | 'rejected';
export type ExpenseMethod = 'card' | 'cash' | 'check' | 'transfer' | 'app' | 'petty_cash' | 'other';
export interface Vendor {
  id: string; company_id: string; name: string; contact_name: string | null; email: string | null; phone: string | null;
  /** Where they are, and what they supply (e.g. Camera rental). */
  address?: string | null; supplies?: string | null;
  w9_collected: boolean; expense_count: number; created_at: string; updated_at: string;
}
export type VendorInput = Partial<Pick<Vendor, 'name' | 'contact_name' | 'email' | 'phone' | 'address' | 'supplies' | 'w9_collected'>>;
export interface Expense {
  id: string; project_id: string; account_id: string | null; spent_on: string; description: string; amount: number; tax: number | null;
  vendor_id: string | null; person_id: string | null; method: ExpenseMethod | null; status: ExpenseStatus; notes: string | null;
  /** The budget line it pays for (optional), in its account. */
  line_key?: string | null;
  /** A budget manager checked it isn't the same as another with its date, amount and payee. */
  not_duplicate?: boolean;
  /** The purchase order it pays (optional). */
  po_id?: string | null;
  /** The petty cash float it was paid from (optional); Paid by is then Petty cash. */
  float_id?: string | null;
  submitted_by: string | null; reviewed_by: string | null; reviewed_at: string | null; created_at: string; updated_at: string;
}
export type ExpenseInput = Partial<Pick<Expense, 'account_id' | 'spent_on' | 'description' | 'amount' | 'tax' | 'vendor_id' | 'person_id' | 'line_key' | 'method' | 'status' | 'notes' | 'not_duplicate' | 'po_id' | 'float_id'>>;
/** draft: requested, commits nothing; approved: counts as Committed; closed: done, the rest released; cancelled: never used. */
export type PurchaseOrderStatus = 'draft' | 'approved' | 'closed' | 'cancelled';
export interface PurchaseOrder {
  id: string; project_id: string; /** Shown as PO-001. */ number: number; vendor_id: string | null; account_id: string | null; line_key: string | null;
  description: string; amount: number; issued_on: string; status: PurchaseOrderStatus; notes: string | null;
  created_by: string | null; approved_by: string | null; approved_at: string | null; created_at: string; updated_at: string;
  /** Approved and paid expenses against it, and how many expenses name it. */
  billed?: number; expense_count?: number;
}
export type PurchaseOrderInput = Partial<Pick<PurchaseOrder, 'vendor_id' | 'account_id' | 'line_key' | 'description' | 'amount' | 'issued_on' | 'status' | 'notes'>>;
/** Cash handed to a float's holder (the first amount or a top-up), or handed back. */
export interface PettyCashMove {
  id: string; float_id: string; project_id: string; kind: 'given' | 'returned'; amount: number; moved_on: string; description: string | null;
  created_by: string | null; created_at: string;
}
export type PettyCashMoveInput = Partial<Pick<PettyCashMove, 'kind' | 'amount' | 'moved_on' | 'description'>>;
/** Petty cash held by one person. On hand = given − returned − receipts (not rejected). */
export interface PettyCashFloat {
  id: string; project_id: string; /** Shown as PC-01. */ number: number; holder_id: string | null; purpose: string; status: 'open' | 'closed'; notes: string | null;
  created_by: string | null; closed_at: string | null; created_at: string; updated_at: string;
  given: number; returned: number; spent: number; on_hand: number; receipt_count: number; moves: PettyCashMove[];
}
export type PettyCashFloatInput = Partial<Pick<PettyCashFloat, 'holder_id' | 'purpose' | 'status' | 'notes'>>;
/** A budget category or account by name only, to code an expense to. */
export interface ExpenseAccount { id: string; parent_id: string | null; number: string | null; name: string; sort_order: number }
/** A budget line by name only, to tag an expense to. current: in the baseline (or newest) version. */
export interface ExpenseLine { line_key: string; account_id: string; description: string; sort_order: number; current: boolean }
// ---- Money in (budgeting phase 3) ----
export type FundingKind = 'investor' | 'loan' | 'grant' | 'sponsor' | 'tax_credit' | 'presale' | 'crowdfunding' | 'own_money' | 'other';
export type FundingStatus = 'in_talks' | 'pledged' | 'signed' | 'declined';
export interface FundingPayment {
  id: string; source_id: string; project_id: string; amount: number;
  /** When it's due (null: no date yet). */
  expected_on: string | null;
  /** When it arrived (null: still expected). */
  received_on: string | null;
  description: string | null; created_by: string | null; created_at: string; updated_at: string;
}
export interface FundingPaymentInput { amount?: number; expected_on?: string | null; received_on?: string | null; description?: string | null }
export interface FundingSource {
  id: string; project_id: string; kind: FundingKind; name: string; status: FundingStatus; pledged: number;
  contact_name: string | null; contact_email: string | null; contact_phone: string | null;
  /** The terms, and anything else (takes @ mentions). */
  notes: string | null;
  created_by: string | null; created_at: string; updated_at: string;
  received: number; expected: number;
  /** Pledged but not set up as a payment yet. */
  unscheduled: number;
  next_expected: string | null;
  payments: FundingPayment[];
}
export interface FundingSourceInput {
  kind?: FundingKind; name?: string; status?: FundingStatus; pledged?: number;
  contact_name?: string | null; contact_email?: string | null; contact_phone?: string | null; notes?: string | null;
}
export type CashFlowKind = 'received' | 'expected' | 'unscheduled' | 'paid' | 'float_given' | 'float_returned' | 'earlier' | 'bills' | 'committed';
export interface CashFlowEntry { on_date: string | null; kind: CashFlowKind; amount: number }
/** Managers get every source; viewers only the flow (which never names a source). */
export interface MoneyIn { level: BudgetLevel | null; sources: FundingSource[]; flow: CashFlowEntry[] }

export interface Spending { level: BudgetLevel | null; expenses: Expense[]; accounts: ExpenseAccount[]; lines: ExpenseLine[]; vendors: Vendor[]; purchase_orders?: PurchaseOrder[]; floats?: PettyCashFloat[];
  /** Budget managers only: who has budget access (to pick who holds a float). */
  budget_people?: { user_id: string; level: BudgetLevel }[] }

export interface BudgetImportRow {
  category_number?: string | null; category_name?: string | null; number?: string | null; name: string; description?: string | null;
  amount?: number; unit?: string | null; x?: number; rate?: number; actual?: number | null; notes?: string | null;
}

export interface Location {
  id: string; project_id: string; name: string; description: string | null; address: string | null;
  contact_name: string | null; contact_email: string | null; contact_phone: string | null;
  status: LocationStatus; parking: string | null; nearest_hospital: string | null;
  created_by: string | null; created_at: string; updated_at: string; tasks: number;
}
export type LocationInput = Partial<Pick<Location, 'name' | 'description' | 'address' | 'contact_name' | 'contact_email' | 'contact_phone' | 'status' | 'parking' | 'nearest_hospital'>>;
/** considering (being scouted), confirmed (booked), or not_using (ruled out). */
export type LocationStatus = 'considering' | 'confirmed' | 'not_using';

export type { SceneBreakdown, SceneIntExt, SceneStatus, SceneTime } from './format';
export interface Scene {
  id: string; project_id: string; number: string; set_name: string | null; int_ext: SceneIntExt | null; time_of_day: SceneTime | null;
  /** Length in eighths of a page (11 = 1 3/8). */
  pages_eighths: number | null; synopsis: string | null; characters: string | null; needs: string | null;
  location_id: string | null; status: SceneStatus; sort_order: number;
  /** How far the script breakdown of the scene has got. */
  breakdown: SceneBreakdown;
  created_by: string | null; created_at: string; updated_at: string;
  shots: number; shots_done: number; est_minutes: number;
  /** The scene's characters, by cast number then name; `characters` holds their names. */
  character_ids: string[];
  /** The scene's elements (props, wardrobe…), by name. `needs` is a free note for anything else. */
  element_ids: string[];
}
export type SceneInput = Partial<Pick<Scene, 'number' | 'set_name' | 'int_ext' | 'time_of_day' | 'pages_eighths' | 'synopsis' | 'characters' | 'needs' | 'location_id' | 'status' | 'breakdown'>>;
export interface Shot {
  id: string; scene_id: string; project_id: string; sort_order: number; description: string;
  size: string | null; angle: string | null; movement: string | null; lens: string | null; equipment: string | null;
  est_minutes: number | null; done: boolean; notes: string | null;
  created_by: string | null; created_at: string; updated_at: string;
}
export type ShotInput = Partial<Pick<Shot, 'description' | 'size' | 'angle' | 'movement' | 'lens' | 'equipment' | 'est_minutes' | 'done' | 'notes'>>;

export type { CastingStatus, CharacterKind } from './format';
export interface Character {
  id: string; project_id: string; name: string; cast_number: number | null; kind: CharacterKind | null;
  description: string | null; age_range: string | null; gender: string | null; traits: string | null;
  casting_status: CastingStatus; actor_id: string | null; stand_in_id: string | null; double_id: string | null;
  continuity: string | null;
  created_by: string | null; created_at: string; updated_at: string;
  /** The scenes they're in, in scene order, with how they look in each. */
  scenes: { scene_id: string; look_note: string | null }[];
}
export type CharacterInput = Partial<Omit<Character, 'id' | 'project_id' | 'created_by' | 'created_at' | 'updated_at' | 'scenes'>>;

export type { ElementStatus } from './format';
/** Something a shoot needs (a prop, wardrobe, a vehicle…), stored once and linked to the scenes that use it. */
export interface Element {
  id: string; project_id: string; name: string; category_id: string | null; description: string | null;
  status: ElementStatus; owner_id: string | null; quantity: number | null;
  /** The one character it belongs to, and the one location it stays at, if any. */
  character_id: string | null; location_id: string | null; notes: string | null;
  created_by: string | null; created_at: string; updated_at: string;
  /** The scenes it's in, in scene order, with a note for each. */
  scenes: { scene_id: string; note: string | null }[];
}
export type ElementInput = Partial<Omit<Element, 'id' | 'project_id' | 'created_by' | 'created_at' | 'updated_at' | 'scenes'>>;
/** A draft of the project's script, read from a file (the file itself isn't kept). */
export type ScriptFormat = 'fdx' | 'fountain' | 'pdf' | 'docx' | 'text';
export type ScriptLineKind = 'heading' | 'action' | 'character' | 'dialogue' | 'parenthetical' | 'transition' | 'shot' | 'lyric' | 'centered';
/** Where a draft's import stands: checking scenes, confirming characters, or done. */
export type ScriptImportStep = 'scenes' | 'characters' | 'done';
export interface ScriptVersion {
  id: string; project_id: string; label: string; format: ScriptFormat; file_name: string | null; page_count: number | null;
  /** Its revision color (White, Blue, Pink…), or null for drafts from before colors. */
  color: ScriptColor | null;
  import_step: ScriptImportStep; is_current: boolean; created_by: string | null; created_at: string; updated_at: string;
}
export type ScriptColor = 'white' | 'blue' | 'pink' | 'yellow' | 'green' | 'goldenrod' | 'buff' | 'salmon' | 'cherry';
export interface ScriptLine {
  id: string; seq: number; kind: ScriptLineKind; text: string; page: number | null; page_y: number | null;
  /** Headings: the number written in the script, and the scene it made or matched. */
  scene_number: string | null; scene_id: string | null;
  /** Character lines: the character who speaks. */
  character_id: string | null;
  /** New or changed since the draft before: an asterisk in the margin. */
  revised: boolean;
}
export interface ScriptSceneInput {
  line_id: string; scene_id: string | null; number: string; set_name: string | null;
  int_ext: SceneIntExt | null; time_of_day: SceneTime | null; pages_eighths: number | null;
}
export interface ScriptCharacterInput { cue: string; character_id: string | null; name?: string | null; kind?: CharacterKind | null }
export interface ScriptApplyResult { added: number; matched: number; links?: number; omitted?: number }
/** A scene the new draft drops: marked Omitted, kept at this place in the order. */
export interface ScriptOmit { scene_id: string; sort_order: number }
export interface ElementCategory { id: string; company_id: string; name: string; sort_order: number; elements: number;
  /** Its highlight color in the script, #rrggbb. */
  color: string }
export type ScriptTagKind = 'character' | 'location' | 'element';
/** Highlighted words in the script, marking a character, location or element in a scene. */
export interface ScriptTag {
  id: string; version_id: string; project_id: string; scene_id: string | null;
  start_line_id: string; start_offset: number; end_line_id: string; end_offset: number; quote: string;
  kind: ScriptTagKind; character_id: string | null; location_id: string | null; element_id: string | null;
  made_link: boolean; created_by: string | null; created_at: string;
}
/** A scene a department has checked in its pass through the script: cast (character), locations, or one element category. */
export interface ScriptPass { id: string; project_id: string; scene_id: string; kind: ScriptTagKind; category_id: string | null; checked_by: string | null; checked_at: string }
export interface ScriptTagSpan { scene_id: string | null; start_line_id: string; start_offset: number; end_line_id: string; end_offset: number; quote: string }
export interface ScriptTagCreate { kind: ScriptTagKind; item_id?: string; new_name?: string; category_id?: string | null; spans: ScriptTagSpan[] }
/** An element as a call sheet lists it: one of the day's scenes uses it. */
export interface SheetElement {
  id: string; name: string; category: string | null; quantity: number | null; description: string | null; status: ElementStatus;
  character: { id: string; name: string; cast_number: number | null; actor_id: string | null } | null;
  /** The day's scenes it's in. */
  scenes: { scene_id: string; number: string; note: string | null }[];
}

/** A day of filming. Times are 'HH:MM' or 'HH:MM:SS'. */
export interface ShootDay {
  id: string; project_id: string; shoot_date: string; title: string | null;
  /** The day's locations, in order; the first is the main one (the weather lookup uses its address). */
  location_ids: string[];
  crew_call: string | null; shooting_call: string | null; lunch: string | null; wrap: string | null;
  /** Title note, shown under the day's title on the day and on the call sheet. */
  note: string | null;
  weather: string | null; sunrise: string | null; sunset: string | null; notes: string | null;
  /** How many times the call sheet has been sent; 0 = not yet. */
  version: number; sent_at: string | null; sent_by: string | null;
  /** The day's shared call sheet link for anyone (/call-sheet/{share_token} in the app); null when off. */
  share_token: string | null;
  /** Whether the shared link shows phone numbers. */
  share_phones: boolean;
  created_by: string | null; created_at: string; updated_at: string;
  day_number: number; total_days: number; scene_ids: string[]; pages_eighths: number; called: number; confirmed: number;
}
export type ShootDayInput = Partial<Pick<ShootDay, 'shoot_date' | 'title' | 'note' | 'location_ids' | 'crew_call' | 'shooting_call' | 'lunch' | 'wrap' | 'weather' | 'sunrise' | 'sunset' | 'notes'>>;
export type ShootItemKind = 'scene' | 'meal' | 'move' | 'note';
export interface ShootDayItem { id: string; shoot_day_id: string; project_id: string; sort_order: number; kind: ShootItemKind; scene_id: string | null; label: string | null; at_time: string | null; created_at: string }
export interface ShootDayCall {
  shoot_day_id: string; user_id: string; project_id: string;
  /** Null means the day's crew call. */
  call_time: string | null; character_name: string | null; pickup_time: string | null; makeup_time: string | null; note: string | null;
  viewed_version: number; viewed_at: string | null; confirmed_version: number; confirmed_at: string | null; created_at: string;
  /** Their personal, view-only call sheet link: /sheet/{link_token} in the app. */
  link_token: string;
  profile: Profile; role_ids: string[];
  /** The characters they play. */
  characters: CallCharacter[];
  dietary: Dietary | null;
}
/** A character someone plays, as the call sheet shows it. */
export interface CallCharacter { name: string; cast_number: number | null }
export interface Dietary { needs: string; allergy: boolean }
export type ShootDayCallInput = Partial<Pick<ShootDayCall, 'call_time' | 'character_name' | 'pickup_time' | 'makeup_time' | 'note'>>;
/** A scene as a call sheet lists it: the scene, plus the name of its location. */
export type SheetScene = Scene & { location_name: string | null };
export interface CallSheet {
  day: ShootDay; locations: Location[]; items: ShootDayItem[]; scenes: SheetScene[]; calls: ShootDayCall[];
  /** The following shoot day: its locations (in order) and its scenes, each named with its location. */
  next_day: { day: ShootDay; locations: { id: string; name: string }[]; scenes: SheetScene[] } | null;
  elements: SheetElement[];
}
/** What a personal call sheet link shows: the sent sheet, view only, no emails. */
export interface LinkedCallSheet {
  me: string;
  /** The link's person on the project; for cast only, calls holds just their own. */
  view: ProjectView;
  /** Whether they have confirmed the version sent. */
  confirmed: boolean;
  project: { name: string; company_name: string; call_sheet_layout?: CallSheetLayout; call_sheet_phones?: boolean };
  day: Pick<ShootDay, 'id' | 'shoot_date' | 'title' | 'note' | 'crew_call' | 'shooting_call' | 'lunch' | 'wrap' | 'weather' | 'sunrise' | 'sunset' | 'notes' | 'version' | 'sent_at' | 'day_number' | 'total_days'>;
  /** The day's locations in order, the main one first. */
  locations: Pick<Location, 'name' | 'description' | 'address' | 'parking' | 'nearest_hospital' | 'contact_name' | 'contact_phone'>[];
  items: Pick<ShootDayItem, 'id' | 'kind' | 'scene_id' | 'label' | 'at_time'>[];
  scenes: (Pick<Scene, 'id' | 'number' | 'set_name' | 'int_ext' | 'time_of_day' | 'pages_eighths' | 'synopsis' | 'characters' | 'needs' | 'location_id'> & { location_name: string | null })[];
  calls: (Pick<ShootDayCall, 'user_id' | 'call_time' | 'character_name' | 'pickup_time' | 'makeup_time' | 'note' | 'role_ids'> & {
    profile: { id: string; full_name: string | null; nickname: string | null; phone: string | null };
    characters?: CallCharacter[];
    /** Only on the project's call sheet (everyone) and a personal link (the reader's own); never on the shared link. */
    dietary?: Dietary | null;
  })[];
  roles: { id: string; name: string; department: string | null; sort_order: number | null }[];
  /** The elements of the day's scenes. */
  elements: SheetElement[];
  next_day: {
    day: Pick<ShootDay, 'shoot_date' | 'crew_call' | 'title' | 'day_number'>;
    /** The following day's locations, in order. */
    locations: { id: string; name: string }[];
    scenes: (Pick<Scene, 'id' | 'number' | 'set_name' | 'int_ext' | 'time_of_day' | 'pages_eighths' | 'location_id'> & { location_name: string | null })[];
  } | null;
}

/** What a shared call sheet link shows: the whole sent sheet, view only, no emails, phones only if chosen. */
export type SharedCallSheet = Omit<LinkedCallSheet, 'me' | 'confirmed' | 'view'> & { phones: boolean };

/** A note on a task or scene (many per item; the author edits it). */
export interface Note { id: string; author_id: string; author: Profile; body: string; created_at: string; updated_at: string }
export interface TaskNote extends Note { task_id: string }
export interface SceneNote extends Note { scene_id: string }
export interface CharacterNote extends Note { character_id: string }
/** A note about someone on a project; only admins and that person see it. */
export interface TeamNote extends Note { project_id: string; user_id: string; type_id: string | null }
export interface TeamNoteType { id: string; company_id: string; name: string; sort_order: number; notes: number }
/** Where a note on the Project Notes page was taken. */
export type NoteSource = 'task' | 'scene' | 'shot' | 'shoot_day' | 'schedule' | 'call' | 'character' | 'team' | 'element' | 'look' | 'budget' | 'expense' | 'purchase_order' | 'petty_cash' | 'funding';
/** A note from anywhere on a project, with the item it belongs to. */
export interface ProjectNote {
  key: string; source: NoteSource; note_id: string | null; body: string; author: Profile | null; at: string; edited: boolean;
  item: { kind: 'task' | 'scene' | 'shoot_day' | 'character' | 'team_member' | 'element' | 'budget' | 'expense' | 'purchase_order' | 'petty_cash' | 'funding'; id: string; label: string; detail: string | null; version_id?: string };
}
export interface ProjectNoteQuery { offset?: number; limit?: number; sources?: string; author_ids?: string; q?: string; order?: 'newest' | 'oldest' }
export interface ProjectNotePage {
  notes: ProjectNote[]; total: number;
  facets: { sources: { source: NoteSource; count: number }[]; authors: { id: string; author: Profile | null; count: number }[] };
}

const enc = encodeURIComponent;

/** One entry in the activity log (audit trail). See AuditEntry in the API. */
export type AuditAction = 'insert' | 'update' | 'delete' | 'view' | 'sign_in' | 'cleanup';
export interface AuditChange { field: string; before: string | null; after: string | null; type: 'text' | 'date' | 'time' | 'datetime' }
export interface AuditEntry {
  id: number; at: string; action: AuditAction; source: 'app' | 'link' | 'system';
  kind: string; item_id: string; item_label: string | null;
  parent_kind: string | null; parent_id: string | null; parent_label: string | null;
  company_id: string | null; project_id: string | null; project_name: string | null;
  actor: { id: string | null; name: string | null }; subject_id: string | null;
  private: boolean; detail: string | null; item_exists: boolean; changes: AuditChange[];
}
export interface AuditPage { entries: AuditEntry[]; next_before: number | null; total: number }
export interface AuditFilters { project_id?: string; kind?: string; action?: AuditAction; person_id?: string; from?: string; to?: string; before?: number; limit?: number;
  /** Page by offset (with total), and lists of choices, comma-separated. */
  offset?: number; kinds?: string; actions?: string; person_ids?: string; project_ids?: string; q?: string; order?: 'newest' | 'oldest' }
export interface AuditCleanup { project_id?: string | null; kind?: string | null; item_id?: string | null; from?: string | null; to?: string | null }
const query = (o: object) => {
  const q = new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString();
  return q ? `?${q}` : '';
};

export const api = {
  me: () => call<MyProfile>('GET', '/me'),
  updateMe: (b: { full_name?: string; nickname?: string | null; phone?: string | null; email_alerts?: boolean; alert_mutes?: AlertGroup[] }) => call<MyProfile>('PATCH', '/me', b),
  emailStatus: () => call<{ enabled: boolean }>('GET', '/email/status'),
  /** Sends each message on its own from the app's mail account, with replies to you. */
  sendEmails: (messages: EmailMessage[], forWhat: { company_id?: string; project_id?: string } = {}) => call<EmailResult>('POST', '/emails', { messages, ...forWhat }),
  /** A company admin changes a member's name or phone (or you, your own). */
  updatePerson: (userId: string, b: { full_name?: string; nickname?: string | null; phone?: string | null; email?: string; invited?: true }) => call<Profile>('PATCH', `/people/${enc(userId)}`, b),
  contacts: (userId: string) => call<PersonContact[]>('GET', `/people/${enc(userId)}/contacts`),
  addContact: (userId: string, b: { kind: 'email' | 'phone'; value: string; label?: string | null }) =>
    call<PersonContact>('POST', `/people/${enc(userId)}/contacts`, b),
  updateContact: (id: string, b: { value?: string; label?: string | null }) => call<PersonContact>('PATCH', `/contacts/${enc(id)}`, b),
  deleteContact: (id: string) => call<void>('DELETE', `/contacts/${enc(id)}`),

  companies: () => call<Company[]>('GET', '/companies'),
  createCompany: (b: { name: string; description?: string | null }) => call<Company>('POST', '/companies', b),
  company: (id: string) => call<Company>('GET', `/companies/${enc(id)}`),
  updateCompany: (id: string, b: { name?: string; description?: string | null; budgeting_enabled?: boolean; script_enabled?: boolean; email_from_name?: string | null; email_reply_to?: string | null }) => call<Company>('PATCH', `/companies/${enc(id)}`, b),
  deleteCompany: (id: string) => call<void>('DELETE', `/companies/${enc(id)}`),
  roles: (companyId: string) => call<RoleWithUsage[]>('GET', `/companies/${enc(companyId)}/roles`),
  createRole: (companyId: string, b: RoleInput & { name: string }) => call<RoleWithUsage>('POST', `/companies/${enc(companyId)}/roles`, b),
  updateRole: (id: string, b: RoleInput) => call<Role>('PATCH', `/roles/${enc(id)}`, b),
  deleteRole: (id: string) => call<void>('DELETE', `/roles/${enc(id)}`),

  members: (companyId: string) => call<CompanyMember[]>('GET', `/companies/${enc(companyId)}/members`),
  addMember: (companyId: string, b: { email: string; name?: string | null; phone?: string | null; is_admin?: boolean; title?: string | null }) =>
    call<AddPersonResult>('POST', `/companies/${enc(companyId)}/members`, b),
  updateMember: (companyId: string, userId: string, b: { is_admin?: boolean; title?: string | null }) =>
    call<unknown>('PATCH', `/companies/${enc(companyId)}/members/${enc(userId)}`, b),
  removeMember: (companyId: string, userId: string) => call<void>('DELETE', `/companies/${enc(companyId)}/members/${enc(userId)}`),
  setMemberRoles: (companyId: string, userId: string, roleIds: string[]) =>
    call<unknown>('PUT', `/companies/${enc(companyId)}/members/${enc(userId)}/roles`, { role_ids: roleIds }),

  projects: (companyId: string) => call<Project[]>('GET', `/companies/${enc(companyId)}/projects`),
  createProject: (companyId: string, b: ProjectInput & { name: string }) => call<Project>('POST', `/companies/${enc(companyId)}/projects`, b),
  project: (id: string) => call<ProjectDetail>('GET', `/projects/${enc(id)}`),
  updateProject: (id: string, b: ProjectInput) => call<Project>('PATCH', `/projects/${enc(id)}`, b),
  budgetTemplates: () => call<BudgetTemplateInfo[]>('GET', '/budget-templates'),
  budget: (projectId: string) => call<ProjectBudget>('GET', `/projects/${enc(projectId)}/budget`),
  setBudgetAlerts: (projectId: string, b: BudgetAlertSettings) => call<BudgetAlertSettings>('PUT', `/projects/${enc(projectId)}/budget/alerts`, b),
  startBudget: (projectId: string, template: BudgetTemplateKey, name?: string) => call<BudgetVersion>('POST', `/projects/${enc(projectId)}/budget/start`, { template, name }),
  budgetVersion: (id: string) => call<BudgetVersionDetail>('GET', `/budgets/${enc(id)}`),
  createBudgetVersion: (projectId: string, b: { name: string; copy_from?: string }) => call<BudgetVersion>('POST', `/projects/${enc(projectId)}/budgets`, b),
  updateBudgetVersion: (id: string, b: BudgetVersionInput) => call<BudgetVersion>('PATCH', `/budgets/${enc(id)}`, b),
  deleteBudgetVersion: (id: string) => call<void>('DELETE', `/budgets/${enc(id)}`),
  createBudgetSection: (projectId: string, b: { name: string; sort_order?: number }) => call<BudgetSection>('POST', `/projects/${enc(projectId)}/budget-sections`, b),
  updateBudgetSection: (id: string, b: { name?: string; sort_order?: number }) => call<BudgetSection>('PATCH', `/budget-sections/${enc(id)}`, b),
  deleteBudgetSection: (id: string) => call<void>('DELETE', `/budget-sections/${enc(id)}`),
  createBudgetAccount: (projectId: string, b: BudgetAccountInput & { name: string }) => call<BudgetAccount>('POST', `/projects/${enc(projectId)}/budget-accounts`, b),
  updateBudgetAccount: (id: string, b: BudgetAccountInput) => call<BudgetAccount>('PATCH', `/budget-accounts/${enc(id)}`, b),
  deleteBudgetAccount: (id: string) => call<void>('DELETE', `/budget-accounts/${enc(id)}`),
  createBudgetLine: (budgetId: string, b: BudgetLineInput & { account_id: string }) => call<BudgetLine>('POST', `/budgets/${enc(budgetId)}/lines`, b),
  updateBudgetLine: (id: string, b: BudgetLineInput) => call<BudgetLine>('PATCH', `/budget-lines/${enc(id)}`, b),
  deleteBudgetLine: (id: string) => call<void>('DELETE', `/budget-lines/${enc(id)}`),
  createBudgetGlobal: (budgetId: string, b: BudgetGlobalInput & { name: string }) => call<BudgetGlobal>('POST', `/budgets/${enc(budgetId)}/globals`, b),
  updateBudgetGlobal: (id: string, b: BudgetGlobalInput) => call<BudgetGlobal>('PATCH', `/budget-globals/${enc(id)}`, b),
  deleteBudgetGlobal: (id: string) => call<void>('DELETE', `/budget-globals/${enc(id)}`),
  createBudgetMarkup: (budgetId: string, b: BudgetMarkupInput & { name: string }) => call<BudgetMarkup>('POST', `/budgets/${enc(budgetId)}/markups`, b),
  updateBudgetMarkup: (id: string, b: BudgetMarkupInput) => call<BudgetMarkup>('PATCH', `/budget-markups/${enc(id)}`, b),
  deleteBudgetMarkup: (id: string) => call<void>('DELETE', `/budget-markups/${enc(id)}`),
  budgetAccess: (projectId: string) => call<{ user_id: string; level: BudgetLevel }[]>('GET', `/projects/${enc(projectId)}/budget-access`),
  setBudgetAccess: (projectId: string, userId: string, level: BudgetLevel | null) =>
    call<{ user_id: string; level: BudgetLevel }[]>('PUT', `/projects/${enc(projectId)}/budget-access/${enc(userId)}`, { level }),
  spending: (projectId: string) => call<Spending>('GET', `/projects/${enc(projectId)}/spending`),
  createExpense: (projectId: string, b: ExpenseInput & { description: string }) => call<Expense>('POST', `/projects/${enc(projectId)}/expenses`, b),
  updateExpense: (id: string, b: ExpenseInput) => call<Expense>('PATCH', `/expenses/${enc(id)}`, b),
  deleteExpense: (id: string) => call<void>('DELETE', `/expenses/${enc(id)}`),
  createPurchaseOrder: (projectId: string, b: PurchaseOrderInput & { description: string }) => call<PurchaseOrder>('POST', `/projects/${enc(projectId)}/purchase-orders`, b),
  updatePurchaseOrder: (id: string, b: PurchaseOrderInput) => call<PurchaseOrder>('PATCH', `/purchase-orders/${enc(id)}`, b),
  deletePurchaseOrder: (id: string) => call<void>('DELETE', `/purchase-orders/${enc(id)}`),
  createFloat: (projectId: string, b: PettyCashFloatInput & { holder_id: string; purpose: string; amount?: number; given_on?: string }) =>
    call<PettyCashFloat>('POST', `/projects/${enc(projectId)}/petty-cash`, b),
  updateFloat: (id: string, b: PettyCashFloatInput) => call<PettyCashFloat>('PATCH', `/petty-cash/${enc(id)}`, b),
  deleteFloat: (id: string) => call<void>('DELETE', `/petty-cash/${enc(id)}`),
  addFloatMove: (floatId: string, b: PettyCashMoveInput & { kind: 'given' | 'returned'; amount: number }) => call<PettyCashMove>('POST', `/petty-cash/${enc(floatId)}/moves`, b),
  updateFloatMove: (id: string, b: PettyCashMoveInput) => call<PettyCashMove>('PATCH', `/petty-cash-moves/${enc(id)}`, b),
  deleteFloatMove: (id: string) => call<void>('DELETE', `/petty-cash-moves/${enc(id)}`),
  moneyIn: (projectId: string) => call<MoneyIn>('GET', `/projects/${enc(projectId)}/money-in`),
  createFundingSource: (projectId: string, b: FundingSourceInput & { name: string }) => call<FundingSource>('POST', `/projects/${enc(projectId)}/funding-sources`, b),
  updateFundingSource: (id: string, b: FundingSourceInput) => call<FundingSource>('PATCH', `/funding-sources/${enc(id)}`, b),
  deleteFundingSource: (id: string) => call<void>('DELETE', `/funding-sources/${enc(id)}`),
  addFundingPayment: (sourceId: string, b: FundingPaymentInput & { amount: number }) => call<FundingPayment>('POST', `/funding-sources/${enc(sourceId)}/payments`, b),
  updateFundingPayment: (id: string, b: FundingPaymentInput) => call<FundingPayment>('PATCH', `/funding-payments/${enc(id)}`, b),
  deleteFundingPayment: (id: string) => call<void>('DELETE', `/funding-payments/${enc(id)}`),
  vendors: (companyId: string) => call<Vendor[]>('GET', `/companies/${enc(companyId)}/vendors`),
  createVendor: (companyId: string, b: VendorInput & { name: string }) => call<Vendor>('POST', `/companies/${enc(companyId)}/vendors`, b),
  updateVendor: (id: string, b: VendorInput) => call<Vendor>('PATCH', `/vendors/${enc(id)}`, b),
  deleteVendor: (id: string) => call<void>('DELETE', `/vendors/${enc(id)}`),
  importBudget: (budgetId: string, rows: BudgetImportRow[]) => call<{ categories: number; accounts: number; lines: number }>('POST', `/budgets/${enc(budgetId)}/import`, { rows }),
  phases: (projectId: string) => call<ProjectPhase[]>('GET', `/projects/${enc(projectId)}/phases`),
  addPhase: (projectId: string, p: ProjectPhaseInput) => call<ProjectPhase>('POST', `/projects/${enc(projectId)}/phases`, p),
  updatePhase: (id: string, p: Partial<ProjectPhaseInput>) => call<ProjectPhase>('PATCH', `/phases/${enc(id)}`, p),
  deletePhase: (id: string) => call<void>('DELETE', `/phases/${enc(id)}`),
  projectTypes: (companyId: string) => call<ProjectType[]>('GET', `/companies/${enc(companyId)}/project-types`),
  createProjectType: (companyId: string, name: string) => call<ProjectType>('POST', `/companies/${enc(companyId)}/project-types`, { name }),
  updateProjectType: (id: string, b: { name?: string; sort_order?: number }) => call<ProjectType>('PATCH', `/project-types/${enc(id)}`, b),
  deleteProjectType: (id: string) => call<void>('DELETE', `/project-types/${enc(id)}`),
  deleteProject: (id: string) => call<void>('DELETE', `/projects/${enc(id)}`),

  team: (projectId: string) => call<ProjectMember[]>('GET', `/projects/${enc(projectId)}/members`),
  assign: (projectId: string, userId: string) => call<unknown>('POST', `/projects/${enc(projectId)}/members`, { user_id: userId }),
  addProjectPerson: (projectId: string, b: { email: string; name?: string | null; phone?: string | null }) =>
    call<AddPersonResult>('POST', `/projects/${enc(projectId)}/people`, b),
  unassign: (projectId: string, userId: string) => call<void>('DELETE', `/projects/${enc(projectId)}/members/${enc(userId)}`),
  setTeamRoles: (projectId: string, userId: string, roleIds: string[]) =>
    call<unknown>('PUT', `/projects/${enc(projectId)}/members/${enc(userId)}/roles`, { role_ids: roleIds }),

  locations: (projectId: string) => call<Location[]>('GET', `/projects/${enc(projectId)}/locations`),
  createLocation: (projectId: string, b: LocationInput & { name: string }) => call<Location>('POST', `/projects/${enc(projectId)}/locations`, b),
  updateLocation: (id: string, b: LocationInput) => call<Location>('PATCH', `/locations/${enc(id)}`, b),
  deleteLocation: (id: string) => call<void>('DELETE', `/locations/${enc(id)}`),

  scenes: (projectId: string) => call<Scene[]>('GET', `/projects/${enc(projectId)}/scenes`),
  createScene: (projectId: string, b: SceneInput & { number: string }) => call<Scene>('POST', `/projects/${enc(projectId)}/scenes`, b),
  updateScene: (id: string, b: SceneInput) => call<Scene>('PATCH', `/scenes/${enc(id)}`, b),
  deleteScene: (id: string) => call<void>('DELETE', `/scenes/${enc(id)}`),
  orderScenes: (projectId: string, ids: string[]) => call<void>('PUT', `/projects/${enc(projectId)}/scene-order`, { ids }),
  setSceneCharacters: (sceneId: string, ids: string[]) => call<void>('PUT', `/scenes/${enc(sceneId)}/characters`, { ids }),
  setLookNote: (sceneId: string, characterId: string, look_note: string | null) =>
    call<void>('PATCH', `/scenes/${enc(sceneId)}/characters/${enc(characterId)}`, { look_note }),
  setDietary: (projectId: string, userId: string, needs: string | null, allergy: boolean) =>
    call<void>('PUT', `/projects/${enc(projectId)}/members/${enc(userId)}/dietary`, { needs, allergy }),
  teamNoteTypes: (companyId: string) => call<TeamNoteType[]>('GET', `/companies/${enc(companyId)}/team-note-types`),
  createTeamNoteType: (companyId: string, name: string) => call<TeamNoteType>('POST', `/companies/${enc(companyId)}/team-note-types`, { name }),
  renameTeamNoteType: (id: string, name: string) => call<void>('PATCH', `/team-note-types/${enc(id)}`, { name }),
  deleteTeamNoteType: (id: string) => call<void>('DELETE', `/team-note-types/${enc(id)}`),
  teamNotes: (projectId: string, userId: string) => call<TeamNote[]>('GET', `/projects/${enc(projectId)}/members/${enc(userId)}/notes`),
  addTeamNote: (projectId: string, userId: string, b: { body: string; type_id: string | null }) =>
    call<TeamNote>('POST', `/projects/${enc(projectId)}/members/${enc(userId)}/notes`, b),
  updateTeamNote: (id: string, b: { body?: string; type_id?: string | null }) => call<TeamNote>('PATCH', `/team-notes/${enc(id)}`, b),
  deleteTeamNote: (id: string) => call<void>('DELETE', `/team-notes/${enc(id)}`),
  characters: (projectId: string) => call<Character[]>('GET', `/projects/${enc(projectId)}/characters`),
  createCharacter: (projectId: string, b: CharacterInput & { name: string }) => call<Character>('POST', `/projects/${enc(projectId)}/characters`, b),
  updateCharacter: (id: string, b: CharacterInput) => call<Character>('PATCH', `/characters/${enc(id)}`, b),
  deleteCharacter: (id: string) => call<void>('DELETE', `/characters/${enc(id)}`),
  setCharacterScenes: (id: string, ids: string[]) => call<Character>('PUT', `/characters/${enc(id)}/scenes`, { ids }),
  characterNotes: (id: string) => call<CharacterNote[]>('GET', `/characters/${enc(id)}/notes`),
  addCharacterNote: (id: string, body: string) => call<CharacterNote>('POST', `/characters/${enc(id)}/notes`, { body }),
  updateCharacterNote: (id: string, body: string) => call<CharacterNote>('PATCH', `/character-notes/${enc(id)}`, { body }),
  deleteCharacterNote: (id: string) => call<void>('DELETE', `/character-notes/${enc(id)}`),
  scriptVersions: (projectId: string) => call<ScriptVersion[]>('GET', `/projects/${enc(projectId)}/script-versions`),
  importScript: (projectId: string, b: { label: string; format: ScriptFormat; file_name?: string | null; page_count?: number | null; color?: ScriptColor | null; lines: { kind: ScriptLineKind; text: string; page?: number | null; page_y?: number | null; scene_number?: string | null; revised?: boolean }[] }) =>
    call<ScriptVersion>('POST', `/projects/${enc(projectId)}/script-versions`, b),
  updateScriptVersion: (id: string, b: { label?: string; color?: ScriptColor | null; import_step?: 'scenes' | 'characters' }) => call<ScriptVersion>('PATCH', `/script-versions/${enc(id)}`, b),
  deleteScriptVersion: (id: string) => call<void>('DELETE', `/script-versions/${enc(id)}`),
  deleteScript: (projectId: string) => call<void>('DELETE', `/projects/${enc(projectId)}/script`),
  scriptLines: (versionId: string) => call<ScriptLine[]>('GET', `/script-versions/${enc(versionId)}/lines`),
  updateScriptLine: (id: string, b: { kind?: ScriptLineKind; scene_number?: string | null }) => call<ScriptLine>('PATCH', `/script-lines/${enc(id)}`, b),
  applyScriptScenes: (versionId: string, scenes: ScriptSceneInput[], omit: ScriptOmit[] = []) => call<ScriptApplyResult>('POST', `/script-versions/${enc(versionId)}/scenes`, { scenes, omit }),
  applyScriptCharacters: (versionId: string, characters: ScriptCharacterInput[]) => call<ScriptApplyResult>('POST', `/script-versions/${enc(versionId)}/characters`, { characters }),
  scriptTags: (versionId: string) => call<ScriptTag[]>('GET', `/script-versions/${enc(versionId)}/tags`),
  scriptPasses: (projectId: string) => call<ScriptPass[]>('GET', `/projects/${enc(projectId)}/script-passes`),
  checkScriptPass: (input: { scene_id: string; kind: ScriptTagKind; category_id: string | null }) => call<ScriptPass>('POST', '/script-passes', input),
  uncheckScriptPass: (id: string) => call<void>('DELETE', `/script-passes/${enc(id)}`),
  addScriptTags: (versionId: string, input: ScriptTagCreate) => call<{ item_id: string; tags: ScriptTag[] }>('POST', `/script-versions/${enc(versionId)}/tags`, input),
  deleteScriptTag: (id: string) => call<void>('DELETE', `/script-tags/${enc(id)}`),
  elements: (projectId: string) => call<Element[]>('GET', `/projects/${enc(projectId)}/elements`),
  createElement: (projectId: string, b: ElementInput & { name: string }) => call<Element>('POST', `/projects/${enc(projectId)}/elements`, b),
  updateElement: (id: string, b: ElementInput) => call<Element>('PATCH', `/elements/${enc(id)}`, b),
  deleteElement: (id: string) => call<void>('DELETE', `/elements/${enc(id)}`),
  setElementScenes: (id: string, ids: string[]) => call<Element>('PUT', `/elements/${enc(id)}/scenes`, { ids }),
  setSceneElements: (sceneId: string, ids: string[]) => call<void>('PUT', `/scenes/${enc(sceneId)}/elements`, { ids }),
  setSceneElementNote: (sceneId: string, elementId: string, note: string | null) =>
    call<void>('PATCH', `/scenes/${enc(sceneId)}/elements/${enc(elementId)}`, { note }),
  elementCategories: (companyId: string) => call<ElementCategory[]>('GET', `/companies/${enc(companyId)}/element-categories`),
  createElementCategory: (companyId: string, name: string) => call<ElementCategory>('POST', `/companies/${enc(companyId)}/element-categories`, { name }),
  renameElementCategory: (id: string, name: string) => call<void>('PATCH', `/element-categories/${enc(id)}`, { name }),
  setElementCategoryColor: (id: string, color: string) => call<void>('PATCH', `/element-categories/${enc(id)}`, { color }),
  deleteElementCategory: (id: string) => call<void>('DELETE', `/element-categories/${enc(id)}`),
  shots: (sceneId: string) => call<Shot[]>('GET', `/scenes/${enc(sceneId)}/shots`),
  createShot: (sceneId: string, b: ShotInput & { description: string }) => call<Shot>('POST', `/scenes/${enc(sceneId)}/shots`, b),
  updateShot: (id: string, b: ShotInput) => call<Shot>('PATCH', `/shots/${enc(id)}`, b),
  deleteShot: (id: string) => call<void>('DELETE', `/shots/${enc(id)}`),
  orderShots: (sceneId: string, ids: string[]) => call<void>('PUT', `/scenes/${enc(sceneId)}/shot-order`, { ids }),

  remindUnconfirmed: (dayId: string) => call<{ reminded: number }>('POST', `/shoot-days/${enc(dayId)}/remind`),
  shootDays: (projectId: string) => call<ShootDay[]>('GET', `/projects/${enc(projectId)}/shoot-days`),
  createShootDay: (projectId: string, b: ShootDayInput & { shoot_date: string }) => call<ShootDay>('POST', `/projects/${enc(projectId)}/shoot-days`, b),
  updateShootDay: (id: string, b: ShootDayInput) => call<ShootDay>('PATCH', `/shoot-days/${enc(id)}`, b),
  deleteShootDay: (id: string) => call<void>('DELETE', `/shoot-days/${enc(id)}`),
  /** Where each location is on a map (worked out from addresses; a few new ones per call). */
  locationPlaces: (projectId: string) => call<{ location_id: string; latitude: number | null; longitude: number | null }[]>('GET', `/projects/${enc(projectId)}/location-places`),
  /** How many of each thing the project has, for the menu (open tasks, scenes not omitted, locations in use). */
  projectCounts: (projectId: string) => call<Record<'tasks' | 'team' | 'scenes' | 'characters' | 'elements' | 'shoot_days' | 'locations', number>>('GET', `/projects/${enc(projectId)}/counts`),
  allShootDayItems: (projectId: string) => call<ShootDayItem[]>('GET', `/projects/${enc(projectId)}/shoot-day-items`),
  addShootDayItem: (dayId: string, b: { kind: ShootItemKind; scene_id?: string | null; label?: string | null; at_time?: string | null }) =>
    call<ShootDayItem>('POST', `/shoot-days/${enc(dayId)}/items`, b),
  updateShootDayItem: (id: string, b: { label?: string | null; at_time?: string | null }) => call<ShootDayItem>('PATCH', `/shoot-day-items/${enc(id)}`, b),
  deleteShootDayItem: (id: string) => call<void>('DELETE', `/shoot-day-items/${enc(id)}`),
  orderShootDayItems: (dayId: string, ids: string[]) => call<void>('PUT', `/shoot-days/${enc(dayId)}/item-order`, { ids }),
  shootDayCalls: (dayId: string) => call<ShootDayCall[]>('GET', `/shoot-days/${enc(dayId)}/calls`),
  setShootDayCall: (dayId: string, userId: string, b: ShootDayCallInput) => call<unknown>('PUT', `/shoot-days/${enc(dayId)}/calls/${enc(userId)}`, b),
  callEveryone: (dayId: string) => call<{ added: number }>('POST', `/shoot-days/${enc(dayId)}/calls/everyone`),
  removeShootDayCall: (dayId: string, userId: string) => call<void>('DELETE', `/shoot-days/${enc(dayId)}/calls/${enc(userId)}`),
  callSheet: (dayId: string) => call<CallSheet>('GET', `/shoot-days/${enc(dayId)}/call-sheet`),
  sendCallSheet: (dayId: string) => call<ShootDay>('POST', `/shoot-days/${enc(dayId)}/send`),
  viewedCallSheet: (dayId: string) => call<void>('POST', `/shoot-days/${enc(dayId)}/viewed`),
  linkedCallSheet: (token: string) => call<LinkedCallSheet>('GET', `/call-sheet-links/${enc(token)}`),
  confirmLinkedCallSheet: (token: string) => call<void>('POST', `/call-sheet-links/${enc(token)}/confirm`),
  shareCallSheet: (dayId: string, b: { enabled: boolean; new_link?: boolean; phones?: boolean }) =>
    call<{ share_token: string | null; share_phones: boolean }>('POST', `/shoot-days/${enc(dayId)}/share`, b),
  sharedCallSheet: (token: string) => call<SharedCallSheet>('GET', `/shared-call-sheets/${enc(token)}`),
  confirmCallSheet: (dayId: string) => call<void>('POST', `/shoot-days/${enc(dayId)}/confirm`),
  /** The forecast, sunrise and sunset for a day; nothing is saved. Pass the form's date and location to look those up. */
  lookUpWeather: (dayId: string, ask: { shoot_date?: string; location_id?: string } = {}) =>
    call<{ weather: string; sunrise: string; sunset: string; place: string }>('POST', `/shoot-days/${enc(dayId)}/weather`, ask),

  tasks: (projectId: string) => call<Task[]>('GET', `/projects/${enc(projectId)}/tasks`),
  createTask: (projectId: string, b: TaskInput & { title: string }) => call<Task>('POST', `/projects/${enc(projectId)}/tasks`, b),
  updateTask: (id: string, b: TaskInput) => call<Task>('PATCH', `/tasks/${enc(id)}`, b),
  deleteTask: (id: string) => call<void>('DELETE', `/tasks/${enc(id)}`),
  taskCategories: (companyId: string) => call<TaskCategory[]>('GET', `/companies/${enc(companyId)}/task-categories`),
  createTaskCategory: (companyId: string, name: string) => call<TaskCategory>('POST', `/companies/${enc(companyId)}/task-categories`, { name }),
  updateTaskCategory: (id: string, b: { name?: string; sort_order?: number }) => call<TaskCategory>('PATCH', `/task-categories/${enc(id)}`, b),
  deleteTaskCategory: (id: string) => call<void>('DELETE', `/task-categories/${enc(id)}`),
  taskTags: (companyId: string) => call<TaskTag[]>('GET', `/companies/${enc(companyId)}/task-tags`),
  createTaskTag: (companyId: string, name: string) => call<TaskTag>('POST', `/companies/${enc(companyId)}/task-tags`, { name }),
  updateTaskTag: (id: string, name: string) => call<TaskTag>('PATCH', `/task-tags/${enc(id)}`, { name }),
  deleteTaskTag: (id: string) => call<void>('DELETE', `/task-tags/${enc(id)}`),
  taskNotes: (taskId: string) => call<TaskNote[]>('GET', `/tasks/${enc(taskId)}/notes`),
  addTaskNote: (taskId: string, body: string) => call<TaskNote>('POST', `/tasks/${enc(taskId)}/notes`, { body }),
  updateTaskNote: (id: string, body: string) => call<TaskNote>('PATCH', `/task-notes/${enc(id)}`, { body }),
  deleteTaskNote: (id: string) => call<void>('DELETE', `/task-notes/${enc(id)}`),
  sceneNotes: (sceneId: string) => call<SceneNote[]>('GET', `/scenes/${enc(sceneId)}/notes`),
  addSceneNote: (sceneId: string, body: string) => call<SceneNote>('POST', `/scenes/${enc(sceneId)}/notes`, { body }),
  updateSceneNote: (id: string, body: string) => call<SceneNote>('PATCH', `/scene-notes/${enc(id)}`, { body }),
  deleteSceneNote: (id: string) => call<void>('DELETE', `/scene-notes/${enc(id)}`),
  /** The notes that mention an item (`kind:id`), newest first. */
  mentionedIn: (projectId: string, item: string) => call<ProjectNote[]>('GET', `/projects/${enc(projectId)}/mentions${query({ item })}`),
  projectNotes: (projectId: string) => call<ProjectNote[]>('GET', `/projects/${enc(projectId)}/notes`),
  projectNotesPage: (projectId: string, q: ProjectNoteQuery) => call<ProjectNotePage>('GET', `/projects/${enc(projectId)}/notes/page${query(q)}`),

  companyActivity: (companyId: string, f: AuditFilters = {}) => call<AuditPage>('GET', `/companies/${enc(companyId)}/activity${query(f)}`),
  projectActivity: (projectId: string, f: Omit<AuditFilters, 'project_id'> = {}) => call<AuditPage>('GET', `/projects/${enc(projectId)}/activity${query(f)}`),
  itemHistory: (companyId: string, kind: string, id: string) => call<AuditEntry[]>('GET', `/activity/item${query({ kind, id, company_id: companyId })}`),
  cleanUpActivity: (companyId: string, b: AuditCleanup) => call<{ removed: number }>('POST', `/companies/${enc(companyId)}/activity/cleanup`, b),
  journal: (projectId: string, q: { mention?: string; limit?: number } = {}) => call<JournalEntry[]>('GET', `/projects/${enc(projectId)}/journal${query(q)}`),
  createJournalEntry: (projectId: string, b: JournalEntryInput) => call<JournalEntry>('POST', `/projects/${enc(projectId)}/journal`, b),
  updateJournalEntry: (id: string, b: JournalEntryInput) => call<JournalEntry>('PATCH', `/journal/${enc(id)}`, b),
  deleteJournalEntry: (id: string) => call<void>('DELETE', `/journal/${enc(id)}`),
  alerts: (o: { unread?: boolean; offset?: number; limit?: number } = {}) =>
    call<{ alerts: Alert[]; total: number }>('GET', `/alerts?${new URLSearchParams({ ...(o.unread ? { unread: 'true' } : {}), offset: String(o.offset ?? 0), limit: String(o.limit ?? 5) })}`),
  alertCount: () => call<{ unread: number; total: number }>('GET', '/alerts/count'),
  markAlert: (id: string, read: boolean) => call<void>('PATCH', `/alerts/${enc(id)}`, { read }),
  markAllAlertsRead: () => call<void>('POST', '/alerts/read-all'),
  openedCallSheet: (dayId: string) => call<void>('POST', `/shoot-days/${enc(dayId)}/opened`),
};
