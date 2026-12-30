import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { AppError, asyncHandler, parseId } from '../lib/errors.js';
import { audit, dateOnly, parseDateOnly } from '../lib/services.js';
import { authenticate, csrfProtect, requireRoles, resolveTenant } from '../middleware/auth.js';
import { assertStudentAccess, assertTeachingClass } from '../lib/access.js';

export const attendanceRouter = Router();
attendanceRouter.use(authenticate, csrfProtect, resolveTenant);

const adminOrSupport = requireRoles('SCHOOL_ADMIN', 'PLATFORM_ADMIN');

function summarize(records: { status: string }[]) {
  const counts = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 };
  for (const record of records) counts[record.status as keyof typeof counts] += 1;
  const total = records.length;
  return { ...counts, total, rate: total ? Math.round(((counts.PRESENT + counts.LATE) / total) * 1000) / 10 : 0 };
}

attendanceRouter.get(
  '/overview',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const schoolId = req.tenant!.schoolId;
    const date = req.query.date ? parseDateOnly(String(req.query.date)) : dateOnly(new Date());
    const since = new Date(date.getTime() - 29 * 24 * 60 * 60 * 1000);
    const [classes, today, recent] = await Promise.all([
      prisma.classRoom.findMany({ where: { schoolId }, orderBy: { name: 'asc' }, select: { id: true, name: true, level: true, _count: { select: { students: true } } } }),
      prisma.attendance.findMany({ where: { schoolId, date }, select: { status: true, studentId: true, classId: true, session: true } }),
      prisma.attendance.findMany({ where: { schoolId, date: { gte: since, lte: date } }, select: { status: true, studentId: true, classId: true, date: true } }),
    ]);
    const thirtyDayRate = summarize(recent);
    res.json({
      date: date.toISOString().slice(0, 10),
      today: summarize(today),
      thirtyDay: thirtyDayRate,
      classes: classes.map((c) => {
        const records = recent.filter((r) => r.classId === c.id);
        const todayRecords = today.filter((r) => r.classId === c.id);
        return {
          id: c.id,
          name: c.name,
          level: c.level,
          enrolled: c._count.students,
          todayRecorded: todayRecords.length,
          today: summarize(todayRecords),
          thirtyDay: summarize(records),
        };
      }),
    });
  }),
);

attendanceRouter.get(
  '/summary',
  requireRoles('SCHOOL_ADMIN', 'PLATFORM_ADMIN', 'TEACHER'),
  asyncHandler(async (req, res) => {
    const classId = String(req.query.classId ?? '');
    if (!classId) throw new AppError(400, 'classId is required', 'VALIDATION_ERROR');
    const classroom = await assertTeachingClass(req, classId);
    const schoolId = req.tenant!.schoolId;
    const to = req.query.to ? parseDateOnly(String(req.query.to), 'to') : dateOnly(new Date());
    const from = req.query.from ? parseDateOnly(String(req.query.from), 'from') : new Date(to.getTime() - 29 * 24 * 60 * 60 * 1000);
    const [students, records] = await Promise.all([
      prisma.student.findMany({ where: { schoolId, classId, status: 'ACTIVE' }, orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }], select: { id: true, admissionNumber: true, firstName: true, lastName: true } }),
      prisma.attendance.findMany({ where: { schoolId, classId, date: { gte: from, lte: to } }, select: { studentId: true, status: true, date: true, session: true } }),
    ]);
    res.json({
      class: { id: classroom.id, name: classroom.name },
      from: from.toISOString().slice(0, 10),
      to: to.toISOString().slice(0, 10),
      overall: summarize(records),
      students: students.map((student) => ({ ...student, ...summarize(records.filter((r) => r.studentId === student.id)) })),
    });
  }),
);

attendanceRouter.get(
  '/student/:id',
  asyncHandler(async (req, res) => {
    const student = await assertStudentAccess(req, parseId(req.params.id));
    const schoolId = req.tenant!.schoolId;
    const where: { schoolId: string; studentId: string; date?: { gte?: Date; lte?: Date } } = { schoolId, studentId: student.id };
    if (req.query.from || req.query.to) {
      where.date = {
        ...(req.query.from ? { gte: parseDateOnly(String(req.query.from), 'from') } : {}),
        ...(req.query.to ? { lte: parseDateOnly(String(req.query.to), 'to') } : {}),
      };
    }
    const records = await prisma.attendance.findMany({
      where,
      orderBy: [{ date: 'desc' }, { session: 'asc' }],
      take: 200,
      include: { class: { select: { id: true, name: true } } },
    });
    res.json({ student: { id: student.id, firstName: student.firstName, lastName: student.lastName, admissionNumber: student.admissionNumber }, summary: summarize(records), data: records });
  }),
);

