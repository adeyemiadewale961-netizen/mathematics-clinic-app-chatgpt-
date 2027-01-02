import { useCallback, useEffect, useRef, useState } from "react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { MultiScan, SingleScan } from "@/components/clinic/scan";
import { useClinic } from "@/lib/clinic/store";
import { supabase, supabaseUrl, supabasePublishableKey } from "@/lib/auth/supabase-client";
import { getMyClinicStaffAccess } from "@/lib/clinic/backend-auth";
import { createCloudQuestion, listCloudQuestions, reviewCloudQuestion, submitCloudQuestion, updateCloudQuestion, reviseCloudQuestion, getQuestionBankSettings, setWrittenSolutionPrice, setWrittenSolutionRelease, saveCloudWrittenSolution, submitCloudWrittenSolution, reviewCloudWrittenSolution, saveCloudVideoSolution, type CloudQuestion, type CloudVideoSolution } from "@/lib/clinic/question-bank";
import { CHOICES, LEVELS, type Choice, type Level } from "@/lib/clinic/types";
import { DirectorLessonAdmin } from "@/components/clinic/lesson-admin";
import { LessonQuestionBankLinks } from "@/components/clinic/lesson-question-bank-links";
import { PhoneLiveStudio } from "@/components/clinic/phone-live-studio";
import { LessonVideoPostEditor } from "@/components/clinic/lesson-video-post-editor";
import { LessonYoutubeLiveSession } from "@/components/clinic/lesson-youtube-live-session";

const BAND: Record<Level, string> = {
  1: "Level 1 · Basic 3 to Basic 6",
  2: "Level 2 · JSS 1 to JSS 3",
  3: "Level 3 · SSS 1 to SSS 3",
};

function ytOf(id: string) {
  return id ? `https://www.youtube.com/embed/${id}` : "";
}


const tusB64=(value:string)=>btoa(String.fromCharCode(...new TextEncoder().encode(value)));
async function clearLocalRecordingDraft(recordingKey:string){
  if(!recordingKey||typeof indexedDB==="undefined")return;
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open("mc-lesson-recording-drafts",2);
    request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains("chunks"))request.result.createObjectStore("chunks",{keyPath:["recordingKey","index"]});if(!request.result.objectStoreNames.contains("meta"))request.result.createObjectStore("meta",{keyPath:"recordingKey"});};
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(["chunks","meta"],"readwrite");const cursor=tx.objectStore("chunks").openCursor();
    cursor.onsuccess=()=>{const item=cursor.result;if(item){if(item.value.recordingKey===recordingKey)item.delete();item.continue();}};tx.objectStore("meta").delete(recordingKey);
    tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);
  });
  db.close();
}
async function uploadLessonDraftResumable(file:File,objectPath:string,onProgress:(percent:number)=>void){
  if(!supabase)throw new Error("Secure storage is unavailable.");
  const {data:{session},error}=await supabase.auth.getSession();
  if(error||!session?.access_token)throw new Error("Sign in again before saving this video.");
  const endpoint="https://"+new URL(supabaseUrl).hostname.replace(".supabase.co","")+".storage.supabase.co/storage/v1/upload/resumable";
  const fingerprint="mc-lesson-tus:"+session.user.id+":"+file.name+":"+file.size+":"+file.lastModified;
  const headers={Authorization:"Bearer "+session.access_token,apikey:supabasePublishableKey,"Tus-Resumable":"1.0.0","x-upsert":"true"};
  let uploadUrl=localStorage.getItem(fingerprint)||"";
  if(uploadUrl){
    const head=await fetch(uploadUrl,{method:"HEAD",headers});
    if(!head.ok){localStorage.removeItem(fingerprint);uploadUrl="";}
    else{
      let offset=Number(head.headers.get("Upload-Offset")||0);
      while(offset<file.size){
        const part=file.slice(offset,Math.min(offset+6*1024*1024,file.size));
        const response=await fetch(uploadUrl,{method:"PATCH",headers:{...headers,"Content-Type":"application/offset+octet-stream","Upload-Offset":String(offset)},body:part});
        if(!response.ok)throw new Error("Video transfer paused at "+Math.floor(offset/file.size*100)+"%. Retry when your connection returns.");
        offset=Number(response.headers.get("Upload-Offset")||offset+part.size);
        onProgress(Math.min(100,Math.round(offset/file.size*100)));
      }
      localStorage.removeItem(fingerprint);return;
    }
  }
  const metadata=[["bucketName","mc-lesson-video-drafts"],["objectName",objectPath],["contentType",file.type||"video/webm"],["cacheControl","3600"]].map(([k,v])=>k+" "+tusB64(v)).join(",");
  const create=await fetch(endpoint,{method:"POST",headers:{...headers,"Upload-Length":String(file.size),"Upload-Metadata":metadata},body:null});
  if(create.status!==201)throw new Error("Could not start secure video storage ("+create.status+").");
  const location=create.headers.get("Location");
  if(!location)throw new Error("Secure storage did not return a resumable upload address.");
  uploadUrl=new URL(location,endpoint).toString();localStorage.setItem(fingerprint,uploadUrl);
  let offset=0;
  while(offset<file.size){
    const part=file.slice(offset,Math.min(offset+6*1024*1024,file.size));
    const response=await fetch(uploadUrl,{method:"PATCH",headers:{...headers,"Content-Type":"application/offset+octet-stream","Upload-Offset":String(offset)},body:part});
    if(!response.ok)throw new Error("Video transfer paused at "+Math.floor(offset/file.size*100)+"%. Retry when your connection returns.");
    offset=Number(response.headers.get("Upload-Offset")||offset+part.size);
    onProgress(Math.min(100,Math.round(offset/file.size*100)));
  }
  localStorage.removeItem(fingerprint);
}
async function normaliseLessonThumbnail(file:File){
  if(file.type==="image/jpeg"&&file.size<=2*1024*1024)return file;
  const bitmap=await createImageBitmap(file);
  const canvas=document.createElement("canvas");canvas.width=1280;canvas.height=720;
  const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Could not prepare the video thumbnail.");
  ctx.fillStyle="#ffffff";ctx.fillRect(0,0,1280,720);
  const scale=Math.min(1280/bitmap.width,720/bitmap.height);
  const width=Math.round(bitmap.width*scale),height=Math.round(bitmap.height*scale);
  ctx.drawImage(bitmap,Math.round((1280-width)/2),Math.round((720-height)/2),width,height);
  bitmap.close();
  const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error("Could not convert thumbnail to JPEG.")),"image/jpeg",.82));
  if(blob.size>2*1024*1024)throw new Error("Thumbnail must be 2 MB or smaller after JPEG conversion.");
  return new File([blob],file.name.replace(/\.[^.]+$/,"")+".jpg",{type:"image/jpeg"});
}
function localDateTimeValue(date:Date){
  const local=new Date(date.getTime()-date.getTimezoneOffset()*60000);
  return local.toISOString().slice(0,16);
}

