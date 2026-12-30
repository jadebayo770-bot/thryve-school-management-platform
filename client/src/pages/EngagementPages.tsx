import { useEffect, useState, type FormEvent } from 'react';
import { CalendarDays, FileText, FolderOpen, LifeBuoy, Megaphone, Pencil, Plus, Search, Settings, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { api, downloadFile, errText, fmtDate, qs } from '../api';
import { useAuth } from '../auth';
import { Badge, Btn, Card, EmptyState, Field, Modal, Notice, PageHeader, Spinner, Tabs, useToast } from '../components/ui';

/* ------------------------------- Announcements & events ------------------------------- */

export function AnnouncementsPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const isAdmin = user?.role === 'SCHOOL_ADMIN';
  const [data, setData] = useState<any[]>([]); const [classes, setClasses] = useState<any[]>([]); const [events, setEvents] = useState<any[]>([]);
  const [search, setSearch] = useState(''); const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false); const [editing, setEditing] = useState<any>(null); const [form, setForm] = useState({ title: '', body: '', audience: 'ALL', classId: '' }); const [saving, setSaving] = useState(false);
  const [eventOpen, setEventOpen] = useState(false); const [eventForm, setEventForm] = useState({ title: '', description: '', location: '', startDate: '' });

  const load = async () => { setLoading(true); try { const r = await api<{ data: any[] }>(`/announcements${qs({ search, limit: 50 })}`); setData(r.data); if (isAdmin) { const [c, e] = await Promise.all([api<{ data: any[] }>('/classes'), api<{ data: any[] }>('/school/events')]); setClasses(c.data); setEvents(e.data); } } catch (err) { notify(errText(err), 'error'); } finally { setLoading(false); } };
  useEffect(() => { void load(); }, [search]);
  const openAdd = () => { setEditing(null); setForm({ title: '', body: '', audience: 'ALL', classId: '' }); setOpen(true); };
  const openEdit = (a: any) => { setEditing(a); setForm({ title: a.title, body: a.body, audience: a.audience, classId: a.classId ?? '' }); setOpen(true); };
  const submit = async (e: FormEvent) => { e.preventDefault(); setSaving(true); try { if (editing) await api(`/announcements/${editing.id}`, { method: 'PATCH', body: { title: form.title, body: form.body } }); else { const r = await api<any>('/announcements', { method: 'POST', body: { title: form.title, body: form.body, audience: form.audience, classId: form.audience === 'CLASS' ? form.classId || null : null } }); notify(`Announcement published • ${r.notifiedInApp} in-app notification${r.notifiedInApp === 1 ? '' : 's'} created`); } if (editing) notify('Announcement updated'); setOpen(false); await load(); } catch (err) { notify(errText(err), 'error'); } finally { setSaving(false); } };
  const remove = async (a: any) => { if (!window.confirm(`Delete announcement "${a.title}"?`)) return; try { await api(`/announcements/${a.id}`, { method: 'DELETE' }); notify('Announcement deleted'); await load(); } catch (e) { notify(errText(e), 'error'); } };
  const addEvent = async (e: FormEvent) => { e.preventDefault(); setSaving(true); try { await api('/school/events', { method: 'POST', body: { title: eventForm.title, description: eventForm.description || null, location: eventForm.location || null, startDate: new Date(eventForm.startDate).toISOString() } }); notify('Event added'); setEventOpen(false); setEventForm({ title: '', description: '', location: '', startDate: '' }); await load(); } catch (err) { notify(errText(err), 'error'); } finally { setSaving(false); } };
  const removeEvent = async (ev: any) => { if (!window.confirm(`Delete event "${ev.title}"?`)) return; try { await api(`/school/events/${ev.id}`, { method: 'DELETE' }); notify('Event deleted'); await load(); } catch (e) { notify(errText(e), 'error'); } };

  return (
    <>
      <PageHeader eyebrow="School communication" title="Announcements" subtitle="School-wide, role-based and class-specific updates. In-app notifications are created for the right audience; external channels are not simulated." actions={isAdmin ? <><Btn variant="outline" icon={CalendarDays} onClick={() => setEventOpen(true)}>Add event</Btn><Btn icon={Plus} onClick={openAdd}>New announcement</Btn></> : undefined} />
      <div className="toolbar"><div className="search-box"><Search size={16} /><input className="input" placeholder="Search announcements" value={search} onChange={(e) => setSearch(e.target.value)} /></div></div>
      <div className="split-main">
        <div className="flex-col gap-16">
          {loading ? <Spinner label="Loading announcements" /> : data.length === 0 ? <div className="empty-card"><EmptyState icon={Megaphone} title="No announcements yet" text={isAdmin ? 'Publish a school update for parents, students or teachers.' : 'School updates for you will appear here.'} /></div> : data.map((a) => (
            <div className="announce-card" key={a.id}>
              <div className="flex-between" style={{ alignItems: 'flex-start', gap: 12 }}><div><div className="flex gap-8 flex-wrap"><Badge tone={a.audience === 'CLASS' ? 'blue' : 'lime'}>{a.audience}{a.class ? ` • ${a.class.name}` : ''}</Badge></div><h3 className="mt-8">{a.title}</h3></div>{isAdmin && <div className="flex gap-4"><Btn size="sm" variant="ghost" icon={Pencil} onClick={() => openEdit(a)} aria-label="Edit" /><Btn size="sm" variant="danger" icon={Trash2} onClick={() => void remove(a)} aria-label="Delete" /></div>}</div>
              <p>{a.body}</p>
              <div className="announce-meta"><span>{a.createdBy.firstName} {a.createdBy.lastName}</span><span>•</span><span>{fmtDate(a.createdAt, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span></div>
            </div>
          ))}
        </div>
        {isAdmin && <Card><div className="card-head"><div><h3>Upcoming events</h3><p>Shown on the school dashboard</p></div><Btn size="sm" variant="ghost" icon={Plus} onClick={() => setEventOpen(true)}>Add</Btn></div>{events.length === 0 ? <EmptyState icon={CalendarDays} title="No events" text="Add parent meetings, exams or sports days." /> : <div className="card-list">{events.map((ev) => <div className="list-item" key={ev.id}><span className="list-icon lime"><CalendarDays size={15} /></span><div className="grow"><div className="strong small">{ev.title}</div><div className="tiny muted">{fmtDate(ev.startDate, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}{ev.location ? ` • ${ev.location}` : ''}</div></div><button className="icon-btn" onClick={() => void removeEvent(ev)} aria-label="Delete event"><Trash2 size={15} /></button></div>)}</div>}</Card>}
      </div>
      <Modal open={open} title={editing ? 'Edit announcement' : 'New announcement'} subtitle={editing ? 'Edit the title and message. Audience changes need a new announcement.' : 'Recipients receive an in-app notification instantly. No email or SMS is sent.'} onClose={() => setOpen(false)} size="lg" footer={<><Btn variant="ghost" onClick={() => setOpen(false)}>Cancel</Btn><Btn type="submit" form="announce-form" loading={saving}>{editing ? 'Save changes' : 'Publish announcement'}</Btn></>}>
        <form id="announce-form" className="flex-col gap-16" onSubmit={submit}>
          <Field label="Title" required><input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required minLength={2} /></Field>
          <Field label="Message" required><textarea className="textarea" style={{ minHeight: 150 }} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} required minLength={2} /></Field>
          {!editing && <div className="form-grid"><Field label="Audience" required><select className="select" value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}><option value="ALL">Everyone (staff, parents, students)</option><option value="PARENTS">Parents only</option><option value="STUDENTS">Students only</option><option value="TEACHERS">Teachers only</option><option value="CLASS">A specific class</option></select></Field>{form.audience === 'CLASS' && <Field label="Class" required><select className="select" value={form.classId} onChange={(e) => setForm({ ...form, classId: e.target.value })} required><option value="">Select class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}</div>}
        </form>
      </Modal>
      <Modal open={eventOpen} title="Add a school event" onClose={() => setEventOpen(false)} footer={<><Btn variant="ghost" onClick={() => setEventOpen(false)}>Cancel</Btn><Btn type="submit" form="ev-form" loading={saving}>Add event</Btn></>}>
        <form id="ev-form" className="flex-col gap-16" onSubmit={addEvent}><Field label="Event title" required><input className="input" value={eventForm.title} onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })} required /></Field><Field label="Start date and time" required><input className="input" type="datetime-local" value={eventForm.startDate} onChange={(e) => setEventForm({ ...eventForm, startDate: e.target.value })} required /></Field><Field label="Location"><input className="input" value={eventForm.location} onChange={(e) => setEventForm({ ...eventForm, location: e.target.value })} /></Field><Field label="Description"><textarea className="textarea" value={eventForm.description} onChange={(e) => setEventForm({ ...eventForm, description: e.target.value })} /></Field></form>
      </Modal>
    </>
  );
}

