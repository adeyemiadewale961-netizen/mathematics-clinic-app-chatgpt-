import { createClient } from "npm:@supabase/supabase-js@2";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

type PendingNotification = {
  id: string;
  user_id: string;
  title: string;
  body: string;
  payload: Record<string, unknown>;
};

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const appId = Deno.env.get("ONESIGNAL_APP_ID");
  const apiKey = (Deno.env.get("ONESIGNAL_REST_API_KEY") ?? "").trim();
  if (!request.headers.get("apikey")) return json({ error: "A project API key is required." }, 401);
  if (!url || !service) return json({ error: "Notification dispatcher is not configured." }, 503);
  if (!appId || !apiKey) return json({ ok: true, status: "skipped", reason: "OneSignal secrets are not configured." });
  // Fail before claiming queue rows if a PEM or multiline credential was
  // mistakenly saved as the OneSignal REST API key. This preserves retries.
  if (/[\r\n\t ]/.test(apiKey.trim()) || /-----BEGIN .*PRIVATE KEY-----/i.test(apiKey)) {
    return json({ ok: false, status: "misconfigured", reason: "ONESIGNAL_REST_API_KEY must be a single-line OneSignal REST API key, not a PEM private key." }, 503);
  }
  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.rpc("mc_claim_pending_push_notifications", { p_limit: 250 });
  if (error) return json({ error: "Notification queue could not be claimed." }, 503);
  const pending = (data ?? []) as PendingNotification[];
  if (!pending.length) return json({ ok: true, status: "idle", sent: 0 });

  const groups = new Map<string, PendingNotification[]>();
  for (const item of pending) {
    const key = JSON.stringify([item.title, item.body]);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  let sent = 0;
  let failed = 0;
  for (const group of groups.values()) {
    const ids = group.map((item) => item.id);
    const recipients = [...new Set(group.map((item) => item.user_id))];
    try {
      const response = await fetch("https://api.onesignal.com/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Key ${apiKey}` },
        body: JSON.stringify({
          app_id: appId,
          target_channel: "push",
          include_aliases: { external_id: recipients },
          headings: { en: /^Mathematics Clinic\\b/i.test(group[0].title) ? group[0].title : `Mathematics Clinic · ${group[0].title || "Notification"}` },
          contents: { en: group[0].body || group[0].title },
          data: group[0].payload ?? {},
        }),
      });
      if (!response.ok) throw new Error((await response.text()).slice(0, 500));
      const { error: finishError } = await db.rpc("mc_finish_push_notifications", { p_ids: ids, p_error: null });
      if (finishError) throw finishError;
      sent += ids.length;
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "OneSignal delivery failed.";
      await db.rpc("mc_finish_push_notifications", { p_ids: ids, p_error: reason });
      failed += ids.length;
    }
  }
  return json({ ok: true, status: failed ? "partial" : "sent", sent, failed });
});
