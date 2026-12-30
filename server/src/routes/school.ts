import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { AppError, asyncHandler, parseId } from '../lib/errors.js';
import { audit, dateOnly, normalizeEmail, toNumber } from '../lib/services.js';
import { authenticate, csrfProtect, requireRoles, resolveTenant } from '../middleware/auth.js';
import { mergeSettings } from '../lib/defaults.js';

export const schoolRouter = Router();
schoolRouter.use(authenticate, csrfProtect, resolveTenant);

const adminOnly = requireRoles('SCHOOL_ADMIN');
const adminOrSupport = requireRoles('SCHOOL_ADMIN', 'PLATFORM_ADMIN');
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour like #0E1F33');

schoolRouter.get(
  '/overview',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const schoolId = req.tenant!.schoolId;
    const now = new Date();
    const today = dateOnly(now);
    const since30 = new Date(today.getTime() - 29 * 24 * 60 * 60 * 1000);

    const [totalStudents, totalTeachers, totalParents, totalClasses, recentAdmissions, fees, paymentsTrend, attendances, results, upcomingEvents, recentActivity, announcements, currentTerm] =
      await Promise.all([
        prisma.student.count({ where: { schoolId, status: 'ACTIVE' } }),
        prisma.user.count({ where: { schoolId, role: 'TEACHER', isActive: true } }),
        prisma.user.count({ where: { schoolId, role: 'PARENT', isActive: true } }),
        prisma.classRoom.count({ where: { schoolId } }),
        prisma.student.findMany({
          where: { schoolId },
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: { id: true, firstName: true, lastName: true, admissionNumber: true, createdAt: true, status: true, class: { select: { name: true } } },
        }),
        prisma.studentFee.findMany({
          where: { schoolId },
          select: { amount: true, dueDate: true, allocations: { select: { amount: true } } },
        }),
        prisma.payment.findMany({
          where: { schoolId, paidAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1)) } },
          select: { paidAt: true, amount: true },
        }),
        prisma.attendance.findMany({
          where: { schoolId, date: { gte: since30 } },
          select: { date: true, status: true, studentId: true },
        }),
        prisma.result.findMany({
          where: { schoolId, status: 'PUBLISHED' },
          select: { total: true, grade: true, studentId: true },
        }),
        prisma.schoolEvent.findMany({
          where: { schoolId, startDate: { gte: now } },
          orderBy: { startDate: 'asc' },
          take: 5,
        }),
        prisma.auditLog.findMany({
          where: { schoolId },
          orderBy: { createdAt: 'desc' },
          take: 8,
          include: { actor: { select: { firstName: true, lastName: true, role: true } } },
        }),
        prisma.announcement.findMany({ where: { schoolId }, orderBy: { createdAt: 'desc' }, take: 4 }),
        prisma.term.findFirst({ where: { schoolId, isCurrent: true }, include: { session: { select: { name: true } } } }),
      ]);

    const totalBilled = fees.reduce((sum, fee) => sum + toNumber(fee.amount), 0);
    const totalCollected = fees.reduce((sum, fee) => sum + fee.allocations.reduce((a, allocation) => a + toNumber(allocation.amount), 0), 0);
    const outstanding = fees.reduce((sum, fee) => {
      const paid = fee.allocations.reduce((a, allocation) => a + toNumber(allocation.amount), 0);
      return sum + Math.max(0, toNumber(fee.amount) - paid);
    }, 0);

    const feeTrend: { month: string; collected: number }[] = [];
    for (let i = 5; i >= 0; i -= 1) {
      const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i + 1, 1));
      feeTrend.push({
        month: start.toLocaleString('en', { month: 'short', timeZone: 'UTC' }),
        collected: Math.round(paymentsTrend.filter((p) => p.paidAt >= start && p.paidAt < end).reduce((a, p) => a + toNumber(p.amount), 0)),
      });
    }

    const attendanceCounts = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 };
    for (const record of attendances) attendanceCounts[record.status] += 1;
    const attendanceTotal = attendances.length;
    const attendanceRate = attendanceTotal ? Math.round(((attendanceCounts.PRESENT + attendanceCounts.LATE) / attendanceTotal) * 1000) / 10 : 0;
    const attendanceTrend: { date: string; label: string; rate: number | null }[] = [];
    for (let i = 6; i >= 0; i -= 1) {
      const day = new Date(today.getTime() - i * 24 * 60 * 60 * 1000);
      const records = attendances.filter((r) => dateOnly(r.date).getTime() === day.getTime());
      const rate = records.length ? Math.round(((records.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').length / records.length) * 1000)) / 10 : null;
      attendanceTrend.push({ date: day.toISOString().slice(0, 10), label: day.toLocaleDateString('en', { weekday: 'short', timeZone: 'UTC' }), rate });
    }

    const gradeDistribution: Record<string, number> = {};
    for (const result of results) gradeDistribution[result.grade] = (gradeDistribution[result.grade] ?? 0) + 1;
    const averageScore = results.length ? Math.round((results.reduce((a, r) => a + r.total, 0) / results.length) * 10) / 10 : null;
    const studentsWithResults = new Set(results.map((r) => r.studentId)).size;

    res.json({
      school: await prisma.school.findUnique({
        where: { id: schoolId },
        select: { id: true, name: true, code: true, status: true, subscriptionPlan: true, subscriptionStatus: true, subscriptionExpiresAt: true, onboardingStep: true, settings: true },
      }),
      currentTerm: currentTerm ? { id: currentTerm.id, name: currentTerm.name, sessionName: currentTerm.session.name } : null,
      stats: {
        students: totalStudents,
        teachers: totalTeachers,
        parents: totalParents,
        classes: totalClasses,
        attendanceRate,
        fees: { billed: totalBilled, collected: totalCollected, outstanding, collectionRate: totalBilled ? Math.round((totalCollected / totalBilled) * 1000) / 10 : 0 },
        results: { averageScore, publishedCount: results.length, studentsWithResults, gradeDistribution },
      },
      recentAdmissions,
      feeTrend,
      attendance: { counts: attendanceCounts, total: attendanceTotal, rate: attendanceRate, trend: attendanceTrend },
      upcomingEvents,
      recentActivity,
      announcements,
      emptyState: totalStudents === 0 && totalClasses === 0,
    });
  }),
);

