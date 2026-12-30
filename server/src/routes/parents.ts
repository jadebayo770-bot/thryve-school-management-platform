import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { AppError, asyncHandler, parseId, parsePagination } from '../lib/errors.js';
import { audit, dateOnly, normalizeEmail, randomToken, roundMoney, toNumber, userPublicSelect } from '../lib/services.js';
import { authenticate, csrfProtect, requireRoles, resolveTenant } from '../middleware/auth.js';

export const parentsRouter = Router();
parentsRouter.use(authenticate, csrfProtect, resolveTenant);

const adminOrSupport = requireRoles('SCHOOL_ADMIN', 'PLATFORM_ADMIN');
const adminOnly = requireRoles('SCHOOL_ADMIN');

parentsRouter.get(
  '/me/children',
  requireRoles('PARENT'),
  asyncHandler(async (req, res) => {
    const schoolId = req.tenant!.schoolId;
    const parentId = req.auth!.user.id;
    const links = await prisma.parentStudent.findMany({
      where: { schoolId, parentId },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
      include: {
        student: {
          include: {
            class: { select: { id: true, name: true, level: true } },
            attendances: { orderBy: { date: 'desc' }, take: 120, select: { status: true, date: true, session: true } },
            results: {
              where: { status: 'PUBLISHED' },
              orderBy: { updatedAt: 'desc' },
              take: 6,
              include: { subject: { select: { name: true, code: true } }, term: { select: { name: true } }, session: { select: { name: true } } },
            },
            studentFees: { select: { amount: true, dueDate: true, allocations: { select: { amount: true } } } },
          },
        },
      },
    });
    const now = new Date();
    const term = await prisma.term.findFirst({ where: { schoolId, isCurrent: true }, include: { session: { select: { name: true } } } });
    const data = links.map((link) => {
      const s = link.student;
      const counts = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 };
      for (const a of s.attendances) counts[a.status] += 1;
      const total = s.attendances.length;
      const billed = s.studentFees.reduce((sum, f) => sum + toNumber(f.amount), 0);
      const paid = s.studentFees.reduce((sum, f) => sum + f.allocations.reduce((a, x) => a + toNumber(x.amount), 0), 0);
      return {
        relationship: link.relationship,
        isPrimary: link.isPrimary,
        student: {
          id: s.id,
          admissionNumber: s.admissionNumber,
          firstName: s.firstName,
          lastName: s.lastName,
          status: s.status,
          class: s.class,
          hasPhoto: Boolean(s.photoFileName),
          attendanceSummary: { ...counts, total, rate: total ? Math.round(((counts.PRESENT + counts.LATE) / total) * 1000) / 10 : 0 },
          fees: {
            billed: roundMoney(billed),
            paid: roundMoney(paid),
            balance: roundMoney(Math.max(0, billed - paid)),
            overdue: roundMoney(s.studentFees.filter((f) => f.dueDate < now).reduce((sum, f) => sum + Math.max(0, toNumber(f.amount) - f.allocations.reduce((a, x) => a + toNumber(x.amount), 0)), 0)),
          },
          recentResults: s.results.map((r) => ({
            id: r.id,
            subject: r.subject.name,
            subjectCode: r.subject.code,
            term: r.term.name,
            session: r.session.name,
            total: r.total,
            grade: r.grade,
            remark: r.remark,
            publishedAt: r.publishedAt,
          })),
        },
      };
    });
    res.json({ data, currentTerm: term ? { id: term.id, name: term.name, sessionName: term.session.name } : null });
  }),
);

parentsRouter.get(
  '/',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query);
    const schoolId = req.tenant!.schoolId;
    const search = String(req.query.search ?? '').trim();
    const where = {
      schoolId,
      role: 'PARENT' as const,
      ...(search
        ? {
            OR: [
              { firstName: { contains: search, mode: 'insensitive' as const } },
              { lastName: { contains: search, mode: 'insensitive' as const } },
              { email: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        select: {
          ...userPublicSelect,
          parentStudents: {
            include: { student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true, class: { select: { name: true } } } } },
          },
        },
      }),
      prisma.user.count({ where }),
    ]);
    res.json({ data, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  }),
);

