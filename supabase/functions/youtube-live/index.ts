import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const YT = "https://youtube.googleapis.com/youtube/v3";

type LiveRow = {
  id: string; title: string; description: string; youtube_broadcast_id: string;
  youtube_stream_id: string; video_id: string; live_chat_id: string | null;
  watch_url: string; scheduled_start: string; privacy_status: string;
  status: string; created_by: string; went_live_at: string | null; ended_at: string | null;
};

async function googleRequest(path: string, accessToken: string, init: RequestInit = {}) {
  const response = await fetch(`${YT}/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof data?.error?.message === "string" ? data.error.message : "YouTube Live request failed.";
    throw new Error(message);
  }
  return data;
}

async function verifyMathematicsClinicChannel(accessToken: string) {
  const apiKey = Deno.env.get("YOUTUBE_API_KEY");
  if (!apiKey) throw new Error("The official YouTube channel lookup is not configured.");
  const mineResponse = await fetch(`${YT}/channels?part=id&mine=true`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const mine = await mineResponse.json().catch(() => null);
  if (!mineResponse.ok) throw new Error(mine?.error?.message || "The connected YouTube channel could not be checked.");
  const ownIds = Array.isArray(mine?.items) ? mine.items.map((item: { id?: unknown }) => item.id).filter((id: unknown): id is string => typeof id === "string") : [];
  const officialUrl = new URL(`${YT}/channels`);
  officialUrl.searchParams.set("part", "id");
  officialUrl.searchParams.set("forHandle", "mathematicsclinicnigeria");
  officialUrl.searchParams.set("key", apiKey);
  const officialResponse = await fetch(officialUrl);
  const official = await officialResponse.json().catch(() => null);
  const officialId = official?.items?.[0]?.id;
  if (!officialResponse.ok || typeof officialId !== "string") {
    throw new Error("The official Mathematics Clinic Nigeria YouTube channel could not be resolved.");
  }
  if (!ownIds.includes(officialId)) {
    throw new Error("The connected Google account does not manage the official @mathematicsclinicnigeria YouTube channel. Reconnect using the channel owner's or manager's Google account.");
  }
}

async function recordDirectorAudit(
  admin: ReturnType<typeof createClient>,
  actorId: string,
  action: string,
  targetId: string,
  details: Record<string, unknown>,
) {
  const { error } = await admin.from("mc_director_audit_log").insert({
    actor_user_id: actorId, action, target_type: "youtube_live", target_id: targetId, details,
  });
  if (error) console.error("youtube-live audit write failed:", error.message);
}

async function requireYoutubeWriteScope(accessToken: string) {
  if (accessToken.length < 20 || accessToken.length > 4096) throw new Error("Reconnect the Mathematics Clinic YouTube channel.");
  const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`);
  const info = await response.json().catch(() => null);
  const scopes = typeof info?.scope === "string" ? info.scope.split(" ") : [];
  const allowed = scopes.includes("https://www.googleapis.com/auth/youtube") ||
    scopes.includes("https://www.googleapis.com/auth/youtube.force-ssl");
  if (!response.ok || !allowed || Number(info?.expires_in) <= 0) {
    throw new Error("Google authorization does not include YouTube Live management permission. Reconnect the channel and approve the requested access.");
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  try {
    const jwt = req.headers.get("Authorization")?.match(/^Bearer\\s+(.+)$/i)?.[1];
    if (!jwt) return reply({ error: "Sign in first." }, 401);
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !service) return reply({ error: "YouTube Live service is not configured." }, 503);
    const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: auth, error: authError } = await authClient.auth.getUser(jwt);
    if (authError || !auth.user) return reply({ error: "Your sign-in session has expired." }, 401);
    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) return reply({ error: "Invalid request body." }, 400);
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const action = typeof body.action === "string" ? body.action : "";
    const accessToken = typeof body.provider_access_token === "string" ? body.provider_access_token : "";

    if (action === "current") {
      const [active, upcoming] = await Promise.all([
        admin.from("mc_youtube_live_broadcasts")
          .select("id,title,description,video_id,watch_url,scheduled_start,status,live_chat_id")
          .eq("status", "live").maybeSingle(),
        admin.from("mc_youtube_live_broadcasts")
          .select("id,title,description,video_id,watch_url,scheduled_start,status,live_chat_id")
          .eq("status", "created").gte("scheduled_start", new Date().toISOString())
          .order("scheduled_start", { ascending: true }).limit(1).maybeSingle(),
      ]);
      if (active.error || upcoming.error) throw active.error || upcoming.error;
      return reply({ live: active.data ?? null, upcoming: upcoming.data ?? null });
    }

    const { data: grant, error: grantError } = await admin.from("user_roles")
      .select("id").eq("user_id", auth.user.id).eq("role", "director").is("branch_id", null).maybeSingle();
    if (grantError) throw grantError;
    if (!grant) return reply({ error: "Global Director permission required." }, 403);

    if (action === "overview") {
      const { data, error } = await admin.from("mc_youtube_live_broadcasts")
        .select("id,title,description,video_id,watch_url,scheduled_start,privacy_status,status,went_live_at,ended_at,created_at")
        .order("scheduled_start", { ascending: false }).limit(30);
      if (error) throw error;
      return reply({ broadcasts: data ?? [] });
    }

    if (action === "create") {
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const description = typeof body.description === "string" ? body.description.trim() : "";
      const scheduledStart = typeof body.scheduled_start === "string" ? new Date(body.scheduled_start) : new Date(NaN);
      if (title.length < 3 || title.length > 120 || description.length > 5000 ||
          !Number.isFinite(scheduledStart.getTime()) || scheduledStart.getTime() < Date.now() - 60_000) {
        return reply({ error: "Enter a title and a valid start time that is not in the past." }, 400);
      }
      await requireYoutubeWriteScope(accessToken);
      await verifyMathematicsClinicChannel(accessToken);
      const broadcast = await googleRequest("liveBroadcasts?part=snippet,status,contentDetails", accessToken, {
        method: "POST",
        body: JSON.stringify({
          snippet: { title, description, scheduledStartTime: scheduledStart.toISOString() },
          status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
          contentDetails: { enableAutoStart: false, enableAutoStop: false, enableDvr: true, recordFromStart: true, enableEmbed: true },
        }),
      });
      let stream: Record<string, unknown> | null = null;
      try {
        stream = await googleRequest("liveStreams?part=snippet,cdn,contentDetails", accessToken, {
          method: "POST",
          body: JSON.stringify({
            snippet: { title: `${title} — Mathematics Clinic` },
            cdn: { ingestionType: "rtmp", resolution: "720p", frameRate: "30fps" },
            contentDetails: { isReusable: true },
          }),
        });
        const bound = await googleRequest(
          `liveBroadcasts/bind?part=id,snippet,contentDetails,status&id=${encodeURIComponent(String(broadcast.id))}&streamId=${encodeURIComponent(String(stream.id))}`,
          accessToken, { method: "POST" },
        );
        const row = {
          title, description,
          youtube_broadcast_id: String(broadcast.id),
          youtube_stream_id: String(stream.id),
          video_id: String(broadcast.id),
          live_chat_id: typeof bound?.snippet?.liveChatId === "string" ? bound.snippet.liveChatId : null,
          watch_url: `https://www.youtube.com/watch?v=${broadcast.id}`,
          scheduled_start: scheduledStart.toISOString(),
          privacy_status: "public", audience: "all", status: "created",
          created_by: auth.user.id,
        };
        const { data, error } = await admin.from("mc_youtube_live_broadcasts").insert(row)
          .select("id,title,video_id,watch_url,scheduled_start,status").single();
        if (error) throw error;
        await recordDirectorAudit(admin, auth.user.id, "youtube_live_created", data.id, { title, scheduled_start: scheduledStart.toISOString(), youtube_broadcast_id: broadcast.id });
        return reply({ broadcast: data, stream_ready: true }, 201);
      } catch (error) {
        try { if (stream?.id) await googleRequest(`liveStreams?id=${encodeURIComponent(String(stream.id))}`, accessToken, { method: "DELETE" }); } catch { /* best-effort cleanup */ }
        try { if (broadcast?.id) await googleRequest(`liveBroadcasts?id=${encodeURIComponent(String(broadcast.id))}`, accessToken, { method: "DELETE" }); } catch { /* best-effort cleanup */ }
        throw error;
      }
    }

    if (action === "stream_details" || action === "go_live" || action === "end") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!/^[0-9a-f-]{36}$/i.test(id)) return reply({ error: "A valid broadcast record is required." }, 400);
      await requireYoutubeWriteScope(accessToken);
      await verifyMathematicsClinicChannel(accessToken);
      const { data: row, error: rowError } = await admin.from("mc_youtube_live_broadcasts")
        .select("*").eq("id", id).maybeSingle();
      if (rowError) throw rowError;
      if (!row) return reply({ error: "Broadcast not found." }, 404);
      const live = row as LiveRow;

      if (action === "stream_details") {
        const stream = await googleRequest(`liveStreams?part=cdn,status&id=${encodeURIComponent(live.youtube_stream_id)}`, accessToken);
        const item = stream?.items?.[0];
        const ingest = item?.cdn?.ingestionInfo;
        if (!ingest?.ingestionAddress || !ingest?.streamName) throw new Error("YouTube has not returned encoder details for this stream yet.");
        await recordDirectorAudit(admin, auth.user.id, "youtube_live_stream_details_viewed", id, { title: live.title });
        return reply({ ingestion_address: ingest.ingestionAddress, stream_key: ingest.streamName });
      }

      if (action === "go_live") {
        if (live.status === "live") return reply({ ok: true, status: "live" });
        const stream = await googleRequest(`liveStreams?part=status&id=${encodeURIComponent(live.youtube_stream_id)}`, accessToken);
        const streamStatus = stream?.items?.[0]?.status?.streamStatus;
        if (streamStatus !== "active") return reply({ error: "YouTube has not detected an active encoder feed yet. Start your encoder with the stream details, then try Go Live again." }, 409);
        await googleRequest(
          `liveBroadcasts/transition?part=id,snippet,status&id=${encodeURIComponent(live.youtube_broadcast_id)}&broadcastStatus=live`,
          accessToken, { method: "POST" },
        );
        const now = new Date().toISOString();
        const { error } = await admin.from("mc_youtube_live_broadcasts").update({ status: "live", went_live_at: now, updated_at: now }).eq("id", id);
        if (error) throw error;
        await recordDirectorAudit(admin, auth.user.id, "youtube_live_started", id, { title: live.title, watch_url: live.watch_url });
        return reply({ ok: true, status: "live", watch_url: live.watch_url });
      }

      if (live.status !== "live") return reply({ error: "This broadcast is not currently live." }, 409);
      await googleRequest(
        `liveBroadcasts/transition?part=id,snippet,status&id=${encodeURIComponent(live.youtube_broadcast_id)}&broadcastStatus=complete`,
        accessToken, { method: "POST" },
      );
      const now = new Date().toISOString();
      const { error } = await admin.from("mc_youtube_live_broadcasts").update({ status: "complete", ended_at: now, updated_at: now }).eq("id", id);
      if (error) throw error;
      await recordDirectorAudit(admin, auth.user.id, "youtube_live_ended", id, { title: live.title, watch_url: live.watch_url });
      return reply({ ok: true, status: "complete" });
    }

    return reply({ error: "Unsupported YouTube Live action." }, 400);
  } catch (error) {
    console.error("youtube-live:", error);
    return reply({ error: error instanceof Error ? error.message : "YouTube Live operation failed." }, 500);
  }
});
