import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CheckCircle2, Download, FileBarChart2, History, Pencil, Save, Send, Settings2 } from 'lucide-react';
import { api, downloadFile, errText, fmtDate, qs } from '../api';
import { useAuth } from '../auth';
import { Badge, Btn, Card, EmptyState, Field, Modal, Notice, PageHeader, Spinner, StatCard, Tabs, useToast } from '../components/ui';

export function ResultsPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const isAdmin = user?.role === 'SCHOOL_ADMIN' || user?.role === 'PLATFORM_ADMIN';
  const [tab, setTab] = useState('entry');
  const [classes, setClasses] = useState<any[]>([]); const [sessions, setSessions] = useState<any[]>([]);
  const [classId, setClassId] = useState(''); const [subjectId, setSubjectId] = useState(''); const [sessionId, setSessionId] = useState(''); const [termId, setTermId] = useState('');
  const [scheme, setScheme] = useState<any>(null); const [students, setStudents] = useState<any[]>([]); const [existing, setExisting] = useState<any[]>([]);
  const [scores, setScores] = useState<Record<string, { ca: string; exam: string }>>({}); const [loading, setLoading] = useState(false); const [saving, setSaving] = useState(false);
  const [review, setReview] = useState<any[]>([]); const [statusFilter, setStatusFilter] = useState('');
  const [schemeOpen, setSchemeOpen] = useState(false); const [schemeForm, setSchemeForm] = useState({ caMax: 40, examMax: 60, caWeight: 40, examWeight: 60 });
  const [correcting, setCorrecting] = useState<any>(null); const [correctForm, setCorrectForm] = useState({ caScore: '', examScore: '', reason: '' });
  const [history, setHistory] = useState<any>(null); const [report, setReport] = useState<any>(null); const [reportStudent, setReportStudent] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const [c, se] = await Promise.all([api<{ data: any[] }>('/classes'), api<{ data: any[] }>('/sessions')]);
        setClasses(c.data); setSessions(se.data);
        const current = se.data.find((s: any) => s.isCurrent) ?? se.data[0];
        setSessionId(current?.id ?? '');
        const term = current?.terms?.find((t: any) => t.isCurrent) ?? current?.terms?.[0];
        setTermId(term?.id ?? '');
        const first = c.data[0];
        setClassId(first?.id ?? ''); setSubjectId(first?.subjects?.[0]?.subjectId ?? '');
      } catch (e) { notify(errText(e), 'error'); }
    })();
  }, []);

  const currentClass = classes.find((c) => c.id === classId);
  const subjects = currentClass?.subjects ?? [];
  const currentSession = sessions.find((s) => s.id === sessionId);
  const terms = currentSession?.terms ?? [];

  useEffect(() => {
    if (!classId) return;
    const cls = classes.find((c) => c.id === classId);
    if (!cls?.subjects?.some((s: any) => s.subjectId === subjectId)) setSubjectId(cls?.subjects?.[0]?.subjectId ?? '');
  }, [classId, classes]);
  useEffect(() => {
    if (!currentSession) return;
    if (!currentSession.terms?.some((t: any) => t.id === termId)) setTermId((currentSession.terms?.find((t: any) => t.isCurrent) ?? currentSession.terms?.[0])?.id ?? '');
  }, [sessionId, sessions]);

  const loadScheme = async () => { if (!sessionId) { setScheme(null); return; } try { const r = await api(`/results/schemes${qs({ sessionId })}`); setScheme({ ...r.effective, isCustom: r.data.some((s: any) => s.sessionId === sessionId) }); setSchemeForm({ caMax: r.effective.caMax, examMax: r.effective.examMax, caWeight: r.effective.caWeight, examWeight: r.effective.examWeight }); } catch (e) { notify(errText(e), 'error'); } };
  useEffect(() => { void loadScheme(); }, [sessionId]);

  const loadEntry = async () => {
    if (!classId || !subjectId || !sessionId || !termId) { setStudents([]); setExisting([]); return; }
    setLoading(true);
    try {
      await loadScheme();
      const [st, res] = await Promise.all([api<{ data: any[] }>(`/students${qs({ classId, status: 'ACTIVE', limit: 100 })}`), api<{ data: any[] }>(`/results${qs({ classId, subjectId, sessionId, termId, limit: 100 })}`)]);
      setStudents(st.data); setExisting(res.data);
      const map: Record<string, { ca: string; exam: string }> = {};
      for (const s of st.data) { const r = res.data.find((x: any) => x.studentId === s.id); map[s.id] = { ca: r ? String(r.caScore) : '', exam: r ? String(r.examScore) : '' }; }
      setScores(map);
    } catch (e) { notify(errText(e), 'error'); } finally { setLoading(false); }
  };
  useEffect(() => { if (tab === 'entry' || tab === 'review' || tab === 'report') void loadEntry(); }, [classId, subjectId, sessionId, termId, tab]);

  const loadReview = async () => {
    if (!classId || !subjectId || !sessionId || !termId) { setReview([]); return; }
    try { const r = await api<{ data: any[] }>(`/results${qs({ classId, subjectId, sessionId, termId, status: statusFilter, limit: 100 })}`); setReview(r.data); } catch (e) { notify(errText(e), 'error'); }
  };
  useEffect(() => { if (tab === 'review') void loadReview(); }, [tab, classId, subjectId, sessionId, termId, statusFilter]);

  const loadReport = async () => {
    if (!classId || !sessionId || !termId) { setReport(null); return; }
    try { setReport(await api(`/results/class-summary${qs({ classId, sessionId, termId })}`)); } catch (e) { notify(errText(e), 'error'); }
  };
  useEffect(() => { if (tab === 'report') void loadReport(); }, [tab, classId, sessionId, termId]);

  const liveTotal = (ca: string, exam: string) => {
    if (!scheme || ca === '' || exam === '') return null;
    const caN = Number(ca); const exN = Number(exam); if (!Number.isFinite(caN) || !Number.isFinite(exN)) return null;
    return Math.round(((caN / scheme.caMax) * scheme.caWeight + (exN / scheme.examMax) * scheme.examWeight) * 100) / 100;
  };
  const isLocked = (studentId: string) => { const r = existing.find((x) => x.studentId === studentId); return !!r && (r.status === 'APPROVED' || r.status === 'PUBLISHED' || (!isAdmin && r.status === 'SUBMITTED')); };

  const saveScores = async (thenSubmit: boolean) => {
    const records: any[] = [];
    for (const s of students) {
      if (isLocked(s.id)) continue;
      const sc = scores[s.id]; if (!sc || sc.ca === '' || sc.exam === '') continue;
      records.push({ studentId: s.id, caScore: Number(sc.ca), examScore: Number(sc.exam) });
    }
    if (!records.length) { notify('Enter CA and exam scores for at least one editable student', 'error'); return; }
    if (records.some((r) => !Number.isFinite(r.caScore) || !Number.isFinite(r.examScore))) { notify('Scores must be numbers', 'error'); return; }
    setSaving(true);
    try {
      const res = await api<{ saved: number; status: string; results: any[] }>('/results/bulk', { method: 'POST', body: { classId, subjectId, sessionId, termId, records } });
      if (thenSubmit) {
        const submittedIds = res.results.filter((r) => r.status === 'DRAFT' || r.status === 'SUBMITTED').map((r) => r.id);
        for (const id of submittedIds) await api(`/results/${id}/submit`, { method: 'POST', body: {} });
        notify(`${submittedIds.length} results saved and submitted for review`);
      } else notify(`${res.saved} results saved`);
      await loadEntry(); if (tab === 'review') await loadReview();
    } catch (e) { notify(errText(e), 'error'); } finally { setSaving(false); }
  };

  const submitOne = async (r: any) => { try { await api(`/results/${r.id}/submit`, { method: 'POST', body: {} }); notify('Result submitted for review'); await loadReview(); await loadEntry(); } catch (e) { notify(errText(e), 'error'); } };
  const approveOne = async (r: any) => { try { await api(`/results/${r.id}/approve`, { method: 'POST', body: {} }); notify('Result approved'); await loadReview(); } catch (e) { notify(errText(e), 'error'); } };
  const publishOne = async (r: any) => { try { await api(`/results/${r.id}/publish`, { method: 'POST', body: {} }); notify('Result published to students and parents'); await loadReview(); await loadEntry(); } catch (e) { notify(errText(e), 'error'); } };
  const bulk = async (kind: 'approve-bulk' | 'publish-bulk') => { setSaving(true); try { const r = await api<any>(`/results/${kind}`, { method: 'POST', body: { classId, subjectId, sessionId, termId } }); notify(kind === 'approve-bulk' ? `${r.approved} results approved` : `${r.published} results published`); await loadReview(); await loadEntry(); } catch (e) { notify(errText(e), 'error'); } finally { setSaving(false); } };
  const openCorrect = (r: any) => { setCorrecting(r); setCorrectForm({ caScore: String(r.caScore), examScore: String(r.examScore), reason: '' }); };
  const saveCorrection = async (e: FormEvent) => { e.preventDefault(); setSaving(true); try { await api(`/results/${correcting.id}`, { method: 'PATCH', body: { caScore: Number(correctForm.caScore), examScore: Number(correctForm.examScore), reason: correctForm.reason } }); notify('Result corrected and audit history updated'); setCorrecting(null); await loadReview(); await loadEntry(); } catch (err) { notify(errText(err), 'error'); } finally { setSaving(false); } };
  const openHistory = async (r: any) => { try { setHistory(await api(`/results/${r.id}/history`)); } catch (e) { notify(errText(e), 'error'); } };
  const saveScheme = async (e: FormEvent) => { e.preventDefault(); setSaving(true); try { await api('/results/schemes', { method: 'PUT', body: { sessionId, ...schemeForm } }); notify('Assessment scheme saved for this session'); setSchemeOpen(false); await loadScheme(); await loadEntry(); } catch (err) { notify(errText(err), 'error'); } finally { setSaving(false); } };
  const downloadReport = async () => { if (!reportStudent) { notify('Select a student first', 'error'); return; } try { await downloadFile(`/results/report-card/${reportStudent}/pdf${qs({ sessionId, termId })}`, 'report-card.pdf'); notify('Report card downloaded'); } catch (e) { notify(errText(e), 'error'); } };

  const editableCount = students.filter((s) => !isLocked(s.id) && scores[s.id]?.ca !== '' && scores[s.id]?.exam !== '').length;
  const chartData = useMemo(() => (report?.subjects ?? []).map((s: any) => ({ name: s.subject.code, average: s.average })), [report]);
  const contextBar = (
    <div className="toolbar">
      <select className="select" style={{ maxWidth: 180 }} value={classId} onChange={(e) => setClassId(e.target.value)}><option value="">Select class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <select className="select" style={{ maxWidth: 180 }} value={subjectId} onChange={(e) => setSubjectId(e.target.value)}><option value="">Select subject</option>{subjects.map((a: any) => <option key={a.subjectId} value={a.subjectId}>{a.subject.name}{!isAdmin && a.teacherId !== user?.id ? ' (view)' : ''}</option>)}</select>
      <select className="select" style={{ maxWidth: 150 }} value={sessionId} onChange={(e) => setSessionId(e.target.value)}><option value="">Session</option>{sessions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      <select className="select" style={{ maxWidth: 160 }} value={termId} onChange={(e) => setTermId(e.target.value)}><option value="">Term</option>{terms.map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
    </div>
  );

  return (
    <>
      <PageHeader eyebrow="Academic results" title="Results & report cards" subtitle="Enter scores, review submissions, approve and publish. Parents and students only see published results." actions={isAdmin && scheme ? <Btn variant="outline" icon={Settings2} onClick={() => setSchemeOpen(true)}>Assessment scheme</Btn> : undefined} />
      <Tabs active={tab} onChange={setTab} items={[{ key: 'entry', label: isAdmin ? 'Score entry' : 'My score entry' }, { key: 'review', label: 'Review & publish', count: review.length }, { key: 'report', label: 'Class report & report cards' }]} />
      {tab !== 'report' && contextBar}
      {scheme && tab !== 'report' && <Notice tone="info"><span><strong>Session scheme:</strong> CA max {scheme.caMax} (weight {scheme.caWeight}%), Exam max {scheme.examMax} (weight {scheme.examWeight}%). Total = weighted CA + weighted exam, out of 100.</span></Notice>}
      <div className="mt-16" />

      {tab === 'entry' && (loading ? <Spinner label="Loading score sheet" /> : !classId || !subjectId || !termId ? <div className="empty-card"><EmptyState icon={FileBarChart2} title="Choose class, subject and term" text="Select the class, subject, academic session and term to open the score sheet." /></div> : students.length === 0 ? <div className="empty-card"><EmptyState icon={FileBarChart2} title="No active students in this class" text="Assign students to this class before entering results." /></div> : (
        <div className="card">
          <div className="result-banner"><div><strong className="strong">{currentClass?.name} • {subjects.find((a: any) => a.subjectId === subjectId)?.subject.name}</strong><div className="muted small mt-8">{editableCount} score{editableCount === 1 ? '' : 's'} ready to save. Approved, published or (for teachers) submitted scores are locked.</div></div><div className="flex gap-8 flex-wrap">{isAdmin ? <Btn icon={Save} loading={saving} onClick={() => void saveScores(false)}>Save for review</Btn> : <><Btn variant="outline" icon={Save} loading={saving} onClick={() => void saveScores(false)}>Save drafts</Btn><Btn icon={Send} loading={saving} onClick={() => void saveScores(true)}>Save & submit</Btn></>}</div></div>
          <div className="table-wrap"><table className="table"><thead><tr><th>Student</th><th className="center">CA / {scheme?.caMax ?? 40}</th><th className="center">Exam / {scheme?.examMax ?? 60}</th><th className="center">Total</th><th>Grade</th><th>Status</th><th /></tr></thead><tbody>
            {students.map((s) => { const sc = scores[s.id] ?? { ca: '', exam: '' }; const r = existing.find((x) => x.studentId === s.id); const locked = isLocked(s.id); const total = liveTotal(sc.ca, sc.exam); const grade = r && total === r.total ? r.grade : ''; return (
              <tr key={s.id}><td><div className="cell-title">{s.firstName} {s.lastName}</div><div className="cell-sub mono">{s.admissionNumber}</div></td>
                <td className="center"><input className="score-input" type="number" min={0} max={scheme?.caMax ?? 40} step="0.5" value={sc.ca} disabled={locked} onChange={(e) => setScores({ ...scores, [s.id]: { ...sc, ca: e.target.value } })} /></td>
                <td className="center"><input className="score-input" type="number" min={0} max={scheme?.examMax ?? 60} step="0.5" value={sc.exam} disabled={locked} onChange={(e) => setScores({ ...scores, [s.id]: { ...sc, exam: e.target.value } })} /></td>
                <td className="center strong mono">{total !== null ? total : r?.total ?? '--'}</td><td>{r?.grade ? <span className="grade-pill">{r.grade}</span> : <span className="muted">--</span>}</td><td>{r ? <Badge>{r.status}</Badge> : <Badge tone="neutral">NOT SAVED</Badge>}</td>
                <td className="right">{r?.status === 'DRAFT' && <Btn size="sm" variant="outline" icon={Send} onClick={() => void submitOne(r)}>Submit</Btn>}{r ? <Btn size="sm" variant="ghost" icon={History} onClick={() => void openHistory(r)}>History</Btn> : null}</td></tr>
            ); })}
          </tbody></table></div>
        </div>
      ))}

      {tab === 'review' && (
        <div className="card">
          <div className="card-head flex-wrap"><div><h3>Review & publish</h3><p>Draft → Submitted → Approved → Published. Parents and students never see earlier states.</p></div>{isAdmin && <div className="flex gap-8 flex-wrap"><select className="select input-sm" style={{ width: 160 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="">All statuses</option><option value="SUBMITTED">Submitted</option><option value="APPROVED">Approved</option><option value="PUBLISHED">Published</option><option value="DRAFT">Draft</option></select><Btn size="sm" variant="outline" loading={saving} onClick={() => void bulk('approve-bulk')}>Approve all submitted</Btn><Btn size="sm" loading={saving} icon={CheckCircle2} onClick={() => void bulk('publish-bulk')}>Publish all approved</Btn></div>}</div>
          {!classId || !subjectId || !termId ? <EmptyState icon={FileBarChart2} title="Choose class, subject and term" text="Select a context above to review results." /> : review.length === 0 ? <EmptyState icon={FileBarChart2} title="No results in this state" text="Save scores from the entry tab, then review them here." /> : (
            <div className="table-wrap"><table className="table"><thead><tr><th>Student</th><th className="center">CA</th><th className="center">Exam</th><th className="center">Total</th><th>Grade</th><th>Status</th><th>Updated</th><th /></tr></thead><tbody>
              {review.map((r) => <tr key={r.id}><td><div className="cell-title">{r.student.firstName} {r.student.lastName}</div><div className="cell-sub mono">{r.student.admissionNumber}</div></td><td className="center">{r.caScore}</td><td className="center">{r.examScore}</td><td className="center strong">{r.total}</td><td><span className="grade-pill">{r.grade}</span></td><td><Badge>{r.status}</Badge></td><td className="muted nowrap">{fmtDate(r.updatedAt, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                <td className="right"><div className="cell-actions">{r.status === 'DRAFT' && <Btn size="sm" variant="outline" icon={Send} onClick={() => void submitOne(r)}>Submit</Btn>}{isAdmin && r.status === 'SUBMITTED' && <Btn size="sm" icon={CheckCircle2} onClick={() => void approveOne(r)}>Approve</Btn>}{isAdmin && r.status === 'APPROVED' && <Btn size="sm" icon={CheckCircle2} onClick={() => void publishOne(r)}>Publish</Btn>}{isAdmin && <Btn size="sm" variant="ghost" icon={Pencil} onClick={() => openCorrect(r)}>Correct</Btn>}<Btn size="sm" variant="ghost" icon={History} onClick={() => void openHistory(r)}>History</Btn></div></td></tr>)}
            </tbody></table></div>
          )}
        </div>
      )}

      {tab === 'report' && (
        <div className="flex-col gap-20">
          {!classId || !sessionId || !termId ? <div className="empty-card"><EmptyState icon={FileBarChart2} title="Choose class, session and term" text="Select the report context above." /></div> : !report ? <Spinner label="Loading class report" /> : <>
            <div className="stat-grid"><StatCard label="Published average" value={report.overall.average !== null ? `${report.overall.average}%` : '--'} hint={`${report.overall.results} results recorded`} icon={FileBarChart2} tone="navy" /><StatCard label="Pass rate" value={report.overall.passRate !== null ? `${report.overall.passRate}%` : '--'} hint="Scores at or above the pass mark" icon={CheckCircle2} tone="lime" /><StatCard label="Students with results" value={report.overall.students} hint={`${report.class.name}`} icon={FileBarChart2} tone="sky" /><StatCard label="Published results" value={report.overall.published} hint="Visible to families" icon={CheckCircle2} tone="amber" /></div>
            <div className="split-main">
              <Card><div className="card-head"><div><h3>Subject averages</h3><p>{report.class.name} • average score out of 100</p></div></div>{chartData.length === 0 ? <EmptyState icon={FileBarChart2} title="No results yet" text="Enter and publish results to see performance." /> : <div className="chart-box"><ResponsiveContainer width="100%" height="100%"><BarChart data={chartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf1eb" /><XAxis dataKey="name" axisLine={false} tickLine={false} /><YAxis domain={[0, 100]} axisLine={false} tickLine={false} /><Tooltip formatter={(v) => `${v}%`} contentStyle={{ borderRadius: 12, border: '1px solid #e3e9e1', fontSize: 12 }} /><Bar dataKey="average" name="Average" radius={[8, 8, 0, 0]} maxBarSize={46}>{chartData.map((_: any, i: number) => <Cell key={i} fill={i % 2 === 0 ? '#0e1f33' : '#9ac74a'} />)}</Bar></BarChart></ResponsiveContainer></div>}</Card>
              <Card><div className="card-head"><div><h3>Report cards</h3><p>Download official PDF report cards. Only published results are included.</p></div></div><div className="flex-col gap-16"><Field label="Student"><select className="select" value={reportStudent} onChange={(e) => setReportStudent(e.target.value)}><option value="">Select a student</option>{students.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.admissionNumber})</option>)}</select></Field><Btn icon={Download} onClick={() => void downloadReport()} disabled={!reportStudent}>Download report card PDF</Btn><Notice tone="info">A report card exists only when at least one result for the selected term has been officially published.</Notice></div></Card>
            </div>
            <Card><div className="card-head"><div><h3>Subject breakdown</h3><p>Counts, average, range and pass rate for {report.class.name}</p></div></div>{report.subjects.length === 0 ? <EmptyState icon={FileBarChart2} title="No results in this term" text="Nothing has been recorded for this class and term yet." /> : <div className="table-wrap"><table className="table"><thead><tr><th>Subject</th><th>Results</th><th>Average</th><th>Highest</th><th>Lowest</th><th>Pass rate</th><th>Published</th></tr></thead><tbody>{report.subjects.map((s: any) => <tr key={s.subject.id}><td><div className="cell-title">{s.subject.name}</div><div className="cell-sub">{s.subject.code}</div></td><td>{s.count}</td><td className="strong">{s.average}%</td><td>{s.highest}</td><td>{s.lowest}</td><td><Badge tone={s.passRate >= 70 ? 'green' : s.passRate >= 50 ? 'amber' : 'red'}>{s.passRate}%</Badge></td><td>{s.published} of {s.count}</td></tr>)}</tbody></table></div>}</Card>
          </>}
        </div>
      )}

      <Modal open={schemeOpen} title="Assessment scheme" subtitle={`${currentSession?.name ?? ''} • CA and exam weights must add up to 100`} onClose={() => setSchemeOpen(false)} footer={<><Btn variant="ghost" onClick={() => setSchemeOpen(false)}>Cancel</Btn><Btn type="submit" form="scheme-form" loading={saving}>Save scheme</Btn></>}>
        <form id="scheme-form" className="form-grid" onSubmit={saveScheme}><Field label="CA maximum score" required><input className="input" type="number" min={1} max={100} value={schemeForm.caMax} onChange={(e) => setSchemeForm({ ...schemeForm, caMax: Number(e.target.value) })} required /></Field><Field label="Exam maximum score" required><input className="input" type="number" min={1} max={100} value={schemeForm.examMax} onChange={(e) => setSchemeForm({ ...schemeForm, examMax: Number(e.target.value) })} required /></Field><Field label="CA weight (%)" required><input className="input" type="number" min={0} max={100} value={schemeForm.caWeight} onChange={(e) => setSchemeForm({ ...schemeForm, caWeight: Number(e.target.value) })} required /></Field><Field label="Exam weight (%)" required><input className="input" type="number" min={0} max={100} value={schemeForm.examWeight} onChange={(e) => setSchemeForm({ ...schemeForm, examWeight: Number(e.target.value) })} required /></Field><div className="span-2"><Notice tone="warn">Changing the scheme affects new score saves and corrections. Existing totals stay as recorded.</Notice></div></form>
      </Modal>
      <Modal open={!!correcting} title="Correct result" subtitle={correcting ? `${correcting.student.firstName} ${correcting.student.lastName} • ${correcting.subject.name}` : ''} onClose={() => setCorrecting(null)} footer={<><Btn variant="ghost" onClick={() => setCorrecting(null)}>Cancel</Btn><Btn type="submit" form="correct-form" loading={saving}>Save correction</Btn></>}>
        <form id="correct-form" className="flex-col gap-16" onSubmit={saveCorrection}><div className="form-grid"><Field label={`CA score (max ${scheme?.caMax ?? 40})`} required><input className="input" type="number" min={0} max={scheme?.caMax ?? 40} step="0.5" value={correctForm.caScore} onChange={(e) => setCorrectForm({ ...correctForm, caScore: e.target.value })} required /></Field><Field label={`Exam score (max ${scheme?.examMax ?? 60})`} required><input className="input" type="number" min={0} max={scheme?.examMax ?? 60} step="0.5" value={correctForm.examScore} onChange={(e) => setCorrectForm({ ...correctForm, examScore: e.target.value })} required /></Field></div><Field label="Reason for correction" required hint="Stored permanently with the before and after scores."><textarea className="textarea" value={correctForm.reason} onChange={(e) => setCorrectForm({ ...correctForm, reason: e.target.value })} minLength={3} required /></Field></form>
      </Modal>
      <Modal open={!!history} title="Result audit history" subtitle={history ? `${history.result.student.firstName} ${history.result.student.lastName} • ${history.result.subject.name}` : ''} onClose={() => setHistory(null)} size="lg">
        {history && <div className="flex-col gap-12"><div className="detail-grid"><div className="detail-item"><small>Current total</small><strong>{history.result.total} ({history.result.grade})</strong></div><div className="detail-item"><small>Status</small><Badge>{history.result.status}</Badge></div><div className="detail-item"><small>Audit entries</small><strong>{history.result.audits.length}</strong></div></div>{history.result.audits.length === 0 ? <p className="muted small">No corrections or changes have been recorded for this result.</p> : history.result.audits.map((a: any) => <div className="panel" key={a.id}><div className="flex-between flex-wrap"><Badge tone="navy">{a.action.replaceAll('_', ' ')}</Badge><span className="tiny muted">{fmtDate(a.createdAt, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} • {a.changedBy.firstName} {a.changedBy.lastName}</span></div><p className="small mt-8"><strong>Previous:</strong> CA {a.previous.caScore}, Exam {a.previous.examScore}, Total {a.previous.total} ({a.previous.grade}) → <strong>New:</strong> CA {a.next.caScore}, Exam {a.next.examScore}, Total {a.next.total} ({a.next.grade})</p>{a.reason && <p className="small muted mt-8">Reason: {a.reason}</p>}</div>)}</div>}
      </Modal>
    </>
  );
}