parentsRouter.post(
  '/',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        firstName: z.string().trim().min(1).max(80),
        lastName: z.string().trim().min(1).max(80),
        email: z.string().email(),
        phone: z.string().trim().max(40).nullable().optional(),
        password: z.string().min(8).max(128).optional(),
        links: z
          .array(z.object({ studentId: z.string().min(1), relationship: z.string().trim().min(2).max(40).default('Guardian'), isPrimary: z.boolean().default(false) }))
          .max(20)
          .optional(),
      })
      .parse(req.body);
    const schoolId = req.tenant!.schoolId;
    const email = normalizeEmail(body.email);
    if (await prisma.user.findUnique({ where: { email } })) throw new AppError(409, 'Email is already in use', 'EMAIL_IN_USE');
    const links = body.links ?? [];
    if (links.length) {
      const ids = [...new Set(links.map((l) => l.studentId))];
      const count = await prisma.student.count({ where: { schoolId, id: { in: ids } } });
      if (count !== ids.length) throw new AppError(400, 'One or more selected students do not exist in this school', 'VALIDATION_ERROR');
    }
    const temporaryPassword = body.password ?? `Thr-${randomToken(4)}!`;
    const passwordHash = await bcrypt.hash(temporaryPassword, config.bcryptRounds);
    const parent = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { schoolId, role: 'PARENT', email, passwordHash, firstName: body.firstName, lastName: body.lastName, phone: body.phone ?? null },
        select: userPublicSelect,
      });
      for (const link of links) {
        if (link.isPrimary) await tx.parentStudent.updateMany({ where: { schoolId, studentId: link.studentId, isPrimary: true }, data: { isPrimary: false } });
        await tx.parentStudent.create({
          data: { schoolId, parentId: user.id, studentId: link.studentId, relationship: link.relationship, isPrimary: link.isPrimary },
        });
      }
      return user;
    });
    await audit(req, { action: 'PARENT_CREATED', entityType: 'User', entityId: parent.id, metadata: { email, linkedStudents: links.length } });
    res.status(201).json({ parent, ...(body.password ? {} : { temporaryPassword }) });
  }),
);

parentsRouter.get(
  '/:id',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const parent = await prisma.user.findFirst({
      where: { id: parseId(req.params.id), schoolId: req.tenant!.schoolId, role: 'PARENT' },
      select: {
        ...userPublicSelect,
        parentStudents: { include: { student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true, status: true, class: { select: { id: true, name: true } } } } } },
      },
    });
    if (!parent) throw new AppError(404, 'Parent not found', 'NOT_FOUND');
    res.json({ parent });
  }),
);

parentsRouter.patch(
  '/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const existing = await prisma.user.findFirst({ where: { id, schoolId: req.tenant!.schoolId, role: 'PARENT' } });
    if (!existing) throw new AppError(404, 'Parent not found', 'NOT_FOUND');
    const body = z
      .object({
        firstName: z.string().trim().min(1).max(80).optional(),
        lastName: z.string().trim().min(1).max(80).optional(),
        phone: z.string().trim().max(40).nullable().optional(),
        isActive: z.boolean().optional(),
        password: z.string().min(8).max(128).optional(),
      })
      .parse(req.body);
    const passwordHash = body.password ? await bcrypt.hash(body.password, config.bcryptRounds) : undefined;
    const parent = await prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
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
        await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      return updated;
    });
    await audit(req, { action: 'PARENT_UPDATED', entityType: 'User', entityId: id, metadata: { changed: Object.keys(body).filter((k) => k !== 'password'), passwordChanged: Boolean(body.password) } });
    res.json({ parent });
  }),
);

parentsRouter.post(
  '/:id/link',
  adminOnly,
  asyncHandler(async (req, res) => {
    const parentId = parseId(req.params.id);
    const body = z.object({ studentId: z.string().min(1), relationship: z.string().trim().min(2).max(40).default('Guardian'), isPrimary: z.boolean().default(false) }).parse(req.body);
    const schoolId = req.tenant!.schoolId;
    const [parent, student] = await Promise.all([
      prisma.user.findFirst({ where: { id: parentId, schoolId, role: 'PARENT' } }),
      prisma.student.findFirst({ where: { id: body.studentId, schoolId } }),
    ]);
    if (!parent) throw new AppError(404, 'Parent not found', 'NOT_FOUND');
    if (!student) throw new AppError(404, 'Student not found in this school', 'NOT_FOUND');
    const link = await prisma.$transaction(async (tx) => {
      if (body.isPrimary) await tx.parentStudent.updateMany({ where: { schoolId, studentId: student.id, isPrimary: true }, data: { isPrimary: false } });
      return tx.parentStudent.upsert({
        where: { parentId_studentId: { parentId, studentId: student.id } },
        create: { schoolId, parentId, studentId: student.id, relationship: body.relationship, isPrimary: body.isPrimary },
        update: { relationship: body.relationship, isPrimary: body.isPrimary },
        include: { student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true } } },
      });
    });
    await audit(req, { action: 'PARENT_STUDENT_LINKED', entityType: 'User', entityId: parentId, metadata: { studentId: student.id } });
    res.status(201).json({ link });
  }),
);

parentsRouter.delete(
  '/:id/link/:studentId',
  adminOnly,
  asyncHandler(async (req, res) => {
    const parentId = parseId(req.params.id);
    const studentId = parseId(req.params.studentId, 'studentId');
    const deleted = await prisma.parentStudent.deleteMany({ where: { schoolId: req.tenant!.schoolId, parentId, studentId } });
    if (!deleted.count) throw new AppError(404, 'Link not found', 'NOT_FOUND');
    await audit(req, { action: 'PARENT_STUDENT_UNLINKED', entityType: 'User', entityId: parentId, metadata: { studentId } });
    res.json({ success: true });
  }),
);
