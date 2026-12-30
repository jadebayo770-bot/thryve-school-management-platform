import type { Request } from 'express';
import { prisma } from '../db.js';
import { AppError } from './errors.js';

function isAdmin(req: Request): boolean {
  return req.auth!.user.role === 'SCHOOL_ADMIN' || req.auth!.user.role === 'PLATFORM_ADMIN';
}

export async function assertStudentAccess(req: Request, studentId: string) {
  const user = req.auth!.user;
  const schoolId = req.tenant!.schoolId;
  let student = null;

  if (isAdmin(req)) {
    student = await prisma.student.findFirst({ where: { id: studentId, schoolId } });
  } else if (user.role === 'PARENT') {
    student = await prisma.student.findFirst({
      where: { id: studentId, schoolId, parentLinks: { some: { parentId: user.id } } },
    });
  } else if (user.role === 'STUDENT') {
    student = await prisma.student.findFirst({ where: { id: studentId, schoolId, userId: user.id } });
  } else if (user.role === 'TEACHER') {
    student = await prisma.student.findFirst({
      where: {
        id: studentId,
        schoolId,
        classId: { not: null },
        OR: [
          { class: { classTeacherId: user.id } },
          { class: { classSubjects: { some: { teacherId: user.id } } } },
        ],
      },
    });
  }

  if (!student) throw new AppError(404, 'Student not found', 'NOT_FOUND');
  return student;
}

/**
 * Class visibility: administrators and support see all classes in the tenant.
 * Teachers see classes they teach or lead. Parents and students see classes
 * linked to their own children or their own record.
 */
export async function assertClassAccess(req: Request, classId: string) {
  const user = req.auth!.user;
  const schoolId = req.tenant!.schoolId;
  let classroom = null;

  if (isAdmin(req)) {
    classroom = await prisma.classRoom.findFirst({ where: { id: classId, schoolId } });
  } else if (user.role === 'TEACHER') {
    classroom = await prisma.classRoom.findFirst({
      where: {
        id: classId,
        schoolId,
        OR: [{ classTeacherId: user.id }, { classSubjects: { some: { teacherId: user.id } } }],
      },
    });
  } else if (user.role === 'PARENT') {
    classroom = await prisma.classRoom.findFirst({
      where: { id: classId, schoolId, students: { some: { parentLinks: { some: { parentId: user.id } } } } },
    });
  } else if (user.role === 'STUDENT') {
    classroom = await prisma.classRoom.findFirst({ where: { id: classId, schoolId, students: { some: { userId: user.id } } } });
  }

  if (!classroom) throw new AppError(404, 'Class not found', 'NOT_FOUND');
  return classroom;
}

export async function assertTeachingClass(req: Request, classId: string) {
  const user = req.auth!.user;
  const schoolId = req.tenant!.schoolId;
  if (isAdmin(req)) {
    const classroom = await prisma.classRoom.findFirst({ where: { id: classId, schoolId } });
    if (!classroom) throw new AppError(404, 'Class not found', 'NOT_FOUND');
    return classroom;
  }
  if (user.role !== 'TEACHER') throw new AppError(403, 'Only teachers and administrators can do this', 'FORBIDDEN');
  const classroom = await prisma.classRoom.findFirst({
    where: {
      id: classId,
      schoolId,
      OR: [{ classTeacherId: user.id }, { classSubjects: { some: { teacherId: user.id } } }],
    },
  });
  if (!classroom) throw new AppError(404, 'Class not found', 'NOT_FOUND');
  return classroom;
}

/**
 * A teacher may enter results for a subject only when that subject is assigned
 * to them for the class. Administrators may manage every subject.
 */
export async function assertResultEntryAccess(req: Request, classId: string, subjectId: string) {
  const user = req.auth!.user;
  const schoolId = req.tenant!.schoolId;
  const [classroom, subject] = await Promise.all([
    prisma.classRoom.findFirst({ where: { id: classId, schoolId } }),
    prisma.subject.findFirst({ where: { id: subjectId, schoolId } }),
  ]);
  if (!classroom || !subject) throw new AppError(404, 'Class or subject not found', 'NOT_FOUND');
  if (isAdmin(req)) return { classroom, subject };

  if (user.role === 'TEACHER') {
    const assignment = await prisma.classSubject.findFirst({ where: { schoolId, classId, subjectId, teacherId: user.id } });
    if (!assignment) throw new AppError(404, 'Subject assignment not found', 'NOT_FOUND');
    return { classroom, subject };
  }
  throw new AppError(403, 'You do not have permission to enter results', 'FORBIDDEN');
}

export async function getTeacherClassIds(userId: string, schoolId: string): Promise<string[]> {
  const classes = await prisma.classRoom.findMany({
    where: {
      schoolId,
      OR: [{ classTeacherId: userId }, { classSubjects: { some: { teacherId: userId } } }],
    },
    select: { id: true },
  });
  return classes.map((c) => c.id);
}
