import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/20261205170000_competition_and_member_workflows.sql", import.meta.url), "utf8");
const restrictions = await readFile(new URL("../supabase/migrations/20261205170500_restrict_workflow_writes.sql", import.meta.url), "utf8");
const auditCore = await readFile(new URL("../supabase/migrations/20261208100000_audit_core_implementation.sql", import.meta.url), "utf8");
const workflow = await readFile(new URL("../supabase/functions/clinic-workflows/index.ts", import.meta.url), "utf8");

test("competition lifecycle stores stages, schedules, scoring and qualification rules", () => {
  for (const name of ["mc_competitions", "mc_competition_stages", "mc_competition_entries", "mc_competition_scores", "mc_competition_events", "scheduled_start", "qualification_percent", "qualification_limit"]) {
    assert.match(migration, new RegExp(name));
  }
  for (const action of ["competition_create", "competition_transition", "competition_score", "competition_qualify"]) assert.ok(workflow.includes(action));
  assert.match(workflow, /Only the Director can cancel a competition sitting/);
});

test("practice, teacher, assignment, parent, messaging, finance and account workflows are exposed", () => {
  for (const name of ["mc_practice_settings", "mc_teacher_profiles", "mc_finance_ledger", "mc_notifications", "mc_conversations", "mc_invites", "mc_account_suspensions", "mc_leaderboard_snapshots"]) assert.ok(migration.includes(name));
  for (const action of ["practice_settings", "teacher_profile", "teacher_review", "assignment_review", "notification_send", "invite_create", "account_suspend", "account_restore", "ledger_post", "conversation_create", "message_send", "parent_coin_request"]) assert.ok(workflow.includes(action));
});

test("privileged ledger, suspension and messaging writes are not granted to browser roles", () => {
  assert.match(restrictions, /revoke insert, update, delete on public\.mc_invites from authenticated/);
  assert.match(restrictions, /revoke insert, update, delete on public\.mc_account_suspensions from authenticated/);
  assert.match(restrictions, /revoke update on public\.mc_teacher_profiles from authenticated/);
  assert.match(migration, /revoke all on public\.mc_finance_ledger from public, anon, authenticated/);
});


test("competition creation enforces agreed standard stage counts and State scope", () => {
  assert.match(workflow, /requiredStages = tier === "state" \|\| tier === "interstate_pro" \? 3 : tier === "national" \? 6 : null/);
  assert.match(workflow, /stages\.length !== requiredStages/);
  assert.match(workflow, /State\/area is required for this competition/);
  assert.match(workflow, /State stages 1 and 2 must qualify 50%/);
  assert.match(workflow, /Interstate Pro stages 1 and 2 must qualify 50%/);
  assert.match(workflow, /National stages 1 through 5 must qualify 50%/);
  assert.match(workflow, /final standard-track stage uses its built-in podium or qualification rule/);
  assert.match(workflow, /Standard competition tracks use their built-in qualification limits/);
  assert.match(auditCore, /v_keep:=greatest\(1,ceil\(coalesce\(v_original,v_total\)\*0\.30\)::integer\)/);
});
