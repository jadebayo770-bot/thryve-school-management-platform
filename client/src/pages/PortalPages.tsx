import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, CalendarCheck, CalendarDays, CheckCircle2, Clock, Download, FileBarChart2, FolderOpen, GraduationCap, Megaphone, ReceiptText, Users, Wallet } from 'lucide-react';
import { api, downloadFile, errText, fmtDate, money, qs } from '../api';
import { useAuth } from '../auth';
import { Badge, Btn, Card, EmptyState, Notice, PageHeader, Spinner, StatCard, Tabs, useToast } from '../components/ui';

/* --------------------------------- Teacher overview --------------------------------- */

export function TeacherOverview() {
  const { user } = useAuth();
  const { notify } = useToast();
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    (async () => {
      try {
        const today = new Date();
        const jsDay = today.getDay();
        const dayOfWeek = jsDay === 0 ? 7 : jsDay;
        const dateStr = today.toISOString().slice(0, 10);
        const [classesRes, timetableRes, resultsRes, annRes] = await Promise.all([
          api<{ data: any[] }>('/classes'), api<{ data: any[] }>('/teachers/me/timetable'), api<{ data: any[] }>('/results?limit=6'), api<{ data: any[] }>('/announcements?limit=3'),
        ]);
        const classes = classesRes.data;
        const attendance = await Promise.all(classes.map(async (c) => {
          try { const r = await api<any>(`/attendance${qs({ classId: c.id, date: dateStr, session: 'FULL_DAY' })}`); return { classId: c.id, name: c.name, roster: r.roster.length, recorded: r.roster.filter((s: any) => s.attendance).length }; }
          catch { return { classId: c.id, name: c.name, roster: 0, recorded: 0 }; }
        }));
        setData({ classes, timetable: timetableRes.data, results: resultsRes.data, announcements: annRes.data, attendance, dayOfWeek, dateStr });
      } catch (e) { notify(errText(e), 'error'); }
    })();
  }, []);
  if (!data) return <><PageHeader eyebrow="Teacher workspace" title="My teaching day" subtitle="Loading your classes..." /><Spinner label="Loading teacher overview" /></>;
  const todaySlots = data.timetable.filter((s: any) => s.dayOfWeek === data.dayOfWeek);
  const pending = data.attendance.filter((a: any) => a.roster > 0 && a.recorded === 0);
  const subjectCount = new Set(data.classes.flatMap((c: any) => c.subjects.map((s: any) => `${c.id}:${s.subjectId}`))).size;
  const studentCount = data.classes.reduce((sum: number, c: any) => sum + c.activeStudents, 0);
  const dayName = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][data.dayOfWeek];
  return (
    <>
      <PageHeader eyebrow="Teacher workspace" title={`Good day, ${user?.firstName}`} subtitle={`${dayName}, ${fmtDate(new Date())} • Here is your teaching day at a glance.`} />
      <div className="hero-card">
        <span className="eyebrow">Today's focus</span>
        <h2>{todaySlots.length ? `${todaySlots.length} period${todaySlots.length === 1 ? '' : 's'} on your timetable today.` : 'No periods scheduled for today.'}</h2>
        <p>{pending.length ? `${pending.length} class${pending.length === 1 ? '' : 's'} still need attendance recorded today.` : 'Attendance is up to date for your classes today.'}</p>
        <div className="hero-metrics"><div className="hero-metric"><strong>{data.classes.length}</strong><span>Assigned classes</span></div><div className="hero-metric"><strong>{studentCount}</strong><span>Students</span></div><div className="hero-metric"><strong>{subjectCount}</strong><span>Class subjects</span></div><div className="hero-metric"><strong>{pending.length}</strong><span>Attendance tasks</span></div></div>
      </div>
      <div className="split-main">
        <div className="flex-col gap-20">
          <Card><div className="card-head"><div><h3>Today's timetable</h3><p>{dayName}</p></div><Link to="/teacher/timetable" className="link small">Full timetable</Link></div>{todaySlots.length === 0 ? <EmptyState icon={CalendarDays} title="No periods today" text="Your next teaching periods are listed on the timetable page." /> : <div className="schedule-timeline">{todaySlots.map((s: any) => <div className="timeline-item" key={s.id}><div className="timeline-time">{s.startTime}</div><div className="timeline-card"><strong>{s.subject.name} • {s.class.name}</strong><small>{s.startTime} – {s.endTime}{s.room ? ` • ${s.room}` : ''}</small></div></div>)}</div>}</Card>
          <Card><div className="card-head"><div><h3>Attendance tasks</h3><p>Classes with active students and no register saved today</p></div><span className="list-icon lime"><CalendarCheck size={17} /></span></div>{pending.length === 0 ? <EmptyState icon={CheckCircle2} title="All registers are up to date" text="No attendance tasks remain for today." action={<Btn size="sm" variant="outline" onClick={() => window.location.assign('/teacher/attendance')}>Open attendance</Btn>} /> : <div className="card-list">{pending.map((a: any) => <div className="list-item" key={a.classId}><span className="list-icon lime"><Users size={16} /></span><div className="grow"><div className="strong small">{a.name}</div><div className="tiny muted">{a.roster} active students</div></div><Link to="/teacher/attendance" className="btn btn-dark btn-sm">Take attendance</Link></div>)}</div>}</Card>
        </div>
        <div className="flex-col gap-20">
          <Card><div className="card-head"><div><h3>My classes</h3><p>Classes and subjects assigned to you</p></div></div>{data.classes.length === 0 ? <p className="muted small">No classes are assigned to you yet. Ask your school administrator.</p> : <div className="card-list">{data.classes.map((c: any) => <div className="list-item" key={c.id}><span className="list-icon"><BookOpen size={15} /></span><div className="grow"><div className="strong small">{c.name} <span className="muted">• {c.activeStudents} students</span></div><div className="tiny muted">{c.subjects.map((s: any) => s.subject.name).join(', ')}</div></div>{c.classTeacherId === user?.id && <Badge tone="lime">Class teacher</Badge>}</div>)}</div>}</Card>
          <Card><div className="card-head"><div><h3>Recent score entry</h3><p>Latest results you can access</p></div><Link to="/teacher/results" className="link small">Open results</Link></div>{data.results.length === 0 ? <p className="muted small">No results entered yet.</p> : <div className="card-list">{data.results.slice(0, 5).map((r: any) => <div className="list-item" key={r.id}><span className="avatar avatar-sm avatar-lime">{r.student.firstName[0]}{r.student.lastName[0]}</span><div className="grow"><div className="strong small">{r.student.firstName} {r.student.lastName} <span className="muted">• {r.subject.code}</span></div><div className="tiny muted">{r.total}% • {r.grade}</div></div><Badge>{r.status}</Badge></div>)}</div>}</Card>
          <Card><div className="card-head"><div><h3>Announcements</h3><p>For teachers and everyone</p></div><Link to="/teacher/announcements" className="link small">All news</Link></div>{data.announcements.length === 0 ? <p className="muted small">No announcements yet.</p> : <div className="card-list">{data.announcements.map((a: any) => <div className="list-item" key={a.id}><span className="list-icon lime"><Megaphone size={15} /></span><div className="grow"><div className="strong small">{a.title}</div><div className="tiny muted">{fmtDate(a.createdAt)}</div></div></div>)}</div>}</Card>
        </div>
      </div>
    </>
  );
}

