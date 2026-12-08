import { supabase } from "@/lib/auth/supabase-client";

export type ClinicLiveBroadcast = {
  id: string;
  title: string;
  description?: string;
  video_id: string;
  watch_url: string;
  scheduled_start: string;
  privacy_status?: string;
  status: "created" | "live" | "complete" | "cancelled";
  went_live_at?: string | null;
  ended_at?: string | null;
};

async function invoke(action: string, extra: Record<string, unknown> = {}) {
  if (!supabase) throw new Error("Secure sign-in is not configured.");
  const { data, error } = await supabase.functions.invoke("youtube-live", { body: { action, ...extra } });
  if (error) throw new Error(error.message || "YouTube Live request failed.");
  if (data?.error) throw new Error(data.error);
  return data;
}

async function youtubeAccessToken(): Promise<string> {
  if (!supabase) throw new Error("Secure sign-in is not configured.");
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const token = data.session?.provider_token;
  if (!token) throw new Error("Connect the Mathematics Clinic YouTube channel first.");
  return token;
}

export type ClinicLiveState = { live: ClinicLiveBroadcast | null; upcoming: ClinicLiveBroadcast | null };

/** Re-authenticate the Director's Google account with the YouTube Live management scope. */
export async function connectYoutubeLiveChannel() {
  if (!supabase) throw new Error("Secure sign-in is not configured.");
  const redirectTo =
    import.meta.env.VITE_SUPABASE_AUTH_REDIRECT_URL?.trim() ||
    new URL(import.meta.env.BASE_URL, window.location.href).toString();
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      scopes: "https://www.googleapis.com/auth/youtube",
      redirectTo,
      queryParams: { prompt: "consent select_account" },
    },
  });
  if (error) throw error;
}

export async function loadCurrentYoutubeLive(): Promise<ClinicLiveState> {
  const result = await invoke("current");
  return {
    live: (result.live ?? null) as ClinicLiveBroadcast | null,
    upcoming: (result.upcoming ?? null) as ClinicLiveBroadcast | null,
  };
}

export async function loadDirectorYoutubeLives(): Promise<ClinicLiveBroadcast[]> {
  const result = await invoke("overview");
  return Array.isArray(result.broadcasts) ? result.broadcasts as ClinicLiveBroadcast[] : [];
}

export async function createYoutubeLive(input: { title: string; description: string; scheduledStart: string }) {
  const provider_access_token = await youtubeAccessToken();
  return invoke("create", {
    provider_access_token, title: input.title, description: input.description,
    scheduled_start: input.scheduledStart,
  });
}

export async function getYoutubeLiveStreamDetails(id: string) {
  const provider_access_token = await youtubeAccessToken();
  return invoke("stream_details", { provider_access_token, id }) as Promise<{ ingestion_address: string; stream_key: string }>;
}

export async function startYoutubeLive(id: string) {
  const provider_access_token = await youtubeAccessToken();
  return invoke("go_live", { provider_access_token, id });
}

export async function endYoutubeLive(id: string) {
  const provider_access_token = await youtubeAccessToken();
  return invoke("end", { provider_access_token, id });
}
