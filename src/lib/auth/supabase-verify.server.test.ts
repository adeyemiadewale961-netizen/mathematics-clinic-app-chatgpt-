import assert from "node:assert/strict";
import test from "node:test";
import { verifySupabaseAccessToken } from "./supabase-verify.server.ts";

const config = {
  url: "https://example.supabase.co",
  publishableKey: "sb_publishable_test_key",
};

test("verifies token with Supabase Auth and returns trusted identity fields", async () => {
  let requestedUrl = "";
  let requestedHeaders: Headers | undefined;
  const user = await verifySupabaseAccessToken(
    "access-token",
    config,
    async (input, init) => {
      requestedUrl = String(input);
      requestedHeaders = new Headers(init?.headers);
      return Response.json({ id: "123e4567-e89b-42d3-a456-426614174000", email: "student@example.com" });
    },
  );

  assert.equal(requestedUrl, "https://example.supabase.co/auth/v1/user");
  assert.equal(requestedHeaders?.get("apikey"), config.publishableKey);
  assert.equal(requestedHeaders?.get("authorization"), "Bearer access-token");
  assert.deepEqual(user, { id: "123e4567-e89b-42d3-a456-426614174000", email: "student@example.com" });
});

test("returns null when token or public configuration is missing", async () => {
  let called = false;
  const fetcher = async () => {
    called = true;
    return Response.json({});
  };

  assert.equal(await verifySupabaseAccessToken(undefined, config, fetcher), null);
  assert.equal(await verifySupabaseAccessToken("token", { url: "", publishableKey: "" }, fetcher), null);
  assert.equal(called, false);
});

test("returns null for an expired or rejected token", async () => {
  const user = await verifySupabaseAccessToken(
    "expired-token",
    config,
    async () => new Response("Unauthorized", { status: 401 }),
  );
  assert.equal(user, null);
});

test("fails closed when Supabase reports a server error", async () => {
  await assert.rejects(
    verifySupabaseAccessToken(
      "token",
      config,
      async () => new Response("Unavailable", { status: 503 }),
    ),
    /HTTP 503/,
  );
});

test("rejects non-HTTPS Supabase URLs outside localhost", async () => {
  await assert.rejects(
    verifySupabaseAccessToken(
      "token",
      { url: "http://example.supabase.co", publishableKey: "public-key" },
      async () => Response.json({ id: "123e4567-e89b-42d3-a456-426614174000" }),
    ),
    /must use HTTPS/,
  );
});


test("rejects a successful Auth response with a malformed user ID", async () => {
  await assert.rejects(
    verifySupabaseAccessToken(
      "token",
      config,
      async () => Response.json({ id: "not-a-uuid", email: "student@example.com" }),
    ),
    /valid user ID/,
  );
});
