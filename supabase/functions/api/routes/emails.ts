import { createRoute, z } from '@hono/zod-openapi';
import { HTTPException } from 'hono/http-exception';
import { authed, must } from '../context.ts';
import { sendMail, type Outgoing } from '../mail.ts';
import { EmailResult, EmailSend, EmailStatus } from '../schemas.ts';
import { PEOPLE, body, errors, ok, router, secured, send } from './common.ts';

// Emails the app sends itself, through its mail account (SMTP): invites, call sheets
// and task summaries that people send from the app, and the alert emails the database's
// scheduled job hands over. Without a mail account set up, the web app opens people's
// own email app instead (mailto), as before.
export const emails = router();
const tags = ['Email'];

// deno-lint-ignore no-explicit-any
type Row = any;

const notSetUp = () => new HTTPException(503, { message: 'Email sending isn\'t set up yet. Use "Open in my email app" instead.' });

emails.openapi(createRoute({
  method: 'get', path: '/email/status', tags, security: secured,
  summary: 'Whether the app can send emails itself',
  responses: { 200: ok(EmailStatus), 401: errors[401] },
}), async (c) => {
  await authed(c);
  return send(c, { enabled: Boolean(c.get('config').mail) }, 200);
});

emails.openapi(createRoute({
  method: 'post', path: '/emails', tags, security: secured,
  summary: 'Send emails from the app to people on your projects',
  description: 'Each message goes on its own, from the app\'s mail account under your name ("<you> via Movie Production", or via the company\'s send-as name), with replies going to you (or to the company\'s reply-to address). '
    + 'Every address must be someone whose email you can see in the app: people on a project with you, or (for company admins) the people in your company, '
    + 'including people added without an account yet.',
  request: body(EmailSend),
  responses: { 200: ok(EmailResult), 400: errors[400], 401: errors[401], 503: errors[400] },
}), async (c) => {
  const { db, userId } = await authed(c);
  const cfg = c.get('config').mail;
  if (!cfg) throw notSetUp();
  const { messages, company_id, project_id } = c.req.valid('json');
  const all = [...new Set(messages.flatMap((m) => m.to))];
  if (all.length > 100) throw new HTTPException(400, { message: 'That\'s more than 100 addresses at once. Send it in smaller groups.' });
  // Only people you can see in the app: the "people" view leaves out emails you may not see.
  const known = new Set(must<Row[]>(await db.from(PEOPLE).select('email').in('email', all)).map((p) => p.email));
  const unknown = all.filter((e) => !known.has(e));
  if (unknown.length) {
    throw new HTTPException(400, { message: `The app only emails people on your projects. Not found: ${unknown.slice(0, 5).join(', ')}${unknown.length > 5 ? '…' : ''}` });
  }
  const me = must<Row>(await db.from(PEOPLE).select('full_name, nickname, email').eq('id', userId).single());
  const name = (me.full_name?.trim() || me.nickname?.trim() || '').replace(/["<>]/g, '');
  // The company it's sent for can set the name it comes from and where replies go.
  const companyId = company_id ?? (project_id ? must<Row>(await db.from('projects').select('company_id').eq('id', project_id).single()).company_id : null);
  const company = companyId ? must<Row>(await db.from('companies').select('email_from_name, email_reply_to').eq('id', companyId).single()) : null;
  const via = company?.email_from_name || cfg.fromName;
  const replyTo = company?.email_reply_to
    ? { name: via, address: company.email_reply_to }
    : me.email ? { name: name || me.email, address: me.email } : undefined;
  const out: Outgoing[] = messages.map((m) => ({
    to: m.to, subject: m.subject, text: m.text,
    fromName: name ? `${name} via ${via}` : via,
    replyTo,
  }));
  return send(c, await sendMail(cfg, out), 200);
});

// ---- Alert emails (called by the database's scheduled job, not by people) ----------------

const AlertBatch = z.object({
  people: z.array(z.object({
    to: z.string().email(),
    name: z.string().nullable().optional(),
    /** The company's send-as name, when the alerts are all from one company that set it. */
    from_name: z.string().max(80).optional(),
    /** Where replies go: the company's reply-to address, or the one person who caused the alerts. */
    reply_to: z.string().email().optional(),
    reply_name: z.string().max(200).optional(),
    alerts: z.array(z.object({ text: z.string(), project: z.string().nullable().optional() })).min(1),
  })).max(500),
});

/** Same length and same characters, without stopping at the first difference. */
function sameSecret(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** One email per person listing their new alerts. */
export function alertEmail(p: z.infer<typeof AlertBatch>['people'][number], appUrl: string): { subject: string; text: string } {
  const n = p.alerts.length;
  const projects = new Set(p.alerts.map((a) => a.project).filter(Boolean));
  const line = (a: { text: string; project?: string | null }) => `- ${a.text}${a.project && projects.size > 1 ? ` (${a.project})` : ''}`;
  const where = projects.size === 1 ? ` on ${[...projects][0]}` : '';
  const subject = n === 1
    ? `${p.alerts[0].text}${where}`.slice(0, 200)
    : `${n} new alerts${where}`;
  const text = [
    `Hi${p.name ? ` ${p.name}` : ''},`,
    '',
    n === 1 ? `You have a new alert${where}:` : `You have ${n} new alerts${where}:`,
    '',
    ...p.alerts.map(line),
    '',
    `See them in Movie Production: ${appUrl}alerts`,
    '',
    `You get these emails because alert emails are on in your profile. To turn them off: ${appUrl}profile`,
  ].join('\n');
  return { subject, text };
}

emails.post('/internal/alert-emails', async (c) => {
  const { mail, alertSecret, appUrl } = c.get('config');
  const given = c.req.header('X-Alert-Secret') ?? '';
  if (!alertSecret || !sameSecret(given, alertSecret)) return c.json({ error: 'Not allowed' }, 403);
  if (!mail) throw notSetUp();
  const parsed = AlertBatch.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Not a batch of alert emails' }, 400);
  const app = appUrl ?? 'https://movie-prod.netlify.app/';
  const result = await sendMail(mail, parsed.data.people.map((p) => ({
    to: [p.to], ...alertEmail(p, app),
    fromName: p.from_name?.replace(/["<>]/g, '') || undefined,
    replyTo: p.reply_to ? { name: (p.reply_name ?? p.reply_to).replace(/["<>]/g, ''), address: p.reply_to } : undefined,
  })));
  if (result.failed.length) console.error(`Alert emails: ${result.sent} sent, ${result.failed.length} not sent`, result.failed.map((f) => f.error));
  return c.json(result, 200);
});
