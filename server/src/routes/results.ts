import { Router, type Request } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { AppError, asyncHandler, parseId, parsePagination } from '../lib/errors.js';
import { audit, calculateGrade, gradingScaleFromSettings, roundMoney } from '../lib/services.js';
import { authenticate, csrfProtect, requireRoles, resolveTenant } from '../middleware/auth.js';
import { assertResultEntryAccess, assertStudentAccess, assertTeachingClass } from '../lib/access.js';
import { buildReportCardPdf } from '../lib/reportCard.js';

export const resultsRouter = Router();
resultsRouter.use(authenticate, csrfProtect, resolveTenant);

const adminOnly = requireRoles('SCHOOL_ADMIN');
const adminOrSupport = requireRoles('SCHOOL_ADMIN', 'PLATFORM_ADMIN');

interface Scheme {
  caMax: number;
  examMax: number;
  caWeight: number;
  examWeight: number;
}

async function getScheme(schoolId: string, sessionId: string): Promise<Scheme> {
  const [scheme, school] = await Promise.all([
    prisma.assessmentScheme.findFirst({ where: { schoolId, sessionId } }),
    prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { settings: true } }),
  ]);
  if (scheme) return { caMax: scheme.caMax, examMax: scheme.examMax, caWeight: scheme.caWeight, examWeight: scheme.examWeight };
  const settings = (school.settings ?? {}) as Record<string, unknown>;
  return {
    caMax: Number(settings.caMax ?? 40),
    examMax: Number(settings.examMax ?? 60),
    caWeight: Number(settings.caWeight ?? 40),
    examWeight: Number(settings.examWeight ?? 60),
  };
}

function computeTotal(ca: number, exam: number, scheme: Scheme): number {
  return roundMoney((ca / scheme.caMax) * scheme.caWeight + (exam / scheme.examMax) * scheme.examWeight);
}

resultsRouter.get(
  '/schemes',
  requireRoles('SCHOOL_ADMIN', 'PLATFORM_ADMIN', 'TEACHER'),
  asyncHandler(async (req, res) => {
    const schoolId = req.tenant!.schoolId;
    const sessionId = String(req.query.sessionId ?? '');
    const schemes = await prisma.assessmentScheme.findMany({ where: { schoolId }, include: { session: { select: { id: true, name: true } } } });
    const school = await prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { settings: true } });
    let effective: Scheme | null = null;
    if (sessionId) {
      const found = await prisma.academicSession.findFirst({ where: { id: sessionId, schoolId } });
      if (found) effective = await getScheme(schoolId, sessionId);
    }
    res.json({ data: schemes, effective, schoolDefaults: { caMax: Number((school.settings as Record<string, number>).caMax ?? 40), examMax: Number((school.settings as Record<string, number>).examMax ?? 60), caWeight: Number((school.settings as Record<string, number>).caWeight ?? 40), examWeight: Number((school.settings as Record<string, number>).examWeight ?? 60) } });
  }),
);

resultsRouter.put(
  '/schemes',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        sessionId: z.string().min(1),
        caMax: z.number().positive().max(100),
        examMax: z.number().positive().max(100),
        caWeight: z.number().min(0).max(100),
        examWeight: z.number().min(0).max(100),
      })
      .parse(req.body);
    if (Math.abs(body.caWeight + body.examWeight - 100) > 0.001) throw new AppError(400, 'CA weight and exam weight must add up to 100', 'VALIDATION_ERROR');
    const schoolId = req.tenant!.schoolId;
    const session = await prisma.academicSession.findFirst({ where: { id: body.sessionId, schoolId } });
    if (!session) throw new AppError(404, 'Academic session not found', 'NOT_FOUND');
    const scheme = await prisma.assessmentScheme.upsert({
      where: { schoolId_sessionId: { schoolId, sessionId: body.sessionId } },
      create: { schoolId, ...body },
      update: { caMax: body.caMax, examMax: body.examMax, caWeight: body.caWeight, examWeight: body.examWeight },
    });
    await audit(req, { action: 'ASSESSMENT_SCHEME_UPDATED', entityType: 'AssessmentScheme', entityId: scheme.id, metadata: { sessionId: body.sessionId, caMax: body.caMax, examMax: body.examMax, caWeight: body.caWeight, examWeight: body.examWeight } });
    res.json({ scheme });
  }),
);

resultsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query);
    const user = req.auth!.user;
    const schoolId = req.tenant!.schoolId;
    const and: any[] = [{ schoolId }];
    const text = (key: string) => String(req.query[key] ?? '').trim();
    const classId = text('classId');
    const subjectId = text('subjectId');
    const sessionId = text('sessionId');
    const termId = text('termId');
    const studentId = text('studentId');
    const status = text('status');
    if (classId) and.push({ classId });
    if (subjectId) and.push({ subjectId });
    if (sessionId) and.push({ sessionId });
    if (termId) and.push({ termId });
    if (studentId) and.push({ studentId });
    if (status && ['DRAFT', 'SUBMITTED', 'APPROVED', 'PUBLISHED'].includes(status)) and.push({ status });

    if (user.role === 'TEACHER') {
      const assignments = await prisma.classSubject.findMany({ where: { schoolId, teacherId: user.id }, select: { classId: true, subjectId: true } });
      if (!assignments.length) {
        res.json({ data: [], pagination: { page, limit, total: 0, pages: 0 } });
        return;
      }
      and.push({ OR: assignments.map((a) => ({ classId: a.classId, subjectId: a.subjectId })) });
    } else if (user.role === 'PARENT') {
      and.push({ status: 'PUBLISHED' }, { student: { parentLinks: { some: { parentId: user.id } } } });
    } else if (user.role === 'STUDENT') {
      and.push({ status: 'PUBLISHED' }, { student: { userId: user.id } });
    }

    const where = { AND: and };
    const [data, total] = await Promise.all([
      prisma.result.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }],
        skip,
        take: limit,
        include: {
          student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true, class: { select: { id: true, name: true } } } },
          subject: { select: { id: true, name: true, code: true } },
          class: { select: { id: true, name: true } },
          term: { select: { id: true, name: true } },
          session: { select: { id: true, name: true } },
          enteredBy: { select: { firstName: true, lastName: true } },
          approvedBy: { select: { firstName: true, lastName: true } },
          _count: { select: { audits: true } },
        },
      }),
      prisma.result.count({ where }),
    ]);
    res.json({ data, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  }),
);

