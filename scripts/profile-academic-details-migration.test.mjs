import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import test from "node:test";
import assert from "node:assert/strict";

const migrations = [
  "../supabase/migrations/20261204000100_profiles_and_roles.sql",
  "../supabase/migrations/20261204001000_profile_academic_details.sql",
];

test("profile extension stores clinic details and rejects invalid academic data", async () => {
  const db = new PGlite();
  try {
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
    for (const path of migrations) {
      const url = new URL(path, import.meta.url);
      await db.exec(await readFile(fileURLToPath(url), "utf8"));
    }

    const userId = "11111111-1111-4111-8111-111111111111";
    await db.query(
      "insert into auth.users (id, raw_user_meta_data) values ($1, $2::jsonb)",
      [userId, JSON.stringify({ full_name: "Clinic Learner", avatar_url: "https://example.com/avatar.png" })],
    );
    await db.query(
      "update public.user_profiles set phone = $2, country = $3, state = $4, gender = $5, birth_year = $6, academic_level = $7 where user_id = $1",
      [userId, "+2348000000000", "Nigeria", "Rivers", "Prefer not to say", 2012, 2],
    );
    const profile = await db.query(
      "select display_name, phone, country, state, gender, birth_year, academic_level from public.user_profiles where user_id = $1",
      [userId],
    );
    assert.deepEqual(profile.rows[0], {
      display_name: "Clinic Learner",
      phone: "+2348000000000",
      country: "Nigeria",
      state: "Rivers",
      gender: "Prefer not to say",
      birth_year: 2012,
      academic_level: 2,
    });

    await assert.rejects(
      db.query("update public.user_profiles set academic_level = 4 where user_id = $1", [userId]),
      /user_profiles_academic_level_check/,
    );
    await assert.rejects(
      db.query("update public.user_profiles set birth_year = 1800 where user_id = $1", [userId]),
      /user_profiles_birth_year_check/,
    );
  } finally {
    await db.close();
  }
});