attendanceRouter.get(
  '/',
  requireRoles('SCHOOL_ADMIN', 'PLATFORM_ADMIN', 'TEACHER'),
  asyncHandler(async (req, res) => {
    const classId = String(req.query.classId ?? '');
    if (!classId) throw new AppError(400, 'classId is required', 'VALIDATION_ERROR');
    const classroom = await assertTeachingClass(req, classId);
    const date = req.query.date ? parseDateOnly(String(req.query.date), 'date') : dateOnly(new Date());
    const sessionRaw = String(req.query.session ?? 'FULL_DAY');
    if (!['MORNING', 'AFTERNOON', 'FULL_DAY'].includes(sessionRaw)) throw new AppError(400, 'Invalid attendance session', 'VALIDATION_ERROR');
    const session = sessionRaw as 'MORNING' | 'AFTERNOON' | 'FULL_DAY';
    const schoolId = req.tenant!.schoolId;
    const [students, records] = await Promise.all([
      prisma.student.findMany({
        where: { schoolId, classId, status: 'ACTIVE' },
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        select: { id: true, admissionNumber: true, firstName: true, lastName: true, gender: true, photoFileName: true },
      }),
      prisma.attendance.findMany({ where: { schoolId, classId, date, session } }),
    ]);
    res.json({
      class: { id: classroom.id, name: classroom.name },
      date: date.toISOString().slice(0, 10),
      session,
      roster: students.map(({ photoFileName, ...s }) => ({
        ...s,
        hasPhoto: Boolean(photoFileName),
        attendance: records.find((r) => r.studentId === s.id) ?? null,
      })),
      summary: summarize(records),
      lockedPeriods: { open: (await prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { settings: true } })).settings },
    });
  }),
);

attendanceRouter.post(
  '/bulk',
  requireRoles('SCHOOL_ADMIN', 'TEACHER'),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        classId: z.string().min(1),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        session: z.enum(['MORNING', 'AFTERNOON', 'FULL_DAY']).default('FULL_DAY'),
        records: z
          .array(z.object({ studentId: z.string().min(1), status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']), remark: z.string().trim().max(200).nullable().optional() }))
          .min(1)
          .max(500),
      })
      .parse(req.body);
    const schoolId = req.tenant!.schoolId;
    const classroom = await assertTeachingClass(req, body.classId);
    const date = parseDateOnly(body.date, 'date');
    if (date.getTime() > dateOnly(new Date()).getTime()) throw new AppError(400, 'Attendance cannot be recorded for a future date', 'VALIDATION_ERROR');
    const ids = body.records.map((r) => r.studentId);
    if (new Set(ids).size !== ids.length) throw new AppError(400, 'A student appears more than once in the attendance list', 'DUPLICATE_STUDENT');
    const validStudents = await prisma.student.findMany({ where: { schoolId, classId: body.classId, status: 'ACTIVE', id: { in: ids } }, select: { id: true } });
    if (validStudents.length !== ids.length) throw new AppError(400, 'One or more students are not active in this class', 'INVALID_STUDENT');

    await prisma.$transaction(
      body.records.map((record) =>
        prisma.attendance.upsert({
          where: { studentId_classId_date_session: { studentId: record.studentId, classId: body.classId, date, session: body.session } },
          create: { schoolId, studentId: record.studentId, classId: body.classId, date, session: body.session, status: record.status, remark: record.remark ?? null, recordedById: req.auth!.user.id },
          update: { status: record.status, remark: record.remark ?? null, recordedById: req.auth!.user.id },
        }),
      ),
    );
    await audit(req, {
      action: 'ATTENDANCE_RECORDED',
      entityType: 'Attendance',
      entityId: `${body.classId}:${body.date}:${body.session}`,
      metadata: { classId: body.classId, className: classroom.name, date: body.date, session: body.session, records: body.records.length, absent: body.records.filter((r) => r.status === 'ABSENT').length },
    });
    res.json({ saved: body.records.length, classId: body.classId, date: body.date, session: body.session });
  }),
);
