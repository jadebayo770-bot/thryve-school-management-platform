import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { AppError, asyncHandler, parseId, parsePagination } from '../lib/errors.js';
import { audit, normalizeEmail, randomToken, slugify, userPublicSelect } from '../lib/services.js';
import { authenticate, csrfProtect, requireRoles } from '../middleware/auth.js';
import { defaultSchoolSettings, initialSessionDates, mergeSettings } from '../lib/defaults.js';

export const platformRouter = Router();
platformRouter.use(authenticate, csrfProtect, requireRoles('PLATFORM_ADMIN'));

const optionalText = z.string().trim().max(200).optional().nullable();

platformRouter.get(
  '/stats',
  asyncHandler(async (_req, res) => {
    const [totalSchools, activeSchools, suspendedSchools, pendingSchools, students, teachers, parents, recentSchools, recentAudit, openSupport] =
      await Promise.all([
        prisma.school.count(),
        prisma.school.count({ where: { status: 'ACTIVE' } }),
        prisma.school.count({ where: { status: 'SUSPENDED' } }),
        prisma.school.count({ where: { status: 'PENDING' } }),
        prisma.student.count(),
        prisma.user.count({ where: { role: 'TEACHER' } }),
        prisma.user.count({ where: { role: 'PARENT' } }),
        prisma.school.findMany({
          orderBy: { createdAt: 'desc' },
          take: 8,
          include: { _count: { select: { students: true } } },
        }),
        prisma.auditLog.findMany({
          orderBy: { createdAt: 'desc' },
          take: 12,
          include: {
            actor: { select: { firstName: true, lastName: true, email: true } },
            school: { select: { name: true } },
          },
        }),
        prisma.supportRequest.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
      ]);

    const since = new Date();
    since.setUTCDate(1);
    since.setUTCMonth(since.getUTCMonth() - 5);
    since.setUTCDate(1);
    since.setUTCHours(0, 0, 0, 0);
    const schoolsForTrend = await prisma.school.findMany({
      where: { createdAt: { gte: since } },
      select: { createdAt: true },
    });
    const trend: { month: string; registrations: number }[] = [];
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date();
      d.setUTCDate(1);
      d.setUTCHours(0, 0, 0, 0);
      d.setUTCMonth(d.getUTCMonth() - i);
      const next = new Date(d);
      next.setUTCMonth(next.getUTCMonth() + 1);
      trend.push({
        month: d.toLocaleString('en', { month: 'short', timeZone: 'UTC' }),
        registrations: schoolsForTrend.filter((s) => s.createdAt >= d && s.createdAt < next).length,
      });
    }

    res.json({
      totals: {
        schools: totalSchools,
        activeSchools,
        suspendedSchools,
        pendingSchools,
        students,
        teachers,
        parents,
        openSupport,
      },
      recentSchools: recentSchools.map((school) => ({
        id: school.id,
        name: school.name,
        code: school.code,
        status: school.status,
        subscriptionPlan: school.subscriptionPlan,
        studentCount: school._count.students,
        onboardingStep: school.onboardingStep,
        createdAt: school.createdAt,
      })),
      recentActivity: recentAudit,
      registrationTrend: trend,
    });
  }),
);

platformRouter.get(
  '/schools',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query);
    const search = String(req.query.search ?? '').trim();
    const status = String(req.query.status ?? '').trim();
    const where = {
      ...(status && ['PENDING', 'ACTIVE', 'SUSPENDED'].includes(status)
        ? { status: status as 'PENDING' | 'ACTIVE' | 'SUSPENDED' }
        : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' as const } },
              { code: { contains: search, mode: 'insensitive' as const } },
              { email: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [schools, total] = await Promise.all([
      prisma.school.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          _count: { select: { students: true } },
          users: { where: { role: 'SCHOOL_ADMIN' }, select: { id: true, firstName: true, lastName: true, email: true, isActive: true }, take: 3, orderBy: { createdAt: 'asc' } },
        },
      }),
      prisma.school.count({ where }),
    ]);
    const ids = schools.map((s) => s.id);
    const grouped = ids.length
      ? await prisma.user.groupBy({
          by: ['schoolId', 'role'],
          where: { schoolId: { in: ids }, role: { in: ['TEACHER', 'PARENT', 'SCHOOL_ADMIN'] } },
          _count: { _all: true },
        })
      : [];
    const result = schools.map((school) => {
      const count = (role: string) => grouped.find((g) => g.schoolId === school.id && g.role === role)?._count._all ?? 0;
      const { _count, users, ...rest } = school;
      return {
        ...rest,
        counts: { students: _count.students, teachers: count('TEACHER'), parents: count('PARENT'), admins: count('SCHOOL_ADMIN') },
        admins: users,
      };
    });
    res.json({ data: result, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  }),
);

