import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});

function feedUrl(source: string) {
  const raw = source.trim();
  const channel = raw.match(/channel\/(UC[\w-]{20,})/i)?.[1];
  const list = raw.match(/[?&]list=([\w-]+)/)?.[1];
  const user = raw.match(/youtube\.com\/(?:@|user\/)?([A-Za-z0-9._-]+)/)?.[1];
  if (channel || /^UC[\w-]{20,}$/.test(raw)) {
    return `https://www.youtube.com/feeds/videos.xml?channel_id=${channel || raw}`;
  }
  if (list || /^PL[\w-]{10,}$/.test(raw) || /^UU[\w-]{10,}$/.test(raw)) {
    return `https://www.youtube.com/feeds/videos.xml?playlist_id=${list || raw}`;
  }
  const handle = raw.replace(/^@/, "");
  const name = user && user !== "watch" && user !== "playlist" ? user : handle;
  if (!/^[\w.-]{2,40}$/.test(name)) throw new Error("Paste a channel id, @name, or playlist link.");
  return `https://www.youtube.com/feeds/videos.xml?user=${name}`;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in to manage the lesson feed" }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anonKey) return json({ error: "Server configuration is incomplete" }, 500);
  const authClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Sign in to manage the lesson feed" }, 401);
  let body: { source?: unknown };
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }
  const source = typeof body?.source === "string" ? body.source.trim() : "";
  if (source.length < 2 || source.length > 240) return json({ error: "That source is empty or too long." }, 400);
  let feed: string;
  try { feed = feedUrl(source); } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Invalid YouTube source" }, 400);
  }
  const response = await fetch(feed, { headers: { Accept: "application/atom+xml" } });
  if (!response.ok) return json({ error: `YouTube did not return a film list (${response.status}).` }, 502);
  const xml = await response.text();
  const ids = [...xml.matchAll(/<yt:videoId>([^<]+)<\/yt:videoId>/g)].map((match) => match[1] ?? "");
  const titles = [...xml.matchAll(/<media:title>([^<]+)<\/media:title>/g)].map((match) => (match[1] ?? "Lesson")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
  const films = ids.map((id, index) => ({ id, title: titles[index] ?? "Lesson" }))
    .filter((film) => /^[A-Za-z0-9_-]{6,20}$/.test(film.id)).slice(0, 12);
  if (!films.length) return json({ error: "The feed had no films. Try a channel id that starts with UC." }, 404);
  return json({ films, feed });
});
