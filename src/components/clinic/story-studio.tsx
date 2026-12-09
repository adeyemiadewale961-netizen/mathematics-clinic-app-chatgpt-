import { useCallback, useEffect, useMemo, useState } from "react";
import { Area, Btn, Card, Field } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";

type StorySeries = { id: string; title: string; description: string; destination_key: string; status: string; created_at: string };
type StoryEpisode = { id: string; series_id: string; episode_number: number; title: string; script_markdown: string; status: string; scheduled_publish_at: string | null; youtube_playlist_id: string | null; video_storage_path: string | null; youtube_video_id: string | null };

const destinations = [
  ["counseling", "Counselling stories"],
  ["lessons", "Mathematics lessons"],
  ["life_skills", "Life skills"],
  ["other", "Other / choose later"],
];

function lagosDateTimeInput(value: string | null) {
  if (!value) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(value));
  const part = (key: string) => parts.find((item) => item.type === key)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

function saveTextFile(name: string, content: string) {
  const file = new File([content], name, { type: "text/markdown" });
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    void navigator.share({ files: [file], title: name }).catch(() => undefined);
    return;
  }
  const url = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function StoryStudio() {
  const [series, setSeries] = useState<StorySeries[]>([]);
  const [episodes, setEpisodes] = useState<StoryEpisode[]>([]);
  const [selectedSeriesId, setSelectedSeriesId] = useState("");
  const [selectedEpisodeId, setSelectedEpisodeId] = useState("");
  const [seriesTitle, setSeriesTitle] = useState("");
  const [seriesDescription, setSeriesDescription] = useState("");
  const [destination, setDestination] = useState("counseling");
  const [episodeTitle, setEpisodeTitle] = useState("");
  const [script, setScript] = useState("");
  const [playlistId, setPlaylistId] = useState("");
  const [publishAt, setPublishAt] = useState("");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const selectedSeries = useMemo(() => series.find((item) => item.id === selectedSeriesId) ?? null, [series, selectedSeriesId]);
  const selectedEpisode = useMemo(() => episodes.find((item) => item.id === selectedEpisodeId) ?? null, [episodes, selectedEpisodeId]);

  const refresh = useCallback(async () => {
    if (!supabase) throw new Error("Story Studio requires a secure Mathematics Clinic session.");
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) throw new Error("Sign in again to open Story Studio.");
    const { data: rows, error: seriesError } = await supabase.from("mc_story_series").select("*").order("updated_at", { ascending: false });
    if (seriesError) throw seriesError;
    const list = (rows ?? []) as StorySeries[];
    setSeries(list);
    const activeId = list.some((item) => item.id === selectedSeriesId) ? selectedSeriesId : list[0]?.id ?? "";
    setSelectedSeriesId(activeId);
    if (!activeId) {
      setEpisodes([]);
      setSelectedEpisodeId("");
      return;
    }
    const { data: episodeRows, error: episodeError } = await supabase.from("mc_story_episodes")
      .select("*").eq("series_id", activeId).order("episode_number", { ascending: true });
    if (episodeError) throw episodeError;
    const episodeList = (episodeRows ?? []) as StoryEpisode[];
    setEpisodes(episodeList);
    const activeEpisodeId = episodeList.some((item) => item.id === selectedEpisodeId) ? selectedEpisodeId : episodeList[episodeList.length - 1]?.id ?? "";
    setSelectedEpisodeId(activeEpisodeId);
    const activeEpisode = episodeList.find((item) => item.id === activeEpisodeId);
    if (activeEpisode) {
      setEpisodeTitle(activeEpisode.title);
      setScript(activeEpisode.script_markdown);
      setPlaylistId(activeEpisode.youtube_playlist_id ?? "");
      setPublishAt(lagosDateTimeInput(activeEpisode.scheduled_publish_at));
    }
  }, [selectedSeriesId, selectedEpisodeId]);

  useEffect(() => {
    let live = true;
    void refresh().catch((cause) => {
      if (live) setError(cause instanceof Error ? cause.message : "Story Studio could not load.");
    });
    return () => { live = false; };
  }, [refresh]);

  const run = async (work: () => Promise<void>, success: string) => {
    setBusy(true); setError(""); setMessage("");
    try { await work(); setMessage(success); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The Story Studio action failed."); }
    finally { setBusy(false); }
  };

  const createSeries = () => run(async () => {
    if (!supabase) throw new Error("Story Studio is unavailable.");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new Error("Sign in again.");
    if (!seriesTitle.trim()) throw new Error("Enter a story series name.");
    const { data, error: insertError } = await supabase.from("mc_story_series").insert({
      title: seriesTitle.trim(), description: seriesDescription.trim(), destination_key: destination,
      status: "active", created_by: auth.user.id,
    }).select("id").single();
    if (insertError) throw insertError;
    setSelectedSeriesId(String(data.id));
    setSeriesTitle(""); setSeriesDescription("");
  }, "Story series created.");

  const createEpisode = () => run(async () => {
    if (!supabase || !selectedSeriesId) throw new Error("Create or select a story series first.");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new Error("Sign in again.");
    const nextNumber = Math.max(0, ...episodes.map((item) => item.episode_number)) + 1;
    const { data, error: insertError } = await supabase.from("mc_story_episodes").insert({
      series_id: selectedSeriesId, episode_number: nextNumber,
      title: episodeTitle.trim() || `Episode ${nextNumber}`, script_markdown: script,
      created_by: auth.user.id, status: "draft",
    }).select("id").single();
    if (insertError) throw insertError;
    setSelectedEpisodeId(String(data.id));
  }, "Episode draft created.");

  const saveEpisode = () => run(async () => {
    if (!supabase || !selectedEpisodeId) throw new Error("Create an episode draft first.");
    const { error: updateError } = await supabase.from("mc_story_episodes").update({
      title: episodeTitle.trim() || "Untitled episode",
      script_markdown: script,
      youtube_playlist_id: playlistId.trim() || null,
      updated_at: new Date().toISOString(),
    }).eq("id", selectedEpisodeId);
    if (updateError) throw updateError;
  }, "Script and episode details saved.");

  const prepareReview = () => run(async () => {
    if (!supabase || !selectedEpisodeId) throw new Error("Save an episode draft first.");
    const { error: updateError } = await supabase.from("mc_story_episodes").update({
      title: episodeTitle.trim() || "Untitled episode", script_markdown: script,
      youtube_playlist_id: playlistId.trim() || null, status: "ready_for_review",
      updated_at: new Date().toISOString(),
    }).eq("id", selectedEpisodeId);
    if (updateError) throw updateError;
  }, "Episode submitted for review. It has not been published.");

  const scheduleEpisode = () => run(async () => {
    if (!supabase || !selectedEpisodeId || !publishAt) throw new Error("Choose an episode and its publish date and time.");
    const instant = new Date(publishAt + ":00+01:00");
    if (Number.isNaN(instant.getTime()) || instant.getTime() <= Date.now()) throw new Error("Choose a future publish time.");
    const { error: updateError } = await supabase.from("mc_story_episodes").update({
      title: episodeTitle.trim() || "Untitled episode", script_markdown: script,
      youtube_playlist_id: playlistId.trim() || null, status: "scheduled",
      scheduled_publish_at: instant.toISOString(), publish_timezone: "Africa/Lagos",
      updated_at: new Date().toISOString(),
    }).eq("id", selectedEpisodeId);
    if (updateError) throw updateError;
  }, "Publishing schedule saved. Automatic YouTube publishing still needs the secure publisher service.");

  const askGemini = async () => {
    if (!supabase || !prompt.trim() || busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("clinic-gemini", {
        body: {
          prompt: `Create a production-ready episodic story for Mathematics Clinic. Story series: ${selectedSeries?.title ?? "New story"}. Episode: ${episodeTitle || "Next episode"}. Destination: ${selectedSeries?.destination_key ?? destination}. User direction: ${prompt.trim()}. Return a clear title, short scene-by-scene script, dialogue with speaker labels, narrator directions, and a closing hook that does not falsely claim a real event.`,
          systemInstruction: "You are a professional educational and family-friendly screenplay writer. Keep dialogue natural, avoid stereotypes, and make each episode coherent while preserving continuity. Use clear speaker labels and practical scene directions. Do not imitate a living person's voice or identity.",
        },
      });
      if (invokeError) throw new Error(invokeError.message || "Gemini could not create the draft.");
      if (data?.error) throw new Error(String(data.error));
      const generated = typeof data?.text === "string" ? data.text.trim() : "";
      if (!generated) throw new Error("Gemini returned an empty script.");
      setScript(generated);
      setMessage("Gemini drafted the script. Review and save it as an episode; it is not published.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Gemini could not create the script.");
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <div>
        <h2 className="font-display text-3xl text-navy">Story Studio</h2>
        <p className="mt-1 text-sm text-muted">Create story series, write episodes with Gemini, export scripts to your phone, and save individual publishing dates.</p>
      </div>
      <Card>
        <h3 className="font-semibold">Create a story series</h3>
        <Field className="mt-2" value={seriesTitle} onChange={(event) => setSeriesTitle(event.target.value)} placeholder="Series title" aria-label="Story series title" />
        <Area className="mt-2" rows={2} value={seriesDescription} onChange={(event) => setSeriesDescription(event.target.value)} placeholder="What is this story about?" aria-label="Story description" />
        <select className="mt-2 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={destination} onChange={(event) => setDestination(event.target.value)} aria-label="Save story under">
          {destinations.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <Btn className="mt-2 w-full" disabled={busy || !seriesTitle.trim()} onClick={() => void createSeries()}>Create series</Btn>
      </Card>
      {series.length ? <Card>
        <h3 className="font-semibold">Your story series</h3>
        <select className="mt-2 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={selectedSeriesId} onChange={(event) => setSelectedSeriesId(event.target.value)} aria-label="Choose story series">
          {series.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
        {selectedSeries ? <p className="mt-2 text-xs text-muted">{selectedSeries.description || "No description"} · {selectedSeries.destination_key}</p> : null}
        <div className="mt-2 flex flex-wrap gap-2">
          {episodes.map((item) => <button key={item.id} className={item.id === selectedEpisodeId ? "rounded-lg bg-clinic/10 px-3 py-2 text-xs font-semibold text-clinic" : "rounded-lg border border-line px-3 py-2 text-xs"} onClick={() => setSelectedEpisodeId(item.id)}>Ep {item.episode_number}: {item.title}</button>)}
          <Btn tone="ghost" disabled={busy} onClick={() => { setSelectedEpisodeId(""); setEpisodeTitle(""); setScript(""); setPublishAt(""); }}>New episode</Btn>
        </div>
      </Card> : null}
      {selectedSeriesId ? <Card>
        <h3 className="font-semibold">Episode script</h3>
        <Field className="mt-2" value={episodeTitle} onChange={(event) => setEpisodeTitle(event.target.value)} placeholder="Episode title" aria-label="Episode title" />
        <Area className="mt-2" rows={4} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Tell Gemini what should happen in this episode…" aria-label="Story prompt" />
        <Btn className="mt-2" disabled={busy || !prompt.trim()} onClick={() => void askGemini()}>{busy ? "Working…" : "Draft with Gemini"}</Btn>
        <Area className="mt-3" rows={14} value={script} onChange={(event) => setScript(event.target.value)} placeholder="Your script appears here. You can edit it before saving." aria-label="Episode script" />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Btn tone="paper" disabled={!script.trim()} onClick={() => saveTextFile(`${(episodeTitle || "story-episode").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.md`, script)}>Export script</Btn>
          <Btn disabled={busy || !script.trim()} onClick={() => void (selectedEpisodeId ? saveEpisode() : createEpisode())}>Save draft</Btn>
        </div>
        {selectedEpisode ? <p className="mt-2 text-xs text-muted">Current status: {selectedEpisode.status}</p> : null}
        {selectedEpisodeId ? <Btn className="mt-2 w-full" tone="ghost" disabled={busy || !script.trim()} onClick={() => void prepareReview()}>Submit for review</Btn> : null}
        {selectedEpisodeId ? <>
          <h4 className="mt-4 text-sm font-semibold">Schedule this episode</h4>
          <label className="mt-2 block text-xs text-muted">Publish date and time (Nigeria time)</label>
          <input className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" type="datetime-local" value={publishAt} onChange={(event) => setPublishAt(event.target.value)} />
          <Field className="mt-2" value={playlistId} onChange={(event) => setPlaylistId(event.target.value)} placeholder="YouTube playlist ID (optional)" aria-label="YouTube playlist ID" />
          <Btn className="mt-2 w-full" tone="paper" disabled={busy || !publishAt} onClick={() => void scheduleEpisode()}>Save publishing schedule</Btn>
          <p className="mt-2 text-xs text-muted">The schedule is saved in the app. Automatic upload and publishing to YouTube will only occur after the secure YouTube publisher service is connected.</p>
        </> : null}
      </Card> : null}
      {error ? <p role="alert" className="rounded-xl border border-miss/30 p-3 text-sm text-miss">{error}</p> : null}
      {message ? <p role="status" className="rounded-xl border border-line p-3 text-sm">{message}</p> : null}
      <Btn tone="ghost" disabled={busy} onClick={() => void refresh()}>Refresh Story Studio</Btn>
    </div>
  );
}
