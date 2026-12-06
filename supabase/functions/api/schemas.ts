import { z } from '@hono/zod-openapi';

export const Uuid = z.uuid().openapi({ example: '3f1c2b8e-5a7d-4c1e-9b2a-6d8f0e4a1c3b' });
export const IdParam = z.object({ id: Uuid.openapi({ param: { name: 'id', in: 'path' } }) });
export const MemberParams = z.object({
  id: Uuid.openapi({ param: { name: 'id', in: 'path' } }),
  userId: Uuid.openapi({ param: { name: 'userId', in: 'path' } }),
});
const date = z.iso.date().openapi({ example: '2027-01-10' });
const nullableText = z.string().nullable();

export const Error = z.object({ error: z.string() }).openapi('Error');

export const Profile = z.object({
  id: Uuid,
  full_name: nullableText.openapi({ example: 'Ava Martinez' }),
  nickname: nullableText.openapi({ example: 'Avi' }),
  email: nullableText.openapi({ example: 'ava@example.com', description: 'Null unless it\'s you, you\'re their company admin, or you\'re on a project with them' }),
  phone: nullableText.openapi({ example: '404-555-0101', description: 'Null unless it\'s you, you\'re their company admin, or you\'re on a project with them' }),
  has_account: z.boolean().openapi({ description: 'False for someone added by an admin who hasn\'t signed up yet. They join when they sign up with this email.' }),
  invited_at: z.string().nullable().optional().openapi({ description: 'When someone without an account was last sent an invite from the app' }),
}).openapi('Profile');

const ProfileFields = z.object({
  full_name: z.string().trim().min(1).optional(),
  nickname: z.string().trim().max(60).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
});

export const AlertGroup = z.enum(['mentioned', 'task_assigned', 'journal_shared', 'expenses', 'budget', 'call_reminder']).openapi('AlertGroup', {
  description: 'mentioned: @ mentions; task_assigned: tasks given to you; journal_shared: journal entries shared with you; expenses: expenses to approve and yours reviewed; budget: budget levels and projections; call_reminder: reminders to confirm your call',
});

export const ProfileUpdate = ProfileFields.extend({
  email_alerts: z.boolean().optional().openapi({ description: 'Whether your alerts also come to you by email' }),
  alert_mutes: z.array(AlertGroup).optional().openapi({ description: 'The kinds of alert you have turned off (they are not made at all)' }),
}).openapi('ProfileUpdate');

/** Your own profile, with your own settings. */
export const MyProfile = Profile.extend({
  email_alerts: z.boolean().openapi({ description: 'Whether your alerts also come to you by email (a few minutes after they happen, gathered into one email)' }),
  alert_mutes: z.array(AlertGroup).openapi({ description: 'The kinds of alert you have turned off' }),
}).openapi('MyProfile');

export const PersonUpdate = ProfileFields.extend({
  email: z.string().trim().max(254).optional().openapi({ description: 'Only for someone without an account yet (to correct the address they\'ll sign up with).' }),
  invited: z.literal(true).optional().openapi({ description: 'Records that an invite was just sent to them (sets invited_at to now).' }),
}).openapi('PersonUpdate');

export const AddPersonResult = z.object({
  user_id: Uuid,
  result: z.enum(['added', 'already_member', 'invited']).openapi({ description: '"invited" means they have no account yet; they join when they sign up with this email.' }),
}).openapi('AddPersonResult');

export const ContactKind = z.enum(['email', 'phone']).openapi('ContactKind');

export const PersonContact = z.object({
  id: Uuid,
  user_id: Uuid,
  kind: ContactKind,
  value: z.string().openapi({ example: 'ava@studio.com' }),
  label: nullableText.openapi({ example: 'Work' }),
  created_by: Uuid.nullable(),
  created_at: z.string(),
}).openapi('PersonContact');

export const PersonContactInput = z.object({
  kind: ContactKind,
  value: z.string().trim().min(3).max(254),
  label: z.string().trim().max(40).nullable().optional(),
}).openapi('PersonContactInput');

export const PersonContactUpdate = z.object({
  value: z.string().trim().min(3).max(254).optional(),
  label: z.string().trim().max(40).nullable().optional(),
}).openapi('PersonContactUpdate');

export const Session = z.object({
  access_token: z.string(),
  refresh_token: z.string(),
  expires_at: z.number().int().optional().openapi({ description: 'Unix time when the access token expires' }),
  user: z.object({ id: Uuid, email: z.string().nullable() }),
}).openapi('Session');

export const SignUp = z.object({
  email: z.email().openapi({ example: 'ava@example.com' }),
  password: z.string().min(6),
  full_name: z.string().trim().min(1).openapi({ example: 'Ava Martinez' }),
  phone: z.string().trim().max(40).optional(),
  redirect_to: z.url().optional().openapi({ description: 'Where the confirmation email link should send them' }),
}).openapi('SignUp');

export const SignIn = z.object({
  email: z.email().openapi({ example: 'ava@example.com' }),
  password: z.string(),
}).openapi('SignIn');

export const Company = z.object({
  id: Uuid,
  name: z.string().openapi({ example: 'Moonlight Pictures' }),
  description: nullableText,
  created_by: Uuid,
  created_at: z.string(),
  budgeting_enabled: z.boolean().openapi({ description: 'Whether the company uses budgeting; each project then turns it on for itself' }),
  script_enabled: z.boolean().optional().openapi({ description: 'Whether the company uses script import; each project then turns it on for itself' }),
  email_from_name: nullableText.optional().openapi({ example: 'Moonlight Pictures', description: 'The name emails sent for this company come from ("<sender> via <this>"). Null: "Movie Production"' }),
  email_reply_to: nullableText.optional().openapi({ example: 'office@moonlight.example', description: 'Where replies to emails sent for this company go. Null: to whoever sent it' }),
  is_admin: z.boolean().openapi({ description: 'Whether the caller is an admin of this company' }),
  budget_level: z.enum(['manager', 'viewer', 'submitter']).nullable().optional().openapi({ description: 'One company: the caller\'s highest budget access on any of its projects (admins: manager), for the Vendors page' }),
}).openapi('Company');

export const CompanyCreate = z.object({
  name: z.string().trim().min(1).openapi({ example: 'Moonlight Pictures' }),
  description: z.string().trim().nullable().optional(),
  budgeting_enabled: z.boolean().optional().openapi({ description: 'Turn budgeting on for the company (admins). Defaults to off' }),
  script_enabled: z.boolean().optional().openapi({ description: 'Turn script import on for the company (admins). Defaults to off' }),
  email_from_name: z.string().trim().max(80).nullable().optional().openapi({ description: 'The name its emails come from, e.g. the company\'s name. Empty or null: "Movie Production"' }),
  email_reply_to: z.string().trim().max(254).nullable().optional().openapi({ description: 'Where replies to its emails go. Empty or null: to whoever sent it' }),
}).openapi('CompanyCreate');

export const CompanyUpdate = CompanyCreate.partial().openapi('CompanyUpdate');

export const Role = z.object({
  id: Uuid,
  company_id: Uuid.nullable().openapi({ description: 'null for standard roles shared by every company' }),
  name: z.string().openapi({ example: 'Director of Photography' }),
  department: nullableText.openapi({ example: 'Camera' }),
  description: nullableText,
  sort_order: z.number().int(),
}).openapi('Role');

export const RoleWithUsage = Role.extend({
  is_custom: z.boolean().openapi({ description: 'true for the company\'s own roles, which admins can edit' }),
  people: z.number().int().openapi({ description: 'How many people hold this role in the company or its projects' }),
}).openapi('RoleWithUsage');

export const RoleCreate = z.object({
  name: z.string().trim().min(1).max(80).openapi({ example: 'Intimacy Coordinator' }),
  department: z.string().trim().max(60).nullable().optional().openapi({ example: 'Cast' }),
  description: z.string().trim().max(500).nullable().optional(),
}).openapi('RoleCreate');

export const RoleUpdate = RoleCreate.partial().openapi('RoleUpdate');

export const CompanyMember = z.object({
  user_id: Uuid,
  is_admin: z.boolean(),
  title: nullableText.openapi({ example: 'Line Producer' }),
  joined_at: z.string(),
  profile: Profile,
  role_ids: z.array(Uuid),
}).openapi('CompanyMember');

export const CompanyMemberAdd = z.object({
  email: z.string().trim().max(254).openapi({ description: 'Their email. If nobody has an account with it yet, give their name too.', example: 'cody@example.com' }),
  name: z.string().trim().max(120).nullable().optional().openapi({ description: 'Needed for someone without an account yet' }),
  phone: z.string().trim().max(40).nullable().optional(),
  is_admin: z.boolean().optional(),
  title: z.string().trim().nullable().optional(),
}).openapi('CompanyMemberAdd');

export const CompanyMemberUpdate = z.object({
  is_admin: z.boolean().optional(),
  title: z.string().trim().nullable().optional(),
}).openapi('CompanyMemberUpdate');

export const RoleIds = z.object({ role_ids: z.array(Uuid) }).openapi('RoleIds');

export const ProjectStatus = z.enum([
  'development', 'pre_production', 'production', 'post_production', 'released', 'on_hold', 'cancelled',
]).openapi('ProjectStatus');

export const CallSheetLayout = z.enum(['modern', 'one_page', 'both']).openapi('CallSheetLayout', {
  description: 'How the call sheet prints: the modern design, a compact one-page sheet, or both (each prints on its own)',
});

export const Project = z.object({
  id: Uuid,
  company_id: Uuid,
  name: z.string().openapi({ example: 'Night Shoot' }),
  logline: nullableText.openapi({ example: 'A crew races dawn to finish a film.' }),
  description: nullableText,
  status: ProjectStatus,
  project_type_id: Uuid.nullable().openapi({ description: 'One of the company\'s project types (Short, Feature, Commercial…), or none' }),
  start_date: date.nullable(),
  end_date: date.nullable(),
  call_sheet_layout: CallSheetLayout,
  call_sheet_phones: z.boolean().openapi({ description: 'Show phone numbers on all call sheets: personal links (My call gains key contacts), the shared link and print' }),
  budgeting_enabled: z.boolean().openapi({ description: 'Whether this project uses budgeting (only works while its company does too)' }),
  script_enabled: z.boolean().optional().openapi({ description: 'Whether this project uses script import (only works while its company does too)' }),
  created_by: Uuid,
  created_at: z.string(),
}).openapi('Project');

export const ProjectView = z.enum(['crew', 'cast', 'both']).openapi('ProjectView', {
  description: 'The caller on this project: crew (a company admin, or a role outside Cast), cast (plays a character or has a Cast role, or has no roles), or both. '
    + 'Cast only see their own call on shoot days and cannot change shoot days; both can switch between their own call and the full sheet.',
});

export const ProjectDetail = Project.extend({
  company: z.object({ id: Uuid, name: z.string(), budgeting_enabled: z.boolean(), script_enabled: z.boolean().optional() }),
  budget_level: z.enum(['manager', 'viewer', 'submitter']).nullable().openapi({ description: 'The caller\'s access to the budget, or null (none, or budgeting is off)' }),
  can_manage: z.boolean().openapi({ description: 'Whether the caller is an admin of the project\'s company' }),
  view: ProjectView,
}).openapi('ProjectDetail');

