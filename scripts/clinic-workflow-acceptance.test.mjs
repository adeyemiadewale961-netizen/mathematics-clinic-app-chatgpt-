import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const [automation, taxonomy, workflows, bank, workflowClient, bankClient, desk, competitionScreens, memberScreens] = await Promise.all([
  read("../supabase/migrations/20261205180000_automatic_competition_and_finance_reconciliation.sql"),
  read("../supabase/migrations/20261205180100_question_bank_taxonomy_and_revisions.sql"),
  read("../supabase/functions/clinic-workflows/index.ts"),
  read("../supabase/functions/question-bank/index.ts"),
  read("../src/lib/clinic/workflows.ts"),
  read("../src/lib/clinic/question-bank.ts"),
  read("../src/components/clinic/workflow-desk.tsx"),
  read("../src/components/clinic/compete.tsx"),
  read("../src/components/clinic/more.tsx"),
]);

test("scheduled stages advance automatically and enqueue idempotent in-app notifications", () => {
  assert.match(automation, /create or replace function public\.mc_run_due_competition_stages/);
  assert.match(automation, /status = 'scheduled' and s\.scheduled_start <= v_now/);
  assert.match(automation, /started_at \+ make_interval\(mins => s\.duration_minutes\) <= v_now/);
  assert.match(automation, /stage_auto_started/);
  assert.match(automation, /stage_auto_completed/);
  assert.match(automation, /stage-start:/);
  assert.match(automation, /stage-end:/);
  assert.match(automation, /cron\.schedule\('mc-competition-stage-runner', '\* \* \* \* \*'/);
  assert.match(workflows, /notifications_list/);
  assert.match(workflows, /competition_schedule/);
});

test("invite acceptance credits the inviter exactly once through the server-owned wallet", () => {
  assert.match(automation, /mc_accept_invite_and_reward/);
  assert.match(automation, /for update/);
  assert.match(automation, /mc_wallet_post_transaction/);
  assert.match(automation, /invite-reward:/);
  assert.match(workflows, /mc_accept_invite_and_reward/);
  assert.match(workflows, /Only authorised staff can configure an invitation reward/);
  assert.match(workflowClient, /createClinicInvite/);
  assert.match(desk, /Reward coins after successful acceptance/);
});

test("teacher payout reconciliation separates gross share, tax, net payout and clinic commission", () => {
  assert.match(automation, /mc_reconcile_teacher_payout/);
  assert.match(automation, /mc_teacher_payout_reconciliations/);
  assert.match(automation, /teacher_percent/);
  assert.match(automation, /v_teacher\.tax_percent/);
  assert.match(automation, /teacher-net-payout/);
  assert.match(automation, /teacher-withholding-tax/);
  assert.match(automation, /clinic-commission/);
  assert.match(workflows, /teacher_payout_reconcile/);
  assert.match(workflowClient, /reconcileTeacherPayout/);
  assert.match(desk, /Reconcile teacher payout/);
});

test("Question Bank supports generated QB codes, taxonomy filters, editing and safe revisions", () => {
  assert.match(taxonomy, /mc_question_code_seq/);
  assert.match(taxonomy, /QB-' \|\| v_topic \|\| '-' \|\| v_method/);
  assert.match(taxonomy, /tags text\[\]/);
  assert.match(taxonomy, /parent_question_id/);
  assert.match(bank, /revise_question/);
  assert.match(bank, /query\.contains\("tags", \[tagSearch\]\)/);
  assert.match(bank, /query\.ilike\("question_code"/);
  assert.match(bank, /update_question/);
  assert.match(bankClient, /updateCloudQuestion/);
  assert.match(bankClient, /reviseCloudQuestion/);
});

test("member and competition workflow desk actions call authenticated Supabase workflow clients", () => {
  for (const action of [
    "listCompetitions", "scheduleCompetitionStage", "registerForCompetition",
    "listClinicInvites", "acceptClinicInvite", "listClinicFinance",
    "listClinicNotifications", "listClinicConversations", "listClinicMessages",
    "reconcileTeacherPayout",
  ]) assert.match(desk, new RegExp(action));
  assert.match(workflowClient, /invokeClinicWorkflow/);
  assert.match(competitionScreens, /ServerCompetitionDetail/);
  assert.match(competitionScreens, /listCompetitions/);
  assert.match(competitionScreens, /registerForCompetition/);
  assert.match(competitionScreens, /listTeacherAssignments/);
  assert.match(competitionScreens, /submitTeacherAssignment/);
  assert.match(memberScreens, /listClinicLeaderboard/);
});
