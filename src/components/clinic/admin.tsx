import { useCallback, useEffect, useRef, useState } from "react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { useClinic } from "@/lib/clinic/store";
import { FEATURES, LEVELS, type Choice, type DriveVault, type Level, type SubAdmin } from "@/lib/clinic/types";
import { pullYoutube } from "@/lib/clinic/youtube";
import { NavigationLayoutControls } from "@/components/clinic/navigation";
import { MultiplicationMusicControls } from "@/components/clinic/multiplication-music";
import { supabase } from "@/lib/auth/supabase-client";
import { getMyClinicStaffAccess, giftClinicCoins, listClinicDriveMedia, loadAdminClinicAdverts, previewClinicDriveMedia, reviewClinicDriveMedia, setClinicAdvertAudioOverride, setClinicCoinGiftPermission, type ClinicAdminAdvert, type ClinicDriveMedia } from "@/lib/clinic/backend-auth";
import { clinicYoutubeVideoId, loadClinicLiveBroadcast, saveClinicLiveBroadcast } from "@/lib/clinic/live-broadcast";
import { StudentAdviceAdmin } from "@/components/clinic/student-advice";
import { PhoneLiveStudio } from "@/components/clinic/phone-live-studio";
import { AssignedExamPublicationDesk } from "@/components/clinic/teacher-demo-verification";


