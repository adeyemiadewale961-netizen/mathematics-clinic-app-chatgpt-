import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  const jwt = req.headers.get("Authorization")?.match(/^Bearer\\s+(.+)$/i)?.[1];
  if (!jwt) return reply({ error: "Sign in with your Director account." }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const apiKey = Deno.env.get("YOUTUBE_API_KEY");
  if (!url || !anon || !service || !apiKey) return reply({ error: "Public YouTube search is not configured on the secure backend." }, 503);

  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(jwt);
  if (authError || !auth.user) return reply({ error: "Your sign-in session has expired." }, 401);
  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: roles, error: roleError } = await db.from("user_roles").select("role").eq("user_id", auth.user.id);
  const { data: grant, error: grantError } = await db.from("mc_lesson_video_managers").select("user_id").eq("user_id", auth.user.id).maybeSingle();
  if (roleError || grantError) return reply({ error: "Lesson video permissions could not be verified." }, 503);
  const authorized = (roles ?? []).some((row: { role: string }) => String(row.role).toLowerCase() === "director") || Boolean(grant);
  if (!authorized) return reply({ error: "The Director has not assigned YouTube lesson management to this account." }, 403);

  let body: { query?: unknown; page_token?: unknown };
  try { body = await req.json(); } catch { return reply({ error: "A valid JSON request is required." }, 400); }
  const query = typeof body.query === "string" ? body.query.trim().slice(0, 100) : "";
  if (query.length < 2) return reply({ error: "Enter at least two characters to search public videos." }, 400);

  try {
    const searchUrl = new URL("https://www.googleapis.com/youtube/v3/search");
    searchUrl.searchParams.set("key", apiKey);
    searchUrl.searchParams.set("part", "snippet");
    searchUrl.searchParams.set("type", "video");
    searchUrl.searchParams.set("videoEmbeddable", "true");
    searchUrl.searchParams.set("safeSearch", "strict");
    searchUrl.searchParams.set("maxResults", "25");
    searchUrl.searchParams.set("q", query);
    if (typeof body.page_token === "string" && body.page_token.length <= 512) searchUrl.searchParams.set("pageToken", body.page_token);
    const searchResponse = await fetch(searchUrl);
    const searchData = await searchResponse.json().catch(() => null);
    if (!searchResponse.ok) return reply({ error: searchData?.error?.message || "YouTube public search failed." }, 502);
    const ids = (Array.isArray(searchData?.items) ? searchData.items : [])
      .map((item: any) => item.id?.videoId)
      .filter((id: unknown) => typeof id === "string" && /^[A-Za-z0-9_-]{11}$/.test(id));
    if (!ids.length) return reply({ ok: true, videos: [], next_page_token: searchData.nextPageToken ?? null });
    const detailsUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
    detailsUrl.searchParams.set("key", apiKey);
    detailsUrl.searchParams.set("part", "snippet,status");
    detailsUrl.searchParams.set("id", ids.join(","));
    const detailsResponse = await fetch(detailsUrl);
    const detailsData = await detailsResponse.json().catch(() => null);
    if (!detailsResponse.ok) return reply({ error: detailsData?.error?.message || "YouTube video details could not be loaded." }, 502);
    const videos = (Array.isArray(detailsData?.items) ? detailsData.items : []).filter((v: any) =>
      v.status?.embeddable === true && v.status?.privacyStatus === "public"
    ).map((v: any) => ({
      id: v.id,
      title: String(v.snippet?.title ?? "Untitled video"),
      description: String(v.snippet?.description ?? "").slice(0, 500),
      published_at: v.snippet?.publishedAt ?? null,
      thumbnail: v.snippet?.thumbnails?.high?.url ?? v.snippet?.thumbnails?.medium?.url ?? v.snippet?.thumbnails?.default?.url ?? null,
      channel_title: String(v.snippet?.channelTitle ?? "YouTube creator"),
      privacy_status: "public",
    }));
    return reply({ ok: true, videos, next_page_token: searchData.nextPageToken ?? null });
  } catch (error) {
    console.error("youtube-public-search:", error);
    return reply({ error: error instanceof Error ? error.message : "Public YouTube search failed." }, 502);
  }
});