platformRouter.post(
  '/schools',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        name: z.string().trim().min(2).max(160),
        email: z.string().email(),
        phone: z.string().trim().max(40).optional().nullable(),
        address: optionalText,
        city: optionalText,
        country: z.string().trim().max(80).optional(),
        subscriptionPlan: z.enum(['starter', 'growth', 'enterprise']).default('starter'),
        admin: z.object({
          firstName: z.string().trim().min(1).max(80),
          lastName: z.string().trim().min(1).max(80),
          email: z.string().email(),
          password: z.string().min(8).max(128),
        }),
      })
      .parse(req.body);

    const emailTaken = await prisma.user.findUnique({ where: { email: normalizeEmail(body.admin.email) } });
    if (emailTaken) throw new AppError(409, 'Administrator email is already in use', 'EMAIL_IN_USE');

    const baseSlug = slugify(body.name) || 'school';
    let slug = baseSlug;
    for (let i = 0; i < 20; i += 1) {
      const exists = await prisma.school.findUnique({ where: { slug } });
      if (!exists) break;
      slug = `${baseSlug}-${randomToken(2)}`;
    }
    const passwordHash = await bcrypt.hash(body.admin.password, config.bcryptRounds);
    const session = initialSessionDates();

    const school = await prisma.$transaction(async (tx) => {
      const created = await tx.school.create({
        data: {
          name: body.name,
          slug,
          code: `THR-${randomToken(3).toUpperCase()}`,
          email: normalizeEmail(body.email),
          phone: body.phone ?? null,
          address: body.address ?? null,
          city: body.city ?? null,
          country: body.country ?? 'Nigeria',
          subscriptionPlan: body.subscriptionPlan,
          subscriptionStatus: 'TRIAL',
          subscriptionExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          status: 'ACTIVE',
          settings: JSON.parse(JSON.stringify(defaultSchoolSettings)),
          onboardingStep: 1,
        },
      });
      await tx.academicSession.create({
        data: {
          schoolId: created.id,
          name: session.name,
          startDate: session.startDate,
          endDate: session.endDate,
          isCurrent: true,
          terms: {
            create: session.terms.map((term) => ({
              schoolId: created.id,
              name: term.name,
              startDate: term.startDate,
              endDate: term.endDate,
              isCurrent: term.isCurrent,
            })),
          },
        },
      });
      await tx.user.create({
        data: {
          schoolId: created.id,
          role: 'SCHOOL_ADMIN',
          email: normalizeEmail(body.admin.email),
          passwordHash,
          firstName: body.admin.firstName,
          lastName: body.admin.lastName,
        },
      });
      return created;
    });

    await audit(req, {
      schoolId: school.id,
      action: 'SCHOOL_REGISTERED',
      entityType: 'School',
      entityId: school.id,
      metadata: { name: school.name, plan: school.subscriptionPlan, initialAdminEmail: normalizeEmail(body.admin.email) },
    });
    res.status(201).json({ school });
  }),
);

platformRouter.get(
  '/schools/:id',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const school = await prisma.school.findUnique({
      where: { id },
      include: {
        users: {
          where: { role: 'SCHOOL_ADMIN' },
          select: userPublicSelect,
          orderBy: { createdAt: 'asc' },
        },
        academicSessions: { orderBy: { startDate: 'desc' }, include: { terms: true } },
        _count: { select: { students: true, classes: true, subjects: true, teacherProfiles: true } },
      },
    });
    if (!school) throw new AppError(404, 'School not found', 'NOT_FOUND');
    const [parents, supportGrant] = await Promise.all([
      prisma.user.count({ where: { schoolId: id, role: 'PARENT' } }),
      prisma.supportAccessGrant.findFirst({
        where: { schoolId: id, platformAdminId: req.auth!.user.id, status: { in: ['PENDING', 'APPROVED'] } },
        orderBy: { createdAt: 'desc' },
        include: { approvedBy: { select: { firstName: true, lastName: true } } },
      }),
    ]);
    res.json({ school, counts: { ...school._count, parents, admins: school.users.length }, supportGrant });
  }),
);

