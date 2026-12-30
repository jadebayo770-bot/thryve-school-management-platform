import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config, CSRF_COOKIE, SESSION_COOKIE } from '../config.js';
import { prisma } from '../db.js';
import { AppError, asyncHandler } from '../lib/errors.js';
import { audit, clientIp, normalizeEmail, randomToken, sha256 } from '../lib/services.js';
import { authenticate, cookieBase, csrfProtect } from '../middleware/auth.js';

export const authRouter = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many sign-in attempts. Try again later.' } },
});

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128)
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/[0-9]/, 'Password must contain a number');

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(128),
});

function publicUser(user: {
  id: string;
  schoolId: string | null;
  role: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
}) {
  return {
    id: user.id,
    schoolId: user.schoolId,
    role: user.role,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
  };
}

async function schoolSummary(schoolId: string | null) {
  if (!schoolId) return null;
  return prisma.school.findUnique({
    where: { id: schoolId },
    select: {
      id: true,
      name: true,
      slug: true,
      code: true,
      logoUrl: true,
      primaryColor: true,
      secondaryColor: true,
      status: true,
      settings: true,
    },
  });
}

authRouter.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const normalizedEmail = normalizeEmail(email);
    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });

    if (!user) {
      // Keep timing similar for unknown accounts.
      await bcrypt.compare(password, '$2b$11$C6UzMDM.H6dfI/f/IKcEeO7Xkq5fJ9B8p5x2XQ3w8fJ6K1w6hZ9nO');
      throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      throw new AppError(429, 'Account is temporarily locked after several failed attempts. Try again later.', 'ACCOUNT_LOCKED');
    }
    if (!user.isActive) {
      throw new AppError(403, 'This account has been deactivated. Contact your school administrator.', 'ACCOUNT_INACTIVE');
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      const attempts = user.failedLoginAttempts + 1;
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: attempts >= 5 ? 0 : attempts,
          lockedUntil: attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null,
        },
      });
      throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    if (user.schoolId) {
      const school = await prisma.school.findUnique({ where: { id: user.schoolId }, select: { status: true } });
      if (!school || school.status === 'SUSPENDED') {
        throw new AppError(403, 'This school account is suspended. Contact Thryve support.', 'SCHOOL_SUSPENDED');
      }
    }

    const token = randomToken(32);
    const csrfToken = randomToken(24);
    const expiresAt = new Date(Date.now() + config.sessionTtlMs);
    const session = await prisma.session.create({
      data: {
        userId: user.id,
        schoolId: user.schoolId,
        tokenHash: sha256(token),
        csrfHash: sha256(csrfToken),
        expiresAt,
        ip: clientIp(req) ?? null,
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 300) : null,
      },
    });
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    });

    req.auth = {
      sessionId: session.id,
      sessionExpiresAt: expiresAt,
      csrfHash: session.csrfHash,
      user: {
        id: user.id,
        schoolId: user.schoolId,
        role: user.role,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        phone: user.phone,
        isActive: user.isActive,
      },
    };
    await audit(req, { action: 'AUTH_LOGIN', entityType: 'Session', entityId: session.id });

    res.cookie(SESSION_COOKIE, token, { ...cookieBase, httpOnly: true, maxAge: config.sessionTtlMs });
    res.cookie(CSRF_COOKIE, csrfToken, { ...cookieBase, httpOnly: false, maxAge: config.sessionTtlMs });
    res.json({
      user: publicUser(user),
      school: await schoolSummary(user.schoolId),
      csrfToken,
      expiresAt,
    });
  }),
);

authRouter.post(
  '/logout',
  authenticate,
  csrfProtect,
  asyncHandler(async (req, res) => {
    await prisma.session.updateMany({
      where: { id: req.auth!.sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await audit(req, { action: 'AUTH_LOGOUT', entityType: 'Session', entityId: req.auth!.sessionId });
    res.clearCookie(SESSION_COOKIE, cookieBase);
    res.clearCookie(CSRF_COOKIE, cookieBase);
    res.json({ success: true });
  }),
);

authRouter.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    res.json({
      user: publicUser(req.auth!.user),
      school: await schoolSummary(req.auth!.user.schoolId),
      csrfToken: req.cookies?.[CSRF_COOKIE] ?? null,
      expiresAt: req.auth!.sessionExpiresAt,
    });
  }),
);

authRouter.post(
  '/forgot-password',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: normalizeEmail(email) } });
    let devToken: string | undefined;
    if (user && user.isActive) {
      await prisma.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      const token = randomToken(32);
      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          schoolId: user.schoolId,
          tokenHash: sha256(token),
          expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        },
      });
      if ((config.nodeEnv !== 'production' && config.exposeDevResetToken) || config.isTest) {
        devToken = token;
      } else {
        console.warn(
          'Password reset requested but no email provider is configured. Set EXPOSE_DEV_RESET_TOKEN only in development.',
        );
      }
    }
    res.json({
      message: 'If the account exists, a password reset link has been created.',
      ...(devToken ? { resetToken: devToken } : {}),
    });
  }),
);

authRouter.post(
  '/reset-password',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const { token, password } = z.object({ token: z.string().min(20), password: passwordSchema }).parse(req.body);
    const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!record || record.usedAt || record.expiresAt.getTime() <= Date.now()) {
      throw new AppError(400, 'This reset link is invalid or has expired', 'RESET_INVALID');
    }
    const passwordHash = await bcrypt.hash(password, config.bcryptRounds);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: record.userId },
        data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null },
      }),
      prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      prisma.session.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await prisma.auditLog.create({
      data: {
        schoolId: record.schoolId,
        actorId: record.userId,
        actorRole: 'USER',
        action: 'AUTH_PASSWORD_RESET',
        entityType: 'User',
        entityId: record.userId,
      },
    });
    res.json({ success: true, message: 'Password updated. You can now sign in.' });
  }),
);

authRouter.post(
  '/change-password',
  authenticate,
  csrfProtect,
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = z
      .object({ currentPassword: z.string().min(1), newPassword: passwordSchema })
      .parse(req.body);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.auth!.user.id } });
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      throw new AppError(400, 'Current password is incorrect', 'INVALID_PASSWORD');
    }
    const passwordHash = await bcrypt.hash(newPassword, config.bcryptRounds);
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { passwordHash } }),
      prisma.session.updateMany({
        where: { userId: user.id, revokedAt: null, id: { not: req.auth!.sessionId } },
        data: { revokedAt: new Date() },
      }),
    ]);
    await audit(req, { action: 'AUTH_PASSWORD_CHANGED', entityType: 'User', entityId: user.id });
    res.json({ success: true, message: 'Password changed. Other sessions were signed out.' });
  }),
);

authRouter.patch(
  '/profile',
  authenticate,
  csrfProtect,
  asyncHandler(async (req, res) => {
    const data = z
      .object({ firstName: z.string().min(1).max(80).optional(), lastName: z.string().min(1).max(80).optional(), phone: z.string().max(40).nullable().optional() })
      .parse(req.body);
    const updated = await prisma.user.update({
      where: { id: req.auth!.user.id },
      data,
      select: { id: true, email: true, firstName: true, lastName: true, phone: true, role: true, schoolId: true },
    });
    await audit(req, { action: 'PROFILE_UPDATED', entityType: 'User', entityId: updated.id });
    res.json({ user: updated });
  }),
);
