import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { CallSheetDocument, type SheetData, type SheetLinks } from '../../components/CallSheetDocument';
import { ownSheet, useSheetMode } from '../../components/SheetViewSwitch';
import { itemPath } from '../../lib/links';
import { openSection, Section } from '../../components/Section';
import { Menu, MenuDivider, MenuItem } from '../../components/Menu';
import { PrintButtons } from '../../components/PrintButtons';
import { api, type CallSheet, type ShootDay } from '../../lib/api';
import { createPortal } from 'react-dom';
import { Icon } from '../../components/Icon';
import { Segmented } from '../../components/Segmented';
import { usePageHead, usePageTitle } from '../../lib/pageHead';
import { useAuth } from '../../lib/auth';
import { callSheetMailto, copyCallSheet, personalEmails, personalLink, personalMailto, personalSms, sharedLink, sharedMailto, sharedSms } from '../../lib/callSheet';
import { sendFromApp, useEmailOn } from '../../lib/email';
import { displayName, errorText, shortDate } from '../../lib/format';
import { callStatus } from './ProjectShootDays';
import { useProject } from './ProjectLayout';

/**
 * A shoot day's call sheet, built from the day: times, weather, locations, the day's
 * scenes and breaks, cast and crew with their own calls, notes, and the next day.
 * Crew send it (a new version); everyone called sees their own call at the top and
 * confirms. Each person also has a private, view-only link to the sheet (Personal
 * links). Print gives the same design laid out for paper.
 *
 * Cast only see just their own call ("My call"; the API gives them nothing else).
 * Crew see the full sheet. People who are both switch between the two (useSheetMode).
 */