export const ProjectCreate = z.object({
  name: z.string().trim().min(1).openapi({ example: 'Night Shoot' }),
  logline: z.string().trim().nullable().optional(),
  description: z.string().trim().nullable().optional(),
  status: ProjectStatus.optional(),
  project_type_id: Uuid.nullable().optional().openapi({ description: 'One of the company\'s project types, or null for none' }),
  start_date: date.nullable().optional(),
  end_date: date.nullable().optional(),
  call_sheet_layout: CallSheetLayout.optional().openapi({ description: 'Defaults to modern' }),
  call_sheet_phones: z.boolean().optional().openapi({ description: 'Defaults to off' }),
  budgeting_enabled: z.boolean().optional().openapi({ description: 'Turn budgeting on for this project. Defaults to off' }),
  script_enabled: z.boolean().optional().openapi({ description: 'Turn script import on for this project. Defaults to off' }),
}).openapi('ProjectCreate');

export const ProjectUpdate = ProjectCreate.partial().openapi('ProjectUpdate');

export const ProjectType = z.object({
  id: Uuid,
  company_id: Uuid,
  name: z.string().openapi({ example: 'Feature' }),
  sort_order: z.number().int(),
  projects: z.number().int().openapi({ description: 'How many projects have this type' }),
}).openapi('ProjectType');

export const ProjectTypeInput = z.object({
  name: z.string().trim().min(1).max(60).openapi({ example: 'Documentary' }),
  sort_order: z.number().int().optional(),
}).openapi('ProjectTypeInput');

export const ProjectTypeUpdate = ProjectTypeInput.partial().openapi('ProjectTypeUpdate');

export const ProjectPhase = z.object({
  id: Uuid,
  project_id: Uuid,
  name: z.string().openapi({ example: 'Pre-production' }),
  start_date: date,
  end_date: date,
  sort_order: z.number().int(),
  created_at: z.string(),
}).openapi('ProjectPhase');
export const ProjectPhaseInput = z.object({
  name: z.string().trim().min(1).max(60).openapi({ example: 'Pre-production' }),
  start_date: date,
  end_date: date,
  sort_order: z.number().int().optional(),
}).openapi('ProjectPhaseInput');
export const ProjectPhaseUpdate = ProjectPhaseInput.partial().openapi('ProjectPhaseUpdate');

export const ProjectMember = z.object({
  user_id: Uuid,
  joined_at: z.string(),
  profile: Profile,
  role_ids: z.array(Uuid),
  dietary: nullableText.openapi({ description: 'Dietary needs on this project, for catering and the call sheet', example: 'Vegetarian' }),
  dietary_allergy: z.boolean().openapi({ description: 'Whether the dietary needs are an allergy (shown in red)' }),
}).openapi('ProjectMember');

export const DietaryInput = z.object({
  needs: z.string().trim().max(500).nullable().openapi({ description: 'Blank clears it', example: 'Peanut allergy' }),
  allergy: z.boolean().optional().openapi({ description: 'Show it as an allergy' }),
}).openapi('DietaryInput');

export const ProjectMemberAdd = z.object({ user_id: Uuid }).openapi('ProjectMemberAdd');

export const ProjectPersonAdd = z.object({
  email: z.string().trim().max(254).openapi({ example: 'cody@example.com' }),
  name: z.string().trim().max(120).nullable().optional().openapi({ description: 'Needed for someone without an account yet' }),
  phone: z.string().trim().max(40).nullable().optional(),
}).openapi('ProjectPersonAdd');

// ---- Tasks ------------------------------------------------------------------

export const TaskStatus = z.enum(['todo', 'in_progress', 'blocked', 'done']).openapi('TaskStatus');
export const TaskPriority = z.enum(['low', 'medium', 'high', 'urgent']).openapi('TaskPriority');
export const DayPart = z.enum(['morning', 'afternoon', 'evening']).openapi('DayPart');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Use a 24-hour time like 14:30').openapi({ example: '14:30' });

export const Task = z.object({
  id: Uuid,
  project_id: Uuid,
  parent_id: Uuid.nullable().openapi({ description: 'The parent task when this is a sub-task' }),
  title: z.string().openapi({ example: 'Scout locations' }),
  description: nullableText,
  status: TaskStatus,
  priority: TaskPriority,
  assignee_id: Uuid.nullable().openapi({ description: 'Someone on the project' }),
  start_date: date.nullable().openapi({ description: 'When work on the task starts. A task from its start to its due date covers each of those days' }),
  start_part: DayPart.nullable().openapi({ description: 'Starts in the morning, afternoon or evening of the start date' }),
  start_time: time.nullable().openapi({ description: 'Starts at this time on the start date (local time, HH:MM:SS)', example: '09:00:00' }),
  due_date: date.nullable(),
  due_part: DayPart.nullable().openapi({ description: 'Due in the morning, afternoon or evening of the due date' }),
  due_time: time.nullable().openapi({ description: 'Due at this time on the due date (local time, HH:MM:SS)', example: '14:30:00' }),
  sort_order: z.number().int(),
  category_id: Uuid.nullable().openapi({ description: 'One of the company\'s task categories' }),
  tag_ids: z.array(Uuid).openapi({ description: 'The company tags on this task' }),
  location_id: Uuid.nullable().openapi({ description: 'One of the project\'s locations' }),
  created_by: Uuid,
  created_at: z.string(),
  updated_at: z.string(),
}).openapi('Task');

const taskFields = {
  title: z.string().trim().min(1).max(200).openapi({ example: 'Scout locations' }),
  description: z.string().trim().max(5000).nullable().optional(),
  status: TaskStatus.optional(),
  priority: TaskPriority.optional(),
  assignee_id: Uuid.nullable().optional(),
  start_date: date.nullable().optional().openapi({ description: 'Not after the due date. Clearing it clears its part of the day or time' }),
  start_part: DayPart.nullable().optional().openapi({ description: 'Morning, afternoon or evening. Needs a start date; send start_time null with it' }),
  start_time: time.nullable().optional().openapi({ description: 'Exact time (24-hour). Needs a start date; send start_part null with it' }),
  due_date: date.nullable().optional(),
  due_part: DayPart.nullable().optional().openapi({ description: 'Morning, afternoon or evening. Needs a due date; send due_time null with it' }),
  due_time: time.nullable().optional().openapi({ description: 'Exact time (24-hour). Needs a due date; send due_part null with it' }),
  sort_order: z.number().int().optional(),
  category_id: Uuid.nullable().optional().openapi({ description: 'One of the company\'s task categories, or null' }),
  tag_ids: z.array(Uuid).optional().openapi({ description: 'Replaces the task\'s tags with exactly these company tags' }),
  location_id: Uuid.nullable().optional().openapi({ description: 'One of the project\'s locations, or null' }),
};

export const TaskCreate = z.object({
  ...taskFields,
  parent_id: Uuid.nullable().optional().openapi({ description: 'Set to make this a sub-task of another task in the project' }),
}).openapi('TaskCreate');

export const TaskUpdate = z.object({
  ...taskFields,
  title: taskFields.title.optional(),
  parent_id: Uuid.nullable().optional().openapi({ description: 'Move under another task, or null to make it a top-level task' }),
}).openapi('TaskUpdate');

export const TaskNote = z.object({
  id: Uuid,
  task_id: Uuid,
  author_id: Uuid,
  author: Profile,
  body: z.string().openapi({ example: 'Called the venue; load-in moved to 7 AM.' }),
  created_at: z.string(),
  updated_at: z.string(),
}).openapi('TaskNote');

export const TaskNoteInput = z.object({
  body: z.string().trim().min(1).max(5000).openapi({ example: 'Called the venue; load-in moved to 7 AM.' }),
}).openapi('TaskNoteInput');

export const SceneNote = z.object({
  id: Uuid,
  scene_id: Uuid,
  author_id: Uuid,
  author: Profile,
  body: z.string().openapi({ example: 'The diner sign needs repainting before we shoot.' }),
  created_at: z.string(),
  updated_at: z.string(),
}).openapi('SceneNote');

/** A note from anywhere on a project, for the Project Notes page. */
export const ProjectNote = z.object({
  key: z.string().openapi({ description: 'Unique across every kind of note, e.g. task_note:<id>', example: 'task_note:6f1c…' }),
  source: z.enum(['task', 'scene', 'shot', 'shoot_day', 'schedule', 'call', 'character', 'team', 'element', 'look', 'budget', 'expense', 'purchase_order', 'petty_cash', 'funding']).openapi({
    description: 'Where the note was taken: a task\'s, scene\'s or character\'s notes, an element\'s notes or its note for one scene, a character\'s look in one scene, a shot\'s Notes field, a shoot day\'s title note, a shoot day\'s call sheet notes, a note in a day\'s schedule, the note on someone\'s call, or a budget category\'s, account\'s or line\'s notes (only for people who can read the budget).',
  }),
  note_id: Uuid.nullable().openapi({ description: 'The task, scene or character note\'s id; null for notes kept in a field of another item.' }),
  body: z.string(),
  author: Profile.nullable().openapi({ description: 'Who wrote it. For a note kept in a field (shot, shoot day, schedule, call), who last set or changed it; null for ones written before that was recorded.' }),
  at: z.string().openapi({ description: 'When the note was written (for a note kept in a field, when it was last set or changed).' }),
  edited: z.boolean(),
  item: z.object({
    kind: z.enum(['task', 'scene', 'shoot_day', 'character', 'team_member', 'element', 'budget', 'expense', 'purchase_order', 'petty_cash', 'funding']).openapi({ description: 'The page that holds the note' }),
    id: Uuid,
    version_id: Uuid.optional().openapi({ description: 'For a budget line, the budget version it is in' }),
    label: z.string().openapi({ example: 'Scene 12A: INT. DINER' }),
    detail: z.string().nullable().openapi({ description: 'Where on the item, e.g. "Shot 3" or "Call for Ava"', example: 'Shot 3' }),
  }),
}).openapi('ProjectNote');
export const ProjectNoteQuery = z.object({
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(50),
  sources: z.string().max(200).optional().openapi({ description: 'Comma-separated: task, scene, shot, shoot_day, schedule, call, character, team, element, look' }),
  author_ids: z.string().max(4000).optional().openapi({ description: 'Comma-separated ids of who wrote the note; "none" for notes with no known writer' }),
  q: z.string().max(200).optional().openapi({ description: 'Words to find in the note, what it was taken on, or who wrote it' }),
  order: z.enum(['newest', 'oldest']).default('newest'),
});
export const ProjectNotePage = z.object({
  notes: z.array(ProjectNote),
  total: z.number().int().openapi({ description: 'Notes matching the filters, on every page' }),
  facets: z.object({
    sources: z.array(z.object({ source: z.string(), count: z.number().int() })),
    authors: z.array(z.object({ id: z.string().openapi({ description: 'The writer\'s id, or "none"' }), author: Profile.nullable(), count: z.number().int() })),
  }),
}).openapi('ProjectNotePage');
export const MentionQuery = z.object({
  item: z.string().regex(/^(scene|shoot_day|location|task|character|element|person):[0-9a-f-]{36}$/).openapi({ description: 'The item, as kind:id', example: 'element:6f1c…' }),
});

// ---- Task categories and tags ----------------------------------------------

export const TaskCategory = z.object({
  id: Uuid,
  company_id: Uuid,
  name: z.string().openapi({ example: 'Locations' }),
  sort_order: z.number().int(),
  tasks: z.number().int().openapi({ description: 'How many tasks use it' }),
}).openapi('TaskCategory');

