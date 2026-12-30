import { Router, type Request } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileTypeFromBuffer } from 'file-type';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { AppError, asyncHandler, parseId, parsePagination } from '../lib/errors.js';
import { audit, randomToken } from '../lib/services.js';
import { authenticate, csrfProtect, requireRoles, resolveTenant } from '../middleware/auth.js';
import { assertStudentAccess } from '../lib/access.js';

export const documentsRouter = Router();
documentsRouter.use(authenticate, csrfProtect, resolveTenant);

const adminOnly = requireRoles('SCHOOL_ADMIN');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

const ALLOWED = new Map([
  ['application/pdf', 'pdf'],
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
]);

function documentWhere(req: Request): any {
  const user = req.auth!.user;
  const schoolId = req.tenant!.schoolId;
  if (user.role === 'SCHOOL_ADMIN' || user.role === 'PLATFORM_ADMIN') return { schoolId };
  if (user.role === 'TEACHER') {
    return {
      schoolId,
      OR: [
        { uploadedById: user.id },
        { student: { class: { classTeacherId: user.id } } },
        { student: { class: { classSubjects: { some: { teacherId: user.id } } } } },
        { studentId: null, category: 'SCHOOL_NOTICE' },
      ],
    };
  }
  if (user.role === 'PARENT') {
    return { schoolId, OR: [{ student: { parentLinks: { some: { parentId: user.id } } } }, { studentId: null, category: 'SCHOOL_NOTICE' }] };
  }
  return { schoolId, OR: [{ student: { userId: user.id } }, { studentId: null, category: 'SCHOOL_NOTICE' }] };
}

async function canAccessDocument(req: Request, documentId: string) {
  const document = await prisma.document.findFirst({ where: { id: documentId, ...documentWhere(req) } });
  if (!document) throw new AppError(404, 'Document not found', 'NOT_FOUND');
  return document;
}

documentsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query);
    const studentId = String(req.query.studentId ?? '').trim();
    const category = String(req.query.category ?? '').trim();
    const search = String(req.query.search ?? '').trim();
    const base = documentWhere(req);
    const and: any[] = [base];
    if (studentId) and.push({ studentId });
    if (category) and.push({ category });
    if (search) and.push({ OR: [{ title: { contains: search, mode: 'insensitive' } }, { fileName: { contains: search, mode: 'insensitive' } }] });
    const where = { AND: and };
    const [data, total] = await Promise.all([
      prisma.document.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          title: true,
          category: true,
          fileName: true,
          mimeType: true,
          size: true,
          createdAt: true,
          student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true, class: { select: { name: true } } } },
          uploadedBy: { select: { firstName: true, lastName: true, role: true } },
        },
      }),
      prisma.document.count({ where }),
    ]);
    res.json({ data, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  }),
);

documentsRouter.post(
  '/',
  requireRoles('SCHOOL_ADMIN', 'TEACHER'),
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new AppError(400, 'Attach a file in the "file" field', 'FILE_REQUIRED');
    const body = z
      .object({
        title: z.string().trim().min(2).max(160),
        category: z.enum(['STUDENT_RECORD', 'REPORT_CARD', 'SCHOOL_NOTICE', 'ACADEMIC', 'OTHER']),
        studentId: z.string().nullable().optional(),
      })
      .parse(req.body);
    const schoolId = req.tenant!.schoolId;
    if (req.file.size > 5 * 1024 * 1024) throw new AppError(413, 'File must be 5 MB or smaller', 'FILE_TOO_LARGE');
    const type = await fileTypeFromBuffer(req.file.buffer);
    if (!type || !ALLOWED.has(type.mime)) {
      throw new AppError(400, 'File type is not allowed. Upload a PDF, JPEG, PNG, WebP or DOCX file.', 'INVALID_FILE_TYPE');
    }
    const needsStudent = ['STUDENT_RECORD', 'REPORT_CARD', 'ACADEMIC'].includes(body.category);
    if (needsStudent && !body.studentId) throw new AppError(400, 'Select a student for this document category', 'VALIDATION_ERROR');
    let studentId: string | null = null;
    if (body.studentId) {
      const student = await assertStudentAccess(req, body.studentId);
      studentId = student.id;
    }
    const dir = path.resolve(config.uploadDir, schoolId, 'documents');
    await fs.mkdir(dir, { recursive: true });
    const storedName = `${randomToken(16)}.${ALLOWED.get(type.mime)}`;
    await fs.writeFile(path.join(dir, storedName), req.file.buffer);
    const originalName = path.basename(req.file.originalname || `document.${ALLOWED.get(type.mime)}`).slice(0, 200);
    const document = await prisma.document.create({
      data: { schoolId, studentId, uploadedById: req.auth!.user.id, title: body.title, category: body.category, fileName: originalName, storedName, mimeType: type.mime, size: req.file.size },
      select: { id: true, title: true, category: true, fileName: true, mimeType: true, size: true, createdAt: true, studentId: true },
    });
    await audit(req, { action: 'DOCUMENT_UPLOADED', entityType: 'Document', entityId: document.id, metadata: { category: body.category, studentId, fileName: originalName, size: req.file.size, mimeType: type.mime } });
    res.status(201).json({ document });
  }),
);

documentsRouter.get(
  '/:id/download',
  asyncHandler(async (req, res) => {
    const document = await canAccessDocument(req, parseId(req.params.id));
    const filePath = path.resolve(config.uploadDir, req.tenant!.schoolId, 'documents', path.basename(document.storedName));
    const safeName = document.fileName.replace(/[^a-zA-Z0-9._ -]/g, '_');
    let data: Buffer;
    try {
      data = await fs.readFile(filePath);
    } catch {
      throw new AppError(404, 'Document file not found on disk', 'NOT_FOUND');
    }
    await audit(req, { action: 'DOCUMENT_DOWNLOADED', entityType: 'Document', entityId: document.id, metadata: { category: document.category } });
    res.status(200);
    res.setHeader('Content-Type', document.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Length', String(data.length));
    res.end(data);
  }),
);

documentsRouter.delete(
  '/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const document = await prisma.document.findFirst({ where: { id, schoolId: req.tenant!.schoolId } });
    if (!document) throw new AppError(404, 'Document not found', 'NOT_FOUND');
    await prisma.document.delete({ where: { id } });
    const filePath = path.resolve(config.uploadDir, req.tenant!.schoolId, 'documents', path.basename(document.storedName));
    await fs.unlink(filePath).catch(() => undefined);
    await audit(req, { action: 'DOCUMENT_DELETED', entityType: 'Document', entityId: id, metadata: { category: document.category, studentId: document.studentId } });
    res.json({ success: true });
  }),
);
