import { Router, type Request } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { AppError, asyncHandler, parseId } from '../lib/errors.js';
import { audit } from '../lib/services.js';
import { authenticate, csrfProtect, requireRoles, resolveTenant } from '../middleware/auth.js';
import { assertClassAccess } from '../lib/access.js';

export const academicsRouter = Router();
academicsRouter.use(authenticate, csrfProtect, resolveTenant);

const adminOnly = requireRoles('SCHOOL_ADMIN');
const adminOrSupport = requireRoles('SCHOOL_ADMIN', 'PLATFORM_ADMIN');

function classScope(req: Request): any {
  const user = req.auth!.user;
  const schoolId = req.tenant!.schoolId;
  if (user.role === 'SCHOOL_ADMIN' || user.role === 'PLATFORM_ADMIN') return { schoolId };
  if (user.role === 'TEACHER') {
    return { schoolId, OR: [{ classTeacherId: user.id }, { classSubjects: { some: { teacherId: user.id } } }] };
  }
  if (user.role === 'PARENT') return { schoolId, students: { some: { parentLinks: { some: { parentId: user.id } } } } };
  return { schoolId, students: { some: { userId: user.id } } };
}

academicsRouter.get(
  '/classes',
  asyncHandler(async (req, res) => {
    const schoolId = req.tenant!.schoolId;
    const classes = await prisma.classRoom.findMany({
      where: classScope(req),
      orderBy: [{ level: 'asc' }, { name: 'asc' }],
      include: {
        classTeacher: { select: { id: true, firstName: true, lastName: true, email: true } },
        classSubjects: {
          orderBy: { subject: { name: 'asc' } },
          include: {
            subject: { select: { id: true, name: true, code: true } },
            teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
          },
        },
        _count: { select: { students: true } },
      },
    });
    const activeCounts = await prisma.student.groupBy({
      by: ['classId'],
      where: { schoolId, status: 'ACTIVE', classId: { in: classes.map((c) => c.id) } },
      _count: { _all: true },
    });
    res.json({
      data: classes.map((c) => ({
        ...c,
        activeStudents: activeCounts.find((a) => a.classId === c.id)?._count._all ?? 0,
        subjects: c.classSubjects,
      })),
    });
  }),
);

academicsRouter.post(
  '/classes',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        name: z.string().trim().min(1).max(80),
        level: z.enum(['NURSERY', 'PRIMARY', 'JUNIOR_SECONDARY', 'SENIOR_SECONDARY']),
        capacity: z.number().int().min(1).max(200).default(40),
        classTeacherId: z.string().nullable().optional(),
      })
      .parse(req.body);
    const schoolId = req.tenant!.schoolId;
    if (body.classTeacherId) {
      const teacher = await prisma.user.findFirst({ where: { id: body.classTeacherId, schoolId, role: 'TEACHER', isActive: true } });
      if (!teacher) throw new AppError(400, 'Class teacher must be an active teacher in this school', 'VALIDATION_ERROR');
    }
    if (await prisma.classRoom.findFirst({ where: { schoolId, name: { equals: body.name, mode: 'insensitive' } } })) {
      throw new AppError(409, 'A class with this name already exists', 'DUPLICATE');
    }
    const classroom = await prisma.classRoom.create({
      data: { schoolId, name: body.name, level: body.level, capacity: body.capacity, classTeacherId: body.classTeacherId ?? null },
      include: { classTeacher: { select: { id: true, firstName: true, lastName: true } } },
    });
    await audit(req, { action: 'CLASS_CREATED', entityType: 'ClassRoom', entityId: classroom.id, metadata: { name: classroom.name, level: classroom.level } });
    res.status(201).json({ class: classroom });
  }),
);

academicsRouter.get(
  '/classes/:id',
  asyncHandler(async (req, res) => {
    const classroom = await assertClassAccess(req, parseId(req.params.id));
    const canSeeStudents = ['SCHOOL_ADMIN', 'PLATFORM_ADMIN', 'TEACHER'].includes(req.auth!.user.role);
    const full = await prisma.classRoom.findUniqueOrThrow({
      where: { id: classroom.id },
      include: {
        classTeacher: { select: { id: true, firstName: true, lastName: true, email: true } },
        classSubjects: { include: { subject: { select: { id: true, name: true, code: true } }, teacher: { select: { id: true, firstName: true, lastName: true, email: true } } } },
        students: canSeeStudents
          ? { where: { status: 'ACTIVE' }, orderBy: [{ lastName: 'asc' as const }, { firstName: 'asc' as const }], select: { id: true, admissionNumber: true, firstName: true, lastName: true, gender: true } }
          : false,
      },
    });
    res.json({ class: full });
  }),
);