/* ------------------------------- Documents ------------------------------- */

const DOC_CATEGORIES = ['STUDENT_RECORD', 'REPORT_CARD', 'SCHOOL_NOTICE', 'ACADEMIC', 'OTHER'];

export function DocumentsPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const canUpload = user?.role === 'SCHOOL_ADMIN' || user?.role === 'TEACHER';
  const isAdmin = user?.role === 'SCHOOL_ADMIN';
  const [data, setData] = useState<any[]>([]); const [students, setStudents] = useState<any[]>([]); const [search, setSearch] = useState(''); const [category, setCategory] = useState(''); const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false); const [form, setForm] = useState({ title: '', category: 'STUDENT_RECORD', studentId: '' }); const [file, setFile] = useState<File | null>(null); const [saving, setSaving] = useState(false); const [error, setError] = useState('');

  const load = async () => { setLoading(true); try { const r = await api<{ data: any[] }>(`/documents${qs({ search, category, limit: 60 })}`); setData(r.data); } catch (e) { notify(errText(e), 'error'); } finally { setLoading(false); } };
  useEffect(() => { void load(); }, [search, category]);
  useEffect(() => { if (canUpload) api<{ data: any[] }>('/students?status=ACTIVE&limit=100').then((r) => setStudents(r.data)).catch(() => undefined); }, [canUpload]);
  const submit = async (e: FormEvent) => { e.preventDefault(); if (!file) { setError('Choose a file to upload'); return; } setSaving(true); setError(''); try { const fd = new FormData(); fd.append('title', form.title); fd.append('category', form.category); if (form.studentId) fd.append('studentId', form.studentId); fd.append('file', file); await api('/documents', { method: 'POST', body: fd }); notify('Document uploaded securely'); setOpen(false); setFile(null); setForm({ title: '', category: 'STUDENT_RECORD', studentId: '' }); await load(); } catch (err) { setError(errText(err)); } finally { setSaving(false); } };
  const download = async (d: any) => { try { await downloadFile(`/documents/${d.id}/download`, d.fileName); } catch (e) { notify(errText(e), 'error'); } };
  const remove = async (d: any) => { if (!window.confirm(`Delete document "${d.title}"? This removes the stored file.`)) return; try { await api(`/documents/${d.id}`, { method: 'DELETE' }); notify('Document deleted'); await load(); } catch (e) { notify(errText(e), 'error'); } };
  const needsStudent = ['STUDENT_RECORD', 'REPORT_CARD', 'ACADEMIC'].includes(form.category);
  return (
    <>
      <PageHeader eyebrow="Secure files" title="Documents" subtitle="Student records, report cards, school notices and academic files. Files are stored privately and served only through an authorised download endpoint." actions={canUpload ? <Btn icon={Upload} onClick={() => { setError(''); setFile(null); setOpen(true); }}>Upload document</Btn> : undefined} />
      <div className="toolbar"><div className="search-box"><Search size={16} /><input className="input" placeholder="Search documents" value={search} onChange={(e) => setSearch(e.target.value)} /></div><select className="select" style={{ maxWidth: 200 }} value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{DOC_CATEGORIES.map((c) => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}</select><span className="muted small" style={{ marginLeft: 'auto' }}>{data.length} file{data.length === 1 ? '' : 's'}</span></div>
      {loading ? <Spinner label="Loading documents" /> : data.length === 0 ? <div className="empty-card"><EmptyState icon={FolderOpen} title="No documents here" text={canUpload ? 'Upload a student record, notice or report card. Accepted: PDF, JPEG, PNG, WebP, DOCX up to 5 MB.' : 'Documents shared with you will appear here.'} action={canUpload ? <Btn icon={Upload} onClick={() => { setError(''); setFile(null); setOpen(true); }}>Upload the first document</Btn> : undefined} /></div> : (
        <div className="doc-grid">{data.map((d) => <div className="doc-card" key={d.id}><div className="flex-between" style={{ alignItems: 'flex-start' }}><span className="doc-icon"><FileText size={19} /></span><Badge tone="navy">{d.category.replace('_', ' ')}</Badge></div><div><h4>{d.title}</h4><div className="doc-meta mt-8"><span>{d.student ? `${d.student.firstName} ${d.student.lastName} • ${d.student.class?.name ?? 'No class'}` : 'School-wide'}</span></div><div className="doc-meta">{d.fileName} • {(d.size / 1024).toFixed(0)} KB • {fmtDate(d.createdAt)}</div></div><div className="flex gap-8 mt-8"><Btn size="sm" variant="dark" icon={FolderOpen} onClick={() => void download(d)}>Download</Btn>{isAdmin && <Btn size="sm" variant="danger" icon={Trash2} onClick={() => void remove(d)}>Delete</Btn>}</div></div>)}</div>
      )}
      <Modal open={open} title="Upload a secure document" subtitle="Only permitted users can download this file. The storage folder is never publicly accessible." onClose={() => setOpen(false)} footer={<><Btn variant="ghost" onClick={() => setOpen(false)}>Cancel</Btn><Btn type="submit" form="doc-form" loading={saving} icon={Upload}>Upload document</Btn></>}>
        {error && <div className="mb-16"><Notice tone="error">{error}</Notice></div>}
        <form id="doc-form" className="flex-col gap-16" onSubmit={submit}>
          <Field label="Document title" required><input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required minLength={2} /></Field>
          <div className="form-grid"><Field label="Category" required><select className="select" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value, studentId: '' })}>{DOC_CATEGORIES.map((c) => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}</select></Field>{needsStudent && <Field label="Student" required><select className="select" value={form.studentId} onChange={(e) => setForm({ ...form, studentId: e.target.value })} required><option value="">Select student</option>{students.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName} • {s.class?.name ?? 'No class'}</option>)}</select></Field>}</div>
          <label className="file-drop"><input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.docx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /><Upload size={22} color="#5d7d2a" /><strong>{file ? file.name : 'Choose a file'}</strong><small>PDF, JPEG, PNG, WebP or DOCX • maximum 5 MB. File contents are checked, not just the extension.</small></label>
          {!needsStudent && <Notice tone="info">School notices are visible to parents and students in their portals. Other document types without a student are visible to staff only.</Notice>}
        </form>
      </Modal>
    </>
  );
}

