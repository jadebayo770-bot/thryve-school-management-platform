import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, Building2, CheckCircle2, Eye, HeartPulse, LifeBuoy, Plus, RefreshCw, Search, Settings, ShieldCheck, UserPlus, Users } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, errText, fmtDate, qs, setSupportAccess } from '../api';
import { Badge, Btn, Card, EmptyState, Field, Modal, Notice, PageHeader, Spinner, StatCard, Tabs, useToast } from '../components/ui';

const PLAN: Record<string, string> = { starter: 'Starter', growth: 'Growth', enterprise: 'Enterprise' };

export function PlatformOverview() {
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/platform/stats').then(setData).catch((e) => setError(errText(e))); }, []);
  if (error) return <EmptyState icon={Building2} title="Could not load overview" text={error} action={<Btn onClick={() => window.location.reload()}>Try again</Btn>} />;
  if (!data) return <Spinner label="Loading platform statistics" />;
  const t = data.totals;
  return (
    <>
      <PageHeader eyebrow="Thryve Console" title="Platform overview" subtitle="Live operational view across every school on THRYVE." actions={<Btn icon={Plus} onClick={() => navigate('/platform/schools?new=1')}>Register a school</Btn>} />
      <div className="hero-card">
        <span className="eyebrow"><Activity size={13} /> Platform pulse</span>
        <h2>{t.schools} school{t.schools === 1 ? '' : 's'} served. {t.students.toLocaleString()} students learning.</h2>
        <p>Monitor onboarding, subscriptions and support from one place. Platform staff cannot open school records without approved support access.</p>
        <div className="hero-metrics">
          <div className="hero-metric"><strong>{t.activeSchools}</strong><span>Active schools</span></div>
          <div className="hero-metric"><strong>{t.teachers.toLocaleString()}</strong><span>Teachers</span></div>
          <div className="hero-metric"><strong>{t.parents.toLocaleString()}</strong><span>Parents</span></div>
          <div className="hero-metric"><strong>{t.openSupport}</strong><span>Open support items</span></div>
        </div>
        <div className="hero-orb"><div><strong>{t.activeSchools}</strong><small>Active</small></div></div>
      </div>
      <div className="stat-grid mb-20">
        <StatCard label="Registered schools" value={t.schools} hint={`${t.pendingSchools} pending activation`} icon={Building2} tone="navy" />
        <StatCard label="Active schools" value={t.activeSchools} hint={`${t.suspendedSchools} suspended`} icon={CheckCircle2} tone="lime" />
        <StatCard label="Total students" value={t.students.toLocaleString()} hint="Across all tenants" icon={Users} tone="sky" />
        <StatCard label="Total teachers" value={t.teachers.toLocaleString()} hint={`${t.parents.toLocaleString()} parent accounts`} icon={ShieldCheck} tone="amber" />
      </div>
      <div className="split-main">
        <div className="flex-col gap-20">
          <Card>
            <div className="card-head"><div><h3>New school registrations</h3><p>Schools that joined in the last six months</p></div><Badge tone="lime">Last 6 months</Badge></div>
            <div className="chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.registrationTrend} margin={{ top: 8, right: 8, left: -22, bottom: 0 }}>
                  <defs><linearGradient id="regFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#c6f36b" stopOpacity={0.7} /><stop offset="100%" stopColor="#c6f36b" stopOpacity={0.05} /></linearGradient></defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf1eb" /><XAxis dataKey="month" axisLine={false} tickLine={false} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e3e9e1', fontSize: 12 }} /><Area type="monotone" dataKey="registrations" name="Registrations" stroke="#89b42d" strokeWidth={2.5} fill="url(#regFill)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <Card>
            <div className="card-head"><div><h3>Recent registrations</h3><p>Newest school environments</p></div><Btn size="sm" variant="ghost" onClick={() => navigate('/platform/schools')}>View directory</Btn></div>
            {data.recentSchools.length === 0 ? <EmptyState icon={Building2} title="No schools yet" text="Register the first school to create its isolated environment." /> : (
              <div className="table-wrap"><table className="table"><thead><tr><th>School</th><th>Status</th><th>Plan</th><th>Onboarding</th><th className="right">Created</th></tr></thead><tbody>
                {data.recentSchools.map((s: any) => <tr key={s.id}><td><div className="cell-main"><span className="list-icon"><Building2 size={16} /></span><div><div className="cell-title">{s.name}</div><div className="cell-sub">{s.code} • {s.studentCount} students</div></div></div></td><td><Badge>{s.status}</Badge></td><td>{PLAN[s.subscriptionPlan] ?? s.subscriptionPlan}</td><td style={{ minWidth: 115 }}><div className="progress"><span style={{ width: `${Math.min(100, (s.onboardingStep / 6) * 100)}%` }} /></div><div className="tiny muted mt-8">Step {s.onboardingStep} of 6</div></td><td className="right muted nowrap">{fmtDate(s.createdAt)}</td></tr>)}
              </tbody></table></div>
            )}
          </Card>
        </div>
        <div className="flex-col gap-20">
          <Card>
            <div className="card-head"><div><h3>Recent platform activity</h3><p>Audited actions across tenants</p></div><span className="list-icon lime"><Activity size={17} /></span></div>
            {data.recentActivity.length === 0 ? <p className="muted small">No activity yet.</p> : <div className="card-list">{data.recentActivity.map((log: any) => <div className="list-item" key={log.id}><span className="list-icon"><Activity size={15} /></span><div className="grow"><div className="strong small">{log.action.replaceAll('_', ' ').toLowerCase()}</div><div className="tiny muted">{log.actor ? `${log.actor.firstName} ${log.actor.lastName}` : 'System'}{log.school ? ` • ${log.school.name}` : ''} • {fmtDate(log.createdAt, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</div></div></div>)}</div>}
          </Card>
          <Card className="card-dark">
            <span className="eyebrow">Governance</span>
            <h3 style={{ fontSize: 17, fontWeight: 800, margin: '8px 0 6px' }}>Support access stays under school control</h3>
            <p className="small" style={{ color: '#b5c7d9', lineHeight: 1.65 }}>School administrators approve and can revoke every support session. Each use is written to the audit log.</p>
            <Btn size="sm" icon={LifeBuoy} className="mt-16" onClick={() => navigate('/platform/support')}>Review support</Btn>
          </Card>
        </div>
      </div>
    </>
  );
}

const EMPTY_FORM = { name: '', email: '', phone: '', address: '', city: '', country: 'Nigeria', subscriptionPlan: 'starter', adminFirstName: '', adminLastName: '', adminEmail: '', adminPassword: '' };

export function PlatformSchools() {
  const { notify } = useToast();
  const [data, setData] = useState<any[]>([]);
  const [pg, setPg] = useState({ page: 1, pages: 1, total: 0 });
  const [search, setSearch] = useState(''); const [status, setStatus] = useState(''); const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true); const [open, setOpen] = useState(new URLSearchParams(window.location.search).has('new'));
  const [form, setForm] = useState({ ...EMPTY_FORM }); const [saving, setSaving] = useState(false); const [formError, setFormError] = useState(''); const [selectedId, setSelectedId] = useState<string | null>(null);
  const load = async (p = page) => {
    setLoading(true);
    try { const r = await api<{ data: any[]; pagination: any }>(`/platform/schools${qs({ search, status, page: p, limit: 12 })}`); setData(r.data); setPg(r.pagination); setPage(r.pagination.page); }
    catch (e) { notify(errText(e), 'error'); } finally { setLoading(false); }
  };
  useEffect(() => { void load(1); }, [search, status]);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSaving(true); setFormError('');
    try {
      await api('/platform/schools', { method: 'POST', body: { name: form.name, email: form.email, phone: form.phone || null, address: form.address || null, city: form.city || null, country: form.country, subscriptionPlan: form.subscriptionPlan, admin: { firstName: form.adminFirstName, lastName: form.adminLastName, email: form.adminEmail, password: form.adminPassword } } });
      notify('School registered. Its environment and administrator account are ready.'); setOpen(false); setForm({ ...EMPTY_FORM }); await load(1);
    } catch (err) { setFormError(errText(err)); } finally { setSaving(false); }
  };
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  return (
    <>
      <PageHeader eyebrow="Thryve Console" title="School directory" subtitle="Every independent school runs in its own isolated environment under one central platform." actions={<Btn icon={Plus} onClick={() => setOpen(true)}>Register a school</Btn>} />
      <div className="toolbar">
        <div className="search-box"><Search size={16} /><input className="input" placeholder="Search by name, code or email" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <select className="select" style={{ maxWidth: 180 }} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="PENDING">Pending</option><option value="SUSPENDED">Suspended</option></select>
        <span className="muted small" style={{ marginLeft: 'auto' }}>{pg.total} schools</span>
      </div>
      <div className="page-card">
        {loading ? <Spinner label="Loading schools" /> : data.length === 0 ? <EmptyState icon={Building2} title="No schools found" text="Try a different search, or register a new school." /> : (
          <>
            <div className="table-wrap"><table className="table"><thead><tr><th>School</th><th>Status</th><th>Plan</th><th>Community</th><th>Onboarding</th><th>Administrator</th><th /></tr></thead><tbody>
              {data.map((s) => <tr key={s.id}><td><div className="cell-main"><span className="list-icon lime"><Building2 size={16} /></span><div><div className="cell-title">{s.name}</div><div className="cell-sub">{s.code} • {s.city || s.country}</div></div></div></td><td><Badge>{s.status}</Badge></td><td><div className="cell-title">{PLAN[s.subscriptionPlan] ?? s.subscriptionPlan}</div><div className="cell-sub">{s.subscriptionStatus.replace('_', ' ')}</div></td><td><div className="cell-title mono">{s.counts.students} students</div><div className="cell-sub">{s.counts.teachers} teachers • {s.counts.parents} parents</div></td><td style={{ minWidth: 110 }}><div className="progress"><span style={{ width: `${Math.min(100, (s.onboardingStep / 6) * 100)}%` }} /></div><div className="tiny muted mt-8">Step {s.onboardingStep} of 6</div></td><td><div className="cell-title">{s.admins[0] ? `${s.admins[0].firstName} ${s.admins[0].lastName}` : 'None'}</div><div className="cell-sub">{s.admins[0]?.email ?? '--'}</div></td><td className="right"><Btn size="sm" variant="outline" icon={Eye} onClick={() => setSelectedId(s.id)}>Manage</Btn></td></tr>)}
            </tbody></table></div>
            <div className="pagination-row"><span>Page {pg.page} of {pg.pages || 1}</span><div className="flex gap-8"><Btn size="sm" variant="outline" disabled={page <= 1} onClick={() => load(page - 1)}>Previous</Btn><Btn size="sm" variant="outline" disabled={page >= pg.pages} onClick={() => load(page + 1)}>Next</Btn></div></div>
          </>
        )}
      </div>
      <Modal open={open} title="Register a new school" subtitle="Creates an isolated school environment, a first academic session and the school administrator account." onClose={() => setOpen(false)} size="lg" footer={<><Btn variant="ghost" onClick={() => setOpen(false)}>Cancel</Btn><Btn type="submit" form="register-school-form" loading={saving} icon={Plus}>Register school</Btn></>}>
        {formError && <div className="mb-16"><Notice tone="error">{formError}</Notice></div>}
        <form id="register-school-form" onSubmit={submit} className="flex-col gap-20">
          <div><span className="eyebrow">School profile</span><div className="form-grid mt-12">
            <Field label="School name" required className="span-2"><input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} required /></Field>
            <Field label="Official email" required><input className="input" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} required /></Field>
            <Field label="Phone"><input className="input" value={form.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
            <Field label="City"><input className="input" value={form.city} onChange={(e) => set('city', e.target.value)} /></Field>
            <Field label="Subscription plan"><select className="select" value={form.subscriptionPlan} onChange={(e) => set('subscriptionPlan', e.target.value)}><option value="starter">Starter</option><option value="growth">Growth</option><option value="enterprise">Enterprise</option></select></Field>
            <Field label="Address" className="span-2"><input className="input" value={form.address} onChange={(e) => set('address', e.target.value)} /></Field>
          </div></div>
          <div><span className="eyebrow">Initial school administrator</span><div className="form-grid mt-12">
            <Field label="First name" required><input className="input" value={form.adminFirstName} onChange={(e) => set('adminFirstName', e.target.value)} required /></Field>
            <Field label="Last name" required><input className="input" value={form.adminLastName} onChange={(e) => set('adminLastName', e.target.value)} required /></Field>
            <Field label="Sign-in email" required className="span-2"><input className="input" type="email" value={form.adminEmail} onChange={(e) => set('adminEmail', e.target.value)} required /></Field>
            <Field label="Temporary password" required hint="At least 8 characters with a letter and a number." className="span-2"><input className="input" value={form.adminPassword} onChange={(e) => set('adminPassword', e.target.value)} minLength={8} required /></Field>
          </div></div>
        </form>
      </Modal>
      {selectedId && <SchoolManage id={selectedId} onClose={() => { setSelectedId(null); void load(page); }} />}
    </>
  );
}