academicsRouter.patch(
  '/classes/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const existing = await prisma.classRoom.findFirst({ where: { id, schoolId: req.tenant!.schoolId } });
    if (!existing) throw new AppError(404, 'Class not found', 'NOT_FOUND');
    const body = z
      .object({
        name: z.string().trim().min(1).max(80).optional(),
        level: z.enum(['NURSERY', 'PRIMARY', 'JUNIOR_SECONDARY', 'SENIOR_SECONDARY']).optional(),
        capacity: z.number().int().min(1).max(200).optional(),
        classTeacherId: z.string().nullable().optional(),
      })
      .parse(req.body);
    if (body.name) {
      const duplicate = await prisma.classRoom.findFirst({ where: { schoolId: existing.schoolId, name: { equals: body.name, mode: 'insensitive' }, id: { not: id } } });
      if (duplicate) throw new AppError(409, 'A class with this name already exists', 'DUPLICATE');
    }
    if (body.capacity !== undefined) {
      const active = await prisma.student.count({ where: { schoolId: existing.schoolId, classId: id, status: 'ACTIVE' } });
      if (body.capacity < active) throw new AppError(409, `Capacity cannot be lower than the ${active} active students in this class`, 'CAPACITY_TOO_LOW');
    }
    if (body.classTeacherId) {
      const teacher = await prisma.user.findFirst({ where: { id: body.classTeacherId, schoolId: existing.schoolId, role: 'TEACHER', isActive: true } });
      if (!teacher) throw new AppError(400, 'Class teacher must be an active teacher in this school', 'VALIDATION_ERROR');
    }
    const classroom = await prisma.classRoom.update({ where: { id }, data: body, include: { classTeacher: { select: { id: true, firstName: true, lastName: true } } } });
    await audit(req, { action: 'CLASS_UPDATED', entityType: 'ClassRoom', entityId: id, metadata: { changed: Object.keys(body) } });
    res.json({ class: classroom });
  }),
);

academicsRouter.delete(
  '/classes/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const schoolId = req.tenant!.schoolId;
    const existing = await prisma.classRoom.findFirst({ where: { id, schoolId } });
    if (!existing) throw new AppError(404, 'Class not found', 'NOT_FOUND');
    const [students, attendance, results, timetable, fees] = await Promise.all([
      prisma.student.count({ where: { schoolId, classId: id } }),
      prisma.attendance.count({ where: { schoolId, classId: id } }),
      prisma.result.count({ where: { schoolId, classId: id } }),
      prisma.timetableSlot.count({ where: { schoolId, classId: id } }),
      prisma.feeStructure.count({ where: { schoolId, classId: id } }),
    ]);
    if (students || attendance || results || timetable || fees) {
      throw new AppError(409, 'This class has students or academic records. Move students and clear linked records before deleting it.', 'CLASS_IN_USE');
    }
    await prisma.classRoom.delete({ where: { id } });
    await audit(req, { action: 'CLASS_DELETED', entityType: 'ClassRoom', entityId: id, metadata: { name: existing.name } });
    res.json({ success: true });
  }),
);

academicsRouter.post(
  '/classes/:id/subjects',
  adminOnly,
  asyncHandler(async (req, res) => {
    const classId = parseId(req.params.id);
    const schoolId = req.tenant!.schoolId;
    const body = z.object({ subjectId: z.string().min(1), teacherId: z.string().nullable().optional() }).parse(req.body);
    const classroom = await prisma.classRoom.findFirst({ where: { id: classId, schoolId } });
    if (!classroom) throw new AppError(404, 'Class not found', 'NOT_FOUND');
    const subject = await prisma.subject.findFirst({ where: { id: body.subjectId, schoolId } });
    if (!subject) throw new AppError(404, 'Subject not found in this school', 'NOT_FOUND');
    if (body.teacherId) {
      const teacher = await prisma.user.findFirst({ where: { id: body.teacherId, schoolId, role: 'TEACHER', isActive: true } });
      if (!teacher) throw new AppError(400, 'Teacher must be an active teacher in this school', 'VALIDATION_ERROR');
    }
    const existing = await prisma.classSubject.findFirst({ where: { schoolId, classId, subjectId: body.subjectId } });
    if (existing) throw new AppError(409, 'This subject is already assigned to the class', 'DUPLICATE');
    const assignment = await prisma.classSubject.create({
      data: { schoolId, classId, subjectId: body.subjectId, teacherId: body.teacherId ?? null },
      include: { subject: true, teacher: { select: { id: true, firstName: true, lastName: true } } },
    });
    await audit(req, { action: 'CLASS_SUBJECT_ASSIGNED', entityType: 'ClassSubject', entityId: assignment.id, metadata: { classId, subjectId: body.subjectId, teacherId: body.teacherId ?? null } });
    res.status(201).json({ assignment });
  }),
);

