import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { prisma } from '../db.js';

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('hex');
}

export function safeEqualHex(a: string, b: string): boolean {
  try {
    const left = Buffer.from(a, 'hex');
    const right = Buffer.from(b, 'hex');
    return left.length === right.length && timingSafeEqual(left, right);
  } catch {
    return false;
  }
}

export function clientIp(req: Request): string | undefined {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') return forwarded.split(',')[0]?.trim();
  return req.ip;
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function toNumber(value: { toString(): string } | number): number {
  return typeof value === 'number' ? value : Number(value.toString());
}

export function dateOnly(value: Date | string): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error('Invalid date');
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function parseDateOnly(value: string, field = 'date'): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`${field} must use YYYY-MM-DD`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) throw new Error(`${field} is invalid`);
  return date;
}

export function timeToMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

export function isValidTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function receiptNumber(): string {
  const now = new Date();
  return `RCP-${now.getUTCFullYear()}-${randomBytes(5).toString('hex').toUpperCase()}`;
}

export interface GradeResult {
  grade: string;
  remark: string;
}

export interface GradeBand {
  min: number;
  grade: string;
  remark: string;
}

export const DEFAULT_GRADING_SCALE: GradeBand[] = [
  { min: 75, grade: 'A', remark: 'Excellent' },
  { min: 65, grade: 'B', remark: 'Very good' },
  { min: 55, grade: 'C', remark: 'Good' },
  { min: 45, grade: 'D', remark: 'Fair' },
  { min: 40, grade: 'E', remark: 'Pass' },
  { min: 0, grade: 'F', remark: 'Needs improvement' },
];

export function gradingScaleFromSettings(settings: unknown): GradeBand[] {
  const value = settings && typeof settings === 'object' ? (settings as Record<string, unknown>).gradingScale : undefined;
  if (!Array.isArray(value)) return DEFAULT_GRADING_SCALE;
  const bands = value
    .filter((band): band is Record<string, unknown> => !!band && typeof band === 'object')
    .map((band) => ({
      min: Number(band.min),
      grade: String(band.grade ?? ''),
      remark: String(band.remark ?? ''),
    }))
    .filter((band) => Number.isFinite(band.min) && band.grade)
    .sort((a, b) => b.min - a.min);
  return bands.length ? bands : DEFAULT_GRADING_SCALE;
}

export function calculateGrade(total: number, scale: GradeBand[]): GradeResult {
  const band = scale.find((item) => total >= item.min) ?? scale[scale.length - 1];
  return { grade: band.grade, remark: band.remark };
}

export async function audit(
  req: Request,
  input: {
    schoolId?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        schoolId: input.schoolId ?? req.tenant?.schoolId ?? req.auth?.user.schoolId ?? null,
        actorId: req.auth?.user.id ?? null,
        actorRole: req.auth?.user.role ?? 'SYSTEM',
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        metadata: (input.metadata ?? {}) as object,
        ip: clientIp(req) ?? null,
      },
    });
  } catch (error) {
    console.error('Audit log write failed', error instanceof Error ? error.message : error);
  }
}

export const userPublicSelect = {
  id: true,
  schoolId: true,
  role: true,
  email: true,
  firstName: true,
  lastName: true,
  phone: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
} as const;
