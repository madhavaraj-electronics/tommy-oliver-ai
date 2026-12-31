import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Loader2, Zap } from 'lucide-react';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ProjectsProvider } from '@/context/ProjectsContext';
import { WorkspaceProvider } from '@/context/WorkspaceContext';
import { AccountModal } from '@/components/auth/AccountModal';
import { AppShell } from '@/components/layout/AppShell';
import { AuthPage } from '@/pages/AuthPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { ProjectsPage } from '@/pages/ProjectsPage';
import { TasksPage } from '@/pages/TasksPage';
import { PlannerPage } from '@/pages/PlannerPage';
import { CalendarPage } from '@/pages/CalendarPage';
import { PersonalLifePage } from '@/pages/PersonalLifePage';
import { GoalsHabitsPage } from '@/pages/GoalsHabitsPage';
import { NotesPage } from '@/pages/NotesPage';
import { AssistantPage } from '@/pages/AssistantPage';
import { AnalyticsPage } from '@/pages/AnalyticsPage';
import { SettingsPage } from '@/pages/SettingsPage';

function AuthenticatedApp() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-navy-deep px-4">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent/15 text-accent shadow-glow">
          <Zap size={28} />
        </span>
        <p className="mt-5 flex items-center gap-2 text-sm text-ink-muted">
          <Loader2 size={15} className="animate-spin text-accent" />
          Restoring your session…
        </p>
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  return (
    <ProjectsProvider key={user.id}>
      <WorkspaceProvider key={user.id}>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<DashboardPage />} />
            <Route path="/projects" element={<ProjectsPage />} />
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/planner" element={<PlannerPage />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/personal" element={<PersonalLifePage />} />
            <Route path="/goals" element={<GoalsHabitsPage />} />
            <Route path="/notes" element={<NotesPage />} />
            <Route path="/assistant" element={<AssistantPage />} />
            <Route path="/analytics" element={<AnalyticsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<DashboardPage />} />
          </Route>
        </Routes>
        <AccountModal />
      </WorkspaceProvider>
    </ProjectsProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AuthenticatedApp />
      </AuthProvider>
    </BrowserRouter>
  );
}
