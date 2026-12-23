import { useState, type FormEvent } from 'react';
import { authRedirect, supabase } from '../lib/supabase';
import { emailProblem, formatPhone, phoneOrThrow } from '../lib/contact';
import { ThemeSwitch } from '../components/ThemeSwitch';
import { Icon } from '../components/Icon';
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
  // After sign-up, the page swaps to a "Check your email" screen naming where the link went.
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resend, setResend] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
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
    if (error) setMessage({ kind: 'error', text: /invalid login credentials/i.test(error.message) ? 'Email or password is incorrect.' : error.message });
    else if (mode === 'sign-up' && !data.session) {
      setSentTo(email.trim());
      setResend(null);
      window.scrollTo(0, 0);
    }
  }

  async function resendConfirmation() {
    if (!sentTo) return;
    setBusy(true);
    setResend(null);
    const { error } = await supabase.auth.resend({ type: 'signup', email: sentTo, options: { emailRedirectTo: authRedirect() } });
    setBusy(false);
    setResend(error ? { kind: 'error', text: error.message } : { kind: 'info', text: 'Sent again. It can take a minute to arrive.' });
  }

  if (sentTo) {
    return (
      <main className="signin relative flex-1">
        <SignInArt />
        <div className="signin-side relative grid place-items-center p-4">
        <div className="absolute top-2 right-2"><ThemeSwitch /></div>
        <section className="card w-full max-w-sm" aria-live="polite">
          <h1>Check your email</h1>
          <p>
            Your account is created. We sent a confirmation link to <strong className="break-all">{sentTo}</strong>.
            Tap the link in that email, then sign in.
          </p>
          <p className="hint m-0">Not there after a few minutes? Look in Spam, Promotions or All Mail.</p>
          {resend && <p className={resend.kind === 'error' ? 'error' : 'notice'}>{resend.text}</p>}
          <button type="button" className="btn sm:w-full" onClick={() => { setSentTo(null); setMode('sign-in'); setMessage(null); setPassword(''); }}>
            Go to sign in
          </button>
          <button type="button" className="btn-link justify-center" disabled={busy} onClick={resendConfirmation}>
            {busy ? 'Please wait…' : 'Send the email again'}
          </button>
          <button type="button" className="btn-link justify-center" onClick={() => { setSentTo(null); setResend(null); }}>
            Wrong email? Go back
          </button>
        </section>
        </div>
      </main>
    );
  }

  return (
    <main className="signin relative flex-1">
      <SignInArt />
      <div className="signin-side relative grid place-items-center p-4">
      <div className="absolute top-2 right-2"><ThemeSwitch /></div>
      <form className="card w-full max-w-sm" onSubmit={submit}>
        <p className="m-0 flex items-center gap-3 text-lg font-semibold"><span className="brand-tile"><Icon name="movie" fill size={24} /></span>Movie Production</p>
        <h1>{mode === 'sign-in' ? 'Sign in' : mode === 'forgot' ? 'Reset your password' : 'Create an account'}</h1>
        <p className="text-muted">Run your production in one place.</p>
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
          <button type="button" className="btn-link justify-center" onClick={() => { setMode('forgot'); setMessage(null); setPassword(''); }}>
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
          onClick={() => { setMode(mode === 'sign-in' ? 'sign-up' : 'sign-in'); setMessage(null); setPassword(''); }}
        >
          {mode === 'sign-in' ? 'New here? Create an account' : mode === 'forgot' ? 'Back to sign in' : 'Already have an account? Sign in'}
        </button>
        <a href={helpUrl(invite ? 'getting-started/joining-a-production' : '')} target="_blank" rel="noopener" className="btn-link justify-center text-sm">
          {invite ? 'How joining a production works' : 'See how Movie Production works'}
        </a>
      </form>
      </div>
    </main>
  );
}

/** The sign-in page's picture (laptops and iPads in landscape): scene strips on a stripboard. */
function SignInArt() {
  const strips: [string, string, string][] = [
    ['1', 'EXT. BACKYARD', 'var(--color-strip-ext-day)'], ['2', 'EXT. HOLLOW CREEK TRAILHEAD', 'var(--color-strip-ext-day)'],
    ['3', "INT. MARK'S TRUCK", 'var(--color-strip-int-day)'], ['4', 'EXT. PINE RIDGE TRAIL', 'var(--color-strip-ext-day)'],
    ['5', 'EXT. CREEK CROSSING', 'var(--color-strip-ext-day)'], ['6', 'EXT. RANGER STATION', 'var(--color-strip-dusk)'],
  ];
  return (
    <div className="signin-art" aria-hidden="true">
      <div className="strips">
        {strips.map(([n, t, c]) => <div key={n} style={{ background: c }}><b>{n}</b>{t}</div>)}
      </div>
    </div>
  );
}
