import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileTypeFromBuffer } from 'file-type';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { AppError, asyncHandler, parseId, parsePagination } from '../lib/errors.js';
import { audit, dateOnly, normalizeEmail, randomToken, roundMoney, toNumber, userPublicSelect } from '../lib/services.js';
import { authenticate, csrfProtect, requireRoles, resolveTenant } from '../middleware/auth.js';
import { assertStudentAccess } from '../lib/access.js';
import { STUDENT_CSV_COLUMNS, studentCsvTemplate, validateStudentCsv } from '../lib/studentsImport.js';

export const studentsRouter = Router();
studentsRouter.use(authenticate, csrfProtect, resolveTenant);

const adminOnly = requireRoles('SCHOOL_ADMIN');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024 } });

function optionalDate(value: string | null | undefined, field: string): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new AppError(400, `${field} must use YYYY-MM-DD`, 'VALIDATION_ERROR');
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) throw new AppError(400, `${field} is invalid`, 'VALIDATION_ERROR');
  return date;
}

const studentBody = {
  admissionNumber: z.string().trim().min(2).max(40).optional(),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  middleName: z.string().trim().max(80).nullable().optional(),
  dateOfBirth: z.string().nullable().optional(),
  gender: z.enum(['Male', 'Female', 'Other']).nullable().optional(),
  email: z.string().email().nullable().optional().or(z.literal('')),
  phone: z.string().trim().max(40).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  guardianName: z.string().trim().max(160).nullable().optional(),
  guardianPhone: z.string().trim().max(40).nullable().optional(),
  classId: z.string().nullable().optional(),
  status: z.enum(['ACTIVE', 'GRADUATED', 'TRANSFERRED', 'ARCHIVED']).optional(),
  admissionDate: z.string().optional(),
};

studentsRouter.get(
  '/import/template',
  adminOnly,
  (_req, res) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="thryve-student-import-template.csv"');
    res.send(studentCsvTemplate());
  },
);

studentsRouter.post(
  '/import/preview',
  adminOnly,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new AppError(400, 'Attach a CSV file in the "file" field', 'FILE_REQUIRED');
    const result = await validateStudentCsv(req.file.buffer, req.tenant!.schoolId);
    res.json({
      columns: STUDENT_CSV_COLUMNS,
      preview: result.rows.slice(0, 100).map((row) => ({
        ...row,
        dateOfBirth: row.dateOfBirth ? row.dateOfBirth.toISOString().slice(0, 10) : null,
      })),
      errors: result.errors.slice(0, 300),
      summary: result.summary,
      canImport: result.errors.length === 0 && result.rows.length > 0,
    });
  }),
);

studentsRouter.post(
  '/import',
  adminOnly,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new AppError(400, 'Attach a CSV file in the "file" field', 'FILE_REQUIRED');
    const schoolId = req.tenant!.schoolId;
    const result = await validateStudentCsv(req.file.buffer, schoolId);
    if (result.errors.length || !result.rows.length) {
      throw new AppError(422, 'Import stopped. Fix the listed errors and upload the file again. No students were imported.', 'IMPORT_INVALID', {
        errors: result.errors.slice(0, 300),
        summary: result.summary,
      });
    }
    const admissionNumbers = result.rows.map((row) => row.admissionNumber);
    await prisma.$transaction(async (tx) => {
      await tx.student.createMany({
        data: result.rows.map((row) => ({
          schoolId,
          admissionNumber: row.admissionNumber,
          firstName: row.firstName,
          lastName: row.lastName,
          middleName: row.middleName,
          gender: row.gender,
          dateOfBirth: row.dateOfBirth,
          email: row.email ? normalizeEmail(row.email) : null,
          phone: row.phone,
          address: row.address,
          guardianName: row.guardianName,
          guardianPhone: row.guardianPhone,
          classId: row.classId,
          status: 'ACTIVE' as const,
          admissionDate: dateOnly(new Date()),
        })),
      });
      const created = await tx.student.findMany({
        where: { schoolId, admissionNumber: { in: admissionNumbers } },
        select: { id: true, classId: true },
      });
      await tx.admissionRecord.createMany({
        data: created.map((student) => ({
          schoolId,
          studentId: student.id,
          action: 'ADMISSION',
          toClassId: student.classId,
          note: 'Bulk CSV import',
          createdById: req.auth!.user.id,
        })),
      });
    });
    await audit(req, {
      action: 'STUDENTS_IMPORTED',
      entityType: 'Student',
      metadata: { imported: result.rows.length, generatedAdmissionNumbers: result.summary.generatedAdmissionNumbers },
    });
    res.status(201).json({ imported: result.rows.length, summary: result.summary });
  }),
);

studentsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query);
    const user = req.auth!.user;
    const schoolId = req.tenant!.schoolId;
    const search = String(req.query.search ?? '').trim();
    const classId = String(req.query.classId ?? '').trim();
    const status = String(req.query.status ?? '').trim();

    const and: Record<string, unknown>[] = [{ schoolId }];
    if (search) {
      and.push({
        OR: [
          { firstName: { contains: search, mode: 'insensitive' } },
          { lastName: { contains: search, mode: 'insensitive' } },
          { admissionNumber: { contains: search, mode: 'insensitive' } },
        ],
      });
    }
    if (classId) and.push({ classId });
    if (status && ['ACTIVE', 'GRADUATED', 'TRANSFERRED', 'ARCHIVED'].includes(status)) and.push({ status });
    if (user.role === 'PARENT') and.push({ parentLinks: { some: { parentId: user.id } } });
    else if (user.role === 'STUDENT') and.push({ userId: user.id });
    else if (user.role === 'TEACHER') {
      and.push({
        OR: [
          { class: { classTeacherId: user.id } },
          { class: { classSubjects: { some: { teacherId: user.id } } } },
        ],
      });
    }

    const where = { AND: and };
    const [data, total] = await Promise.all([
      prisma.student.findMany({
        where,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        skip,
        take: limit,
        select: {
          id: true,
          admissionNumber: true,
          firstName: true,
          lastName: true,
          middleName: true,
          gender: true,
          dateOfBirth: true,
          status: true,
          photoFileName: true,
          guardianName: true,
          guardianPhone: true,
          email: true,
          phone: true,
          createdAt: true,
          class: { select: { id: true, name: true, level: true } },
          _count: { select: { parentLinks: true, documents: true } },
        },
      }),
      prisma.student.count({ where }),
    ]);
    res.json({
      data: data.map(({ photoFileName, ...student }) => ({ ...student, hasPhoto: Boolean(photoFileName) })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  }),
);

studentsRouter.post(
  '/',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = z.object(studentBody).parse(req.body);
    const schoolId = req.tenant!.schoolId;
    if (body.classId) {
      const classroom = await prisma.classRoom.findFirst({ where: { id: body.classId, schoolId } });
      if (!classroom) throw new AppError(400, 'Selected class does not exist in this school', 'VALIDATION_ERROR');
      const count = await prisma.student.count({ where: { schoolId, classId: body.classId, status: 'ACTIVE' } });
      if (count >= classroom.capacity) throw new AppError(409, 'Selected class is full', 'CLASS_FULL');
    }
    let admissionNumber = body.admissionNumber?.toUpperCase();
    if (admissionNumber) {
      if (await prisma.student.findFirst({ where: { schoolId, admissionNumber } })) {
        throw new AppError(409, 'Admission number already exists in this school', 'DUPLICATE');
      }
    } else {
      do {
        admissionNumber = `ADM-${new Date().getUTCFullYear()}-${randomToken(3).toUpperCase()}`;
      } while (await prisma.student.findFirst({ where: { schoolId, admissionNumber } }));
    }
    const student = await prisma.$transaction(async (tx) => {
      const created = await tx.student.create({
        data: {
          schoolId,
          admissionNumber: admissionNumber!,
          firstName: body.firstName,
          lastName: body.lastName,
          middleName: body.middleName ?? null,
          dateOfBirth: optionalDate(body.dateOfBirth, 'dateOfBirth') ?? null,
          gender: body.gender ?? null,
          email: body.email ? normalizeEmail(body.email) : null,
          phone: body.phone ?? null,
          address: body.address ?? null,
          guardianName: body.guardianName ?? null,
          guardianPhone: body.guardianPhone ?? null,
          classId: body.classId ?? null,
          status: body.status ?? 'ACTIVE',
          admissionDate: body.admissionDate ? new Date(body.admissionDate) : dateOnly(new Date()),
        },
        include: { class: true },
      });
      await tx.admissionRecord.create({
        data: { schoolId, studentId: created.id, action: 'ADMISSION', toClassId: created.classId, createdById: req.auth!.user.id },
      });
      return created;
    });
    await audit(req, { action: 'STUDENT_CREATED', entityType: 'Student', entityId: student.id, metadata: { admissionNumber: student.admissionNumber } });
    res.status(201).json({ student });
  }),
);

