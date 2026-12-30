import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { AppError, asyncHandler, parseId, parsePagination } from '../lib/errors.js';
import { audit, normalizeEmail, randomToken, userPublicSelect } from '../lib/services.js';
import { authenticate, csrfProtect, requireRoles, resolveTenant } from '../middleware/auth.js';

export const teachersRouter = Router();
teachersRouter.use(authenticate, csrfProtect, resolveTenant);

const adminOrSupport = requireRoles('SCHOOL_ADMIN', 'PLATFORM_ADMIN');
const adminOnly = requireRoles('SCHOOL_ADMIN');

const teacherFields = {
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  email: z.string().email(),
  phone: z.string().trim().max(40).nullable().optional(),
  qualification: z.string().trim().max(160).nullable().optional(),
  specialization: z.string().trim().max(160).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  employmentDate: z.string().nullable().optional(),
  employmentType: z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACT']).optional(),
  staffId: z.string().trim().min(2).max(40).optional(),
};

teachersRouter.get(
  '/',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query);
    const schoolId = req.tenant!.schoolId;
    const search = String(req.query.search ?? '').trim();
    const active = String(req.query.active ?? '').trim();
    const where = {
      schoolId,
      ...(active === 'true' ? { user: { isActive: true } } : active === 'false' ? { user: { isActive: false } } : {}),
      ...(search
        ? {
            OR: [
              { user: { firstName: { contains: search, mode: 'insensitive' as const } } },
              { user: { lastName: { contains: search, mode: 'insensitive' as const } } },
              { user: { email: { contains: search, mode: 'insensitive' as const } } },
              { staffId: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      prisma.teacherProfile.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          user: { select: userPublicSelect },
        },
      }),
      prisma.teacherProfile.count({ where }),
    ]);
    const userIds = data.map((t) => t.userId);
    const [assignments, classLead] = await Promise.all([
      prisma.classSubject.findMany({ where: { schoolId, teacherId: { in: userIds } }, include: { class: { select: { id: true, name: true } }, subject: { select: { id: true, name: true } } } }),
      prisma.classRoom.findMany({ where: { schoolId, classTeacherId: { in: userIds } }, select: { id: true, name: true, classTeacherId: true } }),
    ]);
    res.json({
      data: data.map((teacher) => ({
        ...teacher,
        assignments: assignments.filter((a) => a.teacherId === teacher.userId).map((a) => ({ id: a.id, classId: a.classId, className: a.class.name, subjectId: a.subjectId, subjectName: a.subject.name })),
        classTeacherOf: classLead.filter((c) => c.classTeacherId === teacher.userId).map((c) => ({ id: c.id, name: c.name })),
      })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  }),
);

teachersRouter.post(
  '/',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = z.object({ ...teacherFields, password: z.string().min(8).max(128).optional() }).parse(req.body);
    const schoolId = req.tenant!.schoolId;
    const email = normalizeEmail(body.email);
    if (await prisma.user.findUnique({ where: { email } })) throw new AppError(409, 'Email is already in use', 'EMAIL_IN_USE');
    let staffId = body.staffId?.toUpperCase();
    if (staffId) {
      if (await prisma.teacherProfile.findFirst({ where: { schoolId, staffId } })) throw new AppError(409, 'Staff ID already exists', 'DUPLICATE');
    } else {
      do {
        staffId = `STF-${randomToken(3).toUpperCase()}`;
      } while (await prisma.teacherProfile.findFirst({ where: { schoolId, staffId } }));
    }
    const temporaryPassword = body.password ?? `Thr-${randomToken(4)}!`;
    const passwordHash = await bcrypt.hash(temporaryPassword, config.bcryptRounds);
    const teacher = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { schoolId, role: 'TEACHER', email, passwordHash, firstName: body.firstName, lastName: body.lastName, phone: body.phone ?? null },
        select: userPublicSelect,
      });
      const profile = await tx.teacherProfile.create({
        data: {
          schoolId,
          userId: user.id,
          staffId: staffId!,
          phone: body.phone ?? null,
          qualification: body.qualification ?? null,
          specialization: body.specialization ?? null,
          address: body.address ?? null,
          employmentDate: body.employmentDate ? new Date(body.employmentDate) : null,
          ...(body.employmentType ? { employmentType: body.employmentType } : {}),
        },
      });
      return { ...profile, user };
    });
    await audit(req, { action: 'TEACHER_CREATED', entityType: 'TeacherProfile', entityId: teacher.id, metadata: { staffId: teacher.staffId, email } });
    res.status(201).json({ teacher, ...(body.password ? {} : { temporaryPassword }) });
  }),
);

