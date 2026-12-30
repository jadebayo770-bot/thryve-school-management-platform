import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { config } from '../src/config.js';

const app = createApp();
type TestAgent = ReturnType<typeof request.agent>;
interface Client { agent: TestAgent; csrf: string }

const PASSWORD = 'TestPass#2026';
const today = new Date().toISOString().slice(0, 10);

async function login(email: string, password: string): Promise<Client> {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`Login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return { agent, csrf: res.body.csrfToken };
}
const get = (c: Client, url: string) => c.agent.get(url);
const post = (c: Client, url: string, body: unknown = {}) => c.agent.post(url).set('x-csrf-token', c.csrf).send(body as object);
const patch = (c: Client, url: string, body: unknown = {}) => c.agent.patch(url).set('x-csrf-token', c.csrf).send(body as object);
const put = (c: Client, url: string, body: unknown = {}) => c.agent.put(url).set('x-csrf-token', c.csrf).send(body as object);
const del = (c: Client, url: string) => c.agent.delete(url).set('x-csrf-token', c.csrf);
const upload = (c: Client, url: string, field: string, buffer: Buffer, filename: string, mime = 'application/octet-stream', fields: Record<string, string> = {}) => {
  let req = c.agent.post(url).set('x-csrf-token', c.csrf);
  for (const [key, value] of Object.entries(fields)) req = req.field(key, value);
  return req.attach(field, buffer, { filename, contentType: mime });
};

let platform: Client;
let adminA: Client;
let adminB: Client;
let teacherA1: Client;
let teacherA2: Client;
let parentA: Client;
let parentB: Client;
let studentA: Client;
let studentB: Client;

const S = {} as any;

async function registerAndLoginSchool(info: { name: string; slugEmail: string; adminEmail: string }): Promise<Client> {
  const res = await post(platform, '/api/platform/schools', {
    name: info.name,
    email: `hello@${info.slugEmail}.test`,
    city: 'Lagos',
    subscriptionPlan: 'growth',
    admin: { firstName: 'School', lastName: 'Admin', email: info.adminEmail, password: PASSWORD },
  });
  expect(res.status).toBe(201);
  return login(info.adminEmail, PASSWORD);
}

beforeAll(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "School", "User", "PlatformSetting" CASCADE');
  await fs.rm(path.resolve(config.uploadDir), { recursive: true, force: true }).catch(() => undefined);
  const hash = await bcrypt.hash(PASSWORD, 4);
  await prisma.user.create({ data: { role: 'PLATFORM_ADMIN', email: 'platform@test.local', passwordHash: hash, firstName: 'Thryve', lastName: 'Owner' } });
  platform = await login('platform@test.local', PASSWORD);

  adminA = await registerAndLoginSchool({ name: 'Alpha Test Academy', slugEmail: 'alpha', adminEmail: 'admin@alpha.test' });
  adminB = await registerAndLoginSchool({ name: 'Beta Test Academy', slugEmail: 'beta', adminEmail: 'admin@beta.test' });
  const stats = await get(platform, '/api/platform/stats');
  const schools = await get(platform, '/api/platform/schools');
  S.schoolAId = schools.body.data.find((s: any) => s.slug === 'alpha-test-academy').id;
  S.schoolBId = schools.body.data.find((s: any) => s.slug === 'beta-test-academy').id;
  expect(stats.body.totals.schools).toBe(2);

  // ---------------- School A academic environment ----------------
  const sessionsA = await get(adminA, '/api/sessions');
  S.sessionA = sessionsA.body.data.find((s: any) => s.isCurrent);
  S.termA = S.sessionA.terms.find((t: any) => t.isCurrent) ?? S.sessionA.terms[0];
  S.mathA = (await post(adminA, '/api/subjects', { name: 'Mathematics', code: 'MTH' })).body.subject;
  S.engA = (await post(adminA, '/api/subjects', { name: 'English Language', code: 'ENG' })).body.subject;
  const teacherA1Res = await post(adminA, '/api/teachers', { firstName: 'Tara', lastName: 'One', email: 'teacher1@alpha.test', password: PASSWORD, staffId: 'T-A1' });
  const teacherA2Res = await post(adminA, '/api/teachers', { firstName: 'Tunde', lastName: 'Two', email: 'teacher2@alpha.test', password: PASSWORD, staffId: 'T-A2' });
  expect(teacherA1Res.status).toBe(201);
  S.teacherA1Id = teacherA1Res.body.teacher.user.id;
  S.teacherA2Id = teacherA2Res.body.teacher.user.id;
  S.classA1 = (await post(adminA, '/api/classes', { name: 'JSS 1 A', level: 'JUNIOR_SECONDARY', capacity: 3, classTeacherId: S.teacherA1Id })).body.class;
  S.classA2 = (await post(adminA, '/api/classes', { name: 'JSS 1 B', level: 'JUNIOR_SECONDARY', capacity: 1, classTeacherId: S.teacherA2Id })).body.class;
  S.classImport = (await post(adminA, '/api/classes', { name: 'JSS 1 C', level: 'JUNIOR_SECONDARY', capacity: 20 })).body.class;
  expect((await post(adminA, `/api/classes/${S.classA1.id}/subjects`, { subjectId: S.mathA.id, teacherId: S.teacherA1Id })).status).toBe(201);
  expect((await post(adminA, `/api/classes/${S.classA1.id}/subjects`, { subjectId: S.engA.id, teacherId: S.teacherA2Id })).status).toBe(201);
  expect((await post(adminA, `/api/classes/${S.classA2.id}/subjects`, { subjectId: S.mathA.id, teacherId: S.teacherA1Id })).status).toBe(201);
  expect((await post(adminA, `/api/classes/${S.classA2.id}/subjects`, { subjectId: S.engA.id, teacherId: S.teacherA2Id })).status).toBe(201);

  S.sA1 = (await post(adminA, '/api/students', { firstName: 'Amina', lastName: 'Alpha', classId: S.classA1.id, gender: 'Female', guardianName: 'Pam Alpha' })).body.student;
  S.sA2 = (await post(adminA, '/api/students', { firstName: 'Bola', lastName: 'Alpha', classId: S.classA1.id, gender: 'Male' })).body.student;
  S.sA3 = (await post(adminA, '/api/students', { firstName: 'Chidi', lastName: 'Alpha', classId: S.classA1.id, gender: 'Male' })).body.student;
  const studentUserId = (await prisma.user.create({ data: { schoolId: S.schoolAId, role: 'STUDENT', email: 'student.a@test.local', passwordHash: hash, firstName: 'Amina', lastName: 'Alpha' } })).id;
  await prisma.student.update({ where: { id: S.sA1.id }, data: { userId: studentUserId } });
  S.parentARes = await post(adminA, '/api/parents', { firstName: 'Pam', lastName: 'Alpha', email: 'parent.a@test.local', password: PASSWORD, links: [{ studentId: S.sA1.id, relationship: 'Mother', isPrimary: true }] });
  expect(S.parentARes.status).toBe(201);

  // ---------------- School B academic environment ----------------
  const sessionsB = await get(adminB, '/api/sessions');
  S.sessionB = sessionsB.body.data.find((s: any) => s.isCurrent);
  S.termB = S.sessionB.terms.find((t: any) => t.isCurrent) ?? S.sessionB.terms[0];
  S.mathB = (await post(adminB, '/api/subjects', { name: 'Mathematics', code: 'MTH' })).body.subject;
  S.teacherBResp = await post(adminB, '/api/teachers', { firstName: 'Bella', lastName: 'Beta', email: 'teacher1@beta.test', password: PASSWORD });
  S.classB = (await post(adminB, '/api/classes', { name: 'Primary 5', level: 'PRIMARY', capacity: 20 })).body.class;
  await post(adminB, `/api/classes/${S.classB.id}/subjects`, { subjectId: S.mathB.id, teacherId: S.teacherBResp.body.teacher.user.id });
  S.sB = (await post(adminB, '/api/students', { firstName: 'Zed', lastName: 'Beta', classId: S.classB.id })).body.student;
  expect((await post(adminB, '/api/parents', { firstName: 'Bola', lastName: 'Beta', email: 'parent.b@test.local', password: PASSWORD, links: [{ studentId: S.sB.id, relationship: 'Father' }] })).status).toBe(201);

  teacherA1 = await login('teacher1@alpha.test', PASSWORD);
  teacherA2 = await login('teacher2@alpha.test', PASSWORD);
  parentA = await login('parent.a@test.local', PASSWORD);
  parentB = await login('parent.b@test.local', PASSWORD);
  studentA = await login('student.a@test.local', PASSWORD);
  studentB = await login('student1@beta.test', PASSWORD).catch(async () => {
    // School B has no student portal user in this fixture; create one to test that it still sees nothing in School A.
    const hash2 = await bcrypt.hash(PASSWORD, 4);
    await prisma.user.create({ data: { schoolId: S.schoolBId, role: 'STUDENT', email: 'student.b@test.local', passwordHash: hash2, firstName: 'Zed', lastName: 'Beta' } });
    return login('student.b@test.local', PASSWORD);
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('THRYVE platform integration', () => {
  it('registers schools with isolated environments and rejects duplicate admin emails', async () => {
    const stats = await get(platform, '/api/platform/stats');
    expect(stats.status).toBe(200);
    expect(stats.body.totals.schools).toBe(2);
    expect(stats.body.totals.activeSchools).toBe(2);
    const sessionsA = await get(adminA, '/api/sessions');
    expect(sessionsA.body.data.length).toBeGreaterThanOrEqual(1);
    expect(sessionsA.body.data[0].terms.length).toBe(3);
    const dup = await post(platform, '/api/platform/schools', { name: 'Duplicate School', email: 'dup@test.local', admin: { firstName: 'A', lastName: 'B', email: 'admin@alpha.test', password: PASSWORD } });
    expect(dup.status).toBe(409);
    // Same subject code is allowed in another tenant.
    expect((await post(adminB, '/api/subjects', { name: 'English Language', code: 'ENG' })).status).toBe(201);
  });

  it('enforces authentication, CSRF protection and password reset', async () => {
    expect((await request(app).get('/api/students')).status).toBe(401);
    const bad = await request(app).post('/api/auth/login').send({ email: 'admin@alpha.test', password: 'WrongPass#1' });
    expect(bad.status).toBe(401);
    const me = await get(adminA, '/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('admin@alpha.test');
    expect(JSON.stringify(me.body)).not.toContain('passwordHash');
    // Missing CSRF header on a mutating request is blocked.
    const noCsrf = await adminA.agent.post('/api/subjects').send({ name: 'No Token', code: 'NTK' });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('CSRF_FAILED');
    // Reset flow for parent B.
    const forgot = await request(app).post('/api/auth/forgot-password').send({ email: 'parent.b@test.local' });
    expect(forgot.status).toBe(200);
    expect(forgot.body.resetToken).toBeTruthy();
    const reset = await request(app).post('/api/auth/reset-password').send({ token: forgot.body.resetToken, password: 'NewParent#2026' });
    expect(reset.status).toBe(200);
    expect((await request(app).post('/api/auth/login').send({ email: 'parent.b@test.local', password: PASSWORD })).status).toBe(401);
    parentB = await login('parent.b@test.local', 'NewParent#2026');
    expect((await request(app).post('/api/auth/reset-password').send({ token: forgot.body.resetToken, password: 'Another#2026' })).status).toBe(400);
  });

  it('separates the platform role from tenant data and requires approved audited support access', async () => {
    const direct = await get(platform, '/api/students');
    expect(direct.status).toBe(403);
    expect(direct.body.error.code).toBe('SUPPORT_ACCESS_REQUIRED');
    expect((await get(platform, '/api/school/overview')).status).toBe(403);

    const requestGrant = await post(platform, '/api/platform/support-access', { schoolId: S.schoolAId, reason: 'Investigate a report card formatting ticket', hours: 4 });
    expect(requestGrant.status).toBe(201);
    const grantId = requestGrant.body.grant.id;
    // A different school cannot approve it, and the grant is not usable yet.
    expect((await patch(adminB, `/api/school/support-access/${grantId}`, { action: 'approve' })).status).toBe(404);
    expect((await get(platform, '/api/students').set('x-support-access-id', grantId)).status).toBe(403);

    const approve = await patch(adminA, `/api/school/support-access/${grantId}`, { action: 'approve', hours: 2 });
    expect(approve.status).toBe(200);
    expect(approve.body.grant.status).toBe('APPROVED');
    const supported = await get(platform, '/api/students?limit=100').set('x-support-access-id', grantId);
    expect(supported.status).toBe(200);
    const ids = supported.body.data.map((s: any) => s.id);
    expect(ids).toContain(S.sA1.id);
    expect(ids).not.toContain(S.sB.id);
    // Support access is read-only at the role level: admin-only writes are still refused.
    expect((await platform.agent.post('/api/students').set('x-csrf-token', platform.csrf).set('x-support-access-id', grantId).send({ firstName: 'No', lastName: 'Write' })).status).toBe(403);

    expect((await patch(adminA, `/api/school/support-access/${grantId}`, { action: 'revoke' })).status).toBe(200);
    const afterRevoke = await get(platform, '/api/students').set('x-support-access-id', grantId);
    expect(afterRevoke.status).toBe(403);

    const supportReq = await post(adminA, '/api/school/support-requests', { subject: 'Report card layout', message: 'Please confirm the new layout works for our school.', priority: 'HIGH' });
    expect(supportReq.status).toBe(201);
    const platformList = await get(platform, '/api/platform/support-requests');
    expect(platformList.body.data.some((r: any) => r.id === supportReq.body.request.id)).toBe(true);
    const resolve = await patch(platform, `/api/platform/support-requests/${supportReq.body.request.id}`, { status: 'RESOLVED', resolution: 'Confirmed and tested.' });
    expect(resolve.status).toBe(200);
    const auditGrantLogs = await get(platform, '/api/platform/audit-logs?action=SUPPORT_ACCESS');
    expect(auditGrantLogs.body.data.some((l: any) => l.action === 'SUPPORT_ACCESS_USED')).toBe(true);
  });

  it('blocks cross-tenant access through manipulated IDs, IDs in bodies and filters', async () => {
    expect((await get(adminB, `/api/students/${S.sA1.id}`)).status).toBe(404);
    expect((await patch(adminB, `/api/students/${S.sA1.id}`, { firstName: 'Hacked' })).status).toBe(404);
    expect((await post(adminB, `/api/students/${S.sA1.id}/status`, { status: 'ARCHIVED' })).status).toBe(404);
    expect((await get(adminA, `/api/students/${S.sB.id}`)).status).toBe(404);
    expect((await get(adminA, '/api/students?search=Zed')).body.data.length).toBe(0);
    expect((await post(adminB, '/api/attendance/bulk', { classId: S.classA1.id, date: today, session: 'FULL_DAY', records: [{ studentId: S.sA1.id, status: 'ABSENT' }] })).status).toBe(404);
    expect((await get(adminA, `/api/attendance?classId=${S.classB.id}&date=${today}`)).status).toBe(404);
    expect((await get(adminA, `/api/classes/${S.classB.id}`)).status).toBe(404);
    expect((await put(teacherA1, '/api/results/schemes', { sessionId: S.sessionA.id, caMax: 40, examMax: 60, caWeight: 40, examWeight: 60 })).status).toBe(403);
    expect((await post(adminB, '/api/announcements', { title: 'Wrong tenant', body: 'Should fail', audience: 'CLASS', classId: S.classA1.id })).status).toBe(404);
    // A parent cannot attach a student from another school by supplying an ID in the body.
    const crossLink = await post(adminB, '/api/students', { firstName: 'X', lastName: 'Y', classId: S.classA1.id });
    expect(crossLink.status).toBe(400);
  });

  it('manages students, validates admission numbers, promotes with capacity checks and records history', async () => {
    const search = await get(adminA, '/api/students?search=Amina');
    expect(search.body.data).toHaveLength(1);
    expect(search.body.data[0].admissionNumber).toBe(S.sA1.admissionNumber);
    const dup = await post(adminA, '/api/students', { firstName: 'Copy', lastName: 'Student', admissionNumber: S.sA1.admissionNumber, classId: S.classImport.id });
    expect(dup.status).toBe(409);
    // Move Bola from JSS 1 A to JSS 1 B (capacity 1).
    const promote = await post(adminA, '/api/students/promote', { studentIds: [S.sA2.id], toClassId: S.classA2.id, note: 'Mid-session transfer' });
    expect(promote.status).toBe(200);
    expect(promote.body.promoted).toBe(1);
    // JSS 1 B is now full.
    const full = await post(adminA, '/api/students/promote', { studentIds: [S.sA1.id], toClassId: S.classA2.id });
    expect(full.status).toBe(409);
    expect(full.body.error.code).toBe('CLASS_FULL');
    const detail = await get(adminA, `/api/students/${S.sA2.id}`);
    expect(detail.body.student.class.id).toBe(S.classA2.id);
    expect(detail.body.student.admissionHistory.some((h: any) => h.action === 'PROMOTION')).toBe(true);
    // Teachers cannot create students.
    expect((await post(teacherA1, '/api/students', { firstName: 'No', lastName: 'Access' })).status).toBe(403);
  });

  it('previews and imports students from CSV atomically with duplicate and class validation', async () => {
    const template = await get(adminA, '/api/students/import/template');
    expect(template.status).toBe(200);
    expect(template.text).toContain('admissionNumber,firstName,lastName');

    const before = (await get(adminA, '/api/students?limit=100')).body.pagination.total;
    const badCsv = [
      'admissionNumber,firstName,lastName,className',
      `${S.sA1.admissionNumber},Copy,One,JSS 1 A`,
      ',MissingClass,Student,Unknown Class',
      `IMP-001,,NoFirstName,JSS 1 C`,
    ].join('\n');
    const badPreview = await upload(adminA, '/api/students/import/preview', 'file', Buffer.from(badCsv), 'bad.csv', 'text/csv');
    expect(badPreview.status).toBe(200);
    expect(badPreview.body.canImport).toBe(false);
    expect(badPreview.body.summary.invalidRows).toBe(3);
    expect(badPreview.body.errors.some((e: any) => e.field === 'className')).toBe(true);
    const badImport = await upload(adminA, '/api/students/import', 'file', Buffer.from(badCsv), 'bad.csv', 'text/csv');
    expect(badImport.status).toBe(422);
    expect((await get(adminA, '/api/students?limit=100')).body.pagination.total).toBe(before);

    const goodCsv = [
      'admissionNumber,firstName,lastName,middleName,gender,dateOfBirth,className,email,phone,guardianName,guardianPhone',
      'IMP-001,Ifeoma,Import,,Female,2014-04-02,JSS 1 C,ifeoma.import@test.local,08030000001,Guardian One,08030000002',
      ',Tunde,Import,,Male,2014-08-11,JSS 1 C,,,Guardian Two,08030000003',
    ].join('\n');
    const preview = await upload(adminA, '/api/students/import/preview', 'file', Buffer.from(goodCsv), 'good.csv', 'text/csv');
    expect(preview.status).toBe(200);
    expect(preview.body.canImport).toBe(true);
    expect(preview.body.summary.validRows).toBe(2);
    expect(preview.body.summary.generatedAdmissionNumbers).toBe(1);
    const imported = await upload(adminA, '/api/students/import', 'file', Buffer.from(goodCsv), 'good.csv', 'text/csv');
    expect(imported.status).toBe(201);
    expect(imported.body.imported).toBe(2);
    const after = await get(adminA, `/api/students?classId=${S.classImport.id}&limit=100`);
    expect(after.body.pagination.total).toBe(2);
    expect(after.body.data.every((s: any) => s.admissionNumber.length > 3)).toBe(true);
    // CSV import is admin-only; another school's class name is rejected by class validation.
    expect((await upload(teacherA1, '/api/students/import/preview', 'file', Buffer.from(goodCsv), 'good.csv', 'text/csv')).status).toBe(403);
    const crossCsv = 'firstName,lastName,className\nCross,Tenant,Primary 5';
    const crossPreview = await upload(adminA, '/api/students/import/preview', 'file', Buffer.from(crossCsv), 'cross.csv', 'text/csv');
    expect(crossPreview.body.canImport).toBe(false);
  });

  it('records attendance with upsert, prevents duplicates and enforces teacher and parent access', async () => {
    const roster = await get(teacherA1, `/api/attendance?classId=${S.classA1.id}&date=${today}&session=FULL_DAY`);
    expect(roster.status).toBe(200);
    expect(roster.body.roster).toHaveLength(2);
    const first = await post(teacherA1, '/api/attendance/bulk', { classId: S.classA1.id, date: today, session: 'FULL_DAY', records: [{ studentId: S.sA1.id, status: 'PRESENT' }, { studentId: S.sA3.id, status: 'LATE' }] });
    expect(first.status).toBe(200);
    expect(first.body.saved).toBe(2);
    const second = await post(teacherA1, '/api/attendance/bulk', { classId: S.classA1.id, date: today, session: 'FULL_DAY', records: [{ studentId: S.sA3.id, status: 'ABSENT', remark: 'Sick' }] });
    expect(second.status).toBe(200);
    const after = await get(teacherA1, `/api/attendance?classId=${S.classA1.id}&date=${today}&session=FULL_DAY`);
    expect(after.body.roster).toHaveLength(2);
    expect(after.body.roster.find((s: any) => s.id === S.sA3.id).attendance.status).toBe('ABSENT');
    const summary = await get(adminA, `/api/attendance/summary?classId=${S.classA1.id}&from=${today}&to=${today}`);
    expect(summary.body.overall.total).toBe(2);
    expect(summary.body.overall.PRESENT).toBe(1);
    expect(summary.body.overall.ABSENT).toBe(1);
    // Student not in class and unassigned class are rejected.
    expect((await post(teacherA1, '/api/attendance/bulk', { classId: S.classA1.id, date: today, records: [{ studentId: S.sB.id, status: 'PRESENT' }] })).status).toBe(400);
    expect((await get(teacherA1, `/api/attendance?classId=${S.classImport.id}&date=${today}`)).status).toBe(404);
    // Future dates are rejected.
    expect((await post(teacherA1, '/api/attendance/bulk', { classId: S.classA1.id, date: '2999-01-01', records: [{ studentId: S.sA1.id, status: 'PRESENT' }] })).status).toBe(400);
    // Parent and student see only their own child / self.
    expect((await get(parentA, `/api/attendance/student/${S.sA1.id}`)).status).toBe(200);
    expect((await get(parentA, `/api/attendance/student/${S.sA3.id}`)).status).toBe(404);
    expect((await get(parentA, `/api/attendance/student/${S.sB.id}`)).status).toBe(404);
    expect((await get(studentA, `/api/attendance/student/${S.sA1.id}`)).status).toBe(200);
    expect((await get(studentA, `/api/attendance/student/${S.sA3.id}`)).status).toBe(404);
    expect((await post(parentA, '/api/attendance/bulk', { classId: S.classA1.id, date: today, records: [{ studentId: S.sA1.id, status: 'PRESENT' }] })).status).toBe(403);
  });

  it('runs the result lifecycle, hides unpublished results and audits corrections and report cards', async () => {
    const teacherPost = await post(teacherA1, '/api/results/bulk', {
      classId: S.classA1.id, subjectId: S.mathA.id, sessionId: S.sessionA.id, termId: S.termA.id,
      records: [{ studentId: S.sA1.id, caScore: 36, examScore: 54 }, { studentId: S.sA3.id, caScore: 20, examScore: 30 }],
    });
    expect(teacherPost.status).toBe(200);
    expect(teacherPost.body.status).toBe('DRAFT');
    expect(teacherPost.body.results.find((r: any) => r.studentId === S.sA1.id)).toMatchObject({ total: 90, grade: 'A' });
    expect(teacherPost.body.results.find((r: any) => r.studentId === S.sA3.id)).toMatchObject({ total: 50, grade: 'D' });
    const resultA1 = teacherPost.body.results.find((r: any) => r.studentId === S.sA1.id);
    // Parent cannot see drafts or submitted results.
    expect((await get(parentA, `/api/results?studentId=${S.sA1.id}`)).body.data).toHaveLength(0);
    // Only the assigned subject teacher can enter scores.
    const wrongTeacher = await post(teacherA2, '/api/results/bulk', { classId: S.classA1.id, subjectId: S.mathA.id, sessionId: S.sessionA.id, termId: S.termA.id, records: [{ studentId: S.sA1.id, caScore: 10, examScore: 10 }] });
    expect(wrongTeacher.status).toBe(404);
    // Score ranges are validated.
    const tooHigh = await post(teacherA1, '/api/results/bulk', { classId: S.classA1.id, subjectId: S.mathA.id, sessionId: S.sessionA.id, termId: S.termA.id, records: [{ studentId: S.sA1.id, caScore: 41, examScore: 10 }] });
    expect(tooHigh.status).toBe(400);
    // Teacher submits; teacher cannot approve or publish.
    expect((await post(teacherA1, `/api/results/${resultA1.id}/submit`)).status).toBe(200);
    expect((await post(teacherA1, `/api/results/${resultA1.id}/approve`)).status).toBe(403);
    expect((await post(adminA, `/api/results/${resultA1.id}/publish`)).status).toBe(409);
    expect((await post(adminA, `/api/results/${resultA1.id}/approve`)).status).toBe(200);
    expect((await post(adminA, `/api/results/${resultA1.id}/publish`)).status).toBe(200);

    const parentResults = await get(parentA, `/api/results?studentId=${S.sA1.id}`);
    expect(parentResults.body.data).toHaveLength(1);
    expect(parentResults.body.data[0].total).toBe(90);
    expect(parentResults.body.data[0].status).toBe('PUBLISHED');
    expect((await get(parentB, `/api/results?studentId=${S.sA1.id}`)).body.data).toHaveLength(0);
    expect((await get(studentA, `/api/results?studentId=${S.sA1.id}`)).body.data).toHaveLength(1);
    expect((await get(studentA, `/api/results?studentId=${S.sA3.id}`)).body.data).toHaveLength(0);

    // Teacher cannot overwrite a published result through bulk entry.
    const locked = await post(teacherA1, '/api/results/bulk', { classId: S.classA1.id, subjectId: S.mathA.id, sessionId: S.sessionA.id, termId: S.termA.id, records: [{ studentId: S.sA1.id, caScore: 1, examScore: 1 }] });
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe('RESULT_LOCKED');

    // Admin corrects the published result; the correction is audited and immediately visible.
    const correction = await patch(adminA, `/api/results/${resultA1.id}`, { caScore: 40, examScore: 60, reason: 'Score moderation after remark check' });
    expect(correction.status).toBe(200);
    expect(correction.body.result.total).toBe(100);
    const history = await get(adminA, `/api/results/${resultA1.id}/history`);
    expect(history.body.result.audits).toHaveLength(1);
    expect(history.body.result.audits[0].previous.total).toBe(90);
    expect(history.body.result.audits[0].next.total).toBe(100);
    expect(history.body.result.audits[0].reason).toContain('moderation');
    expect((await get(parentB, `/api/results/${resultA1.id}/history`)).status).toBe(403);
    expect((await get(adminB, `/api/results/${resultA1.id}/history`)).status).toBe(404);
    expect((await get(parentA, `/api/results?studentId=${S.sA1.id}`)).body.data[0].total).toBe(100);

    const summary = await get(adminA, `/api/results/class-summary?classId=${S.classA1.id}&sessionId=${S.sessionA.id}&termId=${S.termA.id}`);
    expect(summary.status).toBe(200);
    expect(summary.body.overall.results).toBe(2);
    expect(summary.body.subjects[0].average).toBe(75);

    const pdf = await get(parentA, `/api/results/report-card/${S.sA1.id}/pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(pdf.body.length).toBeGreaterThan(1000);
    expect((await get(parentB, `/api/results/report-card/${S.sA1.id}/pdf`)).status).toBe(404);
    expect((await get(studentA, `/api/results/report-card/${S.sA1.id}/pdf`)).status).toBe(200);
    // A student with no published results has no report card yet.
    expect((await get(adminA, `/api/results/report-card/${S.sA3.id}/pdf`)).status).toBe(404);
  });

  it('prevents timetable conflicts and serves role-scoped timetables', async () => {
    const slotA = await post(adminA, '/api/timetable', { classId: S.classA1.id, subjectId: S.mathA.id, teacherId: S.teacherA1Id, sessionId: S.sessionA.id, dayOfWeek: 1, startTime: '08:00', endTime: '08:45', room: 'Room 1' });
    expect(slotA.status).toBe(201);
    const teacherConflict = await post(adminA, '/api/timetable', { classId: S.classA2.id, subjectId: S.mathA.id, teacherId: S.teacherA1Id, sessionId: S.sessionA.id, dayOfWeek: 1, startTime: '08:00', endTime: '08:45' });
    expect(teacherConflict.status).toBe(409);
    expect(teacherConflict.body.error.code).toBe('TEACHER_CONFLICT');
    const classConflict = await post(adminA, '/api/timetable', { classId: S.classA1.id, subjectId: S.engA.id, teacherId: S.teacherA2Id, sessionId: S.sessionA.id, dayOfWeek: 1, startTime: '08:00', endTime: '08:45' });
    expect(classConflict.status).toBe(409);
    const otherSlot = await post(adminA, '/api/timetable', { classId: S.classA2.id, subjectId: S.engA.id, teacherId: S.teacherA2Id, sessionId: S.sessionA.id, dayOfWeek: 1, startTime: '08:00', endTime: '08:45' });
    expect(otherSlot.status).toBe(201);
    const englishSlotA1 = await post(adminA, '/api/timetable', { classId: S.classA1.id, subjectId: S.engA.id, teacherId: S.teacherA2Id, sessionId: S.sessionA.id, dayOfWeek: 2, startTime: '08:00', endTime: '08:45' });
    expect(englishSlotA1.status).toBe(201);
    expect((await post(teacherA1, '/api/timetable', { classId: S.classA1.id, subjectId: S.mathA.id, teacherId: S.teacherA1Id, sessionId: S.sessionA.id, dayOfWeek: 3, startTime: '09:00', endTime: '09:45' })).status).toBe(403);
    const ownTimetable = await get(teacherA1, '/api/teachers/me/timetable');
    expect(ownTimetable.body.data.some((s: any) => s.subject.code === 'MTH' && s.class.name === 'JSS 1 A')).toBe(true);
    expect((await get(teacherA1, `/api/timetable?classId=${S.classA2.id}`)).status).toBe(200);
    expect((await get(teacherA1, `/api/timetable?classId=${S.classImport.id}`)).status).toBe(404);
    const parentTimetable = await get(parentA, `/api/timetable/student/${S.sA1.id}`);
    expect(parentTimetable.status).toBe(200);
    expect(parentTimetable.body.data).toHaveLength(2);
    expect((await get(parentB, `/api/timetable/student/${S.sA1.id}`)).status).toBe(404);
    // Updating a slot to conflict with another period is blocked.
    const updateConflict = await patch(adminA, `/api/timetable/${englishSlotA1.body.slot.id}`, { dayOfWeek: 1, startTime: '08:00', endTime: '08:45' });
    expect(updateConflict.status).toBe(409);
  });

  it('records fee structures, partial payments, balances, gateways and reports without cross-tenant leakage', async () => {
    const category = await post(adminA, '/api/finance/categories', { name: 'Tuition', description: 'Termly tuition' });
    expect(category.status).toBe(201);
    const structure = await post(adminA, '/api/finance/structures', { categoryId: category.body.category.id, sessionId: S.sessionA.id, termId: S.termA.id, name: 'Termly Tuition', amount: 100000, dueDate: new Date(Date.now() + 7 * 86400000).toISOString() });
    expect(structure.status).toBe(201);
    const assign = await post(adminA, '/api/finance/assign', { feeStructureId: structure.body.structure.id, classId: S.classA1.id });
    expect(assign.status).toBe(201);
    expect(assign.body.assigned).toBe(2);
    const reassign = await post(adminA, '/api/finance/assign', { feeStructureId: structure.body.structure.id, classId: S.classA1.id });
    expect(reassign.body.assigned).toBe(0);
    expect(reassign.body.skipped).toBe(2);

    const feeA1 = (await get(adminA, `/api/finance/student-fees?studentId=${S.sA1.id}`)).body.data[0];
    expect(feeA1.balance).toBe(100000);
    // Partial payment, then settlement.
    const p1 = await post(adminA, '/api/finance/payments', { studentId: S.sA1.id, studentFeeId: feeA1.id, amount: 40000, method: 'BANK_TRANSFER', reference: 'TRF-001' });
    expect(p1.status).toBe(201);
    expect(p1.body.payment.allocations[0].amount).toBe(40000);
    const p2 = await post(adminA, '/api/finance/payments', { studentId: S.sA1.id, amount: 60000, method: 'CASH' });
    expect(p2.status).toBe(201);
    expect(p2.body.payment.allocations[0].amount).toBe(60000);
    const over = await post(adminA, '/api/finance/payments', { studentId: S.sA1.id, amount: 1, method: 'CASH' });
    expect(over.status).toBe(422);
    const settled = (await get(adminA, `/api/finance/student-fees?studentId=${S.sA1.id}`)).body.data[0];
    expect(settled.balance).toBe(0);
    expect(settled.paid).toBe(100000);
    expect(settled.state).toBe('PAID');
    // Teachers and parents cannot record payments.
    expect((await post(teacherA1, '/api/finance/payments', { studentId: S.sA3.id, amount: 1000, method: 'CASH' })).status).toBe(403);
    expect((await post(parentA, '/api/finance/payments', { studentId: S.sA3.id, amount: 1000, method: 'CASH' })).status).toBe(403);
    // Online gateway is not simulated.
    const gateway = await post(adminA, '/api/finance/payments/gateway/initiate', { studentId: S.sA1.id, amount: 1000 });
    expect(gateway.status).toBe(501);
    expect(gateway.body.error.code).toBe('GATEWAY_NOT_CONFIGURED');

    // Parent statement access is limited to linked children.
    const statement = await get(parentA, `/api/finance/portal/statement/${S.sA1.id}`);
    expect(statement.status).toBe(200);
    expect(statement.body.totals.balance).toBe(0);
    expect(statement.body.payments).toHaveLength(2);
    expect((await get(parentB, `/api/finance/portal/statement/${S.sA1.id}`)).status).toBe(404);
    expect((await get(parentA, '/api/finance/payments')).status).toBe(403);
    expect((await get(adminB, `/api/finance/payments/${p1.body.payment.id}`)).status).toBe(404);
    expect((await get(adminB, `/api/finance/payments/${p1.body.payment.id}/receipt.pdf`)).status).toBe(404);
    const receipt = await get(adminA, `/api/finance/payments/${p1.body.payment.id}/receipt.pdf`);
    expect(receipt.status).toBe(200);
    expect(receipt.headers['content-type']).toContain('application/pdf');
    // Payment CSV export only contains School A's payments.
    const exported = await get(adminA, '/api/finance/payments/export.csv');
    expect(exported.status).toBe(200);
    expect(exported.text).toContain(p1.body.payment.receiptNumber);
    expect(exported.text).not.toContain('Zed Beta');

    // CSV payment import: preview rejects overpayment, then valid import auto-allocates oldest fees.
    const overCsv = `admissionNumber,amount,method,reference,paidAt\n${S.sA3.admissionNumber},150000,CASH,,${today}`;
    const overPreview = await upload(adminA, '/api/finance/payments/import/preview', 'file', Buffer.from(overCsv), 'pay.csv', 'text/csv');
    expect(overPreview.body.canImport).toBe(false);
    expect((await upload(adminA, '/api/finance/payments/import', 'file', Buffer.from(overCsv), 'pay.csv', 'text/csv')).status).toBe(422);
    const goodCsv = `admissionNumber,amount,method,reference,paidAt\n${S.sA3.admissionNumber},25000,BANK_TRANSFER,TXN-55,${today}\n`;
    const preview = await upload(adminA, '/api/finance/payments/import/preview', 'file', Buffer.from(goodCsv), 'pay.csv', 'text/csv');
    expect(preview.body.canImport).toBe(true);
    const imported = await upload(adminA, '/api/finance/payments/import', 'file', Buffer.from(goodCsv), 'pay.csv', 'text/csv');
    expect(imported.status).toBe(201);
    expect(imported.body.imported).toBe(1);
    const feeA3 = (await get(adminA, `/api/finance/student-fees?studentId=${S.sA3.id}`)).body.data[0];
    expect(feeA3.paid).toBe(25000);
    expect(feeA3.balance).toBe(75000);
    expect(feeA3.state).toBe('PARTIAL');

    const report = await get(adminA, `/api/finance/reports/class?classId=${S.classA1.id}&sessionId=${S.sessionA.id}`);
    expect(report.status).toBe(200);
    expect(report.body.totals.billed).toBe(200000);
    expect(report.body.totals.balance).toBe(75000);
    // School B has no access to School A's finance records in its own summary.
    const summaryB = await get(adminB, '/api/finance/summary');
    expect(summaryB.body.totals.billed).toBe(0);
  });

  it('publishes announcements with role and class targeting plus in-app notifications', async () => {
    const classAnn = await post(adminA, '/api/announcements', { title: 'JSS 1 A museum trip', body: 'Please return the consent form by Friday.', audience: 'CLASS', classId: S.classA1.id });
    expect(classAnn.status).toBe(201);
    expect(classAnn.body.notifiedInApp).toBeGreaterThanOrEqual(3);
    expect((await get(parentA, '/api/announcements')).body.data.some((a: any) => a.id === classAnn.body.announcement.id)).toBe(true);
    expect((await get(parentB, '/api/announcements')).body.data.some((a: any) => a.id === classAnn.body.announcement.id)).toBe(false);
    expect((await get(studentA, '/api/announcements')).body.data.some((a: any) => a.id === classAnn.body.announcement.id)).toBe(true);
    const allAnn = await post(adminA, '/api/announcements', { title: 'School closed on Friday', body: 'The school will close early on Friday for staff training.', audience: 'ALL' });
    expect(allAnn.status).toBe(201);
    expect((await get(parentB, '/api/announcements')).body.data.some((a: any) => a.id === allAnn.body.announcement.id)).toBe(false); // School A announcement is still invisible in School B
    const bAnn = await post(adminB, '/api/announcements', { title: 'Beta sports day', body: 'Sports day starts at 9am.', audience: 'ALL' });
    expect((await get(parentB, '/api/announcements')).body.data.some((a: any) => a.id === bAnn.body.announcement.id)).toBe(true);
    expect((await get(parentA, '/api/announcements')).body.data.some((a: any) => a.id === bAnn.body.announcement.id)).toBe(false);

    const notifications = await get(parentA, '/api/notifications');
    expect(notifications.body.unread).toBeGreaterThanOrEqual(2);
    const firstId = notifications.body.data[0].id;
    expect((await patch(parentA, `/api/notifications/${firstId}/read`)).status).toBe(200);
    expect((await patch(parentB, `/api/notifications/${firstId}/read`)).status).toBe(404);
    expect((await post(parentA, '/api/notifications/read-all')).body.updated).toBeGreaterThanOrEqual(1);
    expect((await get(parentA, '/api/notifications')).body.unread).toBe(0);
    // Teachers can read announcements but cannot publish or delete them.
    expect((await get(teacherA1, '/api/announcements')).status).toBe(200);
    expect((await post(teacherA1, '/api/announcements', { title: 'No', body: 'Not allowed' })).status).toBe(403);
    expect((await del(teacherA1, `/api/announcements/${classAnn.body.announcement.id}`)).status).toBe(403);
  });

  it('stores documents privately with access checks, file-type validation and authorised downloads', async () => {
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
    const uploadRes = await upload(teacherA1, '/api/documents', 'file', pdf, 'medical-record.pdf', 'application/pdf', { title: 'Medical record', category: 'STUDENT_RECORD', studentId: S.sA1.id });
    expect(uploadRes.status).toBe(201);
    const docId = uploadRes.body.document.id;
    const meta = await get(parentA, '/api/documents');
    expect(meta.body.data.some((d: any) => d.id === docId)).toBe(true);
    expect(meta.body.data[0].storedName).toBeUndefined();
    expect((await get(parentA, `/api/documents/${docId}/download`)).status).toBe(200);
    expect((await get(studentA, `/api/documents/${docId}/download`)).status).toBe(200);
    expect((await get(parentB, `/api/documents/${docId}/download`)).status).toBe(404);
    expect((await get(adminB, `/api/documents/${docId}/download`)).status).toBe(404);
    expect((await request(app).get(`/api/documents/${docId}/download`)).status).toBe(401);
    // Cross-tenant student target and unassigned class teacher are refused.
    expect((await upload(teacherA1, '/api/documents', 'file', pdf, 'other.pdf', 'application/pdf', { title: 'Wrong tenant', category: 'STUDENT_RECORD', studentId: S.sB.id })).status).toBe(404);
    expect((await upload(parentA, '/api/documents', 'file', pdf, 'parent.pdf', 'application/pdf', { title: 'Not allowed', category: 'OTHER' })).status).toBe(403);
    // Content validation rejects a text file disguised as a PDF.
    const bad = await upload(teacherA1, '/api/documents', 'file', Buffer.from('not really a pdf'), 'fake.pdf', 'application/pdf', { title: 'Fake PDF', category: 'SCHOOL_NOTICE' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('INVALID_FILE_TYPE');
    // Only school admins can delete.
    expect((await del(teacherA1, `/api/documents/${docId}`)).status).toBe(403);
    expect((await del(adminA, `/api/documents/${docId}`)).status).toBe(200);
    expect((await get(parentA, `/api/documents/${docId}/download`)).status).toBe(404);
  });

  it('updates school branding and grading settings per tenant, with admin-only access', async () => {
    const update = await patch(adminA, '/api/school/settings', { name: 'Alpha Test Academy Updated', primaryColor: '#112233', settings: { motto: 'Learn with purpose', gradingScale: [{ min: 0, grade: 'F', remark: 'Needs improvement' }, { min: 50, grade: 'P', remark: 'Pass' }, { min: 80, grade: 'D', remark: 'Distinction' }] } });
    expect(update.status).toBe(200);
    expect(update.body.school.name).toBe('Alpha Test Academy Updated');
    const settingsA = await get(adminA, '/api/school/settings');
    expect(settingsA.body.school.primaryColor).toBe('#112233');
    expect(settingsA.body.school.settings.motto).toBe('Learn with purpose');
    expect(settingsA.body.school.settings.gradingScale).toHaveLength(3);
    const settingsB = await get(adminB, '/api/school/settings');
    expect(settingsB.body.school.name).toBe('Beta Test Academy');
    expect(settingsB.body.school.primaryColor).not.toBe('#112233');
    expect((await patch(teacherA1, '/api/school/settings', { name: 'Hacked' })).status).toBe(403);
    expect((await patch(parentA, '/api/school/settings', { name: 'Hacked' })).status).toBe(403);
    const badWeight = await patch(adminA, '/api/school/settings', { settings: { caWeight: 80, examWeight: 60 } });
    expect(badWeight.status).toBe(400);
    // New grade scale applies to later corrections (100 -> D under the new bands).
    const results = await get(adminA, `/api/results?classId=${S.classA1.id}&subjectId=${S.mathA.id}&sessionId=${S.sessionA.id}&termId=${S.termA.id}`);
    const result = results.body.data.find((r: any) => r.studentId === S.sA1.id);
    const corrected = await patch(adminA, `/api/results/${result.id}`, { caScore: 40, examScore: 60, reason: 'Check new grading scale' });
    expect(corrected.status).toBe(200);
    expect(corrected.body.result.grade).toBe('D');
  });

  it('writes audit logs for sensitive actions without exposing secrets', async () => {
    const logs = await get(platform, '/api/platform/audit-logs?limit=100');
    expect(logs.status).toBe(200);
    const actions = logs.body.data.map((l: any) => l.action);
    for (const expected of ['SCHOOL_REGISTERED', 'STUDENT_CREATED', 'ATTENDANCE_RECORDED', 'RESULTS_SAVED', 'RESULT_CORRECTED', 'PAYMENT_RECORDED', 'SCHOOL_SETTINGS_UPDATED', 'DOCUMENT_UPLOADED', 'ANNOUNCEMENT_PUBLISHED', 'SUPPORT_ACCESS_USED']) {
      expect(actions).toContain(expected);
    }
    const serialized = JSON.stringify(logs.body.data);
    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toContain(PASSWORD);
    expect(serialized).not.toContain('NewParent#2026');
    expect(serialized).not.toContain('thryve_session');
    // Tenant admins do not get platform audit logs.
    expect((await get(adminA, '/api/platform/audit-logs')).status).toBe(403);
    const health = await get(platform, '/api/platform/health');
    expect(health.status).toBe(200);
    expect(health.body.database).toBe('ok');
    expect((await request(app).get('/api/health')).status).toBe(200);
  });
});
