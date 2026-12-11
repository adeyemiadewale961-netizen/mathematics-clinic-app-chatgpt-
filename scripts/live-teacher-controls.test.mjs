import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/20261211190000_live_teacher_assignment_controls.sql", import.meta.url), "utf8");
const videoPolicy = await readFile(new URL("../supabase/migrations/20261211220000_video_only_lapel_microphone_requirement.sql", import.meta.url), "utf8");
const admin = await readFile(new URL("../supabase/functions/assignment-admin/index.ts", import.meta.url), "utf8");
const teacher = await readFile(new URL("../supabase/functions/assignment-teacher/index.ts", import.meta.url), "utf8");
const directorUi = await readFile(new URL("../src/components/clinic/director-assignment-desk.tsx", import.meta.url), "utf8");
const teacherUi = await readFile(new URL("../src/components/clinic/assignment-teacher-workbench.tsx", import.meta.url), "utf8");
const terms = await readFile(new URL("../src/components/clinic/legal.tsx", import.meta.url), "utf8");
const rtc = await readFile(new URL("../supabase/functions/rtc/index.ts", import.meta.url), "utf8");

test("Lapel microphone is optional for ordinary teaching and required only for video services", () => {
  assert.match(migration, /lapel_microphone_owned boolean not null default false/);
  assert.match(migration, /lapel_microphone_verified_at/);
  assert.match(videoPolicy, /drop trigger if exists mc_teacher_lapel_mic_approval_guard/);
  assert.match(videoPolicy, /media_mode text not null default 'audio'/);
  assert.match(videoPolicy, /new.media_mode = 'video'/);
  assert.doesNotMatch(admin, /required before live trust can be granted/);
  assert.doesNotMatch(admin, /Permanent live teachers must be approved and have a Director-verified lapel microphone/);
  assert.match(teacher, /Teacher work is available only after Director approval/);
  assert.match(teacherUi, /required only if you want to provide recorded-video lessons or live-video lessons/);
  assert.match(teacherUi, /Video-service equipment/);
  assert.match(directorUi, /Verify lapel microphone/);
});

test("Live sessions are manually assigned only to approved, Director-trusted teachers", () => {
  assert.match(admin, /Only the Director can assign live sessions/);
  assert.match(admin, /order.service_type==="recorded_video"&&\(!teacherProfile.lapel_microphone_owned\|\|!teacherProfile.lapel_microphone_verified_at\)/);
  const micRevocation = admin.slice(admin.indexOf('if(action==="verify_teacher_lapel_mic"||action==="revoke_teacher_lapel_mic")'), admin.indexOf('if(action==="set_live_trust"'));
  assert.doesNotMatch(micRevocation, /mc_trusted_live_teachers/);
  assert.match(admin, /manual_director/);
  assert.match(admin, /cancel_live_booking/);
  assert.match(admin, /explicitly trusted by the Director/);
  assert.match(videoPolicy, /media_mode/);
  assert.match(migration, /mc_trusted_live_teachers/);
  assert.match(videoPolicy, /Live-video teaching requires a Director-verified lapel microphone/);
});

test("Paid live lessons use private two-person rooms with learner/teacher-only access", () => {
  assert.match(rtc, /room\.startsWith\("live-"\)/);
  assert.match(rtc, /booking\.booking_status !== "in_progress"/);
  assert.match(rtc, /booking\.payment_status !== "paid"/);
  assert.match(rtc, /userId !== learnerId && userId !== booking\.assigned_teacher_user_id/);
  assert.match(rtc, /room\.startsWith\("live-"\) \? 2 : 8/);
  assert.match(rtc, /booking\.media_mode === "video"/);
  assert.match(rtc, /Director-verified teacher lapel microphone/);
});

test("One active permanent teacher relationship per learner is enforced", () => {
  assert.match(migration, /mc_student_teacher_assignments/);
  assert.match(migration, /learner_user_id uuid primary key/);
  assert.match(admin, /set_student_teacher_assignment/);
  assert.match(admin, /end_student_teacher_assignment/);
  assert.match(admin, /teacher_change_reason/);
  assert.match(directorUi, /Permanent student–teacher assignment/);
});

test("Live booking settings use 30-minute increments, WAT cutoff and five-minute warning", () => {
  assert.match(migration, /price_per_30_min_kobo integer not null default 50000/);
  assert.match(migration, /public_booking_cutoff time not null default '22:00'/);
  assert.match(migration, /slot_interval_minutes smallint not null default 30/);
  assert.match(migration, /warning_minutes smallint not null default 5/);
  assert.match(migration, /Africa\/Lagos/);
  assert.match(admin, /set_live_settings/);
  assert.match(directorUi, /Price per 30 minutes/);
  assert.match(directorUi, /Gentle sound warning 5 minutes/);
  assert.match(admin, /observation!==false/);
});

test("Live supervision is disclosed and is not described as recording", () => {
  assert.match(migration, /director_observation_consented_at/);
  assert.match(migration, /director_observation_enabled boolean not null default false/);
  assert.match(terms, /read-only observer/);
  assert.match(terms, /not recorded, saved or made available for replay/);
  assert.match(terms, /parent or guardian/);
});
