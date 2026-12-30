import { useEffect, useState, type FormEvent } from 'react';
import { HeartHandshake, Pencil, Plus, Search, UserCheck, UserPlus, Users } from 'lucide-react';
import { api, errText, fmtDate, qs } from '../api';
import { Badge, Btn, EmptyState, Field, Modal, Notice, PageHeader, Spinner, useToast } from '../components/ui';

const EMPTY_TEACHER = { firstName: '', lastName: '', email: '', phone: '', staffId: '', qualification: '', specialization: '', employmentType: 'FULL_TIME', password: '' };

export function TeachersPage() {
  const { notify } = useToast();
  const [data, setData] = useState<any[]>([]); const [pg, setPg] = useState({ page: 1, pages: 1, total: 0 }); const [search, setSearch] = useState(''); const [active, setActive] = useState(''); const [page, setPage] = useState(1); const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false); const [editing, setEditing] = useState<any>(null); const [form, setForm] = useState({ ...EMPTY_TEACHER }); const [saving, setSaving] = useState(false); const [error, setError] = useState(''); const [tempPassword, setTempPassword] = useState('');
  const load = async (p = page) => { setLoading(true); try { const r = await api<{ data: any[]; pagination: any }>(`/teachers${qs({ search, active, page: p, limit: 20 })}`); setData(r.data); setPg(r.pagination); setPage(r.pagination.page); } catch (e) { notify(errText(e), 'error'); } finally { setLoading(false); } };
  useEffect(() => { void load(1); }, [search, active]);
  const openAdd = () => { setEditing(null); setForm({ ...EMPTY_TEACHER }); setError(''); setTempPassword(''); setOpen(true); };
  const openEdit = (t: any) => { setEditing(t); setError(''); setTempPassword(''); setForm({ firstName: t.user.firstName, lastName: t.user.lastName, email: t.user.email, phone: t.phone ?? t.user.phone ?? '', staffId: t.staffId, qualification: t.qualification ?? '', specialization: t.specialization ?? '', employmentType: t.employmentType, password: '' }); setOpen(true); };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSaving(true); setError(''); setTempPassword('');
    try {
      if (editing) { await api(`/teachers/${editing.id}`, { method: 'PATCH', body: { firstName: form.firstName, lastName: form.lastName, phone: form.phone || null, staffId: form.staffId, qualification: form.qualification || null, specialization: form.specialization || null, employmentType: form.employmentType, ...(form.password ? { password: form.password } : {}) } }); notify('Teacher profile updated'); }
      else { const r = await api<{ temporaryPassword?: string }>('/teachers', { method: 'POST', body: { ...form, phone: form.phone || null, qualification: form.qualification || null, specialization: form.specialization || null, staffId: form.staffId || undefined, password: form.password || undefined } }); notify('Teacher account created'); if (r.temporaryPassword) { setTempPassword(r.temporaryPassword); await load(1); return; } }
      setOpen(false); await load();
    } catch (err) { setError(errText(err)); } finally { setSaving(false); }
  };
  const toggle = async (t: any) => { try { await api(`/teachers/${t.id}`, { method: 'PATCH', body: { isActive: !t.user.isActive } }); notify(t.user.isActive ? 'Teacher deactivated and signed out' : 'Teacher reactivated'); await load(); } catch (e) { notify(errText(e), 'error'); } };
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  return (
    <>
      <PageHeader eyebrow="Staff" title="Teachers" subtitle="Accounts, employment details, class leadership and subject assignments." actions={<Btn icon={UserPlus} onClick={openAdd}>Add teacher</Btn>} />
      <div className="toolbar"><div className="search-box"><Search size={16} /><input className="input" placeholder="Search name, email or staff ID" value={search} onChange={(e) => setSearch(e.target.value)} /></div><select className="select" style={{ maxWidth: 170 }} value={active} onChange={(e) => setActive(e.target.value)}><option value="">All accounts</option><option value="true">Active</option><option value="false">Deactivated</option></select><span className="muted small" style={{ marginLeft: 'auto' }}>{pg.total} teachers</span></div>
      <div className="page-card">{loading ? <Spinner label="Loading teachers" /> : data.length === 0 ? <EmptyState icon={Users} title="No teachers yet" text="Create teacher accounts so they can take attendance and enter results." action={<Btn icon={UserPlus} onClick={openAdd}>Add the first teacher</Btn>} /> : <>
        <div className="table-wrap"><table className="table"><thead><tr><th>Teacher</th><th>Staff ID</th><th>Class leadership</th><th>Subject assignments</th><th>Status</th><th /></tr></thead><tbody>
          {data.map((t) => <tr key={t.id}><td><div className="cell-main"><span className="avatar avatar-sm">{t.user.firstName[0]}{t.user.lastName[0]}</span><div><div className="cell-title">{t.user.firstName} {t.user.lastName}</div><div className="cell-sub">{t.user.email}</div></div></div></td><td className="mono small">{t.staffId}</td><td>{t.classTeacherOf.length ? t.classTeacherOf.map((c: any) => <Badge key={c.id} tone="lime">{c.name}</Badge>) : <span className="muted small">None</span>}</td><td><div className="chip-row">{t.assignments.length ? t.assignments.slice(0, 4).map((a: any) => <span className="chip" key={a.id}>{a.subjectName} • {a.className}</span>) : <span className="muted small">No subjects</span>}{t.assignments.length > 4 && <span className="chip">+{t.assignments.length - 4}</span>}</div></td><td><Badge tone={t.user.isActive ? 'green' : 'red'}>{t.user.isActive ? 'ACTIVE' : 'DEACTIVATED'}</Badge></td><td className="right"><div className="cell-actions"><Btn size="sm" variant="outline" icon={Pencil} onClick={() => openEdit(t)}>Edit</Btn><Btn size="sm" variant={t.user.isActive ? 'danger' : 'soft'} onClick={() => void toggle(t)}>{t.user.isActive ? 'Deactivate' : 'Activate'}</Btn></div></td></tr>)}
        </tbody></table></div>
        <div className="pagination-row"><span>Page {pg.page} of {pg.pages || 1}</span><div className="flex gap-8"><Btn size="sm" variant="outline" disabled={page <= 1} onClick={() => load(page - 1)}>Previous</Btn><Btn size="sm" variant="outline" disabled={page >= pg.pages} onClick={() => load(page + 1)}>Next</Btn></div></div>
      </>}</div>
      <Modal open={open} title={editing ? 'Edit teacher' : 'Add a teacher'} subtitle="Teachers can only see classes and subjects assigned to them." onClose={() => setOpen(false)} size="lg" footer={<><Btn variant="ghost" onClick={() => setOpen(false)}>Close</Btn><Btn type="submit" form="teacher-form" loading={saving}>{editing ? 'Save changes' : 'Create teacher account'}</Btn></>}>
        {error && <div className="mb-16"><Notice tone="error">{error}</Notice></div>}
        {tempPassword && <div className="mb-16"><Notice tone="success">Teacher account created. Temporary password (shown once): <strong className="mono">{tempPassword}</strong></Notice></div>}
        <form id="teacher-form" className="flex-col gap-16" onSubmit={submit}>
          <div className="form-grid">
            <Field label="First name" required><input className="input" value={form.firstName} onChange={(e) => set('firstName', e.target.value)} required /></Field><Field label="Last name" required><input className="input" value={form.lastName} onChange={(e) => set('lastName', e.target.value)} required /></Field>
            <Field label="Email address" required><input className="input" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} disabled={!!editing} required /></Field><Field label="Phone"><input className="input" value={form.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
            <Field label="Staff ID" hint="Leave blank to auto-generate"><input className="input" value={form.staffId} onChange={(e) => set('staffId', e.target.value)} /></Field><Field label="Employment type"><select className="select" value={form.employmentType} onChange={(e) => set('employmentType', e.target.value)}><option value="FULL_TIME">Full time</option><option value="PART_TIME">Part time</option><option value="CONTRACT">Contract</option></select></Field>
            <Field label="Qualification"><input className="input" value={form.qualification} onChange={(e) => set('qualification', e.target.value)} placeholder="e.g. B.Ed" /></Field><Field label="Specialization"><input className="input" value={form.specialization} onChange={(e) => set('specialization', e.target.value)} /></Field>
            <Field label={editing ? 'Reset password (optional)' : 'Password (optional)'} hint="Leave blank to generate a temporary password." className="span-2"><input className="input" value={form.password} onChange={(e) => set('password', e.target.value)} minLength={8} /></Field>
          </div>
          <p className="tiny muted">After creating the account, assign subjects and class leadership under Classes & subjects.</p>
        </form>
      </Modal>
    </>
  );
}