export const TaskCategoryInput = z.object({
  name: z.string().trim().min(1).max(60).openapi({ example: 'Stunts' }),
  sort_order: z.number().int().optional(),
}).openapi('TaskCategoryInput');

export const TaskCategoryUpdate = TaskCategoryInput.partial().openapi('TaskCategoryUpdate');

export const TaskTag = z.object({
  id: Uuid,
  company_id: Uuid,
  name: z.string().openapi({ example: 'night shoot' }),
  tasks: z.number().int().openapi({ description: 'How many tasks use it' }),
  entries: z.number().int().optional().openapi({ description: 'How many journal entries use it' }),
}).openapi('TaskTag');

export const TaskTagInput = z.object({
  name: z.string().trim().min(1).max(40).openapi({ example: 'night shoot' }),
}).openapi('TaskTagInput');

// ---- Project locations ------------------------------------------------------

export const LocationStatus = z.enum(['considering', 'confirmed', 'not_using']).openapi('LocationStatus', {
  description: 'considering (being scouted), confirmed (booked), or not_using (ruled out)',
});

export const Location = z.object({
  id: Uuid,
  project_id: Uuid,
  name: z.string().openapi({ example: 'Old Mill' }),
  description: nullableText,
  address: nullableText.openapi({ example: '1 Mill Road, Hudson, NY' }),
  contact_name: nullableText.openapi({ example: 'Sam Rivera' }),
  contact_email: nullableText.openapi({ example: 'sam@oldmill.com' }),
  contact_phone: nullableText.openapi({ example: '+1 555 0100' }),
  status: LocationStatus,
  parking: nullableText.openapi({ example: 'Lot behind the hardware store' }),
  nearest_hospital: nullableText.openapi({ example: "St. Mary's ER, 2.1 miles" }),
  created_by: Uuid.nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  tasks: z.number().int().openapi({ description: 'How many tasks are at this location' }),
}).openapi('Location');

const optText = (max: number) => z.string().trim().max(max).nullable().optional();
export const LocationInput = z.object({
  name: z.string().trim().min(1).max(120).openapi({ example: 'Old Mill' }),
  description: optText(2000),
  address: optText(500),
  contact_name: optText(120),
  contact_email: z.union([z.literal(''), z.email().max(254)]).nullable().optional().openapi({ example: 'sam@oldmill.com' }),
  contact_phone: optText(40),
  status: LocationStatus.optional().openapi({ description: 'Defaults to considering' }),
  parking: optText(500),
  nearest_hospital: optText(500),
}).openapi('LocationInput');

export const LocationUpdate = LocationInput.partial().openapi('LocationUpdate');

// ---- Scenes and shots -------------------------------------------------------

export const SceneIntExt = z.enum(['int', 'ext', 'int_ext']).openapi('SceneIntExt', { description: 'Interior, exterior, or both' });
export const SceneTime = z.enum(['day', 'night', 'dawn', 'dusk']).openapi('SceneTime');
export const SceneStatus = z.enum(['not_scheduled', 'scheduled', 'shot', 'omitted']).openapi('SceneStatus', { description: 'Omitted: a later draft of the script dropped it; it keeps its number' });
export const SceneBreakdown = z.enum(['not_started', 'in_progress', 'done']).openapi('SceneBreakdown');

export const Scene = z.object({
  id: Uuid,
  project_id: Uuid,
  number: z.string().openapi({ example: '12A' }),
  set_name: nullableText.openapi({ example: 'INT. DINER' }),
  int_ext: SceneIntExt.nullable(),
  time_of_day: SceneTime.nullable(),
  pages_eighths: z.number().int().nullable().openapi({ description: 'Length in eighths of a page (11 = 1 3/8 pages)', example: 11 }),
  synopsis: nullableText.openapi({ example: 'Maya confronts Leo about the money' }),
  characters: nullableText.openapi({ example: 'Maya, Leo, Waitress', description: 'The names of the scene\'s characters, by cast number. Kept in step with character_ids.' }),
  needs: nullableText.openapi({ example: 'Rain on windows after 3pm', description: 'Other needs, as a free note; the things the scene needs are its elements' }),
  location_id: Uuid.nullable().openapi({ description: 'One of the project\'s locations' }),
  status: SceneStatus,
  breakdown: SceneBreakdown.openapi({ description: 'How far the script breakdown of the scene has got (done = broken down)' }),
  sort_order: z.number().int(),
  created_by: Uuid.nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  shots: z.number().int().openapi({ description: 'How many shots the scene has' }),
  shots_done: z.number().int().openapi({ description: 'How many of them are done' }),
  est_minutes: z.number().int().openapi({ description: 'The shots\' estimated minutes added up' }),
  character_ids: z.array(Uuid).openapi({ description: 'The characters in the scene (see Characters). `characters` holds their names.' }),
  element_ids: z.array(Uuid).openapi({ description: 'The elements in the scene (see Elements)' }),
}).openapi('Scene');

export const SceneInput = z.object({
  number: z.string().trim().min(1).max(20).openapi({ example: '12A' }),
  set_name: optText(200),
  int_ext: SceneIntExt.nullable().optional(),
  time_of_day: SceneTime.nullable().optional(),
  pages_eighths: z.number().int().min(0).max(8000).nullable().optional(),
  synopsis: optText(1000),
  characters: optText(1000).openapi({ description: 'Character names, comma-separated. They become the scene\'s characters; names the project doesn\'t have yet are added as new characters.' }),
  needs: optText(2000),
  location_id: Uuid.nullable().optional(),
  status: SceneStatus.optional().openapi({ description: 'Defaults to not_scheduled' }),
  breakdown: SceneBreakdown.optional().openapi({ description: 'Defaults to not_started; the first highlight in the scene makes it in_progress' }),
}).openapi('SceneInput');

export const SceneUpdate = SceneInput.partial().openapi('SceneUpdate');

export const Shot = z.object({
  id: Uuid,
  scene_id: Uuid,
  project_id: Uuid,
  sort_order: z.number().int(),
  description: z.string().openapi({ example: 'Wide of diner, Maya enters' }),
  size: nullableText.openapi({ example: 'Wide' }),
  angle: nullableText.openapi({ example: 'Eye level' }),
  movement: nullableText.openapi({ example: 'Dolly' }),
  lens: nullableText.openapi({ example: '24mm' }),
  equipment: nullableText.openapi({ example: 'Dolly and track' }),
  est_minutes: z.number().int().nullable().openapi({ example: 30 }),
  done: z.boolean(),
  notes: nullableText,
  created_by: Uuid.nullable(),
  created_at: z.string(),
  updated_at: z.string(),
}).openapi('Shot');

export const ShotInput = z.object({
  description: z.string().trim().min(1).max(500).openapi({ example: 'Wide of diner, Maya enters' }),
  size: optText(40),
  angle: optText(40),
  movement: optText(40),
  lens: optText(40),
  equipment: optText(300),
  est_minutes: z.number().int().min(0).max(1440).nullable().optional(),
  done: z.boolean().optional(),
  notes: optText(2000),
}).openapi('ShotInput');

export const ShotUpdate = ShotInput.partial().openapi('ShotUpdate');

export const OrderInput = z.object({
  ids: z.array(Uuid).min(1).max(1000).openapi({ description: 'Every id, in the new order' }),
}).openapi('OrderInput');

// ---- Shoot days and call sheets ---------------------------------------------

const clock = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).openapi({ example: '16:00' });
const optTime = time.nullable().optional();

export const ShootDay = z.object({
  id: Uuid,
  project_id: Uuid,
  shoot_date: date,
  title: nullableText.openapi({ example: 'Diner nights' }),
  note: nullableText.openapi({ description: 'Title note, shown under the day\'s title on the day and on the call sheet', example: 'Night shoot; company move after lunch' }),
  location_ids: z.array(Uuid).openapi({ description: 'The day\'s locations, in order; the first is the main one (the weather lookup uses its address)' }),
  crew_call: clock.nullable(),
  shooting_call: clock.nullable(),
  lunch: clock.nullable(),
  wrap: clock.nullable(),
  weather: nullableText.openapi({ example: 'Rain likely, 48°F to 55°F' }),
  sunrise: clock.nullable(),
  sunset: clock.nullable(),
  notes: nullableText,
  version: z.number().int().openapi({ description: 'How many times the call sheet has been sent (0 = not yet)' }),
  sent_at: z.string().nullable(),
  sent_by: Uuid.nullable(),
  share_token: Uuid.nullable().openapi({ description: 'The day\'s shared call sheet link, for anyone: /shared-call-sheets/{token}, and the app page /call-sheet/{token}. Null when off, and always null for cast only' }),
  share_phones: z.boolean().openapi({ description: 'Whether the shared link shows phone numbers' }),
  created_by: Uuid.nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  day_number: z.number().int().openapi({ description: 'Its place among the project\'s shoot days, by date (Day 3 of 18)' }),
  total_days: z.number().int(),
  scene_ids: z.array(Uuid).openapi({ description: 'Scenes on the day, in order' }),
  pages_eighths: z.number().int().openapi({ description: 'The day\'s scenes\' pages added up, in eighths' }),
  called: z.number().int().openapi({ description: 'How many people are called' }),
  confirmed: z.number().int().openapi({ description: 'How many have confirmed the version sent' }),
}).openapi('ShootDay');

export const ShootDayInput = z.object({
  shoot_date: date,
  title: optText(120),
  note: optText(2000),
  location_ids: z.array(Uuid).max(20).optional().openapi({ description: 'The day\'s locations, in order (replaces the list); the first is the main one' }),
  crew_call: optTime, shooting_call: optTime, lunch: optTime, wrap: optTime,
  weather: optText(200),
  sunrise: optTime, sunset: optTime,
  notes: optText(4000),
}).openapi('ShootDayInput');
export const ShootDayUpdate = ShootDayInput.partial().openapi('ShootDayUpdate');

export const ShootItemKind = z.enum(['scene', 'meal', 'move', 'note']).openapi('ShootItemKind', {
  description: 'scene, meal (a meal break), move (a company move to another location) or note',
});
export const ShootDayItem = z.object({
  id: Uuid,
  shoot_day_id: Uuid,
  project_id: Uuid,
  sort_order: z.number().int(),
  kind: ShootItemKind,
  scene_id: Uuid.nullable(),
  label: nullableText.openapi({ example: 'Hot meal, 1 hour' }),
  at_time: clock.nullable(),
  created_at: z.string(),
}).openapi('ShootDayItem');
export const ShootDayItemInput = z.object({
  kind: ShootItemKind,
  scene_id: Uuid.nullable().optional().openapi({ description: 'Required for a scene' }),
  label: optText(300),
  at_time: optTime,
}).openapi('ShootDayItemInput');
export const ShootDayItemUpdate = z.object({ label: optText(300), at_time: optTime }).openapi('ShootDayItemUpdate');

