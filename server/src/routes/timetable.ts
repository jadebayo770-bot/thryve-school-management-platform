import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { AppError, asyncHandler, parseId } from '../lib/errors.js';
import { audit, isValidTime, timeToMinutes } from '../lib/services.js';
import { authenticate, csrfProtect, requireRoles, resolveTenant } from '../middleware/auth.js';
import { assertClassAccess } from '../lib/access.js';

export const timetableRouter = Router();
timetableRouter.use(authenticate, csrfProtect, resolveTenant);

const adminOnly = requireRoles('SCHOOL_ADMIN');
const adminOrSupport = requireRoles('SCHOOL_ADMIN', 'PLATFORM_ADMIN');

function overlaps(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return timeToMinutes(aStart) < timeToMinutes(bEnd) && timeToMinutes(bStart) < timeToMinutes(aEnd);
}

async function assertNoConflict(
  input: { schoolId: string; sessionId: string; dayOfWeek: number; startTime: string; endTime: string; teacherId: string; classId: string; room?: string | null },
  excludeId?: string,
) {
  const slots = await prisma.timetableSlot.findMany({
    where: {
      schoolId: input.schoolId,
      sessionId: input.sessionId,
      dayOfWeek: input.dayOfWeek,
      ...(excludeId ? { id: { not: excludeId } } : {}),
      OR: [
        { teacherId: input.teacherId },
        { classId: input.classId },
        ...(input.room ? [{ room: { equals: input.room, mode: 'insensitive' as const } }] : []),
      ],
    },
    include: { class: { select: { name: true } }, teacher: { select: { firstName: true, lastName: true } }, subject: { select: { name: true } } },
  });
  for (const slot of slots) {
    if (!overlaps(input.startTime, input.endTime, slot.startTime, slot.endTime)) continue;
    if (slot.teacherId === input.teacherId) {
      throw new AppError(409, `Teacher conflict: ${slot.teacher.firstName} ${slot.teacher.lastName} already teaches ${slot.subject.name} in ${slot.class.name} from ${slot.startTime} to ${slot.endTime}.`, 'TEACHER_CONFLICT');
    }
    if (slot.classId === input.classId) {
      throw new AppError(409, `Class conflict: ${slot.class.name} already has ${slot.subject.name} from ${slot.startTime} to ${slot.endTime}.`, 'CLASS_CONFLICT');
    }
    if (input.room && slot.room && slot.room.toLowerCase() === input.room.toLowerCase()) {
      throw new AppError(409, `Room conflict: ${slot.room} is already used by ${slot.class.name} from ${slot.startTime} to ${slot.endTime}.`, 'ROOM_CONFLICT');
    }
  }
}

timetableRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const schoolId = req.tenant!.schoolId;
    const user = req.auth!.user;
    const classId = String(req.query.classId ?? '').trim();
    const sessionId = String(req.query.sessionId ?? '').trim();
    const teacherIdQuery = String(req.query.teacherId ?? '').trim();
    if (!classId) throw new AppError(400, 'classId is required', 'VALIDATION_ERROR');
    const classroom = await assertClassAccess(req, classId);
    const where: any = { schoolId, classId };
    if (sessionId) where.sessionId = sessionId;
    if (teacherIdQuery) {
      if (user.role === 'TEACHER' && teacherIdQuery !== user.id) throw new AppError(403, 'Teachers can only filter their own timetable', 'FORBIDDEN');
      where.teacherId = teacherIdQuery;
    }
    const [slots, sessions] = await Promise.all([
      prisma.timetableSlot.findMany({
        where,
        orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
        include: {
          subject: { select: { id: true, name: true, code: true } },
          teacher: { select: { id: true, firstName: true, lastName: true } },
          session: { select: { id: true, name: true } },
          class: { select: { id: true, name: true } },
        },
      }),
      prisma.academicSession.findMany({ where: { schoolId }, orderBy: { startDate: 'desc' }, select: { id: true, name: true, isCurrent: true } }),
    ]);
    res.json({ class: { id: classroom.id, name: classroom.name }, data: slots, sessions });
  }),
);