resultsRouter.post(
  '/bulk',
  requireRoles('SCHOOL_ADMIN', 'TEACHER'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        classId: z.string().min(1),
        subjectId: z.string().min(1),
        sessionId: z.string().min(1),
        termId: z.string().min(1),
        records: z
          .array(z.object({ studentId: z.string().min(1), caScore: z.number().finite().min(0), examScore: z.number().finite().min(0) }))
          .min(1)
          .max(500),
      })
      .parse(req.body);
    const schoolId = req.tenant!.schoolId;
    const { classroom, subject } = await assertResultEntryAccess(req, body.classId, body.subjectId);
    const [term, school] = await Promise.all([
      prisma.term.findFirst({ where: { id: body.termId, schoolId, sessionId: body.sessionId } }),
      prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { settings: true } }),
    ]);
    if (!term) throw new AppError(400, 'Term does not belong to the selected academic session', 'VALIDATION_ERROR');
    const scheme = await getScheme(schoolId, body.sessionId);
    const scale = gradingScaleFromSettings(school.settings);
    const ids = body.records.map((r) => r.studentId);
    if (new Set(ids).size !== ids.length) throw new AppError(400, 'A student appears more than once in the score list', 'DUPLICATE_STUDENT');
    for (const record of body.records) {
      if (record.caScore > scheme.caMax) throw new AppError(400, `CA score cannot exceed ${scheme.caMax}`, 'SCORE_OUT_OF_RANGE');
      if (record.examScore > scheme.examMax) throw new AppError(400, `Exam score cannot exceed ${scheme.examMax}`, 'SCORE_OUT_OF_RANGE');
    }
    const students = await prisma.student.findMany({ where: { schoolId, classId: body.classId, status: 'ACTIVE', id: { in: ids } }, select: { id: true } });
    if (students.length !== ids.length) throw new AppError(400, 'One or more students are not active in this class', 'INVALID_STUDENT');
    const existing = await prisma.result.findMany({ where: { schoolId, sessionId: body.sessionId, termId: body.termId, subjectId: body.subjectId, studentId: { in: ids } } });
    const locked = existing.filter((r) => r.status === 'APPROVED' || r.status === 'PUBLISHED');
    if (locked.length) {
      throw new AppError(409, 'Some results are already approved or published. Use the correction workflow for those records.', 'RESULT_LOCKED', { lockedStudentIds: locked.map((r) => r.studentId) });
    }
    const status = req.auth!.user.role === 'SCHOOL_ADMIN' ? ('SUBMITTED' as const) : ('DRAFT' as const);

    const saved = await prisma.$transaction(async (tx) => {
      const results = [];
      for (const record of body.records) {
        const total = computeTotal(record.caScore, record.examScore, scheme);
        const grade = calculateGrade(total, scale);
        const current = existing.find((r) => r.studentId === record.studentId);
        const values = {
          caScore: record.caScore,
          examScore: record.examScore,
          total,
          grade: grade.grade,
          remark: grade.remark,
          status,
          enteredById: req.auth!.user.id,
          approvedById: null,
          publishedAt: null,
          classId: body.classId,
        };
        if (current) {
          const updated = await tx.result.update({ where: { id: current.id }, data: values });
          if (current.status !== 'DRAFT' || current.caScore !== record.caScore || current.examScore !== record.examScore) {
            await tx.resultAudit.create({
              data: { schoolId, resultId: current.id, changedById: req.auth!.user.id, action: 'SCORE_UPDATE', previous: { caScore: current.caScore, examScore: current.examScore, total: current.total, grade: current.grade, status: current.status }, next: { caScore: record.caScore, examScore: record.examScore, total, grade: grade.grade, status }, reason: 'Score entry update' },
            });
          }
          results.push(updated);
        } else {
          results.push(await tx.result.create({ data: { schoolId, studentId: record.studentId, subjectId: body.subjectId, sessionId: body.sessionId, termId: body.termId, ...values } }));
        }
      }
      return results;
    });
    await audit(req, {
      action: 'RESULTS_SAVED',
      entityType: 'Result',
      entityId: `${body.classId}:${body.subjectId}:${body.termId}`,
      metadata: { classId: body.classId, className: classroom.name, subject: subject.name, subjectId: body.subjectId, sessionId: body.sessionId, termId: body.termId, records: body.records.length, status },
    });
    res.json({ saved: saved.length, status, results: saved });
  }),
);

resultsRouter.post(
  '/approve-bulk',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = z.object({ classId: z.string().min(1), subjectId: z.string().min(1), sessionId: z.string().min(1), termId: z.string().min(1) }).parse(req.body);
    const schoolId = req.tenant!.schoolId;
    const [classroom, subject] = await Promise.all([
      prisma.classRoom.findFirst({ where: { id: body.classId, schoolId } }),
      prisma.subject.findFirst({ where: { id: body.subjectId, schoolId } }),
    ]);
    if (!classroom || !subject) throw new AppError(404, 'Class or subject not found', 'NOT_FOUND');
    const updated = await prisma.result.updateMany({
      where: { schoolId, ...body, status: 'SUBMITTED' },
      data: { status: 'APPROVED', approvedById: req.auth!.user.id },
    });
    if (!updated.count) throw new AppError(409, 'There are no submitted results waiting for approval for this selection', 'NOTHING_TO_APPROVE');
    await audit(req, { action: 'RESULTS_APPROVED_BULK', entityType: 'Result', metadata: { ...body, count: updated.count } });
    res.json({ approved: updated.count });
  }),
);

resultsRouter.post(
  '/publish-bulk',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = z.object({ classId: z.string().min(1), subjectId: z.string().min(1), sessionId: z.string().min(1), termId: z.string().min(1) }).parse(req.body);
    const schoolId = req.tenant!.schoolId;
    const updated = await prisma.result.updateMany({
      where: { schoolId, ...body, status: 'APPROVED' },
      data: { status: 'PUBLISHED', publishedAt: new Date(), approvedById: req.auth!.user.id },
    });
    if (!updated.count) throw new AppError(409, 'There are no approved results ready to publish for this selection', 'NOTHING_TO_PUBLISH');
    await audit(req, { action: 'RESULTS_PUBLISHED_BULK', entityType: 'Result', metadata: { ...body, count: updated.count } });
    res.json({ published: updated.count });
  }),
);

