// Checks the database schema and security rules against an in-memory Postgres.
// Run with: npm run test:db
import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
const db = new PGlite();
await db.exec(`
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}', email_confirmed_at timestamptz default now());
create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid, user_agent text, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.sub', true), '')::uuid $$;
create role authenticated;
create role anon;
grant usage on schema public, auth to authenticated;
grant execute on all functions in schema auth to authenticated;
`);
for (const f of fs.readdirSync('supabase/migrations').sort()) await db.exec(fs.readFileSync('supabase/migrations/' + f, 'utf8'));
await db.exec(`grant all on all tables in schema public to authenticated; select public.hide_share_token(); select public.hide_contact_columns();`);
// Call sheet links stop working a week after the day; the tests' days are fixed dates, so pin "today".
await db.exec(`create or replace function public.link_cutoff() returns date language sql stable set search_path = public as $$ select date '2026-01-01' $$`);
const U = { a:'00000000-0000-0000-0000-00000000000a', b:'00000000-0000-0000-0000-00000000000b', c:'00000000-0000-0000-0000-00000000000c', d:'00000000-0000-0000-0000-00000000000d' };
for (const [n,id] of Object.entries(U)) await db.query(`insert into auth.users (id,email,raw_user_meta_data) values ($1,$2,$3)`, [id, n+'@x.com', {full_name: n.toUpperCase()}]);
let pass=0, fail=0;
async function as(user, sql, params=[]) {
  await db.exec(`reset role; select set_config('request.jwt.sub', '${user}', false); set role authenticated;`);
  try { const r = await db.query(sql, params); return r.rows; } finally { await db.exec('reset role'); }
}
async function expect(name, fn, check) {
  try { const r = await fn(); if (check(r)) { pass++; } else { fail++; console.log('FAIL', name, JSON.stringify(r)); } }
  catch (e) { if (check(e)) pass++; else { fail++; console.log('FAIL', name, e.message); } }
}
const isErr = (e) => e instanceof Error;
const ok = (r) => !(r instanceof Error);
const len = (n) => (r) => Array.isArray(r) && r.length === n;

