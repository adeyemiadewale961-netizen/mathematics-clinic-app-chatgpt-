import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

const [scanner, scanUi, questionBank, questionClient, practice, solutionAccess, practiceClient, bankUi, codeMigration, sourceNumberMigration] = await Promise.all([
  read("supabase/functions/scan-exam-page/index.ts"),
  read("src/components/clinic/scan.tsx"),
  read("supabase/functions/question-bank/index.ts"),
  read("src/lib/clinic/question-bank.ts"),
  read("supabase/functions/practice-session/index.ts"),
  read("supabase/functions/solution-access/index.ts"),
  read("src/components/clinic/learn.tsx"),
  read("src/components/clinic/banktree.tsx"),
  read("supabase/migrations/20261208172500_question_code_subtopic_order.sql"),
  read("supabase/migrations/20261209100000_question_source_number.sql"),
]);

test("question scanning is pinned to Gemini 2.5 Flash-Lite without a paid model fallback", () => {
  assert.match(scanner, /gemini-2\.5-flash-lite/);
  assert.doesNotMatch(scanner, /gemini-2\.5-flash["']/);
  assert.match(scanner, /GEMINI_API_KEY/);
  assert.match(scanner, /writtenSolution/);
});

test("single and multi scans save secure cloud drafts and submit only for staff review", () => {
  assert.match(scanUi, /export function SingleScan/);
  assert.match(scanUi, /export function MultiScan/);
  assert.match(scanUi, /createCloudQuestion/);
  assert.match(scanUi, /saveCloudWrittenSolution/);
  assert.match(scanUi, /submitCloudQuestion/);
  assert.match(scanUi, /status: "pending_review"/);
  assert.doesNotMatch(scanUi, /approveScan\(/);
});

test("only globally assigned staff can manage the shared Question Bank", () => {
  assert.match(questionBank, /branch_id/);
  assert.match(questionBank, /row\.branch_id === null/);
  assert.match(questionBank, /A different staff member must review this submission/);
  assert.match(questionBank, /A different staff member must review this written solution/);
});

test("written and video solution drafts remain separate from question records", () => {
  assert.match(questionBank, /mc_question_solutions/);
  assert.match(questionBank, /mc_video_solutions/);
  assert.match(questionBank, /set_written_release/);
  assert.match(questionBank, /set_written_price/);
  assert.match(questionClient, /saveCloudWrittenSolution/);
  assert.match(questionClient, /purchaseCloudSolution/);
});

test("student practice receives solution availability metadata, never answer keys or solution text", () => {
  const responseBlock = practice.slice(practice.indexOf("return json({\n      attempt:"), practice.indexOf('if (body.action === "answer")'));
  assert.match(practice, /written_solution_available/);
  assert.match(practice, /video_solutions/);
  assert.ok(practice.includes('q.tags.includes("x")'));
  assert.doesNotMatch(responseBlock, /correct_answer/);
  assert.doesNotMatch(responseBlock, /written_solution\s*:/);
});
test("solution purchases require an active linked student identity", () => {
  assert.match(solutionAccess, /mc_clinic_auth_identities/);
  assert.match(solutionAccess, /account_status/);
  assert.match(solutionAccess, /account_role !== "student"/);
  assert.match(solutionAccess, /mc_purchase_solution_access/);
});

test("students unlock solution content only through the coin-purchase flow", () => {
  assert.match(practiceClient, /purchaseCloudSolution/);
  assert.match(practiceClient, /loadPurchasedWrittenSolution/);
  assert.match(practiceClient, /loadPurchasedVideoSolution/);
  assert.match(bankUi, /setWrittenSolutionRelease/);
});

test("Question Bank codes use topic and subtopic, and x-tagged questions are retained but excluded from practice", () => {
  assert.match(codeMigration, /new\.subtopic/);
  assert.match(codeMigration, /new\.method/);
  assert.match(bankUi, /CANCELLED \/ EXCLUDED FROM PRACTICE/);
});

test("Question Bank preserves the original examination question number separately from its Clinic code", () => {
  assert.match(questionBank, /source_question_number/);
  assert.match(questionClient, /source_question_number/);
  assert.match(bankUi, /Original question number in the paper\/book/);
  assert.match(sourceNumberMigration, /source_question_number/);
  assert.match(sourceNumberMigration, /Original question number from the source examination/);
});
