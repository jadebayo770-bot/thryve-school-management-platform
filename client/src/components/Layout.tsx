import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity, Bell, BookOpen, Building2, CalendarCheck, CalendarDays, ClipboardCheck, FileBarChart2, FolderOpen,
  GraduationCap, HeartHandshake, LayoutDashboard, LifeBuoy, LogOut, Megaphone, Menu, ReceiptText, ScrollText,
  Settings, ShieldCheck, UserCircle, Users, Wallet, X, type LucideIcon,
} from 'lucide-react';
import { api, getSupportAccess, initials, setSupportAccess, type Role } from '../api';
import { useAuth } from '../auth';
import { Avatar } from './ui';

interface NavItem { to: string; label: string; icon: LucideIcon; end?: boolean; section?: string }

const NAV: Record<Role, NavItem[]> = {
  PLATFORM_ADMIN: [
    { to: '/platform', label: 'Overview', icon: LayoutDashboard, end: true, section: 'Platform' },
    { to: '/platform/schools', label: 'Schools', icon: Building2 },
    { to: '/platform/support', label: 'Support', icon: LifeBuoy },
    { to: '/platform/audit', label: 'Audit logs', icon: ScrollText, section: 'Governance' },
    { to: '/platform/settings', label: 'Platform settings', icon: Settings },
    { to: '/account', label: 'My account', icon: UserCircle },
  ],
  SCHOOL_ADMIN: [
    { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true, section: 'School' },
    { to: '/admin/students', label: 'Students', icon: GraduationCap },
    { to: '/admin/teachers', label: 'Teachers', icon: Users },
    { to: '/admin/parents', label: 'Parents', icon: HeartHandshake },
    { to: '/admin/classes', label: 'Classes & subjects', icon: BookOpen, section: 'Academics' },
    { to: '/admin/attendance', label: 'Attendance', icon: CalendarCheck },
    { to: '/admin/results', label: 'Results', icon: FileBarChart2 },
    { to: '/admin/timetable', label: 'Timetable', icon: CalendarDays },
    { to: '/admin/finance', label: 'Finance', icon: Wallet, section: 'Operations' },
    { to: '/admin/announcements', label: 'Announcements', icon: Megaphone },
    { to: '/admin/documents', label: 'Documents', icon: FolderOpen },
    { to: '/admin/settings', label: 'School settings', icon: Settings },
  ],
  TEACHER: [
    { to: '/teacher', label: 'Overview', icon: LayoutDashboard, end: true, section: 'My teaching' },
    { to: '/teacher/students', label: 'My students', icon: GraduationCap },
    { to: '/teacher/attendance', label: 'Attendance', icon: ClipboardCheck },
    { to: '/teacher/results', label: 'Results entry', icon: FileBarChart2 },
    { to: '/teacher/timetable', label: 'My timetable', icon: CalendarDays },
    { to: '/teacher/announcements', label: 'Announcements', icon: Megaphone },
    { to: '/account', label: 'My account', icon: UserCircle, section: 'Account' },
  ],
  PARENT: [
    { to: '/parent', label: 'Home', icon: LayoutDashboard, end: true },
    { to: '/parent/results', label: 'Results', icon: FileBarChart2 },
    { to: '/parent/attendance', label: 'Attendance', icon: CalendarCheck },
    { to: '/parent/fees', label: 'Fees', icon: ReceiptText },
    { to: '/parent/announcements', label: 'News', icon: Megaphone },
  ],
  STUDENT: [
    { to: '/student', label: 'Home', icon: LayoutDashboard, end: true },
    { to: '/student/results', label: 'Results', icon: FileBarChart2 },
    { to: '/student/timetable', label: 'Timetable', icon: CalendarDays },
    { to: '/student/attendance', label: 'Attendance', icon: CalendarCheck },
    { to: '/student/announcements', label: 'News', icon: Megaphone },
  ],
};

const ROLE_LABEL: Record<Role, string> = {
  PLATFORM_ADMIN: 'Thryve platform administrator',
  SCHOOL_ADMIN: 'School administrator',
  TEACHER: 'Teacher',
  PARENT: 'Parent',
  STUDENT: 'Student',
};

function BrandMark({ light = false }: { light?: boolean }) {
  return (
    <div className={`brand ${light ? 'brand-light' : ''}`}>
      <span className="brand-mark"><span /></span>
      <span className="brand-text"><strong>THRYVE</strong><small>School Platform</small></span>
    </div>
  );
}

