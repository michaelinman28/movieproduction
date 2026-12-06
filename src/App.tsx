import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { supabaseConfigured } from './lib/supabase';
import { SignIn } from './pages/SignIn';
import { SetPassword } from './pages/SetPassword';
import { Home } from './pages/Home';
import { CompanyPage } from './pages/CompanyPage';
import { CompanyShell } from './pages/CompanyShell';
import { ProjectLayout } from './pages/project/ProjectLayout';
import { ProjectJournal } from './pages/project/ProjectJournal';
import { ProjectNotes } from './pages/project/ProjectNotes';
import { ProjectLocationsPage, ProjectOverview, ProjectTasks } from './pages/project/ProjectOverview';
import { ProjectTeam } from './pages/project/ProjectTeam';
import { ProjectScenes } from './pages/project/ProjectScenes';
import { ProjectCharacters } from './pages/project/ProjectCharacters';
import { ProjectElements } from './pages/project/ProjectElements';
import { ProjectBreakdown } from './pages/project/ProjectBreakdown';
import { ProjectScript } from './pages/project/ProjectScript';
import { ProjectBudget } from './pages/project/ProjectBudget';
import { ProjectSpending } from './pages/project/ProjectSpending';
import { ProjectMoneyIn } from './pages/project/ProjectMoneyIn';
import { ProjectShootDays, ShootDayPage } from './pages/project/ProjectShootDays';
import { ProjectStripboard } from './pages/project/ProjectStripboard';
import { CallSheetLatest } from './pages/project/CallSheetLatest';
import { CallSheetPage } from './pages/project/CallSheetPage';
import { ProfilePage } from './pages/ProfilePage';
import { RolesPage } from './pages/RolesPage';
import { TaskSettingsPage } from './pages/TaskSettingsPage';
import { VendorsPage } from './pages/VendorsPage';
import { ActivityPage } from './pages/ActivityPage';
import { ProjectActivity } from './pages/project/ProjectActivity';
import { SheetLinkPage } from './pages/SheetLinkPage';
import { SharedSheetPage } from './pages/SharedSheetPage';
import { AppShell } from './components/shell/AppShell';
import { PageFab } from './components/shell/PageFab';
import { AlertsPage } from './pages/AlertsPage';
import { PinnedAction } from './components/PinnedAction';
import { FormScroller } from './components/FormScroller';
import { ScrollToTop } from './components/ScrollToTop';
import { UnsavedGuard } from './components/UnsavedGuard';
import { PreviewBanner } from './components/PreviewBanner';
import { SaveStatus } from './components/SaveStatus';
import { BackLink, LinkOutTracker } from './components/BackLink';

// The Help pages load only when someone opens them.
const HelpApp = lazy(() => import('./help/HelpApp'));

/** The path inside the app, without the base the site is served under. */
const appPath = () => window.location.pathname.slice(import.meta.env.BASE_URL.replace(/\/$/, '').length);

/** Help (/help and its pages) is public: it opens with or without signing in. */
const isHelp = () => /^\/help(\/|$)/.test(appPath());

/** Call sheet links open on their own page, with no sign-in: personal (/sheet/:token) or shared (/call-sheet/:token). */
function sheetToken() {
  const m = appPath().match(/^\/(sheet|call-sheet)\/([0-9a-f-]{36})\/?$/i);
  return m ? { shared: m[1].toLowerCase() === 'call-sheet', token: m[2] } : null;
}

export function App() {
  const { session, loading, recovery } = useAuth();
  const token = sheetToken();

  if (!supabaseConfigured)
    return (
      <main className="grid flex-1 place-items-center p-4">
        <div className="card w-full max-w-sm">
          <h1>Setup needed</h1>
          <p>Copy <code>.env.example</code> to <code>.env.local</code> and add your Supabase URL and publishable key.</p>
        </div>
      </main>
    );
  if (token) return token.shared ? <SharedSheetPage token={token.token} /> : <SheetLinkPage token={token.token} />;
  if (isHelp())
    return (
      <Suspense fallback={<main className="grid flex-1 place-items-center p-4"><p className="text-muted">Loading help…</p></main>}>
        <HelpApp signedIn={!!session} />
      </Suspense>
    );
  if (loading) return <main className="grid flex-1 place-items-center p-4"><p className="text-muted">Loading…</p></main>;
  if (!session) return <><PreviewBanner /><SignIn /></>;
  // A reset link signs them in. They choose a new password before the rest of the app opens.
  if (recovery) return <><PreviewBanner /><SetPassword /></>;

  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <PreviewBanner />
      <AppShell email={session.user.email}>
      <PinnedAction />
      <FormScroller />
      <ScrollToTop />
      <UnsavedGuard />
      <SaveStatus />
      <LinkOutTracker />
      <main className="mx-auto w-full max-w-screen-2xl px-4 py-5 rail:px-6 nav:px-8 md:py-7">
        <BackLink />
        <Routes>
          <Route path="/companies/:companyId" element={<CompanyShell />}>
            <Route index element={<CompanyPage />} />
            <Route path="roles" element={<RolesPage />} />
            <Route path="task-settings" element={<TaskSettingsPage />} />
            <Route path="vendors" element={<VendorsPage />} />
            <Route path="activity" element={<ActivityPage />} />
            <Route path="activity/setup" element={<ActivityPage setup />} />
          </Route>
          <Route path="/projects/:projectId" element={<ProjectLayout />}>
            <Route index element={<ProjectOverview />} />
            <Route path="tasks" element={<ProjectTasks />} />
            <Route path="scenes" element={<ProjectScenes />} />
            <Route path="characters" element={<ProjectCharacters />} />
            <Route path="script" element={<ProjectScript />} />
            <Route path="script/setup" element={<ProjectScript setup />} />
            <Route path="breakdown" element={<ProjectBreakdown />} />
            <Route path="elements" element={<ProjectElements />} />
            <Route path="elements/setup" element={<ProjectElements setup />} />
            <Route path="stripboard" element={<ProjectStripboard />} />
            <Route path="call-sheet" element={<CallSheetLatest />} />
            <Route path="shoot-days" element={<ProjectShootDays />} />
            <Route path="shoot-days/:dayId" element={<CallSheetPage />} />
            <Route path="shoot-day/:dayId" element={<ShootDayPage />} />
            <Route path="locations" element={<ProjectLocationsPage />} />
            <Route path="team" element={<ProjectTeam />} />
            <Route path="team/setup" element={<ProjectTeam setup />} />
            <Route path="notes" element={<ProjectNotes />} />
            <Route path="journal" element={<ProjectJournal />} />
            <Route path="budget" element={<ProjectBudget />} />
            <Route path="budget/setup" element={<ProjectBudget mode="setup" />} />
            <Route path="budget/top-sheet" element={<ProjectBudget mode="top" />} />
            <Route path="cost-report" element={<ProjectBudget mode="cost" />} />
            <Route path="spending" element={<ProjectSpending />} />
            <Route path="money-in" element={<ProjectMoneyIn />} />
            <Route path="activity" element={<ProjectActivity />} />
            <Route path="activity/setup" element={<ProjectActivity setup />} />
          </Route>
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/alerts" element={<AlertsPage />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </main>
      <PageFab />
      </AppShell>
    </BrowserRouter>
  );
}