export function LessonsScreen() {
  const me = useClinic((s) => s.me());
  const topics = useClinic((s) => s.lessonTopics);
  const questions = useClinic((s) => s.questions);
  const hidden = useClinic((s) => s.hiddenLevels);
  const watched = useClinic((s) => s.watched);
  const markWatched = useClinic((s) => s.markWatched);
  const setIntro = useClinic((s) => s.setIntro);
  const post = useClinic((s) => s.postMessage);
  const push = useClinic((s) => s.push);
  const [level, setLevel] = useState<Level | null>(null);
  const [topicId, setTopicId] = useState<string | null>(null);
  const [subId, setSubId] = useState<string | null>(null);
  useEffect(() => {
    try {
      const raw=localStorage.getItem("mc-legacy-lesson-target");
      if(!raw)return;
      const [wantedTopic,wantedSub]=raw.split("|");
      const match=topics.find(item=>item.id===wantedTopic);
      if(match){
        setLevel(match.level);
        setTopicId(match.id);
        if(wantedSub&&match.subs.some(item=>item.id===wantedSub))setSubId(wantedSub);
      }
      localStorage.removeItem("mc-legacy-lesson-target");
    } catch {/* The regular Lessons navigation remains available. */}
  },[topics]);
  useEffect(() => {
    const onLessonBack = (event: Event) => {
      if (event.defaultPrevented) return;
      if (subId) { event.preventDefault(); setSubId(null); return; }
      if (topicId) { event.preventDefault(); setTopicId(null); return; }
      if (level) { event.preventDefault(); setLevel(null); }
    };
    window.addEventListener("mc-lessons-back-request", onLessonBack);
    return () => window.removeEventListener("mc-lessons-back-request", onLessonBack);
  }, [level, topicId, subId]);
  const [note, setNote] = useState("I don’t agree with this. How about you?");
  const [managedAvailable, setManagedAvailable] = useState(false);
  const [canManageLessonVideos, setCanManageLessonVideos] = useState(false);
  const [lessonAccessResolved, setLessonAccessResolved] = useState(false);
  const [lessonAccessError, setLessonAccessError] = useState("");
  const [isDirector, setIsDirector] = useState(false);
  useEffect(() => {
    let active = true;
    setLessonAccessResolved(false);
    setLessonAccessError("");
    if (!navigator.onLine) {
      const cached = readLessonCatalogueCache();
      if (cached && me) {
        setIsDirector(false);
        setCanManageLessonVideos(false);
        setManagedAvailable(cached.topics.length > 0);
        setLessonAccessResolved(true);
      } else {
        setLessonAccessError("Connect to the internet once to download the lesson catalogue. Then you can browse topics and subtopics offline.");
        setLessonAccessResolved(true);
      }
      return () => { active = false; };
    }
    if (!supabase || !me) {
      setLessonAccessError("The secure Lessons service is unavailable. Please sign in again.");
      setLessonAccessResolved(true);
      return () => { active = false; };
    }
    void (async () => {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error("Your secure session has expired. Sign in again to open Lessons.");
      const { data: roles, error: rolesError } = await supabase.from("user_roles").select("role").eq("user_id", auth.user.id);
      if (rolesError) throw rolesError;
      const director = (roles ?? []).some((row: {role:string}) => row.role === "director");
      let assigned = false;
      if (!director) {
        const { data: grant, error: grantError } = await supabase.from("mc_lesson_video_managers").select("user_id").eq("user_id", auth.user.id).maybeSingle();
        if (grantError) throw grantError;
        assigned = Boolean(grant);
      }
      const { count, error: countError } = await supabase.from("mc_lesson_topics").select("id", { count: "exact", head: true })
        .eq("is_published", true);
      if (countError) throw countError;
      if (!active) return;
      setIsDirector(director);
      setCanManageLessonVideos(director || assigned);
      setManagedAvailable((count ?? 0) > 0);
    })().catch((error: unknown) => {
      if (!active) return;
      const message = error && typeof error === "object" && "message" in error
        ? String((error as { message: unknown }).message)
        : "The published lesson catalogue could not be checked.";
      const cached = readLessonCatalogueCache();
      if (cached && me) {
        setIsDirector(false);
        setCanManageLessonVideos(false);
        setManagedAvailable(cached.topics.length > 0);
        setLessonAccessError("");
      } else {
        setLessonAccessError(message);
      }
    }).finally(() => {
      if (active) setLessonAccessResolved(true);
    });
    return () => { active = false; };
  }, [me?.id]);
  if (!me) return null;
  if (!lessonAccessResolved) return <div className="space-y-3"><h2 className="font-display text-3xl text-navy">Lessons</h2><Card><p className="text-sm">Loading your published lesson catalogue…</p></Card></div>;
  if (lessonAccessError) return <div className="space-y-3"><h2 className="font-display text-3xl text-navy">Lessons</h2><Card><p role="alert" className="text-sm text-miss">Lessons could not be opened: {lessonAccessError}</p><Btn className="mt-3" tone="ghost" onClick={() => window.location.reload()}>Retry Lessons</Btn></Card></div>;
  if (managedAvailable || isDirector) return <ManagedLessonsScreen isDirector={isDirector} canManage={canManageLessonVideos} />;
  if (canManageLessonVideos) return <DirectorLessonAdmin />;
  const staff = me.role === "lead" || Boolean(me.subAdmin);
  const allowed = LEVELS.filter((item) => staff || me.role === "parent" || item.id <= me.level);
  const topic = topics.find((item) => item.id === topicId) ?? null;
  const sub = topic?.subs.find((item) => item.id === subId) ?? null;
  const films = questions.filter(
    (q) => topic && sub && q.topic === topic.name && q.subtopic === sub.name && q.tag !== "X" && q.bankStatus !== "draft" && !hidden.includes(q.level),
  );

  const share = (title: string, youtubeId: string) => {
    const url = youtubeId ? `https://youtu.be/${youtubeId}` : title;
    const text = `${note} ${url}`.trim();
    void navigator.clipboard?.writeText(text);
    post(`room-${me.level}`, text);
  };

  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Lessons</h2>
    
      {!level ? (
        <div className="space-y-2">
          {allowed.map((item) => (
            <button
              key={item.id}
              className={`w-full rounded-2xl border px-4 py-3 text-left ${item.id === me.level ? "border-clinic bg-clinic text-paper" : "border-line bg-card"}`}
              onClick={() => setLevel(item.id)}
            >
              <span className="block font-semibold">{me.role === "parent" ? BAND[item.id] : item.id === me.level ? "Your level · " : BAND[item.id]}</span>
            </button>
          ))}
        </div>
      ) : null}
      {level && !topic ? (
        <div className="space-y-2">
          <Btn tone="ghost" onClick={() => setLevel(null)}>All levels</Btn>
          {topics.filter((item) => item.level === level && !hidden.includes(item.level)).map((item) => (
            <button key={item.id} className="w-full rounded-2xl border border-line bg-card px-4 py-3 text-left" onClick={() => setTopicId(item.id)}>
              <span className="font-semibold">{item.name}</span>
              <span className="mt-1 block text-sm text-muted">{item.subs.length} subtopics</span>
            </button>
          ))}
          {!topics.some((item) => item.level === level) ? <p className="text-sm text-muted">No topics have been added yet.</p> : null}
        </div>
      ) : null}
      {topic && !sub ? (
        <div className="space-y-2">
          <Btn tone="ghost" onClick={() => setTopicId(null)}>Topics</Btn>
          <p className="font-semibold">{topic.name}</p>
          {topic.subs.map((item) => (
            <button key={item.id} className="w-full rounded-2xl border border-line bg-card px-4 py-3 text-left" onClick={() => setSubId(item.id)}>
              <span className="font-semibold">{item.name}</span>
            </button>
          ))}
        </div>
      ) : null}
      {topic && sub ? (
        <div className="space-y-3">
          <Btn tone="ghost" onClick={() => setSubId(null)}>{topic.name}</Btn>
          <FilmRow
            title="Introduction"
            youtubeId={sub.introYoutube}
            seen={watched.includes(`intro:${sub.id}`)}
            onWatch={() => {
              if (sub.introYoutube) push({ name: "video", youtubeId: sub.introYoutube, title: `${topic.name} introduction` });
            }}
            onShare={() => share(`${topic.name} introduction`, sub.introYoutube)}
          />
          {staff ? (
            <IntroLink topicId={topic.id} subId={sub.id} onSave={setIntro} />
          ) : null}
          <p className="text-sm text-muted">Watch the introduction and the lesson videos for this topic.</p>
          {films.map((q) => (
            <Card key={q.id}>
              <p className={`text-sm font-semibold ${watched.includes(q.id) ? "text-clinic" : "text-miss"}`}>{watched.includes(q.id) ? "Watched" : "Not watched"}</p>
              <p className="mt-1 font-semibold">{q.prompt}</p>
              <ul className="mt-2 space-y-1 text-sm">
                {q.options.map((option, index) => (
                  <li key={option}>{CHOICES[index]}. {option}</li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                <Btn
                  onClick={() => {
                    if (q.youtubeId) push({ name: "video", youtubeId: q.youtubeId, title: q.prompt });
                  }}
                >
                  Watch solution
                </Btn>
                <Btn tone="ghost" onClick={() => share(q.prompt, q.youtubeId)}>Share</Btn>
              </div>
              {q.youtubeId ? <p className="mt-2 text-xs text-muted">Video link is ready. It loads only when you choose Watch solution.</p> : <p className="mt-2 text-sm text-muted">No solution film linked yet.</p>}
            </Card>
          ))}
          <Field value={note} onChange={(e) => setNote(e.target.value)} aria-label="Share comment" />
        </div>
      ) : null}
    </div>
  );
}


type ManagedTopic = { id: string; title: string; parent_topic_id: string | null; description?: string | null; is_published?: boolean; sort_order?: number; academic_levels?:number[]; audience_roles?:string[] };
type ManagedVideo = { id: string; youtube_video_id: string; title: string };
type LessonCatalogueCache = { savedAt: number; topics: ManagedTopic[]; videos: ManagedVideo[]; topicLevels: Array<{topic_id:string;academic_level:number}>; videoTopics: Array<{video_id:string;topic_id:string}> };
const LESSON_CATALOGUE_CACHE_KEY = "mc-published-lesson-catalogue-v2";
function readLessonCatalogueCache(): LessonCatalogueCache | null {
  try {
    const raw = localStorage.getItem(LESSON_CATALOGUE_CACHE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as LessonCatalogueCache;
    if (!Array.isArray(value.topics) || !Array.isArray(value.videos) || !Array.isArray(value.topicLevels) || !Array.isArray(value.videoTopics)) return null;
    return value;
  } catch { return null; }
}
function ManagedLessonsScreen({ isDirector = false, canManage = false }: { isDirector?: boolean; canManage?: boolean }) {
  const me = useClinic((s) => s.me());
  const push = useClinic((s) => s.push);
  const watched = useClinic((s) => s.watched);
  const markWatched = useClinic((s) => s.markWatched);
  const questions = useClinic((s) => s.questions);
  const [topics,setTopics]=useState<ManagedTopic[]>([]);
  const [videos,setVideos]=useState<ManagedVideo[]>([]);
  const [topicLevels,setTopicLevels]=useState<Array<{topic_id:string;academic_level:number}>>([]);
  const [videoTopics,setVideoTopics]=useState<Array<{video_id:string;topic_id:string}>>([]);
  const [selectedLevel,setSelectedLevel]=useState<number>(()=>me?.role==="student"?(me.level??1):3);
  const [selectedTopic,setSelectedTopic]=useState("");
  const [showAllTopics,setShowAllTopics]=useState(true);
  const [error,setError]=useState("");
  const [catalogueOffline,setCatalogueOffline]=useState(false);
  const [directorToolsOpen,setDirectorToolsOpen]=useState(false);
  const [savingTopic,setSavingTopic]=useState<string | null>(null);
  const [audienceTarget,setAudienceTarget]=useState<ManagedTopic|null>(null);
  const [audienceSelection,setAudienceSelection]=useState<string[]>([]);
  const audienceHoldTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const suppressAudienceClick=useRef(false);
  const [expandedDefinitions,setExpandedDefinitions]=useState<string[]>([]);
  const [watchCounts,setWatchCounts]=useState<Record<string,number>>({});
  const [completedTopicIds,setCompletedTopicIds]=useState<Record<string,number>>({});
  useEffect(()=>{
    let active=true;
    const refresh=async()=>{
      if(!supabase||!me)return;
      const {data,error}=await supabase.rpc("mc_get_my_completed_lesson_topic_ids");
      if(!active||error)return;
      const totals:Record<string,number>={};
      for(const row of (data||[]) as Array<{topic_id:string;completed_video_count:number}>)
        totals[row.topic_id]=(totals[row.topic_id]||0)+Number(row.completed_video_count||0);
      setCompletedTopicIds(totals);
    };
    void refresh();
    window.addEventListener("mc-lesson-watch-updated",refresh);
    window.addEventListener("focus",refresh);
    return()=>{active=false;window.removeEventListener("mc-lesson-watch-updated",refresh);window.removeEventListener("focus",refresh);};
  },[me?.id]);
  useEffect(()=>{
    let active=true;
    const refresh=async()=>{
      if(!supabase)return;
      const selectedIds=new Set(videoTopics.filter(link=>link.topic_id===selectedTopic).map(link=>link.video_id));
      const ids=[...new Set(videos.filter(video=>selectedIds.has(video.id)).map(video=>video.youtube_video_id))];
      const values: Array<readonly [string,number] | null> = [];
      // Limit concurrent count requests so opening a topic with many videos
      // does not flood the mobile WebView/network with simultaneous RPC calls.
      for (let start = 0; start < ids.length; start += 4) {
        if (!active) return;
        const batch = await Promise.all(ids.slice(start, start + 4).map(async id => {
          const {data,error}=await supabase!.rpc("mc_get_my_lesson_watch_count",{p_youtube_video_id:id});
          return error ? null : [id,Number(data)||0] as const;
        }));
        values.push(...batch);
      }
      if(active)setWatchCounts(Object.fromEntries(values.filter((item):item is readonly [string,number]=>Boolean(item))));
    };
    void refresh();
    window.addEventListener("mc-lesson-watch-updated",refresh);
    window.addEventListener("focus",refresh);
    return()=>{active=false;window.removeEventListener("mc-lesson-watch-updated",refresh);window.removeEventListener("focus",refresh);};
  },[videos,videoTopics,selectedTopic,me?.id]);
  useEffect(() => {
    if (!topics.length || !topicLevels.length) return;
    try {
      const target=localStorage.getItem("mc-lesson-topic-target");
      if(!target)return;
      const item=topics.find((topic)=>topic.id===target);
      if(item){
        const levels=topicLevels.filter((row)=>row.topic_id===item.id).map((row)=>row.academic_level).sort((a,b)=>a-b);
        if(levels.length)setSelectedLevel(Math.min(me?.level??3,Math.max(...levels)));
        setSelectedTopic(item.id);
      }
      localStorage.removeItem("mc-lesson-topic-target");
    } catch {/* The lesson catalogue remains navigable without local storage. */}
  }, [topics, topicLevels, me?.level]);
  useEffect(() => {
    const onLessonBack = (event: Event) => {
      if (event.defaultPrevented || !selectedTopic) return;
      event.preventDefault();
      const current = topics.find(item => item.id === selectedTopic);
      setSelectedTopic(current?.parent_topic_id ?? "");
    };
    window.addEventListener("mc-lessons-back-request", onLessonBack);
    return () => window.removeEventListener("mc-lessons-back-request", onLessonBack);
  }, [selectedTopic, topics]);
  useEffect(()=>{
    let active=true;
    const cached=readLessonCatalogueCache();
    if (cached) {
      setTopics(cached.topics); setTopicLevels(cached.topicLevels); setVideos(cached.videos); setVideoTopics(cached.videoTopics);
      setCatalogueOffline(!navigator.onLine);
    }
    const load=async()=>{
      if (!navigator.onLine) {
        if (!cached) throw new Error("Connect once to download the lesson catalogue. After that, lesson topics and subtopics will open without data.");
        return;
      }
      if(!supabase) throw new Error("Lessons service is unavailable.");
      const [topicResult,levelResult,videoResult]=await Promise.all([
        supabase.from("mc_lesson_topics").select("id,title,parent_topic_id,description,is_published,sort_order,academic_levels,audience_roles").eq("is_published",true).order("sort_order").order("title"),
        supabase.from("mc_lesson_topic_levels").select("topic_id,academic_level"),
        supabase.from("mc_lesson_videos").select("id,youtube_video_id,title").eq("is_published",true).order("title")
      ]);
      if(topicResult.error) throw topicResult.error;
      if(levelResult.error) throw levelResult.error;
      if(videoResult.error) throw videoResult.error;
      const links=await supabase.from("mc_lesson_video_topics").select("video_id,topic_id");
      if(links.error) throw links.error;
      if(!active)return;
      const publishedTopics=(topicResult.data||[]) as ManagedTopic[];
      const publishedVideos=(videoResult.data||[]) as ManagedVideo[];
      const videoIds=new Set(publishedVideos.map(video=>video.id));
      const publishedLinks=((links.data||[]) as Array<{video_id:string;topic_id:string}>).filter(link=>videoIds.has(link.video_id));
      const nextCache: LessonCatalogueCache = { savedAt: Date.now(), topics: publishedTopics, videos: publishedVideos, topicLevels: (levelResult.data||[]) as Array<{topic_id:string;academic_level:number}>, videoTopics: publishedLinks };
      try { localStorage.setItem(LESSON_CATALOGUE_CACHE_KEY, JSON.stringify(nextCache)); } catch { /* App still works online if device storage is full. */ }
      setTopics(publishedTopics); setTopicLevels(nextCache.topicLevels); setVideos(publishedVideos); setVideoTopics(publishedLinks);
      setCatalogueOffline(false); setError("");
    };
    void load().catch((e: unknown) => {
      if (!active) return;
      if (cached) {
        setCatalogueOffline(true);
        setError("");
        return;
      }
      const message = e && typeof e === "object" && "message" in e
        ? String((e as { message: unknown }).message)
        : "The published lesson catalogue could not be loaded. Connect to the internet once and try again.";
      setError(message);
    });
    const refresh = () => { if (navigator.onLine) void load().catch(() => undefined); else setCatalogueOffline(true); };
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return()=>{active=false;window.removeEventListener("online",refresh);window.removeEventListener("offline",refresh);};
  },[me?.id]);
  if(!me)return null;
  const maxLevel=me.role==="student"?me.level:3;
  const allowedLevels=[1,2,3].filter(n=>n<=maxLevel);
  // Each academic level has its own root curriculum. Level 1 and 2 roots are topics; Level 3 roots are sections. Include descendants of only the selected level roots so one level never leaks into another.
  const selectedRootIds=new Set(topicLevels.filter(x=>x.academic_level===selectedLevel).map(x=>x.topic_id).filter(id=>topics.some(topic=>topic.id===id&&!topic.parent_topic_id)));
  const visibleIds=new Set<string>();
  const includeDescendants=(parentId:string)=>{for(const child of topics.filter(topic=>topic.parent_topic_id===parentId)){visibleIds.add(child.id);includeDescendants(child.id);}};
  for(const rootId of selectedRootIds){visibleIds.add(rootId);includeDescendants(rootId);}
  const canSeeTopicAudience=(item:ManagedTopic)=>{if(isDirector)return true;const role=String(me.role||"student");if(role==="student")return (item.academic_levels??topicLevels.filter(x=>x.topic_id===item.id).map(x=>x.academic_level)).includes(selectedLevel);if(role==="teacher"||role==="parent")return (item.audience_roles??[]).includes(role);return false;};
  const visible=topics.filter(x=>visibleIds.has(x.id) && (isDirector || (x.is_published !== false && canSeeTopicAudience(x))));
  const openTopicAudience=(item:ManagedTopic)=>{setAudienceTarget(item);setAudienceSelection([...(item.academic_levels??topicLevels.filter(x=>x.topic_id===item.id).map(x=>x.academic_level)).map(x=>"level_"+x),...(item.audience_roles??[]).filter(x=>x==="teacher"||x==="parent")]);};
  const beginTopicAudienceHold=(item:ManagedTopic)=>{suppressAudienceClick.current=false;if(audienceHoldTimer.current)clearTimeout(audienceHoldTimer.current);audienceHoldTimer.current=setTimeout(()=>{suppressAudienceClick.current=true;if(typeof navigator!=="undefined"&&"vibrate" in navigator)navigator.vibrate?.(55);openTopicAudience(item);},650);};
  const endTopicAudienceHold=()=>{if(audienceHoldTimer.current){clearTimeout(audienceHoldTimer.current);audienceHoldTimer.current=null;}};
  const saveTopicAudience=async()=>{if(!isDirector||!supabase||!audienceTarget)return;setError("");setSavingTopic(audienceTarget.id);try{const academic_levels=audienceSelection.filter(x=>x.startsWith("level_")).map(x=>Number(x.slice(6))).filter(x=>[1,2,3].includes(x));const audience_roles=audienceSelection.filter(x=>x==="teacher"||x==="parent");const {error}=await supabase.from("mc_lesson_topics").update({academic_levels,audience_roles}).eq("id",audienceTarget.id);if(error)throw error;setTopics(old=>old.map(item=>item.id===audienceTarget.id?{...item,academic_levels,audience_roles}:item));setTopicLevels(old=>[...old.filter(item=>item.topic_id!==audienceTarget.id),...academic_levels.map(academic_level=>({topic_id:audienceTarget.id,academic_level}))]);setAudienceTarget(null);suppressAudienceClick.current=false;}catch(e){setError(e instanceof Error?e.message:"Audience settings could not be saved.");}finally{setSavingTopic(null);}};
  const chosen=visible.find(x=>x.id===selectedTopic);
  const curriculumNumber=(item:ManagedTopic):string=>{
    const parts:number[]=[];
    let current:ManagedTopic|undefined=item;
    while(current){
      const siblings=topics.filter(x=>x.parent_topic_id===current!.parent_topic_id);
      parts.unshift(siblings.findIndex(x=>x.id===current!.id)+1);
      current=current.parent_topic_id?topics.find(x=>x.id===current!.parent_topic_id):undefined;
    }
    return parts.filter(n=>n>0).join(".");
  };
  const displayTopicTitle=(item:ManagedTopic)=>`${curriculumNumber(item)}. ${item.title}`;
  const children=chosen?visible.filter(x=>x.parent_topic_id===chosen.id):[];
  const curriculumSections=visible.filter(x=>!x.parent_topic_id);
  // Keep the original SS3 Section 1–7 hierarchy visible. Topics and subtopics
  // are opened one level at a time; never flatten sections into a fake topic list.
  const allCurriculumTopics=curriculumSections;
  const linked=chosen?videoTopics.filter(x=>x.topic_id===chosen.id).map(x=>videos.find(v=>v.id===x.video_id)).filter((x):x is ManagedVideo=>Boolean(x)):[];
  const parentTopic=chosen?.parent_topic_id?visible.find(x=>x.id===chosen.parent_topic_id):undefined;
  const linkedQuestions=chosen && parentTopic ? questions.filter(q=>q.topic===parentTopic.title && q.subtopic===chosen.title && q.bankStatus!=="draft" && (q.level<=selectedLevel || (q.crossLevels??[]).includes(selectedLevel as 1|2|3))) : [];
  const definition=(item:ManagedTopic)=>item.description?.trim()?<div className="mt-2">
    <button type="button" className="text-xs font-semibold underline" onClick={()=>setExpandedDefinitions(old=>old.includes(item.id)?old.filter(id=>id!==item.id):[...old,item.id])}>{expandedDefinitions.includes(item.id)?"Hide definition of terminologies":"Show definition of terminologies"}</button>
    {expandedDefinitions.includes(item.id)?<p className="mt-2 rounded-lg bg-mist p-3 text-sm">{item.description}</p>:null}
  </div>:null;
  return <div className="space-y-3 touch-pan-y">
    <div className="flex items-center justify-between gap-2"><h2 className="font-display text-3xl text-navy">{me.role==="student"?"Lessons":isDirector?"Video Lessons":"Academic Lessons"}</h2>{canManage ? <Btn onClick={()=>setDirectorToolsOpen(v=>!v)}>{directorToolsOpen ? "Close lesson tools" : isDirector ? "+ Director tools" : "+ Lesson manager tools"}</Btn> : null}</div>
    {isDirector && directorToolsOpen ? <div className="space-y-2 rounded-xl border border-clinic p-3"><p className="text-sm font-semibold">Director controls</p><p className="text-xs text-muted">Manage the curriculum here, without leaving the Lessons tab.</p><DirectorLessonAdmin /></div> : null}

    {!chosen?<>
      <div>
        <div className="flex flex-nowrap gap-2 overflow-x-auto pb-1">{allowedLevels.map(n=><Btn key={n} tone={selectedLevel===n?"clinic":"ghost"} onClick={()=>{setSelectedLevel(n);setSelectedTopic("");}}>Level {n}</Btn>)}</div>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-semibold text-muted">{selectedLevel===3 ? "Sections" : "Topics"}</p>
        {allCurriculumTopics.map((item,index)=><button key={item.id} type="button" className="w-full rounded-xl border border-line bg-card px-4 py-3 text-left" onPointerDown={isDirector?()=>beginTopicAudienceHold(item):undefined} onPointerUp={endTopicAudienceHold} onPointerLeave={endTopicAudienceHold} onContextMenu={isDirector?e=>{e.preventDefault();if(typeof navigator!=="undefined"&&"vibrate" in navigator)navigator.vibrate?.(55);openTopicAudience(item);}:undefined} onClick={()=>{if(suppressAudienceClick.current){suppressAudienceClick.current=false;return;}setSelectedTopic(item.id);}}>
          <span className="flex items-center gap-2 font-bold">{index+1}. {item.title}{completedTopicIds[item.id]>0?<span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-clinic px-1 text-[11px] text-white">1</span>:null}</span>
        </button>)}
        {!allCurriculumTopics.length?<p className="rounded-xl border border-line p-3 text-sm text-muted">No published topics are available for this level yet.</p>:null}
      </div>
    </>:<>
      <div className="flex flex-wrap gap-2"><Btn tone="ghost" onClick={()=>{const parent=visible.find(x=>x.id===chosen.parent_topic_id);setSelectedTopic(parent?.id??"");}}>Back</Btn><Btn tone="ghost" onClick={()=>setSelectedTopic("")}>All Topics</Btn></div>
      <div className="rounded-xl border border-clinic/30 bg-clinic/10 px-4 py-3">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">{!chosen.parent_topic_id ? (selectedLevel===3 ? "Section" : "Topic") : (parentTopic?.parent_topic_id ? "Subtopic" : "Topic")}</p>
        <h3 className="mt-1 flex items-start gap-3 text-xl font-extrabold text-ink"><span className="shrink-0 rounded-lg bg-slate-900 px-2 py-1 text-sm font-extrabold text-white">{curriculumNumber(chosen)}</span><span>{chosen.title}</span>{completedTopicIds[chosen.id]>0?<span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-clinic px-1 text-xs text-white">1</span>:null}</h3>
      </div>{definition(chosen)}
      {children.map(item=>{
        const grandchildren=visible.filter(child=>child.parent_topic_id===item.id);
        return <div key={item.id} className="rounded-xl border border-line bg-card px-4 py-3 text-left shadow-sm">
          <button type="button" className="w-full text-left" onPointerDown={isDirector?()=>beginTopicAudienceHold(item):undefined} onPointerUp={endTopicAudienceHold} onPointerLeave={endTopicAudienceHold} onContextMenu={isDirector?e=>{e.preventDefault();openTopicAudience(item);}:undefined} onClick={()=>{if(suppressAudienceClick.current){suppressAudienceClick.current=false;return;}setSelectedTopic(item.id);}}><span className="flex items-start gap-3"><b className="w-9 shrink-0 rounded-lg bg-slate-900 px-2 py-1 text-center text-xs font-extrabold text-white">{curriculumNumber(item)}</b><span className="font-medium text-ink">{item.title}</span>{completedTopicIds[item.id]>0?<span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-clinic px-1 text-[11px] text-white">1</span>:null}</span><span className="mt-2 block text-xs font-semibold text-muted">{grandchildren.length ? (chosen.parent_topic_id ? "Open subtopics" : "Open topics") : "Open lesson"}</span></button>
          {definition(item)}

        </div>;
      })}
      {children.length===0 && chosen.parent_topic_id ? <LessonUnitsPanel topicId={chosen.id} topicTitle={chosen.title} parentTopicTitle={parentTopic?.title||""} selectedLevel={selectedLevel} canEdit={canManage} canUnlockSolutions={me?.role === "student"} /> : null}

    </>}
    {audienceTarget&&isDirector?<div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true"><div className="w-full max-w-sm rounded-2xl border border-line bg-card p-4 shadow-xl"><div className="flex items-center justify-between gap-2"><div><p className="text-xs text-muted">Visibility settings</p><h3 className="font-semibold">{audienceTarget.title}</h3></div><button type="button" className="rounded-full px-3 py-1 text-xl" onClick={()=>{setAudienceTarget(null);suppressAudienceClick.current=false;}}>×</button></div><p className="mt-2 text-sm text-muted">Only the checked groups will see this topic or subtopic.</p><div className="mt-3 space-y-2">{([{value:"level_1",label:"Level 1"},{value:"level_2",label:"Level 2"},{value:"level_3",label:"Level 3"},{value:"teacher",label:"Teacher"},{value:"parent",label:"Parent"}]).map(option=><label key={option.value} className="flex items-center gap-3 rounded-lg border border-line p-3 text-sm"><input type="checkbox" checked={audienceSelection.includes(option.value)} onChange={e=>setAudienceSelection(current=>e.target.checked?[...current,option.value]:current.filter(x=>x!==option.value))}/>{option.label}</label>)}</div><div className="mt-3 flex gap-2"><Btn className="flex-1" disabled={savingTopic===audienceTarget.id} onClick={()=>void saveTopicAudience()}>{savingTopic===audienceTarget.id?"Saving…":"Save audience"}</Btn><Btn tone="ghost" onClick={()=>{setAudienceTarget(null);suppressAudienceClick.current=false;}}>Cancel</Btn></div></div></div>:null}
    {error?<p role="alert" className="text-sm text-miss">{error}</p>:null}
  </div>;
}

function FilmRow({ title, youtubeId, seen, onWatch, onShare }: { title: string; youtubeId: string; seen: boolean; onWatch: () => void; onShare: () => void }) {
  return (
    <Card>
      <p className={`text-sm font-semibold ${seen ? "text-clinic" : "text-miss"}`}>{seen ? "Watched" : "Not watched"}</p>
      <p className="font-semibold">{title}</p>
      <div className="mt-2 flex gap-2">
        <Btn onClick={onWatch} disabled={!youtubeId}>Play introduction</Btn>
        <Btn tone="ghost" onClick={onShare}>Share</Btn>
      </div>
      {youtubeId ? <p className="mt-2 text-xs text-muted">Introduction video loads only when you choose Play introduction.</p> : <p className="mt-2 text-sm text-muted">Staff have not linked the introduction yet.</p>}
    </Card>
  );
}

function IntroLink({ topicId, subId, onSave }: { topicId: string; subId: string; onSave: (topicId: string, subId: string, youtube: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); onSave(topicId, subId, value); setValue(""); }}>
      <Field value={value} onChange={(e) => setValue(e.target.value)} placeholder="Introduction YouTube link" aria-label="Introduction link" />
      <Btn type="submit">Link</Btn>
    </form>
  );
}

function WrittenSolutionEditor({ row, onSaved }: { row: CloudQuestion; onSaved: () => void }) {
  const [draft, setDraft] = useState(row.written_solution || "");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [reviewNote, setReviewNote] = useState("");
  useEffect(() => setDraft(row.written_solution || ""), [row.written_solution]);
  const run = async (task: () => Promise<unknown>, message: string) => {
    setBusy(true); setNote("");
    try { await task(); onSaved(); setNote(message); }
    catch (error) { setNote(error instanceof Error ? error.message : "The written solution could not be saved."); }
    finally { setBusy(false); }
  };
  return (
    <div className="mt-3 rounded-xl border border-line p-3">
      <p className="text-sm font-semibold">Written solution · {row.solution_status || "not added"}</p>
      <Area className="mt-2" value={draft} disabled={row.solution_status === "approved" || row.status === "pending_review"} onChange={(e)=>setDraft(e.target.value)} placeholder="Enter the full working and final answer. This is stored separately from the question." aria-label="Written solution"/>
      <div className="mt-2 flex flex-wrap gap-2">
        {row.status !== "pending_review" && row.solution_status !== "approved" && row.solution_status !== "pending_review" ? <Btn tone="paper" disabled={busy || !draft.trim()} onClick={()=>void run(()=>saveCloudWrittenSolution(row.id,draft),"Written solution saved as a private draft.")}>Save solution draft</Btn> : null}
        {row.status === "approved" && (row.solution_status === "draft" || row.solution_status === "rejected") ? <Btn disabled={busy || !draft.trim()} onClick={()=>void run(()=>submitCloudWrittenSolution(row.id),"Written solution submitted for separate review.")}>Submit solution for review</Btn> : null}
        {row.solution_status === "pending_review" ? <><Field value={reviewNote} onChange={(e)=>setReviewNote(e.target.value)} placeholder="Reviewer note (optional)"/><Btn disabled={busy} onClick={()=>void run(()=>reviewCloudWrittenSolution(row.id,"approved",reviewNote),"Written solution approved.")}>Approve solution</Btn><Btn tone="miss" disabled={busy} onClick={()=>void run(()=>reviewCloudWrittenSolution(row.id,"rejected",reviewNote),"Written solution returned for correction.")}>Reject solution</Btn></> : null}
      </div>
      {row.status !== "approved" ? <p className="mt-2 text-xs text-muted">Approve the question first; only then can its written solution be submitted for review.</p> : null}
      {row.solution_review_note ? <p className="mt-2 text-xs text-muted">Review note: {row.solution_review_note}</p> : null}
      {note ? <p role="status" className="mt-2 text-xs text-muted">{note}</p> : null}
    </div>
  );
}

function VideoSolutionEditor({ row, isDirector, onSaved }: { row: CloudQuestion; isDirector: boolean; onSaved: () => void }) {
  const current = row.video_solutions?.[0] as CloudVideoSolution | undefined;
  const [title, setTitle] = useState(current?.title || "");
  const [url, setUrl] = useState(current?.video_url || "");
  const [cost, setCost] = useState(String(current?.coin_cost ?? 1));
  const [available, setAvailable] = useState(Boolean(current?.is_available));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    setTitle(current?.title || ""); setUrl(current?.video_url || "");
    setCost(String(current?.coin_cost ?? 1)); setAvailable(Boolean(current?.is_available));
  }, [current?.id,current?.title,current?.video_url,current?.coin_cost,current?.is_available]);
  const save = async () => {
    setBusy(true); setNote("");
    try {
      const result = await saveCloudVideoSolution(row.id, {
        ...(current?.id ? { video_solution_id: current.id } : {}),
        title, video_url: url, coin_cost: Number(cost), is_available: isDirector ? available : false,
      });
      onSaved();
      setNote(result.video_solution.is_available ? "Video solution published." : "Video solution saved as unavailable draft.");
    } catch (error) { setNote(error instanceof Error ? error.message : "Video solution could not be saved."); }
    finally { setBusy(false); }
  };
  return (
    <div className="mt-3 rounded-xl border border-line p-3">
      <p className="text-sm font-semibold">Video solution · {current?.is_available ? "available to students" : "draft / unavailable"}</p>
      {row.status === "approved" ? <>
        <Field className="mt-2" value={title} onChange={(e)=>setTitle(e.target.value)} placeholder="Video solution title" aria-label="Video solution title"/>
        <Field className="mt-2" value={url} onChange={(e)=>setUrl(e.target.value)} placeholder="HTTPS YouTube video URL" aria-label="Video solution URL"/>
        <label className="mt-2 block text-sm">Coin price<input className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" type="number" min="1" step="1" value={cost} onChange={(e)=>setCost(e.target.value)}/></label>
        <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={available} disabled={!isDirector} onChange={(e)=>setAvailable(e.target.checked)}/> Publish video solution for students (Director only)</label>
        <Btn className="mt-2" disabled={busy || !title.trim() || !url.trim() || !Number.isInteger(Number(cost)) || Number(cost)<1 || (Boolean(current?.is_available) && !isDirector)} onClick={()=>void save()}>{busy?"Saving…":"Save video solution"}</Btn>
      </> : <p className="mt-2 text-xs text-muted">Approve the question before adding and publishing its video solution.</p>}
      {note ? <p role="status" className="mt-2 text-xs text-muted">{note}</p> : null}
    </div>
  );
}

function CloudQuestionBank() {
  const [rows, setRows] = useState<CloudQuestion[]>([]);
  const [status, setStatus] = useState<CloudQuestion["status"] | "all">("all");
  const [level, setLevel] = useState<Level>(3);
  const [additionalLevels, setAdditionalLevels] = useState<Level[]>([]);
  const [additionalTopics, setAdditionalTopics] = useState("");
  const [topic, setTopic] = useState("");
  const [topicFilter, setTopicFilter] = useState("");
  const [subtopic, setSubtopic] = useState("");
  const [method, setMethod] = useState("");
  const [examType, setExamType] = useState("");
  const [examYear, setExamYear] = useState("");
  const [sourceQuestionNumber, setSourceQuestionNumber] = useState("");
  const [tags, setTags] = useState("");
  const [codeSearch, setCodeSearch] = useState("");
  const [tagSearch, setTagSearch] = useState("");
  const [editId, setEditId] = useState("");
  const [revisionSourceId, setRevisionSourceId] = useState("");
  const [prompt, setPrompt] = useState("");
  const [options, setOptions] = useState(["","","","",""]);
  const [correct, setCorrect] = useState<Choice | "">("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState<{written_solutions_released:boolean;written_solution_coin_cost:number|null;coin_charges_enabled:boolean}>({written_solutions_released:false,written_solution_coin_cost:null,coin_charges_enabled:false});
  const [isDirector, setIsDirector] = useState(false);
  const [priceDraft, setPriceDraft] = useState("");
  const [reviewNotes, setReviewNotes] = useState<Record<string,string>>({});
  const [settingsBusy, setSettingsBusy] = useState(false);
  const refresh = useCallback(async () => {
    setBusy(true);
    try { setRows(await listCloudQuestions({ ...(status === "all" ? {} : { status }), level, code: codeSearch, tag: tagSearch, topic: topicFilter })); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Cloud Question Bank could not be loaded."); }
    finally { setBusy(false); }
  }, [codeSearch,level,status,tagSearch,topicFilter]);
  const refreshSettings = useCallback(async () => {
    try {
      const result = await getQuestionBankSettings();
      setSettings({ ...result.settings, coin_charges_enabled: result.coin_charges_enabled }); setIsDirector(result.is_director);
      setPriceDraft(result.settings.written_solution_coin_cost === null ? "" : String(result.settings.written_solution_coin_cost));
    } catch (e) { setError(e instanceof Error ? e.message : "Question Bank settings could not be loaded."); }
  }, []);
  useEffect(() => { void refresh(); void refreshSettings(); }, [refresh,refreshSettings]);
  useEffect(() => {
    const handler = () => { void refresh(); void refreshSettings(); };
    window.addEventListener("mc-question-bank-updated", handler);
    return () => window.removeEventListener("mc-question-bank-updated", handler);
  }, [refresh,refreshSettings]);

  const create = async () => {
    setBusy(true); setError("");
    try {
      const cleanOptions = options.map((value)=>value.trim());
      while (cleanOptions.length && !cleanOptions[cleanOptions.length-1]) cleanOptions.pop();
      if (cleanOptions.some((value)=>!value)) throw new Error("Remove empty options between the choices.");
      if (cleanOptions.length < 2) throw new Error("Add at least two answer options.");
      const question = {
        level, additional_levels: additionalLevels, additional_topics: additionalTopics.split(",").map((value) => value.trim()).filter(Boolean),
        topic, subtopic, method, exam_type: examType, exam_year: examYear,
        source_question_number: sourceQuestionNumber,
        tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean),
        prompt, options: cleanOptions, ...(correct ? { correct_answer: correct } : {}), source_kind: "manual" as const,
      };
      if (revisionSourceId) {
        await reviseCloudQuestion(revisionSourceId, question);
        setRevisionSourceId("");
      } else if (editId) {
        await updateCloudQuestion(editId, question);
        setEditId("");
      } else {
        await createCloudQuestion(question);
      }
      setPrompt(""); setOptions(["","","","",""]); setMethod(""); setExamType(""); setExamYear(""); setSourceQuestionNumber(""); setAdditionalLevels([]); setAdditionalTopics(""); setTags(""); setCorrect(""); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Question draft could not be saved."); }
    finally { setBusy(false); }
  };
  const act = async (task: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await task(); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Question workflow action failed."); }
    finally { setBusy(false); }
  };
  const updatePrice = async () => {
    const price = Number(priceDraft);
    if (!Number.isInteger(price) || price < 1 || price > 10000) { setError("Enter a whole-number written-solution price from 1 to 10,000 coins."); return; }
    setSettingsBusy(true); setError("");
    try { await setWrittenSolutionPrice(price); await refreshSettings(); }
    catch (e) { setError(e instanceof Error ? e.message : "Written-solution price could not be saved."); }
    finally { setSettingsBusy(false); }
  };
  const toggleRelease = async () => {
    setSettingsBusy(true); setError("");
    try { await setWrittenSolutionRelease(!settings.written_solutions_released); await refreshSettings(); }
    catch (e) { setError(e instanceof Error ? e.message : "Written-solution release setting could not be changed."); }
    finally { setSettingsBusy(false); }
  };

  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Secure Cloud Question Bank</h3>
        <Btn tone="ghost" disabled={busy} onClick={() => void refresh()}>Refresh</Btn>
      </div>
      <p className="mt-1 text-xs text-muted">Scanned and manual questions are stored as drafts. Only an authorised reviewer can approve them. Answer keys and written working remain private.</p>
      {error ? <p role="alert" className="mt-2 text-sm text-miss">{error}</p> : null}
      {isDirector ? <div className="mt-3 rounded-xl border border-line p-3">
        <p className="font-semibold">Global written-solution release</p>
        <p className="mt-1 text-sm text-muted">Current price: {settings.written_solution_coin_cost === null ? "not set" : settings.written_solution_coin_cost + " coins"}. The release switch starts OFF and affects written solutions only.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Field value={priceDraft} onChange={(e)=>setPriceDraft(e.target.value)} placeholder="Coin price" aria-label="Written solution coin price"/>
          <Btn tone="paper" disabled={settingsBusy} onClick={()=>void updatePrice()}>Save price</Btn>
          <Btn disabled={settingsBusy || (settings.written_solution_coin_cost ?? 0)<1} onClick={()=>void toggleRelease()}>{settingsBusy?"Saving…":settings.written_solutions_released?"Hide written solutions globally":"Release written solutions globally"}</Btn>
        </div>
        <p className="mt-1 text-xs text-muted">{settings.written_solutions_released ? (settings.coin_charges_enabled ? "Written solutions are released. Students must buy access with coins." : "Written solutions are released, but global coin charges are paused; access is currently free.") : "Written solutions remain hidden from students, including approved solutions."}</p>
      </div> : null}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className="text-sm">Level<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-2" value={level} onChange={(e)=>{const next=Number(e.target.value) as Level;setLevel(next);setAdditionalLevels((old)=>old.filter((value)=>value!==next));}}><option value={1}>Level 1</option><option value={2}>Level 2</option><option value={3}>Level 3</option></select></label>
        <label className="text-sm">Status<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-2" value={status} onChange={(e)=>setStatus(e.target.value as typeof status)}><option value="all">All statuses</option><option value="draft">Draft</option><option value="pending_review">Pending review</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="archived">Archived</option></select></label>
      </div>
      <Field className="mt-2" value={topicFilter} onChange={(e)=>setTopicFilter(e.target.value)} placeholder="Filter by topic" aria-label="Filter topic"/>
      <div className="mt-2 rounded-xl border border-line p-3">
        <p className="text-sm font-semibold">Also assign this same question to</p>
        <div className="mt-2 flex flex-wrap gap-3 text-sm">
          {([1,2,3] as Level[]).filter((value)=>value!==level).map((value)=><label key={value} className="flex items-center gap-2"><input type="checkbox" checked={additionalLevels.includes(value)} onChange={(event)=>setAdditionalLevels((old)=>event.target.checked?[...old,value]:old.filter((item)=>item!==value))}/>Level {value}</label>)}
        </div>
        <Field className="mt-2" value={additionalTopics} onChange={(e)=>setAdditionalTopics(e.target.value)} placeholder="Additional topics, separated by commas" aria-label="Additional question topics"/>
        <p className="mt-1 text-xs text-muted">One question record is shared across these levels and topics; it is not duplicated.</p>
      </div>
      <Field className="mt-2" value={topic} onChange={(e)=>setTopic(e.target.value)} placeholder="New question topic" aria-label="Cloud question topic"/>
      <Field className="mt-2" value={subtopic} onChange={(e)=>setSubtopic(e.target.value)} placeholder="Subtopic" aria-label="Cloud question subtopic"/>
      <Field className="mt-2" value={method} onChange={(e)=>setMethod(e.target.value)} placeholder="Method / technique (optional)" aria-label="Question method"/>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Field value={examType} onChange={(e)=>setExamType(e.target.value)} placeholder="Source exam (WAEC, NECO…)" aria-label="Source examination type"/>
        <Field value={examYear} onChange={(e)=>setExamYear(e.target.value)} placeholder="Exam year" aria-label="Source examination year"/>
      </div>
      <Field className="mt-2" value={sourceQuestionNumber} onChange={(e)=>setSourceQuestionNumber(e.target.value)} placeholder="Original question number in the paper/book" aria-label="Original source question number"/>
      <Field className="mt-2" value={tags} onChange={(e)=>setTags(e.target.value)} placeholder="Tags: ?, ++, +, -, --, x (x cancels / excludes from practice)" aria-label="Question tags"/>
      <Field className="mt-2" value={codeSearch} onChange={(e)=>setCodeSearch(e.target.value)} placeholder="Filter by QB code" aria-label="Filter question code"/>
      <Field className="mt-2" value={tagSearch} onChange={(e)=>setTagSearch(e.target.value)} placeholder="Filter by tag" aria-label="Filter question tag"/>
      <Area className="mt-2" value={prompt} onChange={(e)=>setPrompt(e.target.value)} placeholder="Question text" aria-label="Cloud question text"/>
      {options.map((value,index)=><Field key={index} className="mt-2" value={value} onChange={(e)=>setOptions((old)=>old.map((item,i)=>i===index?e.target.value:item))} placeholder={"Option "+CHOICES[index]} aria-label={"Cloud option "+CHOICES[index]}/>)}
      <label className="mt-2 block text-sm">Correct answer<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-2" value={correct} onChange={(e)=>setCorrect(e.target.value as Choice | "")}><option value="">Not confirmed</option>{CHOICES.map((choice)=><option key={choice} value={choice}>{choice}</option>)}</select></label>
      <Btn className="mt-2" disabled={busy || !topic.trim() || !prompt.trim() || options.filter((x)=>x.trim()).length<2 || (correct!=="" && CHOICES.indexOf(correct)>=options.filter((x)=>x.trim()).length)} onClick={()=>void create()}>
        {editId ? "Save question edits" : revisionSourceId ? "Save revision draft" : "Save secure draft"}
      </Btn>
      <div className="mt-3 space-y-2">
        {rows.map((row)=><div key={row.id} className="rounded-xl border border-line p-3">
          <p className="text-xs font-semibold text-clinic">{row.question_code || row.id} · L{row.level} · {row.status}</p>
          <p className="mt-1 font-semibold">{row.prompt}</p>
          <p className="text-xs text-muted">{row.topic}{row.additional_topics?.length ? " + "+row.additional_topics.join(", ") : ""}{row.subtopic ? " · "+row.subtopic : ""}{row.method ? " · "+row.method : ""}{row.additional_levels?.length ? " · Also L"+row.additional_levels.join(", L") : ""} · {row.exam_type || "Source not set"}{row.exam_year ? " / "+row.exam_year : ""}{row.source_question_number ? " / "+row.source_question_number : ""} · Correct: {row.correct_answer || "Not set"}</p>
          <ul className="mt-1 text-sm">{row.options.map((option,index)=><li key={index}>{CHOICES[index]}. {option}</li>)}</ul>
          {row.tags?.length ? <p className="mt-1 text-xs text-muted">Tags: {row.tags.join(", ")}{row.tags.includes("x") ? " · CANCELLED / EXCLUDED FROM PRACTICE" : ""}</p> : null}
          {row.review_note ? <p className="mt-1 text-xs text-muted">Reviewer note: {row.review_note}</p> : null}
          {row.status==="draft" || row.status==="rejected" ? <div className="mt-2 flex flex-wrap gap-2">
            <Btn tone="paper" disabled={busy} onClick={()=>{setEditId(row.id);setRevisionSourceId("");setTopic(row.topic);setAdditionalLevels((row.additional_levels||[]) as Level[]);setAdditionalTopics((row.additional_topics||[]).join(", "));setSubtopic(row.subtopic||"");setMethod(row.method||"");setExamType(row.exam_type||"");setExamYear(row.exam_year||"");setSourceQuestionNumber(row.source_question_number||"");setTags((row.tags||[]).join(", "));setPrompt(row.prompt);setOptions([...row.options,"","","","",""].slice(0,5));setCorrect(row.correct_answer||"");}}>Edit draft</Btn>
            <Btn disabled={busy} onClick={()=>void act(()=>submitCloudQuestion(row.id))}>Submit for review</Btn>
          </div> : null}
          {row.status==="approved" ? <Btn className="mt-2" tone="paper" disabled={busy} onClick={()=>{setRevisionSourceId(row.id);setEditId("");setTopic(row.topic);setAdditionalLevels((row.additional_levels||[]) as Level[]);setAdditionalTopics((row.additional_topics||[]).join(", "));setSubtopic(row.subtopic||"");setMethod(row.method||"");setExamType(row.exam_type||"");setExamYear(row.exam_year||"");setSourceQuestionNumber(row.source_question_number||"");setTags((row.tags||[]).join(", "));setPrompt(row.prompt);setOptions([...row.options,"","","","",""].slice(0,5));setCorrect(row.correct_answer||"A");}}>Create revision draft</Btn> : null}
          {row.status==="pending_review" ? <div className="mt-2 space-y-2"><Field value={reviewNotes[row.id] || ""} onChange={(e)=>setReviewNotes((old)=>({...old,[row.id]:e.target.value}))} placeholder="Reviewer note (optional)"/><div className="flex flex-wrap gap-2"><Btn disabled={busy} onClick={()=>void act(()=>reviewCloudQuestion(row.id,"approved",reviewNotes[row.id] || ""))}>Approve</Btn><Btn tone="miss" disabled={busy} onClick={()=>void act(()=>reviewCloudQuestion(row.id,"rejected",reviewNotes[row.id] || ""))}>Reject</Btn></div></div> : null}
          <details className="mt-3 rounded-xl border border-line p-3"><summary className="cursor-pointer text-sm font-semibold">Manage separate solutions</summary>
            <WrittenSolutionEditor row={row} onSaved={()=>{void refresh();}}/>
            <VideoSolutionEditor row={row} isDirector={isDirector} onSaved={()=>{void refresh();}}/>
          </details>
        </div>)}
        {!busy && rows.length===0 ? <p className="text-sm text-muted">No matching cloud questions.</p> : null}
      </div>
    </Card>
  );
}

export function BankDesk() {
  const me = useClinic((s) => s.me());
  const curriculumTopics = useClinic((s) => s.lessonTopics);
  const [level, setLevel] = useState<Level>(me?.level ?? 1);
  const [topic, setTopic] = useState("");
  const [subtopic, setSubtopic] = useState("");
  const [staff, setStaff] = useState(false);
  const [checkingStaff, setCheckingStaff] = useState(true);
  useEffect(() => {
    let live = true;
    void getMyClinicStaffAccess().then(
      (access) => { if (live) setStaff(access.canAccessQuestionBank); },
      () => { if (live) setStaff(false); },
    ).finally(() => { if (live) setCheckingStaff(false); });
    return () => { live = false; };
  }, [me?.id]);
  const levelTopics = curriculumTopics.filter((item) => item.level === level);
  const selectedTopic = levelTopics.find((item) => item.name === topic);
  if (!me || me.role === "student") return null;
  if (checkingStaff) return <Card><p className="text-sm">Verifying staff permissions…</p></Card>;
  if (!staff) return <Card><p className="text-sm">The Question Bank is a staff desk. Your signed-in account has no authorised staff grant.</p></Card>;
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Question Bank</h2>
      <p className="text-sm text-muted">Every new question is stored securely as a draft. Saving or scanning never publishes it. Students receive only questions that have passed staff approval.</p>
      <CloudQuestionBank />
      <Card>
        <p className="font-semibold">Scan classification</p>
        <p className="mt-1 text-sm text-muted">Choose the default level and topic for the next scan. You can change the level and topic on a single question before saving.</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="text-sm">Level<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-2" value={level} onChange={(e)=>setLevel(Number(e.target.value) as Level)}>{LEVELS.map((item)=><option key={item.id} value={item.id}>Level {item.id}</option>)}</select></label>
          <label className="text-sm">Topic<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-2" value={topic} onChange={(e)=>{setTopic(e.target.value);setSubtopic("");}}><option value="">Select topic</option><option value="Not sure">Not sure</option>{levelTopics.map((item)=><option key={item.id} value={item.name}>{item.name}</option>)}</select></label>
        </div>
        <label className="mt-2 block text-sm">Subtopic (optional)<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-2" value={subtopic} onChange={(e)=>setSubtopic(e.target.value)}><option value="">Not selected</option><option value="Not sure">Not sure</option>{selectedTopic?.subs.map((item)=><option key={item.id} value={item.name}>{item.name}</option>)}</select></label>
      </Card>
      <SingleScan level={level} topic={topic} subtopic={subtopic} curriculumTopics={curriculumTopics}/>
      <MultiScan level={level} topic={topic} subtopic={subtopic} curriculumTopics={curriculumTopics}/>
    </div>
  );
}


type LessonUnit = {
  id: string; topic_id: string; unit_type: "introduction" | "lesson"; lesson_number: number | null;
  title: string; youtube_video_id: string | null; video_url: string | null; audio_path: string | null;
  classwork_title: string; classwork_content: string; sort_order: number; is_published: boolean; audio_position?: "before"|"after";
  caption?: string | null; audience_roles?: string[] | null; academic_levels?: number[] | null; content_kind?: "lesson" | "classwork"; thumbnail_path?: string | null; source_video_path?: string | null;
  youtube_start_seconds?: number | null; youtube_end_seconds?: number | null;
  intro_youtube_video_id?: string | null; intro_duration_seconds?: number | null;
  outro_youtube_video_id?: string | null; outro_duration_seconds?: number | null;
};
function LessonUnitsPanel({topicId,topicTitle,parentTopicTitle,selectedLevel,canEdit,canUnlockSolutions}:{topicId:string;topicTitle:string;parentTopicTitle:string;selectedLevel:number;canEdit:boolean;canUnlockSolutions:boolean}) {
  const push=useClinic(s=>s.push);
  const me=useClinic(s=>s.me());
  const [units,setUnits]=useState<LessonUnit[]>([]);
  const [unitAudienceTarget,setUnitAudienceTarget]=useState<LessonUnit|null>(null);
  const [unitAudienceSelection,setUnitAudienceSelection]=useState<string[]>([]);
  const unitAudienceHoldTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const suppressUnitAudienceClick=useRef(false);
  const [selected,setSelected]=useState<LessonUnit|null>(null);
  useEffect(()=>{
    const onLessonUnitBack=(event:Event)=>{
      if(event.defaultPrevented||!selected)return;
      event.preventDefault();
      setSelected(null);
      setKind("lesson");
    };
    window.addEventListener("mc-lessons-back-request",onLessonUnitBack);
    return()=>window.removeEventListener("mc-lessons-back-request",onLessonUnitBack);
  },[selected]);
  const [watchCounts,setWatchCounts]=useState<Record<string,number>>({});
  const swipeStart=useRef<{x:number;y:number}|null>(null);
  const mediaRecorder=useRef<MediaRecorder|null>(null);
  const recordingStream=useRef<MediaStream|null>(null);
  const recordingChunks=useRef<Blob[]>([]);
  const discardRecording=useRef(false);
  const analyserRef=useRef<AnalyserNode|null>(null);
  const waveformFrame=useRef<number|null>(null);
  const [recording,setRecording]=useState(false);
  const [recordingPaused,setRecordingPaused]=useState(false);
  const [recordingSeconds,setRecordingSeconds]=useState(0);
  const [waveform,setWaveform]=useState<number[]>(Array(36).fill(3));
  const [audioPosition,setAudioPosition]=useState<"before"|"after">("after");
  const playerFrame=useRef<HTMLDivElement|null>(null);
  const lessonPlayerMount=useRef<HTMLDivElement|null>(null);
  const lessonYoutubePlayer=useRef<any>(null);
  const [playerCurrentSeconds,setPlayerCurrentSeconds]=useState(0);
  const [playerDuration,setPlayerDuration]=useState(0);
  const [startSeconds,setStartSeconds]=useState(0);
  const [endSeconds,setEndSeconds]=useState(0);
  const [introYoutubeId,setIntroYoutubeId]=useState("");
  const [introDurationSeconds,setIntroDurationSeconds]=useState(5);
  const [outroYoutubeId,setOutroYoutubeId]=useState("");
  const [outroDurationSeconds,setOutroDurationSeconds]=useState(5);
  const [lessonFinished,setLessonFinished]=useState(false);
  const [kind,setKind]=useState<"introduction"|"lesson">("introduction");
  const [number,setNumber]=useState("1");
  const [title,setTitle]=useState("Introduction");
  const [youtube,setYoutube]=useState("");
  const [video,setVideo]=useState("");
  const [videoFile,setVideoFile]=useState<File|null>(null);
  const [thumbnailFile,setThumbnailFile]=useState<File|null>(null);
  const [savedThumbnailUrl,setSavedThumbnailUrl]=useState("");
  const [sourceVideoUrl,setSourceVideoUrl]=useState("");
  const [caption,setCaption]=useState("");
  const [audienceRoles,setAudienceRoles]=useState<string[]>(["student","parent","teacher"]);
  const [academicLevels,setAcademicLevels]=useState<number[]>([1,2,3]);
  const [contentKind,setContentKind]=useState<"lesson"|"classwork">("lesson");
  const [geminiBusy,setGeminiBusy]=useState(false);
  const [showLiveStudio,setShowLiveStudio]=useState(false);
  const [showObsLive,setShowObsLive]=useState(false);
  const [showAddMediaChoices,setShowAddMediaChoices]=useState(false);
  const [showLessonEditor,setShowLessonEditor]=useState(false);
  const youtubeInputRef=useRef<HTMLInputElement|null>(null);
  const videoPickerRef=useRef<HTMLInputElement|null>(null);
  const [classworkTitle,setClassworkTitle]=useState("Try This");
  const [classwork,setClasswork]=useState("");
  const [audio,setAudio]=useState<File|null>(null);
  const [audioUrl,setAudioUrl]=useState("");
  const [busy,setBusy]=useState(false);
  const [scheduledAt,setScheduledAt]=useState(()=>localDateTimeValue(new Date(Date.now()+60*60*1000)));
  const [draftUploadProgress,setDraftUploadProgress]=useState(0);
  const [uploadJobId,setUploadJobId]=useState("");
  const [uploadJobStatus,setUploadJobStatus]=useState("");
  const [uploadJobProgress,setUploadJobProgress]=useState(0);
  const [uploadJobError,setUploadJobError]=useState("");
  const [recordingDraftKey,setRecordingDraftKey]=useState("");
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const load=useCallback(async()=>{
    if(!supabase)return;
    const {data,error}=await supabase.from("mc_lesson_units").select("*").eq("topic_id",topicId).order("sort_order").order("lesson_number");
    if(error)throw error;
    const rows=((data||[]) as LessonUnit[]).filter(unit=>canEdit||((unit.audience_roles||["student","parent","teacher"]).includes(me?.role==="lead"?"director":String(me?.role||"student"))&&(unit.academic_levels||[1,2,3]).includes(selectedLevel)));
    const defaults: LessonUnit[] = [
      {id:"virtual:introduction",topic_id:topicId,unit_type:"introduction",lesson_number:null,title:"Introduction",youtube_video_id:null,video_url:null,audio_path:null,classwork_title:"Classwork",classwork_content:"",sort_order:0,is_published:true,audio_position:"after"},
      ...[1,2,3].map(n=>({id:"virtual:lesson:"+n,topic_id:topicId,unit_type:"lesson" as const,lesson_number:n,title:"Lesson "+n,youtube_video_id:null,video_url:null,audio_path:null,classwork_title:"Classwork",classwork_content:"",sort_order:n*100,is_published:true,audio_position:"after" as const}))
    ];
    const merged=[...rows];
    for(const item of defaults) if(!rows.some(row=>row.unit_type===item.unit_type&&(item.unit_type==="introduction"||row.lesson_number===item.lesson_number))) merged.push(item);
    merged.sort((a,b)=>a.sort_order-b.sort_order);
    setUnits(merged);
    setSelected(current=>current?merged.find(x=>x.id===current.id)||null:null);
  },[topicId,canEdit,me?.role,selectedLevel]);
  useEffect(()=>{void load().catch(e=>setError(e.message||"Lessons could not be loaded."));},[load]);
  useEffect(()=>{
    let active=true;
    const refreshCounts=async()=>{
      if(!supabase)return;
      const ids=[...new Set(units.map(unit=>unit.youtube_video_id).filter((id):id is string=>Boolean(id)))];
      const values=await Promise.all(ids.map(async id=>{
        const {data,error}=await supabase!.rpc("mc_get_my_lesson_watch_count",{p_youtube_video_id:id});
        return error?null:[id,Number(data)||0] as const;
      }));
      if(active)setWatchCounts(Object.fromEntries(values.filter((item):item is readonly [string,number]=>Boolean(item))));
    };
    void refreshCounts();
    window.addEventListener("mc-lesson-watch-updated",refreshCounts);
    window.addEventListener("focus",refreshCounts);
    return()=>{active=false;window.removeEventListener("mc-lesson-watch-updated",refreshCounts);window.removeEventListener("focus",refreshCounts);};
  },[units]);
  useEffect(()=>{
    let active=true;
    if(!selected?.audio_path||!supabase){setAudioUrl("");return;}
    void supabase.storage.from("mc-lesson-audio").createSignedUrl(selected.audio_path,3600).then(({data,error})=>{
      if(active){if(error)setError(error.message);else setAudioUrl(data.signedUrl);}
    });
    return()=>{active=false;};
  },[selected?.audio_path]);
  useEffect(()=>{
    let active=true;
    if(!selected?.thumbnail_path||!supabase){setSavedThumbnailUrl("");return;}
    void supabase.storage.from("mc-lesson-video-drafts").createSignedUrl(selected.thumbnail_path,3600).then(({data,error})=>{
      if(active)setSavedThumbnailUrl(error?"":data?.signedUrl||"");
    });
    return()=>{active=false;};
  },[selected?.thumbnail_path]);
  useEffect(()=>{
    let active=true;
    if(!selected?.source_video_path||!supabase){setSourceVideoUrl("");return;}
    void supabase.storage.from("mc-lesson-video-drafts").createSignedUrl(selected.source_video_path,3600).then(({data,error})=>{
      if(active)setSourceVideoUrl(error?"":data?.signedUrl||"");
    });
    return()=>{active=false;};
  },[selected?.source_video_path]);
  useEffect(()=>{
    let active=true;
    if(!selected?.id||selected.id.startsWith("virtual:")||!supabase){setUploadJobId("");setUploadJobStatus("");setUploadJobError("");return;}
    void supabase.from("mc_lesson_video_upload_jobs").select("id,status,progress_percent,last_error,scheduled_at").eq("lesson_unit_id",selected.id).order("created_at",{ascending:false}).limit(1).maybeSingle().then(({data,error})=>{
      if(active&&!error&&data){setUploadJobId(String(data.id));setUploadJobStatus(String(data.status));setUploadJobProgress(Number(data.progress_percent)||0);setUploadJobError(String(data.last_error||""));if(data.scheduled_at)setScheduledAt(localDateTimeValue(new Date(data.scheduled_at)));}
    });
    return()=>{active=false;};
  },[selected?.id]);
  useEffect(()=>{
    const discarded=(event:Event)=>{
      const key=(event as CustomEvent<{recordingKey?:string}>).detail?.recordingKey;
      if(key&&key===recordingDraftKey){setVideoFile(null);setThumbnailFile(null);setRecordingDraftKey("");}
    };
    window.addEventListener("mc-lesson-recording-discarded",discarded);
    return()=>window.removeEventListener("mc-lesson-recording-discarded",discarded);
  },[recordingDraftKey]);
  const lastUploadNotice=useRef("");
  useEffect(()=>{
    if(!uploadJobId||!supabase)return;
    let active=true;
    const refresh=async()=>{
      const {data,error}=await supabase!.from("mc_lesson_video_upload_jobs").select("status,progress_percent,last_error,youtube_video_id,scheduled_at").eq("id",uploadJobId).maybeSingle();
      if(!active||error||!data)return;
      setUploadJobStatus(String(data.status));setUploadJobProgress(Number(data.progress_percent)||0);setUploadJobError(String(data.last_error||""));
      if((data.status==="completed"||data.status==="failed")&&lastUploadNotice.current!==uploadJobId+":"+data.status){
        lastUploadNotice.current=uploadJobId+":"+data.status;
        const message=data.status==="completed"?"Your Mathematics Clinic lesson has finished uploading to YouTube.":("The scheduled YouTube upload needs attention: "+(data.last_error||"Please retry the upload."));
        setMessage(message);
        if(data.status==="completed")await load().catch(()=>undefined);
        if(typeof Notification!=="undefined"&&Notification.permission==="granted")new Notification("Mathematics Clinic video upload",{body:message});
      }
    };
    void refresh();
    const timer=window.setInterval(()=>void refresh(),10000);
    return()=>{active=false;window.clearInterval(timer);};
  },[uploadJobId,load]);
  const enterStudentLandscape=()=>{
    if(me?.role!=="student")return;
    const orientation=(screen as any).orientation;
    void (async()=>{try{if(!document.fullscreenElement)await document.documentElement.requestFullscreen?.();}catch{/* Continue: some installed PWAs are already fullscreen. */}try{await orientation?.lock?.("landscape");}catch{/* Browser may not support automatic orientation locking. */}})();
  };
  const edit=(unit:LessonUnit)=>{
    if(me?.role==="student")enterStudentLandscape();
    setSelected(unit);setKind(unit.unit_type);setNumber(String(unit.lesson_number||1));setTitle(unit.title);
    setYoutube(unit.youtube_video_id||"");setVideo(unit.video_url||"");setClassworkTitle(unit.classwork_title||"Try This");setClasswork(unit.classwork_content||"");
    setStartSeconds(Math.max(0,Number(unit.youtube_start_seconds)||0));setEndSeconds(Math.max(0,Number(unit.youtube_end_seconds)||0));
    setIntroYoutubeId(unit.intro_youtube_video_id||"");setIntroDurationSeconds(Math.max(1,Number(unit.intro_duration_seconds)||5));
    setOutroYoutubeId(unit.outro_youtube_video_id||"");setOutroDurationSeconds(Math.max(1,Number(unit.outro_duration_seconds)||5));
    setLessonFinished(false);setPlayerCurrentSeconds(0);setPlayerDuration(0);
    setAudio(null);
    setVideoFile(null);
    setThumbnailFile(null);
    setSavedThumbnailUrl("");
    setCaption(unit.caption||"");
    setAudienceRoles(unit.audience_roles||["student","parent","teacher"]);
    setAcademicLevels(unit.academic_levels||[1,2,3]);
    setContentKind(unit.content_kind||"lesson");
    setAudioPosition(unit.audio_position==="before"?"before":"after");
  };
  const openUnitAudience=(unit:LessonUnit)=>{if(unit.id.startsWith("virtual:"))return;setUnitAudienceTarget(unit);setUnitAudienceSelection([...(unit.academic_levels??[]).map(x=>"level_"+x),...(unit.audience_roles??[]).filter(x=>x==="teacher"||x==="parent")]);};
  const beginUnitAudienceHold=(unit:LessonUnit)=>{if(unit.id.startsWith("virtual:"))return;suppressUnitAudienceClick.current=false;if(unitAudienceHoldTimer.current)clearTimeout(unitAudienceHoldTimer.current);unitAudienceHoldTimer.current=setTimeout(()=>{suppressUnitAudienceClick.current=true;if(typeof navigator!=="undefined"&&"vibrate" in navigator)navigator.vibrate?.(55);openUnitAudience(unit);},650);};
  const endUnitAudienceHold=()=>{if(unitAudienceHoldTimer.current){clearTimeout(unitAudienceHoldTimer.current);unitAudienceHoldTimer.current=null;}};
  const saveUnitAudience=async()=>{if(!supabase||!unitAudienceTarget)return;setBusy(true);setError("");setMessage("");try{const academic_levels=unitAudienceSelection.filter(x=>x.startsWith("level_")).map(x=>Number(x.slice(6))).filter(x=>[1,2,3].includes(x));const audience_roles=[...(academic_levels.length?["student"]:[]),...unitAudienceSelection.filter(x=>x==="teacher"||x==="parent")];const {error}=await supabase.from("mc_lesson_units").update({academic_levels,audience_roles}).eq("id",unitAudienceTarget.id);if(error)throw error;const {error:jobError}=await supabase.from("mc_lesson_video_upload_jobs").update({academic_levels,audience_roles}).eq("lesson_unit_id",unitAudienceTarget.id).in("status",["draft","queued","uploading","staging"]);if(jobError)throw jobError;setUnits(old=>old.map(item=>item.id===unitAudienceTarget.id?{...item,academic_levels,audience_roles}:item));setSelected(old=>old?.id===unitAudienceTarget.id?{...old,academic_levels,audience_roles}:old);setAcademicLevels(academic_levels);setAudienceRoles(audience_roles);setUnitAudienceTarget(null);setMessage("Lesson visibility saved. Only the selected groups can see it.");}catch(e){setError(e instanceof Error?e.message:"Lesson audience could not be saved.");}finally{setBusy(false);}};
  const swipeUnit=(direction:number)=>{
    const available=units.filter(unit=>canEdit||unit.is_published);
    if(available.length<2)return;
    const index=available.findIndex(unit=>unit.id===selected?.id);
    const next=available[index<0?(direction>0?0:available.length-1):index+direction];
    if(next)edit(next);
  };
  const reset=()=>{
    setSelected(null);setKind("lesson");setNumber(String(Math.max(0,...units.map(x=>x.lesson_number||0))+1));
    setTitle("Lesson "+(Math.max(0,...units.map(x=>x.lesson_number||0))+1));setYoutube("");setVideo("");
    setStartSeconds(0);setEndSeconds(0);setIntroYoutubeId("");setIntroDurationSeconds(5);setOutroYoutubeId("");setOutroDurationSeconds(5);setLessonFinished(false);
    setClassworkTitle("Try This");setClasswork("");setAudio(null);setVideoFile(null);setThumbnailFile(null);setCaption("");setAudienceRoles(["student","parent","teacher"]);setAcademicLevels([1,2,3]);setContentKind("lesson");setAudioPosition("after");
  };
  const save=async()=>{
    if(!supabase)return;
    if(videoFile){await saveAndScheduleVideo(false,true);return;}
    setBusy(true);setError("");setMessage("");
    try{
      const {data:auth}=await supabase.auth.getUser();
      if(!auth.user)throw new Error("Please sign in again.");
      let audioPath=selected?.audio_path||null;
      if(audio){
        const safe=audio.name.replace(/[^a-zA-Z0-9._-]/g,"-");
        audioPath=auth.user.id+"/"+topicId+"/"+crypto.randomUUID()+"-"+safe;
        const uploaded=await supabase.storage.from("mc-lesson-audio").upload(audioPath,audio,{upsert:false,contentType:audio.type||"audio/mpeg"});
        if(uploaded.error)throw uploaded.error;
      }
      const youtubeId=embedId(youtube);
      if(!academicLevels.length&&!audienceRoles.some(role=>role==="teacher"||role==="parent"))throw new Error("Select at least one of the five audience groups by pressing and holding the lesson.");
      const unitType=kind;
      const lessonNo=unitType==="lesson"?Number(number):null;
      if(unitType==="lesson"&&(!Number.isInteger(lessonNo)||!lessonNo||lessonNo<1))throw new Error("Enter a valid lesson number.");
      let thumbnailPath=selected?.thumbnail_path||null;
      if(thumbnailFile){
        const jpegThumbnail=await normaliseLessonThumbnail(thumbnailFile);
        thumbnailPath=auth.user.id+"/"+topicId+"/"+crypto.randomUUID()+"-thumbnail.jpg";
        const storedThumb=await supabase.storage.from("mc-lesson-video-drafts").upload(thumbnailPath,jpegThumbnail,{contentType:"image/jpeg",upsert:false});
        if(storedThumb.error)throw storedThumb.error;
        if(youtubeId){
          const base64=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||"").split(",")[1]||"");reader.onerror=()=>reject(new Error("Thumbnail could not be read."));reader.readAsDataURL(jpegThumbnail);});
          const {data:thumbResult,error:thumbError}=await supabase.functions.invoke("clinic-youtube-live",{body:{action:"set_thumbnail",video_id:youtubeId,thumbnail_base64:base64}});
          if(thumbError)throw thumbError;if(thumbResult?.error)throw new Error(String(thumbResult.error));
        }
      }
      const payload={topic_id:topicId,unit_type:unitType,lesson_number:lessonNo,title:title.trim()||(unitType==="introduction"?"Introduction":"Lesson "+lessonNo),youtube_video_id:youtubeId||null,video_url:video.trim()||null,audio_path:audioPath,thumbnail_path:thumbnailPath,audio_position:audioPosition,classwork_title:classworkTitle.trim()||"Try This",classwork_content:classwork,caption:caption.trim(),audience_roles:audienceRoles,academic_levels:academicLevels,content_kind:contentKind,sort_order:unitType==="introduction"?0:(lessonNo||1)*100,created_by:auth.user.id,
        youtube_start_seconds:Math.max(0,Math.floor(Number(startSeconds)||0)),youtube_end_seconds:Number(endSeconds)>0?Math.floor(Number(endSeconds)):null,
        intro_youtube_video_id:embedId(introYoutubeId)||null,intro_duration_seconds:Math.max(1,Math.floor(Number(introDurationSeconds)||5)),
        outro_youtube_video_id:embedId(outroYoutubeId)||null,outro_duration_seconds:Math.max(1,Math.floor(Number(outroDurationSeconds)||5))};
      const existingId=selected?.id&&!selected.id.startsWith("virtual:")?selected.id:null;
      const result=existingId
        ? await supabase.from("mc_lesson_units").update(payload).eq("id",existingId).select("*").single()
        : await supabase.from("mc_lesson_units").insert(payload).select("*").single();
      if(result.error)throw result.error;
      if(existingId&&!youtubeId){
        const {error:draftUpdateError}=await supabase.from("mc_lesson_video_upload_jobs").update({title:payload.title,caption:caption.trim(),tags:["Mathematics Clinic",parentTopicTitle,topicTitle].filter(Boolean),audience_roles:audienceRoles,academic_levels:academicLevels,content_kind:contentKind,thumbnail_path:thumbnailPath}).eq("lesson_unit_id",existingId).in("status",["draft","queued"]);
        if(draftUpdateError)throw draftUpdateError;
      }
      if(!videoFile&&youtubeId){
        const {data:metaResult,error:metaError}=await supabase.functions.invoke("clinic-youtube-live",{body:{action:"update_video_metadata",video_id:youtubeId,title:payload.title,description:caption.trim(),tags:["Mathematics Clinic",parentTopicTitle,topicTitle].filter(Boolean)}});
        if(metaError)throw metaError;if(metaResult?.error)throw new Error(String(metaResult.error));
      }
      await load();setSelected(result.data as LessonUnit);setMessage("Lesson content and YouTube metadata saved.");setAudio(null);setVideoFile(null);setThumbnailFile(null);setYoutube(youtubeId||"");
    }catch(e){setError(e instanceof Error?e.message:"Could not save lesson.");}
    finally{setBusy(false);}
  };
  async function saveAndScheduleVideo(draftOnly=false,immediate=false){
    if(!supabase||!videoFile)return;
    if(typeof Notification!=="undefined"&&Notification.permission==="default")void Notification.requestPermission();
    setBusy(true);setError("");setMessage("");setDraftUploadProgress(0);
    try{
      const {data:auth,error:authError}=await supabase.auth.getUser();
      if(authError||!auth.user)throw new Error("Please sign in again.");
      const scheduledDate=draftOnly||immediate?new Date():new Date(scheduledAt);
      if(!draftOnly&&(!Number.isFinite(scheduledDate.getTime())||scheduledDate.getTime()<Date.now()-30000))throw new Error("Choose a future date and time, or choose now for immediate upload.");
      if(!academicLevels.length&&!audienceRoles.some(role=>role==="teacher"||role==="parent"))throw new Error("Select at least one of the five audience groups by pressing and holding the lesson.");
      const unitType=kind;const lessonNo=unitType==="lesson"?Number(number):null;
      if(unitType==="lesson"&&(!Number.isInteger(lessonNo)||!lessonNo||lessonNo<1))throw new Error("Enter a valid lesson number.");
      const basePayload={topic_id:topicId,unit_type:unitType,lesson_number:lessonNo,title:title.trim()||(unitType==="introduction"?"Introduction":"Lesson "+lessonNo),youtube_video_id:selected?.youtube_video_id||null,video_url:video.trim()||null,audio_path:selected?.audio_path||null,thumbnail_path:selected?.thumbnail_path||null,audio_position:audioPosition,classwork_title:classworkTitle.trim()||"Try This",classwork_content:classwork,caption:caption.trim(),audience_roles:audienceRoles,academic_levels:academicLevels,content_kind:contentKind,sort_order:unitType==="introduction"?0:(lessonNo||1)*100,created_by:auth.user.id};
      const existingId=selected?.id&&!selected.id.startsWith("virtual:")?selected.id:null;
      const saved=existingId
        ?await supabase.from("mc_lesson_units").update(basePayload).eq("id",existingId).select("*").single()
        :await supabase.from("mc_lesson_units").insert(basePayload).select("*").single();
      if(saved.error)throw saved.error;
      const unit=saved.data as LessonUnit;
      setSelected(unit);
      const safeName=videoFile.name.replace(/[^a-zA-Z0-9._-]/g,"-");
      const videoPath=auth.user.id+"/"+unit.id+"/"+videoFile.size+"-"+safeName;
      await uploadLessonDraftResumable(videoFile,videoPath,setDraftUploadProgress);
      let thumbPath:string|null=selected?.thumbnail_path||null;
      if(thumbnailFile){
        const jpegThumbnail=await normaliseLessonThumbnail(thumbnailFile);
        thumbPath=auth.user.id+"/"+unit.id+"/"+crypto.randomUUID()+"-thumbnail.jpg";
        const thumbUpload=await supabase.storage.from("mc-lesson-video-drafts").upload(thumbPath,jpegThumbnail,{contentType:"image/jpeg",upsert:false});
        if(thumbUpload.error)throw thumbUpload.error;
      }
      const linkedSource=await supabase.from("mc_lesson_units").update({source_video_path:videoPath,thumbnail_path:thumbPath}).eq("id",unit.id);
      if(linkedSource.error)throw linkedSource.error;
      setSelected({...unit,source_video_path:videoPath,thumbnail_path:thumbPath});
      const jobPayload={user_id:auth.user.id,lesson_unit_id:unit.id,source_path:videoPath,thumbnail_path:thumbPath,
        title:(title.trim()||unit.title||topicTitle).slice(0,100),caption:caption.trim(),
        tags:["Mathematics Clinic",parentTopicTitle,topicTitle].filter(Boolean),
        audience_roles:audienceRoles,academic_levels:academicLevels,content_kind:contentKind,
        scheduled_at:scheduledDate.toISOString(),total_bytes:videoFile.size,mime_type:videoFile.type||"video/webm",status:draftOnly?"draft":"queued"};
      const {data:activeJob,error:activeJobError}=await supabase.from("mc_lesson_video_upload_jobs").select("id,status").eq("lesson_unit_id",unit.id).in("status",["draft","queued","uploading"]).maybeSingle();
      if(activeJobError)throw activeJobError;
      if(activeJob&&activeJob.status!=="draft")throw new Error("This lesson already has a scheduled or active upload. Wait for it to finish before replacing it.");
      const job=activeJob
        ?await supabase.from("mc_lesson_video_upload_jobs").update(jobPayload).eq("id",activeJob.id).select("id,status,progress_percent,scheduled_at").single()
        :await supabase.from("mc_lesson_video_upload_jobs").insert(jobPayload).select("id,status,progress_percent,scheduled_at").single();
      if(job.error)throw job.error;
      if(recordingDraftKey){await clearLocalRecordingDraft(recordingDraftKey);window.dispatchEvent(new CustomEvent("mc-lesson-recording-saved",{detail:{recordingKey:recordingDraftKey}}));setRecordingDraftKey("");}
      setUploadJobId(String(job.data.id));setUploadJobStatus(String(job.data.status));setUploadJobProgress(0);
      setMessage(draftOnly?"Video safely saved as a private draft. You can edit it and schedule it later.":"Video safely stored. Automatic YouTube upload is scheduled for "+scheduledDate.toLocaleString()+". You can leave this page.");
      setVideoFile(null);setThumbnailFile(null);
      await load();
      setYoutube("");
    }catch(e){setError(e instanceof Error?e.message:"Could not save and schedule this video.");}
    finally{setBusy(false);}
  }
  const scheduleSavedDraft=async()=>{
    if(!supabase||!uploadJobId)return;
    const when=new Date(scheduledAt);
    if(!Number.isFinite(when.getTime())||when.getTime()<Date.now()-30000){setError("Choose a future upload date and time.");return;}
    setBusy(true);setError("");
    const {error}=await supabase.from("mc_lesson_video_upload_jobs").update({status:"queued",scheduled_at:when.toISOString(),last_error:null}).eq("id",uploadJobId).eq("status","draft");
    if(error)setError(error.message);else{setUploadJobStatus("queued");setMessage("Draft scheduled for automatic YouTube upload at "+when.toLocaleString()+".");}
    setBusy(false);
  };
  const rescheduleSavedUpload=async()=>{
    if(!supabase||!uploadJobId)return;
    const when=new Date(scheduledAt);
    if(!Number.isFinite(when.getTime())||when.getTime()<Date.now()-30000){setError("Choose a future upload date and time.");return;}
    setBusy(true);setError("");
    const {error}=await supabase.from("mc_lesson_video_upload_jobs").update({scheduled_at:when.toISOString()}).eq("id",uploadJobId).eq("status","queued");
    if(error)setError(error.message);else setMessage("YouTube upload time updated to "+when.toLocaleString()+".");
    setBusy(false);
  };
  const retryFailedUpload=async()=>{
    if(!supabase||!uploadJobId)return;
    setBusy(true);setError("");
    const {error}=await supabase.from("mc_lesson_video_upload_jobs").update({status:"queued",retry_count:0,last_error:null,scheduled_at:new Date().toISOString()}).eq("id",uploadJobId).eq("status","failed");
    if(error)setError(error.message);else{setUploadJobStatus("queued");setUploadJobError("");setMessage("The failed upload has been queued for automatic retry.");}
    setBusy(false);
  };
  const publish=async(unit:LessonUnit)=>{
    if(!supabase)return;setBusy(true);setError("");
    const {error}=await supabase.from("mc_lesson_units").update({is_published:!unit.is_published}).eq("id",unit.id);
    if(error)setError(error.message);else{await load();setMessage(unit.is_published?"Lesson unpublished.":"Lesson published.");}
    setBusy(false);
  };
  const remove=async(unit:LessonUnit)=>{
    if(!supabase||!window.confirm("Delete this lesson and its attachment?"))return;
    setBusy(true);
    if(unit.audio_path)await supabase.storage.from("mc-lesson-audio").remove([unit.audio_path]);
    const {error}=await supabase.from("mc_lesson_units").delete().eq("id",unit.id);
    if(error)setError(error.message);else{setSelected(null);await load();setMessage("Lesson deleted.");}
    setBusy(false);
  };
  const embedId=(value:string)=>/^[A-Za-z0-9_-]{11}$/.test(value.trim())?value.trim():value.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([A-Za-z0-9_-]{11})/)?.[1]||"";
  const generateCaption=async()=>{
    if(!supabase||geminiBusy)return;setGeminiBusy(true);setError("");setMessage("Gemini is preparing a caption…");
    try{
      const {data,error}=await supabase.functions.invoke("clinic-gemini",{body:{prompt:"Write a clear, student-friendly caption for this Mathematics Clinic lesson. Include a concise summary and what learners should focus on. Do not invent facts. Lesson title: "+title+". Topic: "+topicTitle+". Content type: "+contentKind+". Existing notes: "+caption,systemInstruction:"You are the Mathematics Clinic educational caption editor. Return only the caption text, not JSON."}});
      if(error)throw error;if(data?.error)throw new Error(String(data.error));
      const generated=String(data?.text||"").trim();if(!generated)throw new Error("Gemini returned an empty caption.");setCaption(generated);setMessage("Gemini caption ready. Review or edit it before uploading.");
    }catch(e){setError(e instanceof Error?e.message:"Gemini could not generate the caption.");}
    finally{setGeminiBusy(false);}
  };
  const recordingLabel=()=>[parentTopicTitle,topicTitle,selected?.unit_type==="introduction"||kind==="introduction"?"Introduction":"Lesson "+(selected?.lesson_number||number||"1")].filter(Boolean).join(" - ").replace(/[^a-zA-Z0-9 _-]/g,"").replace(/\s+/g," ").trim();
  const startVoiceNote=async()=>{
    if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==="undefined"){setError("Voice recording is not supported by this browser.");return;}
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      recordingStream.current=stream;recordingChunks.current=[];discardRecording.current=false;setRecordingSeconds(0);setRecordingPaused(false);setWaveform(Array(36).fill(3));
      const AudioCtor=window.AudioContext||(window as typeof window & {webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
      if(AudioCtor){const context=new AudioCtor();const analyser=context.createAnalyser();analyser.fftSize=128;context.createMediaStreamSource(stream).connect(analyser);analyserRef.current=analyser;const samples=new Uint8Array(analyser.frequencyBinCount);const draw=()=>{if(!analyserRef.current)return;analyserRef.current.getByteTimeDomainData(samples);setWaveform(Array.from({length:36},(_,i)=>Math.max(3,Math.min(30,Math.abs(samples[Math.floor(i*samples.length/36)]-128)*.48))));waveformFrame.current=requestAnimationFrame(draw);};draw();}
      const recorder=new MediaRecorder(stream);mediaRecorder.current=recorder;
      recorder.ondataavailable=event=>{if(event.data.size)recordingChunks.current.push(event.data);};
      recorder.onstop=()=>{
        const wasCancelled=discardRecording.current;
        const blob=new Blob(recordingChunks.current,{type:recorder.mimeType||"audio/webm"});
        const ext=blob.type.includes("ogg")?"ogg":blob.type.includes("mp4")?"m4a":"webm";
        if(!wasCancelled&&blob.size){const base=recordingLabel();setAudio(new File([blob],base+"."+ext,{type:blob.type}));setMessage("Recording marked and attached. Save the lesson to store it securely.");}
        else if(wasCancelled){setAudio(null);setMessage("Recording cancelled and discarded.");}
        stream.getTracks().forEach(track=>track.stop());recordingStream.current=null;mediaRecorder.current=null;analyserRef.current=null;if(waveformFrame.current!==null)cancelAnimationFrame(waveformFrame.current);waveformFrame.current=null;setRecording(false);setRecordingPaused(false);setWaveform(Array(36).fill(3));
      };
      recorder.start(250);setRecording(true);setError("");setMessage("Recording audio…");
    }catch(error){setError(error instanceof Error?error.message:"Microphone access was not granted.");}
  };
  const pauseVoiceNote=()=>{if(mediaRecorder.current?.state==="recording"){mediaRecorder.current.pause();setRecordingPaused(true);}};
  const continueVoiceNote=()=>{if(mediaRecorder.current?.state==="paused"){mediaRecorder.current.resume();setRecordingPaused(false);}};
  const stopVoiceNote=()=>{if(mediaRecorder.current&&mediaRecorder.current.state!=="inactive")mediaRecorder.current.stop();};
  const cancelVoiceNote=()=>{discardRecording.current=true;if(mediaRecorder.current&&mediaRecorder.current.state!=="inactive")mediaRecorder.current.stop();else{recordingStream.current?.getTracks().forEach(track=>track.stop());setRecording(false);setRecordingPaused(false);setWaveform(Array(36).fill(3));}};
  useEffect(()=>{if(!recording||recordingPaused)return;const timer=window.setInterval(()=>setRecordingSeconds(value=>value+1),1000);return()=>window.clearInterval(timer);},[recording,recordingPaused]);
  useEffect(()=>()=>{if(waveformFrame.current!==null)cancelAnimationFrame(waveformFrame.current);if(mediaRecorder.current&&mediaRecorder.current.state!=="inactive")mediaRecorder.current.stop();recordingStream.current?.getTracks().forEach(track=>track.stop());},[]);
  const shareLesson=async()=>{
    const url=window.location.href;
    const data={title:selected?.title||topicTitle,text:"Mathematics Clinic lesson: "+(selected?.title||topicTitle),url};
    try{if(navigator.share)await navigator.share(data);else{await navigator.clipboard.writeText(url);setMessage("Lesson link copied.");}}catch{/* Share sheet dismissed. */}
  };
  const toggleFullscreen=async()=>{
    const node=playerFrame.current;
    if(!node)return;
    try{if(document.fullscreenElement)await document.exitFullscreen();else{await node.requestFullscreen();if(me?.role==="student")await (screen as any).orientation?.lock?.("landscape");}}catch{setError("Full-screen mode is not available in this browser.");}
  };
  const selectedId=selected?.youtube_video_id||embedId(youtube);
  useEffect(()=>{
    if(!selectedId||selected?.video_url||!lessonPlayerMount.current)return;
    let active=true;let player:any=null;let clock:number|null=null;
    const isStudent=me?.role==="student";
    const introId=isStudent?embedId(selected?.intro_youtube_video_id||""):"";
    const outroId=isStudent?embedId(selected?.outro_youtube_video_id||""):"";
    const start=Math.max(0,Math.floor(Number(selected?.youtube_start_seconds)||0));
    const end=Math.max(0,Math.floor(Number(selected?.youtube_end_seconds)||0));
    const introEnd=Math.max(1,Math.floor(Number(selected?.intro_duration_seconds)||5));
    const outroEnd=Math.max(1,Math.floor(Number(selected?.outro_duration_seconds)||5));
    let phase:"intro"|"main"|"outro"=introId?"intro":"main";
    setLessonFinished(false);setPlayerCurrentSeconds(start);setPlayerDuration(0);
    const playSegment=(videoId:string,startSeconds:number,endSeconds:number)=>{
      if(!player)return;
      player.loadVideoById({videoId,startSeconds,endSeconds:endSeconds>startSeconds?endSeconds:undefined});
    };
    const finish=async()=>{
      setLessonFinished(true);
      try{await(screen as any).orientation?.lock?.("portrait");}catch{/* Keep the device's natural orientation. */}
    };
    const create=()=>{
      const YT=(window as any).YT;
      if(!active||!YT?.Player||!lessonPlayerMount.current)return;
      const initialId=introId||selectedId;
      const initialStart=introId?0:start;
      const initialEnd=introId?introEnd:end;
      player=new YT.Player(lessonPlayerMount.current,{
        videoId:initialId,
        playerVars:{autoplay:isStudent?1:0, ...(initialStart>0?{start:initialStart}:{}), ...(initialEnd>initialStart?{end:initialEnd}:{}), controls:1,fs:1,rel:0,playsinline:isStudent?0:1,enablejsapi:1,origin:window.location.origin},
        events:{
          onReady:(event:any)=>{
            if(!active)return;
            if(!isStudent&&start>0)event.target.seekTo(start,true);
            if(isStudent)event.target.playVideo();
          },
          onStateChange:(event:any)=>{
            if(event.data===YT.PlayerState.PLAYING){
              if(clock!==null)window.clearInterval(clock);
              clock=window.setInterval(()=>{if(!active||!player)return;setPlayerCurrentSeconds(Math.floor(player.getCurrentTime()||0));setPlayerDuration(Math.floor(player.getDuration()||0));},500);
            }else if(clock!==null){window.clearInterval(clock);clock=null;}
            if(event.data!==YT.PlayerState.ENDED||!isStudent||!active)return;
            if(phase==="intro"){
              phase="main";playSegment(selectedId,start,end);
            }else if(phase==="main"&&outroId){
              phase="outro";playSegment(outroId,0,outroEnd);
            }else{
              void finish();
            }
          }
        }
      });
      lessonYoutubePlayer.current=player;
    };
    const YT=(window as any).YT;
    if(YT?.Player)create();
    else{
      const prior=(window as any).onYouTubeIframeAPIReady;
      (window as any).onYouTubeIframeAPIReady=()=>{prior?.();create();};
      if(!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')){const script=document.createElement("script");script.src="https://www.youtube.com/iframe_api";script.async=true;document.head.appendChild(script);}
    }
    return()=>{active=false;if(clock!==null)window.clearInterval(clock);lessonYoutubePlayer.current=null;try{player?.destroy?.();}catch{/* Player may not have finished initialising. */}};
  },[me?.role,selected?.youtube_video_id,youtube,selected?.video_url,selected?.youtube_start_seconds,selected?.youtube_end_seconds,selected?.intro_youtube_video_id,selected?.outro_youtube_video_id,selected?.intro_duration_seconds,selected?.outro_duration_seconds]);

  return <section
    className="mt-4 space-y-3 rounded-xl border border-clinic border-t-4 border-t-black p-3"
    style={{touchAction:"pan-y"}}
    onPointerDown={event=>{event.stopPropagation();swipeStart.current={x:event.clientX,y:event.clientY};}}
    onPointerUp={event=>{
      event.stopPropagation();
      if(swipeStart.current){
        const dx=event.clientX-swipeStart.current.x;
        const dy=event.clientY-swipeStart.current.y;
        if(Math.abs(dx)>48&&Math.abs(dx)>Math.abs(dy))swipeUnit(dx<0?1:-1);
      }
      swipeStart.current=null;
    }}
    onPointerCancel={event=>{event.stopPropagation();swipeStart.current=null;}}
  >
    {!(me?.role==="student"&&selected)?<div><h4 className="font-bold">Lessons · {topicTitle}</h4><p className="text-xs text-muted">Each Introduction and numbered lesson has its own video, audio attachment and Try This classwork.</p></div>:null}
    {error?<p role="alert" className="text-sm text-miss">{error}</p>:null}{message?<p role="status" className="text-sm text-clinic">{message}</p>:null}
    {!selected?<><div className="mb-2 text-xs text-muted">{canEdit?"Press and hold an individual lesson to choose its audience.":"Lessons shown here are selected for your account type."}</div><div className="flex flex-col gap-0 rounded-lg border-y-4 border-black">
      {units.filter(x=>canEdit||x.is_published).map(unit=><button key={unit.id} onPointerDown={canEdit?()=>beginUnitAudienceHold(unit):undefined} onPointerUp={endUnitAudienceHold} onPointerLeave={endUnitAudienceHold} onContextMenu={canEdit?e=>{e.preventDefault();if(typeof navigator!=="undefined"&&"vibrate" in navigator)navigator.vibrate?.(55);openUnitAudience(unit);}:undefined} onClick={()=>{if(suppressUnitAudienceClick.current){suppressUnitAudienceClick.current=false;return;}edit(unit);}} className={"w-full border-b-2 border-slate-300 px-3 py-3 text-left text-sm "+"bg-card text-ink"}><span className="block font-bold">{watchCounts[unit.youtube_video_id||""]>0?<span className="mr-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-clinic px-1 text-[11px] text-white">1</span>:null}{unit.unit_type==="introduction"?"Introduction":"Lesson "+unit.lesson_number}</span>{unit.youtube_video_id&&watchCounts[unit.youtube_video_id]>0?<span className="mt-1 block text-xs text-clinic">Completed once</span>:null}</button>)}
      {canEdit?<button onClick={reset} className="w-full border-b-2 border-black border-dashed px-3 py-3 text-left text-sm font-semibold">+ Add lesson</button>:null}
    </div></>:<div className="space-y-3">
      <Btn tone="ghost" onClick={()=>setSelected(null)}>← Back to lessons</Btn>
      {me?.role!=="student"?<h5 className="text-lg font-extrabold">{selected.title}</h5>:null}
      {canEdit?<div className="rounded-xl border border-clinic/30 p-3"><div className="flex items-center justify-between gap-2"><div><p className="text-sm font-semibold">Go live from this lesson</p><p className="text-xs text-muted">Open the phone studio here without leaving the selected lesson.</p></div><Btn onClick={()=>setShowLiveStudio(v=>!v)}>{showLiveStudio?"Close live studio":"Open live studio"}</Btn></div>{showLiveStudio?<div className="mt-3"><PhoneLiveStudio isDirector={canEdit} lessonUnitId={selected?.id||""} recordingKey={topicId+":"+kind+":"+number} topicTitle={parentTopicTitle} subtopicTitle={topicTitle} initialCaption={caption} onRecordingReady={(file,thumbnail,autoTitle,autoCaption,localKey)=>{setVideoFile(file);setThumbnailFile(thumbnail);setRecordingDraftKey(localKey||"");setTitle(autoTitle||title);setCaption(autoCaption||caption);setContentKind("lesson");setMessage("Branded recording and automatic caption are ready. Review them, then upload.");}} /></div>:null}</div>:null}
      {selected&&!canEdit&&!selected.is_published?null:<div className="grid gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)]">
      <div className="space-y-3">
        {canEdit&&selected.source_video_path&&sourceVideoUrl?<LessonVideoPostEditor sourceUrl={sourceVideoUrl} onRenderedFile={file=>{setVideoFile(file);setMessage("Edited video copy is ready. Schedule it to replace the current YouTube lesson when the upload completes.");}}/>:null}
        {me?.role==="student"?<div ref={playerFrame} className="lesson-player-frame overflow-hidden rounded-xl border-2 border-clinic bg-black">
          {selectedId?<div ref={lessonPlayerMount} className="aspect-video w-full bg-black"/>:selected.video_url?<video className="aspect-video w-full bg-black" controls autoPlay playsInline src={selected.video_url} onEnded={async event=>{try{await(screen as any).orientation?.lock?.("portrait");}catch{/* Keep natural orientation. */}event.currentTarget.currentTime=0;void event.currentTarget.play();}}/>:<div className="flex aspect-video items-center justify-center text-sm text-white">Video will appear here when added.</div>}
        </div>:<>
          {audioPosition==="before"&&selected.audio_path&&audioUrl?<div className="rounded-xl border border-line bg-card p-3"><p className="mb-2 text-sm font-semibold">Audio attachment</p><audio controls preload="auto" className="w-full" src={audioUrl}/></div>:null}
          {(selected.classwork_content||selected.classwork_title)?<div className="rounded-xl border border-clinic/30 bg-card p-4"><p className="text-[10px] font-bold uppercase tracking-wide text-muted">Lesson content · read before watching</p><h5 className="mt-1 font-bold">{selected.classwork_title||"Lesson content"}</h5><p className="mt-2 whitespace-pre-wrap text-sm">{selected.classwork_content}</p></div>:null}
          <div ref={playerFrame} className="overflow-hidden rounded-xl border-2 border-clinic bg-black">
            {selectedId?<div ref={lessonPlayerMount} className="aspect-video max-h-[46vh] w-full bg-black"/>:selected.video_url?<video className="aspect-video max-h-[46vh] w-full bg-black" controls playsInline src={selected.video_url}/>:<div className="flex aspect-video max-h-[46vh] items-center justify-center text-sm text-white">Video will appear here when added.</div>}
          </div>
        </>}
        {canEdit&&selectedId?<section className="rounded-xl border border-clinic/40 bg-card p-3 space-y-3">
          <div><p className="text-sm font-bold">YouTube master video · segment settings</p><p className="mt-1 text-xs text-muted">Reuse the same long YouTube video in different lessons. Each lesson starts and ends at its own timestamp.</p><p className="mt-1 break-all text-xs text-clinic">Master video ID: {selectedId}</p></div>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-semibold">Start time (seconds)<input className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2" type="number" min="0" step="1" value={startSeconds} onChange={e=>setStartSeconds(Math.max(0,Number(e.target.value)||0))}/></label>
            <label className="text-xs font-semibold">End time (seconds, optional)<input className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2" type="number" min="0" step="1" value={endSeconds||""} onChange={e=>setEndSeconds(Math.max(0,Number(e.target.value)||0))} placeholder="End of video"/></label>
          </div>
          <div className="rounded-lg bg-mist p-2">
            <p className="text-xs font-semibold">Drag to find the exact point in the preview</p>
            <input className="mt-2 w-full accent-clinic" type="range" min="0" max={Math.max(1,playerDuration)} step="1" value={Math.min(playerCurrentSeconds,Math.max(1,playerDuration))} onChange={e=>{const seconds=Number(e.target.value);setPlayerCurrentSeconds(seconds);lessonYoutubePlayer.current?.seekTo?.(seconds,true);}} aria-label="Seek through master YouTube video"/>
            <p className="text-xs tabular-nums text-muted">Preview: {playerCurrentSeconds}s / {playerDuration||"—"}s</p>
            <div className="mt-2 flex flex-wrap gap-2"><Btn tone="ghost" onClick={()=>{setStartSeconds(playerCurrentSeconds);lessonYoutubePlayer.current?.seekTo?.(playerCurrentSeconds,true);}}>Use current position as start</Btn><Btn tone="ghost" onClick={()=>setEndSeconds(playerCurrentSeconds)}>Use current position as end</Btn><Btn onClick={()=>{lessonYoutubePlayer.current?.seekTo?.(startSeconds,true);lessonYoutubePlayer.current?.playVideo?.();}}>Preview from selected start</Btn></div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-semibold">Intro YouTube Short URL / ID<input className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2" value={introYoutubeId} onChange={e=>setIntroYoutubeId(e.target.value)} placeholder="Add when your intro Short is ready"/></label>
            <label className="text-xs font-semibold">Intro length (seconds)<input className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2" type="number" min="1" max="30" value={introDurationSeconds} onChange={e=>setIntroDurationSeconds(Math.min(30,Math.max(1,Number(e.target.value)||5)))}/></label>
            <label className="text-xs font-semibold">Outro YouTube Short URL / ID<input className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2" value={outroYoutubeId} onChange={e=>setOutroYoutubeId(e.target.value)} placeholder="Add when your outro Short is ready"/></label>
            <label className="text-xs font-semibold">Outro length (seconds)<input className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2" type="number" min="1" max="30" value={outroDurationSeconds} onChange={e=>setOutroDurationSeconds(Math.min(30,Math.max(1,Number(e.target.value)||5)))}/></label>
          </div>
          <p className="text-xs text-muted">The intro and outro are optional until you publish them. Save lesson changes to store these settings.</p>
        </section>:null}
        {me?.role==="student"&&lessonFinished?<Btn className="w-full" onClick={()=>{setLessonFinished(false);const intro=embedId(selected?.intro_youtube_video_id||"");const main=selectedId;const start=Math.max(0,Number(selected?.youtube_start_seconds)||0);const end=Math.max(0,Number(selected?.youtube_end_seconds)||0);if(intro){lessonYoutubePlayer.current?.loadVideoById?.({videoId:intro,startSeconds:0,endSeconds:Math.max(1,Number(selected?.intro_duration_seconds)||5)});}else{lessonYoutubePlayer.current?.loadVideoById?.({videoId:main,startSeconds:start,endSeconds:end>start?end:undefined});}}}>↻ Replay lesson</Btn>:null}
        {canEdit?<div className="rounded-xl border border-line bg-card p-3 space-y-2">
          <p className="text-sm font-bold">Audio attachment for this lesson</p>
          <label className="block text-xs text-muted">Position<select className="mt-1 w-full rounded-lg border border-line bg-card p-2 text-sm" value={audioPosition} onChange={e=>setAudioPosition(e.target.value as "before"|"after")}><option value="before">Play before the video</option><option value="after">Play after the video</option></select></label>
          <label className="block text-xs font-semibold">Choose audio file (MP3, M4A, WAV, OGG, AAC)<input className="mt-1 block w-full text-sm" type="file" accept="audio/*" onChange={e=>setAudio(e.target.files?.[0]||null)}/></label>
          {recording?<div className="rounded-xl border border-clinic/30 bg-mist p-3 space-y-3">
            <div className="flex items-center justify-between text-sm"><span className="font-semibold text-clinic">{recordingPaused?"Paused":"Recording · microphone level"}</span><span className="font-mono tabular-nums">{Math.floor(recordingSeconds/60).toString().padStart(2,"0")}:{(recordingSeconds%60).toString().padStart(2,"0")}</span></div>
            <div className="flex h-12 items-center justify-center gap-[3px]" role="img" aria-label="Live microphone waveform">{waveform.map((height,index)=><span key={index} className="w-1 rounded-full bg-clinic transition-[height] duration-75" style={{height:height+"px"}}/>)}</div>
            <div className="flex flex-wrap gap-2">{recordingPaused?<Btn tone="paper" onClick={continueVoiceNote}>Continue</Btn>:<Btn tone="paper" onClick={pauseVoiceNote}>Pause</Btn>}<Btn onClick={stopVoiceNote}>Mark recording</Btn><Btn tone="miss" onClick={cancelVoiceNote}>Cancel</Btn></div>
          </div>:<div className="flex flex-wrap gap-2"><Btn tone="paper" onClick={()=>void startVoiceNote()}>Record audio explanation</Btn>{audio?<Btn tone="miss" onClick={()=>setAudio(null)}>Cancel audio</Btn>:null}</div>}
          {audio?<p className="text-xs text-clinic">{audio.name} · ready to save with this lesson</p>:selected.audio_path?<p className="text-xs text-muted">An audio attachment is already saved to this lesson.</p>:<p className="text-xs text-muted">Attach an audio file or record an explanation. Mark keeps the recording; Cancel discards it.</p>}
        </div>:null}
        {canEdit?<div className="rounded-xl border-2 border-clinic bg-card p-3">
          <button type="button" onClick={()=>setShowAddMediaChoices(v=>!v)} className="flex min-h-16 w-full items-center justify-center gap-3 rounded-xl bg-clinic px-4 py-3 text-lg font-extrabold text-white shadow-lg">
            <span className="text-4xl leading-none">＋</span><span>{showAddMediaChoices?"Close video options":"Add video / lesson content"}</span>
          </button>
          {showAddMediaChoices?<div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
            <button type="button" onClick={()=>{setShowLessonEditor(true);setShowAddMediaChoices(false);window.setTimeout(()=>youtubeInputRef.current?.focus(),80);}} className="min-h-16 rounded-lg border-2 border-clinic bg-clinic/10 p-2 text-center text-xs font-bold">1. YouTube link</button>
            <button type="button" onClick={()=>{setShowLessonEditor(true);setShowAddMediaChoices(false);setShowLiveStudio(true);}} className="min-h-16 rounded-lg border-2 border-clinic bg-clinic/10 p-2 text-center text-xs font-bold">2. Record on phone</button>
            <button type="button" onClick={()=>{setShowLessonEditor(true);setShowAddMediaChoices(false);setShowLiveStudio(true);}} className="min-h-16 rounded-lg border-2 border-clinic bg-clinic/10 p-2 text-center text-xs font-bold">3. Go Live on phone</button>
            <button type="button" onClick={()=>{setShowLessonEditor(true);setShowAddMediaChoices(false);window.setTimeout(()=>videoPickerRef.current?.click(),80);}} className="min-h-16 rounded-lg border-2 border-clinic bg-clinic/10 p-2 text-center text-xs font-bold">4. Choose from phone</button>
            <button type="button" onClick={()=>{setShowAddMediaChoices(false);setShowObsLive(v=>!v);}} className="min-h-16 rounded-lg border-2 border-clinic bg-clinic/10 p-2 text-center text-xs font-bold">5. OBS Studio · Live inside this lesson</button>
          </div>:null}
          {showObsLive?<div className="mt-3"><LessonYoutubeLiveSession lessonUnitId={selected.id.startsWith("virtual:")?"":selected.id} targetKind="lesson" initialMode="obs" title={selected.title+" · "+topicTitle} caption={caption||("Mathematics Clinic · "+parentTopicTitle+" · "+topicTitle+" · "+selected.title)}/>{selected.id.startsWith("virtual:")?<p className="mt-2 text-xs text-miss">Save this lesson first to create its permanent lesson record. Then reopen OBS so the broadcast is locked to this exact unit.</p>:null}</div>:null}
        </div>:null}
        {me?.role==="student"?<>
          {audioPosition==="before"&&selected.audio_path&&audioUrl?<div className="rounded-xl border border-line bg-card p-3"><p className="mb-2 text-sm font-semibold">Audio attachment</p><audio controls preload="metadata" className="w-full" src={audioUrl}/></div>:null}
          {audioPosition==="after"&&selected.audio_path&&audioUrl?<div className="rounded-xl border border-line bg-card p-3"><p className="mb-2 text-sm font-semibold">Audio attachment</p><audio controls preload="metadata" className="w-full" src={audioUrl}/></div>:null}
          {selected.audio_path&&!audioUrl?<p className="text-xs text-muted">Loading audio attachment…</p>:null}
          {(selected.classwork_content||selected.classwork_title)?<div className="rounded-xl border border-clinic/30 bg-card p-4"><h5 className="font-bold">{selected.classwork_title||"Classwork"}</h5><p className="mt-2 whitespace-pre-wrap text-sm">{selected.classwork_content}</p></div>:null}
          <button type="button" className="w-full min-h-14 rounded-xl bg-clinic px-4 py-3 text-lg font-black uppercase tracking-wide text-white shadow-lg" onClick={()=>void toggleFullscreen()}>⛶ FULL SCREEN</button>
        </>:<div className="flex flex-wrap gap-2">
          <Btn tone="ghost" onClick={()=>void toggleFullscreen()}>Full screen</Btn>
          <Btn tone="ghost" onClick={()=>void shareLesson()}>Share lesson</Btn>
          {selectedId?<Btn onClick={()=>void (async()=>{try{
            if(!supabase)throw new Error("The lesson sequence service is unavailable.");
            const [topicResult,unitResult,levelResult]=await Promise.all([
              supabase.from("mc_lesson_topics").select("id,parent_topic_id,sort_order,is_published").eq("is_published",true).order("sort_order"),
              supabase.from("mc_lesson_units").select("id,topic_id,title,youtube_video_id,sort_order,lesson_number,unit_type,is_published,audience_roles,academic_levels").eq("is_published",true),
              supabase.from("mc_lesson_topic_levels").select("topic_id,academic_level").eq("academic_level",selectedLevel)
            ]);
            if(topicResult.error)throw topicResult.error;if(unitResult.error)throw unitResult.error;if(levelResult.error)throw levelResult.error;
            const topicRows=(topicResult.data||[]) as Array<{id:string;parent_topic_id:string|null;sort_order:number;is_published:boolean}>;
            const eligibleTopicIds=new Set((levelResult.data||[]).map((row:{topic_id:string})=>row.topic_id));
            const childrenByParent=new Map<string|null,typeof topicRows>();
            for(const topic of topicRows){const key=topic.parent_topic_id||null;childrenByParent.set(key,[...(childrenByParent.get(key)||[]),topic]);}
            const orderedTopicIds:string[]=[];
            const visit=(parent:string|null)=>{for(const child of childrenByParent.get(parent)||[]){orderedTopicIds.push(child.id);visit(child.id);}};
            visit(null);
            const role=me?.role==="lead"?"director":String(me?.role||"student");
            const orderedUnits=(unitResult.data||[]) as Array<{id:string;topic_id:string;title:string;youtube_video_id:string|null;sort_order:number;lesson_number:number|null;unit_type:string;is_published:boolean;audience_roles:string[]|null;academic_levels:number[]|null}>;
            const sequence=orderedTopicIds.filter(id=>canEdit||eligibleTopicIds.has(id)).flatMap(id=>orderedUnits.filter(unit=>unit.topic_id===id&&(canEdit||((unit.audience_roles||["student","parent","teacher"]).includes(role)&&(unit.academic_levels||[1,2,3]).includes(selectedLevel)))).sort((a,b)=>a.sort_order-b.sort_order||(a.lesson_number||0)-(b.lesson_number||0))).filter(unit=>Boolean(unit.youtube_video_id));
            const start=sequence.findIndex(unit=>unit.id===selected.id);
            const nextUnits=start>=0?sequence.slice(start):units.filter(unit=>(canEdit||unit.is_published)&&Boolean(unit.youtube_video_id)).map(unit=>({id:unit.id,title:unit.title,youtube_video_id:unit.youtube_video_id}));
            const queue=nextUnits.map(unit=>({youtubeId:unit.youtube_video_id!,title:unit.title}));
            if(!queue.length)throw new Error("There are no published videos in this learning sequence yet.");
            push({name:"video",youtubeId:selectedId,title:selected.title,queue});
          }catch(e){setError(e instanceof Error?e.message:"The lesson sequence could not be prepared.");}})()}>Play lessons in order</Btn>:null}
          {selectedId&&me?<Btn tone="ghost" onClick={()=>void (async()=>{try{const {data:auth}=await supabase!.auth.getUser();if(!auth.user)throw new Error("Please sign in again.");const {error}=await supabase!.from("mc_lesson_video_favourites").upsert({user_id:auth.user.id,youtube_video_id:selectedId,title:selected.title,content_type:selected.content_kind||"lesson",source_url:"https://www.youtube.com/watch?v="+selectedId,topic_id:topicId,subtopic_title:topicTitle},{onConflict:"user_id,youtube_video_id"});if(error)throw error;setMessage("Added to your Favourites.");}catch(e){setError(e instanceof Error?e.message:"Could not save this favourite.");}})()}>♡ Add to Favourites</Btn>:null}
        </div>}
        {me?.role!=="student"&&selected.caption?<div className="rounded-xl border border-line bg-card p-3"><p className="text-[10px] font-bold uppercase tracking-wide text-muted">{selected.content_kind==="classwork"?"Classwork caption":"Lesson caption"}</p><p className="mt-1 whitespace-pre-wrap text-sm">{selected.caption}</p></div>:null}
        {me?.role!=="student"&&audioPosition==="after"&&selected.audio_path&&audioUrl?<div className="rounded-xl border border-line bg-card p-3"><p className="mb-2 text-sm font-semibold">Audio attachment</p><audio controls preload="metadata" className="w-full" src={audioUrl}/></div>:null}
        {me?.role!=="student"&&selected.audio_path&&!audioUrl?<p className="text-xs text-muted">Loading secure audio attachment…</p>:null}
        {audio?<p className="rounded-lg bg-mist p-2 text-xs text-clinic">New voice note / audio attachment ready to save with this lesson.</p>:null}
      </div>
      {canEdit?<div className="flex flex-col items-end gap-3">
        <div className="w-full rounded-xl border border-line p-3">
          <LessonQuestionBankLinks lessonUnitId={selected.id.startsWith("virtual:")?"":selected.id} topicTitle={topicTitle} canEdit={canEdit} canUnlockSolutions={canUnlockSolutions}/>
        </div>
      </div>:null}
    </div>}</div>}
    {canEdit?<details className="rounded-lg border border-line p-3" open={showLessonEditor||!selected||!selected.id||selected.id.startsWith("virtual:")} onToggle={event=>{if(!(event.currentTarget as HTMLDetailsElement).open)setShowLessonEditor(false);}}>
      <summary className="cursor-pointer text-sm font-semibold">{selected?.id?"Edit selected lesson":"Create / edit lesson content"}</summary>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label className="text-xs text-muted">Content type<select className="mt-1 w-full rounded-lg border border-line bg-card p-2 text-sm" value={kind} onChange={e=>{const v=e.target.value as "introduction"|"lesson";setKind(v);if(v==="introduction"){setNumber("");setTitle("Introduction");}else{const n=String(Math.max(0,...units.map(x=>x.lesson_number||0))+1);setNumber(n);setTitle("Lesson "+n);}}}><option value="introduction">Introduction</option><option value="lesson">Numbered lesson</option></select></label>
        {kind==="lesson"?<label className="text-xs text-muted">Lesson number<input className="mt-1 w-full rounded-lg border border-line bg-card p-2 text-sm" type="number" min="1" value={number} onChange={e=>setNumber(e.target.value)}/></label>:null}
        <label className="text-xs text-muted sm:col-span-2">Display title<input className="mt-1 w-full rounded-lg border border-line bg-card p-2 text-sm" value={title} onChange={e=>setTitle(e.target.value)}/></label>
        <label className="text-xs text-muted sm:col-span-2">YouTube video URL or ID<input className="mt-1 w-full rounded-lg border border-line bg-card p-2 text-sm" value={youtube} onChange={e=>setYoutube(e.target.value)} placeholder="Paste the video already uploaded to your channel" ref={youtubeInputRef}/></label>
        <div className="sm:col-span-2 rounded-xl border border-clinic/30 p-3">
          <p className="text-sm font-semibold">Record directly from this lesson</p>
          <p className="mt-1 text-xs text-muted">Record offline with your phone camera and microphone. The recording stays on this screen until you upload it.</p>
          <div className="mt-2 flex flex-wrap gap-2"><Btn disabled={busy} onClick={()=>setShowLiveStudio(true)}>Open phone recording studio</Btn><label className="inline-flex min-h-10 items-center rounded-xl border border-line px-3 text-xs font-semibold">Choose video<input ref={videoPickerRef} className="sr-only" type="file" accept="video/*" onChange={e=>setVideoFile(e.target.files?.[0]||null)}/></label>{videoFile?<Btn tone="ghost" onClick={()=>setVideoFile(null)}>Remove video</Btn>:null}</div>
          {videoFile?<p className="mt-2 text-xs text-clinic">{videoFile.name} · {(videoFile.size/1048576).toFixed(1)} MB · ready to upload</p>:null}{thumbnailFile?<p className="mt-1 text-xs text-clinic">Automatic thumbnail generated and will be applied to the YouTube video.</p>:null}
        </div>
        <label className="text-xs text-muted sm:col-span-2">Video thumbnail (you can replace it later)<input className="mt-1 block w-full text-sm" type="file" accept="image/jpeg,image/png" onChange={e=>setThumbnailFile(e.target.files?.[0]||null)}/></label>{savedThumbnailUrl?<img src={savedThumbnailUrl} alt="Saved Mathematics Clinic video thumbnail" className="max-h-40 rounded-lg object-contain"/>:null}{thumbnailFile?<p className="text-xs text-clinic">New thumbnail selected: {thumbnailFile.name}</p>:null}<label className="text-xs text-muted sm:col-span-2">Caption (shown with the video)<textarea className="mt-1 min-h-24 w-full rounded-lg border border-line bg-card p-3 text-sm" value={caption} onChange={e=>setCaption(e.target.value)} placeholder="Write a caption or generate one with Gemini."/></label>
        <div className="sm:col-span-2"><Btn tone="ghost" disabled={geminiBusy||busy} onClick={()=>void generateCaption()}>{geminiBusy?"Gemini is writing…":"✨ Generate caption with Google Gemini"}</Btn></div>
        <div className="sm:col-span-2 rounded-xl border border-line p-3">
          <label className="mt-3 block text-xs text-muted">Content classification<select className="mt-1 w-full rounded-lg border border-line bg-card p-2 text-sm" value={contentKind} onChange={e=>setContentKind(e.target.value as "lesson"|"classwork")}><option value="lesson">Normal lesson</option><option value="classwork">Classwork</option></select></label>
        </div>
        <label className="text-xs text-muted sm:col-span-2">Or direct video URL<input className="mt-1 w-full rounded-lg border border-line bg-card p-2 text-sm" value={video} onChange={e=>setVideo(e.target.value)} placeholder="Optional MP4 URL"/></label>
        <label className="text-xs text-muted sm:col-span-2">Classwork heading<input className="mt-1 w-full rounded-lg border border-line bg-card p-2 text-sm" value={classworkTitle} onChange={e=>setClassworkTitle(e.target.value)}/></label>
        <label className="text-xs text-muted sm:col-span-2">Classwork / Try This<textarea className="mt-1 min-h-28 w-full rounded-lg border border-line bg-card p-3 text-sm" value={classwork} onChange={e=>setClasswork(e.target.value)} placeholder="Write the classwork questions and instructions for this lesson."/></label>
      </div>
      {videoFile?<div className="sm:col-span-2 rounded-xl border border-clinic/30 p-3">
          <p className="text-sm font-bold">Save recording and schedule automatic YouTube upload</p>
          <p className="mt-1 text-xs text-muted">The recording is transferred to private Mathematics Clinic storage first. The server then uploads it at the selected time, even when this page is closed. Keep this tab open only while the first storage transfer completes.</p>
          <label className="mt-2 block text-xs font-semibold">Upload date and time<input className="mt-1 w-full rounded-lg border border-line bg-card p-2 text-sm" type="datetime-local" value={scheduledAt} min={localDateTimeValue(new Date())} onChange={e=>setScheduledAt(e.target.value)}/></label>
          {draftUploadProgress>0&&draftUploadProgress<100?<div className="mt-2"><div className="h-2 overflow-hidden rounded bg-mist"><div className="h-full bg-clinic" style={{width:draftUploadProgress+"%"}}/></div><p className="mt-1 text-xs">{draftUploadProgress}% transferred to secure storage</p></div>:null}
          <div className="mt-2 flex flex-wrap gap-2"><Btn disabled={busy} onClick={()=>void saveAndScheduleVideo(true)}>Save as private draft</Btn><Btn disabled={busy} onClick={()=>void saveAndScheduleVideo(false)}>{busy?"Saving recording…":"Save & schedule upload"}</Btn></div>
        </div>:null}
        {uploadJobId?<div className="sm:col-span-2 rounded-xl border border-line p-3"><p className="text-sm font-semibold">YouTube upload status · {uploadJobStatus||"queued"}</p><div className="mt-2 h-2 overflow-hidden rounded bg-mist"><div className="h-full bg-clinic" style={{width:uploadJobProgress+"%"}}/></div><p className="mt-1 text-xs">{uploadJobProgress}% complete</p>{uploadJobError?<p className="mt-2 text-xs text-miss">{uploadJobError}</p>:null}{uploadJobStatus==="draft"?<><label className="mt-2 block text-xs font-semibold">Choose upload date and time<input className="mt-1 w-full rounded-lg border border-line bg-card p-2 text-sm" type="datetime-local" value={scheduledAt} min={localDateTimeValue(new Date())} onChange={e=>setScheduledAt(e.target.value)}/></label><Btn disabled={busy} onClick={()=>void scheduleSavedDraft()}>Schedule this saved draft</Btn></>:null}{uploadJobStatus==="queued"?<><label className="mt-2 block text-xs font-semibold">Scheduled upload time<input className="mt-1 w-full rounded-lg border border-line bg-card p-2 text-sm" type="datetime-local" value={scheduledAt} min={localDateTimeValue(new Date())} onChange={e=>setScheduledAt(e.target.value)}/></label><Btn disabled={busy} onClick={()=>void rescheduleSavedUpload()}>Update upload time</Btn></>:null}{uploadJobStatus==="failed"?<Btn disabled={busy} onClick={()=>void retryFailedUpload()}>Retry failed YouTube upload</Btn>:null}</div>:null}
        <div className="mt-3 flex flex-wrap gap-2"><Btn disabled={busy} onClick={()=>void save()}>{busy?"Saving…":videoFile?"Save & upload now":"Save lesson"}</Btn>{selected?.id&&!selected.id.startsWith("virtual:")?<><Btn tone="ghost" disabled={busy} onClick={()=>void publish(selected)}>{selected.is_published?"Unpublish":"Publish"}</Btn><Btn tone="miss" disabled={busy} onClick={()=>void remove(selected)}>Delete</Btn></>:null}</div>
    </details>:null}
    {unitAudienceTarget&&canEdit?<div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true"><div className="w-full max-w-sm rounded-2xl border border-line bg-card p-4 shadow-xl"><div className="flex items-center justify-between gap-2"><div><p className="text-xs text-muted">Visibility settings</p><h3 className="font-semibold">{unitAudienceTarget.title}</h3></div><button type="button" className="rounded-full px-3 py-1 text-xl" onClick={()=>{setUnitAudienceTarget(null);suppressUnitAudienceClick.current=false;}}>×</button></div><p className="mt-2 text-sm text-muted">Only the checked groups will see this individual lesson.</p><div className="mt-3 space-y-2">{([{value:"level_1",label:"Level 1"},{value:"level_2",label:"Level 2"},{value:"level_3",label:"Level 3"},{value:"teacher",label:"Teacher"},{value:"parent",label:"Parent"}]).map(option=><label key={option.value} className="flex items-center gap-3 rounded-lg border border-line p-3 text-sm"><input type="checkbox" checked={unitAudienceSelection.includes(option.value)} onChange={e=>setUnitAudienceSelection(current=>e.target.checked?[...current,option.value]:current.filter(x=>x!==option.value))}/>{option.label}</label>)}</div><div className="mt-3 flex gap-2"><Btn className="flex-1" disabled={busy} onClick={()=>void saveUnitAudience()}>{busy?"Saving…":"Save audience"}</Btn><Btn tone="ghost" onClick={()=>{setUnitAudienceTarget(null);suppressUnitAudienceClick.current=false;}}>Cancel</Btn></div></div></div>:null}
  </section>;
}
