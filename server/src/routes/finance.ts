import { Router } from 'express';
import multer from 'multer';
import PDFDocument from 'pdfkit';
import { parse } from 'csv-parse/sync';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { AppError, asyncHandler, parseId, parsePagination } from '../lib/errors.js';
import { audit, dateOnly, parseDateOnly, receiptNumber, roundMoney, toNumber } from '../lib/services.js';
import { authenticate, csrfProtect, requireRoles, resolveTenant } from '../middleware/auth.js';
import { assertStudentAccess } from '../lib/access.js';

export const financeRouter = Router();
financeRouter.use(authenticate, csrfProtect, resolveTenant);

const adminOnly = requireRoles('SCHOOL_ADMIN');
const adminOrSupport = requireRoles('SCHOOL_ADMIN', 'PLATFORM_ADMIN');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } });
const METHODS = ['CASH', 'BANK_TRANSFER', 'POS', 'CHEQUE', 'OTHER'] as const;

function formatMoney(value: number, currency = 'NGN'): string {
  return `${currency} ${value.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

async function currencyFor(schoolId: string): Promise<string> {
  const school = await prisma.school.findUniqueOrThrow({ where: { id: schoolId }, select: { settings: true } });
  return String((school.settings as Record<string, unknown>).currency ?? 'NGN');
}

interface AllocationResult {
  studentFeeId: string;
  amount: number;
}

/** Allocate a payment to one fee or automatically to the oldest outstanding fees. Runs inside the caller's transaction. */
async function allocateToFees(tx: any, schoolId: string, studentId: string, amount: number, preferredFeeId?: string | null): Promise<AllocationResult[]> {
  const fees = await tx.studentFee.findMany({
    where: { schoolId, studentId },
    orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
    include: { allocations: { select: { amount: true } }, feeStructure: { select: { name: true } } },
  });
  const withBalance = fees.map((fee: any) => {
    const paid = fee.allocations.reduce((sum: number, a: any) => sum + toNumber(a.amount), 0);
    return { id: fee.id as string, name: fee.feeStructure.name as string, balance: roundMoney(toNumber(fee.amount) - paid) };
  });
  if (preferredFeeId) {
    const fee = withBalance.find((f: { id: string }) => f.id === preferredFeeId);
    if (!fee) throw new AppError(400, 'Selected fee does not belong to this student', 'INVALID_FEE');
    if (amount > fee.balance + 0.005) throw new AppError(422, `Amount exceeds the outstanding balance of ${fee.name} (${fee.balance.toFixed(2)})`, 'OVERPAYMENT');
    return [{ studentFeeId: fee.id, amount }];
  }
  const totalOutstanding = roundMoney(withBalance.reduce((sum: number, f: { balance: number }) => sum + Math.max(0, f.balance), 0));
  if (totalOutstanding <= 0) throw new AppError(422, 'This student has no outstanding fees to pay', 'NO_OUTSTANDING_FEES');
  if (amount > totalOutstanding + 0.005) throw new AppError(422, `Amount exceeds the total outstanding balance (${totalOutstanding.toFixed(2)})`, 'OVERPAYMENT');
  const allocations: AllocationResult[] = [];
  let remaining = roundMoney(amount);
  for (const fee of withBalance) {
    if (remaining <= 0) break;
    if (fee.balance <= 0) continue;
    const take = roundMoney(Math.min(fee.balance, remaining));
    allocations.push({ studentFeeId: fee.id, amount: take });
    remaining = roundMoney(remaining - take);
  }
  if (remaining > 0.005) throw new AppError(422, 'Payment could not be fully allocated to outstanding fees', 'ALLOCATION_FAILED');
  return allocations;
}

/* ------------------------------- Fee categories ------------------------------- */

financeRouter.get(
  '/categories',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const data = await prisma.feeCategory.findMany({
      where: { schoolId: req.tenant!.schoolId },
      orderBy: { name: 'asc' },
      include: { _count: { select: { structures: true } } },
    });
    res.json({ data });
  }),
);

financeRouter.post(
  '/categories',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = z.object({ name: z.string().trim().min(2).max(80), description: z.string().trim().max(300).nullable().optional() }).parse(req.body);
    const schoolId = req.tenant!.schoolId;
    if (await prisma.feeCategory.findFirst({ where: { schoolId, name: { equals: body.name, mode: 'insensitive' } } })) throw new AppError(409, 'A fee category with this name already exists', 'DUPLICATE');
    const category = await prisma.feeCategory.create({ data: { schoolId, name: body.name, description: body.description ?? null } });
    await audit(req, { action: 'FEE_CATEGORY_CREATED', entityType: 'FeeCategory', entityId: category.id, metadata: { name: category.name } });
    res.status(201).json({ category });
  }),
);

financeRouter.patch(
  '/categories/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const existing = await prisma.feeCategory.findFirst({ where: { id, schoolId: req.tenant!.schoolId } });
    if (!existing) throw new AppError(404, 'Fee category not found', 'NOT_FOUND');
    const body = z.object({ name: z.string().trim().min(2).max(80).optional(), description: z.string().trim().max(300).nullable().optional() }).parse(req.body);
    if (body.name) {
      const duplicate = await prisma.feeCategory.findFirst({ where: { schoolId: existing.schoolId, name: { equals: body.name, mode: 'insensitive' }, id: { not: id } } });
      if (duplicate) throw new AppError(409, 'A fee category with this name already exists', 'DUPLICATE');
    }
    const category = await prisma.feeCategory.update({ where: { id }, data: body });
    await audit(req, { action: 'FEE_CATEGORY_UPDATED', entityType: 'FeeCategory', entityId: id, metadata: { changed: Object.keys(body) } });
    res.json({ category });
  }),
);

financeRouter.delete(
  '/categories/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const existing = await prisma.feeCategory.findFirst({ where: { id, schoolId: req.tenant!.schoolId } });
    if (!existing) throw new AppError(404, 'Fee category not found', 'NOT_FOUND');
    const structures = await prisma.feeStructure.count({ where: { schoolId: existing.schoolId, categoryId: id } });
    if (structures) throw new AppError(409, 'This category has fee structures. Delete those structures first.', 'CATEGORY_IN_USE');
    await prisma.feeCategory.delete({ where: { id } });
    await audit(req, { action: 'FEE_CATEGORY_DELETED', entityType: 'FeeCategory', entityId: id });
    res.json({ success: true });
  }),
);

/* ------------------------------- Fee structures ------------------------------- */

const structureSchema = z.object({
  categoryId: z.string().min(1),
  classId: z.string().nullable().optional(),
  sessionId: z.string().min(1),
  termId: z.string().nullable().optional(),
  name: z.string().trim().min(2).max(120),
  amount: z.number().positive().max(999999999),
  dueDate: z.string(),
});

async function validateStructureRefs(schoolId: string, body: z.infer<typeof structureSchema>) {
  const [category, session, classroom, term] = await Promise.all([
    prisma.feeCategory.findFirst({ where: { id: body.categoryId, schoolId } }),
    prisma.academicSession.findFirst({ where: { id: body.sessionId, schoolId } }),
    body.classId ? prisma.classRoom.findFirst({ where: { id: body.classId, schoolId } }) : Promise.resolve(true),
    body.termId ? prisma.term.findFirst({ where: { id: body.termId, schoolId, sessionId: body.sessionId } }) : Promise.resolve(true),
  ]);
  if (!category) throw new AppError(400, 'Fee category is not valid for this school', 'VALIDATION_ERROR');
  if (!session) throw new AppError(400, 'Academic session is not valid for this school', 'VALIDATION_ERROR');
  if (!classroom) throw new AppError(400, 'Class is not valid for this school', 'VALIDATION_ERROR');
  if (!term) throw new AppError(400, 'Term must belong to the selected academic session', 'VALIDATION_ERROR');
  const dueDate = new Date(body.dueDate);
  if (Number.isNaN(dueDate.getTime())) throw new AppError(400, 'Due date is invalid', 'VALIDATION_ERROR');
  return dueDate;
}

financeRouter.get(
  '/structures',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const data = await prisma.feeStructure.findMany({
      where: { schoolId: req.tenant!.schoolId },
      orderBy: [{ dueDate: 'asc' }],
      include: {
        category: { select: { id: true, name: true } },
        class: { select: { id: true, name: true } },
        session: { select: { id: true, name: true } },
        term: { select: { id: true, name: true } },
        _count: { select: { studentFees: true } },
      },
    });
    res.json({ data });
  }),
);

financeRouter.post(
  '/structures',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = structureSchema.parse(req.body);
    const schoolId = req.tenant!.schoolId;
    const dueDate = await validateStructureRefs(schoolId, body);
    const structure = await prisma.feeStructure.create({
      data: { schoolId, categoryId: body.categoryId, classId: body.classId ?? null, sessionId: body.sessionId, termId: body.termId ?? null, name: body.name, amount: roundMoney(body.amount), dueDate },
      include: { category: true, class: true, session: true, term: true },
    });
    await audit(req, { action: 'FEE_STRUCTURE_CREATED', entityType: 'FeeStructure', entityId: structure.id, metadata: { name: structure.name, amount: body.amount } });
    res.status(201).json({ structure });
  }),
);

financeRouter.patch(
  '/structures/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const schoolId = req.tenant!.schoolId;
    const existing = await prisma.feeStructure.findFirst({ where: { id, schoolId }, include: { _count: { select: { studentFees: true } } } });
    if (!existing) throw new AppError(404, 'Fee structure not found', 'NOT_FOUND');
    const body = structureSchema.partial().parse(req.body);
    const assigned = existing._count.studentFees;
    if (assigned > 0 && (body.amount !== undefined || body.sessionId !== undefined || body.classId !== undefined || body.categoryId !== undefined || body.termId !== undefined || body.dueDate !== undefined)) {
      throw new AppError(409, 'This fee structure is already assigned to students. Only its name can be changed.', 'STRUCTURE_IN_USE');
    }
    const merged = { categoryId: body.categoryId ?? existing.categoryId, classId: body.classId !== undefined ? body.classId : existing.classId, sessionId: body.sessionId ?? existing.sessionId, termId: body.termId !== undefined ? body.termId : existing.termId, name: body.name ?? existing.name, amount: body.amount ?? toNumber(existing.amount), dueDate: body.dueDate ?? existing.dueDate.toISOString() };
    const dueDate = await validateStructureRefs(schoolId, merged);
    const structure = await prisma.feeStructure.update({
      where: { id },
      data: { ...merged, amount: roundMoney(merged.amount), dueDate, classId: merged.classId ?? null, termId: merged.termId ?? null },
      include: { category: true, class: true, session: true, term: true },
    });
    await audit(req, { action: 'FEE_STRUCTURE_UPDATED', entityType: 'FeeStructure', entityId: id, metadata: { changed: Object.keys(body) } });
    res.json({ structure });
  }),
);

financeRouter.delete(
  '/structures/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const schoolId = req.tenant!.schoolId;
    const existing = await prisma.feeStructure.findFirst({ where: { id, schoolId }, include: { _count: { select: { studentFees: true } } } });
    if (!existing) throw new AppError(404, 'Fee structure not found', 'NOT_FOUND');
    if (existing._count.studentFees > 0) throw new AppError(409, 'This fee structure has been assigned to students and cannot be deleted.', 'STRUCTURE_IN_USE');
    await prisma.feeStructure.delete({ where: { id } });
    await audit(req, { action: 'FEE_STRUCTURE_DELETED', entityType: 'FeeStructure', entityId: id });
    res.json({ success: true });
  }),
);

financeRouter.post(
  '/assign',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = z.object({ feeStructureId: z.string().min(1), classId: z.string().nullable().optional(), studentIds: z.array(z.string().min(1)).max(2000).optional() }).parse(req.body);
    const schoolId = req.tenant!.schoolId;
    const structure = await prisma.feeStructure.findFirst({ where: { id: body.feeStructureId, schoolId } });
    if (!structure) throw new AppError(404, 'Fee structure not found', 'NOT_FOUND');
    let students;
    if (body.studentIds?.length) {
      const ids = [...new Set(body.studentIds)];
      students = await prisma.student.findMany({ where: { schoolId, id: { in: ids }, status: 'ACTIVE' }, select: { id: true, classId: true } });
      if (students.length !== ids.length) throw new AppError(400, 'One or more selected students are not active students in this school', 'INVALID_STUDENT');
      if (structure.classId && students.some((s) => s.classId !== structure.classId)) throw new AppError(400, 'This fee structure is restricted to a specific class. Select students from that class only.', 'CLASS_MISMATCH');
    } else {
      const classId = body.classId ?? structure.classId;
      if (!classId) throw new AppError(400, 'Choose a class or specific students for this fee', 'VALIDATION_ERROR');
      if (structure.classId && structure.classId !== classId) throw new AppError(400, 'This fee structure is restricted to a different class', 'CLASS_MISMATCH');
      const classroom = await prisma.classRoom.findFirst({ where: { id: classId, schoolId } });
      if (!classroom) throw new AppError(404, 'Class not found', 'NOT_FOUND');
      students = await prisma.student.findMany({ where: { schoolId, classId, status: 'ACTIVE' }, select: { id: true, classId: true } });
    }
    if (!students.length) throw new AppError(400, 'There are no active students to assign this fee to', 'NO_STUDENTS');
    const result = await prisma.studentFee.createMany({
      data: students.map((s) => ({ schoolId, studentId: s.id, feeStructureId: structure.id, amount: structure.amount, dueDate: structure.dueDate })),
      skipDuplicates: true,
    });
    await audit(req, { action: 'FEES_ASSIGNED', entityType: 'FeeStructure', entityId: structure.id, metadata: { assigned: result.count, candidates: students.length } });
    res.status(201).json({ assigned: result.count, skipped: students.length - result.count, structure: { id: structure.id, name: structure.name, amount: toNumber(structure.amount) } });
  }),
);

/* ------------------------------- Student fees & summaries ------------------------------- */

financeRouter.get(
  '/student-fees',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination({ ...req.query, limit: req.query.limit ?? '50' });
    const schoolId = req.tenant!.schoolId;
    const studentId = String(req.query.studentId ?? '').trim();
    const classId = String(req.query.classId ?? '').trim();
    const state = String(req.query.state ?? '').trim();
    const fees = await prisma.studentFee.findMany({
      where: { schoolId, ...(studentId ? { studentId } : {}), ...(classId ? { student: { classId } } : {}) },
      orderBy: [{ dueDate: 'asc' }, { student: { lastName: 'asc' } }],
      include: {
        student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true, class: { select: { id: true, name: true } } } },
        feeStructure: { select: { id: true, name: true, category: { select: { name: true } }, session: { select: { name: true } } } },
        allocations: { select: { amount: true } },
      },
    });
    let mapped = fees.map((fee) => {
      const paid = roundMoney(fee.allocations.reduce((sum, a) => sum + toNumber(a.amount), 0));
      const amount = toNumber(fee.amount);
      const balance = roundMoney(Math.max(0, amount - paid));
      return {
        id: fee.id,
        student: fee.student,
        feeStructureId: fee.feeStructureId,
        name: fee.feeStructure.name,
        category: fee.feeStructure.category.name,
        session: fee.feeStructure.session.name,
        amount,
        paid,
        balance,
        dueDate: fee.dueDate,
        state: balance <= 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : fee.dueDate < new Date() ? 'OVERDUE' : 'UNPAID',
      };
    });
    if (['PAID', 'UNPAID', 'PARTIAL', 'OVERDUE', 'OUTSTANDING'].includes(state)) {
      mapped = mapped.filter((f) => (state === 'OUTSTANDING' ? f.balance > 0 : f.state === state));
    }
    const total = mapped.length;
    res.json({ data: mapped.slice(skip, skip + limit), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  }),
);

financeRouter.get(
  '/summary',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const schoolId = req.tenant!.schoolId;
    const now = new Date();
    const [fees, payments, recentPayments] = await Promise.all([
      prisma.studentFee.findMany({ where: { schoolId }, select: { amount: true, dueDate: true, allocations: { select: { amount: true } }, feeStructure: { select: { category: { select: { name: true } } } } } }),
      prisma.payment.findMany({ where: { schoolId, paidAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1)) } }, select: { paidAt: true, amount: true } }),
      prisma.payment.findMany({
        where: { schoolId },
        orderBy: { paidAt: 'desc' },
        take: 6,
        include: { student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true } } },
      }),
    ]);
    let billed = 0;
    let collected = 0;
    let outstanding = 0;
    let overdue = 0;
    const byCategory: Record<string, { billed: number; collected: number; outstanding: number }> = {};
    for (const fee of fees) {
      const amount = toNumber(fee.amount);
      const paid = fee.allocations.reduce((sum, a) => sum + toNumber(a.amount), 0);
      const balance = Math.max(0, amount - paid);
      billed += amount;
      collected += paid;
      outstanding += balance;
      if (fee.dueDate < now) overdue += balance;
      const category = fee.feeStructure.category.name;
      if (!byCategory[category]) byCategory[category] = { billed: 0, collected: 0, outstanding: 0 };
      byCategory[category].billed += amount;
      byCategory[category].collected += paid;
      byCategory[category].outstanding += balance;
    }
    const trend: { month: string; collected: number }[] = [];
    for (let i = 5; i >= 0; i -= 1) {
      const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i + 1, 1));
      trend.push({ month: start.toLocaleString('en', { month: 'short', timeZone: 'UTC' }), collected: roundMoney(payments.filter((p) => p.paidAt >= start && p.paidAt < end).reduce((a, p) => a + toNumber(p.amount), 0)) });
    }
    res.json({
      currency: await currencyFor(schoolId),
      totals: { billed: roundMoney(billed), collected: roundMoney(collected), outstanding: roundMoney(outstanding), overdue: roundMoney(overdue), collectionRate: billed ? Math.round((collected / billed) * 1000) / 10 : 0, paymentsCount: payments.length },
      byCategory: Object.entries(byCategory).map(([category, value]) => ({ category, billed: roundMoney(value.billed), collected: roundMoney(value.collected), outstanding: roundMoney(value.outstanding) })).sort((a, b) => b.outstanding - a.outstanding),
      trend,
      recentPayments,
      paymentGateway: { onlinePaymentsEnabled: false, providerConfigured: Boolean(config.paymentGatewayProvider && config.paymentGatewaySecretKey), note: 'Only payments recorded by school staff are stored. Online gateway processing is not enabled.' },
    });
  }),
);

financeRouter.get(
  '/reports/class',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const classId = String(req.query.classId ?? '').trim();
    const sessionId = String(req.query.sessionId ?? '').trim();
    if (!classId) throw new AppError(400, 'classId is required', 'VALIDATION_ERROR');
    const schoolId = req.tenant!.schoolId;
    const classroom = await prisma.classRoom.findFirst({ where: { id: classId, schoolId } });
    if (!classroom) throw new AppError(404, 'Class not found', 'NOT_FOUND');
    const students = await prisma.student.findMany({
      where: { schoolId, classId, status: 'ACTIVE' },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      select: { id: true, firstName: true, lastName: true, admissionNumber: true },
    });
    const fees = await prisma.studentFee.findMany({
      where: { schoolId, studentId: { in: students.map((s) => s.id) }, ...(sessionId ? { feeStructure: { sessionId } } : {}) },
      select: { studentId: true, amount: true, dueDate: true, allocations: { select: { amount: true } } },
    });
    const rows = students.map((student) => {
      const own = fees.filter((f) => f.studentId === student.id);
      const billed = roundMoney(own.reduce((a, f) => a + toNumber(f.amount), 0));
      const paid = roundMoney(own.reduce((a, f) => a + f.allocations.reduce((x, al) => x + toNumber(al.amount), 0), 0));
      const overdue = roundMoney(own.filter((f) => f.dueDate < new Date()).reduce((a, f) => a + Math.max(0, toNumber(f.amount) - f.allocations.reduce((x, al) => x + toNumber(al.amount), 0)), 0));
      return { ...student, billed, paid, balance: roundMoney(Math.max(0, billed - paid)), overdue };
    });
    res.json({
      class: { id: classroom.id, name: classroom.name },
      currency: await currencyFor(schoolId),
      totals: { billed: roundMoney(rows.reduce((a, r) => a + r.billed, 0)), paid: roundMoney(rows.reduce((a, r) => a + r.paid, 0)), balance: roundMoney(rows.reduce((a, r) => a + r.balance, 0)), overdue: roundMoney(rows.reduce((a, r) => a + r.overdue, 0)) },
      students: rows,
    });
  }),
);

/* Portal-accessible statement with explicit role handling. */
financeRouter.get(
  '/portal/statement/:studentId',
  requireRoles('SCHOOL_ADMIN', 'PLATFORM_ADMIN', 'PARENT', 'STUDENT'),
  asyncHandler(async (req, res) => {
    const student = await assertStudentAccess(req, parseId(req.params.studentId, 'studentId'));
    const schoolId = req.tenant!.schoolId;
    const [fees, payments] = await Promise.all([
      prisma.studentFee.findMany({
        where: { schoolId, studentId: student.id },
        orderBy: { dueDate: 'asc' },
        include: { feeStructure: { include: { category: { select: { name: true } }, session: { select: { name: true } } } }, allocations: { select: { amount: true, paymentId: true } } },
      }),
      prisma.payment.findMany({
        where: { schoolId, studentId: student.id },
        orderBy: { paidAt: 'desc' },
        take: 200,
        include: { allocations: { include: { studentFee: { include: { feeStructure: { select: { name: true } } } } } }, recordedBy: { select: { firstName: true, lastName: true } } },
      }),
    ]);
    const feeRows = fees.map((fee) => {
      const paid = roundMoney(fee.allocations.reduce((a, x) => a + toNumber(x.amount), 0));
      const amount = toNumber(fee.amount);
      return { id: fee.id, name: fee.feeStructure.name, category: fee.feeStructure.category.name, session: fee.feeStructure.session.name, amount, paid, balance: roundMoney(Math.max(0, amount - paid)), dueDate: fee.dueDate, state: amount - paid <= 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : fee.dueDate < new Date() ? 'OVERDUE' : 'UNPAID' };
    });
    res.json({
      student: { id: student.id, firstName: student.firstName, lastName: student.lastName, admissionNumber: student.admissionNumber },
      currency: await currencyFor(schoolId),
      totals: { billed: roundMoney(feeRows.reduce((a, f) => a + f.amount, 0)), paid: roundMoney(feeRows.reduce((a, f) => a + f.paid, 0)), balance: roundMoney(feeRows.reduce((a, f) => a + f.balance, 0)) },
      fees: feeRows,
      payments: payments.map((p) => ({
        id: p.id,
        receiptNumber: p.receiptNumber,
        amount: toNumber(p.amount),
        method: p.method,
        source: p.source,
        reference: p.reference,
        paidAt: p.paidAt,
        notes: p.notes,
        recordedBy: `${p.recordedBy.firstName} ${p.recordedBy.lastName}`,
        allocations: p.allocations.map((a) => ({ fee: a.studentFee.feeStructure.name, amount: toNumber(a.amount) })),
      })),
    });
  }),
);

/* ------------------------------- Payments ------------------------------- */

async function receiptPdf(payment: any, school: any, currency: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A5', margin: 36 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const navy = '#0E1F33';
    const primary = school.primaryColor || navy;
    doc.rect(0, 0, doc.page.width, 72).fill(primary);
    doc.rect(0, 72, doc.page.width, 4).fill('#C6F36B');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(16).text(school.name, 36, 20, { width: doc.page.width - 72 });
    doc.font('Helvetica').fontSize(8).fillColor('#DDE5EE').text([school.address, school.phone, school.email].filter(Boolean).join('  |  '), 36, 43, { width: doc.page.width - 72 });
    doc.fillColor(navy).font('Helvetica-Bold').fontSize(18).text('PAYMENT RECEIPT', 36, 96);
    doc.font('Helvetica').fontSize(9).fillColor('#536273').text(`Receipt No: ${payment.receiptNumber}`, 36, 122).text(`Date: ${new Date(payment.paidAt).toLocaleDateString('en-GB')}`, 36, 136).text(`Student: ${payment.student.firstName} ${payment.student.lastName} (${payment.student.admissionNumber})`, 36, 150).text(`Class: ${payment.student.class?.name ?? 'Unassigned'}`, 36, 164).text(`Payment method: ${payment.method.replace('_', ' ')}`, 36, 178);
    if (payment.reference) doc.text(`Reference: ${payment.reference}`, 36, 192);
    doc.roundedRect(36, 214, doc.page.width - 72, 58, 8).fillAndStroke('#F4F7F2', '#E1E7DE');
    doc.fillColor('#7A8796').font('Helvetica-Bold').fontSize(7).text('AMOUNT RECEIVED', 50, 226);
    doc.fillColor(navy).font('Helvetica-Bold').fontSize(22).text(formatMoney(toNumber(payment.amount), currency), 50, 240);
    let y = 292;
    doc.fillColor(navy).font('Helvetica-Bold').fontSize(9).text('Applied to', 36, y);
    y += 16;
    for (const allocation of payment.allocations) {
      doc.font('Helvetica').fontSize(9).fillColor('#536273').text(allocation.studentFee.feeStructure.name, 36, y, { width: doc.page.width - 160 });
      doc.text(formatMoney(toNumber(allocation.amount), currency), doc.page.width - 160, y, { width: 124, align: 'right' });
      y += 16;
    }
    doc.moveTo(36, y + 4).lineTo(doc.page.width - 36, y + 4).strokeColor('#DDE4DA').stroke();
    doc.font('Helvetica-Bold').fontSize(9).fillColor(navy).text(`Recorded by: ${payment.recordedBy.firstName} ${payment.recordedBy.lastName}`, 36, y + 14);
    doc.font('Helvetica').fontSize(7.5).fillColor('#7A8796').text('This receipt confirms a payment recorded by school staff. It was not processed through an online payment gateway.', 36, y + 32, { width: doc.page.width - 72 });
    doc.text('Generated by THRYVE School Management Platform', 36, doc.page.height - 46, { width: doc.page.width - 72, align: 'center' });
    doc.end();
  });
}

financeRouter.get(
  '/payments/export.csv',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const schoolId = req.tenant!.schoolId;
    const classId = String(req.query.classId ?? '').trim();
    const from = req.query.from ? parseDateOnly(String(req.query.from), 'from') : undefined;
    const to = req.query.to ? new Date(parseDateOnly(String(req.query.to), 'to').getTime() + 24 * 60 * 60 * 1000) : undefined;
    const payments = await prisma.payment.findMany({
      where: { schoolId, ...(from || to ? { paidAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } } : {}), ...(classId ? { student: { classId } } : {}) },
      orderBy: { paidAt: 'desc' },
      include: { student: { select: { firstName: true, lastName: true, admissionNumber: true, class: { select: { name: true } } } }, recordedBy: { select: { firstName: true, lastName: true } } },
    });
    const esc = (value: unknown) => {
      const text = value === null || value === undefined ? '' : String(value);
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines = ['receiptNumber,paidAt,admissionNumber,studentName,className,amount,currency,method,source,reference,recordedBy'];
    const currency = await currencyFor(schoolId);
    for (const p of payments) {
      lines.push([p.receiptNumber, p.paidAt.toISOString().slice(0, 10), p.student.admissionNumber, `${p.student.firstName} ${p.student.lastName}`, p.student.class?.name ?? '', toNumber(p.amount).toFixed(2), currency, p.method, p.source, p.reference ?? '', `${p.recordedBy.firstName} ${p.recordedBy.lastName}`].map(esc).join(','));
    }
    await audit(req, { action: 'PAYMENTS_EXPORTED', entityType: 'Payment', metadata: { count: payments.length } });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="thryve-payments-export.csv"');
    res.send(lines.join('\n'));
  }),
);

financeRouter.get(
  '/outstanding/export.csv',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const schoolId = req.tenant!.schoolId;
    const classId = String(req.query.classId ?? '').trim();
    const fees = await prisma.studentFee.findMany({
      where: { schoolId, ...(classId ? { student: { classId } } : {}) },
      orderBy: [{ student: { lastName: 'asc' } }, { dueDate: 'asc' }],
      include: { student: { select: { firstName: true, lastName: true, admissionNumber: true, class: { select: { name: true } } } }, feeStructure: { select: { name: true, category: { select: { name: true } } } }, allocations: { select: { amount: true } } },
    });
    const esc = (value: unknown) => {
      const text = value === null || value === undefined ? '' : String(value);
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines = ['admissionNumber,studentName,className,category,fee,amountPaid,balance,dueDate'];
    for (const f of fees) {
      const paid = f.allocations.reduce((a, x) => a + toNumber(x.amount), 0);
      const balance = roundMoney(Math.max(0, toNumber(f.amount) - paid));
      if (balance <= 0) continue;
      lines.push([f.student.admissionNumber, `${f.student.firstName} ${f.student.lastName}`, f.student.class?.name ?? '', f.feeStructure.category.name, f.feeStructure.name, paid.toFixed(2), balance.toFixed(2), f.dueDate.toISOString().slice(0, 10)].map(esc).join(','));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="thryve-outstanding-fees.csv"');
    res.send(lines.join('\n'));
  }),
);

financeRouter.get(
  '/payments/import/template',
  adminOnly,
  (_req, res) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="thryve-payment-import-template.csv"');
    res.send('admissionNumber,amount,method,reference,paidAt\nADM-2026-0001,50000,BANK_TRANSFER,TXN-10021,2026-09-12\nADM-2026-0002,20000,CASH,,2026-09-12');
  },
);

interface PaymentImportRow {
  row: number;
  admissionNumber: string;
  studentId: string;
  studentName: string;
  amount: number;
  method: (typeof METHODS)[number];
  reference: string | null;
  paidAt: Date;
}

function normalizeMethod(value: string): (typeof METHODS)[number] | null {
  const normalized = value.trim().toUpperCase().replace(/[\s-]+/g, '_');
  const aliases: Record<string, (typeof METHODS)[number]> = { BANK: 'BANK_TRANSFER', TRANSFER: 'BANK_TRANSFER', CARD: 'POS' };
  const candidate = aliases[normalized] ?? normalized;
  return (METHODS as readonly string[]).includes(candidate) ? (candidate as (typeof METHODS)[number]) : null;
}

async function validatePaymentCsv(buffer: Buffer, schoolId: string) {
  let rows: Record<string, string>[];
  try {
    rows = parse(buffer, { columns: (header: string[]) => header.map((h) => h.trim()), skip_empty_lines: true, trim: true, bom: true, relax_column_count: true }) as Record<string, string>[];
  } catch (error) {
    return { rows: [] as PaymentImportRow[], errors: [{ row: 0, field: 'file', message: `Could not read CSV: ${error instanceof Error ? error.message : 'invalid file'}` }], summary: { totalRows: 0, validRows: 0, invalidRows: 0, totalAmount: 0 } };
  }
  if (!rows.length) return { rows: [] as PaymentImportRow[], errors: [{ row: 0, field: 'file', message: 'The CSV has no data rows' }], summary: { totalRows: 0, validRows: 0, invalidRows: 0, totalAmount: 0 } };
  if (rows.length > 1000) return { rows: [] as PaymentImportRow[], errors: [{ row: 0, field: 'file', message: 'A single payment import can contain at most 1000 rows' }], summary: { totalRows: rows.length, validRows: 0, invalidRows: rows.length, totalAmount: 0 } };
  const missing = ['admissionNumber', 'amount', 'method'].filter((column) => !(column in rows[0]));
  if (missing.length) return { rows: [] as PaymentImportRow[], errors: [{ row: 1, field: 'header', message: `Missing required column(s): ${missing.join(', ')}` }], summary: { totalRows: rows.length, validRows: 0, invalidRows: rows.length, totalAmount: 0 } };

  const admissionNumbers = [...new Set(rows.map((r) => String(r.admissionNumber ?? '').trim().toUpperCase()).filter(Boolean))];
  const students = await prisma.student.findMany({ where: { schoolId, admissionNumber: { in: admissionNumbers } }, select: { id: true, admissionNumber: true, firstName: true, lastName: true } });
  const studentByAdmission = new Map(students.map((s) => [s.admissionNumber.toUpperCase(), s]));
  const fees = await prisma.studentFee.findMany({ where: { schoolId, studentId: { in: students.map((s) => s.id) } }, select: { studentId: true, amount: true, allocations: { select: { amount: true } } } });
  const outstanding = new Map<string, number>();
  for (const fee of fees) outstanding.set(fee.studentId, roundMoney((outstanding.get(fee.studentId) ?? 0) + Math.max(0, toNumber(fee.amount) - fee.allocations.reduce((a, x) => a + toNumber(x.amount), 0))));

  const errors: { row: number; field: string; message: string }[] = [];
  const valid: PaymentImportRow[] = [];
  const today = dateOnly(new Date());
  rows.forEach((source, index) => {
    const rowNumber = index + 2;
    const get = (key: string) => (typeof source[key] === 'string' ? source[key].trim() : '');
    const admissionNumber = get('admissionNumber').toUpperCase();
    const rowErrors: { row: number; field: string; message: string }[] = [];
    const student = admissionNumber ? studentByAdmission.get(admissionNumber) : undefined;
    if (!admissionNumber) rowErrors.push({ row: rowNumber, field: 'admissionNumber', message: 'Admission number is required' });
    else if (!student) rowErrors.push({ row: rowNumber, field: 'admissionNumber', message: `No student with admission number "${admissionNumber}" exists in this school` });
    const amount = Number(get('amount'));
    if (!Number.isFinite(amount) || amount <= 0) rowErrors.push({ row: rowNumber, field: 'amount', message: 'Amount must be a positive number' });
    const method = normalizeMethod(get('method'));
    if (!method) rowErrors.push({ row: rowNumber, field: 'method', message: `Method must be one of ${METHODS.join(', ')}` });
    let paidAt = today;
    const paidAtRaw = get('paidAt');
    if (paidAtRaw) {
      try {
        paidAt = parseDateOnly(paidAtRaw, 'paidAt');
        if (paidAt.getTime() > today.getTime()) rowErrors.push({ row: rowNumber, field: 'paidAt', message: 'Payment date cannot be in the future' });
      } catch {
        rowErrors.push({ row: rowNumber, field: 'paidAt', message: 'Payment date must use YYYY-MM-DD' });
      }
    }
    if (student && Number.isFinite(amount) && amount > 0) {
      const available = outstanding.get(student.id) ?? 0;
      if (amount > available + 0.005) rowErrors.push({ row: rowNumber, field: 'amount', message: `Amount exceeds this student's outstanding fees (${available.toFixed(2)})` });
      else outstanding.set(student.id, roundMoney(available - amount));
    }
    if (rowErrors.length) {
      errors.push(...rowErrors);
      return;
    }
    valid.push({ row: rowNumber, admissionNumber, studentId: student!.id, studentName: `${student!.firstName} ${student!.lastName}`, amount: roundMoney(amount), method: method!, reference: get('reference') || null, paidAt });
  });
  const invalidRows = new Set(errors.map((e) => e.row)).size;
  return { rows: valid, errors, summary: { totalRows: rows.length, validRows: valid.length, invalidRows, totalAmount: roundMoney(valid.reduce((a, r) => a + r.amount, 0)) } };
}

