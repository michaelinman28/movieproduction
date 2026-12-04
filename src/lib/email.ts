/**
 * Emails the app sends itself, through its mail account (invites, call sheets, task
 * summaries), with replies going to whoever pressed Send. When the mail account isn't
 * set up, pages fall back to opening the person's own email app (mailto:) as before.
 */
import { useEffect, useState } from 'react';
import { api, ApiError, type EmailMessage } from './api';

let status: Promise<boolean> | null = null;
/** Whether the app can send emails itself (asked once per visit). */
export function emailOn(): Promise<boolean> {
  return (status ??= api.emailStatus().then((r) => r.enabled).catch(() => { status = null; return false; }));
}

/** Whether the app can send emails itself: null while finding out. */
export function useEmailOn(): boolean | null {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => { let live = true; emailOn().then((v) => { if (live) setOn(v); }); return () => { live = false; }; }, []);
  return on;
}

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

/**
 * Sends the messages and says what happened in one sentence. Throws (with the reason)
 * only when nothing went.
 */
export async function sendFromApp(messages: EmailMessage[], forWhat: { company_id?: string; project_id?: string } = {}): Promise<string> {
  const r = await api.sendEmails(messages, forWhat);
  const to = (list: EmailMessage[] | { to: string[] }[]) => new Set(list.flatMap((m) => m.to)).size;
  if (!r.failed.length) return `Sent to ${people(to(messages))}.`;
  const why = [...new Set(r.failed.map((f) => f.error))].join(' ');
  if (!r.sent) throw new ApiError(`Not sent. ${why}`, 502);
  const missed = r.failed.flatMap((f) => f.to);
  return `Sent to ${people(to(messages) - missed.length)}. Not sent to ${missed.slice(0, 5).join(', ')}${missed.length > 5 ? '…' : ''}: ${why}`;
}