academicsRouter.patch(
  '/class-subjects/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const schoolId = req.tenant!.schoolId;
    const existing = await prisma.classSubject.findFirst({ where: { id, schoolId } });
    if (!existing) throw new AppError(404, 'Subject assignment not found', 'NOT_FOUND');
    const body = z.object({ teacherId: z.string().nullable() }).parse(req.body);
    if (body.teacherId) {
      const teacher = await prisma.user.findFirst({ where: { id: body.teacherId, schoolId, role: 'TEACHER', isActive: true } });
      if (!teacher) throw new AppError(400, 'Teacher must be an active teacher in this school', 'VALIDATION_ERROR');
    }
    if (existing.teacherId !== (body.teacherId ?? null)) {
      const slots = await prisma.timetableSlot.count({ where: { schoolId, classId: existing.classId, subjectId: existing.subjectId } });
      if (slots > 0) throw new AppError(409, 'This subject has timetable periods. Remove or update those periods before changing the teacher.', 'TIMETABLE_EXISTS');
    }
    const assignment = await prisma.classSubject.update({
      where: { id },
      data: { teacherId: body.teacherId },
      include: { subject: true, teacher: { select: { id: true, firstName: true, lastName: true } } },
    });
    await audit(req, { action: 'CLASS_SUBJECT_UPDATED', entityType: 'ClassSubject', entityId: id, metadata: { teacherId: body.teacherId } });
    res.json({ assignment });
  }),
);

academicsRouter.delete(
  '/class-subjects/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const schoolId = req.tenant!.schoolId;
    const existing = await prisma.classSubject.findFirst({ where: { id, schoolId } });
    if (!existing) throw new AppError(404, 'Subject assignment not found', 'NOT_FOUND');
    const [slots, results] = await Promise.all([
      prisma.timetableSlot.count({ where: { schoolId, classId: existing.classId, subjectId: existing.subjectId } }),
      prisma.result.count({ where: { schoolId, classId: existing.classId, subjectId: existing.subjectId } }),
    ]);
    if (slots || results) throw new AppError(409, 'This assignment has timetable periods or results. Remove them before unassigning the subject.', 'IN_USE');
    await prisma.classSubject.delete({ where: { id } });
    await audit(req, { action: 'CLASS_SUBJECT_REMOVED', entityType: 'ClassSubject', entityId: id, metadata: { classId: existing.classId, subjectId: existing.subjectId } });
    res.json({ success: true });
  }),
);

academicsRouter.get(
  '/subjects',
  asyncHandler(async (req, res) => {
    const schoolId = req.tenant!.schoolId;
    const data = await prisma.subject.findMany({
      where: { schoolId },
      orderBy: { name: 'asc' },
      include: { _count: { select: { classSubjects: true, results: true } } },
    });
    res.json({ data });
  }),
);

academicsRouter.post(
  '/subjects',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = z.object({ name: z.string().trim().min(1).max(100), code: z.string().trim().min(1).max(20), description: z.string().trim().max(500).nullable().optional() }).parse(req.body);
    const schoolId = req.tenant!.schoolId;
    const existing = await prisma.subject.findFirst({
      where: { schoolId, OR: [{ code: { equals: body.code, mode: 'insensitive' } }, { name: { equals: body.name, mode: 'insensitive' } }] },
    });
    if (existing) throw new AppError(409, 'A subject with this name or code already exists', 'DUPLICATE');
    const subject = await prisma.subject.create({ data: { schoolId, name: body.name, code: body.code.toUpperCase(), description: body.description ?? null } });
    await audit(req, { action: 'SUBJECT_CREATED', entityType: 'Subject', entityId: subject.id, metadata: { name: subject.name, code: subject.code } });
    res.status(201).json({ subject });
  }),
);

