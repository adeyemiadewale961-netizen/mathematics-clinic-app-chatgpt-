import { supabase } from "@/lib/auth/supabase-client";

export type PulledFilm = { id: string; title: string };

export async function pullYoutube(source: string): Promise<{ films: PulledFilm[]; feed: string }> {
  if (!supabase) throw new Error("Secure sign-in is not configured.");
  const { data, error } = await supabase.functions.invoke("youtube-feed", {
    body: { source },
  });
  if (error) throw new Error(error.message || "YouTube feed could not be loaded.");
  const result = data as { films?: PulledFilm[]; feed?: string; error?: string } | null;
  if (!result || result.error) throw new Error(result?.error || "YouTube feed could not be loaded.");
  if (!Array.isArray(result.films) || !result.feed) throw new Error("YouTube returned an invalid film list.");
  return { films: result.films, feed: result.feed };
}
