import nodemailer from 'nodemailer';

/**
 * The app's own outgoing mail: invites, call sheets, task summaries and alert emails,
 * sent through one SMTP account (for now a Gmail address with an app password; a
 * service such as Resend later only means changing the settings). Port 465 (SSL):
 * Supabase Edge Functions block outgoing mail on ports 25 and 587.
 */
export interface MailConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  /** The address emails come from. Gmail only sends from its own address. */
  from: string;
  /** The name emails come from, e.g. "Movie Production". */
  fromName: string;
}

/** Reads the mail settings from the environment. Missing user or password: email is off. */
export function mailConfigFrom(get: (key: string) => string | undefined): MailConfig | undefined {
  const user = get('SMTP_USER')?.trim();
  const pass = get('SMTP_PASS')?.replace(/\s+/g, ''); // Google shows app passwords in groups of four
  if (!user || !pass) return undefined;
  return {
    host: get('SMTP_HOST')?.trim() || 'smtp.gmail.com',
    port: Number(get('SMTP_PORT') || 465),
    user,
    pass,
    from: get('MAIL_FROM')?.trim() || user,
    fromName: get('MAIL_FROM_NAME')?.trim() || 'Movie Production',
  };
}

export interface Outgoing {
  to: string[];
  subject: string;
  text: string;
  /** Who replies go to: the person who sent it from the app. */
  replyTo?: { name: string; address: string };
  /** Shown as the sender's name, e.g. "Dana Lee via Movie Production". */
  fromName?: string;
}

export interface SendResult { sent: number; failed: { to: string[]; error: string }[] }

/** Why a send failed, in words people can act on. */
function reason(e: unknown): string {
  // deno-lint-ignore no-explicit-any
  const err = e as any;
  const code = Number(err?.responseCode);
  const text = String(err?.response ?? err?.message ?? 'Unknown error');
  if (err?.code === 'EAUTH' || code === 535) return 'The mail server refused the sign-in. The app password may have been changed or removed.';
  if (code === 550 && /limit/i.test(text)) return 'The daily sending limit was reached. Try again tomorrow.';
  if (code === 421 || code === 454) return 'The mail server is busy. Try again in a few minutes.';
  if (err?.code === 'ETIMEDOUT' || err?.code === 'ECONNECTION' || err?.code === 'ESOCKET') return 'Couldn\'t reach the mail server. Try again in a few minutes.';
  return text.length > 200 ? `${text.slice(0, 197)}…` : text;
}

/** Sends each message on its own, one after another, and reports what went and what didn't. */
export async function sendMail(cfg: MailConfig, messages: Outgoing[]): Promise<SendResult> {
  const transport = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465,
    auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  const result: SendResult = { sent: 0, failed: [] };
  try {
    for (const m of messages) {
      try {
        await transport.sendMail({
          from: { name: m.fromName ?? cfg.fromName, address: cfg.from },
          to: m.to,
          replyTo: m.replyTo,
          subject: m.subject,
          text: m.text,
        });
        result.sent += 1;
      } catch (e) {
        console.error('Email not sent', (e as Error)?.message);
        result.failed.push({ to: m.to, error: reason(e) });
        // A refused sign-in fails every message the same way: stop there.
        if (/refused the sign-in/.test(result.failed.at(-1)!.error)) {
          const rest = messages.slice(messages.indexOf(m) + 1);
          result.failed.push(...rest.map((r) => ({ to: r.to, error: result.failed.at(-1)!.error })));
          break;
        }
      }
    }
  } finally {
    transport.close();
  }
  return result;
}
