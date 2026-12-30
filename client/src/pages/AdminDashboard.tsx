import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowRight, BookOpen, CalendarDays, CalendarPlus, CheckCircle2, CreditCard, FileBarChart2, FolderOpen, GraduationCap, Megaphone, ReceiptText, Users, Wallet } from 'lucide-react';
import { api, errText, fmtDate, money, qs } from '../api';
import { Badge, Btn, Card, EmptyState, Field, Modal, PageHeader, Spinner, StatCard, useToast } from '../components/ui';

const PIE_COLORS = ['#0e1f33', '#7fb04a', '#c6f36b', '#9fb7d1', '#e3b45c'];

export function AdminOverview() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [eventOpen, setEventOpen] = useState(false);
  const [eventForm, setEventForm] = useState({ title: '', description: '', location: '', startDate: '' });
  const [saving, setSaving] = useState(false);

  const load = () => api('/school/overview').then((r) => { setData(r); setError(''); }).catch((e) => setError(errText(e)));
  useEffect(() => { void load(); }, []);
  const currency = data?.school?.settings?.currency ?? 'NGN';

  const addEvent = async (e: FormEvent) => {
    e.preventDefault(); setSaving(true);
    try {
      await api('/school/events', { method: 'POST', body: { title: eventForm.title, description: eventForm.description || null, location: eventForm.location || null, startDate: new Date(eventForm.startDate).toISOString() } });
      notify('Event added to the school calendar'); setEventOpen(false); setEventForm({ title: '', description: '', location: '', startDate: '' }); await load();
    } catch (err) { notify(errText(err), 'error'); } finally { setSaving(false); }
  };

  if (error) return <EmptyState icon={BookOpen} title="Could not load school overview" text={error} action={<Btn onClick={() => void load()}>Try again</Btn>} />;
  if (!data) return <Spinner label="Loading school overview" />;
  if (data.emptyState) {
    return (
      <>
        <PageHeader eyebrow="School workspace" title={`Welcome to ${data.school.name}`} subtitle="Your school environment is ready. Complete these steps to start operating." />
        <div className="hero-card">
          <span className="eyebrow">Get started</span><h2>Set up your school in a few clear steps.</h2><p>Nothing here is fabricated. These cards will fill with real attendance, results and fee data as your team begins to use THRYVE.</p>
          <div className="hero-actions"><Btn icon={Users} onClick={() => navigate('/admin/teachers')}>Add teachers</Btn><Btn variant="outline" icon={BookOpen} onClick={() => navigate('/admin/classes')}>Create classes & subjects</Btn></div>
        </div>
        <div className="quick-grid">
          {[
            { to: '/admin/classes', icon: BookOpen, title: '1. Classes & subjects', text: 'Create your class levels and subjects.' },
            { to: '/admin/teachers', icon: Users, title: '2. Teachers', text: 'Create teacher accounts and assignments.' },
            { to: '/admin/students', icon: GraduationCap, title: '3. Students', text: 'Add students one by one, or import a CSV list.' },
            { to: '/admin/finance', icon: Wallet, title: '4. Fees', text: 'Create fee structures and assign them to students.' },
          ].map((q) => <Link key={q.to} to={q.to} className="card quick-action"><span className="list-icon lime"><q.icon size={18} /></span><strong>{q.title}</strong><small>{q.text}</small><span className="link small">Open <ArrowRight size={12} style={{ display: 'inline' }} /></span></Link>)}
        </div>
      </>
    );
  }

  const s = data.stats;
  const gradeData = Object.entries(s.results.gradeDistribution ?? {}).map(([name, value]) => ({ name, value: Number(value) }));

  return (
    <>
      <PageHeader eyebrow={data.currentTerm ? `${data.currentTerm.sessionName} • ${data.currentTerm.name}` : 'School workspace'} title={`Good day, ${data.school.name}`} subtitle="Here is what is happening across your school today." actions={<><Btn variant="outline" icon={CalendarPlus} onClick={() => setEventOpen(true)}>Add event</Btn><Btn icon={GraduationCap} onClick={() => navigate('/admin/students')}>Students</Btn></>} />
      <div className="hero-card">
        <span className="eyebrow">School pulse</span>
        <h2>{s.students} active students. {s.attendanceRate}% attendance this month.</h2>
        <p>{s.fees.outstanding > 0 ? `${money(s.fees.outstanding, currency)} in fees is still outstanding.` : 'All assigned fees are fully collected.'} {s.results.publishedCount > 0 ? `${s.results.publishedCount} results are published.` : 'No results are published yet.'}</p>
        <div className="hero-metrics">
          <div className="hero-metric"><strong>{s.teachers}</strong><span>Teachers</span></div>
          <div className="hero-metric"><strong>{s.parents}</strong><span>Parents</span></div>
          <div className="hero-metric"><strong>{s.classes}</strong><span>Classes</span></div>
          <div className="hero-metric"><strong>{s.results.averageScore !== null ? `${s.results.averageScore}%` : '--'}</strong><span>Published average</span></div>
        </div>
        <div className="hero-orb"><div><strong>{s.attendanceRate}%</strong><small>Attendance</small></div></div>
      </div>
      <div className="stat-grid mb-20">
        <StatCard label="Active students" value={s.students} hint={`${data.recentAdmissions.length} recent admissions`} icon={GraduationCap} tone="lime" />
        <StatCard label="Teachers" value={s.teachers} hint={`${s.classes} classes running`} icon={Users} tone="navy" />
        <StatCard label="Fees collected" value={money(s.fees.collected, currency)} hint={`${s.fees.collectionRate}% of ${money(s.fees.billed, currency)} billed`} icon={ReceiptText} tone="sky" />
        <StatCard label="Outstanding fees" value={money(s.fees.outstanding, currency)} hint="Unpaid student balances" icon={Wallet} tone={s.fees.outstanding > 0 ? 'rose' : 'lime'} />
      </div>
      <div className="split-main mb-20">
        <Card>
          <div className="card-head"><div><h3>Fee collection</h3><p>Recorded payments over the last six months ({currency})</p></div><Badge tone="lime">{s.fees.collectionRate}% collected</Badge></div>
          <div className="chart-box">
            <ResponsiveContainer width="100%" height="100%"><BarChart data={data.feeTrend} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf1eb" /><XAxis dataKey="month" axisLine={false} tickLine={false} /><YAxis axisLine={false} tickLine={false} tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`} />
              <Tooltip formatter={(v) => money(Number(v), currency)} contentStyle={{ borderRadius: 12, border: '1px solid #e3e9e1', fontSize: 12 }} /><Bar dataKey="collected" name="Collected" fill="#0e1f33" radius={[8, 8, 0, 0]} maxBarSize={38} />
            </BarChart></ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <div className="card-head"><div><h3>Published grades</h3><p>All published results to date</p></div><span className="list-icon lime"><FileBarChart2 size={17} /></span></div>
          {gradeData.length === 0 ? <EmptyState icon={FileBarChart2} title="No published results" text="Publish approved results to see grade distribution." /> : (
            <div className="chart-box chart-box-sm">
              <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={gradeData} dataKey="value" nameKey="name" innerRadius={48} outerRadius={76} paddingAngle={3}>{gradeData.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}</Pie><Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e3e9e1', fontSize: 12 }} /></PieChart></ResponsiveContainer>
            </div>
          )}
          <div className="chip-row mt-8">{gradeData.map((g, i) => <span className="chip" key={g.name}><i className="legend-swatch" style={{ background: PIE_COLORS[i % PIE_COLORS.length], marginRight: 0 }} />Grade {g.name}: {g.value}</span>)}</div>
        </Card>
      </div>
      <div className="split-main mb-20">
        <Card>
          <div className="card-head"><div><h3>Attendance overview</h3><p>Daily attendance rate for the last seven days (present or late)</p></div><Badge>{data.attendance.counts.PRESENT + data.attendance.counts.LATE} present/late in 30 days</Badge></div>
          <div className="chart-box">
            <ResponsiveContainer width="100%" height="100%"><AreaChart data={data.attendance.trend} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
              <defs><linearGradient id="attFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#c6f36b" stopOpacity={0.65} /><stop offset="100%" stopColor="#c6f36b" stopOpacity={0.04} /></linearGradient></defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf1eb" /><XAxis dataKey="label" axisLine={false} tickLine={false} /><YAxis domain={[0, 100]} axisLine={false} tickLine={false} tickFormatter={(v) => `${v}%`} />
              <Tooltip formatter={(v) => (v === null ? 'No records' : `${v}%`)} contentStyle={{ borderRadius: 12, border: '1px solid #e3e9e1', fontSize: 12 }} /><Area type="monotone" dataKey="rate" name="Attendance rate" stroke="#7da936" strokeWidth={2.5} fill="url(#attFill)" connectNulls />
            </AreaChart></ResponsiveContainer>
          </div>
          <div className="summary-row mt-16">
            <div className="summary-tile"><small>Present</small><strong>{data.attendance.counts.PRESENT}</strong></div><div className="summary-tile"><small>Late</small><strong>{data.attendance.counts.LATE}</strong></div><div className="summary-tile"><small>Absent</small><strong>{data.attendance.counts.ABSENT}</strong></div><div className="summary-tile"><small>Excused</small><strong>{data.attendance.counts.EXCUSED}</strong></div>
          </div>
        </Card>
        <div className="flex-col gap-20">
          <Card>
            <div className="card-head"><div><h3>Upcoming events</h3><p>Next on the school calendar</p></div><Btn size="sm" variant="ghost" icon={CalendarPlus} onClick={() => setEventOpen(true)}>Add</Btn></div>
            {data.upcomingEvents.length === 0 ? <EmptyState icon={CalendarDays} title="No upcoming events" text="Add parent meetings, exams or school events to the calendar." /> : <div className="card-list">{data.upcomingEvents.map((ev: any) => <div className="list-item" key={ev.id}><span className="list-icon lime"><CalendarDays size={16} /></span><div className="grow"><div className="strong small">{ev.title}</div><div className="tiny muted">{fmtDate(ev.startDate, { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}{ev.location ? ` • ${ev.location}` : ''}</div></div></div>)}</div>}
          </Card>
          <Card>
            <div className="card-head"><div><h3>Recent admissions</h3><p>Newest student records</p></div><Link to="/admin/students" className="link small">All students</Link></div>
            {data.recentAdmissions.length === 0 ? <p className="muted small">No students yet.</p> : <div className="card-list">{data.recentAdmissions.map((st: any) => <div className="list-item" key={st.id}><span className="avatar avatar-sm avatar-lime">{st.firstName[0]}{st.lastName[0]}</span><div className="grow"><div className="strong small">{st.firstName} {st.lastName}</div><div className="tiny muted">{st.admissionNumber} • {st.class?.name ?? 'Unassigned'}</div></div><Badge>{st.status}</Badge></div>)}</div>}
          </Card>
        </div>
      </div>
      <div className="split-main">
        <Card>
          <div className="card-head"><div><h3>Recent school activity</h3><p>Audited actions by your team</p></div><span className="list-icon"><CreditCard size={17} /></span></div>
          {data.recentActivity.length === 0 ? <p className="muted small">No activity recorded yet.</p> : <div className="card-list">{data.recentActivity.map((a: any) => <div className="list-item" key={a.id}><span className="list-icon"><CheckCircle2 size={15} /></span><div className="grow"><div className="strong small">{a.action.replaceAll('_', ' ').toLowerCase()}</div><div className="tiny muted">{a.actor ? `${a.actor.firstName} ${a.actor.lastName}` : 'System'} • {fmtDate(a.createdAt, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</div></div></div>)}</div>}
        </Card>
        <Card>
          <div className="card-head"><div><h3>Quick actions</h3><p>Move faster around the school day</p></div></div>
          <div className="quick-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
            {[
              { to: '/admin/attendance', icon: CheckCircle2, title: 'Attendance' }, { to: '/admin/finance', icon: ReceiptText, title: 'Record payment' },
              { to: '/admin/announcements', icon: Megaphone, title: 'Announcement' }, { to: '/admin/documents', icon: FolderOpen, title: 'Documents' },
              { to: '/admin/results', icon: FileBarChart2, title: 'Results' }, { to: '/admin/classes', icon: BookOpen, title: 'Classes' },
            ].map((q) => <Link key={q.to} to={q.to} className="quick-action" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><span className="list-icon" style={{ width: 30, height: 30, borderRadius: 9 }}><q.icon size={15} /></span><strong>{q.title}</strong></Link>)}
          </div>
        </Card>
      </div>
      <Modal open={eventOpen} title="Add a school event" subtitle="Events appear on the dashboard calendar for staff." onClose={() => setEventOpen(false)} footer={<><Btn variant="ghost" onClick={() => setEventOpen(false)}>Cancel</Btn><Btn type="submit" form="event-form" loading={saving}>Add event</Btn></>}>
        <form id="event-form" className="flex-col gap-16" onSubmit={addEvent}>
          <Field label="Event title" required><input className="input" value={eventForm.title} onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })} required /></Field>
          <Field label="Start date and time" required><input className="input" type="datetime-local" value={eventForm.startDate} onChange={(e) => setEventForm({ ...eventForm, startDate: e.target.value })} required /></Field>
          <Field label="Location"><input className="input" value={eventForm.location} onChange={(e) => setEventForm({ ...eventForm, location: e.target.value })} /></Field>
          <Field label="Description"><textarea className="textarea" value={eventForm.description} onChange={(e) => setEventForm({ ...eventForm, description: e.target.value })} /></Field>
        </form>
      </Modal>
    </>
  );
}
