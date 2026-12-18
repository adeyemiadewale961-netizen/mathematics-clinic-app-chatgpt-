import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

const sourceUrl = new URL("../supabase/functions/practice-session/index.ts", import.meta.url);
const source = await readFile(fileURLToPath(sourceUrl), "utf8");

test("practice endpoint authenticates and verifies an active linked student before reading the action", () => {
  const auth = source.indexOf("authClient.auth.getUser(token)");
  const identity = source.indexOf('.from("mc_clinic_auth_identities")');
  const account = source.indexOf('.from("mc_clinic_accounts")');
  const body = source.indexOf("request.json()");
  assert.ok(auth >= 0, "verified Supabase bearer authentication is required");
  assert.ok(identity > auth, "PIN-verified Clinic Auth identity must be checked after authentication");
  assert.ok(account > identity, "Clinic account status must be checked after identity link");
  assert.ok(body > account, "action body must not be processed before account verification");
  assert.match(source, /\.eq\("user_id", userId\)/);
  assert.match(source, /clinicAccount\?\.account_status !== "active"/);
  assert.match(source, /clinicAccount\.account_role !== "student"/);
  assert.match(source, /const userId = auth\.user\.id/);
});

test("practice start returns question content without exposing the private answer key", () => {
  const selectionStart = source.indexOf('const { data: questions, error } = await db.from("mc_question_bank")');
  const questionQuery = selectionStart >= 0
    ? source.slice(selectionStart).match(/\.select\("([^"]+)"\)/)
    : null;
  assert.ok(questionQuery, "approved question selection must declare its returned columns");
  assert.ok(questionQuery[1].includes("prompt"));
  assert.ok(questionQuery[1].includes("options"));
  assert.ok(!questionQuery[1].includes("correct_answer"));
  assert.ok(!questionQuery[1].includes("answer_key"));
  assert.match(source, /selected\.map\(\(\{ id, level, topic, subtopic, prompt, options, exam_type, exam_year, source_question_number, source_part, difficulty \}\)/);
});

test("answer submission sends the verified user ID to the server-side grading RPC, never a client correctness claim", () => {
  assert.match(source, /p_user_id:\s*userId/);
  assert.match(source, /p_attempt_id:\s*attemptId/);
  assert.match(source, /p_question_id:\s*questionId/);
  assert.match(source, /p_choice:\s*choice/);
  assert.doesNotMatch(source, /p_is_correct/);
  assert.doesNotMatch(source, /body\.user_id/);
  assert.doesNotMatch(source, /body\.is_correct/);
});


test("watched-lesson Practice Now prioritizes topics where the learner previously scored lower", () => {
  assert.match(source, /body\.prioritize_weak_topics === true/);
  assert.match(source, /\.from\("mc_practice_attempts"\)/);
  assert.match(source, /weakestFirst/);
  assert.match(source, /safe\.sort\(\(a, b\) => topicRank\(a\) - topicRank\(b\)\)/);
});