studentsRouter.post(
  '/promote',
  adminOnly,
  asyncHandler(async (req, res) => {
    const body = z.object({ studentIds: z.array(z.string().min(1)).min(1).max(500), toClassId: z.string().min(1), note: z.string().max(300).optional() }).parse(req.body);
    const schoolId = req.tenant!.schoolId;
    const target = await prisma.classRoom.findFirst({ where: { id: body.toClassId, schoolId } });
    if (!target) throw new AppError(400, 'Destination class not found in this school', 'VALIDATION_ERROR');
    const ids = [...new Set(body.studentIds)];
    const students = await prisma.student.findMany({ where: { schoolId, id: { in: ids } } });
    if (students.length !== ids.length) throw new AppError(404, 'One or more students were not found in this school', 'NOT_FOUND');
    const activeAlready = await prisma.student.count({ where: { schoolId, classId: target.id, status: 'ACTIVE', id: { notIn: ids } } });
    const incomingActive = students.filter((s) => s.status === 'ACTIVE' && s.classId !== target.id).length;
    if (activeAlready + incomingActive > target.capacity) throw new AppError(409, `Destination class capacity is ${target.capacity}. Reduce the selection or raise the capacity.`, 'CLASS_FULL');

    await prisma.$transaction(async (tx) => {
      await tx.student.updateMany({ where: { schoolId, id: { in: ids } }, data: { classId: target.id } });
      await tx.admissionRecord.createMany({
        data: students.map((student) => ({
          schoolId,
          studentId: student.id,
          action: 'PROMOTION',
          fromClassId: student.classId,
          toClassId: target.id,
          note: body.note ?? null,
          createdById: req.auth!.user.id,
        })),
      });
    });
    await audit(req, { action: 'STUDENTS_PROMOTED', entityType: 'ClassRoom', entityId: target.id, metadata: { count: ids.length, toClass: target.name } });
    res.json({ promoted: ids.length, toClass: { id: target.id, name: target.name } });
  }),
);

studentsRouter.post(
  '/:id/photo',
  adminOnly,
  upload.single('photo'),
  asyncHandler(async (req, res) => {
    const student = await assertStudentAccess(req, parseId(req.params.id));
    if (!req.file) throw new AppError(400, 'Attach an image in the "photo" field', 'FILE_REQUIRED');
    const type = await fileTypeFromBuffer(req.file.buffer);
    if (!type || !['image/jpeg', 'image/png', 'image/webp'].includes(type.mime)) {
      throw new AppError(400, 'Photo must be a JPEG, PNG or WebP image', 'INVALID_FILE_TYPE');
    }
    if (req.file.size > 2 * 1024 * 1024) throw new AppError(400, 'Photo must be 2 MB or smaller', 'FILE_TOO_LARGE');
    const dir = path.resolve(config.uploadDir, req.tenant!.schoolId, 'photos');
    await fs.mkdir(dir, { recursive: true });
    const storedName = `${randomToken(12)}.${type.ext}`;
    await fs.writeFile(path.join(dir, storedName), req.file.buffer);
    if (student.photoFileName) {
      await fs.unlink(path.join(dir, path.basename(student.photoFileName))).catch(() => undefined);
    }
    await prisma.student.update({ where: { id: student.id }, data: { photoFileName: storedName } });
    await audit(req, { action: 'STUDENT_PHOTO_UPDATED', entityType: 'Student', entityId: student.id });
    res.json({ success: true, hasPhoto: true });
  }),
);

studentsRouter.get(
  '/:id/photo',
  asyncHandler(async (req, res) => {
    const student = await assertStudentAccess(req, parseId(req.params.id));
    if (!student.photoFileName) throw new AppError(404, 'No photo on file', 'NOT_FOUND');
    const fileName = path.basename(student.photoFileName);
    const filePath = path.resolve(config.uploadDir, req.tenant!.schoolId, 'photos', fileName);
    const ext = path.extname(fileName).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, max-age=60');
    res.sendFile(filePath, (error) => {
      if (error && !res.headersSent) res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Photo file not found' } });
    });
  }),
);

studentsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const student = await assertStudentAccess(req, parseId(req.params.id));
    const role = req.auth!.user.role;
    const [full, attendance, fees, records] = await Promise.all([
      prisma.student.findUniqueOrThrow({
        where: { id: student.id },
        include: {
          class: { select: { id: true, name: true, level: true, capacity: true } },
          parentLinks: { include: { parent: { select: userPublicSelect } } },
          user: { select: { id: true, email: true, isActive: true } },
        },
      }),
      prisma.attendance.findMany({ where: { schoolId: req.tenant!.schoolId, studentId: student.id }, orderBy: { date: 'desc' }, take: 120, select: { status: true, date: true, session: true } }),
      role === 'SCHOOL_ADMIN' || role === 'PARENT' || role === 'PLATFORM_ADMIN'
        ? prisma.studentFee.findMany({
            where: { schoolId: req.tenant!.schoolId, studentId: student.id },
            orderBy: { dueDate: 'asc' },
            include: { feeStructure: { include: { category: { select: { name: true } }, session: { select: { name: true } } } }, allocations: { select: { amount: true } } },
          })
        : Promise.resolve([]),
      prisma.admissionRecord.findMany({ where: { schoolId: req.tenant!.schoolId, studentId: student.id }, orderBy: { createdAt: 'desc' }, include: { createdBy: { select: { firstName: true, lastName: true } } } }),
    ]);
    const attendanceSummary = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 };
    for (const item of attendance) attendanceSummary[item.status] += 1;
    const totalAttendance = attendance.length;
    const { photoFileName, ...rest } = full;
    res.json({
      student: {
        ...rest,
        hasPhoto: Boolean(photoFileName),
        attendanceSummary: {
          ...attendanceSummary,
          total: totalAttendance,
          rate: totalAttendance ? Math.round(((attendanceSummary.PRESENT + attendanceSummary.LATE) / totalAttendance) * 1000) / 10 : 0,
        },
        fees: fees.map((fee) => {
          const paid = fee.allocations.reduce((a, allocation) => a + toNumber(allocation.amount), 0);
          return {
            id: fee.id,
            amount: toNumber(fee.amount),
            paid: roundMoney(paid),
            balance: roundMoney(Math.max(0, toNumber(fee.amount) - paid)),
            dueDate: fee.dueDate,
            feeStructureId: fee.feeStructureId,
            name: fee.feeStructure.name,
            category: fee.feeStructure.category.name,
            session: fee.feeStructure.session.name,
          };
        }),
        feeTotals: {
          billed: roundMoney(fees.reduce((a, f) => a + toNumber(f.amount), 0)),
          paid: roundMoney(fees.reduce((a, f) => a + f.allocations.reduce((b, x) => b + toNumber(x.amount), 0), 0)),
        },
        admissionHistory: records,
      },
    });
  }),
);

studentsRouter.patch(
  '/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const existing = await assertStudentAccess(req, parseId(req.params.id));
    const body = z.object(studentBody).partial().parse(req.body);
    const schoolId = req.tenant!.schoolId;
    if (body.classId) {
      const classroom = await prisma.classRoom.findFirst({ where: { id: body.classId, schoolId } });
      if (!classroom) throw new AppError(400, 'Selected class does not exist in this school', 'VALIDATION_ERROR');
      if (body.classId !== existing.classId) {
        const count = await prisma.student.count({ where: { schoolId, classId: body.classId, status: 'ACTIVE', id: { not: existing.id } } });
        if (count >= classroom.capacity) throw new AppError(409, 'Selected class is full', 'CLASS_FULL');
      }
    }
    if (body.admissionNumber) {
      const duplicate = await prisma.student.findFirst({ where: { schoolId, admissionNumber: body.admissionNumber.toUpperCase(), id: { not: existing.id } } });
      if (duplicate) throw new AppError(409, 'Admission number already exists in this school', 'DUPLICATE');
    }
    const data = {
      ...(body.admissionNumber !== undefined ? { admissionNumber: body.admissionNumber.toUpperCase() } : {}),
      ...(body.firstName !== undefined ? { firstName: body.firstName } : {}),
      ...(body.lastName !== undefined ? { lastName: body.lastName } : {}),
      ...(body.middleName !== undefined ? { middleName: body.middleName } : {}),
      ...(body.dateOfBirth !== undefined ? { dateOfBirth: optionalDate(body.dateOfBirth, 'dateOfBirth') } : {}),
      ...(body.gender !== undefined ? { gender: body.gender } : {}),
      ...(body.email !== undefined ? { email: body.email ? normalizeEmail(body.email) : null } : {}),
      ...(body.phone !== undefined ? { phone: body.phone } : {}),
      ...(body.address !== undefined ? { address: body.address } : {}),
      ...(body.guardianName !== undefined ? { guardianName: body.guardianName } : {}),
      ...(body.guardianPhone !== undefined ? { guardianPhone: body.guardianPhone } : {}),
      ...(body.classId !== undefined ? { classId: body.classId } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.admissionDate !== undefined ? { admissionDate: new Date(body.admissionDate) } : {}),
    };
    const student = await prisma.$transaction(async (tx) => {
      const updated = await tx.student.update({ where: { id: existing.id }, data, include: { class: true } });
      if (body.classId !== undefined && body.classId !== existing.classId) {
        await tx.admissionRecord.create({
          data: { schoolId, studentId: existing.id, action: 'CLASS_CHANGE', fromClassId: existing.classId, toClassId: body.classId, createdById: req.auth!.user.id },
        });
      }
      return updated;
    });
    await audit(req, { action: 'STUDENT_UPDATED', entityType: 'Student', entityId: student.id, metadata: { changed: Object.keys(body) } });
    res.json({ student });
  }),
);