function LiveBroadcastControl() {
  type Connection={google_email:string;channel_id:string;channel_title:string;updated_at:string};
  type Session={id:string;broadcast_id:string;audience:string;title:string;scheduled_at:string;ingestion_address:string;status:string;lesson_unit_id?:string|null;privacy_status?:string;publish_at?:string|null};
  type UnitOption={id:string;topic_id:string;unit_type:"introduction"|"lesson";lesson_number:number|null;title:string;youtube_video_id:string|null;label:string};
  const [videoUrl,setVideoUrl]=useState("");
  const [title,setTitle]=useState("Mathematics Clinic Live");
  const [description,setDescription]=useState("Mathematics Clinic lesson / live session.");
  const [mode,setMode]=useState<"private_archive"|"student_meeting">("student_meeting");
  const [publishAt,setPublishAt]=useState(()=>{const d=new Date(Date.now()+24*60*60*1000);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);});
  const [archiveReady,setArchiveReady]=useState(false);
  const [lessonUnits,setLessonUnits]=useState<UnitOption[]>([]);
  const [lessonUnitId,setLessonUnitId]=useState("");
  const [audience,setAudience]=useState<"all"|"student"|"parent"|"teacher">("student");
  const [scheduledAt,setScheduledAt]=useState(()=>{const d=new Date(Date.now()+5*60*1000);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);});
  const [connection,setConnection]=useState<Connection|null>(null);
  const [sessions,setSessions]=useState<Session[]>([]);
  const [selectedSession,setSelectedSession]=useState<Session|null>(null);
  const [ingestionAddress,setIngestionAddress]=useState("");
  const [streamKey,setStreamKey]=useState("");
  const [isLive,setIsLive]=useState(false);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [notice,setNotice]=useState("");
  const call=useCallback(async(action:string,extra:Record<string,unknown>={})=>{
    if(!supabase)throw new Error("Supabase is not connected.");
    const {data,error}=await supabase.functions.invoke("clinic-youtube-live",{body:{action,...extra}});
    if(error)throw new Error(error.message||"YouTube Live request failed.");
    if(data?.error)throw new Error(String(data.error));
    return data as Record<string,any>;
  },[]);
  const refresh=useCallback(async()=>{
    setLoading(true);
    try{
      if(!supabase)throw new Error("Supabase is not connected.");
      const [connectionData,sessionData,shared,unitResult,topicResult]=await Promise.all([
        call("connection"),call("list_sessions"),loadClinicLiveBroadcast(audience),
        supabase.from("mc_lesson_units").select("id,topic_id,unit_type,lesson_number,title,youtube_video_id").order("sort_order"),
        supabase.from("mc_lesson_topics").select("id,title,parent_topic_id"),
      ]);
      if(unitResult.error)throw unitResult.error;
      if(topicResult.error)throw topicResult.error;
      const topicRows=(topicResult.data??[]) as Array<{id:string;title:string;parent_topic_id:string|null}>;
      const unitRows=(unitResult.data??[]) as Array<{id:string;topic_id:string;unit_type:"introduction"|"lesson";lesson_number:number|null;title:string;youtube_video_id:string|null}>;
      const options=unitRows.map(unit=>{
        const topic=topicRows.find(row=>row.id===unit.topic_id);
        const parent=topicRows.find(row=>row.id===topic?.parent_topic_id);
        const unitLabel=unit.unit_type==="introduction"?"Introduction":"Lesson "+unit.lesson_number;
        return {...unit,label:[parent?.title,topic?.title,unitLabel].filter(Boolean).join(" › ")};
      });
      setLessonUnits(options);
      setLessonUnitId(current=>options.some(item=>item.id===current)?current:"");
      setConnection(connectionData.connected?connectionData.connection:null);
      setSessions(Array.isArray(sessionData.sessions)?sessionData.sessions:[]);
      if(shared){setVideoUrl(shared.youtube_video_id??"");setTitle(shared.title||"Mathematics Clinic Live");setIsLive(shared.is_live);}
      setNotice("");
    }catch(error){setNotice(error instanceof Error?error.message:"YouTube Live settings could not be loaded.");}
    finally{setLoading(false);}
  },[audience,call]);
  useEffect(()=>{void refresh();},[refresh]);
  const connect=async()=>{
    setSaving(true);setNotice("");
    try{const result=await call("start_oauth");if(!result.auth_url)throw new Error("Google did not return a sign-in link.");window.location.assign(String(result.auth_url));}
    catch(error){setNotice(error instanceof Error?error.message:"Could not start YouTube sign-in.");setSaving(false);}
  };
  const createStream=async()=>{
    setSaving(true);setNotice("");setStreamKey("");setIngestionAddress("");
    try{
      const privacy_status=mode==="private_archive"?"private":"unlisted";
      const targetAudience=mode==="private_archive"?"all":audience;
      if(mode==="private_archive"&&!lessonUnitId)throw new Error("Choose the Introduction or numbered lesson you prepared before creating this private recording.");
      const selectedUnit=lessonUnits.find(item=>item.id===lessonUnitId);
      if(mode==="private_archive"&&selectedUnit?.youtube_video_id)throw new Error("That lesson already has a YouTube video. Choose an empty lesson unit.");
      const result=await call("create_broadcast",{title,description,audience:targetAudience,privacy_status,lesson_unit_id:mode==="private_archive"?lessonUnitId:null,scheduled_at:new Date(scheduledAt).toISOString()});
      const session=result.session as Session;
      setSelectedSession(session);setSessions((current)=>[session,...current.filter((item)=>item.id!==session.id)]);
      setStreamKey(String(result.stream_key||""));setIngestionAddress(String(result.ingestion_address||""));
      setVideoUrl(session.broadcast_id);setIsLive(false);setArchiveReady(false);
      setNotice("YouTube broadcast and private stream key created. Paste the RTMP address and key into your streaming encoder, then start the broadcast.");
    }catch(error){setNotice(error instanceof Error?error.message:"Could not create the YouTube stream.");}
    finally{setSaving(false);}
  };
  const revealKey=async(session:Session)=>{
    setMode(session.audience==="all"?"private_archive":"student_meeting");
    setLessonUnitId(session.lesson_unit_id||"");
    setArchiveReady(session.status==="complete"&&session.audience==="all");
    setSaving(true);setNotice("");
    try{const result=await call("get_stream_key",{session_id:session.id});setSelectedSession(session);setStreamKey(String(result.stream_key||""));setIngestionAddress(String(result.ingestion_address||""));setNotice("Stream key retrieved securely for the Director.");}
    catch(error){setNotice(error instanceof Error?error.message:"Could not retrieve the stream key.");}
    finally{setSaving(false);}
  };
  const transition=async(target:"live"|"complete")=>{
    if(!selectedSession)return;
    setSaving(true);setNotice("");
    try{
      const result=await call("transition",{broadcast_id:selectedSession.broadcast_id,target});
      setIsLive(target==="live");
      setSelectedSession({...selectedSession,status:target});
      if(target==="complete"&&mode==="private_archive")setArchiveReady(true);
      setSessions((current)=>current.map((item)=>item.id===selectedSession.id?{...item,status:target}:item));
      setNotice(target==="live"?"YouTube reports the broadcast is live. It is now marked LIVE in the selected chat audience.":"The YouTube broadcast has been ended.");
      void result;
    }catch(error){setNotice(error instanceof Error?error.message:"Could not change the YouTube broadcast state.");}
    finally{setSaving(false);}
  };
  const refreshStatus=async(session:Session)=>{
    setSaving(true);
    try{const result=await call("refresh_status",{broadcast_id:session.broadcast_id});setIsLive(Boolean(result.is_live));setSelectedSession({...session,status:result.is_live?"live":String(result.life_cycle_status||"ready")});if(String(result.life_cycle_status)==="complete"&&session.audience==="all")setArchiveReady(true);setNotice("YouTube status refreshed: "+String(result.life_cycle_status||"unknown")+".");}
    catch(error){setNotice(error instanceof Error?error.message:"Could not refresh YouTube status.");}
    finally{setSaving(false);}
  };
  const scheduleArchive=async()=>{
    if(!selectedSession)return;
    const release=new Date(publishAt);
    if(!Number.isFinite(release.getTime())||release.getTime()<=Date.now()){setNotice("Choose a future public release time.");return;}
    setSaving(true);setNotice("");
    try{
      const targetId=selectedSession.lesson_unit_id||lessonUnitId;
      await call("schedule_archive",{broadcast_id:selectedSession.broadcast_id,title:title.trim(),description,publish_at:release.toISOString(),tags:["Mathematics Clinic","Mathematics","Lesson"]});
      if(targetId)setLessonUnits(current=>current.map(unit=>unit.id===targetId?{...unit,youtube_video_id:selectedSession.broadcast_id}:unit));
      setNotice("The private livestream replay has been scheduled and linked to the selected lesson. YouTube will make it public at the selected Nigeria time after its archive has finished processing.");
      setArchiveReady(false);setSelectedSession(null);setStreamKey("");setIngestionAddress("");setLessonUnitId("");
    }catch(error){setNotice(error instanceof Error?error.message:"The replay is not ready yet. Wait for YouTube to finish processing, then try again.");}
    finally{setSaving(false);}
  };
  const saveManualVideo=async(clearVideo=false)=>{
    const videoId=clearVideo?null:clinicYoutubeVideoId(videoUrl);
    if(!clearVideo&&!videoId){setNotice("Paste a valid YouTube video or livestream URL first.");return;}
    setSaving(true);setNotice("");
    try{
      const saved=await saveClinicLiveBroadcast({audience,youtubeVideoId:videoId,title:title.trim()||"Mathematics Clinic Live",scheduledAt:null,isLive:false});
      setVideoUrl(saved?.youtube_video_id??"");setIsLive(false);
      setNotice(clearVideo?"The featured video has been removed from this audience.":"The YouTube video is now shown at the top of the selected room.");
    }catch(error){setNotice(error instanceof Error?error.message:"The featured video could not be saved.");}
    finally{setSaving(false);}
  };
  const copy=async(value:string,label:string)=>{
    try{await navigator.clipboard.writeText(value);setNotice(label+" copied.");}
    catch{setNotice("Copy is unavailable on this device. Select and copy the value manually.");}
  };
  return <Card>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">OBS or phone encoder · YouTube Live</h3>
      <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${isLive?"bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-200":"bg-mist text-muted"}`}>{isLive?"LIVE":"NOT LIVE"}</span>
    </div>
    <p className="mt-1 text-xs text-muted">OBS sends video directly to YouTube over the internet. No finished video file is saved to this phone. Stream keys are encrypted in the backend and shown only to the Global Director.</p>
    {connection?<div className="mt-3 rounded-xl border border-line p-3 text-sm">
      <p className="font-bold">{connection.channel_title}</p><p className="text-xs text-muted">{connection.google_email}</p>
      <p className="mt-1 text-[10px] text-muted">Connected {new Date(connection.updated_at).toLocaleString()}</p>
      <Btn tone="ghost" className="mt-2" disabled={saving} onClick={()=>void connect()}>Reconnect YouTube account</Btn>
    </div>:<Btn className="mt-3 w-full" disabled={saving||loading} onClick={()=>void connect()}>{saving?"Opening Google…":"Connect official YouTube account"}</Btn>}
    <div className="mt-3 space-y-2 border-t border-line pt-3">
      <h4 className="font-semibold">Create an OBS broadcast</h4>
      <label className="block text-xs font-semibold">Broadcast type</label>
      <select value={mode} onChange={(event)=>{setMode(event.target.value as typeof mode);setArchiveReady(false);}} className="min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm">
        <option value="student_meeting">Live meeting · students watch in the app</option>
        <option value="private_archive">Private lesson recording · publish replay later</option>
      </select>
      <p className="text-xs text-muted">{mode==="private_archive"?"YouTube visibility is set to PRIVATE before OBS starts. Students cannot watch the stream. After you stop it, schedule the processed replay for automatic public release.":"YouTube visibility is UNLISTED. The live meeting is embedded in the selected Mathematics Clinic audience room."}</p>
      <Field value={title} onChange={(event)=>setTitle(event.target.value)} placeholder="Livestream title" aria-label="Livestream title"/>
      <Area value={description} onChange={(event)=>setDescription(event.target.value)} placeholder="YouTube description" aria-label="YouTube description"/>
      {mode==="private_archive"?<label className="block text-xs font-semibold">Which prepared lesson is this recording for?
        <select value={lessonUnitId} onChange={event=>setLessonUnitId(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm">
          <option value="">Choose a subtopic Introduction or Lesson…</option>
          {lessonUnits.map(unit=><option key={unit.id} value={unit.id} disabled={Boolean(unit.youtube_video_id)}>{unit.label}{unit.youtube_video_id?" · already has a video":""}</option>)}
        </select>
        <span className="mt-1 block font-normal text-muted">Prepare the questions in Lessons first. When the private replay is scheduled, Mathematics Clinic will attach it to this exact lesson unit.</span>
      </label>:null}
      {mode==="student_meeting"?<>
        <label className="block text-xs font-semibold">Who should see this live session?</label>
        <select value={audience} onChange={(event)=>setAudience(event.target.value as typeof audience)} className="min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm">
          <option value="student">Students</option><option value="teacher">Teachers</option><option value="parent">Parents</option>
        </select>
      </>:null}
      <label className="block text-xs font-semibold">Scheduled start (Nigeria local time)</label>
      <input type="datetime-local" value={scheduledAt} min={new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16)} onChange={(event)=>setScheduledAt(event.target.value)} className="min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm"/>
      <Btn className="w-full" disabled={!connection||saving||loading||!title.trim()||!scheduledAt} onClick={()=>void createStream()}>{saving?"Creating…":"Create broadcast and stream key"}</Btn>
    </div>
    {selectedSession?<div className="mt-3 space-y-2 rounded-xl border border-clinic p-3">
      <p className="font-bold">{selectedSession.title}</p><p className="text-xs text-muted">{selectedSession.status.toUpperCase()} · {new Date(selectedSession.scheduled_at).toLocaleString("en-NG",{timeZone:"Africa/Lagos"})}</p>
      {ingestionAddress?<div><label className="text-xs font-semibold">RTMP server address</label><div className="flex gap-2"><Field value={ingestionAddress} readOnly aria-label="RTMP server address"/><Btn tone="ghost" onClick={()=>void copy(ingestionAddress,"RTMP address")}>Copy</Btn></div></div>:null}
      {streamKey?<div><label className="text-xs font-semibold">Private stream key · Director only</label><div className="flex gap-2"><Field value={streamKey} readOnly aria-label="Private YouTube stream key"/><Btn tone="ghost" onClick={()=>void copy(streamKey,"Stream key")}>Copy</Btn></div></div>:<Btn tone="ghost" disabled={saving} onClick={()=>void revealKey(selectedSession)}>Reveal stream key</Btn>}
      <div className="rounded-lg bg-mist p-3 text-[11px] leading-5 text-muted"><strong className="text-ink">Using OBS on a laptop:</strong> Open Settings → Stream, choose Service: Custom, paste the RTMP address into Server and the private key into Stream Key. Start Streaming in OBS first, then return here and press Start broadcast.<br/><br/><strong className="text-ink">Using a phone:</strong> Open an RTMP-compatible mobile streaming/encoder app, choose Custom RTMP, paste this server address and private stream key, and start the camera stream. Return to Mathematics Clinic and press Start broadcast after YouTube detects the incoming stream. Keep the key private. This uses the phone's encoder app; it is not the same as the in-app phone studio recorder.</div>
      <div className="flex flex-wrap gap-2">
        <Btn disabled={saving||selectedSession.status==="live"} onClick={()=>void transition("live")}>Start broadcast</Btn>
        <Btn tone="miss" disabled={saving||selectedSession.status!=="live"} onClick={()=>void transition("complete")}>End broadcast</Btn>
        <Btn tone="ghost" disabled={saving} onClick={()=>void refreshStatus(selectedSession)}>Refresh status</Btn>
      </div>
      {archiveReady&&mode==="private_archive"?<div className="mt-3 space-y-2 rounded-xl bg-mist p-3">
        <h4 className="font-semibold">Schedule the private replay</h4>
        <label className="block text-xs font-semibold">Final YouTube title<Field value={title} onChange={event=>setTitle(event.target.value)}/></label>
        <label className="block text-xs font-semibold">Final caption / description<Area value={description} onChange={event=>setDescription(event.target.value)}/></label>
        <label className="block text-xs font-semibold">Automatically publish on (Nigeria time)<input type="datetime-local" value={publishAt} onChange={event=>setPublishAt(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm"/></label>
        <Btn className="w-full" disabled={saving} onClick={()=>void scheduleArchive()}>{saving?"Scheduling…":"Save caption & schedule public release"}</Btn>
      </div>:null}
    </div>:null}
    {sessions.length?<div className="mt-3 border-t border-line pt-3"><h4 className="font-semibold">Recent broadcasts</h4>{sessions.map((session)=><div key={session.id} className="mt-2 flex flex-wrap items-center justify-between gap-2 border-b border-line py-2 text-xs"><span><strong>{session.title}</strong><br/><span className="text-muted">{session.audience} · {session.status}</span></span><Btn tone="ghost" onClick={()=>void revealKey(session)}>Load key</Btn></div>)}</div>:null}
    <div className="mt-3 border-t border-line pt-3">
      <h4 className="font-semibold">Optional · show an existing YouTube video in the room</h4>
      <p className="mt-1 text-xs text-muted">This is only for displaying an already-existing YouTube link. It does not upload a file or start an OBS stream.</p>
      <Field value={videoUrl} onChange={(event)=>setVideoUrl(event.target.value)} placeholder="YouTube video or live URL" aria-label="Existing YouTube video or live URL"/>
      <div className="mt-2 flex flex-wrap gap-2"><Btn tone="ghost" disabled={saving||loading} onClick={()=>void saveManualVideo(false)}>Show as video</Btn><Btn tone="miss" disabled={saving||loading||!videoUrl} onClick={()=>void saveManualVideo(true)}>Remove video</Btn></div>
    </div>
    {notice?<p role="status" className="mt-3 rounded-xl bg-mist p-3 text-xs">{notice}</p>:null}
    <p className="mt-2 text-[10px] text-muted">The official YouTube account must authorise YouTube Live access. YouTube Data API v3 must be enabled in the Google Cloud project. Stream keys are never written to the public chat database.</p>
  </Card>;
}
function DriveMediaReview() {
  const [items,setItems]=useState<ClinicDriveMedia[]>([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const [previewUrl,setPreviewUrl]=useState("");
  const previewUrlRef=useRef("");
  const [notes,setNotes]=useState<Record<string,string>>({});
  const refresh=useCallback(async()=>{setLoading(true);try{setItems(await listClinicDriveMedia());setError("");}catch(e){setError(e instanceof Error?e.message:"Could not load media queue.");}finally{setLoading(false);}},[]);
  useEffect(()=>{void refresh();return()=>{if(previewUrlRef.current)URL.revokeObjectURL(previewUrlRef.current);};},[refresh]);
  const preview=async(id:string)=>{try{if(previewUrlRef.current)URL.revokeObjectURL(previewUrlRef.current);const blob=await previewClinicDriveMedia(id);const nextUrl=URL.createObjectURL(blob);previewUrlRef.current=nextUrl;setPreviewUrl(nextUrl);setError("");}catch(e){setError(e instanceof Error?e.message:"Preview failed.");}};
  const review=async(item:ClinicDriveMedia,status:"approved"|"rejected")=>{try{await reviewClinicDriveMedia(item.id,status,notes[item.id]??"");await refresh();}catch(e){setError(e instanceof Error?e.message:"Review action failed.");}};
  return <Card><div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Drive media review</h3><Btn tone="ghost" onClick={()=>void refresh()} disabled={loading}>Refresh</Btn></div><p className="mt-1 text-xs text-muted">Uploaded advert videos and profile photos. Preview and approve or reject each item.</p>{error?<p role="alert" className="mt-2 text-sm text-miss">{error}</p>:null}{loading?<p className="mt-2 text-sm text-muted">Loading…</p>:null}{!loading&&items.length===0?<p className="mt-2 text-sm text-muted">No uploaded media records.</p>:null}{items.map(item=><div key={item.id} className="mt-3 rounded-xl border border-line p-3"><p className="text-sm font-semibold">{item.file_name}</p><p className="text-xs text-muted">{item.media_kind} · {(item.size_bytes/1048576).toFixed(1)} MB · {item.review_status}</p><div className="mt-2 flex flex-wrap gap-2"><Btn tone="ghost" onClick={()=>void preview(item.id)}>Preview</Btn>{item.review_status==="pending"?<><Btn onClick={()=>void review(item,"approved")}>Approve</Btn><Btn tone="miss" onClick={()=>void review(item,"rejected")}>Reject</Btn></>:null}</div>{item.review_status==="pending"?<Field value={notes[item.id]??""} onChange={e=>setNotes(prev=>({...prev,[item.id]:e.target.value}))} placeholder="Review note (optional)" aria-label="Review note"/>:item.review_note?<p className="mt-1 text-xs text-muted">{item.review_note}</p>:null}</div>)}{previewUrl?<div className="mt-3"><video controls playsInline className="max-h-80 w-full rounded-xl" src={previewUrl}/><Btn tone="ghost" className="mt-2" onClick={()=>{if(previewUrlRef.current)URL.revokeObjectURL(previewUrlRef.current);previewUrlRef.current="";setPreviewUrl("");}}>Close preview</Btn></div>:null}</Card>;
}


function DriveUsageMonitor() {
  type Usage = {
    measured_at: string;
    app_file_count: number;
    app_folder_bytes: number;
    account_storage_limit_bytes: number;
    account_storage_used_bytes: number;
    drive_storage_used_bytes: number;
    drive_trash_bytes: number;
    alert_threshold_bytes: number;
  };
  const [usage, setUsage] = useState<Usage | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const notified = useRef(false);

  const refresh = useCallback(async () => {
    if (!supabase) {
      setError("Secure Supabase connection is unavailable.");
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error: invokeError } = await supabase.functions.invoke("clinic-drive-usage", {
      body: { action: "summary" },
    });
    if (invokeError || data?.ok !== true) {
      setError(typeof data?.error === "string" ? data.error : "Google Drive usage could not be measured.");
      setLoading(false);
      return;
    }
    setUsage(data as Usage);
    setError("");
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const appThresholdReached = Boolean(usage && usage.app_folder_bytes >= usage.alert_threshold_bytes);
  useEffect(() => {
    if (!appThresholdReached || notified.current) return;
    notified.current = true;
    setNotice("Storage alert: Mathematics Clinic uploads have reached 1 GB. Review the Drive vault before adding more files.");
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification("Mathematics Clinic Drive storage alert", {
        body: "App-managed uploads have reached 1 GB. Please review storage before adding more files.",
      });
    }
  }, [appThresholdReached]);

  const enableAlerts = async () => {
    if (!("Notification" in window)) {
      setNotice("This device does not support browser notifications. The warning will remain visible in Admin.");
      return;
    }
    const permission = await Notification.requestPermission();
    setNotice(permission === "granted"
      ? "Storage notifications enabled on this device."
      : "Notifications were not enabled. The 1 GB warning will still appear in Admin.");
    if (permission === "granted" && appThresholdReached && !notified.current) {
      notified.current = true;
      new Notification("Mathematics Clinic Drive storage alert", {
        body: "App-managed uploads have reached 1 GB. Please review storage before adding more files.",
      });
    }
  };

  const formatBytes = (bytes: number) => {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
    const units = ["B", "KB", "MB", "GB", "TB"];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
    return `${value.toFixed(unit >= 3 ? 2 : 1)} ${units[unit]}`;
  };
  const appPercent = usage ? Math.min(100, usage.app_folder_bytes / usage.alert_threshold_bytes * 100) : 0;
  const quotaPercent = usage?.account_storage_limit_bytes
    ? Math.min(100, usage.account_storage_used_bytes / usage.account_storage_limit_bytes * 100)
    : 0;

  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Live Google Drive storage monitor</h3>
        <Btn tone="ghost" onClick={() => void refresh()} disabled={loading}>Refresh</Btn>
      </div>
      <p className="mt-1 text-xs text-muted">Measures actual files inside the Mathematics Clinic Drive folder, including its subfolders. The separate Google account figures come directly from Google's storage quota.</p>
      {loading && !usage ? <p className="mt-3 text-sm text-muted">Measuring Drive storage…</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm text-miss">{error}</p> : null}
      {usage ? <>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-mist p-3">
            <p className="text-xs text-muted">Mathematics Clinic files</p>
            <p className="text-2xl font-bold tabular-nums">{formatBytes(usage.app_folder_bytes)}</p>
            <p className="text-xs text-muted">{usage.app_file_count} file(s)</p>
          </div>
          <div className="rounded-xl bg-mist p-3">
            <p className="text-xs text-muted">Google Drive used</p>
            <p className="text-2xl font-bold tabular-nums">{formatBytes(usage.drive_storage_used_bytes)}</p>
            <p className="text-xs text-muted">Account quota: {usage.account_storage_limit_bytes ? formatBytes(usage.account_storage_limit_bytes) : "Not reported"}</p>
          </div>
        </div>
        <div className="mt-3">
          <div className="flex justify-between gap-2 text-xs">
            <span className="font-semibold">Clinic upload alert threshold</span>
            <span className="tabular-nums">{appPercent.toFixed(1)}% of 1 GB</span>
          </div>
          <div className="mt-1 h-3 overflow-hidden rounded-full bg-line">
            <div className={appThresholdReached ? "h-full bg-miss" : "h-full bg-clinic"} style={{ width: `${appPercent}%` }} />
          </div>
          <p className="mt-1 text-xs text-muted">{formatBytes(usage.app_folder_bytes)} of 1 GB. An alert appears when the Clinic folder reaches 1 GB.</p>
        </div>
        {usage.account_storage_limit_bytes ? <div className="mt-3">
          <div className="flex justify-between gap-2 text-xs">
            <span className="font-semibold">Entire Google account quota</span>
            <span className="tabular-nums">{quotaPercent.toFixed(1)}%</span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-line">
            <div className="h-full bg-clinic" style={{ width: `${quotaPercent}%` }} />
          </div>
          <p className="mt-1 text-xs text-muted">{formatBytes(usage.account_storage_used_bytes)} used across Google storage, including services outside Mathematics Clinic.</p>
        </div> : null}
        {appThresholdReached ? <p role="alert" className="mt-3 rounded-xl border border-miss p-3 text-sm font-semibold text-miss">1 GB alert: Mathematics Clinic has reached the planned upload threshold. Review storage before uploading more files.</p> : null}
        <p className="mt-3 text-[11px] text-muted">Last checked: {new Date(usage.measured_at).toLocaleString()}. Automatically refreshes every minute while this Admin screen is open.</p>
      </> : null}
      <Btn className="mt-3 w-full" tone="ghost" onClick={() => void enableAlerts()}>Enable 1 GB device notification</Btn>
      {notice ? <p role="status" className="mt-2 text-xs text-muted">{notice}</p> : null}
    </Card>
  );
}


function SupabaseUsageMonitor() {
  type Usage = {
    measured_at: string;
    database_bytes: number;
    database_limit_bytes: number;
    file_storage_bytes: number;
    file_storage_limit_bytes: number;
    file_count: number;
    bucket_count: number;
  };
  const [usage, setUsage] = useState<Usage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    if (!supabase) { setError("Secure Supabase connection is unavailable."); setLoading(false); return; }
    setLoading(true);
    const { data, error: invokeError } = await supabase.functions.invoke("clinic-supabase-usage", { body: { action: "summary" } });
    if (invokeError || data?.ok !== true) {
      setError(typeof data?.error === "string" ? data.error : "Supabase usage could not be measured.");
      setLoading(false); return;
    }
    setUsage(data as Usage); setError(""); setLoading(false);
  }, []);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60_000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  const fmt = (bytes: number) => {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
    const units = ["B", "KB", "MB", "GB", "TB"];
    let value = bytes, unit = 0;
    while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
    return `${value.toFixed(unit >= 3 ? 2 : 1)} ${units[unit]}`;
  };
  const meter = (used: number, limit: number) => limit > 0 ? Math.min(100, used / limit * 100) : 0;
  const remaining = (used: number, limit: number) => Math.max(0, limit - used);
  return <Card>
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-semibold">Live Supabase storage monitor</h3>
      <Btn tone="ghost" onClick={() => void refresh()} disabled={loading}>Refresh</Btn>
    </div>
    <p className="mt-1 text-xs text-muted">Actual database size and stored-file usage for this Supabase project. Automatically refreshes every minute while this Admin screen is open.</p>
    {loading && !usage ? <p className="mt-3 text-sm text-muted">Measuring Supabase usage…</p> : null}
    {error ? <p role="alert" className="mt-3 text-sm text-miss">{error}</p> : null}
    {usage ? <>
      <div className="mt-3 rounded-xl bg-mist p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold">Database</p>
          <p className="text-xs tabular-nums">{meter(usage.database_bytes, usage.database_limit_bytes).toFixed(1)}%</p>
        </div>
        <p className="mt-1 text-2xl font-bold tabular-nums">{fmt(usage.database_bytes)} <span className="text-sm font-medium text-muted">of {fmt(usage.database_limit_bytes)}</span></p>
        <div className="mt-2 h-3 overflow-hidden rounded-full bg-line"><div className={meter(usage.database_bytes, usage.database_limit_bytes) >= 80 ? "h-full bg-miss" : "h-full bg-clinic"} style={{width:`${meter(usage.database_bytes, usage.database_limit_bytes)}%`}} /></div>
        <p className="mt-1 text-xs text-muted">{fmt(remaining(usage.database_bytes, usage.database_limit_bytes))} remaining in the 500 MB Free-plan database allowance.</p>
      </div>
      <div className="mt-3 rounded-xl bg-mist p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold">Supabase file storage</p>
          <p className="text-xs tabular-nums">{meter(usage.file_storage_bytes, usage.file_storage_limit_bytes).toFixed(1)}%</p>
        </div>
        <p className="mt-1 text-2xl font-bold tabular-nums">{fmt(usage.file_storage_bytes)} <span className="text-sm font-medium text-muted">of {fmt(usage.file_storage_limit_bytes)}</span></p>
        <div className="mt-2 h-3 overflow-hidden rounded-full bg-line"><div className={meter(usage.file_storage_bytes, usage.file_storage_limit_bytes) >= 80 ? "h-full bg-miss" : "h-full bg-clinic"} style={{width:`${meter(usage.file_storage_bytes, usage.file_storage_limit_bytes)}%`}} /></div>
        <p className="mt-1 text-xs text-muted">{fmt(remaining(usage.file_storage_bytes, usage.file_storage_limit_bytes))} remaining in the 1 GB Free-plan file-storage allowance.</p>
        <p className="mt-1 text-xs text-muted">{usage.file_count} stored file(s) across {usage.bucket_count} bucket(s).</p>
      </div>
      {(meter(usage.database_bytes, usage.database_limit_bytes) >= 80 || meter(usage.file_storage_bytes, usage.file_storage_limit_bytes) >= 80) ?
        <p role="alert" className="mt-3 rounded-xl border border-miss p-3 text-sm font-semibold text-miss">Storage is at least 80% used. Review files and database records before adding more.</p> : null}
      <p className="mt-3 text-[11px] text-muted">Last checked: {new Date(usage.measured_at).toLocaleString()}. These figures are live project measurements; the database quota and file-storage quota are separate.</p>
    </> : null}
  </Card>;
}


function DirectorProfilePhotoMigration() {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const finalize = async () => {
    if (!/^\\d{4}$/.test(pin)) { setError("Enter the Director's four-digit PIN."); return; }
    if (!supabase) { setError("Secure Supabase connection is unavailable."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("clinic-profile-photo-migrate", {
        body: { action: "migrate_non_director_photos", director_pin: pin },
      });
      if (invokeError || data?.ok !== true) throw new Error(data?.error || invokeError?.message || "The picture move could not be finalized.");
      setMessage(`Moved ${data.moved} non-Director profile picture(s) to Google Drive. The Director's picture remains in Supabase.`);
      setPin("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The picture move failed.");
    } finally { setBusy(false); }
  };
  return <Card>
    <h3 className="font-semibold">Move existing profile pictures to Google Drive</h3>
    <p className="mt-1 text-xs text-muted">This one-time action moves non-Director profile pictures into the private Mathematics Clinic Drive folder. The Director's picture is excluded and stays in Supabase. A temporary Supabase backup is retained until the Drive copy is verified; it will not be deleted before that check.</p>
    <Field type="password" inputMode="numeric" maxLength={4} value={pin} onChange={event => setPin(event.target.value.replace(/\\D/g, "").slice(0,4))} placeholder="Director's 4-digit PIN" aria-label="Director's four-digit PIN" />
    {error ? <p role="alert" className="mt-2 text-sm text-miss">{error}</p> : null}
    {message ? <p role="status" className="mt-2 text-sm font-semibold text-clinic">{message}</p> : null}
    <Btn className="mt-3 w-full" disabled={busy || pin.length !== 4} onClick={() => void finalize()}>{busy ? "Moving pictures…" : "Use Director PIN to finalize move"}</Btn>
  </Card>;
}