timetableRouter.get(
  '/student/:id',
  asyncHandler(async (req, res) => {
    const studentId = parseId(req.params.id);
    const schoolId = req.tenant!.schoolId;
    const user = req.auth!.user;
    let student;
    if (user.role === 'STUDENT') student = await prisma.student.findFirst({ where: { id: studentId, schoolId, userId: user.id } });
    else if (user.role === 'PARENT') student = await prisma.student.findFirst({ where: { id: studentId, schoolId, parentLinks: { some: { parentId: user.id } } } });
    else if (user.role === 'TEACHER') {
      student = await prisma.student.findFirst({ where: { id: studentId, schoolId, OR: [{ class: { classTeacherId: user.id } }, { class: { classSubjects: { some: { teacherId: user.id } } } }] } });
    } else student = await prisma.student.findFirst({ where: { id: studentId, schoolId } });
    if (!student || !student.classId) throw new AppError(404, 'Student timetable not found', 'NOT_FOUND');
    const sessionId = String(req.query.sessionId ?? '').trim();
    const [slots, session, sessions] = await Promise.all([
      prisma.timetableSlot.findMany({
        where: { schoolId, classId: student.classId, ...(sessionId ? { sessionId } : {}) },
        orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
        include: { subject: { select: { name: true, code: true } }, teacher: { select: { firstName: true, lastName: true } }, session: { select: { id: true, name: true } } },
      }),
      prisma.academicSession.findFirst({ where: { schoolId, isCurrent: true }, select: { id: true, name: true } }),
      prisma.academicSession.findMany({ where: { schoolId }, orderBy: { startDate: 'desc' }, select: { id: true, name: true, isCurrent: true } }),
    ]);
    res.json({ student: { id: student.id, firstName: student.firstName, lastName: student.lastName }, classId: student.classId, data: slots, currentSession: session, sessions });
  }),
);

timetableRouter.post(
  '/',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        classId: z.string().min(1),
        subjectId: z.string().min(1),
        teacherId: z.string().min(1),
        sessionId: z.string().min(1),
        dayOfWeek: z.number().int().min(1).max(7),
        startTime: z.string(),
        endTime: z.string(),
        room: z.string().trim().max(40).nullable().optional(),
      })
      .parse(req.body);
    if (!isValidTime(body.startTime) || !isValidTime(body.endTime)) throw new AppError(400, 'Times must use HH:MM (24-hour)', 'VALIDATION_ERROR');
    if (timeToMinutes(body.endTime) <= timeToMinutes(body.startTime)) throw new AppError(400, 'End time must be after start time', 'VALIDATION_ERROR');
    const schoolId = req.tenant!.schoolId;
    const [classroom, subject, teacher, session, assignment] = await Promise.all([
      prisma.classRoom.findFirst({ where: { id: body.classId, schoolId } }),
      prisma.subject.findFirst({ where: { id: body.subjectId, schoolId } }),
      prisma.user.findFirst({ where: { id: body.teacherId, schoolId, role: 'TEACHER', isActive: true } }),
      prisma.academicSession.findFirst({ where: { id: body.sessionId, schoolId } }),
      prisma.classSubject.findFirst({ where: { schoolId, classId: body.classId, subjectId: body.subjectId } }),
    ]);
    if (!classroom || !subject || !teacher || !session) throw new AppError(400, 'Class, subject, teacher or session is not valid for this school', 'VALIDATION_ERROR');
    if (!assignment) throw new AppError(400, 'Assign this subject to the class before scheduling it', 'VALIDATION_ERROR');
    const duplicate = await prisma.timetableSlot.findFirst({ where: { schoolId, classId: body.classId, sessionId: body.sessionId, dayOfWeek: body.dayOfWeek, startTime: body.startTime } });
    if (duplicate) throw new AppError(409, 'This class already has a period at that day and time', 'DUPLICATE');
    await assertNoConflict({ schoolId, sessionId: body.sessionId, dayOfWeek: body.dayOfWeek, startTime: body.startTime, endTime: body.endTime, teacherId: body.teacherId, classId: body.classId, room: body.room ?? null });
    const slot = await prisma.timetableSlot.create({
      data: { schoolId, classId: body.classId, subjectId: body.subjectId, teacherId: body.teacherId, sessionId: body.sessionId, dayOfWeek: body.dayOfWeek, startTime: body.startTime, endTime: body.endTime, room: body.room ?? null },
      include: { class: { select: { name: true } }, subject: { select: { name: true, code: true } }, teacher: { select: { firstName: true, lastName: true } }, session: { select: { name: true } } },
    });
    await audit(req, { action: 'TIMETABLE_SLOT_CREATED', entityType: 'TimetableSlot', entityId: slot.id, metadata: { classId: body.classId, dayOfWeek: body.dayOfWeek, startTime: body.startTime, endTime: body.endTime } });
    res.status(201).json({ slot });
  }),
);

