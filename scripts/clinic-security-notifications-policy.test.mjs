import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

async function source(path) {
  return readFile(fileURLToPath(new URL(path, import.meta.url)), "utf8");
}

const baseMigration = await source("../supabase/migrations/20261204002000_clinic_security_login_alerts.sql");
const reportMigration = await source("../supabase/migrations/20261204002100_clinic_security_owner_reports.sql");
const enroll = await source("../supabase/functions/clinic-pin-enroll/index.ts");
const inbox = await source("../supabase/functions/clinic-security-notifications/index.ts");
const ownerUi = await source("../src/components/clinic/social.tsx");
const adminUi = await source("../src/components/clinic/admin.tsx");

test("failed PIN attempts create private security alerts and audit records transactionally", () => {
  assert.match(baseMigration, /create table if not exists public\.mc_clinic_security_notifications/);
  assert.match(reportMigration, /mc_clinic_record_pin_failure_with_alert/);
  assert.match(reportMigration, /drop constraint if exists mc_clinic_pin_security_audit_action_check/);
  assert.match(reportMigration, /\x27pin_verification_failed\x27/);
  // Preserve audit actions introduced by the earlier device-enrollment migration.
  assert.match(reportMigration, /'device_enrolled'/);
  assert.match(reportMigration, /'pin_enrollment_completed'/);
  assert.match(reportMigration, /mc_clinic_record_pin_failure\(p_clinic_id\)/);
  assert.match(reportMigration, /insert into public\.mc_clinic_pin_security_audit/);
  assert.match(reportMigration, /insert into public\.mc_clinic_security_notifications/);
  assert.match(reportMigration, /grant execute on function public\.mc_clinic_record_pin_failure_with_alert[\s\S]*to service_role/);
});

test("attempted contact is retained with verification status for authorised admin investigation", () => {
  assert.match(enroll, /const getAttemptedContact = async/);
  assert.match(enroll, /p_attempted_phone: attemptedContact\.phone/);
  assert.match(enroll, /p_attempted_phone_verified: attemptedContact\.verified/);
  assert.match(enroll, /from\("user_profiles"\)/);
  assert.doesNotMatch(enroll, /p_attempted_phone_masked|p_attempted_email_masked/);
  assert.match(reportMigration, /attempted_phone text/);
  assert.match(reportMigration, /attempted_phone_verified boolean/);
  assert.match(reportMigration, /Only global Directors, Leads, and Admins/);
});


test("a mismatched Google identity is logged without locking the victim's PIN", () => {
  assert.match(enroll, /rpc\("mc_clinic_record_identity_mismatch_alert"/);
  assert.match(enroll, /rpc\("mc_clinic_record_pin_failure_with_alert"/);
  assert.match(reportMigration, /mc_clinic_record_identity_mismatch_alert/);
  assert.match(reportMigration, /values \(p_clinic_id, p_actor_user_id, 'identity_mismatch'\)/);
  assert.match(reportMigration, /'identity_mismatch',[\s\S]*p_actor_user_id/);
  assert.match(reportMigration, /mc_clinic_security_notifications_event_type_check/);
  assert.match(reportMigration, /check \(event_type in \('pin_verification_failed', 'pin_login_locked', 'identity_mismatch'\)\)/);
  assert.match(reportMigration, /grant execute on function public\.mc_clinic_record_identity_mismatch_alert\(text, uuid, text, boolean\)[\s\S]*to service_role/);
  assert.match(reportMigration, /v_actor_attempts[\s\S]*>= 5/);
  assert.match(reportMigration, /v_clinic_attempts[\s\S]*>= 20/);
  assert.doesNotMatch(reportMigration.slice(reportMigration.indexOf("create or replace function public.mc_clinic_record_identity_mismatch_alert"), reportMigration.indexOf("create table if not exists public.mc_clinic_security_reports")), /mc_clinic_record_pin_failure\(/);
});

test("owner inbox never selects or returns contact details", () => {
  const ownerInbox = inbox.slice(inbox.indexOf('if (action !== "list")'));
  assert.match(ownerInbox, /\.select\("id, event_type, failed_attempt_count, locked_until, created_at, read_at"\)/);
  assert.doesNotMatch(ownerInbox, /attempted_phone|attempted_email/);
  assert.match(ownerUi, /Failed attempts: \{notice\.failed_attempt_count\}/);
  assert.doesNotMatch(ownerUi, /attempted_phone|attempted_email|Attempted phone|Attempted email/);
});

test("owner can submit a one-tap report scoped to their own Clinic ID", () => {
  assert.match(inbox, /action === "report"/);
  assert.match(inbox, /\.eq\("clinic_id", identity\.clinic_id\)/);
  assert.match(inbox, /reported_by: auth\.user\.id/);
  assert.match(ownerUi, /Report to Admin/);
  assert.match(ownerUi, /action: "report", notification_id: id/);
});

test("only global Directors, Leads and Admins can see report queue phone details", () => {
  assert.match(inbox, /action === "admin_list_reports"/);
  assert.match(inbox, /\.in\("role", \["director", "lead", "admin"\]\)/);
  assert.match(inbox, /role\.branch_id === null/);
  assert.match(inbox, /attempted_phone, attempted_phone_verified, failed_attempt_count/);
  assert.match(adminUi, /Reported suspicious sign-ins/);
  assert.match(adminUi, /report\.attempt\?\.attempted_phone/);
  assert.match(adminUi, /attempted_phone_verified/);
  assert.ok(adminUi.includes("href={`tel:${report.attempt.attempted_phone}`}"));
  assert.match(adminUi, /setInterval\(\(\) => void loadReports\(\), 30_000\)/);
  assert.match(adminUi, /href=\{`tel:\$\{report\.attempt\.attempted_phone\}`\}/);
  assert.match(adminUi, /setInterval\(\(\) => void loadReports\(\), 30_000\)/);
  assert.match(inbox, /Cache-Control.*no-store/);
});
