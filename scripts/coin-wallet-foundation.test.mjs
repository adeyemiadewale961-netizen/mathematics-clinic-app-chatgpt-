import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import test from "node:test";
import assert from "node:assert/strict";

const migrations = [
  "../supabase/migrations/20261204000700_coin_wallet_foundation.sql",
  "../supabase/migrations/20261204000800_points_wallet_foundation.sql",
];

async function setup() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid
      language sql stable as $$ select null::uuid $$;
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
  for (const path of migrations) {
    const url = new URL(path, import.meta.url);
    await db.exec(await readFile(fileURLToPath(url), "utf8"));
  }
  return db;
}

test("coin and points wallet foundations enforce atomic balances and idempotency", async () => {
  const db = await setup();
  try {
    const user = "44444444-4444-4444-8444-444444444444";
    await db.query("insert into auth.users (id) values ($1)", [user]);

    const credit = await db.query(
      "select public.mc_wallet_post_transaction($1, 100, 'admin_adjustment', 'wallet-credit-001') as result",
      [user],
    );
    assert.equal(credit.rows[0].result.balance, 100);
    assert.equal(credit.rows[0].result.duplicate, false);

    const debit = await db.query(
      "select public.mc_wallet_post_transaction($1, -25, 'daily_practice', 'practice-day-001') as result",
      [user],
    );
    assert.equal(debit.rows[0].result.balance, 75);

    const replay = await db.query(
      "select public.mc_wallet_post_transaction($1, -25, 'daily_practice', 'practice-day-001') as result",
      [user],
    );
    assert.equal(replay.rows[0].result.duplicate, true);
    assert.equal(replay.rows[0].result.balance, 75);

    await assert.rejects(
      db.query("select public.mc_wallet_post_transaction($1, -30, 'daily_practice', 'practice-day-001')", [user]),
      /different coin transaction/,
    );
    await assert.rejects(
      db.query("select public.mc_wallet_post_transaction($1, -1000, 'daily_practice', 'practice-day-002')", [user]),
      /Insufficient coin balance/,
    );

    const points = await db.query(
      "select public.mc_points_post_transaction($1, 1000, 'correct_answer_reward', 'points-credit-001') as result",
      [user],
    );
    assert.equal(points.rows[0].result.balance, 1000);

    const conversion = await db.query(
      "select public.mc_points_redeem_for_coins($1, 'points-convert-001') as result",
      [user],
    );
    assert.equal(conversion.rows[0].result.points_spent, 1000);
    assert.equal(conversion.rows[0].result.coins_credited, 50);
    assert.equal(conversion.rows[0].result.points_balance, 0);
    assert.equal(conversion.rows[0].result.coin_balance, 125);

    const conversionReplay = await db.query(
      "select public.mc_points_redeem_for_coins($1, 'points-convert-001') as result",
      [user],
    );
    assert.equal(conversionReplay.rows[0].result.duplicate, true);
    assert.equal(conversionReplay.rows[0].result.coin_balance, 125);

    const ledger = await db.query(
      "select count(*)::int as count from public.mc_coin_ledger where user_id = $1",
      [user],
    );
    assert.equal(ledger.rows[0].count, 3);

    const permissions = await db.query(`
      select
        has_function_privilege('authenticated',
          'public.mc_wallet_post_transaction(uuid,integer,text,text,uuid,text,text,jsonb)', 'EXECUTE') as can_post_coins,
        has_function_privilege('authenticated',
          'public.mc_points_post_transaction(uuid,integer,text,text,uuid,text,text,jsonb)', 'EXECUTE') as can_post_points
    `);
    assert.equal(permissions.rows[0].can_post_coins, false);
    assert.equal(permissions.rows[0].can_post_points, false);

    await assert.rejects(
      db.query("update public.mc_coin_ledger set coin_delta = 999 where user_id = $1", [user]),
      /append-only/,
    );
  } finally {
    await db.close();
  }
});
