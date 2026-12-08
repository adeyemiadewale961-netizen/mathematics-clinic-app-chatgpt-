import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/auth/supabase-client";
import { Btn, Card, Field } from "@/components/clinic/chrome";

type Topic = { id: string; title: string; is_published: boolean };
type LessonVideo = { id: string; youtube_video_id: string; title: string; is_published: boolean };
const LEVELS = [{ value: 1, label: "Level 1 · Primary" }, { value: 2, label: "Level 2 · Junior Secondary" }, { value: 3, label: "Level 3 · Senior Secondary" }];
const AUDIENCES = [{ value: "student", label: "Students" }, { value: "student-teacher", label: "Student–Teacher" }, { value: "teacher", label: "Teachers" }, { value: "parent", label: "Parents" }, { value: "pta", label: "Parent–Teacher" }];
const youtubeId = (value: string) => {
  const raw = value.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return raw;
  return raw.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([A-Za-z0-9_-]{11})/)?.[1] || "";
};

export function DirectorLessonAdmin() {
  const [topics, setTopics] = useState<Topic[]>([]);
  const [videos, setVideos] = useState<LessonVideo[]>([]);
  const [topicTitle, setTopicTitle] = useState("");
  const [topicDescription, setTopicDescription] = useState("");
  const [parentTopicId, setParentTopicId] = useState("");
  const [levels, setLevels] = useState<number[]>([1]);
  const [videoTitle, setVideoTitle] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [videoTopics, setVideoTopics] = useState<string[]>([]);
  const [audiences, setAudiences] = useState<string[]>(["student"]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    if (!supabase) return;
    const [topicResult, videoResult] = await Promise.all([
      supabase.from("mc_lesson_topics").select("id,title,is_published").order("title"),
      supabase.from("mc_lesson_videos").select("id,youtube_video_id,title,is_published").order("created_at", { ascending: false }),
    ]);
    if (topicResult.error) throw topicResult.error;
    if (videoResult.error) throw videoResult.error;
    setTopics((topicResult.data || []) as Topic[]);
    setVideos((videoResult.data || []) as LessonVideo[]);
  }, []);

  useEffect(() => { void refresh().catch((e) => setError(e.message || "Curriculum could not be loaded.")); }, [refresh]);

  const run = async (task: () => Promise<void>, success: string) => {
    setBusy(true); setError(""); setNotice("");
    try { await task(); await refresh(); setNotice(success); }
    catch (e) { setError(e instanceof Error ? e.message : "The curriculum change failed."); }
    finally { setBusy(false); }
  };

  const createTopic = () => run(async () => {
    if (!supabase) throw new Error("Secure database connection unavailable.");
    const title = topicTitle.trim();
    if (title.length < 2) throw new Error("Enter a topic name.");
    if (!levels.length) throw new Error("Assign the topic to at least one academic level.");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new Error("Sign in again before managing lessons.");
    const { data, error } = await supabase.from("mc_lesson_topics")
      .insert({ title, description: topicDescription.trim(), parent_topic_id: parentTopicId || null, created_by: auth.user.id })
      .select("id").single();
    if (error) throw error;
    const links = levels.map((academic_level) => ({ topic_id: data.id, academic_level }));
    const { error: levelError } = await supabase.from("mc_lesson_topic_levels").insert(links);
    if (levelError) throw levelError;
    setTopicTitle(""); setTopicDescription(""); setParentTopicId(""); setLevels([1]);
  }, "Topic created. Publish it when it is ready for learners.");

  const addVideo = () => run(async () => {
    if (!supabase) throw new Error("Secure database connection unavailable.");
    const id = youtubeId(videoUrl);
    if (!id) throw new Error("Enter a valid YouTube video link or 11-character video ID.");
    if (!videoTitle.trim()) throw new Error("Enter the video title.");
    if (!videoTopics.length) throw new Error("Link this video to at least one topic.");
    if (!audiences.length) throw new Error("Choose at least one association to share this video with.");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new Error("Sign in again before managing lessons.");
    let videoId: string;
    const existing = await supabase.from("mc_lesson_videos").select("id").eq("youtube_video_id", id).maybeSingle();
    if (existing.error) throw existing.error;
    if (existing.data?.id) {
      videoId = existing.data.id;
      const { error } = await supabase.from("mc_lesson_videos").update({ title: videoTitle.trim(), updated_by: auth.user.id }).eq("id", videoId);
      if (error) throw error;
    } else {
      const { data, error } = await supabase.from("mc_lesson_videos")
        .insert({ youtube_video_id: id, title: videoTitle.trim(), created_by: auth.user.id })
        .select("id").single();
      if (error) throw error;
      videoId = data.id;
    }
    const topicLinks = videoTopics.map((topic_id) => ({ video_id: videoId, topic_id }));
    const audienceLinks = audiences.map((association_id) => ({ video_id: videoId, association_id }));
    const [topicResult, audienceResult] = await Promise.all([
      supabase.from("mc_lesson_video_topics").upsert(topicLinks, { onConflict: "video_id,topic_id" }),
      supabase.from("mc_lesson_video_audiences").upsert(audienceLinks, { onConflict: "video_id,association_id" }),
    ]);
    if (topicResult.error) throw topicResult.error;
    if (audienceResult.error) throw audienceResult.error;
    setVideoTitle(""); setVideoUrl(""); setVideoTopics([]); setAudiences(["student"]);
  }, "Video linked. One YouTube video record is reused across all selected topics and associations.");

  const togglePublished = (kind: "topic" | "video", id: string, published: boolean) => run(async () => {
    if (!supabase) throw new Error("Secure database connection unavailable.");
    const table = kind === "topic" ? "mc_lesson_topics" : "mc_lesson_videos";
    const { error } = await supabase.from(table).update({ is_published: published }).eq("id", id);
    if (error) throw error;
  }, published ? "Lesson published." : "Lesson moved back to draft.");

  return <div className="space-y-3">
    <div><h3 className="font-semibold">Director lesson and curriculum desk</h3><p className="mt-1 text-xs text-muted">Create topics, assign one topic to several academic levels, and reuse a single YouTube video across topics and associations. Nothing is published until you publish it.</p></div>
    {error ? <p role="alert" className="rounded-xl border border-miss/30 p-3 text-sm text-miss">{error}</p> : null}
    {notice ? <p role="status" className="rounded-xl border border-line p-3 text-sm">{notice}</p> : null}
    <Card>
      <h4 className="font-semibold">Create a topic or subtopic</h4>
      <Field className="mt-2" value={topicTitle} onChange={(e) => setTopicTitle(e.target.value)} placeholder="Topic or subtopic name" aria-label="Topic name"/>
      <Field className="mt-2" value={topicDescription} onChange={(e) => setTopicDescription(e.target.value)} placeholder="Description (optional)" aria-label="Topic description"/>
      <label className="mt-2 block text-xs text-muted">Parent topic (leave blank for a main topic)<select className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm" value={parentTopicId} onChange={(e)=>setParentTopicId(e.target.value)}><option value="">Main topic</option>{topics.filter((topic)=>!topic.is_published || topic.is_published).map((topic)=><option key={topic.id} value={topic.id}>{topic.title}</option>)}</select></label>
      <p className="mt-3 text-xs font-semibold">Assign this topic to academic levels</p>
      {LEVELS.map((level) => <label key={level.value} className="flex items-center gap-2 py-2 text-sm"><input type="checkbox" checked={levels.includes(level.value)} onChange={(e) => setLevels((current) => e.target.checked ? [...current, level.value] : current.filter((x) => x !== level.value))}/>{level.label}</label>)}
      <Btn className="mt-2 w-full" disabled={busy} onClick={() => void createTopic()}>Create topic</Btn>
    </Card>
    <Card>
      <h4 className="font-semibold">Link a YouTube lesson</h4>
      <Field className="mt-2" value={videoTitle} onChange={(e) => setVideoTitle(e.target.value)} placeholder="Lesson video title" aria-label="Lesson video title"/>
      <Field className="mt-2" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="YouTube URL or video ID" aria-label="YouTube video"/>
      <p className="mt-3 text-xs font-semibold">Topics covered by this video</p>
      <div className="max-h-40 space-y-1 overflow-y-auto">{topics.map((topic) => <label key={topic.id} className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" checked={videoTopics.includes(topic.id)} onChange={(e) => setVideoTopics((current) => e.target.checked ? [...current, topic.id] : current.filter((x) => x !== topic.id))}/>{topic.title}{topic.is_published ? "" : " · draft"}</label>)}</div>
      <p className="mt-3 text-xs font-semibold">Share with associations</p>
      {AUDIENCES.map((audience) => <label key={audience.value} className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" checked={audiences.includes(audience.value)} onChange={(e) => setAudiences((current) => e.target.checked ? [...current, audience.value] : current.filter((x) => x !== audience.value))}/>{audience.label}</label>)}
      <Btn className="mt-3 w-full" disabled={busy || !topics.length} onClick={() => void addVideo()}>Save video links and sharing</Btn>
    </Card>
    <Card>
      <div className="flex items-center justify-between gap-2"><h4 className="font-semibold">Curriculum topics ({topics.length})</h4><Btn tone="ghost" disabled={busy} onClick={() => void refresh().catch((e) => setError(e.message))}>Refresh</Btn></div>
      {topics.map((topic) => <div key={topic.id} className="flex items-center justify-between gap-2 border-t border-line py-2"><span className="min-w-0 text-sm">{topic.title}<span className="block text-xs text-muted">{topic.is_published ? "Published" : "Draft"}</span></span><Btn tone={topic.is_published ? "ghost" : "paper"} disabled={busy} onClick={() => void togglePublished("topic", topic.id, !topic.is_published)}>{topic.is_published ? "Unpublish" : "Publish"}</Btn></div>)}
      <h4 className="mt-4 font-semibold">YouTube lessons ({videos.length})</h4>
      {videos.map((video) => <div key={video.id} className="flex items-center justify-between gap-2 border-t border-line py-2"><span className="min-w-0 text-sm">{video.title}<span className="block truncate text-xs text-muted">{video.youtube_video_id} · {video.is_published ? "Published" : "Draft"}</span></span><Btn tone={video.is_published ? "ghost" : "paper"} disabled={busy} onClick={() => void togglePublished("video", video.id, !video.is_published)}>{video.is_published ? "Unpublish" : "Publish"}</Btn></div>)}
    </Card>
  </div>;
}
