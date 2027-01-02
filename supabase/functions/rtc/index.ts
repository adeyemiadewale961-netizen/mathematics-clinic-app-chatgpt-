import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const roomPattern = /^[A-Za-z0-9_-]{8,128}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{12}$/i;
const managementRoles = new Set(["director", "admin", "lead", "lead_admin", "manager"]);
const customerRoles = new Set(["parent", "teacher", "student"]);
const careAllowlist = new Set((Deno.env.get("CARE_STAFF_USER_IDS") ?? "").split(",").map(v => v.trim()).filter(Boolean));

async function roleFor(admin: ReturnType<typeof createClient>, userId: string): Promise<string> {
  const { data: grants, error } = await admin.from("user_roles").select("role,branch_id").eq("user_id", userId);
  if (error) throw new Error("Call role lookup failed");
  const global = (grants ?? []).find((g: {role:string;branch_id:string|null}) => g.branch_id == null && managementRoles.has(String(g.role).toLowerCase()));
  if (global) return String(global.role).toLowerCase();
  if ((grants ?? []).some((g: {role:string;branch_id:string|null}) => g.branch_id == null && String(g.role).toLowerCase() === "customer_care")) return "customer_care";
  const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id", userId).maybeSingle();
  if (identityError) throw new Error("Call role lookup failed");
  if (identity?.clinic_id) {
    const { data: account, error: accountError } = await admin.from("mc_clinic_accounts").select("account_role").eq("clinic_id", identity.clinic_id).maybeSingle();
    if (accountError) throw new Error("Call role lookup failed");
    if (account?.account_role) return String(account.account_role).toLowerCase();
  }
  return careAllowlist.has(userId) ? "customer_care" : "unknown";
}

