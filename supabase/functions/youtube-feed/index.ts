import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});

function playlistFeed(source: string): string | null {
  const raw = source.trim();
  const list = raw.match(/[?&]list=([\w-]+)/)?.[1];
  const id = list || (/^(PL|UU)[\w-]{10,}$/.test(raw) ? raw : "");
  return id ? `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(id)}` : null;
}

async function channelFeed(source: string, apiKey: string): Promise<string> {
  const raw = source.trim();
  const channelId = raw.match(/channel\/(UC[\w-]{20,})/i)?.[1] || (/^UC[\w-]{20,}$/.test(raw) ? raw : "");
  if (channelId) return `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;

  const handleFromUrl = raw.match(/youtube\.com\/@([A-Za-z0-9._-]+)/i)?.[1];
  const handle = (handleFromUrl || raw.replace(/^@/, "")).trim();
  if (!/^[A-Za-z0-9._-]{2,40}$/.test(handle)) {
    throw new Error("Paste the Mathematics Clinic channel link, a channel ID, @handle, or playlist link.");
  }

  const endpoint = new URL("https://www.googleapis.com/youtube/v3/channels");
  endpoint.searchParams.set("part", "id");
  endpoint.searchParams.set("forHandle", handle);
  endpoint.searchParams.set("key", apiKey);
  const response = await fetch(endpoint);
  const payload = await response.json().catch(() => null);
  const resolvedId = payload?.items?.[0]?.id;
  if (!response.ok || typeof resolvedId !== "string" || !/^UC[\w-]{20,}$/.test(resolvedId)) {
    throw new Error(payload?.error?.message || "YouTube could not resolve that channel handle. Check the channel link and API configuration.");
  }
  return `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(resolvedId)}`;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in to manage the lesson feed" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const apiKey = Deno.env.get("YOUTUBE_API_KEY");
  if (!url || !anonKey || !apiKey) return json({ error: "Server configuration is incomplete. Check the YouTube API key on the secure backend." }, 503);

  const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Sign in to manage the lesson feed" }, 401);

  let body: { source?: unknown };
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }
  const source = typeof body?.source === "string" ? body.source.trim() : "";
  if (source.length < 2 || source.length > 240) return json({ error: "That source is empty or too long." }, 400);

  try {
    const playlist = playlistFeed(source);
    const feed = playlist || await channelFeed(source, apiKey);
    const response = await fetch(feed, { headers: { Accept: "application/atom+xml" } });
    if (!response.ok) return json({ error: `YouTube did not return a film list (${response.status}).` }, 502);
    const xml = await response.text();
    const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((match) => match[1] ?? "");
    const films = entries.map((entry) => {
      const id = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1] ?? "";
      const rawTitle = entry.match(/<media:title>([^<]+)<\/media:title>/)?.[1] ?? "Lesson";
      const title = rawTitle.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
      return { id, title };
    }).filter((film) => /^[A-Za-z0-9_-]{6,20}$/.test(film.id)).slice(0, 50);
    if (!films.length) return json({ error: "No public videos were found in that channel or playlist." }, 404);
    return json({ films, feed });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not load the YouTube channel." }, 400);
  }
});