export const ShootDayCall = z.object({
  shoot_day_id: Uuid,
  user_id: Uuid,
  project_id: Uuid,
  call_time: clock.nullable().openapi({ description: 'Their own call; null means the day\'s crew call' }),
  character_name: nullableText.openapi({ description: 'For cast: the character they play', example: 'Maya' }),
  pickup_time: clock.nullable(),
  makeup_time: clock.nullable(),
  note: nullableText,
  viewed_version: z.number().int(),
  viewed_at: z.string().nullable(),
  confirmed_version: z.number().int(),
  confirmed_at: z.string().nullable(),
  link_token: Uuid.openapi({ description: 'Their personal call sheet link: /call-sheet-links/{token}, and the app page /sheet/{token}' }),
  created_at: z.string(),
  profile: Profile,
  role_ids: z.array(Uuid).openapi({ description: 'Their project roles' }),
  characters: z.array(z.object({ name: z.string(), cast_number: z.number().int().nullable() })).openapi({ description: 'The characters they play (from Characters)' }),
  dietary: z.object({ needs: z.string(), allergy: z.boolean() }).nullable().openapi({ description: 'Their dietary needs on the project, if any' }),
}).openapi('ShootDayCall');
export const ShootDayCallInput = z.object({
  call_time: optTime,
  character_name: optText(120),
  pickup_time: optTime,
  makeup_time: optTime,
  note: optText(500),
}).openapi('ShootDayCallInput');

export const CallSheet = z.object({
  day: ShootDay,
  locations: z.array(z.any()).openapi({ description: 'The day\'s locations in order, the main one first (see Location)' }),
  items: z.array(ShootDayItem),
  scenes: z.array(z.any()).openapi({ description: 'The scenes on the day, in schedule order. Each has location_name when the scene has a location (see Scene)' }),
  calls: z.array(ShootDayCall),
  next_day: z.object({
    day: ShootDay,
    locations: z.array(z.object({ id: Uuid, name: z.string() })).openapi({ description: 'The following day\'s locations, in order, including any added from its scenes' }),
    scenes: z.array(z.any()).openapi({ description: 'The following day\'s scenes, each with location_name' }),
  }).nullable().openapi({ description: 'A look ahead at the following shoot day' }),
  elements: z.array(z.any()).openapi({ description: 'The elements of the day\'s scenes (see SheetElement)' }),
}).openapi('CallSheet');

export const TokenParam = z.object({ token: Uuid.openapi({ param: { name: 'token', in: 'path' } }) });

export const LinkedCallSheet = z.object({
  me: Uuid.openapi({ description: 'The person the link belongs to' }),
  confirmed: z.boolean().openapi({ description: 'Whether they have confirmed the version sent' }),
  view: ProjectView.openapi({ description: 'The link\'s person on the project. For cast only, calls holds just their own call' }),
  project: z.object({ name: z.string(), company_name: z.string(), call_sheet_layout: CallSheetLayout.optional(), call_sheet_phones: z.boolean().optional() }),
  day: z.any().openapi({ description: 'The day: date, title, title note, times, weather, notes, version, sent_at, day_number, total_days' }),
  locations: z.array(z.any()).openapi({ description: 'The day\'s locations in order, the main one first: name, description, address, parking, nearest hospital and on-site contact' }),
  items: z.array(z.any()).openapi({ description: 'The schedule in order: id, kind, scene_id, label, at_time' }),
  scenes: z.array(z.any()).openapi({ description: 'The scenes on the day, in order' }),
  calls: z.array(z.any()).openapi({ description: 'Everyone called: their call, character, the characters they play, pickup, makeup, note, name, nickname, phone and role ids (no emails). On a personal link, the reader\'s own call also has their dietary needs.' }),
  roles: z.array(z.object({ id: Uuid, name: z.string(), department: z.string().nullable(), sort_order: z.number().int().nullable() })),
  elements: z.array(z.any()).openapi({ description: 'The elements of the day\'s scenes (see SheetElement)' }),
  next_day: z.any().nullable(),
}).openapi('LinkedCallSheet');

export const SharedCallSheet = LinkedCallSheet.omit({ me: true, confirmed: true, view: true }).extend({
  phones: z.boolean().openapi({ description: 'Whether phone numbers are shown (the sharer chooses); emails never are' }),
}).openapi('SharedCallSheet');

export const ShareInput = z.object({
  enabled: z.boolean().openapi({ description: 'true turns the shared link on (keeping the current link), false turns it off' }),
  new_link: z.boolean().optional().openapi({ description: 'Make a new link; the old one stops working' }),
  phones: z.boolean().optional().openapi({ description: 'Show phone numbers on the shared page' }),
}).openapi('ShareInput');
export const ShareResult = z.object({ share_token: Uuid.nullable(), share_phones: z.boolean() }).openapi('ShareResult');

export const UserParams = z.object({
  id: Uuid.openapi({ param: { name: 'id', in: 'path' } }),
  userId: Uuid.openapi({ param: { name: 'userId', in: 'path' } }),
});
export const WeatherLookup = z.object({
  shoot_date: date.optional().openapi({ description: 'The date to look up; defaults to the day\'s saved date' }),
  location_id: Uuid.optional().openapi({ description: 'The location to look up; defaults to the day\'s main (first) location' }),
}).openapi('WeatherLookup');
export const WeatherResult = z.object({
  weather: z.string().openapi({ example: 'Light rain, 48°F to 55°F, 60% chance of rain' }),
  sunrise: clock, sunset: clock,
  place: z.string().openapi({ example: 'Hudson, New York' }),
}).openapi('WeatherResult');

// ---- Activity (audit trail) ------------------------------------------------------

export const AuditAction = z.enum(['insert', 'update', 'delete', 'view', 'sign_in', 'cleanup']).openapi('AuditAction', {
  description: 'insert = added, update = changed, delete = deleted, view = opened a call sheet, sign_in = signed in, cleanup = an admin removed log entries',
});
export const AuditChange = z.object({
  field: z.string().openapi({ example: 'due_date' }),
  before: z.string().nullable(),
  after: z.string().nullable(),
  type: z.enum(['text', 'date', 'time', 'datetime']).openapi({ description: 'How the app should show the values' }),
}).openapi('AuditChange');
export const AuditEntry = z.object({
  id: z.number().int(),
  at: z.string(),
  action: AuditAction,
  source: z.enum(['app', 'link', 'system']).openapi({ description: 'app = signed in; link = a personal call sheet link with no sign-in; system = a setup or data change made outside the app' }),
  kind: z.string().openapi({ description: 'The kind of item: the table name, e.g. tasks', example: 'tasks' }),
  item_id: z.string(),
  item_label: z.string().nullable(),
  parent_kind: z.string().nullable(),
  parent_id: z.string().nullable(),
  parent_label: z.string().nullable(),
  company_id: z.uuid().nullable(),
  project_id: z.uuid().nullable(),
  project_name: z.string().nullable(),
  actor: z.object({ id: z.uuid().nullable(), name: z.string().nullable() }),
  subject_id: z.uuid().nullable().openapi({ description: 'The person the entry is about, if any' }),
  private: z.boolean().openapi({ description: 'A private journal entry: only the fact that it happened is shown, never its content' }),
  detail: z.string().nullable(),
  item_exists: z.boolean().openapi({ description: 'Whether the item (or, for a note, the item it is on) still exists' }),
  changes: z.array(AuditChange),
}).openapi('AuditEntry');
export const AuditPage = z.object({
  entries: z.array(AuditEntry),
  next_before: z.number().int().nullable().openapi({ description: 'Pass as before= to get the next, older page; null when there are no more' }),
  total: z.number().int().openapi({ description: 'Entries matching the filters, on every page' }),
}).openapi('AuditPage');
export const AuditQuery = z.object({
  project_id: Uuid.optional(),
  kind: z.string().max(60).optional(),
  action: AuditAction.optional(),
  person_id: Uuid.optional().openapi({ description: 'Entries done by this person' }),
  from: z.string().optional().openapi({ description: 'Earliest time, ISO date or date-time' }),
  to: z.string().optional().openapi({ description: 'Up to (not including) this time' }),
  before: z.coerce.number().int().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
  offset: z.coerce.number().int().min(0).optional().openapi({ description: 'Skip this many entries (page by offset instead of before=)' }),
  kinds: z.string().max(2000).optional().openapi({ description: 'Comma-separated kinds (table names); entries of any of them' }),
  actions: z.string().max(200).optional().openapi({ description: 'Comma-separated actions, e.g. insert,update' }),
  person_ids: z.string().max(4000).optional().openapi({ description: 'Comma-separated ids of who did it; "system" for setup changes' }),
  project_ids: z.string().max(4000).optional().openapi({ description: 'Comma-separated project ids (company log)' }),
  q: z.string().max(200).optional().openapi({ description: 'Search item names, who did it and details' }),
  order: z.enum(['newest', 'oldest']).default('newest'),
});
export const AuditItemQuery = z.object({
  kind: z.string().max(60).openapi({ description: 'tasks, scenes, shoot_days, project_locations, projects, project_types, companies, roles, task_categories, task_tags, journal_entries, or person', example: 'tasks' }),
  id: z.string().max(80),
  company_id: Uuid.openapi({ description: 'The company whose log to read' }),
});
export const AuditCleanupInput = z.object({
  project_id: Uuid.nullable().optional(),
  kind: z.string().max(60).nullable().optional(),
  item_id: z.string().max(80).nullable().optional(),
  from: z.string().nullable().optional(),
  to: z.string().nullable().optional(),
}).openapi('AuditCleanupInput');
export const AuditCleanupResult = z.object({ removed: z.number().int() }).openapi('AuditCleanupResult');

// ---- Characters ---------------------------------------------------------------

export const CharacterKind = z.enum(['lead', 'supporting', 'day_player', 'background']).openapi('CharacterKind');
export const CastingStatus = z.enum(['open', 'auditioning', 'offered', 'cast']).openapi('CastingStatus');

export const CharacterScene = z.object({
  scene_id: Uuid,
  look_note: nullableText.openapi({ description: 'How they look in this scene', example: 'Jacket torn, mud on face' }),
}).openapi('CharacterScene');

export const Character = z.object({
  id: Uuid,
  project_id: Uuid,
  name: z.string().openapi({ example: 'Ellie' }),
  cast_number: z.number().int().nullable().openapi({ description: 'The cast number on call sheets; 1 is usually the lead', example: 1 }),
  kind: CharacterKind.nullable(),
  description: nullableText.openapi({ example: 'A drone photographer who loses everything in one afternoon' }),
  age_range: nullableText.openapi({ example: '30s' }),
  gender: nullableText.openapi({ example: 'Female' }),
  traits: nullableText.openapi({ description: 'Traits and arc', example: 'Stubborn, funny; learns to ask for help' }),
  casting_status: CastingStatus,
  actor_id: Uuid.nullable().openapi({ description: 'Someone on the project\'s team. Picking an actor marks the character cast.' }),
  stand_in_id: Uuid.nullable(),
  double_id: Uuid.nullable().openapi({ description: 'Stunt double' }),
  continuity: nullableText,
  created_by: Uuid.nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  scenes: z.array(CharacterScene).openapi({ description: 'The scenes they\'re in' }),
}).openapi('Character');

const characterFields = {
  name: z.string().trim().min(1).max(100).regex(/^[^,]*$/, 'A character name can\'t have a comma in it').openapi({ example: 'Ellie' }),
  cast_number: z.number().int().min(1).max(9999).nullable().optional(),
  kind: CharacterKind.nullable().optional(),
  description: optText(2000),
  age_range: optText(40),
  gender: optText(40),
  traits: optText(4000),
  casting_status: CastingStatus.optional().openapi({ description: 'Defaults to open' }),
  actor_id: Uuid.nullable().optional(),
  stand_in_id: Uuid.nullable().optional(),
  double_id: Uuid.nullable().optional(),
  continuity: optText(4000),
};
export const CharacterInput = z.object(characterFields).openapi('CharacterInput');
export const CharacterUpdate = z.object(characterFields).partial().openapi('CharacterUpdate');

