import { createServerFn } from "@tanstack/react-start";

export type PulledFilm = { id: string; title: string };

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

export const pullYoutube = createServerFn({ method: "POST" })
  .validator((input: { source: string }) => {
    const source = (input?.source ?? "").trim();
    if (source.length < 2 || source.length > 240) throw new Error("That source is empty or too long.");
    return { source };
  })
  .handler(async ({ data }): Promise<{ films: PulledFilm[]; feed: string }> => {
    const feed = feedUrl(data.source);
    const res = await fetch(feed, { headers: { Accept: "application/atom+xml" } });
    if (!res.ok) throw new Error(`YouTube did not return a film list (${res.status}).`);
    const xml = await res.text();
    const ids = [...xml.matchAll(/<yt:videoId>([^<]+)<\/yt:videoId>/g)].map((m) => m[1] ?? "");
    const titles = [...xml.matchAll(/<media:title>([^<]+)<\/media:title>/g)].map((m) => m[1] ?? "Lesson");
    const films = ids
      .map((id, i) => ({ id, title: titles[i] ?? "Lesson" }))
      .filter((film) => film.id.length > 4)
      .slice(0, 12);
    if (!films.length) throw new Error("The feed had no films. Try a channel id that starts with UC.");
    return { films, feed };
  });