function AdvertAudioControls() {
  const [items, setItems] = useState<ClinicAdminAdvert[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await loadAdminClinicAdverts());
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Advert controls could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const toggle = async (item: ClinicAdminAdvert) => {
    setBusyId(item.id);
    setError("");
    try {
      await setClinicAdvertAudioOverride(item.id, !item.audio_override_enabled);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Advert audio setting could not be changed.");
    } finally {
      setBusyId(null);
    }
  };
  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Per-advert sound override</h3>
        <Btn tone="ghost" onClick={() => void refresh()} disabled={loading}>Refresh</Btn>
      </div>
      <p className="mt-1 text-xs text-muted">Sound is OFF by default. Turn it on manually for an individual advert only after its video has been approved in Drive media review. Playback is never automatic.</p>
      {loading ? <p className="mt-2 text-sm text-muted">Loading adverts…</p> : null}
      {error ? <p role="alert" className="mt-2 text-sm text-miss">{error}</p> : null}
      {!loading && items.length === 0 ? <p className="mt-2 text-sm text-muted">No advert requests are recorded yet.</p> : null}
      {items.map((item) => (
        <div key={item.id} className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line p-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{item.sponsor}</p>
            <p className="text-xs text-muted">Status: {item.status}</p>
            <p className="text-xs font-semibold">{item.audio_override_enabled ? "Sound override ON" : "Sound override OFF"}</p>
          </div>
          <Btn
            tone={item.audio_override_enabled ? "clinic" : "ghost"}
            disabled={busyId === item.id}
            onClick={() => void toggle(item)}
          >
            {busyId === item.id ? "Saving…" : item.audio_override_enabled ? "Turn sound OFF" : "Turn sound ON"}
          </Btn>
        </div>
      ))}
    </Card>
  );
}