export const IdsInput = z.object({
  ids: z.array(Uuid).max(1000).openapi({ description: 'The full list; anything not listed is removed' }),
}).openapi('IdsInput');

export const LookNoteInput = z.object({
  look_note: optText(1000),
}).openapi('LookNoteInput');

export const SceneCharacterParams = z.object({
  id: Uuid.openapi({ param: { name: 'id', in: 'path' }, description: 'The scene' }),
  characterId: Uuid.openapi({ param: { name: 'characterId', in: 'path' } }),
});

export const CharacterNote = z.object({
  id: Uuid,
  character_id: Uuid,
  author_id: Uuid,
  author: Profile,
  body: z.string().openapi({ example: 'Has a scar on her left hand; keep it visible in close-ups.' }),
  created_at: z.string(),
  updated_at: z.string(),
}).openapi('CharacterNote');

// ---- Team member notes ----------------------------------------------------------

export const TeamNoteType = z.object({
  id: Uuid,
  company_id: Uuid,
  name: z.string().openapi({ example: 'Travel' }),
  sort_order: z.number().int(),
  notes: z.number().int().openapi({ description: 'How many notes use it (admins only; 0 for others)' }),
}).openapi('TeamNoteType');

export const TeamNoteTypeInput = z.object({
  name: z.string().trim().min(1).max(40).openapi({ example: 'Travel' }),
}).openapi('TeamNoteTypeInput');

export const TeamNote = z.object({
  id: Uuid,
  project_id: Uuid,
  user_id: Uuid.openapi({ description: 'Who the note is about' }),
  type_id: Uuid.nullable(),
  author_id: Uuid,
  author: Profile,
  body: z.string().openapi({ example: 'Flies in Dec 6, needs a pickup from the airport.' }),
  created_at: z.string(),
  updated_at: z.string(),
}).openapi('TeamNote');

export const TeamNoteInput = z.object({
  body: z.string().trim().min(1).max(5000),
  type_id: Uuid.nullable().optional(),
}).openapi('TeamNoteInput');
export const TeamNoteUpdate = TeamNoteInput.partial().openapi('TeamNoteUpdate');

// ---- Elements ---------------------------------------------------------------------

export const ElementStatus = z.enum(['needed', 'sourced', 'ready']).openapi('ElementStatus');

export const ElementCategory = z.object({
  id: Uuid,
  company_id: Uuid,
  name: z.string().openapi({ example: 'Props' }),
  sort_order: z.number().int(),
  color: z.string().openapi({ example: '#8b5cf6', description: 'Its highlight color in the script, #rrggbb' }),
  elements: z.number().int().openapi({ description: 'How many elements use it' }),
}).openapi('ElementCategory');

export const ElementCategoryInput = z.object({
  name: z.string().trim().min(1).max(60).openapi({ example: 'Drones' }),
}).openapi('ElementCategoryInput');

