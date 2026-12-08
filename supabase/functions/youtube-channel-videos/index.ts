import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const CHANNEL_HANDLE = "mathematicsclinicnigeria";
const YOUTUBE_READ_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";

async function youtubeJson(url: URL, accessToken: string, apiKey: string) {
  url.searchParams.set("key", apiKey);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error?.message || `YouTube request failed (${response.status}).`);
  return payload;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  const jwt = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!jwt) return reply({ error: "Sign in with your Director account." }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const apiKey = Deno.env.get("YOUTUBE_API_KEY");
  if (!url || !anon || !service || !apiKey) return reply({ error: "YouTube channel picker is not configured on the secure backend." }, 503);

  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(jwt);
  if (authError || !auth.user) return reply({ error: "Your sign-in session has expired." }, 401);
  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: roles, error: roleError } = await db.from("user_roles").select("role").eq("user_id", auth.user.id);
  const { data: grant, error: grantError } = await db.from("mc_lesson_video_managers").select("user_id").eq("user_id", auth.user.id).maybeSingle();
  if (roleError || grantError) return reply({ error: "Lesson video permissions could not be verified." }, 503);
  const authorized = (roles ?? []).some((row: { role: string }) => String(row.role).toLowerCase() === "director") || Boolean(grant);
  if (!authorized) return reply({ error: "The Director has not assigned YouTube lesson management to this account." }, 403);

  let body: { access_token?: unknown; page_token?: unknown };
  try { body = await req.json(); } catch { return reply({ error: "A valid JSON request is required." }, 400); }
  const accessToken = typeof body.access_token === "string" ? body.access_token : "";
  if (accessToken.length < 20 || accessToken.length > 4096) return reply({ error: "Connect the Google account that manages the Mathematics Clinic YouTube channel." }, 400);
  const tokenInfoUrl = new URL("https://oauth2.googleapis.com/tokeninfo");
  tokenInfoUrl.searchParams.set("access_token", accessToken);
  const tokenResponse = await fetch(tokenInfoUrl);
  const tokenInfo = await tokenResponse.json().catch(() => null);
  if (!tokenResponse.ok || typeof tokenInfo?.scope !== "string" || !tokenInfo.scope.split(" ").includes(YOUTUBE_READ_SCOPE) || Number(tokenInfo.expires_in) <= 0) {
    return reply({ error: "Google authorization is expired or does not include YouTube read access. Reconnect the channel account." }, 401);
  }

  try {
    const channelsUrl = new URL("https://www.googleapis.com/youtube/v3/channels");
    channelsUrl.searchParams.set("part", "id,snippet,contentDetails");
    channelsUrl.searchParams.set("mine", "true");
    const channelData = await youtubeJson(channelsUrl, accessToken, apiKey);
    const channel = channelData?.items?.[0];
    const officialUrl = new URL("https://www.googleapis.com/youtube/v3/channels");
    officialUrl.searchParams.set("part", "id");
    officialUrl.searchParams.set("forHandle", CHANNEL_HANDLE);
    const officialData = await youtubeJson(officialUrl, accessToken, apiKey);
    const officialChannelId = officialData?.items?.[0]?.id;
    if (!channel?.id || typeof officialChannelId !== "string" || channel.id !== officialChannelId) {
      return reply({ error: "The connected Google account does not manage the official @mathematicsclinicnigeria channel. Switch to the channel owner's Google account and reconnect." }, 403);
    }
    const uploadsPlaylistId = channel.contentDetails?.relatedPlaylists?.uploads;
    if (!uploadsPlaylistId) return reply({ error: "YouTube did not return the channel's uploads playlist." }, 502);

    const playlistUrl = new URL("https://www.googleapis.com/youtube/v3/playlistItems");
    playlistUrl.searchParams.set("part", "snippet,contentDetails");
    playlistUrl.searchParams.set("playlistId", uploadsPlaylistId);
    playlistUrl.searchParams.set("maxResults", "50");
    if (typeof body.page_token === "string" && body.page_token.length <= 512) playlistUrl.searchParams.set("pageToken", body.page_token);
    const playlistData = await youtubeJson(playlistUrl, accessToken, apiKey);
    const items = Array.isArray(playlistData.items) ? playlistData.items : [];
    const videos = items.map((item: any) => {
      const snippet = item.snippet ?? {};
      const id = item.contentDetails?.videoId ?? snippet.resourceId?.videoId;
      if (typeof id !== "string" || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
      const thumbs = snippet.thumbnails ?? {};
      const thumbnail = thumbs.maxres?.url ?? thumbs.standard?.url ?? thumbs.high?.url ?? thumbs.medium?.url ?? thumbs.default?.url ?? null;
      return {
        id,
        title: typeof snippet.title === "string" ? snippet.title : "Untitled video",
        description: typeof snippet.description === "string" ? snippet.description.slice(0, 500) : "",
        published_at: snippet.publishedAt ?? item.contentDetails?.videoPublishedAt ?? null,
        thumbnail,
        channel_title: snippet.channelTitle ?? channel.snippet.title,
        privacy_status: snippet.status?.privacyStatus ?? "unknown",
      };
    }).filter(Boolean);
    return reply({
      ok: true,
      channel: { id: channel.id, title: channel.snippet.title, handle: "@mathematicsclinicnigeria", thumbnail: channel.snippet.thumbnails?.medium?.url ?? null },
      videos,
      next_page_token: playlistData.nextPageToken ?? null,
      total_results: playlistData.pageInfo?.totalResults ?? videos.length,
    });
  } catch (error) {
    console.error("youtube-channel-videos:", error);
    return reply({ error: error instanceof Error ? error.message : "The channel video library could not be loaded." }, 502);
  }
});
