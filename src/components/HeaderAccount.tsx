import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, DATA_CHANGED } from '../lib/api';
import { supabase } from '../lib/supabase';
import { useTheme } from '../lib/theme';
import { Menu, MenuDivider, MenuItem } from './Menu';

/**
 * The header's account menu: a person icon and your name (your nickname if you have one;
 * on phones just the icon). It opens Your profile, the light/dark switch and Sign out,
 * so the header stays on one line on a phone and Sign out is never tapped by mistake.
 */
export function HeaderAccount({ email }: { email: string | undefined }) {
  const [name, setName] = useState('');
  const { theme, setChoice } = useTheme();
  const dark = theme === 'dark';
  useEffect(() => {
    let live = true;
    const load = () => api.me().then((p) => { if (live) setName(p.nickname?.trim() || p.full_name?.trim() || ''); }).catch(() => {});
    load();
    // A change on the Profile page shows here straight away (other saves don't reload it).
    const onChange = (e: Event) => { if (String((e as CustomEvent).detail ?? '').startsWith('/me')) load(); };
    window.addEventListener(DATA_CHANGED, onChange);
    return () => { live = false; window.removeEventListener(DATA_CHANGED, onChange); };
  }, []);
  const shown = name || email || 'Account';
  return (
    <Menu label={`Your account: ${shown}`} title="Your account"
      buttonClass="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 text-sm text-fg hover:bg-accent-soft"
      button={<>
        <svg viewBox="0 0 24 24" className="size-5 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21a8 8 0 0 1 16 0" />
        </svg>
        {/* Phones show just the icon; there isn't room for a name beside the title. */}
        <span className="hidden max-w-56 truncate sm:inline">{shown}</span>
        <span aria-hidden="true" className="hidden text-xs text-muted sm:inline">▾</span>
      </>}>
      <div className="px-4 pt-2 pb-1">
        <p className="truncate font-semibold">{name || 'Your account'}</p>
        {email && <p className="truncate text-sm text-muted">{email}</p>}
      </div>
      <MenuDivider />
      <Link to="/profile" role="menuitem" className="menu-item">Your profile</Link>
      <Link to="/alerts" role="menuitem" className="menu-item">Alerts</Link>
      <MenuItem onSelect={() => setChoice(dark ? 'light' : 'dark')}>{dark ? 'Switch to light mode' : 'Switch to dark mode'}</MenuItem>
      <MenuDivider />
      <MenuItem onSelect={() => supabase.auth.signOut()}>Sign out</MenuItem>
    </Menu>
  );
}
