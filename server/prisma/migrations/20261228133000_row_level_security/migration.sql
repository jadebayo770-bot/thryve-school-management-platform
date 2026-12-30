-- Defense-in-depth tenant isolation with PostgreSQL Row-Level Security.
-- The application connects as the schema owner (postgres), which bypasses RLS
-- unless FORCE ROW LEVEL SECURITY is set. Application queries always filter by
-- schoolId. For a non-owner runtime role (thryve_app), these policies enforce the
-- tenant on every row. Such a role must set app.rls_bypass=on only for platform
-- administration, and app.current_school_id for normal tenant operations.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'thryve_app') THEN
    CREATE ROLE thryve_app NOLOGIN;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO thryve_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO thryve_app;

-- Tenant tables with a non-null "schoolId"
ALTER TABLE "AcademicSession" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_academic_session ON "AcademicSession" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "Term" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_term ON "Term" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "Subject" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_subject ON "Subject" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "ClassRoom" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_classroom ON "ClassRoom" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "ClassSubject" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_classsubject ON "ClassSubject" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "Student" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_student ON "Student" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "AdmissionRecord" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_admission_record ON "AdmissionRecord" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "ParentStudent" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_parent_student ON "ParentStudent" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "TeacherProfile" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_teacher_profile ON "TeacherProfile" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "Attendance" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_attendance ON "Attendance" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "AssessmentScheme" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_assessment_scheme ON "AssessmentScheme" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "Result" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_result ON "Result" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "ResultAudit" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_result_audit ON "ResultAudit" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "TimetableSlot" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_timetable_slot ON "TimetableSlot" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "Announcement" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_announcement ON "Announcement" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "Notification" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_notification ON "Notification" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "FeeCategory" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_fee_category ON "FeeCategory" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "FeeStructure" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_fee_structure ON "FeeStructure" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "StudentFee" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_student_fee ON "StudentFee" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "Payment" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_payment ON "Payment" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "PaymentAllocation" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_payment_allocation ON "PaymentAllocation" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "Document" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_document ON "Document" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "SchoolEvent" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_school_event ON "SchoolEvent" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "SupportAccessGrant" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_support_access ON "SupportAccessGrant" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "SupportRequest" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_support_request ON "SupportRequest" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "AuditLog" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_audit_log ON "AuditLog" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

-- Nullable-tenant identity tables. Platform rows (schoolId IS NULL) require an
-- explicit bypass. Normal tenant sessions are limited to their own school.
ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_user ON "User" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "Session" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_session ON "Session" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));

ALTER TABLE "PasswordResetToken" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_password_reset ON "PasswordResetToken" USING (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true)) WITH CHECK (current_setting('app.rls_bypass', true) = 'on' OR "schoolId" = current_setting('app.current_school_id', true));