export const ElementCategoryUpdate = z.object({
  name: z.string().trim().min(1).max(60).optional().openapi({ example: 'Drones' }),
  color: z.string().trim().toLowerCase().regex(/^#[0-9a-f]{6}$/, 'Pick a color').optional().openapi({ example: '#8b5cf6' }),
}).openapi('ElementCategoryUpdate');

export const ElementScene = z.object({
  scene_id: Uuid,
  note: nullableText.openapi({ description: 'Anything about it in this scene', example: 'Crashes into the lake' }),
}).openapi('ElementScene');

export const Element = z.object({
  id: Uuid,
  project_id: Uuid,
  name: z.string().openapi({ example: 'Hero drone' }),
  category_id: Uuid.nullable().openapi({ description: 'One of the company\'s element categories' }),
  description: nullableText.openapi({ example: 'White quadcopter with a red stripe' }),
  status: ElementStatus,
  owner_id: Uuid.nullable().openapi({ description: 'Who looks after it: someone on the project\'s team' }),
  quantity: z.number().int().nullable().openapi({ example: 2 }),
  character_id: Uuid.nullable().openapi({ description: 'The character it belongs to, if any' }),
  location_id: Uuid.nullable().openapi({ description: 'The location it stays at, if any' }),
  notes: nullableText,
  created_by: Uuid.nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  scenes: z.array(ElementScene).openapi({ description: 'The scenes it\'s in, in scene order' }),
}).openapi('Element');

const elementFields = {
  name: z.string().trim().min(1).max(100).openapi({ example: 'Hero drone' }),
  category_id: Uuid.nullable().optional(),
  description: optText(4000),
  status: ElementStatus.optional().openapi({ description: 'Defaults to needed' }),
  owner_id: Uuid.nullable().optional(),
  quantity: z.number().int().min(1).max(100000).nullable().optional(),
  character_id: Uuid.nullable().optional(),
  location_id: Uuid.nullable().optional(),
  notes: optText(4000),
};
export const ElementInput = z.object(elementFields).openapi('ElementInput');
export const ElementUpdate = z.object(elementFields).partial().openapi('ElementUpdate');

export const SceneElementNoteInput = z.object({ note: optText(500) }).openapi('SceneElementNoteInput');
export const SceneElementParams = z.object({
  id: Uuid.openapi({ param: { name: 'id', in: 'path' }, description: 'The scene' }),
  elementId: Uuid.openapi({ param: { name: 'elementId', in: 'path' } }),
});

export const SheetElement = z.object({
  id: Uuid,
  name: z.string(),
  category: z.string().nullable(),
  quantity: z.number().int().nullable(),
  description: z.string().nullable(),
  status: ElementStatus,
  character: z.object({ id: Uuid, name: z.string(), cast_number: z.number().int().nullable(), actor_id: Uuid.nullable() }).nullable(),
  scenes: z.array(z.object({ scene_id: Uuid, number: z.string(), note: z.string().nullable() })).openapi({ description: 'The day\'s scenes it\'s in' }),
}).openapi('SheetElement');

// ---- Journal ----------------------------------------------------------------------

export const JournalVisibility = z.enum(['private', 'public']).openapi('JournalVisibility', {
  description: '"private": only the author and the people in shared_with. "public": everyone on the project (company admins included).',
});

export const JournalEntry = z.object({
  id: Uuid,
  project_id: Uuid,
  author_id: Uuid,
  author: Profile,
  title: nullableText.openapi({ example: 'Day 2 wrap' }),
  body: z.string().openapi({
    description: 'Formatted text as HTML (paragraphs, headings, bold, italics, lists, links). A mention of an item is '
      + '<span data-type="mention" data-id="<kind>:<id>" data-label="…">, kind one of scene, shoot_day, location, task, character, element, person.',
    example: '<p>Lost the light on <span data-type="mention" data-id="scene:3f1c2b8e-5a7d-4c1e-9b2a-6d8f0e4a1c3b" data-label="Scene 3">@Scene 3</span>.</p>',
  }),
  visibility: JournalVisibility,
  entry_date: date,
  tag_ids: z.array(Uuid).openapi({ description: 'The company tags on this entry' }),
  shared_with: z.array(Uuid).openapi({ description: 'Who a private entry is shared with (people on the project)' }),
  created_at: z.string(),
  updated_at: z.string(),
}).openapi('JournalEntry');

const journalFields = {
  title: z.string().trim().max(200).nullable().optional(),
  body: z.string().max(200000).optional(),
  visibility: JournalVisibility.optional(),
  entry_date: date.optional(),
  tag_ids: z.array(Uuid).optional().openapi({ description: 'Replaces the entry\'s tags with exactly these company tags' }),
  shared_with: z.array(Uuid).optional().openapi({ description: 'Replaces who a private entry is shared with. Must be empty for a public entry.' }),
};
export const JournalEntryInput = z.object(journalFields).openapi('JournalEntryInput');
export const JournalEntryUpdate = z.object(journalFields).openapi('JournalEntryUpdate');

export const JournalQuery = z.object({
  mention: z.string().regex(/^[a-z_]+:[0-9a-f-]{36}$/).optional().openapi({ description: 'Only entries that mention this item, as <kind>:<id>', example: 'scene:3f1c2b8e-5a7d-4c1e-9b2a-6d8f0e4a1c3b' }),
  limit: z.coerce.number().int().min(1).max(500).optional().openapi({ description: 'At most this many, newest first' }),
});

// ---- Alerts -----------------------------------------------------------------------

export const ExpenseStatus = z.enum(['submitted', 'approved', 'paid', 'rejected']).openapi('ExpenseStatus', {
  description: 'Submitted: waiting for a budget manager. Approved and Paid count in the budget\'s Actual. Rejected doesn\'t.',
});
export const Alert = z.object({
  id: Uuid,
  kind: z.enum(['journal_shared', 'task_assigned', 'mentioned', 'expense_submitted', 'expense_reviewed', 'budget_warning', 'budget_over', 'budget_projected', 'call_reminder']).openapi({ description: 'call_reminder: someone asked you to confirm your call for a shoot day; journal_shared: someone shared a journal entry with you; task_assigned: someone assigned you a task; mentioned: someone mentioned you with @ in a note or journal entry; expense_submitted: an expense waits for your approval; expense_reviewed: your expense was approved, rejected or marked paid; budget_warning, budget_over: a budget account\'s actual + committed reached the project\'s warning or over-budget level (budget managers); budget_projected: its projected cost is over its budget' }),
  project_id: Uuid.nullable(),
  project_name: nullableText,
  item_id: Uuid.openapi({ description: 'What it\'s about: the journal entry, the task, or the note you were mentioned in' }),
  item_label: z.string().openapi({ description: 'The name of what it opens', example: 'Day 1 wrap' }),
  open: z.object({
    kind: z.enum(['journal', 'task', 'scene', 'character', 'element', 'shoot_day', 'person', 'budget', 'expense', 'purchase_order', 'petty_cash', 'funding']),
    id: Uuid,
  }).openapi({ description: 'What the alert opens: a journal entry, or the item a note is on (person: the team member a team note is about; budget: a budget category, account or line; expense: an expense on the Spending page)' }),
  expense_status: ExpenseStatus.optional().openapi({ description: 'For expense alerts: the expense\'s status now' }),
  budget: z.object({
    budget: z.number(), actual: z.number(), committed: z.number(), projected: z.number(),
    warn: z.number().int().nullable(), over: z.number().int(),
  }).optional().openapi({ description: 'For budget alerts: the account\'s figures now (baseline budget, actual, committed, projected) and the project\'s alert levels in percent' }),
  actor: z.object({ id: Uuid.nullable(), name: nullableText }).openapi({ description: 'Who did it' }),
  created_at: z.string(),
  read_at: nullableText.openapi({ description: 'When you marked it read; null while unread' }),
}).openapi('Alert');

export const AlertQuery = z.object({
  unread: z.enum(['true', 'false']).optional().openapi({ description: 'true for only unread alerts' }),
  offset: z.coerce.number().int().min(0).optional().openapi({ description: 'Skip this many (newest first)' }),
  limit: z.coerce.number().int().min(1).max(100).optional().openapi({ description: 'At most this many. Without offset or limit, the answer is the plain list of up to 500 (as before)' }),
});
export const AlertPage = z.object({
  alerts: z.array(Alert),
  total: z.number().int().openapi({ description: 'How many alerts match, in all' }),
}).openapi('AlertPage');
export const AlertUpdate = z.object({ read: z.boolean() }).openapi('AlertUpdate');
export const AlertCount = z.object({ unread: z.number().int(), total: z.number().int().openapi({ description: 'Read and unread' }) }).openapi('AlertCount');

// ---- Budgeting ------------------------------------------------------------------------

const money = z.number().openapi({ example: 13500 });
export const BudgetLevel = z.enum(['manager', 'viewer', 'submitter']).openapi('BudgetLevel', {
  description: 'manager: sees and changes the budget; viewer: sees it; submitter: will add their own expenses (later). Company admins are always managers',
});
export const BudgetTemplateInfo = z.object({
  key: z.enum(['feature', 'indie', 'commercial', 'blank']), name: z.string(), description: z.string(),
}).openapi('BudgetTemplateInfo');
export const BudgetSection = z.object({ id: Uuid, project_id: Uuid, name: z.string(), sort_order: z.number().int() }).openapi('BudgetSection');
export const BudgetSectionInput = z.object({ name: z.string().trim().min(1).max(80).optional(), sort_order: z.number().int().optional() }).openapi('BudgetSectionInput');
export const BudgetAccount = z.object({
  id: Uuid, project_id: Uuid,
  section_id: Uuid.nullable().openapi({ description: 'A category\'s section (top sheet group); null for accounts' }),
  parent_id: Uuid.nullable().openapi({ description: 'An account\'s category; null for categories' }),
  number: nullableText.openapi({ example: '37-02' }),
  name: z.string().openapi({ example: '2nd unit director' }),
  sort_order: z.number().int(),
  quick_actual: money.nullable().openapi({ description: 'An actual typed straight into the account' }),
  to_complete: money.nullable().optional().openapi({ description: 'Estimate to complete on the cost report, typed by a manager; null = automatic (budget less actual and committed, at least 0)' }),
  notes: nullableText,
  line_count: z.number().int().optional().openapi({ description: 'Lines in every version of the budget (in the project budget only); a category or account deletes only with none and no actual' }),
  spent: z.number().optional().openapi({ description: 'What approved and paid expenses coded to it add to its Actual (in the project budget only)' }),
  expense_count: z.number().int().optional().openapi({ description: 'Expenses coded to it, any status (in the project budget only); it deletes only with none' }),
  committed: z.number().optional().openapi({ description: 'What approved purchase orders coded to it still have open (in the project budget only)' }),
  po_count: z.number().int().optional().openapi({ description: 'Purchase orders coded to it, any status; it deletes only with none' }),
}).openapi('BudgetAccount');
export const BudgetAccountInput = z.object({
  section_id: Uuid.nullable().optional(), parent_id: Uuid.nullable().optional(),
  number: z.string().trim().max(20).nullable().optional(), name: z.string().trim().min(1).max(120).optional(),
  sort_order: z.number().int().optional(), quick_actual: z.number().nullable().optional(), notes: z.string().max(2000).nullable().optional(),
  to_complete: z.number().min(0).max(999999999999).nullable().optional().openapi({ description: 'Estimate to complete (null = automatic)' }),
}).openapi('BudgetAccountInput');
export const BudgetStatus = z.enum(['draft', 'bid', 'approved', 'revised']).openapi('BudgetStatus');
export const BudgetVersion = z.object({
  id: Uuid, project_id: Uuid, name: z.string().openapi({ example: 'Bid' }), status: BudgetStatus,
  is_baseline: z.boolean().openapi({ description: 'The approved budget that actuals are compared against (one per project)' }),
  locked: z.boolean(), currency: z.string().openapi({ example: 'USD' }), estimate_date: date.nullable(), notes: nullableText,
  created_by: Uuid.nullable(), created_at: z.string(), updated_at: z.string(),
}).openapi('BudgetVersion');
export const BudgetVersionInput = z.object({
  name: z.string().trim().min(1).max(80).optional(), status: BudgetStatus.optional(), is_baseline: z.boolean().optional(),
  locked: z.boolean().optional(), currency: z.string().regex(/^[A-Z]{3}$/).optional(), estimate_date: date.nullable().optional(), notes: z.string().max(2000).nullable().optional(),
}).openapi('BudgetVersionInput');
export const BudgetVersionCreate = z.object({
  name: z.string().trim().min(1).max(80),
  copy_from: Uuid.optional().openapi({ description: 'Copy this version\'s lines, globals and markups' }),
}).openapi('BudgetVersionCreate');
export const BudgetPhase = z.enum(['development', 'prep', 'shoot', 'wrap', 'post', 'delivery']).openapi('BudgetPhase');
export const BudgetLine = z.object({
  id: Uuid, budget_id: Uuid, project_id: Uuid, account_id: Uuid,
  parent_id: Uuid.nullable().openapi({ description: 'The group this line is in' }),
  kind: z.enum(['detail', 'group', 'note']), description: z.string(),
  amount: z.number(), unit: nullableText.openapi({ example: 'Weeks' }), x: z.number(), rate: money,
  global_id: Uuid.nullable().openapi({ description: 'The amount follows this global' }),
  phase: BudgetPhase.nullable(), notes: nullableText, sort_order: z.number().int(),
  role_id: Uuid.nullable().openapi({ description: 'The role this line pays for; who fills it comes from the project team' }),
  person_id: Uuid.nullable().optional().openapi({ description: 'Who this line pays, when more than one person holds its role; blank means anyone in the role' }),
  line_key: Uuid.optional().openapi({ description: 'Kept by copies of this line in other versions; expenses name a line by it' }),
  vendor_id: Uuid.nullable().optional().openapi({ description: 'The vendor this line pays (instead of a person in its role)' }),
  spent: money.optional().openapi({ description: 'Approved and paid expenses tagged to this line' }),
  committed: money.optional().openapi({ description: 'What approved purchase orders tagged to this line still have open' }),
}).openapi('BudgetLine');
export const BudgetLineInput = z.object({
  account_id: Uuid.optional(), parent_id: Uuid.nullable().optional(), kind: z.enum(['detail', 'group', 'note']).optional(),
  description: z.string().max(200).optional(), amount: z.number().optional(), unit: z.string().trim().max(20).nullable().optional(),
  x: z.number().optional(), rate: z.number().optional(), global_id: Uuid.nullable().optional(), phase: BudgetPhase.nullable().optional(),
  notes: z.string().max(500).nullable().optional(), sort_order: z.number().int().optional(), role_id: Uuid.nullable().optional(),
  person_id: Uuid.nullable().optional(), vendor_id: Uuid.nullable().optional(),
}).openapi('BudgetLineInput');
export const BudgetGlobal = z.object({
  id: Uuid, budget_id: Uuid, name: z.string().openapi({ example: 'Shoot weeks' }), value: z.number(),
  source: z.enum(['manual', 'shoot_days']).openapi({ description: 'shoot_days follows the number of the project\'s shoot days' }), sort_order: z.number().int(),
}).openapi('BudgetGlobal');
export const BudgetGlobalInput = z.object({
  name: z.string().trim().min(1).max(60).optional(), value: z.number().optional(), source: z.enum(['manual', 'shoot_days']).optional(), sort_order: z.number().int().optional(),
}).openapi('BudgetGlobalInput');
export const BudgetMarkup = z.object({
  id: Uuid, budget_id: Uuid, name: z.string().openapi({ example: 'Contingency' }), percent: z.number(),
  section_ids: z.array(Uuid).openapi({ description: 'The sections it applies to; empty means all' }), sort_order: z.number().int(),
}).openapi('BudgetMarkup');
export const BudgetMarkupInput = z.object({
  name: z.string().trim().min(1).max(60).optional(), percent: z.number().min(0).max(1000).optional(), section_ids: z.array(Uuid).optional(), sort_order: z.number().int().optional(),
}).openapi('BudgetMarkupInput');
export const BudgetAlertSettings = z.object({
  warn: z.number().int().min(1).max(999).nullable().openapi({ description: 'Warn budget managers when an account\'s actual + committed reaches this percent of its budget; null for no warning', example: 80 }),
  over: z.number().int().min(1).max(999).openapi({ description: 'The account is over budget at this percent', example: 100 }),
  projected: z.boolean().openapi({ description: 'Also alert when an account\'s projected cost (the cost report\'s) is over its budget' }),
}).openapi('BudgetAlertSettings');
export const ProjectBudget = z.object({
  level: BudgetLevel.nullable(),
  shoot_days: z.number().int().openapi({ description: 'How many shoot days the project has, for a Shoot days global' }),
  sections: z.array(BudgetSection), accounts: z.array(BudgetAccount), versions: z.array(BudgetVersion),
  alerts: BudgetAlertSettings,
}).openapi('ProjectBudget');
export const BudgetVersionDetail = z.object({
  version: BudgetVersion, lines: z.array(BudgetLine), globals: z.array(BudgetGlobal), markups: z.array(BudgetMarkup),
}).openapi('BudgetVersionDetail');
export const BudgetStart = z.object({
  template: z.enum(['feature', 'indie', 'commercial', 'blank']),
  name: z.string().trim().min(1).max(80).optional().openapi({ description: 'The first version\'s name. Defaults to First draft' }),
}).openapi('BudgetStart');
export const BudgetAccess = z.object({ user_id: Uuid, level: BudgetLevel }).openapi('BudgetAccess');
export const BudgetAccessInput = z.object({ level: BudgetLevel.nullable().openapi({ description: 'null removes their access' }) }).openapi('BudgetAccessInput');
export const BudgetImportRow = z.object({
  category_number: z.string().trim().max(20).nullable().optional(), category_name: z.string().trim().max(120).nullable().optional(),
  number: z.string().trim().max(20).nullable().optional(), name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(200).nullable().optional().openapi({ description: 'The line\'s description; the account name when left out' }),
  amount: z.number().optional(), unit: z.string().trim().max(20).nullable().optional(), x: z.number().optional(), rate: z.number().optional(),
  actual: z.number().nullable().optional(), notes: z.string().max(500).nullable().optional(),
}).openapi('BudgetImportRow');
export const BudgetImport = z.object({ rows: z.array(BudgetImportRow).max(5000) }).openapi('BudgetImport');
export const BudgetImportResult = z.object({ categories: z.number().int(), accounts: z.number().int(), lines: z.number().int() }).openapi('BudgetImportResult');

// ---- Spending ----

export const Vendor = z.object({
  id: Uuid, company_id: Uuid,
  name: z.string().openapi({ example: 'Camera House Rentals' }),
  contact_name: nullableText.openapi({ example: 'Sam Lee' }),
  email: nullableText.openapi({ example: 'rentals@camerahouse.com' }),
  phone: nullableText.openapi({ example: '919-555-0100' }),
  address: nullableText.optional().openapi({ example: '120 Main St, Raleigh, NC' }),
  supplies: nullableText.optional().openapi({ description: 'What they supply', example: 'Camera rental' }),
  w9_collected: z.boolean().openapi({ description: 'A W-9 (or the local equivalent) is on file. The tax ID itself is never stored' }),
  expense_count: z.number().int().openapi({ description: 'Expenses paid to it that you can see; a vendor deletes only with none' }),
  created_at: z.string(), updated_at: z.string(),
}).openapi('Vendor');
export const VendorInput = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  contact_name: z.string().trim().max(120).nullable().optional(),
  email: z.union([z.literal(''), z.email().max(254)]).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  supplies: z.string().trim().max(120).nullable().optional(),
  w9_collected: z.boolean().optional(),
}).openapi('VendorInput');