financeRouter.post(
  '/payments/import/preview',
  adminOnly,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new AppError(400, 'Attach a CSV file in the "file" field', 'FILE_REQUIRED');
    const result = await validatePaymentCsv(req.file.buffer, req.tenant!.schoolId);
    res.json({
      preview: result.rows.slice(0, 100).map((r) => ({ ...r, paidAt: r.paidAt.toISOString().slice(0, 10) })),
      errors: result.errors.slice(0, 300),
      summary: result.summary,
      canImport: result.errors.length === 0 && result.rows.length > 0,
    });
  }),
);

financeRouter.post(
  '/payments/import',
  adminOnly,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new AppError(400, 'Attach a CSV file in the "file" field', 'FILE_REQUIRED');
    const schoolId = req.tenant!.schoolId;
    const result = await validatePaymentCsv(req.file.buffer, schoolId);
    if (result.errors.length || !result.rows.length) {
      throw new AppError(422, 'Import stopped. Fix the listed errors and upload the file again. No payments were imported.', 'IMPORT_INVALID', { errors: result.errors.slice(0, 300), summary: result.summary });
    }
    const created = await prisma.$transaction(async (tx) => {
      let count = 0;
      for (const row of result.rows) {
        const allocations = await allocateToFees(tx, schoolId, row.studentId, row.amount);
        await tx.payment.create({
          data: {
            schoolId,
            studentId: row.studentId,
            amount: row.amount,
            method: row.method,
            source: 'RECORDED',
            reference: row.reference,
            receiptNumber: receiptNumber(),
            paidAt: row.paidAt,
            recordedById: req.auth!.user.id,
            notes: 'Imported from CSV',
            allocations: { create: allocations.map((a) => ({ schoolId, studentFeeId: a.studentFeeId, amount: a.amount })) },
          },
        });
        count += 1;
      }
      return count;
    });
    await audit(req, { action: 'PAYMENTS_IMPORTED', entityType: 'Payment', metadata: { imported: created, totalAmount: result.summary.totalAmount } });
    res.status(201).json({ imported: created, summary: result.summary });
  }),
);