teachersRouter.get(
  '/me/timetable',
  requireRoles('TEACHER'),
  asyncHandler(async (req, res) => {
    const schoolId = req.tenant!.schoolId;
    const slots = await prisma.timetableSlot.findMany({
      where: { schoolId, teacherId: req.auth!.user.id },
      orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
      include: { class: { select: { id: true, name: true } }, subject: { select: { id: true, name: true, code: true } }, session: { select: { id: true, name: true } } },
    });
    res.json({ data: slots });
  }),
);

teachersRouter.get(
  '/:id',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const teacher = await prisma.teacherProfile.findFirst({
      where: { id, schoolId: req.tenant!.schoolId },
      include: {
        user: { select: userPublicSelect },
      },
    });
    if (!teacher) throw new AppError(404, 'Teacher not found', 'NOT_FOUND');
    const [assignments, classTeacherOf, timetable] = await Promise.all([
      prisma.classSubject.findMany({ where: { schoolId: req.tenant!.schoolId, teacherId: teacher.userId }, include: { class: { select: { id: true, name: true } }, subject: { select: { id: true, name: true, code: true } } } }),
      prisma.classRoom.findMany({ where: { schoolId: req.tenant!.schoolId, classTeacherId: teacher.userId }, select: { id: true, name: true, level: true } }),
      prisma.timetableSlot.findMany({ where: { schoolId: req.tenant!.schoolId, teacherId: teacher.userId }, orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }], include: { class: { select: { name: true } }, subject: { select: { name: true } }, session: { select: { name: true } } } }),
    ]);
    res.json({ teacher, assignments, classTeacherOf, timetable });
  }),
);

teachersRouter.patch(
  '/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const existing = await prisma.teacherProfile.findFirst({ where: { id, schoolId: req.tenant!.schoolId }, include: { user: true } });
    if (!existing) throw new AppError(404, 'Teacher not found', 'NOT_FOUND');
    const body = z
      .object({
        firstName: z.string().trim().min(1).max(80).optional(),
        lastName: z.string().trim().min(1).max(80).optional(),
        phone: z.string().trim().max(40).nullable().optional(),
        qualification: z.string().trim().max(160).nullable().optional(),
        specialization: z.string().trim().max(160).nullable().optional(),
        address: z.string().trim().max(300).nullable().optional(),
        employmentDate: z.string().nullable().optional(),
        employmentType: z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACT']).optional(),
        staffId: z.string().trim().min(2).max(40).optional(),
        isActive: z.boolean().optional(),
        password: z.string().min(8).max(128).optional(),
      })
      .parse(req.body);
    if (body.staffId && body.staffId.toUpperCase() !== existing.staffId) {
      const duplicate = await prisma.teacherProfile.findFirst({ where: { schoolId: req.tenant!.schoolId, staffId: body.staffId.toUpperCase(), id: { not: existing.id } } });
      if (duplicate) throw new AppError(409, 'Staff ID already exists', 'DUPLICATE');
    }
    const passwordHash = body.password ? await bcrypt.hash(body.password, config.bcryptRounds) : undefined;
    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: existing.userId },
        data: {
          ...(body.firstName !== undefined ? { firstName: body.firstName } : {}),
          ...(body.lastName !== undefined ? { lastName: body.lastName } : {}),
          ...(body.phone !== undefined ? { phone: body.phone } : {}),
          ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
          ...(passwordHash ? { passwordHash, failedLoginAttempts: 0, lockedUntil: null } : {}),
        },
        select: userPublicSelect,
      });
      if (body.isActive === false || passwordHash) {
        await tx.session.updateMany({ where: { userId: existing.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      const profile = await tx.teacherProfile.update({
        where: { id: existing.id },
        data: {
          ...(body.staffId ? { staffId: body.staffId.toUpperCase() } : {}),
          ...(body.phone !== undefined ? { phone: body.phone } : {}),
          ...(body.qualification !== undefined ? { qualification: body.qualification } : {}),
          ...(body.specialization !== undefined ? { specialization: body.specialization } : {}),
          ...(body.address !== undefined ? { address: body.address } : {}),
          ...(body.employmentDate !== undefined ? { employmentDate: body.employmentDate ? new Date(body.employmentDate) : null } : {}),
          ...(body.employmentType !== undefined ? { employmentType: body.employmentType } : {}),
        },
      });
      return { ...profile, user };
    });
    await audit(req, { action: 'TEACHER_UPDATED', entityType: 'TeacherProfile', entityId: id, metadata: { changed: Object.keys(body).filter((k) => k !== 'password'), passwordChanged: Boolean(body.password) } });
    res.json({ teacher: updated });
  }),
);