function CoinGiftControls() {
  const [clinicId, setClinicId] = useState("");
  const [allActive, setAllActive] = useState(false);
  const [amount, setAmount] = useState("100");
  const [expiresAt, setExpiresAt] = useState(() => {
    const date = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date.toISOString().slice(0,16);
  });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [permissionClinicId, setPermissionClinicId] = useState("");
  const [permissionMessage, setPermissionMessage] = useState("");
  const [permissionBusy, setPermissionBusy] = useState(false);
  const submit = async () => {
    const coins = Number(amount);
    if (!Number.isInteger(coins) || coins < 1 || coins > 100000) { setError("Enter a valid coin amount."); return; }
    if (!allActive && !clinicId.trim()) { setError("Enter the recipient's Clinic ID or select all active accounts."); return; }
    if (!expiresAt || new Date(expiresAt).getTime() <= Date.now()) { setError("Choose an expiry date in the future."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await giftClinicCoins({
        clinicId: allActive ? undefined : clinicId.trim(),
        allActive,
        amount: coins,
        expiresAt: new Date(expiresAt).toISOString(),
        note,
      });
      setMessage(`Gift sent to ${result.recipients} account(s): ${result.coins_per_person} bonus coins each. Total: ${result.total_coins}. Expires ${new Date(result.expires_at).toLocaleString()}.`);
      setClinicId(""); setNote("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The coin gift could not be sent.");
    } finally { setBusy(false); }
  };
  return (
    <Card>
      <h3 className="font-semibold">Gift bonus coins</h3>
      <p className="mt-1 text-xs text-muted">Gifted coins expire on the date you choose. New coin purchases are disabled. Existing historical balances remain recorded.</p>
      <label className="mt-3 flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" checked={allActive} onChange={(event) => setAllActive(event.target.checked)} />
        Gift every active account
      </label>
      {!allActive ? <Field className="mt-2" value={clinicId} onChange={(event) => setClinicId(event.target.value)} placeholder="Recipient Clinic ID" aria-label="Recipient Clinic ID" /> : null}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className="text-xs font-semibold">Coins per person
          <Field className="mt-1" type="number" min="1" max="100000" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </label>
        <label className="text-xs font-semibold">Expires on
          <Field className="mt-1" type="datetime-local" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} />
        </label>
      </div>
      <Field className="mt-2" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Reason for the gift (optional)" aria-label="Gift reason" />
      {error ? <p role="alert" className="mt-2 text-sm text-miss">{error}</p> : null}
      {message ? <p role="status" className="mt-2 text-sm font-semibold text-clinic">{message}</p> : null}
      <Btn className="mt-3 w-full" tone="clinic" disabled={busy} onClick={() => void submit()}>{busy ? "Sending gift…" : "Send bonus coins"}</Btn>
      <div className="mt-4 border-t border-line pt-3">
        <p className="text-sm font-semibold">Allow another account to gift coins</p>
        <Field className="mt-2" value={permissionClinicId} onChange={(event) => setPermissionClinicId(event.target.value)} placeholder="Account Clinic ID" aria-label="Account to grant coin-gifting permission" />
        <div className="mt-2 flex gap-2">
          <Btn tone="ghost" disabled={permissionBusy || !permissionClinicId.trim()} onClick={async () => {
            setPermissionBusy(true); setPermissionMessage("");
            try { await setClinicCoinGiftPermission(permissionClinicId.trim(), true); setPermissionMessage("Coin-gifting permission granted."); }
            catch (cause) { setPermissionMessage(cause instanceof Error ? cause.message : "Permission could not be granted."); }
            finally { setPermissionBusy(false); }
          }}>Grant permission</Btn>
          <Btn tone="miss" disabled={permissionBusy || !permissionClinicId.trim()} onClick={async () => {
            setPermissionBusy(true); setPermissionMessage("");
            try { await setClinicCoinGiftPermission(permissionClinicId.trim(), false); setPermissionMessage("Coin-gifting permission removed."); }
            catch (cause) { setPermissionMessage(cause instanceof Error ? cause.message : "Permission could not be removed."); }
            finally { setPermissionBusy(false); }
          }}>Remove</Btn>
        </div>
        {permissionMessage ? <p role="status" className="mt-2 text-xs text-muted">{permissionMessage}</p> : null}
      </div>
    </Card>
  );
}

function DeskRules({ lead }: { lead: boolean }) {
  const fees = useClinic((s) => s.fees);
  const setFees = useClinic((s) => s.setFees);
  const people = useClinic((s) => s.people);
  const suspensions = useClinic((s) => s.suspensions);
  const suspendUser = useClinic((s) => s.suspendUser);
  const clearSuspend = useClinic((s) => s.clearSuspend);
  const teacherComp = useClinic((s) => s.teacherComp);
  const setTeacherComp = useClinic((s) => s.setTeacherComp);
  const [who, setWho] = useState(people[0]?.id ?? "");
  const [span, setSpan] = useState("7 days");
  const active = (role: string) =>
    suspensions.filter((row) => people.find((p) => p.id === row.userId)?.role === role);
  return (
    <>
      {lead ? (
        <Card>
          <h3 className="font-semibold">Fees and tax</h3>
          <p className="mt-1 text-xs text-muted">Fixed until you change them. Tax comes off teacher pay at month end. Only Director and Lead see the salary list.</p>
          <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
            {(["naira", "coins", "usd", "taxPct"] as const).map((key) => (
              <label key={key}>
                {key}
                <input className="mt-1 min-h-11 w-full rounded-2xl border border-line px-3" type="number" value={fees[key]} onChange={(e) => setFees({ [key]: Number(e.target.value) || 0 })} />
              </label>
            ))}
          </div>
          <p className="mt-3 text-sm">Salary amounts and actual Paystack transfers are managed in the Director → Payroll desk. Lead/Admin cannot initiate or approve salary transfers from this legacy panel.</p>
        </Card>
      ) : null}
      <Card>
        <h3 className="font-semibold">Suspensions</h3>
        <p className="text-xs text-muted">Hours, days, weeks, months, years, or permanent. Lists stay split by role.</p>
        <select className="mt-2 min-h-11 w-full rounded-2xl border border-line bg-card px-3" value={who} onChange={(e) => setWho(e.target.value)}>
          {people.map((p) => (
            <option key={p.id} value={p.id}>{p.fullName} · {p.role}</option>
          ))}
        </select>
        <select className="mt-2 min-h-11 w-full rounded-2xl border border-line bg-card px-3" value={span} onChange={(e) => setSpan(e.target.value)}>
          {["6 hours", "7 days", "2 weeks", "1 month", "1 year", "permanent"].map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <Btn className="mt-2" onClick={() => {
          const hours = span === "6 hours" ? 6 : span === "7 days" ? 24 * 7 : span === "2 weeks" ? 24 * 14 : span === "1 month" ? 24 * 30 : span === "1 year" ? 24 * 365 : 0;
          suspendUser(who, hours ? Date.now() + hours * 3600_000 : null, span);
        }}>Suspend</Btn>
        {(["teacher", "student", "parent"] as const).map((role) => (
          <div key={role} className="mt-3">
            <p className="text-xs font-semibold uppercase">{role}s</p>
            {active(role).length === 0 ? <p className="text-sm text-muted">None</p> : active(role).map((row) => (
              <button key={row.userId} className="mt-1 block text-sm underline" onClick={() => clearSuspend(row.userId)}>
                {row.userId} · {row.note} · lift
              </button>
            ))}
          </div>
        ))}
      </Card>
      {lead ? (
        <Card>
          <h3 className="font-semibold">Teacher Sunday papers</h3>
          <p className="text-xs text-muted">Default 3pm, 4pm, 5pm. ++ questions stay in the finals.</p>
          {(["state", "interstate", "national"] as const).map((key) => (
            <label key={key} className="mt-2 block text-sm">
              {key}
              <input className="mt-1 min-h-11 w-full rounded-2xl border border-line px-3" value={teacherComp[key]} onChange={(e) => setTeacherComp({ [key]: e.target.value })} />
            </label>
          ))}
        </Card>
      ) : null}
    </>
  );
}


type ClinicSecurityReport = {
  id: string;
  clinic_id: string;
  created_at: string;
  status: "open" | "reviewed";
  attempt: {
    attempted_phone: string | null;
    attempted_phone_verified: boolean;
    failed_attempt_count: number;
    created_at: string;
    locked_until: string | null;
    event_type: string;
  } | null;
};

function ClinicSecurityReports() {
  const [reports, setReports] = useState<ClinicSecurityReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    if (!supabase) {
      setError("Secure administrator sign-in is not configured.");
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error: invokeError } = await supabase.functions.invoke("clinic-security-notifications", {
      body: { action: "admin_list_reports" },
    });
    if (invokeError) {
      setError("The security report queue is available only to an authorised global Director, Lead or Admin.");
      setLoading(false);
      return;
    }
    setReports(Array.isArray(data?.reports) ? data.reports : []);
    setError("");
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadReports();
    const refresh = window.setInterval(() => void loadReports(), 30_000);
    return () => window.clearInterval(refresh);
  }, [loadReports]);

  const markReviewed = async (id: string) => {
    if (!supabase) return;
    setUpdatingId(id);
    const { error: invokeError } = await supabase.functions.invoke("clinic-security-notifications", {
      body: { action: "admin_mark_reviewed", report_id: id },
    });
    setUpdatingId(null);
    if (invokeError) {
      setError("The report could not be updated. Please refresh and try again.");
      return;
    }
    setReports((rows) => rows.map((row) => row.id === id ? { ...row, status: "reviewed" } : row));
  };

  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Reported suspicious sign-ins</h3>
        <Btn tone="ghost" onClick={() => void loadReports()} disabled={loading}>Refresh</Btn>
      </div>
      <p className="mt-1 text-xs text-muted">Private queue. Only authorised global Directors, Leads and Admins can view the attempted phone number and whether it is verified.</p>
      {loading ? <p className="mt-3 text-sm text-muted">Loading reports…</p> : null}
      {error ? <p className="mt-3 text-sm text-miss">{error}</p> : null}
      {!loading && !error && reports.length === 0 ? <p className="mt-3 text-sm text-muted">There are no reports yet.</p> : null}
      {reports.map((report) => (
        <div key={report.id} className="mt-3 rounded-xl border border-line p-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold">Clinic ID: {report.clinic_id}</p>
              <p className="text-xs text-muted">Reported: {new Date(report.created_at).toLocaleString()}</p>
            </div>
            <span className={report.status === "open" ? "text-xs font-bold text-miss" : "text-xs font-semibold text-clinic"}>{report.status === "open" ? "OPEN" : "REVIEWED"}</span>
          </div>
          <p className="mt-2 text-sm">Attempted phone ({report.attempt?.attempted_phone_verified ? "verified" : "not verified"}): {report.attempt?.attempted_phone ? <a className="font-semibold underline underline-offset-2" href={`tel:${report.attempt.attempted_phone}`}>{report.attempt.attempted_phone}</a> : <strong>No registered phone number was available</strong>}</p>
          <p className="text-sm">Failed attempts: {report.attempt?.failed_attempt_count ?? "Not available"}</p>
          <p className="text-xs text-muted">Attempt time: {report.attempt ? new Date(report.attempt.created_at).toLocaleString() : "Not available"}</p>
          {report.attempt?.locked_until ? <p className="mt-1 text-xs text-miss">Account lockout until {new Date(report.attempt.locked_until).toLocaleString()}</p> : null}
          {report.status === "open" ? <Btn className="mt-3" tone="paper" disabled={updatingId === report.id} onClick={() => void markReviewed(report.id)}>{updatingId === report.id ? "Saving…" : "Mark reviewed"}</Btn> : null}
        </div>
      ))}
    </Card>
  );
}


