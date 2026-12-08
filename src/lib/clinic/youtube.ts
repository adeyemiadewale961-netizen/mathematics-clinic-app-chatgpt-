import { supabase } from "@/lib/auth/supabase-client";

export type PulledFilm = { id: string; title: string };
export type YoutubeSubscriptionResult = {
  ok: true; subscribed: boolean; reminder_due: boolean; channel_url: string;
  reminder: string | null; checked_at: string;
};

export async function pullYoutube(source: string): Promise<{ films: PulledFilm[]; feed: string }> {
  if (!supabase) throw new Error("Secure sign-in is not configured.");
  const { data, error } = await supabase.functions.invoke("youtube-feed", { body: { source } });
  if (error) throw new Error(error.message || "YouTube feed could not be loaded.");
  const result = data as { films?: PulledFilm[]; feed?: string; error?: string } | null;
  if (!result || result.error) throw new Error(result?.error || "YouTube feed could not be loaded.");
  if (!Array.isArray(result.films) || !result.feed) throw new Error("YouTube returned an invalid film list.");
  return { films: result.films, feed: result.feed };
}

/** Link the current Clinic identity to Google with the read-only YouTube subscription scope. */
async function youtubeInviteAction(action: "invite_status" | "dismiss_invite" | "begin_verification") {
  if (!supabase) throw new Error("Secure sign-in is not configured.");
  const { data, error } = await supabase.functions.invoke("youtube-subscription", { body: { action } });
  if (error) throw new Error(error.message || "YouTube invitation could not be updated.");
  if (data?.ok !== true) throw new Error(data?.error || "YouTube invitation could not be updated.");
  return data as { ok: true; responded?: boolean };
}

export async function getYoutubeInviteStatus(): Promise<boolean> {
  const result = await youtubeInviteAction("invite_status");
  return result.responded === true;
}

export async function dismissYoutubeInvite(): Promise<void> {
  await youtubeInviteAction("dismiss_invite");
}

export async function connectYoutubeSubscriptionAccount() {
  if (!supabase) throw new Error("Secure sign-in is not configured.");
  const { data, error } = await supabase.auth.linkIdentity({
    provider: "google",
    options: {
      scopes: "https://www.googleapis.com/auth/youtube.readonly",
      redirectTo: window.location.href,
      queryParams: { access_type: "offline", prompt: "select_account consent" },
    },
  });
  if (error) throw error;
  if (!data.url) throw new Error("Google did not return an authorization URL.");
  await youtubeInviteAction("begin_verification");
  window.location.assign(data.url);
}

/** Call at lesson entry. It only prompts when verification says the member is not subscribed and the 7-day reminder interval elapsed. */
export async function checkYoutubeSubscriptionForLesson(): Promise<YoutubeSubscriptionResult> {
  if (!supabase) throw new Error("Secure sign-in is not configured.");
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const providerToken = sessionData.session?.provider_token;
  if (!providerToken) throw new Error("Connect your Google account to verify your YouTube subscription.");
  const { data, error } = await supabase.functions.invoke("youtube-subscription", {
    body: { access_token: providerToken },
  });
  if (error) throw new Error(error.message || "YouTube subscription status could not be checked.");
  if (data?.ok !== true || typeof data.subscribed !== "boolean" || typeof data.reminder_due !== "boolean") {
    throw new Error(data?.error || "YouTube returned an invalid subscription result.");
  }
  return data as YoutubeSubscriptionResult;
}
export type DirectorYoutubeVideo = {
  id: string; title: string; description: string; published_at: string | null;
  thumbnail: string | null; channel_title: string; privacy_status: string;
};
export type DirectorYoutubeLibrary = {
  ok: true;
  channel: { id: string; title: string; handle: string; thumbnail: string | null };
  videos: DirectorYoutubeVideo[];
  next_page_token: string | null;
  total_results: number;
};

/** Load one page of uploads from the official channel using the Director's linked Google identity. */
export async function loadDirectorYoutubeVideos(pageToken?: string): Promise<DirectorYoutubeLibrary> {
  if (!supabase) throw new Error("Secure sign-in is not configured.");
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const accessToken = sessionData.session?.provider_token;
  if (!accessToken) throw new Error("Connect the Google account that manages the Mathematics Clinic YouTube channel.");
  const { data, error } = await supabase.functions.invoke("youtube-channel-videos", {
    body: { access_token: accessToken, ...(pageToken ? { page_token: pageToken } : {}) },
  });
  if (error) throw new Error(error.message || "Your YouTube channel library could not be loaded.");
  if (data?.ok !== true || !Array.isArray(data.videos) || !data.channel) {
    throw new Error(data?.error || "YouTube returned an invalid channel library.");
  }
  return data as DirectorYoutubeLibrary;
}

/** Search public YouTube videos; the secure edge function filters to public, embeddable results. */
export async function searchPublicYoutubeVideos(query: string, pageToken?: string): Promise<{ videos: DirectorYoutubeVideo[]; next_page_token: string | null }> {
  if (!supabase) throw new Error("Secure sign-in is not configured.");
  const { data, error } = await supabase.functions.invoke("youtube-public-search", {
    body: { query, ...(pageToken ? { page_token: pageToken } : {}) },
  });
  if (error) throw new Error(error.message || "Public YouTube search failed.");
  if (data?.ok !== true || !Array.isArray(data.videos)) throw new Error(data?.error || "YouTube returned an invalid public video list.");
  return { videos: data.videos as DirectorYoutubeVideo[], next_page_token: data.next_page_token ?? null };
}