resultsRouter.get(
  '/class-summary',
  requireRoles('SCHOOL_ADMIN', 'PLATFORM_ADMIN', 'TEACHER'),
  asyncHandler(async (req, res) => {
    const classId = String(req.query.classId ?? '');
    const sessionId = String(req.query.sessionId ?? '');
    const termId = String(req.query.termId ?? '');
    if (!classId || !sessionId || !termId) throw new AppError(400, 'classId, sessionId and termId are required', 'VALIDATION_ERROR');
    const schoolId = req.tenant!.schoolId;
    const classroom = await assertTeachingClass(req, classId);
    const [school, results] = await Promise.all([
      prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { settings: true } }),
      prisma.result.findMany({ where: { schoolId, classId, sessionId, termId }, include: { subject: { select: { id: true, name: true, code: true } } } }),
    ]);
    const passMark = Number((school.settings as Record<string, number>).passMark ?? 40);
    const bySubject = new Map<string, { subject: { id: string; name: string; code: string }; scores: number[]; grades: Record<string, number>; published: number; statuses: Record<string, number> }>();
    for (const r of results) {
      if (!bySubject.has(r.subjectId)) bySubject.set(r.subjectId, { subject: r.subject, scores: [], grades: {}, published: 0, statuses: {} });
      const entry = bySubject.get(r.subjectId)!;
      entry.scores.push(r.total);
      entry.grades[r.grade] = (entry.grades[r.grade] ?? 0) + 1;
      entry.statuses[r.status] = (entry.statuses[r.status] ?? 0) + 1;
      if (r.status === 'PUBLISHED') entry.published += 1;
    }
    const subjects = [...bySubject.values()].map((entry) => ({
      subject: entry.subject,
      count: entry.scores.length,
      average: Math.round((entry.scores.reduce((a, b) => a + b, 0) / entry.scores.length) * 10) / 10,
      highest: Math.max(...entry.scores),
      lowest: Math.min(...entry.scores),
      passRate: Math.round((entry.scores.filter((s) => s >= passMark).length / entry.scores.length) * 1000) / 10,
      gradeDistribution: entry.grades,
      published: entry.published,
      statuses: entry.statuses,
    }));
    const allScores = results.map((r) => r.total);
    const studentAverages = new Map<string, number[]>();
    for (const r of results) {
      if (!studentAverages.has(r.studentId)) studentAverages.set(r.studentId, []);
      studentAverages.get(r.studentId)!.push(r.total);
    }
    res.json({
      class: { id: classroom.id, name: classroom.name },
      overall: {
        results: results.length,
        students: studentAverages.size,
        average: allScores.length ? Math.round((allScores.reduce((a, b) => a + b, 0) / allScores.length) * 10) / 10 : null,
        passRate: allScores.length ? Math.round((allScores.filter((s) => s >= passMark).length / allScores.length) * 1000) / 10 : null,
        published: results.filter((r) => r.status === 'PUBLISHED').length,
      },
      subjects,
    });
  }),
);