export function MultiplicationControls() {
  const [settings, setSettings] = useState({
    enabled: true, competition_minute: 30, progressive_per_hour: 2,
    school_start_hour: 7, school_end_hour: 15,
    level1_seconds: 20, level2_seconds: 12, level3_seconds: 8,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    void (async () => {
      if (!supabase) { setError("Multiplication settings are unavailable."); setLoading(false); return; }
      const { data, error: rpcError } = await supabase.rpc("mc_get_multiplication_settings");
      if (!live) return;
      if (rpcError) setError(rpcError.message);
      else if (data) setSettings((current) => ({ ...current, ...data }));
      setLoading(false);
    })();
    return () => { live = false; };
  }, []);
  const save = async () => {
    if (!supabase) return;
    setSaving(true); setError(""); setMessage("");
    try {
      const { data, error: rpcError } = await supabase.rpc("mc_update_multiplication_settings", {
        p_enabled: settings.enabled,
        p_competition_minute: settings.competition_minute,
        p_progressive_per_hour: settings.progressive_per_hour,
        p_school_start_hour: settings.school_start_hour,
        p_school_end_hour: settings.school_end_hour,
        p_level1_seconds: settings.level1_seconds,
        p_level2_seconds: settings.level2_seconds,
        p_level3_seconds: settings.level3_seconds,
      });
      if (rpcError) throw rpcError;
      if (data !== true) throw new Error("The settings were not saved.");
      setMessage("Multiplication settings saved.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Settings could not be saved."); }
    finally { setSaving(false); }
  };
  const numberField = (key: "competition_minute" | "progressive_per_hour" | "school_start_hour" | "school_end_hour" | "level1_seconds" | "level2_seconds" | "level3_seconds", label: string, min: number, max: number, suffix = "") => (
    <label className="block text-xs font-semibold">{label}
      <Field className="mt-1" type="number" min={min} max={max} value={settings[key]} onChange={(event) => setSettings((current) => ({ ...current, [key]: Number(event.target.value) }))} />
      {suffix ? <span className="mt-1 block text-[11px] font-normal text-muted">{suffix}</span> : null}
    </label>
  );
  return (
    <Card>
      <h3 className="font-semibold">Multiplication table schedule and difficulty</h3>
      <p className="mt-1 text-xs text-muted">These settings control the personal progressive sessions and the separate hourly state/national challenge. Times use Nigeria time (Africa/Lagos).</p>
      {loading ? <p className="mt-2 text-sm text-muted">Loading settings…</p> : <>
        <label className="mt-3 flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={settings.enabled} onChange={(event) => setSettings((current) => ({ ...current, enabled: event.target.checked }))} />
          Enable multiplication activities
        </label>
        <div className="mt-3 grid grid-cols-2 gap-3">
          {numberField("competition_minute", "Hourly challenge minute", 0, 59, "Default 30 means 4:30, 5:30, 6:30…")}
          {numberField("progressive_per_hour", "Progressive sessions per hour", 0, 6, "Default: 2 personal sessions")}
          {numberField("school_start_hour", "School starts (hour)", 0, 23, "Default 07:00")}
          {numberField("school_end_hour", "School ends (hour)", 1, 24, "Default 15:00")}
        </div>
        <h4 className="mt-4 text-sm font-semibold">Time allowed per answer</h4>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {numberField("level1_seconds", "Level 1", 5, 60, "Seconds")}
          {numberField("level2_seconds", "Level 2", 5, 60, "Seconds")}
          {numberField("level3_seconds", "Level 3", 5, 60, "Seconds")}
        </div>
        <p className="mt-2 text-xs text-muted">Defaults are 20 seconds for Level 1, 12 seconds for Level 2, and 8 seconds for Level 3. The third level is the shortest.</p>
        {error ? <p role="alert" className="mt-2 text-sm text-miss">{error}</p> : null}
        {message ? <p className="mt-2 text-sm text-clinic">{message}</p> : null}
        <Btn className="mt-3 w-full" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save multiplication settings"}</Btn>
      </>}
    </Card>
  );
}



function PinRecoveryQueue() {
  const [items, setItems] = useState<Array<{id:string;clinic_id:string;full_name:string;account_role:string;phone:string;recovery_method:string;status:string;delivery_status:string;created_at:string}>>([]);
  const [pins, setPins] = useState<Record<string,string>>({});
  const [notes, setNotes] = useState<Record<string,string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    if (!supabase) { setError("Secure recovery service is unavailable."); setLoading(false); return; }
    setLoading(true);
    const { data, error: invokeError } = await supabase.functions.invoke("clinic-pin-recovery", { body: { action: "admin_list" } });
    if (invokeError || data?.ok !== true) setError(typeof data?.error === "string" ? data.error : "Recovery requests could not be loaded.");
    else { setItems((data.requests ?? []).filter((item: any) => item.recovery_method === "administrator" || ["failed", "unavailable"].includes(item.delivery_status))); setError(""); }
    setLoading(false);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const reset = async (id:string) => {
    const pin = pins[id] ?? "";
    if (!/^\\d{4}$/.test(pin)) { setError("Enter a four-digit temporary PIN."); return; }
    if ((notes[id] ?? "").trim().length < 8) { setError("Record how the member's identity was verified before resetting the PIN."); return; }
    setBusyId(id); setError("");
    const { data, error: invokeError } = await supabase!.functions.invoke("clinic-pin-recovery", { body: { action: "admin_reset_pin", request_id: id, new_pin: pin, admin_note: notes[id] ?? "" } });
    setBusyId(null);
    if (invokeError || data?.ok !== true) { setError(typeof data?.error === "string" ? data.error : "The PIN could not be reset."); return; }
    setPins(prev => ({ ...prev, [id]: "" }));
    await refresh();
  };
  return <Card>
    <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">PIN recovery requests</h3><Btn tone="ghost" onClick={() => void refresh()} disabled={loading}>Refresh</Btn></div>
    <p className="mt-1 text-xs text-muted">For members without a verified recovery email or whose code could not be delivered. Call the member, ask identity-check questions, and record the question and answer before issuing a temporary PIN. The system never displays the old PIN.</p>
    {error ? <p role="alert" className="mt-2 text-sm text-miss">{error}</p> : null}
    {loading ? <p className="mt-3 text-sm text-muted">Loading requests…</p> : null}
    {!loading && items.length === 0 ? <p className="mt-3 text-sm text-muted">There are no pending PIN recovery requests.</p> : null}
    {items.map(item => <div key={item.id} className="mt-3 space-y-2 rounded-xl border border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{item.full_name} · {item.clinic_id}</strong><span className="text-xs text-muted">{item.status} · {item.delivery_status}</span></div>
      <p className="text-xs text-muted">{item.account_role} · {item.phone || "No registered phone"} · {new Date(item.created_at).toLocaleString()}</p>
       {item.phone ? <a className="inline-flex rounded-lg border border-line px-3 py-2 text-sm font-semibold text-clinic" href={`tel:${item.phone}`}>Call member</a> : null}
      <Field value={pins[item.id] ?? ""} onChange={e => setPins(prev => ({...prev,[item.id]:e.target.value.replace(/\\D/g,"").slice(0,4)}))} inputMode="numeric" placeholder="Set 4-digit temporary PIN" aria-label="Temporary PIN" />
      <Field value={notes[item.id] ?? ""} onChange={e => setNotes(prev => ({...prev,[item.id]:e.target.value}))} placeholder="Required: record the identity-check question and the member's answer" aria-label="Identity verification record" />
      <Btn className="w-full" disabled={busyId===item.id || (pins[item.id] ?? "").length!==4} onClick={() => void reset(item.id)}>{busyId===item.id ? "Resetting PIN…" : "Verify identity and reset PIN"}</Btn>
    </div>)}
  </Card>;
}

