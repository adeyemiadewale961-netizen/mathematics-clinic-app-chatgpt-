import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const ttt = read("../src/components/clinic/ttt.tsx");
const gate = read("../src/components/clinic/gate.tsx");
const register = read("../supabase/functions/clinic-phone-register/index.ts");
const migration = read("../supabase/migrations/20261211010000_ttt_academic_tracks_and_rest_support.sql");

test("Level 3 student registration requires and sends a senior-secondary field", () => {
  assert.match(gate, /form\.role === "student" && form\.level === 3 && !form\.academicTrack/);
  assert.match(gate, /academic_track: form\.role === "student" && form\.level === 3/);
  assert.match(gate, /option value="Science">Science/);
  assert.match(gate, /option value="Commercial">Commercial/);
  assert.match(gate, /option value="Arts">Arts/);
  assert.match(register, /mc_register_phone_pin_account_with_track/);
  assert.match(register, /Level 3 student/);
});

test("TTT has revised curriculum groups and custom subject support", () => {
  for (const subject of ["English Studies", "Basic Science and Technology", "Pre-vocational Studies", "Intermediate Science", "Digital Technologies", "Citizenship and Heritage Studies", "Biology", "Accounting", "Literature in English"]) {
    assert.ok(ttt.includes(subject), `missing curriculum subject: ${subject}`);
  }
  assert.match(ttt, /custom_subjects/);
  assert.match(ttt, /Plus/);
});

test("Study and Read tasks cannot be saved without a subject or reading detail", () => {
  assert.match(ttt, /activity === "Study" \|\| activity === "Read"/);
  assert.match(ttt, /What exactly do you want to read\?/);
  assert.match(ttt, /Choose the subject you want to study before saving/);
});

test("Each day identifies missing hourly tasks and computes day/night rest totals", () => {
  assert.match(ttt, /Array\.from\(\{ length: 24 \}/);
  assert.match(ttt, /You have not saved a task for/);
  assert.match(ttt, /dayRestHours/);
  assert.match(ttt, /nightRestHours/);
  assert.match(ttt, /\["rest", "sleep", "nap"\]/);
});

test("database migration secures and persists the academic track and parent child lookup", () => {
  assert.match(migration, /alter table public\.mc_clinic_accounts[\s\S]*academic_track/);
  assert.match(migration, /mc_register_phone_pin_account_with_track/);
  assert.match(migration, /revoke all on function public\.mc_register_phone_pin_account_with_track[\s\S]*grant execute[\s\S]*to service_role/);
  assert.match(migration, /academic_track text[\s\S]*return query[\s\S]*c\.academic_track/);
  assert.match(migration, /create table if not exists public\.mc_ttt_rest_summary/);
  assert.match(migration, /mc_ttt_slots_refresh_rest_summary/);
  assert.match(migration, /mc_ttt_get_child_rest_summary/);
});