financeRouter.post(
  '/payments/gateway/initiate',
  adminOnly,
  asyncHandler(async () => {
    if (!config.paymentGatewayProvider || !config.paymentGatewaySecretKey) {
      throw new AppError(501, 'Online payment processing is not enabled. No payment gateway is configured, so no online transaction was started. Record offline payments instead.', 'GATEWAY_NOT_CONFIGURED');
    }
    throw new AppError(501, 'A payment gateway credential is present, but no gateway adapter has been implemented for this provider yet.', 'GATEWAY_NOT_IMPLEMENTED');
  }),
);

financeRouter.post(
  '/payments',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        studentId: z.string().min(1),
        studentFeeId: z.string().nullable().optional(),
        amount: z.number().finite().positive().max(999999999),
        method: z.enum(METHODS),
        reference: z.string().trim().max(120).nullable().optional(),
        paidAt: z.string().datetime().optional(),
        notes: z.string().trim().max(500).nullable().optional(),
      })
      .parse(req.body);
    const schoolId = req.tenant!.schoolId;
    const student = await prisma.student.findFirst({ where: { id: body.studentId, schoolId } });
    if (!student) throw new AppError(404, 'Student not found in this school', 'NOT_FOUND');
    if (body.studentFeeId) {
      const fee = await prisma.studentFee.findFirst({ where: { id: body.studentFeeId, schoolId, studentId: student.id } });
      if (!fee) throw new AppError(400, 'Selected fee does not belong to this student', 'INVALID_FEE');
    }
    const amount = roundMoney(body.amount);
    const payment = await prisma.$transaction(async (tx) => {
      const allocations = await allocateToFees(tx, schoolId, student.id, amount, body.studentFeeId ?? null);
      return tx.payment.create({
        data: {
          schoolId,
          studentId: student.id,
          amount,
          method: body.method,
          source: 'RECORDED',
          reference: body.reference ?? null,
          receiptNumber: receiptNumber(),
          paidAt: body.paidAt ? new Date(body.paidAt) : new Date(),
          recordedById: req.auth!.user.id,
          notes: body.notes ?? null,
          allocations: { create: allocations.map((a) => ({ schoolId, studentFeeId: a.studentFeeId, amount: a.amount })) },
        },
        include: {
          student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true, class: { select: { name: true } } } },
          allocations: { include: { studentFee: { include: { feeStructure: { select: { name: true } } } } } },
          recordedBy: { select: { firstName: true, lastName: true } },
        },
      });
    });
    await audit(req, { action: 'PAYMENT_RECORDED', entityType: 'Payment', entityId: payment.id, metadata: { studentId: student.id, amount, method: body.method, receiptNumber: payment.receiptNumber, source: 'RECORDED' } });
    res.status(201).json({
      payment: {
        ...payment,
        amount: toNumber(payment.amount),
        allocations: payment.allocations.map((a) => ({ id: a.id, studentFeeId: a.studentFeeId, fee: a.studentFee.feeStructure.name, amount: toNumber(a.amount) })),
      },
    });
  }),
);

