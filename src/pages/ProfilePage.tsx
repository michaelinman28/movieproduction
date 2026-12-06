import { Avatar } from '../components/Avatar';
import { useEffect, useState, type FormEvent } from 'react';
import { api, type AlertGroup } from '../lib/api';
import { useTheme } from '../lib/theme';
import { Segmented } from '../components/Segmented';
import { emailProblem, formatPhone, phoneOrThrow } from '../lib/contact';
import { authRedirect, supabase } from '../lib/supabase';
import { PasswordField } from '../components/PasswordField';
import { useAuth } from '../lib/auth';
import { PersonContacts } from '../components/PersonContacts';
import { Section } from '../components/Section';
import { errorText } from '../lib/format';

export function ProfilePage() {
  const [form, setForm] = useState({ full_name: '', nickname: '', phone: '' });
  const [email, setEmail] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const me = useAuth().session?.user.id ?? '';
  // Changing your sign-in email: only you can, and the new address must be confirmed.
  const [newEmail, setNewEmail] = useState('');
  const [emailMessage, setEmailMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordMessage, setPasswordMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setPasswordMessage(null);
    if (newPassword !== confirmPassword) { setPasswordMessage({ kind: 'error', text: 'Those passwords don\'t match.' }); return; }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) { setPasswordMessage({ kind: 'error', text: error.message }); return; }
    setNewPassword('');
    setConfirmPassword('');
    setPasswordMessage({ kind: 'info', text: 'Password saved. Use it the next time you sign in.' });
  }
  async function changeEmail(e: FormEvent) {
    e.preventDefault();
    const address = newEmail.trim().toLowerCase();
    if (!address || address === email.toLowerCase()) return;
    const problem = emailProblem(address);
    if (problem) { setEmailMessage({ kind: 'error', text: problem }); return; }
    setEmailMessage(null);
    const { error } = await supabase.auth.updateUser({ email: address }, { emailRedirectTo: authRedirect() });
    if (error) { setEmailMessage({ kind: 'error', text: error.message }); return; }
    setNewEmail('');
    setEmailMessage({ kind: 'info', text: `Check ${address} (and your current inbox) for a confirmation link. Your email changes once you confirm it.` });
  }

  useEffect(() => {
    api.me()
      .then((p) => { setForm({ full_name: p.full_name ?? '', nickname: p.nickname ?? '', phone: p.phone ?? '' }); setEmail(p.email ?? ''); setAlertEmails(p.email_alerts ?? true); setMutes(p.alert_mutes ?? []); })
      .catch((e) => setMessage({ kind: 'error', text: errorText(e) }))
      .finally(() => setLoaded(true));
  }, []);

  // Which kinds of alert reach you: switches, saved as soon as they're flipped.
  const [mutes, setMutes] = useState<AlertGroup[]>([]);
  async function changeMute(g: AlertGroup, on: boolean) {
    const next = on ? mutes.filter((m) => m !== g) : [...mutes, g];
    setMutes(next); setAlertNote(null);
    try { await api.updateMe({ alert_mutes: next }); } catch (err) { setMutes(mutes); setAlertNote({ kind: 'error', text: errorText(err) }); }
  }
  const { choice, setChoice } = useTheme();
  const [showPassword, setShowPassword] = useState(false);
  const initials = (form.full_name || email).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');

  // Alert emails: one switch, saved as soon as it's flipped.
  const [alertEmails, setAlertEmails] = useState(true);
  const [alertNote, setAlertNote] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  async function changeAlertEmails(on: boolean) {
    setAlertEmails(on); setAlertNote(null);
    try {
      await api.updateMe({ email_alerts: on });
      setAlertNote({ kind: 'info', text: on ? 'Your alerts will also come by email.' : 'Alert emails are off. Your alerts still show under the bell.' });
    } catch (err) { setAlertEmails(!on); setAlertNote({ kind: 'error', text: errorText(err) }); }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    try {
      const phone = phoneOrThrow(form.phone);
      await api.updateMe({ full_name: form.full_name.trim(), nickname: form.nickname.trim() || null, phone });
      setForm((f) => ({ ...f, phone: phone ?? '' }));
      setMessage({ kind: 'info', text: 'Profile saved.' });
    } catch (err) { setMessage({ kind: 'error', text: errorText(err) }); }
  }

  if (!loaded) return <p className="text-muted">Loading…</p>;
  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1>Your profile</h1>
        <p className="page-sub">How the team sees and reaches you</p>
      </div>
      <div className="stack-heads grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <div className="card flex flex-col gap-3">
          <Section id="profile.about" title="About you" summary="Name, nickname and phone">
            <form className="flex flex-col gap-3" onSubmit={save}>
              <div className="flex items-center gap-3">
                <Avatar id={me || null} name={initials} className="avatar-lg" />
                <span className="text-sm text-muted">People see this face beside your name. The app draws one for everyone; it stays the same everywhere.</span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="label">Full name<input className="field" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} required autoComplete="name" /></label>
                <label className="label">Nickname<input className="field" value={form.nickname} maxLength={60} onChange={(e) => setForm({ ...form, nickname: e.target.value })} autoComplete="nickname" placeholder="Optional" /></label>
              </div>
              <label className="label">Phone number<input className="field" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} onBlur={() => setForm((f) => ({ ...f, phone: formatPhone(f.phone) }))} autoComplete="tel" placeholder="Optional, e.g. 404-555-0123" /></label>
              <p className="hint m-0">Your name, email and phone are visible to people in the companies you belong to.</p>
              {message && <p className={message.kind === 'error' ? 'error' : 'notice'}>{message.text}</p>}
              <div className="flex justify-end"><button type="submit" className="btn sm:w-auto">Save profile</button></div>
            </form>
          </Section>
        </div>
        <div className="card flex flex-col gap-3">
          <Section id="profile.signin" title="Sign-in" summary="Email and password">
            <div className="flex flex-col gap-3">
              <form className="flex flex-col gap-3" onSubmit={changeEmail}>
                <label className="label">Sign-in email<input className="field" value={email} disabled /></label>
                <label className="label">New email<input className="field" type="email" value={newEmail} required autoComplete="email" onChange={(e) => setNewEmail(e.target.value)} /></label>
                <p className="hint m-0">Only you can change this. We'll email the new address to confirm it first.</p>
                {emailMessage && <p className={emailMessage.kind === 'error' ? 'error' : 'notice'}>{emailMessage.text}</p>}
                <div><button type="submit" className="btn btn-secondary sm:w-auto">Send confirmation</button></div>
              </form>
              {!showPassword ? (
                <div><button type="button" className="btn btn-secondary sm:w-auto" onClick={() => setShowPassword(true)}>Change password</button></div>
              ) : (
                <form className="flex flex-col gap-3 border-t border-line pt-3" onSubmit={changePassword}>
                  <p className="hint m-0">Choose a new password for this account. If you can't sign in, use Forgot password on the sign-in page.</p>
                  <label className="label">New password<PasswordField value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required minLength={8} autoComplete="new-password" /></label>
                  <label className="label">Confirm new password<PasswordField value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required minLength={8} autoComplete="new-password" /></label>
                  {passwordMessage && <p className={passwordMessage.kind === 'error' ? 'error' : 'notice'}>{passwordMessage.text}</p>}
                  <div className="flex gap-2"><button type="submit" className="btn sm:w-auto">Save password</button><button type="button" className="btn btn-secondary sm:w-auto" onClick={() => setShowPassword(false)}>Cancel</button></div>
                </form>
              )}
            </div>
          </Section>
        </div>
        <div className="card flex flex-col gap-3">
          <Section id="profile.alerts" title="Alerts" summary="What reaches you, and how">
            <div className="flex flex-col">
              {ALERT_GROUPS.map(([g, label, sub]) => (
                <Switch key={g} label={label} sub={sub} on={!mutes.includes(g)} onChange={(on) => changeMute(g, on)} />
              ))}
              <Switch label="Email me too" sub={`Your alerts also come to ${email || 'your email'} a few minutes after they happen, gathered into one email. Alerts you've already read aren't emailed.`}
                on={alertEmails} onChange={changeAlertEmails} />
              {alertNote && <p className={`${alertNote.kind === 'error' ? 'error' : 'notice'} m-0 mt-2`}>{alertNote.text}</p>}
            </div>
          </Section>
        </div>
        <div className="card flex flex-col gap-3">
          <Section id="profile.appearance" title="Appearance" summary="Light or dark">
            <Segmented label="Appearance" value={choice} onChange={setChoice} className="self-start"
              options={[{ value: 'light', label: 'Light', icon: 'light_mode' }, { value: 'dark', label: 'Dark', icon: 'dark_mode' }, { value: 'system', label: 'Device' }]} />
            <p className="hint mt-2">Device follows your iPad's or phone's own setting.</p>
          </Section>
        </div>
        {me && <div className="card lg:col-span-2"><PersonContacts userId={me} name="you" canEdit /></div>}
      </div>
    </section>
  );
}

const ALERT_GROUPS: [AlertGroup, string, string][] = [
  ['mentioned', 'Mentions', 'When someone @mentions you in a note or the journal'],
  ['task_assigned', 'Tasks given to you', 'When someone assigns you a task'],
  ['journal_shared', 'Journal entries shared with you', 'When someone shares a private entry with you'],
  ['call_reminder', 'Call reminders', 'When someone asks you to confirm your call'],
  ['expenses', 'Expenses', 'Expenses waiting for your approval, and yours approved, rejected or paid'],
  ['budget', 'Budget alerts', 'Accounts reaching the warning or over-budget level, or projected over'],
];

/** A Material switch row: a label (and a line under it) and the switch, saved when flipped. */
function Switch({ label, sub, on, onChange }: { label: string; sub?: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="switch-row">
      <span className="t"><b>{label}</b>{sub && <small>{sub}</small>}</span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span className="sw" aria-hidden="true" />
    </label>
  );
}