/* ------------------------------- School settings ------------------------------- */

export function SchoolSettingsPage() {
  const { refresh } = useAuth();
  const { notify } = useToast();
  const [tab, setTab] = useState('profile');
  const [form, setForm] = useState<any>(null); const [saving, setSaving] = useState(false); const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState<any[]>([]); const [grants, setGrants] = useState<any[]>([]); const [supportForm, setSupportForm] = useState({ subject: '', message: '', priority: 'NORMAL' });

  const load = async () => { setLoading(true); try { const r = await api<{ school: any }>('/school/settings'); const s = r.school; setForm({ name: s.name, email: s.email, phone: s.phone ?? '', address: s.address ?? '', city: s.city ?? '', country: s.country, logoUrl: s.logoUrl ?? '', primaryColor: s.primaryColor, secondaryColor: s.secondaryColor, settings: { motto: s.settings.motto ?? '', currency: s.settings.currency ?? 'NGN', timezone: s.settings.timezone ?? 'Africa/Lagos', caMax: s.settings.caMax ?? 40, examMax: s.settings.examMax ?? 60, caWeight: s.settings.caWeight ?? 40, examWeight: s.settings.examWeight ?? 60, attendanceOpenTime: s.settings.attendanceOpenTime ?? '07:30', attendanceCloseTime: s.settings.attendanceCloseTime ?? '08:30', website: s.settings.website ?? '', gradingScale: s.settings.gradingScale ?? [] } }); } catch (e) { notify(errText(e), 'error'); } finally { setLoading(false); } };
  const loadSupport = async () => { try { const [r, g] = await Promise.all([api<{ data: any[] }>('/school/support-requests'), api<{ data: any[] }>('/school/support-access')]); setRequests(r.data); setGrants(g.data); } catch (e) { notify(errText(e), 'error'); } };
  useEffect(() => { void load(); }, []);
  useEffect(() => { if (tab === 'support') void loadSupport(); }, [tab]);

  const save = async (e: FormEvent) => { e.preventDefault(); if (!form) return; setSaving(true); try { const s = form.settings; await api('/school/settings', { method: 'PATCH', body: { name: form.name, email: form.email, phone: form.phone || null, address: form.address || null, city: form.city || null, country: form.country, logoUrl: form.logoUrl || null, primaryColor: form.primaryColor, secondaryColor: form.secondaryColor, settings: { ...s, caMax: Number(s.caMax), examMax: Number(s.examMax), caWeight: Number(s.caWeight), examWeight: Number(s.examWeight), gradingScale: s.gradingScale.map((g: any) => ({ ...g, min: Number(g.min) })) } } }); notify('School settings saved. Branding updates across your workspace.'); await refresh(); await load(); } catch (err) { notify(errText(err), 'error'); } finally { setSaving(false); } };
  const updateSetting = (key: string, value: any) => setForm((f: any) => ({ ...f, settings: { ...f.settings, [key]: value } }));
  const updateGrade = (index: number, key: string, value: any) => setForm((f: any) => { const scale = [...f.settings.gradingScale]; scale[index] = { ...scale[index], [key]: value }; return { ...f, settings: { ...f.settings, gradingScale: scale } }; });
  const addGrade = () => setForm((f: any) => ({ ...f, settings: { ...f.settings, gradingScale: [...f.settings.gradingScale, { min: 0, grade: 'G', remark: 'New band' }] } }));
  const removeGrade = (index: number) => setForm((f: any) => ({ ...f, settings: { ...f.settings, gradingScale: f.settings.gradingScale.filter((_: any, i: number) => i !== index) } }));

  const sendSupport = async (e: FormEvent) => { e.preventDefault(); setSaving(true); try { await api('/school/support-requests', { method: 'POST', body: supportForm }); notify('Support request sent to Thryve'); setSupportForm({ subject: '', message: '', priority: 'NORMAL' }); await loadSupport(); } catch (err) { notify(errText(err), 'error'); } finally { setSaving(false); } };
  const decideGrant = async (g: any, action: string) => { const labels: Record<string, string> = { approve: 'Approve this support access request? Platform staff will be able to open your school workspace until the session expires. Every use is logged.', reject: 'Reject this support access request?', revoke: 'Revoke this support access now? Platform staff will lose access immediately.' }; if (!window.confirm(labels[action])) return; try { await api(`/school/support-access/${g.id}`, { method: 'PATCH', body: { action } }); notify(action === 'approve' ? 'Support access approved' : action === 'reject' ? 'Request rejected' : 'Support access revoked'); await loadSupport(); } catch (err) { notify(errText(err), 'error'); } };

  if (loading || !form) return <><PageHeader eyebrow="Configuration" title="School settings" subtitle="Loading your school preferences..." /><Spinner label="Loading settings" /></>;
  const s = form.settings;
  return (
    <>
      <PageHeader eyebrow="Configuration" title="School settings" subtitle="Your branding, academic rules, grading scale and Thryve support preferences." />
      <Tabs active={tab} onChange={setTab} items={[{ key: 'profile', label: 'Branding & preferences' }, { key: 'grading', label: 'Grading system' }, { key: 'support', label: 'Support & access', count: requests.length }]} />
      {tab !== 'support' ? (
        <form className="flex-col gap-20" onSubmit={save}>
          {tab === 'profile' ? <div className="split-main">
            <Card><div className="card-head"><div><h3>School profile</h3><p>Shown to staff, parents and students in your portals</p></div><span className="list-icon lime"><Settings size={18} /></span></div><div className="form-grid">
              <Field label="School name" required className="span-2"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
              <Field label="Official email" required><input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></Field><Field label="Phone"><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
              <Field label="Address" className="span-2"><input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field><Field label="City"><input className="input" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></Field><Field label="Country"><input className="input" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} /></Field>
              <Field label="Motto" className="span-2"><input className="input" value={s.motto} onChange={(e) => updateSetting('motto', e.target.value)} /></Field><Field label="Website"><input className="input" value={s.website} onChange={(e) => updateSetting('website', e.target.value)} /></Field><Field label="Currency"><select className="select" value={s.currency} onChange={(e) => updateSetting('currency', e.target.value)}><option value="NGN">NGN - Nigerian Naira</option><option value="USD">USD - US Dollar</option><option value="GBP">GBP - Pound Sterling</option><option value="EUR">EUR - Euro</option><option value="GHS">GHS - Ghanaian Cedi</option><option value="KES">KES - Kenyan Shilling</option><option value="ZAR">ZAR - South African Rand</option></select></Field>
            </div></Card>
            <div className="flex-col gap-20">
              <Card><div className="card-head"><div><h3>Branding</h3><p>Colours apply to your portal and documents</p></div></div><div className="form-grid">
                <Field label="Logo URL" className="span-2" hint="Use a direct HTTPS image link, or leave blank to use initials."><input className="input" value={form.logoUrl} onChange={(e) => setForm({ ...form, logoUrl: e.target.value })} placeholder="https://..." /></Field>
                <Field label="Primary colour"><div className="flex gap-8"><input type="color" value={form.primaryColor} onChange={(e) => setForm({ ...form, primaryColor: e.target.value })} style={{ width: 44, height: 42, border: '1px solid var(--line)', borderRadius: 10, padding: 3, background: '#fff' }} /><input className="input" value={form.primaryColor} onChange={(e) => setForm({ ...form, primaryColor: e.target.value })} /></div></Field>
                <Field label="Accent colour"><div className="flex gap-8"><input type="color" value={form.secondaryColor} onChange={(e) => setForm({ ...form, secondaryColor: e.target.value })} style={{ width: 44, height: 42, border: '1px solid var(--line)', borderRadius: 10, padding: 3, background: '#fff' }} /><input className="input" value={form.secondaryColor} onChange={(e) => setForm({ ...form, secondaryColor: e.target.value })} /></div></Field>
              </div><div className="panel mt-16" style={{ background: 'linear-gradient(135deg,#fff,#f7faf3)' }}><div className="flex gap-8"><span className="school-mini" style={{ background: form.primaryColor, width: 40, height: 40 }}>{form.name.slice(0, 2).toUpperCase()}</span><div><strong className="small">{form.name || 'Your school'}</strong><div className="tiny muted">{s.motto || 'Your school motto'}</div></div></div></div></Card>
              <Card><div className="card-head"><div><h3>Assessment defaults</h3><p>Used when a session has no custom scheme</p></div></div><div className="form-grid"><Field label="CA max"><input className="input" type="number" value={s.caMax} onChange={(e) => updateSetting('caMax', Number(e.target.value))} /></Field><Field label="Exam max"><input className="input" type="number" value={s.examMax} onChange={(e) => updateSetting('examMax', Number(e.target.value))} /></Field><Field label="CA weight (%)"><input className="input" type="number" value={s.caWeight} onChange={(e) => updateSetting('caWeight', Number(e.target.value))} /></Field><Field label="Exam weight (%)"><input className="input" type="number" value={s.examWeight} onChange={(e) => updateSetting('examWeight', Number(e.target.value))} /></Field></div><div className="form-grid mt-16"><Field label="Attendance opens"><input className="input" type="time" value={s.attendanceOpenTime} onChange={(e) => updateSetting('attendanceOpenTime', e.target.value)} /></Field><Field label="Attendance closes"><input className="input" type="time" value={s.attendanceCloseTime} onChange={(e) => updateSetting('attendanceCloseTime', e.target.value)} /></Field></div></Card>
            </div>
          </div> : <Card><div className="card-head"><div><h3>Grading system</h3><p>Scores are matched to the highest band whose minimum is reached. Bands should cover 100 down to 0.</p></div><Btn size="sm" icon={Plus} onClick={addGrade}>Add band</Btn></div><div className="table-wrap"><table className="table"><thead><tr><th>Minimum score (%)</th><th>Grade</th><th>Remark</th><th /></tr></thead><tbody>{s.gradingScale.map((g: any, i: number) => <tr key={i}><td><input className="score-input" type="number" min={0} max={100} value={g.min} onChange={(e) => updateGrade(i, 'min', Number(e.target.value))} /></td><td><input className="input input-sm" style={{ maxWidth: 100 }} value={g.grade} onChange={(e) => updateGrade(i, 'grade', e.target.value)} /></td><td><input className="input input-sm" value={g.remark} onChange={(e) => updateGrade(i, 'remark', e.target.value)} /></td><td className="right"><Btn size="sm" variant="danger" icon={Trash2} onClick={() => removeGrade(i)} /></td></tr>)}</tbody></table></div><Notice tone="info">Example: a score of 72 with bands at 75 (A), 65 (B) and 55 (C) receives grade B. New and corrected results use this scale immediately.</Notice></Card>}
          <div><Btn type="submit" loading={saving}>Save school settings</Btn></div>
        </form>
      ) : (
        <div className="split-main">
          <div className="flex-col gap-16">
            <Card><div className="card-head"><div><h3>Support requests</h3><p>Talk to the Thryve team about setup, issues or training</p></div><span className="list-icon lime"><LifeBuoy size={17} /></span></div>
              <form className="form-grid mb-20" onSubmit={sendSupport}><Field label="Subject" required><input className="input" value={supportForm.subject} onChange={(e) => setSupportForm({ ...supportForm, subject: e.target.value })} required minLength={3} /></Field><Field label="Priority"><select className="select" value={supportForm.priority} onChange={(e) => setSupportForm({ ...supportForm, priority: e.target.value })}><option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option><option value="URGENT">Urgent</option></select></Field><Field label="How can we help?" required className="span-2"><textarea className="textarea" value={supportForm.message} onChange={(e) => setSupportForm({ ...supportForm, message: e.target.value })} required minLength={10} /></Field><div className="span-2"><Btn type="submit" loading={saving}>Send support request</Btn></div></form>
              {requests.length === 0 ? <p className="muted small">You have not raised any support requests.</p> : <div className="card-list">{requests.map((r) => <div className="list-item" key={r.id} style={{ alignItems: 'flex-start' }}><div className="grow"><div className="flex gap-8 flex-wrap"><Badge>{r.status.replace('_', ' ')}</Badge><Badge tone="neutral">{r.priority}</Badge></div><div className="strong small mt-8">{r.subject}</div><p className="small muted mt-8">{r.message}</p>{r.resolution && <Notice tone="success"><span><strong>Thryve response:</strong> {r.resolution}</span></Notice>}<div className="tiny muted mt-8">{r.createdBy.firstName} {r.createdBy.lastName} • {fmtDate(r.createdAt)}</div></div></div>)}</div>}
            </Card>
          </div>
          <div className="flex-col gap-16">
            <Card><div className="card-head"><div><h3>Platform support access</h3><p>You control when Thryve staff can enter your workspace</p></div><span className="list-icon"><ShieldCheck size={17} /></span></div>
              <Notice tone="info">Thryve staff cannot open your records by default. Approve a request only when you are comfortable with the stated reason. Access expires automatically and you can revoke it at any time.</Notice>
              <div className="card-list mt-16">{grants.length === 0 ? <p className="muted small mt-12">No support access requests yet.</p> : grants.map((g) => <div className="list-item" key={g.id} style={{ alignItems: 'flex-start' }}><div className="grow"><div className="flex gap-8 flex-wrap"><Badge>{g.status}</Badge><span className="tiny muted">{g.platformAdmin.firstName} {g.platformAdmin.lastName}</span></div><div className="strong small mt-8">Reason: {g.reason}</div><div className="tiny muted mt-8">Requested {fmtDate(g.createdAt, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}{g.expiresAt ? ` • Expires ${fmtDate(g.expiresAt, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}</div>{g.status === 'PENDING' && <div className="flex gap-8 mt-12"><Btn size="sm" onClick={() => void decideGrant(g, 'approve')}>Approve (requested {g.requestedHours || 24}h)</Btn><Btn size="sm" variant="danger" onClick={() => void decideGrant(g, 'reject')}>Reject</Btn></div>}{g.status === 'APPROVED' && <div className="mt-12"><Btn size="sm" variant="danger" onClick={() => void decideGrant(g, 'revoke')}>Revoke access now</Btn></div>}</div></div>)}</div>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
