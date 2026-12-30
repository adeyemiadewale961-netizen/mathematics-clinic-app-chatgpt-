import { supabase } from "@/lib/auth/supabase-client";

export type ClinicLiveAudience = "student" | "parent" | "teacher" | "all";
export type ClinicLiveBroadcast = {
  audience: ClinicLiveAudience;
  singleton: boolean;
  youtube_video_id: string | null;
  title: string;
  scheduled_at: string | null;
  is_live: boolean;
  updated_at: string;
};

const columns = "audience,singleton,youtube_video_id,title,scheduled_at,is_live,updated_at";

export async function loadClinicLiveBroadcast(audience: ClinicLiveAudience): Promise<ClinicLiveBroadcast | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from("mc_chat_live_broadcast")
    .select(columns).eq("audience", audience).maybeSingle();
  if (error) throw error;
  return data as ClinicLiveBroadcast | null;
}

export async function loadVisibleClinicLiveBroadcast(audience: ClinicLiveAudience): Promise<ClinicLiveBroadcast | null> {
  if (audience === "all") return loadClinicLiveBroadcast("all");
  const [specific, general] = await Promise.all([
    loadClinicLiveBroadcast(audience),
    loadClinicLiveBroadcast("all"),
  ]);
  if (specific?.is_live && specific.youtube_video_id) return specific;
  if (general?.is_live && general.youtube_video_id) return general;
  return specific ?? general;
}

export async function loadClinicLiveBroadcasts(): Promise<ClinicLiveBroadcast[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from("mc_chat_live_broadcast").select(columns);
  if (error) throw error;
  return (data ?? []) as ClinicLiveBroadcast[];
}

export function watchClinicLiveBroadcast(onChange: (value: ClinicLiveBroadcast) => void) {
  if (!supabase) return () => undefined;
  const channel = supabase.channel("clinic-live-broadcasts")
    .on("postgres_changes", { event: "*", schema: "public", table: "mc_chat_live_broadcast" }, (payload) => {
      const row = (payload.new ?? payload.old) as Partial<ClinicLiveBroadcast> | undefined;
      if (row?.audience) void loadClinicLiveBroadcast(row.audience).then((value) => { if (value) onChange(value); }).catch(() => undefined);
    }).subscribe();
  return () => { void supabase?.removeChannel(channel); };
}

export async function saveClinicLiveBroadcast(input: {
  audience: ClinicLiveAudience;
  youtubeVideoId: string | null;
  title?: string;
  scheduledAt: string | null;
  isLive: boolean;
}) {
  if (!supabase) throw new Error("Live meeting is temporarily unavailable.");
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) throw new Error("Sign in again before managing the live meeting.");
  const { error } = await supabase.from("mc_chat_live_broadcast").upsert({
    audience: input.audience, singleton: true, youtube_video_id: input.youtubeVideoId,
    title: input.title?.trim() || "Mathematics Clinic Live Meeting",
    scheduled_at: input.scheduledAt, is_live: input.isLive,
    updated_by: auth.user.id, updated_at: new Date().toISOString(),
  }, { onConflict: "audience" });
  if (error) throw error;
  return loadClinicLiveBroadcast(input.audience);
}

export function clinicYoutubeVideoId(value: string) {
  const trimmed = value.trim();
  const match = trimmed.match(/(?:v=|youtu\.be\/|embed\/|live\/)([A-Za-z0-9_-]{11})/);
  const id = match?.[1] ?? (/^[A-Za-z0-9_-]{11}$/.test(trimmed) ? trimmed : "");
  return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : "";
}
