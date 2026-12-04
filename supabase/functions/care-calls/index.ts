import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

function isStaff(userId: string): boolean {
  return (Deno.env.get("CARE_STAFF_USER_IDS") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .includes(userId);
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "GET" && request.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  const authorization = request.headers.get("Authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Unauthorized" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceRoleKey) {
    return json({ error: "Server configuration is incomplete" }, 500);
  }

  const auth = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await auth.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Unauthorized" }, 401);

  const userId = authData.user.id;
  const staff = isStaff(userId);
  const db = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (request.method === "GET") {
    if (staff) {
      const { data, error } = await db
        .from("care_call_requests")
        .select("id, caller_user_id, topic, status, assigned_staff_user_id, created_at, assigned_at")
        .in("status", ["queued", "assigned"])
        .order("status", { ascending: true })
        .order("created_at", { ascending: true })
        .limit(100);
      if (error) return json({ error: "Customer Care queue is unavailable" }, 500);
      const queue = (data ?? [])
        .sort((a, b) => {
          const priority = (a.status === "queued" ? 0 : 1) - (b.status === "queued" ? 0 : 1);
          return priority || a.created_at.localeCompare(b.created_at);
        })
        .map((row) => ({
          id: row.id,
          callerUserId: row.caller_user_id,
          topic: row.topic,
          status: row.status,
          assignedStaffUserId: row.assigned_staff_user_id,
          createdAt: row.created_at,
          assignedAt: row.assigned_at,
        }));
      return json({ staff: true, queue });
    }

    const { data, error } = await db
      .from("care_call_requests")
      .select("id, topic, status, created_at, assigned_at, assigned_staff_user_id")
      .eq("caller_user_id", userId)
      .order("created_at", { ascending: false })
      .limit(5);
    if (error) return json({ error: "Customer Care queue is unavailable" }, 500);
    const requests = (data ?? []).map((row) => ({
      id: row.id,
      topic: row.topic,
      status: row.status,
      createdAt: row.created_at,
      assignedAt: row.assigned_at,
      assignedStaffUserId: row.assigned_staff_user_id,
    }));
    return json({ staff: false, requests });
  }

  let body: { op?: unknown; topic?: unknown; id?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "A JSON object is required" }, 400);
  }

  if (body.op === "request") {
    if (staff) return json({ error: "Staff accounts cannot request Customer Care" }, 403);
    const topic = typeof body.topic === "string"
      ? Array.from(body.topic, (character) => {
          const code = character.charCodeAt(0);
          return code < 32 || code === 127 ? " " : character;
        }).join("").trim().slice(0, 240)
      : "General assistance";

    const { data: existing, error: lookupError } = await db
      .from("care_call_requests")
      .select("id")
      .eq("caller_user_id", userId)
      .in("status", ["queued", "assigned"])
      .order("created_at", { ascending: false })
      .limit(1);
    if (lookupError) return json({ error: "Could not check your existing request" }, 500);
    if (existing?.length) return json({ id: existing[0].id, alreadyQueued: true });

    const id = crypto.randomUUID();
    const { error } = await db.from("care_call_requests").insert({
      id,
      caller_user_id: userId,
      topic: topic || "General assistance",
    });
    if (error) return json({ error: "Could not create your Customer Care request" }, 500);
    return json({ id, status: "queued" }, 201);
  }

  if (body.op === "cancel") {
    if (typeof body.id !== "string" || !body.id.trim()) {
      return json({ error: "Request ID is required" }, 400);
    }
    const { data, error } = await db
      .from("care_call_requests")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("id", body.id)
      .eq("caller_user_id", userId)
      .eq("status", "queued")
      .select("id");
    if (error) return json({ error: "Could not cancel your request" }, 500);
    return data?.length
      ? json({ ok: true })
      : json({ error: "Only your waiting request can be cancelled" }, 409);
  }

  if (body.op === "assign" || body.op === "complete") {
    if (!staff) return json({ error: "Customer Care staff access is required" }, 403);
    if (typeof body.id !== "string" || !body.id.trim()) {
      return json({ error: "Request ID is required" }, 400);
    }

    if (body.op === "assign") {
      const now = new Date().toISOString();
      const { data, error } = await db
        .from("care_call_requests")
        .update({
          status: "assigned",
          assigned_staff_user_id: userId,
          assigned_at: now,
          updated_at: now,
        })
        .eq("id", body.id)
        .eq("status", "queued")
        .select("id");
      if (error) return json({ error: "Could not assign this request" }, 500);
      return data?.length
        ? json({ ok: true, status: "assigned" })
        : json({ error: "Request is no longer waiting" }, 409);
    }

    const { data, error } = await db
      .from("care_call_requests")
      .update({ status: "completed", completed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", body.id)
      .eq("assigned_staff_user_id", userId)
      .eq("status", "assigned")
      .select("id");
    if (error) return json({ error: "Could not complete this request" }, 500);
    return data?.length
      ? json({ ok: true, status: "completed" })
      : json({ error: "You cannot complete this request" }, 403);
  }

  return json({ error: "Unknown queue operation" }, 400);
});
