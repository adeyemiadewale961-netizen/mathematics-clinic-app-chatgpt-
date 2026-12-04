import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import test from "node:test";
import assert from "node:assert/strict";

async function runMigration(db, relativePath) {
  const file = new URL(relativePath, import.meta.url);
  await db.exec(await readFile(fileURLToPath(file), "utf8"));
}

async function setup() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key);
    create table public.user_roles (user_id uuid not null, role text not null, branch_id uuid);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create function public.set_updated_at() returns trigger language plpgsql as $$
      begin new.updated_at = now(); return new; end;
    $$;
  `);
  await runMigration(db, "../supabase/migrations/20261204000600_question_bank_review_and_solutions.sql");
  await runMigration(db, "../supabase/migrations/20261204001500_private_question_answer_keys.sql");
  await runMigration(db, "../supabase/migrations/20261204001600_server_practice_attempts.sql");
  await runMigration(db, "../supabase/migrations/20261204001700_grade_practice_answers_in_database.sql");
  return db;
}

test("practice answers are graded and stored only by the server", async () => {
  const db = await setup();
  try {
    const learner = "11111111-1111-4111-8111-111111111111";
    const staff = "22222222-2222-4222-8222-222222222222";
    const other = "33333333-3333-4333-8333-333333333333";
    await db.query("insert into auth.users (id) values ($1), ($2), ($3)", [learner, staff, other]);
    await db.query("insert into public.user_roles (user_id, role) values ($1, 'director')", [staff]);

    const q = await db.query(`
      insert into public.mc_question_bank (level, topic, prompt, options, status, created_by)
      values (1, 'Algebra', 'What is 2 + 2?', '["2","3","4"]'::jsonb, 'draft', $1)
      returning id
    `, [staff]);
    const questionId = q.rows[0].id;
    await db.query("insert into public.mc_question_answers (question_id, correct_answer) values ($1, 'C')", [questionId]);
    await db.query("update public.mc_question_bank set status = 'approved' where id = $1", [questionId]);

    const attempt = await db.query(
      "insert into public.mc_practice_attempts (user_id, question_ids) values ($1, $2::uuid[]) returning id",
      [learner, [questionId]],
    );
    const attemptId = attempt.rows[0].id;

    await assert.rejects(
      db.query("select * from public.mc_submit_practice_answer($1,$2,$3,$4)", [attemptId, other, questionId, "C"]),
      /Practice attempt not found/i,
    );
    await db.exec("set role authenticated");
    await assert.rejects(
      db.query("select * from public.mc_submit_practice_answer($1,$2,$3,$4)", [attemptId, learner, questionId, "C"]),
      /permission denied/i,
    );
    await db.exec("reset role");
    await db.query("set role service_role");
    const graded = await db.query(
      "select public.mc_submit_practice_answer($1,$2,$3,$4) as result",
      [attemptId, learner, questionId, "C"],
    );
    assert.equal(graded.rows[0].result.is_correct, true);
    assert.equal(graded.rows[0].result.score, 1);
    assert.equal(graded.rows[0].result.completed, true);

    const duplicate = await db.query(
      "select public.mc_submit_practice_answer($1,$2,$3,$4) as result",
      [attemptId, learner, questionId, "A"],
    );
    assert.equal(duplicate.rows[0].result.duplicate, true);
    assert.equal(duplicate.rows[0].result.score, 1);
    // Inspect persisted rows as the test owner, not under the service-only role.
    await db.exec("reset role");
    const stored = await db.query("select score, status, responses from public.mc_practice_attempts where id = $1", [attemptId]);
    assert.equal(stored.rows[0].score, 1);
    assert.equal(stored.rows[0].status, "completed");
    assert.equal(stored.rows[0].responses[questionId].choice, "C");
    assert.equal(stored.rows[0].responses[questionId].is_correct, true);
  } finally {
    await db.close();
  }
});
