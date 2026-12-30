import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { BookOpen, CalendarDays, CheckCircle2, Clock, Pencil, Plus, Save, Trash2, Users } from 'lucide-react';
import { api, errText, fmtDate, qs } from '../api';
import { useAuth } from '../auth';
import { Badge, Btn, EmptyState, Field, Modal, Notice, PageHeader, Spinner, Tabs, useToast } from '../components/ui';

const LEVELS = [{ value: 'NURSERY', label: 'Nursery' }, { value: 'PRIMARY', label: 'Primary' }, { value: 'JUNIOR_SECONDARY', label: 'Junior secondary' }, { value: 'SENIOR_SECONDARY', label: 'Senior secondary' }];
const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function ClassesPage() {
  const { notify } = useToast();
  const [tab, setTab] = useState('classes');
  const [classes, setClasses] = useState<any[]>([]); const [subjects, setSubjects] = useState<any[]>([]); const [sessions, setSessions] = useState<any[]>([]); const [teachers, setTeachers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [classModal, setClassModal] = useState(false); const [editingClass, setEditingClass] = useState<any>(null); const [classForm, setClassForm] = useState({ name: '', level: 'JUNIOR_SECONDARY', capacity: 40, classTeacherId: '' });
  const [subjectModal, setSubjectModal] = useState(false); const [editingSubject, setEditingSubject] = useState<any>(null); const [subjectForm, setSubjectForm] = useState({ name: '', code: '', description: '' });
  const [assignClass, setAssignClass] = useState<any>(null); const [assignForm, setAssignForm] = useState({ subjectId: '', teacherId: '' });
  const [sessionForm, setSessionForm] = useState({ name: '', startDate: '', endDate: '', isCurrent: false });
  const [termForm, setTermForm] = useState({ sessionId: '', name: '', startDate: '', endDate: '', isCurrent: false });
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try { const [c, s, se, meta] = await Promise.all([api<{ data: any[] }>('/classes'), api<{ data: any[] }>('/subjects'), api<{ data: any[] }>('/sessions'), api('/meta/options')]); setClasses(c.data); setSubjects(s.data); setSessions(se.data); setTeachers(meta.teachers); }
    catch (e) { notify(errText(e), 'error'); } finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  const openClass = (c?: any) => { setEditingClass(c ?? null); setClassForm(c ? { name: c.name, level: c.level, capacity: c.capacity, classTeacherId: c.classTeacher?.id ?? '' } : { name: '', level: 'JUNIOR_SECONDARY', capacity: 40, classTeacherId: '' }); setClassModal(true); };
  const saveClass = async (e: FormEvent) => { e.preventDefault(); setSaving(true); try { const body = { ...classForm, capacity: Number(classForm.capacity), classTeacherId: classForm.classTeacherId || null }; if (editingClass) await api(`/classes/${editingClass.id}`, { method: 'PATCH', body }); else await api('/classes', { method: 'POST', body }); notify(editingClass ? 'Class updated' : 'Class created'); setClassModal(false); await load(); } catch (err) { notify(errText(err), 'error'); } finally { setSaving(false); } };
  const removeClass = async (c: any) => { if (!window.confirm(`Delete class "${c.name}"? This only works when no students or records are linked.`)) return; try { await api(`/classes/${c.id}`, { method: 'DELETE' }); notify('Class deleted'); await load(); } catch (e) { notify(errText(e), 'error'); } };
  const openSubject = (s?: any) => { setEditingSubject(s ?? null); setSubjectForm(s ? { name: s.name, code: s.code, description: s.description ?? '' } : { name: '', code: '', description: '' }); setSubjectModal(true); };
  const saveSubject = async (e: FormEvent) => { e.preventDefault(); setSaving(true); try { const body = { ...subjectForm, description: subjectForm.description || null }; if (editingSubject) await api(`/subjects/${editingSubject.id}`, { method: 'PATCH', body }); else await api('/subjects', { method: 'POST', body }); notify(editingSubject ? 'Subject updated' : 'Subject created'); setSubjectModal(false); await load(); } catch (err) { notify(errText(err), 'error'); } finally { setSaving(false); } };
  const removeSubject = async (s: any) => { if (!window.confirm(`Delete subject "${s.name}"?`)) return; try { await api(`/subjects/${s.id}`, { method: 'DELETE' }); notify('Subject deleted'); await load(); } catch (e) { notify(errText(e), 'error'); } };
  const assignSubject = async (e: FormEvent) => { e.preventDefault(); setSaving(true); try { await api(`/classes/${assignClass.id}/subjects`, { method: 'POST', body: { subjectId: assignForm.subjectId, teacherId: assignForm.teacherId || null } }); notify('Subject assigned to class'); setAssignForm({ subjectId: '', teacherId: '' }); await load(); setAssignClass((await api<{ data: any[] }>('/classes')).data.find((c) => c.id === assignClass.id)); } catch (err) { notify(errText(err), 'error'); } finally { setSaving(false); } };
  const setSubjectTeacher = async (assignment: any, teacherId: string) => { try { await api(`/class-subjects/${assignment.id}`, { method: 'PATCH', body: { teacherId: teacherId || null } }); notify('Teacher assignment updated'); const fresh = (await api<{ data: any[] }>('/classes')).data; setClasses(fresh); setAssignClass(fresh.find((c) => c.id === assignClass.id)); } catch (e) { notify(errText(e), 'error'); } };
  const removeAssignment = async (assignment: any) => { if (!window.confirm('Remove this subject from the class?')) return; try { await api(`/class-subjects/${assignment.id}`, { method: 'DELETE' }); notify('Subject removed from class'); const fresh = (await api<{ data: any[] }>('/classes')).data; setClasses(fresh); setAssignClass(fresh.find((c) => c.id === assignClass.id)); } catch (e) { notify(errText(e), 'error'); } };
  const createSession = async (e: FormEvent) => { e.preventDefault(); setSaving(true); try { await api('/sessions', { method: 'POST', body: sessionForm }); notify('Academic session created'); setSessionForm({ name: '', startDate: '', endDate: '', isCurrent: false }); await load(); } catch (err) { notify(errText(err), 'error'); } finally { setSaving(false); } };
  const makeCurrentSession = async (s: any) => { try { await api(`/sessions/${s.id}`, { method: 'PATCH', body: { isCurrent: true } }); notify('Current session updated'); await load(); } catch (e) { notify(errText(e), 'error'); } };
  const makeCurrentTerm = async (t: any) => { try { await api(`/terms/${t.id}`, { method: 'PATCH', body: { isCurrent: true } }); notify('Current term updated'); await load(); } catch (e) { notify(errText(e), 'error'); } };
  const createTerm = async (e: FormEvent, sessionId: string) => { e.preventDefault(); setSaving(true); try { await api(`/sessions/${sessionId}/terms`, { method: 'POST', body: { name: termForm.name, startDate: termForm.startDate, endDate: termForm.endDate, isCurrent: termForm.isCurrent } }); notify('Term added to session'); setTermForm({ sessionId: '', name: '', startDate: '', endDate: '', isCurrent: false }); await load(); } catch (err) { notify(errText(err), 'error'); } finally { setSaving(false); } };

  return (
    <>
      <PageHeader eyebrow="Academic structure" title="Classes & subjects" subtitle="Define your own class levels, subjects, class teachers, academic sessions and terms." actions={<><Btn variant="outline" icon={Plus} onClick={() => { setTab('subjects'); openSubject(); }}>New subject</Btn><Btn icon={Plus} onClick={() => openClass()}>New class</Btn></>} />
      <Tabs active={tab} onChange={setTab} items={[{ key: 'classes', label: 'Classes', count: classes.length }, { key: 'subjects', label: 'Subjects', count: subjects.length }, { key: 'sessions', label: 'Sessions & terms', count: sessions.length }]} />
      {loading ? <Spinner label="Loading academic structure" /> : tab === 'classes' ? (
        classes.length === 0 ? <div className="empty-card"><EmptyState icon={BookOpen} title="No classes yet" text="Create classes such as Nursery 1, Primary 4 or JSS 1 A. The structure is fully yours." action={<Btn icon={Plus} onClick={() => openClass()}>Create the first class</Btn>} /></div> : (
          <div className="grid-3">
            {classes.map((c) => <div className="card" key={c.id}>
              <div className="flex-between" style={{ alignItems: 'flex-start' }}><div><span className="eyebrow">{LEVELS.find((l) => l.value === c.level)?.label ?? c.level}</span><h3 style={{ fontSize: 18, fontWeight: 800, marginTop: 3 }}>{c.name}</h3></div><Badge tone={c.activeStudents >= c.capacity ? 'red' : 'lime'}>{c.activeStudents}/{c.capacity} students</Badge></div>
              <div className="progress mt-12"><span style={{ width: `${Math.min(100, (c.activeStudents / c.capacity) * 100)}%` }} /></div>
              <p className="small muted mt-12"><strong>Class teacher:</strong> {c.classTeacher ? `${c.classTeacher.firstName} ${c.classTeacher.lastName}` : 'Not assigned'}</p>
              <div className="chip-row mt-12">{c.subjects.length === 0 ? <span className="tiny muted">No subjects assigned yet</span> : c.subjects.map((a: any) => <span className="chip" key={a.id}>{a.subject.code}{a.teacher ? ` • ${a.teacher.lastName}` : ''}</span>)}</div>
              <div className="flex gap-8 flex-wrap mt-16"><Btn size="sm" variant="dark" icon={BookOpen} onClick={() => { setAssignForm({ subjectId: '', teacherId: '' }); setAssignClass(c); }}>Subjects & teachers</Btn><Btn size="sm" variant="outline" icon={Pencil} onClick={() => openClass(c)}>Edit</Btn><Btn size="sm" variant="danger" icon={Trash2} onClick={() => void removeClass(c)}>Delete</Btn></div>
            </div>)}
          </div>
        )
      ) : tab === 'subjects' ? (
        <div className="page-card"><div className="toolbar" style={{ paddingTop: 10 }}></div>{subjects.length === 0 ? <EmptyState icon={BookOpen} title="No subjects yet" text="Add the subjects your school teaches." action={<Btn icon={Plus} onClick={() => openSubject()}>Add a subject</Btn>} /> : <div className="table-wrap"><table className="table"><thead><tr><th>Subject</th><th>Code</th><th>Classes</th><th>Results</th><th /></tr></thead><tbody>{subjects.map((s) => <tr key={s.id}><td><div className="cell-title">{s.name}</div><div className="cell-sub">{s.description ?? '--'}</div></td><td><Badge tone="navy">{s.code}</Badge></td><td>{s._count.classSubjects}</td><td>{s._count.results}</td><td className="right"><div className="cell-actions"><Btn size="sm" variant="outline" icon={Pencil} onClick={() => openSubject(s)}>Edit</Btn><Btn size="sm" variant="danger" icon={Trash2} onClick={() => void removeSubject(s)}>Delete</Btn></div></td></tr>)}</tbody></table></div>}</div>
      ) : (
        <div className="split-main">
          <div className="flex-col gap-20">
            {sessions.length === 0 ? <div className="empty-card"><EmptyState icon={CalendarDays} title="No academic sessions" text="Create a session and its terms to start recording attendance and results." /></div> : sessions.map((s) => <div className="card" key={s.id}>
              <div className="flex-between flex-wrap"><div><span className="eyebrow">Academic session</span><h3 style={{ fontSize: 19, fontWeight: 800 }}>{s.name}</h3><p className="small muted">{fmtDate(s.startDate)} – {fmtDate(s.endDate)}</p></div><div className="flex gap-8">{s.isCurrent ? <Badge tone="lime">Current session</Badge> : <Btn size="sm" variant="outline" onClick={() => void makeCurrentSession(s)}>Set current</Btn>}</div></div>
              <div className="table-wrap mt-16"><table className="table table-compact"><thead><tr><th>Term</th><th>Start</th><th>End</th><th>Status</th><th /></tr></thead><tbody>{s.terms.map((t: any) => <tr key={t.id}><td className="cell-title">{t.name}</td><td>{fmtDate(t.startDate)}</td><td>{fmtDate(t.endDate)}</td><td>{t.isCurrent ? <Badge tone="lime">CURRENT</Badge> : <span className="muted small">--</span>}</td><td className="right">{!t.isCurrent && <Btn size="sm" variant="ghost" onClick={() => void makeCurrentTerm(t)}>Set current</Btn>}</td></tr>)}</tbody></table></div>
              <div className="mt-12">
                {termForm.sessionId === s.id ? (
                  <form className="flex gap-8 flex-wrap" style={{ alignItems: 'flex-end' }} onSubmit={(e) => void createTerm(e, s.id)}>
                    <Field label="Term name" required><input className="input" style={{ maxWidth: 150 }} value={termForm.name} onChange={(e) => setTermForm({ ...termForm, name: e.target.value })} placeholder="e.g. First Term" required /></Field>
                    <Field label="Start date" required><input className="input" type="date" value={termForm.startDate} onChange={(e) => setTermForm({ ...termForm, startDate: e.target.value })} required /></Field>
                    <Field label="End date" required><input className="input" type="date" value={termForm.endDate} onChange={(e) => setTermForm({ ...termForm, endDate: e.target.value })} required /></Field>
                    <label className="checkbox-row" style={{ paddingBottom: 10 }}><input type="checkbox" checked={termForm.isCurrent} onChange={(e) => setTermForm({ ...termForm, isCurrent: e.target.checked })} /><span>Current term</span></label>
                    <div className="flex gap-8" style={{ paddingBottom: 2 }}><Btn size="sm" type="submit" loading={saving}>Save term</Btn><Btn size="sm" variant="ghost" type="button" onClick={() => setTermForm({ sessionId: '', name: '', startDate: '', endDate: '', isCurrent: false })}>Cancel</Btn></div>
                  </form>
                ) : (
                  <Btn size="sm" variant="outline" icon={Plus} onClick={() => setTermForm({ sessionId: s.id, name: '', startDate: '', endDate: '', isCurrent: false })}>Add term</Btn>
                )}
              </div>
            </div>)}
          </div>
          <div className="card"><div className="card-head"><div><h3>Create academic session</h3><p>A new session automatically includes no terms; add terms after saving.</p></div></div><form className="flex-col gap-16" onSubmit={createSession}><Field label="Session name" required><input className="input" value={sessionForm.name} onChange={(e) => setSessionForm({ ...sessionForm, name: e.target.value })} placeholder="e.g. 2027/2028" required /></Field><div className="form-grid"><Field label="Start date" required><input className="input" type="date" value={sessionForm.startDate} onChange={(e) => setSessionForm({ ...sessionForm, startDate: e.target.value })} required /></Field><Field label="End date" required><input className="input" type="date" value={sessionForm.endDate} onChange={(e) => setSessionForm({ ...sessionForm, endDate: e.target.value })} required /></Field></div><label className="checkbox-row"><input type="checkbox" checked={sessionForm.isCurrent} onChange={(e) => setSessionForm({ ...sessionForm, isCurrent: e.target.checked })} /><span>Make this the current session</span></label><Btn type="submit" loading={saving} icon={Plus}>Create session</Btn></form></div>
        </div>
      )}

      <Modal open={classModal} title={editingClass ? 'Edit class' : 'Create a class'} onClose={() => setClassModal(false)} footer={<><Btn variant="ghost" onClick={() => setClassModal(false)}>Cancel</Btn><Btn type="submit" form="class-form" loading={saving}>{editingClass ? 'Save changes' : 'Create class'}</Btn></>}>
        <form id="class-form" className="flex-col gap-16" onSubmit={saveClass}><Field label="Class name" required><input className="input" value={classForm.name} onChange={(e) => setClassForm({ ...classForm, name: e.target.value })} placeholder="e.g. JSS 1 A" required /></Field><div className="form-grid"><Field label="Level" required><select className="select" value={classForm.level} onChange={(e) => setClassForm({ ...classForm, level: e.target.value })}>{LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select></Field><Field label="Capacity" required><input className="input" type="number" min={1} max={200} value={classForm.capacity} onChange={(e) => setClassForm({ ...classForm, capacity: Number(e.target.value) })} required /></Field></div><Field label="Class teacher"><select className="select" value={classForm.classTeacherId} onChange={(e) => setClassForm({ ...classForm, classTeacherId: e.target.value })}><option value="">Not assigned</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.firstName} {t.lastName}</option>)}</select></Field></form>
      </Modal>
      <Modal open={subjectModal} title={editingSubject ? 'Edit subject' : 'Add a subject'} onClose={() => setSubjectModal(false)} footer={<><Btn variant="ghost" onClick={() => setSubjectModal(false)}>Cancel</Btn><Btn type="submit" form="subject-form" loading={saving}>{editingSubject ? 'Save changes' : 'Add subject'}</Btn></>}>
        <form id="subject-form" className="flex-col gap-16" onSubmit={saveSubject}><Field label="Subject name" required><input className="input" value={subjectForm.name} onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })} placeholder="e.g. Mathematics" required /></Field><Field label="Subject code" required><input className="input" value={subjectForm.code} onChange={(e) => setSubjectForm({ ...subjectForm, code: e.target.value.toUpperCase() })} placeholder="e.g. MTH" required /></Field><Field label="Description"><textarea className="textarea" value={subjectForm.description} onChange={(e) => setSubjectForm({ ...subjectForm, description: e.target.value })} /></Field></form>
      </Modal>
      <Modal open={!!assignClass} title={assignClass ? `${assignClass.name} — subjects & teachers` : ''} subtitle="Assign a subject, then choose the teacher who will take it. Results entry follows these assignments." onClose={() => setAssignClass(null)} size="lg">
        {assignClass && <>
          <div className="card-list mb-20">{assignClass.subjects.length === 0 ? <p className="muted small">No subjects assigned yet. Add one below.</p> : assignClass.subjects.map((a: any) => <div className="list-item" key={a.id}><span className="list-icon lime"><BookOpen size={15} /></span><div className="grow"><div className="strong small">{a.subject.name} <span className="muted">({a.subject.code})</span></div></div><select className="select input-sm" style={{ width: 190, minHeight: 36 }} value={a.teacher?.id ?? ''} onChange={(e) => void setSubjectTeacher(a, e.target.value)}><option value="">No teacher</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.firstName} {t.lastName}</option>)}</select><Btn size="sm" variant="danger" icon={Trash2} onClick={() => void removeAssignment(a)} /></div>)}</div>
          <form className="panel form-grid" onSubmit={assignSubject} style={{ alignItems: 'end' }}>
            <Field label="Subject"><select className="select" value={assignForm.subjectId} onChange={(e) => { const subjectId = e.target.value; const sub = subjects.find((s) => s.id === subjectId); const already = assignClass.subjects.some((a: any) => a.subjectId === subjectId); setAssignForm({ subjectId, teacherId: already ? assignForm.teacherId : assignForm.teacherId }); }} required><option value="">Select subject</option>{subjects.filter((s) => !assignClass.subjects.some((a: any) => a.subjectId === s.id)).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}</select></Field>
            <Field label="Teacher"><select className="select" value={assignForm.teacherId} onChange={(e) => setAssignForm({ ...assignForm, teacherId: e.target.value })}><option value="">No teacher yet</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.firstName} {t.lastName}</option>)}</select></Field>
            <div><Btn type="submit" loading={saving} icon={Plus} disabled={!assignForm.subjectId}>Assign subject</Btn></div>
          </form>
        </>}
      </Modal>
    </>
  );
}

