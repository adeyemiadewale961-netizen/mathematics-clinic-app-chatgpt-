import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import test from "node:test";
import assert from "node:assert/strict";

async function setup() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key);
    create table public.user_roles (
      user_id uuid not null,
      role text not null,
      branch_id uuid
    );
    create function auth.uid() returns uuid
      language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
    create function public.set_updated_at() returns trigger
      language plpgsql as $$
      begin
        new.updated_at = now();
        return new;
      end;
      $$;
    create function public.mc_is_global_director() returns boolean
      language sql stable as $$ select false $$;
  `);
  const base = new URL("../supabase/migrations/20261204000600_question_bank_review_and_solutions.sql", import.meta.url);
  await db.exec(await readFile(fileURLToPath(base), "utf8"));
  return db;
}

test("student-readable question rows do not expose correct answers", async () => {
  const db = await setup();
  try {
    const student = "66666666-6666-4666-8666-666666666666";
    const director = "77777777-7777-4777-8777-777777777777";
    await db.query("insert into auth.users (id) values ($1), ($2)", [student, director]);
    await db.query("insert into public.user_roles (user_id, role, branch_id) values ($1, 'director', null)", [director]);

    const seeded = await db.query(`
      insert into public.mc_question_bank (
        level, topic, prompt, options, correct_answer, status, created_by
      ) values (1, 'Algebra', 'Solve 2x = 6', '["2","3"]'::jsonb, 'B', 'approved', $1)
      returning id
    `, [director]);
    const questionId = seeded.rows[0].id;

    const migration = new URL("../supabase/migrations/20261204001500_private_question_answer_keys.sql", import.meta.url);
    await db.exec(await readFile(fileURLToPath(migration), "utf8"));

    const columns = await db.query(`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'mc_question_bank'
    `);
    assert.equal(columns.rows.some((row) => row.column_name === "correct_answer"), false);

    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [student]);
    const studentRead = await db.query(
      "select correct_answer from public.mc_question_answers where question_id = $1",
      [questionId],
    );
    assert.equal(studentRead.rows.length, 0);
    await assert.rejects(
      db.query("update public.mc_question_answers set correct_answer = 'A' where question_id = $1", [questionId]),
      /permission denied/i,
    );

    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [director]);
    const staffRead = await db.query(
      "select correct_answer from public.mc_question_answers where question_id = $1",
      [questionId],
    );
    assert.equal(staffRead.rows[0].correct_answer, "B");
    await db.exec("reset role");

    const incomplete = await db.query(`
      insert into public.mc_question_bank (
        level, topic, prompt, options, status, created_by
      ) values (1, 'Algebra', 'Solve x + 1 = 2', '["1","2"]'::jsonb, 'draft', $1)
      returning id
    `, [director]);
    await assert.rejects(
      db.query("update public.mc_question_bank set status = 'approved' where id = $1", [incomplete.rows[0].id]),
      /correct answer must be saved/i,
    );
  } finally {
    await db.close();
  }
});
