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

  // Push delivery is deliberately dormant until the real OneSignal credentials
  // are configured. Never claim queue rows or return 5xx for this expected state.
  if (!url || !service || !appId || !apiKey) {
    return json({ ok: true, status: "skipped", reason: "Push delivery is not configured; the notification queue was left untouched." });
  }

  // A PEM/private key or multiline value is not a OneSignal REST API key.
  // Skip without claiming queue rows and never echo the credential in logs.
  if (/[\r\n\t ]/.test(apiKey) || /-----BEGIN .*PRIVATE KEY-----/i.test(apiKey)) {
    return json({ ok: true, status: "skipped", reason: "OneSignal REST API key format is invalid; the notification queue was left untouched." });
  }

  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.rpc("mc_claim_pending_push_notifications", { p_limit: 250 });
  if (error) return json({ error: "Notification queue could not be claimed." }, 503);
  const pending = (data ?? []) as PendingNotification[];
  if (!pending.length) return json({ ok: true, status: "idle", sent: 0 });

  // TTT alarms are scheduled locally on the device with their own spoken prompt,
  // silent-school handling, Yes/No/Snooze actions and two-minute alarm sound.
  // Sending a second OneSignal copy would duplicate the notification and lose
  // those actions, so complete these queue rows without a remote push.
  const localTtt = pending.filter((item) => ["ttt_alarm","ttt_missed"].includes(String(item.payload?.kind ?? "")));
  if (localTtt.length) {
    const { error: localFinishError } = await db.rpc("mc_finish_push_notifications", { p_ids: localTtt.map((item) => item.id), p_error: null });
    if (localFinishError) return json({ error: "Local TTT notification status could not be saved." }, 503);
  }
  const pushable = pending.filter((item) => !["ttt_alarm","ttt_missed"].includes(String(item.payload?.kind ?? "")));
  if (!pushable.length) return json({ ok: true, status: "local_ttt", sent: 0, local: localTtt.length });

  const groups = new Map<string, PendingNotification[]>();
  for (const item of pushable) {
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
          headings: { en: /^Mathematics Clinic\b/i.test(group[0].title) ? group[0].title : `Mathematics Clinic · ${group[0].title || "Notification"}` },
          contents: { en: group[0].body || group[0].title },
          data: group[0].payload ?? {},
        }),
      });
      if (!response.ok) throw new Error(`OneSignal returned HTTP ${response.status}.`);
      const { error: finishError } = await db.rpc("mc_finish_push_notifications", { p_ids: ids, p_error: null });
      if (finishError) throw new Error("Notification delivery status could not be saved.");
      sent += ids.length;
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message.slice(0, 180) : "OneSignal delivery failed.";
      await db.rpc("mc_finish_push_notifications", { p_ids: ids, p_error: reason });
      failed += ids.length;
    }
  }
  return json({ ok: true, status: failed ? "partial" : "sent", sent, failed });
});