const EMPTY_PARENT = { firstName: '', lastName: '', email: '', phone: '', password: '' };

export function ParentsPage() {
  const { notify } = useToast();
  const [data, setData] = useState<any[]>([]); const [students, setStudents] = useState<any[]>([]); const [search, setSearch] = useState(''); const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false); const [editing, setEditing] = useState<any>(null); const [form, setForm] = useState({ ...EMPTY_PARENT }); const [links, setLinks] = useState<Set<string>>(new Set()); const [tempPassword, setTempPassword] = useState(''); const [error, setError] = useState(''); const [saving, setSaving] = useState(false);
  const load = async () => { setLoading(true); try { const r = await api<{ data: any[] }>(`/parents${qs({ search, limit: 100 })}`); setData(r.data); } catch (e) { notify(errText(e), 'error'); } finally { setLoading(false); } };
  useEffect(() => { void load(); }, [search]);
  useEffect(() => { api<{ data: any[] }>('/students?status=ACTIVE&limit=100').then((r) => setStudents(r.data)).catch(() => undefined); }, []);
  const openAdd = () => { setEditing(null); setForm({ ...EMPTY_PARENT }); setLinks(new Set()); setTempPassword(''); setError(''); setOpen(true); };
  const openEdit = (p: any) => { setEditing(p); setForm({ firstName: p.firstName, lastName: p.lastName, email: p.email, phone: p.phone ?? '', password: '' }); setTempPassword(''); setError(''); setOpen(true); };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setSaving(true); setError(''); setTempPassword('');
    try {
      if (editing) { await api(`/parents/${editing.id}`, { method: 'PATCH', body: { firstName: form.firstName, lastName: form.lastName, phone: form.phone || null, ...(form.password ? { password: form.password } : {}) } }); notify('Parent account updated'); setOpen(false); await load(); }
      else { const r = await api<{ temporaryPassword?: string }>('/parents', { method: 'POST', body: { firstName: form.firstName, lastName: form.lastName, email: form.email, phone: form.phone || null, password: form.password || undefined, links: [...links].map((studentId) => ({ studentId, relationship: 'Guardian', isPrimary: false })) } }); notify('Parent account created'); if (r.temporaryPassword) { setTempPassword(r.temporaryPassword); setLinks(new Set()); setForm({ ...EMPTY_PARENT }); await load(); return; } setOpen(false); await load(); }
    } catch (err) { setError(errText(err)); } finally { setSaving(false); }
  };
  const toggle = async (p: any) => { try { await api(`/parents/${p.id}`, { method: 'PATCH', body: { isActive: !p.isActive } }); notify(p.isActive ? 'Parent deactivated' : 'Parent reactivated'); await load(); } catch (e) { notify(errText(e), 'error'); } };
  const unlink = async (parentId: string, studentId: string) => { try { await api(`/parents/${parentId}/link/${studentId}`, { method: 'DELETE' }); notify('Child link removed'); await load(); } catch (e) { notify(errText(e), 'error'); } };
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  return (
    <>
      <PageHeader eyebrow="Families" title="Parents" subtitle="Parent accounts only see children explicitly linked to them. Links are validated on the server for every request." actions={<Btn icon={UserPlus} onClick={openAdd}>Add parent</Btn>} />
      <div className="toolbar"><div className="search-box"><Search size={16} /><input className="input" placeholder="Search name, email or phone" value={search} onChange={(e) => setSearch(e.target.value)} /></div><span className="muted small" style={{ marginLeft: 'auto' }}>{data.length} parent{data.length === 1 ? '' : 's'}</span></div>
      <div className="page-card">{loading ? <Spinner label="Loading parents" /> : data.length === 0 ? <EmptyState icon={HeartHandshake} title="No parent accounts yet" text="Create a parent account and link one or more children." action={<Btn icon={UserPlus} onClick={openAdd}>Add the first parent</Btn>} /> : <>
        <div className="table-wrap"><table className="table"><thead><tr><th>Parent</th><th>Contact</th><th>Linked children</th><th>Status</th><th /></tr></thead><tbody>
          {data.map((p) => <tr key={p.id}><td><div className="cell-main"><span className="avatar avatar-sm">{p.firstName[0]}{p.lastName[0]}</span><div><div className="cell-title">{p.firstName} {p.lastName}</div><div className="cell-sub">Joined {fmtDate(p.createdAt)}</div></div></div></td><td><div className="small">{p.email}</div><div className="cell-sub">{p.phone ?? '--'}</div></td><td><div className="chip-row">{p.parentStudents.length === 0 ? <span className="muted small">No children linked</span> : p.parentStudents.map((l: any) => <span className="chip chip-lime" key={l.id}>{l.student.firstName} {l.student.lastName} ({l.student.class?.name ?? 'No class'}) <button onClick={() => void unlink(p.id, l.student.id)} aria-label="Remove link" style={{ border: 0, background: 'none', padding: 0, color: 'inherit', fontWeight: 800 }}>×</button></span>)}</div></td><td><Badge tone={p.isActive ? 'green' : 'red'}>{p.isActive ? 'ACTIVE' : 'DEACTIVATED'}</Badge></td><td className="right"><div className="cell-actions"><Btn size="sm" variant="outline" icon={Pencil} onClick={() => openEdit(p)}>Edit</Btn><Btn size="sm" variant={p.isActive ? 'danger' : 'soft'} onClick={() => void toggle(p)}>{p.isActive ? 'Deactivate' : 'Activate'}</Btn></div></td></tr>)}
        </tbody></table></div>
      </>}</div>
      <Modal open={open} title={editing ? 'Edit parent account' : 'Add a parent'} subtitle={editing ? 'Manage account details. Link or unlink children from the parents table.' : 'Create a parent portal account and optionally link children now.'} onClose={() => setOpen(false)} footer={<><Btn variant="ghost" onClick={() => setOpen(false)}>Close</Btn><Btn type="submit" form="parent-form" loading={saving}>{editing ? 'Save changes' : 'Create parent account'}</Btn></>}>
        {error && <div className="mb-16"><Notice tone="error">{error}</Notice></div>}
        {tempPassword && <div className="mb-16"><Notice tone="success">Parent account created. Temporary password (shown once): <strong className="mono">{tempPassword}</strong></Notice></div>}
        <form id="parent-form" className="flex-col gap-16" onSubmit={submit}>
          <div className="form-grid">
            <Field label="First name" required><input className="input" value={form.firstName} onChange={(e) => set('firstName', e.target.value)} required /></Field><Field label="Last name" required><input className="input" value={form.lastName} onChange={(e) => set('lastName', e.target.value)} required /></Field>
            <Field label="Email address" required><input className="input" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} disabled={!!editing} required /></Field><Field label="Phone"><input className="input" value={form.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
            <Field label={editing ? 'Reset password (optional)' : 'Password (optional)'} hint="Leave blank to generate a temporary password." className="span-2"><input className="input" value={form.password} onChange={(e) => set('password', e.target.value)} minLength={8} /></Field>
          </div>
          {!editing && <div><span className="field-label">Link children (optional)</span><div className="panel mt-8" style={{ maxHeight: 190, overflowY: 'auto' }}>{students.length === 0 ? <p className="muted small">No active students yet.</p> : students.map((s) => <label key={s.id} className="checkbox-row" style={{ padding: '5px 0' }}><input type="checkbox" checked={links.has(s.id)} onChange={() => setLinks((old) => { const n = new Set(old); if (n.has(s.id)) n.delete(s.id); else n.add(s.id); return n; })} /><span>{s.firstName} {s.lastName} <span className="muted small">• {s.class?.name ?? 'No class'} • {s.admissionNumber}</span></span></label>)}</div></div>}
        </form>
      </Modal>
    </>
  );
}