// a creates company, becomes admin
const [co] = await as(U.a, `insert into companies (name) values ('Acme Films') returning id`);
const cid = co.id;
await expect('creator is admin', () => as(U.a, `select is_admin from company_members where company_id=$1`, [cid]), r => r[0]?.is_admin === true);
await expect('b cannot see company', () => as(U.b, `select * from companies`), len(0));
await expect('b cannot add self', () => as(U.b, `insert into company_members (company_id,user_id) values ($1,$2)`, [cid,U.b]), isErr);
await expect('a adds b,c,d', () => as(U.a, `insert into company_members (company_id,user_id) values ($1,$2),($1,$3),($1,$4)`, [cid,U.b,U.c,U.d]), ok);
await expect('b sees company', () => as(U.b, `select * from companies`), len(1));
await expect('b sees profiles of company', () => as(U.b, `select * from people`), len(4));
await expect('standard roles visible', () => as(U.b, `select * from roles where company_id is null`), r => r.length === 32);
await expect('b non-admin cannot create role', () => as(U.b, `insert into roles (company_id,name) values ($1,'Drone Pilot')`, [cid]), isErr);
await expect('a creates custom role', () => as(U.a, `insert into roles (company_id,name) values ($1,'Drone Pilot')`, [cid]), ok);
await expect('cannot edit standard role', () => as(U.a, `update roles set name='X' where company_id is null returning id`), len(0));
await expect('b non-admin cannot create project', () => as(U.b, `insert into projects (company_id,name) values ($1,'Nope')`, [cid]), isErr);
const [pr] = await as(U.a, `insert into projects (company_id,name) values ($1,'Night Shoot') returning id`, [cid]);
const pid = pr.id;
await expect('b cannot see project before assignment', () => as(U.b, `select * from projects`), len(0));
await expect('assign b,c to project', () => as(U.a, `insert into project_members (project_id,user_id) values ($1,$2),($1,$3)`, [pid,U.b,U.c]), ok);
const [dir] = await as(U.a, `select id from roles where name='Director'`);
await expect('assign role to b on project', () => as(U.a, `insert into project_member_roles values ($1,$2,$3)`, [pid,U.b,dir.id]), ok);
await expect('b sees project', () => as(U.b, `select * from projects`), len(1));
await expect('d (company, not project) cannot see project', () => as(U.d, `select * from projects`), len(0));
// non-company person
const E='00000000-0000-0000-0000-00000000000e';
await db.query(`insert into auth.users (id,email) values ($1,'e@x.com')`, [E]);
await expect('non company member cannot join project', () => as(U.a, `insert into project_members (project_id,user_id) values ($1,$2)`, [pid,E]), isErr);
// tasks
const [t1] = await as(U.b, `insert into tasks (project_id,title,assignee_id) values ($1,'Scout locations',$2) returning id`, [pid,U.c]);
await expect('subtask', () => as(U.b, `insert into tasks (project_id,parent_id,title) values ($1,$2,'Visit warehouse') returning id`, [pid,t1.id]), len(1));
const [sub] = await as(U.b, `select id from tasks where parent_id=$1`, [t1.id]);
await expect('no loops', () => as(U.b, `update tasks set parent_id=$1 where id=$2`, [sub.id,t1.id]), isErr);
await expect('cannot assign to non-project person', () => as(U.b, `insert into tasks (project_id,title,assignee_id) values ($1,'X',$2)`, [pid,U.d]), isErr);
await expect('d cannot see tasks', () => as(U.d, `select * from tasks`), len(0));
await expect('admin a sees tasks', () => as(U.a, `select * from tasks`), len(2));
// journal
const [priv] = await as(U.b, `insert into journal_entries (project_id,body) values ($1,'private thoughts') returning id`, [pid]);
await as(U.b, `insert into journal_entries (project_id,body,visibility) values ($1,'day 1 wrap','public')`, [pid]);
await expect('c sees only public', () => as(U.c, `select body from journal_entries`), r => r.length===1 && r[0].body==='day 1 wrap');
await expect('admin a sees only public', () => as(U.a, `select body from journal_entries`), len(1));
await expect('d sees none', () => as(U.d, `select body from journal_entries`), len(0));
await expect('c cannot share b entry', () => as(U.c, `insert into journal_entry_shares (entry_id,user_id) values ($1,$2)`, [priv.id,U.c]), isErr);
await expect('b cannot share with non-project d', () => as(U.b, `insert into journal_entry_shares (entry_id,user_id) values ($1,$2)`, [priv.id,U.d]), isErr);
await expect('b shares with c', () => as(U.b, `insert into journal_entry_shares (entry_id,user_id) values ($1,$2)`, [priv.id,U.c]), ok);
await expect('c now sees both', () => as(U.c, `select body from journal_entries`), len(2));
await expect('c cannot edit b entry', () => as(U.c, `update journal_entries set body='hack' returning id`), len(0));
await expect('b sees both', () => as(U.b, `select * from journal_entries`), len(2));
// admin rules
await expect('last admin cannot be demoted', () => as(U.a, `update company_members set is_admin=false where user_id=$1`, [U.a]), isErr);
await expect('removing c from company removes from project', async () => { await as(U.a, `delete from company_members where user_id=$1`, [U.c]); return as(U.a, `select * from project_members where user_id=$1`, [U.c]); }, len(0));
await expect("c's task became unassigned", () => as(U.a, `select assignee_id from tasks where id=$1`, [t1.id]), r => r[0]?.assignee_id === null);
await expect('unassigned task can still be edited', () => as(U.b, `update tasks set status='done' where id=$1 returning id`, [t1.id]), len(1));
await expect('c lost shared entry', () => as(U.c, `select * from journal_entries`), len(0));
await expect('company delete cascades', async () => { await as(U.a, `delete from companies where id=$1`, [cid]); return as(U.a, `select * from projects`); }, len(0));
// step 2: adding people by email
const [co2] = await as(U.a, `insert into companies (name) values ('Second Unit') returning id`);
const c2 = co2.id;
await expect('non-admin cannot add by email', () => as(U.b, `select add_company_member($1,'d@x.com')`, [c2]), isErr);
await expect('add existing user by email', () => as(U.a, `select add_company_member($1,' B@X.com ', false, 'Line Producer') r`, [c2]), r => r[0].r === 'added');
await expect('b is member with title', () => as(U.b, `select title from company_members where company_id=$1 and user_id=$2`, [c2,U.b]), r => r[0]?.title === 'Line Producer');
await expect('adding again says already member', () => as(U.a, `select add_company_member($1,'b@x.com') r`, [c2]), r => r[0].r === 'already_member');
await expect('unknown email rejected', () => as(U.a, `select add_company_member($1,'nobody@x.com')`, [c2]), e => isErr(e) && /Add their name too/.test(e.message));
await expect('bad email rejected', () => as(U.a, `select add_company_member($1,'nope')`, [c2]), isErr);
const N='00000000-0000-0000-0000-0000000000ff';
await db.query(`insert into auth.users (id,email,email_confirmed_at) values ($1,'new@x.com',null)`, [N]);
await expect('unconfirmed account cannot be added', () => as(U.a, `select add_company_member($1,'new@x.com')`, [c2]), isErr);
await db.query(`update auth.users set email_confirmed_at=now() where id=$1`, [N]);
await expect('confirmed account added as admin', () => as(U.a, `select add_company_member($1,'new@x.com', true) r`, [c2]), r => r[0].r === 'added');
await db.query(`update auth.users set email='renamed@x.com' where id=$1`, [N]);
await expect('profile email follows sign-in email', () => as(U.a, `select email from people where id=$1`, [N]), r => r[0]?.email === 'renamed@x.com');
// phone numbers
const P='00000000-0000-0000-0000-0000000000dd';
await db.query(`insert into auth.users (id,email,raw_user_meta_data) values ($1,'p@x.com',$2)`, [P, {full_name:'P', phone:' 404 555 0100 '}]);
await expect('phone from sign-up', () => as(P, `select phone from people where id=$1`, [P]), r => r[0]?.phone === '404-555-0100');
await expect('edit own phone', async () => { await as(U.b, `update profiles set phone='4045550199' where id=$1 returning id`, [U.b]); return as(U.b, `select phone from people where id=$1`, [U.b]); }, len(1));
await expect('cannot edit others phone', () => as(U.b, `update profiles set phone='4045550111' where id=$1 returning id`, [U.a]), len(0));
await expect('co-member sees phone', () => as(U.a, `select phone from people where id=$1`, [U.b]), r => r[0]?.phone === '404-555-0199');
// step 3: custom roles
const [co3] = await as(U.a, `insert into companies (name) values ('Third Co') returning id`);
const c3 = co3.id;
await as(U.a, `select add_company_member($1,'b@x.com')`, [c3]);
await expect('admin adds custom role (trimmed)', () => as(U.a, `insert into roles (company_id,name,department) values ($1,'  Intimacy Coordinator ','  ') returning name, department`, [c3]), r => r[0]?.name === 'Intimacy Coordinator' && r[0]?.department === null);
await expect('custom role cannot copy a standard name', () => as(U.a, `insert into roles (company_id,name) values ($1,'director')`, [c3]), e => isErr(e) && /standard role/.test(e.message));
await expect('cannot rename custom role to a standard name', () => as(U.a, `update roles set name='Gaffer' where company_id=$1`, [c3]), isErr);
await expect('duplicate custom name rejected', () => as(U.a, `insert into roles (company_id,name) values ($1,'intimacy coordinator')`, [c3]), isErr);
await expect('other company can reuse the custom name', () => as(U.a, `insert into roles (company_id,name) values ($1,'Intimacy Coordinator') returning id`, [c2]), len(1));
await expect('non-admin cannot add custom role', () => as(U.b, `insert into roles (company_id,name) values ($1,'Nope')`, [c3]), isErr);
const [ic] = await as(U.a, `select id from roles where company_id=$1`, [c3]);
await as(U.a, `insert into company_member_roles values ($1,$2,$3)`, [c3, U.b, ic.id]);
await expect('role usage counts people', () => as(U.b, `select people from role_usage($1) where role_id=$2`, [c3, ic.id]), r => Number(r[0]?.people) === 1);
await expect('outsider sees no usage', () => as(U.d, `select * from role_usage($1)`, [c3]), len(0));
await expect('non-admin cannot delete custom role', () => as(U.b, `delete from roles where id=$1 returning id`, [ic.id]), len(0));
await expect('admin deletes custom role, assignments go too', async () => { await as(U.a, `delete from roles where id=$1`, [ic.id]); return as(U.a, `select * from company_member_roles where company_id=$1`, [c3]); }, len(0));
// step 4: tasks
const [co4] = await as(U.a, `insert into companies (name) values ('Task Co') returning id`);
await as(U.a, `insert into company_members (company_id,user_id) values ($1,$2),($1,$3)`, [co4.id,U.b,U.d]);
const [p4] = await as(U.a, `insert into projects (company_id,name) values ($1,'Tasks Film') returning id`, [co4.id]);
await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2)`, [p4.id,U.b]);
const [p4b] = await as(U.a, `insert into projects (company_id,name) values ($1,'Other Film') returning id`, [co4.id]);
const [tk] = await as(U.b, `insert into tasks (project_id,title,description) values ($1,'  Book crew  ','  ') returning *`, [p4.id]);
await expect('title trimmed, blank description is null', () => Promise.resolve([tk]), r => r[0].title === 'Book crew' && r[0].description === null);
await expect('blank title refused', () => as(U.b, `insert into tasks (project_id,title) values ($1,'   ')`, [p4.id]), isErr);
await expect('project member creates sub-task', () => as(U.b, `insert into tasks (project_id,parent_id,title) values ($1,$2,'Call gaffer') returning id`, [p4.id,tk.id]), len(1));
await expect('sub-task must stay in the parent project', () => as(U.a, `insert into tasks (project_id,parent_id,title) values ($1,$2,'Wrong')`, [p4b.id,tk.id]), isErr);
await expect('company member off the project cannot add tasks', () => as(U.d, `insert into tasks (project_id,title) values ($1,'Sneaky')`, [p4.id]), isErr);
await expect('company member off the project cannot edit tasks', () => as(U.d, `update tasks set title='X' where id=$1 returning id`, [tk.id]), len(0));
await expect('admin off the project can edit tasks', () => as(U.a, `update tasks set priority='high' where id=$1 returning id`, [tk.id]), len(1));
await expect('assign to project member', () => as(U.b, `update tasks set assignee_id=$1 where id=$2 returning id`, [U.b,tk.id]), len(1));
await expect('deleting a task deletes its sub-tasks', async () => { await as(U.b, `delete from tasks where id=$1`, [tk.id]); return as(U.b, `select * from tasks where project_id=$1`, [p4.id]); }, len(0));
// due times
const [dt] = await as(U.b, `insert into tasks (project_id,title,due_date,due_part) values ($1,'Load in','2027-01-10','morning') returning *`, [p4.id]);
await expect('task due in the morning', () => Promise.resolve([dt]), r => r[0].due_part === 'morning' && r[0].due_time === null);
await expect('exact due time', () => as(U.b, `update tasks set due_part=null, due_time='14:30' where id=$1 returning due_time`, [dt.id]), r => r[0]?.due_time === '14:30:00');
await expect('not both a part of day and a time', () => as(U.b, `update tasks set due_part='evening' where id=$1`, [dt.id]), isErr);
await expect('a time needs a date', () => as(U.b, `update tasks set due_date=null where id=$1`, [dt.id]), isErr);
await expect('bad part of day refused', () => as(U.b, `update tasks set due_time=null, due_part='night' where id=$1`, [dt.id]), isErr);
// task notes
const [nt] = await as(U.b, `insert into tasks (project_id,title) values ($1,'Noted task') returning id`, [p4.id]);
const [note] = await as(U.b, `insert into task_notes (task_id,body) values ($1,'  Called the venue  ') returning *`, [nt.id]);
await expect('note stored trimmed with author', () => Promise.resolve([note]), r => r[0].body === 'Called the venue' && r[0].author_id === U.b);
await expect('many notes per task', () => as(U.b, `insert into task_notes (task_id,body) values ($1,'Second note') returning id`, [nt.id]), len(1));
await expect('blank note refused', () => as(U.b, `insert into task_notes (task_id,body) values ($1,'  ')`, [nt.id]), isErr);
await expect('cannot post as someone else', () => as(U.b, `insert into task_notes (task_id,body,author_id) values ($1,'x',$2)`, [nt.id,U.a]), isErr);
await expect('off-project member cannot read notes', () => as(U.d, `select * from task_notes`), len(0));
await expect('off-project member cannot add notes', () => as(U.d, `insert into task_notes (task_id,body) values ($1,'x')`, [nt.id]), isErr);
await expect('admin reads notes', () => as(U.a, `select * from task_notes where task_id=$1`, [nt.id]), len(2));
await expect('only the author edits a note', () => as(U.a, `update task_notes set body='hack' where id=$1 returning id`, [note.id]), len(0));
await expect('author edits own note', () => as(U.b, `update task_notes set body='Venue confirmed' where id=$1 returning body`, [note.id]), r => r[0]?.body === 'Venue confirmed');
await expect('admin can delete a note', () => as(U.a, `delete from task_notes where id=$1 returning id`, [note.id]), len(1));
await expect('deleting the task deletes its notes', async () => { await as(U.b, `delete from tasks where id=$1`, [nt.id]); return as(U.a, `select * from task_notes`); }, len(0));
// task categories and tags
const [cc] = await as(U.a, `insert into companies (name) values ('Label Co') returning id`);
await as(U.a, `insert into company_members (company_id,user_id) values ($1,$2),($1,$3)`, [cc.id,U.b,U.d]);
const [pc] = await as(U.a, `insert into projects (company_id,name) values ($1,'Label Film') returning id`, [cc.id]);
await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2)`, [pc.id,U.b]);
// project types
await expect('a new company gets the starter project types', () => as(U.b, `select name from project_types where company_id=$1 order by sort_order`, [cc.id]), r => r.map((x) => x.name).join() === 'Short,Feature,Commercial');
await expect('only admins add project types', () => as(U.b, `insert into project_types (company_id,name) values ($1,'Documentary')`, [cc.id]), isErr);
const [ptDoc] = await as(U.a, `insert into project_types (company_id,name,sort_order) values ($1,' Documentary ',4) returning *`, [cc.id]);
await expect('project type name tidied', () => Promise.resolve([ptDoc]), r => r[0].name === 'Documentary');
await expect('duplicate project type refused', () => as(U.a, `insert into project_types (company_id,name) values ($1,'documentary')`, [cc.id]), isErr);
await expect('other company cannot see project types', () => as(U.c, `select * from project_types where company_id=$1`, [cc.id]), len(0));
await expect('admin sets a project type', () => as(U.a, `update projects set project_type_id=$1 where id=$2 returning project_type_id`, [ptDoc.id, pc.id]), r => r[0]?.project_type_id === ptDoc.id);
await expect('non-admin cannot change a project type', () => as(U.b, `update projects set project_type_id=null where id=$1 returning id`, [pc.id]), len(0));
const [ptOther] = await as(U.a, `select id from project_types where company_id=$1 limit 1`, [c3]);
await expect('project type from another company refused', () => as(U.a, `update projects set project_type_id=$1 where id=$2`, [ptOther.id, pc.id]), isErr);
await expect('project type usage counts projects', () => as(U.b, `select projects::int n from project_type_usage($1) where id=$2`, [cc.id, ptDoc.id]), r => r[0]?.n === 1);
await expect('a project type change is logged', () => as(U.a, `select * from audit_log where table_name='project_types' and row_key=$1`, [ptDoc.id]), r => r.length === 1 && r[0].item_label === 'Documentary' && r[0].company_id === cc.id);
await expect('deleting a project type clears it from projects', async () => { await as(U.a, `delete from project_types where id=$1`, [ptDoc.id]); return as(U.b, `select project_type_id from projects where id=$1`, [pc.id]); }, r => r.length === 1 && r[0].project_type_id === null);
await expect('new company gets starter categories', () => as(U.b, `select name from task_categories where company_id=$1 order by sort_order`, [cc.id]), r => r.length === 12 && r[1].name === 'Casting');
await expect('non-admin cannot add a category', () => as(U.b, `insert into task_categories (company_id,name) values ($1,'Stunts')`, [cc.id]), isErr);
const [cat] = await as(U.a, `insert into task_categories (company_id,name) values ($1,' Stunts ') returning *`, [cc.id]);
await expect('admin adds a category, trimmed', () => Promise.resolve([cat]), r => r[0].name === 'Stunts');
await expect('duplicate category name refused', () => as(U.a, `insert into task_categories (company_id,name) values ($1,'stunts')`, [cc.id]), isErr);
await expect('other company cannot see categories', () => as(U.c, `select * from task_categories where company_id=$1`, [cc.id]), len(0));
const [ct] = await as(U.b, `insert into tasks (project_id,title,category_id) values ($1,'Rig the fall',$2) returning *`, [pc.id,cat.id]);
await expect('task gets a category', () => Promise.resolve([ct]), r => r[0].category_id === cat.id);
const [otherCat] = await as(U.a, `select id from task_categories where company_id=$1 limit 1`, [c3]);
await expect('category from another company refused', () => as(U.b, `update tasks set category_id=$1 where id=$2`, [otherCat.id,ct.id]), isErr);
const [tag] = await as(U.b, `insert into task_tags (company_id,name) values ($1,'night') returning *`, [cc.id]);
await expect('member creates a tag on the fly', () => Promise.resolve([tag]), r => r[0].name === 'night');
await expect('duplicate tag refused', () => as(U.b, `insert into task_tags (company_id,name) values ($1,'NIGHT')`, [cc.id]), isErr);
await expect('outsider cannot create a tag', () => as(U.c, `insert into task_tags (company_id,name) values ($1,'x')`, [cc.id]), isErr);
await expect('tag a task', () => as(U.b, `insert into task_tag_links (task_id,tag_id) values ($1,$2) returning tag_id`, [ct.id,tag.id]), len(1));
const [otherTag] = await as(U.a, `insert into task_tags (company_id,name) values ($1,'elsewhere') returning id`, [c3]);
await expect('tag from another company refused', () => as(U.b, `insert into task_tag_links (task_id,tag_id) values ($1,$2)`, [ct.id,otherTag.id]), isErr);
await expect('off-project member cannot tag', () => as(U.d, `delete from task_tag_links where task_id=$1 returning tag_id`, [ct.id]), len(0));
await expect('non-admin cannot rename a tag', () => as(U.b, `update task_tags set name='x' where id=$1 returning id`, [tag.id]), len(0));
await expect('usage counts', () => as(U.b, `select * from task_label_usage($1) where tasks > 0`, [cc.id]), r => r.length === 2);
await expect('deleting a category clears it from tasks', async () => { await as(U.a, `delete from task_categories where id=$1`, [cat.id]); return as(U.b, `select category_id from tasks where id=$1`, [ct.id]); }, r => r[0]?.category_id === null);
await expect('deleting a tag removes it from tasks', async () => { await as(U.a, `delete from task_tags where id=$1`, [tag.id]); return as(U.b, `select * from task_tag_links where task_id=$1`, [ct.id]); }, len(0));
// project locations
const [lp] = await as(U.a, `insert into projects (company_id,name) values ($1,'Location Film') returning id`, [cc.id]);
await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2)`, [lp.id,U.b]);
const [loc] = await as(U.b, `insert into project_locations (project_id,name,address,contact_name,contact_email,contact_phone) values ($1,' Old Mill ',' 1 Mill Rd ','Sam','  SAM@Mill.com ','') returning *`, [lp.id]);
await expect('member adds a location, tidied', () => Promise.resolve([loc]), r => r[0].name === 'Old Mill' && r[0].address === '1 Mill Rd' && r[0].contact_email === 'sam@mill.com' && r[0].contact_phone === null && r[0].created_by === U.b);
await expect('blank location name refused', () => as(U.b, `insert into project_locations (project_id,name) values ($1,'  ')`, [lp.id]), isErr);
await expect('duplicate location name refused', () => as(U.b, `insert into project_locations (project_id,name) values ($1,'old mill')`, [lp.id]), isErr);
await expect('bad contact email refused', () => as(U.b, `update project_locations set contact_email='nope' where id=$1`, [loc.id]), isErr);
await expect('off-project member cannot see locations', () => as(U.d, `select * from project_locations where project_id=$1`, [lp.id]), len(0));
await expect('off-project member cannot add locations', () => as(U.d, `insert into project_locations (project_id,name) values ($1,'Sneaky')`, [lp.id]), isErr);
await expect('outsider cannot see locations', () => as(U.c, `select * from project_locations`), len(0));
await expect('member edits a location', () => as(U.b, `update project_locations set description='Two floors' where id=$1 returning description`, [loc.id]), r => r[0]?.description === 'Two floors');
const [lt] = await as(U.b, `insert into tasks (project_id,title,location_id) values ($1,'Light the mill',$2) returning *`, [lp.id,loc.id]);
await expect('new location is being considered', () => as(U.b, `select status from project_locations where id=$1`, [loc.id]), r => r[0]?.status === 'considering');
await expect('location marked not using', () => as(U.b, `update project_locations set status='not_using' where id=$1 returning status`, [loc.id]), r => r[0]?.status === 'not_using');
await expect('bad location status refused', () => as(U.b, `update project_locations set status='maybe' where id=$1`, [loc.id]), isErr);
await expect('task assigned to a location', () => Promise.resolve([lt]), r => r[0].location_id === loc.id);
await expect('location from another project refused', () => as(U.b, `insert into tasks (project_id,title,location_id) values ($1,'Wrong place',$2)`, [pc.id,loc.id]), isErr);
const [loc2] = await as(U.a, `insert into project_locations (project_id,name) values ($1,'Studio B') returning id`, [lp.id]);
await expect('only the creator or an admin deletes a location', () => as(U.b, `delete from project_locations where id=$1 returning id`, [loc2.id]), len(0));
await expect('deleting a location clears it from tasks', async () => { await as(U.b, `delete from project_locations where id=$1`, [loc.id]); return as(U.b, `select location_id from tasks where id=$1`, [lt.id]); }, r => r[0]?.location_id === null);
// people's details: admins edit name and phone and add contacts; only you change your email
await expect('admin edits a member name and phone', async () => { await as(U.a, `update profiles set full_name=' Bea B ', phone='(404) 555 0100' where id=$1 returning id`, [U.b]); return as(U.a, `select full_name, phone from people where id=$1`, [U.b]); }, r => r[0]?.full_name === 'Bea B' && r[0]?.phone === '404-555-0100');
await expect('non-admin cannot edit another member', () => as(U.b, `update profiles set full_name='Hacked' where id=$1 returning id`, [U.d]), len(0));
await expect('outsider cannot edit a member', () => as(E, `update profiles set full_name='Hacked' where id=$1 returning id`, [U.b]), len(0));
await expect('admin marks a member invited, shown on people', async () => { await as(U.a, `update profiles set invited_at=now() where id=$1 returning id`, [U.b]); return as(U.a, `select invited_at from people where id=$1`, [U.b]); }, r => r[0]?.invited_at != null);
await expect('non-admin cannot mark another member invited', () => as(U.b, `update profiles set invited_at=now() where id=$1 returning id`, [U.d]), len(0));
await expect('admin cannot change a member email', () => as(U.a, `update profiles set email='new@x.com' where id=$1`, [U.b]), isErr);
await expect('you cannot change your profile email directly', () => as(U.b, `update profiles set email='new@x.com' where id=$1`, [U.b]), isErr);
await expect('you edit your own phone', async () => { await as(U.b, `update profiles set phone='+1 404.555.0199' where id=$1 returning id`, [U.b]); return as(U.b, `select phone from people where id=$1`, [U.b]); }, r => r[0]?.phone === '404-555-0199');
await expect('sign-in email change still reaches the profile', async () => { await db.query(`update auth.users set email='b2@x.com' where id=$1`, [U.b]); return as(U.b, `select email from people where id=$1`, [U.b]); }, r => r[0]?.email === 'b2@x.com');
const [pc1] = await as(U.a, `insert into person_contacts (user_id,kind,value,label) values ($1,'email','  Bea@Work.COM ',' Work ') returning *`, [U.b]);
await expect('admin adds an email for a member, tidied', () => Promise.resolve([pc1]), r => r[0].value === 'bea@work.com' && r[0].label === 'Work' && r[0].created_by === U.a);
await expect('the person sees their contacts', () => as(U.b, `select * from person_contacts where user_id=$1`, [U.b]), len(1));
await expect('company colleague on no shared project does not see the contacts', () => as(U.d, `select * from person_contacts where user_id=$1`, [U.b]), len(0));
await expect('outsider cannot see the contacts', () => as(E, `select * from person_contacts`), len(0));
await expect('non-admin cannot add contacts for others', () => as(U.d, `insert into person_contacts (user_id,kind,value) values ($1,'phone','404 555 0101')`, [U.b]), isErr);
await expect('you add your own phone', () => as(U.b, `insert into person_contacts (user_id,kind,value,label) values ($1,'phone','404 555 0102','Home') returning id`, [U.b]), len(1));
await expect('bad extra email refused', () => as(U.a, `insert into person_contacts (user_id,kind,value) values ($1,'email','nope')`, [U.b]), isErr);
await expect('duplicate extra contact refused', () => as(U.a, `insert into person_contacts (user_id,kind,value) values ($1,'email','BEA@work.com')`, [U.b]), isErr);
await expect('contact cannot move to another person', () => as(U.a, `update person_contacts set user_id=$1 where id=$2 returning user_id`, [U.d, pc1.id]), r => r[0]?.user_id === U.b);
await expect('non-admin cannot delete others contacts', () => as(U.d, `delete from person_contacts where id=$1 returning id`, [pc1.id]), len(0));
await expect('admin deletes a member contact', () => as(U.a, `delete from person_contacts where id=$1 returning id`, [pc1.id]), len(1));
// nicknames
await expect('admin sets a member nickname, tidied', async () => { await as(U.a, `update profiles set nickname='  Bee ' where id=$1 returning id`, [U.b]); return as(U.a, `select nickname from people where id=$1`, [U.b]); }, r => r[0]?.nickname === 'Bee');
await expect('you set your own nickname', async () => { await as(U.d, `update profiles set nickname='Dee' where id=$1 returning id`, [U.d]); return as(U.d, `select nickname from people where id=$1`, [U.d]); }, r => r[0]?.nickname === 'Dee');
await expect('non-admin cannot set another nickname', () => as(U.d, `update profiles set nickname='X' where id=$1 returning id`, [U.b]), len(0));
await expect('blank nickname is cleared', async () => { await as(U.b, `update profiles set nickname='  ' where id=$1 returning id`, [U.b]); return as(U.b, `select nickname from people where id=$1`, [U.b]); }, r => r[0]?.nickname === null);
await expect('overlong nickname refused', () => as(U.b, `update profiles set nickname=repeat('x', 61) where id=$1`, [U.b]), isErr);
// project roles start as the person's company roles
const [co7] = await as(U.a, `insert into companies (name) values ('Role Copy Co') returning id`);
await as(U.a, `insert into company_members (company_id,user_id) values ($1,$2),($1,$3)`, [co7.id,U.b,U.d]);
const [r7] = await as(U.a, `insert into roles (company_id,name) values ($1,'Boom Op') returning id`, [co7.id]);
const [std] = await as(U.a, `select id from roles where company_id is null order by name limit 1`);
await as(U.a, `insert into company_member_roles (company_id,user_id,role_id) values ($1,$2,$3),($1,$2,$4)`, [co7.id,U.b,r7.id,std.id]);
const [p7] = await as(U.a, `insert into projects (company_id,name) values ($1,'Copy Film') returning id`, [co7.id]);
await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2),($1,$3)`, [p7.id,U.b,U.d]);
await expect('a colleague on a shared project sees the contacts', () => as(U.d, `select * from person_contacts where user_id=$1`, [U.b]), r => r.length >= 1);
await expect('and their phone and email', () => as(U.d, `select email, phone from people where id=$1`, [U.b]), r => r[0]?.email && r[0]?.phone);
await expect('new project member gets their company roles', () => as(U.a, `select role_id from project_member_roles where project_id=$1 and user_id=$2`, [p7.id,U.b]), r => r.length === 2 && r.some(x => x.role_id === r7.id) && r.some(x => x.role_id === std.id));
await expect('member with no company roles starts with none', () => as(U.a, `select * from project_member_roles where project_id=$1 and user_id=$2`, [p7.id,U.d]), len(0));
await expect('project roles can then differ', async () => { await as(U.a, `delete from project_member_roles where project_id=$1 and user_id=$2 and role_id=$3`, [p7.id,U.b,std.id]); return as(U.a, `select * from company_member_roles where company_id=$1 and user_id=$2`, [co7.id,U.b]); }, len(2));
// phone and email formats
await expect('phone digits become ###-###-####', async () => { await as(U.b, `update profiles set phone='404.555.0123' where id=$1 returning id`, [U.b]); return as(U.b, `select phone from people where id=$1`, [U.b]); }, r => r[0]?.phone === '404-555-0123');
await expect('leading 1 dropped', async () => { await as(U.b, `update profiles set phone='1 (404) 555-0124' where id=$1 returning id`, [U.b]); return as(U.b, `select phone from people where id=$1`, [U.b]); }, r => r[0]?.phone === '404-555-0124');
await expect('international kept as + digits', async () => { await as(U.b, `update profiles set phone='+44 20 7946 0958' where id=$1 returning id`, [U.b]); return as(U.b, `select phone from people where id=$1`, [U.b]); }, r => r[0]?.phone === '+442079460958');
await expect('short phone refused', () => as(U.b, `update profiles set phone='555-0100' where id=$1`, [U.b]), isErr);
await expect('letters in phone refused', () => as(U.b, `update profiles set phone='404-CALL-NOW' where id=$1`, [U.b]), isErr);
await expect('blank phone cleared', async () => { await as(U.b, `update profiles set phone='  ' where id=$1 returning id`, [U.b]); return as(U.b, `select phone from people where id=$1`, [U.b]); }, r => r[0]?.phone === null);
await expect('contact phone formatted', () => as(U.b, `insert into person_contacts (user_id,kind,value) values ($1,'phone','4045550177') returning value`, [U.b]), r => r[0]?.value === '404-555-0177');
await expect('contact email without dot refused', () => as(U.b, `insert into person_contacts (user_id,kind,value) values ($1,'email','bea@work')`, [U.b]), isErr);
await expect('contact email with space refused', () => as(U.b, `insert into person_contacts (user_id,kind,value) values ($1,'email','bea smith@work.com')`, [U.b]), isErr);
await expect('contact email double dot refused', () => as(U.b, `insert into person_contacts (user_id,kind,value) values ($1,'email','bea..b@work.com')`, [U.b]), isErr);
await expect('good contact email kept, lowercased', () => as(U.b, `insert into person_contacts (user_id,kind,value) values ($1,'email',' Bea.O''Neil+films@Work.co.uk ') returning value`, [U.b]), r => r[0]?.value === "bea.o'neil+films@work.co.uk");
const [locF] = await as(U.b, `insert into project_locations (project_id,name) values ($1,'Barn') returning id`, [lp.id]);
await expect('location phone formatted', () => as(U.b, `update project_locations set contact_phone='404 555 0188' where id=$1 returning contact_phone`, [locF.id]), r => r[0]?.contact_phone === '404-555-0188');
await expect('location bad phone refused', () => as(U.b, `update project_locations set contact_phone='12345' where id=$1`, [locF.id]), isErr);
await expect('location email without domain ending refused', () => as(U.b, `update project_locations set contact_email='sam@mill.c' where id=$1`, [locF.id]), isErr);
await expect('location edit leaves other fields alone', () => as(U.b, `update project_locations set name='Old Mill 2' where id=$1 returning contact_phone, contact_email`, [locF.id]), r => r[0]?.contact_phone === '404-555-0188' && r[0]?.contact_email === null);
await db.query(`insert into auth.users (id,email,raw_user_meta_data) values ($1,'q@x.com',$2)`, ['00000000-0000-0000-0000-0000000000f1', {full_name:'Q', phone:'call me'}]);
await expect('odd sign-up phone does not block sign-up', () => db.query(`select phone from profiles where id='00000000-0000-0000-0000-0000000000f1'`).then(r => r.rows), r => r[0]?.phone === 'call me');
// people without an account yet
const [coP] = await as(U.a, `insert into companies (name) values ('Invite Co') returning id`);
await as(U.a, `insert into company_members (company_id,user_id) values ($1,$2)`, [coP.id,U.b]);
const [pjP] = await as(U.a, `insert into projects (company_id,name) values ($1,'Invite Film') returning id`, [coP.id]);
const [ip] = await as(U.a, `select add_project_person($1,' Zed@New.com ','Zed Zee','4045550142') r`, [pjP.id]);
const zid = ip.r.user_id;
await expect('admin adds someone without an account to a project', () => Promise.resolve([ip]), r => r[0].r.result === 'invited' && !!zid);
await expect('waiting profile made', () => as(U.a, `select full_name, email, phone, has_account from people where id=$1`, [zid]), r => r[0]?.full_name === 'Zed Zee' && r[0]?.email === 'zed@new.com' && r[0]?.phone === '404-555-0142' && r[0]?.has_account === false);
await expect('they are in the company and project', () => as(U.a, `select (select count(*) from company_members where user_id=$1 and company_id=$2) c, (select count(*) from project_members where user_id=$1 and project_id=$3) p`, [zid, coP.id, pjP.id]), r => Number(r[0].c) === 1 && Number(r[0].p) === 1);
await expect('non-admin cannot add people to a project', () => as(U.b, `select add_project_person($1,'y@new.com','Y')`, [pjP.id]), isErr);
await expect('bad email refused when adding', () => as(U.a, `select add_project_person($1,'zed@new','Zed')`, [pjP.id]), isErr);
await expect('adding the same email again finds the same person', () => as(U.a, `select add_company_person($1,'zed@new.com') r`, [coP.id]), r => r[0].r.user_id === zid && r[0].r.result === 'already_member');
const [rl] = await as(U.a, `select id from roles where company_id is null order by name limit 1`);
await as(U.a, `insert into company_member_roles (company_id,user_id,role_id) values ($1,$2,$3)`, [coP.id, zid, rl.id]);
const [zt] = await as(U.a, `insert into tasks (project_id,title,assignee_id) values ($1,'Scout barn',$2) returning id`, [pjP.id, zid]);
await expect('admin fixes a waiting person email', async () => { await as(U.a, `update profiles set email='Zed@New.org' where id=$1 returning id`, [zid]); return as(U.a, `select email from people where id=$1`, [zid]); }, r => r[0]?.email === 'zed@new.org');
await as(U.a, `update profiles set email='zed@new.com' where id=$1`, [zid]);
await expect('cannot mark yourself as having an account', () => as(U.a, `update profiles set has_account=false where id=$1`, [U.a]), isErr);
const Z = '00000000-0000-0000-0000-0000000000e1';
await db.query(`insert into auth.users (id,email,raw_user_meta_data,email_confirmed_at) values ($1,'zed@new.com',$2,null)`, [Z, {full_name:'Zed Z', phone:''}]);
await expect('unconfirmed sign-up does not claim yet', () => as(U.a, `select has_account from profiles where id=$1`, [zid]), r => r[0]?.has_account === false);
await db.query(`update auth.users set email_confirmed_at=now() where id=$1`, [Z]);
await expect('confirming claims the waiting profile', () => as(Z, `select id, full_name, phone, has_account from people where id=$1`, [Z]), r => r[0]?.has_account === true && r[0]?.full_name === 'Zed Z' && r[0]?.phone === '404-555-0142');
await expect('old waiting profile is gone', () => as(U.a, `select id from profiles where id=$1`, [zid]), len(0));
await expect('claimed person sees the company and project', () => as(Z, `select (select count(*) from companies where id=$1) c, (select count(*) from projects where id=$2) p`, [coP.id, pjP.id]), r => Number(r[0].c) === 1 && Number(r[0].p) === 1);
await expect('their task and roles moved with them', () => as(Z, `select (select assignee_id from tasks where id=$1) a, (select count(*) from company_member_roles where user_id=$2) r, (select count(*) from project_member_roles where user_id=$2) pr`, [zt.id, Z]), r => r[0].a === Z && Number(r[0].r) === 1 && Number(r[0].pr) === 0);
const [ip2] = await as(U.a, `select add_company_person($1,'gone@new.com','Gone') r`, [coP.id]);
await as(U.a, `delete from company_members where company_id=$1 and user_id=$2`, [coP.id, ip2.r.user_id]);
await expect('removing a waiting person from their last company deletes them', () => db.query(`select * from profiles where id=$1`, [ip2.r.user_id]).then(r => r.rows), len(0));
const Y = '00000000-0000-0000-0000-0000000000e2';
await as(U.a, `select add_company_person($1,'yan@new.com','Yan') r`, [coP.id]);
await db.query(`insert into auth.users (id,email,raw_user_meta_data) values ($1,'yan@new.com',$2)`, [Y, {full_name:'Yan Y'}]);
await expect('already-confirmed sign-up claims at once', () => as(Y, `select count(*) n from company_members where user_id=$1 and company_id=$2`, [Y, coP.id]), r => Number(r[0].n) === 1);
await db.query(`delete from auth.users where id=$1`, [Y]);
await expect('deleting an account deletes its profile', () => db.query(`select * from profiles where id=$1`, [Y]).then(r => r.rows), len(0));
// start dates
const [st] = await as(U.a, `insert into tasks (project_id,title,start_date,start_part,due_date) values ($1,'Build set','2026-12-01','morning','2026-12-04') returning *`, [pjP.id]);
await expect('task with a start and due date', () => Promise.resolve([st]), r => r[0].start_date && r[0].start_part === 'morning');
await expect('due before start refused', () => as(U.a, `update tasks set due_date='2026-11-30' where id=$1`, [st.id]), e => isErr(e) && /before the start/.test(e.message));
await expect('start part and time together refused', () => as(U.a, `update tasks set start_time='09:00' where id=$1`, [st.id]), isErr);
await expect('clearing the start clears its time', () => as(U.a, `update tasks set start_date=null where id=$1 returning start_part`, [st.id]), r => r[0]?.start_part === null);
await expect('start on the due day is fine', () => as(U.a, `update tasks set start_date='2026-12-04', start_time='08:00' where id=$1 returning start_time`, [st.id]), r => r[0]?.start_time?.startsWith('08:00'));
// scenes and shots
const [sc] = await as(U.b, `insert into scenes (project_id,number,set_name,int_ext,time_of_day,pages_eighths,characters,location_id) values ($1,' 12A ',' INT. DINER ','int','night',11,'Maya, Leo',$2) returning *`, [lp.id, locF.id]);
await expect('member adds a scene, tidied, at the end', () => Promise.resolve([sc]), r => r[0].number === '12A' && r[0].set_name === 'INT. DINER' && r[0].status === 'not_scheduled' && r[0].sort_order === 1 && r[0].created_by === U.b);
const [sc2] = await as(U.b, `insert into scenes (project_id,number) values ($1,'14') returning *`, [lp.id]);
await expect('next scene goes after it', () => Promise.resolve([sc2]), r => r[0].sort_order === 2);
await expect('duplicate scene number refused', () => as(U.b, `insert into scenes (project_id,number) values ($1,'12a')`, [lp.id]), isErr);
await expect('blank scene number refused', () => as(U.b, `insert into scenes (project_id,number) values ($1,'  ')`, [lp.id]), isErr);
await expect('bad time of day refused', () => as(U.b, `update scenes set time_of_day='noon' where id=$1`, [sc.id]), isErr);
await expect('negative pages refused', () => as(U.b, `update scenes set pages_eighths=-1 where id=$1`, [sc.id]), isErr);
const [farLoc] = await as(U.a, `insert into project_locations (project_id,name) values ($1,'Far Away') returning id`, [pjP.id]);
await expect('scene location from another project refused', () => as(U.b, `update scenes set location_id=$1 where id=$2`, [farLoc.id, sc.id]), isErr);
await expect('off-project member cannot see scenes', () => as(U.d, `select * from scenes where project_id=$1`, [lp.id]), len(0));
await expect('outsider cannot add a scene', () => as(U.c, `insert into scenes (project_id,number) values ($1,'99')`, [lp.id]), isErr);
await expect('scene cannot move project', () => as(U.a, `update scenes set project_id=$1 where id=$2 returning project_id`, [pjP.id, sc.id]), r => r[0]?.project_id === lp.id);
const [sh1] = await as(U.b, `insert into shots (scene_id,description,size,lens,est_minutes) values ($1,' Wide of diner ','Wide','24mm',30) returning *`, [sc.id]);
await expect('shot takes its scene project, first in order', () => Promise.resolve([sh1]), r => r[0].project_id === lp.id && r[0].sort_order === 1 && r[0].description === 'Wide of diner' && r[0].done === false);
const [sh2] = await as(U.b, `insert into shots (scene_id,description) values ($1,'Insert on envelope') returning *`, [sc.id]);
await expect('second shot is second', () => Promise.resolve([sh2]), r => r[0].sort_order === 2);
await expect('blank shot refused', () => as(U.b, `insert into shots (scene_id,description) values ($1,' ')`, [sc.id]), isErr);
await expect('outsider cannot add a shot', () => as(U.c, `insert into shots (scene_id,description) values ($1,'Sneaky')`, [sc.id]), isErr);
await expect('off-project member cannot see shots', () => as(U.d, `select * from shots where scene_id=$1`, [sc.id]), len(0));
await expect('shot cannot move scene', () => as(U.b, `update shots set scene_id=$1 where id=$2 returning scene_id`, [sc2.id, sh1.id]), r => r[0]?.scene_id === sc.id);
await expect('mark a shot done and reorder', () => as(U.b, `update shots set done=true, sort_order=3 where id=$1 returning done, sort_order`, [sh1.id]), r => r[0]?.done === true && r[0]?.sort_order === 3);
await expect('shot note records its writer', () => as(U.a, `update shots set notes='Use the slider' where id=$1 returning note_by`, [sh1.id]), r => r[0]?.note_by === U.a);
await expect('too long a shot refused', () => as(U.b, `update shots set est_minutes=2000 where id=$1`, [sh1.id]), isErr);
const [sc3] = await as(U.a, `insert into scenes (project_id,number) values ($1,'20') returning id`, [lp.id]);
await expect('only the creator or an admin deletes a scene', () => as(U.b, `delete from scenes where id=$1 returning id`, [sc3.id]), len(0));
await expect('anyone on the project deletes a shot', () => as(U.b, `delete from shots where id=$1 returning id`, [sh2.id]), len(1));
await expect('deleting a location clears it from scenes', async () => { await as(U.a, `delete from project_locations where id=$1`, [locF.id]); return as(U.b, `select location_id from scenes where id=$1`, [sc.id]); }, r => r[0]?.location_id === null);
// scene notes
const [sn] = await as(U.b, `insert into scene_notes (scene_id,body) values ($1,'  Check the diner sign  ') returning *`, [sc.id]);
await expect('member adds a scene note, trimmed and signed', () => Promise.resolve([sn]), r => r[0].body === 'Check the diner sign' && r[0].author_id === U.b);
await expect('many notes per scene', () => as(U.a, `insert into scene_notes (scene_id,body) values ($1,'Admin note') returning id`, [sc.id]), len(1));
await expect('blank scene note refused', () => as(U.b, `insert into scene_notes (scene_id,body) values ($1,'  ')`, [sc.id]), isErr);
await expect('cannot post a scene note as someone else', () => as(U.b, `insert into scene_notes (scene_id,body,author_id) values ($1,'x',$2)`, [sc.id, U.a]), isErr);
await expect('off-project member cannot read scene notes', () => as(U.d, `select * from scene_notes`), len(0));
await expect('outsider cannot add a scene note', () => as(U.c, `insert into scene_notes (scene_id,body) values ($1,'x')`, [sc.id]), isErr);
await expect('only the author edits a scene note', () => as(U.a, `update scene_notes set body='hack' where id=$1 returning id`, [sn.id]), len(0));
await expect('author edits own scene note', () => as(U.b, `update scene_notes set body='Sign is fixed' where id=$1 returning body`, [sn.id]), r => r[0]?.body === 'Sign is fixed');
await expect('scene note cannot move scene', () => as(U.b, `update scene_notes set scene_id=$1 where id=$2 returning scene_id`, [sc2.id, sn.id]), r => r[0]?.scene_id === sc.id);
const [an] = await as(U.a, `select id from scene_notes where body='Admin note'`);
await expect('member cannot delete someone else\'s scene note', () => as(U.b, `delete from scene_notes where id=$1 returning id`, [an.id]), len(0));
await expect('admin can delete a scene note', () => as(U.a, `delete from scene_notes where id=$1 returning id`, [sn.id]), len(1));
await expect('deleting a scene deletes its shots', async () => { await as(U.b, `delete from scenes where id=$1`, [sc.id]); return as(U.a, `select * from shots where scene_id=$1`, [sc.id]); }, len(0));
await expect('deleting a scene deletes its notes', () => as(U.a, `select * from scene_notes where scene_id=$1`, [sc.id]), len(0));
// characters
const [chp] = await as(U.a, `insert into projects (company_id,name) values ($1,'Character Film') returning id`, [cc.id]);
await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2),($1,$3)`, [chp.id, U.b, U.d]);
const [ch1] = await as(U.b, `insert into characters (project_id,name,cast_number,kind,age_range) values ($1,'  Ellie ',1,'lead',' 30s ') returning *`, [chp.id]);
await expect('member adds a character, tidied, open for casting', () => Promise.resolve([ch1]), r => r[0].name === 'Ellie' && r[0].age_range === '30s' && r[0].casting_status === 'open' && r[0].created_by === U.b);
await expect('duplicate character name refused', () => as(U.b, `insert into characters (project_id,name) values ($1,'ellie')`, [chp.id]), isErr);
await expect('duplicate cast number refused', () => as(U.b, `insert into characters (project_id,name,cast_number) values ($1,'Mark',1)`, [chp.id]), isErr);
await expect('comma in a name refused', () => as(U.b, `insert into characters (project_id,name) values ($1,'Mark, Jr')`, [chp.id]), isErr);
await expect('outsider cannot add a character', () => as(U.c, `insert into characters (project_id,name) values ($1,'Nope')`, [chp.id]), isErr);
await expect('off-project person cannot see characters', () => as(U.d, `select * from characters where project_id=$1`, [lp.id]), len(0));
await expect('actor must be on the team', () => as(U.b, `update characters set actor_id=$1 where id=$2`, [U.c, ch1.id]), isErr);
await expect('picking an actor marks the character cast', () => as(U.b, `update characters set actor_id=$1 where id=$2 returning casting_status`, [U.d, ch1.id]), r => r[0]?.casting_status === 'cast');
await expect('status can still be set by hand', () => as(U.b, `update characters set casting_status='offered' where id=$1 returning casting_status`, [ch1.id]), r => r[0]?.casting_status === 'offered');
await expect('character cannot move project', () => as(U.b, `update characters set project_id=$1 where id=$2 returning project_id`, [lp.id, ch1.id]), r => r[0]?.project_id === chp.id);
// scene links, from the scene's Characters text and from links
const [chs] = await as(U.b, `insert into scenes (project_id,number,characters) values ($1,'1','Mark, ellie , Ranger Dale') returning id`, [chp.id]);
await expect('names in a scene link characters, adding new ones', () => as(U.b, `select c.name from scene_characters l join characters c on c.id=l.character_id where l.scene_id=$1 order by c.name`, [chs.id]),
  r => r.map((x) => x.name).join('|') === 'Ellie|Mark|Ranger Dale');
await expect('the scene shows the names by cast number, then name', () => as(U.b, `select characters from scenes where id=$1`, [chs.id]), r => r[0]?.characters === 'Ellie, Mark, Ranger Dale');
const [mark] = await as(U.b, `select id from characters where project_id=$1 and name='Mark'`, [chp.id]);
await expect('new characters are added by whoever typed them', () => as(U.b, `select created_by from characters where id=$1`, [mark.id]), r => r[0]?.created_by === U.b);
await expect('a look note on a link', () => as(U.b, `update scene_characters set look_note=' Muddy jacket ' where scene_id=$1 and character_id=$2 returning look_note`, [chs.id, ch1.id]), r => r[0]?.look_note === 'Muddy jacket');
await as(U.b, `update scenes set characters='Ellie' where id=$1`, [chs.id]);
await expect('removing names removes links, keeps the rest and their notes', () => as(U.b, `select look_note from scene_characters where scene_id=$1`, [chs.id]), r => r.length === 1 && r[0].look_note === 'Muddy jacket');
await expect('removed names stay as characters', () => as(U.b, `select count(*)::int n from characters where project_id=$1`, [chp.id]), r => r[0].n === 3);
await as(U.b, `insert into scene_characters (scene_id,character_id) values ($1,$2)`, [chs.id, mark.id]);
await expect('a link added from the character updates the scene', () => as(U.b, `select characters from scenes where id=$1`, [chs.id]), r => r[0]?.characters === 'Ellie, Mark');
await as(U.b, `update characters set name='Marcus', cast_number=2 where id=$1`, [mark.id]);
await expect('renaming a character renames it in its scenes', () => as(U.b, `select characters from scenes where id=$1`, [chs.id]), r => r[0]?.characters === 'Ellie, Marcus');
const [otherCh] = await as(U.b, `insert into characters (project_id,name) values ($1,'Waitress') returning id`, [lp.id]);
await expect('character from another project refused', () => as(U.b, `insert into scene_characters (scene_id,character_id) values ($1,$2)`, [chs.id, otherCh.id]), isErr);
await expect('outsider cannot link', () => as(U.c, `insert into scene_characters (scene_id,character_id) values ($1,$2)`, [chs.id, otherCh.id]), isErr);
// notes
const [chn] = await as(U.b, `insert into character_notes (character_id,body) values ($1,' Has a scar on her left hand ') returning *`, [ch1.id]);
await expect('character note tidied', () => Promise.resolve([chn]), r => r[0].body === 'Has a scar on her left hand' && r[0].author_id === U.b);
await expect('only the author edits a character note', () => as(U.d, `update character_notes set body='x' where id=$1 returning id`, [chn.id]), len(0));
await expect('outsider cannot read character notes', () => as(U.c, `select * from character_notes`), len(0));
await expect('member cannot delete someone else\'s character', () => as(U.d, `delete from characters where id=$1 returning id`, [ch1.id]), len(0));
await expect('character changes are logged', () => as(U.a, `select table_name from audit_log where project_id=$1 and table_name in ('characters','scene_characters','character_notes')`, [chp.id]),
  r => ['characters', 'scene_characters', 'character_notes'].every((t) => r.some((x) => x.table_name === t)));
await as(U.a, `delete from project_members where project_id=$1 and user_id=$2`, [chp.id, U.d]);
await expect('taking the actor off the team clears them', () => as(U.b, `select actor_id, casting_status from characters where id=$1`, [ch1.id]), r => r[0]?.actor_id === null && r[0]?.casting_status === 'offered');
await as(U.a, `delete from characters where id=$1`, [ch1.id]);
await expect('deleting a character removes it from its scenes', () => as(U.b, `select characters from scenes where id=$1`, [chs.id]), r => r[0]?.characters === 'Marcus');
await expect('and its notes are logged against it', () => as(U.a, `select project_id from audit_log where table_name='character_notes' and action='delete'`), r => r.length === 1 && r[0].project_id === chp.id);
// dietary needs and team member notes
const [tnp] = await as(U.a, `insert into projects (company_id,name) values ($1,'Notes Film') returning id`, [cc.id]);
await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2),($1,$3)`, [tnp.id, U.b, U.d]);
await expect('the person sets their own dietary needs', () => as(U.b, `select set_dietary($1,$2,'  Vegetarian ',false)`, [tnp.id, U.b]), ok);
await expect('stored tidied', () => as(U.d, `select dietary, dietary_allergy from project_members where project_id=$1 and user_id=$2`, [tnp.id, U.b]), r => r[0]?.dietary === 'Vegetarian' && r[0]?.dietary_allergy === false);
await expect('someone else on the team cannot set them', () => as(U.d, `select set_dietary($1,$2,'Vegan',false)`, [tnp.id, U.b]), isErr);
await expect('an admin can set anyone\'s', () => as(U.a, `select set_dietary($1,$2,'Peanut allergy',true)`, [tnp.id, U.d]), ok);
await expect('blank needs clear the allergy flag', async () => { await as(U.a, `select set_dietary($1,$2,'  ',true)`, [tnp.id, U.b]); return as(U.b, `select dietary, dietary_allergy from project_members where project_id=$1 and user_id=$2`, [tnp.id, U.b]); }, r => r[0]?.dietary === null && r[0]?.dietary_allergy === false);
await expect('outsiders cannot set dietary needs', () => as(U.c, `select set_dietary($1,$2,'x',false)`, [tnp.id, U.c]), isErr);
await expect('direct edits by members are refused', () => as(U.b, `update project_members set dietary='x' where project_id=$1 and user_id=$2 returning user_id`, [tnp.id, U.b]), len(0));
const types = await as(U.b, `select id, name from team_note_types where company_id=$1 order by sort_order`, [cc.id]);
await expect('each company starts with note types', () => Promise.resolve(types), r => r.length === 7 && r[0].name === 'General');
await expect('members cannot add note types', () => as(U.b, `insert into team_note_types (company_id,name) values ($1,'Pets')`, [cc.id]), isErr);
await expect('admins add note types', () => as(U.a, `insert into team_note_types (company_id,name) values ($1,' Pets ') returning name`, [cc.id]), r => r[0]?.name === 'Pets');
const travel = types.find((t) => t.name === 'Travel');
const [tn1] = await as(U.a, `insert into team_notes (project_id,user_id,type_id,body) values ($1,$2,$3,' Flies in Dec 6 ') returning *`, [tnp.id, U.d, travel.id]);
await expect('admin adds a note about someone', () => Promise.resolve([tn1]), r => r[0].body === 'Flies in Dec 6' && r[0].author_id === U.a);
await expect('the person sees notes about them', () => as(U.d, `select * from team_notes`), len(1));
await expect('others on the team do not', () => as(U.b, `select * from team_notes`), len(0));
await expect('members cannot add notes about others', () => as(U.b, `insert into team_notes (project_id,user_id,body) values ($1,$2,'x')`, [tnp.id, U.d]), isErr);
await expect('a person adds a note about themselves', () => as(U.b, `insert into team_notes (project_id,user_id,body) values ($1,$2,'Out on Dec 8 afternoon') returning id`, [tnp.id, U.b]), len(1));
await expect('the person cannot edit the admin\'s note', () => as(U.d, `update team_notes set body='x' where id=$1 returning id`, [tn1.id]), len(0));
await expect('or delete it', () => as(U.d, `delete from team_notes where id=$1 returning id`, [tn1.id]), len(0));
const [otherCo] = await as(U.c, `insert into companies (name) values ('Other Co') returning id`);
const [otherType] = await as(U.c, `select id from team_note_types where company_id=$1 limit 1`, [otherCo.id]);
await expect('a note type from another company is refused', () => as(U.a, `update team_notes set type_id=$1 where id=$2`, [otherType.id, tn1.id]), isErr);
await expect('team notes are logged', () => as(U.a, `select subject_user_id from audit_log where table_name='team_notes' and action='insert' and project_id=$1`, [tnp.id]), r => r.length === 2);
await as(U.a, `delete from team_note_types where id=$1`, [travel.id]);
await expect('deleting a type keeps its notes', () => as(U.a, `select type_id from team_notes where id=$1`, [tn1.id]), r => r.length === 1 && r[0].type_id === null);
await as(U.a, `delete from project_members where project_id=$1 and user_id=$2`, [tnp.id, U.d]);
await expect('taking someone off the project removes notes about them', () => as(U.a, `select * from team_notes where user_id=$1`, [U.d]), len(0));
// shoot days and call sheets
// Crew on a project: a role outside the Cast department (people with no roles count as cast).
const crewRole = (await db.query(`select id from roles where company_id is null and name='Gaffer'`)).rows[0].id;
const castRole = (await db.query(`select id from roles where company_id is null and name='Actor'`)).rows[0].id;
const makeCrew = (pid, uid) => db.query(`insert into project_member_roles values ($1,$2,$3) on conflict do nothing`, [pid, uid, crewRole]);
await makeCrew(lp.id, U.b);
const [sdLoc] = await as(U.b, `insert into project_locations (project_id,name,parking,nearest_hospital) values ($1,'Diner',' Lot behind ','  St. Mary ER ') returning *`, [lp.id]);
await expect('location parking and hospital tidied', () => Promise.resolve([sdLoc]), r => r[0].parking === 'Lot behind' && r[0].nearest_hospital === 'St. Mary ER');
const [scA] = await as(U.b, `insert into scenes (project_id,number) values ($1,'30') returning id`, [lp.id]);
const [day] = await as(U.b, `insert into shoot_days (project_id,shoot_date,crew_call,version) values ($1,'2027-03-12','16:00',5) returning id, version, created_by`, [lp.id]);
const [sdLoc2] = await as(U.b, `insert into project_locations (project_id,name,nearest_hospital) values ($1,'Park','County General') returning *`, [lp.id]);
await expect('a day gets its locations, in order', async () => {
  await as(U.b, `insert into shoot_day_locations (shoot_day_id,location_id) values ($1,$2)`, [day.id, sdLoc.id]);
  await as(U.b, `insert into shoot_day_locations (shoot_day_id,location_id) values ($1,$2)`, [day.id, sdLoc2.id]);
  return as(U.b, `select location_id, project_id, sort_order from shoot_day_locations where shoot_day_id=$1 order by sort_order`, [day.id]);
}, r => r.length === 2 && r[0].location_id === sdLoc.id && r[1].location_id === sdLoc2.id && r[0].project_id === lp.id && r[0].sort_order < r[1].sort_order);
await expect('same location twice on a day refused', () => as(U.b, `insert into shoot_day_locations (shoot_day_id,location_id) values ($1,$2)`, [day.id, sdLoc.id]), isErr);
await expect('member adds a shoot day, unsent', () => Promise.resolve([day]), r => r[0].version === 0 && r[0].created_by === U.b);
await expect('version cannot be set by hand', () => as(U.b, `update shoot_days set version=9 where id=$1 returning version`, [day.id]), r => r[0]?.version === 0);
await expect('day location from another project refused', () => as(U.b, `insert into shoot_day_locations (shoot_day_id,location_id) values ($1,$2)`, [day.id, farLoc.id]), isErr);
await expect('outsider cannot add a day location', () => as(U.c, `insert into shoot_day_locations (shoot_day_id,location_id) values ($1,$2)`, [day.id, sdLoc2.id]), isErr);
await expect('off-project member cannot see day locations', () => as(U.d, `select * from shoot_day_locations where shoot_day_id=$1`, [day.id]), len(0));
await expect('off-project member cannot see days', () => as(U.d, `select id from shoot_days where project_id=$1`, [lp.id]), len(0));
await expect('outsider cannot add a day', () => as(U.c, `insert into shoot_days (project_id,shoot_date) values ($1,'2027-03-13')`, [lp.id]), isErr);
await expect('scene goes on the day', () => as(U.b, `insert into shoot_day_items (shoot_day_id,kind,scene_id) values ($1,'scene',$2) returning project_id, sort_order`, [day.id, scA.id]), r => r[0]?.project_id === lp.id && r[0]?.sort_order === 1);
await expect('scene on a day is scheduled', () => as(U.b, `select status from scenes where id=$1`, [scA.id]), r => r[0]?.status === 'scheduled');
await expect('same scene twice refused', () => as(U.b, `insert into shoot_day_items (shoot_day_id,kind,scene_id) values ($1,'scene',$2)`, [day.id, scA.id]), isErr);
await expect('meal break with a time', () => as(U.b, `insert into shoot_day_items (shoot_day_id,kind,at_time) values ($1,'meal','22:00') returning sort_order`, [day.id]), r => r[0]?.sort_order === 2);
await expect('company move needs words', () => as(U.b, `insert into shoot_day_items (shoot_day_id,kind) values ($1,'move')`, [day.id]), isErr);
await expect('scene item needs a scene', () => as(U.b, `insert into shoot_day_items (shoot_day_id,kind) values ($1,'scene')`, [day.id]), isErr);
const [scFar] = await as(U.a, `insert into scenes (project_id,number) values ($1,'1') returning id`, [pjP.id]);
await expect('scene from another project refused', () => as(U.b, `insert into shoot_day_items (shoot_day_id,kind,scene_id) values ($1,'scene',$2)`, [day.id, scFar.id]), isErr);
await expect('call someone on the project', () => as(U.b, `insert into shoot_day_calls (shoot_day_id,user_id,call_time,character_name,confirmed_version) values ($1,$2,'15:30',' Maya ',7) returning *`, [day.id, U.b]), r => r[0]?.character_name === 'Maya' && r[0]?.confirmed_version === 0);
await expect('cannot call someone off the project', () => as(U.b, `insert into shoot_day_calls (shoot_day_id,user_id) values ($1,$2)`, [day.id, U.d]), isErr);
await expect('cannot confirm before it is sent', () => as(U.b, `select mark_call_sheet($1,true)`, [day.id]), isErr);
await expect('send the call sheet', () => as(U.b, `select publish_call_sheet($1) v`, [day.id]), r => r[0]?.v === 1);
await expect('sent stamp', () => as(U.b, `select version, sent_by from shoot_days where id=$1`, [day.id]), r => r[0]?.version === 1 && r[0]?.sent_by === U.b);
await expect('outsider cannot send', () => as(U.c, `select publish_call_sheet($1)`, [day.id]), isErr);
await expect('confirm cannot be faked by update', () => as(U.b, `update shoot_day_calls set confirmed_version=1 where shoot_day_id=$1 returning confirmed_version`, [day.id]), r => r[0]?.confirmed_version === 0);
await expect('person confirms', async () => { await as(U.b, `select mark_call_sheet($1,true)`, [day.id]); return as(U.b, `select viewed_version, confirmed_version from shoot_day_calls where shoot_day_id=$1`, [day.id]); }, r => r[0]?.viewed_version === 1 && r[0]?.confirmed_version === 1);
await expect('admin not called cannot confirm', () => as(U.a, `select mark_call_sheet($1,true)`, [day.id]), isErr);
await expect('new version needs a new confirm', async () => { await as(U.b, `select publish_call_sheet($1)`, [day.id]); return as(U.b, `select d.version, c.confirmed_version from shoot_days d join shoot_day_calls c on c.shoot_day_id=d.id where d.id=$1`, [day.id]); }, r => r[0]?.version === 2 && r[0]?.confirmed_version === 1);
await expect('a reminder alerts whoever has not confirmed the latest version', async () => { await as(U.a, `select remind_unconfirmed($1)`, [day.id]); return as(U.b, `select kind, actor_id from alerts where item_id=$1 and kind='call_reminder'`, [day.id]); }, r => r.length === 1 && r[0].actor_id === U.a);
await expect('outsiders cannot send reminders', () => as(U.c, `select remind_unconfirmed($1)`, [day.id]), isErr);
await expect('a person can turn call reminders off', () => as(U.b, `update profiles set alert_mutes='{call_reminder}' where id=$1 returning alert_mutes`, [U.b]), r => r[0]?.alert_mutes?.[0] === 'call_reminder');
await expect('then reminders don\'t reach them', async () => { await as(U.b, `delete from alerts where kind='call_reminder' and item_id=$1`, [day.id]).catch(() => {}); await db.query(`delete from alerts where kind='call_reminder' and user_id=$1`, [U.b]); await as(U.a, `select remind_unconfirmed($1)`, [day.id]); return as(U.b, `select * from alerts where item_id=$1 and kind='call_reminder'`, [day.id]); }, len(0));
await expect('an unknown alert kind cannot be turned off', () => as(U.b, `update profiles set alert_mutes='{everything}' where id=$1`, [U.b]), isErr);
await expect('nobody else chooses someone\'s alerts', () => as(U.a, `update profiles set alert_mutes='{}' where id=$1`, [U.b]), (r) => isErr(r) || r.length === 0);
await as(U.b, `update profiles set alert_mutes='{}' where id=$1`, [U.b]);
await db.query(`delete from alerts where kind='call_reminder' and user_id=$1`, [U.b]);
await as(U.a, `select remind_unconfirmed($1)`, [day.id]);
await expect('reminder emails say what it is', () => db.query(`select alert_email_text(a) as t from alerts a where kind='call_reminder' and item_id=$1`, [day.id]).then((x) => x.rows), r => /asked you to confirm your call/.test(r[0]?.t ?? ''));
await expect('editing a day keeps its version', () => as(U.b, `update shoot_days set notes='Rain' where id=$1 returning version`, [day.id]), r => r[0]?.version === 2);
// who wrote each note kept in a field
await expect('day note records its writer', () => as(U.b, `select note_by, note_at from shoot_days where id=$1`, [day.id]), r => r[0]?.note_by === U.b && r[0]?.note_at);
await expect('changing the day note moves it to the new writer', () => as(U.a, `update shoot_days set notes='Rain after 3' where id=$1 returning note_by`, [day.id]), r => r[0]?.note_by === U.a);
await expect('other day edits keep the note writer', () => as(U.b, `update shoot_days set title='Diner' where id=$1 returning note_by`, [day.id]), r => r[0]?.note_by === U.a);
await expect('note writer cannot be faked', () => as(U.b, `update shoot_days set note_by=$2 where id=$1 returning note_by`, [day.id, U.b]), r => r[0]?.note_by === U.a);
await expect('clearing the day note clears its writer', () => as(U.b, `update shoot_days set notes='  ' where id=$1 returning note_by, note_at`, [day.id]), r => r[0]?.note_by === null && r[0]?.note_at === null);
await expect('a note under the title records its writer', () => as(U.b, `update shoot_days set note=' Night shoot ' where id=$1 returning note, title_note_by, title_note_at`, [day.id]), r => r[0]?.note === 'Night shoot' && r[0]?.title_note_by === U.b && r[0]?.title_note_at);
await expect('changing the note under the title moves it to the new writer', () => as(U.a, `update shoot_days set note='Company move after lunch' where id=$1 returning title_note_by`, [day.id]), r => r[0]?.title_note_by === U.a);
await expect('other day edits keep the title note writer', () => as(U.b, `update shoot_days set title='Diner night' where id=$1 returning note, title_note_by`, [day.id]), r => r[0]?.note === 'Company move after lunch' && r[0]?.title_note_by === U.a);
await expect('the title note writer cannot be faked', () => as(U.b, `update shoot_days set title_note_by=$2 where id=$1 returning title_note_by`, [day.id, U.b]), r => r[0]?.title_note_by === U.a);
await expect('clearing the note under the title clears its writer', () => as(U.b, `update shoot_days set note='  ' where id=$1 returning note, title_note_by, title_note_at`, [day.id]), r => r[0]?.note === null && r[0]?.title_note_by === null && r[0]?.title_note_at === null);
await expect('a note under the title that is too long is refused', () => as(U.b, `update shoot_days set note=$2 where id=$1`, [day.id, 'x'.repeat(2001)]), isErr);
await as(U.b, `update shoot_days set note='Night shoot' where id=$1`, [day.id]);
await expect('the note under the title is logged on the day', () => as(U.a, `select changed, after->>'note' as note from audit_log where table_name='shoot_days' and row_key=$1 and 'note'=any(changed) order by id desc limit 1`, [day.id]), r => r[0]?.note === 'Night shoot' && r[0].changed.includes('note'));
await expect('schedule note records its writer', () => as(U.b, `insert into shoot_day_items (shoot_day_id,kind,label) values ($1,'note','Quiet on set') returning note_by, note_at`, [day.id]), r => r[0]?.note_by === U.b && r[0]?.note_at);
await expect('company move is not a note', () => as(U.b, `insert into shoot_day_items (shoot_day_id,kind,label) values ($1,'move','To the park') returning note_by`, [day.id]), r => r[0]?.note_by === null);
await expect('call note records its writer', () => as(U.a, `update shoot_day_calls set note='Bring boots' where shoot_day_id=$1 returning note_by`, [day.id]), r => r[0]?.note_by === U.a);
await expect('viewing keeps the call note writer', async () => { await as(U.b, `select mark_call_sheet($1,false)`, [day.id]); return as(U.b, `select note_by from shoot_day_calls where shoot_day_id=$1`, [day.id]); }, r => r[0]?.note_by === U.a);
// personal call sheet links
await db.exec(`grant usage on schema public to anon;`);
async function asAnon(sql, params=[]) {
  await db.exec(`reset role; select set_config('request.jwt.sub', '', false); set role anon;`);
  try { const r = await db.query(sql, params); return r.rows; } finally { await db.exec('reset role'); }
}
const [bCall] = await as(U.b, `select link_token from shoot_day_calls where shoot_day_id=$1 and user_id=$2`, [day.id, U.b]);
await expect('each call gets a link token', () => Promise.resolve(bCall), r => /^[0-9a-f-]{36}$/.test(r?.link_token));
await expect('link token cannot be changed', () => as(U.b, `update shoot_day_calls set link_token=gen_random_uuid() where shoot_day_id=$1 returning link_token`, [day.id]), r => r[0]?.link_token === bCall.link_token);
await expect('anon cannot read calls directly', () => asAnon(`select * from shoot_day_calls`), isErr);
const [sheetRow] = await asAnon(`select call_sheet_for_link($1) s`, [bCall.link_token]);
await expect('link opens the sheet without signing in', () => Promise.resolve(sheetRow.s), s => s?.me === U.b && s.day.version === 2 && s.day.note === 'Night shoot' && s.calls.length === 1 && s.project.name && Array.isArray(s.items) && s.scenes.length === 1);
await expect('link sheet lists every location in order', () => Promise.resolve(sheetRow.s), s => s.locations?.length === 2 && s.locations[0].name === 'Diner' && s.locations[0].nearest_hospital === 'St. Mary ER' && s.locations[1].name === 'Park' && !('location' in s));
await expect('a scene with no location has none on the sheet', () => Promise.resolve(sheetRow.s), s => s.scenes[0].location_name === null && s.scenes[0].location_id === null);
await expect('link sheet has no emails', () => Promise.resolve(JSON.stringify(sheetRow.s)), s => !s.includes('@x.com'));
await expect('opening the link counts as viewed', () => as(U.b, `select viewed_version from shoot_day_calls where shoot_day_id=$1`, [day.id]), r => r[0]?.viewed_version === 2);
await expect('sheet says not confirmed yet', () => Promise.resolve(sheetRow.s), s => s.confirmed === false);
await expect('confirm from the link without signing in', async () => { await asAnon(`select confirm_call_sheet_link($1)`, [bCall.link_token]); return as(U.b, `select confirmed_version from shoot_day_calls where shoot_day_id=$1`, [day.id]); }, r => r[0]?.confirmed_version === 2);
await expect('sheet then shows confirmed', () => asAnon(`select call_sheet_for_link($1) s`, [bCall.link_token]), r => r[0]?.s?.confirmed === true);
await as(U.b, `select set_dietary($1,$2,'Shellfish allergy',true)`, [lp.id, U.b]);
await as(U.b, `update characters set cast_number=1, actor_id=$2 where project_id=$1 and name='Maya'`, [lp.id, U.b]);
await expect('a personal link shows the reader\'s characters and own dietary needs', () => asAnon(`select call_sheet_for_link($1) s`, [bCall.link_token]),
  r => { const me = r[0]?.s?.calls?.find((c) => c.user_id === U.b); return me?.characters?.[0]?.name === 'Maya' && me.characters[0].cast_number === 1 && me.dietary?.needs === 'Shellfish allergy' && me.dietary.allergy === true; });