async function buildReportCard(req: Request, studentId: string) {
  const schoolId = req.tenant!.schoolId;
  const student = await assertStudentAccess(req, studentId);
  const sessionId = String(req.query.sessionId ?? '');
  const termId = String(req.query.termId ?? '');
  let term;
  if (termId) {
    term = await prisma.term.findFirst({ where: { id: termId, schoolId, ...(sessionId ? { sessionId } : {}) }, include: { session: true } });
  } else {
    term = await prisma.term.findFirst({ where: { schoolId, isCurrent: true }, include: { session: true } });
  }
  if (!term) throw new AppError(404, 'Select an academic session and term', 'NOT_FOUND');
  const targetSessionId = sessionId || term.sessionId;
  if (term.sessionId !== targetSessionId) throw new AppError(400, 'Term does not belong to the selected session', 'VALIDATION_ERROR');
  const [school, fullStudent, results, attendance, classResults] = await Promise.all([
    prisma.school.findUniqueOrThrow({ where: { id: schoolId } }),
    prisma.student.findUniqueOrThrow({ where: { id: student.id }, include: { class: { select: { id: true, name: true } } } }),
    prisma.result.findMany({
      where: { schoolId, studentId: student.id, sessionId: targetSessionId, termId: term.id, status: 'PUBLISHED' },
      include: { subject: { select: { name: true } } },
      orderBy: { subject: { name: 'asc' } },
    }),
    prisma.attendance.findMany({ where: { schoolId, studentId: student.id, date: { gte: term.startDate, lte: term.endDate } }, select: { status: true } }),
    prisma.result.findMany({ where: { schoolId, classId: student.classId ?? '', sessionId: targetSessionId, termId: term.id, status: 'PUBLISHED' }, select: { studentId: true, total: true } }),
  ]);
  if (!results.length) throw new AppError(404, 'No published results are available for this term', 'NOT_FOUND');
  const scale = gradingScaleFromSettings(school.settings);
  const average = roundMoney(results.reduce((sum, r) => sum + r.total, 0) / results.length);
  const overall = calculateGrade(average, scale);
  const totalsByStudent = new Map<string, number[]>();
  for (const r of classResults) {
    if (!totalsByStudent.has(r.studentId)) totalsByStudent.set(r.studentId, []);
    totalsByStudent.get(r.studentId)!.push(r.total);
  }
  const ranked = [...totalsByStudent.entries()].map(([id, scores]) => ({ id, average: scores.reduce((a, b) => a + b, 0) / scores.length })).sort((a, b) => b.average - a.average);
  const position = student.classId ? ranked.findIndex((entry) => entry.id === student.id) + 1 : 0;
  const attendanceCounts = { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 };
  for (const a of attendance) attendanceCounts[a.status] += 1;
  const attendanceTotal = attendance.length;
  const settings = school.settings as Record<string, unknown>;
  return {
    school: { name: school.name, address: school.address, city: school.city, phone: school.phone, email: school.email, primaryColor: school.primaryColor, motto: typeof settings.motto === 'string' ? settings.motto : undefined },
    student: { id: fullStudent.id, firstName: fullStudent.firstName, lastName: fullStudent.lastName, admissionNumber: fullStudent.admissionNumber, className: fullStudent.class?.name ?? 'Unassigned' },
    session: { id: term.session.id, name: term.session.name },
    term: { id: term.id, name: term.name, startDate: term.startDate, endDate: term.endDate },
    results: results.map((r) => ({ id: r.id, subject: r.subject.name, caScore: r.caScore, examScore: r.examScore, total: r.total, grade: r.grade, remark: r.remark ?? '', publishedAt: r.publishedAt })),
    summary: {
      average,
      grade: overall.grade,
      remark: overall.remark,
      position: position > 0 ? position : null,
      classSize: ranked.length,
      attendanceRate: attendanceTotal ? Math.round(((attendanceCounts.PRESENT + attendanceCounts.LATE) / attendanceTotal) * 1000) / 10 : 0,
      attendancePresent: attendanceCounts.PRESENT + attendanceCounts.LATE,
      attendanceTotal,
      attendanceCounts,
    },
    gradingScale: scale,
    generatedAt: new Date().toISOString(),
  };
}

resultsRouter.get(
  '/report-card/:studentId',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    res.json({ reportCard: await buildReportCard(req, parseId(req.params.studentId, 'studentId')) });
  }),
);

