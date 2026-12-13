import { supabase } from "@/lib/auth/supabase-client";

export type ClinicLiveBroadcast = {
  singleton: boolean;
  youtube_video_id: string | null;
  title: string;
  scheduled_at: string | null;
  is_live: boolean;
  updated_at: string;
};

export async function loadClinicLiveBroadcast(): Promise<ClinicLiveBroadcast | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("mc_chat_live_broadcast")
    .select("singleton,youtube_video_id,title,scheduled_at,is_live,updated_at")
    .eq("singleton", true)
    .maybeSingle();
  if (error) throw error;
  return data as ClinicLiveBroadcast | null;
}

export function watchClinicLiveBroadcast(onChange: (value: ClinicLiveBroadcast | null) => void) {
  if (!supabase) return () => undefined;
  const channel = supabase
    .channel("clinic-live-broadcast")
    .on("postgres_changes", { event: "*", schema: "public", table: "mc_chat_live_broadcast" }, () => {
      void loadClinicLiveBroadcast().then(onChange).catch(() => undefined);
    })
    .subscribe();
  return () => { void supabase?.removeChannel(channel); };
}

export async function saveClinicLiveBroadcast(input: {
  youtubeVideoId: string | null;
  title?: string;
  scheduledAt: string | null;
  isLive: boolean;
}) {
  if (!supabase) throw new Error("Live meeting is temporarily unavailable.");
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) throw new Error("Sign in again before managing the live meeting.");
  const { error } = await supabase.from("mc_chat_live_broadcast").upsert({
    singleton: true,
    youtube_video_id: input.youtubeVideoId,
    title: input.title?.trim() || "Mathematics Clinic Live Meeting",
    scheduled_at: input.scheduledAt,
    is_live: input.isLive,
    updated_by: auth.user.id,
    updated_at: new Date().toISOString(),
  }, { onConflict: "singleton" });
  if (error) throw error;
  return loadClinicLiveBroadcast();
}

export function clinicYoutubeVideoId(value: string) {
  const trimmed = value.trim();
  const match = trimmed.match(/(?:v=|youtu\.be\/|embed\/|live\/)([A-Za-z0-9_-]{11})/);
  const id = match?.[1] ?? (/^[A-Za-z0-9_-]{11}$/.test(trimmed) ? trimmed : "");
  return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : "";
}