function SchoolManage({ id, onClose }: { id: string; onClose: () => void }) {
  const { notify } = useToast(); const navigate = useNavigate();
  const [detail, setDetail] = useState<any>(null); const [tab, setTab] = useState('profile'); const [saving, setSaving] = useState(false);
  const [profile, setProfile] = useState<any>(null); const [adminForm, setAdminForm] = useState({ firstName: '', lastName: '', email: '', password: '' }); const [tempPassword, setTempPassword] = useState('');
  const [reason, setReason] = useState(''); const [hours, setHours] = useState(24); const [requesting, setRequesting] = useState(false);
  const load = async () => {
    try { const r = await api(`/platform/schools/${id}`); setDetail(r); setProfile({ name: r.school.name, email: r.school.email, phone: r.school.phone ?? '', city: r.school.city ?? '', address: r.school.address ?? '', subscriptionPlan: r.school.subscriptionPlan, subscriptionStatus: r.school.subscriptionStatus, subscriptionExpiresAt: r.school.subscriptionExpiresAt?.slice(0, 10) ?? '', onboardingStep: r.school.onboardingStep }); }
    catch (e) { notify(errText(e), 'error'); }
  };
  useEffect(() => { void load(); }, [id]);
  const saveProfile = async (e: FormEvent) => { e.preventDefault(); setSaving(true); try { await api(`/platform/schools/${id}`, { method: 'PATCH', body: { ...profile, subscriptionExpiresAt: profile.subscriptionExpiresAt ? new Date(`${profile.subscriptionExpiresAt}T23:59:59Z`).toISOString() : null } }); notify('School profile updated'); await load(); } catch (err) { notify(errText(err), 'error'); } finally { setSaving(false); } };
  const setStatus = async (s: string) => { setSaving(true); try { await api(`/platform/schools/${id}`, { method: 'PATCH', body: { status: s } }); notify(s === 'SUSPENDED' ? 'School suspended' : 'School activated'); await load(); } catch (err) { notify(errText(err), 'error'); } finally { setSaving(false); } };
  const addAdmin = async (e: FormEvent) => { e.preventDefault(); setSaving(true); setTempPassword(''); try { const r = await api<{ temporaryPassword?: string }>(`/platform/schools/${id}/admins`, { method: 'POST', body: { ...adminForm, password: adminForm.password || undefined } }); if (r.temporaryPassword) setTempPassword(r.temporaryPassword); notify('Administrator created'); setAdminForm({ firstName: '', lastName: '', email: '', password: '' }); await load(); } catch (err) { notify(errText(err), 'error'); } finally { setSaving(false); } };
  const requestAccess = async (e: FormEvent) => { e.preventDefault(); setRequesting(true); try { await api('/platform/support-access', { method: 'POST', body: { schoolId: id, reason, hours } }); notify('Support access requested. The school must approve it.'); setReason(''); await load(); } catch (err) { notify(errText(err), 'error'); } finally { setRequesting(false); } };
  const grant = detail?.supportGrant; const grantActive = grant?.status === 'APPROVED' && grant.expiresAt && new Date(grant.expiresAt).getTime() > Date.now();
  const school = detail?.school;
  return (
    <Modal open title={school?.name ?? 'School profile'} subtitle={school ? `${school.code} • ${school.email}` : undefined} onClose={onClose} size="xl">
      {!detail ? <Spinner label="Loading school" /> : <>
        <div className="flex-between flex-wrap mb-16"><div className="flex gap-8 flex-wrap"><Badge>{school.status}</Badge><Badge tone="navy">{PLAN[school.subscriptionPlan]}</Badge><Badge>{school.subscriptionStatus.replace('_', ' ')}</Badge></div><div className="flex gap-8">{school.status !== 'ACTIVE' && <Btn size="sm" loading={saving} onClick={() => setStatus('ACTIVE')}>Activate</Btn>}{school.status !== 'SUSPENDED' && <Btn size="sm" variant="danger" loading={saving} onClick={() => setStatus('SUSPENDED')}>Suspend</Btn>}</div></div>
        <div className="summary-row mb-16"><div className="summary-tile"><small>Students</small><strong>{detail.counts.students}</strong></div><div className="summary-tile"><small>Teachers</small><strong>{detail.counts.teacherProfiles}</strong></div><div className="summary-tile"><small>Parents</small><strong>{detail.counts.parents}</strong></div><div className="summary-tile"><small>Classes</small><strong>{detail.counts.classes}</strong></div></div>
        <Tabs active={tab} onChange={setTab} items={[{ key: 'profile', label: 'Profile & subscription' }, { key: 'admins', label: 'Administrators', count: school.users.length }, { key: 'support', label: 'Support access' }]} />
        {tab === 'profile' && profile && <form className="flex-col gap-16" onSubmit={saveProfile}><div className="form-grid">
          <Field label="School name" required><input className="input" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} required /></Field>
          <Field label="Official email" required><input className="input" type="email" value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} required /></Field>
          <Field label="Phone"><input className="input" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} /></Field><Field label="City"><input className="input" value={profile.city} onChange={(e) => setProfile({ ...profile, city: e.target.value })} /></Field>
          <Field label="Address" className="span-2"><input className="input" value={profile.address} onChange={(e) => setProfile({ ...profile, address: e.target.value })} /></Field>
          <Field label="Plan"><select className="select" value={profile.subscriptionPlan} onChange={(e) => setProfile({ ...profile, subscriptionPlan: e.target.value })}><option value="starter">Starter</option><option value="growth">Growth</option><option value="enterprise">Enterprise</option></select></Field>
          <Field label="Subscription status"><select className="select" value={profile.subscriptionStatus} onChange={(e) => setProfile({ ...profile, subscriptionStatus: e.target.value })}><option value="TRIAL">Trial</option><option value="ACTIVE">Active</option><option value="PAST_DUE">Past due</option><option value="CANCELLED">Cancelled</option></select></Field>
          <Field label="Subscription expires"><input className="input" type="date" value={profile.subscriptionExpiresAt} onChange={(e) => setProfile({ ...profile, subscriptionExpiresAt: e.target.value })} /></Field>
          <Field label="Onboarding step" hint="0 to 6"><input className="input" type="number" min={0} max={6} value={profile.onboardingStep} onChange={(e) => setProfile({ ...profile, onboardingStep: Number(e.target.value) })} /></Field>
        </div><div><Btn type="submit" loading={saving}>Save changes</Btn></div></form>}
        {tab === 'admins' && <div className="flex-col gap-16">
          <div className="table-wrap"><table className="table" style={{ minWidth: 460 }}><thead><tr><th>Administrator</th><th>Email</th><th>Status</th></tr></thead><tbody>{school.users.map((u: any) => <tr key={u.id}><td className="cell-title">{u.firstName} {u.lastName}</td><td>{u.email}</td><td><Badge>{u.isActive ? 'ACTIVE' : 'REVOKED'}</Badge></td></tr>)}</tbody></table></div>
          {tempPassword && <Notice tone="success">Temporary password (shown once): <strong className="mono">{tempPassword}</strong></Notice>}
          <form className="panel" onSubmit={addAdmin}><h4 className="strong mb-12">Add another school administrator</h4><div className="form-grid">
            <Field label="First name" required><input className="input" value={adminForm.firstName} onChange={(e) => setAdminForm({ ...adminForm, firstName: e.target.value })} required /></Field><Field label="Last name" required><input className="input" value={adminForm.lastName} onChange={(e) => setAdminForm({ ...adminForm, lastName: e.target.value })} required /></Field>
            <Field label="Email" required><input className="input" type="email" value={adminForm.email} onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })} required /></Field><Field label="Password (optional)" hint="Blank generates a temporary password."><input className="input" value={adminForm.password} onChange={(e) => setAdminForm({ ...adminForm, password: e.target.value })} /></Field>
          </div><Btn type="submit" variant="dark" icon={UserPlus} loading={saving} className="mt-16">Create administrator</Btn></form>
        </div>}
        {tab === 'support' && <div className="flex-col gap-16">
          <Notice tone="info">Platform staff cannot open this school's records by default. Request time-limited access with a clear reason. A school administrator must approve it, and every use is audited.</Notice>
          {grant ? <div className="panel"><Badge>{grant.status}</Badge><p className="small mt-12"><strong>Reason:</strong> {grant.reason}</p>{grant.expiresAt && <p className="small mt-8"><strong>Expires:</strong> {fmtDate(grant.expiresAt, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>}{grantActive ? <Btn className="mt-16" icon={Eye} onClick={() => { setSupportAccess(grant.id); onClose(); navigate('/admin'); }}>Enter school workspace (audited)</Btn> : grant.status === 'PENDING' ? <p className="small muted mt-12">Waiting for a school administrator to approve.</p> : null}</div> : (
            <form className="panel flex-col gap-16" onSubmit={requestAccess}><Field label="Why do you need access?" required hint="The school administrator sees this reason."><textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} minLength={10} required /></Field><Field label="Requested duration"><select className="select" style={{ maxWidth: 220 }} value={hours} onChange={(e) => setHours(Number(e.target.value))}><option value={1}>1 hour</option><option value={4}>4 hours</option><option value={24}>24 hours</option><option value={72}>72 hours</option></select></Field><div><Btn type="submit" variant="dark" icon={ShieldCheck} loading={requesting}>Request support access</Btn></div></form>
          )}
        </div>}
      </>}
    </Modal>
  );
}