schoolRouter.get(
  '/settings',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const school = await prisma.school.findUniqueOrThrow({
      where: { id: req.tenant!.schoolId },
      select: {
        id: true,
        name: true,
        slug: true,
        code: true,
        email: true,
        phone: true,
        address: true,
        city: true,
        country: true,
        logoUrl: true,
        primaryColor: true,
        secondaryColor: true,
        settings: true,
        onboardingStep: true,
        subscriptionPlan: true,
        subscriptionStatus: true,
      },
    });
    res.json({ school });
  }),
);

schoolRouter.patch(
  '/settings',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        name: z.string().trim().min(2).max(160).optional(),
        email: z.string().email().optional(),
        phone: z.string().trim().max(40).nullable().optional(),
        address: z.string().trim().max(300).nullable().optional(),
        city: z.string().trim().max(100).nullable().optional(),
        country: z.string().trim().max(80).optional(),
        logoUrl: z.string().url().max(500).nullable().optional().or(z.literal('')),
        primaryColor: hexColor.optional(),
        secondaryColor: hexColor.optional(),
        settings: z
          .object({
            motto: z.string().max(200).optional(),
            currency: z.enum(['NGN', 'USD', 'GBP', 'EUR', 'GHS', 'KES', 'ZAR']).optional(),
            timezone: z.string().max(60).optional(),
            caMax: z.number().positive().max(100).optional(),
            examMax: z.number().positive().max(100).optional(),
            caWeight: z.number().min(0).max(100).optional(),
            examWeight: z.number().min(0).max(100).optional(),
            attendanceOpenTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
            attendanceCloseTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
            addressLine2: z.string().max(200).optional(),
            website: z.string().max(200).optional(),
            gradingScale: z
              .array(z.object({ min: z.number().min(0).max(100), grade: z.string().min(1).max(5), remark: z.string().max(80) }))
              .min(1)
              .optional(),
            notifications: z.object({ email: z.boolean().optional(), sms: z.boolean().optional(), push: z.boolean().optional() }).optional(),
          })
          .optional(),
        onboardingStep: z.number().int().min(0).max(10).optional(),
      })
      .parse(req.body);

    const current = await prisma.school.findUniqueOrThrow({ where: { id: req.tenant!.schoolId } });
    if (body.settings?.caWeight !== undefined || body.settings?.examWeight !== undefined) {
      const caWeight = body.settings.caWeight ?? Number((current.settings as Record<string, number>).caWeight ?? 40);
      const examWeight = body.settings.examWeight ?? Number((current.settings as Record<string, number>).examWeight ?? 60);
      if (caWeight + examWeight !== 100) throw new AppError(400, 'CA weight and exam weight must add up to 100', 'VALIDATION_ERROR');
    }
    const mergedSettings = body.settings ? mergeSettings(current.settings, body.settings) : current.settings;
    const school = await prisma.school.update({
      where: { id: current.id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.email !== undefined ? { email: normalizeEmail(body.email) } : {}),
        ...(body.phone !== undefined ? { phone: body.phone } : {}),
        ...(body.address !== undefined ? { address: body.address } : {}),
        ...(body.city !== undefined ? { city: body.city } : {}),
        ...(body.country !== undefined ? { country: body.country } : {}),
        ...(body.logoUrl !== undefined ? { logoUrl: body.logoUrl || null } : {}),
        ...(body.primaryColor !== undefined ? { primaryColor: body.primaryColor } : {}),
        ...(body.secondaryColor !== undefined ? { secondaryColor: body.secondaryColor } : {}),
        ...(body.settings ? { settings: JSON.parse(JSON.stringify(mergedSettings)) } : {}),
        ...(body.onboardingStep !== undefined ? { onboardingStep: body.onboardingStep } : {}),
      },
      select: { id: true, name: true, logoUrl: true, primaryColor: true, secondaryColor: true, settings: true, onboardingStep: true },
    });
    await audit(req, { action: 'SCHOOL_SETTINGS_UPDATED', entityType: 'School', entityId: school.id, metadata: { sections: Object.keys(body) } });
    res.json({ school });
  }),
);

