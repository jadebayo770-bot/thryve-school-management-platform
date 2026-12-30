/**
 * Controlled development seed. Never run against production data.
 * Credentials come from environment variables with development-only defaults.
 */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/db.js';
import { defaultSchoolSettings, initialSessionDates } from '../src/lib/defaults.js';
import { calculateGrade, dateOnly, DEFAULT_GRADING_SCALE, receiptNumber, roundMoney } from '../src/lib/services.js';

if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PRODUCTION_SEED !== 'yes') {
  console.error('Refusing to seed demo data in production. Set ALLOW_PRODUCTION_SEED=yes only for a controlled staging database.');
  process.exit(1);
}

const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'Thryve#2026';
const PLATFORM_EMAIL = (process.env.PLATFORM_ADMIN_EMAIL ?? 'platform@thryve.test').toLowerCase();
const PLATFORM_PASSWORD = process.env.PLATFORM_ADMIN_PASSWORD ?? 'ThryvePlatform#2026';

const FIRST = ['Amara', 'Tobi', 'Zainab', 'Chinedu', 'Ifeoma', 'Samuel', 'Aisha', 'David', 'Ngozi', 'Emeka', 'Halima', 'Femi', 'Grace', 'Ibrahim', 'Chiamaka', 'Daniel', 'Blessing', 'Kelechi', 'Fatima', 'Obinna'];
const LAST = ['Okafor', 'Adeyemi', 'Bello', 'Nwosu', 'Eze', 'Balogun', 'Yusuf', 'Ojo', 'Okeke', 'Ali', 'Ogunleye', 'Danjuma', 'Umeh', 'Lawal', 'Ibrahim', 'Onyeka', 'Salami', 'Chukwu', 'Mohammed', 'Nnamdi'];

