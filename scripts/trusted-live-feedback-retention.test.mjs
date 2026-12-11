import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/20261211180000_trusted_live_feedback_retention.sql", import.meta.url), "utf8");
const directorApi = await readFile(new URL("../supabase/functions/assignment-admin/index.ts", import.meta.url), "utf8");
const teacherApi = await readFile(new URL("../supabase/functions/assignment-teacher/index.ts", import.meta.url), "utf8");

test("Live sessions require explicit Director trust and manual assignment", () => {
  assert.match(migration, /mc_trusted_live_teachers/);
  assert.match(migration, /mc_current_user_has_role\(array\['director'\]\)/);
  assert.match(migration, /assignment_method text not null default 'manual_director'/);
  assert.match(migration, /awaiting_director_selection/);
  assert.match(migration, /Director-trusted teacher/);
  assert.match(migration, /mc_live_offer_trusted_teacher_guard/);
});

test("Feedback is available for assignments, sessions, videos, lessons and sections", () => {
  assert.match(migration, /'assignment','live_session','recorded_video','lesson','section'/);
  assert.match(migration, /feedback_text text not null/);
  assert.match(migration, /mc_customer_feedback/);
});

test("Retention defaults to enabled with a 24-hour fallback and Director pause control", () => {
  assert.match(migration, /auto_delete_enabled boolean not null default true/);
  assert.match(migration, /fallback_hours integer not null default 24/);
  assert.match(migration, /mc_feedback_advance_cleanup/);
  assert.match(migration, /make_interval\(hours => retention\.fallback_hours\)/);
  assert.match(migration, /mc_private_content_cleanup_queue/);
  assert.match(migration, /assignment_submission/);
  assert.match(migration, /mc_queue_marked_assignment_submission_cleanup/);
  assert.match(migration, /mc_current_user_has_role\(array\['director'\]\)/);
});

test("Private question and solution text can be erased without deleting payment metadata", () => {
  assert.match(migration, /alter column question_text drop not null/);
  assert.match(migration, /alter column solution_text drop not null/);
  assert.match(migration, /drive_solution_file_ids text\[\]/);
  assert.doesNotMatch(migration, /bytea|storage\.from\(/i);
});

test("Live assignment is Director-selected and teacher acceptance is trust-gated", () => {
  assert.match(directorApi, /action==="assign_live_teacher"/);
  assert.match(directorApi, /Only the Director can assign live sessions/);
  assert.match(directorApi, /assignment_method:"manual_director"/);
  assert.match(teacherApi, /action==="list_live_offers"/);
  assert.match(teacherApi, /action==="respond_live_offer"/);
  assert.match(teacherApi, /Only Director-trusted teachers can receive live-session offers/);
  assert.match(teacherApi, /awaiting_customer_slot/);
});
