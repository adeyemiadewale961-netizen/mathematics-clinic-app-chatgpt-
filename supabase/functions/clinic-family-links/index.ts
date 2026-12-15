import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sign in to manage family links." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "Family linking is not configured." }, 503);

  const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your sign-in could not be verified." }, 401);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid family-link request." }, 400); }

  if (body.action === "set_parent_phone") {
    const { count: failedAttempts, error: attemptsError } = await admin.from("mc_family_link_attempts")
      .select("id", { count: "exact", head: true })
      .eq("student_user_id", userId).eq("succeeded", false)
      .gte("attempted_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
    if (attemptsError) return reply({ error: "Link attempts could not be checked." }, 503);
    if ((failedAttempts ?? 0) >= 3) {
      return reply({ error: "For your safety, further parent-link attempts are paused. Please contact Customer Care for help.", customer_care_required: true, attempts: failedAttempts }, 429);
    }
    const phone = typeof body.parent_phone === "string" ? body.parent_phone : "";
    const { data, error } = await admin.rpc("mc_set_student_parent_phone", {
      p_student_user_id: auth.user.id,
      p_parent_phone: phone,
    });
    if (error) {
      await admin.from("mc_family_link_attempts").insert({ student_user_id: userId, succeeded: false, error_code: error.code ?? "link_error" });
      const { count } = await admin.from("mc_family_link_attempts").select("id", { count: "exact", head: true })
        .eq("student_user_id", userId).eq("succeeded", false)
        .gte("attempted_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
      const required = (count ?? 0) >= 3;
      const message = error.code === "P0002" || error.code === "21000" || error.code === "22023"
        ? error.message
        : "The parent link could not be saved. Please try again.";
      return reply({ error: required ? message + " Please contact Customer Care for help." : message, customer_care_required: required, attempts: count ?? 0 }, error.code === "42501" ? 403 : required ? 429 : 400);
    }
    await admin.from("mc_family_link_attempts").insert({ student_user_id: userId, succeeded: true });
    if (data?.parent_clinic_id) {
      const { data: parentIdentity } = await admin.from("mc_clinic_auth_identities")
        .select("user_id").eq("clinic_id", data.parent_clinic_id).limit(1).maybeSingle();
      if (parentIdentity?.user_id) {
        await admin.from("mc_notifications").insert({
          user_id: parentIdentity.user_id, category: "family_link",
          title: "A student linked your parent account",
          body: "A Mathematics Clinic student account has linked to you as a parent or guardian. Please check your Parent Desk.",
          payload: { type: "student_parent_linked", student_clinic_id: data.student_clinic_id ?? null },
          scheduled_for: new Date().toISOString(),
          idempotency_key: "student-parent-linked:" + userId + ":" + parentIdentity.user_id,
        });
      }
    }
    return reply(data);
  }

  if (body.action === "customer_care_request") {
    const message = asText(body.message, 2000);
    if (message.length < 5) return reply({ error: "Please describe the issue in at least five characters." }, 400);
    const { data: identity } = await admin.from("mc_clinic_identity_links").select("clinic_id").eq("user_id", userId).maybeSingle();
    const { data: request, error } = await admin.from("mc_family_support_requests")
      .insert({ requester_user_id: userId, requester_clinic_id: identity?.clinic_id ?? null, message })
      .select("id").single();
    if (error || !request) return reply({ error: "Your Customer Care request could not be sent. Please try again." }, 503);
    const { data: admins } = await admin.from("user_roles").select("user_id").in("role", ["director", "admin", "lead", "lead_admin"]);
    const recipients = [...new Set((admins ?? []).map((row: { user_id: string }) => row.user_id).filter(Boolean))];
    if (recipients.length) {
      await admin.from("mc_notifications").insert(recipients.map((recipient) => ({
        user_id: recipient, category: "customer_care", title: "New family-link support request",
        body: "A student has requested help with parent linking. Open the support request queue.",
        payload: { type: "family_link_support", request_id: request.id },
        scheduled_for: new Date().toISOString(),
        idempotency_key: "family-link-support:" + request.id + ":" + recipient,
      })));
    }
    return reply({ ok: true, request_id: request.id, message: "Your message has been sent to Mathematics Clinic Customer Care." });
  }

  if (body.action === "child_app_minimized") {
    const { data: identity, error: identityError } = await admin.from("mc_clinic_identity_links")
      .select("clinic_id").eq("user_id", userId).maybeSingle();
    if (identityError || !identity?.clinic_id) return reply({ error: "Student account could not be verified." }, 403);
    const { data: student, error: studentError } = await admin.from("mc_clinic_accounts")
      .select("clinic_id,full_name,account_role,account_status").eq("clinic_id", identity.clinic_id).maybeSingle();
    if (studentError || !student || student.account_role !== "student" || student.account_status !== "active") {
      return reply({ error: "Only active student accounts can send this alert." }, 403);
    }
    const { data: links, error: linksError } = await admin.from("mc_parent_child_links")
      .select("parent_clinic_id").eq("child_clinic_id", student.clinic_id);
    if (linksError) return reply({ error: "Parent link could not be checked." }, 503);
    const recipients: string[] = [];
    for (const link of links ?? []) {
      const { data: parentIdentity } = await admin.from("mc_clinic_auth_identities")
        .select("user_id").eq("clinic_id", link.parent_clinic_id).limit(1).maybeSingle();
      if (parentIdentity?.user_id) recipients.push(parentIdentity.user_id);
    }
    const uniqueRecipients = [...new Set(recipients)];
    if (!uniqueRecipients.length) return reply({ ok: true, notified: 0, reason: "No linked parent account." });
    const bucket = Math.floor(Date.now() / (10 * 60 * 1000));
    const rows = uniqueRecipients.map((recipient) => ({
      user_id: recipient, category: "child_activity", title: "Your child left Mathematics Clinic",
      body: student.full_name + " has minimized or left the Mathematics Clinic app.",
      payload: { type: "child_app_minimized", student_clinic_id: student.clinic_id },
      scheduled_for: new Date().toISOString(),
      idempotency_key: "child-minimized:" + student.clinic_id + ":" + bucket + ":" + recipient,
    }));
    const { error: notificationError } = await admin.from("mc_notifications").upsert(rows, { onConflict: "idempotency_key", ignoreDuplicates: true });
    if (notificationError) return reply({ error: "Parent notification could not be queued." }, 503);
    return reply({ ok: true, notified: uniqueRecipients.length });
  }

  if (body.action === "get_my_parent_phone") {
    const { data, error } = await admin.rpc("mc_get_student_parent_phone", {
      p_student_user_id: auth.user.id,
    });
    if (error) return json({ error: "Your saved parent phone could not be loaded." }, 403);
    return json({ ok: true, parent_phone: data || "" });
  }

  if (body.action === "list_children") {
    const { data, error } = await admin.rpc("mc_get_parent_linked_children", {
      p_parent_user_id: auth.user.id,
    });
    if (error) return json({ error: "Your linked children could not be loaded." }, 403);
    const children = await Promise.all((data || []).map(async (child: {
      clinic_id: string; full_name: string; academic_level: number | null;
      state: string | null; linked_at: string;
    }) => {
      const { data: identity } = await admin.from("mc_clinic_auth_identities")
        .select("user_id").eq("clinic_id", child.clinic_id).limit(1).maybeSingle();
      if (!identity?.user_id) {
        return { ...child, practice_attempts: 0, completed_practices: 0, practice_score: 0, points_balance: 0, coin_balance: 0 };
      }
      const [attempts, points, coins] = await Promise.all([
        admin.from("mc_practice_attempts").select("id,score,status")
          .eq("user_id", identity.user_id),
        admin.from("mc_points_accounts").select("balance")
          .eq("user_id", identity.user_id).maybeSingle(),
        admin.from("mc_coin_wallets").select("balance")
          .eq("user_id", identity.user_id).maybeSingle(),
      ]);
      const rows = attempts.data || [];
      return {
        ...child,
        practice_attempts: rows.length,
        completed_practices: rows.filter((row: { status: string }) => row.status === "completed").length,
        practice_score: rows.reduce((sum: number, row: { score: number }) => sum + (row.score || 0), 0),
        points_balance: points.data?.balance ?? 0,
        coin_balance: coins.data?.balance ?? 0,
      };
    }));
    return json({ ok: true, children });
  }

  return json({ error: "Unsupported family-link action." }, 400);
});