function ClaimSpacePanel() {
  const [summary, setSummary] = useState<{notifications_total:number;notifications_expired:number;notifications_important:number;drive_connected:boolean;drive_email:string|null;automatic_retention:string}|null>(null);
  const [pin, setPin] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const refresh = useCallback(async () => {
    if (!supabase) { setError("Supabase is unavailable."); setLoading(false); return; }
    setLoading(true); setError("");
    const { data, error: invokeError } = await supabase.functions.invoke("claim-space", { body: { action: "summary" } });
    if (invokeError || data?.ok !== true) setError(typeof data?.error === "string" ? data.error : "Claim Space summary could not be loaded.");
    else setSummary(data);
    setLoading(false);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const clean = async () => {
    if (!/^\\d{4}$/.test(pin)) { setError("Enter your four-digit Director PIN."); return; }
    if (!window.confirm("Clean only non-important notifications older than 48 hours? Profiles, learning records, scores, assignments and account data will not be deleted.")) return;
    if (!supabase) return;
    setBusy(true); setError(""); setMessage("");
    const { data, error: invokeError } = await supabase.functions.invoke("claim-space", { body: { action: "cleanup_notifications", pin } });
    setBusy(false); setPin("");
    if (invokeError || data?.ok !== true) { setError(typeof data?.error === "string" ? data.error : "The cleanup was not completed."); return; }
    setMessage("Cleaned " + Number(data.deleted_count ?? 0) + " expired notification(s). Important notifications were preserved.");
    await refresh();
  };
  return <Card>
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-semibold">Claim Space</h3>
      <Btn tone="ghost" onClick={() => void refresh()} disabled={loading || busy}>Refresh</Btn>
    </div>
    <p className="mt-1 text-sm text-muted">Review Supabase space and safely clear expired temporary notifications. This panel cannot delete profiles, account records, learning progress, competition results or financial records.</p>
    {loading ? <p className="mt-3 text-sm text-muted">Checking Supabase…</p> : null}
    {summary ? <div className="mt-3 grid grid-cols-2 gap-2">
      <div className="rounded-xl bg-mist p-3"><p className="text-xs text-muted">Notifications saved</p><p className="text-2xl font-bold tabular-nums">{summary.notifications_total}</p></div>
      <div className="rounded-xl bg-mist p-3"><p className="text-xs text-muted">Expired and cleanable</p><p className="text-2xl font-bold tabular-nums">{summary.notifications_expired}</p></div>
      <div className="rounded-xl bg-mist p-3"><p className="text-xs text-muted">Important notifications</p><p className="text-2xl font-bold tabular-nums">{summary.notifications_important}</p></div>
      <div className="rounded-xl bg-mist p-3"><p className="text-xs text-muted">Google Drive archive</p><p className="text-sm font-bold">{summary.drive_connected ? "Connected" : "Not connected"}</p>{summary.drive_email ? <p className="text-xs text-muted">{summary.drive_email}</p> : null}</div>
    </div> : null}
    <p className="mt-3 text-xs text-muted">Automatic retention: non-important notifications are deleted after 48 hours. Important notifications are retained.</p>
    <div className="mt-3 space-y-2">
      <Field type="password" inputMode="numeric" maxLength={4} value={pin} onChange={e => setPin(e.target.value.replace(/\\D/g,"").slice(0,4))} placeholder="Enter Director PIN to clean" aria-label="Director PIN" />
      <Btn className="w-full" tone="miss" disabled={busy || loading || !summary || summary.notifications_expired === 0 || pin.length !== 4} onClick={() => void clean()}>{busy ? "Cleaning…" : "Verify PIN and clean expired notifications"}</Btn>
    </div>
    {error ? <p role="alert" className="mt-2 text-sm text-miss">{error}</p> : null}
    {message ? <p role="status" className="mt-2 text-sm text-clinic">{message}</p> : null}
  </Card>;
}

export function CounsellingLibraryManager() {
  const [categories, setCategories] = useState<Array<{id:string;audience_role:string;category_key:string;label:string;sort_order:number;active:boolean}>>([]);
  const [videos, setVideos] = useState<Array<{id:string;title:string;youtube_video_id:string}>>([]);
  const [role, setRole] = useState<"student"|"parent"|"teacher">("student");
  const [label, setLabel] = useState("");
  const [videoId, setVideoId] = useState("");
  const [categoryKey, setCategoryKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const refresh = useCallback(async () => {
    if (!supabase) return;
    const [categoryResult, videoResult] = await Promise.all([
      supabase.from("mc_counseling_categories").select("id,audience_role,category_key,label,sort_order,active").order("audience_role").order("sort_order"),
      supabase.from("mc_lesson_videos").select("id,title,youtube_video_id").eq("is_published", true).order("title"),
    ]);
    if (categoryResult.error) throw categoryResult.error;
    if (videoResult.error) throw videoResult.error;
    setCategories((categoryResult.data ?? []) as typeof categories);
    setVideos((videoResult.data ?? []) as typeof videos);
  }, []);

  useEffect(() => { void refresh().catch((error) => setNote(error instanceof Error ? error.message : "Could not load Counselling library.")); }, [refresh]);

  const addCategory = async () => {
    const clean = label.trim();
    if (!supabase || clean.length < 2 || busy) return;
    setBusy(true); setNote("");
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Please sign in again.");
      const key = clean.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0,60);
      if (!key) throw new Error("Enter a valid category name.");
      const nextOrder = Math.max(0, ...categories.filter((item) => item.audience_role === role).map((item) => item.sort_order)) + 1;
      const { error } = await supabase.from("mc_counseling_categories").insert({ audience_role: role, category_key: key, label: clean, sort_order: nextOrder, created_by: auth.user.id });
      if (error) throw error;
      setLabel(""); await refresh(); setNote("Counselling category added.");
    } catch (error) { setNote(error instanceof Error ? error.message : "Could not add category."); }
    finally { setBusy(false); }
  };

  const attachVideo = async () => {
    if (!supabase || !videoId || !categoryKey || busy) return;
    setBusy(true); setNote("");
    try {
      const { error } = await supabase.from("mc_counseling_video_topics").upsert(
        { video_id: videoId, topic_key: categoryKey, audience_role: role },
        { onConflict: "video_id,topic_key,audience_role" },
      );
      if (error) throw error;
      setNote("Video attached to the selected audience and category.");
    } catch (error) { setNote(error instanceof Error ? error.message : "Could not attach video."); }
    finally { setBusy(false); }
  };

  const deactivate = async (id: string) => {
    if (!supabase || busy) return;
    setBusy(true); setNote("");
    try {
      const { error } = await supabase.from("mc_counseling_categories").update({ active: false, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
      await refresh(); setNote("Category hidden from the audience library.");
    } catch (error) { setNote(error instanceof Error ? error.message : "Could not update category."); }
    finally { setBusy(false); }
  };

  const roleCategories = categories.filter((item) => item.audience_role === role && item.active);
  return <Card>
    <h3 className="font-semibold">Counselling categories and video libraries</h3>
    <p className="mt-1 text-sm text-muted">Create as many categories as needed for each audience. Attach already-published YouTube lesson videos to the matching role and category; each role sees only its own library.</p>
    <label className="mt-3 block text-sm font-semibold">Audience
      <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={role} onChange={(event) => { setRole(event.target.value as typeof role); setCategoryKey(""); }}>
        <option value="student">Students</option><option value="parent">Parents</option><option value="teacher">Teachers</option>
      </select>
    </label>
    <div className="mt-3 flex gap-2">
      <Field className="min-w-0 flex-1" value={label} onChange={(event) => setLabel(event.target.value)} placeholder="New category name" aria-label="New category name" />
      <Btn disabled={busy || label.trim().length < 2} onClick={() => void addCategory()}>Add</Btn>
    </div>
    <div className="mt-3 space-y-2">
      {roleCategories.map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-lg border border-line p-2 text-sm"><span className="font-semibold">{item.label}</span><Btn tone="ghost" disabled={busy} onClick={() => void deactivate(item.id)}>Hide</Btn></div>)}
      {!roleCategories.length ? <p className="text-xs text-muted">No active categories for this audience.</p> : null}
    </div>
    <div className="mt-4 border-t border-line pt-3">
      <h4 className="font-semibold">Attach a video</h4>
      <label className="mt-2 block text-sm font-semibold">Category
        <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={categoryKey} onChange={(event) => setCategoryKey(event.target.value)}>
          <option value="">Choose category</option>{roleCategories.map((item) => <option key={item.id} value={item.category_key}>{item.label}</option>)}
        </select>
      </label>
      <label className="mt-2 block text-sm font-semibold">Published YouTube video
        <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={videoId} onChange={(event) => setVideoId(event.target.value)}>
          <option value="">Choose video</option>{videos.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
      </label>
      <Btn className="mt-3 w-full" disabled={busy || !videoId || !categoryKey} onClick={() => void attachVideo()}>{busy ? "Saving…" : "Attach video to category"}</Btn>
    </div>
    {note ? <p role="status" className="mt-2 text-xs text-muted">{note}</p> : null}
  </Card>;
}


function DirectorAccountRegistration() {
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<"student"|"teacher"|"parent">("student");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [gender, setGender] = useState<"Male"|"Female">("Male");
  const [salutation, setSalutation] = useState("Mr");
  const [birthDate, setBirthDate] = useState("");
  const [country, setCountry] = useState("Nigeria");
  const [stateName, setStateName] = useState("");
  const [level, setLevel] = useState("1");
  const [teacherDegree, setTeacherDegree] = useState("NCE");
  const [teacherType, setTeacherType] = useState("subject_teacher");
  const [course, setCourse] = useState("Mathematics");
  const [teachesMath, setTeachesMath] = useState(true);
  const [scienceTeacher, setScienceTeacher] = useState(false);
  const [marital, setMarital] = useState("Married");
  const [children, setChildren] = useState("0");
  const [qualification, setQualification] = useState("Secondary school graduate");
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setError(""); setMessage("");
    if (!fullName.trim() || phone.replace(/\D/g,"").length < 8 || !/^\d{4}$/.test(pin) || !birthDate || !accepted) {
      setError("Complete the name, phone, four-digit PIN, date of birth and policy confirmation."); return;
    }
    const [year, month, day] = birthDate.split("-").map(Number);
    const now = new Date(); let age = now.getUTCFullYear()-year;
    if (now.getUTCMonth()+1<month || (now.getUTCMonth()+1===month && now.getUTCDate()<day)) age--;
    if (age < 5 || age > 99) { setError("The date of birth must give an age between 5 and 99."); return; }
    if (age < 18) { setError("For a person under 18, use the regular sign-up process so the required parent or legal guardian consent can be recorded."); return; }
    if (role === "teacher" && course.trim().length < 2) { setError("Enter the teacher's course of study."); return; }
    setBusy(true);
    try {
      if (!supabase) throw new Error("Secure Clinic connection is unavailable.");
      const { data, error: invokeError } = await supabase.functions.invoke("clinic-phone-register", { body: {
        director_create: true, role, full_name: fullName.trim(), phone: phone.replace(/\D/g,""), pin,
        gender, salutation: role === "student" ? "" : salutation, age,
        birth_year: year, birth_month: month, birth_day: day,
        academic_level: role === "student" ? Number(level) : null, academic_track: null,
        marital_status: role === "parent" ? marital : null,
        number_of_children: role === "parent" ? Number(children) : null,
        parent_qualification: role === "parent" ? qualification : null,
        occupation: null, is_single_parent: null, wants_to_link_children: role === "parent" ? false : null,
        requested_child_clinic_id: null,
        teacher_highest_degree: role === "teacher" ? teacherDegree : undefined,
        teacher_type: role === "teacher" ? teacherType : undefined,
        teacher_course_of_study: role === "teacher" ? course.trim() : undefined,
        teacher_teaches_mathematics: role === "teacher" ? teachesMath : undefined,
        teacher_is_science_teacher: role === "teacher" ? scienceTeacher : undefined,
        solve_difficult_questions_opt_in: false,
        state: stateName, country,
        terms_version: "2026-12-09-v2", privacy_version: "2026-12-09-v2", payment_policy_version: "2026-12-09-v2",
        guardian_consent: false, guardian_name: "", guardian_relationship: "", guardian_phone: "",
      }});
      if (invokeError || data?.ok !== true) throw new Error(data?.error || invokeError?.message || "Account creation failed.");
      setMessage(role[0].toUpperCase()+role.slice(1)+" account created successfully. Clinic ID: "+data.clinic_id+". The Director remains signed in.");
      setFullName(""); setPhone(""); setPin(""); setBirthDate(""); setAccepted(false);
    } catch (e) { setError(e instanceof Error ? e.message : "Account creation failed."); }
    finally { setBusy(false); }
  };
  return <Card>
    <h3 className="font-semibold">Create a Student, Teacher or Parent account</h3>
    <p className="mt-1 text-sm text-muted">Register someone directly from the Director Home page. Their phone number and four-digit PIN become their sign-in credentials. Your Director session stays active.</p>
    <Btn className="mt-3 w-full" onClick={() => setOpen(v => !v)}>{open ? "Close registration" : "Open account registration"}</Btn>
    {open ? <form onSubmit={submit} className="mt-4 space-y-3">
      <label className="block text-sm font-semibold">Account type<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={role} onChange={e=>setRole(e.target.value as typeof role)}><option value="student">Student</option><option value="teacher">Teacher</option><option value="parent">Parent</option></select></label>
      <label className="block text-sm font-semibold">Full name<Field className="mt-1" value={fullName} onChange={e=>setFullName(e.target.value)} placeholder="Full name"/></label>
      <label className="block text-sm font-semibold">Phone number<Field className="mt-1" type="tel" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="Registered phone number"/></label>
      <label className="block text-sm font-semibold">Set four-digit login PIN<Field className="mt-1" type="password" inputMode="numeric" maxLength={4} value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,"").slice(0,4))} placeholder="4 digits"/></label>
      <label className="block text-sm font-semibold">Date of birth<Field className="mt-1" type="date" value={birthDate} onChange={e=>setBirthDate(e.target.value)}/></label>
      <label className="block text-sm font-semibold">Gender<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={gender} onChange={e=>setGender(e.target.value as "Male"|"Female")}><option>Male</option><option>Female</option></select></label>
      {role !== "student" ? <label className="block text-sm font-semibold">Title<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={salutation} onChange={e=>setSalutation(e.target.value)}><option>Mr</option><option>Miss</option><option>Mrs</option></select></label> : null}
      {role === "student" ? <label className="block text-sm font-semibold">Academic level<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={level} onChange={e=>setLevel(e.target.value)}><option value="1">Level 1</option><option value="2">Level 2</option></select></label> : null}
      {role === "parent" ? <>
        <label className="block text-sm font-semibold">Marital status<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={marital} onChange={e=>setMarital(e.target.value)}><option>Married</option><option>Divorced</option></select></label>
        <label className="block text-sm font-semibold">Number of children<Field className="mt-1" type="number" min="0" max="30" value={children} onChange={e=>setChildren(e.target.value)}/></label>
        <label className="block text-sm font-semibold">Highest academic qualification<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={qualification} onChange={e=>setQualification(e.target.value)}><option>Primary school graduate</option><option>Secondary school graduate</option><option>First degree (Bachelor's degree)</option><option>Second degree (Master's degree)</option><option>Third degree (Doctorate/PhD)</option></select></label>
      </> : null}
      {role === "teacher" ? <>
        <label className="block text-sm font-semibold">Highest teaching qualification<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={teacherDegree} onChange={e=>setTeacherDegree(e.target.value)}>{["NCE","ND","HND","Bachelor's degree","PGDE","Master's degree","Doctorate/PhD","Other"].map(x=><option key={x}>{x}</option>)}</select></label>
        <label className="block text-sm font-semibold">Teacher type<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={teacherType} onChange={e=>setTeacherType(e.target.value)}><option value="subject_teacher">Subject teacher</option><option value="class_teacher">Class teacher</option></select></label>
        <label className="block text-sm font-semibold">Course of study<Field className="mt-1" value={course} onChange={e=>setCourse(e.target.value)}/></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={teachesMath} onChange={e=>setTeachesMath(e.target.checked)}/> Teaches Mathematics</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={scienceTeacher} onChange={e=>setScienceTeacher(e.target.checked)}/> Science teacher</label>
      </> : null}
      <label className="block text-sm font-semibold">State / Region<Field className="mt-1" value={stateName} onChange={e=>setStateName(e.target.value)} placeholder="State"/></label>
      <label className="block text-sm font-semibold">Country<Field className="mt-1" value={country} onChange={e=>setCountry(e.target.value)} /></label>
      <label className="flex items-start gap-2 text-xs text-muted"><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)}/> I confirm that the person (and parent/guardian where applicable) has reviewed and accepted the current Terms, Privacy and Payments policies.</label>
      {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
      {message ? <p role="status" className="rounded-xl bg-mist p-3 text-sm font-semibold text-clinic">{message}</p> : null}
      <Btn type="submit" className="w-full" disabled={busy}>{busy ? "Creating account…" : "Create account"}</Btn>
    </form> : null}
  </Card>;
}

type ClinicCallPermissions = {
  customerCare:boolean;
  adminToAdmin:boolean;
  adminToGlobalDirector:boolean;
  parentToParent:boolean;
  teacherToTeacher:boolean;
  studentToStudent:boolean;
  parentToStudent:boolean;
  parentToTeacher:boolean;
  teacherToStudent:boolean;
};