studentsRouter.post(
  '/:id/status',
  adminOnly,
  asyncHandler(async (req, res) => {
    const existing = await assertStudentAccess(req, parseId(req.params.id));
    const body = z.object({ status: z.enum(['ACTIVE', 'GRADUATED', 'TRANSFERRED', 'ARCHIVED']), note: z.string().max(400).optional() }).parse(req.body);
    const student = await prisma.$transaction(async (tx) => {
      const updated = await tx.student.update({ where: { id: existing.id }, data: { status: body.status } });
      await tx.admissionRecord.create({
        data: {
          schoolId: req.tenant!.schoolId,
          studentId: existing.id,
          action: body.status === 'GRADUATED' ? 'GRADUATION' : body.status === 'TRANSFERRED' ? 'TRANSFER' : body.status === 'ARCHIVED' ? 'ARCHIVE' : 'STATUS_CHANGE',
          fromClassId: existing.classId,
          note: body.note ?? null,
          createdById: req.auth!.user.id,
        },
      });
      return updated;
    });
    await audit(req, { action: 'STUDENT_STATUS_CHANGED', entityType: 'Student', entityId: student.id, metadata: { from: existing.status, to: body.status } });
    res.json({ student });
  }),
);

studentsRouter.post(
  '/:id/parents',
  adminOnly,
  asyncHandler(async (req, res) => {
    const student = await assertStudentAccess(req, parseId(req.params.id));
    const body = z.object({ parentId: z.string().min(1), relationship: z.string().trim().min(2).max(40).default('Guardian'), isPrimary: z.boolean().default(false) }).parse(req.body);
    const parent = await prisma.user.findFirst({ where: { id: body.parentId, schoolId: req.tenant!.schoolId, role: 'PARENT' } });
    if (!parent) throw new AppError(404, 'Parent account not found in this school', 'NOT_FOUND');
    const link = await prisma.$transaction(async (tx) => {
      if (body.isPrimary) await tx.parentStudent.updateMany({ where: { studentId: student.id, isPrimary: true }, data: { isPrimary: false } });
      return tx.parentStudent.upsert({
        where: { parentId_studentId: { parentId: parent.id, studentId: student.id } },
        create: { schoolId: req.tenant!.schoolId, parentId: parent.id, studentId: student.id, relationship: body.relationship, isPrimary: body.isPrimary },
        update: { relationship: body.relationship, isPrimary: body.isPrimary },
        include: { parent: { select: userPublicSelect } },
      });
    });
    await audit(req, { action: 'STUDENT_PARENT_LINKED', entityType: 'Student', entityId: student.id, metadata: { parentId: parent.id } });
    res.status(201).json({ link });
  }),
);

studentsRouter.delete(
  '/:id/parents/:parentId',
  adminOnly,
  asyncHandler(async (req, res) => {
    const student = await assertStudentAccess(req, parseId(req.params.id));
    const parentId = parseId(req.params.parentId, 'parentId');
    const deleted = await prisma.parentStudent.deleteMany({ where: { schoolId: req.tenant!.schoolId, studentId: student.id, parentId } });
    if (!deleted.count) throw new AppError(404, 'Parent link not found', 'NOT_FOUND');
    await audit(req, { action: 'STUDENT_PARENT_UNLINKED', entityType: 'Student', entityId: student.id, metadata: { parentId } });
    res.json({ success: true });
  }),
);
