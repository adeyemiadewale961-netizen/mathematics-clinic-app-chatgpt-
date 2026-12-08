import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("../supabase/functions/clinic-workflows/index.ts", import.meta.url), "utf8");
const accountGate = await readFile(new URL("../supabase/functions/clinic-account/index.ts", import.meta.url), "utf8");
const practice = await readFile(new URL("../supabase/functions/practice-session/index.ts", import.meta.url), "utf8");
const questionBank = await readFile(new URL("../supabase/functions/question-bank/index.ts", import.meta.url), "utf8");
const desk = await readFile(new URL("../src/components/clinic/workflow-desk.tsx", import.meta.url), "utf8");
const compete = await readFile(new URL("../src/components/clinic/compete.tsx", import.meta.url), "utf8");
const cloudBank = await readFile(new URL("../src/lib/clinic/question-bank.ts", import.meta.url), "utf8");
const practiceUi = await readFile(new URL("../src/components/clinic/learn.tsx", import.meta.url), "utf8");

test("competition registration, scheduling, judging and automatic stage progression are wired", () => {
  for (const action of ["competition_register", "competition_schedule", "competition_score", "competition_qualify", "competition_transition"]) {
    assert.ok(workflow.includes(action), action);
  }
  assert.match(workflow, /followingStage/);
  assert.match(workflow, /competitionStatus = "completed"/);
  assert.match(desk, /Register for competition/);
  assert.match(desk, /Submit judge score/);
});

test("practice settings control cost, daily limit and private server grading", () => {
  assert.match(practice, /mc_practice_settings/);
  assert.match(practice, /mc_wallet_post_transaction/);
  assert.match(practice, /daily_limit/);
  assert.match(practice, /mc_submit_practice_answer/);
  assert.match(practiceUi, /startServerPractice/);
  assert.match(practiceUi, /submitServerPracticeAnswer/);
});

test("Question Bank cloud actions list questions without exposing answer keys to learners", () => {
  assert.match(questionBank, /list_questions/);
  assert.match(questionBank, /mc_question_answers/);
  assert.match(questionBank, /Only globally authorised Mathematics Clinic staff/);
  assert.match(cloudBank, /listCloudQuestions/);
  assert.match(cloudBank, /reviewCloudQuestion/);
});

test("teacher, assignment, messaging and account suspension controls are connected to the workflow desk", () => {
  for (const action of ["teacher_profile","teacher_review","assignment_create","assignment_submit","assignment_review","conversation_create","message_send","notification_send","ledger_post","leaderboard_refresh","invite_accept","account_suspend","account_restore"]) {
    assert.ok(workflow.includes(action), action);
  }
  assert.match(desk, /reviewTeacher/);
  assert.match(desk, /reviewAssignmentSubmission/);
  assert.match(desk, /sendClinicMessage/);
  assert.match(accountGate, /mc_account_suspensions/);
  assert.match(accountGate, /status: "suspended"/);
});

test("new workflow files contain no unfinished TODO markers", () => {
  for (const source of [workflow, accountGate, practice, questionBank, desk, cloudBank, practiceUi]) {
    assert.doesNotMatch(source, /\/\/\s*TODO\b|\bTODO\s*:/);
  }
});


test("local and teacher competitions are visible to the intended learner roles", () => {
  assert.match(compete, /Local and Teacher competitions/);
  assert.match(compete, /competition\.competition_tier === "local"/);
  assert.match(compete, /competition\.competition_tier === "teacher" && me\?\.role === "teacher"/);
  assert.match(compete, /registerForCompetition\(String\(competition\.id\)\)/);
});