export function PlatformSupport() {
  const { notify } = useToast();
  const [requests, setRequests] = useState<any[]>([]); const [access, setAccess] = useState<any[]>([]); const [tab, setTab] = useState('requests'); const [status, setStatus] = useState(''); const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<any>(null); const [form, setForm] = useState({ status: 'OPEN', resolution: '' }); const [saving, setSaving] = useState(false);
  const load = async () => { setLoading(true); try { const [r, a] = await Promise.all([api<{ data: any[] }>(`/platform/support-requests${qs({ status })}`), api<{ data: any[] }>('/platform/support-access')]); setRequests(r.data); setAccess(a.data); } catch (e) { notify(errText(e), 'error'); } finally { setLoading(false); } };
  useEffect(() => { void load(); }, [status]);
  const save = async (e: FormEvent) => { e.preventDefault(); setSaving(true); try { await api(`/platform/support-requests/${editing.id}`, { method: 'PATCH', body: form }); notify('Support request updated'); setEditing(null); await load(); } catch (err) { notify(errText(err), 'error'); } finally { setSaving(false); } };
  return (
    <>
      <PageHeader eyebrow="Thryve Console" title="Support centre" subtitle="Resolve school requests and review every support-access grant." actions={<Btn variant="outline" icon={RefreshCw} onClick={() => void load()}>Refresh</Btn>} />
      <Tabs active={tab} onChange={setTab} items={[{ key: 'requests', label: 'Requests', count: requests.length }, { key: 'access', label: 'Access grants', count: access.length }]} />
      {loading ? <Spinner label="Loading support" /> : tab === 'requests' ? <>
        <div className="toolbar"><select className="select" style={{ maxWidth: 190 }} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All requests</option><option value="OPEN">Open</option><option value="IN_PROGRESS">In progress</option><option value="RESOLVED">Resolved</option></select></div>
        {requests.length === 0 ? <div className="empty-card"><EmptyState icon={LifeBuoy} title="No support requests" text="Requests raised by school administrators will appear here." /></div> : <div className="flex-col gap-12">{requests.map((r) => <div className="announce-card" key={r.id}><div className="flex-between flex-wrap"><div><div className="flex gap-8"><Badge>{r.status.replace('_', ' ')}</Badge><Badge tone={r.priority === 'URGENT' ? 'red' : 'neutral'}>{r.priority}</Badge></div><h3 className="mt-8">{r.subject}</h3></div><Btn size="sm" variant="outline" onClick={() => { setEditing(r); setForm({ status: r.status, resolution: r.resolution ?? '' }); }}>Update</Btn></div><p>{r.message}</p>{r.resolution && <p className="small mt-8"><strong>Resolution:</strong> {r.resolution}</p>}<div className="announce-meta"><span>{r.school?.name}</span><span>•</span><span>{r.createdBy.firstName} {r.createdBy.lastName}</span><span>•</span><span>{fmtDate(r.createdAt)}</span></div></div>)}</div>}
      </> : access.length === 0 ? <div className="empty-card"><EmptyState icon={ShieldCheck} title="No support access grants" text="Request access from a school profile when needed." /></div> : (
        <div className="page-card"><div className="table-wrap"><table className="table"><thead><tr><th>School</th><th>Reason</th><th>Status</th><th>Approved by</th><th>Expires</th></tr></thead><tbody>{access.map((g) => <tr key={g.id}><td className="cell-title">{g.school.name}</td><td style={{ maxWidth: 300 }}>{g.reason}</td><td><Badge>{g.status}</Badge></td><td>{g.approvedBy ? `${g.approvedBy.firstName} ${g.approvedBy.lastName}` : '--'}</td><td className="nowrap">{g.expiresAt ? fmtDate(g.expiresAt, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '--'}</td></tr>)}</tbody></table></div></div>
      )}
      <Modal open={!!editing} title="Update support request" subtitle={editing?.subject} onClose={() => setEditing(null)} footer={<><Btn variant="ghost" onClick={() => setEditing(null)}>Cancel</Btn><Btn type="submit" form="support-form" loading={saving}>Save update</Btn></>}>
        <form id="support-form" className="flex-col gap-16" onSubmit={save}><Field label="Status"><select className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="OPEN">Open</option><option value="IN_PROGRESS">In progress</option><option value="RESOLVED">Resolved</option></select></Field><Field label="Resolution notes"><textarea className="textarea" value={form.resolution} onChange={(e) => setForm({ ...form, resolution: e.target.value })} /></Field></form>
      </Modal>
    </>
  );
}

export function PlatformAudit() {
  const [data, setData] = useState<any[]>([]); const [pg, setPg] = useState({ page: 1, pages: 1, total: 0 }); const [action, setAction] = useState(''); const [page, setPage] = useState(1); const [loading, setLoading] = useState(true); const [detail, setDetail] = useState<any>(null);
  const load = async (p = page) => { setLoading(true); try { const r = await api<{ data: any[]; pagination: any }>(`/platform/audit-logs${qs({ action, page: p, limit: 25 })}`); setData(r.data); setPg(r.pagination); setPage(r.pagination.page); } finally { setLoading(false); } };
  useEffect(() => { void load(1); }, [action]);
  return (
    <>
      <PageHeader eyebrow="Governance" title="Audit logs" subtitle="A permanent record of registrations, account changes, results, finance, settings and support access." />
      <div className="toolbar"><div className="search-box"><Search size={16} /><input className="input" placeholder="Filter by action" value={action} onChange={(e) => setAction(e.target.value)} /></div><span className="muted small" style={{ marginLeft: 'auto' }}>{pg.total} events</span></div>
      <div className="page-card">{loading ? <Spinner label="Loading audit logs" /> : data.length === 0 ? <EmptyState icon={Activity} title="No audit events found" text="Try a different filter." /> : <>
        <div className="table-wrap"><table className="table"><thead><tr><th>When</th><th>Actor</th><th>School</th><th>Action</th><th>Entity</th><th /></tr></thead><tbody>{data.map((l) => <tr key={l.id}><td className="nowrap muted">{fmtDate(l.createdAt, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</td><td><div className="cell-title">{l.actor ? `${l.actor.firstName} ${l.actor.lastName}` : 'System'}</div><div className="cell-sub">{l.actorRole}</div></td><td>{l.school?.name ?? 'Platform'}</td><td><Badge tone="navy">{l.action.replaceAll('_', ' ')}</Badge></td><td><div className="cell-title">{l.entityType}</div><div className="cell-sub mono">{l.entityId}</div></td><td className="right"><Btn size="sm" variant="ghost" onClick={() => setDetail(l)}>Details</Btn></td></tr>)}</tbody></table></div>
        <div className="pagination-row"><span>Page {pg.page} of {pg.pages || 1}</span><div className="flex gap-8"><Btn size="sm" variant="outline" disabled={page <= 1} onClick={() => load(page - 1)}>Previous</Btn><Btn size="sm" variant="outline" disabled={page >= pg.pages} onClick={() => load(page + 1)}>Next</Btn></div></div>
      </>}</div>
      <Modal open={!!detail} title="Audit event" subtitle={detail?.action?.replaceAll('_', ' ')} onClose={() => setDetail(null)}>{detail && <div className="flex-col gap-12"><div className="detail-grid"><div className="detail-item"><small>Timestamp</small><strong>{new Date(detail.createdAt).toLocaleString()}</strong></div><div className="detail-item"><small>Actor</small><strong>{detail.actor ? `${detail.actor.firstName} ${detail.actor.lastName}` : 'System'}</strong></div><div className="detail-item"><small>Entity</small><strong>{detail.entityType}</strong></div></div><pre className="panel mono small" style={{ overflowX: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(detail.metadata ?? {}, null, 2)}</pre></div>}</Modal>
    </>
  );
}

export function PlatformSettings() {
  const { notify } = useToast(); const [settings, setSettings] = useState<any>(null); const [health, setHealth] = useState<any>(null); const [saving, setSaving] = useState(false);
  const loadHealth = async () => { try { setHealth(await api('/platform/health')); } catch (e) { setHealth({ status: 'error', error: errText(e) }); } };
  useEffect(() => { Promise.all([api<{ settings: any }>('/platform/settings').then((r) => setSettings(r.settings)), loadHealth()]).catch((e) => notify(errText(e), 'error')); }, []);
  const save = async (e: FormEvent) => { e.preventDefault(); setSaving(true); try { await api('/platform/settings', { method: 'PATCH', body: settings }); notify('Platform settings saved'); } catch (err) { notify(errText(err), 'error'); } finally { setSaving(false); } };
  if (!settings) return <Spinner label="Loading platform settings" />;
  return (
    <>
      <PageHeader eyebrow="Thryve Console" title="Platform settings" subtitle="Central configuration for the Thryve platform, plus live application health." />
      <div className="split-even">
        <Card><div className="card-head"><div><h3>Platform configuration</h3><p>Applies to all schools.</p></div><span className="list-icon lime"><Settings size={18} /></span></div>
          <form className="flex-col gap-16" onSubmit={save}><Field label="Support email" required><input className="input" type="email" value={settings.supportEmail ?? ''} onChange={(e) => setSettings({ ...settings, supportEmail: e.target.value })} required /></Field><Field label="Announcement banner"><input className="input" value={settings.announcementBanner ?? ''} onChange={(e) => setSettings({ ...settings, announcementBanner: e.target.value })} /></Field><label className="checkbox-row"><input type="checkbox" checked={Boolean(settings.allowNewRegistrations)} onChange={(e) => setSettings({ ...settings, allowNewRegistrations: e.target.checked })} /><span>Allow new school registrations</span></label><label className="checkbox-row"><input type="checkbox" checked={Boolean(settings.maintenanceMode)} onChange={(e) => setSettings({ ...settings, maintenanceMode: e.target.checked })} /><span>Maintenance mode flag</span></label><div><Btn type="submit" loading={saving}>Save platform settings</Btn></div></form>
        </Card>
        <Card><div className="card-head"><div><h3>System health</h3><p>Live checks from the API</p></div><span className="list-icon"><HeartPulse size={18} /></span></div>
          {!health ? <Spinner label="Checking health" /> : <div className="flex-col gap-12"><div className="flex-between"><span className="muted small">Overall status</span><Badge tone={health.database === 'ok' ? 'green' : 'red'}>{health.status}</Badge></div><div className="flex-between"><span className="muted small">Database</span><Badge tone={health.database === 'ok' ? 'green' : 'red'}>{health.database}</Badge></div><div className="flex-between"><span className="muted small">Database latency</span><strong className="small">{health.databaseLatencyMs} ms</strong></div><div className="flex-between"><span className="muted small">API uptime</span><strong className="small">{Math.floor((health.uptimeSeconds ?? 0) / 60)} min</strong></div><div className="flex-between"><span className="muted small">Memory in use</span><strong className="small">{health.memoryMb} MB</strong></div><div className="flex-between"><span className="muted small">Node.js</span><strong className="small">{health.nodeVersion}</strong></div><div className="flex-between"><span className="muted small">Payment gateway</span><Badge tone={health.gatewayConfigured ? 'green' : 'neutral'}>{health.gatewayConfigured ? 'Configured' : 'Not configured'}</Badge></div><Btn variant="outline" size="sm" icon={RefreshCw} onClick={() => void loadHealth()}>Refresh health</Btn></div>}
        </Card>
      </div>
    </>
  );
}
