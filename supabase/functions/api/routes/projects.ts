import { createRoute, z } from '@hono/zod-openapi';
import { authed, fail, found, must } from '../context.ts';
import {
  AddPersonResult, DietaryInput, IdParam, MemberParams, Project, ProjectCreate, ProjectDetail, ProjectMember, ProjectMemberAdd, ProjectPersonAdd, ProjectPhase, ProjectPhaseInput, ProjectPhaseUpdate, ProjectType, ProjectTypeInput, ProjectTypeUpdate, ProjectUpdate, RoleIds,
} from '../schemas.ts';
import { body, errors, ok, send, peopleById, rolesByUser, router, secured, setRoles } from './common.ts';

export const projects = router();
const tags = ['Projects'];
const team = ['Project team'];
const typeTags = ['Project types'];

// deno-lint-ignore no-explicit-any
type Row = any;

const clean = (b: z.infer<typeof ProjectUpdate>) => {
  const patch: Row = {};
  for (const [k, v] of Object.entries(b)) if (v !== undefined) patch[k] = typeof v === 'string' && v === '' ? null : v;
  return patch;
};

projects.openapi(createRoute({
  method: 'get', path: '/companies/{id}/projects', tags, security: secured,
  summary: 'Projects in a company',
  description: 'Admins see every project; other people see the projects they are assigned to.',
  request: { params: IdParam },
  responses: { 200: ok(z.array(Project)), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  const { id } = c.req.valid('param');
  return send(c, must(await db.from('projects').select('*').eq('company_id', id).order('created_at')), 200);
});

projects.openapi(createRoute({
  method: 'post', path: '/companies/{id}/projects', tags, security: secured,
  summary: 'Create a project (admins)',
  request: { params: IdParam, ...body(ProjectCreate) },
  responses: { 201: ok(Project, 'Created'), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const { id } = c.req.valid('param');
  const row = must(await db.from('projects').insert({ ...clean(c.req.valid('json')), company_id: id }).select('*').single());
  return send(c, row, 201);
});

projects.openapi(createRoute({
  method: 'get', path: '/projects/{id}', tags, security: secured,
  summary: 'One project',
  request: { params: IdParam },
  responses: { 200: ok(ProjectDetail), 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db, userId } = await authed(c);
  const { id } = c.req.valid('param');
  const p = must<Row & { company_id: string }>(await db.from('projects').select('*').eq('id', id).single());
  const [co, me, view, level] = await Promise.all([
    db.from('companies').select('id, name, budgeting_enabled, script_enabled').eq('id', p.company_id).single(),
    db.from('company_members').select('is_admin').match({ company_id: p.company_id, user_id: userId }).maybeSingle(),
    db.rpc('my_project_view', { pid: id }),
    db.rpc('budget_level', { pid: id }),
  ]);
  return send(c, {
    ...p, company: must(co), can_manage: Boolean(must<{ is_admin: boolean } | null>(me)?.is_admin), view: must<string>(view) ?? 'cast',
    budget_level: level.error ? null : (level.data ?? null),
  }, 200);
});

projects.openapi(createRoute({
  method: 'patch', path: '/projects/{id}', tags, security: secured,
  summary: 'Update a project (admins)',
  request: { params: IdParam, ...body(ProjectUpdate) },
  responses: { 200: ok(Project), 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const { id } = c.req.valid('param');
  return send(c, found(must<Row[]>(await db.from('projects').update(clean(c.req.valid('json'))).eq('id', id).select('*'))), 200);
});

projects.openapi(createRoute({
  method: 'delete', path: '/projects/{id}', tags, security: secured,
  summary: 'Delete a project with its tasks and journal (admins)',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' }, 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const { id } = c.req.valid('param');
  found(must(await db.from('projects').delete().eq('id', id).select('id')));
  return c.body(null, 204);
});

// ---- Team -------------------------------------------------------------------

projects.openapi(createRoute({
  method: 'get', path: '/projects/{id}/members', tags: team, security: secured,
  summary: 'People assigned to a project',
  request: { params: IdParam },
  responses: { 200: ok(z.array(ProjectMember)), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  const { id } = c.req.valid('param');
  const [m, r] = await Promise.all([
    db.from('project_members').select('user_id, joined_at, dietary, dietary_allergy').eq('project_id', id),
    db.from('project_member_roles').select('user_id, role_id').eq('project_id', id),
  ]);
  const members = must<{ user_id: string; joined_at: string; dietary: string | null; dietary_allergy: boolean }[]>(m);
  const roles = rolesByUser(must(r));
  const ids = members.map((x) => x.user_id);
  const byId = await peopleById(db, ids);
  return send(c, members.map((x) => ({
    ...x, profile: byId.get(x.user_id) ?? { id: x.user_id, full_name: null, nickname: null, email: null, phone: null, has_account: true },
    role_ids: roles.get(x.user_id) ?? [],
  })), 200);
});

projects.openapi(createRoute({
  method: 'post', path: '/projects/{id}/members', tags: team, security: secured,
  summary: 'Assign a company member to a project (admins)',
  request: { params: IdParam, ...body(ProjectMemberAdd) },
  responses: { 201: ok(z.object({ user_id: z.uuid(), joined_at: z.string() }), 'Assigned'), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const { id } = c.req.valid('param');
  const { user_id } = c.req.valid('json');
  return send(c, must(await db.from('project_members').insert({ project_id: id, user_id }).select('user_id, joined_at').single()), 201);
});

projects.openapi(createRoute({
  method: 'post', path: '/projects/{id}/people', tags: team, security: secured,
  summary: 'Add someone to a project by email (admins), adding them to the company too if needed',
  description: 'For an email nobody has signed up with yet, give their name (and phone): they are added now, without an account, and join when they sign up with that email. Their project roles start as their company roles.',
  request: { params: IdParam, ...body(ProjectPersonAdd) },
  responses: { 201: ok(AddPersonResult, 'Added, invited (no account yet), or already on the project'), 400: errors[400], 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  const { id } = c.req.valid('param');
  const b = c.req.valid('json');
  const { data, error } = await db.rpc('add_project_person', {
    pid: id, member_email: b.email, member_name: b.name ?? null, member_phone: b.phone ?? null,
  });
  if (error) fail({ ...error, code: 'P0001' });
  return send(c, data as z.infer<typeof AddPersonResult>, 201);
});

projects.openapi(createRoute({
  method: 'delete', path: '/projects/{id}/members/{userId}', tags: team, security: secured,
  summary: 'Remove someone from a project (admins)',
  description: 'They stay in the company.',
  request: { params: MemberParams },
  responses: { 204: { description: 'Removed' }, 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const { id, userId } = c.req.valid('param');
  found(must(await db.from('project_members').delete().match({ project_id: id, user_id: userId }).select('user_id')));
  return c.body(null, 204);
});

projects.openapi(createRoute({
  method: 'put', path: '/projects/{id}/members/{userId}/roles', tags: team, security: secured,
  summary: 'Set someone\'s project roles (admins)',
  description: 'Replaces their project roles with exactly this list.',
  request: { params: MemberParams, ...body(RoleIds) },
  responses: { 200: ok(RoleIds), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const { id, userId } = c.req.valid('param');
  const { role_ids } = c.req.valid('json');
  const error = await setRoles(db, 'project_member_roles', { project_id: id, user_id: userId }, role_ids);
  if (error) fail(error);
  return send(c, { role_ids }, 200);
});

projects.openapi(createRoute({
  method: 'put', path: '/projects/{id}/members/{userId}/dietary', tags: team, security: secured,
  summary: 'Set someone\'s dietary needs on a project (company admins, or the person themselves)',
  description: 'Shown on the call sheet for catering, and on that person\'s own call sheet link. Never on the shared link.',
  request: { params: MemberParams, ...body(DietaryInput) },
  responses: { 204: { description: 'Saved' }, 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const { id, userId } = c.req.valid('param');
  const b = c.req.valid('json');
  const { error } = await db.rpc('set_dietary', { project: id, person: userId, needs: b.needs ?? null, allergy: b.allergy ?? false });
  if (error) fail(error);
  return c.body(null, 204);
});

// ---- Project types (a list company admins set up) -----------------------------

// deno-lint-ignore no-explicit-any
async function typeUsage(db: any, companyId: string) {
  const rows = must<Row[]>(await db.rpc('project_type_usage', { cid: companyId }));
  return new Map(rows.map((u) => [u.id, Number(u.projects)]));
}

projects.openapi(createRoute({
  method: 'get', path: '/companies/{id}/project-types', tags: typeTags, security: secured,
  summary: 'The company\'s project types, in order, with how many projects have each',
  request: { params: IdParam },
  responses: { 200: ok(z.array(ProjectType)), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  const { id } = c.req.valid('param');
  const [rows, used] = await Promise.all([
    db.from('project_types').select('*').eq('company_id', id).order('sort_order').order('name'),
    typeUsage(db, id),
  ]);
  return send(c, must<Row[]>(rows).map((r) => ({ ...r, projects: used.get(r.id) ?? 0 })), 200);
});

projects.openapi(createRoute({
  method: 'post', path: '/companies/{id}/project-types', tags: typeTags, security: secured,
  summary: 'Add a project type (company admins)',
  description: 'Without `sort_order` it goes at the end of the list.',
  request: { params: IdParam, ...body(ProjectTypeInput) },
  responses: { 201: ok(ProjectType, 'Created'), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const { id } = c.req.valid('param');
  const input = c.req.valid('json');
  let sort = input.sort_order;
  if (sort === undefined) {
    const last = must<Row[]>(await db.from('project_types').select('sort_order').eq('company_id', id).order('sort_order', { ascending: false }).limit(1));
    sort = (last[0]?.sort_order ?? 0) + 1;
  }
  const row = must<Row>(await db.from('project_types').insert({ company_id: id, name: input.name, sort_order: sort }).select('*').single());
  return send(c, { ...row, projects: 0 }, 201);
});

projects.openapi(createRoute({
  method: 'patch', path: '/project-types/{id}', tags: typeTags, security: secured,
  summary: 'Rename or reorder a project type (company admins)',
  request: { params: IdParam, ...body(ProjectTypeUpdate) },
  responses: { 200: ok(ProjectType), 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  const { id } = c.req.valid('param');
  const row = found(must<Row[]>(await db.from('project_types').update(c.req.valid('json')).eq('id', id).select('*')));
  return send(c, { ...row, projects: (await typeUsage(db, row.company_id)).get(row.id) ?? 0 }, 200);
});

projects.openapi(createRoute({
  method: 'delete', path: '/project-types/{id}', tags: typeTags, security: secured,
  summary: 'Delete a project type (company admins)',
  description: 'Projects of this type are left with no type.',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' }, 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  found(must(await db.from('project_types').delete().eq('id', c.req.valid('param').id).select('id')));
  return c.body(null, 204);
});

// ---- How many of each thing (the menu's counts) ------------------------------------------------
projects.openapi(createRoute({
  method: 'get', path: '/projects/{id}/counts', tags: ['Projects'], security: secured,
  summary: 'How many tasks, people, scenes, characters, elements, shoot days and locations the project has',
  description: 'For the counts beside each page in the menu. Open tasks only (not done); locations in use only.',
  request: { params: IdParam },
  responses: { 200: ok(z.object({ tasks: z.number(), team: z.number(), scenes: z.number(), characters: z.number(), elements: z.number(), shoot_days: z.number(), locations: z.number() }).openapi('ProjectCounts')), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  const { id } = c.req.valid('param');
  // deno-lint-ignore no-explicit-any
  const n = async (q: any) => { const { count, error } = await q; if (error) fail(error); return count ?? 0; };
  // Count one column only: asking for every column fails where some are hidden (a shoot day's share code).
  const head = (t: string) => db.from(t).select('project_id', { count: 'exact', head: true }).eq('project_id', id);
  const [tasks, team, scenes, characters, elements, shoot_days, locations] = await Promise.all([
    n(head('tasks').neq('status', 'done')), n(head('project_members')), n(head('scenes').neq('status', 'omitted')), n(head('characters')),
    n(head('elements')), n(head('shoot_days')), n(head('project_locations').neq('status', 'not_using')),
  ]);
  return send(c, { tasks, team, scenes, characters, elements, shoot_days, locations }, 200);
});

// ---- Project phases (the Overview's timeline) ------------------------------------------------
const phaseTags = ['Project phases'];

projects.openapi(createRoute({
  method: 'get', path: '/projects/{id}/phases', tags: phaseTags, security: secured,
  summary: "The project's phases (Development, Pre-production, Shoot…), in order",
  request: { params: IdParam },
  responses: { 200: ok(z.array(ProjectPhase)), 401: errors[401] },
}), async (c) => {
  const { db } = await authed(c);
  return send(c, must<Row[]>(await db.from('project_phases').select('*').eq('project_id', c.req.valid('param').id).order('sort_order').order('start_date')), 200);
});

projects.openapi(createRoute({
  method: 'post', path: '/projects/{id}/phases', tags: phaseTags, security: secured,
  summary: 'Add a phase (company admins)',
  description: 'Without `sort_order` it goes at the end.',
  request: { params: IdParam, ...body(ProjectPhaseInput) },
  responses: { 201: ok(ProjectPhase, 'Created'), 400: errors[400], 401: errors[401], 403: errors[403] },
}), async (c) => {
  const { db } = await authed(c);
  const { id } = c.req.valid('param');
  const input = c.req.valid('json');
  let sort = input.sort_order;
  if (sort === undefined) {
    const last = must<Row[]>(await db.from('project_phases').select('sort_order').eq('project_id', id).order('sort_order', { ascending: false }).limit(1));
    sort = (last[0]?.sort_order ?? 0) + 1;
  }
  return send(c, must<Row>(await db.from('project_phases').insert({ ...input, project_id: id, sort_order: sort }).select('*').single()), 201);
});

projects.openapi(createRoute({
  method: 'patch', path: '/phases/{id}', tags: phaseTags, security: secured,
  summary: 'Change a phase: its name, dates or place (company admins)',
  request: { params: IdParam, ...body(ProjectPhaseUpdate) },
  responses: { 200: ok(ProjectPhase), 400: errors[400], 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  return send(c, found(must<Row[]>(await db.from('project_phases').update(c.req.valid('json')).eq('id', c.req.valid('param').id).select('*'))), 200);
});

projects.openapi(createRoute({
  method: 'delete', path: '/phases/{id}', tags: phaseTags, security: secured,
  summary: 'Delete a phase (company admins)',
  request: { params: IdParam },
  responses: { 204: { description: 'Deleted' }, 401: errors[401], 404: errors[404] },
}), async (c) => {
  const { db } = await authed(c);
  found(must(await db.from('project_phases').delete().eq('id', c.req.valid('param').id).select('id')));
  return c.body(null, 204);
});
