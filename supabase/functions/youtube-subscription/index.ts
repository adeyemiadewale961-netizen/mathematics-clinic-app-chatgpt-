import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const CHANNEL_HANDLE = "mathematicsclinicnigeria";
const REMINDER_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  try {
    const jwt = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!jwt) return reply({ error: "Sign in to check your subscription." }, 401);
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const apiKey = Deno.env.get("YOUTUBE_API_KEY");
    if (!url || !anon || !service) return reply({ error: "YouTube subscription service is not configured." }, 503);
    const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: auth, error: authError } = await authClient.auth.getUser(jwt);
    if (authError || !auth.user) return reply({ error: "Your sign-in session is invalid." }, 401);
    const body = await req.json().catch(() => null) as { action?: unknown; access_token?: unknown } | null;
    const action = typeof body?.action === "string" ? body.action : "verify";
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    if (action === "invite_status") {
      const { data: invite, error } = await admin.from("mc_youtube_subscription_invites")
        .select("response").eq("user_id", auth.user.id).maybeSingle();
      if (error) throw error;
      return reply({ ok: true, responded: Boolean(invite) });
    }
    if (action === "dismiss_invite" || action === "begin_verification") {
      const { error } = await admin.from("mc_youtube_subscription_invites").upsert({
        user_id: auth.user.id,
        response: action === "dismiss_invite" ? "later" : "verify",
        responded_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
      if (error) throw error;
      return reply({ ok: true, responded: true });
    }
    if (action !== "verify") return reply({ error: "Unsupported YouTube subscription action." }, 400);
    const accessToken = typeof body?.access_token === "string" ? body.access_token : "";
    if (accessToken.length < 20 || accessToken.length > 4096) return reply({ error: "Connect your Google account to verify YouTube subscription." }, 400);
    if (!apiKey) return reply({ error: "YouTube verification is not configured." }, 503);

    const tokenInfoResponse = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`);
    const tokenInfo = await tokenInfoResponse.json().catch(() => null);
    if (!tokenInfoResponse.ok || typeof tokenInfo?.scope !== "string" ||
        !tokenInfo.scope.split(" ").includes("https://www.googleapis.com/auth/youtube.readonly") ||
        Number(tokenInfo.expires_in) <= 0) {
      return reply({ error: "Google authorization is expired or lacks YouTube read permission. Reconnect Google." }, 401);
    }
    const channelUrl = new URL("https://www.googleapis.com/youtube/v3/channels");
    channelUrl.searchParams.set("part", "id");
    channelUrl.searchParams.set("forHandle", CHANNEL_HANDLE);
    channelUrl.searchParams.set("key", apiKey);
    const channelResponse = await fetch(channelUrl);
    const channelData = await channelResponse.json().catch(() => null);
    const channelId = channelData?.items?.[0]?.id;
    if (!channelResponse.ok || typeof channelId !== "string") return reply({ error: "The Mathematics Clinic YouTube channel could not be resolved." }, 502);

    const subscriptionsUrl = new URL("https://www.googleapis.com/youtube/v3/subscriptions");
    subscriptionsUrl.searchParams.set("part", "id");
    subscriptionsUrl.searchParams.set("mine", "true");
    subscriptionsUrl.searchParams.set("forChannelId", channelId);
    subscriptionsUrl.searchParams.set("maxResults", "1");
    subscriptionsUrl.searchParams.set("key", apiKey);
    const subscriptionsResponse = await fetch(subscriptionsUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const subscriptions = await subscriptionsResponse.json().catch(() => null);
    if (!subscriptionsResponse.ok) return reply({ error: subscriptions?.error?.message || "YouTube subscription status could not be checked." }, 502);
    const subscribed = Array.isArray(subscriptions?.items) && subscriptions.items.length > 0;

    const { data: previous, error: previousError } = await admin.from("mc_youtube_subscription_status")
      .select("last_reminder_at").eq("user_id", auth.user.id).maybeSingle();
    if (previousError) throw previousError;
    const lastReminder = previous?.last_reminder_at ? Date.parse(previous.last_reminder_at) : 0;
    const reminderDue = !subscribed && (!lastReminder || Date.now() - lastReminder >= REMINDER_INTERVAL_MS);
    const now = new Date().toISOString();
    const { error: saveError } = await admin.from("mc_youtube_subscription_status").upsert({
      user_id: auth.user.id, channel_id: channelId, is_subscribed: subscribed,
      checked_at: now, last_reminder_at: reminderDue ? now : previous?.last_reminder_at ?? null,
      updated_at: now,
    }, { onConflict: "user_id" });
    if (saveError) throw saveError;
    return reply({
      ok: true, subscribed, reminder_due: reminderDue,
      channel_url: "https://www.youtube.com/@mathematicsclinicnigeria",
      reminder: reminderDue ? "Please subscribe to Mathematics Clinic Nigeria on YouTube so you do not miss new lessons." : null,
      checked_at: now,
    });
  } catch (error) {
    console.error("youtube subscription:", error);
    return reply({ error: error instanceof Error ? error.message : "Subscription verification failed." }, 500);
  }
});