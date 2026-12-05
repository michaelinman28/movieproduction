import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { displayName, errorText } from '../lib/format';
import { copyInvite, inviteBody, inviteMailto, inviteSubject, type InviteInfo } from '../lib/invite';
import { sendFromApp, useEmailOn } from '../lib/email';

// The signed-in person's name, to sign the invite with (fetched once).
let me: Promise<string> | null = null;
const myName = () => (me ??= api.me().then((p) => displayName(p)).catch(() => ''));

/**
 * For someone added without an account: says so, and offers to send them an invite
 * (from the app, or from your own email app when the app can't send email), or copy it
 * to send another way.
 */
export function InviteButtons({ info, sentFor }: { info: Omit<InviteInfo, 'from'>; /** The company or project it's sent for (its send-as name and reply-to). */ sentFor: { company_id?: string; project_id?: string } }) {
  const [from, setFrom] = useState('');
  const [copied, setCopied] = useState<boolean | null>(null);
  const emailOn = useEmailOn();
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { let live = true; myName().then((n) => { if (live) setFrom(n); }); return () => { live = false; }; }, []);
  const full: InviteInfo = { ...info, from: from || undefined };

  async function sendInvite() {
    setSending(true); setResult(null); setCopied(null);
    try {
      await sendFromApp([{ to: [full.email], subject: inviteSubject(full), text: inviteBody(full) }], sentFor);
      setResult({ ok: true, text: `Invite sent to ${full.email}.` });
    } catch (e) { setResult({ ok: false, text: errorText(e) }); }
    setSending(false);
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line bg-accent-soft p-3">
      <p className="m-0 text-sm">
        <strong>{info.name || info.email}</strong> doesn't have an account yet. They join automatically when they sign up with <strong>{info.email}</strong>. Until then you can still give them tasks.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        {emailOn
          ? <button type="button" className="btn" disabled={sending} onClick={sendInvite}>Send invite</button>
          : <a className="btn no-underline" href={inviteMailto(full)}>Email invite</a>}
        <button type="button" className="btn btn-secondary" onClick={async () => { setResult(null); setCopied(await copyInvite(full)); }}>Copy invite</button>
        {emailOn && <a className="btn-link min-h-11 self-center text-sm" href={inviteMailto(full)}>Open in my email app</a>}
      </div>
      {result && <p className={`${result.ok ? 'notice' : 'error'} m-0`}>{result.text}</p>}
      {copied === true && <p className="hint m-0">Invite copied. Paste it into a text, chat or email.</p>}
      {copied === false && <p className="error m-0">Your browser didn't allow copying. Use {emailOn ? 'Send invite' : 'Email invite'} instead.</p>}
    </div>
  );
}

/**
 * Team's "Invite all not joined": one invite each, from the app, to everyone on the project
 * who hasn't signed up yet. Shown to admins while the app can send email.
 */
export function InviteAllButton({ people, company, project, sentFor }: {
  people: { name: string; email: string }[]; company: string; project?: string; sentFor: { company_id?: string; project_id?: string };
}) {
  const emailOn = useEmailOn();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const to = people.filter((p) => p.email);
  if (!emailOn || !to.length) return null;
  async function send() {
    if (!window.confirm(`Send an invite to ${to.length} ${to.length === 1 ? 'person' : 'people'} who haven't joined yet?`)) return;
    setBusy(true); setNote(null);
    try {
      const from = await myName();
      await sendFromApp(to.map((p) => {
        const info: InviteInfo = { name: p.name, email: p.email, company, project, from: from || undefined };
        return { to: [p.email], subject: inviteSubject(info), text: inviteBody(info) };
      }), sentFor);
      setNote({ ok: true, text: `Invites sent to ${to.length} ${to.length === 1 ? 'person' : 'people'}.` });
    } catch (e) { setNote({ ok: false, text: errorText(e) }); }
    setBusy(false);
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn btn-secondary !w-auto" onClick={send} disabled={busy} title="Email an invite to everyone on the project who hasn't signed up yet">
        {busy ? 'Sending…' : `Invite all not joined (${to.length})`}
      </button>
      {note && <span className={note.ok ? 'notice' : 'error'}>{note.text}</span>}
    </span>
  );
}