platformRouter.patch(
  '/schools/:id',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const body = z
      .object({
        name: z.string().trim().min(2).max(160).optional(),
        email: z.string().email().optional(),
        phone: optionalText,
        address: optionalText,
        city: optionalText,
        country: z.string().trim().max(80).optional(),
        subscriptionPlan: z.enum(['starter', 'growth', 'enterprise']).optional(),
        subscriptionStatus: z.enum(['TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELLED']).optional(),
        subscriptionExpiresAt: z.string().datetime().nullable().optional(),
        status: z.enum(['PENDING', 'ACTIVE', 'SUSPENDED']).optional(),
        onboardingStep: z.number().int().min(0).max(10).optional(),
      })
      .parse(req.body);
    const existing = await prisma.school.findUnique({ where: { id } });
    if (!existing) throw new AppError(404, 'School not found', 'NOT_FOUND');
    const school = await prisma.school.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.email !== undefined ? { email: normalizeEmail(body.email) } : {}),
        ...(body.phone !== undefined ? { phone: body.phone } : {}),
        ...(body.address !== undefined ? { address: body.address } : {}),
        ...(body.city !== undefined ? { city: body.city } : {}),
        ...(body.country !== undefined ? { country: body.country } : {}),
        ...(body.subscriptionPlan !== undefined ? { subscriptionPlan: body.subscriptionPlan } : {}),
        ...(body.subscriptionStatus !== undefined ? { subscriptionStatus: body.subscriptionStatus } : {}),
        ...(body.subscriptionExpiresAt !== undefined ? { subscriptionExpiresAt: body.subscriptionExpiresAt ? new Date(body.subscriptionExpiresAt) : null } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.onboardingStep !== undefined ? { onboardingStep: body.onboardingStep } : {}),
      },
    });
    await audit(req, {
      schoolId: id,
      action: 'SCHOOL_UPDATED',
      entityType: 'School',
      entityId: id,
      metadata: { changed: Object.keys(body) },
    });
    res.json({ school });
  }),
);

platformRouter.post(
  '/schools/:id/admins',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const body = z
      .object({
        firstName: z.string().trim().min(1).max(80),
        lastName: z.string().trim().min(1).max(80),
        email: z.string().email(),
        password: z.string().min(8).max(128).optional(),
        phone: optionalText,
      })
      .parse(req.body);
    const school = await prisma.school.findUnique({ where: { id } });
    if (!school) throw new AppError(404, 'School not found', 'NOT_FOUND');
    const email = normalizeEmail(body.email);
    if (await prisma.user.findUnique({ where: { email } })) throw new AppError(409, 'Email is already in use', 'EMAIL_IN_USE');
    const temporaryPassword = body.password ?? `Thr-${randomToken(4)}!`;
    const user = await prisma.user.create({
      data: {
        schoolId: id,
        role: 'SCHOOL_ADMIN',
        email,
        passwordHash: await bcrypt.hash(temporaryPassword, config.bcryptRounds),
        firstName: body.firstName,
        lastName: body.lastName,
        phone: body.phone ?? null,
      },
      select: userPublicSelect,
    });
    await audit(req, {
      schoolId: id,
      action: 'SCHOOL_ADMIN_CREATED',
      entityType: 'User',
      entityId: user.id,
      metadata: { email },
    });
    res.status(201).json({ user, ...(body.password ? {} : { temporaryPassword }) });
  }),
);

platformRouter.get(
  '/audit-logs',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query);
    const action = String(req.query.action ?? '').trim();
    const schoolId = String(req.query.schoolId ?? '').trim();
    const where = {
      ...(action ? { action: { contains: action, mode: 'insensitive' as const } } : {}),
      ...(schoolId ? { schoolId } : {}),
    };
    const [data, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          actor: { select: { firstName: true, lastName: true, email: true } },
          school: { select: { name: true } },
        },
      }),
      prisma.auditLog.count({ where }),
    ]);
    res.json({ data, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  }),
);

platformRouter.get(
  '/support-requests',
  asyncHandler(async (req, res) => {
    const status = String(req.query.status ?? '').trim();
    const where = status && ['OPEN', 'IN_PROGRESS', 'RESOLVED'].includes(status) ? { status: status as 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' } : {};
    const data = await prisma.supportRequest.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        school: { select: { id: true, name: true } },
        createdBy: { select: { firstName: true, lastName: true, email: true, role: true } },
      },
    });
    res.json({ data });
  }),
);

