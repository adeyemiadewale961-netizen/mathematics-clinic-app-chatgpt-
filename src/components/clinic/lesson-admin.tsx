import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/auth/supabase-client";
import { Btn, Card, Field } from "@/components/clinic/chrome";
import { loadDirectorYoutubeVideos, type DirectorYoutubeVideo } from "@/lib/clinic/youtube";
import { SSS3_MATHEMATICS_CURRICULUM } from "@/lib/clinic/sss3-mathematics-curriculum";
import { DirectorLessonUnitStudio } from "@/components/clinic/lesson-unit-studio";
import { PhoneLiveStudio } from "@/components/clinic/phone-live-studio";
import { LessonYoutubeLiveSession } from "@/components/clinic/lesson-youtube-live-session";
import { PictureVideoComposer } from "@/components/clinic/picture-video-composer";

type Topic = { id: string; title: string; description?: string | null; parent_topic_id: string | null; sort_order: number; is_published: boolean; academic_levels:number[]; audience_roles:string[] };
type LessonVideo = { id: string; youtube_video_id: string; title: string; is_published: boolean };
type Channel = { id: string; title: string; handle: string; thumbnail: string | null };
type VideoManager = { user_id: string; display_name: string; role: string; is_assigned: boolean };
const COUNSELING_TOPICS = [{ key: "academics", label: "ACADEMICS" }, { key: "morals", label: "MORALS" }, { key: "school_life", label: "SCHOOL LIFE" }, { key: "home_life", label: "HOME LIFE" }, { key: "street_life", label: "STREET LIFE" }];
const AUDIENCES = [{ value: "student", label: "Students" }, { value: "student-teacher", label: "Student–Teacher" }, { value: "teacher", label: "Teachers" }, { value: "parent", label: "Parents" }, { value: "pta", label: "Parent–Teacher" }];
const youtubeId = (value: string) => {
  const raw = value.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return raw;
  return raw.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([A-Za-z0-9_-]{11})/)?.[1] || "";
};
const publishedDate = (value: string | null) => value ? new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "Date unavailable";