export function CallSheetPage() {
  const { dayId = '' } = useParams();
  const { project, projectId, roles } = useProject();
  const { session } = useAuth();
  const me = session?.user.id;
  const [mode, setMode] = useSheetMode(project.view);
  // Full, Cast and Crew views of the whole sheet, or My call.
  const [part, setPart] = useState<'full' | 'cast' | 'crew'>('full');
  const view = mode === 'mine' ? 'mine' : part;
  const chooseView = (v: 'full' | 'cast' | 'crew' | 'mine') => {
    if (v === 'mine') { setMode('mine'); return; }
    setPart(v);
    setMode('full');
  };
  const head = usePageHead();
  // The days before and after, for the Day ‹ › links.
  const [allDays, setAllDays] = useState<ShootDay[]>([]);
  useEffect(() => { api.shootDays(projectId).then(setAllDays, () => undefined); }, [projectId]);
  const [sheet, setSheet] = useState<CallSheet | null>(null);
  const [roster, setRoster] = useState<{ name: string; cast_number: number | null }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [justSent, setJustSent] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  // The app emails each person their own link when it sends a version (if it can send email).
  const emailOn = useEmailOn();
  const [emailWithSend, setEmailWithSend] = useState(true);

  usePageTitle(sheet ? `Call sheet · Day ${sheet.day.day_number}` : null);
  const load = useCallback(async () => {
    try { setSheet(await api.callSheet(dayId)); } catch (e) { setError(errorText(e)); }
  }, [dayId]);
  useEffect(() => { api.characters(projectId).then((rows) => setRoster(rows.map((c) => ({ name: c.name, cast_number: c.cast_number })))).catch(() => undefined); }, [projectId]);
  useEffect(() => { load(); }, [load]);
  // Each opening of the call sheet page goes in the activity log.
  useEffect(() => { api.openedCallSheet(dayId).catch(() => undefined); }, [dayId]);

  const mine = sheet?.calls.find((c) => c.user_id === me) ?? null;
  // Opening a sent sheet you're called on counts as viewing it.
  useEffect(() => {
    if (sheet && mine && sheet.day.version && mine.viewed_version !== sheet.day.version) api.viewedCallSheet(dayId).then(load).catch(() => undefined);
  }, [sheet, mine, dayId, load]);

  const text = { projectName: project.name, url: window.location.href };

  async function send() {
    if (!sheet) return;
    const next = sheet.day.version + 1;
    if (sheet.day.version && !window.confirm(`Send version ${next}? Everyone called will be asked to confirm again.`)) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      await api.sendCallSheet(dayId);
      const fresh = await api.callSheet(dayId);
      setSheet(fresh);
      setJustSent(true);
      if (emailOn && emailWithSend && personalEmails(fresh, text).length) {
        try {
          setNotice(`Version ${next} is ready. ${await sendFromApp(personalEmails(fresh, text), { project_id: projectId })} Each email has the person's own link.`);
        } catch (e) { setNotice(`Version ${next} is ready.`); setError(`The emails didn't go: ${errorText(e)} Try Email everyone again, or copy the message.`); }
      } else {
        setNotice(`Version ${next} is ready. Now let people know: email everyone, or copy the message to send another way.`);
      }
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  /** Emails everyone (or one person) their own link from the app. */
  async function emailLinks(only?: string) {
    if (!sheet) return;
    setBusy(true); setError(null); setNotice(null);
    try { setNotice(await sendFromApp(personalEmails(sheet, text, only), { project_id: projectId })); } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  async function confirm() {
    setBusy(true); setError(null);
    try { await api.confirmCallSheet(dayId); await load(); setNotice('Thanks, you\'re confirmed for this version.'); } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  const data = useMemo<SheetData | null>(() => sheet && {
    project: { name: project.name, company_name: project.company.name },
    day: sheet.day, locations: sheet.locations, items: sheet.items, scenes: sheet.scenes, calls: sheet.calls,
    roles: roles.map((r) => ({ id: r.id, name: r.name, department: r.department, sort_order: r.sort_order })),
    next_day: sheet.next_day, elements: sheet.elements ?? [],
  }, [sheet, project, roles]);

  async function copyLink(userId: string, token: string) {
    try { await navigator.clipboard.writeText(personalLink(token)); setCopiedLink(userId); } catch { setCopiedLink(null); setError('Your browser didn\'t allow copying. Open the link and copy it from the address bar.'); }
  }

  /** Turn the shared link on or off, make a new one, or show or hide phones; then reload the sheet. */
  async function share(b: { enabled: boolean; new_link?: boolean; phones?: boolean }, note: string | null) {
    setSharing(true); setError(null); setShareNote(null);
    try {
      const r = await api.shareCallSheet(dayId, b);
      setSheet((s) => (s ? { ...s, day: { ...s.day, ...r } } : s));
      setShareNote(note);
    } catch (e) { setError(errorText(e)); }
    setSharing(false);
  }

  async function copyShared(token: string) {
    try { await navigator.clipboard.writeText(sharedLink(token)); setShareNote('Link copied. Paste it into a text, chat or email.'); } catch { setError('Your browser didn\'t allow copying. Open the link and copy it from the address bar.'); }
  }

  const links: SheetLinks | undefined = sheet ? {
    scene: (id) => itemPath.scene(projectId, id),
    person: (userId) => itemPath.teamMember(projectId, userId),
    locations: sheet.day.location_ids.map((id) => itemPath.location(projectId, id)),
    location: (id) => itemPath.location(projectId, id),
    nextDay: sheet.next_day ? itemPath.callSheet(projectId, sheet.next_day.day.id) : null,
    element: (id) => itemPath.element(projectId, id),
  } : undefined;

  const shown = data && mode === 'mine' ? ownSheet(data, me) : data;
  const openSend = () => {
    openSection('callSheet.sendShare');
    window.setTimeout(() => document.getElementById('callSheet-send')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  // Send on a shoot day's page (?send=1): open Send and share and bring it into view, once the sheet shows.
  const [sendParams] = useSearchParams();
  const wantSend = sendParams.get('send') === '1';
  const sheetShown = !!sheet;
  useEffect(() => {
    if (!wantSend || !sheetShown) return;
    openSection('callSheet.sendShare');
    const t = window.setTimeout(() => document.querySelector('[aria-label="Send and share"], #callSheet-send')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    return () => window.clearTimeout(t);
  }, [wantSend, sheetShown]);
  if (error && !sheet) return <p className="error">{error} <Link to={`/projects/${projectId}/shoot-days`}>Back to shoot days</Link></p>;
  if (!sheet) return <p className="text-muted">Loading…</p>;
  const { day } = sheet;
  const sorted = [...allDays].sort((a, b) => a.shoot_date.localeCompare(b.shoot_date));
  const at = sorted.findIndex((d) => d.id === day.id);
  const days = { prev: at > 0 ? sorted[at - 1] : null, next: at >= 0 && at < sorted.length - 1 ? sorted[at + 1] : null };
  const people = [...sheet.calls].sort((a, b) => displayName(a.profile).localeCompare(displayName(b.profile)));

  return (
    <div className="call-sheet cs-shared flex flex-col gap-4" data-page-label={`Day ${day.day_number} call sheet`}>
      {head?.slot && createPortal(<span>{shortDate(day.shoot_date)}{day.version ? ` · version ${day.version} sent to ${day.called} · ${day.confirmed} confirmed` : ' · not sent yet'}</span>, head.slot)}
      {head?.actionsSlot && createPortal(
        <div className="no-print flex w-full flex-col items-center gap-2 rail:w-auto rail:items-end">
          <Segmented label="Call sheet view" value={view} onChange={chooseView}
            options={[
              ...(project.view !== 'cast' ? [{ value: 'full' as const, label: 'Full' }, { value: 'cast' as const, label: 'Cast' }, { value: 'crew' as const, label: 'Crew' }] : []),
              ...(project.view !== 'crew' ? [{ value: 'mine' as const, label: 'My call' }] : []),
            ]} />
          <nav className="flex gap-4 text-sm" aria-label="Other days">
            {days.prev ? <Link to={itemPath.callSheet(projectId, days.prev.id)} className="inline-flex min-h-11 items-center gap-1"><Icon name="chevron_left" size={18} />Day {days.prev.day_number}</Link> : <span className="inline-flex min-h-11 items-center gap-1 text-muted"><Icon name="chevron_left" size={18} />Previous day</span>}
            {days.next ? <Link to={itemPath.callSheet(projectId, days.next.id)} className="inline-flex min-h-11 items-center gap-1">Day {days.next.day_number}<Icon name="chevron_right" size={18} /></Link> : <span className="inline-flex min-h-11 items-center gap-1 text-muted">Next day<Icon name="chevron_right" size={18} /></span>}
          </nav>
        </div>, head.actionsSlot)}
      {mode === 'full' && (
        <div className="no-print flex flex-wrap items-center gap-2">
          <button type="button" className="btn gap-2 !w-auto" onClick={openSend}><Icon name="send" size={18} />{day.version ? 'Send update' : 'Send'}</button>
          {day.share_token
            ? <button type="button" className="btn btn-tonal gap-2 !w-auto" onClick={() => copyShared(day.share_token!)}><Icon name="link" size={18} />Copy share link</button>
            : <button type="button" className="btn btn-tonal gap-2 !w-auto" onClick={openSend} title="Turn on the shared link under Send and share"><Icon name="link" size={18} />Shared link</button>}
          <PrintButtons layout={project.call_sheet_layout} className="btn-link min-h-11 underline" />
          <Link to={itemPath.shootDayPage(projectId, day.id)} className="btn-link min-h-11 underline" title="Change this day's details, schedule and calls">Edit day ›</Link>
          {shareNote && <span className="hint">{shareNote}</span>}
        </div>
      )}

      {mine && day.version > 0 && (
        <div className="no-print flex flex-col gap-2 rounded-lg border border-line bg-surface p-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="m-0">You're called on this day. Version {day.version} was sent{day.sent_at ? ` ${new Date(day.sent_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : ''}.</p>
          {mine.confirmed_version === day.version
            ? <span className="font-semibold text-accent-strong">Confirmed version {day.version}</span>
            : <button className="btn" disabled={busy} onClick={confirm}>Confirm I got it</button>}
        </div>
      )}

      {mode === 'mine' && (
        <div className="no-print flex flex-col gap-1">
          <span className="flex flex-wrap gap-x-4"><PrintButtons layout={project.call_sheet_layout} className="btn-link min-h-11 underline" /></span>
          {project.view === 'both' && <p className="hint m-0">Showing only your own call. Choose Full to see everyone and to send or share the sheet.</p>}
        </div>
      )}

      {mode === 'full' && (
        // Sending and sharing in one compact panel. Once a version is sent it starts folded (its
        // summary says how many confirmed), so the sheet itself comes first.
        <div className="no-print" id="callSheet-send">
          <Section id="callSheet.sendShare" title="Send and share" defaultCollapsed={day.version > 0}
            summary={day.version ? `Version ${day.version} sent, ${day.confirmed} of ${day.called} confirmed` : 'Not sent yet'}
            bodyClassName="flex flex-col gap-4">
            <div className="flex flex-col gap-2" data-pin-scope>
              <p className="m-0 text-sm">
                {day.version
                  ? <>Version {day.version} was sent {day.sent_at ? new Date(day.sent_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : ''}. Changes to the day reach people when you send a new version.</>
                  : <>Check the sheet below, then send it. Everyone called is asked to confirm.</>}
              </p>
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <button className="btn" data-pin disabled={busy || !sheet.calls.length} onClick={send}>Send version {day.version + 1}</button>
                {day.version > 0 && (emailOn
                  ? <button type="button" className="btn btn-secondary" disabled={busy || !sheet.calls.some((c) => c.profile.email)} onClick={() => emailLinks()}
                      title="Emails each person called their own link to this version, from the app">Email everyone again</button>
                  : <a className={`btn no-underline ${justSent ? '' : 'btn-secondary'}`} href={callSheetMailto(sheet, text)}
                      title="Opens your email app with everyone called in Bcc and a link to this page (they sign in to read it)">Email everyone</a>)}
                {day.version > 0 && <button type="button" className="btn btn-secondary" onClick={async () => setCopied(await copyCallSheet(sheet, text))}>Copy message</button>}
                <span className="sm:ml-auto"><PrintButtons layout={project.call_sheet_layout} className="btn-link min-h-11 underline" /></span>
              </div>
              {emailOn && sheet.calls.length > 0 && (
                <label className="check text-sm">
                  <input type="checkbox" checked={emailWithSend} onChange={(e) => setEmailWithSend(e.target.checked)} />
                  When I send a version, email each person their own link
                </label>
              )}
              {emailOn && day.version > 0 && (
                <p className="hint m-0">Emails come from the app's address under your name, and replies come to you (or to your company's reply-to address). Or <a href={callSheetMailto(sheet, text)}>open it in your own email app</a>.</p>
              )}
              {!sheet.calls.length && <p className="hint m-0">Call people on the day first (Shoot days page).</p>}
              {copied === true && <p className="hint m-0">Copied. Paste it into a text, chat or email.</p>}
              {copied === false && <p className="error m-0">Your browser didn't allow copying. Use Email everyone instead.</p>}
              {notice && <p className="notice m-0">{notice}</p>}
              {error && <p className="error m-0">{error}</p>}
            </div>

            {day.version > 0 ? (
              <>
                <Section id="callSheet.shared" level="h4" title="Shared link" summary={day.share_token ? (day.share_phones || project.call_sheet_phones ? 'On, with phones' : 'On') : 'Off'}>
                  <div className="flex flex-col gap-2">
                    <p className="hint m-0">One view-only page of the whole sheet for anyone you send it to, with no sign-in. It never shows emails, and always shows the latest version sent. It stops working a week after the shoot day, or if whoever turned it on leaves the crew.</p>
                    {day.share_token ? (
                      <>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <input className="field text-sm" readOnly value={sharedLink(day.share_token)} aria-label="Shared call sheet link" onFocus={(e) => e.currentTarget.select()} />
                          <div className="flex gap-2">
                            <button type="button" className="btn btn-secondary flex-1 sm:w-auto" onClick={() => copyShared(day.share_token!)}>Copy link</button>
                            <Menu label="Share the shared link" buttonClass="btn btn-secondary gap-2" button={<>Share <span aria-hidden="true">▾</span></>}>
                              <a role="menuitem" className="menu-item" href={sharedLink(day.share_token)} target="_blank" rel="noreferrer">Open</a>
                              <a role="menuitem" className="menu-item" href={sharedMailto(sheet, day.share_token, text)}>Email</a>
                              <a role="menuitem" className="menu-item" href={sharedSms(sheet, day.share_token, text)}>Text</a>
                              <MenuDivider />
                              <MenuItem hint="The current link stops working" disabled={sharing}
                                onSelect={() => { if (window.confirm('Make a new link? The current link stops working for everyone who has it.')) share({ enabled: true, new_link: true }, 'New link made. The old one no longer works.'); }}>Make a new link</MenuItem>
                              <MenuItem danger disabled={sharing}
                                onSelect={() => { if (window.confirm('Turn off the shared link? It stops working for everyone who has it.')) share({ enabled: false }, 'The shared link is off.'); }}>Turn off</MenuItem>
                            </Menu>
                          </div>
                        </div>
                        {/* The project's "Show phone numbers on all call sheets" covers the shared link too. */}
                        {project.call_sheet_phones ? (
                          <p className="hint m-0">Phone numbers show on the shared page: this project shows them on all call sheets (Edit project on the Overview).</p>
                        ) : (
                          <label className="flex min-h-11 items-center gap-2">
                            <input type="checkbox" checked={day.share_phones} disabled={sharing}
                              onChange={(e) => share({ enabled: true, phones: e.target.checked }, e.target.checked ? 'Phone numbers now show on the shared page.' : 'Phone numbers are now hidden on the shared page.')} />
                            <span>Show phone numbers (cast, crew and each location's on-site contact)</span>
                          </label>
                        )}
                      </>
                    ) : (
                      <button type="button" className="btn btn-secondary sm:w-auto sm:self-start" disabled={sharing} onClick={() => share({ enabled: true }, 'The shared link is on. Copy it, or email or text it.')}>Turn on shared link</button>
                    )}
                    {shareNote && <p className="notice m-0">{shareNote}</p>}
                  </div>
                </Section>

                <Section id="callSheet.links" level="h4" title="Personal links" summary={`${people.length} people`}>
                  <p className="hint m-0">Each person's own view-only page, with their call at the top and Confirm, and no sign-in. Send it only to that person. Opening it counts as viewed. It stops working a week after the shoot day.</p>
                  <ul className="m-0 flex list-none flex-col p-0">
                    {people.map((c) => (
                      <li key={c.user_id} className="flex items-center gap-3 border-b border-line py-1.5 last:border-b-0">
                        <div className="min-w-0 flex-1">
                          <p className="m-0 font-medium"><Link to={itemPath.teamMember(projectId, c.user_id)} title={`Open ${displayName(c.profile)} on the Team page`}>{displayName(c.profile)}</Link></p>
                          <p className="m-0 text-sm text-muted">{callStatus(day, c)}{copiedLink === c.user_id ? ' · Link copied' : ''}</p>
                        </div>
                        <Menu label={`Share ${displayName(c.profile)}'s link`} buttonClass="btn btn-secondary w-auto gap-2" button={<>Share <span aria-hidden="true">▾</span></>}>
                          <a role="menuitem" className="menu-item" href={personalLink(c.link_token)} target="_blank" rel="noreferrer">Open their page</a>
                          <MenuItem onSelect={() => copyLink(c.user_id, c.link_token)}>Copy link</MenuItem>
                          {c.profile.email && emailOn && <MenuItem disabled={busy} hint={c.profile.email} onSelect={() => emailLinks(c.user_id)}>Email it</MenuItem>}
                          {c.profile.email && <a role="menuitem" className="menu-item" href={personalMailto(sheet, c, text)}>{emailOn ? 'Email from my email app' : 'Email it'}<span className="block text-xs text-muted">{c.profile.email}</span></a>}
                          {c.profile.phone && <a role="menuitem" className="menu-item" href={personalSms(sheet, c, text)}>Text it<span className="block text-xs text-muted">{c.profile.phone}</span></a>}
                        </Menu>
                      </li>
                    ))}
                  </ul>
                </Section>
              </>
            ) : <p className="hint m-0">Once it's sent, you can also share one link to the whole sheet, or each person's own link.</p>}
          </Section>
        </div>
      )}

      {shown && <CallSheetDocument sheet={shown} me={mode === 'mine' ? me : null} own={mode === 'mine'} only={view === 'cast' || view === 'crew' ? view : undefined} contacts={sheet.calls} phones={Boolean(project.call_sheet_phones)} sectionPrefix="callSheet" layout={project.call_sheet_layout} printYou={false} status={(id) => { const c = sheet.calls.find((x) => x.user_id === id); return c ? callStatus(day, c) : ''; }}
        versionNote={day.version ? `Version ${day.version}` : 'Draft, not sent'} links={links} roster={roster} />}
    </div>
  );
}