export const ExpenseMethod = z.enum(['card', 'cash', 'check', 'transfer', 'app', 'petty_cash', 'other']).openapi('ExpenseMethod', {
  description: 'How it was paid: card, cash, check, bank transfer, an app (Venmo, Zelle), petty cash, or something else',
});
export const Expense = z.object({
  id: Uuid, project_id: Uuid,
  account_id: Uuid.nullable().openapi({ description: 'The budget category or account it\'s coded to; blank until someone picks one' }),
  spent_on: date,
  description: z.string().openapi({ example: 'Lens rental, 3 days' }),
  amount: money.openapi({ description: 'The whole amount, tax included. A refund is negative', example: 1200 }),
  tax: money.nullable().openapi({ description: 'How much of the amount was tax', example: 84 }),
  vendor_id: Uuid.nullable().openapi({ description: 'Paid to this vendor…' }),
  person_id: Uuid.nullable().openapi({ description: '…or to this person on the project (never both)' }),
  line_key: Uuid.nullable().optional().openapi({ description: 'The budget line it pays for (optional), in its account; it follows the line into copied versions' }),
  method: ExpenseMethod.nullable(),
  status: ExpenseStatus,
  notes: nullableText,
  po_id: Uuid.nullable().optional().openapi({ description: 'The purchase order it pays (optional)' }),
  float_id: Uuid.nullable().optional().openapi({ description: 'The petty cash float it was paid from (optional); Paid by is then Petty cash' }),
  not_duplicate: z.boolean().optional().openapi({ description: 'A budget manager checked it isn\'t the same as another expense with its date, amount and payee' }),
  submitted_by: Uuid.nullable(),
  reviewed_by: Uuid.nullable().openapi({ description: 'Who approved, rejected or marked it paid' }),
  reviewed_at: z.string().nullable(),
  created_at: z.string(), updated_at: z.string(),
}).openapi('Expense');
export const ExpenseInput = z.object({
  account_id: Uuid.nullable().optional(),
  spent_on: date.optional(),
  description: z.string().trim().min(1).max(200).optional(),
  amount: z.number().min(-1e11).max(1e11).optional(),
  tax: z.number().min(-1e11).max(1e11).nullable().optional(),
  vendor_id: Uuid.nullable().optional(),
  person_id: Uuid.nullable().optional(),
  line_key: Uuid.nullable().optional(),
  method: ExpenseMethod.nullable().optional(),
  status: ExpenseStatus.optional().openapi({ description: 'Only budget managers set anything but submitted' }),
  notes: z.string().max(3000).nullable().optional(),
  not_duplicate: z.boolean().optional().openapi({ description: 'Budget managers only. Cleared when the date, amount or payee changes' }),
  po_id: Uuid.nullable().optional(),
  float_id: Uuid.nullable().optional().openapi({ description: 'An open float; anyone but a budget manager only a float they hold' }),
}).openapi('ExpenseInput');
export const PurchaseOrderStatus = z.enum(['draft', 'approved', 'closed', 'cancelled']).openapi('PurchaseOrderStatus', {
  description: 'draft: requested, commits nothing yet; approved: counts as Committed; closed: done, the rest is released; cancelled: never used',
});
export const PurchaseOrder = z.object({
  id: Uuid, project_id: Uuid,
  number: z.number().int().openapi({ description: 'Shown as PO-001; numbered per project', example: 1 }),
  vendor_id: Uuid.nullable(), account_id: Uuid.nullable(),
  line_key: Uuid.nullable().openapi({ description: 'The budget line it pays for (optional), in its account' }),
  description: z.string().openapi({ example: 'Camera package, 3 shoot days' }),
  amount: money.openapi({ example: 2700 }),
  issued_on: date, status: PurchaseOrderStatus, notes: nullableText,
  created_by: Uuid.nullable().openapi({ description: 'Who requested it' }),
  approved_by: Uuid.nullable(), approved_at: z.string().nullable(),
  created_at: z.string(), updated_at: z.string(),
  billed: money.optional().openapi({ description: 'Approved and paid expenses against it (budget readers)' }),
  expense_count: z.number().int().optional().openapi({ description: 'Expenses naming it, any status, that you can see' }),
}).openapi('PurchaseOrder');
export const PurchaseOrderInput = z.object({
  vendor_id: Uuid.nullable().optional(), account_id: Uuid.nullable().optional(), line_key: Uuid.nullable().optional(),
  description: z.string().trim().min(1).max(200).optional(),
  amount: z.number().min(0).max(1e11).optional(),
  issued_on: date.optional(),
  status: PurchaseOrderStatus.optional().openapi({ description: 'Only budget managers set anything but draft' }),
  notes: z.string().max(3000).nullable().optional(),
}).openapi('PurchaseOrderInput');
export const PettyCashMove = z.object({
  id: Uuid, float_id: Uuid, project_id: Uuid,
  kind: z.enum(['given', 'returned']).openapi({ description: 'given: cash handed to the holder (the first amount or a top-up); returned: cash handed back' }),
  amount: money.openapi({ example: 500 }),
  moved_on: date,
  description: nullableText.openapi({ example: 'Top-up for the Dec 8 receipts' }),
  created_by: Uuid.nullable(), created_at: z.string(),
}).openapi('PettyCashMove');
export const PettyCashMoveInput = z.object({
  kind: z.enum(['given', 'returned']).optional(),
  amount: z.number().positive().max(1e11).optional(),
  moved_on: date.optional(),
  description: z.string().max(200).nullable().optional(),
}).openapi('PettyCashMoveInput');
export const PettyCashFloat = z.object({
  id: Uuid, project_id: Uuid,
  number: z.number().int().openapi({ description: 'Shown as PC-01; numbered per project', example: 1 }),
  holder_id: Uuid.nullable().openapi({ description: 'Who holds the cash (they have budget access)' }),
  purpose: z.string().openapi({ example: 'Art department' }),
  status: z.enum(['open', 'closed']).openapi({ description: 'A float closes only with nothing on hand; a closed one takes no receipts or cash' }),
  notes: nullableText,
  created_by: Uuid.nullable(), closed_at: z.string().nullable(), created_at: z.string(), updated_at: z.string(),
  given: money.openapi({ description: 'Cash given to the holder, top-ups included' }),
  returned: money.openapi({ description: 'Cash handed back' }),
  spent: money.openapi({ description: 'Receipts on it (every expense on it but rejected ones)' }),
  on_hand: money.openapi({ description: 'Given less returned less receipts: the cash the holder should have' }),
  receipt_count: z.number().int().openapi({ description: 'Expenses on it, any status; it deletes only with none' }),
  moves: z.array(PettyCashMove).openapi({ description: 'Cash given and returned, oldest first' }),
}).openapi('PettyCashFloat');
export const PettyCashFloatInput = z.object({
  holder_id: Uuid.optional(),
  purpose: z.string().trim().min(1).max(200).optional(),
  status: z.enum(['open', 'closed']).optional(),
  notes: z.string().max(3000).nullable().optional(),
}).openapi('PettyCashFloatInput');
export const NewPettyCashFloat = PettyCashFloatInput.extend({
  holder_id: Uuid, purpose: z.string().trim().min(1).max(200),
  amount: z.number().positive().max(1e11).optional().openapi({ description: 'Cash given now (recorded as the first Cash given)' }),
  given_on: date.optional(),
}).openapi('NewPettyCashFloat');
export const ExpenseAccount = z.object({
  id: Uuid, parent_id: Uuid.nullable(), number: nullableText, name: z.string(), sort_order: z.number().int(),
}).openapi('ExpenseAccount');
export const ExpenseLine = z.object({
  line_key: Uuid, account_id: Uuid, description: z.string(), sort_order: z.number().int(),
  current: z.boolean().openapi({ description: 'In the baseline version (or the newest, when none is the baseline); others are lines an expense already names' }),
}).openapi('ExpenseLine');
export const Spending = z.object({
  level: BudgetLevel.nullable().openapi({ description: 'Your access to the project\'s budget. Submitters see only their own expenses' }),
  expenses: z.array(Expense),
  accounts: z.array(ExpenseAccount).openapi({ description: 'The budget\'s categories and accounts, names only, to code expenses to' }),
  lines: z.array(ExpenseLine).openapi({ description: 'Budget lines an expense can name, names only' }),
  vendors: z.array(Vendor),
  purchase_orders: z.array(PurchaseOrder).optional().openapi({ description: 'Managers and viewers get every PO; submitters only those they requested' }),
  budget_people: z.array(z.object({ user_id: Uuid, level: BudgetLevel })).optional().openapi({ description: 'Budget managers only: who has budget access (company admins are managers), to pick who holds a float' }),
  floats: z.array(PettyCashFloat).optional().openapi({ description: 'Petty cash floats: managers and viewers get every one; anyone else only floats they hold' }),
}).openapi('Spending');

// ---- Money in (budgeting phase 3) -------------------------------------------------------------

export const FundingKind = z.enum(['investor', 'loan', 'grant', 'sponsor', 'tax_credit', 'presale', 'crowdfunding', 'own_money', 'other']).openapi('FundingKind', {
  description: 'investor (equity), loan, grant, sponsor (product placement too), tax_credit (a rebate, usually received after wrap), presale, crowdfunding, own_money, other',
});
export const FundingStatus = z.enum(['in_talks', 'pledged', 'signed', 'declined']).openapi('FundingStatus', {
  description: 'in_talks: not counted yet; pledged and signed: what\'s still due is expected; declined: nothing more is expected',
});
export const FundingPayment = z.object({
  id: Uuid, source_id: Uuid, project_id: Uuid,
  amount: money.openapi({ example: 25000 }),
  expected_on: date.nullable().openapi({ description: 'When it\'s due (empty: no date yet)' }),
  received_on: date.nullable().openapi({ description: 'When it arrived (empty: still expected)' }),
  description: nullableText.openapi({ example: 'Second tranche, on start of principal photography' }),
  created_by: Uuid.nullable(), created_at: z.string(), updated_at: z.string(),
}).openapi('FundingPayment');
export const FundingPaymentInput = z.object({
  amount: z.number().positive().max(1e11).optional(),
  expected_on: date.nullable().optional(),
  received_on: date.nullable().optional(),
  description: z.string().max(200).nullable().optional(),
}).openapi('FundingPaymentInput');
export const FundingSource = z.object({
  id: Uuid, project_id: Uuid, kind: FundingKind,
  name: z.string().openapi({ example: 'Aunt May' }),
  status: FundingStatus,
  pledged: money.openapi({ description: 'The amount promised in all' }),
  contact_name: nullableText, contact_email: nullableText, contact_phone: nullableText,
  notes: nullableText.openapi({ description: 'The terms (equity share, interest, conditions, payback) and anything else; takes @ mentions' }),
  created_by: Uuid.nullable(), created_at: z.string(), updated_at: z.string(),
  received: money.openapi({ description: 'Payments received' }),
  expected: money.openapi({ description: 'Payments set up but not received yet' }),
  unscheduled: money.openapi({ description: 'Pledged but not set up as a payment yet (never below 0)' }),
  next_expected: date.nullable().openapi({ description: 'The earliest date a payment is still expected' }),
  payments: z.array(FundingPayment).openapi({ description: 'Oldest first' }),
}).openapi('FundingSource');
export const FundingSourceInput = z.object({
  kind: FundingKind.optional(),
  name: z.string().trim().min(1).max(200).optional(),
  status: FundingStatus.optional(),
  pledged: z.number().min(0).max(1e11).optional(),
  contact_name: z.string().max(200).nullable().optional(),
  contact_email: z.string().max(320).nullable().optional(),
  contact_phone: z.string().max(40).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
}).openapi('FundingSourceInput');
export const CashFlowEntry = z.object({
  on_date: date.nullable(),
  kind: z.enum(['received', 'expected', 'unscheduled', 'paid', 'float_given', 'float_returned', 'earlier', 'bills', 'committed']).openapi({
    description: 'received/expected: money in (expected only from pledged or signed sources); unscheduled: pledged, no payment set up; paid: paid expenses (not float receipts); float_given/float_returned: petty cash; earlier: actuals typed into the budget; bills: approved expenses not yet paid; committed: open purchase orders',
  }),
  amount: money,
}).openapi('CashFlowEntry');
export const MoneyIn = z.object({
  level: BudgetLevel.nullable().openapi({ description: 'Your access to the budget. Managers see every source; viewers only the totals' }),
  sources: z.array(FundingSource).openapi({ description: 'Budget managers only; empty for anyone else' }),
  flow: z.array(CashFlowEntry).openapi({ description: 'Money in and out by date and kind, naming no source (managers and viewers)' }),
}).openapi('MoneyIn');

