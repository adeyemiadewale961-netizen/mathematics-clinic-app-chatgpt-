import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Music2, Volume2, VolumeX } from "lucide-react";
import { Btn, Card, Field } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";

type MusicSettings = {
  multiplication_music_enabled: boolean;
  multiplication_music_track_a_url: string | null;
  multiplication_music_track_b_url: string | null;
  multiplication_music_volume_min: number;
  multiplication_music_volume_max: number;
  multiplication_music_volume_default: number;
};

const DEFAULTS: MusicSettings = {
  multiplication_music_enabled: true,
  multiplication_music_track_a_url: null,
  multiplication_music_track_b_url: null,
  multiplication_music_volume_min: 0,
  multiplication_music_volume_max: 10,
  multiplication_music_volume_default: 5,
};

const TRACKS = [
  { key: "a", label: "Taking It Steady", column: "multiplication_music_track_a_url" as const },
  { key: "b", label: "Solve First, Get Pass", column: "multiplication_music_track_b_url" as const },
];

export function MultiplicationMusicControls() {
  const [settings, setSettings] = useState<MusicSettings>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<"a" | "b" | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    if (!supabase) { setError("Secure database connection is unavailable."); setLoading(false); return; }
    const { data, error: readError } = await supabase.from("mc_app_settings")
      .select("multiplication_music_enabled,multiplication_music_track_a_url,multiplication_music_track_b_url,multiplication_music_volume_min,multiplication_music_volume_max,multiplication_music_volume_default")
      .eq("id", true).single();
    if (readError) throw readError;
    setSettings({ ...DEFAULTS, ...data });
  }, []);

  useEffect(() => {
    let live = true;
    void refresh().catch((cause) => { if (live) setError(cause instanceof Error ? cause.message : "Music settings could not be loaded."); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [refresh]);

  const upload = async (key: "a" | "b", file?: File) => {
    if (!file || !supabase) return;
    if (file.size > 20 * 1024 * 1024) { setError("Each music file must be 20 MB or smaller."); return; }
    const allowed = ["audio/mpeg", "audio/mp4", "audio/aac", "video/mp4", "audio/x-m4a"];
    if (!allowed.includes(file.type) && !/\.(mp3|m4a|aac|mp4)$/i.test(file.name)) {
      setError("Choose an MP3, M4A, AAC or MP4 audio file."); return;
    }
    setUploading(key); setError(""); setMessage("");
    try {
      // The Director has already passed the Director-panel gate. Re-check the
      // live Supabase identity and global Director grant before touching Storage;
      // do not ask for a second, unrelated PIN inside the upload control.
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session) {
        throw new Error("Your Director session has expired. Sign in to the Director account again.");
      }
      const { data: authData, error: authError } = await supabase.auth.getUser(sessionData.session.access_token);
      if (authError || authData.user?.id !== sessionData.session.user.id) {
        throw new Error("The signed-in Director account could not be verified. Please sign in again.");
      }
      const { data: isDirector, error: roleError } = await supabase.rpc("mc_current_user_has_role", {
        p_roles: ["director"],
      });
      if (roleError) throw new Error("Director upload permission could not be checked. Please refresh the Director panel and try again.");
      if (isDirector !== true) throw new Error("This upload requires the Global Director account. Sign out and sign in with that account.");

      const extension = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4";
      const path = `multiplication-${key}.${extension}`;
      const { error: uploadError } = await supabase.storage.from("mc-multiplication-music")
        .upload(path, file, { upsert: true, contentType: file.type || "video/mp4", cacheControl: "3600" });
      if (uploadError) throw uploadError;
      const { data } = supabase.storage.from("mc-multiplication-music").getPublicUrl(path);
      const trackUpdate = key === "a"
        ? { multiplication_music_track_a_url: data.publicUrl }
        : { multiplication_music_track_b_url: data.publicUrl };
      const { error: saveError } = await supabase.from("mc_app_settings").update(trackUpdate).eq("id", true);
      if (saveError) throw saveError;
      await refresh();
      setMessage(`${key === "a" ? TRACKS[0].label : TRACKS[1].label} uploaded and saved.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The music file could not be uploaded."); }
    finally { setUploading(null); }
  };

  const save = async () => {
    if (!supabase) return;
    if (settings.multiplication_music_volume_min < 0 || settings.multiplication_music_volume_max > 10 ||
      settings.multiplication_music_volume_min > settings.multiplication_music_volume_max) {
      setError("Set a valid volume range. The maximum is 10% to keep the music quiet."); return;
    }
    if (settings.multiplication_music_volume_default < settings.multiplication_music_volume_min ||
      settings.multiplication_music_volume_default > settings.multiplication_music_volume_max) {
      setError("Default volume must sit inside the permitted minimum and maximum."); return;
    }
    setSaving(true); setError(""); setMessage("");
    try {
      const { error: saveError } = await supabase.from("mc_app_settings").update({
        multiplication_music_enabled: settings.multiplication_music_enabled,
        multiplication_music_volume_min: settings.multiplication_music_volume_min,
        multiplication_music_volume_max: settings.multiplication_music_volume_max,
        multiplication_music_volume_default: settings.multiplication_music_volume_default,
      }).eq("id", true);
      if (saveError) throw saveError;
      setMessage("Multiplication music settings saved.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Music settings could not be saved."); }
    finally { setSaving(false); }
  };

  return <Card>
    <h3 className="font-semibold">Multiplication challenge background music</h3>
    <p className="mt-1 text-xs text-muted">Upload the two supplied tracks here. They play quietly during multiplication sessions only. The default sequence alternates automatically after each track ends.</p>
    {loading ? <p className="mt-3 text-sm text-muted">Loading music settings…</p> : <>
      <label className="mt-3 flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" checked={settings.multiplication_music_enabled} onChange={(event) => setSettings((current) => ({ ...current, multiplication_music_enabled: event.target.checked }))} />
        Enable background music
      </label>
      {TRACKS.map((track) => <div key={track.key} className="mt-3 rounded-xl border border-line p-3">
        <p className="text-sm font-semibold">{track.label}</p>
        <p className="mt-1 text-xs text-muted">{settings[track.column] ? "Track uploaded and ready." : "No track uploaded yet."}</p>
        <label className="mt-2 block text-xs font-semibold">Choose audio file
          <input className="mt-1 block w-full text-sm" type="file" accept="audio/*,video/mp4,.mp3,.m4a,.aac,.mp4"
            disabled={uploading !== null}
            onChange={(event) => {
              // Keep the native Android WebView File object alive through the
              // asynchronous Supabase upload. Clearing the input immediately
              // after onChange can make some Android file-picker bridges report
              // "No file picked" before the upload has consumed the file.
              const input = event.currentTarget;
              const file = input.files?.item(0) ?? undefined;
              if (!file) {
                setError("Android did not return a selected file. Open Files, choose the audio/video, then tap Use or Select.");
                return;
              }
              setError("");
              void upload(track.key as "a" | "b", file).finally(() => {
                input.value = "";
              });
            }} />
        </label>
        {uploading === track.key ? <p className="mt-1 text-xs text-muted">Uploading…</p> : null}
      </div>)}
      <h4 className="mt-4 text-sm font-semibold">Learner volume limits</h4>
      <p className="mt-1 text-xs text-muted">Learners may adjust volume within these limits or mute the music. The maximum is capped at 10% to keep it in the background.</p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <label className="text-xs font-semibold">Lowest %
          <Field type="number" min={0} max={10} value={settings.multiplication_music_volume_min}
            onChange={(event) => setSettings((current) => ({ ...current, multiplication_music_volume_min: Number(event.target.value) }))} />
        </label>
        <label className="text-xs font-semibold">Highest %
          <Field type="number" min={0} max={10} value={settings.multiplication_music_volume_max}
            onChange={(event) => setSettings((current) => ({ ...current, multiplication_music_volume_max: Number(event.target.value) }))} />
        </label>
        <label className="text-xs font-semibold">Default %
          <Field type="number" min={0} max={10} value={settings.multiplication_music_volume_default}
            onChange={(event) => setSettings((current) => ({ ...current, multiplication_music_volume_default: Number(event.target.value) }))} />
        </label>
      </div>
      {error ? <p role="alert" className="mt-2 text-sm text-miss">{error}</p> : null}
      {message ? <p role="status" className="mt-2 text-sm text-clinic">{message}</p> : null}
      <Btn className="mt-3 w-full" disabled={saving || uploading !== null} onClick={() => void save()}>{saving ? "Saving…" : "Save music settings"}</Btn>
    </>}
  </Card>;
}

type LearnerMode = "alternate" | "a" | "b";
type LearnerPrefs = { mode: LearnerMode; muted: boolean; volume: number };

export function MultiplicationBackgroundMusic({ userId, listening }: { userId: string; listening: boolean }) {
  const [settings, setSettings] = useState<MusicSettings>(DEFAULTS);
  const [prefs, setPrefs] = useState<LearnerPrefs>({ mode: "alternate", muted: false, volume: 5 });
  const [current, setCurrent] = useState<"a" | "b">("a");
  const [needsTap, setNeedsTap] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [pageVisible, setPageVisible] = useState(() => typeof document === "undefined" || document.visibilityState === "visible");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const storageKey = `mc-multiplication-music-${userId}`;
  const urls = useMemo(() => ({
    a: settings.multiplication_music_track_a_url,
    b: settings.multiplication_music_track_b_url,
  }), [settings.multiplication_music_track_a_url, settings.multiplication_music_track_b_url]);
  const activeUrl = urls[current];

  useEffect(() => {
    const updateVisibility = () => setPageVisible(document.visibilityState === "visible");
    const onPageHide = () => setPageVisible(false);
    const onPageShow = () => setPageVisible(true);
    document.addEventListener("visibilitychange", updateVisibility);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", updateVisibility);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) setPrefs((old) => ({ ...old, ...JSON.parse(saved), volume: Math.min(10, Math.max(0, Number(JSON.parse(saved).volume ?? 5))) }));
    } catch { /* use quiet defaults */ }
  }, [storageKey]);

  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void supabase.from("mc_app_settings")
      .select("multiplication_music_enabled,multiplication_music_track_a_url,multiplication_music_track_b_url,multiplication_music_volume_min,multiplication_music_volume_max,multiplication_music_volume_default")
      .eq("id", true).single().then(({ data }) => {
        if (!live || !data) return;
        setSettings({ ...DEFAULTS, ...data });
        setPrefs((old) => ({ ...old, volume: Math.min(10, data.multiplication_music_volume_max, Math.max(data.multiplication_music_volume_min, old.volume || data.multiplication_music_volume_default)) }));
      });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(prefs)); } catch { /* local preference is optional */ }
  }, [prefs, storageKey]);

  const play = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || !settings.multiplication_music_enabled || !activeUrl || prefs.muted || listening || !pageVisible) return;
    audio.volume = Math.max(0, Math.min(0.1, prefs.volume / 100));
    try { await audio.play(); setNeedsTap(false); }
    catch { setNeedsTap(true); }
  }, [activeUrl, listening, pageVisible, prefs.muted, prefs.volume, settings.multiplication_music_enabled]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!settings.multiplication_music_enabled || !activeUrl || prefs.muted || listening || !pageVisible) {
      audio.pause();
      return;
    }
    audio.volume = Math.max(0, Math.min(0.1, prefs.volume / 100));
    void play();
  }, [activeUrl, listening, pageVisible, play, prefs.muted, prefs.volume, settings.multiplication_music_enabled]);

  const onEnded = () => {
    if (prefs.mode === "alternate") setCurrent((old) => old === "a" ? "b" : "a");
    else {
      const audio = audioRef.current;
      if (audio) { audio.currentTime = 0; void play(); }
    }
  };

  const hasAnyTrack = Boolean(urls.a || urls.b);
  if (!settings.multiplication_music_enabled || !hasAnyTrack) return null;

  return <div className="relative shrink-0">
    <audio ref={audioRef} src={activeUrl ?? undefined} preload="auto" onEnded={onEnded} />
    <button type="button" aria-label="Music settings" title="Music settings" onClick={() => setShowControls((value) => !value)}
      className="flex size-9 items-center justify-center rounded-full border border-line bg-card text-muted">
      {prefs.muted ? <VolumeX className="size-4" /> : <Music2 className="size-4" />}
    </button>
    {showControls ? <div className="absolute right-0 top-10 z-[95] w-48 rounded-xl border border-line bg-card p-3 shadow-xl">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-navy">Background music</span>
        <button type="button" aria-label={prefs.muted ? "Unmute background music" : "Mute background music"}
          className="flex size-8 items-center justify-center rounded-full border border-line"
          onClick={() => setPrefs((old) => ({ ...old, muted: !old.muted }))}>
          {prefs.muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
        </button>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <span className="w-8 text-[11px] tabular-nums text-muted">{prefs.muted ? "Off" : String(prefs.volume) + "%"}</span>
        <input aria-label="Background music volume" type="range" min={settings.multiplication_music_volume_min}
          max={Math.min(10, settings.multiplication_music_volume_max)} value={Math.min(10, settings.multiplication_music_volume_max, Math.max(settings.multiplication_music_volume_min, prefs.volume))}
          disabled={prefs.muted || settings.multiplication_music_volume_min === settings.multiplication_music_volume_max}
          onChange={(event) => setPrefs((old) => ({ ...old, volume: Number(event.target.value) }))}
          className="min-w-0 flex-1 accent-current" />
      </div>
      {needsTap && !prefs.muted && !listening && pageVisible ? <Btn tone="ghost" className="mt-2 w-full" onClick={() => void play()}>Play music</Btn> : null}
    </div> : null}
  </div>;
}
