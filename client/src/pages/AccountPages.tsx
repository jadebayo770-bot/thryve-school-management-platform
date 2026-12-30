import { useEffect, useState, type FormEvent } from 'react';
import { Bell, CheckCheck, KeyRound, Save, UserCircle } from 'lucide-react';
import { api, errText, fmtDate } from '../api';
import { useAuth } from '../auth';
import { Badge, Btn, Card, EmptyState, Field, PageHeader, PageLoading, Spinner, Tabs, useToast } from '../components/ui';

const ROLE_LABEL: Record<string, string> = {
  PLATFORM_ADMIN: 'Platform administrator',
  SCHOOL_ADMIN: 'School administrator',
  TEACHER: 'Teacher',
  PARENT: 'Parent',
  STUDENT: 'Student',
};

export function AccountPage() {
  const { user, school, updateUser } = useAuth();
  const { notify } = useToast();
  const [first, setFirst] = useState(user?.firstName ?? '');
  const [last, setLast] = useState(user?.lastName ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [saving, setSaving] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [changing, setChanging] = useState(false);
  if (!user) return null;

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const data = await api<{ user: any }>('/auth/profile', { method: 'PATCH', body: { firstName: first.trim(), lastName: last.trim(), phone: phone.trim() || null } });
      updateUser(data.user);
      notify('Profile details saved');
    } catch (err) {
      notify(errText(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const changePassword = async (event: FormEvent) => {
    event.preventDefault();
    if (next !== confirm) { notify('The new passwords do not match', 'error'); return; }
    setChanging(true);
    try {
      await api('/auth/change-password', { method: 'POST', body: { currentPassword: current, newPassword: next } });
      notify('Password changed. Other sessions were signed out.');
      setCurrent(''); setNext(''); setConfirm('');
    } catch (err) {
      notify(errText(err), 'error');
    } finally {
      setChanging(false);
    }
  };

  return (
    <>
      <PageHeader eyebrow="Account" title="My profile" subtitle="Manage the personal details and password linked to your THRYVE account." />
      <div className="split-even">
        <Card>
          <div className="card-head"><div><h3>Personal details</h3><p>{ROLE_LABEL[user.role]} {school ? `at ${school.name}` : 'at Thryve'}</p></div><span className="list-icon lime"><UserCircle size={19} /></span></div>
          <form className="flex-col gap-16" onSubmit={saveProfile}>
            <div className="form-grid">
              <Field label="First name" required><input className="input" value={first} onChange={(e) => setFirst(e.target.value)} required /></Field>
              <Field label="Last name" required><input className="input" value={last} onChange={(e) => setLast(e.target.value)} required /></Field>
              <Field label="Email address" hint="Contact your school administrator to change your sign-in email."><input className="input" value={user.email} disabled /></Field>
              <Field label="Phone number"><input className="input" value={phone ?? ''} onChange={(e) => setPhone(e.target.value)} placeholder="+234..." /></Field>
            </div>
            <div><Btn type="submit" loading={saving} icon={Save}>Save profile</Btn></div>
          </form>
        </Card>
        <Card>
          <div className="card-head"><div><h3>Change password</h3><p>Use at least 8 characters with a letter and a number.</p></div><span className="list-icon"><KeyRound size={18} /></span></div>
          <form className="flex-col gap-16" onSubmit={changePassword}>
            <Field label="Current password" required><input className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required /></Field>
            <div className="form-grid">
              <Field label="New password" required><input className="input" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={8} /></Field>
              <Field label="Confirm new password" required><input className="input" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required minLength={8} /></Field>
            </div>
            <div><Btn type="submit" variant="outline" loading={changing} icon={KeyRound}>Update password</Btn></div>
          </form>
        </Card>
      </div>
    </>
  );
}

export function NotificationsPage() {
  const { notify } = useToast();
  const [data, setData] = useState<any[]>([]);
  const [unread, setUnread] = useState(0);
  const [tab, setTab] = useState('all');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const result = await api<{ data: any[]; unread: number }>(tab === 'unread' ? '/notifications?unread=true' : '/notifications');
      setData(result.data);
      setUnread(result.unread);
    } catch (err) {
      notify(errText(err), 'error');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, [tab]);

  const markRead = async (id: string) => {
    try {
      await api(`/notifications/${id}/read`, { method: 'PATCH', body: {} });
      await load();
    } catch (err) { notify(errText(err), 'error'); }
  };
  const markAll = async () => {
    try {
      await api('/notifications/read-all', { method: 'POST', body: {} });
      notify('All notifications marked as read');
      await load();
    } catch (err) { notify(errText(err), 'error'); }
  };

  return (
    <>
      <PageHeader eyebrow="Notification centre" title="Notifications" subtitle="In-app updates about announcements and school activity. Email, SMS and push delivery are not enabled unless a provider is configured." actions={<Btn variant="outline" icon={CheckCheck} onClick={markAll} disabled={!unread}>Mark all as read</Btn>} />
      <Tabs items={[{ key: 'all', label: 'All', count: data.length }, { key: 'unread', label: 'Unread', count: unread }]} active={tab} onChange={setTab} />
      {loading ? <Spinner label="Loading notifications" /> : data.length === 0 ? (
        <div className="empty-card"><EmptyState icon={Bell} title={tab === 'unread' ? 'You are all caught up' : 'No notifications yet'} text="When your school publishes an announcement for you, it will appear here." /></div>
      ) : (
        <div className="flex-col gap-12">
          {data.map((item) => (
            <div key={item.id} className="announce-card" style={{ borderColor: item.readAt ? undefined : '#cfe39f', background: item.readAt ? undefined : 'linear-gradient(135deg, #fff, #fbfdf6)' }}>
              <div className="flex-between" style={{ alignItems: 'flex-start' }}>
                <div className="flex gap-8" style={{ alignItems: 'flex-start', minWidth: 0 }}>
                  <span className={`list-icon ${item.readAt ? '' : 'lime'}`}><Bell size={17} /></span>
                  <div style={{ minWidth: 0 }}>
                    <h3>{item.title} {!item.readAt && <Badge tone="lime">New</Badge>}</h3>
                    <p>{item.body}</p>
                    <div className="announce-meta"><span>{fmtDate(item.createdAt, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span></div>
                  </div>
                </div>
                {!item.readAt && <Btn size="sm" variant="outline" onClick={() => markRead(item.id)}>Mark read</Btn>}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