// ---- Script import ----------------------------------------------------------------------

export const ScriptFormat = z.enum(['fdx', 'fountain', 'pdf', 'docx', 'text']).openapi('ScriptFormat', { description: 'The kind of file the draft was read from: Final Draft, Fountain, PDF, Word, or plain text' });
export const ScriptLineKind = z.enum(['heading', 'action', 'character', 'dialogue', 'parenthetical', 'transition', 'shot', 'lyric', 'centered'])
  .openapi('ScriptLineKind', { description: 'What a line of the script is: a scene heading, action, a character\'s name above dialogue, dialogue, a parenthetical, a transition, a shot, a lyric, or centered text' });
export const ScriptColor = z.enum(['white', 'blue', 'pink', 'yellow', 'green', 'goldenrod', 'buff', 'salmon', 'cherry'])
  .openapi('ScriptColor', { description: 'A draft\'s revision color, in the industry order' });
export const ScriptImportStep = z.enum(['scenes', 'characters', 'done']).openapi('ScriptImportStep', { description: 'Where the draft\'s import stands: checking scenes, confirming characters, or done' });

export const ScriptVersion = z.object({
  id: Uuid,
  project_id: Uuid,
  label: z.string().openapi({ example: 'White draft' }),
  format: ScriptFormat,
  file_name: nullableText.openapi({ description: 'The file it was read from. The file itself is not kept.' }),
  page_count: z.number().int().nullable(),
  color: ScriptColor.nullable(),
  import_step: ScriptImportStep,
  is_current: z.boolean().openapi({ description: 'The draft the Script page shows' }),
  created_by: Uuid.nullable(),
  created_at: z.string(),
  updated_at: z.string(),
}).openapi('ScriptVersion');

export const ScriptLine = z.object({
  id: Uuid,
  seq: z.number().int().openapi({ description: 'Its place in the draft, from 0' }),
  kind: ScriptLineKind,
  text: z.string(),
  page: z.number().int().nullable(),
  page_y: z.number().nullable().openapi({ description: 'How far down the page it starts, from 0 (top) to 1 (bottom)' }),
  scene_number: nullableText.openapi({ description: 'Headings: the scene number written in the script' }),
  scene_id: Uuid.nullable().openapi({ description: 'Headings: the scene it made or matched' }),
  character_id: Uuid.nullable().openapi({ description: 'Character lines: the character who speaks' }),
  revised: z.boolean().openapi({ description: 'New or changed since the draft before (an asterisk in the margin)' }),
}).openapi('ScriptLine');

export const ScriptLineInput = z.object({
  kind: ScriptLineKind,
  text: z.string().max(8000),
  page: z.number().int().min(1).max(2000).nullable().optional(),
  page_y: z.number().min(0).max(1).nullable().optional(),
  scene_number: z.string().trim().max(20).nullable().optional(),
  revised: z.boolean().optional(),
});

export const ScriptVersionCreate = z.object({
  label: z.string().trim().min(1).max(80).openapi({ example: 'White draft' }),
  format: ScriptFormat,
  file_name: z.string().trim().max(255).nullable().optional(),
  page_count: z.number().int().min(0).max(2000).nullable().optional(),
  color: ScriptColor.nullable().optional(),
  lines: z.array(ScriptLineInput).min(1).max(20000).openapi({ description: 'The draft\'s lines in order, as read from the file in the browser' }),
}).openapi('ScriptVersionCreate');

export const ScriptVersionUpdate = z.object({
  label: z.string().trim().min(1).max(80).optional(),
  color: ScriptColor.nullable().optional(),
  import_step: z.enum(['scenes', 'characters']).optional().openapi({ description: 'Go back to a step of the import' }),
}).openapi('ScriptVersionUpdate');

export const ScriptLineUpdate = z.object({
  kind: ScriptLineKind.optional().openapi({ description: 'e.g. make a line a scene heading the import missed' }),
  scene_number: z.string().trim().max(20).nullable().optional(),
}).openapi('ScriptLineUpdate');

export const ScriptSceneApply = z.object({
  scenes: z.array(z.object({
    line_id: Uuid.openapi({ description: 'The heading line' }),
    scene_id: Uuid.nullable().openapi({ description: 'An existing scene to match, or null to add a new scene' }),
    number: z.string().trim().min(1).max(20),
    set_name: z.string().trim().max(200).nullable(),
    int_ext: SceneIntExt.nullable(),
    time_of_day: SceneTime.nullable(),
    pages_eighths: z.number().int().min(0).max(8000).nullable(),
  })).max(5000),
  omit: z.array(z.object({
    scene_id: Uuid.openapi({ description: 'A scene the last draft had and this one drops' }),
    sort_order: z.number().int().min(0).openapi({ description: 'Where it stays in the script\'s order (between the scenes around it)' }),
  })).max(5000).optional().openapi({ description: 'Scenes to mark Omitted: they keep their number and place' }),
}).openapi('ScriptSceneApply');

export const ScriptCharacterApply = z.object({
  characters: z.array(z.object({
    cue: z.string().trim().min(1).max(100).openapi({ description: 'The name as written above dialogue, without (V.O.), (CONT\'D) and the like', example: 'RANGER DALE' }),
    character_id: Uuid.nullable().openapi({ description: 'An existing character, or null to add one named `name` (cues given the same name become one character)' }),
    name: z.string().trim().max(100).nullable().optional(),
    kind: CharacterKind.nullable().optional(),
  })).max(2000).openapi({ description: 'Cues left out are not linked to a character' }),
}).openapi('ScriptCharacterApply');

export const ScriptApplyResult = z.object({
  added: z.number().int().openapi({ description: 'Scenes or characters added' }),
  matched: z.number().int().openapi({ description: 'Existing scenes or characters linked' }),
  links: z.number().int().optional().openapi({ description: 'Characters newly linked to scenes' }),
  omitted: z.number().int().optional().openapi({ description: 'Scenes marked Omitted' }),
}).openapi('ScriptApplyResult');

export const ScriptTagKind = z.enum(['character', 'location', 'element']).openapi('ScriptTagKind');

export const ScriptTag = z.object({
  id: Uuid,
  version_id: Uuid,
  project_id: Uuid,
  scene_id: Uuid.nullable().openapi({ description: 'The scene the words are in' }),
  start_line_id: Uuid,
  start_offset: z.number().int().openapi({ description: 'Where the words start in that line\'s text' }),
  end_line_id: Uuid,
  end_offset: z.number().int().openapi({ description: 'Just after the last character, in that line\'s text' }),
  quote: z.string().openapi({ example: 'drone' }),
  kind: ScriptTagKind,
  character_id: Uuid.nullable(),
  location_id: Uuid.nullable(),
  element_id: Uuid.nullable(),
  made_link: z.boolean().openapi({ description: 'Whether this highlight linked the item to the scene (removing the last such highlight removes the link)' }),
  created_by: Uuid.nullable(),
  created_at: z.string(),
}).openapi('ScriptTag');

export const ScriptTagSpan = z.object({
  scene_id: Uuid.nullable(),
  start_line_id: Uuid,
  start_offset: z.number().int().min(0),
  end_line_id: Uuid,
  end_offset: z.number().int().min(0),
  quote: z.string().trim().min(1).max(500),
}).openapi('ScriptTagSpan');

export const ScriptTagCreate = z.object({
  kind: ScriptTagKind,
  item_id: Uuid.optional().openapi({ description: 'The character, location or element; leave out to add a new one named new_name' }),
  new_name: z.string().trim().min(1).max(200).optional().openapi({ example: 'Hero drone' }),
  category_id: Uuid.nullable().optional().openapi({ description: 'A new element\'s category' }),
  spans: z.array(ScriptTagSpan).min(1).max(500).openapi({ description: 'The words to highlight (several for "tag the other mentions")' }),
}).openapi('ScriptTagCreate');

export const ScriptPass = z.object({
  id: Uuid,
  project_id: Uuid,
  scene_id: Uuid,
  kind: ScriptTagKind.openapi({ description: 'The department: character (cast), location, or element with a category' }),
  category_id: Uuid.nullable().openapi({ description: 'For an element pass, the element category (Props, Wardrobe…)' }),
  checked_by: Uuid.nullable(),
  checked_at: z.string(),
}).openapi('ScriptPass');

export const ScriptPassCreate = z.object({
  scene_id: Uuid,
  kind: ScriptTagKind,
  category_id: Uuid.nullable().optional(),
}).openapi('ScriptPassCreate');

export const ScriptTagResult = z.object({
  item_id: Uuid,
  tags: z.array(ScriptTag),
}).openapi('ScriptTagResult');

// ---- Email ------------------------------------------------------------------------

export const EmailStatus = z.object({
  enabled: z.boolean().openapi({ description: 'Whether the app can send emails itself. When false, the web app opens your own email app instead' }),
}).openapi('EmailStatus');

const Address = z.string().trim().toLowerCase().email().max(254);

export const EmailSend = z.object({
  messages: z.array(z.object({
    to: z.array(Address).min(1).max(50).openapi({ description: 'Each address must be someone on one of your projects or in your company whose email you can see' }),
    subject: z.string().trim().min(1).max(200),
    text: z.string().trim().min(1).max(20000).openapi({ description: 'Plain text' }),
  })).min(1).max(100).openapi({ description: 'Each message is sent on its own (no one sees the other messages\' addresses). At most 100 addresses in all' }),
  company_id: Uuid.optional().openapi({ description: 'The company it\'s sent for (or give project_id): its send-as name and reply-to address are used' }),
  project_id: Uuid.optional().openapi({ description: 'The project it\'s sent for: its company\'s send-as name and reply-to address are used' }),
}).openapi('EmailSend');

export const EmailResult = z.object({
  sent: z.number().int().openapi({ description: 'How many messages went' }),
  failed: z.array(z.object({ to: z.array(z.string()), error: z.string() })).openapi({ description: 'Messages that didn\'t go, and why' }),
}).openapi('EmailResult');