await expect('unknown link cannot confirm', () => asAnon(`select confirm_call_sheet_link(gen_random_uuid())`), isErr);
await expect('unknown link shows nothing', () => asAnon(`select call_sheet_for_link(gen_random_uuid()) s`), r => r[0]?.s === null);
// Call sheet print layout: modern by default, one of three values, and on the links.
await expect('a project prints the modern call sheet by default', () => as(U.a, `select call_sheet_layout from projects where id=(select project_id from shoot_days where id=$1)`, [day.id]), r => r[0]?.call_sheet_layout === 'modern');
await expect('the layout must be modern, one_page or both', () => as(U.a, `update projects set call_sheet_layout='poster' where id=(select project_id from shoot_days where id=$1)`, [day.id]), isErr);
await expect('a non-admin cannot change the layout', () => as(U.b, `update projects set call_sheet_layout='both' where id=(select project_id from shoot_days where id=$1) returning id`, [day.id]), len(0));
await expect('an admin turns on both layouts', () => as(U.a, `update projects set call_sheet_layout='both' where id=(select project_id from shoot_days where id=$1) returning id`, [day.id]), len(1));
await expect('a personal link carries the layout', () => asAnon(`select call_sheet_for_link($1) s`, [bCall.link_token]), r => r[0]?.s?.project?.call_sheet_layout === 'both');
await as(U.a, `update projects set call_sheet_phones=true where id=(select project_id from shoot_days where id=$1)`, [day.id]);
await expect('a personal link carries the phones setting', () => asAnon(`select call_sheet_for_link($1) s`, [bCall.link_token]), r => r[0]?.s?.project?.call_sheet_phones === true);
await as(U.a, `update projects set call_sheet_phones=false where id=(select project_id from shoot_days where id=$1)`, [day.id]);
const [sdLoc3] = await as(U.b, `insert into project_locations (project_id,name) values ($1,'Warehouse') returning id`, [lp.id]);
const [scB] = await as(U.b, `insert into scenes (project_id,number,location_id) values ($1,'31',$2) returning id`, [lp.id, sdLoc3.id]);
await expect('a scene location missing from the day is added at the end', async () => {
  await as(U.b, `insert into shoot_day_items (shoot_day_id,kind,scene_id) values ($1,'scene',$2)`, [day.id, scB.id]);
  return as(U.b, `select location_id from shoot_day_locations where shoot_day_id=$1 order by sort_order`, [day.id]);
}, r => r.length === 3 && r[0].location_id === sdLoc.id && r[1].location_id === sdLoc2.id && r[2].location_id === sdLoc3.id);
await expect('a scene location already on the day is not added twice', async () => {
  await as(U.b, `update scenes set location_id=$2 where id=$1`, [scB.id, sdLoc.id]);
  return as(U.b, `select location_id from shoot_day_locations where shoot_day_id=$1 and location_id=$2`, [day.id, sdLoc.id]);
}, len(1));
const [sdLoc4] = await as(U.b, `insert into project_locations (project_id,name) values ($1,'Beach') returning id`, [lp.id]);
await as(U.a, `insert into company_members (company_id,user_id) values ($1,$2)`, [cc.id, U.c]);
await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2)`, [lp.id, U.c]);
await expect('cast changing a scene location does not add it to the day', async () => {
  await as(U.c, `update scenes set location_id=$2 where id=$1`, [scA.id, sdLoc4.id]);
  return as(U.b, `select location_id from shoot_day_locations where shoot_day_id=$1 and location_id=$2`, [day.id, sdLoc4.id]);
}, len(0));
await expect('the scene still takes the cast member\'s change', () => as(U.b, `select location_id from scenes where id=$1`, [scA.id]), r => r[0]?.location_id === sdLoc4.id);
await expect('crew changing it adds it to the day once', async () => {
  await as(U.b, `update scenes set location_id=null where id=$1`, [scA.id]);
  await as(U.b, `update scenes set location_id=$2 where id=$1`, [scA.id, sdLoc4.id]);
  return as(U.b, `select location_id from shoot_day_locations where shoot_day_id=$1 order by sort_order`, [day.id]);
}, r => r.at(-1).location_id === sdLoc4.id && r.filter((x) => x.location_id === sdLoc4.id).length === 1);
await as(U.a, `delete from project_members where project_id=$1 and user_id=$2`, [lp.id, U.c]);
await as(U.a, `delete from company_members where company_id=$1 and user_id=$2`, [cc.id, U.c]);
const [aheadLoc] = await as(U.b, `insert into project_locations (project_id,name) values ($1,'Harbor') returning id`, [lp.id]);
const [scNext] = await as(U.b, `insert into scenes (project_id,number,set_name,location_id) values ($1,'40','Dock',$2) returning id`, [lp.id, aheadLoc.id]);
const [ahead] = await as(U.b, `insert into shoot_days (project_id,shoot_date) values ($1,'2027-03-20') returning id`, [lp.id]);
await expect('the following day gains the scene location', async () => {
  await as(U.b, `insert into shoot_day_items (shoot_day_id,kind,scene_id) values ($1,'scene',$2)`, [ahead.id, scNext.id]);
  return as(U.b, `select location_id from shoot_day_locations where shoot_day_id=$1`, [ahead.id]);
}, r => r.length === 1 && r[0].location_id === aheadLoc.id);
await expect('the advance schedule names each scene location', () => asAnon(`select call_sheet_for_link($1) s`, [bCall.link_token]), r => {
  const s = r[0]?.s;
  const today = s?.scenes?.find((x) => x.number === '30');
  return today?.location_name === 'Beach' && s.next_day?.locations?.[0]?.name === 'Harbor'
    && s.next_day.scenes[0].location_name === 'Harbor' && s.next_day.scenes[0].set_name === 'Dock';
});
const [dayShare] = await as(U.b, `select share_call_sheet($1, true) t`, [day.id]);
await expect('the shared sheet names the scene location', () => asAnon(`select call_sheet_for_share($1) s`, [dayShare.t]), r => {
  const s = r[0]?.s;
  return s?.day?.note === 'Night shoot' && s?.scenes?.find((x) => x.number === '30')?.location_name === 'Beach' && s.next_day?.scenes?.[0]?.location_name === 'Harbor';
});
await as(U.b, `select share_call_sheet($1, false)`, [day.id]);
await as(U.b, `delete from shoot_day_items where scene_id=$1`, [scB.id]);
await as(U.b, `delete from shoot_days where id=$1`, [ahead.id]);
const [day2] = await as(U.a, `insert into shoot_days (project_id,shoot_date) values ($1,'2027-03-13') returning id`, [lp.id]);
await expect('only the creator or an admin deletes a day', () => as(U.b, `delete from shoot_days where id=$1 returning id`, [day2.id]), len(0));
await expect('leaving the project removes their calls', async () => { await as(U.a, `delete from project_members where project_id=$1 and user_id=$2`, [lp.id, U.b]); return as(U.a, `select * from shoot_day_calls where shoot_day_id=$1`, [day.id]); }, len(0));
await expect('deleting a scene removes it from days', async () => { await as(U.a, `delete from scenes where id=$1`, [scA.id]); return as(U.a, `select * from shoot_day_items where shoot_day_id=$1 and kind='scene'`, [day.id]); }, len(0));
// ---- audit trail ----
const [ac] = await as(U.a, `insert into companies (name) values ('Audit Co') returning id`);
await as(U.a, `insert into company_members (company_id,user_id) values ($1,$2),($1,$3)`, [ac.id, U.b, U.c]);
const [ap] = await as(U.a, `insert into projects (company_id,name) values ($1,'Audit Film') returning id`, [ac.id]);
await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2),($1,$3)`, [ap.id, U.b, U.c]);
const [at1] = await as(U.b, `insert into tasks (project_id,title) values ($1,'Book crane') returning id`, [ap.id]);
await expect('adding a task is logged with who and what', () => as(U.a, `select * from audit_log where table_name='tasks' and row_key=$1`, [at1.id]),
  r => r.length === 1 && r[0].action === 'insert' && r[0].actor_id === U.b && !!r[0].actor_name && r[0].item_label === 'Book crane' && r[0].project_id === ap.id && r[0].company_id === ac.id && r[0].after?.title === 'Book crane' && r[0].before === null && r[0].source === 'app');
