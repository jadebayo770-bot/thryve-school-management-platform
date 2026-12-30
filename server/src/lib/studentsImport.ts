import { parse } from 'csv-parse/sync';
import { prisma } from '../db.js';
import { randomToken } from './services.js';

export interface ImportRow {
  row: number;
  admissionNumber: string;
  firstName: string;
  lastName: string;
  middleName: string | null;
  gender: string | null;
  dateOfBirth: Date | null;
  className: string;
  classId: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  guardianName: string | null;
  guardianPhone: string | null;
}

export interface ImportError {
  row: number;
  field: string;
  message: string;
}

export const STUDENT_CSV_COLUMNS = [
  'admissionNumber',
  'firstName',
  'lastName',
  'middleName',
  'gender',
  'dateOfBirth',
  'className',
  'email',
  'phone',
  'address',
  'guardianName',
  'guardianPhone',
];

export function studentCsvTemplate(): string {
  return [
    STUDENT_CSV_COLUMNS.join(','),
    'ADM-2026-0001,Amara,Okafor,Chidinma,Female,2014-05-12,JSS 1 A,amara@example.com,08030000001,12 Palm Street,Linda Okafor,08030000002',
    'ADM-2026-0002,Tobi,Adeyemi,,Male,2014-09-03,JSS 1 A,,,5 Unity Close,Ade Adeyemi,08030000003',
  ].join('\n');
}

const MAX_ROWS = 2000;

export async function validateStudentCsv(buffer: Buffer, schoolId: string) {
  let raw: Record<string, string>[];
  try {
    raw = parse(buffer, {
      columns: (header: string[]) => header.map((h) => h.trim()),
      skip_empty_lines: true,
      trim: true,
      bom: true,
      relax_column_count: true,
    }) as Record<string, string>[];
  } catch (error) {
    return {
      rows: [] as ImportRow[],
      errors: [{ row: 0, field: 'file', message: `Could not read CSV: ${error instanceof Error ? error.message : 'invalid file'}` }],
      summary: { totalRows: 0, validRows: 0, invalidRows: 0, duplicateRows: 0, generatedAdmissionNumbers: 0 },
    };
  }

  const errors: ImportError[] = [];
  const rows: ImportRow[] = [];
  if (!raw.length) {
    errors.push({ row: 0, field: 'file', message: 'The CSV file has no data rows' });
    return { rows, errors, summary: { totalRows: 0, validRows: 0, invalidRows: 0, duplicateRows: 0, generatedAdmissionNumbers: 0 } };
  }
  if (raw.length > MAX_ROWS) {
    errors.push({ row: 0, field: 'file', message: `A single import can contain at most ${MAX_ROWS} rows` });
    return { rows, errors, summary: { totalRows: raw.length, validRows: 0, invalidRows: raw.length, duplicateRows: 0, generatedAdmissionNumbers: 0 } };
  }

  const missingHeaders = ['firstName', 'lastName', 'className'].filter((column) => !(column in raw[0]));
  if (missingHeaders.length) {
    errors.push({ row: 1, field: 'header', message: `Missing required column(s): ${missingHeaders.join(', ')}` });
    return { rows, errors, summary: { totalRows: raw.length, validRows: 0, invalidRows: raw.length, duplicateRows: 0, generatedAdmissionNumbers: 0 } };
  }

  const [classes, existing] = await Promise.all([
    prisma.classRoom.findMany({ where: { schoolId }, select: { id: true, name: true } }),
    prisma.student.findMany({ where: { schoolId }, select: { admissionNumber: true } }),
  ]);
  const classByName = new Map(classes.map((c) => [c.name.trim().toLowerCase(), c.id]));
  const seenAdmissionNumbers = new Set(existing.map((s) => s.admissionNumber.trim().toUpperCase()));
  let generatedAdmissionNumbers = 0;
  let duplicateRows = 0;

  raw.forEach((source, index) => {
    const rowNumber = index + 2;
    const get = (key: string): string => (typeof source[key] === 'string' ? source[key].trim() : '');
    const rowErrors: ImportError[] = [];
    const firstName = get('firstName');
    const lastName = get('lastName');
    const className = get('className');
    if (!firstName) rowErrors.push({ row: rowNumber, field: 'firstName', message: 'First name is required' });
    if (!lastName) rowErrors.push({ row: rowNumber, field: 'lastName', message: 'Last name is required' });
    if (firstName.length > 80) rowErrors.push({ row: rowNumber, field: 'firstName', message: 'First name is too long' });
    if (lastName.length > 80) rowErrors.push({ row: rowNumber, field: 'lastName', message: 'Last name is too long' });

    const classId = className ? classByName.get(className.toLowerCase()) ?? null : null;
    if (!className) rowErrors.push({ row: rowNumber, field: 'className', message: 'Class name is required' });
    else if (!classId) rowErrors.push({ row: rowNumber, field: 'className', message: `Class "${className}" does not exist in this school` });

    let admissionNumber = get('admissionNumber').toUpperCase();
    if (admissionNumber) {
      if (seenAdmissionNumbers.has(admissionNumber)) {
        duplicateRows += 1;
        rowErrors.push({ row: rowNumber, field: 'admissionNumber', message: `Admission number "${admissionNumber}" already exists or is repeated in this file` });
      }
      seenAdmissionNumbers.add(admissionNumber);
    } else {
      do {
        admissionNumber = `ADM-${new Date().getUTCFullYear()}-${randomToken(3).toUpperCase()}`;
      } while (seenAdmissionNumbers.has(admissionNumber));
      seenAdmissionNumbers.add(admissionNumber);
      generatedAdmissionNumbers += 1;
    }

    const genderRaw = get('gender');
    const gender = genderRaw ? genderRaw.charAt(0).toUpperCase() + genderRaw.slice(1).toLowerCase() : null;
    if (gender && !['Male', 'Female', 'Other'].includes(gender)) {
      rowErrors.push({ row: rowNumber, field: 'gender', message: 'Gender must be Male, Female or Other' });
    }

    let dateOfBirth: Date | null = null;
    const dob = get('dateOfBirth');
    if (dob) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(new Date(`${dob}T00:00:00.000Z`).getTime())) {
        rowErrors.push({ row: rowNumber, field: 'dateOfBirth', message: 'Date of birth must use YYYY-MM-DD' });
      } else {
        dateOfBirth = new Date(`${dob}T00:00:00.000Z`);
        if (dateOfBirth > new Date()) rowErrors.push({ row: rowNumber, field: 'dateOfBirth', message: 'Date of birth cannot be in the future' });
      }
    }

    const email = get('email') || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      rowErrors.push({ row: rowNumber, field: 'email', message: 'Email address is not valid' });
    }

    if (rowErrors.length) {
      errors.push(...rowErrors);
      return;
    }
    rows.push({
      row: rowNumber,
      admissionNumber,
      firstName,
      lastName,
      middleName: get('middleName') || null,
      gender,
      dateOfBirth,
      className,
      classId,
      email,
      phone: get('phone') || null,
      address: get('address') || null,
      guardianName: get('guardianName') || null,
      guardianPhone: get('guardianPhone') || null,
    });
  });

  const invalidRowSet = new Set(errors.map((e) => e.row));
  return {
    rows,
    errors,
    summary: {
      totalRows: raw.length,
      validRows: rows.length,
      invalidRows: invalidRowSet.size,
      duplicateRows,
      generatedAdmissionNumbers,
    },
  };
}