function addDays(days: number): Date {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

async function seed() {
  const demoHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const platformHash = await bcrypt.hash(PLATFORM_PASSWORD, 10);

  const platform = await prisma.user.upsert({
    where: { email: PLATFORM_EMAIL },
    create: { role: 'PLATFORM_ADMIN', email: PLATFORM_EMAIL, passwordHash: platformHash, firstName: 'Thryve', lastName: 'Platform Admin' },
    update: { passwordHash: platformHash, isActive: true },
  });

  const schools = [
    { name: 'Carisse Heritage Academy', slug: 'carisse-heritage-academy', code: 'THR-CAR01', email: 'hello@carisse.test', city: 'Lekki', address: '14 Heritage Way, Lekki Phase 1', adminFirst: 'Adaeze', adminLast: 'Nwankwo', adminEmail: 'admin@carisse.test', primary: '#123B5E', secondary: '#C6F36B' },
    { name: 'Christ Academy International School', slug: 'christ-academy-international', code: 'THR-CHR02', email: 'hello@christacademy.test', city: 'Abuja', address: '7 Unity Crescent, Maitama', adminFirst: 'Daniel', adminLast: 'Adeyinka', adminEmail: 'admin@christacademy.test', primary: '#243B2A', secondary: '#C6F36B' },
  ];

  for (const [schoolIndex, info] of schools.entries()) {
    const existing = await prisma.school.findUnique({ where: { slug: info.slug } });
    if (existing) {
      console.log(`Seed: ${info.name} already exists, skipping.`);
      continue;
    }
    const sessionDates = initialSessionDates();
    const session = await prisma.$transaction(async (tx) => {
      const school = await tx.school.create({
        data: {
          name: info.name, slug: info.slug, code: info.code, email: info.email, phone: '+234 800 555 0100', address: info.address, city: info.city, country: 'Nigeria',
          primaryColor: info.primary, secondaryColor: info.secondary, status: 'ACTIVE', subscriptionPlan: schoolIndex === 0 ? 'growth' : 'starter', subscriptionStatus: 'ACTIVE', subscriptionExpiresAt: addDays(180), onboardingStep: 6,
          settings: JSON.parse(JSON.stringify(defaultSchoolSettings)),
        },
      });

      const admin = await tx.user.create({
        data: { schoolId: school.id, role: 'SCHOOL_ADMIN', email: info.adminEmail, passwordHash: demoHash, firstName: info.adminFirst, lastName: info.adminLast, phone: '+234 803 000 0100' },
      });

      const academicSession = await tx.academicSession.create({
        data: {
          schoolId: school.id, name: sessionDates.name, startDate: sessionDates.startDate, endDate: sessionDates.endDate, isCurrent: true,
          terms: { create: sessionDates.terms.map((t) => ({ schoolId: school.id, name: t.name, startDate: t.startDate, endDate: t.endDate, isCurrent: t.isCurrent })) },
        },
        include: { terms: true },
      });
      const term = academicSession.terms.find((t) => t.isCurrent) ?? academicSession.terms[0];
      await tx.assessmentScheme.create({ data: { schoolId: school.id, sessionId: academicSession.id, caMax: 40, examMax: 60, caWeight: 40, examWeight: 60 } });

      // Teachers
      const teacherData = [
        { first: 'Ngozi', last: 'Obi', staffId: 'STF-001', spec: 'Mathematics and Science' },
        { first: 'Michael', last: 'Ade', staffId: 'STF-002', spec: 'English and Humanities' },
        { first: 'Ruth', last: 'Bassey', staffId: 'STF-003', spec: 'Computer Studies' },
      ];
      const teachers = [];
      for (const t of teacherData) {
        const user = await tx.user.create({
          data: { schoolId: school.id, role: 'TEACHER', email: `${t.staffId.toLowerCase()}@${schoolIndex === 0 ? 'carisse' : 'christacademy'}.test`, passwordHash: demoHash, firstName: t.first, lastName: t.last, phone: '+234 803 000 0200' },
        });
        await tx.teacherProfile.create({ data: { schoolId: school.id, userId: user.id, staffId: t.staffId, specialization: t.spec, qualification: 'B.Ed', employmentDate: addDays(-700) } });
        teachers.push(user);
      }

      // Subjects
      const subjectDefs = [
        { name: 'Mathematics', code: 'MTH' },
        { name: 'English Language', code: 'ENG' },
        { name: 'Basic Science', code: 'BSC' },
        { name: 'Civic Education', code: 'CIV' },
        { name: 'Computer Studies', code: 'CMP' },
      ];
      const subjects = [];
      for (const s of subjectDefs) subjects.push(await tx.subject.create({ data: { schoolId: school.id, ...s } }));

      // Classes
      const classDefs = [
        { name: 'JSS 1 A', level: 'JUNIOR_SECONDARY' as const, capacity: 30, teacher: 0 },
        { name: 'JSS 2 A', level: 'JUNIOR_SECONDARY' as const, capacity: 30, teacher: 1 },
        { name: 'SS 1 Science', level: 'SENIOR_SECONDARY' as const, capacity: 30, teacher: 2 },
      ];
      const classes = [];
      for (const c of classDefs) {
        classes.push(await tx.classRoom.create({ data: { schoolId: school.id, name: c.name, level: c.level, capacity: c.capacity, classTeacherId: teachers[c.teacher].id } }));
      }
      // Assign every subject to every class, alternating teachers.
      for (const [ci, classroom] of classes.entries()) {
        for (const [si, subject] of subjects.entries()) {
          await tx.classSubject.create({ data: { schoolId: school.id, classId: classroom.id, subjectId: subject.id, teacherId: teachers[(si + ci) % teachers.length].id } });
        }
      }

      // Students
      const students = [];
      for (let i = 0; i < 18; i += 1) {
        const classIndex = i % 3;
        const student = await tx.student.create({
          data: {
            schoolId: school.id, admissionNumber: `${info.code}-STU-${String(i + 1).padStart(3, '0')}`, firstName: FIRST[(i + schoolIndex * 3) % FIRST.length], lastName: LAST[(i + schoolIndex * 5) % LAST.length],
            gender: i % 2 === 0 ? 'Female' : 'Male', dateOfBirth: new Date(Date.UTC(2012 + (i % 4), (i * 2) % 12, 5 + (i % 20))), classId: classes[classIndex].id, status: 'ACTIVE',
            guardianName: `${FIRST[(i + 7) % FIRST.length]} ${LAST[(i + 3) % LAST.length]}`, guardianPhone: `+234 803 100 ${String(1000 + i)}`, email: i % 3 === 0 ? `student${i + 1}@${schoolIndex === 0 ? 'carisse' : 'christacademy'}.test` : null,
            address: `${i + 1} School Road, ${info.city}`, admissionDate: addDays(-120 - i),
          },
        });
        await tx.admissionRecord.create({ data: { schoolId: school.id, studentId: student.id, action: 'ADMISSION', toClassId: classes[classIndex].id, createdById: admin.id } });
        students.push(student);
      }

      // Student portal account for the first three students.
      for (let i = 0; i < 3; i += 1) {
        const user = await tx.user.create({
          data: { schoolId: school.id, role: 'STUDENT', email: `student${i + 1}@${schoolIndex === 0 ? 'carisse' : 'christacademy'}.test`, passwordHash: demoHash, firstName: students[i].firstName, lastName: students[i].lastName },
        });
        await tx.student.update({ where: { id: students[i].id }, data: { userId: user.id, email: user.email } });
      }

      // Parents linked to the first six students.
      for (let i = 0; i < 6; i += 1) {
        const parent = await tx.user.create({
          data: { schoolId: school.id, role: 'PARENT', email: `parent${i + 1}@${schoolIndex === 0 ? 'carisse' : 'christacademy'}.test`, passwordHash: demoHash, firstName: i === 0 ? 'Linda' : `Parent ${i + 1}`, lastName: students[i].lastName, phone: `+234 803 200 ${String(1000 + i)}` },
        });
        await tx.parentStudent.create({ data: { schoolId: school.id, parentId: parent.id, studentId: students[i].id, relationship: i % 2 === 0 ? 'Mother' : 'Father', isPrimary: true } });
        if (i === 0) {
          // Give the first parent two children so child switching can be tested.
          await tx.parentStudent.create({ data: { schoolId: school.id, parentId: parent.id, studentId: students[3].id, relationship: 'Mother', isPrimary: false } });
        }
      }

      // Attendance for the last ten weekdays.
      let recordedDays = 0;
      for (let d = 1; d <= 16 && recordedDays < 10; d += 1) {
        const date = dateOnly(addDays(-d));
        const dow = date.getUTCDay();
        if (dow === 0 || dow === 6) continue;
        recordedDays += 1;
        for (const [i, student] of students.entries()) {
          const marker = (i + d) % 11;
          const status = marker === 0 ? 'ABSENT' : marker === 3 ? 'LATE' : marker === 7 ? 'EXCUSED' : 'PRESENT';
          await tx.attendance.create({ data: { schoolId: school.id, studentId: student.id, classId: student.classId!, date, session: 'FULL_DAY', status, recordedById: teachers[i % 2].id } });
        }
      }

      // Results: two published subjects, one waiting for review.
      const resultPlan = [
        { subjectIndex: 0, published: true },
        { subjectIndex: 1, published: true },
        { subjectIndex: 2, published: false },
      ];
      for (const plan of resultPlan) {
        for (const [i, student] of students.entries()) {
          const ca = 22 + ((i * 7 + plan.subjectIndex * 5 + schoolIndex * 3) % 18);
          const exam = 32 + ((i * 11 + plan.subjectIndex * 7) % 27);
          const total = roundMoney((ca / 40) * 40 + (exam / 60) * 60);
          const grade = calculateGrade(total, DEFAULT_GRADING_SCALE);
          await tx.result.create({
            data: {
              schoolId: school.id, studentId: student.id, subjectId: subjects[plan.subjectIndex].id, classId: student.classId!, sessionId: academicSession.id, termId: term.id, caScore: ca, examScore: exam, total, grade: grade.grade, remark: grade.remark,
              status: plan.published ? 'PUBLISHED' : 'SUBMITTED', enteredById: teachers[plan.subjectIndex % 2].id, approvedById: plan.published ? admin.id : null, publishedAt: plan.published ? addDays(-2) : null,
            },
          });
        }
      }

      // Timetable: non-conflicting Monday and Wednesday periods.
      const dayPlans = [1, 3];
      for (const day of dayPlans) {
        for (let ci = 0; ci < classes.length; ci += 1) {
          for (let period = 0; period < 4; period += 1) {
            const subjectIndex = (ci + period + day) % 4;
            const teacher = teachers[(subjectIndex + ci) % teachers.length];
            const assignment = await tx.classSubject.findFirst({ where: { schoolId: school.id, classId: classes[ci].id, subjectId: subjects[subjectIndex].id } });
            // Make sure the scheduled teacher matches the class-subject assignment to keep the demo consistent.
            const effectiveTeacherId = assignment?.teacherId ?? teacher.id;
            const startHour = 8 + period;
            await tx.timetableSlot.create({
              data: { schoolId: school.id, classId: classes[ci].id, subjectId: subjects[subjectIndex].id, teacherId: effectiveTeacherId, sessionId: academicSession.id, dayOfWeek: day, startTime: `${String(startHour).padStart(2, '0')}:00`, endTime: `${String(startHour).padStart(2, '0')}:45`, room: `Room ${ci + 1}` },
            });
          }
        }
      }

      // Fees and payments
      const tuition = await tx.feeCategory.create({ data: { schoolId: school.id, name: 'Tuition', description: 'Termly tuition fee' } });
      const transport = await tx.feeCategory.create({ data: { schoolId: school.id, name: 'Transport', description: 'Optional school bus' } });
      const tuitionStructure = await tx.feeStructure.create({ data: { schoolId: school.id, categoryId: tuition.id, sessionId: academicSession.id, termId: term.id, name: `${term.name} Tuition`, amount: 150000, dueDate: addDays(14) } });
      const transportStructure = await tx.feeStructure.create({ data: { schoolId: school.id, categoryId: transport.id, classId: classes[0].id, sessionId: academicSession.id, termId: term.id, name: `${term.name} Transport`, amount: 30000, dueDate: addDays(7) } });
      for (const [i, student] of students.entries()) {
        await tx.studentFee.create({ data: { schoolId: school.id, studentId: student.id, feeStructureId: tuitionStructure.id, amount: tuitionStructure.amount, dueDate: tuitionStructure.dueDate } });
        if (student.classId === classes[0].id) {
          await tx.studentFee.create({ data: { schoolId: school.id, studentId: student.id, feeStructureId: transportStructure.id, amount: transportStructure.amount, dueDate: transportStructure.dueDate } });
        }
        const fees = await tx.studentFee.findMany({ where: { schoolId: school.id, studentId: student.id }, orderBy: { dueDate: 'asc' } });
        const payFraction = i < 7 ? 1 : i < 12 ? 0.4 : 0;
        if (payFraction > 0) {
          const amount = roundMoney(fees.reduce((sum, f) => sum + Number(f.amount), 0) * payFraction);
          let remaining = amount;
          const allocations = [];
          for (const fee of fees) {
            if (remaining <= 0) break;
            const take = roundMoney(Math.min(Number(fee.amount), remaining));
            allocations.push({ schoolId: school.id, studentFeeId: fee.id, amount: take });
            remaining = roundMoney(remaining - take);
          }
          await tx.payment.create({
            data: { schoolId: school.id, studentId: student.id, amount, method: i % 2 === 0 ? 'BANK_TRANSFER' : 'CASH', source: 'RECORDED', reference: i % 2 === 0 ? `TRF-${10000 + i}` : null, receiptNumber: receiptNumber(), paidAt: addDays(-(i % 6) - 1), recordedById: admin.id, notes: 'Demo payment recorded at the bursary', allocations: { create: allocations } },
          });
        }
      }

      // Announcements and events
      await tx.announcement.create({ data: { schoolId: school.id, title: 'Welcome to the new term', body: 'We are delighted to welcome every student and family back to school. Please review the term calendar and fee deadlines in your portal.', audience: 'ALL', createdById: admin.id } });
      const classAnnouncement = await tx.announcement.create({ data: { schoolId: school.id, title: 'JSS 1 A field trip consent', body: 'Our class will visit the science museum next month. Please return the signed consent form by Friday.', audience: 'CLASS', classId: classes[0].id, createdById: admin.id } });
      await tx.notification.createMany({ data: students.filter((s) => s.classId === classes[0].id && s.userId).map((s) => ({ schoolId: school.id, userId: s.userId!, title: classAnnouncement.title, body: classAnnouncement.body.slice(0, 500), type: 'ANNOUNCEMENT' })) });
      await tx.schoolEvent.createMany({
        data: [
          { schoolId: school.id, title: 'Parent-Teacher Meeting', description: 'Meet your child\'s teachers and review progress.', startDate: addDays(7), location: 'School Hall', createdById: admin.id },
          { schoolId: school.id, title: 'Inter-House Sports', description: 'Annual sports festival.', startDate: addDays(18), location: 'Sports Field', createdById: admin.id },
        ],
      });
      await tx.supportRequest.create({ data: { schoolId: school.id, createdById: admin.id, subject: 'Help with report card layout', message: 'We would like to confirm that our school logo and motto appear correctly on printed report cards.', priority: 'NORMAL' } });
      await tx.auditLog.create({ data: { schoolId: school.id, actorId: admin.id, actorRole: 'SCHOOL_ADMIN', action: 'DEMO_DATA_SEEDED', entityType: 'School', entityId: school.id, metadata: { source: 'development seed' } } });
      return school;
    });
    console.log(`Seed: created ${session.name} (${info.name})`);
  }

  console.log('\nDevelopment demo accounts (fictional data):');
  console.log(`  Platform admin : ${PLATFORM_EMAIL} / ${PLATFORM_PASSWORD}`);
  console.log(`  Carisse admin  : admin@carisse.test / ${DEMO_PASSWORD}`);
  console.log(`  Christ admin   : admin@christacademy.test / ${DEMO_PASSWORD}`);
  console.log(`  Teacher        : stf-001@carisse.test / ${DEMO_PASSWORD}`);
  console.log(`  Parent         : parent1@carisse.test / ${DEMO_PASSWORD}`);
  console.log(`  Student        : student1@carisse.test / ${DEMO_PASSWORD}`);
  console.log(`  Second school  : admin@christacademy.test / ${DEMO_PASSWORD}`);
  console.log(`  Platform admin id: ${platform.id}`);
}

seed()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
