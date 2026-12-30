import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { AppError, asyncHandler, parseId, parsePagination } from '../lib/errors.js';
import { audit } from '../lib/services.js';
import { authenticate, csrfProtect, requireRoles, resolveTenant } from '../middleware/auth.js';

export const announcementsRouter = Router();
announcementsRouter.use(authenticate, csrfProtect, resolveTenant);

const adminOnly = requireRoles('SCHOOL_ADMIN');

async function notificationRecipients(schoolId: string, audience: string, classId: string | null): Promise<string[]> {
  let users: { id: string }[] = [];
  if (audience === 'ALL') {
    users = await prisma.user.findMany({ where: { schoolId, isActive: true, role: { in: ['TEACHER', 'PARENT', 'STUDENT'] } }, select: { id: true } });
  } else if (audience === 'TEACHERS') {
    users = await prisma.user.findMany({ where: { schoolId, isActive: true, role: 'TEACHER' }, select: { id: true } });
  } else if (audience === 'PARENTS') {
    users = await prisma.user.findMany({ where: { schoolId, isActive: true, role: 'PARENT' }, select: { id: true } });
  } else if (audience === 'STUDENTS') {
    users = await prisma.user.findMany({ where: { schoolId, isActive: true, role: 'STUDENT' }, select: { id: true } });
  } else if (audience === 'CLASS' && classId) {
    const classroom = await prisma.classRoom.findFirst({
      where: { id: classId, schoolId },
      select: {
        classTeacherId: true,
        students: { where: { status: 'ACTIVE' }, select: { userId: true, parentLinks: { select: { parent: { select: { id: true, isActive: true } } } } } },
        classSubjects: { where: { teacherId: { not: null } }, select: { teacher: { select: { id: true, isActive: true } } } },
      },
    });
    if (!classroom) throw new AppError(404, 'Class not found', 'NOT_FOUND');
    const ids = new Set<string>();
    if (classroom.classTeacherId) ids.add(classroom.classTeacherId);
    for (const s of classroom.classSubjects) if (s.teacher?.isActive) ids.add(s.teacher.id);
    for (const student of classroom.students) {
      if (student.userId) ids.add(student.userId);
      for (const link of student.parentLinks) if (link.parent.isActive) ids.add(link.parent.id);
    }
    return [...ids];
  }
  return users.map((u) => u.id);
}

announcementsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query);
    const schoolId = req.tenant!.schoolId;
    const user = req.auth!.user;
    const and: any[] = [{ schoolId }];
    if (user.role === 'SCHOOL_ADMIN' || user.role === 'PLATFORM_ADMIN') {
      // all announcements in the tenant
    } else if (user.role === 'TEACHER') {
      const classes = await prisma.classRoom.findMany({ where: { schoolId, OR: [{ classTeacherId: user.id }, { classSubjects: { some: { teacherId: user.id } } }] }, select: { id: true } });
      and.push({ OR: [{ audience: { in: ['ALL', 'TEACHERS'] } }, { audience: 'CLASS', classId: { in: classes.map((c) => c.id) } }] });
    } else if (user.role === 'PARENT') {
      const links = await prisma.parentStudent.findMany({ where: { schoolId, parentId: user.id }, select: { student: { select: { classId: true } } } });
      and.push({ OR: [{ audience: { in: ['ALL', 'PARENTS'] } }, { audience: 'CLASS', classId: { in: links.map((l) => l.student.classId).filter((id): id is string => Boolean(id)) } }] });
    } else {
      const student = await prisma.student.findFirst({ where: { schoolId, userId: user.id }, select: { classId: true } });
      and.push({ OR: [{ audience: { in: ['ALL', 'STUDENTS'] } }, { audience: 'CLASS', classId: student?.classId ?? '__none__' }] });
    }
    const where = { AND: and };
    const [data, total] = await Promise.all([
      prisma.announcement.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: { createdBy: { select: { firstName: true, lastName: true, role: true } }, class: { select: { id: true, name: true } } },
      }),
      prisma.announcement.count({ where }),
    ]);
    res.json({ data, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  }),
);

