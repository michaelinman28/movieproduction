import { useState, type FormEvent } from 'react';
import { authRedirect, supabase } from '../lib/supabase';
import { emailProblem, formatPhone, phoneOrThrow } from '../lib/contact';
import { ThemeSwitch } from '../components/ThemeSwitch';
import { helpUrl } from '../components/HelpLink';
import { PasswordField } from '../components/PasswordField';
import { readInvite } from '../lib/invite';
import { authUrlError } from '../lib/auth';

export function SignIn() {
  // An invite link opens sign-up with their name and email filled in.
  const [invite] = useState(() => readInvite());
  const [mode, setMode] = useState<'sign-in' | 'sign-up' | 'forgot'>(invite ? 'sign-up' : 'sign-in');
  const [fullName, setFullName] = useState(invite?.name ?? '');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState(invite?.email ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(() => {
    const text = authUrlError();
    return text ? { kind: 'error', text } : null;
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    let cleanPhone: string | null = null;
    if (mode !== 'sign-in') {
      const problem = emailProblem(email);
      if (problem) { setMessage({ kind: 'error', text: problem }); return; }
      if (mode === 'sign-up') {
        try { cleanPhone = phoneOrThrow(phone); } catch (err) { setMessage({ kind: 'error', text: (err as Error).message }); return; }
      }
    }
    setBusy(true);
    if (mode === 'forgot') {
      const sent = { kind: 'info' as const, text: 'If an account uses that email, we sent a link to choose a new password.' };
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: authRedirect() });
      setBusy(false);
      // A missing account gets the same message, so the page doesn't reveal who has signed up.
      // A real failure (the mailer, a redirect the project doesn't allow) is shown.
      const missing = error && /user|not found|signups not allowed/i.test(error.message);
      setMessage(error && !missing ? { kind: 'error', text: error.message } : sent);
      return;
    }
    const { data, error } =
      mode === 'sign-in'
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password, options: {
              data: { full_name: fullName.trim(), phone: cleanPhone ?? '' },
              // Send the confirmation link back to wherever the app is running.
              emailRedirectTo: authRedirect(),
            } });
    setBusy(false);
    if (error) setMessage({ kind: 'error', text: error.message });
    else if (mode === 'sign-up' && !data.session)
      setMessage({ kind: 'info', text: 'Check your email to confirm your account, then sign in.' });
  }

  return (
    <main className="relative grid flex-1 place-items-center p-4">
      <div className="absolute top-2 right-2"><ThemeSwitch /></div>
      <form className="card w-full max-w-sm" onSubmit={submit}>
        <h1>Movie Production</h1>
        <p className="text-muted">
          {mode === 'sign-in' ? 'Sign in to your account' : mode === 'forgot' ? 'Reset your password' : 'Create an account'}
        </p>
        {invite && mode === 'sign-up' && (
          <p className="notice">You've been invited{invite.company ? ` to ${invite.company}` : ''}. Create your account with {invite.email || 'the email the invite was sent to'} and you'll be in as soon as you confirm it. Already have an account with that email? Sign in instead.</p>
        )}
        {mode === 'sign-up' && (
          <label className="label">
            Full name
            <input className="field" value={fullName} onChange={(e) => setFullName(e.target.value)} required autoComplete="name" />
          </label>
        )}
        {mode === 'sign-up' && (
          <label className="label">
            Phone number <span className="text-muted">(optional)</span>
            <input className="field" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={() => setPhone(formatPhone(phone))} autoComplete="tel" placeholder="e.g. 404-555-0123" />
          </label>
        )}
        <label className="label">
          Email
          <input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </label>
        {mode !== 'forgot' && (
          <label className="label">
            Password
            <PasswordField
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={mode === 'sign-in' ? undefined : 8}
              autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
            />
          </label>
        )}
        {mode === 'sign-in' && (
          <button type="button" className="btn-link justify-center" onClick={() => { setMode('forgot'); setMessage(null); }}>
            Forgot password?
          </button>
        )}
        {mode === 'forgot' && <p className="hint m-0">We'll email you a link to choose a new one.</p>}
        {message && <p className={message.kind === 'error' ? 'error' : 'notice'}>{message.text}</p>}
        <button type="submit" className="btn sm:w-full" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'sign-in' ? 'Sign in' : mode === 'forgot' ? 'Send reset link' : 'Create account'}
        </button>
        <button
          type="button"
          className="btn-link justify-center"
          onClick={() => { setMode(mode === 'sign-in' ? 'sign-up' : 'sign-in'); setMessage(null); }}
        >
          {mode === 'sign-in' ? 'New here? Create an account' : mode === 'forgot' ? 'Back to sign in' : 'Already have an account? Sign in'}
        </button>
        <a href={helpUrl(invite ? 'getting-started/joining-a-production' : '')} target="_blank" rel="noopener" className="btn-link justify-center text-sm">
          {invite ? 'How joining a production works' : 'See how Movie Production works'}
        </a>
      </form>
    </main>
  );
}
