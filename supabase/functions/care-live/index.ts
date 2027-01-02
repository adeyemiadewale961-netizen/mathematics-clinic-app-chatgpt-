import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

const staffAllowlist = () => new Set((Deno.env.get("CARE_STAFF_USER_IDS") ?? "").split(",").map(v => v.trim()).filter(Boolean));
const managementRoles = new Set(["director", "admin", "lead", "lead_admin", "manager"]);
const staffRoles = new Set([...managementRoles, "customer_care"]);

async function roleFor(admin: ReturnType<typeof createClient>, userId: string): Promise<string> {
  const { data: grants, error } = await admin.from("user_roles").select("role,branch_id")
    .eq("user_id", userId).order("branch_id", { ascending: true, nullsFirst: true });
  if (error) throw new Error("Could not verify Clinic account role");
  const global = (grants ?? []).find((g: {role:string;branch_id:string|null}) => g.branch_id == null && staffRoles.has(String(g.role).toLowerCase()));
  if (global) return String(global.role).toLowerCase();
  const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
    .select("clinic_id").eq("user_id", userId).maybeSingle();
  if (identityError) throw new Error("Could not verify Clinic account role");
  if (identity?.clinic_id) {
    const { data: account, error: accountError } = await admin.from("mc_clinic_accounts")
      .select("account_role").eq("clinic_id", identity.clinic_id).maybeSingle();
    if (accountError) throw new Error("Could not verify Clinic account role");
    if (account?.account_role) return String(account.account_role).toLowerCase();
  }
  if (staffAllowlist().has(userId)) return "customer_care";
  return "unknown";
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "GET" && request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Please sign in" }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "Server configuration is incomplete" }, 500);

  const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Please sign in" }, 401);
  const userId = auth.user.id;
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  let role: string;
  try { role = await roleFor(admin, userId); }
  catch (error) { return json({ error: error instanceof Error ? error.message : "Could not verify account role" }, 500); }
  const staff = staffRoles.has(role);
  const careStaff = role === "customer_care" || staffAllowlist().has(userId);
  const globalDirector = role === "director";
  const { data: settings, error: settingsError } = await admin.from("mc_app_settings")
    .select("counselor_calls_enabled,call_customer_care_enabled,call_admin_to_admin_enabled,call_admin_to_global_director_enabled,call_parent_to_parent_enabled,call_teacher_to_teacher_enabled,call_student_to_student_enabled,call_parent_to_student_enabled,call_parent_to_teacher_enabled,call_teacher_to_student_enabled")
    .eq("id", true).maybeSingle();
  if (settingsError || !settings) return json({ error: "Calling settings could not be checked" }, 500);
  const permissions = {
    customerCare: Boolean(settings.call_customer_care_enabled),
    adminToAdmin: Boolean(settings.call_admin_to_admin_enabled),
    adminToGlobalDirector: Boolean(settings.call_admin_to_global_director_enabled),
    parentToParent: Boolean(settings.call_parent_to_parent_enabled),
    teacherToTeacher: Boolean(settings.call_teacher_to_teacher_enabled),
    studentToStudent: Boolean(settings.call_student_to_student_enabled),
    parentToStudent: Boolean(settings.call_parent_to_student_enabled),
    parentToTeacher: Boolean(settings.call_parent_to_teacher_enabled),
    teacherToStudent: Boolean(settings.call_teacher_to_student_enabled),
  };
  const customerCareEnabled = permissions.customerCare && Boolean(settings.counselor_calls_enabled);

  if (request.method === "GET") {
    const staleBefore = new Date(Date.now() - 90_000).toISOString();
    const { error: staleCallError } = await admin.from("care_live_calls")
      .update({ status: "missed", ended_at: new Date().toISOString() })
      .eq("status", "ringing").lt("created_at", staleBefore);
    if (staleCallError) return json({ error: "Call status could not be refreshed" }, 500);
    if (staff) {
      const { data: historyRows, error: historyError } = await admin.from("care_live_calls")
        .select("id,caller_user_id,status,created_at,answered_at,ended_at,answered_by_user_id")
        .is("callee_user_id", null).order("created_at", { ascending: false }).limit(50);
      if (historyError) return json({ error: "Call history is unavailable" }, 500);
      const history = (historyRows ?? []).map(call => ({ id: call.id, callerUserId: call.caller_user_id, status: call.status, createdAt: call.created_at, answeredAt: call.answered_at, endedAt: call.ended_at, answeredByUserId: call.answered_by_user_id }));
      const { data, error } = await admin.from("care_live_calls")
        .select("id,caller_user_id,callee_user_id,answered_by_user_id,status,created_at,media_mode")
        .in("status", ["ringing", "answered"])
        .or(`callee_user_id.eq.${userId},callee_user_id.is.null`)
        .order("created_at", { ascending: false }).limit(30);
      if (error) return json({ error: "Calling is unavailable" }, 500);
      const calls = (data ?? []).filter(call =>
        call.callee_user_id === userId ||
        (call.callee_user_id == null && customerCareEnabled && (call.status === "ringing" || call.answered_by_user_id === userId))
      );
      const { data: outgoing, error: outgoingError } = await admin.from("care_live_calls")
        .select("id,status,created_at,media_mode,callee_user_id")
        .eq("caller_user_id", userId).in("status", ["ringing", "answered"])
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (outgoingError) return json({ error: "Calling is unavailable" }, 500);
      return json({ staff: true, role, globalDirector, callsEnabled: customerCareEnabled || permissions.adminToAdmin || permissions.adminToGlobalDirector,
        permissions, history, calls: calls.map(call => ({ id: call.id, callerUserId: call.caller_user_id, calleeUserId: call.callee_user_id, status: call.status, createdAt: call.created_at, mediaMode: call.media_mode ?? "audio" })),
        call: outgoing ? { id: outgoing.id, status: outgoing.status, createdAt: outgoing.created_at, mediaMode: outgoing.media_mode ?? "audio" } : null });
    }
    const [{ data, error }, { data: incoming, error: incomingError }, { data: historyRows, error: historyError }] = await Promise.all([
      admin.from("care_live_calls").select("id,status,created_at,answered_at,media_mode,callee_user_id")
        .eq("caller_user_id", userId).in("status", ["ringing", "answered"])
        .order("created_at", { ascending: false }).limit(1).maybeSingle(),
      admin.from("care_live_calls").select("id,caller_user_id,callee_user_id,status,created_at,media_mode")
        .eq("callee_user_id", userId).in("status", ["ringing", "answered"])
        .gt("created_at", new Date(Date.now() - 30 * 60 * 1000).toISOString())
        .order("created_at", { ascending: false }).limit(10),
      admin.from("care_live_calls").select("id,caller_user_id,status,created_at,answered_at,ended_at")
        .eq("caller_user_id", userId).order("created_at", { ascending: false }).limit(50),
    ]);
    if (error || incomingError || historyError) return json({ error: "Calling is unavailable" }, 500);
    const history = (historyRows ?? []).map(call => ({ id: call.id, callerUserId: call.caller_user_id, status: call.status, createdAt: call.created_at, answeredAt: call.answered_at, endedAt: call.ended_at }));
    return json({ staff: false, role, history, callsEnabled: customerCareEnabled || permissions.parentToParent || permissions.teacherToTeacher || permissions.studentToStudent || permissions.parentToStudent || permissions.parentToTeacher || permissions.teacherToStudent, permissions,
      call: data && (data.callee_user_id != null || customerCareEnabled) ? { id: data.id, status: data.status, createdAt: data.created_at, answeredAt: data.answered_at, mediaMode: data.media_mode ?? "audio" } : null,
      calls: (incoming ?? []).map(call => ({ id: call.id, callerUserId: call.caller_user_id, calleeUserId: call.callee_user_id, status: call.status, createdAt: call.created_at, mediaMode: call.media_mode ?? "audio" })) });
  }

  let body: { op?: string; id?: string; media_mode?: "audio" | "video"; callee_user_id?: string; permissions?: Record<string, unknown> };
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "A JSON object is required" }, 400);

  if (body.op === "get_permissions") {
    if (!globalDirector) return json({ error: "Only the Global Director can manage calling permissions" }, 403);
    return json({ permissions });
  }
  if (body.op === "set_permissions") {
    if (!globalDirector) return json({ error: "Only the Global Director can manage calling permissions" }, 403);
    const p = body.permissions ?? {};
    const keys: Record<string,string> = {
      customerCare:"call_customer_care_enabled", adminToAdmin:"call_admin_to_admin_enabled",
      adminToGlobalDirector:"call_admin_to_global_director_enabled", parentToParent:"call_parent_to_parent_enabled",
      teacherToTeacher:"call_teacher_to_teacher_enabled", studentToStudent:"call_student_to_student_enabled",
      parentToStudent:"call_parent_to_student_enabled", parentToTeacher:"call_parent_to_teacher_enabled",
      teacherToStudent:"call_teacher_to_student_enabled",
    };
    const patch: Record<string,boolean> = {};
    for (const [key, column] of Object.entries(keys)) {
      if (typeof p[key] !== "boolean") return json({ error: "Every calling permission must be explicitly true or false" }, 400);
      patch[column] = p[key] as boolean;
    }
    const { error } = await admin.from("mc_app_settings").update({ ...patch, counselor_calls_enabled: patch.call_customer_care_enabled, counselor_calls_provider_ready: true, updated_by: userId, updated_at: new Date().toISOString() }).eq("id", true);
    if (error) return json({ error: "Calling permissions could not be saved" }, 500);
    return json({ ok: true });
  }

  if (body.op === "dial") {
    const mediaMode = body.media_mode === "video" ? "video" : "audio";
    const targetId = typeof body.callee_user_id === "string" ? body.callee_user_id : null;
    if (targetId) {
      if (targetId === userId) return json({ error: "You cannot call your own account" }, 400);
      let targetRole: string;
      try { targetRole = await roleFor(admin, targetId); } catch { return json({ error: "The recipient role could not be verified" }, 500); }
      const customerRolePair = new Set([role, targetRole]);
      let permitted = false;
      if (managementRoles.has(role) && managementRoles.has(targetRole)) {
        const toDirector = targetRole === "director";
        permitted = toDirector ? permissions.adminToGlobalDirector : permissions.adminToAdmin;
      } else if ((careStaff || managementRoles.has(role)) && ["parent", "teacher", "student"].includes(targetRole)) {
        permitted = permissions.customerCare;
      } else if (customerRolePair.has("parent") && customerRolePair.has("student")) {
        permitted = permissions.parentToStudent;
      } else if (customerRolePair.has("parent") && customerRolePair.has("teacher")) {
        permitted = permissions.parentToTeacher;
      } else if (customerRolePair.has("teacher") && customerRolePair.has("student")) {
        permitted = permissions.teacherToStudent;
      } else if (role === "parent" && targetRole === "parent") {
        permitted = permissions.parentToParent;
      } else if (role === "teacher" && targetRole === "teacher") {
        permitted = permissions.teacherToTeacher;
      } else if (role === "student" && targetRole === "student") {
        permitted = permissions.studentToStudent;
      }
      if (!permitted) return json({ error: "This type of Clinic call is disabled by the Global Director" }, 423);
      const { data: existing, error: lookupError } = await admin.from("care_live_calls")
        .select("id,media_mode").eq("caller_user_id", userId).eq("callee_user_id", targetId)
        .in("status", ["ringing", "answered"]).gt("created_at", new Date(Date.now() - 30 * 60 * 1000).toISOString())
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (lookupError) return json({ error: "Could not start the call" }, 500);
      if (existing) return json({ id: existing.id, alreadyActive: true, mediaMode: existing.media_mode ?? "audio" });
      const id = crypto.randomUUID();
      const { error } = await admin.from("care_live_calls").insert({ id, caller_user_id: userId, callee_user_id: targetId, media_mode: mediaMode });
      if (error) return json({ error: "Could not start the call" }, 500);
      return json({ id, status: "ringing", mediaMode }, 201);
    }
    if (staff || !customerCareEnabled) return json({ error: "Customer Care calling is not enabled for this account" }, 403);
    if (!["student", "parent", "teacher"].includes(role)) return json({ error: "This account cannot start calls" }, 403);
    const { data: existing, error: lookupError } = await admin.from("care_live_calls")
      .select("id,media_mode").eq("caller_user_id", userId).is("callee_user_id", null)
      .in("status", ["ringing", "answered"]).gt("created_at", new Date(Date.now() - 30 * 60 * 1000).toISOString())
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (lookupError) return json({ error: "Could not start the call" }, 500);
    if (existing) return json({ id: existing.id, alreadyActive: true, mediaMode: existing.media_mode ?? "audio" });
    const id = crypto.randomUUID();
    const { error } = await admin.from("care_live_calls").insert({ id, caller_user_id: userId, media_mode: mediaMode });
    if (error) return json({ error: "Could not start the call" }, 500);
    return json({ id, status: "ringing", mediaMode }, 201);
  }

  if (typeof body.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id)) return json({ error: "A valid call ID is required" }, 400);
  if (body.op === "answer" || body.op === "decline") {
    const { data: call, error: callError } = await admin.from("care_live_calls")
      .select("caller_user_id,callee_user_id").eq("id", body.id).eq("status", "ringing").maybeSingle();
    if (callError) return json({ error: "Could not load the call" }, 500);
    if (!call) return json({ error: "This call is no longer ringing" }, 409);
    const isCustomerCareCall = call.callee_user_id == null && staff && customerCareEnabled;
    const isTargetedCall = call.callee_user_id === userId;
    if (!isCustomerCareCall && !isTargetedCall) return json({ error: "This call is not assigned to your account" }, 403);
    const patch = body.op === "answer"
      ? { status: "answered", answered_at: new Date().toISOString(), answered_by_user_id: userId }
      : { status: "declined", ended_at: new Date().toISOString() };
    const { data, error } = await admin.from("care_live_calls").update(patch).eq("id", body.id).eq("status", "ringing").select("id").maybeSingle();
    if (error) return json({ error: "Could not update the call" }, 500);
    return data ? json({ ok: true, status: body.op === "answer" ? "answered" : "declined" }) : json({ error: "This call is no longer ringing" }, 409);
  }

  if (body.op === "end") {
    const { data: call, error: lookupError } = await admin.from("care_live_calls")
      .select("caller_user_id,callee_user_id,answered_by_user_id,status")
      .eq("id", body.id).maybeSingle();
    if (lookupError) return json({ error: "Could not check the call status" }, 500);
    if (!call) return json({ error: "This call could not be found" }, 404);
    const isParticipant = call.caller_user_id === userId || call.callee_user_id === userId || call.answered_by_user_id === userId;
    if (!isParticipant) return json({ error: "You cannot end this call" }, 403);
    if (!["ringing", "answered"].includes(call.status)) return json({ ok: true, alreadyEnded: true });
    const { data, error } = await admin.from("care_live_calls")
      .update({ status: "ended", ended_at: new Date().toISOString() })
      .eq("id", body.id).in("status", ["ringing", "answered"])
      .select("id").maybeSingle();
    if (error) return json({ error: "Could not end the call" }, 500);
    if (data) return json({ ok: true });
    const { data: latest, error: latestError } = await admin.from("care_live_calls")
      .select("status").eq("id", body.id).maybeSingle();
    if (latestError) return json({ error: "Could not confirm the call status" }, 500);
    if (latest && !["ringing", "answered"].includes(latest.status)) return json({ ok: true, alreadyEnded: true });
    return json({ error: "The call changed before it could be ended. Please try again." }, 409);
  }

  return json({ error: "Unknown call action" }, 400);
});