academicsRouter.patch(
  '/subjects/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const schoolId = req.tenant!.schoolId;
    const existing = await prisma.subject.findFirst({ where: { id, schoolId } });
    if (!existing) throw new AppError(404, 'Subject not found', 'NOT_FOUND');
    const body = z.object({ name: z.string().trim().min(1).max(100).optional(), code: z.string().trim().min(1).max(20).optional(), description: z.string().trim().max(500).nullable().optional() }).parse(req.body);
    if (body.name || body.code) {
      const duplicate = await prisma.subject.findFirst({
        where: {
          schoolId,
          id: { not: id },
          OR: [...(body.name ? [{ name: { equals: body.name, mode: 'insensitive' as const } }] : []), ...(body.code ? [{ code: { equals: body.code, mode: 'insensitive' as const } }] : [])],
        },
      });
      if (duplicate) throw new AppError(409, 'A subject with this name or code already exists', 'DUPLICATE');
    }
    const subject = await prisma.subject.update({ where: { id }, data: { ...(body.name ? { name: body.name } : {}), ...(body.code ? { code: body.code.toUpperCase() } : {}), ...(body.description !== undefined ? { description: body.description } : {}) } });
    await audit(req, { action: 'SUBJECT_UPDATED', entityType: 'Subject', entityId: id, metadata: { changed: Object.keys(body) } });
    res.json({ subject });
  }),
);

academicsRouter.delete(
  '/subjects/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const schoolId = req.tenant!.schoolId;
    const existing = await prisma.subject.findFirst({ where: { id, schoolId } });
    if (!existing) throw new AppError(404, 'Subject not found', 'NOT_FOUND');
    const [assignments, results, slots] = await Promise.all([
      prisma.classSubject.count({ where: { schoolId, subjectId: id } }),
      prisma.result.count({ where: { schoolId, subjectId: id } }),
      prisma.timetableSlot.count({ where: { schoolId, subjectId: id } }),
    ]);
    if (assignments || results || slots) throw new AppError(409, 'This subject is assigned to classes or has academic records and cannot be deleted.', 'SUBJECT_IN_USE');
    await prisma.subject.delete({ where: { id } });
    await audit(req, { action: 'SUBJECT_DELETED', entityType: 'Subject', entityId: id, metadata: { name: existing.name } });
    res.json({ success: true });
  }),
);

academicsRouter.get(
  '/sessions',
  asyncHandler(async (req, res) => {
    const data = await prisma.academicSession.findMany({
      where: { schoolId: req.tenant!.schoolId },
      orderBy: { startDate: 'desc' },
      include: { terms: { orderBy: { startDate: 'asc' } }, _count: { select: { results: true } } },
    });
    res.json({ data });
  }),
);

academicsRouter.post(
  '/sessions',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = z.object({ name: z.string().trim().min(3).max(40), startDate: z.string(), endDate: z.string(), isCurrent: z.boolean().default(false) }).parse(req.body);
    const schoolId = req.tenant!.schoolId;
    const startDate = new Date(body.startDate);
    const endDate = new Date(body.endDate);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate <= startDate) throw new AppError(400, 'End date must be after start date', 'VALIDATION_ERROR');
    if (await prisma.academicSession.findFirst({ where: { schoolId, name: { equals: body.name, mode: 'insensitive' } } })) throw new AppError(409, 'An academic session with this name already exists', 'DUPLICATE');
    const session = await prisma.$transaction(async (tx) => {
      if (body.isCurrent) await tx.academicSession.updateMany({ where: { schoolId, isCurrent: true }, data: { isCurrent: false } });
      return tx.academicSession.create({ data: { schoolId, name: body.name, startDate, endDate, isCurrent: body.isCurrent }, include: { terms: true } });
    });
    await audit(req, { action: 'SESSION_CREATED', entityType: 'AcademicSession', entityId: session.id, metadata: { name: session.name, isCurrent: session.isCurrent } });
    res.status(201).json({ session });
  }),
);

academicsRouter.patch(
  '/sessions/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const schoolId = req.tenant!.schoolId;
    const existing = await prisma.academicSession.findFirst({ where: { id, schoolId } });
    if (!existing) throw new AppError(404, 'Academic session not found', 'NOT_FOUND');
    const body = z.object({ name: z.string().trim().min(3).max(40).optional(), startDate: z.string().optional(), endDate: z.string().optional(), isCurrent: z.boolean().optional() }).parse(req.body);
    if (body.name) {
      const duplicate = await prisma.academicSession.findFirst({ where: { schoolId, name: { equals: body.name, mode: 'insensitive' }, id: { not: id } } });
      if (duplicate) throw new AppError(409, 'An academic session with this name already exists', 'DUPLICATE');
    }
    const startDate = body.startDate ? new Date(body.startDate) : existing.startDate;
    const endDate = body.endDate ? new Date(body.endDate) : existing.endDate;
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate <= startDate) throw new AppError(400, 'End date must be after start date', 'VALIDATION_ERROR');
    const session = await prisma.$transaction(async (tx) => {
      if (body.isCurrent === true) await tx.academicSession.updateMany({ where: { schoolId, isCurrent: true, id: { not: id } }, data: { isCurrent: false } });
      return tx.academicSession.update({ where: { id }, data: { ...(body.name ? { name: body.name } : {}), startDate, endDate, ...(body.isCurrent !== undefined ? { isCurrent: body.isCurrent } : {}) }, include: { terms: { orderBy: { startDate: 'asc' } } } });
    });
    await audit(req, { action: 'SESSION_UPDATED', entityType: 'AcademicSession', entityId: id, metadata: { changed: Object.keys(body) } });
    res.json({ session });
  }),
);

