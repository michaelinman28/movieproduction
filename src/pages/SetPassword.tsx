import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { ThemeSwitch } from '../components/ThemeSwitch';
import { PasswordField } from '../components/PasswordField';

/** Shown when a reset link signs someone in, until they choose a new password. */
export function SetPassword() {
  const { clearRecovery } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    if (password !== confirm) { setMessage({ kind: 'error', text: 'Those passwords don\'t match.' }); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) { setMessage({ kind: 'error', text: error.message }); return; }
    clearRecovery();
  }

  async function cancel() {
    setBusy(true);
    await supabase.auth.signOut();
    clearRecovery();
    setBusy(false);
  }

  return (
    <main className="relative grid flex-1 place-items-center p-4">
      <div className="absolute top-2 right-2"><ThemeSwitch /></div>
      <form className="card w-full max-w-sm" onSubmit={submit}>
        <h1>Movie Production</h1>
        <p className="text-muted">Choose a new password</p>
        <p className="hint m-0">This replaces the password on your account.</p>
        <label className="label">
          New password
          <PasswordField value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" />
        </label>
        <label className="label">
          Confirm new password
          <PasswordField value={confirm} onChange={(e) => setConfirm(e.target.value)} required minLength={8} autoComplete="new-password" />
        </label>
        {message && <p className={message.kind === 'error' ? 'error' : 'notice'}>{message.text}</p>}
        <button type="submit" className="btn sm:w-full" disabled={busy}>
          {busy ? 'Please wait…' : 'Save password'}
        </button>
        <button type="button" className="btn-link justify-center" disabled={busy} onClick={() => void cancel()}>
          Back to sign in
        </button>
      </form>
    </main>
  );
}