platformRouter.patch(
  '/support-requests/:id',
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const body = z
      .object({
        status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED']).optional(),
        resolution: z.string().trim().max(4000).nullable().optional(),
      })
      .parse(req.body);
    const existing = await prisma.supportRequest.findUnique({ where: { id } });
    if (!existing) throw new AppError(404, 'Support request not found', 'NOT_FOUND');
    const updated = await prisma.supportRequest.update({
      where: { id },
      data: { ...(body.status ? { status: body.status } : {}), ...(body.resolution !== undefined ? { resolution: body.resolution } : {}) },
    });
    await audit(req, {
      schoolId: existing.schoolId,
      action: 'SUPPORT_REQUEST_UPDATED',
      entityType: 'SupportRequest',
      entityId: id,
      metadata: { status: updated.status },
    });
    res.json({ request: updated });
  }),
);

platformRouter.get(
  '/support-access',
  asyncHandler(async (req, res) => {
    const data = await prisma.supportAccessGrant.findMany({
      where: { platformAdminId: req.auth!.user.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        school: { select: { id: true, name: true, code: true } },
        approvedBy: { select: { firstName: true, lastName: true } },
      },
    });
    res.json({ data });
  }),
);

platformRouter.post(
  '/support-access',
  asyncHandler(async (req, res) => {
    const body = z
      .object({ schoolId: z.string().min(1), reason: z.string().trim().min(10).max(1000), hours: z.number().int().min(1).max(72).default(24) })
      .parse(req.body);
    const school = await prisma.school.findUnique({ where: { id: body.schoolId } });
    if (!school) throw new AppError(404, 'School not found', 'NOT_FOUND');
    const existing = await prisma.supportAccessGrant.findFirst({
      where: { schoolId: school.id, platformAdminId: req.auth!.user.id, status: { in: ['PENDING', 'APPROVED'] } },
    });
    if (existing && existing.status === 'PENDING') {
      throw new AppError(409, 'A support access request for this school is already waiting for approval', 'GRANT_PENDING');
    }
    if (existing && existing.status === 'APPROVED' && existing.expiresAt && existing.expiresAt > new Date()) {
      throw new AppError(409, 'You already have active support access for this school', 'GRANT_EXISTS');
    }
    const grant = await prisma.supportAccessGrant.create({
      data: { schoolId: school.id, platformAdminId: req.auth!.user.id, reason: body.reason, requestedHours: body.hours },
    });
    await audit(req, {
      schoolId: school.id,
      action: 'SUPPORT_ACCESS_REQUESTED',
      entityType: 'SupportAccessGrant',
      entityId: grant.id,
      metadata: { reason: body.reason, requestedHours: body.hours },
    });
    res.status(201).json({ grant });
  }),
);

platformRouter.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    const rows = await prisma.platformSetting.findMany();
    const settings: Record<string, unknown> = {
      supportEmail: 'support@thryve.agency',
      allowNewRegistrations: true,
      maintenanceMode: false,
    };
    for (const row of rows) settings[row.key] = row.value;
    res.json({ settings });
  }),
);

platformRouter.patch(
  '/settings',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        supportEmail: z.string().email().optional(),
        allowNewRegistrations: z.boolean().optional(),
        maintenanceMode: z.boolean().optional(),
        announcementBanner: z.string().max(300).optional(),
      })
      .parse(req.body);
    for (const [key, value] of Object.entries(body)) {
      if (value === undefined) continue;
      await prisma.platformSetting.upsert({
        where: { key },
        create: { key, value: value as any, updatedById: req.auth!.user.id },
        update: { value: value as any, updatedById: req.auth!.user.id },
      });
    }
    await audit(req, { action: 'PLATFORM_SETTINGS_UPDATED', entityType: 'PlatformSetting', metadata: { keys: Object.keys(body) } });
    res.json({ success: true });
  }),
);

platformRouter.get(
  '/health',
  asyncHandler(async (_req, res) => {
    const started = Date.now();
    let database = 'ok';
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      database = 'error';
    }
    const memory = process.memoryUsage();
    res.status(database === 'ok' ? 200 : 503).json({
      status: database === 'ok' ? 'healthy' : 'degraded',
      database,
      databaseLatencyMs: Date.now() - started,
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: Math.round(memory.rss / 1024 / 1024),
      nodeVersion: process.version,
      environment: config.nodeEnv,
      gatewayConfigured: Boolean(config.paymentGatewayProvider && config.paymentGatewaySecretKey),
      timestamp: new Date().toISOString(),
    });
  }),
);
