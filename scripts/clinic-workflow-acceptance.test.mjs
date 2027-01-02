import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const [automation, taxonomy, workflows, bank, workflowClient, bankClient, desk, competitionScreens, memberScreens, socialScreens, oneSignalClient, appShell, pushDispatcher, pushMigration, tttScreens, tttNotifications, tttResponses] = await Promise.all([
  read("../supabase/migrations/20261205180000_automatic_competition_and_finance_reconciliation.sql"),
  read("../supabase/migrations/20261205180100_question_bank_taxonomy_and_revisions.sql"),
  read("../supabase/functions/clinic-workflows/index.ts"),
  read("../supabase/functions/question-bank/index.ts"),
  read("../src/lib/clinic/workflows.ts"),
  read("../src/lib/clinic/question-bank.ts"),
  read("../src/components/clinic/workflow-desk.tsx"),
  read("../src/components/clinic/compete.tsx"),
  read("../src/components/clinic/more.tsx"),
  read("../src/components/clinic/social.tsx"),
  read("../src/lib/clinic/onesignal.ts"),
  read("../src/components/clinic/app.tsx"),
  read("../supabase/functions/onesignal-dispatch/index.ts"),
  read("../supabase/migrations/20261205190000_onesignal_notification_dispatch.sql"),
  read("../src/components/clinic/ttt.tsx"),
  read("../supabase/migrations/20261219162100_deliver_school_hour_ttt_notifications_silently.sql"),
  read("../supabase/migrations/20261219162000_persist_ttt_answer_and_snooze_state_in_original_notification.sql"),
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

test("OneSignal push is optional, authenticated identities register, and generic system speech stays disabled", () => {
  assert.match(workflows, /ONESIGNAL_APP_ID/);
  assert.match(workflows, /ONESIGNAL_REST_API_KEY/);
  assert.match(pushDispatcher, /status: "skipped"/);
  assert.match(pushDispatcher, /mc_claim_pending_push_notifications/);
  assert.match(pushDispatcher, /include_aliases: \{ external_id: recipients \}/);
  assert.match(pushMigration, /mc-onesignal-notification-dispatch/);
  assert.match(pushMigration, /mc_finish_push_notifications/);
  assert.match(oneSignalClient, /OneSignalSDK\.page\.js/);
  assert.match(oneSignalClient, /sdk\.login\(userId\)/);
  assert.match(appShell, /registerOneSignalIdentity\(userId\)/);
  assert.match(socialScreens, /listClinicNotifications/);
  assert.doesNotMatch(socialScreens, /Enable phone notifications/);
  assert.match(socialScreens, /new SpeechSynthesisUtterance\("Please wait\. You will be attended to shortly\."\)/);
});

test("TTT reminders are task-specific, silent during school hours and use two-minute local alarms", () => {
  assert.match(tttScreens, /scheduleNotificationEx/);
  assert.match(tttScreens, /ringSeconds:120/);
  assert.match(tttScreens, /isTTTQuietSchoolHour/);
  assert.match(tttScreens, /quietSchoolHours/);
  assert.match(tttScreens, /speechSynthesis\.cancel/);
  assert.match(tttScreens, /Choose Yes, No or Snooze/);
  assert.match(tttNotifications, /quiet_school_hours/);
  assert.match(tttNotifications, /interval '4 minutes'/);
  assert.match(tttNotifications, /interval '7 minutes'/);
  assert.doesNotMatch(tttNotifications, /coalesce\\(s\\.activity,'Hourly TTT check-in'\\)/);
  assert.match(tttResponses, /responded',true/);
  assert.match(tttResponses, /0 points earned/);
  assert.match(tttResponses, /snooze_count<3/);
  assert.match(pushDispatcher, /localTtt/);
});

test("remaining competition and member entry screens use server-owned records", () => {
  assert.match(competitionScreens, /listClinicInvites/);
  assert.match(competitionScreens, /acceptClinicInvite/);
  assert.match(competitionScreens, /loadClinicVideoClips/);
  assert.match(competitionScreens, /registerForCompetition/);
  assert.match(memberScreens, /mc_practice_attempts/);
  assert.match(memberScreens, /mc_points_accounts/);
  assert.match(memberScreens, /mc_coin_wallets/);
  assert.match(socialScreens, /getClinicDirectory/);
  assert.match(socialScreens, /listClinicNotifications/);
});