const STATUSES = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'] as const;

export function AttendancePage({ mode = 'register' }: { mode?: 'register' | 'reports' }) {
  const { user } = useAuth();
  const { notify } = useToast();
  const canReport = user?.role !== 'PARENT' && user?.role !== 'STUDENT';
  const [tab, setTab] = useState(mode);
  const [classes, setClasses] = useState<any[]>([]); const [classId, setClassId] = useState(''); const [date, setDate] = useState(new Date().toISOString().slice(0, 10)); const [session, setSession] = useState('FULL_DAY');
  const [roster, setRoster] = useState<any[]>([]); const [statuses, setStatuses] = useState<Record<string, string>>({}); const [saved, setSaved] = useState<Record<string, string>>({}); const [loading, setLoading] = useState(false); const [saving, setSaving] = useState(false);
  const [from, setFrom] = useState(() => new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10)); const [to, setTo] = useState(new Date().toISOString().slice(0, 10)); const [report, setReport] = useState<any>(null);

  useEffect(() => { api<{ data: any[] }>('/classes').then((r) => { setClasses(r.data); if (r.data[0]) setClassId((current) => current || r.data[0].id); }).catch((e) => notify(errText(e), 'error')); }, []);
  const loadRegister = async () => {
    if (!classId) return; setLoading(true);
    try { const r = await api(`/attendance${qs({ classId, date, session })}`); setRoster(r.roster); const map: Record<string, string> = {}; const savedMap: Record<string, string> = {}; for (const s of r.roster) { map[s.id] = s.attendance?.status ?? 'PRESENT'; if (s.attendance) savedMap[s.id] = s.attendance.status; } setStatuses(map); setSaved(savedMap); }
    catch (e) { notify(errText(e), 'error'); } finally { setLoading(false); }
  };
  useEffect(() => { if (tab === 'register') void loadRegister(); }, [classId, date, session, tab]);
  const loadReport = async () => { if (!classId) return; setLoading(true); try { setReport(await api(`/attendance/summary${qs({ classId, from, to })}`)); } catch (e) { notify(errText(e), 'error'); } finally { setLoading(false); } };
  useEffect(() => { if (tab === 'reports' && canReport) void loadReport(); }, [classId, from, to, tab]);

  const counts = useMemo(() => { const c: Record<string, number> = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 }; for (const r of roster) c[statuses[r.id] ?? 'PRESENT'] += 1; return c; }, [roster, statuses]);
  const dirty = roster.some((r) => (statuses[r.id] ?? 'PRESENT') !== (saved[r.id] ?? (r.attendance?.status ?? '')));

  const save = async () => {
    if (!classId) return; setSaving(true);
    try { const records = roster.map((s) => ({ studentId: s.id, status: statuses[s.id] ?? 'PRESENT' })); await api('/attendance/bulk', { method: 'POST', body: { classId, date, session, records } }); notify(`Attendance saved for ${records.length} students`); await loadRegister(); }
    catch (e) { notify(errText(e), 'error'); } finally { setSaving(false); }
  };

  return (
    <>
      <PageHeader eyebrow="Attendance" title="Attendance register" subtitle="Take daily attendance by class. Duplicate records for the same student, class, date and session are prevented on the server." />
      {canReport && <Tabs active={tab} onChange={(k) => setTab(k as any)} items={[{ key: 'register', label: 'Daily register' }, { key: 'reports', label: 'Class reports' }]} />}
      <div className="toolbar">
        <select className="select" style={{ maxWidth: 220 }} value={classId} onChange={(e) => setClassId(e.target.value)}><option value="">Select a class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        {tab === 'register' ? <><input className="input" style={{ maxWidth: 170 }} type="date" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} /><select className="select" style={{ maxWidth: 170 }} value={session} onChange={(e) => setSession(e.target.value)}><option value="FULL_DAY">Full day</option><option value="MORNING">Morning</option><option value="AFTERNOON">Afternoon</option></select></> : <><input className="input" style={{ maxWidth: 165 }} type="date" value={from} onChange={(e) => setFrom(e.target.value)} /><span className="muted small">to</span><input className="input" style={{ maxWidth: 165 }} type="date" value={to} onChange={(e) => setTo(e.target.value)} /></>}
      </div>
      {!classId ? <div className="empty-card"><EmptyState icon={CalendarDays} title="Select a class" text="Choose a class to open its attendance register." /></div> : tab === 'register' ? (
        <div className="card">
          <div className="card-head flex-wrap"><div><h3>{roster[0] ? '' : ''}Class register</h3><p>{roster.length} active students • {fmtDate(new Date(`${date}T00:00:00`), { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}</p></div><div className="flex gap-8 flex-wrap"><Badge tone="green">Present {counts.PRESENT}</Badge><Badge tone="amber">Late {counts.LATE}</Badge><Badge tone="red">Absent {counts.ABSENT}</Badge><Badge tone="blue">Excused {counts.EXCUSED}</Badge><Btn size="sm" icon={Save} loading={saving} disabled={!roster.length || !dirty} onClick={save}>{dirty ? 'Save attendance' : 'Saved'}</Btn></div></div>
          {loading ? <Spinner label="Loading register" /> : roster.length === 0 ? <EmptyState icon={Users} title="No active students in this class" text="Assign students to this class before taking attendance." /> : <div>{roster.map((s) => <div className="attendance-row" key={s.id}><div className="attendance-person"><span className="avatar avatar-sm avatar-lime">{s.firstName[0]}{s.lastName[0]}</span><div><strong>{s.firstName} {s.lastName}</strong><small className="mono">{s.admissionNumber}</small></div></div><div className="status-group">{STATUSES.map((st) => <button type="button" key={st} className={`status-pill ${st} ${(statuses[s.id] ?? 'PRESENT') === st ? 'on' : ''}`} onClick={() => setStatuses((old) => ({ ...old, [s.id]: st }))}>{st === 'EXCUSED' ? 'EXCUSE' : st}</button>)}</div></div>)}</div>}
          {roster.length > 0 && <p className="tiny muted mt-16">Unmarked students default to Present. Changes are saved only when you press Save attendance.</p>}
        </div>
      ) : (
        <div className="card">
          <div className="card-head flex-wrap"><div><h3>Attendance report</h3><p>{report ? `${fmtDate(report.from)} – ${fmtDate(report.to)} • ${report.class.name}` : 'Choose a class and date range'}</p></div>{report && <Badge tone="lime">Overall {report.overall.rate}%</Badge>}</div>
          {loading ? <Spinner label="Loading report" /> : !report ? <EmptyState icon={CalendarDays} title="No report loaded" text="Choose a class and date range." /> : report.students.length === 0 ? <EmptyState icon={Users} title="No active students" text="This class has no active students." /> : <div className="table-wrap"><table className="table"><thead><tr><th>Student</th><th>Present</th><th>Late</th><th>Absent</th><th>Excused</th><th>Attendance rate</th></tr></thead><tbody>{report.students.map((s: any) => <tr key={s.id}><td><div className="cell-title">{s.firstName} {s.lastName}</div><div className="cell-sub mono">{s.admissionNumber}</div></td><td>{s.PRESENT}</td><td>{s.LATE}</td><td>{s.ABSENT}</td><td>{s.EXCUSED}</td><td style={{ minWidth: 150 }}><div className="metric-line"><strong>{s.rate}%</strong><span className="muted tiny">{s.total} records</span></div><div className={`progress ${s.rate < 75 ? 'red' : ''}`}><span style={{ width: `${s.rate}%` }} /></div></td></tr>)}</tbody></table></div>}
        </div>
      )}
    </>
  );
}