financeRouter.get(
  '/payments',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query);
    const schoolId = req.tenant!.schoolId;
    const studentId = String(req.query.studentId ?? '').trim();
    const classId = String(req.query.classId ?? '').trim();
    const where = { schoolId, ...(studentId ? { studentId } : {}), ...(classId ? { student: { classId } } : {}) };
    const [data, total] = await Promise.all([
      prisma.payment.findMany({
        where,
        orderBy: { paidAt: 'desc' },
        skip,
        take: limit,
        include: {
          student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true, class: { select: { name: true } } } },
          recordedBy: { select: { firstName: true, lastName: true } },
          allocations: { include: { studentFee: { include: { feeStructure: { select: { name: true } } } } } },
        },
      }),
      prisma.payment.count({ where }),
    ]);
    res.json({
      currency: await currencyFor(schoolId),
      data: data.map((p) => ({
        id: p.id,
        receiptNumber: p.receiptNumber,
        amount: toNumber(p.amount),
        method: p.method,
        source: p.source,
        reference: p.reference,
        paidAt: p.paidAt,
        notes: p.notes,
        student: p.student,
        recordedBy: `${p.recordedBy.firstName} ${p.recordedBy.lastName}`,
        allocations: p.allocations.map((a) => ({ fee: a.studentFee.feeStructure.name, amount: toNumber(a.amount) })),
      })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  }),
);