function CallPermissionsControl() {
  const [permissions,setPermissions]=useState<ClinicCallPermissions|null>(null);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [message,setMessage]=useState("");
  useEffect(()=>{
    let active=true;
    void (async()=>{
      if(!supabase){if(active){setMessage("Secure calling settings are unavailable.");setLoading(false);}return;}
      const {data,error}=await supabase.functions.invoke("care-live",{body:{op:"get_permissions"}});
      if(!active)return;
      if(error||data?.error){setMessage(data?.error||error?.message||"Calling settings could not be loaded.");setLoading(false);return;}
      setPermissions(data.permissions as ClinicCallPermissions);
      setLoading(false);
    })();
    return ()=>{active=false;};
  },[]);
  const update=async(key:keyof ClinicCallPermissions,value:boolean)=>{
    if(!permissions||saving||!supabase)return;
    const next={...permissions,[key]:value};
    setSaving(true);setMessage("");
    const {data,error}=await supabase.functions.invoke("care-live",{body:{op:"set_permissions",permissions:next}});
    if(error||data?.error){setMessage(data?.error||error?.message||"The permission was not saved.");}
    else {setPermissions(next);setMessage("Calling permission saved.");}
    setSaving(false);
  };
  const rows:Array<[keyof ClinicCallPermissions,string,string]>=[
    ["customerCare","Customer Care ↔ customer","Allow Customer Care to call customers and customers to call Customer Care."],
    ["adminToAdmin","Admin ↔ admin","Allow authorised management accounts to call one another."],
    ["adminToGlobalDirector","Admin ↔ Global Director","Allow administrators to call the Global Director."],
    ["parentToParent","Parent ↔ parent","OFF initially."],
    ["teacherToTeacher","Teacher ↔ teacher","OFF initially."],
    ["studentToStudent","Student ↔ student","OFF initially."],
    ["parentToStudent","Parent ↔ student","OFF initially."],
    ["parentToTeacher","Parent ↔ teacher","OFF initially."],
    ["teacherToStudent","Teacher ↔ student","OFF initially."],
  ];
  return <Card>
    <h3 className="font-semibold">Audio and video call permissions</h3>
    <p className="mt-1 text-xs text-muted">These switches control both audio and video calls. Changes are saved and enforced by the secure calling service, not just hidden in the interface.</p>
    {loading?<p className="mt-3 text-sm text-muted">Loading live calling permissions…</p>:null}
    {permissions? <div className="mt-3 space-y-2">{rows.map(([key,label,description])=><label key={key} className="flex items-center justify-between gap-3 rounded-xl border border-line p-3">
      <span className="min-w-0"><span className="block text-sm font-semibold">{label}</span><span className="block text-xs text-muted">{description}</span></span>
      <input type="checkbox" className="size-5 shrink-0 accent-clinic" checked={permissions[key]} disabled={saving} onChange={event=>void update(key,event.target.checked)} aria-label={`Enable ${label}`}/>
    </label>)}</div>:null}
    {message?<p role="status" className="mt-2 text-xs text-muted">{message}</p>:null}
    {saving?<p className="mt-1 text-xs text-muted">Saving securely…</p>:null}
  </Card>;
}