await as(U.b, `update tasks set title='Book big crane', status='in_progress' where id=$1`, [at1.id]);
await expect('a change keeps before, after and the changed fields', () => as(U.a, `select * from audit_log where table_name='tasks' and row_key=$1 and action='update'`, [at1.id]),
  r => r.length === 1 && r[0].before.title === 'Book crane' && r[0].after.title === 'Book big crane' && JSON.stringify(r[0].changed) === '["status","title"]');
await as(U.b, `update tasks set title=title where id=$1`, [at1.id]);
await expect('a save that changes nothing is not logged', () => as(U.a, `select * from audit_log where table_name='tasks' and row_key=$1 and action='update'`, [at1.id]), len(1));
await expect('members who are not admins cannot read the log', () => as(U.b, `select * from audit_log where company_id=$1`, [ac.id]), len(0));
await expect('admins of other companies cannot read it', () => as(U.d, `select * from audit_log where company_id=$1`, [ac.id]), len(0));
await expect('nobody can write to the log directly', () => as(U.a, `insert into audit_log (action,table_name,row_key) values ('insert','tasks','x')`), isErr);
await expect('nobody can change entries', () => as(U.a, `update audit_log set actor_name='X' where company_id=$1 returning id`, [ac.id]), r => r instanceof Error || r.length === 0);
await expect('nobody can delete entries directly', () => as(U.a, `delete from audit_log where company_id=$1 returning id`, [ac.id]), r => r instanceof Error || r.length === 0);
await as(U.c, `insert into task_notes (task_id,body) values ($1,'Call Joe') returning id`, [at1.id]);
const [atag] = await as(U.b, `insert into task_tags (company_id,name) values ($1,'Rigging') returning id`, [ac.id]);
await as(U.b, `insert into task_tag_links (task_id,tag_id) values ($1,$2)`, [at1.id, atag.id]);
await expect('notes and tags are logged under their task', () => as(U.a, `select table_name, item_label from audit_log where parent_table='tasks' and parent_key=$1 order by id`, [at1.id]),
  r => r.length === 2 && r[0].table_name === 'task_notes' && r[1].item_label === 'Rigging');
await as(U.a, `delete from tasks where id=$1`, [at1.id]);
await expect('deleting a task logs the things deleted with it, with their project', () => as(U.a, `select table_name, project_id, company_id from audit_log where action='delete' and (row_key=$1 or parent_key=$1) order by id`, [at1.id]),
  r => r.length === 3 && r[0].table_name === 'tasks' && r.every((x) => x.project_id === ap.id && x.company_id === ac.id));
await expect('a deleted task keeps its last values', () => as(U.a, `select before from audit_log where action='delete' and table_name='tasks' and row_key=$1`, [at1.id]), r => r[0]?.before?.title === 'Book big crane');
// private journal entries
const [pj] = await as(U.b, `insert into journal_entries (project_id,title,body) values ($1,'My worries','Budget is tight') returning id`, [ap.id]);
await as(U.b, `insert into journal_entry_shares (entry_id,user_id) values ($1,$2)`, [pj.id, U.c]);
await expect('a private entry shows only that it happened', () => as(U.a, `select * from audit_log where row_key=$1 or parent_key=$1 order by id`, [pj.id]),
  r => r.length === 2 && r.every((x) => x.private && x.before === null && x.after === null) && r[0].item_label === 'Private journal entry' && !JSON.stringify(r).includes('worries') && !JSON.stringify(r).includes('Budget'));
await expect('its content is kept but cannot be read', () => as(U.a, `select * from audit_private`), r => r instanceof Error || r.length === 0);
await expect('the full content is stored', () => db.query(`select p.after->>'body' b from audit_private p join audit_log l on l.id=p.audit_id where l.row_key=$1`, [pj.id]).then((r) => r.rows), r => r[0]?.b === 'Budget is tight');
const [pub] = await as(U.b, `insert into journal_entries (project_id,title,body,visibility) values ($1,'Wrap','Day 1 done','public') returning id`, [ap.id]);
await expect('a public entry is logged in full', () => as(U.a, `select after from audit_log where row_key=$1`, [pub.id]), r => r[0]?.after?.body === 'Day 1 done');
// people
await as(U.a, `update profiles set phone='9195550100' where id=$1`, [U.c]);
await expect('profile changes show to admins of the person\'s companies', () => as(U.a, `select changed from audit_log where table_name='profiles' and row_key=$1 and action='update'`, [U.c]), r => r.length >= 1 && r.at(-1).changed.includes('phone'));
await expect('but not to people who are not their admins', () => as(U.b, `select * from audit_log where table_name='profiles' and row_key=$1`, [U.c]), len(0));
// sign-ins
await db.query(`insert into auth.sessions (user_id, user_agent) values ($1, 'Test browser')`, [U.c]);
await expect('sign-ins are logged', () => as(U.a, `select * from audit_log where action='sign_in' and subject_user_id=$1`, [U.c]), r => r.length === 1 && r[0].actor_id === U.c && r[0].detail === 'Test browser');
// call sheet views
await makeCrew(ap.id, U.b);
const [aday] = await as(U.a, `insert into shoot_days (project_id,shoot_date) values ($1,'2027-04-01') returning id`, [ap.id]);
await as(U.b, `insert into shoot_day_calls (shoot_day_id,user_id) values ($1,$2)`, [aday.id, U.c]);
await as(U.b, `select publish_call_sheet($1)`, [aday.id]);
await as(U.b, `select log_call_sheet_view($1)`, [aday.id]);
await expect('opening the call sheet in the app is logged', () => as(U.a, `select * from audit_log where action='view' and row_key=$1`, [aday.id]), r => r.length === 1 && r[0].actor_id === U.b && r[0].source === 'app');
await expect('outsiders cannot log views', () => as(U.d, `select log_call_sheet_view($1)`, [aday.id]), isErr);
const [cTok] = await as(U.c, `select link_token from shoot_day_calls where shoot_day_id=$1`, [aday.id]);
await asAnon(`select call_sheet_for_link($1)`, [cTok.link_token]);
await asAnon(`select call_sheet_for_link($1)`, [cTok.link_token]);
await expect('each opening of a personal link is logged for that person', () => as(U.a, `select * from audit_log where action='view' and row_key=$1 and source='link'`, [aday.id]), r => r.length === 2 && r.every((x) => x.actor_id === U.c));
await expect('opening a link is not also logged as a change', () => as(U.a, `select * from audit_log where company_id=$1 and table_name='shoot_day_calls' and action='update' and 'viewed_at'=any(changed)`, [ac.id]), len(0));
await asAnon(`select confirm_call_sheet_link($1)`, [cTok.link_token]);
await expect('confirming from a link is logged as that person', () => as(U.a, `select * from audit_log where company_id=$1 and table_name='shoot_day_calls' and action='update' and source='link'`, [ac.id]), r => r.length === 1 && r[0].actor_id === U.c && r[0].changed.includes('confirmed_at'));
await expect('link codes are not kept in the log', () => as(U.a, `select * from audit_log where table_name='shoot_day_calls'`), r => r.length > 0 && !JSON.stringify(r).includes(cTok.link_token));
// shared call sheet link (one for the whole day)
await expect('a day has no shared link until it is turned on', () => as(U.b, `select share_token from shoot_day_share_tokens($1) where id=$2`, [ap.id, aday.id]), r => r[0]?.share_token === null);
await expect('the shared link cannot be set directly', () => as(U.b, `update shoot_days set share_token=gen_random_uuid(), share_phones=true where id=$1`, [aday.id]).then(() => as(U.b, `select t.share_token, d.share_phones from shoot_day_share_tokens($1) t join shoot_days d on d.id=t.id where t.id=$2`, [ap.id, aday.id])), r => r[0]?.share_token === null && r[0]?.share_phones === false);
await expect('outsiders cannot turn it on', () => as(U.d, `select share_call_sheet($1, true)`, [aday.id]), isErr);
const [slSh1] = await as(U.b, `select share_call_sheet($1, true) t`, [aday.id]);
await expect('anyone on the project turns it on', () => Promise.resolve(slSh1), r => /^[0-9a-f-]{36}$/.test(r?.t));
await expect('cast cannot turn on the shared link', () => as(U.c, `select share_call_sheet($1, true)`, [aday.id]), isErr);
await expect('cast cannot read the shared link code', () => as(U.c, `select share_token from shoot_days where id=$1`, [aday.id]), isErr);
await expect('nor through the crew function', () => as(U.c, `select * from shoot_day_share_tokens($1)`, [ap.id]), len(0));

await expect('turning it on again keeps the same link', () => as(U.b, `select share_call_sheet($1, true) t`, [aday.id]), r => r[0]?.t === slSh1.t);
await as(U.a, `update profiles set phone='9195550111' where id=$1`, [U.c]);
const [slShared] = await asAnon(`select call_sheet_for_share($1) s`, [slSh1.t]);
await expect('the shared link opens the whole sheet without signing in', () => Promise.resolve(slShared.s), s => s?.day?.version === 1 && s.calls.length === 1 && s.project.name === 'Audit Film' && s.me === undefined);
await expect('it never shows dietary needs', () => Promise.resolve(JSON.stringify(slShared.s)), s => !s.includes('dietary') && s.includes('"characters":'));
await expect('it shows no emails, and no phones by default', () => Promise.resolve(JSON.stringify(slShared.s)), s => !s.includes('@x.com') && !s.includes('919-555-0111') && s.includes('"phones":false'));
await expect('opening it is not counted as anyone viewing', () => as(U.c, `select viewed_version from shoot_day_calls where shoot_day_id=$1`, [aday.id]), r => r[0]?.viewed_version === 1);
await expect('opening it is logged as a shared link view', () => as(U.a, `select * from audit_log where action='view' and row_key=$1 and detail like '%shared link'`, [aday.id]), r => r.length === 1 && r[0].actor_id === null);
await as(U.b, `select share_call_sheet($1, true, false, true)`, [aday.id]);
await expect('phones show once chosen', () => asAnon(`select call_sheet_for_share($1) s`, [slSh1.t]), r => JSON.stringify(r[0]?.s).includes('919-555-0111'));
const [slSh2] = await as(U.b, `select share_call_sheet($1, true, true) t`, [aday.id]);
await expect('a new link replaces the old one', () => asAnon(`select call_sheet_for_share($1) s`, [slSh1.t]), r => slSh2.t !== slSh1.t && r[0]?.s === null);
await expect('the new link works', () => asAnon(`select call_sheet_for_share($1) s`, [slSh2.t]), r => r[0]?.s?.day?.id === aday.id);
await as(U.b, `select share_call_sheet($1, false)`, [aday.id]);
await expect('turning it off stops the link', () => asAnon(`select call_sheet_for_share($1) s`, [slSh2.t]), r => r[0]?.s === null);
await expect('unknown shared links show nothing', () => asAnon(`select call_sheet_for_share(gen_random_uuid()) s`), r => r[0]?.s === null);
await expect('turning it on, off and changing it is logged without the code', () => as(U.a, `select * from audit_log where table_name='shoot_days' and row_key=$1 and action='update' and before ? 'shared_link' order by id`, [aday.id]),
  r => r.length === 4 && r[1].after.shared_link === 'On' && r[2].after.shared_link === 'New link' && r.every((x) => x.actor_id === U.b) && JSON.stringify(r[0].changed) === '["shared_link"]' && r[3].after.shared_link === 'Off' && !JSON.stringify(r).includes(slSh1.t) && !JSON.stringify(r).includes(slSh2.t));
// The project's "Show phone numbers on all call sheets" setting: off by default, admins only, and it shows phones on the shared link.
const [slSh4] = await as(U.b, `select share_call_sheet($1, true, false, false) t`, [aday.id]);
await expect('phones on all call sheets is off by default', () => as(U.a, `select call_sheet_phones from projects where id=$1`, [ap.id]), r => r[0]?.call_sheet_phones === false);
await expect('the shared link hides phones without its tick', () => asAnon(`select call_sheet_for_share($1) s`, [slSh4.t]), r => !JSON.stringify(r[0]?.s).includes('919-555-0111'));
await expect('a non-admin cannot turn on phones on all call sheets', () => as(U.b, `update projects set call_sheet_phones=true where id=$1 returning id`, [ap.id]), len(0));
await expect('an admin turns on phones on all call sheets', () => as(U.a, `update projects set call_sheet_phones=true where id=$1 returning id`, [ap.id]), len(1));
await expect('the shared link then shows phones without its own tick', () => asAnon(`select call_sheet_for_share($1) s`, [slSh4.t]),
  r => JSON.stringify(r[0]?.s).includes('919-555-0111') && r[0].s.phones === true && r[0].s.project.call_sheet_phones === true);
await as(U.a, `update projects set call_sheet_phones=false where id=$1`, [ap.id]);
await expect('turning it off hides phones on the shared link again', () => asAnon(`select call_sheet_for_share($1) s`, [slSh4.t]), r => !JSON.stringify(r[0]?.s).includes('919-555-0111'));
await as(U.b, `select share_call_sheet($1, false)`, [aday.id]);
const [slUnsent] = await as(U.b, `insert into shoot_days (project_id,shoot_date) values ($1,'2027-04-02') returning id`, [ap.id]);
const [slSh3] = await as(U.b, `select share_call_sheet($1, true) t`, [slUnsent.id]);
await expect('a sheet not sent yet does not open from its shared link', () => asAnon(`select call_sheet_for_share($1) s`, [slSh3.t]), r => r[0]?.s === null);
// deleting a project keeps its log
await as(U.a, `delete from projects where id=$1`, [ap.id]);
await expect('deleting a project keeps its log, with its company', () => as(U.a, `select count(*)::int n from audit_log where project_id=$1 and company_id=$2`, [ap.id, ac.id]), r => r[0].n > 10);
await expect('things deleted with the project are logged in the same group', () => as(U.a, `select count(*)::int n from audit_log where tx=(select tx from audit_log where table_name='projects' and row_key=$1 and action='delete')`, [ap.id]), r => r[0].n >= 5);
// clean-up
await expect('non-admins cannot clean up', () => as(U.b, `select audit_cleanup($1)`, [ac.id]), isErr);
const jBefore = (await as(U.a, `select count(*)::int n from audit_log where company_id=$1 and table_name='journal_entries'`, [ac.id]))[0].n;
await expect('admins can remove entries of one kind', () => as(U.a, `select audit_cleanup($1, null, 'journal_entries') n`, [ac.id]), r => r[0].n === jBefore && jBefore > 0);
await expect('clean-up leaves its own entry', () => as(U.a, `select * from audit_log where action='cleanup' and company_id=$1`, [ac.id]), r => r.length === 1 && r[0].actor_id === U.a && r[0].after.removed === jBefore);
await expect('clean-up also removes the private content', () => db.query(`select count(*)::int n from audit_private p join audit_log l on l.id=p.audit_id where l.row_key=$1`, [pj.id]).then((r) => r.rows), r => r[0].n === 0);
await as(U.a, `select audit_cleanup($1)`, [ac.id]);
await expect('clean-up entries are never removed', () => as(U.a, `select action from audit_log where company_id=$1`, [ac.id]), r => r.length === 2 && r.every((x) => x.action === 'cleanup'));
await expect('clean-up of everything includes the company\'s people', () => as(U.a, `select * from audit_log where action='sign_in' and subject_user_id=$1`, [U.c]), len(0));
// ---- elements ----
const [ec] = await as(U.a, `insert into companies (name) values ('Element Co') returning id`);
await as(U.a, `insert into company_members (company_id,user_id) values ($1,$2),($1,$3)`, [ec.id, U.b, U.c]);
await expect('a new company gets element categories', () => as(U.b, `select name from element_categories where company_id=$1 order by sort_order`, [ec.id]), r => r.length === 12 && r[0].name === 'Props');
await expect('only admins add element categories', () => as(U.b, `insert into element_categories (company_id,name) values ($1,'Drones')`, [ec.id]), isErr);
const [eDrones] = await as(U.a, `insert into element_categories (company_id,name,sort_order) values ($1,' Drones ',13) returning *`, [ec.id]);
await expect('category name tidied', () => Promise.resolve([eDrones]), r => r[0].name === 'Drones');
const [eOther] = await as(U.a, `select id from element_categories where company_id=$1 and name='Props'`, [cc.id]);
const [ep] = await as(U.a, `insert into projects (company_id,name) values ($1,'Element Film') returning id`, [ec.id]);
await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2)`, [ep.id, U.b]);
const [eChar] = await as(U.b, `insert into characters (project_id,name,actor_id) values ($1,'Ellie',$2) returning id`, [ep.id, U.b]);
const [eLoc] = await as(U.b, `insert into project_locations (project_id,name) values ($1,'Ranger station') returning id`, [ep.id]);
const [eSc1] = await as(U.b, `insert into scenes (project_id,number) values ($1,'1') returning id`, [ep.id]);
const [eSc2] = await as(U.b, `insert into scenes (project_id,number) values ($1,'2') returning id`, [ep.id]);
const [el1] = await as(U.b, `insert into elements (project_id,name,category_id,description,character_id,quantity,owner_id) values ($1,'  Hero drone ',$2,'  ',$3,2,$4) returning *`, [ep.id, eDrones.id, eChar.id, U.b]);
await expect('member adds an element, tidied, needed', () => Promise.resolve([el1]), r => r[0].name === 'Hero drone' && r[0].description === null && r[0].status === 'needed' && r[0].created_by === U.b);
await expect('outsider cannot add an element', () => as(U.c, `insert into elements (project_id,name) values ($1,'Nope')`, [ep.id]), isErr);
await expect('outsider cannot see elements', () => as(U.c, `select * from elements where project_id=$1`, [ep.id]), len(0));
await expect('category from another company refused', () => as(U.b, `update elements set category_id=$1 where id=$2`, [eOther.id, el1.id]), isErr);
await expect('character from another project refused', () => as(U.b, `update elements set character_id=$1 where id=$2`, [otherCh.id, el1.id]), isErr);
await expect('location from another project refused', () => as(U.b, `update elements set location_id=$1 where id=$2`, [sdLoc.id, el1.id]), isErr);
await expect('owner must be on the team', () => as(U.b, `update elements set owner_id=$1 where id=$2`, [U.c, el1.id]), isErr);
await expect('a location of its own project', () => as(U.b, `update elements set location_id=$1, status='sourced' where id=$2 returning status`, [eLoc.id, el1.id]), r => r[0]?.status === 'sourced');
await expect('element links to scenes', () => as(U.b, `insert into scene_elements (scene_id,element_id,note) values ($1,$3,' Crashes into the lake '),($2,$3,null) returning project_id, note`, [eSc1.id, eSc2.id, el1.id]), r => r.length === 2 && r[0].project_id === ep.id && r[0].note === 'Crashes into the lake');

await expect('element from another project cannot go in a scene', () => as(U.a, `insert into scene_elements (scene_id,element_id) values ($1,(select id from elements where project_id<>$2 limit 1))`, [eSc1.id, ep.id]), isErr);
await expect('category usage counts elements', () => as(U.a, `select elements::int n from element_category_usage($1) where id=$2`, [ec.id, eDrones.id]), r => r[0]?.n === 1);
// on the call sheet
await makeCrew(ep.id, U.b);
const [eDay] = await as(U.b, `insert into shoot_days (project_id,shoot_date) values ($1,'2027-05-01') returning id`, [ep.id]);
await as(U.b, `insert into shoot_day_items (shoot_day_id,kind,scene_id) values ($1,'scene',$2)`, [eDay.id, eSc2.id]);
const [el2] = await as(U.b, `insert into elements (project_id,name) values ($1,'Rowboat') returning id`, [ep.id]);
await as(U.b, `insert into scene_elements (scene_id,element_id) values ($1,$2)`, [eSc1.id, el2.id]);
await as(U.b, `insert into shoot_day_calls (shoot_day_id,user_id) values ($1,$2)`, [eDay.id, U.b]);
await as(U.b, `select publish_call_sheet($1)`, [eDay.id]);
await expect('the project\'s sheet lists the day\'s elements only', () => as(U.b, `select call_sheet_elements($1) e`, [eDay.id]),
  r => r[0]?.e?.length === 1 && r[0].e[0].name === 'Hero drone' && r[0].e[0].category === 'Drones' && r[0].e[0].character?.actor_id === U.b && r[0].e[0].scenes.length === 1 && r[0].e[0].scenes[0].number === '2');
await expect('outsiders get no elements', () => as(U.c, `select call_sheet_elements($1) e`, [eDay.id]), r => r[0]?.e?.length === 0);
await expect('nobody calls the inner function', () => as(U.b, `select shoot_day_elements_json($1)`, [eDay.id]), isErr);
const [eTok] = await as(U.b, `select link_token from shoot_day_calls where shoot_day_id=$1`, [eDay.id]);
await expect('a personal link lists them', () => asAnon(`select call_sheet_for_link($1) s`, [eTok.link_token]), r => r[0]?.s?.elements?.[0]?.name === 'Hero drone');
const [eShare] = await as(U.b, `select share_call_sheet($1, true) t`, [eDay.id]);
await expect('the shared link lists them', () => asAnon(`select call_sheet_for_share($1) s`, [eShare.t]), r => r[0]?.s?.elements?.length === 1);
await expect('element changes are logged', () => as(U.a, `select table_name from audit_log where table_name in ('element_categories','elements','scene_elements') and (project_id=$1 or company_id=$2)`, [ep.id, ec.id]),
  r => ['element_categories', 'elements', 'scene_elements'].every((t) => r.some((x) => x.table_name === t)));
await expect('member cannot delete someone else\'s element', () => as(U.a, `insert into project_members (project_id,user_id) values ($1,$2)`, [ep.id, U.c]).then(() => as(U.c, `delete from elements where id=$1 returning id`, [el1.id])), len(0));
await as(U.a, `delete from element_categories where id=$1`, [eDrones.id]);
await expect('deleting a category keeps its elements', () => as(U.b, `select category_id from elements where id=$1`, [el1.id]), r => r[0]?.category_id === null);
await as(U.b, `delete from characters where id=$1`, [eChar.id]);
await expect('deleting a character keeps its elements', () => as(U.b, `select character_id from elements where id=$1`, [el1.id]), r => r.length === 1 && r[0].character_id === null);
await as(U.b, `delete from scenes where id=$1`, [eSc1.id]);
await expect('deleting a scene removes its links', () => as(U.b, `select count(*)::int n from scene_elements where element_id=$1`, [el1.id]), r => r[0].n === 1);
await as(U.b, `delete from elements where id=$1`, [el1.id]);
await expect('the creator deletes an element, with its links', () => as(U.b, `select count(*)::int n from scene_elements where scene_id=$1`, [eSc2.id]), r => r[0].n === 0);
await expect('characters no longer hold wardrobe, hair or props', () => db.query(`select column_name from information_schema.columns where table_name='characters' and column_name in ('wardrobe','hair_makeup','props')`).then((r) => r.rows), len(0));
// ---- call sheets by cast and crew ----
const [vc] = await as(U.a, `insert into companies (name) values ('View Co') returning id`);
await as(U.a, `insert into company_members (company_id,user_id) values ($1,$2),($1,$3),($1,$4)`, [vc.id, U.b, U.c, U.d]);
const [vp] = await as(U.a, `insert into projects (company_id,name) values ($1,'View Film') returning id`, [vc.id]);
await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2),($1,$3),($1,$4),($1,$5)`, [vp.id, U.a, U.b, U.c, U.d]);
const roleIn = (uid, rid) => as(U.a, `insert into project_member_roles values ($1,$2,$3)`, [vp.id, uid, rid]);
const viewOf = (uid) => as(uid, `select my_project_view($1) v`, [vp.id]).then((r) => r[0].v);
await expect('no roles counts as cast', () => viewOf(U.c), (v) => v === 'cast');
await expect('an admin is crew', () => viewOf(U.a), (v) => v === 'crew');
await roleIn(U.b, crewRole); await roleIn(U.c, castRole); await roleIn(U.d, castRole);
await expect('a crew role is crew', () => viewOf(U.b), (v) => v === 'crew');
await expect('a Cast role is cast', () => viewOf(U.c), (v) => v === 'cast');
await roleIn(U.d, crewRole);
await expect('cast and crew roles are both', () => viewOf(U.d), (v) => v === 'both');
await as(U.a, `insert into characters (project_id,name,actor_id) values ($1,'Pilot',$2)`, [vp.id, U.b]);
await expect('playing a character makes crew both', () => viewOf(U.b), (v) => v === 'both');
await as(U.a, `delete from characters where project_id=$1`, [vp.id]);
await expect('nobody else asks about another person', () => as(U.b, `select project_view_of($1,$2)`, [vp.id, U.c]), isErr);
const [vDay] = await as(U.b, `insert into shoot_days (project_id,shoot_date) values ($1,'2027-06-01') returning id`, [vp.id]);
await as(U.b, `insert into shoot_day_calls (shoot_day_id,user_id,note) values ($1,$2,'Bring the drone'),($1,$3,'Wardrobe at 6'),($1,$4,null)`, [vDay.id, U.b, U.c, U.d]);
await as(U.b, `select publish_call_sheet($1)`, [vDay.id]);
await expect('cast see only their own call', () => as(U.c, `select user_id, note from shoot_day_calls where shoot_day_id=$1`, [vDay.id]), r => r.length === 1 && r[0].user_id === U.c);
await expect('crew see every call', () => as(U.b, `select * from shoot_day_calls where shoot_day_id=$1`, [vDay.id]), len(3));
await expect('both see every call', () => as(U.d, `select * from shoot_day_calls where shoot_day_id=$1`, [vDay.id]), len(3));
await expect('cast still see the day', () => as(U.c, `select id from shoot_days where id=$1`, [vDay.id]), len(1));
await expect('cast cannot add a day', () => as(U.c, `insert into shoot_days (project_id,shoot_date) values ($1,'2027-06-02')`, [vp.id]), isErr);
await expect('cast cannot change a day', () => as(U.c, `update shoot_days set title='Mine' where id=$1 returning id`, [vDay.id]), len(0));
await expect('cast cannot delete a day', () => as(U.c, `delete from shoot_days where id=$1 returning id`, [vDay.id]), len(0));
await expect('cast cannot add to the schedule', () => as(U.c, `insert into shoot_day_items (shoot_day_id,kind,label) values ($1,'note','Hi')`, [vDay.id]), isErr);
const [vLoc] = await as(U.a, `insert into project_locations (project_id,name) values ($1,'Barn') returning id`, [vp.id]);
await expect('cast cannot add a day location', () => as(U.c, `insert into shoot_day_locations (shoot_day_id,location_id) values ($1,$2)`, [vDay.id, vLoc.id]), isErr);
await as(U.a, `insert into shoot_day_locations (shoot_day_id,location_id) values ($1,$2)`, [vDay.id, vLoc.id]);
await expect('cast see the day locations', () => as(U.c, `select * from shoot_day_locations where shoot_day_id=$1`, [vDay.id]), len(1));
await expect('cast cannot remove a day location', () => as(U.c, `delete from shoot_day_locations where shoot_day_id=$1 returning location_id`, [vDay.id]), len(0));
await expect('a day location change is logged on the day', () => as(U.a, `select * from audit_log where table_name='shoot_day_locations' and parent_key=$1`, [vDay.id]), r => r.length === 1 && r[0].item_label === 'Barn' && r[0].parent_table === 'shoot_days');
await expect('deleting a location takes it off its days', async () => { await as(U.a, `delete from project_locations where id=$1`, [vLoc.id]); return as(U.a, `select * from shoot_day_locations where shoot_day_id=$1`, [vDay.id]); }, len(0));
await expect('cast cannot change their own call', () => as(U.c, `update shoot_day_calls set note='Late' where shoot_day_id=$1 returning note`, [vDay.id]), len(0));
await expect('cast cannot call people', () => as(U.c, `insert into shoot_day_calls (shoot_day_id,user_id) values ($1,$2)`, [vDay.id, U.a]), isErr);
await expect('cast cannot send the call sheet', () => as(U.c, `select publish_call_sheet($1)`, [vDay.id]), isErr);
await expect('cast confirm their own call', () => as(U.c, `select mark_call_sheet($1,true)`, [vDay.id]).then(() => as(U.b, `select confirmed_version from shoot_day_calls where shoot_day_id=$1 and user_id=$2`, [vDay.id, U.c])), r => r[0]?.confirmed_version === 1);
const linkOf = (uid) => db.query(`select link_token from shoot_day_calls where shoot_day_id=$1 and user_id=$2`, [vDay.id, uid]).then((r) => r.rows[0].link_token);
const sheetOf = async (uid) => (await asAnon(`select call_sheet_for_link($1) s`, [await linkOf(uid)]))[0].s;
await expect('a cast personal link has only their call', () => sheetOf(U.c), s => s.view === 'cast' && s.calls.length === 1 && s.calls[0].user_id === U.c && s.roles.length === 1);
await expect('a crew personal link has everyone', () => sheetOf(U.b), s => s.view === 'crew' && s.calls.length === 3);
await expect('a both personal link has everyone, to switch', () => sheetOf(U.d), s => s.view === 'both' && s.calls.length === 3);
// With phones on all call sheets, cast also see the key contacts (by role), and no one else.
const [producerRole] = (await db.query(`select id from roles where name='Producer' and company_id is null`)).rows;
await roleIn(U.b, producerRole.id);
await expect('cast see no key contacts while phones are off', () => as(U.c, `select user_id from shoot_day_calls where shoot_day_id=$1`, [vDay.id]), len(1));
await as(U.a, `update projects set call_sheet_phones=true where id=$1`, [vp.id]);
await expect('with phones on, cast also see the key contacts\' calls', () => as(U.c, `select user_id from shoot_day_calls where shoot_day_id=$1 order by user_id`, [vDay.id]),
  r => r.length === 2 && r.some((x) => x.user_id === U.b) && r.some((x) => x.user_id === U.c));