financeRouter.get(
  '/payments/:id/receipt.pdf',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const schoolId = req.tenant!.schoolId;
    const payment = await prisma.payment.findFirst({
      where: { id: parseId(req.params.id), schoolId },
      include: {
        student: { select: { firstName: true, lastName: true, admissionNumber: true, class: { select: { name: true } } } },
        recordedBy: { select: { firstName: true, lastName: true } },
        allocations: { include: { studentFee: { include: { feeStructure: { select: { name: true } } } } } },
      },
    });
    if (!payment) throw new AppError(404, 'Payment not found', 'NOT_FOUND');
    const school = await prisma.school.findUniqueOrThrow({ where: { id: schoolId } });
    const pdf = await receiptPdf(payment, school, String((school.settings as Record<string, unknown>).currency ?? 'NGN'));
    await audit(req, { action: 'RECEIPT_DOWNLOADED', entityType: 'Payment', entityId: payment.id });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="receipt-${payment.receiptNumber}.pdf"`);
    res.send(pdf);
  }),
);

financeRouter.get(
  '/payments/:id',
  adminOrSupport,
  asyncHandler(async (req, res) => {
    const payment = await prisma.payment.findFirst({
      where: { id: parseId(req.params.id), schoolId: req.tenant!.schoolId },
      include: {
        student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true, class: { select: { name: true } } } },
        recordedBy: { select: { firstName: true, lastName: true } },
        allocations: { include: { studentFee: { include: { feeStructure: { select: { name: true } } } } } },
      },
    });
    if (!payment) throw new AppError(404, 'Payment not found', 'NOT_FOUND');
    res.json({ payment: { ...payment, amount: toNumber(payment.amount), allocations: payment.allocations.map((a) => ({ id: a.id, fee: a.studentFee.feeStructure.name, amount: toNumber(a.amount) })) } });
  }),
);