async function callPermissionAllows(admin: ReturnType<typeof createClient>, callerId: string, calleeId: string | null, answeredById: string | null): Promise<boolean> {
  const { data: settings, error } = await admin.from("mc_app_settings")
    .select("counselor_calls_enabled,call_customer_care_enabled,call_admin_to_admin_enabled,call_admin_to_global_director_enabled,call_parent_to_parent_enabled,call_teacher_to_teacher_enabled,call_student_to_student_enabled,call_parent_to_student_enabled,call_parent_to_teacher_enabled,call_teacher_to_student_enabled")
    .eq("id", true).maybeSingle();
  if (error || !settings) return false;
  const callerRole = await roleFor(admin, callerId);
  const targetId = calleeId ?? answeredById;
  if (!targetId) return false;
  const targetRole = await roleFor(admin, targetId);
  const callerCare = callerRole === "customer_care" || careAllowlist.has(callerId);
  const targetCare = targetRole === "customer_care" || careAllowlist.has(targetId);
  const customerCareEnabled = Boolean(settings.call_customer_care_enabled && settings.counselor_calls_enabled);
  if (calleeId == null && customerRoles.has(callerRole) && (targetCare || managementRoles.has(targetRole))) return customerCareEnabled;
  if ((callerCare || managementRoles.has(callerRole)) && customerRoles.has(targetRole)) return customerCareEnabled;
  if (targetCare && customerRoles.has(callerRole)) return customerCareEnabled;
  if (managementRoles.has(callerRole) && managementRoles.has(targetRole)) {
    return targetRole === "director" ? Boolean(settings.call_admin_to_global_director_enabled) : Boolean(settings.call_admin_to_admin_enabled);
  }
  const pair = new Set([callerRole, targetRole]);
  if (callerRole === "parent" && targetRole === "parent") return Boolean(settings.call_parent_to_parent_enabled);
  if (callerRole === "teacher" && targetRole === "teacher") return Boolean(settings.call_teacher_to_teacher_enabled);
  if (callerRole === "student" && targetRole === "student") return Boolean(settings.call_student_to_student_enabled);
  if (pair.has("parent") && pair.has("student")) return Boolean(settings.call_parent_to_student_enabled);
  if (pair.has("parent") && pair.has("teacher")) return Boolean(settings.call_parent_to_teacher_enabled);
  if (pair.has("teacher") && pair.has("student")) return Boolean(settings.call_teacher_to_student_enabled);
  return false;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in to join a call" }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "Server configuration is incomplete" }, 500);

  const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Sign in to join a call" }, 401);
  const userId = auth.user.id;
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  let body: { op?: unknown; room?: unknown; name?: unknown; since?: unknown; to?: unknown; kind?: unknown; payload?: unknown };
  try { body = await request.json(); }
  catch { return json({ error: "Invalid JSON body" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "A JSON object is required" }, 400);

  const room = typeof body.room === "string" ? body.room : "";
  if (!roomPattern.test(room)) return json({ error: "Invalid room" }, 400);

  // Customer Care rooms are private to the learner who dialled and the staff
  // account that answered that exact direct call. Generic audio-class rooms
  // remain available to signed-in users, as before.
  if (room.startsWith("care-")) {
    const callId = room.slice(5);
    if (!uuidPattern.test(callId)) return json({ error: "Invalid private Customer Care room" }, 400);
    const { data: call, error } = await admin.from("care_live_calls")
      .select("caller_user_id,callee_user_id,answered_by_user_id,status")
      .eq("id", callId).maybeSingle();
    if (error) return json({ error: "Call authorization is unavailable" }, 500);
    if (!call || (call.caller_user_id !== userId && call.answered_by_user_id !== userId)) {
      return json({ error: "This private call is not assigned to your account" }, 403);
    }
    if (call.status !== "answered" && !(body.op === "leave" && call.status === "ended")) {
      return json({ error: "This call is not active" }, 403);
    }
    if (call.status === "answered") {
      try {
        if (!await callPermissionAllows(admin, call.caller_user_id, call.callee_user_id, call.answered_by_user_id)) {
          return json({ error: "This call permission has been disabled by the Global Director" }, 423);
        }
      } catch { return json({ error: "Call permissions could not be verified" }, 503); }
    }
  }

  // Paid live lessons use a private, booking-bound room with exactly two
  // participants: the learner and the Director-assigned teacher.
  if (room.startsWith("live-")) {
    const bookingId = room.slice(5);
    if (!uuidPattern.test(bookingId)) return json({ error: "Invalid private live-class room" }, 400);
    const { data: booking, error } = await admin.from("mc_live_session_bookings")
      .select("customer_user_id,learner_user_id,assigned_teacher_user_id,booking_status,payment_status,media_mode")
      .eq("id", bookingId).maybeSingle();
    if (error) return json({ error: "Live-class authorization is unavailable" }, 500);
    if (!booking || booking.booking_status !== "in_progress" || booking.payment_status !== "paid") {
      return json({ error: "This live lesson is not currently active and paid." }, 409);
    }
    const learnerId = booking.learner_user_id ?? booking.customer_user_id;
    if (userId !== learnerId && userId !== booking.assigned_teacher_user_id) {
      return json({ error: "Only the booked learner and assigned teacher can join this live lesson." }, 403);
    }
    if (booking.media_mode === "video" && userId === booking.assigned_teacher_user_id) {
      const { data: profile, error: profileError } = await admin.from("mc_teacher_profiles")
        .select("lapel_microphone_owned,lapel_microphone_verified_at")
        .eq("user_id", userId).maybeSingle();
      if (profileError) return json({ error: "Teacher video-equipment verification is unavailable." }, 500);
      if (!profile?.lapel_microphone_owned || !profile.lapel_microphone_verified_at) {
        return json({ error: "Live-video lessons require a Director-verified teacher lapel microphone." }, 403);
      }
    }
  }

  if (body.op === "poll") {
    const requestedName = typeof body.name === "string" ? Array.from(body.name, (character) => {
      const code = character.charCodeAt(0); return code < 32 || code === 127 ? "" : character;
    }).join("").trim().slice(0, 40) : "";
    const displayName = requestedName || `Participant ${userId.slice(0, 5)}`;
    const since = Math.max(0, Number(body.since ?? 0) || 0);
    const { count, error: countError } = await admin.from("rtc_room_members")
      .select("user_id", { count: "exact", head: true })
      .eq("room_id", room).gt("last_seen_at", new Date(Date.now() - 45_000).toISOString());
    if (countError) return json({ error: "Call signaling is unavailable" }, 500);
    const { data: existing, error: existingError } = await admin.from("rtc_room_members")
      .select("user_id").eq("room_id", room).eq("user_id", userId).maybeSingle();
    if (existingError) return json({ error: "Call signaling is unavailable" }, 500);
    const roomLimit = room.startsWith("live-") ? 2 : 8;
    if (!existing && (count ?? 0) >= roomLimit) return json({ error: `This call is full (maximum ${roomLimit} participants)` }, 409);

    const now = new Date().toISOString();
    const { error: upsertError } = await admin.from("rtc_room_members").upsert({
      room_id: room, user_id: userId, display_name: displayName, last_seen_at: now,
    }, { onConflict: "room_id,user_id" });
    if (upsertError) return json({ error: "Could not join this audio room" }, 500);

    await admin.from("rtc_room_members").delete().lt("last_seen_at", new Date(Date.now() - 60_000).toISOString());
    await admin.from("rtc_signals").delete().lt("created_at", new Date(Date.now() - 10 * 60_000).toISOString());

    const [{ data: peers, error: peersError }, { data: signals, error: signalsError }] = await Promise.all([
      admin.from("rtc_room_members").select("user_id,display_name")
        .eq("room_id", room).gt("last_seen_at", new Date(Date.now() - 45_000).toISOString()).order("joined_at"),
      admin.from("rtc_signals").select("id,from_user_id,kind,payload")
        .eq("room_id", room).eq("to_user_id", userId).gt("id", since).order("id").limit(200),
    ]);
    if (peersError || signalsError) return json({ error: "Call signaling is unavailable" }, 500);
    return json({
      peers: (peers ?? []).map((peer) => ({ id: peer.user_id, name: peer.display_name })),
      signals: (signals ?? []).map((signal) => ({
        id: Number(signal.id), from: signal.from_user_id, kind: signal.kind, payload: signal.payload,
      })),
    });
  }

  if (body.op === "leave") {
    const { error: memberError } = await admin.from("rtc_room_members").delete()
      .eq("room_id", room).eq("user_id", userId);
    const { error: signalError } = await admin.from("rtc_signals").delete()
      .eq("room_id", room).or(`from_user_id.eq.${userId},to_user_id.eq.${userId}`);
    if (memberError || signalError) return json({ error: "Could not leave this audio room" }, 500);
    return json({ ok: true });
  }

  if (body.op === "signal") {
    if (typeof body.to !== "string" || !uuidPattern.test(body.to) ||
      !["offer", "answer", "ice"].includes(String(body.kind))) {
      return json({ error: "Invalid signaling request" }, 400);
    }
    const { data: member, error: memberError } = await admin.from("rtc_room_members")
      .select("user_id").eq("room_id", room).eq("user_id", userId)
      .gt("last_seen_at", new Date(Date.now() - 60_000).toISOString()).maybeSingle();
    if (memberError) return json({ error: "Call signaling is unavailable" }, 500);
    if (!member) return json({ error: "Join the room before sending call signals" }, 403);
    const { data: target, error: targetError } = await admin.from("rtc_room_members")
      .select("user_id").eq("room_id", room).eq("user_id", body.to)
      .gt("last_seen_at", new Date(Date.now() - 45_000).toISOString()).maybeSingle();
    if (targetError) return json({ error: "Call signaling is unavailable" }, 500);
    if (!target || body.to === userId) return json({ error: "Call participant is not in this room" }, 404);
    let payload: string;
    try { payload = JSON.stringify(body.payload ?? null); }
    catch { return json({ error: "Invalid signal payload" }, 400); }
    if (payload.length > 64_000) return json({ error: "Signal is too large" }, 413);
    const { error: insertError } = await admin.from("rtc_signals").insert({
      room_id: room, from_user_id: userId, to_user_id: body.to, kind: body.kind, payload: JSON.parse(payload),
    });
    if (insertError) return json({ error: "Could not send call signal" }, 500);
    return json({ ok: true });
  }

  return json({ error: "Unknown signaling operation" }, 400);
});
