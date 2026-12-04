import { createFileRoute } from "@tanstack/react-router";
import { getSql } from "@/lib/db";
import { authConfigured, requireUserId } from "@/lib/auth/verify.server";
import { assertSameSiteRequest } from "@/lib/auth/isolation.server";
import { careRequestIdFromRoom } from "@/lib/multiplayer/care-room";

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });
const roomPattern = /^[A-Za-z0-9_-]{8,128}$/;
async function assertRoomAccess(room: string, userId: string) {
  let requestId: string | null;
  try { requestId = careRequestIdFromRoom(room); }
  catch { throw Object.assign(new Error("Invalid private Customer Care room"), { status: 400 }); }
  if (!requestId) return; // The separately named audio-class room remains available to signed-in users.
  const sql = await getSql();
  const rows = await sql.query<{ callerUserId: string; staffUserId: string | null }>(
    `select caller_user_id as "callerUserId", answered_by_user_id as "staffUserId"
       from care_live_calls where id = $1 and status = 'answered' limit 1`,
    [requestId],
  );
  const call = rows[0];
  if (!call || (call.callerUserId !== userId && call.staffUserId !== userId)) {
    throw Object.assign(new Error("This Customer Care call has not been answered by you or is not assigned to your account"), { status: 403 });
  }
}

async function currentUser() {
  assertSameSiteRequest();
  if (!authConfigured) {
    throw Object.assign(new Error("Secure account sign-in is not configured for calls"), { status: 503 });
  }
  return requireUserId();
}

export const Route = createFileRoute("/api/rtc")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const userId = await currentUser();
          const url = new URL(request.url);
          const room = url.searchParams.get("room") ?? "";
          const requestedName = (url.searchParams.get("name") ?? "").split("").filter((character) => { const code = character.charCodeAt(0); return code >= 32 && code !== 127; }).join("").trim().slice(0, 40);
          const displayName = requestedName || `Participant ${userId.slice(0, 5)}`;
          const since = Math.max(0, Number(url.searchParams.get("since") ?? 0) || 0);
          if (!roomPattern.test(room)) return json({ error: "Invalid room" }, 400);
          await assertRoomAccess(room, userId);
          const sql = await getSql();
          const active = await sql.query<{ count: number }>(
            "select count(*)::int as count from rtc_room_members where room_id = $1 and last_seen_at > now() - interval '45 seconds'",
            [room],
          );
          const alreadyHere = await sql.query(
            "select 1 from rtc_room_members where room_id = $1 and user_id = $2",
            [room, userId],
          );
          if (!alreadyHere.length && Number(active[0]?.count ?? 0) >= 8) return json({ error: "This audio room is full (maximum 8 participants)" }, 409);
          await sql.query(
            `insert into rtc_room_members (room_id, user_id, display_name, last_seen_at)
             values ($1, $2, $3, now())
             on conflict (room_id, user_id) do update set last_seen_at = now(), display_name = excluded.display_name`,
            [room, userId, displayName],
          );
          await sql.query("delete from rtc_room_members where last_seen_at < now() - interval '60 seconds'");
          await sql.query("delete from rtc_signals where created_at < now() - interval '10 minutes'");
          const peers = await sql.query<{ id: string; name: string }>(
            `select user_id as id, display_name as name from rtc_room_members
             where room_id = $1 and last_seen_at > now() - interval '45 seconds' order by joined_at`,
            [room],
          );
          const signals = await sql.query<{ id: number; from: string; kind: "offer" | "answer" | "ice"; payload: unknown }>(
            `select id, from_user_id as "from", kind, payload from rtc_signals
             where room_id = $1 and to_user_id = $2 and id > $3 order by id limit 200`,
            [room, userId, since],
          );
          return json({ peers, signals });
        } catch (error) {
          const status = (error as { status?: number }).status ?? 500;
          return json({ error: status === 401 ? "Sign in to join a call" : "Call signaling is unavailable" }, status);
        }
      },
      POST: async ({ request }) => {
        try {
          const userId = await currentUser();
          const body = await request.json() as Record<string, unknown>;
          const room = typeof body.room === "string" ? body.room : "";
          if (!roomPattern.test(room)) return json({ error: "Invalid room" }, 400);
          await assertRoomAccess(room, userId);
          const sql = await getSql();
          const member = await sql.query(
            "select 1 from rtc_room_members where room_id = $1 and user_id = $2 and last_seen_at > now() - interval '60 seconds'",
            [room, userId],
          );
          if (!member.length) return json({ error: "Join the room before sending call signals" }, 403);
          if (body.op === "leave") {
            await sql.query("delete from rtc_room_members where room_id = $1 and user_id = $2", [room, userId]);
            await sql.query("delete from rtc_signals where room_id = $1 and (from_user_id = $2 or to_user_id = $2)", [room, userId]);
            return json({ ok: true });
          }
          if (body.op !== "signal" || typeof body.to !== "string" || !["offer", "answer", "ice"].includes(String(body.kind))) {
            return json({ error: "Invalid signaling request" }, 400);
          }
          const payload = JSON.stringify(body.payload ?? null);
          if (payload.length > 64_000) return json({ error: "Signal is too large" }, 413);
          const target = await sql.query(
            "select 1 from rtc_room_members where room_id = $1 and user_id = $2 and last_seen_at > now() - interval '45 seconds'",
            [room, body.to],
          );
          if (!target.length || body.to === userId) return json({ error: "Call participant is not in this room" }, 404);
          await sql.query(
            "insert into rtc_signals (room_id, from_user_id, to_user_id, kind, payload) values ($1, $2, $3, $4, $5::jsonb)",
            [room, userId, body.to, body.kind, payload],
          );
          return json({ ok: true });
        } catch (error) {
          const status = (error as { status?: number }).status ?? 500;
          return json({ error: status === 401 ? "Sign in to join a call" : "Call signaling is unavailable" }, status);
        }
      },
    },
  },
});
