import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import test from "node:test";
import assert from "node:assert/strict";

const migrationPath = new URL("../supabase/migrations/20261204000900_clinic_identity_links.sql", import.meta.url);
const migration = await readFile(fileURLToPath(migrationPath), "utf8");

async function setup() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid
      language sql stable as 'select null::uuid';
    create table public.user_roles (
      id bigint generated always as identity primary key,
      user_id uuid not null,
      role text not null,
      branch_id uuid
    );
  `);
  await db.exec(migration);
  return db;
}

test("Clinic identity migration links a legacy ID only through a global Director", async () => {
  const db = await setup();
  try {
    const director = "11111111-1111-4111-8111-111111111111";
    const learner = "22222222-2222-4222-8222-222222222222";
    const other = "33333333-3333-4333-8333-333333333333";
    const lead = "44444444-4444-4444-8444-444444444444";
    await db.query("insert into auth.users (id) values ($1), ($2), ($3), ($4)", [director, learner, other, lead]);
    await db.query(
      "insert into public.user_roles (user_id, role, branch_id) values ($1, 'director', null), ($2, 'director', $3)",
      [director, other, "55555555-5555-4555-8555-555555555555"],
    );

    const grants = await db.query(`
      select
        has_function_privilege('anon', 'public.mc_link_clinic_identity(uuid,text,uuid)', 'execute') as anon_execute,
        has_function_privilege('authenticated', 'public.mc_link_clinic_identity(uuid,text,uuid)', 'execute') as authenticated_execute,
        has_function_privilege('service_role', 'public.mc_link_clinic_identity(uuid,text,uuid)', 'execute') as service_execute,
        has_table_privilege('anon', 'public.mc_clinic_identity_links', 'select') as anon_link_read,
        has_table_privilege('authenticated', 'public.mc_clinic_identity_links', 'select') as authenticated_link_read
    `);
    assert.equal(grants.rows[0].anon_execute, false);
    assert.equal(grants.rows[0].authenticated_execute, false);
    assert.equal(grants.rows[0].service_execute, true);
    assert.equal(grants.rows[0].anon_link_read, false);
    assert.equal(grants.rows[0].authenticated_link_read, true);

    const linked = await db.query(
      "select public.mc_link_clinic_identity($1, $2, $3) as result",
      [director, "MCS 01", learner],
    );
    assert.equal(linked.rows[0].result.clinic_id, "MCS01");
    assert.equal(linked.rows[0].result.user_id, learner);

    const linkedLead = await db.query(
      "select public.mc_link_clinic_identity($1, $2, $3) as result",
      [director, "MCA 04", lead],
    );
    assert.equal(linkedLead.rows[0].result.clinic_id, "MCA04");
    assert.equal(linkedLead.rows[0].result.user_id, lead);

    const rows = await db.query(
      "select clinic_id, user_id, linked_by from public.mc_clinic_identity_links",
    );
    assert.deepEqual(rows.rows, [
      { clinic_id: "MCS01", user_id: learner, linked_by: director },
      { clinic_id: "MCA04", user_id: lead, linked_by: director },
    ]);

    const audit = await db.query(
      "select clinic_id, user_id, actor_user_id, action from public.mc_clinic_identity_link_audit",
    );
    assert.equal(audit.rows.length, 2);
    assert.equal(audit.rows[0].actor_user_id, director);
    assert.equal(audit.rows[0].action, "linked");

    await assert.rejects(
      db.query("select public.mc_link_clinic_identity($1, $2, $3)", [other, "MCS02", other]),
      /Only the global Director can link a Clinic ID/,
    );
    await assert.rejects(
      db.query("select public.mc_link_clinic_identity($1, $2, $3)", [other, "MCS02", other]),
      /Only the global Director can link a Clinic ID/,
    );
    await assert.rejects(
      db.query("select public.mc_link_clinic_identity($1, $2, $3)", [director, "MCS02", learner]),
      /duplicate key|unique constraint/i,
    );
    await assert.rejects(
      db.query("select public.mc_link_clinic_identity($1, $2, $3)", [director, "MCS02", "66666666-6666-4666-8666-666666666666"]),
      /target Supabase account does not exist/,
    );
    await assert.rejects(
      db.query("select public.mc_link_clinic_identity($1, $2, $3)", [other, "MCS03", other]),
      /Only the global Director can link a Clinic ID/,
    );
    await assert.rejects(
      db.query("select public.mc_link_clinic_identity($1, $2, $3)", [director, "BAD-ID", other]),
      /A valid Director, Clinic ID, and Supabase user are required/,
    );
    await assert.rejects(
      db.query("select public.mc_link_clinic_identity($1, $2, $3)", [director, "MCS01", other]),
      /duplicate key|unique constraint/i,
    );
    await assert.rejects(
      db.query("update public.mc_clinic_identity_links set user_id = $1 where clinic_id = 'MCS01'", [other]),
      /immutable/,
    );
    await assert.rejects(
      db.query("delete from public.mc_clinic_identity_link_audit"),
      /immutable/,
    );
  } finally {
    await db.close();
  }
});