schoolRouter.get(
  '/events',
  asyncHandler(async (req, res) => {
    const events = await prisma.schoolEvent.findMany({
      where: { schoolId: req.tenant!.schoolId },
      orderBy: { startDate: 'asc' },
      take: 100,
    });
    res.json({ data: events });
  }),
);

schoolRouter.post(
  '/events',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        title: z.string().trim().min(2).max(160),
        description: z.string().trim().max(2000).nullable().optional(),
        startDate: z.string().datetime(),
        endDate: z.string().datetime().nullable().optional(),
        location: z.string().trim().max(160).nullable().optional(),
      })
      .parse(req.body);
    const event = await prisma.schoolEvent.create({
      data: {
        schoolId: req.tenant!.schoolId,
        title: body.title,
        description: body.description ?? null,
        startDate: new Date(body.startDate),
        endDate: body.endDate ? new Date(body.endDate) : null,
        location: body.location ?? null,
        createdById: req.auth!.user.id,
      },
    });
    await audit(req, { action: 'EVENT_CREATED', entityType: 'SchoolEvent', entityId: event.id, metadata: { title: event.title } });
    res.status(201).json({ event });
  }),
);

schoolRouter.delete(
  '/events/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const deleted = await prisma.schoolEvent.deleteMany({ where: { id, schoolId: req.tenant!.schoolId } });
    if (!deleted.count) throw new AppError(404, 'Event not found', 'NOT_FOUND');
    await audit(req, { action: 'EVENT_DELETED', entityType: 'SchoolEvent', entityId: id });
    res.json({ success: true });
  }),
);

schoolRouter.get(
  '/support-requests',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const data = await prisma.supportRequest.findMany({
      where: { schoolId: req.tenant!.schoolId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { createdBy: { select: { firstName: true, lastName: true, role: true } } },
    });
    res.json({ data });
  }),
);

schoolRouter.post(
  '/support-requests',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = z
      .object({ subject: z.string().trim().min(3).max(160), message: z.string().trim().min(10).max(5000), priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).default('NORMAL') })
      .parse(req.body);
    const request = await prisma.supportRequest.create({
      data: { schoolId: req.tenant!.schoolId, createdById: req.auth!.user.id, subject: body.subject, message: body.message, priority: body.priority },
    });
    await audit(req, { action: 'SUPPORT_REQUEST_CREATED', entityType: 'SupportRequest', entityId: request.id, metadata: { priority: request.priority } });
    res.status(201).json({ request });
  }),
);

schoolRouter.get(
  '/support-access',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const data = await prisma.supportAccessGrant.findMany({
      where: { schoolId: req.tenant!.schoolId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        platformAdmin: { select: { firstName: true, lastName: true, email: true } },
        approvedBy: { select: { firstName: true, lastName: true } },
      },
    });
    res.json({ data });
  }),
);

schoolRouter.patch(
  '/support-access/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const body = z.object({ action: z.enum(['approve', 'reject', 'revoke']), hours: z.number().int().min(1).max(72).optional() }).parse(req.body);
    const grant = await prisma.supportAccessGrant.findFirst({ where: { id, schoolId: req.tenant!.schoolId } });
    if (!grant) throw new AppError(404, 'Support access request not found', 'NOT_FOUND');
    let updated;
    if (body.action === 'approve') {
      if (grant.status !== 'PENDING') throw new AppError(409, 'Only pending requests can be approved', 'INVALID_STATE');
      const hours = Math.min(72, body.hours ?? grant.requestedHours);
      updated = await prisma.supportAccessGrant.update({
        where: { id },
        data: { status: 'APPROVED', approvedById: req.auth!.user.id, decidedAt: new Date(), expiresAt: new Date(Date.now() + hours * 60 * 60 * 1000) },
      });
    } else if (body.action === 'reject') {
      if (grant.status !== 'PENDING') throw new AppError(409, 'Only pending requests can be rejected', 'INVALID_STATE');
      updated = await prisma.supportAccessGrant.update({
        where: { id },
        data: { status: 'REJECTED', approvedById: req.auth!.user.id, decidedAt: new Date() },
      });
    } else {
      if (grant.status !== 'APPROVED') throw new AppError(409, 'Only approved access can be revoked', 'INVALID_STATE');
      updated = await prisma.supportAccessGrant.update({
        where: { id },
        data: { status: 'REVOKED', decidedAt: new Date() },
      });
    }
    await audit(req, {
      action: `SUPPORT_ACCESS_${body.action.toUpperCase()}D`,
      entityType: 'SupportAccessGrant',
      entityId: id,
      metadata: { platformAdminId: grant.platformAdminId, status: updated.status },
    });
    res.json({ grant: updated });
  }),
);
