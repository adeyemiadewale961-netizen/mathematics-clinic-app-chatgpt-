import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in first." }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Clinic security service is not configured." }, 503);

  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);
  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  let body: Record<string, unknown> = {};
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const action = typeof body.action === "string" ? body.action : "list";

  // The admin report queue is restricted to global Directors and global Admins.
  if (action === "admin_list_reports" || action === "admin_mark_reviewed") {
    const { data: roles, error: roleError } = await db.from("user_roles")
      .select("role,branch_id").eq("user_id", auth.user.id).in("role", ["director", "lead", "admin"]);
    if (roleError) return json({ error: "Administrator permission could not be checked." }, 503);
    const isAuthorisedAdmin = (roles ?? []).some((role) => role.branch_id === null);
    if (!isAuthorisedAdmin) return json({ error: "Only a global Director, Lead or Admin can view security reports." }, 403);

    if (action === "admin_mark_reviewed") {
      const reportId = typeof body.report_id === "string" ? body.report_id : "";
      if (!uuid.test(reportId)) return json({ error: "Invalid report." }, 400);
      const { error } = await db.from("mc_clinic_security_reports")
        .update({ status: "reviewed", reviewed_by: auth.user.id, reviewed_at: new Date().toISOString() })
        .eq("id", reportId).eq("status", "open");
      if (error) return json({ error: "The report could not be updated." }, 503);
      return json({ ok: true });
    }

    const { data: reports, error: reportsError } = await db.from("mc_clinic_security_reports")
      .select("id, notification_id, clinic_id, reported_by, created_at, status, reviewed_at")
      .order("created_at", { ascending: false }).limit(100);
    if (reportsError) return json({ error: "The security report queue is unavailable." }, 503);
    const notificationIds = (reports ?? []).map((row) => row.notification_id);
    const { data: alerts, error: alertsError } = notificationIds.length
      ? await db.from("mc_clinic_security_notifications")
          .select("id, event_type, attempted_phone, attempted_phone_verified, failed_attempt_count, locked_until, created_at")
          .in("id", notificationIds)
      : { data: [], error: null };
    if (alertsError) return json({ error: "The report details could not be loaded." }, 503);
    return json({
      reports: (reports ?? []).map((report) => ({
        ...report,
        attempt: (alerts ?? []).find((row) => row.id === report.notification_id) ?? null,
      })),
    });
  }

  const { data: identity, error: identityError } = await db
    .from("mc_clinic_auth_identities")
    .select("clinic_id")
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (identityError) return json({ error: "Your Clinic identity could not be checked." }, 503);
  if (!identity) return json({ notifications: [], reported_notification_ids: [], status: "not_enrolled" });

  if (action === "report") {
    const notificationId = typeof body.notification_id === "string" ? body.notification_id : "";
    if (!uuid.test(notificationId)) return json({ error: "Invalid security alert." }, 400);
    const { data: alert, error: alertError } = await db.from("mc_clinic_security_notifications")
      .select("id, clinic_id").eq("id", notificationId).eq("clinic_id", identity.clinic_id).maybeSingle();
    if (alertError) return json({ error: "The alert could not be checked." }, 503);
    if (!alert) return json({ error: "That alert is not part of your Clinic account." }, 404);
    const { error } = await db.from("mc_clinic_security_reports").insert({
      notification_id: notificationId,
      clinic_id: identity.clinic_id,
      reported_by: auth.user.id,
    });
    if (error && error.code !== "23505") return json({ error: "Your report could not be sent. Please try again." }, 503);
    return json({ ok: true, reported: true });
  }

  if (action === "mark_read") {
    const id = typeof body.notification_id === "string" ? body.notification_id : "";
    if (!uuid.test(id)) return json({ error: "Invalid notification." }, 400);
    const { error } = await db.from("mc_clinic_security_notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", id).eq("clinic_id", identity.clinic_id).is("read_at", null);
    if (error) return json({ error: "Notification could not be updated." }, 503);
    return json({ ok: true });
  }

  if (action === "bulk_mark_read" || action === "bulk_delete") {
    const ids = Array.isArray(body.notification_ids) ? [...new Set(body.notification_ids.filter((id: unknown) => typeof id === "string" && uuid.test(id)))] : [];
    if (!ids.length || ids.length > 30 || ids.length !== body.notification_ids.length) return json({ error: "Select between 1 and 30 valid security notifications." }, 400);
    if (action === "bulk_delete") {
      // Keep the underlying security audit record when an inbox alert is dismissed.
      const { error } = await db.from("mc_clinic_security_notifications")
        .update({ deleted_at: new Date().toISOString() })
        .eq("clinic_id", identity.clinic_id).in("id", ids).is("deleted_at", null);
      if (error) return json({ error: "Selected security notifications could not be deleted." }, 503);
      return json({ ok: true, deleted: ids.length });
    }
    const { error } = await db.from("mc_clinic_security_notifications").update({ read_at: new Date().toISOString() }).eq("clinic_id", identity.clinic_id).in("id", ids).is("deleted_at", null).is("read_at", null);
    if (error) return json({ error: "Selected security notifications could not be marked as read." }, 503);
    return json({ ok: true, updated: ids.length });
  }

  if (action !== "list") return json({ error: "Unsupported action." }, 400);
  // Contact details are deliberately excluded. The owner sees only the count and time.
  const { data, error } = await db.from("mc_clinic_security_notifications")
    .select("id, event_type, failed_attempt_count, locked_until, created_at, read_at")
    .eq("clinic_id", identity.clinic_id)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) return json({ error: "Security notifications are temporarily unavailable." }, 503);
  const { data: reports, error: reportError } = await db.from("mc_clinic_security_reports")
    .select("notification_id").eq("clinic_id", identity.clinic_id);
  if (reportError) return json({ error: "Report status could not be loaded." }, 503);
  return json({
    notifications: data ?? [],
    reported_notification_ids: (reports ?? []).map((row) => row.notification_id),
    clinic_id: identity.clinic_id,
  });
});