await expect('with phones on, a cast personal link has the key contacts too', () => sheetOf(U.c),
  s => s.view === 'cast' && s.calls.length === 2 && s.calls.some((c) => c.user_id === U.b && c.profile.phone !== undefined) && !s.calls.some((c) => c.user_id === U.d) && s.roles.some((r) => r.name === 'Producer'));
await expect('cast still cannot change a key contact\'s call', () => as(U.c, `update shoot_day_calls set note='x' where shoot_day_id=$1 and user_id=$2 returning note`, [vDay.id, U.b]), len(0));
await as(U.a, `update projects set call_sheet_phones=false where id=$1`, [vp.id]);
await expect('turning phones off hides the key contacts from cast again', () => sheetOf(U.c), s => s.calls.length === 1);
// ---- the journal ----
{
  const [jc] = await as(U.a, `insert into companies (name) values ('Journal Co') returning id`);
  await as(U.a, `insert into company_members (company_id,user_id) values ($1,$2),($1,$3),($1,$4)`, [jc.id, U.b, U.c, U.d]);
  const [jp] = await as(U.a, `insert into projects (company_id,name) values ($1,'Journal Film') returning id`, [jc.id]);
  // a is the company admin but not on the team; b, c and d are on it.
  await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2),($1,$3),($1,$4)`, [jp.id, U.b, U.c, U.d]);
  const [mine] = await as(U.b, `insert into journal_entries (project_id,title,body) values ($1,'  Notes  ','<p>Mine</p>') returning id, title`, [jp.id]);
  const [pub] = await as(U.b, `insert into journal_entries (project_id,body,visibility) values ($1,$2,'public') returning id`,
    [jp.id, `<p>Reshoot <span data-type="mention" data-id="scene:11111111-1111-1111-1111-111111111111">@Scene 3</span></p>`]);
  await expect('journal title is trimmed', async () => mine, (r) => r.title === 'Notes');
  await expect('admin off the team sees public entries only', () => as(U.a, `select id from journal_entries where project_id=$1`, [jp.id]), (r) => r.length === 1 && r[0].id === pub.id);
  await expect('admin cannot edit a public entry', () => as(U.a, `update journal_entries set body='x' where id=$1 returning id`, [pub.id]), len(0));
  await expect('admin cannot delete a private entry', () => as(U.a, `delete from journal_entries where id=$1 returning id`, [mine.id]), len(0));
  await expect('team member cannot delete someone else\'s public entry', () => as(U.c, `delete from journal_entries where id=$1 returning id`, [pub.id]), len(0));
  await expect('cannot share an entry with its author', () => as(U.b, `insert into journal_entry_shares (entry_id,user_id) values ($1,$2)`, [mine.id, U.b]), isErr);
  await as(U.b, `insert into journal_entry_shares (entry_id,user_id) values ($1,$2),($1,$3)`, [mine.id, U.c, U.d]);
  await expect('shared people see who else has it', () => as(U.c, `select user_id from journal_entry_shares where entry_id=$1`, [mine.id]), len(2));
  await expect('admin cannot see shares of a private entry', () => as(U.a, `select * from journal_entry_shares where entry_id=$1`, [mine.id]), len(0));
  await expect('a public entry cannot be shared', () => as(U.b, `insert into journal_entry_shares (entry_id,user_id) values ($1,$2)`, [pub.id, U.c]), isErr);
  // Tags come from the company's list, and only the author tags.
  const [tag] = await as(U.b, `insert into task_tags (company_id,name) values ($1,'night') returning id`, [jc.id]);
  await expect('author tags an entry', () => as(U.b, `insert into journal_entry_tags (entry_id,tag_id) values ($1,$2),($3,$2) returning tag_id`, [mine.id, tag.id, pub.id]), len(2));
  await expect('others cannot tag an entry', () => as(U.c, `delete from journal_entry_tags where entry_id=$1 returning tag_id`, [pub.id]), len(0));
  await expect('a tag from another company is refused', async () => { const [other] = await as(U.b, `insert into task_tags (company_id,name) values ($1,'elsewhere') returning id`, [cid]); return as(U.b, `insert into journal_entry_tags (entry_id,tag_id) values ($1,$2)`, [pub.id, other.id]); }, isErr);
  await expect('admin sees tags on public entries only', () => as(U.a, `select entry_id from journal_entry_tags where tag_id=$1`, [tag.id]), (r) => r.length === 1 && r[0].entry_id === pub.id);
  await expect('tag usage counts journal entries', () => as(U.b, `select entries from task_label_usage($1) where id=$2`, [jc.id, tag.id]), (r) => Number(r[0]?.entries) === 2);
  await expect('a tag on a private entry is logged privately', () => db.query(`select private, item_label from audit_log where table_name='journal_entry_tags' and parent_key=$1`, [mine.id]).then((r) => r.rows), (r) => r.length === 1 && r[0].private && r[0].item_label === 'Private journal entry');
  // Mentions are found by searching the text, through each person's own rules.
  await expect('mentions are found in the text', () => as(U.c, `select id from journal_entries where body ilike '%data-id="scene:11111111-1111-1111-1111-111111111111"%'`), len(1));
  // Going public drops the shares.
  await as(U.b, `update journal_entries set visibility='public' where id=$1`, [mine.id]);
  await expect('going public drops the shares', () => as(U.b, `select * from journal_entry_shares where entry_id=$1`, [mine.id]), len(0));
  await expect('author cannot be changed', () => as(U.b, `update journal_entries set author_id=$2 where id=$1 returning author_id`, [mine.id, U.c]), (r) => r[0]?.author_id === U.b);
  await expect('admin deletes a public entry', () => as(U.a, `delete from journal_entries where id=$1 returning id`, [pub.id]), len(1));
}
// ---- alerts ----
{
  const [ac] = await as(U.a, `insert into companies (name) values ('Alert Co') returning id`);
  await as(U.a, `insert into company_members (company_id,user_id) values ($1,$2),($1,$3),($1,$4)`, [ac.id, U.b, U.c, U.d]);
  const [ap] = await as(U.a, `insert into projects (company_id,name) values ($1,'Alert Film') returning id`, [ac.id]);
  await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2),($1,$3),($1,$4)`, [ap.id, U.b, U.c, U.d]);
  const [e1] = await as(U.b, `insert into journal_entries (project_id,title,body) values ($1,'Secret','x') returning id`, [ap.id]);
  await as(U.b, `insert into journal_entry_shares (entry_id,user_id) values ($1,$2)`, [e1.id, U.c]);
  await expect('sharing an entry alerts the person', () => as(U.c, `select kind, item_id, actor_id, read_at from alerts where project_id=$1`, [ap.id]), (r) => r.length === 1 && r[0].kind === 'journal_shared' && r[0].item_id === e1.id && r[0].actor_id === U.b && r[0].read_at === null);
  await expect('others see no one else\'s alerts', () => as(U.b, `select * from alerts where project_id=$1`, [ap.id]), len(0));
  await expect('nobody makes an alert by hand', () => as(U.c, `insert into alerts (user_id,kind,item_id) values ($1,'journal_shared',$2)`, [U.c, e1.id]), isErr);
  await expect('a person marks their alert read', () => as(U.c, `update alerts set read_at=now() where project_id=$1 returning read_at`, [ap.id]), (r) => r.length === 1 && r[0].read_at);
  await expect('and unread again', () => as(U.c, `update alerts set read_at=null where project_id=$1 returning id`, [ap.id]), len(1));
  await expect('only the read mark can change', () => as(U.c, `update alerts set item_id=$1 where project_id=$1 returning id`, [ap.id]), isErr);
  await expect('nobody changes someone else\'s alert', () => as(U.d, `update alerts set read_at=now() where user_id<>$1 returning id`, [U.d]), len(0));
  // Someone without an account gets no alert.
  const [ghost] = (await db.query(`insert into profiles (id, full_name, email, has_account) values (gen_random_uuid(), 'Ghost', 'ghost@x.com', false) returning id`)).rows;
  await db.query(`insert into company_members (company_id,user_id) values ($1,$2)`, [ac.id, ghost.id]);
  await db.query(`insert into project_members (project_id,user_id) values ($1,$2)`, [ap.id, ghost.id]);
  await as(U.b, `insert into journal_entry_shares (entry_id,user_id) values ($1,$2)`, [e1.id, ghost.id]);
  await expect('no alert for someone without an account', () => db.query(`select * from alerts where user_id=$1`, [ghost.id]).then((r) => r.rows), len(0));
  await as(U.b, `delete from journal_entry_shares where entry_id=$1 and user_id=$2`, [e1.id, U.c]);
  await expect('unsharing takes the alert away', () => as(U.c, `select * from alerts where project_id=$1`, [ap.id]), len(0));
  await as(U.b, `insert into journal_entry_shares (entry_id,user_id) values ($1,$2),($1,$3)`, [e1.id, U.c, U.d]);
  await as(U.b, `update journal_entries set visibility='public' where id=$1`, [e1.id]);
  await expect('going public keeps the alerts', () => as(U.d, `select * from alerts where project_id=$1`, [ap.id]), len(1));
  await as(U.b, `update journal_entries set visibility='private' where id=$1`, [e1.id]);
  await expect('back to only the author takes them away', () => as(U.d, `select * from alerts where project_id=$1`, [ap.id]), len(0));
  await as(U.b, `insert into journal_entry_shares (entry_id,user_id) values ($1,$2)`, [e1.id, U.c]);
  await as(U.b, `delete from journal_entries where id=$1`, [e1.id]);
  await expect('deleting the entry takes its alerts away', () => as(U.c, `select * from alerts where project_id=$1`, [ap.id]), len(0));
  // Task assignments.
  const taskAlerts = (u) => as(u, `select kind, item_id, actor_id, read_at from alerts where project_id=$1 and kind='task_assigned'`, [ap.id]);
  const [t1] = await as(U.b, `insert into tasks (project_id,title,assignee_id) values ($1,'Rent drone',$2) returning id`, [ap.id, U.c]);
  await expect('a new task given to someone alerts them', () => taskAlerts(U.c), (r) => r.length === 1 && r[0].item_id === t1.id && r[0].actor_id === U.b && r[0].read_at === null);
  await as(U.b, `insert into tasks (project_id,title,assignee_id) values ($1,'My own',$2)`, [ap.id, U.b]);
  await expect('assigning yourself doesn\'t alert you', () => taskAlerts(U.b), len(0));
  await as(U.c, `update alerts set read_at=now() where kind='task_assigned'`);
  await as(U.b, `update tasks set title='Rent the drone' where id=$1`, [t1.id]);
  await expect('other changes don\'t alert again', () => taskAlerts(U.c), (r) => r.length === 1 && r[0].read_at);
  await as(U.b, `update tasks set assignee_id=$2 where id=$1`, [t1.id, U.d]);
  await expect('reassigning alerts the new person', () => taskAlerts(U.d), len(1));
  await expect('and takes the old person\'s alert away', () => taskAlerts(U.c), len(0));
  await as(U.b, `update tasks set assignee_id=$2 where id=$1`, [t1.id, ghost.id]);
  await expect('no task alert for someone without an account', () => db.query(`select * from alerts where user_id=$1`, [ghost.id]).then((r) => r.rows), len(0));
  await as(U.b, `update tasks set assignee_id=$2 where id=$1`, [t1.id, U.c]);
  await as(U.b, `update tasks set assignee_id=null where id=$1`, [t1.id]);
  await expect('unassigning takes the alert away', () => taskAlerts(U.c), len(0));
  await as(U.b, `update tasks set assignee_id=$2 where id=$1`, [t1.id, U.c]);
  await as(U.b, `delete from tasks where id=$1`, [t1.id]);
  await expect('deleting the task takes its alert away', () => taskAlerts(U.c), len(0));
  // @ mentions.
  const tok = (id) => `@[Someone](person:${id})`;
  const mentions = (u) => as(u, `select item_id, source, target_id, actor_id, read_at from alerts where project_id=$1 and kind='mentioned'`, [ap.id]);
  const [mt] = await as(U.b, `insert into tasks (project_id,title) values ($1,'Mention me') returning id`, [ap.id]);
  const [n1] = await as(U.b, `insert into task_notes (task_id,body) values ($1,$2) returning id`, [mt.id, `Ask ${tok(U.c)} and ${tok(U.b)} about ${tok(E)}`]);
  await expect('mentioning someone in a note alerts them', () => mentions(U.c), (r) => r.length === 1 && r[0].item_id === n1.id && r[0].source === 'task' && r[0].target_id === mt.id && r[0].actor_id === U.b && r[0].read_at === null);
  await expect('mentioning yourself doesn\'t alert you', () => mentions(U.b), len(0));
  await expect('nobody off the project is alerted', () => db.query(`select * from alerts where user_id=$1`, [E]).then((r) => r.rows), len(0));
  await as(U.c, `update alerts set read_at=now() where kind='mentioned'`);
  await as(U.b, `update task_notes set body=$2 where id=$1`, [n1.id, `Ask ${tok(U.c)} today, and ${tok(U.d)}`]);
  await expect('editing keeps an earlier mention as it was', () => mentions(U.c), (r) => r.length === 1 && r[0].read_at);
  await expect('and alerts someone newly mentioned', () => mentions(U.d), len(1));
  await as(U.b, `update task_notes set body='Nobody now' where id=$1`, [n1.id]);
  await expect('taking a mention out takes the alert away', () => mentions(U.c), len(0));
  await as(U.b, `update task_notes set body=$2 where id=$1`, [n1.id, tok(U.c)]);
  await as(U.b, `delete from task_notes where id=$1`, [n1.id]);
  await expect('deleting the note takes the alert away', () => mentions(U.c), len(0));
  await expect('nobody makes a mention alert by hand', () => as(U.c, `insert into alerts (user_id,kind,item_id) values ($1,'mentioned',$2)`, [U.c, mt.id]), isErr);
  await expect('the alert helper can\'t be called directly', () => as(U.b, `select sync_mention_alerts($1,'task',$1,$2,null,$3)`, [mt.id, ap.id, tok(U.c)]), isErr);
  // Team notes: only admins and the person they're about can read them.
  await as(U.a, `insert into team_notes (project_id,user_id,body) values ($1,$2,$3)`, [ap.id, U.c, `Talk to ${tok(U.d)} and ${tok(U.c)}`]);
  await expect('a team note alerts the person it\'s about', () => as(U.c, `select * from alerts where kind='mentioned' and source='team'`), len(1));
  await expect('but not someone who can\'t read it', () => as(U.d, `select * from alerts where kind='mentioned' and source='team'`), len(0));
  // A note kept in a field (a call note).
  const [sd] = await as(U.a, `insert into shoot_days (project_id,shoot_date) values ($1,'2027-01-05') returning id`, [ap.id]);
  await as(U.a, `insert into shoot_day_calls (shoot_day_id,user_id,note) values ($1,$2,$3)`, [sd.id, U.d, `Ride with ${tok(U.c)}`]);
  await expect('a call note alerts the person mentioned', () => as(U.c, `select source, target_id from alerts where kind='mentioned' and source='shoot_day'`), (r) => r.length === 1 && r[0].target_id === sd.id);
  await as(U.a, `update shoot_days set notes=$2 where id=$1`, [sd.id, `Safety: ${tok(U.c)}`]);
  await expect('day notes alert separately', () => as(U.c, `select * from alerts where kind='mentioned' and source='shoot_day'`), len(2));
  await as(U.a, `update shoot_day_calls set note=null where shoot_day_id=$1`, [sd.id]);
  await expect('clearing the call note takes only its alert away', () => as(U.c, `select * from alerts where kind='mentioned' and source='shoot_day'`), len(1));
  await as(U.a, `delete from shoot_days where id=$1`, [sd.id]);
  await expect('deleting the day takes its alerts away', () => as(U.c, `select * from alerts where kind='mentioned' and source='shoot_day'`), len(0));
  // Journal: a private entry alerts only the people it's shared with.
  const [je] = await as(U.b, `insert into journal_entries (project_id,body) values ($1,$2) returning id`, [ap.id, `<p><span data-type="mention" data-id="person:${U.c}">@C</span></p>`]);
  await expect('a private entry alerts nobody it isn\'t shared with', () => as(U.c, `select * from alerts where kind='mentioned' and source='journal'`), len(0));
  await as(U.b, `insert into journal_entry_shares (entry_id,user_id) values ($1,$2)`, [je.id, U.d]);
  await as(U.b, `update journal_entries set body=$2 where id=$1`, [je.id, `<p><span data-type="mention" data-id="person:${U.d}">@D</span></p>`]);
  await expect('but does alert someone it\'s shared with', () => as(U.d, `select * from alerts where kind='mentioned' and source='journal'`), len(1));
  const [jp] = await as(U.b, `insert into journal_entries (project_id,body,visibility) values ($1,$2,'public') returning id`, [ap.id, `<p><span data-type="mention" data-id="person:${U.c}">@C</span></p>`]);
  await expect('a public entry alerts anyone on the project', () => as(U.c, `select item_id from alerts where kind='mentioned' and source='journal'`), (r) => r.length === 1 && r[0].item_id === jp.id);
  // More room for mentions in the short note fields.
  const [sd2] = await as(U.a, `insert into shoot_days (project_id,shoot_date) values ($1,'2027-01-06') returning id`, [ap.id]);
  await expect('call notes have room for mentions', () => as(U.a, `insert into shoot_day_calls (shoot_day_id,user_id,note) values ($1,$2,$3) returning note`, [sd2.id, U.c, 'x'.repeat(900)]), len(1));
}
// ---- budgeting ----
{
  const [bc] = await as(U.a, `insert into companies (name) values ('Budget Co') returning id`);
  await as(U.a, `insert into company_members (company_id,user_id) values ($1,$2),($1,$3),($1,$4)`, [bc.id, U.b, U.c, U.d]);
  const [bp] = await as(U.a, `insert into projects (company_id,name) values ($1,'Money Film') returning id`, [bc.id]);
  await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2),($1,$3)`, [bp.id, U.b, U.c]);
  await expect('budget is off until both switches are on', () => as(U.a, `select budget_level($1) l`, [bp.id]), (r) => r[0].l === null);
  await expect('admin cannot add a section while off', () => as(U.a, `insert into budget_sections (project_id,name) values ($1,'Above the line')`, [bp.id]), isErr);
  await expect('non-admin cannot turn budgeting on for the company', () => as(U.b, `update companies set budgeting_enabled=true where id=$1 returning id`, [bc.id]), len(0));
  await as(U.a, `update companies set budgeting_enabled=true where id=$1`, [bc.id]);
  await expect('project switch still off', () => as(U.a, `select budget_level($1) l`, [bp.id]), (r) => r[0].l === null);
  await as(U.a, `update projects set budgeting_enabled=true where id=$1`, [bp.id]);
  await expect('company admin is a manager', () => as(U.a, `select budget_level($1) l`, [bp.id]), (r) => r[0].l === 'manager');
  const [sec] = await as(U.a, `insert into budget_sections (project_id,name) values ($1,'Above the line') returning id`, [bp.id]);
  const [cat] = await as(U.a, `insert into budget_accounts (project_id,section_id,number,name) values ($1,$2,'37-00','Director') returning id`, [bp.id, sec.id]);
  const [acc] = await as(U.a, `insert into budget_accounts (project_id,parent_id,number,name) values ($1,$2,'37-02','2nd Unit Director') returning id`, [bp.id, cat.id]);
  await expect('account numbers are unique', () => as(U.a, `insert into budget_accounts (project_id,parent_id,number,name) values ($1,$2,' 37-02 ','Again')`, [bp.id, cat.id]), isErr);
  await expect('accounts do not nest in accounts', () => as(U.a, `insert into budget_accounts (project_id,parent_id,name) values ($1,$2,'Deep')`, [bp.id, acc.id]), isErr);
  const [v1] = await as(U.a, `insert into budgets (project_id,name) values ($1,'First draft') returning id`, [bp.id]);
  await expect('lines cannot go straight in a category', () => as(U.a, `insert into budget_lines (budget_id,account_id,project_id) values ($1,$2,$3)`, [v1.id, cat.id, bp.id]), isErr);
  const [g] = await as(U.a, `insert into budget_globals (budget_id,project_id,name,value) values ($1,$2,'Shoot weeks',10) returning id`, [v1.id, bp.id]);
  const [grp] = await as(U.a, `insert into budget_lines (budget_id,project_id,account_id,kind,description) values ($1,$2,$3,'group','01 Drivers') returning id`, [v1.id, bp.id, acc.id]);
  await expect('a line in a group', () => as(U.a, `insert into budget_lines (budget_id,project_id,account_id,parent_id,description,amount,unit,rate,global_id,phase) values ($1,$2,$3,$4,'SHOOT',10,'Weeks',13500,$5,'shoot') returning project_id`, [v1.id, bp.id, acc.id, grp.id, g.id]), (r) => r[0]?.project_id === bp.id);
  await as(U.a, `insert into budget_markups (budget_id,project_id,name,percent,section_ids) values ($1,$2,'Contingency',10,array[$3]::uuid[])`, [v1.id, bp.id, sec.id]);
  // b and c are on the project; b gets Viewer, c gets nothing yet.
  await expect('team member without access sees no budget', () => as(U.b, `select * from budget_lines`), len(0));
  await expect('non-admin cannot give access', () => as(U.b, `insert into project_budget_access (project_id,user_id,level) values ($1,$2,'manager')`, [bp.id, U.b]), isErr);
  await as(U.a, `insert into project_budget_access (project_id,user_id,level) values ($1,$2,'viewer'),($1,$3,'manager')`, [bp.id, U.b, U.c]);
  await expect('access only for people on the project', () => as(U.a, `insert into project_budget_access (project_id,user_id,level) values ($1,$2,'viewer')`, [bp.id, U.d]), isErr);
  await expect('viewer reads the budget', () => as(U.b, `select * from budget_lines`), len(2));
  await expect('viewer cannot change it', () => as(U.b, `update budget_lines set rate=1 returning id`), len(0));
  await expect('manager changes it', () => as(U.c, `update budget_lines set rate=14000 where kind='detail' returning id`), len(1));
  // The cost report's estimate to complete: typed by managers, never negative, empty = automatic.
  await expect('manager types an estimate to complete', () => as(U.c, `update budget_accounts set to_complete=2500 where id=$1 returning to_complete`, [acc.id]), (r) => Number(r[0]?.to_complete) === 2500);
  await expect('viewer cannot change the estimate to complete', () => as(U.b, `update budget_accounts set to_complete=1 where id=$1 returning id`, [acc.id]), len(0));
  await expect('estimate to complete cannot be negative', () => as(U.c, `update budget_accounts set to_complete=-5 where id=$1`, [acc.id]), isErr);
  await expect('clearing it goes back to automatic', () => as(U.c, `update budget_accounts set to_complete=null where id=$1 returning to_complete`, [acc.id]), (r) => r[0]?.to_complete === null);
  await expect('d (not on project) sees nothing', () => as(U.d, `select * from budgets`), len(0));
  // Versions.
  const [copy] = await as(U.c, `select copy_budget($1,'Bid') id`, [v1.id]);
  await expect('copy brings lines, groups and globals', () => as(U.c, `select l.kind, l.parent_id is not null in_group, gl.budget_id = l.budget_id global_ok from budget_lines l left join budget_globals gl on gl.id=l.global_id where l.budget_id=$1 order by kind`, [copy.id]),
    (r) => r.length === 2 && r[0].kind === 'detail' && r[0].in_group && r[0].global_ok);
  await expect('copy brings markups', () => as(U.c, `select * from budget_markups where budget_id=$1`, [copy.id]), len(1));
  await as(U.c, `update budgets set is_baseline=true where id=$1`, [v1.id]);
  await expect('one baseline per project', () => as(U.c, `update budgets set is_baseline=true where id=$1`, [copy.id]), isErr);
  await as(U.c, `update budgets set locked=true where id=$1`, [v1.id]);
  await expect('locked version cannot change', () => as(U.c, `update budget_lines set rate=1 where budget_id=$1`, [v1.id]), isErr);
  await expect('locked version takes no new lines', () => as(U.c, `insert into budget_lines (budget_id,project_id,account_id) values ($1,$2,$3)`, [v1.id, bp.id, acc.id]), isErr);
  await expect('unlocking works', () => as(U.c, `update budgets set locked=false where id=$1 returning id`, [v1.id]), len(1));
  // Switching off hides it but keeps it.
  await as(U.a, `update projects set budgeting_enabled=false where id=$1`, [bp.id]);
  await expect('off hides it even from admins', () => as(U.a, `select * from budgets where project_id=$1`, [bp.id]), len(0));
  await expect('but keeps it', () => db.query(`select count(*)::int n from budgets where project_id=$1`, [bp.id]).then((r) => r.rows[0].n), (n) => n === 2);
  await as(U.a, `update projects set budgeting_enabled=true where id=$1`, [bp.id]);
  await expect('budget changes are audited', () => db.query(`select count(*)::int n from audit_log where table_name='budget_lines' and project_id=$1`, [bp.id]).then((r) => r.rows[0].n), (n) => n >= 3);
  await expect('shoot day count for readers', () => as(U.b, `select budget_shoot_day_count($1) n`, [bp.id]), (r) => r[0].n === 0);
  await expect('no shoot day count for others', () => as(U.d, `select budget_shoot_day_count($1) n`, [bp.id]), (r) => r[0].n === null);
  // Categories and accounts delete only while empty: no lines in any version, no actual.
  const [gc] = await as(U.a, `insert into budget_accounts (project_id,section_id,name) values ($1,$2,'Guard cat') returning id`, [bp.id, sec.id]);
  const [ga] = await as(U.a, `insert into budget_accounts (project_id,parent_id,name,quick_actual) values ($1,$2,'Guard acct',10) returning id`, [bp.id, gc.id]);
  await expect('an account with an actual cannot be deleted', () => as(U.a, `delete from budget_accounts where id=$1`, [ga.id]), isErr);
  await as(U.a, `update budget_accounts set quick_actual=null where id=$1`, [ga.id]);
  const [gl] = await as(U.a, `insert into budget_lines (budget_id,account_id,description) values ($1,$2,'Guard line') returning id`, [copy.id, ga.id]);
  await expect('an account with lines in any version cannot be deleted', () => as(U.a, `delete from budget_accounts where id=$1`, [ga.id]), (e) => isErr(e) && /line/.test(e.message));
  await expect('nor its category', () => as(U.a, `delete from budget_accounts where id=$1`, [gc.id]), isErr);
  await expect('line counts span every version', () => as(U.a, `select n from budget_line_counts($1) where account_id=$2`, [bp.id, ga.id]), (r) => r[0]?.n === 1);
  await as(U.a, `delete from budget_lines where id=$1`, [gl.id]);
  await expect('once empty, the category (and its accounts) delete', () => as(U.a, `delete from budget_accounts where id=$1 returning id`, [gc.id]), len(1));
  // A line can name the role it pays for: a standard role or the company's own, not another company's.
  const [std] = await db.query(`select id from roles where company_id is null order by sort_order limit 1`).then((r) => r.rows);
  const [oc] = await as(U.d, `insert into companies (name) values ('Other Budget Co') returning id`);
  const [other] = await as(U.d, `insert into roles (company_id,name) values ($1,'Other Co role') returning id`, [oc.id]);
  const [mine] = await as(U.a, `insert into roles (company_id,name) values ($1,'Budget Co role') returning id`, [bc.id]);
  const [rl] = await as(U.a, `insert into budget_lines (budget_id,account_id,description,role_id) values ($1,$2,'1st AD',$3) returning id, role_id, project_id`, [v1.id, acc.id, std.id]);
  await expect('a line takes a standard role (project filled in first)', () => Promise.resolve([rl]), (r) => r[0].role_id === std.id && r[0].project_id === bp.id);
  await expect('and the company\'s own role', () => as(U.a, `update budget_lines set role_id=$2 where id=$1 returning id`, [rl.id, mine.id]), len(1));
  await expect('but not another company\'s role', () => as(U.a, `update budget_lines set role_id=$2 where id=$1`, [rl.id, other.id]), isErr);
  const [copy2] = await as(U.a, `select copy_budget($1,'With roles') id`, [v1.id]);
  await expect('copying a version keeps line roles', () => as(U.a, `select role_id from budget_lines where budget_id=$1 and description='1st AD'`, [copy2.id]), (r) => r[0]?.role_id === mine.id);
  // A line can name who it pays: someone on the project team, kept when copied, cleared when they leave.
  const [onTeam] = await db.query(`select user_id from project_members where project_id=$1 order by user_id limit 1`, [bp.id]).then((r) => r.rows);
  await expect('a line takes a person on the team', () => as(U.a, `update budget_lines set person_id=$2 where id=$1 returning person_id`, [rl.id, onTeam.user_id]), (r) => r[0]?.person_id === onTeam.user_id);
  await expect('but not someone off the team', () => as(U.a, `update budget_lines set person_id=$2 where id=$1`, [rl.id, U.d]), isErr);
  const [copy3] = await as(U.a, `select copy_budget($1,'With people') id`, [v1.id]);
  await expect('copying a version keeps line people', () => as(U.a, `select person_id from budget_lines where budget_id=$1 and description='1st AD'`, [copy3.id]), (r) => r[0]?.person_id === onTeam.user_id);
  await as(U.a, `delete from roles where id=$1`, [mine.id]);
  await expect('deleting a role leaves its lines without one', () => as(U.a, `select role_id from budget_lines where id=$1`, [rl.id]), (r) => r[0].role_id === null);
  await db.query(`delete from project_members where project_id=$1 and user_id=$2`, [bp.id, onTeam.user_id]);
  await expect('leaving the team clears the person, keeps the line', () => db.query(`select person_id from budget_lines where id=$1`, [rl.id]).then((r) => r.rows), (r) => r.length === 1 && r[0].person_id === null);
  // @ mentions in budget notes alert only people who can read the budget.
  {
    const tk = (id) => `@[Someone](person:${id})`;
    await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2),($1,$3),($1,$4) on conflict do nothing`, [bp.id, U.b, U.c, U.d]);
    await as(U.a, `insert into project_budget_access (project_id,user_id,level) values ($1,$2,'viewer') on conflict (project_id,user_id) do update set level='viewer'`, [bp.id, U.b]);
    await as(U.a, `insert into project_budget_access (project_id,user_id,level) values ($1,$2,'manager') on conflict (project_id,user_id) do update set level='manager'`, [bp.id, U.c]);
    const budgetAlerts = (u) => db.query(`select item_id, target_id, actor_id from alerts where user_id=$1 and kind='mentioned' and source='budget'`, [u]).then((r) => r.rows);
    const [mc] = await as(U.c, `insert into budget_accounts (project_id,section_id,name) values ($1,$2,'Mention cat') returning id`, [bp.id, sec.id]);
    const [ma] = await as(U.c, `insert into budget_accounts (project_id,parent_id,name,notes) values ($1,$2,'Mention acct',$3) returning id`, [bp.id, mc.id, `Ask ${tk(U.a)}, ${tk(U.b)}, ${tk(U.d)} and ${tk(U.c)}`]);
    await expect('a budget note alerts an admin it mentions', () => budgetAlerts(U.a), (r) => r.length === 1 && r[0].target_id === ma.id && r[0].actor_id === U.c);
    await expect('and a Viewer', () => budgetAlerts(U.b), len(1));
    await expect('but not someone on the project without budget access', () => budgetAlerts(U.d), len(0));
    await expect('nor the writer', () => budgetAlerts(U.c), len(0));
    await as(U.c, `update budget_accounts set notes='No one' where id=$1`, [ma.id]);
    await expect('taking the mention out of a budget note takes the alert away', () => budgetAlerts(U.b), len(0));
    const [ml] = await as(U.c, `insert into budget_lines (budget_id,project_id,account_id,description,notes) values ($1,$2,$3,'Mention line',$4) returning id`, [v1.id, bp.id, ma.id, tk(U.b)]);
    {
      await expect('a line note alerts too', () => budgetAlerts(U.b), (r) => r.length === 1 && r[0].target_id === ml.id);
      await as(U.c, `select copy_budget($1,'Copy with mentions')`, [v1.id]);
      await expect('copying a version doesn\'t alert again', () => budgetAlerts(U.b), len(1));
      await as(U.c, `delete from budget_lines where id=$1`, [ml.id]);
      await expect('deleting the line takes its alert away', () => budgetAlerts(U.b), len(0));
    }
    await as(U.c, `update budget_accounts set notes=$2 where id=$1`, [ma.id, tk(U.b)]);
    await as(U.a, `update projects set budgeting_enabled=false where id=$1`, [bp.id]);
    await db.query(`update budget_accounts set notes=$2 where id=$1`, [ma.id, `${tk(U.b)} ${tk(U.a)}`]);
    await expect('nobody is alerted while budgeting is off', () => budgetAlerts(U.a), len(0));
    await as(U.a, `update projects set budgeting_enabled=true where id=$1`, [bp.id]);
  }
  await expect('deleting the project still clears a budget with lines', () => as(U.a, `delete from projects where id=$1 returning id`, [bp.id]), len(1));
}
// ---- spending: vendors and expenses ----
{
  const [sc] = await as(U.a, `insert into companies (name) values ('Spend Co') returning id`);
  await as(U.a, `insert into company_members (company_id,user_id) values ($1,$2),($1,$3),($1,$4)`, [sc.id, U.b, U.c, U.d]);
  const [sp] = await as(U.a, `insert into projects (company_id,name) values ($1,'Spend Film') returning id`, [sc.id]);
  await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2),($1,$3),($1,$4)`, [sp.id, U.b, U.c, U.d]);
  await expect('no vendors while budgeting is off', () => as(U.a, `insert into vendors (company_id,name) values ($1,'Camera House')`, [sc.id]), isErr);
  await as(U.a, `update companies set budgeting_enabled=true where id=$1`, [sc.id]);
  await as(U.a, `update projects set budgeting_enabled=true where id=$1`, [sp.id]);
  // b manager, c viewer, d submitter
  await as(U.a, `insert into project_budget_access (project_id,user_id,level) values ($1,$2,'manager'),($1,$3,'viewer'),($1,$4,'submitter')`, [sp.id, U.b, U.c, U.d]);
  const [sec] = await as(U.a, `insert into budget_sections (project_id,name) values ($1,'Production') returning id`, [sp.id]);
  const [cat] = await as(U.a, `insert into budget_accounts (project_id,section_id,number,name) values ($1,$2,'23','Camera') returning id`, [sp.id, sec.id]);
  const [acc] = await as(U.a, `insert into budget_accounts (project_id,parent_id,number,name) values ($1,$2,'23.1','Camera rental') returning id`, [sp.id, cat.id]);
  const [ven] = await as(U.b, `insert into vendors (company_id,name,phone,email) values ($1,' Camera House ','9195550100','rent@camera.house') returning id, name, phone`, [sc.id]);
  await expect('vendor tidied', () => as(U.b, `select name, phone from vendors where id=$1`, [ven.id]), (r) => r[0]?.name === 'Camera House' && r[0]?.phone === '919-555-0100');
  await expect('vendor names are unique', () => as(U.b, `insert into vendors (company_id,name) values ($1,'camera house')`, [sc.id]), isErr);
  await expect('submitter sees vendors', () => as(U.d, `select id from vendors`), len(1));
  await expect('submitter adds a vendor', () => as(U.d, `insert into vendors (company_id,name) values ($1,'Gas station') returning id`, [sc.id]), len(1));
  await expect('submitter cannot rename a vendor', () => as(U.d, `update vendors set name='X' returning id`), len(0));
  await expect('viewer cannot rename a vendor', () => as(U.c, `update vendors set name='X' returning id`), len(0));
  const [other] = await as(U.a, `insert into companies (name) values ('Other Co') returning id`);
  await expect('no vendors seen from another company', () => as(U.a, `select id from vendors where company_id=$1`, [other.id]), len(0));
  // Expenses
  const [e1] = await as(U.b, `insert into expenses (project_id,account_id,description,amount,vendor_id,status) values ($1,$2,'Lens rental',1200,$3,'approved') returning id, reviewed_by, submitted_by`, [sp.id, acc.id, ven.id]);
  await expect('manager approves on adding, and is recorded', () => as(U.b, `select reviewed_by, submitted_by from expenses where id=$1`, [e1.id]), (r) => r[0]?.reviewed_by === U.b && r[0]?.submitted_by === U.b);
  await expect('viewer reads expenses', () => as(U.c, `select id from expenses`), len(1));
  await expect('viewer cannot add expenses', () => as(U.c, `insert into expenses (project_id,description,amount) values ($1,'Coffee',5)`, [sp.id]), isErr);
  await expect('submitter cannot approve their own', () => as(U.d, `insert into expenses (project_id,description,amount,status) values ($1,'Gas',60,'approved')`, [sp.id]), isErr);
  const [e2] = await as(U.d, `insert into expenses (project_id,account_id,description,amount,method,person_id) values ($1,$2,'Gas for grip truck',60,'card',$3) returning id`, [sp.id, acc.id, U.d]);
  await expect('submitter sees only their own', () => as(U.d, `select id from expenses`), (r) => r.length === 1 && r[0].id === e2.id);
  await expect('submitter cannot read the budget', () => as(U.d, `select id from budget_accounts`), len(0));
  await expect('submitter picks from account names', () => as(U.d, `select name from expense_accounts($1) order by number`, [sp.id]), (r) => r.length === 2 && r[1].name === 'Camera rental');
  await expect('people without budget access get no account names', () => as(U.d, `select * from expense_accounts($1)`, [sp.id]).then(async () => { await as(U.a, `delete from project_budget_access where project_id=$1 and user_id=$2`, [sp.id, U.d]); const r = await as(U.d, `select * from expense_accounts($1)`, [sp.id]); await as(U.a, `insert into project_budget_access (project_id,user_id,level) values ($1,$2,'submitter')`, [sp.id, U.d]); return r; }), len(0));
  await expect('managers are alerted to a submitted expense', () => as(U.b, `select item_id from alerts where kind='expense_submitted'`), (r) => r.length === 1 && r[0].item_id === e2.id);
  await expect('company admins are too', () => as(U.a, `select item_id from alerts where kind='expense_submitted'`), len(1));
  await expect('viewers are not', () => as(U.c, `select item_id from alerts where kind='expense_submitted'`), len(0));
  await expect('submitter changes it while waiting', () => as(U.d, `update expenses set amount=65 where id=$1 returning amount`, [e2.id]), (r) => Number(r[0]?.amount) === 65);
  await expect('only a vendor or a person', () => as(U.d, `update expenses set vendor_id=$2 where id=$1`, [e2.id, ven.id]), isErr);
  await expect('the budget does not count it while waiting', () => as(U.b, `select * from budget_spent($1)`, [sp.id]), (r) => r.length === 1 && Number(r[0].amount) === 1200);
  await expect('manager approves it', () => as(U.b, `update expenses set status='approved' where id=$1 returning reviewed_by`, [e2.id]), (r) => r[0]?.reviewed_by === U.b);
  await expect('approval clears the managers\' alerts', () => as(U.b, `select * from alerts where kind='expense_submitted'`), len(0));
  await expect('submitter is told', () => as(U.d, `select item_id from alerts where kind='expense_reviewed'`), (r) => r.length === 1 && r[0].item_id === e2.id);
  await expect('now it counts in the Actual', () => as(U.b, `select amount, n from budget_spent($1)`, [sp.id]), (r) => Number(r[0]?.amount) === 1265 && r[0]?.n === 2);
  await expect('submitter cannot change it once reviewed', () => as(U.d, `update expenses set amount=1 where id=$1`, [e2.id]), isErr);
  await expect('submitter cannot delete it once reviewed', () => as(U.d, `delete from expenses where id=$1 returning id`, [e2.id]), len(0));
  await expect('submitter cannot read the actuals', () => as(U.d, `select * from budget_spent($1)`, [sp.id]), len(0));
  await expect('pay only people on the project', async () => { const [x] = await as(U.a, `insert into projects (company_id,name) values ($1,'Elsewhere') returning id`, [sc.id]); await as(U.a, `update projects set budgeting_enabled=true where id=$1`, [x.id]); return as(U.a, `insert into expenses (project_id,description,person_id) values ($1,'X',$2)`, [x.id, U.b]); }, isErr);
  await expect('an account from another project is refused', async () => { const [x] = await as(U.a, `select id from projects where name='Elsewhere'`); return as(U.a, `insert into expenses (project_id,description,account_id) values ($1,'X',$2)`, [x.id, acc.id]); }, isErr);
  await expect('an account with expenses cannot be deleted', () => as(U.b, `delete from budget_accounts where id=$1`, [acc.id]), isErr);
  await expect('a paid vendor cannot be deleted', () => as(U.b, `delete from vendors where id=$1`, [ven.id]), isErr);
  await expect('expense counts per account', () => as(U.b, `select n from expense_counts($1)`, [sp.id]), (r) => r[0]?.n === 2);
  // A submitter's waiting expense can be deleted by them, which clears the alert.
  const [e3] = await as(U.d, `insert into expenses (project_id,description,amount) values ($1,'Tape',12) returning id`, [sp.id]);
  await expect('submitter deletes a waiting one', () => as(U.d, `delete from expenses where id=$1 returning id`, [e3.id]), len(1));
  await expect('and its alert goes', () => as(U.b, `select * from alerts where item_id=$1`, [e3.id]), len(0));
  // Mentions in an expense's notes: budget readers and the submitter; not others on the project.
  const [np] = await as(U.a, `insert into projects (company_id,name) values ($1,'Notes Film') returning id`, [sc.id]);
  await as(U.a, `update projects set budgeting_enabled=true where id=$1`, [np.id]);
  await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2),($1,$3)`, [np.id, U.c, U.d]);
  await as(U.a, `insert into project_budget_access (project_id,user_id,level) values ($1,$2,'submitter')`, [np.id, U.d]);
  const [e4] = await as(U.d, `insert into expenses (project_id,description,amount,notes) values ($1,'Batteries',40,$2) returning id`, [np.id, `Ask @[A](person:${U.a}) and @[C](person:${U.c})`]);
  await expect('an expense note alerts a budget reader', () => as(U.a, `select target_id from alerts where kind='mentioned' and source='expense'`), (r) => r.length === 1 && r[0].target_id === e4.id);
  await expect('but not someone who cannot see it', () => as(U.c, `select * from alerts where kind='mentioned' and source='expense'`), len(0));
  await as(U.a, `update expenses set notes=$2 where id=$1`, [e4.id, `Thanks @[D](person:${U.d})`]);
  await expect('the submitter can be mentioned', () => as(U.d, `select target_id from alerts where kind='mentioned' and source='expense'`), len(1));
  await expect('audit logs expenses', () => as(U.a, `select item_label from audit_log where table_name='expenses' and action='insert' and row_key=$1`, [e1.id]), (r) => r[0]?.item_label?.endsWith('Lens rental'));
  await expect('budgeting off hides expenses', async () => { await as(U.a, `update projects set budgeting_enabled=false where id=$1`, [sp.id]); const r = await as(U.a, `select * from expenses where project_id=$1`, [sp.id]); await as(U.a, `update projects set budgeting_enabled=true where id=$1`, [sp.id]); return r; }, len(0));
  // Tagging an expense to a budget line: the line's key follows copies of the version.
  const [v1] = await as(U.b, `insert into budgets (project_id,name,is_baseline) values ($1,'v1',true) returning id`, [sp.id]);
  const [ln] = await as(U.b, `insert into budget_lines (budget_id,project_id,account_id,description,rate) values ($1,$2,$3,'Lens package',400) returning id, line_key`, [v1.id, sp.id, acc.id]);
  const [grp] = await as(U.b, `insert into budget_lines (budget_id,project_id,account_id,kind,description) values ($1,$2,$3,'group','Lenses') returning line_key`, [v1.id, sp.id, acc.id]);
  await expect('every line has a key', () => as(U.b, `select line_key from budget_lines where id=$1`, [ln.id]), (r) => !!r[0]?.line_key);
  await expect('an expense names a line in its account', () => as(U.b, `update expenses set line_key=$2 where id=$1 returning line_key`, [e1.id, ln.line_key]), (r) => r[0]?.line_key === ln.line_key);
  await expect('a group is not a line to tag', () => as(U.b, `update expenses set line_key=$2 where id=$1`, [e2.id, grp.line_key]), isErr);
  await expect('a line needs the account', () => as(U.b, `insert into expenses (project_id,description,line_key) values ($1,'X',$2)`, [sp.id, ln.line_key]), isErr);
  await expect('a line in another account is refused', () => as(U.b, `update expenses set account_id=$2 where id=$1`, [e1.id, cat.id]), isErr);
  await expect('the line shows its actual', () => as(U.b, `select amount from budget_line_spent($1) where line_key=$2`, [sp.id, ln.line_key]), (r) => Number(r[0]?.amount) === 1200);
  await expect('submitter cannot read line actuals', () => as(U.d, `select * from budget_line_spent($1)`, [sp.id]), len(0));
  await expect('submitter picks from line names', () => as(U.d, `select description, current from expense_lines($1)`, [sp.id]), (r) => r.length === 1 && r[0].description === 'Lens package' && r[0].current);
  const [cp] = await as(U.b, `select copy_budget($1,'v2') as id`, [v1.id]);
  await expect('a copied line keeps its key', () => as(U.b, `select line_key from budget_lines where budget_id=$1 and kind='detail'`, [cp.id]), (r) => r[0]?.line_key === ln.line_key);
  await expect('so the tag follows it', () => as(U.b, `select l.description from budget_lines l join expenses e on e.line_key=l.line_key where l.budget_id=$1`, [cp.id]), (r) => r[0]?.description === 'Lens package');
  await as(U.b, `delete from budget_lines where id=$1`, [ln.id]);
  await expect('deleting the line in one version keeps the tag', () => as(U.b, `select line_key from expenses where id=$1`, [e1.id]), (r) => r[0]?.line_key === ln.line_key);
  await expect('and its name for the pick list', () => as(U.d, `select description from expense_lines($1)`, [sp.id]), (r) => r.some((x) => x.description === 'Lens package'));
  // Not a duplicate: managers mark it; changing the date, amount or payee clears it.
  await expect('submitter cannot mark not a duplicate', () => as(U.d, `insert into expenses (project_id,description,amount,not_duplicate) values ($1,'Dup',5,true)`, [sp.id]), isErr);
  await expect('manager marks not a duplicate', () => as(U.b, `update expenses set not_duplicate=true where id=$1 returning not_duplicate`, [e1.id]), (r) => r[0]?.not_duplicate === true);
  await expect('changing the amount clears it', () => as(U.b, `update expenses set amount=1250 where id=$1 returning not_duplicate`, [e1.id]), (r) => r[0]?.not_duplicate === false);
  // Vendors: address and what they supply.
  await expect('vendor keeps address and supplies', () => as(U.b, `update vendors set address='  12 Main St ', supplies='Camera rental' where id=$1 returning address, supplies`, [ven.id]), (r) => r[0]?.address === '12 Main St' && r[0]?.supplies === 'Camera rental');
  // A budget line can pay a vendor; copies keep it; it clears the person.
  const [vl] = await as(U.b, `insert into budget_lines (budget_id,project_id,account_id,description,rate,vendor_id) values ($1,$2,$3,'Camera package',900,$4) returning id, vendor_id, line_key`, [cp.id, sp.id, acc.id, ven.id]);
  await expect('a line pays a vendor', () => as(U.b, `select vendor_id from budget_lines where id=$1`, [vl.id]), (r) => r[0]?.vendor_id === ven.id);
  await expect('a copy keeps the line vendor', async () => { const [c2] = await as(U.b, `select copy_budget($1,'v3') as id`, [cp.id]); return as(U.b, `select vendor_id from budget_lines where budget_id=$1 and description='Camera package'`, [c2.id]); }, (r) => r[0]?.vendor_id === ven.id);
  await expect('a vendor from another company is refused on a line', async () => { const [ov] = await as(U.a, `insert into vendors (company_id,name) values ($1,'Elsewhere Rentals') returning id`, [other.id]).catch(() => [{ id: null }]); return ov.id ? as(U.b, `update budget_lines set vendor_id=$2 where id=$1`, [vl.id, ov.id]) : Promise.reject(new Error('no vendor')); }, isErr);
  // Purchase orders.
  const [po1] = await as(U.b, `insert into purchase_orders (project_id,vendor_id,account_id,line_key,description,amount,status) values ($1,$2,$3,$4,'Camera package, 3 days',900,'approved') returning id, number, approved_by`, [sp.id, ven.id, acc.id, vl.line_key]);
  await expect('POs are numbered per project', () => as(U.b, `select number from purchase_orders where id=$1`, [po1.id]), (r) => r[0]?.number === 1);
  await expect('manager approves on adding, and is recorded', () => as(U.b, `select approved_by from purchase_orders where id=$1`, [po1.id]), (r) => r[0]?.approved_by === U.b);
  await expect('an approved PO is committed', () => as(U.b, `select amount from budget_committed($1) where account_id=$2`, [sp.id, acc.id]), (r) => Number(r[0]?.amount) === 900);
  await expect('submitter cannot approve a PO', () => as(U.d, `insert into purchase_orders (project_id,description,amount,status) values ($1,'Grip truck',500,'approved')`, [sp.id]), isErr);
  const [po2] = await as(U.d, `insert into purchase_orders (project_id,vendor_id,description,amount) values ($1,$2,'Grip truck',500) returning id, number, status`, [sp.id, ven.id]);
  await expect('submitter requests a draft', () => as(U.d, `select status, number from purchase_orders where id=$1`, [po2.id]), (r) => r[0]?.status === 'draft' && r[0]?.number === 2);
  await expect('submitter sees only their own POs', () => as(U.d, `select id from purchase_orders`), (r) => r.length === 1 && r[0].id === po2.id);
  await expect('a draft commits nothing', () => as(U.b, `select sum(amount) as t from budget_committed($1)`, [sp.id]), (r) => Number(r[0]?.t) === 900);
  await expect('approving needs an account', () => as(U.b, `update purchase_orders set status='approved' where id=$1`, [po2.id]), isErr);
  await expect('viewer cannot add a PO', () => as(U.c, `insert into purchase_orders (project_id,description) values ($1,'X')`, [sp.id]), isErr);
  await expect('submitter cannot read committed', () => as(U.d, `select * from budget_committed($1)`, [sp.id]), len(0));
  const [ex] = await as(U.b, `insert into expenses (project_id,account_id,description,amount,vendor_id,status,po_id) values ($1,$2,'Camera invoice',400,$3,'approved',$4) returning id`, [sp.id, acc.id, ven.id, po1.id]);
  await expect('an expense against the PO lowers committed', () => as(U.b, `select amount from budget_committed($1) where account_id=$2`, [sp.id, acc.id]), (r) => Number(r[0]?.amount) === 500);
  await expect('billed per PO', () => as(U.b, `select billed from purchase_order_billed($1) where po_id=$2`, [sp.id, po1.id]), (r) => Number(r[0]?.billed) === 400);
  await expect('closing a PO commits nothing', async () => { await as(U.b, `update purchase_orders set status='closed' where id=$1`, [po1.id]); return as(U.b, `select * from budget_committed($1)`, [sp.id]); }, len(0));
  await expect('a PO with expenses cannot be deleted', () => as(U.b, `delete from purchase_orders where id=$1`, [po1.id]), isErr);
  await expect('a vendor on a PO cannot be deleted', async () => { await as(U.b, `update expenses set vendor_id=null where vendor_id=$1`, [ven.id]); return as(U.b, `delete from vendors where id=$1`, [ven.id]); }, isErr);
  await expect('an account with POs cannot be deleted', () => as(U.b, `delete from budget_accounts where id=$1`, [acc.id]), isErr);
  await expect('audit logs POs', () => as(U.a, `select item_label from audit_log where table_name='purchase_orders' and row_key=$1 limit 1`, [po1.id]), (r) => r[0]?.item_label?.includes('PO-001'));
  await expect('the PO number never changes', () => as(U.b, `update purchase_orders set number=9 where id=$1`, [po1.id]), isErr);
  // Petty cash floats.
  await expect('only managers give a float', () => as(U.d, `insert into petty_cash_floats (project_id,holder_id,purpose) values ($1,$2,'Crafty')`, [sp.id, U.d]), isErr);
  await expect('the holder needs budget access', () => as(U.b, `insert into petty_cash_floats (project_id,holder_id,purpose) values ($1,$2,'Crafty')`, [sp.id, '00000000-0000-0000-0000-0000000000ff']), isErr);
  await expect('a manager sees who has budget access', () => as(U.b, `select user_id, level from budget_people($1)`, [sp.id]), (r) => r.some((x) => x.user_id === U.d && x.level === 'submitter') && r.some((x) => x.user_id === U.a && x.level === 'manager'));
  await expect('a submitter does not', () => as(U.d, `select * from budget_people($1)`, [sp.id]), len(0));
  const [fl] = await as(U.b, `insert into petty_cash_floats (project_id,holder_id,purpose) values ($1,$2,' Art department ') returning id, number, purpose`, [sp.id, U.d]);
  await expect('floats are numbered and tidied', () => Promise.resolve([fl]), (r) => r[0].number === 1 && r[0].purpose === 'Art department');
  await as(U.b, `insert into petty_cash_moves (float_id,project_id,kind,amount) values ($1,$2,'given',500)`, [fl.id, sp.id]);
  await expect('submitter cannot give cash', () => as(U.d, `insert into petty_cash_moves (float_id,project_id,kind,amount) values ($1,$2,'given',50)`, [fl.id, sp.id]), isErr);
  await expect('the holder sees their float and its cash', async () => [...await as(U.d, `select id from petty_cash_floats`), ...await as(U.d, `select id from petty_cash_moves`)], len(2));
  const [r1] = await as(U.d, `insert into expenses (project_id,description,amount,float_id) values ($1,'Paint',120,$2) returning id, method, status`, [sp.id, fl.id]);
  await expect('a receipt on a float is paid by petty cash', () => Promise.resolve([r1]), (r) => r[0].method === 'petty_cash' && r[0].status === 'submitted');
  await as(U.b, `insert into expenses (project_id,description,amount,float_id,status) values ($1,'Tape',30,$2,'approved')`, [sp.id, fl.id]);
  await expect('the holder sees receipts a manager added', () => as(U.d, `select id from expenses where float_id=$1`, [fl.id]), len(2));
  await expect('on hand is given less receipts', () => as(U.d, `select given, spent, on_hand, n from petty_cash_totals($1)`, [sp.id]), (r) => Number(r[0]?.given) === 500 && Number(r[0]?.spent) === 150 && Number(r[0]?.on_hand) === 350 && r[0]?.n === 2);
  await expect('a viewer sees floats', () => as(U.c, `select on_hand from petty_cash_totals($1)`, [sp.id]), (r) => Number(r[0]?.on_hand) === 350);
  const [fl2] = await as(U.b, `insert into petty_cash_floats (project_id,holder_id,purpose) values ($1,$2,'Grip') returning id, number`, [sp.id, U.b]);
  await expect('a submitter cannot use someone else\'s float', () => as(U.d, `insert into expenses (project_id,description,amount,float_id) values ($1,'Gloves',10,$2)`, [sp.id, fl2.id]), isErr);
  await expect('nor see it', () => as(U.d, `select id from petty_cash_floats where id=$1`, [fl2.id]), len(0));
  await expect('a float with cash on hand cannot close', () => as(U.b, `update petty_cash_floats set status='closed' where id=$1`, [fl.id]), isErr);
  await as(U.b, `insert into petty_cash_moves (float_id,project_id,kind,amount) values ($1,$2,'returned',350)`, [fl.id, sp.id]);
  await expect('it closes at zero', () => as(U.b, `update petty_cash_floats set status='closed' where id=$1 returning closed_at`, [fl.id]), (r) => !!r[0]?.closed_at);
  await expect('a closed float takes no receipts', () => as(U.d, `insert into expenses (project_id,description,amount,float_id) values ($1,'More paint',20,$2)`, [sp.id, fl.id]), isErr);
  await expect('or cash', () => as(U.b, `insert into petty_cash_moves (float_id,project_id,kind,amount) values ($1,$2,'given',50)`, [fl.id, sp.id]), isErr);
  await expect('a float with receipts cannot be deleted', () => as(U.b, `delete from petty_cash_floats where id=$1`, [fl.id]), isErr);
  await expect('an empty float can be deleted', () => as(U.b, `delete from petty_cash_floats where id=$1 returning id`, [fl2.id]), len(1));
  await expect('audit logs floats', () => as(U.a, `select item_label from audit_log where table_name='petty_cash_floats' and row_key=$1 limit 1`, [fl.id]), (r) => r[0]?.item_label === 'PC-01: Art department');
  await expect('audit logs cash moves', () => as(U.a, `select item_label from audit_log where table_name='petty_cash_moves' order by id limit 1`), (r) => r[0]?.item_label?.startsWith('PC-01 cash given'));
  // Money in: funding sources and payments (managers only); totals for viewers.
  await expect('viewer cannot add a funding source', () => as(U.c, `insert into funding_sources (project_id,name) values ($1,'Aunt May')`, [sp.id]), isErr);
  await expect('submitter cannot add a funding source', () => as(U.d, `insert into funding_sources (project_id,name) values ($1,'Aunt May')`, [sp.id]), isErr);
  const [fs1] = await as(U.b, `insert into funding_sources (project_id,kind,name,pledged,contact_phone,contact_email,notes) values ($1,'investor',' Aunt May ',10000,'9195550199',' May@Example.com ',$2) returning id, name, contact_phone, contact_email, status`, [sp.id, `Equity 10%. Ask @[C](person:${U.c}) and @[A](person:${U.a})`]);
  await expect('a source is tidied', () => Promise.resolve([fs1]), (r) => r[0].name === 'Aunt May' && r[0].contact_phone === '919-555-0199' && r[0].contact_email === 'may@example.com' && r[0].status === 'pledged');
  await expect('a bad contact email is refused', () => as(U.b, `insert into funding_sources (project_id,name,contact_email) values ($1,'X','nope')`, [sp.id]), isErr);
  await expect('a mention in funding notes alerts a manager', () => as(U.a, `select target_id from alerts where kind='mentioned' and source='funding'`), (r) => r.length === 1 && r[0].target_id === fs1.id);
  await expect('but not a viewer', () => as(U.c, `select * from alerts where kind='mentioned' and source='funding'`), len(0));
  const [pay1] = await as(U.b, `insert into funding_payments (source_id,project_id,amount,expected_on,received_on) values ($1,$2,4000,'2026-12-01','2026-12-02') returning id, project_id`, [fs1.id, sp.id]);
  await expect('a payment takes its source\'s project', () => Promise.resolve([pay1]), (r) => r[0].project_id === sp.id);
  await as(U.b, `insert into funding_payments (source_id,project_id,amount,expected_on) values ($1,$2,3000,'2027-01-15')`, [fs1.id, sp.id]);
  const [fs2] = await as(U.b, `insert into funding_sources (project_id,kind,name,pledged,status) values ($1,'grant','Arts council',5000,'in_talks') returning id`, [sp.id]);
  await as(U.b, `insert into funding_payments (source_id,project_id,amount,expected_on) values ($1,$2,5000,'2027-02-01')`, [fs2.id, sp.id]);
  const flow = (u) => as(u, `select kind, on_date::text as d, amount::float as amount from money_in_flow($1) order by kind, on_date`, [sp.id]);
  const amt = (rows, kind) => rows.filter((x) => x.kind === kind).reduce((s, x) => s + x.amount, 0);
  await expect('received money is counted', () => flow(U.b), (r) => amt(r, 'received') === 4000);
  await expect('expected counts pledged sources only', () => flow(U.b), (r) => amt(r, 'expected') === 3000);
  await expect('pledged but unscheduled', () => flow(U.b), (r) => amt(r, 'unscheduled') === 3000);
  await expect('petty cash handed out shows', () => flow(U.b), (r) => amt(r, 'float_given') === 500 && amt(r, 'float_returned') === 350);
  await expect('a viewer gets the totals', () => flow(U.c), (r) => amt(r, 'received') === 4000);
  await expect('but not the sources', () => as(U.c, `select * from funding_sources`), len(0));
  await expect('or payments', () => as(U.c, `select * from funding_payments`), len(0));
  await expect('a submitter gets nothing', () => flow(U.d), len(0));
  await expect('signing keeps it counted', async () => { await as(U.b, `update funding_sources set status='signed' where id=$1`, [fs1.id]); return flow(U.b); }, (r) => amt(r, 'expected') === 3000);
  await expect('declined stops expecting it', async () => { await as(U.b, `update funding_sources set status='declined' where id=$1`, [fs1.id]); return flow(U.b); }, (r) => amt(r, 'expected') === 0 && amt(r, 'received') === 4000);
  await expect('a source with money received cannot be deleted', () => as(U.b, `delete from funding_sources where id=$1`, [fs1.id]), isErr);
  await expect('one with only expected payments can', () => as(U.b, `delete from funding_sources where id=$1 returning id`, [fs2.id]), len(1));
  await expect('audit logs funding sources', () => as(U.a, `select item_label from audit_log where table_name='funding_sources' and row_key=$1 limit 1`, [fs1.id]), (r) => r[0]?.item_label === 'Aunt May');
  await expect('audit logs payments', () => as(U.a, `select item_label from audit_log where table_name='funding_payments' and row_key=$1 limit 1`, [pay1.id]), (r) => r[0]?.item_label === 'Aunt May received Dec 2, 2026');
  await expect('deleting the project clears its expenses', () => as(U.a, `delete from projects where id=$1 returning id`, [sp.id]), len(1));
}
// ---- Script import ---------------------------------------------------------------------
{
  const [sco] = await as(U.a, `insert into companies (name) values ('Script Co') returning id`);
  const scid = sco.id;
  await as(U.a, `insert into company_members (company_id,user_id) values ($1,$2),($1,$3)`, [scid, U.b, U.c]);
  const [sp] = await as(U.a, `insert into projects (company_id,name) values ($1,'Script Test') returning id`, [scid]);
  const [sp2] = await as(U.a, `insert into projects (company_id,name) values ($1,'Other Film') returning id`, [scid]);
  await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2),($1,$3)`, [sp.id, U.b, U.c]);
  const [dir] = await as(U.a, `select id from roles where name='Director'`);
  await as(U.a, `insert into project_member_roles values ($1,$2,$3)`, [sp.id, U.b, dir.id]);
  const draft = (u) => as(u, `insert into script_versions (project_id,label,format,file_name) values ($1,' White draft ','fountain','lost-drone.fountain') returning id, label`, [sp.id]);
  await expect('no import while the service is off', () => draft(U.a), isErr);
  await as(U.a, `update projects set script_enabled=true where id=$1`, [sp.id]);
  await expect('the project switch alone is not enough', () => draft(U.a), isErr);
  await expect('a non-admin cannot turn it on for the company', () => as(U.b, `update companies set script_enabled=true where id=$1 returning id`, [scid]), len(0));
  await as(U.a, `update companies set script_enabled=true where id=$1`, [scid]);
  await expect('crew cannot import', () => draft(U.b), isErr);
  const [v1] = await draft(U.a);
  await expect('an admin imports a draft', () => Promise.resolve([v1]), (r) => r[0].label === 'White draft');
  await as(U.a, `insert into script_lines (version_id,project_id,seq,kind,text,page,scene_number) values
    ($1,null,0,'heading','INT. RANGER STATION - NIGHT',1,' 1 '),($1,null,1,'action','Rain on the roof.',1,'9'),
    ($1,null,2,'character','DALE',1,null),($1,null,3,'dialogue','Anyone out there?',1,null)`, [v1.id]);
  await expect('lines take the draft\'s project and tidy scene numbers', () => as(U.a, `select seq, project_id, scene_number from script_lines where version_id=$1 order by seq`, [v1.id]),
    (r) => r.length === 4 && r.every((x) => x.project_id === sp.id) && r[0].scene_number === '1' && r[1].scene_number === null);
  await expect('crew read the script', () => as(U.b, `select * from script_lines where version_id=$1`, [v1.id]), len(4));
  await expect('cast do not', () => as(U.c, `select * from script_lines`), len(0));
  await expect('or its drafts', () => as(U.c, `select * from script_versions`), len(0));
  await expect('crew cannot change lines', () => as(U.b, `update script_lines set text='x' where version_id=$1 returning id`, [v1.id]), len(0));
  await expect('crew cannot add lines', () => as(U.b, `insert into script_lines (version_id,project_id,seq,kind,text) values ($1,null,9,'action','x')`, [v1.id]), isErr);
  const [sc] = await as(U.a, `insert into scenes (project_id,number) values ($1,'1') returning id`, [sp.id]);
  const [ch] = await as(U.a, `insert into characters (project_id,name) values ($1,'Ranger Dale') returning id`, [sp.id]);
  await expect('a heading links to its scene', () => as(U.a, `update script_lines set scene_id=$2 where version_id=$1 and seq=0 returning scene_id`, [v1.id, sc.id]), (r) => r[0]?.scene_id === sc.id);
  await expect('a cue links to its character', () => as(U.a, `update script_lines set character_id=$2 where version_id=$1 and seq=2 returning character_id`, [v1.id, ch.id]), (r) => r[0]?.character_id === ch.id);
  await expect('only headings link to scenes', () => as(U.a, `update script_lines set scene_id=$2 where version_id=$1 and seq=1 returning scene_id`, [v1.id, sc.id]), (r) => r[0]?.scene_id === null);
  const [other] = await as(U.a, `insert into scenes (project_id,number) values ($1,'1') returning id`, [sp2.id]);
  await expect('not to another project\'s scene', () => as(U.a, `update script_lines set scene_id=$2 where version_id=$1 and seq=0`, [v1.id, other.id]), isErr);
  await expect('making a draft current finishes it', async () => { await as(U.a, `select make_script_current($1)`, [v1.id]); return as(U.b, `select is_current, import_step from script_versions where id=$1`, [v1.id]); },
    (r) => r[0]?.is_current === true && r[0]?.import_step === 'done');
  const [v2] = await draft(U.a);
  await as(U.a, `select make_script_current($1)`, [v2.id]);
  await expect('one current draft per project', () => as(U.a, `select id from script_versions where project_id=$1 and is_current`, [sp.id]), (r) => r.length === 1 && r[0].id === v2.id);
  await expect('crew cannot make a draft current', () => as(U.b, `select make_script_current($1)`, [v1.id]), isErr);
  await expect('audit logs drafts', () => as(U.a, `select item_label from audit_log where table_name='script_versions' and row_key=$1 limit 1`, [v1.id]), (r) => r[0]?.item_label === 'script: White draft');
  await as(U.a, `update projects set script_enabled=false where id=$1`, [sp.id]);
  await expect('turning it off hides the script', () => as(U.a, `select * from script_lines where project_id=$1`, [sp.id]), len(0));
  await as(U.a, `update projects set script_enabled=true where id=$1`, [sp.id]);
  await expect('and keeps it', () => as(U.a, `select * from script_lines where project_id=$1`, [sp.id]), len(4));
  await expect('deleting a scene keeps its line', async () => { await as(U.a, `delete from scenes where id=$1`, [sc.id]); return as(U.a, `select scene_id from script_lines where version_id=$1 and seq=0`, [v1.id]); }, (r) => r[0]?.scene_id === null);
  await expect('crew cannot delete a draft', () => as(U.b, `delete from script_versions where id=$1 returning id`, [v1.id]), len(0));
  await expect('an admin deletes a draft with its lines', async () => { await as(U.a, `delete from script_versions where id=$1`, [v1.id]); return as(U.a, `select * from script_lines where version_id=$1`, [v1.id]); }, len(0));
  await expect('deleting the company clears its scripts', async () => { await as(U.a, `delete from companies where id=$1`, [scid]); return db.query(`select count(*)::int as n from script_versions`).then((r) => r.rows); }, (r) => r[0].n === 0);
}

// ---- Script highlights -----------------------------------------------------------------
{
  const [tco] = await as(U.a, `insert into companies (name, script_enabled) values ('Tag Co', true) returning id`);
  await expect('categories start with the standard colors', () => as(U.a, `select name, color from element_categories where company_id=$1 and name in ('Props','Stunts')`, [tco.id]),
    (r) => r.find((x) => x.name === 'Props')?.color === '#8b5cf6' && r.find((x) => x.name === 'Stunts')?.color === '#ea580c');
  await expect('a new category gets a free color', () => as(U.a, `insert into element_categories (company_id,name) values ($1,'Drones') returning color`, [tco.id]), (r) => r[0]?.color === '#fdba74');
  await expect('the next one gets the next free color', () => as(U.a, `insert into element_categories (company_id,name,color) values ($1,'Weapons','#8b5cf6') returning color`, [tco.id]), (r) => r[0]?.color === '#ca8a04');
  await expect('a color another category uses is refused', () => as(U.a, `update element_categories set color='#8b5cf6' where company_id=$1 and name='Wardrobe'`, [tco.id]), isErr);
  await expect('gray can be shared', () => as(U.a, `update element_categories set color='#64748b' where company_id=$1 and name in ('Drones','Weapons') returning id`, [tco.id]), len(2));
  await expect('every color is used once', () => as(U.a, `select color from element_categories where company_id=$1 and color <> '#64748b' group by color having count(*) > 1`, [tco.id]), len(0));
  await expect('a non-admin cannot change a color', () => as(U.b, `update element_categories set color='#000000' where company_id=$1 returning id`, [tco.id]), len(0));
  await expect('colors are #rrggbb', () => as(U.a, `update element_categories set color='red' where company_id=$1 and name='Props'`, [tco.id]), isErr);
  await as(U.a, `insert into company_members (company_id,user_id) values ($1,$2),($1,$3)`, [tco.id, U.b, U.c]);
  const [tp] = await as(U.a, `insert into projects (company_id,name,script_enabled) values ($1,'Tag Film',true) returning id`, [tco.id]);
  await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2),($1,$3)`, [tp.id, U.b, U.c]);
  const [dir] = await as(U.a, `select id from roles where name='Director'`);
  await as(U.a, `insert into project_member_roles values ($1,$2,$3)`, [tp.id, U.b, dir.id]);
  const [v] = await as(U.a, `insert into script_versions (project_id,label,format) values ($1,'White','fountain') returning id`, [tp.id]);
  const ln = await as(U.a, `insert into script_lines (version_id,project_id,seq,kind,text) values
    ($1,null,0,'heading','EXT. FOREST - DAY'),($1,null,1,'action','Ellie flies the drone over the trees.'),($1,null,2,'action','The drone is gone.') returning id, seq`, [v.id]);
  const L = Object.fromEntries(ln.map((x) => [x.seq, x.id]));
  const [s1] = await as(U.a, `insert into scenes (project_id,number) values ($1,'1') returning id, breakdown`, [tp.id]);
  await expect('scenes start not broken down', () => Promise.resolve([s1]), (r) => r[0].breakdown === 'not_started');
  const [ellie] = await as(U.a, `insert into characters (project_id,name) values ($1,'Ellie') returning id`, [tp.id]);
  const [props] = await as(U.a, `select id from element_categories where company_id=$1 and name='Props'`, [tco.id]);
  const [drone] = await as(U.b, `insert into elements (project_id,name,category_id,created_by) values ($1,'Hero drone',$2,$3) returning id`, [tp.id, props.id, U.b]);
  const [forest] = await as(U.a, `insert into project_locations (project_id,name) values ($1,'Umstead forest') returning id`, [tp.id]);
  const tag = (u, kind, col, id, line, a, b, q) => as(u, `insert into script_tags (version_id,project_id,scene_id,start_line_id,start_offset,end_line_id,end_offset,quote,kind,${col})
    values ($1,null,$2,$3,$4,$3,$5,$6,$7,$8) returning id, made_link`, [v.id, s1.id, line, a, b, q, kind, id]);
  await expect('cast cannot highlight', () => tag(U.c, 'character', 'character_id', ellie.id, L[1], 0, 5, 'Ellie'), isErr);
  const [t1] = await tag(U.b, 'character', 'character_id', ellie.id, L[1], 0, 5, 'Ellie');
  await expect('crew highlight a character, which links them to the scene', () => as(U.a, `select * from scene_characters where scene_id=$1 and character_id=$2`, [s1.id, ellie.id]), len(1));
  await expect('and starts the scene\'s breakdown', () => as(U.a, `select breakdown from scenes where id=$1`, [s1.id]), (r) => r[0].breakdown === 'in_progress');
  const [t2] = await tag(U.b, 'element', 'element_id', drone.id, L[1], 20, 25, 'drone');
  const [t3] = await tag(U.b, 'element', 'element_id', drone.id, L[2], 4, 9, 'drone');
  await expect('the first highlight makes the link, the second does not', () => Promise.resolve([t2, t3]), (r) => r[0].made_link && !r[1].made_link);
  await expect('the element is in the scene', () => as(U.a, `select * from scene_elements where scene_id=$1 and element_id=$2`, [s1.id, drone.id]), len(1));
  await expect('a highlight can\'t be changed', () => as(U.b, `update script_tags set end_offset=3 where id=$1 returning id`, [t1.id]), (r) => isErr(r) || r.length === 0);
  await as(U.b, `delete from script_tags where id=$1`, [t2.id]);
  await expect('removing one keeps the link while another marks it', () => as(U.a, `select * from scene_elements where scene_id=$1 and element_id=$2`, [s1.id, drone.id]), len(1));
  await as(U.b, `delete from script_tags where id=$1`, [t3.id]);
  await expect('removing the last one removes the link', () => as(U.a, `select * from scene_elements where scene_id=$1 and element_id=$2`, [s1.id, drone.id]), len(0));
  await as(U.a, `insert into scene_elements (scene_id,element_id,project_id) values ($1,$2,$3)`, [s1.id, drone.id, tp.id]);
  const [t4] = await tag(U.b, 'element', 'element_id', drone.id, L[2], 4, 9, 'drone');
  await as(U.b, `delete from script_tags where id=$1`, [t4.id]);
  await expect('a link made by hand stays when its highlight goes', () => as(U.a, `select * from scene_elements where scene_id=$1 and element_id=$2`, [s1.id, drone.id]), len(1));
  await tag(U.b, 'location', 'location_id', forest.id, L[0], 4, 10, 'FOREST');
  await expect('a location highlight sets the scene\'s location', () => as(U.a, `select location_id from scenes where id=$1`, [s1.id]), (r) => r[0].location_id === forest.id);
  const [p2] = await as(U.a, `insert into projects (company_id,name,script_enabled) values ($1,'Other',true) returning id`, [tco.id]);
  const [otherCh] = await as(U.a, `insert into characters (project_id,name) values ($1,'Mark') returning id`, [p2.id]);
  await expect('not another project\'s item', () => tag(U.a, 'character', 'character_id', otherCh.id, L[1], 0, 5, 'Ellie'), isErr);
  await expect('the kind matches the item', () => tag(U.a, 'element', 'character_id', ellie.id, L[1], 0, 5, 'Ellie'), isErr);
  await expect('audit logs highlights', () => as(U.a, `select item_label from audit_log where table_name='script_tags' and row_key=$1 limit 1`, [t1.id]), (r) => r[0]?.item_label === 'highlight: Ellie');
  // A new draft: carried highlights take over the link.
  const [v2] = await as(U.a, `insert into script_versions (project_id,label,format) values ($1,'Blue','fountain') returning id`, [tp.id]);
  const ln2 = await as(U.a, `insert into script_lines (version_id,project_id,seq,kind,text) values
    ($1,null,0,'heading','EXT. FOREST - DAY'),($1,null,1,'action','Ellie flies the drone over the trees.') returning id, seq`, [v2.id]);
  const L2 = Object.fromEntries(ln2.map((x) => [x.seq, x.id]));
  const carry = (u, kind, col, id, line, a, b, q) => as(u, `insert into script_tags (version_id,project_id,scene_id,start_line_id,start_offset,end_line_id,end_offset,quote,kind,${col})
    values ($1,null,$2,$3,$4,$3,$5,$6,$7,$8) returning id, made_link`, [v2.id, s1.id, line, a, b, q, kind, id]);
  const [c1] = await carry(U.b, 'character', 'character_id', ellie.id, L2[1], 0, 5, 'Ellie');
  await expect('a carried highlight takes over the link', () => Promise.resolve([c1]), (r) => r[0].made_link === true);
  await as(U.b, `delete from script_tags where id=$1`, [c1.id]);
  await expect('removing it in the new draft takes the character off the scene', () => as(U.a, `select * from scene_characters where scene_id=$1 and character_id=$2`, [s1.id, ellie.id]), len(0));
  await as(U.a, `insert into scene_characters (scene_id,character_id,project_id) values ($1,$2,$3)`, [s1.id, ellie.id, tp.id]);
  await as(U.a, `delete from script_versions where id=$1`, [v2.id]);
  // Department passes: a department ticks a scene off.
  const pass = (u, kind, cat) => as(u, `insert into script_passes (project_id,scene_id,kind,category_id) values (null,$1,$2,$3) returning id, project_id`, [s1.id, kind, cat]);
  await expect('cast cannot tick a pass', () => pass(U.c, 'character', null), isErr);
  const [pp] = await pass(U.b, 'element', props.id);
  await expect('crew tick a scene checked for Props, in the scene\'s project', () => Promise.resolve([pp]), (r) => r[0].project_id === tp.id);
  await expect('once per scene and department', () => pass(U.b, 'element', props.id), isErr);
  await expect('an element pass needs a category', () => pass(U.b, 'element', null), isErr);
  await expect('cast pass has none', () => pass(U.b, 'character', props.id), isErr);
  const [otherCo] = await as(U.a, `insert into companies (name) values ('Other Co') returning id`);
  const [otherCat] = await as(U.a, `select id from element_categories where company_id=$1 limit 1`, [otherCo.id]);
  await expect('not another company\'s category', () => pass(U.a, 'element', otherCat.id), isErr);
  await pass(U.b, 'character', null);
  await expect('audit logs passes', () => as(U.a, `select item_label from audit_log where table_name='script_passes' and row_key=$1 limit 1`, [pp.id]), (r) => r[0]?.item_label === 'Props pass: scene 1');
  await expect('crew untick', async () => { await as(U.b, `delete from script_passes where id=$1`, [pp.id]); return as(U.a, `select * from script_passes where scene_id=$1`, [s1.id]); }, len(1));
  await as(U.a, `update projects set script_enabled=false where id=$1`, [tp.id]);
  await expect('off hides highlights', () => as(U.b, `select * from script_tags`), len(0));
  await expect('off hides passes', () => as(U.b, `select * from script_passes`), len(0));
  await as(U.a, `update projects set script_enabled=true where id=$1`, [tp.id]);
  await as(U.a, `delete from script_versions where id=$1`, [v.id]);
  await expect('deleting the draft keeps the links', () => as(U.a, `select * from scene_characters where scene_id=$1`, [s1.id]), len(1));
  await expect('and the location', () => as(U.a, `select location_id from scenes where id=$1`, [s1.id]), (r) => r[0].location_id === forest.id);
  // Revisions: omitted scenes, revision colors and revised lines.
  await expect('a scene can be omitted', () => as(U.b, `update scenes set status='omitted' where id=$1 returning status`, [s1.id]), (r) => r[0]?.status === 'omitted');
  await expect('a draft takes a revision color', () => as(U.a, `insert into script_versions (project_id,label,format,color) values ($1,'Blue revision','fountain','blue') returning color`, [tp.id]), (r) => r[0]?.color === 'blue');
  await expect('only the industry colors', () => as(U.a, `insert into script_versions (project_id,label,format,color) values ($1,'Teal','fountain','teal')`, [tp.id]), isErr);
  const [bv] = await as(U.a, `select id from script_versions where project_id=$1 and color='blue'`, [tp.id]);
  await expect('lines are not revised unless marked', () => as(U.a, `insert into script_lines (version_id,project_id,seq,kind,text) values ($1,null,0,'action','Same'),($1,null,1,'action','New') returning revised`, [bv.id]), (r) => r.every((x) => x.revised === false));
  await expect('a line can be marked revised', () => as(U.a, `update script_lines set revised=true where version_id=$1 and text='New' returning revised`, [bv.id]), (r) => r[0]?.revised === true);
  await as(U.a, `delete from companies where id=$1`, [tco.id]);
}