export function TimetablePage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const isAdmin = user?.role === 'SCHOOL_ADMIN';
  const [classes, setClasses] = useState<any[]>([]); const [teachers, setTeachers] = useState<any[]>([]); const [sessions, setSessions] = useState<any[]>([]);
  const [classId, setClassId] = useState(''); const [sessionId, setSessionId] = useState(''); const [slots, setSlots] = useState<any[]>([]); const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false); const [editing, setEditing] = useState<any>(null); const [form, setForm] = useState({ subjectId: '', teacherId: '', dayOfWeek: 1, startTime: '08:00', endTime: '08:45', room: '' }); const [saving, setSaving] = useState(false);

  const loadSlots = async (cId = classId, sId = sessionId) => { if (!cId) { setSlots([]); return; } setLoading(true); try { const r = await api(`/timetable${qs({ classId: cId, sessionId: sId })}`); setSlots(r.data); } catch (e) { notify(errText(e), 'error'); } finally { setLoading(false); } };
  useEffect(() => {
    (async () => {
      try {
        const c = await api<{ data: any[] }>('/classes'); setClasses(c.data);
        const se = await api<{ data: any[] }>('/sessions'); setSessions(se.data);
        if (isAdmin) { try { const meta = await api('/meta/options'); setTeachers(meta.teachers); } catch { /* ignore */ } }
        const firstClass = c.data[0]?.id ?? ''; const current = se.data.find((s: any) => s.isCurrent)?.id ?? se.data[0]?.id ?? '';
        setClassId(firstClass); setSessionId(current); if (firstClass) await loadSlots(firstClass, current);
      } catch (e) { notify(errText(e), 'error'); setLoading(false); }
    })();
  }, []);
  useEffect(() => { if (classId) void loadSlots(classId, sessionId); }, [classId, sessionId]);
  const currentClass = classes.find((c) => c.id === classId);
  const subjectOptions = currentClass?.subjects ?? [];
  const teacherOptions = teachers.length ? teachers : Array.from(new Map(subjectOptions.filter((a: any) => a.teacher).map((a: any) => [a.teacher.id, a.teacher])).values()) as any[];
  const openAdd = (day?: number) => { setEditing(null); setForm({ subjectId: subjectOptions[0]?.subjectId ?? '', teacherId: subjectOptions[0]?.teacherId ?? '', dayOfWeek: day ?? 1, startTime: '08:00', endTime: '08:45', room: '' }); setModal(true); };
  const openEdit = (slot: any) => { setEditing(slot); setForm({ subjectId: slot.subject.id, teacherId: slot.teacher.id, dayOfWeek: slot.dayOfWeek, startTime: slot.startTime, endTime: slot.endTime, room: slot.room ?? '' }); setModal(true); };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSaving(true);
    try {
      if (editing) await api(`/timetable/${editing.id}`, { method: 'PATCH', body: form });
      else await api('/timetable', { method: 'POST', body: { ...form, classId, sessionId } });
      notify(editing ? 'Period updated' : 'Period added to timetable'); setModal(false); await loadSlots();
    } catch (err) { notify(errText(err), 'error'); } finally { setSaving(false); }
  };
  const remove = async (slot: any) => { if (!window.confirm(`Remove ${slot.subject.name} from the timetable?`)) return; try { await api(`/timetable/${slot.id}`, { method: 'DELETE' }); notify('Period removed'); await loadSlots(); } catch (e) { notify(errText(e), 'error'); } };

  return (
    <>
      <PageHeader eyebrow={isAdmin ? 'Scheduling' : 'My teaching'} title={isAdmin ? 'Timetable' : 'Teaching timetable'} subtitle={isAdmin ? 'Build class timetables. The server blocks teacher, class and room conflicts before saving.' : 'Your assigned periods across all classes.'} actions={isAdmin ? <Btn icon={Plus} onClick={() => openAdd()} disabled={!classId}>Add period</Btn> : undefined} />
      <div className="toolbar">
        <select className="select" style={{ maxWidth: 220 }} value={classId} onChange={(e) => setClassId(e.target.value)}><option value="">Select a class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select className="select" style={{ maxWidth: 190 }} value={sessionId} onChange={(e) => setSessionId(e.target.value)}><option value="">Current / all sessions</option>{sessions.map((s) => <option key={s.id} value={s.id}>{s.name}{s.isCurrent ? ' (current)' : ''}</option>)}</select>
      </div>
      {!classId ? <div className="empty-card"><EmptyState icon={CalendarDays} title="No class assigned" text="A timetable appears here when you are assigned to a class." /></div> : loading ? <Spinner label="Loading timetable" /> : slots.length === 0 ? <div className="empty-card"><EmptyState icon={CalendarDays} title="No periods scheduled" text={isAdmin ? 'Add periods to build this class timetable. Subject-teacher conflicts are checked automatically.' : 'No timetable has been published for this class yet.'} action={isAdmin ? <Btn icon={Plus} onClick={() => openAdd()}>Add the first period</Btn> : undefined} /></div> : (
        <div className="card">
          {[1, 2, 3, 4, 5, 6].map((day) => { const items = slots.filter((s) => s.dayOfWeek === day); if (!items.length) return null; return <div key={day} style={{ marginBottom: 20 }}><div className="day-heading"><h3>{DAYS[day]}</h3><span>{items.length} period{items.length === 1 ? '' : 's'}</span></div><div className="timetable-grid">{items.map((slot) => <div className="slot-card" key={slot.id}><div className="slot-time"><Clock size={13} /> {slot.startTime} – {slot.endTime}{slot.room ? ` • ${slot.room}` : ''}</div><h4>{slot.subject.name}</h4><div className="meta"><Users size={13} /> {slot.teacher.firstName} {slot.teacher.lastName}</div><div className="meta"><BookOpen size={13} /> {slot.class.name} • {slot.session.name}</div>{isAdmin && <div className="slot-actions"><button className="icon-btn" onClick={() => openEdit(slot)} aria-label="Edit period"><Pencil size={14} /></button><button className="icon-btn" onClick={() => void remove(slot)} aria-label="Delete period"><Trash2 size={14} /></button></div>}</div>)}</div></div>; })}
        </div>
      )}
      <Modal open={modal} title={editing ? 'Edit timetable period' : 'Add timetable period'} subtitle={currentClass?.name} onClose={() => setModal(false)} footer={<><Btn variant="ghost" onClick={() => setModal(false)}>Cancel</Btn><Btn type="submit" form="slot-form" loading={saving}>{editing ? 'Save period' : 'Add period'}</Btn></>}>
        <form id="slot-form" className="flex-col gap-16" onSubmit={submit}>
          <div className="form-grid">
            <Field label="Subject" required><select className="select" value={form.subjectId} onChange={(e) => { const a = subjectOptions.find((x: any) => x.subjectId === e.target.value); setForm({ ...form, subjectId: e.target.value, teacherId: a?.teacherId ?? form.teacherId }); }} required><option value="">Select subject</option>{subjectOptions.map((a: any) => <option key={a.subjectId} value={a.subjectId}>{a.subject.name}</option>)}</select></Field>
            <Field label="Teacher" required><select className="select" value={form.teacherId} onChange={(e) => setForm({ ...form, teacherId: e.target.value })} required><option value="">Select teacher</option>{teacherOptions.map((t: any) => <option key={t.id} value={t.id}>{t.firstName} {t.lastName}</option>)}</select></Field>
            <Field label="Day" required><select className="select" value={form.dayOfWeek} onChange={(e) => setForm({ ...form, dayOfWeek: Number(e.target.value) })}>{[1, 2, 3, 4, 5, 6].map((d) => <option key={d} value={d}>{DAYS[d]}</option>)}</select></Field>
            <Field label="Room (optional)"><input className="input" value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} placeholder="e.g. Lab 1" /></Field>
            <Field label="Start time" required><input className="input" type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} required /></Field>
            <Field label="End time" required><input className="input" type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} required /></Field>
          </div>
          {subjectOptions.length === 0 && <Notice tone="warn">This class has no subjects yet. Assign subjects under Classes & subjects first.</Notice>}
        </form>
      </Modal>
    </>
  );
}