announcementsRouter.post(
  '/',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        title: z.string().trim().min(2).max(160),
        body: z.string().trim().min(2).max(8000),
        audience: z.enum(['ALL', 'STUDENTS', 'PARENTS', 'TEACHERS', 'CLASS']).default('ALL'),
        classId: z.string().nullable().optional(),
      })
      .parse(req.body);
    const schoolId = req.tenant!.schoolId;
    if (body.audience === 'CLASS') {
      if (!body.classId) throw new AppError(400, 'Select a class for a class announcement', 'VALIDATION_ERROR');
      const classroom = await prisma.classRoom.findFirst({ where: { id: body.classId, schoolId } });
      if (!classroom) throw new AppError(404, 'Class not found in this school', 'NOT_FOUND');
    } else if (body.classId) {
      throw new AppError(400, 'classId is only allowed when audience is CLASS', 'VALIDATION_ERROR');
    }
    const recipients = await notificationRecipients(schoolId, body.audience, body.classId ?? null);
    const title = body.title;
    const announcement = await prisma.$transaction(async (tx) => {
      const created = await tx.announcement.create({
        data: { schoolId, title, body: body.body, audience: body.audience, classId: body.audience === 'CLASS' ? body.classId : null, createdById: req.auth!.user.id },
        include: { createdBy: { select: { firstName: true, lastName: true } }, class: { select: { id: true, name: true } } },
      });
      const ids = recipients.filter((id) => id !== req.auth!.user.id);
      if (ids.length) {
        await tx.notification.createMany({
          data: ids.map((userId) => ({ schoolId, userId, title, body: body.body.slice(0, 500), type: 'ANNOUNCEMENT' })),
        });
      }
      return { created, notified: ids.length };
    });
    await audit(req, { action: 'ANNOUNCEMENT_PUBLISHED', entityType: 'Announcement', entityId: announcement.created.id, metadata: { audience: body.audience, classId: body.classId ?? null, notifiedInApp: announcement.notified } });
    res.status(201).json({ announcement: announcement.created, notifiedInApp: announcement.notified });
  }),
);

announcementsRouter.patch(
  '/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const existing = await prisma.announcement.findFirst({ where: { id, schoolId: req.tenant!.schoolId } });
    if (!existing) throw new AppError(404, 'Announcement not found', 'NOT_FOUND');
    const body = z.object({ title: z.string().trim().min(2).max(160).optional(), body: z.string().trim().min(2).max(8000).optional() }).parse(req.body);
    const announcement = await prisma.announcement.update({ where: { id }, data: body });
    await audit(req, { action: 'ANNOUNCEMENT_UPDATED', entityType: 'Announcement', entityId: id, metadata: { changed: Object.keys(body) } });
    res.json({ announcement });
  }),
);

announcementsRouter.delete(
  '/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const deleted = await prisma.announcement.deleteMany({ where: { id, schoolId: req.tenant!.schoolId } });
    if (!deleted.count) throw new AppError(404, 'Announcement not found', 'NOT_FOUND');
    await audit(req, { action: 'ANNOUNCEMENT_DELETED', entityType: 'Announcement', entityId: id });
    res.json({ success: true });
  }),
);

/* --------------------------- Notifications (in-app only) --------------------------- */

export const notificationsRouter = Router();
notificationsRouter.use(authenticate, csrfProtect, resolveTenant);

notificationsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const schoolId = req.tenant!.schoolId;
    const userId = req.auth!.user.id;
    const unreadOnly = String(req.query.unread ?? '') === 'true';
    const [data, unread] = await Promise.all([
      prisma.notification.findMany({
        where: { schoolId, userId, ...(unreadOnly ? { readAt: null } : {}) },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.notification.count({ where: { schoolId, userId, readAt: null } }),
    ]);
    res.json({ data, unread });
  }),
);

notificationsRouter.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    const updated = await prisma.notification.updateMany({
      where: { schoolId: req.tenant!.schoolId, userId: req.auth!.user.id, readAt: null },
      data: { readAt: new Date() },
    });
    res.json({ updated: updated.count });
  }),
);

notificationsRouter.patch(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const existing = await prisma.notification.findFirst({ where: { id, schoolId: req.tenant!.schoolId, userId: req.auth!.user.id } });
    if (!existing) throw new AppError(404, 'Notification not found', 'NOT_FOUND');
    const notification = await prisma.notification.update({ where: { id }, data: { readAt: existing.readAt ?? new Date() } });
    res.json({ notification });
  }),
);
