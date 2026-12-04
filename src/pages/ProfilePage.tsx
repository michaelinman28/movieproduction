import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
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
      .then((p) => { setForm({ full_name: p.full_name ?? '', nickname: p.nickname ?? '', phone: p.phone ?? '' }); setEmail(p.email ?? ''); setAlertEmails(p.email_alerts ?? true); })
      .catch((e) => setMessage({ kind: 'error', text: errorText(e) }))
      .finally(() => setLoaded(true));
  }, []);

  // Alert emails: one checkbox, saved as soon as it's ticked or unticked.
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
      <h1>Your profile</h1>
      <form className="card w-full max-w-xl" onSubmit={save}>
        <label className="label">Full name<input className="field" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} required autoComplete="name" /></label>
        <label className="label">Nickname<input className="field" value={form.nickname} maxLength={60} onChange={(e) => setForm({ ...form, nickname: e.target.value })} autoComplete="nickname" placeholder="Optional" /></label>
        <label className="label">Email<input className="field" value={email} disabled /></label>
        <label className="label">Phone number<input className="field" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} onBlur={() => setForm((f) => ({ ...f, phone: formatPhone(f.phone) }))} autoComplete="tel" placeholder="Optional, e.g. 404-555-0123" /></label>
        <p className="hint">Your name, email and phone are visible to people in the companies you belong to.</p>
        {message && <p className={message.kind === 'error' ? 'error' : 'notice'}>{message.text}</p>}
        <div><button type="submit" className="btn">Save profile</button></div>
      </form>
      <Section id="profile.alertEmails" title="Alert emails" summary={alertEmails ? 'On' : 'Off'}>
        <div className="card flex w-full max-w-xl flex-col gap-2">
          <label className="check">
            <input type="checkbox" checked={alertEmails} onChange={(e) => changeAlertEmails(e.target.checked)} />
            Email me my alerts
          </label>
          <p className="hint m-0">Tasks given to you, @ mentions, journal entries shared with you, and expense and budget alerts. They come to {email || 'your email'} a few minutes after they happen, gathered into one email, and still show under the bell. Alerts you've already read aren't emailed.</p>
          {alertNote && <p className={`${alertNote.kind === 'error' ? 'error' : 'notice'} m-0`}>{alertNote.text}</p>}
        </div>
      </Section>
      <Section id="profile.email" title="Sign-in email">
      <form className="card w-full max-w-xl" onSubmit={changeEmail}>
        <p className="hint m-0">Only you can change this. We send a link to confirm the new address first.</p>
        <label className="label">New email<input className="field" type="email" value={newEmail} required autoComplete="email" onChange={(e) => setNewEmail(e.target.value)} /></label>
        {emailMessage && <p className={emailMessage.kind === 'error' ? 'error' : 'notice'}>{emailMessage.text}</p>}
        <div><button type="submit" className="btn btn-secondary">Send confirmation</button></div>
      </form>
      </Section>
      <Section id="profile.password" title="Password">
        <form className="card w-full max-w-xl" onSubmit={changePassword}>
          <p className="hint m-0">Choose a new password for this account. If you can't sign in, use Forgot password on the sign-in page.</p>
          <label className="label">New password<PasswordField value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required minLength={8} autoComplete="new-password" /></label>
          <label className="label">Confirm new password<PasswordField value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required minLength={8} autoComplete="new-password" /></label>
          {passwordMessage && <p className={passwordMessage.kind === 'error' ? 'error' : 'notice'}>{passwordMessage.text}</p>}
          <div><button type="submit" className="btn btn-secondary">Save password</button></div>
        </form>
      </Section>
      {me && <div className="card w-full max-w-xl"><PersonContacts userId={me} name="you" canEdit /></div>}
    </section>
  );
}
