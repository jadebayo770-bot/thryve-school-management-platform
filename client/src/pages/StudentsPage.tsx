import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Download, FileDown, FileSpreadsheet, GraduationCap, Pencil, Plus, Search, Upload, UserPlus, Users } from 'lucide-react';
import { api, apiUrl, downloadFile, errText, fmtDate, qs } from '../api';
import { useAuth } from '../auth';
import { Badge, Btn, EmptyState, Field, Modal, Notice, PageHeader, Spinner, useToast } from '../components/ui';

const EMPTY = { firstName: '', lastName: '', middleName: '', admissionNumber: '', dateOfBirth: '', gender: '', email: '', phone: '', address: '', guardianName: '', guardianPhone: '', classId: '' };

export function StudentsPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const isAdmin = user?.role === 'SCHOOL_ADMIN';
  const [list, setList] = useState<any[]>([]);
  const [pg, setPg] = useState({ page: 1, pages: 1, total: 0 });
  const [options, setOptions] = useState<any>({ classes: [] });
  const [search, setSearch] = useState(''); const [classId, setClassId] = useState(''); const [status, setStatus] = useState('ACTIVE'); const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false); const [editing, setEditing] = useState<any>(null); const [form, setForm] = useState({ ...EMPTY }); const [saving, setSaving] = useState(false); const [formError, setFormError] = useState('');
  const [importOpen, setImportOpen] = useState(false); const [importFile, setImportFile] = useState<File | null>(null); const [preview, setPreview] = useState<any>(null); const [busy, setBusy] = useState(false);
  const [promoteOpen, setPromoteOpen] = useState(false); const [fromClass, setFromClass] = useState(''); const [toClass, setToClass] = useState(''); const [sourceStudents, setSourceStudents] = useState<any[]>([]); const [selected, setSelected] = useState<Set<string>>(new Set()); const [note, setNote] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);

  const loadOptions = async () => { try { const r = await api('/meta/options'); setOptions(r); } catch { try { const r = await api('/classes'); setOptions({ classes: r.data }); } catch { /* ignore */ } } };
  const load = async (p = page) => {
    setLoading(true);
    try { const r = await api<{ data: any[]; pagination: any }>(`/students${qs({ search, classId, status, page: p, limit: 20 })}`); setList(r.data); setPg(r.pagination); setPage(r.pagination.page); }
    catch (e) { notify(errText(e), 'error'); } finally { setLoading(false); }
  };
  useEffect(() => { void loadOptions(); }, []);
  useEffect(() => { void load(1); }, [search, classId, status]);

  const openAdd = () => { setEditing(null); setForm({ ...EMPTY }); setFormError(''); setFormOpen(true); };
  const openEdit = (s: any) => {
    setEditing(s); setFormError('');
    setForm({ firstName: s.firstName, lastName: s.lastName, middleName: s.middleName ?? '', admissionNumber: s.admissionNumber, dateOfBirth: s.dateOfBirth ? String(s.dateOfBirth).slice(0, 10) : '', gender: s.gender ?? '', email: s.email ?? '', phone: s.phone ?? '', address: s.address ?? '', guardianName: s.guardianName ?? '', guardianPhone: s.guardianPhone ?? '', classId: s.classId ?? '' });
    setFormOpen(true);
  };
  const submitStudent = async (e: FormEvent) => {
    e.preventDefault(); setSaving(true); setFormError('');
    const body: any = { ...form, middleName: form.middleName || null, dateOfBirth: form.dateOfBirth || null, gender: form.gender || null, email: form.email || null, phone: form.phone || null, address: form.address || null, guardianName: form.guardianName || null, guardianPhone: form.guardianPhone || null, classId: form.classId || null };
    if (!body.admissionNumber) delete body.admissionNumber;
    try {
      if (editing) await api(`/students/${editing.id}`, { method: 'PATCH', body });
      else await api('/students', { method: 'POST', body });
      notify(editing ? 'Student profile updated' : 'Student registered'); setFormOpen(false); if (editing) setDetailId(editing.id); await load(); await loadOptions();
    } catch (err) { setFormError(errText(err)); } finally { setSaving(false); }
  };
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const runPreview = async () => {
    if (!importFile) { notify('Choose a CSV file first', 'error'); return; }
    setBusy(true); setPreview(null);
    try { const fd = new FormData(); fd.append('file', importFile); setPreview(await api('/students/import/preview', { method: 'POST', body: fd })); }
    catch (e) { notify(errText(e), 'error'); } finally { setBusy(false); }
  };
  const commitImport = async () => {
    if (!importFile) return; setBusy(true);
    try { const fd = new FormData(); fd.append('file', importFile); const r = await api<{ imported: number }>('/students/import', { method: 'POST', body: fd }); notify(`${r.imported} students imported`); setImportOpen(false); setImportFile(null); setPreview(null); await load(1); await loadOptions(); }
    catch (e) { notify(errText(e), 'error'); if (e instanceof Error) { /* details displayed in preview if available */ } } finally { setBusy(false); }
  };

  const loadPromoteSource = async (classIdValue: string) => {
    setFromClass(classIdValue); setSelected(new Set());
    if (!classIdValue) { setSourceStudents([]); return; }
    try { const r = await api<{ data: any[] }>(`/students${qs({ classId: classIdValue, status: 'ACTIVE', limit: 100 })}`); setSourceStudents(r.data); } catch (e) { notify(errText(e), 'error'); }
  };
  const toggleSelected = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const promote = async (e: FormEvent) => {
    e.preventDefault(); if (!toClass || selected.size === 0) { notify('Choose a destination class and at least one student', 'error'); return; }
    setBusy(true);
    try { const r = await api<{ promoted: number }>('/students/promote', { method: 'POST', body: { studentIds: [...selected], toClassId: toClass, note: note || undefined } }); notify(`${r.promoted} students moved to the new class`); setPromoteOpen(false); setSelected(new Set()); setNote(''); await load(); await loadOptions(); }
    catch (err) { notify(errText(err), 'error'); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader eyebrow="Student records" title="Students" subtitle="Admissions, class placement, guardians and academic history in one place." actions={isAdmin ? <><Btn variant="outline" icon={Upload} onClick={() => { setPreview(null); setImportFile(null); setImportOpen(true); }}>Import CSV</Btn><Btn variant="outline" icon={Users} onClick={() => setPromoteOpen(true)}>Promote</Btn><Btn icon={UserPlus} onClick={openAdd}>Add student</Btn></> : undefined} />
      <div className="toolbar">
        <div className="search-box"><Search size={16} /><input className="input" placeholder="Search name or admission number" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <select className="select" style={{ maxWidth: 190 }} value={classId} onChange={(e) => setClassId(e.target.value)}><option value="">All classes</option>{options.classes.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select className="select" style={{ maxWidth: 160 }} value={status} onChange={(e) => setStatus(e.target.value)}><option value="ACTIVE">Active</option><option value="">All statuses</option><option value="GRADUATED">Graduated</option><option value="TRANSFERRED">Transferred</option><option value="ARCHIVED">Archived</option></select>
        <span className="muted small" style={{ marginLeft: 'auto' }}>{pg.total} student{pg.total === 1 ? '' : 's'}</span>
      </div>
      <div className="page-card">
        {loading ? <Spinner label="Loading students" /> : list.length === 0 ? <EmptyState icon={GraduationCap} title="No students found" text={isAdmin ? 'Register a student or import a CSV list to get started.' : 'No students are assigned to your classes yet.'} action={isAdmin && !search && !classId ? <Btn icon={UserPlus} onClick={openAdd}>Add the first student</Btn> : undefined} /> : (
          <>
            <div className="table-wrap"><table className="table"><thead><tr><th>Student</th><th>Admission no.</th><th>Class</th><th>Guardian</th><th>Status</th><th /></tr></thead><tbody>
              {list.map((s) => <tr key={s.id}><td><div className="cell-main"><span className="avatar avatar-sm avatar-lime">{s.firstName[0]}{s.lastName[0]}</span><div><div className="cell-title">{s.firstName} {s.lastName}</div><div className="cell-sub">{s.gender ?? '--'} • {s.dateOfBirth ? fmtDate(s.dateOfBirth) : 'DOB not set'}</div></div></div></td><td className="mono small">{s.admissionNumber}</td><td>{s.class?.name ?? <span className="muted">Unassigned</span>}</td><td><div className="small">{s.guardianName ?? '--'}</div><div className="cell-sub">{s.guardianPhone ?? s._count?.parentLinks ? `${s._count?.parentLinks ?? 0} portal link(s)` : ''}</div></td><td><Badge>{s.status}</Badge></td><td className="right"><Btn size="sm" variant="outline" onClick={() => setDetailId(s.id)}>View</Btn></td></tr>)}
            </tbody></table></div>
            <div className="pagination-row"><span>Page {pg.page} of {pg.pages || 1}</span><div className="flex gap-8"><Btn size="sm" variant="outline" disabled={page <= 1} onClick={() => load(page - 1)}>Previous</Btn><Btn size="sm" variant="outline" disabled={page >= pg.pages} onClick={() => load(page + 1)}>Next</Btn></div></div>
          </>
        )}
      </div>

      <Modal open={formOpen} title={editing ? 'Edit student profile' : 'Register a student'} subtitle={editing ? editing.admissionNumber : 'The admission number is generated automatically if you leave it blank.'} onClose={() => setFormOpen(false)} size="lg" footer={<><Btn variant="ghost" onClick={() => setFormOpen(false)}>Cancel</Btn><Btn type="submit" form="student-form" loading={saving}>{editing ? 'Save changes' : 'Register student'}</Btn></>}>
        {formError && <div className="mb-16"><Notice tone="error">{formError}</Notice></div>}
        <form id="student-form" className="flex-col gap-16" onSubmit={submitStudent}>
          <div className="form-grid">
            <Field label="First name" required><input className="input" value={form.firstName} onChange={(e) => set('firstName', e.target.value)} required /></Field>
            <Field label="Last name" required><input className="input" value={form.lastName} onChange={(e) => set('lastName', e.target.value)} required /></Field>
            <Field label="Middle name"><input className="input" value={form.middleName} onChange={(e) => set('middleName', e.target.value)} /></Field>
            <Field label="Admission number" hint="Leave blank to auto-generate"><input className="input" value={form.admissionNumber} onChange={(e) => set('admissionNumber', e.target.value)} disabled={!!editing} /></Field>
            <Field label="Date of birth"><input className="input" type="date" value={form.dateOfBirth} onChange={(e) => set('dateOfBirth', e.target.value)} /></Field>
            <Field label="Gender"><select className="select" value={form.gender} onChange={(e) => set('gender', e.target.value)}><option value="">Not specified</option><option>Male</option><option>Female</option><option>Other</option></select></Field>
            <Field label="Class"><select className="select" value={form.classId} onChange={(e) => set('classId', e.target.value)}><option value="">Unassigned</option>{options.classes.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="Student email"><input className="input" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} /></Field>
            <Field label="Phone"><input className="input" value={form.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
            <Field label="Guardian name"><input className="input" value={form.guardianName} onChange={(e) => set('guardianName', e.target.value)} /></Field>
            <Field label="Guardian phone"><input className="input" value={form.guardianPhone} onChange={(e) => set('guardianPhone', e.target.value)} /></Field>
            <Field label="Home address"><input className="input" value={form.address} onChange={(e) => set('address', e.target.value)} /></Field>
          </div>
        </form>
      </Modal>

      <Modal open={importOpen} title="Bulk student import (CSV)" subtitle="Validate every row before anything is saved. If any row has an error, no students are imported." onClose={() => setImportOpen(false)} size="lg" footer={<><Btn variant="ghost" onClick={() => setImportOpen(false)}>Close</Btn><Btn variant="outline" icon={FileSpreadsheet} onClick={() => downloadFile('/students/import/template', 'student-import-template.csv').catch((e) => notify(errText(e), 'error'))}>Download template</Btn><Btn variant="dark" loading={busy} disabled={!importFile} onClick={runPreview}>Validate file</Btn>{preview?.canImport && <Btn loading={busy} onClick={commitImport}>Import {preview.summary.validRows} students</Btn>}</>}>
        <div className="import-panel">
          <Notice tone="info">Required columns: <strong>firstName, lastName, className</strong>. Class names must already exist in this school. Admission numbers are checked for duplicates; leave the column blank to auto-generate.</Notice>
          <label className="file-drop"><input type="file" accept=".csv,text/csv" onChange={(e) => { setImportFile(e.target.files?.[0] ?? null); setPreview(null); }} /><Upload size={22} color="#5d7d2a" /><strong>{importFile ? importFile.name : 'Click to choose a CSV file'}</strong><small>Up to 2,000 rows and 2 MB per file</small></label>
          {preview && <>
            <div className="summary-row"><div className="summary-tile"><small>Total rows</small><strong>{preview.summary.totalRows}</strong></div><div className="summary-tile"><small>Valid</small><strong>{preview.summary.validRows}</strong></div><div className="summary-tile"><small>Invalid rows</small><strong>{preview.summary.invalidRows}</strong></div><div className="summary-tile"><small>Duplicate rows</small><strong>{preview.summary.duplicateRows}</strong></div></div>
            {preview.errors.length > 0 && <div><p className="field-label mb-12">Errors found ({preview.errors.length})</p><div className="error-list">{preview.errors.map((e: any, i: number) => <div key={i}><strong>Row {e.row || 'file'}:</strong> {e.message}</div>)}</div></div>}
            {preview.preview.length > 0 && <div className="table-wrap"><table className="table table-compact"><thead><tr><th>Row</th><th>Student</th><th>Admission no.</th><th>Class</th><th>Date of birth</th></tr></thead><tbody>{preview.preview.slice(0, 12).map((r: any) => <tr key={r.row}><td>{r.row}</td><td className="cell-title">{r.firstName} {r.lastName}</td><td className="mono small">{r.admissionNumber}</td><td>{r.className}</td><td>{r.dateOfBirth ?? '--'}</td></tr>)}</tbody></table></div>}
          </>}
        </div>
      </Modal>

      <Modal open={promoteOpen} title="Promote or move students" subtitle="Move selected active students into another class. Capacity is checked before any change is made." onClose={() => setPromoteOpen(false)} size="lg" footer={<><Btn variant="ghost" onClick={() => setPromoteOpen(false)}>Cancel</Btn><Btn type="submit" form="promote-form" loading={busy} disabled={selected.size === 0 || !toClass}>Move {selected.size || ''} student{selected.size === 1 ? '' : 's'}</Btn></>}>
        <form id="promote-form" className="flex-col gap-16" onSubmit={promote}>
          <div className="form-grid">
            <Field label="From class" required><select className="select" value={fromClass} onChange={(e) => void loadPromoteSource(e.target.value)}><option value="">Select class</option>{options.classes.map((c: any) => <option key={c.id} value={c.id}>{c.name} ({c.activeStudents ?? 0} active)</option>)}</select></Field>
            <Field label="To class" required><select className="select" value={toClass} onChange={(e) => setToClass(e.target.value)}><option value="">Select destination</option>{options.classes.filter((c: any) => c.id !== fromClass).map((c: any) => <option key={c.id} value={c.id}>{c.name} (capacity {c.capacity})</option>)}</select></Field>
          </div>
          {fromClass && <div className="panel" style={{ maxHeight: 220, overflowY: 'auto' }}>{sourceStudents.length === 0 ? <p className="muted small">No active students in this class.</p> : sourceStudents.map((s) => <label key={s.id} className="checkbox-row" style={{ padding: '6px 0' }}><input type="checkbox" checked={selected.has(s.id)} onChange={() => toggleSelected(s.id)} /><span>{s.firstName} {s.lastName} <span className="muted small mono">{s.admissionNumber}</span></span></label>)}</div>}
          <Field label="Note (optional)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. End of session promotion" /></Field>
        </form>
      </Modal>

      {detailId && <StudentDetail id={detailId} isAdmin={isAdmin} classes={options.classes} onEdit={openEdit} onClose={() => setDetailId(null)} onChange={() => void load()} />}
    </>
  );
}

function StudentDetail({ id, isAdmin, classes, onClose, onEdit, onChange }: { id: string; isAdmin: boolean; classes: any[]; onClose: () => void; onEdit: (s: any) => void; onChange: () => void }) {
  const { notify } = useToast();
  const [data, setData] = useState<any>(null);
  const [parents, setParents] = useState<any[]>([]);
  const [link, setLink] = useState({ parentId: '', relationship: 'Guardian', isPrimary: false });
  const [status, setStatus] = useState('ACTIVE'); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const load = async () => { try { const r = await api(`/students/${id}`); setData(r.student); setStatus(r.student.status); } catch (e) { notify(errText(e), 'error'); } };
  useEffect(() => { void load(); if (isAdmin) api<{ data: any[] }>('/parents?limit=100').then((r) => setParents(r.data)).catch(() => undefined); }, [id]);

  const updateStatus = async () => { setBusy(true); try { await api(`/students/${id}/status`, { method: 'POST', body: { status, note: note || undefined } }); notify('Student status updated'); setNote(''); await load(); onChange(); } catch (e) { notify(errText(e), 'error'); } finally { setBusy(false); } };
  const linkParent = async (e: FormEvent) => { e.preventDefault(); if (!link.parentId) return; setBusy(true); try { await api(`/students/${id}/parents`, { method: 'POST', body: link }); notify('Parent linked to student'); await load(); } catch (err) { notify(errText(err), 'error'); } finally { setBusy(false); } };
  const unlink = async (parentId: string) => { try { await api(`/students/${id}/parents/${parentId}`, { method: 'DELETE' }); notify('Parent link removed'); await load(); } catch (e) { notify(errText(e), 'error'); } };
  const uploadPhoto = async (file: File | null) => { if (!file) return; setBusy(true); try { const fd = new FormData(); fd.append('photo', file); await api(`/students/${id}/photo`, { method: 'POST', body: fd }); notify('Student photo updated'); await load(); } catch (e) { notify(errText(e), 'error'); } finally { setBusy(false); } };
  const reportCard = async () => { try { await downloadFile(`/results/report-card/${id}/pdf`, 'report-card.pdf'); notify('Report card downloaded'); } catch (e) { notify(errText(e), 'error'); } };

  return (
    <Modal open title={data ? `${data.firstName} ${data.lastName}` : 'Student profile'} subtitle={data ? `${data.admissionNumber} • ${data.class?.name ?? 'Unassigned'}` : undefined} onClose={onClose} size="xl" footer={<><Btn variant="ghost" onClick={onClose}>Close</Btn><Btn variant="outline" icon={FileDown} onClick={reportCard}>Report card PDF</Btn>{isAdmin && <Btn icon={Pencil} onClick={() => data && onEdit({ ...data, classId: data.class?.id ?? data.classId })}>Edit profile</Btn>}</>}>
      {!data ? <Spinner label="Loading student" /> : (
        <div className="flex-col gap-20">
          {isAdmin && (
            <div className="flex gap-16 flex-wrap" style={{ alignItems: 'center' }}>
              {data.hasPhoto ? <img className="avatar avatar-lg" src={apiUrl(`/students/${id}/photo?t=${Date.now()}`)} alt="" /> : <span className="avatar avatar-lg avatar-lime">{data.firstName[0]}{data.lastName[0]}</span>}
              <div><label className="btn btn-outline btn-sm" style={{ cursor: 'pointer' }}><Upload size={14} /> {busy ? 'Uploading...' : 'Change photo'}<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => void uploadPhoto(e.target.files?.[0] ?? null)} /></label><p className="tiny muted mt-8">JPEG, PNG or WebP, up to 2 MB. Photos are served only to authorised users.</p></div>
            </div>
          )}
          <div className="detail-grid">
            <div className="detail-item"><small>Admission number</small><strong className="mono">{data.admissionNumber}</strong></div><div className="detail-item"><small>Class</small><strong>{data.class?.name ?? 'Unassigned'}</strong></div><div className="detail-item"><small>Status</small><Badge>{data.status}</Badge></div>
            <div className="detail-item"><small>Gender</small><strong>{data.gender ?? '--'}</strong></div><div className="detail-item"><small>Date of birth</small><strong>{data.dateOfBirth ? fmtDate(data.dateOfBirth) : '--'}</strong></div><div className="detail-item"><small>Admitted</small><strong>{fmtDate(data.admissionDate)}</strong></div>
            <div className="detail-item"><small>Guardian</small><strong>{data.guardianName ?? '--'}</strong></div><div className="detail-item"><small>Guardian phone</small><strong>{data.guardianPhone ?? '--'}</strong></div><div className="detail-item"><small>Email</small><strong className="break">{data.email ?? '--'}</strong></div>
          </div>
          <div className="summary-row">
            <div className="summary-tile"><small>Attendance rate</small><strong>{data.attendanceSummary.rate}%</strong></div><div className="summary-tile"><small>Sessions present</small><strong>{data.attendanceSummary.PRESENT}</strong></div><div className="summary-tile"><small>Absent</small><strong>{data.attendanceSummary.ABSENT}</strong></div><div className="summary-tile"><small>Late / excused</small><strong>{data.attendanceSummary.LATE} / {data.attendanceSummary.EXCUSED}</strong></div>
          </div>
          {Array.isArray(data.fees) && data.fees.length > 0 && (
            <div><h4 className="strong mb-12">Fee balance</h4><div className="table-wrap"><table className="table table-compact"><thead><tr><th>Fee</th><th>Category</th><th className="right">Amount</th><th className="right">Paid</th><th className="right">Balance</th><th>Due</th></tr></thead><tbody>{data.fees.map((f: any) => <tr key={f.id}><td className="cell-title">{f.name}</td><td>{f.category}</td><td className="right mono">{f.amount.toLocaleString()}</td><td className="right mono">{f.paid.toLocaleString()}</td><td className="right mono strong">{f.balance.toLocaleString()}</td><td>{fmtDate(f.dueDate)}</td></tr>)}</tbody></table></div></div>
          )}
          {isAdmin && (
            <div className="split-even">
              <div className="panel"><h4 className="strong mb-12">Parent portal links</h4>
                {data.parentLinks.length === 0 ? <p className="muted small mb-12">No parents are linked. A linked parent can see this student in the parent portal.</p> : <div className="card-list mb-12">{data.parentLinks.map((pl: any) => <div className="list-item" key={pl.id}><span className="list-icon"><Users size={15} /></span><div className="grow"><div className="strong small">{pl.parent.firstName} {pl.parent.lastName} {pl.isPrimary && <Badge tone="lime">Primary</Badge>}</div><div className="tiny muted">{pl.parent.email} • {pl.relationship}</div></div><Btn size="sm" variant="danger" onClick={() => void unlink(pl.parentId)}>Remove</Btn></div>)}</div>}
                <form className="form-grid" onSubmit={linkParent}>
                  <Field label="Parent account" className="span-2"><select className="select" value={link.parentId} onChange={(e) => setLink({ ...link, parentId: e.target.value })} required><option value="">Select a parent</option>{parents.map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName} ({p.email})</option>)}</select></Field>
                  <Field label="Relationship"><input className="input" value={link.relationship} onChange={(e) => setLink({ ...link, relationship: e.target.value })} required /></Field>
                  <div className="flex" style={{ alignItems: 'flex-end', paddingBottom: 10 }}><label className="checkbox-row"><input type="checkbox" checked={link.isPrimary} onChange={(e) => setLink({ ...link, isPrimary: e.target.checked })} /><span>Primary contact</span></label></div>
                  <div className="span-2"><Btn type="submit" variant="dark" size="sm" loading={busy}>Link parent</Btn></div>
                </form>
              </div>
              <div className="panel"><h4 className="strong mb-12">Student status</h4><p className="muted small mb-12">Use promotion/move for class changes. Graduation, transfer and archiving are recorded in admission history.</p><div className="form-grid"><Field label="Status"><select className="select" value={status} onChange={(e) => setStatus(e.target.value)}><option value="ACTIVE">Active</option><option value="GRADUATED">Graduated</option><option value="TRANSFERRED">Transferred</option><option value="ARCHIVED">Archived</option></select></Field><Field label="Note"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note" /></Field></div><Btn className="mt-16" size="sm" loading={busy} onClick={updateStatus}>Update status</Btn></div>
            </div>
          )}
          <div><h4 className="strong mb-12">Admission history</h4>{data.admissionHistory.length === 0 ? <p className="muted small">No history yet.</p> : <div className="card-list">{data.admissionHistory.map((h: any) => <div className="list-item" key={h.id}><span className="list-icon"><GraduationCap size={15} /></span><div className="grow"><div className="strong small">{h.action.replaceAll('_', ' ').toLowerCase()}{h.note ? ` — ${h.note}` : ''}</div><div className="tiny muted">{fmtDate(h.createdAt, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} • {h.createdBy.firstName} {h.createdBy.lastName}</div></div></div>)}</div>}</div>
        </div>
      )}
    </Modal>
  );
}
