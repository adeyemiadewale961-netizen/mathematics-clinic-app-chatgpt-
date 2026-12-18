import { useCallback, useEffect, useMemo, useState } from "react";
import { HandHeart, Play, RefreshCw, Settings2 } from "lucide-react";
import { Btn, Card } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";
import type { DirectorYoutubeVideo } from "@/lib/clinic/youtube";

const CATEGORIES = ["General", "Morning Prayer", "Evening Prayer", "Thanksgiving", "Guidance", "Protection", "Prayer for Studies"];

type CategoryRow = { video_id: string; category: string };

function dayKey() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth()+1).padStart(2,"0"), String(now.getDate()).padStart(2,"0")].join("-");
}

export function PrayerTimeScreen() {
  const me = useClinic((s) => s.me());
  const [videos, setVideos] = useState<DirectorYoutubeVideo[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [preferred, setPreferred] = useState(() => localStorage.getItem("mc-prayer-preference-v1") || "All prayers");
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [isDirector, setIsDirector] = useState(false);
  const [categoryDraft, setCategoryDraft] = useState("General");
  const [savingId, setSavingId] = useState("");

  const refresh = useCallback(async () => {
    if (!supabase) { setError("Prayer videos need a secure sign-in connection."); return; }
    setBusy(true); setError("");
    try {
      const [libraryResult, categoryResult] = await Promise.all([
        supabase.functions.invoke("prayer-channel-videos", { body: {} }),
        supabase.from("mc_prayer_videos").select("video_id,category"),
      ]);
      if (libraryResult.error) throw libraryResult.error;
      if (libraryResult.data?.ok !== true || !Array.isArray(libraryResult.data.videos)) {
        throw new Error(libraryResult.data?.error || "Prayer videos could not be loaded.");
      }
      if (categoryResult.error) throw categoryResult.error;
      setVideos(libraryResult.data.videos as DirectorYoutubeVideo[]);
      setCategories((categoryResult.data ?? []) as CategoryRow[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Prayer videos could not be loaded.");
    } finally { setBusy(false); }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!supabase) return;
      const { data } = await supabase.auth.getUser();
      if (!data.user) return;
      const { data: grant } = await supabase.from("user_roles").select("user_id")
        .eq("user_id", data.user.id).eq("role", "director").is("branch_id", null).maybeSingle();
      if (active) setIsDirector(Boolean(grant));
    })();
    return () => { active = false; };
  }, []);

  const categoryOf = (videoId: string) => categories.find((item) => item.video_id === videoId)?.category || "General";
  // Only videos explicitly assigned by the Global Director appear in members' prayer library.
  const prayerVideos = useMemo(() => videos.filter((video) => categories.some((item) => item.video_id === video.id)), [videos, categories]);
  const visibleVideos = useMemo(() => preferred === "All prayers"
    ? prayerVideos
    : prayerVideos.filter((video) => categoryOf(video.id) === preferred), [prayerVideos, categories, preferred]);
  const unassignedVideos = useMemo(() => videos.filter((video) => !categories.some((item) => item.video_id === video.id)), [videos, categories]);

  useEffect(() => {
    if (!visibleVideos.length) { setSelected(""); return; }
    const today = dayKey();
    const storedDay = localStorage.getItem("mc-prayer-daily-day-v1");
    const storedVideo = localStorage.getItem("mc-prayer-daily-video-v1");
    if (storedDay === today && visibleVideos.some((video) => video.id === storedVideo)) {
      setSelected(storedVideo || "");
      return;
    }
    let recent: string[] = [];
    try { recent = JSON.parse(localStorage.getItem("mc-prayer-recent-v1") || "[]") as string[]; } catch { recent = []; }
    const fresh = visibleVideos.filter((video) => !recent.includes(video.id));
    const pool = fresh.length ? fresh : visibleVideos;
    const choice = pool[Math.floor(Math.random() * pool.length)];
    setSelected(choice.id);
    localStorage.setItem("mc-prayer-daily-day-v1", today);
    localStorage.setItem("mc-prayer-daily-video-v1", choice.id);
    localStorage.setItem("mc-prayer-recent-v1", JSON.stringify([choice.id, ...recent.filter((id) => id !== choice.id)].slice(0, 7)));
  }, [visibleVideos, preferred]);

  const chooseVideo = (id: string) => {
    setSelected(id);
    localStorage.setItem("mc-prayer-daily-day-v1", dayKey());
    localStorage.setItem("mc-prayer-daily-video-v1", id);
    let recent: string[] = [];
    try { recent = JSON.parse(localStorage.getItem("mc-prayer-recent-v1") || "[]") as string[]; } catch { recent = []; }
    localStorage.setItem("mc-prayer-recent-v1", JSON.stringify([id, ...recent.filter((item) => item !== id)].slice(0, 7)));
  };

  const saveCategory = async (videoId: string) => {
    if (!supabase || !isDirector) return;
    setSavingId(videoId); setError("");
    const { error: saveError } = await supabase.from("mc_prayer_videos").upsert({
      video_id: videoId, category: categoryDraft, updated_at: new Date().toISOString(),
    }, { onConflict: "video_id" });
    setSavingId("");
    if (saveError) { setError(saveError.message); return; }
    setCategories((current) => [...current.filter((item) => item.video_id !== videoId), { video_id: videoId, category: categoryDraft }]);
  };

  const active = videos.find((video) => video.id === selected);
  return <div className="space-y-3">
    <div className="flex items-center justify-between gap-2">
      <div><p className="text-xs font-bold uppercase tracking-wide text-clinic">Prayer Time</p><h2 className="font-display text-3xl text-navy">Prayer video library</h2></div>
      <Btn tone="ghost" disabled={busy} onClick={() => void refresh()}><RefreshCw className="mr-1 size-4" />Refresh</Btn>
    </div>
    <Card>
      <div className="flex items-center gap-2"><HandHeart className="size-5 text-clinic"/><p className="font-semibold">Your daily prayer</p></div>
      <p className="mt-1 text-sm text-muted">Choose your preferred prayer category once. Mathematics Clinic will select a video automatically each day and avoid recently played videos where possible.</p>
      <label className="mt-3 block text-xs font-semibold">Preferred prayer category</label>
      <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={preferred} onChange={(event) => {
        const value = event.target.value; setPreferred(value); localStorage.setItem("mc-prayer-preference-v1", value);
      }}>
        <option>All prayers</option>{CATEGORIES.map((category) => <option key={category}>{category}</option>)}
      </select>
      {active ? <p className="mt-2 text-xs text-clinic">Today's selection: {active.title}</p> : null}
    </Card>
    {active ? <Card>
      <p className="mb-2 text-sm font-bold">{active.title}</p>
      <div className="aspect-video overflow-hidden rounded-xl bg-black">
        <iframe className="h-full w-full" src={`https://www.youtube-nocookie.com/embed/${active.id}?autoplay=0&playsinline=1&rel=0`} title={active.title} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen />
      </div>
      <p className="mt-2 text-xs text-muted">Playing directly from the official Mathematics Clinic YouTube channel.</p>
    </Card> : null}
    <div className="flex items-center justify-between"><h3 className="font-semibold">Browse prayers</h3><span className="text-xs text-muted">{visibleVideos.length} videos</span></div>
    {busy ? <p className="text-sm text-muted">Loading official channel videos…</p> : null}
    {!busy && !visibleVideos.length ? <Card><p className="text-sm text-muted">{error ? "The library could not be loaded." : "No videos are currently available in this category. Choose All prayers or ask the Director to assign videos to this category."}</p></Card> : null}
    <div className="grid grid-cols-2 gap-2">
      {visibleVideos.map((video) => <Card key={video.id} className="p-2">
        <button type="button" className="w-full text-left" onClick={() => chooseVideo(video.id)}>
          <div className="relative aspect-video overflow-hidden rounded-lg bg-black">
            {video.thumbnail ? <img src={video.thumbnail} alt="" className="h-full w-full object-cover"/> : <div className="grid h-full place-items-center"><Play className="size-8 text-white"/></div>}
            <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-white"><Play className="inline size-3"/> Play</span>
          </div>
          <p className="mt-2 line-clamp-2 text-xs font-bold">{video.title}</p>
          <p className="mt-1 text-[10px] text-muted">{categoryOf(video.id)}</p>
        </button>
        {isDirector ? <div className="mt-2 border-t border-line pt-2">
          <label className="text-[10px] font-semibold">Set category</label>
          <select className="mt-1 min-h-9 w-full rounded-lg border border-line bg-card px-2 text-xs" value={categoryDraft} onChange={(event) => setCategoryDraft(event.target.value)}>
            {CATEGORIES.map((category) => <option key={category}>{category}</option>)}
          </select>
          <Btn className="mt-1 w-full" tone="paper" disabled={savingId === video.id} onClick={() => void saveCategory(video.id)}>{savingId === video.id ? "Saving…" : "Save category"}</Btn>
        </div> : null}
      </Card>)}
    </div>
    {isDirector && unassignedVideos.length ? <div className="space-y-2">
      <h3 className="font-semibold">Add official channel videos to the prayer library</h3>
      <p className="text-xs text-muted">Only videos you add here will be shown to students, parents and teachers as prayers.</p>
      <div className="grid grid-cols-2 gap-2">
        {unassignedVideos.map((video) => <Card key={video.id} className="p-2">
          <div className="aspect-video overflow-hidden rounded-lg bg-black">
            {video.thumbnail ? <img src={video.thumbnail} alt="" className="h-full w-full object-cover"/> : null}
          </div>
          <p className="mt-2 line-clamp-2 text-xs font-bold">{video.title}</p>
          <select className="mt-2 min-h-9 w-full rounded-lg border border-line bg-card px-2 text-xs" value={categoryDraft} onChange={(event) => setCategoryDraft(event.target.value)}>
            {CATEGORIES.map((category) => <option key={category}>{category}</option>)}
          </select>
          <Btn className="mt-1 w-full" tone="paper" disabled={savingId === video.id} onClick={() => void saveCategory(video.id)}>{savingId === video.id ? "Saving…" : "Add to prayer library"}</Btn>
        </Card>)}
      </div>
    </div> : null}
    {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
    {isDirector ? <Card><p className="flex items-center gap-2 text-sm font-semibold"><Settings2 className="size-4"/> Director controls</p><p className="mt-1 text-xs text-muted">Assign official channel videos to prayer categories. Only the Global Director can save category assignments.</p></Card> : null}
  </div>;
}