/* --------------------------------- Parent portal --------------------------------- */

function ChildSwitcher({ childrenList, selectedId, onSelect }: { childrenList: any[]; selectedId: string; onSelect: (id: string) => void }) {
  return (
    <div className="child-switch" aria-label="Switch child">
      {childrenList.map((c) => <button key={c.id} className={`child-chip ${selectedId === c.id ? 'active' : ''}`} onClick={() => onSelect(c.id)}><span className="avatar">{c.firstName[0]}{c.lastName[0]}</span><span>{c.firstName} {c.lastName}<span style={{ opacity: 0.65, fontWeight: 500 }}> • {c.class?.name ?? 'No class'}</span></span></button>)}
    </div>
  );
}

function NoChildren() {
  return <div className="empty-card"><EmptyState icon={Users} title="No children linked yet" text="Your school has not linked a child to this parent account. Please contact the school office so they can add the link." /></div>;
}

export function ParentPortal({ section }: { section: 'home' | 'results' | 'attendance' | 'fees' | 'announcements' }) {
  const { user } = useAuth(); const { notify } = useToast();
  const [childrenList, setChildrenList] = useState<any[]>([]); const [currentTerm, setCurrentTerm] = useState<any>(null); const [selectedId, setSelectedId] = useState(''); const [loading, setLoading] = useState(true);
  const [results, setResults] = useState<any[]>([]); const [attendance, setAttendance] = useState<any>(null); const [statement, setStatement] = useState<any>(null); const [announcements, setAnnouncements] = useState<any[]>([]); const [events, setEvents] = useState<any[]>([]); const [sectionLoading, setSectionLoading] = useState(false);
  const storageKey = `thryve_child_${user?.id ?? ''}`;

  useEffect(() => {
    api<{ data: any[]; currentTerm: any }>('/parents/me/children').then((r) => {
      const list = r.data.map((x: any) => x.student); setChildrenList(list); setCurrentTerm(r.currentTerm);
      const saved = localStorage.getItem(storageKey); setSelectedId(saved && list.some((c: any) => c.id === saved) ? saved : list[0]?.id ?? '');
    }).catch((e) => notify(errText(e), 'error')).finally(() => setLoading(false));
  }, []);
  const select = (id: string) => { setSelectedId(id); localStorage.setItem(storageKey, id); };
  const child = childrenList.find((c) => c.id === selectedId);
  const resultGroups = useMemo(() => { const map = new Map<string, any[]>(); for (const r of results) { const key = `${r.session.name} • ${r.term.name}`; if (!map.has(key)) map.set(key, []); map.get(key)!.push(r); } return [...map.entries()]; }, [results]);

  useEffect(() => {
    if (!selectedId) return;
    setSectionLoading(true);
    const run = async () => {
      try {
        if (section === 'home') { const [ev, ann] = await Promise.all([api<{ data: any[] }>('/school/events'), api<{ data: any[] }>('/announcements?limit=3')]); setEvents(ev.data.filter((e: any) => new Date(e.startDate) >= new Date()).slice(0, 4)); setAnnouncements(ann.data); }
        else if (section === 'results') { const r = await api<{ data: any[] }>(`/results${qs({ studentId: selectedId, limit: 100 })}`); setResults(r.data); }
        else if (section === 'attendance') { setAttendance(await api(`/attendance/student/${selectedId}`)); }
        else if (section === 'fees') { setStatement(await api(`/finance/portal/statement/${selectedId}`)); }
        else if (section === 'announcements') { const r = await api<{ data: any[] }>('/announcements?limit=50'); setAnnouncements(r.data); }
      } catch (e) { notify(errText(e), 'error'); } finally { setSectionLoading(false); }
    };
    void run();
  }, [section, selectedId]);

  const downloadReport = async () => { if (!child) return; try { await downloadFile(`/results/report-card/${child.id}/pdf`, 'report-card.pdf'); notify('Report card downloaded'); } catch (e) { notify(errText(e), 'error'); } };
  if (loading) return <><div className="portal-welcome"><h1>Family portal</h1><p>Loading your children...</p></div><Spinner label="Loading family portal" /></>;
  if (childrenList.length === 0) return <><div className="portal-welcome"><h1>Welcome, {user?.firstName}</h1><p>Your family portal</p></div><NoChildren /></>;

  const switcher = section !== 'announcements' ? <ChildSwitcher childrenList={childrenList} selectedId={selectedId} onSelect={select} /> : null;
  const currency = statement?.currency ?? 'NGN';

  if (section === 'home' && child) {
    return (
      <>
        <div className="portal-welcome"><h1>Welcome, {user?.firstName}</h1><p>Follow {child.firstName}'s learning, attendance and school fees in one calm place.</p></div>
        {switcher}
        <div className="hero-card parent-hero">
          <span className="eyebrow">Family overview</span>
          <h2>{child.firstName} is in {child.class?.name ?? 'school'}.</h2>
          <p>Attendance is {child.attendanceSummary.rate}% and the fee balance is {money(child.fees.balance, currency)}. {child.recentResults.length ? 'New published results are ready to view.' : 'Published results will appear here when the school releases them.'}</p>
          <div className="hero-metrics"><div className="hero-metric"><strong>{child.attendanceSummary.rate}%</strong><span>Attendance</span></div><div className="hero-metric"><strong>{child.fees.balance > 0 ? money(child.fees.balance, currency) : 'Paid'}</strong><span>Fee balance</span></div><div className="hero-metric"><strong>{child.recentResults.length}</strong><span>Recent results</span></div></div>
          <div className="hero-actions"><Link to="/parent/results" className="btn btn-primary btn-sm">View results <ArrowRight size={14} /></Link><Link to="/parent/fees" className="btn btn-outline btn-sm" style={{ background: 'rgba(255,255,255,.08)', borderColor: 'rgba(255,255,255,.18)', color: '#fff' }}>Fee details</Link></div>
        </div>
        <div className="portal-grid">
          <div className="flex-col gap-20">
            <Card><div className="card-head"><div><h3>Recent results</h3><p>Officially published results only</p></div><Link to="/parent/results" className="link small">All results</Link></div>{child.recentResults.length === 0 ? <EmptyState icon={FileBarChart2} title="No published results yet" text="When the school publishes results, they will show here." /> : <div className="table-wrap"><table className="table"><thead><tr><th>Subject</th><th>Term</th><th className="right">Score</th><th>Grade</th></tr></thead><tbody>{child.recentResults.map((r: any) => <tr key={r.id}><td><div className="cell-title">{r.subject}</div><div className="cell-sub">{r.session}</div></td><td>{r.term}</td><td className="right strong mono">{r.total}%</td><td><span className="grade-pill">{r.grade}</span></td></tr>)}</tbody></table></div>}</Card>
            <Card><div className="card-head"><div><h3>Attendance summary</h3><p>Recent school attendance</p></div><Link to="/parent/attendance" className="link small">View history</Link></div><div className="summary-row"><div className="summary-tile"><small>Present</small><strong>{child.attendanceSummary.PRESENT}</strong></div><div className="summary-tile"><small>Late</small><strong>{child.attendanceSummary.LATE}</strong></div><div className="summary-tile"><small>Absent</small><strong>{child.attendanceSummary.ABSENT}</strong></div><div className="summary-tile"><small>Excused</small><strong>{child.attendanceSummary.EXCUSED}</strong></div></div><div className="mt-16"><div className="metric-line"><span className="muted small">Attendance rate</span><strong>{child.attendanceSummary.rate}%</strong></div><div className="progress"><span style={{ width: `${child.attendanceSummary.rate}%` }} /></div></div></Card>
          </div>
          <div className="flex-col gap-20">
            <Card><div className="card-head"><div><h3>School updates</h3><p>Latest announcements</p></div><Link to="/parent/announcements" className="link small">All news</Link></div>{announcements.length === 0 ? <p className="muted small">No announcements yet.</p> : <div className="card-list">{announcements.map((a: any) => <div className="list-item" key={a.id}><span className="list-icon lime"><Megaphone size={15} /></span><div className="grow"><div className="strong small">{a.title}</div><div className="tiny muted">{fmtDate(a.createdAt)}</div></div></div>)}</div>}</Card>
            <Card><div className="card-head"><div><h3>Upcoming events</h3><p>School calendar</p></div><span className="list-icon"><CalendarDays size={16} /></span></div>{events.length === 0 ? <p className="muted small">No upcoming events.</p> : <div className="card-list">{events.map((ev: any) => <div className="list-item" key={ev.id}><span className="list-icon lime"><CalendarDays size={15} /></span><div className="grow"><div className="strong small">{ev.title}</div><div className="tiny muted">{fmtDate(ev.startDate, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}{ev.location ? ` • ${ev.location}` : ''}</div></div></div>)}</div>}</Card>
          </div>
        </div>
      </>
    );
  }

  if (section === 'announcements') {
    return (
      <>
        <div className="portal-welcome"><h1>School news</h1><p>Announcements for parents and the whole school community.</p></div>
        {sectionLoading ? <Spinner label="Loading announcements" /> : announcements.length === 0 ? <div className="empty-card"><EmptyState icon={Megaphone} title="No announcements yet" text="School updates will appear here." /></div> : <div className="flex-col gap-16">{announcements.map((a) => <div className="announce-card" key={a.id}><div className="flex gap-8 flex-wrap"><Badge tone={a.audience === 'CLASS' ? 'blue' : 'lime'}>{a.audience}{a.class ? ` • ${a.class.name}` : ''}</Badge></div><h3 className="mt-8">{a.title}</h3><p>{a.body}</p><div className="announce-meta"><span>{a.createdBy.firstName} {a.createdBy.lastName}</span><span>•</span><span>{fmtDate(a.createdAt, { day: '2-digit', month: 'short', year: 'numeric' })}</span></div></div>)}</div>}
      </>
    );
  }

  if (!child) return null;
  if (section === 'results') {
    const groups = resultGroups;
    return (
      <>
        <div className="portal-welcome"><h1>Results</h1><p>{child.firstName}'s officially published results. Scores are shown only after the school publishes them.</p></div>
        {switcher}
        <div className="portal-tile mb-16"><span className="list-icon lime"><FileBarChart2 size={18} /></span><div className="grow"><strong>Official report card</strong><small>Download a PDF for the current term ({currentTerm ? `${currentTerm.sessionName} • ${currentTerm.name}` : 'current term'}) when results are published.</small></div><Btn size="sm" icon={Download} onClick={() => void downloadReport()}>Report card PDF</Btn></div>
        {sectionLoading ? <Spinner label="Loading results" /> : results.length === 0 ? <div className="empty-card"><EmptyState icon={FileBarChart2} title="No published results yet" text="When the school publishes results for this child, they will appear here automatically." /></div> : <div className="flex-col gap-20">{groups.map(([label, rows]) => <Card key={label}><div className="card-head"><div><h3>{label}</h3><p>{rows.length} subject{rows.length === 1 ? '' : 's'} published</p></div><Badge tone="lime">PUBLISHED</Badge></div><div className="table-wrap"><table className="table"><thead><tr><th>Subject</th><th className="center">CA</th><th className="center">Exam</th><th className="center">Total</th><th>Grade</th><th>Remark</th></tr></thead><tbody>{rows.map((r) => <tr key={r.id}><td><div className="cell-title">{r.subject.name}</div><div className="cell-sub">{r.subject.code}</div></td><td className="center">{r.caScore}</td><td className="center">{r.examScore}</td><td className="center strong mono">{r.total}%</td><td><span className="grade-pill">{r.grade}</span></td><td className="muted">{r.remark ?? '--'}</td></tr>)}</tbody></table></div></Card>)}</div>}
      </>
    );
  }

  if (section === 'attendance') {
    const a = attendance;
    return (
      <>
        <div className="portal-welcome"><h1>Attendance</h1><p>{child.firstName}'s attendance record at school.</p></div>
        {switcher}
        {sectionLoading || !a ? <Spinner label="Loading attendance" /> : <>
          <div className="stat-grid mb-20"><StatCard label="Attendance rate" value={`${a.summary.rate}%`} hint="Present or late" icon={CalendarCheck} tone="lime" /><StatCard label="Present" value={a.summary.PRESENT} hint={`${a.summary.total} recorded sessions`} icon={CheckCircle2} tone="navy" /><StatCard label="Absent" value={a.summary.ABSENT} hint="Not at school" icon={CalendarDays} tone="rose" /><StatCard label="Late / excused" value={`${a.summary.LATE} / ${a.summary.EXCUSED}`} hint="Arrived late or excused" icon={Clock} tone="amber" /></div>
          <Card><div className="card-head"><div><h3>Attendance history</h3><p>Most recent school days first</p></div></div>{a.data.length === 0 ? <EmptyState icon={CalendarCheck} title="No attendance recorded yet" text="Records will show here once the school takes attendance." /> : <div className="table-wrap"><table className="table"><thead><tr><th>Date</th><th>Class</th><th>Session</th><th>Status</th><th>Remark</th></tr></thead><tbody>{a.data.map((r: any) => <tr key={r.id}><td className="strong">{fmtDate(r.date, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}</td><td>{r.class.name}</td><td className="capitalize">{r.session.replace('_', ' ').toLowerCase()}</td><td><Badge>{r.status}</Badge></td><td className="muted">{r.remark ?? '--'}</td></tr>)}</tbody></table></div>}</Card>
        </>}
      </>
    );
  }

  const st = statement;
  return (
    <>
      <div className="portal-welcome"><h1>Fees & payments</h1><p>{child.firstName}'s fee balance and payment history. Online payment is not enabled; payments are recorded by the school.</p></div>
      {switcher}
      {sectionLoading || !st ? <Spinner label="Loading fee statement" /> : <>
        <div className="finance-strip"><div className="finance-tile"><small>Total billed</small><strong>{money(st.totals.billed, currency)}</strong></div><div className="finance-tile"><small>Total paid</small><strong style={{ color: '#2f6b25' }}>{money(st.totals.paid, currency)}</strong></div><div className="finance-tile"><small>Outstanding balance</small><strong style={{ color: st.totals.balance > 0 ? '#a6372c' : '#2f6b25' }}>{money(st.totals.balance, currency)}</strong></div><div className="finance-tile"><small>Payments recorded</small><strong>{st.payments.length}</strong></div></div>
        <div className="portal-grid">
          <Card><div className="card-head"><div><h3>Fee breakdown</h3><p>Each fee and its balance</p></div><span className="list-icon lime"><ReceiptText size={17} /></span></div>{st.fees.length === 0 ? <EmptyState icon={Wallet} title="No fees assigned" text="The school has not assigned any fees to this student yet." /> : <div className="table-wrap"><table className="table"><thead><tr><th>Fee</th><th>Due</th><th className="right">Amount</th><th className="right">Paid</th><th className="right">Balance</th><th>State</th></tr></thead><tbody>{st.fees.map((f: any) => <tr key={f.id}><td><div className="cell-title">{f.name}</div><div className="cell-sub">{f.category} • {f.session}</div></td><td className="nowrap">{fmtDate(f.dueDate)}</td><td className="right mono">{money(f.amount, currency)}</td><td className="right mono">{money(f.paid, currency)}</td><td className="right mono strong">{money(f.balance, currency)}</td><td><Badge>{f.state}</Badge></td></tr>)}</tbody></table></div>}</Card>
          <div className="flex-col gap-20">
            <Card><div className="card-head"><div><h3>Payment history</h3><p>Receipts recorded by the school</p></div><span className="list-icon"><ReceiptText size={16} /></span></div>{st.payments.length === 0 ? <p className="muted small">No payments recorded yet.</p> : <div className="card-list">{st.payments.map((p: any) => <div className="list-item" key={p.id} style={{ alignItems: 'flex-start' }}><span className="list-icon lime"><ReceiptText size={15} /></span><div className="grow"><div className="strong small">{money(p.amount, currency)} <span className="muted">• {p.method.replace('_', ' ')}</span></div><div className="tiny muted">{fmtDate(p.paidAt)} • Receipt {p.receiptNumber}</div><div className="tiny muted mt-8">{p.allocations.map((al: any) => `${al.fee}: ${money(al.amount, currency)}`).join(' • ')}</div></div></div>)}</div>}</Card>
            <Notice tone="info">Online card payments are not enabled on this school portal. Please pay at the school office or through the school's official bank channel, and the bursary will record your payment here.</Notice>
          </div>
        </div>
      </>}
    </>
  );
}

/* --------------------------------- Student portal --------------------------------- */

export function StudentPortal({ section }: { section: 'home' | 'results' | 'timetable' | 'attendance' | 'announcements' }) {
  const { user, school } = useAuth(); const { notify } = useToast();
  const [studentId, setStudentId] = useState(''); const [profile, setProfile] = useState<any>(null); const [results, setResults] = useState<any[]>([]); const [timetable, setTimetable] = useState<any[]>([]); const [attendance, setAttendance] = useState<any>(null); const [announcements, setAnnouncements] = useState<any[]>([]); const [loading, setLoading] = useState(true); const [dayTab, setDayTab] = useState(() => { const d = new Date().getDay(); return d === 0 ? 7 : d; });

  useEffect(() => {
    (async () => {
      try {
        const r = await api<{ data: any[] }>('/students?limit=1');
        const own = r.data[0]; if (!own) { setLoading(false); return; }
        setStudentId(own.id);
        const [p, res, tt, att, ann] = await Promise.all([api(`/students/${own.id}`), api<{ data: any[] }>(`/results${qs({ studentId: own.id, limit: 100 })}`), api<{ data: any[] }>(`/timetable/student/${own.id}`), api(`/attendance/student/${own.id}`), api<{ data: any[] }>('/announcements?limit=50')]);
        setProfile(p.student); setResults(res.data); setTimetable(tt.data); setAttendance(att); setAnnouncements(ann.data);
      } catch (e) { notify(errText(e), 'error'); } finally { setLoading(false); }
    })();
  }, []);
  const groups = useMemo(() => { const map = new Map<string, any[]>(); for (const r of results) { const key = `${r.session.name} • ${r.term.name}`; if (!map.has(key)) map.set(key, []); map.get(key)!.push(r); } return [...map.entries()]; }, [results]);
  if (loading) return <><div className="portal-welcome"><h1>Student portal</h1><p>Loading your school day...</p></div><Spinner label="Loading student portal" /></>;
  if (!studentId || !profile) return <div className="empty-card"><EmptyState icon={GraduationCap} title="Student record not linked" text="Your account is not linked to a student record yet. Please contact your school administrator." /></div>;

  const dayNow = new Date().getDay() === 0 ? 7 : new Date().getDay();
  const daySlots = (day: number) => timetable.filter((s) => s.dayOfWeek === day).sort((a, b) => a.startTime.localeCompare(b.startTime));
  const todaySlots = daySlots(dayNow);
  const upcoming = daySlots(dayNow).length ? daySlots(dayNow) : [1, 2, 3, 4, 5, 6].map((d) => ({ day: d, slots: daySlots(d) })).find((x) => x.slots.length)?.slots ?? [];
  const dayNames = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const downloadReport = async () => { try { await downloadFile(`/results/report-card/${studentId}/pdf`, 'report-card.pdf'); notify('Report card downloaded'); } catch (e) { notify(errText(e), 'error'); } };
  const recentResults = results.slice(0, 5);

  if (section === 'home') {
    return (
      <>
        <div className="portal-welcome"><h1>Hello, {user?.firstName}</h1><p>Welcome to your learning space at {school?.name}.</p></div>
        <div className="hero-card student-hero">
          <span className="eyebrow">Your school day</span>
          <h2>{todaySlots.length ? `${todaySlots.length} lesson${todaySlots.length === 1 ? '' : 's'} today.` : 'No lessons scheduled today.'}</h2>
          <p>You are in {profile.class?.name ?? 'your class'}. Your attendance rate is {profile.attendanceSummary.rate}% and {results.length} published result{results.length === 1 ? '' : 's'} are available.</p>
          <div className="hero-metrics"><div className="hero-metric"><strong>{profile.attendanceSummary.rate}%</strong><span>Attendance</span></div><div className="hero-metric"><strong>{results.length}</strong><span>Published results</span></div><div className="hero-metric"><strong>{timetable.length}</strong><span>Weekly periods</span></div></div>
          <div className="hero-actions"><Link to="/student/results" className="btn btn-primary btn-sm">View my results <ArrowRight size={14} /></Link><Link to="/student/timetable" className="btn btn-sm" style={{ background: 'rgba(255,255,255,.1)', color: '#fff' }}>My timetable</Link></div>
        </div>
        <div className="portal-grid">
          <div className="flex-col gap-20">
            <Card><div className="card-head"><div><h3>{todaySlots.length ? "Today's lessons" : 'Next lessons'}</h3><p>{todaySlots.length ? dayNames[dayNow] : 'Your next scheduled day'}</p></div><Link to="/student/timetable" className="link small">Full timetable</Link></div>{upcoming.length === 0 ? <EmptyState icon={CalendarDays} title="No lessons scheduled" text="Your timetable will appear here when the school publishes it." /> : <div className="schedule-timeline">{upcoming.map((s: any) => <div className="timeline-item" key={s.id}><div className="timeline-time">{s.startTime}</div><div className="timeline-card"><strong>{s.subject.name}</strong><small>{s.startTime} – {s.endTime} • {s.teacher.firstName} {s.teacher.lastName}{s.room ? ` • ${s.room}` : ''}</small></div></div>)}</div>}</Card>
            <Card><div className="card-head"><div><h3>Recent results</h3><p>Published by your school</p></div><Link to="/student/results" className="link small">All results</Link></div>{recentResults.length === 0 ? <EmptyState icon={FileBarChart2} title="No results published yet" text="Your results will appear here after the school publishes them." /> : <div className="table-wrap"><table className="table"><thead><tr><th>Subject</th><th>Term</th><th className="right">Total</th><th>Grade</th></tr></thead><tbody>{recentResults.map((r) => <tr key={r.id}><td><div className="cell-title">{r.subject.name}</div><div className="cell-sub">{r.session.name}</div></td><td>{r.term.name}</td><td className="right strong mono">{r.total}%</td><td><span className="grade-pill">{r.grade}</span></td></tr>)}</tbody></table></div>}</Card>
          </div>
          <div className="flex-col gap-20">
            <Card><div className="card-head"><div><h3>Attendance summary</h3><p>Your recent attendance</p></div><Link to="/student/attendance" className="link small">Details</Link></div><div className="summary-row"><div className="summary-tile"><small>Present</small><strong>{attendance?.summary?.PRESENT ?? 0}</strong></div><div className="summary-tile"><small>Late</small><strong>{attendance?.summary?.LATE ?? 0}</strong></div><div className="summary-tile"><small>Absent</small><strong>{attendance?.summary?.ABSENT ?? 0}</strong></div><div className="summary-tile"><small>Excused</small><strong>{attendance?.summary?.EXCUSED ?? 0}</strong></div></div><div className="mt-16"><div className="metric-line"><span className="muted small">Attendance rate</span><strong>{attendance?.summary?.rate ?? 0}%</strong></div><div className="progress"><span style={{ width: `${attendance?.summary?.rate ?? 0}%` }} /></div></div></Card>
            <Card><div className="card-head"><div><h3>School news</h3><p>Latest announcements</p></div><Link to="/student/announcements" className="link small">All news</Link></div>{announcements.length === 0 ? <p className="muted small">No announcements yet.</p> : <div className="card-list">{announcements.slice(0, 3).map((a) => <div className="list-item" key={a.id}><span className="list-icon lime"><Megaphone size={15} /></span><div className="grow"><div className="strong small">{a.title}</div><div className="tiny muted">{fmtDate(a.createdAt)}</div></div></div>)}</div>}</Card>
          </div>
        </div>
      </>
    );
  }

  if (section === 'results') {
    return (
      <>
        <div className="portal-welcome"><h1>My results</h1><p>These are your officially published results. Scores appear only after the school publishes them.</p></div>
        <div className="portal-tile mb-16"><span className="list-icon lime"><FileBarChart2 size={18} /></span><div className="grow"><strong>My report card</strong><small>Download a PDF for the current term when your results are published.</small></div><Btn size="sm" icon={Download} onClick={() => void downloadReport()}>Report card PDF</Btn></div>
        {results.length === 0 ? <div className="empty-card"><EmptyState icon={FileBarChart2} title="No results published yet" text="Keep learning. Your published results will appear here." /></div> : <div className="flex-col gap-20">{groups.map(([label, rows]) => <Card key={label}><div className="card-head"><div><h3>{label}</h3><p>{rows.length} subject{rows.length === 1 ? '' : 's'}</p></div><Badge tone="lime">PUBLISHED</Badge></div><div className="table-wrap"><table className="table"><thead><tr><th>Subject</th><th className="center">CA</th><th className="center">Exam</th><th className="center">Total</th><th>Grade</th><th>Remark</th></tr></thead><tbody>{rows.map((r) => <tr key={r.id}><td><div className="cell-title">{r.subject.name}</div><div className="cell-sub">{r.subject.code}</div></td><td className="center">{r.caScore}</td><td className="center">{r.examScore}</td><td className="center strong mono">{r.total}%</td><td><span className="grade-pill">{r.grade}</span></td><td className="muted">{r.remark ?? '--'}</td></tr>)}</tbody></table></div></Card>)}</div>}
      </>
    );
  }

  if (section === 'timetable') {
    return (
      <>
        <div className="portal-welcome"><h1>My timetable</h1><p>Your weekly lessons for {profile.class?.name ?? 'your class'}.</p></div>
        <div className="tabs" style={{ width: 'fit-content', maxWidth: '100%' }}><div className="day-tabs" style={{ padding: 0 }}>{[1, 2, 3, 4, 5, 6].map((d) => <button key={d} className={`day-tab ${dayTab === d ? 'active' : ''}`} onClick={() => setDayTab(d)}>{dayNames[d].slice(0, 3)}</button>)}</div></div>
        {daySlots(dayTab).length === 0 ? <div className="empty-card"><EmptyState icon={CalendarDays} title={`No lessons on ${dayNames[dayTab]}`} text="Pick another day to see your lessons." /></div> : <div className="schedule-timeline">{daySlots(dayTab).map((s) => <div className="timeline-item" key={s.id}><div className="timeline-time">{s.startTime}</div><div className="timeline-card"><strong>{s.subject.name}</strong><small>{s.startTime} – {s.endTime} • {s.teacher.firstName} {s.teacher.lastName}{s.room ? ` • ${s.room}` : ''}</small></div></div>)}</div>}
      </>
    );
  }

  if (section === 'attendance') {
    const a = attendance;
    return (
      <>
        <div className="portal-welcome"><h1>My attendance</h1><p>Your attendance record at school.</p></div>
        <div className="stat-grid mb-20"><StatCard label="Attendance rate" value={`${a?.summary?.rate ?? 0}%`} hint="Present or late" icon={CalendarCheck} tone="lime" /><StatCard label="Present" value={a?.summary?.PRESENT ?? 0} hint="Days in school" icon={CheckCircle2} tone="navy" /><StatCard label="Absent" value={a?.summary?.ABSENT ?? 0} hint="Days missed" icon={CalendarDays} tone="rose" /><StatCard label="Late / excused" value={`${a?.summary?.LATE ?? 0} / ${a?.summary?.EXCUSED ?? 0}`} hint="Arrived late or excused" icon={Clock} tone="amber" /></div>
        <Card><div className="card-head"><div><h3>Attendance history</h3><p>Most recent days first</p></div></div>{!a || a.data.length === 0 ? <EmptyState icon={CalendarCheck} title="No attendance yet" text="Your attendance records will show here." /> : <div className="table-wrap"><table className="table"><thead><tr><th>Date</th><th>Session</th><th>Status</th><th>Remark</th></tr></thead><tbody>{a.data.map((r: any) => <tr key={r.id}><td className="strong">{fmtDate(r.date, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}</td><td className="capitalize">{r.session.replace('_', ' ').toLowerCase()}</td><td><Badge>{r.status}</Badge></td><td className="muted">{r.remark ?? '--'}</td></tr>)}</tbody></table></div>}</Card>
      </>
    );
  }

  return (
    <>
      <div className="portal-welcome"><h1>School news</h1><p>Announcements for students and the whole school.</p></div>
      {announcements.length === 0 ? <div className="empty-card"><EmptyState icon={Megaphone} title="No announcements yet" text="School updates will appear here." /></div> : <div className="flex-col gap-16">{announcements.map((a) => <div className="announce-card" key={a.id}><div className="flex gap-8 flex-wrap"><Badge tone={a.audience === 'CLASS' ? 'blue' : 'lime'}>{a.audience}{a.class ? ` • ${a.class.name}` : ''}</Badge></div><h3 className="mt-8">{a.title}</h3><p>{a.body}</p><div className="announce-meta"><span>{a.createdBy.firstName} {a.createdBy.lastName}</span><span>•</span><span>{fmtDate(a.createdAt, { day: '2-digit', month: 'short', year: 'numeric' })}</span></div></div>)}</div>}
    </>
  );
}
