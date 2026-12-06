import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { displayName, errorText } from '../lib/format';
import { copyInvite, inviteBody, inviteMailto, inviteSubject, type InviteInfo } from '../lib/invite';
import { sendFromApp, useEmailOn } from '../lib/email';
import { Icon } from './Icon';

// The signed-in person's name, to sign the invite with (fetched once).
let me: Promise<string> | null = null;
const myName = () => (me ??= api.me().then((p) => displayName(p)).catch(() => ''));

/** Records that an invite was just sent (Team then shows them as Invited, with the date). */
async function markInvited(ids: (string | undefined)[]) {
  await Promise.all(ids.filter((id): id is string => !!id).map((id) => api.updatePerson(id, { invited: true }).catch(() => undefined)));
}

/**
 * For someone added without an account: says so (or when they were last invited), and
 * offers to send them an invite (from the app, or from your own email app when the app
 * can't send email), or copy it to send another way.
 */
export function InviteButtons({ info, sentFor, userId, invitedAt, onInvited }: {
  info: Omit<InviteInfo, 'from'>;
  /** The company or project it's sent for (its send-as name and reply-to). */
  sentFor: { company_id?: string; project_id?: string };
  /** Their profile, to record that an invite was sent. */
  userId?: string;
  /** When they were last sent one. */
  invitedAt?: string | null;
  onInvited?: () => void;
}) {
  const [from, setFrom] = useState('');
  const [copied, setCopied] = useState<boolean | null>(null);
  const emailOn = useEmailOn();
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { let live = true; myName().then((n) => { if (live) setFrom(n); }); return () => { live = false; }; }, []);
  const full: InviteInfo = { ...info, from: from || undefined };
  const sent = async () => { await markInvited([userId]); onInvited?.(); };

  async function sendInvite() {
    setSending(true); setResult(null); setCopied(null);
    try {
      await sendFromApp([{ to: [full.email], subject: inviteSubject(full), text: inviteBody(full) }], sentFor);
      setResult({ ok: true, text: `Invite sent to ${full.email}.` });
      await sent();
    } catch (e) { setResult({ ok: false, text: errorText(e) }); }
    setSending(false);
  }

  const when = invitedAt ? new Date(invitedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
  return (
    <div className="invite-card">
      <div className="flex min-w-0 items-start gap-3">
        <Icon name="mail" />
        <p className="m-0 min-w-0 flex-1 text-sm">
          {when
            ? <>Invited {when}; not signed in yet. They join automatically when they sign up with <strong>{info.email}</strong>.</>
            : <>Added without a login. They join automatically when they sign up with <strong>{info.email}</strong>. Until then you can still give them tasks.</>}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {emailOn
          ? <button type="button" className="btn !w-auto" disabled={sending} onClick={sendInvite}><Icon name="send" size={18} />{sending ? 'Sending…' : when ? 'Send again' : 'Invite'}</button>
          : <a className="btn !w-auto no-underline" href={inviteMailto(full)} onClick={() => void sent()}><Icon name="send" size={18} />Email invite</a>}
        <button type="button" className="btn-link min-h-11 px-2" onClick={async () => { setResult(null); setCopied(await copyInvite(full)); }}>Copy invite</button>
        {emailOn && <a className="btn-link min-h-11 px-2 text-sm" href={inviteMailto(full)} onClick={() => void sent()}>Open in my email app</a>}
      </div>
      {result && <p className={`${result.ok ? 'notice' : 'error'} m-0`}>{result.text}</p>}
      {copied === true && <p className="hint m-0">Invite copied. Paste it into a text, chat or email.</p>}
      {copied === false && <p className="error m-0">Your browser didn't allow copying. Use {emailOn ? 'Invite' : 'Email invite'} instead.</p>}
    </div>
  );
}

/**
 * Team's "Invite all not joined": one invite each, from the app, to everyone on the project
 * who hasn't signed up yet. Shown to admins while the app can send email.
 */
export function InviteAllButton({ people, company, project, sentFor, onInvited }: {
  people: { id?: string; name: string; email: string }[]; company: string; project?: string; sentFor: { company_id?: string; project_id?: string }; onInvited?: () => void;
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
      await markInvited(to.map((p) => p.id));
      onInvited?.();
    } catch (e) { setNote({ ok: false, text: errorText(e) }); }
    setBusy(false);
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn btn-secondary gap-2 !w-auto" onClick={send} disabled={busy} title="Email an invite to everyone on the project who hasn't signed up yet">
        <Icon name="send" size={18} />{busy ? 'Sending…' : 'Invite all not joined'}
      </button>
      {note && <span className={note.ok ? 'notice' : 'error'}>{note.text}</span>}
    </span>
  );
}