export function AppShell() {
  const { user, school, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!user || user.role === 'PLATFORM_ADMIN') return;
    let active = true;
    api<{ unread: number }>('/notifications?unread=true')
      .then((data) => { if (active) setUnread(data.unread ?? 0); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [user, location.pathname]);

  if (!user) return null;
  const supportMode = user.role === 'PLATFORM_ADMIN' && location.pathname.startsWith('/admin');
  const effectiveRole: Role = supportMode ? 'SCHOOL_ADMIN' : user.role;
  const items = NAV[effectiveRole];
  const roleLabel = supportMode ? 'Support session (audited)' : ROLE_LABEL[effectiveRole];
  const portal = effectiveRole === 'PARENT' || effectiveRole === 'STUDENT';
  const platform = user.role === 'PLATFORM_ADMIN' && !supportMode;

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  if (portal) {
    return (
      <div className={`portal-shell portal-${user.role.toLowerCase()}`}>
        <header className="portal-top">
          <div className="portal-brand">
            <BrandMark />
            <span className="portal-divider" />
            <div className="portal-school">
              {school?.logoUrl ? <img src={school.logoUrl} alt="" /> : <span className="school-mini" style={{ background: school?.primaryColor ?? '#0E1F33' }}>{initials(school?.name?.split(' ')[0], school?.name?.split(' ')[1])}</span>}
              <div><strong>{school?.name ?? 'School'}</strong><small>{user.role === 'PARENT' ? 'Family portal' : 'Student portal'}</small></div>
            </div>
          </div>
          <nav className="portal-nav" aria-label="Portal navigation">
            {items.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => (isActive ? 'active' : '')}>
                <item.icon size={17} /><span>{item.label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="portal-actions">
            <NavLink to="/notifications" className="icon-btn" aria-label="Notifications">
              <Bell size={19} />{unread > 0 && <span className="bell-dot">{unread > 9 ? '9+' : unread}</span>}
            </NavLink>
            <NavLink to="/account" className="portal-user" aria-label="My account">
              <span className="portal-avatar">{initials(user.firstName, user.lastName)}</span>
              <span className="portal-user-name">{user.firstName}</span>
            </NavLink>
            <button className="icon-btn" onClick={handleLogout} aria-label="Sign out" title="Sign out"><LogOut size={18} /></button>
          </div>
        </header>
        <main className="portal-main"><Outlet /></main>
        <nav className="portal-bottom" aria-label="Mobile portal navigation">
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => (isActive ? 'active' : '')}>
              <item.icon size={20} /><span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
      </div>
    );
  }

  let lastSection = '';
  return (
    <div className={`app-shell ${platform ? 'shell-platform' : user.role === 'TEACHER' ? 'shell-teacher' : 'shell-admin'}`}>
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="sidebar-head">
          <BrandMark light={platform} />
          <button className="icon-btn sidebar-close" onClick={() => setOpen(false)} aria-label="Close menu"><X size={18} /></button>
        </div>
        {!platform && school && (
          <div className="sidebar-school">
            {school.logoUrl ? <img src={school.logoUrl} alt="" /> : <span className="school-mini" style={{ background: school.primaryColor ?? '#0E1F33' }}>{initials(school.name.split(' ')[0], school.name.split(' ')[1])}</span>}
            <div><strong>{school.name}</strong><small>{school.code}</small></div>
          </div>
        )}
        {platform && (
          <div className="sidebar-platform-tag"><ShieldCheck size={15} /><div><strong>Thryve Console</strong><small>Platform operations</small></div></div>
        )}
        <nav className="side-nav" aria-label="Main navigation">
          {items.map((item) => {
            const showSection = item.section && item.section !== lastSection;
            if (item.section) lastSection = item.section;
            return (
              <div key={item.to}>
                {showSection && <span className="nav-section">{item.section}</span>}
                <NavLink to={item.to} end={item.end} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
                  <item.icon size={18} /><span>{item.label}</span>
                </NavLink>
              </div>
            );
          })}
        </nav>
        <div className="sidebar-foot">
          <NavLink to="/account" className="side-user">
            <Avatar first={user.firstName} last={user.lastName} size="sm" />
            <div><strong>{user.firstName} {user.lastName}</strong><small>{roleLabel}</small></div>
          </NavLink>
          <button className="icon-btn" onClick={handleLogout} aria-label="Sign out" title="Sign out"><LogOut size={17} /></button>
        </div>
      </aside>
      {open && <div className="sidebar-scrim" onClick={() => setOpen(false)} />}
      <div className="shell-main">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-btn menu-btn" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={20} /></button>
            <div className="topbar-context">
              <span>{platform ? 'Thryve operations' : school?.name ?? 'School workspace'}</span>
              <strong>{roleLabel}</strong>
            </div>
          </div>
          <div className="topbar-right">
            {supportMode && <button className="btn btn-outline btn-sm" onClick={() => { setSupportAccess(null); navigate('/platform'); }}><X size={14} /> Exit support session</button>}
            {!platform && !supportMode && (
              <NavLink to="/notifications" className="icon-btn" aria-label="Notifications">
                <Bell size={19} />{unread > 0 && <span className="bell-dot">{unread > 9 ? '9+' : unread}</span>}
              </NavLink>
            )}
            <NavLink to="/account" className="topbar-user">
              <Avatar first={user.firstName} last={user.lastName} size="sm" />
              <span>{user.firstName}</span>
            </NavLink>
          </div>
        </header>
        <main className="page"><Outlet /></main>
      </div>
    </div>
  );
}
