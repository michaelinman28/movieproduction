import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

/** Set while a reset link is bringing someone back, until they choose a new password. */
const RECOVERY_KEY = 'mp-password-recovery';

let urlAuthError: string | null = null;

/** Read the reset link (or its error) before the auth client clears the address bar. */
function captureAuthUrl() {
  if (typeof window === 'undefined') return;
  const hash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : '';
  const params = new URLSearchParams(hash);
  const search = new URLSearchParams(window.location.search);
  const desc = params.get('error_description') || search.get('error_description');
  if (desc) urlAuthError = desc;
  if (params.get('type') === 'recovery' || search.get('type') === 'recovery') sessionStorage.setItem(RECOVERY_KEY, '1');
}

captureAuthUrl();

/** The error from an expired or already-used email link, if the address bar had one. */
export function authUrlError() {
  return urlAuthError;
}

function recoveryPending() {
  return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(RECOVERY_KEY) === '1';
}

interface AuthState {
  session: Session | null;
  loading: boolean;
  /** A password-reset link signed them in, and they still need to choose a new password. */
  recovery: boolean;
  clearRecovery: () => void;
}

const AuthContext = createContext<AuthState>({
  session: null, loading: true, recovery: false, clearRecovery: () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Omit<AuthState, 'clearRecovery'>>({
    session: null, loading: true, recovery: recoveryPending(),
  });

  const clearRecovery = useCallback(() => {
    sessionStorage.removeItem(RECOVERY_KEY);
    setState((s) => ({ ...s, recovery: false }));
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      // A reset link that didn't sign them in (expired, already used) must not stick.
      if (!data.session) sessionStorage.removeItem(RECOVERY_KEY);
      setState((s) => ({
        session: data.session,
        loading: false,
        recovery: !!data.session && (s.recovery || recoveryPending()),
      }));
    });
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') sessionStorage.setItem(RECOVERY_KEY, '1');
      if (event === 'SIGNED_OUT') sessionStorage.removeItem(RECOVERY_KEY);
      setState({
        session,
        loading: false,
        recovery: event === 'SIGNED_OUT' ? false : recoveryPending() || event === 'PASSWORD_RECOVERY',
      });
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return <AuthContext.Provider value={{ ...state, clearRecovery }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