type LessonUnitUpload={id:string;title:string;unit_type:"introduction"|"lesson";lesson_number:number|null;topic_id:string;youtube_video_id:string|null};
type LessonUploadJob={id:string;title:string;status:string;target_kind:string;counseling_video_id:string|null;progress_percent:number;youtube_video_id:string|null;last_error:string|null;scheduled_at:string;drive_file_name:string|null;drive_uploaded_bytes:number;drive_file_id:string|null;total_bytes:number;original_file_name:string|null};
function LessonVideoDriveUploader({mode="academic",audienceRole="student"}:{mode?:"academic"|"counseling";audienceRole?:"student"|"parent"|"teacher"}){
  const [units,setUnits]=useState<LessonUnitUpload[]>([]);
  const [jobs,setJobs]=useState<LessonUploadJob[]>([]);
  const [unitId,setUnitId]=useState("");
  const [targetKind,setTargetKind]=useState<"lesson"|"counseling">(mode==="counseling"?"counseling":"lesson");
  const [counselingTopics,setCounselingTopics]=useState<string[]>([]);
  const [counselingAudienceRoles,setCounselingAudienceRoles]=useState<string[]>([audienceRole]);
  const [title,setTitle]=useState("");
  const [caption,setCaption]=useState("");
  const [captionSuggestion,setCaptionSuggestion]=useState("");
  const [captionAiBusy,setCaptionAiBusy]=useState(false);
  const [file,setFile]=useState<File|null>(null);
  const [sourceChoice,setSourceChoice]=useState<"link"|"record"|"live"|"phone"|"obs"|"picture"|null>(null);
  const [sourcePickerOpen,setSourcePickerOpen]=useState(false);
  const [pastedUrl,setPastedUrl]=useState("");
  const [scheduledAt,setScheduledAt]=useState("");
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [progress,setProgress]=useState(0);
  const [activeJob,setActiveJob]=useState("");
  const [jobFilter,setJobFilter]=useState<"pending"|"completed"|"failed">("pending");
  const refresh=useCallback(async()=>{
    if(!supabase)return;
    const [unitResult,jobResult]=await Promise.all([
      supabase.from("mc_lesson_units").select("id,title,unit_type,lesson_number,topic_id,youtube_video_id").order("sort_order"),
      supabase.from("mc_lesson_video_upload_jobs").select("id,title,status,target_kind,counseling_video_id,progress_percent,youtube_video_id,last_error,scheduled_at,drive_file_name,drive_uploaded_bytes,drive_file_id,total_bytes,original_file_name").order("created_at",{ascending:false}).limit(20)
    ]);
    if(unitResult.error)throw unitResult.error;if(jobResult.error)throw jobResult.error;
    setUnits((unitResult.data??[]) as LessonUnitUpload[]);
    setJobs((jobResult.data??[]) as LessonUploadJob[]);
  },[]);
  useEffect(()=>{void refresh().catch(e=>setNotice(e.message||"Lesson upload queue could not load."));},[refresh]);
  useEffect(()=>{
    if(!busy)return;
    const timer=window.setInterval(()=>{void refresh().catch(()=>undefined);},5000);
    return()=>window.clearInterval(timer);
  },[busy,refresh]);
  const transfer=async(jobId:string,initialOffset:number,selectedFile:File)=>{
    if(!supabase)throw new Error("Secure Mathematics Clinic connection is unavailable.");
    let offset=initialOffset;
    const chunkSize=4*1024*1024;
    while(offset<selectedFile.size){
      const chunk=selectedFile.slice(offset,Math.min(offset+chunkSize,selectedFile.size));
      const form=new FormData();form.set("action","upload_lesson_video_chunk");form.set("job_id",jobId);form.set("offset",String(offset));form.set("total",String(selectedFile.size));form.set("file",chunk,selectedFile.name);
      const {data,error}=await supabase.functions.invoke("clinic-drive-media",{body:form});
      if(error)throw new Error(error.message||"Google Drive upload was interrupted.");
      if(data?.error){if(Number.isSafeInteger(data.next_offset))offset=Number(data.next_offset);throw new Error(String(data.error));}
      offset=Number(data?.next_offset??selectedFile.size);
      setProgress(Math.min(100,Math.round(offset/selectedFile.size*100)));
    }
    await refresh();
    setNotice("Video safely staged in Google Drive. The scheduled YouTube worker will transfer it and remove the temporary Drive copy only after successful lesson linking.");
  };
  const savePastedLink=async()=>{
    if(!supabase||(targetKind==="lesson"&&!unitId)||(targetKind==="counseling"&&!counselingTopics.length))return;
    const id=youtubeId(pastedUrl);if(!id){setNotice("Paste a valid YouTube video URL.");return;}
    setBusy(true);setNotice("");
    try{
      if(targetKind==="lesson"){
        const {error}=await supabase.from("mc_lesson_units").update({youtube_video_id:id,video_url:"https://www.youtube.com/watch?v="+id}).eq("id",unitId);if(error)throw error;
      }else{
        const {data:auth}=await supabase.auth.getUser();if(!auth.user)throw new Error("Sign in again before adding a Counseling video.");
        const {data:existing,error:existingError}=await supabase.from("mc_lesson_videos").select("id").eq("youtube_video_id",id).maybeSingle();if(existingError)throw existingError;
        let videoId=existing?.id;
        if(!videoId){const {data:created,error}=await supabase.from("mc_lesson_videos").insert({youtube_video_id:id,title:title.trim()||"Mathematics Clinic Counseling video",description:caption,created_by:auth.user.id,updated_by:auth.user.id,is_published:false}).select("id").single();if(error)throw error;videoId=created.id;}
        const rows=counselingTopics.flatMap(topic_key=>counselingAudienceRoles.map(audience_role=>({video_id:videoId,topic_key,audience_role})));
        const {error:linkError}=await supabase.from("mc_counseling_video_topics").upsert(rows,{onConflict:"video_id,topic_key,audience_role"});if(linkError)throw linkError;
      }
      setPastedUrl("");await refresh();setNotice(targetKind==="lesson"?"YouTube lesson link saved.":"Counseling YouTube video linked to the selected categories.");
    }catch(e){setNotice(e instanceof Error?e.message:"The YouTube link could not be saved.");}
    finally{setBusy(false);}
  };
  const improveVideoCaption=async()=>{
    if(!supabase)return;setCaptionAiBusy(true);setNotice("");
    try{
      const context=targetKind==="counseling"?COUNSELING_TOPICS.filter(topic=>counselingTopics.includes(topic.key)).map(topic=>topic.label).join(", "):(units.find(unit=>unit.id===unitId)?.title??"Mathematics lesson");
      const {data,error}=await supabase.functions.invoke("clinic-gemini",{body:{systemInstruction:"You are an educational video editor for Mathematics Clinic. Improve the supplied video caption without inventing facts. Keep it clear, professional, engaging, concise, and suitable for students and parents. Preserve the actual topic and question. Return only the improved caption.",prompt:"Video title: "+title+"\nVideo destination: "+targetKind+"\nTopic context: "+context+"\nExisting caption: "+(caption||"No caption provided.")+"\nWrite a better caption and include Mathematics Clinic naturally."}});
      if(error)throw error;if(data?.error)throw new Error(String(data.error));const suggestion=String(data?.text??"").trim();if(!suggestion)throw new Error("AI returned an empty caption.");setCaptionSuggestion(suggestion);
    }catch(e){setNotice(e instanceof Error?e.message:"AI could not improve this video caption.");}
    finally{setCaptionAiBusy(false);}
  };
  const begin=async()=>{
    if(!supabase||!file||(targetKind==="lesson"&&!unitId)||(targetKind==="counseling"&&(!counselingTopics.length||!counselingAudienceRoles.length))||title.trim().length<3){setNotice("Choose the video target, required lesson or Counseling categories, a video file and a title.");return;}
    setBusy(true);setProgress(0);setNotice("Creating a temporary Google Drive upload…");
    try{
      const form=new FormData();form.set("action","start_lesson_video_upload");form.set("target_kind",targetKind);form.set("lesson_unit_id",unitId);form.set("counseling_topic_keys",counselingTopics.join(","));form.set("counseling_audience_roles",counselingAudienceRoles.join(","));form.set("title",title.trim());form.set("caption",caption);form.set("mime_type",file.type||"video/mp4");form.set("total_bytes",String(file.size));form.set("original_file_name",file.name);form.set("tags","Mathematics Clinic, Mathematics, Lesson");
      if(scheduledAt)form.set("scheduled_at",new Date(scheduledAt).toISOString());
      const {data,error}=await supabase.functions.invoke("clinic-drive-media",{body:form});
      if(error)throw new Error(error.message||"Google Drive could not start the upload.");
      if(data?.error)throw new Error(String(data.error));
      setActiveJob(String(data.job_id));
      await transfer(String(data.job_id),0,file);
      setFile(null);setTitle("");setCaption("");
    }catch(e){await refresh().catch(()=>undefined);setNotice(e instanceof Error?e.message:"Lesson video staging failed. The temporary Drive upload remains available for retry.");}
    finally{setBusy(false);}
  };
  const retryJob=async(job:LessonUploadJob)=>{
    if(!supabase||!job.drive_file_id)return;
    setBusy(true);setNotice("Re-queuing the retained Google Drive lesson video…");
    try{
      const form=new FormData();form.set("action","retry_lesson_video_youtube_upload");form.set("job_id",job.id);
      const {data,error}=await supabase.functions.invoke("clinic-drive-media",{body:form});
      if(error)throw new Error(error.message||"The retained Drive video could not be re-queued.");
      if(data?.error)throw new Error(String(data.error));
      await refresh();setNotice("The retained Drive video has been re-queued for YouTube.");
    }catch(e){setNotice(e instanceof Error?e.message:"The lesson upload could not be re-queued.");}
    finally{setBusy(false);}
  };
  const resume=async(job:LessonUploadJob)=>{
    if(!file){setNotice("Select the same original video file to resume this Drive upload.");return;}
    if(file.size!==Number(job.total_bytes)||file.name!==job.original_file_name){setNotice("Choose the exact same original video file and filename to resume this upload.");return;}
    setBusy(true);setActiveJob(job.id);setNotice("Resuming the saved Google Drive upload…");
    try{await transfer(job.id,Number(job.drive_uploaded_bytes)||0,file);}
    catch(e){await refresh().catch(()=>undefined);setNotice(e instanceof Error?e.message:"Drive upload could not resume.");}
    finally{setBusy(false);}
  };
  const available=units.filter(unit=>!unit.youtube_video_id);
  const visibleJobs=jobs.filter(job=>jobFilter==="pending"?["queued","uploading","staging"].includes(job.status):job.status===jobFilter);
  return <Card>
    <h4 className="font-semibold">Lesson & Counseling video studio · Google Drive to YouTube</h4>
    <p className="mt-1 text-xs text-muted">Academic and Counseling videos use the same private Google Drive staging queue. Supabase stores upload metadata only. The temporary Drive copy is deleted only after YouTube confirms upload and the target link is saved.</p>
    {mode==="academic"?<label className="mt-3 block text-xs font-semibold">Video destination<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={targetKind} onChange={e=>{setTargetKind(e.target.value as "lesson"|"counseling");setUnitId("");setFile(null);setSourceChoice(null);setSourcePickerOpen(false);}}><option value="lesson">Academic lesson</option><option value="counseling">Counseling video</option></select></label>:<p className="mt-3 rounded-lg bg-mist p-3 text-sm font-semibold">Counselling audience: {audienceRole}</p>}
    {targetKind === "lesson" ? (
      <label className="mt-3 block text-xs font-semibold">
        Lesson unit
        <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={unitId} onChange={(event) => setUnitId(event.target.value)}>
          <option value="">Choose an empty lesson</option>
          {available.map((unit) => (
            <option key={unit.id} value={unit.id}>
              {unit.title} · {unit.unit_type === "introduction" ? "Introduction" : "Lesson " + unit.lesson_number}
            </option>
          ))}
        </select>
      </label>
    ) : (
      <section className="mt-3 rounded-xl border border-line p-3">
        <b className="text-sm">Counseling categories</b>
        {COUNSELING_TOPICS.map((topic) => (
          <label key={topic.key} className="flex items-center gap-2 py-1 text-sm">
            <input
              type="checkbox"
              checked={counselingTopics.includes(topic.key)}
              onChange={(event) => setCounselingTopics((current) => event.target.checked ? [...current, topic.key] : current.filter((item) => item !== topic.key))}
            />
            {topic.label}
          </label>
        ))}
        {mode === "academic" ? (
          <div>
            <b className="mt-2 block text-sm">Show to</b>
            {(["student", "parent", "teacher"] as const).map((role) => (
              <label key={role} className="mr-3 inline-flex items-center gap-1 py-1 text-xs">
                <input
                  type="checkbox"
                  checked={counselingAudienceRoles.includes(role)}
                  onChange={(event) => setCounselingAudienceRoles((current) => event.target.checked ? [...current, role] : current.filter((item) => item !== role))}
                />
                {role}
              </label>
            ))}
          </div>
        ) : null}
      </section>
    )}
    <label className="mt-2 block text-xs font-semibold">Video title<input className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={title} onChange={e=>setTitle(e.target.value)} placeholder="Lesson title"/></label>
    <label className="mt-2 block text-xs font-semibold">Description / caption<textarea className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm" rows={2} value={caption} onChange={e=>setCaption(e.target.value)} placeholder="Optional lesson description"/></label>
    <div className="mt-2"><Btn tone="ghost" disabled={captionAiBusy} onClick={()=>void improveVideoCaption()}>{captionAiBusy?"Improving caption…":"Ask AI to improve caption"}</Btn>{captionSuggestion?<div className="mt-2 rounded-xl border border-clinic p-3"><p className="text-xs font-semibold text-clinic">AI SUGGESTION · NOT APPLIED</p><p className="mt-2 text-sm">{captionSuggestion}</p><Btn className="mt-2" onClick={()=>{setCaption(captionSuggestion);setCaptionSuggestion("");}}>Use this caption</Btn><Btn className="mt-2 ml-2" tone="ghost" onClick={()=>setCaptionSuggestion("")}>Discard</Btn></div>:null}</div>
    <div className="mt-4 rounded-2xl border border-line p-3">
      <div className="flex items-center justify-between"><h5 className="font-semibold">{targetKind==="counseling"?"Counseling video or live session":"Lesson video or live session"}</h5><button type="button" aria-label="Add video source" onClick={()=>setSourcePickerOpen(value=>!value)} className="grid h-10 w-10 place-items-center rounded-full border border-clinic text-xl font-bold text-clinic">{sourcePickerOpen?"×":"＋"}</button></div>
      <p className="mt-1 text-xs text-muted">Choose how to add the video. The selected content stays attached to its destination.</p>
      {!sourceChoice&&!file?<div className="mt-3 rounded-xl border border-dashed border-line bg-mist p-5 text-center text-sm text-muted">No video selected yet. Press ＋ to choose a source.</div>:null}
      {sourcePickerOpen?<div className="mt-3 grid grid-cols-2 gap-2">{([["link","Paste YouTube link"],["record","Record with phone"],["live","Go Live with phone"],["phone","Choose from phone"],["obs","Go Live with OBS"],["picture","Picture Video"]] as const).map(([key,label])=><button key={key} type="button" onClick={()=>{setSourceChoice(key);setSourcePickerOpen(false);}} className={`rounded-xl border px-3 py-3 text-sm font-semibold ${sourceChoice===key?"border-clinic bg-clinic/10 text-clinic":"border-line"}`}>{label}</button>)}</div>:null}
      {sourceChoice==="link"?<div className="mt-3 space-y-2"><input className="min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={pastedUrl} onChange={e=>setPastedUrl(e.target.value)} placeholder="Paste YouTube video URL"/><Btn className="w-full" disabled={busy||(targetKind==="lesson"&&!unitId)||(targetKind==="counseling"&&!counselingTopics.length)||!pastedUrl.trim()} onClick={()=>void savePastedLink()}>Save video link</Btn></div>:null}
      {sourceChoice==="record"?<div className="mt-3"><PhoneLiveStudio isDirector lessonUnitId={unitId} recordingKey={targetKind+"-"+(unitId||counselingTopics.join("-"))} initialCaption={caption} onRecordingReady={(recorded,_thumbnail,autoTitle,autoCaption)=>{setFile(recorded);setTitle(autoTitle||title||"Mathematics Clinic lesson");setCaption(autoCaption||caption);setSourceChoice("phone");setNotice("Phone recording is ready. Stage it to private Google Drive, then the YouTube worker will upload it.");}}/></div>:null}
      {sourceChoice==="picture"?<PictureVideoComposer title={title||"Mathematics Clinic counselling interview"} caption={caption} onReady={(ready,readyCaption)=>{setFile(ready);if(readyCaption)setCaption(readyCaption);setNotice("Picture video is ready. Confirm its title, caption and YouTube schedule, then stage it.");}}/>:null}
      {sourceChoice==="phone"?<label className="mt-3 block rounded-xl border border-dashed border-clinic p-3 text-sm font-semibold">＋ Choose a video from this phone<input className="mt-2 block w-full text-sm" type="file" accept="video/*" disabled={busy} onChange={e=>setFile(e.target.files?.[0]??null)}/></label>:null}
      {sourceChoice==="live"||sourceChoice==="obs"?<div className="mt-3"><LessonYoutubeLiveSession lessonUnitId={unitId} targetKind={targetKind} counselingTopicKeys={counselingTopics} initialMode={sourceChoice==="obs"?"obs":"phone"} title={title} caption={caption}/></div>:null}
      {file?<p className="mt-2 text-xs text-muted">{file.name} · {(file.size/1048576).toFixed(1)} MB</p>:null}
    </div>
    <label className="mt-2 block text-xs font-semibold">YouTube upload time (Nigeria time; leave blank for now)<input className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" type="datetime-local" value={scheduledAt} onChange={e=>setScheduledAt(e.target.value)}/></label>
    <Btn className="mt-3 w-full" disabled={busy||!file||(targetKind==="lesson"&&!unitId)||(targetKind==="counseling"&&!counselingTopics.length)||title.trim().length<3} onClick={()=>void begin()}>{busy?"Uploading to temporary Google Drive…":"Stage video in private Google Drive & queue YouTube upload"}</Btn>
    {busy?<div className="mt-2 h-2 overflow-hidden rounded-full bg-mist"><div className="h-full bg-clinic" style={{width:progress+"%"}}/></div>:null}
    {notice?<p role="status" className="mt-2 rounded-lg bg-mist p-2 text-xs">{notice}</p>:null}
    <div className="mt-4 space-y-2"><div className="flex items-center justify-between"><h5 className="text-sm font-semibold">Upload notification centre</h5><Btn tone="ghost" disabled={busy} onClick={()=>void refresh()}>Refresh</Btn></div>
      <div className="grid grid-cols-3 gap-1">{([{value:"pending",label:"Pending"},{value:"completed",label:"Successful"},{value:"failed",label:"Failed"}] as const).map(tab=><button key={tab.value} type="button" onClick={()=>setJobFilter(tab.value)} className={"rounded-lg border px-2 py-2 text-xs font-semibold "+(jobFilter===tab.value?"border-clinic bg-clinic/10":"border-line")}>{tab.label} ({jobs.filter(job=>tab.value==="pending"?["queued","uploading","staging"].includes(job.status):job.status===tab.value).length})</button>)}</div>
      {visibleJobs.map(job=><div key={job.id} className="rounded-lg border border-line p-2"><div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold">{job.target_kind==="counseling"?"Counseling · ":"Lesson · "}{job.title}</span><span className="text-xs">{job.status}</span></div><p className="text-xs text-muted">{job.progress_percent}% · {job.youtube_video_id?"YouTube ID: "+job.youtube_video_id:job.last_error||job.drive_file_name||"Waiting for worker"}</p>{job.status==="staging"?<Btn className="mt-2" tone="ghost" disabled={busy||!file} onClick={()=>void resume(job)}>Resume Drive upload</Btn>:null}{job.status==="failed"&&job.drive_file_id?<Btn className="mt-2" tone="ghost" disabled={busy} onClick={()=>void retryJob(job)}>Retry YouTube upload from Drive</Btn>:null}</div>)}
      {!visibleJobs.length?<p className="text-xs text-muted">No {jobFilter==="pending"?"pending":jobFilter==="completed"?"successful":"failed"} lesson uploads.</p>:null}
    </div>
  </Card>;
}

export function DirectorLessonAdmin() {
  const [topics, setTopics] = useState<Topic[]>([]);
  const [videos, setVideos] = useState<LessonVideo[]>([]);
  const [topicTitle, setTopicTitle] = useState("");
  const [topicDefinitions, setTopicDefinitions] = useState<Record<string,string>>({});
  const [topicTitles, setTopicTitles] = useState<Record<string,string>>({});
  const [topicDescription, setTopicDescription] = useState("");
  const [parentTopicId, setParentTopicId] = useState("");
  const [levels, setLevels] = useState<number[]>([1]);
  const [videoTitle, setVideoTitle] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [videoTopics, setVideoTopics] = useState<string[]>([]);
  const [counselingTopics, setCounselingTopics] = useState<string[]>([]);
  const [audiences, setAudiences] = useState<string[]>(["student"]);
  const [channel, setChannel] = useState<Channel | null>(null);
  const [channelVideos, setChannelVideos] = useState<DirectorYoutubeVideo[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [selectedVideo, setSelectedVideo] = useState<DirectorYoutubeVideo | null>(null);
  const [channelBusy, setChannelBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isDirector, setIsDirector] = useState(false);
  const [videoManagers, setVideoManagers] = useState<VideoManager[]>([]);
  const [managerBusy, setManagerBusy] = useState(false);
  const [lessonRewardsEnabled,setLessonRewardsEnabled]=useState(true);
  const [lessonCoinsAt80,setLessonCoinsAt80]=useState("4");
  const [lessonPointsAt100,setLessonPointsAt100]=useState("10");
  const [lessonRewardBusy,setLessonRewardBusy]=useState(false);

  const refresh = useCallback(async () => {
    if (!supabase) return;
    const [topicResult, videoResult] = await Promise.all([
      supabase.from("mc_lesson_topics").select("id,title,description,parent_topic_id,sort_order,is_published,academic_levels,audience_roles").order("title"),
      supabase.from("mc_lesson_videos").select("id,youtube_video_id,title,is_published").order("created_at", { ascending: false }),
    ]);
    if (topicResult.error) throw topicResult.error;
    if (videoResult.error) throw videoResult.error;
    setTopics((topicResult.data || []) as Topic[]);
    setVideos((videoResult.data || []) as LessonVideo[]);
  }, []);

  const loadChannel = useCallback(async (pageToken?: string, append = false) => {
    setChannelBusy(true); setError("");
    try {
      const library = await loadDirectorYoutubeVideos(pageToken);
      setChannel(library.channel);
      setChannelVideos((current) => append ? [...current, ...library.videos] : library.videos);
      setNextPageToken(library.next_page_token);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The YouTube channel library could not be loaded.");
    } finally { setChannelBusy(false); }
  }, []);

  useEffect(() => { void refresh().catch((e) => setError(e.message || "Curriculum could not be loaded.")); }, [refresh]);
  const refreshVideoManagers = useCallback(async () => {
    if (!supabase) return;
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return;
    const { data: roles, error: roleError } = await supabase.from("user_roles").select("role").eq("user_id", auth.user.id);
    if (roleError) throw roleError;
    const director = (roles ?? []).some((row: {role:string}) => row.role === "director");
    setIsDirector(director);
    if (!director) return;
    const { data, error } = await supabase.rpc("mc_list_lesson_video_admins");
    if (error) throw error;
    setVideoManagers((data ?? []) as VideoManager[]);
  }, []);
  useEffect(() => {
    void refreshVideoManagers().catch((e) => setError(e.message || "Administrator assignments could not be loaded."));
  }, [refreshVideoManagers]);
  useEffect(()=>{
    if(!isDirector||!supabase)return;
    let active=true;
    void supabase.rpc("mc_get_lesson_completion_reward_settings").then(({data,error})=>{
      if(!active)return;
      if(error){setError(error.message);return;}
      if(data){setLessonRewardsEnabled(Boolean(data.rewards_enabled));setLessonCoinsAt80(String(data.coins_at_80??4));setLessonPointsAt100(String(data.points_at_100??10));}
    });
    return()=>{active=false;};
  },[isDirector]);

  const saveLessonRewards=async()=>{
    if(!supabase)return;
    const coins=Number(lessonCoinsAt80),points=Number(lessonPointsAt100);
    if(!Number.isInteger(coins)||coins<0||coins>10000||!Number.isInteger(points)||points<0||points>100000){setError("Enter valid whole-number lesson rewards.");return;}
    setLessonRewardBusy(true);setError("");setNotice("");
    try{
      const {data,error}=await supabase.rpc("mc_director_update_lesson_completion_rewards",{p_enabled:lessonRewardsEnabled,p_coins_at_80:coins,p_points_at_100:points});
      if(error)throw error;
      setLessonCoinsAt80(String(data?.coins_at_80??coins));setLessonPointsAt100(String(data?.points_at_100??points));
      setNotice("Lesson completion rewards saved securely.");
    }catch(e){setError(e instanceof Error?e.message:"Lesson reward settings could not be saved.");}
    finally{setLessonRewardBusy(false);}
  };

  const setVideoManagerAccess = async (userId: string, enabled: boolean) => {
    if (!supabase) return;
    setManagerBusy(true); setError(""); setNotice("");
    try {
      const { error } = await supabase.rpc("mc_set_lesson_video_manager", { p_user_id: userId, p_enabled: enabled });
      if (error) throw error;
      await refreshVideoManagers();
      setNotice(enabled ? "YouTube lesson selection assigned to this administrator." : "YouTube lesson selection access revoked.");
    } catch (e) { setError(e instanceof Error ? e.message : "The administrator assignment could not be saved."); }
    finally { setManagerBusy(false); }
  };

  const filteredVideos = useMemo(() => {
    const query = search.trim().toLowerCase();
    return query ? channelVideos.filter((video) => video.title.toLowerCase().includes(query) || video.description.toLowerCase().includes(query)) : channelVideos;
  }, [channelVideos, search]);

  const run = async (task: () => Promise<void>, success: string) => {
    setBusy(true); setError(""); setNotice("");
    try { await task(); await refresh(); setNotice(success); }
    catch (e) { setError(e instanceof Error ? e.message : "The curriculum change failed."); }
    finally { setBusy(false); }
  };

  const chooseVideo = (video: DirectorYoutubeVideo) => {
    setSelectedVideo(video);
    setVideoTitle(video.title);
    setVideoUrl(`https://www.youtube.com/watch?v=${video.id}`);
  };

  const createTopic = () => run(async () => {
    if (!supabase) throw new Error("Secure database connection unavailable.");
    const title = topicTitle.trim().toLocaleUpperCase();
    if (title.length < 2) throw new Error("Enter a topic name.");
    if (!levels.length) throw new Error("Assign the topic to at least one academic level.");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new Error("Sign in again before managing lessons.");
    const parent = topics.find((item) => item.id === parentTopicId);
    const assignedLevels = parent ? (parent.academic_levels ?? []) : levels;
    const assignedRoles = parent ? (parent.audience_roles ?? []) : [];
    const { data, error } = await supabase.from("mc_lesson_topics")
      .insert({ title, description: topicDescription.trim(), parent_topic_id: parentTopicId || null, created_by: auth.user.id, academic_levels: assignedLevels, audience_roles: assignedRoles })
      .select("id").single();
    if (error) throw error;
    setTopicTitle(""); setTopicDescription(""); setParentTopicId(""); setLevels([1]);
  }, "Topic created. Publish it when it is ready for learners.");

  const importSss3Curriculum = () => run(async () => {
    const db = supabase;
    if (!db) throw new Error("Secure database connection unavailable.");
    const { data: auth } = await db.auth.getUser();
    if (!auth.user) throw new Error("Sign in again before importing the curriculum.");
    const { data: rows, error: rowsError } = await db.from("mc_lesson_topics").select("id,title,parent_topic_id,academic_levels");
    if (rowsError) throw rowsError;
    const existing = (rows ?? []) as Array<{id:string;title:string;parent_topic_id:string|null;academic_levels:number[]}>;
    const { data: levels, error: levelsError } = await db.from("mc_lesson_topic_levels").select("topic_id").eq("academic_level",3);
    if (levelsError) throw levelsError;
    const linked = new Set((levels ?? []).map((row:{topic_id:string})=>row.topic_id));
    let created = 0;
    const ensureNode = async (title:string,parentId:string|null,sortOrder:number) => {
      const normalizedTitle = title.trim().toLocaleUpperCase();
      let found = existing.find((row)=>row.title.trim().toLocaleUpperCase()===normalizedTitle && row.parent_topic_id===parentId);
      if (!found) {
        const {data,error}=await db.from("mc_lesson_topics").insert({title,parent_topic_id:parentId,description:"",created_by:auth.user!.id,sort_order:sortOrder,is_published:true,academic_levels:[3],audience_roles:[]}).select("id,title,parent_topic_id").single();
        if(error) throw error;
        found=data as {id:string;title:string;parent_topic_id:string|null;academic_levels:number[]};
        existing.push(found); created++;
      }
      if(!linked.has(found.id)) {
        const {error}=await db.from("mc_lesson_topics").update({academic_levels:[...new Set([...(found.academic_levels??[]),3])] }).eq("id",found.id);
        if(error) throw error;
        linked.add(found.id);
      }
      return found.id;
    };
    for(const section of SSS3_MATHEMATICS_CURRICULUM) {
      const sectionId=await ensureNode(section.title,null,section.number*10000);
      for(const item of section.topics) {
        const topicId=await ensureNode(item.title,sectionId,item.number*100);
        for(let i=0;i<item.subtopics.length;i++) await ensureNode(item.subtopics[i],topicId,i+1);
      }
    }
    setNotice(`SSS3 curriculum import complete: ${created} new entries created. Newly imported curriculum entries are published for Level 3.`);
  }, "SSS3 curriculum reconciliation completed.");
  const addVideo = () => run(async () => {
    if (!supabase) throw new Error("Secure database connection unavailable.");
    const id = youtubeId(videoUrl);
    if (!id) throw new Error("Select a channel video or enter a valid YouTube video link.");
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
    const { error: counselingDeleteError } = await supabase.from("mc_counseling_video_topics").delete().eq("video_id", videoId);
    if (counselingDeleteError) throw counselingDeleteError;
    if (counselingTopics.length) {
      const { error: counselingInsertError } = await supabase.from("mc_counseling_video_topics").insert(counselingTopics.map((topic_key) => ({ video_id: videoId, topic_key })));
      if (counselingInsertError) throw counselingInsertError;
    }
    setVideoTitle(""); setVideoUrl(""); setVideoTopics([]); setCounselingTopics([]); setAudiences(["student"]); setSelectedVideo(null);
  }, "Video linked. The same YouTube video record is reused across selected topics and associations.");

  const saveTopicDefinition = (topicId: string) => run(async () => {
    if (!supabase) throw new Error("Secure database connection unavailable.");
    const { error } = await supabase.from("mc_lesson_topics").update({ description: (topicDefinitions[topicId] ?? "").trim() }).eq("id", topicId);
    if (error) throw error;
  }, "Definition of terminologies saved.");
  const saveTopicTitle = (topicId: string) => run(async () => {
    if (!isDirector) throw new Error("Only the Director can rename curriculum entries.");
    const title = (topicTitles[topicId] ?? topics.find((topic) => topic.id === topicId)?.title ?? "").trim();
    if (title.length < 2) throw new Error("Enter a valid curriculum title.");
    const db = supabase;
    if (!db) throw new Error("Secure database connection unavailable.");
    const { error } = await db.from("mc_lesson_topics").update({ title }).eq("id", topicId);
    if (error) throw error;
  }, "Curriculum title updated.");

  const moveTopic = (topicId: string, direction: -1 | 1) => run(async () => {
    if (!isDirector) throw new Error("Only the Director can rearrange curriculum entries.");
    const current = topics.find((topic) => topic.id === topicId);
    if (!current) throw new Error("Curriculum entry not found.");
    const siblings = topics.filter((topic) => topic.parent_topic_id === current.parent_topic_id).sort((x,y) => x.sort_order-y.sort_order);
    const index = siblings.findIndex((topic) => topic.id === topicId);
    const next = index + direction;
    if (next < 0 || next >= siblings.length) return;
    const reordered = [...siblings];
    [reordered[index], reordered[next]] = [reordered[next], reordered[index]];
    const db = supabase;
    if (!db) throw new Error("Secure database connection unavailable.");
    for (let i=0;i<reordered.length;i++) {
      const { error } = await db.from("mc_lesson_topics").update({ sort_order: (i+1)*100 }).eq("id", reordered[i].id);
      if (error) throw error;
    }
  }, "Curriculum order updated.");

  const deleteTopic = (topicId: string) => {
    if (!isDirector || !window.confirm("Delete this curriculum entry? This cannot be undone. Delete its child entries first.")) return;
    void run(async () => {
      const db = supabase;
      if (!db) throw new Error("Secure database connection unavailable.");
      const { data: children, error: childError } = await db.from("mc_lesson_topics").select("id").eq("parent_topic_id", topicId).limit(1);
      if (childError) throw childError;
      if (children?.length) throw new Error("This entry still has child topics or subtopics. Delete those first.");
      const { error: linksError } = await db.from("mc_lesson_video_topics").delete().eq("topic_id", topicId);
      if (linksError) throw linksError;
      const { error: levelsError } = await db.from("mc_lesson_topic_levels").delete().eq("topic_id", topicId);
      if (levelsError) throw levelsError;
      const { error } = await db.from("mc_lesson_topics").delete().eq("id", topicId);
      if (error) throw error;
    }, "Curriculum entry deleted.");
  };
  const togglePublished = (kind: "topic" | "video", id: string, published: boolean) => run(async () => {
    if (!supabase) throw new Error("Secure database connection unavailable.");
    const table = kind === "topic" ? "mc_lesson_topics" : "mc_lesson_videos";
    const { error } = await supabase.from(table).update({ is_published: published }).eq("id", id);
    if (error) throw error;
  }, published ? "Lesson published." : "Lesson moved back to draft.");

  const [mainArea,setMainArea]=useState<"academic"|"counseling">("academic");
  const [counselingAudience,setCounselingAudience]=useState<"parent"|"teacher"|"student">("parent");
  const [academicArea,setAcademicArea]=useState<"lessons"|"tools">("lessons");
  return <div className="space-y-3">
    <div><h2 className="font-semibold text-lg">Video Lessons</h2><p className="mt-1 text-xs text-muted">Choose Academic Lessons or Counselling.</p></div>
    <div className="grid grid-cols-2 gap-2 rounded-2xl border border-line bg-card p-2">
      <button type="button" onClick={()=>setMainArea("academic")} className={"rounded-xl px-3 py-3 text-sm font-bold "+(mainArea==="academic"?"bg-navy text-white":"bg-mist text-ink")}>Academic Lessons</button>
      <button type="button" onClick={()=>setMainArea("counseling")} className={"rounded-xl px-3 py-3 text-sm font-bold "+(mainArea==="counseling"?"bg-navy text-white":"bg-mist text-ink")}>Counselling</button>
    </div>
    {mainArea==="counseling"?<section className="space-y-3">
      <div><h3 className="font-semibold">Counselling Lessons</h3><p className="mt-1 text-xs text-muted">Separate from the academic curriculum. Choose the audience first.</p></div>
      <div className="grid grid-cols-3 gap-2">
        {(["parent","teacher","student"] as const).map(role=><button key={role} type="button" onClick={()=>setCounselingAudience(role)} className={"rounded-xl border px-2 py-3 text-xs font-bold capitalize "+(counselingAudience===role?"border-clinic bg-clinic/10 text-clinic":"border-line bg-card")}>{role} Counselling</button>)}
      </div>
      <LessonVideoDriveUploader key={counselingAudience} mode="counseling" audienceRole={counselingAudience}/>
    </section>:<>
      <div><h3 className="font-semibold">Academic Lessons</h3><p className="mt-1 text-xs text-muted">Choose a level, then a topic, subtopic and lesson unit. Video options are opened from the selected lesson's ＋ control.</p></div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={()=>setAcademicArea("lessons")} className={"rounded-xl border px-3 py-3 text-sm font-bold "+(academicArea==="lessons"?"border-clinic bg-clinic/10 text-clinic":"border-line bg-card")}>Lesson builder</button>
        <button type="button" onClick={()=>setAcademicArea("tools")} className={"rounded-xl border px-3 py-3 text-sm font-bold "+(academicArea==="tools"?"border-clinic bg-clinic/10 text-clinic":"border-line bg-card")}>Curriculum & video tools</button>
      </div>
      {academicArea==="lessons"?<DirectorLessonUnitStudio topics={topics}/>:<div className="space-y-3"><LessonVideoDriveUploader mode="academic"/>    <div><h3 className="font-semibold">Lesson and curriculum desk</h3><p className="mt-1 text-xs text-muted">Browse the actual Mathematics Clinic YouTube uploads, preview them, select a lesson, and assign topics, levels and associations. Nothing is published until you publish it.</p></div>
    {error ? <p role="alert" className="rounded-xl border border-miss/30 p-3 text-sm text-miss">{error}</p> : null}
    {notice ? <p role="status" className="rounded-xl border border-line p-3 text-sm">{notice}</p> : null}
    {isDirector ? <Card>
      <div className="flex items-center justify-between gap-2"><h4 className="font-semibold">Assign YouTube video selection</h4><Btn tone="ghost" disabled={managerBusy} onClick={() => void refreshVideoManagers()}>Refresh</Btn></div>
      <p className="mt-1 text-xs text-muted">Only administrators explicitly assigned here can manage lesson videos. Access can be revoked at any time.</p>
      {videoManagers.length === 0 ? <p className="mt-3 text-sm text-muted">No eligible administrator accounts are registered yet.</p> : videoManagers.map((manager) => <div key={manager.user_id} className="flex items-center justify-between gap-3 border-t border-line py-3">
        <div className="min-w-0"><p className="truncate text-sm font-semibold">{manager.display_name}</p><p className="text-xs text-muted">{manager.role} · {manager.user_id.slice(0, 8)}…</p></div>
        <Btn tone={manager.is_assigned ? "miss" : "clinic"} disabled={managerBusy} onClick={() => void setVideoManagerAccess(manager.user_id, !manager.is_assigned)}>{manager.is_assigned ? "Revoke access" : "Assign access"}</Btn>
      </div>)}
    </Card> : null}
    {isDirector ? <Card>
      <h4 className="font-semibold">Lesson watch rewards</h4>
      <p className="mt-1 text-xs text-muted">A learner earns the coin reward after genuinely watching at least 80% of a lesson. Points and the completed-watch count are recorded only when the YouTube player reaches its end after the required watch time.</p>
      <label className="mt-3 flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={lessonRewardsEnabled} onChange={e=>setLessonRewardsEnabled(e.target.checked)}/> Enable lesson rewards</label>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className="text-xs font-semibold">Coins at 80%<input className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" type="number" min="0" max="10000" step="1" value={lessonCoinsAt80} onChange={e=>setLessonCoinsAt80(e.target.value)}/></label>
        <label className="text-xs font-semibold">Points at full completion<input className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" type="number" min="0" max="100000" step="1" value={lessonPointsAt100} onChange={e=>setLessonPointsAt100(e.target.value)}/></label>
      </div>
      <Btn className="mt-3 w-full" disabled={lessonRewardBusy} onClick={()=>void saveLessonRewards()}>{lessonRewardBusy?"Saving…":"Save lesson reward values"}</Btn>
    </Card> : null}

    <Card>
      <div className="flex items-center justify-between gap-2">
        <div><h4 className="font-semibold">Your YouTube channel</h4><p className="text-xs text-muted">Public uploads from the official Mathematics Clinic channel</p></div>
        <Btn tone="ghost" disabled={channelBusy} onClick={() => void loadChannel()}>{channelBusy ? "Loading…" : channelVideos.length ? "Refresh" : "Load videos"}</Btn>
      </div>
      {channel ? <div className="mt-3 flex items-center gap-3 rounded-xl bg-mist p-3">
        {channel.thumbnail ? <img src={channel.thumbnail} alt="" className="size-12 rounded-full object-cover"/> : <div className="size-12 rounded-full bg-line"/>}
        <div className="min-w-0"><p className="font-semibold">{channel.title}</p><p className="text-xs text-muted">{channel.handle} · {channelVideos.length} loaded videos</p></div>
      </div> : <div className="mt-3 rounded-xl border border-line p-3"><p className="text-sm">Browse public videos already uploaded to @mathematicsclinicnigeria. The picker does not upload, edit or delete anything on YouTube.</p></div>}
      {channel ? <>
        <Field className="mt-3" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search your uploaded videos…" aria-label="Search YouTube uploads"/>
        {filteredVideos.length ? <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {filteredVideos.map((video) => <button key={video.id} type="button" onClick={() => chooseVideo(video)} className={`overflow-hidden rounded-xl border text-left transition ${selectedVideo?.id === video.id ? "border-clinic ring-2 ring-clinic/30" : "border-line"}`}>
            <div className="relative aspect-video bg-mist">{video.thumbnail ? <img src={video.thumbnail} alt="" loading="lazy" className="h-full w-full object-cover"/> : <div className="flex h-full items-center justify-center text-sm text-muted">YouTube video</div>}<span className="absolute bottom-2 right-2 rounded bg-black/80 px-2 py-1 text-xs text-white">▶ Select</span></div>
            <div className="p-3"><p className="line-clamp-2 text-sm font-semibold">{video.title}</p><p className="mt-1 text-xs text-muted">{publishedDate(video.published_at)} · {video.privacy_status}</p></div>
          </button>)}
        </div> : <p className="py-5 text-center text-sm text-muted">{search ? "No uploads match that search." : "No videos were returned for this channel."}</p>}
        {nextPageToken ? <Btn className="mt-3 w-full" tone="ghost" disabled={channelBusy} onClick={() => void loadChannel(nextPageToken, true)}>{channelBusy ? "Loading…" : "Load more videos"}</Btn> : null}
      </> : null}
      {selectedVideo ? <div className="mt-4 rounded-xl border border-clinic p-3">
        <p className="mb-2 text-sm font-semibold">Selected video preview</p>
        <div className="aspect-video overflow-hidden rounded-lg bg-black"><iframe className="h-full w-full" src={`https://www.youtube-nocookie.com/embed/${selectedVideo.id}`} title={selectedVideo.title} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen/></div>
        <p className="mt-2 text-sm font-semibold">{selectedVideo.title}</p>
        <p className="text-xs text-muted">{publishedDate(selectedVideo.published_at)} · {selectedVideo.channel_title}</p>
      </div> : null}
    </Card>

    <Card>
      <h4 className="font-semibold">SSS3 Mathematics curriculum</h4>
      <p className="mt-1 text-xs text-muted">Import or reconcile the seven-section, 46-topic curriculum into the existing lesson system. Matching entries are reused. New entries remain drafts until published.</p>
      <Btn className="mt-3 w-full" tone="ghost" disabled={busy} onClick={() => void importSss3Curriculum()}>Import / reconcile SSS3 curriculum</Btn>
    </Card>
    <Card>
      <h4 className="font-semibold">Create a topic or subtopic</h4>
      <Field className="mt-2" value={topicTitle} onChange={(e) => setTopicTitle(e.target.value.toLocaleUpperCase())} placeholder="Topic or subtopic name" aria-label="Topic name"/>
      <Field className="mt-2" value={topicDescription} onChange={(e) => setTopicDescription(e.target.value)} placeholder="Description (optional)" aria-label="Topic description"/>
      <label className="mt-2 block text-xs text-muted">Parent topic (leave blank for a main topic)<select className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm" value={parentTopicId} onChange={(e)=>setParentTopicId(e.target.value)}><option value="">Main topic</option>{topics.map((topic)=><option key={topic.id} value={topic.id}>{topic.title.toLocaleUpperCase()}</option>)}</select></label>
      <p className="mt-2 text-xs text-muted">New topics start in Level 1. Press and hold the topic in Lesson Builder to choose its exact audience.</p>
      <Btn className="mt-2 w-full" disabled={busy} onClick={() => void createTopic()}>Create topic</Btn>
    </Card>
    <Card>
      <h4 className="font-semibold">Link selected YouTube lesson</h4>
      <p className="mt-1 text-xs text-muted">Choose a video above; its title and video ID will be filled in automatically. You can still paste a link manually if needed.</p>
      <Field className="mt-2" value={videoTitle} onChange={(e) => setVideoTitle(e.target.value)} placeholder="Lesson video title" aria-label="Lesson video title"/>
      <Field className="mt-2" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="Selected YouTube video URL or ID" aria-label="YouTube video"/>
      <p className="mt-3 text-xs font-semibold">Topics covered by this video</p>
      <div className="max-h-40 space-y-1 overflow-y-auto">{topics.map((topic) => <label key={topic.id} className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" checked={videoTopics.includes(topic.id)} onChange={(e) => setVideoTopics((current) => e.target.checked ? [...current, topic.id] : current.filter((x) => x !== topic.id))}/>{topic.title.toLocaleUpperCase()}{topic.is_published ? "" : " · draft"}</label>)}</div>
      <p className="mt-3 text-xs font-semibold">Also show this video in Counseling</p>
      {COUNSELING_TOPICS.map((topic) => <label key={topic.key} className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" checked={counselingTopics.includes(topic.key)} onChange={(e) => setCounselingTopics((current) => e.target.checked ? [...current, topic.key] : current.filter((x) => x !== topic.key))}/>{topic.label}</label>)}
      <p className="mt-3 text-xs font-semibold">Share with associations</p>
      {AUDIENCES.map((audience) => <label key={audience.value} className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" checked={audiences.includes(audience.value)} onChange={(e) => setAudiences((current) => e.target.checked ? [...current, audience.value] : current.filter((x) => x !== audience.value))}/>{audience.label}</label>)}
      <Btn className="mt-3 w-full" disabled={busy || !topics.length} onClick={() => void addVideo()}>Save video links and sharing</Btn>
    </Card>
    <Card>
      <div className="flex items-center justify-between gap-2"><h4 className="font-semibold">Curriculum topics ({topics.length})</h4><Btn tone="ghost" disabled={busy} onClick={() => void refresh().catch((e) => setError(e.message))}>Refresh</Btn></div>
      {topics.map((topic) => <div key={topic.id} className="border-t border-line py-3">
        <div className="flex items-center justify-between gap-2"><span className="min-w-0 text-sm font-semibold">{topic.title}<span className="block text-xs font-normal text-muted">{topic.is_published ? "Published" : "Draft"}</span></span><Btn tone={topic.is_published ? "ghost" : "paper"} disabled={busy} onClick={() => void togglePublished("topic", topic.id, !topic.is_published)}>{topic.is_published ? "Unpublish" : "Publish"}</Btn></div>
        {isDirector ? <div className="mt-2 space-y-2">
          <Field value={topicTitles[topic.id] ?? topic.title} onChange={(e) => setTopicTitles((old) => ({...old,[topic.id]:e.target.value}))} aria-label={`Edit ${topic.title}`}/>
          <div className="flex flex-wrap gap-2"><Btn tone="ghost" disabled={busy} onClick={() => void saveTopicTitle(topic.id)}>Save title</Btn><Btn tone="ghost" disabled={busy} onClick={() => void moveTopic(topic.id,-1)}>Move up</Btn><Btn tone="ghost" disabled={busy} onClick={() => void moveTopic(topic.id,1)}>Move down</Btn><Btn tone="miss" disabled={busy} onClick={() => deleteTopic(topic.id)}>Delete</Btn></div>
        </div> : null}
        <label className="mt-2 block text-xs text-muted">Definition of terminologies
          <textarea className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm" rows={2} value={topicDefinitions[topic.id] ?? topic.description ?? ""} onChange={(e) => setTopicDefinitions((old) => ({...old,[topic.id]:e.target.value}))} placeholder="Add the definition or explanation learners should see."/>
        </label>
        <Btn className="mt-2" tone="ghost" disabled={busy} onClick={() => void saveTopicDefinition(topic.id)}>Save definition</Btn>
      </div>)}
      <h4 className="mt-4 font-semibold">YouTube lessons ({videos.length})</h4>
      {videos.map((video) => <div key={video.id} className="flex items-center justify-between gap-2 border-t border-line py-2"><span className="min-w-0 text-sm">{video.title}<span className="block truncate text-xs text-muted">{video.youtube_video_id} · {video.is_published ? "Published" : "Draft"}</span></span><Btn tone={video.is_published ? "ghost" : "paper"} disabled={busy} onClick={() => void togglePublished("video", video.id, !video.is_published)}>{video.is_published ? "Unpublish" : "Publish"}</Btn></div>)}
    </Card></div>}
    </>}
  </div>;
}
