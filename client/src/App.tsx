import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { getSupportAccess, roleHome, type Role } from './api';
import { useAuth } from './auth';
import { AppShell } from './components/Layout';
import { PageLoading } from './components/ui';
import { LoginPage, ForgotPasswordPage, ResetPasswordPage } from './pages/AuthPages';
import { AccountPage, NotificationsPage } from './pages/AccountPages';
import { PlatformAudit, PlatformOverview, PlatformSchools, PlatformSettings, PlatformSupport } from './pages/PlatformPages';
import { AdminOverview } from './pages/AdminDashboard';
import { StudentsPage } from './pages/StudentsPage';
import { ParentsPage, TeachersPage } from './pages/PeoplePages';
import { AttendancePage, ClassesPage, TimetablePage } from './pages/AcademicsPages';
import { ResultsPage } from './pages/ResultsPage';
import { FinancePage } from './pages/FinancePage';
import { AnnouncementsPage, DocumentsPage, SchoolSettingsPage } from './pages/EngagementPages';
import { ParentPortal, StudentPortal, TeacherOverview } from './pages/PortalPages';

function Protected({ roles, children }: { roles?: Role[]; children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <PageLoading />;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to={roleHome(user.role)} replace />;
  if (user.role === 'PLATFORM_ADMIN' && roles?.includes('SCHOOL_ADMIN') && !getSupportAccess()) return <Navigate to="/platform" replace />;
  return <>{children}</>;
}

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return <PageLoading />;
  return <Navigate to={user ? roleHome(user.role) : '/login'} replace />;
}

const STUDENT_ROLES: Role[] = ['STUDENT'];
const PARENT_ROLES: Role[] = ['PARENT'];

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/" element={<HomeRedirect />} />

      <Route element={<Protected><AppShell /></Protected>}>
        <Route path="/account" element={<AccountPage />} />
        <Route path="/notifications" element={<Protected roles={['SCHOOL_ADMIN', 'TEACHER', 'PARENT', 'STUDENT']}><NotificationsPage /></Protected>} />
      </Route>

      <Route path="/platform" element={<Protected roles={['PLATFORM_ADMIN']}><AppShell /></Protected>}>
        <Route index element={<PlatformOverview />} />
        <Route path="schools" element={<PlatformSchools />} />
        <Route path="support" element={<PlatformSupport />} />
        <Route path="audit" element={<PlatformAudit />} />
        <Route path="settings" element={<PlatformSettings />} />
      </Route>

      <Route path="/admin" element={<Protected roles={['SCHOOL_ADMIN', 'PLATFORM_ADMIN']}><AppShell /></Protected>}>
        <Route index element={<AdminOverview />} />
        <Route path="students" element={<StudentsPage />} />
        <Route path="teachers" element={<TeachersPage />} />
        <Route path="parents" element={<ParentsPage />} />
        <Route path="classes" element={<ClassesPage />} />
        <Route path="attendance" element={<AttendancePage />} />
        <Route path="results" element={<ResultsPage />} />
        <Route path="timetable" element={<TimetablePage />} />
        <Route path="finance" element={<FinancePage />} />
        <Route path="announcements" element={<AnnouncementsPage />} />
        <Route path="documents" element={<DocumentsPage />} />
        <Route path="settings" element={<SchoolSettingsPage />} />
      </Route>

      <Route path="/teacher" element={<Protected roles={['TEACHER']}><AppShell /></Protected>}>
        <Route index element={<TeacherOverview />} />
        <Route path="students" element={<StudentsPage />} />
        <Route path="attendance" element={<AttendancePage />} />
        <Route path="results" element={<ResultsPage />} />
        <Route path="timetable" element={<TimetablePage />} />
        <Route path="announcements" element={<AnnouncementsPage />} />
      </Route>

      <Route path="/parent" element={<Protected roles={PARENT_ROLES}><AppShell /></Protected>}>
        <Route index element={<ParentPortal section="home" />} />
        <Route path="results" element={<ParentPortal section="results" />} />
        <Route path="attendance" element={<ParentPortal section="attendance" />} />
        <Route path="fees" element={<ParentPortal section="fees" />} />
        <Route path="announcements" element={<ParentPortal section="announcements" />} />
      </Route>

      <Route path="/student" element={<Protected roles={STUDENT_ROLES}><AppShell /></Protected>}>
        <Route index element={<StudentPortal section="home" />} />
        <Route path="results" element={<StudentPortal section="results" />} />
        <Route path="timetable" element={<StudentPortal section="timetable" />} />
        <Route path="attendance" element={<StudentPortal section="attendance" />} />
        <Route path="announcements" element={<StudentPortal section="announcements" />} />
      </Route>

      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  );
}
