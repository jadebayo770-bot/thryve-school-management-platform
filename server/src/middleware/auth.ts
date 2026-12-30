import type { NextFunction, Request, Response } from 'express';
import { config, CSRF_COOKIE, SESSION_COOKIE } from '../config.js';
import { prisma } from '../db.js';
import { AppError } from '../lib/errors.js';
import { safeEqualHex, sha256 } from '../lib/services.js';
import type { Role } from '../generated/prisma/enums.js';

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = req.cookies?.[SESSION_COOKIE];
    if (typeof token !== 'string' || token.length < 32) {
      throw new AppError(401, 'Authentication required', 'UNAUTHENTICATED');
    }

    const session = await prisma.session.findUnique({
      where: { tokenHash: sha256(token) },
      include: {
        user: {
          select: {
            id: true,
            schoolId: true,
            role: true,
            email: true,
            firstName: true,
            lastName: true,
            phone: true,
            isActive: true,
          },
        },
      },
    });

    if (
      !session ||
      session.revokedAt ||
      session.expiresAt.getTime() <= Date.now() ||
      !session.user.isActive
    ) {
      throw new AppError(401, 'Session expired or invalid. Please sign in again.', 'SESSION_INVALID');
    }

    req.auth = {
      sessionId: session.id,
      sessionExpiresAt: session.expiresAt,
      csrfHash: session.csrfHash,
      user: session.user,
    };
    next();
  } catch (error) {
    next(error);
  }
}

export function csrfProtect(req: Request, _res: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (!req.auth) return next(new AppError(401, 'Authentication required', 'UNAUTHENTICATED'));
  const supplied = req.headers['x-csrf-token'];
  const cookieToken = req.cookies?.[CSRF_COOKIE];
  if (
    typeof supplied !== 'string' ||
    typeof cookieToken !== 'string' ||
    supplied !== cookieToken ||
    !safeEqualHex(sha256(supplied), req.auth.csrfHash)
  ) {
    return next(new AppError(403, 'Invalid or missing security token', 'CSRF_FAILED'));
  }
  next();
}

export function requireRoles(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) return next(new AppError(401, 'Authentication required', 'UNAUTHENTICATED'));
    if (!roles.includes(req.auth.user.role)) {
      return next(new AppError(403, 'You do not have permission to perform this action', 'FORBIDDEN'));
    }
    next();
  };
}

/**
 * Resolve the tenant on the server. A normal user's school always comes from
 * the authenticated database record. A platform administrator only gets a
 * tenant context through an approved, unexpired support-access grant.
 */
export async function resolveTenant(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.auth) throw new AppError(401, 'Authentication required', 'UNAUTHENTICATED');
    const user = req.auth.user;

    if (user.role === 'PLATFORM_ADMIN') {
      const grantId = req.headers['x-support-access-id'];
      if (typeof grantId !== 'string' || !grantId) {
        throw new AppError(
          403,
          'Platform administrators cannot open school records without approved support access',
          'SUPPORT_ACCESS_REQUIRED',
        );
      }
      const grant = await prisma.supportAccessGrant.findFirst({
        where: { id: grantId, platformAdminId: user.id },
        include: { school: { select: { id: true, status: true } } },
      });
      if (!grant || grant.status !== 'APPROVED') {
        throw new AppError(403, 'Support access is not approved', 'SUPPORT_ACCESS_DENIED');
      }
      if (!grant.expiresAt || grant.expiresAt.getTime() <= Date.now()) {
        if (grant.status === 'APPROVED') {
          await prisma.supportAccessGrant.update({ where: { id: grant.id }, data: { status: 'EXPIRED' } });
        }
        throw new AppError(403, 'Support access has expired', 'SUPPORT_ACCESS_EXPIRED');
      }
      req.tenant = { schoolId: grant.schoolId, supportAccessId: grant.id };
      await prisma.auditLog.create({
        data: {
          schoolId: grant.schoolId,
          actorId: user.id,
          actorRole: user.role,
          action: 'SUPPORT_ACCESS_USED',
          entityType: 'SupportAccessGrant',
          entityId: grant.id,
          metadata: { method: req.method, path: req.originalUrl.split('?')[0] },
        },
      });
      return next();
    }

    if (!user.schoolId) {
      throw new AppError(403, 'This account is not linked to a school', 'NO_SCHOOL');
    }
    const school = await prisma.school.findUnique({
      where: { id: user.schoolId },
      select: { id: true, status: true },
    });
    if (!school) throw new AppError(403, 'School not found', 'NO_SCHOOL');
    if (school.status !== 'ACTIVE') {
      throw new AppError(403, 'This school account is not active. Contact Thryve support.', 'SCHOOL_INACTIVE');
    }
    req.tenant = { schoolId: school.id };
    next();
  } catch (error) {
    next(error);
  }
}

export const cookieBase = {
  secure: config.cookieSecure,
  sameSite: 'none' as const,
  path: '/',
};
