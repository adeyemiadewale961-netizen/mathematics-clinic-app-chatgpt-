import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import test from "node:test";
import assert from "node:assert/strict";

const registryPath = new URL("../supabase/migrations/20261204001200_clinic_accounts_registry.sql", import.meta.url);
const activationPath = new URL("../supabase/migrations/20261204001400_require_complete_profile_before_activation.sql", import.meta.url);

async function setup() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key);
  `);
  await db.exec(await readFile(fileURLToPath(registryPath), "utf8"));
  await db.exec(await readFile(fileURLToPath(activationPath), "utf8"));
  return db;
}

async function insertAccount(db, values) {
  await db.query(
    `insert into public.mc_clinic_accounts
      (clinic_id, account_role, full_name, gender, salutation, account_status)
     values ($1, $2, $3, $4, $5, $6)`,
    values,
  );
}

test("central Clinic account registry enforces role IDs and safe private access", async () => {
  const db = await setup();
  try {
    const privileges = await db.query(`
      select
        has_table_privilege('anon', 'public.mc_clinic_accounts', 'select') as anon_select,
        has_table_privilege('authenticated', 'public.mc_clinic_accounts', 'select') as authenticated_select,
        has_table_privilege('service_role', 'public.mc_clinic_accounts', 'select') as service_select
    `);
    assert.equal(privileges.rows[0].anon_select, false);
    assert.equal(privileges.rows[0].authenticated_select, false);
    assert.equal(privileges.rows[0].service_select, true);

    await insertAccount(db, ["MCS01", "student", "Student One", null, null, "pending_review"]);
    await assert.rejects(
      insertAccount(db, ["BAD01", "student", "Invalid ID", "Male", null, "pending_review"]),
      /mc_clinic_accounts_clinic_id_check/,
    );
    await assert.rejects(
      insertAccount(db, ["MCT01", "unknown", "Invalid Role", "Male", "Mr", "pending_review"]),
      /mc_clinic_accounts_account_role_check/,
    );
  } finally {
    await db.close();
  }
});

test("only complete role-appropriate profiles can be activated", async () => {
  const db = await setup();
  try {
    await insertAccount(db, ["MCS01", "student", "Student One", null, null, "pending_review"]);
    await assert.rejects(
      db.query("update public.mc_clinic_accounts set account_status = 'active' where clinic_id = 'MCS01'"),
      /mc_clinic_accounts_active_profile_complete/,
    );
    await db.query("update public.mc_clinic_accounts set gender = 'Male', account_status = 'active' where clinic_id = 'MCS01'");

    await insertAccount(db, ["MCT01", "teacher", "Teacher One", "Female", null, "pending_review"]);
    await assert.rejects(
      db.query("update public.mc_clinic_accounts set account_status = 'active' where clinic_id = 'MCT01'"),
      /mc_clinic_accounts_active_profile_complete/,
    );
    await db.query("update public.mc_clinic_accounts set salutation = 'Miss', account_status = 'active' where clinic_id = 'MCT01'");

    await insertAccount(db, ["MCP01", "parent", "Parent One", "Male", "Mr", "active"]);
    await insertAccount(db, ["MCA01", "lead", "Lead One", "Female", null, "active"]);

    await assert.rejects(
      insertAccount(db, ["MCS02", "student", "Student With Title", "Male", "Mr", "active"]),
      /mc_clinic_accounts_active_profile_complete/,
    );
    await assert.rejects(
      insertAccount(db, ["MCA02", "lead", "Lead Without Gender", null, null, "active"]),
      /mc_clinic_accounts_active_profile_complete/,
    );

    const active = await db.query(
      "select clinic_id, account_role from public.mc_clinic_accounts where account_status = 'active' order by clinic_id",
    );
    assert.deepEqual(active.rows, [
      { clinic_id: "MCA01", account_role: "lead" },
      { clinic_id: "MCP01", account_role: "parent" },
      { clinic_id: "MCS01", account_role: "student" },
      { clinic_id: "MCT01", account_role: "teacher" },
    ]);
  } finally {
    await db.close();
  }
});