export function AdminScreen() {
  const me = useClinic((s) => s.me());
  const hidden = useClinic((s) => s.hidden);
  const focusNavigation = useClinic((s) => s.focusNavigation);
  const setFocusNavigation = useClinic((s) => s.setFocusNavigation);
  const setHidden = useClinic((s) => s.setHidden);
  const killChat = useClinic((s) => s.killChat);
  const killAssignments = useClinic((s) => s.killAssignments);
  const killDrills = useClinic((s) => s.killDrills);
  const setKill = useClinic((s) => s.setKill);
  const uploadsSuspended = useClinic((s) => s.uploadsSuspended);
  const chatSuspended = useClinic((s) => s.chatSuspended);
  const setFlag = useClinic((s) => s.setFlag);
  const vaults = useClinic((s) => s.vaults);
  const saveVault = useClinic((s) => s.saveVault);
  const removeVault = useClinic((s) => s.removeVault);
  const people = useClinic((s) => s.people);
  const setSubAdmin = useClinic((s) => s.setSubAdmin);
  const messages = useClinic((s) => s.messages);
  const restore = useClinic((s) => s.restoreMessage);
  const cleaner = useClinic((s) => s.cleaner);
  const broadcast = useClinic((s) => s.broadcast);
  const banners = useClinic((s) => s.banners);
  const setBanners = useClinic((s) => s.setBanners);
  const channel = useClinic((s) => s.channelSource);
  const setChannel = useClinic((s) => s.setChannel);
  const setFilms = useClinic((s) => s.setFilms);
  const addQuestion = useClinic((s) => s.addQuestion);
  const graduationForce = useClinic((s) => s.graduationForce);
  const adverts = useClinic((s) => s.adverts);
  const setAdvert = useClinic((s) => s.setAdvert);
  const push = useClinic((s) => s.push);
  const [directorAccess, setDirectorAccess] = useState(false);
  const [staffAccess, setStaffAccess] = useState(false);
  const [directorAccessChecking, setDirectorAccessChecking] = useState(true);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const access = await getMyClinicStaffAccess();
        if (live) {
          setDirectorAccess(access.isDirector);
          setStaffAccess(access.canAccessLeadDesk);
        }
      } catch {
        if (live) {
          setDirectorAccess(false);
          setStaffAccess(false);
        }
      } finally {
        if (live) setDirectorAccessChecking(false);
      }
    })();
    return () => { live = false; };
  }, [me?.id]);
  const [title, setTitle] = useState("Clinic notice");
  const [body, setBody] = useState("Read this before you continue.");
  const [source, setSource] = useState(channel);
  const [pullNote, setPullNote] = useState("");
  const [prompt, setPrompt] = useState("");
  const [options, setOptions] = useState("10,20,30,40,50");
  const [correct, setCorrect] = useState<Choice>("C");
  const [level, setLevel] = useState<Level>(2);
  const [deskSection, setDeskSection] = useState<"controls"|"questionBank"|"finance"|"media"|"people"|"multiplication"|"security"|"claimSpace"|"live"|"advice"|"examination">("controls");
  const [deskSectionOpen, setDeskSectionOpen] = useState(false);
  const deskSections = [["controls","App controls"], ...(directorAccess ? [["live","Live session"] as const] : []), ...((directorAccess || ["lead","admin","lead_admin"].includes(me?.role??"")) ? [["advice","Advice requests"] as const] : []),...( ["admin","lead_admin","manager"].includes(me?.role??"") ? [["examination","Teacher Approver Examination"] as const] : []),["people","People & safety"],["security","PIN recovery"],["questionBank","Question Bank"],["media","Media & adverts"], ...(directorAccess ? [["multiplication","Multiplication"] as const] : []),["finance","Finance"], ...(directorAccess ? [["claimSpace","Claim Space"] as const] : [])] as const;
  const alphabeticFeatures = [...FEATURES].sort((a,b) => a.label.localeCompare(b.label));
  const alphabeticDeskSections = [...deskSections].sort((a,b) => a[1].localeCompare(b[1]));

  if (!me) return <Card>Sign in to access the Lead Desk.</Card>;
  if (directorAccessChecking) return <Card>Verifying your assigned Clinic permissions…</Card>;
  if (!staffAccess) return <Card>The Lead Desk is closed because this signed-in account has no authorised staff role grant.</Card>;
  const lead = me.role === "lead" || directorAccess;

  return (
    <div className="space-y-4">
      {deskSectionOpen ? (
        <div className="space-y-3">
          <button type="button" onClick={() => setDeskSectionOpen(false)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-4 text-sm font-bold">← Back to Lead Desk</button>
          <h2 className="font-display text-2xl text-navy">{deskSections.find(([id]) => id === deskSection)?.[1] ?? "Lead Desk"}</h2>
        </div>
      ) : (
        <>
          <h2 className="font-display text-3xl text-navy">Lead desk</h2>
          {directorAccess ? <div className="mb-4"><SupabaseUsageMonitor /></div> : null}
          {directorAccess ? <div className="mb-4"><DirectorAccountRegistration /></div> : null}
          {directorAccess ? <div className="mb-4"><CallPermissionsControl /></div> : null}
          {directorAccess ? <Card><h3 className="font-semibold">Director Management Centre</h3><p className="mt-1 text-sm text-muted">The Director has a separate protected management area for global administration, security, finance and audit history.</p><Btn className="mt-3 w-full" onClick={() => push({ name: "dmc" })}>Open Director Management Centre</Btn></Card> : null}
          <p className="text-sm text-muted">Manage which features are available and review clinic content.</p>
          <div className="flex flex-col gap-2" aria-label="Lead desk departments">
            {alphabeticDeskSections.map(([id,label]) => <button key={id} type="button" onClick={() => { setDeskSection(id); setDeskSectionOpen(true); }} className="min-h-14 rounded-xl border border-line bg-card p-3 text-left text-sm font-semibold">{label}<span className="mt-1 block text-xs font-normal text-muted">Open page →</span></button>)}
          </div>
        </>
      )}
      {deskSection === "controls" && <DeskRules lead={lead} />}

      <div hidden={!deskSectionOpen || deskSection !== "people"}>{lead ? <ClinicSecurityReports /> : null}</div>
      <div hidden={!deskSectionOpen || deskSection !== "security"}>{lead ? <PinRecoveryQueue /> : null}</div>
      {directorAccess ? <div hidden={!deskSectionOpen || deskSection !== "claimSpace"}><ClaimSpacePanel /></div> : null}
      {directorAccess ? <div hidden={!deskSectionOpen || deskSection !== "media"}><Card>
        <h3 className="font-semibold">Connect App 1 Google Drive</h3>
        <p className="mt-1 text-sm text-muted">Profile pictures and approved media are stored in the authorised Google Drive account. Supabase keeps only the Drive file reference, not profile-picture files.</p>
        <p className="mt-2 text-xs text-muted">Connect the authorised App 1 account: oneapp366@gmail.com.</p>
        <Btn className="mt-3 w-full" onClick={() => window.location.assign("https://mqykebttvxfwrtcyfpdf.supabase.co/functions/v1/google-drive-oauth")}>Connect Google Drive</Btn>
      </Card></div> : null}
      {directorAccess ? <div hidden={!deskSectionOpen || deskSection !== "live"} className="space-y-4"><LiveBroadcastControl /><PhoneLiveStudio isDirector /></div> : null}
      {["admin","lead_admin","manager"].includes(me.role) ? <div hidden={!deskSectionOpen || deskSection !== "examination"}><AssignedExamPublicationDesk isGlobalDirector={directorAccess} /></div> : null}
      {directorAccess || ["lead","admin","lead_admin"].includes(me.role) ? <div hidden={!deskSectionOpen || deskSection !== "advice"}><StudentAdviceAdmin /></div> : null}
      <div hidden={!deskSectionOpen || deskSection !== "media"}>{lead ? <DriveMediaReview /> : null}</div>

      <div hidden={!deskSectionOpen || deskSection !== "media"}>{lead ? <CounsellingLibraryManager /> : null}</div>
      <div hidden={!deskSectionOpen || deskSection !== "media"}>{lead ? <AdvertAudioControls /> : null}</div>
      <div hidden={!deskSectionOpen || deskSection !== "finance"}><CoinGiftControls /></div>
      {directorAccess ? <div hidden={!deskSectionOpen || deskSection !== "multiplication"}><MultiplicationControls /><MultiplicationMusicControls /></div> : null}

      {lead ? (
        <div hidden={!deskSectionOpen || deskSection !== "controls"}>
          <NavigationLayoutControls />
          <Card>
            <h3 className="font-semibold">Focused screen layout</h3>
            <p className="mt-1 text-sm text-muted">When ON, the bottom tab bar is hidden after opening a section so the content gets more room. Home keeps the tab bar visible. Use the Tabs button in the header to switch sections. Turn this OFF to keep all tabs visible all the time.</p>
            <button
              className={`mt-3 min-h-11 rounded-full px-4 text-sm font-bold ${focusNavigation ? "bg-clinic text-paper" : "bg-line text-ink"}`}
              onClick={() => setFocusNavigation(!focusNavigation)}
            >
              Focus mode {focusNavigation ? "ON" : "OFF"}
            </button>
          </Card>
          <Card>
            <h3 className="font-semibold">Hide a feature</h3>
          <ul className="mt-3 space-y-2">
            {alphabeticFeatures.map((feature) => {
              const off = hidden.includes(feature.id);
              return (
                <li key={feature.id} className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    <span className="block font-semibold">{feature.label}</span>
                    <span className="text-xs text-muted">{feature.group}</span>
                  </span>
                  <button
                    className={`min-h-11 rounded-full px-3 text-xs font-semibold ${off ? "bg-miss text-paper" : "bg-clinic text-paper"}`}
                    onClick={() => setHidden(feature.id, !off)}
                  >
                    {off ? "Hidden" : "Showing"}
                  </button>
                </li>
              );
            })}
            </ul>
          </Card>
        </div>
      ) : null}

      {lead ? (
        <div hidden={!deskSectionOpen || deskSection !== "controls"}><Card>
          <h3 className="font-semibold">Kill switch</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            <Btn tone={killChat ? "miss" : "ghost"} onClick={() => setKill("killChat", !killChat)}>
              Mathematics Group {killChat ? "paused" : "live"}
            </Btn>
            <Btn tone={killAssignments ? "miss" : "ghost"} onClick={() => setKill("killAssignments", !killAssignments)}>
              Tasks {killAssignments ? "killed" : "live"}
            </Btn>
            <Btn tone={killDrills ? "miss" : "ghost"} onClick={() => setKill("killDrills", !killDrills)}>
              Drills {killDrills ? "killed" : "live"}
            </Btn>
            <Btn tone={uploadsSuspended ? "miss" : "ghost"} onClick={() => setFlag("uploadsSuspended", !uploadsSuspended)}>
              Uploads {uploadsSuspended ? "suspended" : "open"}
            </Btn>
            <Btn tone={chatSuspended ? "miss" : "ghost"} onClick={() => setFlag("chatSuspended", !chatSuspended)}>
              Mathematics Group {chatSuspended ? "suspended" : "open"}
            </Btn>
          </div>
        </Card></div>
      ) : null}

      {lead ? (
        <div hidden={!deskSectionOpen || deskSection !== "controls"}><Card>
          <h3 className="font-semibold">Critical overlay</h3>
          <form
            className="mt-3 space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              broadcast(title, body);
            }}
          >
            <Field value={title} onChange={(event) => setTitle(event.target.value)} aria-label="Notice title" />
            <Area value={body} onChange={(event) => setBody(event.target.value)} />
            <Btn type="submit">Broadcast · locks 2 seconds</Btn>
          </form>
          <Btn className="mt-3" tone="ghost" onClick={() => setFlag("graduationForce", !graduationForce)}>
            {graduationForce ? "Hide graduation prompt" : "Preview August graduation"}
          </Btn>
        </Card></div>
      ) : null}

      <div hidden={!deskSectionOpen || deskSection !== "media"}><Card>
        <h3 className="font-semibold">YouTube auto-pick</h3>
        <p className="mt-1 text-sm text-muted">Paste a channel id, @name, or playlist. The app reads the public film list and attaches films to questions that do not have one yet.</p>
        <form
          className="mt-3 space-y-2"
          onSubmit={async (event) => {
            event.preventDefault();
            setPullNote("Pulling…");
            try {
              const result = await pullYoutube(source);
              setFilms(result.films.map((film, index) => ({ ...film, level: ((index % 3) + 1) as Level })));
              setChannel(source);
              const slides = result.films.slice(0, 3).map((film, index) => ({
                id: `b-${film.id}`,
                title: film.title,
                subtitle: "Pulled from the channel feed.",
                youtubeId: film.id,
                seconds: banners[index]?.seconds ?? 6,
              }));
              if (slides.length) setBanners(slides);
              setPullNote(`Pulled ${result.films.length} films.`);
            } catch (error) {
              setPullNote(error instanceof Error ? error.message : "Could not pull films.");
            }
          }}
        >
          <Field value={source} onChange={(event) => setSource(event.target.value)} aria-label="YouTube source" />
          <Btn type="submit" tone="clinic">
            Pull films
          </Btn>
        </form>
        {pullNote ? <p className="mt-2 text-sm">{pullNote}</p> : null}
        <div className="mt-3 space-y-2">
          {banners.map((banner) => (
            <label key={banner.id} className="flex items-center justify-between gap-2 text-sm">
              <span className="truncate">{banner.title}</span>
              <input
                className="w-16 rounded-xl border border-line px-2 py-2 tabular-nums"
                type="number"
                min={5}
                max={6}
                value={Math.max(5, Math.min(6, banner.seconds || 6))}
                aria-label={`${banner.title} seconds`}
                onChange={(event) =>
                  setBanners(banners.map((item) => (item.id === banner.id ? { ...item, seconds: Math.max(5, Math.min(6, Number(event.target.value) || 6)) } : item)))
                }
              />
            </label>
          ))}
        </div>
      </Card></div>

      {lead || me.subAdmin === "creator" ? (
        <div hidden={!deskSectionOpen || deskSection !== "questionBank"}><Card>
          <h3 className="font-semibold">Question bank</h3>
          <form
            className="mt-3 space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              const opts = options.split(",").map((item) => item.trim());
              if (opts.length !== 5 || !prompt.trim()) return;
              addQuestion({
                level,
                topic: "Bank",
                prompt,
                options: [opts[0]!, opts[1]!, opts[2]!, opts[3]!, opts[4]!],
                correct,
                explanation: "Added by the content desk.",
                youtubeId: "",
              });
              setPrompt("");
            }}
          >
            <select className="min-h-11 w-full rounded-2xl border border-line px-3 text-sm" value={level} onChange={(event) => setLevel(Number(event.target.value) as Level)}>
              {LEVELS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <Field value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Question" aria-label="Question" />
            <Field value={options} onChange={(event) => setOptions(event.target.value)} placeholder="A, B, C, D, E separated by commas" aria-label="Options" />
            <select className="min-h-11 w-full rounded-2xl border border-line px-3 text-sm" value={correct} onChange={(event) => setCorrect(event.target.value as Choice)}>
              {(["A", "B", "C", "D", "E"] as Choice[]).map((letter) => (
                <option key={letter}>{letter}</option>
              ))}
            </select>
            <Btn type="submit">Add to the bank</Btn>
          </form>
        </Card></div>
      ) : null}

      {lead ? (
        <div hidden={!deskSectionOpen || deskSection !== "media"}><Card>
          <h3 className="font-semibold">Google Drive vaults</h3>
          <p className="mt-1 text-sm text-muted">Additional vault settings are planning configuration. The live monitor above measures files actually stored in the connected Mathematics Clinic Drive folder.</p>
          <div className="mb-4"><DriveUsageMonitor /></div>\n          
          <div className="mb-4"><DirectorProfilePhotoMigration /></div>
          <div className="mt-3 space-y-3">
            {[...vaults].sort((a,b) => a.label.localeCompare(b.label)).map((vault) => (
              <VaultForm key={vault.id} vault={vault} onSave={saveVault} onRemove={() => removeVault(vault.id)} />
            ))}
            <Btn
              tone="ghost"
              onClick={() =>
                saveVault({
                  id: `vault-${Date.now()}`,
                  label: `Drive vault ${vaults.length + 1}`,
                  folderId: "",
                  uploadUrl: "",
                  quotaMb: 500,
                  usedMb: 0,
                })
              }
            >
              Add another Drive
            </Btn>
          </div>
        </Card></div>
      ) : null}

      {lead ? (
        <div hidden={!deskSectionOpen || deskSection !== "people"}><Card>
          <h3 className="font-semibold">Sub-admins</h3>
          <ul className="mt-2 space-y-2">
            {people
              .filter((person) => person.role !== "lead")
              .sort((a,b) => a.fullName.localeCompare(b.fullName))
              .map((person) => (
                <li key={person.id} className="flex items-center justify-between gap-2 text-sm">
                  <button className="text-left" onClick={() => push({ name: "inspector", userId: person.id })}>
                    <span className="font-semibold">{person.fullName}</span>
                    <span className="block text-xs text-muted">{person.id}</span>
                  </button>
                  <select
                    className="rounded-xl border border-line bg-card px-2 py-2"
                    value={person.subAdmin ?? ""}
                    onChange={(event) => setSubAdmin(person.id, (event.target.value || null) as SubAdmin | null)}
                  >
                    <option value="">None</option>
                    <option value="counselor">Counselor</option>
                    <option value="evaluator">Evaluator</option>
                    <option value="creator">Question bank</option>
                  </select>
                </li>
              ))}
          </ul>
          <Btn className="mt-3" tone="paper" onClick={() => push({ name: "directory" })}>
            Open directory
          </Btn>
        </Card></div>
      ) : null}

      {lead ? (
        <div hidden={!deskSectionOpen || deskSection !== "media"}><Card>
          <h3 className="font-semibold">Advert schedule</h3>
          {[...adverts].sort((a,b) => a.sponsor.localeCompare(b.sponsor)).map((ad) => (
            <div key={ad.id} className="mt-2 flex items-center justify-between gap-2 text-sm">
              <span>{ad.sponsor}</span>
              <select
                className="rounded-xl border border-line px-2 py-2"
                value={ad.status}
                onChange={async (event) => {
                  const status = event.target.value as typeof ad.status;
                  if (status === "readjust") {
                    const note = window.prompt("Why is this advert declined for readjustment?") ?? "";
                    await setAdvert(ad.id, { status, declineNote: note });
                    return;
                  }
                  await setAdvert(ad.id, { status });
                }}
              >
                <option value="requested">requested</option>
                <option value="scheduled">scheduled</option>
                <option value="live">live</option>
                <option value="readjust">decline for readjustment</option>
              </select>
              <div className="flex flex-col items-end gap-1">
                <Btn
                  tone={ad.audioOverrideEnabled ? "clinic" : "ghost"}
                  onClick={() => void setAdvert(ad.id, { audioOverrideEnabled: !ad.audioOverrideEnabled })}
                >
                  {ad.audioOverrideEnabled ? "Sound override ON" : "Sound override OFF"}
                </Btn>
                <span className="text-[11px] text-muted">Manual per-advert switch · requires approved video</span>
              </div>
            </div>
          ))}
          <p className="mt-2 text-xs text-muted">Advert sound is OFF by default. Only an administrator can turn it on for an individual advert, after its Drive video has been approved. It never switches on automatically.</p>
        </Card></div>
      ) : null}

      {lead ? (
        <div hidden={!deskSectionOpen || deskSection !== "people"}><Card>
          <h3 className="font-semibold">Soft archive</h3>
          <ul className="mt-2 space-y-2 text-sm">
            {messages
              .filter((m) => m.archived)
              .sort((a,b) => a.text.localeCompare(b.text))
              .map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2">
                  <span className="truncate">{m.text}</span>
                  <button className="font-semibold text-navy" onClick={() => restore(m.id)}>
                    Restore
                  </button>
                </li>
              ))}
          </ul>
          <Btn className="mt-3" tone="ghost" onClick={() => cleaner()}>
            Monthly cleaner
          </Btn>
          <p className="mt-2 text-xs text-muted">Drops old notices and archived chat. Profiles, scores, and the coin ledger stay.</p>
        </Card></div>
      ) : null}
    </div>
  );
}

function VaultForm({ vault, onSave, onRemove }: { vault: DriveVault; onSave: (vault: DriveVault) => void; onRemove: () => void }) {
  const [row, setRow] = useState(vault);
  return (
    <form
      className="space-y-2 rounded-2xl bg-mist p-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(row);
      }}
    >
      <Field value={row.label} onChange={(event) => setRow({ ...row, label: event.target.value })} aria-label="Vault label" />
      <Field value={row.folderId} onChange={(event) => setRow({ ...row, folderId: event.target.value })} placeholder="Folder id" aria-label="Folder id" />
      <Field value={row.uploadUrl} onChange={(event) => setRow({ ...row, uploadUrl: event.target.value })} placeholder="Approved Drive upload service URL" aria-label="Approved Drive upload service URL" />
      <div className="grid grid-cols-2 gap-2">
        <Field type="number" value={row.quotaMb} onChange={(event) => setRow({ ...row, quotaMb: Number(event.target.value) })} aria-label="Quota MB" />
        <Field type="number" value={row.usedMb} onChange={(event) => setRow({ ...row, usedMb: Number(event.target.value) })} aria-label="Used MB" />
      </div>
      <p className="text-xs text-muted tabular-nums">
        {Math.max(0, row.quotaMb - row.usedMb)} MB free
      </p>
      <div className="flex gap-2">
        <Btn type="submit" tone="paper">
          Save vault
        </Btn>
        <Btn type="button" tone="ghost" onClick={onRemove}>
          Remove
        </Btn>
      </div>
    </form>
  );
}