// ---- budget alerts at 80% and 100% ----
{
  const [ac] = await as(U.a, `insert into companies (name, budgeting_enabled) values ('Alert Co', true) returning id`);
  await as(U.a, `insert into company_members (company_id,user_id) values ($1,$2),($1,$3),($1,$4)`, [ac.id, U.b, U.c, U.d]);
  const [ap] = await as(U.a, `insert into projects (company_id,name) values ($1,'Alert Film') returning id`, [ac.id]);
  await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2),($1,$3),($1,$4)`, [ap.id, U.b, U.c, U.d]);
  await as(U.a, `update projects set budgeting_enabled=true where id=$1`, [ap.id]);
  // b manager, c viewer, d submitter
  await as(U.a, `insert into project_budget_access (project_id,user_id,level) values ($1,$2,'manager'),($1,$3,'viewer'),($1,$4,'submitter')`, [ap.id, U.b, U.c, U.d]);
  const [sec] = await as(U.a, `insert into budget_sections (project_id,name) values ($1,'Production') returning id`, [ap.id]);
  const [cat] = await as(U.a, `insert into budget_accounts (project_id,section_id,number,name) values ($1,$2,'50','Grip') returning id`, [ap.id, sec.id]);
  const [acc] = await as(U.a, `insert into budget_accounts (project_id,parent_id,number,name) values ($1,$2,'50.1','Grip rental') returning id`, [ap.id, cat.id]);
  const [v] = await as(U.b, `insert into budgets (project_id,name,is_baseline) values ($1,'Approved',true) returning id`, [ap.id]);
  const [g] = await as(U.b, `insert into budget_globals (budget_id,project_id,name,source) values ($1,$2,'Shoot days','shoot_days') returning id`, [v.id, ap.id]);
  // 2 shoot days × 1 × 500 = 1,000
  await as(U.a, `insert into shoot_days (project_id,shoot_date) values ($1,'2027-04-01'),($1,'2027-04-02')`, [ap.id]);
  const [grp] = await as(U.b, `insert into budget_lines (budget_id,project_id,account_id,kind,description) values ($1,$2,$3,'group','Truck') returning id`, [v.id, ap.id, acc.id]);
  await as(U.b, `insert into budget_lines (budget_id,project_id,account_id,parent_id,description,amount,x,rate,global_id) values ($1,$2,$3,$4,'Truck days',1,1,500,$5)`, [v.id, ap.id, acc.id, grp.id, g.id]);
  const mine = (u) => as(u, `select kind, read_at is not null as read from alerts where project_id=$1 and kind like 'budget%' order by kind`, [ap.id]);
  await expect('budget figures follow the cost report', () => as(U.b, `select * from budget_alert_figures($1) where account_id=$2`, [ap.id, acc.id]), (r) => Number(r[0]?.budget) === 1000 && Number(r[0]?.projected) === 1000);
  await expect('only budget readers get figures', () => as(U.d, `select * from budget_alert_figures($1)`, [ap.id]), len(0));
  await expect('no alerts under 80%', () => mine(U.b), len(0));
  const [e1] = await as(U.b, `insert into expenses (project_id,account_id,description,amount,status) values ($1,$2,'Truck',700,'approved') returning id`, [ap.id, acc.id]);
  await expect('70% is quiet', () => mine(U.b), len(0));
  const [ven] = await as(U.b, `insert into vendors (company_id,name) values ($1,'Grip House') returning id`, [ac.id]);
  const [po] = await as(U.b, `insert into purchase_orders (project_id,vendor_id,account_id,description,amount,status) values ($1,$2,$3,'Dolly',150,'approved') returning id`, [ap.id, ven.id, acc.id]);
  await expect('actual + committed at 85% warns the manager', () => mine(U.b), (r) => r.length === 1 && r[0].kind === 'budget_warning' && !r[0].read);
  await expect('and the company admin', () => mine(U.a), (r) => r.length === 1 && r[0].kind === 'budget_warning');
  await expect('not the viewer', () => mine(U.c), len(0));
  await expect('nor the submitter', () => mine(U.d), len(0));
  await as(U.b, `update alerts set read_at=now() where kind='budget_warning'`);
  await as(U.b, `update expenses set description='Truck, 2 days' where id=$1`, [e1.id]);
  await expect('no repeat while it stays over 80%', () => mine(U.b), (r) => r.length === 1 && r[0].read);
  await as(U.b, `update budget_accounts set to_complete=300 where id=$1`, [acc.id]);
  await expect('a projection over the budget alerts too', () => mine(U.b), (r) => r.map((x) => x.kind).join() === 'budget_projected,budget_warning' && !r[0].read);
  await as(U.b, `update budget_accounts set to_complete=null where id=$1`, [acc.id]);
  await expect('back under, the projection alert goes', () => mine(U.b), (r) => r.map((x) => x.kind).join() === 'budget_warning');
  await as(U.b, `update expenses set amount=900 where id=$1`, [e1.id]);
  await expect('at 105% it is over (projection alert made read)', () => mine(U.b), (r) => r.map((x) => `${x.kind}:${x.read}`).join() === 'budget_over:false,budget_projected:true,budget_warning:true');
  await as(U.b, `update budget_lines set rate=1000 where description='Truck days'`);
  await expect('a bigger budget clears them all', () => mine(U.b), len(0));
  await as(U.a, `delete from shoot_days where project_id=$1 and shoot_date='2027-04-02'`, [ap.id]);
  await expect('one shoot day fewer halves the budget: 105% again, one unread over', () => mine(U.b), (r) => r.map((x) => `${x.kind}:${x.read}`).join() === 'budget_over:false,budget_projected:true,budget_warning:true');
  await expect('people cannot make budget alerts by hand', () => as(U.b, `insert into alerts (user_id,kind,project_id,item_id) values ($1,'budget_over',$2,$3)`, [U.b, ap.id, acc.id]), isErr);
  await expect('viewer cannot change the settings', () => as(U.c, `select set_budget_alerts($1,50,100,true)`, [ap.id]), isErr);
  await expect('warning must be below over', () => as(U.b, `select set_budget_alerts($1,100,100,true)`, [ap.id]), isErr);
  await as(U.b, `select set_budget_alerts($1,null,150,false)`, [ap.id]);
  await expect('manager sets 150% and no warning or projection', () => mine(U.b), len(0));
  await as(U.b, `select set_budget_alerts($1,80,100,true)`, [ap.id]);
  await expect('back to the defaults brings them back', () => mine(U.b), (r) => r.length === 3);
  await as(U.a, `delete from project_budget_access where project_id=$1 and user_id=$2`, [ap.id, U.b]);
  await expect('no longer a manager: their alerts go', () => mine(U.b), len(0));
  await expect('the admin keeps theirs', () => mine(U.a), (r) => r.length === 3);
  const [loose] = await as(U.a, `insert into budget_accounts (project_id,section_id,number,name,quick_actual) values ($1,$2,'60','Unbudgeted',25) returning id`, [ap.id, sec.id]);
  await expect('spending with no budget is over', () => as(U.a, `select kind from alerts where item_id=$1 order by kind`, [loose.id]), (r) => r.map((x) => x.kind).join() === 'budget_over,budget_projected,budget_warning');
  await as(U.a, `update projects set budgeting_enabled=false where id=$1`, [ap.id]);
  await expect('budgeting off clears them', () => mine(U.a), len(0));
  await as(U.a, `update projects set budgeting_enabled=true where id=$1`, [ap.id]);
  await expect('budgeting on brings them back', () => mine(U.a), (r) => r.length === 6);
  await expect('settings changes are audited', () => db.query(`select count(*)::int n from audit_log where table_name='projects' and row_key=$1`, [ap.id]).then((r) => r.rows[0].n), (n) => n >= 3);
  await expect('deleting the project clears them', () => as(U.a, `delete from projects where id=$1 returning id`, [ap.id]), len(1));
  await expect('nothing left behind', () => db.query(`select count(*)::int n from alerts where project_id=$1`, [ap.id]).then((r) => r.rows[0].n), (n) => n === 0);
  void po;
}
// ---- Hardening (2026-12-04) ----
// Functions: only the call sheet links work without signing in; yes/no helpers about any project can't be called directly.
await expect('anon can call only the call sheet link functions', () => db.query(`select string_agg(p.proname, ',' order by p.proname) f from pg_proc p where p.pronamespace='public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')`).then((r) => r.rows[0].f),
  (f) => f === 'call_sheet_for_link,call_sheet_for_share,confirm_call_sheet_link');
await expect('budget_on cannot be called directly', () => as(U.d, `select budget_on($1)`, [pid]), isErr);
await expect('script_on cannot be called directly', () => as(U.d, `select script_on($1)`, [pid]), isErr);
await expect('the security rules still work with them', () => as(U.a, `select can_read_budget($1) r`, [pid]), r => r[0]?.r === false);
await expect('every function has a fixed search_path', () => db.query(`select count(*)::int n from pg_proc p where p.pronamespace='public'::regnamespace and not exists (select 1 from unnest(coalesce(p.proconfig,'{}')) c where c like 'search_path=%')`).then((r) => r.rows[0].n), (n) => n === 0);
{
  // Contact details: only the person, their admins and people on a project with them.
  const [hco] = await as(U.a, `insert into companies (name) values ('Harden Co') returning id`);
  await as(U.a, `insert into company_members (company_id,user_id) values ($1,$2),($1,$3)`, [hco.id, U.b, U.d]);
  const [hp] = await as(U.a, `insert into projects (company_id,name) values ($1,'Hardening') returning id`, [hco.id]);
  const added = await as(U.a, `select add_company_person($1,'quinn@x.com','Quinn Q','404-555-0177') r`, [hco.id]);
  const Q = added[0].r.user_id;
  await expect('a colleague sees the name of someone on no shared project', () => as(U.d, `select full_name, email, phone from people where id=$1`, [Q]), r => r[0]?.full_name === 'Quinn Q' && r[0].email === null && r[0].phone === null);
  await expect('the admin sees their contact details', () => as(U.a, `select email, phone from people where id=$1`, [Q]), r => r[0]?.email === 'quinn@x.com' && r[0].phone === '404-555-0177');
  await expect('emails cannot be read from profiles directly', () => as(U.d, `select email from profiles where id=$1`, [Q]), isErr);
  await expect('phones cannot be read from profiles directly', () => as(U.d, `select phone from profiles`), isErr);
  await expect('names can', () => as(U.d, `select full_name from profiles where id=$1`, [Q]), r => r[0]?.full_name === 'Quinn Q');
  await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2),($1,$3),($1,$4)`, [hp.id, U.b, U.d, Q]);
  await expect('once on a project together, they see them', () => as(U.d, `select email, phone from people where id=$1`, [Q]), r => r[0]?.email === 'quinn@x.com' && r[0].phone === '404-555-0177');
  await expect('outsiders see nobody', () => as(E, `select * from people where id <> $1`, [E]), len(0));

  // Shared link: stops when the sharer is no longer crew, and a week after the day.
  await as(U.a, `insert into project_member_roles values ($1,$2,$3),($1,$4,$3)`, [hp.id, U.b, dir.id, U.d]);
  const [hday] = await as(U.b, `insert into shoot_days (project_id,shoot_date) values ($1,'2027-07-01') returning id`, [hp.id]);
  await as(U.b, `insert into shoot_day_calls (shoot_day_id,user_id) values ($1,$2)`, [hday.id, U.d]);
  await as(U.b, `select publish_call_sheet($1)`, [hday.id]);
  const [{ t: tok }] = await as(U.b, `select share_call_sheet($1, true) t`, [hday.id]);
  await expect('the shared link records who turned it on', () => db.query(`select share_by from shoot_days where id=$1`, [hday.id]).then((r) => r.rows[0].share_by), (v) => v === U.b);
  await expect('who turned it on cannot be faked', () => as(U.d, `update shoot_days set share_by=$2 where id=$1 returning id`, [hday.id, U.d]).then(() => db.query(`select share_by from shoot_days where id=$1`, [hday.id])).then((r) => r.rows[0].share_by), (v) => v === U.b);
  await expect('the shared link works', () => asAnon(`select call_sheet_for_share($1) s`, [tok]), r => r[0]?.s?.day?.id === hday.id);
  await as(U.a, `delete from project_members where project_id=$1 and user_id=$2`, [hp.id, U.b]);
  await expect('it stops when whoever turned it on leaves the project', () => asAnon(`select call_sheet_for_share($1) s`, [tok]), r => r[0]?.s === null);
  const [{ t: tok2 }] = await as(U.d, `select share_call_sheet($1, true, true) t`, [hday.id]);
  await expect('another crew member can turn it on again', () => asAnon(`select call_sheet_for_share($1) s`, [tok2]), r => r[0]?.s?.day?.id === hday.id);
  await expect('turning it off clears who turned it on', async () => { await as(U.d, `select share_call_sheet($1, false)`, [hday.id]); return db.query(`select share_by from shoot_days where id=$1`, [hday.id]).then((r) => r.rows[0].share_by); }, (v) => v === null);
  const [{ t: tok3 }] = await as(U.d, `select share_call_sheet($1, true) t`, [hday.id]);
  const [dCall] = await db.query(`select link_token from shoot_day_calls where shoot_day_id=$1 and user_id=$2`, [hday.id, U.d]).then((r) => r.rows);
  await expect('the personal link works before the cutoff', () => asAnon(`select call_sheet_for_link($1) s`, [dCall.link_token]), r => r[0]?.s?.day?.id === hday.id);
  await db.exec(`create or replace function public.link_cutoff() returns date language sql stable set search_path = public as $$ select date '2027-07-02' $$`);
  await expect('a week after the day the shared link stops', () => asAnon(`select call_sheet_for_share($1) s`, [tok3]), r => r[0]?.s === null);
  await expect('and the personal link', () => asAnon(`select call_sheet_for_link($1) s`, [dCall.link_token]), r => r[0]?.s === null);
  await expect('and confirming from it', () => asAnon(`select confirm_call_sheet_link($1)`, [dCall.link_token]), isErr);
  await db.exec(`create or replace function public.link_cutoff() returns date language sql stable set search_path = public as $$ select date '2026-01-01' $$`);
  await expect('the shared link\'s owner stays out of the activity log', () => as(U.a, `select count(*)::int n from audit_log where table_name='shoot_days' and row_key=$1 and (before ? 'share_by' or after ? 'share_by')`, [hday.id]), r => r[0]?.n === 0);

  // Deleting an account that created a company, project and task.
  const F = 'f0f0f0f0-0000-0000-0000-000000000001';
  await db.query(`insert into auth.users (id,email) values ($1,'f@x.com')`, [F]);
  const [fco] = await as(F, `insert into companies (name) values ('F Films') returning id`);
  await as(F, `insert into company_members (company_id,user_id,is_admin) values ($1,$2,true)`, [fco.id, U.a]);
  const [fp] = await as(F, `insert into projects (company_id,name) values ($1,'F Project') returning id`, [fco.id]);
  await as(F, `insert into project_members (project_id,user_id) values ($1,$2)`, [fp.id, F]);
  await as(F, `insert into tasks (project_id,title) values ($1,'F task')`, [fp.id]);
  await expect('an account that created things can be deleted', () => db.query(`delete from auth.users where id=$1`, [F]), ok);
  await expect('what they created stays', () => as(U.a, `select (select created_by from companies where id=$1) c, (select created_by from projects where id=$2) p, (select count(*)::int from tasks where project_id=$2 and created_by is null) t`, [fco.id, fp.id]), r => r[0]?.c === null && r[0].p === null && r[0].t === 1);
}
// Alert emails: each person's unread alerts, gathered by the scheduled job
{
  await expect('alert emails are on by default', () => as(U.c, `select email_alerts from profiles where id=$1`, [U.c]), r => r[0]?.email_alerts === true);
  await expect('an admin cannot turn off someone else\'s alert emails', () => as(U.a, `update profiles set email_alerts=false where id=$1`, [U.c]), isErr);
  await expect('people cannot run the alert email job', () => as(U.c, `select public.alert_email_batch()`), isErr);
  await expect('people cannot mark alerts emailed', () => as(U.c, `update alerts set emailed_at=now() returning id`), (r) => isErr(r) || r.length === 0);
  const [mco] = await as(U.a, `insert into companies (name) values ('Mail Films') returning id`);
  await as(U.a, `insert into company_members (company_id,user_id) values ($1,$2)`, [mco.id, U.c]);
  const [mp] = await as(U.a, `insert into projects (company_id,name) values ($1,'Mail Test') returning id`, [mco.id]);
  await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2),($1,$3)`, [mp.id, U.a, U.c]);
  const [t] = await as(U.a, `insert into tasks (project_id,title,assignee_id) values ($1,'Email me',$2) returning id`, [mp.id, U.c]);
  const batch = async () => (await db.query(`select public.alert_email_batch() b`)).rows[0].b;
  await expect('a brand new alert waits a couple of minutes', batch, (b) => !b.some((p) => p.to === 'c@x.com' && p.alerts.some((a) => a.text.includes('Email me'))));
  await db.query(`update alerts set created_at = now() - interval '5 minutes' where kind='task_assigned' and item_id=$1`, [t.id]);
  await expect('then it is emailed, saying what it is', batch, (b) => b.some((p) => p.to === 'c@x.com' && p.name === 'C' && p.alerts.some((a) => a.text === 'A gave you a task: Email me' && a.project === 'Mail Test')));
  await expect('replies go to whoever caused it, when the company has no reply-to', async () => { await db.query(`update alerts set emailed_at = null where kind='task_assigned' and item_id=$1`, [t.id]); return batch(); }, (b) => b.some((p) => p.to === 'c@x.com' && p.reply_to === 'a@x.com' && p.reply_name === 'A' && !p.from_name));
  await as(U.a, `update companies set email_from_name='Mail Films', email_reply_to='office@mail.com' where id=$1`, [mco.id]);
  await expect('the company\'s reply-to and name win', async () => { await db.query(`update alerts set emailed_at = null where kind='task_assigned' and item_id=$1`, [t.id]); return batch(); }, (b) => b.some((p) => p.to === 'c@x.com' && p.reply_to === 'office@mail.com' && p.reply_name === 'Mail Films' && p.from_name === 'Mail Films'));
  await expect('and only once', batch, (b) => !b.some((p) => p.alerts.some((a) => a.text.includes('Email me'))));
  await db.query(`update alerts set emailed_at = now() - interval '1 hour', created_at = now() - interval '3 minutes' where kind='task_assigned' and item_id=$1`, [t.id]);
  await expect('an alert that comes back is emailed again', batch, (b) => b.some((p) => p.alerts.some((a) => a.text.includes('Email me'))));
  await expect('the person turns alert emails off', () => as(U.c, `update profiles set email_alerts=false where id=$1 returning id`, [U.c]), len(1));
  await db.query(`update alerts set emailed_at = null, created_at = now() - interval '3 minutes' where kind='task_assigned' and item_id=$1`, [t.id]);
  await expect('then they get none', batch, (b) => !b.some((p) => p.to === 'c@x.com'));
  await as(U.c, `update profiles set email_alerts=true where id=$1`, [U.c]);
  await db.query(`update alerts set created_at = now() - interval '3 days', emailed_at = null where kind='task_assigned' and item_id=$1`, [t.id]);
  await expect('old alerts are never emailed', batch, (b) => !b.some((p) => p.alerts.some((a) => a.text.includes('Email me'))));
  await db.query(`update alerts set created_at = now() - interval '3 minutes', emailed_at = null, read_at = now() where kind='task_assigned' and item_id=$1`, [t.id]);
  await expect('read alerts are not emailed', batch, (b) => !b.some((p) => p.alerts.some((a) => a.text.includes('Email me'))));
}
// How a company's emails look
{
  const [co2] = await as(U.a, `insert into companies (name) values ('Sender Films') returning id`);
  await as(U.a, `insert into company_members (company_id,user_id) values ($1,$2)`, [co2.id, U.b]);
  await expect('an admin sets the send-as name and reply-to', () => as(U.a, `update companies set email_from_name='  Sender Films  ', email_reply_to=' Office@Sender.COM ' where id=$1 returning email_from_name, email_reply_to`, [co2.id]), (r) => r[0]?.email_from_name === 'Sender Films' && r[0].email_reply_to === 'office@sender.com');
  await expect('the reply-to must be a real address', () => as(U.a, `update companies set email_reply_to='office' where id=$1`, [co2.id]), isErr);
  await expect('the name cannot hold angle brackets', () => as(U.a, `update companies set email_from_name='Evil <x@y.z>' where id=$1`, [co2.id]), isErr);
  await expect('a member cannot change them', () => as(U.b, `update companies set email_from_name='Mine' where id=$1 returning id`, [co2.id]), (r) => isErr(r) || r.length === 0);
  await expect('members can see them', () => as(U.b, `select email_reply_to from companies where id=$1`, [co2.id]), (r) => r[0]?.email_reply_to === 'office@sender.com');
}

// ---- Project phases (the Overview's timeline) ----
{
  const [ph] = await as(U.a, `insert into project_phases (project_id,name,start_date,end_date,sort_order) values ($1,' Pre-production ','2027-02-01','2027-03-11',2) returning *`, [lp.id]);
  await expect('admins add a phase (name tidied)', async () => ph, (r) => r?.name === 'Pre-production');
  await expect('people on the project see phases', () => as(U.a, `select name from project_phases where project_id=$1`, [lp.id]), len(1));
  await expect('members cannot add phases', () => as(U.b, `insert into project_phases (project_id,name,start_date,end_date) values ($1,'Shoot','2027-03-12','2027-03-20')`, [lp.id]), isErr);
  await expect('a phase cannot end before it starts', () => as(U.a, `insert into project_phases (project_id,name,start_date,end_date) values ($1,'Post','2027-04-02','2027-04-01')`, [lp.id]), isErr);
  await expect('outsiders cannot see phases', () => as(U.c, `select * from project_phases where project_id=$1`, [lp.id]), len(0));
  await expect('adding a phase is in the activity log', () => as(U.a, `select item_label from audit_log where table_name='project_phases' and row_key=$1`, [ph.id]), (r) => r[0]?.item_label === 'Pre-production');
}
// ---- Where locations are on the map (a cache the API fills from addresses) ----
{
  const [ml] = await as(U.a, `insert into project_locations (project_id,name,address) values ($1,'Map Mill','1 Mill Rd, Cary, NC') returning id`, [lp.id]);
  await as(U.a, `insert into project_members (project_id,user_id) values ($1,$2) on conflict do nothing`, [lp.id, U.b]);
  await expect('a member stores where a location is', () => as(U.b, `insert into location_places (location_id,project_id,address,latitude,longitude) values ($1,$2,'1 Mill Rd, Cary, NC',35.79,-78.78) returning project_id`, [ml.id, pc.id]), (r) => r[0]?.project_id === lp.id);
  await expect('people on the project read it', () => as(U.b, `select latitude from location_places where location_id=$1`, [ml.id]), (r) => r[0]?.latitude === 35.79);
  await expect('outsiders cannot read it', () => as(U.c, `select * from location_places where location_id=$1`, [ml.id]), len(0));
  await expect('a latitude past 90 is refused', () => as(U.b, `update location_places set latitude=91 where location_id=$1`, [ml.id]), isErr);
  await expect('deleting the location deletes its place', async () => { await as(U.a, `delete from project_locations where id=$1`, [ml.id]); return as(U.a, `select * from location_places where location_id=$1`, [ml.id]); }, len(0));
}
console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