resultsRouter.get(
  '/report-card/:studentId/pdf',
  asyncHandler(async (req, res) => {
    const reportCard = await buildReportCard(req, parseId(req.params.studentId, 'studentId'));
    const pdf = await buildReportCardPdf({
      school: reportCard.school,
      student: reportCard.student,
      sessionName: reportCard.session.name,
      termName: reportCard.term.name,
      results: reportCard.results,
      summary: reportCard.summary,
      gradingScale: reportCard.gradingScale,
      generatedAt: reportCard.generatedAt,
    });
    await audit(req, { action: 'REPORT_CARD_DOWNLOADED', entityType: 'Student', entityId: reportCard.student.id, metadata: { sessionId: reportCard.session.id, termId: reportCard.term.id } });
    const safeName = `report-card-${reportCard.student.admissionNumber}-${reportCard.term.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.send(pdf);
  }),
);

resultsRouter.get(
  '/:id/history',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const result = await prisma.result.findFirst({
      where: { id, schoolId: req.tenant!.schoolId },
      include: { student: { select: { firstName: true, lastName: true, admissionNumber: true } }, subject: { select: { name: true } }, audits: { orderBy: { createdAt: 'desc' }, include: { changedBy: { select: { firstName: true, lastName: true } } } } },
    });
    if (!result) throw new AppError(404, 'Result not found', 'NOT_FOUND');
    res.json({ result });
  }),
);

resultsRouter.post(
  '/:id/submit',
  requireRoles('SCHOOL_ADMIN', 'TEACHER'),
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const schoolId = req.tenant!.schoolId;
    const existing = await prisma.result.findFirst({ where: { id, schoolId } });
    if (!existing) throw new AppError(404, 'Result not found', 'NOT_FOUND');
    if (req.auth!.user.role === 'TEACHER') await assertResultEntryAccess(req, existing.classId, existing.subjectId);
    if (existing.status !== 'DRAFT') throw new AppError(409, 'Only draft results can be submitted', 'INVALID_STATE');
    const result = await prisma.result.update({ where: { id }, data: { status: 'SUBMITTED', approvedById: null, publishedAt: null } });
    await audit(req, { action: 'RESULT_SUBMITTED', entityType: 'Result', entityId: id });
    res.json({ result });
  }),
);

resultsRouter.post(
  '/:id/approve',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const existing = await prisma.result.findFirst({ where: { id, schoolId: req.tenant!.schoolId } });
    if (!existing) throw new AppError(404, 'Result not found', 'NOT_FOUND');
    if (existing.status !== 'SUBMITTED') throw new AppError(409, 'Only submitted results can be approved', 'INVALID_STATE');
    const result = await prisma.result.update({ where: { id }, data: { status: 'APPROVED', approvedById: req.auth!.user.id } });
    await audit(req, { action: 'RESULT_APPROVED', entityType: 'Result', entityId: id });
    res.json({ result });
  }),
);

resultsRouter.post(
  '/:id/publish',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const existing = await prisma.result.findFirst({ where: { id, schoolId: req.tenant!.schoolId } });
    if (!existing) throw new AppError(404, 'Result not found', 'NOT_FOUND');
    if (existing.status !== 'APPROVED') throw new AppError(409, 'Only approved results can be published', 'INVALID_STATE');
    const result = await prisma.result.update({ where: { id }, data: { status: 'PUBLISHED', publishedAt: new Date(), approvedById: existing.approvedById ?? req.auth!.user.id } });
    await audit(req, { action: 'RESULT_PUBLISHED', entityType: 'Result', entityId: id, metadata: { studentId: existing.studentId, subjectId: existing.subjectId } });
    res.json({ result });
  }),
);

resultsRouter.patch(
  '/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const schoolId = req.tenant!.schoolId;
    const existing = await prisma.result.findFirst({ where: { id, schoolId } });
    if (!existing) throw new AppError(404, 'Result not found', 'NOT_FOUND');
    const body = z
      .object({
        caScore: z.number().finite().min(0).optional(),
        examScore: z.number().finite().min(0).optional(),
        reason: z.string().trim().min(3).max(500),
      })
      .parse(req.body);
    const caScore = body.caScore ?? existing.caScore;
    const examScore = body.examScore ?? existing.examScore;
    const [scheme, school] = await Promise.all([
      getScheme(schoolId, existing.sessionId),
      prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { settings: true } }),
    ]);
    if (caScore > scheme.caMax) throw new AppError(400, `CA score cannot exceed ${scheme.caMax}`, 'SCORE_OUT_OF_RANGE');
    if (examScore > scheme.examMax) throw new AppError(400, `Exam score cannot exceed ${scheme.examMax}`, 'SCORE_OUT_OF_RANGE');
    const total = computeTotal(caScore, examScore, scheme);
    const grade = calculateGrade(total, gradingScaleFromSettings(school.settings));
    const previous = { caScore: existing.caScore, examScore: existing.examScore, total: existing.total, grade: existing.grade, remark: existing.remark, status: existing.status };
    const next = { caScore, examScore, total, grade: grade.grade, remark: grade.remark, status: existing.status };
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.result.update({ where: { id }, data: { caScore, examScore, total, grade: grade.grade, remark: grade.remark } });
      await tx.resultAudit.create({ data: { schoolId, resultId: id, changedById: req.auth!.user.id, action: 'CORRECTION', previous, next, reason: body.reason } });
      return updated;
    });
    await audit(req, { action: 'RESULT_CORRECTED', entityType: 'Result', entityId: id, metadata: { previous, next, reason: body.reason } });
    res.json({ result });
  }),
);
