import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import test from "node:test";
import assert from "node:assert/strict";

const migrationPaths = [
  "../supabase/migrations/20261204000100_profiles_and_roles.sql",
  "../supabase/migrations/20261204000200_role_audit_log.sql",
  "../supabase/migrations/20261204000300_atomic_role_assignment.sql",
];

async function setup() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (
      id uuid primary key,
      raw_user_meta_data jsonb not null default '{}'::jsonb
    );
    create function auth.uid() returns uuid
      language sql stable as $$ select null::uuid $$;
  `);
  for (const path of migrationPaths) {
    const url = new URL(path, import.meta.url);
    await db.exec(await readFile(fileURLToPath(url), "utf8"));
  }
  return db;
}

test("role assignment is global-Director-only and writes an atomic audit record", async () => {
  const db = await setup();
  try {
    const director = "11111111-1111-4111-8111-111111111111";
    const branchLead = "22222222-2222-4222-8222-222222222222";
    const learner = "33333333-3333-4333-8333-333333333333";
    await db.query("insert into auth.users (id) values ($1), ($2), ($3)", [director, branchLead, learner]);
    await db.query(
      "insert into public.user_roles (user_id, role, branch_id) values ($1, 'director', null), ($2, 'director', $3)",
      [director, branchLead, "44444444-4444-4444-8444-444444444444"],
    );

    const assignment = await db.query(
      "select public.assign_user_role_with_audit($1, $2, 'student', null) as result",
      [director, learner],
    );
    assert.equal(assignment.rows[0].result.user_id, learner);
    assert.equal(assignment.rows[0].result.role, "student");
    assert.equal(assignment.rows[0].result.assigned_by, director);

    const audit = await db.query(
      "select actor_user_id, target_user_id, action, details->>'role' as role from public.role_audit_log",
    );
    assert.deepEqual(audit.rows, [{
      actor_user_id: director,
      target_user_id: learner,
      action: "role_assigned",
      role: "student",
    }]);

    await assert.rejects(
      db.query("select public.assign_user_role_with_audit($1, $2, 'teacher', null)", [branchLead, learner]),
      /Director permission required/,
    );
    await assert.rejects(
      db.query("select public.assign_user_role_with_audit($1, $2, 'director', null)", [director, learner]),
      /Role is not assignable through this endpoint/,
    );

    const count = await db.query("select count(*)::int as count from public.role_audit_log");
    assert.equal(count.rows[0].count, 1);

    const permissions = await db.query(`
      select
        has_function_privilege('authenticated',
          'public.assign_user_role_with_audit(uuid,uuid,text,uuid)', 'EXECUTE') as authenticated_can_assign,
        has_function_privilege('service_role',
          'public.assign_user_role_with_audit(uuid,uuid,text,uuid)', 'EXECUTE') as service_can_assign
    `);
    assert.equal(permissions.rows[0].authenticated_can_assign, false);
    assert.equal(permissions.rows[0].service_can_assign, true);
  } finally {
    await db.close();
  }
});