timetableRouter.patch(
  '/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const schoolId = req.tenant!.schoolId;
    const existing = await prisma.timetableSlot.findFirst({ where: { id, schoolId } });
    if (!existing) throw new AppError(404, 'Timetable period not found', 'NOT_FOUND');
    const body = z
      .object({
        subjectId: z.string().min(1).optional(),
        teacherId: z.string().min(1).optional(),
        dayOfWeek: z.number().int().min(1).max(7).optional(),
        startTime: z.string().optional(),
        endTime: z.string().optional(),
        room: z.string().trim().max(40).nullable().optional(),
      })
      .parse(req.body);
    const next = {
      subjectId: body.subjectId ?? existing.subjectId,
      teacherId: body.teacherId ?? existing.teacherId,
      dayOfWeek: body.dayOfWeek ?? existing.dayOfWeek,
      startTime: body.startTime ?? existing.startTime,
      endTime: body.endTime ?? existing.endTime,
      room: body.room !== undefined ? body.room : existing.room,
    };
    if (!isValidTime(next.startTime) || !isValidTime(next.endTime) || timeToMinutes(next.endTime) <= timeToMinutes(next.startTime)) throw new AppError(400, 'Times must use HH:MM and end after start', 'VALIDATION_ERROR');
    const [assignment, teacher] = await Promise.all([
      prisma.classSubject.findFirst({ where: { schoolId, classId: existing.classId, subjectId: next.subjectId } }),
      prisma.user.findFirst({ where: { id: next.teacherId, schoolId, role: 'TEACHER', isActive: true } }),
    ]);
    if (!assignment) throw new AppError(400, 'Assign this subject to the class before scheduling it', 'VALIDATION_ERROR');
    if (!teacher) throw new AppError(400, 'Teacher is not an active teacher in this school', 'VALIDATION_ERROR');
    if ((await prisma.timetableSlot.findFirst({ where: { schoolId, classId: existing.classId, sessionId: existing.sessionId, dayOfWeek: next.dayOfWeek, startTime: next.startTime, id: { not: id } } }))) {
      throw new AppError(409, 'This class already has a period at that day and time', 'DUPLICATE');
    }
    await assertNoConflict({ schoolId, sessionId: existing.sessionId, classId: existing.classId, ...next }, id);
    const slot = await prisma.timetableSlot.update({
      where: { id },
      data: next,
      include: { class: { select: { name: true } }, subject: { select: { name: true, code: true } }, teacher: { select: { firstName: true, lastName: true } }, session: { select: { name: true } } },
    });
    await audit(req, { action: 'TIMETABLE_SLOT_UPDATED', entityType: 'TimetableSlot', entityId: id, metadata: { changed: Object.keys(body) } });
    res.json({ slot });
  }),
);

timetableRouter.delete(
  '/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const deleted = await prisma.timetableSlot.deleteMany({ where: { id, schoolId: req.tenant!.schoolId } });
    if (!deleted.count) throw new AppError(404, 'Timetable period not found', 'NOT_FOUND');
    await audit(req, { action: 'TIMETABLE_SLOT_DELETED', entityType: 'TimetableSlot', entityId: id });
    res.json({ success: true });
  }),
);
