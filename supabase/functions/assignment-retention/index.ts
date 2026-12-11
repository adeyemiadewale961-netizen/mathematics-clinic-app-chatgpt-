import { createClient } from "npm:@supabase/supabase-js@2";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});
const bytes = (value: string) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
async function decryptToken(ciphertext: string, iv: string, encodedKey: string) {
  const raw = bytes(encodedKey);
  if (raw.length !== 32) throw new Error("drive_encryption_key_invalid");
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(iv) }, key, bytes(ciphertext));
  return new TextDecoder().decode(clear);
}
async function getDriveToken(db: ReturnType<typeof createClient>) {
  const { data, error } = await db.from("mc_google_drive_connection")
    .select("refresh_token_ciphertext,encryption_iv").eq("singleton", true).single();
  if (error || !data) throw new Error("drive_connection_missing");
  const clientId = Deno.env.get("GOOGLE_DRIVE_CLIENT_ID") ?? "";
  const clientSecret = Deno.env.get("GOOGLE_DRIVE_CLIENT_SECRET") ?? "";
  const encryptionKey = Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY") ?? "";
  if (!clientId || !clientSecret || !encryptionKey) throw new Error("drive_oauth_configuration_missing");
  const refreshToken = await decryptToken(data.refresh_token_ciphertext, data.encryption_iv, encryptionKey);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }),
  });
  const result = await response.json().catch(() => ({})) as { access_token?: string };
  if (!response.ok || !result.access_token) throw new Error("drive_token_refresh_failed");
  return result.access_token;
}
async function deleteDriveFile(token: string, id: string) {
  const response = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(id), {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok && response.status !== 404) throw new Error("drive_delete_failed_" + response.status);
}
function safeError(error: unknown) {
  const value = error instanceof Error ? error.message : "cleanup_failed";
  return /^[a-z0-9_-]{1,80}$/i.test(value) ? value : "cleanup_failed";
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "POST required." }, 405);
  const supplied = request.headers.get("x-assignment-retention-secret") ?? "";
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !service) return json({ error: "Backend configuration incomplete." }, 503);
  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: expected, error: secretError } = await db.rpc("mc_get_assignment_retention_secret");
  if (secretError || typeof expected !== "string" || expected.length < 32 ||
      supplied.length !== expected.length) return json({ error: "Not authorised." }, 401);
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) mismatch |= expected.charCodeAt(i) ^ supplied.charCodeAt(i);
  if (mismatch !== 0) return json({ error: "Not authorised." }, 401);
  const { data: settings, error: settingsError } = await db.from("mc_content_retention_settings")
    .select("auto_delete_enabled").eq("singleton", true).single();
  if (settingsError) return json({ error: "Could not read retention settings." }, 503);
  if (!settings?.auto_delete_enabled) return json({ ok: true, paused: true, processed: 0 });

  const now = new Date().toISOString();
  const { data: due, error: queueError } = await db.from("mc_private_content_cleanup_queue")
    .select("id,object_type,object_id,drive_file_ids,attempts")
    .eq("cleanup_status", "pending").lte("due_at", now)
    .order("due_at", { ascending: true }).limit(25);
  if (queueError) return json({ error: "Could not load due cleanup jobs." }, 503);
  if (!due?.length) return json({ ok: true, paused: false, processed: 0 });

  let driveAccessToken: string | null = null;
  let processed = 0;
  const outcomes: Array<{ id: string; status: string }> = [];
  for (const job of due) {
    const { data: claimed } = await db.from("mc_private_content_cleanup_queue")
      .update({ cleanup_status: "processing" }).eq("id", job.id).eq("cleanup_status", "pending")
      .select("id").maybeSingle();
    if (!claimed) continue;
    try {
      const ids = Array.isArray(job.drive_file_ids) ? [...new Set(job.drive_file_ids.filter((x: unknown) => typeof x === "string" && x.length > 0))] : [];
      if (ids.length) {
        if (!driveAccessToken) driveAccessToken = await getDriveToken(db);
        for (const id of ids) await deleteDriveFile(driveAccessToken, id);
      }

      const stamp = new Date().toISOString();
      if (job.object_type === "assignment_order") {
        const { data: orderRow, error: orderReadError } = await db.from("mc_assignment_orders")
          .select("delivery_channel").eq("id", job.object_id).maybeSingle();
        if (orderReadError) throw new Error("assignment_metadata_read_failed");
        const orderPurge: Record<string, unknown> = {
          question_text: null, drive_question_file_ids: [], drive_solution_file_ids: [], attachment_paths: [],
          private_drive_file_id: null, content_deleted_at: stamp,
        };
        // A delivered YouTube solution remains on the official channel; do not erase its link.
        if (orderRow?.delivery_channel !== "youtube_link") orderPurge.delivery_url = null;
        const { error } = await db.from("mc_assignment_orders").update(orderPurge).eq("id", job.object_id);
        if (error) throw new Error("assignment_text_purge_failed");
        const { error: solutionError } = await db.from("mc_assignment_solution_submissions").update({
          solution_text: null, attachment_paths: [], drive_solution_file_ids: [], content_deleted_at: stamp,
        }).eq("order_id", job.object_id);
        if (solutionError) throw new Error("solution_text_purge_failed");
        const { error: feedbackError } = await db.from("mc_customer_feedback").update({ feedback_text: null, content_deleted_at: stamp })
          .in("target_type", ["assignment", "recorded_video"]).eq("target_key", job.object_id);
        if (feedbackError) throw new Error("feedback_text_purge_failed");
      } else if (job.object_type === "solution_submission") {
        const { error } = await db.from("mc_assignment_solution_submissions").update({
          solution_text: null, attachment_paths: [], drive_solution_file_ids: [], content_deleted_at: stamp,
        }).eq("id", job.object_id);
        if (error) throw new Error("solution_text_purge_failed");
      } else if (job.object_type === "assignment_submission") {
        const { error } = await db.from("mc_assignment_submissions").update({
          answer_text: null, feedback: null, attachment_path: null, drive_file_ids: [], content_deleted_at: stamp,
        }).eq("id", job.object_id);
        if (error) throw new Error("homework_text_purge_failed");
        const { error: feedbackError } = await db.from("mc_customer_feedback").update({ feedback_text: null, content_deleted_at: stamp })
          .eq("target_type", "assignment").eq("target_key", job.object_id);
        if (feedbackError) throw new Error("feedback_text_purge_failed");
      } else if (job.object_type === "live_session") {
        const { error } = await db.from("mc_live_session_bookings").update({
          attachment_drive_file_ids: [], content_deleted_at: stamp,
        }).eq("id", job.object_id);
        if (error) throw new Error("live_session_content_purge_failed");
        const { error: feedbackError } = await db.from("mc_customer_feedback").update({ feedback_text: null, content_deleted_at: stamp })
          .eq("target_type", "live_session").eq("target_key", job.object_id);
        if (feedbackError) throw new Error("feedback_text_purge_failed");
      }

      const { error: doneError } = await db.from("mc_private_content_cleanup_queue").update({
        cleanup_status: "deleted", drive_file_ids: [], completed_at: stamp, last_error_code: null,
      }).eq("id", job.id);
      if (doneError) throw new Error("cleanup_job_completion_failed");
      processed++;
      outcomes.push({ id: job.id, status: "deleted" });
    } catch (error) {
      const code = safeError(error);
      const setupPending = ["drive_connection_missing","drive_oauth_configuration_missing","drive_encryption_key_invalid","drive_token_refresh_failed"].includes(code);
      const attempts = Number(job.attempts ?? 0) + (setupPending ? 0 : 1);
      const failed = !setupPending && attempts >= 8;
      await db.from("mc_private_content_cleanup_queue").update({
        cleanup_status: failed ? "failed" : "pending",
        attempts,
        last_error_code: code,
        due_at: new Date(Date.now() + (setupPending ? 30 : 10) * 60 * 1000).toISOString(),
      }).eq("id", job.id);
      outcomes.push({ id: job.id, status: failed ? "failed" : "retrying" });
    }
  }
  return json({ ok: true, paused: false, processed, outcomes });
});
