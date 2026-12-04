import { createFileRoute } from "@tanstack/react-router";
import { randomUUID } from "node:crypto";
import { getSql } from "@/lib/db";
import { authConfigured, requireUserId } from "@/lib/auth/verify.server";
import { assertSameSiteRequest } from "@/lib/auth/isolation.server";

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

async function identity() {
  assertSameSiteRequest();
  if (!authConfigured) throw Object.assign(new Error("Secure sign-in is required"), { status: 503 });
  return requireUserId();
}

function isCareStaff(userId: string) {
  // Configure CARE_STAFF_USER_IDS as a comma-separated server-only allowlist.
  // Never accept staff status or user IDs from the browser.
  const allowed = (process.env.CARE_STAFF_USER_IDS ?? "")
    .split(",").map((value) => value.trim()).filter(Boolean);
  return allowed.includes(userId);
}

export const Route = createFileRoute("/api/care-calls")({
  server: {
    handlers: {
      GET: async () => {
        try {
          const userId = await identity();
          const sql = await getSql();
          if (isCareStaff(userId)) {
            const queue = await sql.query(
              `select id, caller_user_id as "callerUserId", topic, status,
                      assigned_staff_user_id as "assignedStaffUserId",
                      created_at as "createdAt", assigned_at as "assignedAt"
                 from care_call_requests
                where status in ('queued', 'assigned')
                order by case when status = 'queued' then 0 else 1 end, created_at
                limit 100`,
            );
            return json({ staff: true, queue });
          }
          const requests = await sql.query(
            `select id, topic, status, created_at as "createdAt", assigned_at as "assignedAt",
                      assigned_staff_user_id as "assignedStaffUserId"
               from care_call_requests where caller_user_id = $1
               order by created_at desc limit 5`, [userId],
          );
          return json({ staff: false, requests });
        } catch (error) {
          const status = (error as { status?: number }).status ?? 500;
          return json({ error: status === 401 ? "Please sign in" : "Customer Care queue is unavailable" }, status);
        }
      },
      POST: async ({ request }) => {
        try {
          const userId = await identity();
          const body = await request.json() as { op?: unknown; topic?: unknown; id?: unknown };
          const sql = await getSql();
          if (body.op === "request") {
            const topic = typeof body.topic === "string"
              ? Array.from(body.topic, (character) => { const code = character.charCodeAt(0); return code < 32 || code === 127 ? " " : character; }).join("").trim().slice(0, 240)
              : "General assistance";
            const active = await sql.query<{ id: string }>(
              "select id from care_call_requests where caller_user_id = $1 and status in ('queued', 'assigned') order by created_at desc limit 1",
              [userId],
            );
            if (active.length) return json({ id: active[0].id, alreadyQueued: true }, 200);
            const id = randomUUID();
            await sql.query(
              "insert into care_call_requests (id, caller_user_id, topic) values ($1, $2, $3)",
              [id, userId, topic || "General assistance"],
            );
            return json({ id, status: "queued" }, 201);
          }
          if (body.op === "cancel") {
            if (typeof body.id !== "string") return json({ error: "Request ID is required" }, 400);
            const changed = await sql.query(
              `update care_call_requests set status = 'cancelled', updated_at = now()
                where id = $1 and caller_user_id = $2 and status = 'queued' returning id`,
              [body.id, userId],
            );
            return changed.length ? json({ ok: true }) : json({ error: "Only your waiting request can be cancelled" }, 409);
          }
          if (body.op === "assign" || body.op === "complete") {
            if (!isCareStaff(userId)) return json({ error: "Customer Care staff access is required" }, 403);
            if (typeof body.id !== "string") return json({ error: "Request ID is required" }, 400);
            if (body.op === "assign") {
              const changed = await sql.query(
                `update care_call_requests set status = 'assigned', assigned_staff_user_id = $2,
                        assigned_at = now(), updated_at = now()
                  where id = $1 and status = 'queued' returning id`, [body.id, userId],
              );
              return changed.length ? json({ ok: true, status: "assigned" }) : json({ error: "Request is no longer waiting" }, 409);
            }
            const changed = await sql.query(
              `update care_call_requests set status = 'completed', completed_at = now(), updated_at = now()
                where id = $1 and assigned_staff_user_id = $2 and status = 'assigned' returning id`,
              [body.id, userId],
            );
            return changed.length ? json({ ok: true, status: "completed" }) : json({ error: "You cannot complete this request" }, 403);
          }
          return json({ error: "Unknown queue operation" }, 400);
        } catch (error) {
          const status = (error as { status?: number }).status ?? 500;
          return json({ error: status === 401 ? "Please sign in" : "Could not update the Customer Care queue" }, status);
        }
      },
    },
  },
});