academicsRouter.post(
  '/sessions/:id/terms',
  adminOnly,
  asyncHandler(async (req, res) => {
    const sessionId = parseId(req.params.id);
    const schoolId = req.tenant!.schoolId;
    const session = await prisma.academicSession.findFirst({ where: { id: sessionId, schoolId } });
    if (!session) throw new AppError(404, 'Academic session not found', 'NOT_FOUND');
    const body = z.object({ name: z.string().trim().min(2).max(40), startDate: z.string(), endDate: z.string(), isCurrent: z.boolean().default(false) }).parse(req.body);
    const startDate = new Date(body.startDate);
    const endDate = new Date(body.endDate);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate <= startDate) throw new AppError(400, 'End date must be after start date', 'VALIDATION_ERROR');
    if (await prisma.term.findFirst({ where: { sessionId, name: { equals: body.name, mode: 'insensitive' } } })) throw new AppError(409, 'A term with this name already exists in this session', 'DUPLICATE');
    const term = await prisma.$transaction(async (tx) => {
      if (body.isCurrent) await tx.term.updateMany({ where: { schoolId, isCurrent: true }, data: { isCurrent: false } });
      return tx.term.create({ data: { schoolId, sessionId, name: body.name, startDate, endDate, isCurrent: body.isCurrent } });
    });
    await audit(req, { action: 'TERM_CREATED', entityType: 'Term', entityId: term.id, metadata: { name: term.name, sessionId } });
    res.status(201).json({ term });
  }),
);

academicsRouter.patch(
  '/terms/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const schoolId = req.tenant!.schoolId;
    const existing = await prisma.term.findFirst({ where: { id, schoolId } });
    if (!existing) throw new AppError(404, 'Term not found', 'NOT_FOUND');
    const body = z.object({ name: z.string().trim().min(2).max(40).optional(), startDate: z.string().optional(), endDate: z.string().optional(), isCurrent: z.boolean().optional() }).parse(req.body);
    const startDate = body.startDate ? new Date(body.startDate) : existing.startDate;
    const endDate = body.endDate ? new Date(body.endDate) : existing.endDate;
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate <= startDate) throw new AppError(400, 'End date must be after start date', 'VALIDATION_ERROR');
    const term = await prisma.$transaction(async (tx) => {
      if (body.isCurrent === true) await tx.term.updateMany({ where: { schoolId, isCurrent: true, id: { not: id } }, data: { isCurrent: false } });
      return tx.term.update({ where: { id }, data: { ...(body.name ? { name: body.name } : {}), startDate, endDate, ...(body.isCurrent !== undefined ? { isCurrent: body.isCurrent } : {}) } });
    });
    await audit(req, { action: 'TERM_UPDATED', entityType: 'Term', entityId: id, metadata: { changed: Object.keys(body) } });
    res.json({ term });
  }),
);

academicsRouter.get(
  '/meta/options',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const schoolId = req.tenant!.schoolId;
    const [classes, subjects, teachers, sessions, categories] = await Promise.all([
      prisma.classRoom.findMany({ where: { schoolId }, orderBy: { name: 'asc' }, select: { id: true, name: true, level: true, capacity: true } }),
      prisma.subject.findMany({ where: { schoolId }, orderBy: { name: 'asc' }, select: { id: true, name: true, code: true } }),
      prisma.user.findMany({ where: { schoolId, role: 'TEACHER', isActive: true }, orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }], select: { id: true, firstName: true, lastName: true, email: true } }),
      prisma.academicSession.findMany({ where: { schoolId }, orderBy: { startDate: 'desc' }, include: { terms: { orderBy: { startDate: 'asc' } } } }),
      prisma.feeCategory.findMany({ where: { schoolId }, orderBy: { name: 'asc' } }),
    ]);
    res.json({ classes, subjects, teachers, sessions, categories });
  }),
);
