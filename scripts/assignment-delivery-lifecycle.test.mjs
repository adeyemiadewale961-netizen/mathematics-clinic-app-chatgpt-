import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/20261211170000_assignment_delivery_and_live_booking.sql", import.meta.url), "utf8");

test("Payment receipt and customer service completion are independent states", () => {
  assert.match(migration, /payment_status text not null default 'pending'/);
  assert.match(migration, /service_status text not null default 'pending'/);
  assert.match(migration, /customer_delivery_confirmed_at timestamptz/);
  assert.match(migration, /drive_cleanup_status/);
});

test("Live bookings support one to four half-hour sessions and topic-specific matching", () => {
  assert.match(migration, /session_count between 1 and 4/);
  assert.match(migration, /minutes_per_session smallint not null default 30 check \(minutes_per_session=30\)/);
  assert.match(migration, /academic_level smallint not null/);
  assert.match(migration, /academic_stream text/);
  assert.match(migration, /subject text not null/);
  assert.match(migration, /topic text not null/);
  assert.match(migration, /mc_live_session_teacher_offers/);
});

test("Supabase stores Drive file identifiers rather than uploaded file bytes", () => {
  assert.match(migration, /drive_question_file_ids text\[\]/);
  assert.match(migration, /drive_solution_file_ids text\[\]/);
  assert.match(migration, /attachment_drive_file_ids text\[\]/);
  assert.doesNotMatch(migration, /bytea|storage\.from\(/i);
});

test("Teacher offer records are private to the offered teacher", () => {
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /teacher_user_id=auth\.uid\(\)/);
  assert.match(migration, /revoke all on public\.mc_live_session_teacher_offers from anon,authenticated/i);
});
