import { useMemo, useState } from "react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";

type Mode = "private_archive" | "student_meeting";
type Session = { id: string; broadcast_id: string; title: string; scheduled_at: string; ingestion_address: string; status: string };
const localDateTime = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0,16);

export function ObsBroadcastManager() {
  const [mode,setMode]=useState<Mode>("private_archive");
  const [audience,setAudience]=useState("student");
  const [title,setTitle]=useState("Mathematics Clinic Lesson Recording");
  const [description,setDescription]=useState("Mathematics Clinic · Smart Mathematics Skills");
  const [startAt,setStartAt]=useState(()=>localDateTime(new Date(Date.now()+5*60*1000)));
  const [publishAt,setPublishAt]=useState(()=>localDateTime(new Date(Date.now()+24*60*60*1000)));
  const [session,setSession]=useState<Session|null>(null);
  const [streamKey,setStreamKey]=useState("");
  const [ingestion,setIngestion]=useState("");
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const [completed,setCompleted]=useState(false);
  const privacy=mode==="private_archive"?"private":"unlisted";
  const localTime=useMemo(()=>new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeStyle:"short",timeZone:"Africa/Lagos"}),[]);
  const invoke=async(body:Record<string,unknown>)=>{
    if(!supabase)throw new Error("Mathematics Clinic is not connected to Supabase.");
    const {data,error}=await supabase.functions.invoke("clinic-youtube-live",{body});
    if(error)throw new Error(error.message);
    if(data?.error)throw new Error(String(data.error));
    return data;
  };
  const create=async()=>{
    setBusy(true);setError("");setNotice("");
    try{
      if(!title.trim())throw new Error("Enter a broadcast title.");
      const when=new Date(startAt);
      if(!Number.isFinite(when.getTime())||when.getTime()<=Date.now())throw new Error("Choose a future OBS stream start time.");
      const data=await invoke({action:"create_broadcast",title:title.trim(),scheduled_at:when.toISOString(),audience:mode==="private_archive"?"all":audience,privacy_status:privacy,description});
      setSession(data.session as Session);setStreamKey(String(data.stream_key||""));setIngestion(String(data.ingestion_address||""));setCompleted(false);
      setNotice("YouTube has created the broadcast. Copy the server and stream key into OBS, then start streaming.");
    }catch(cause){setError(cause instanceof Error?cause.message:"YouTube could not create the OBS broadcast.");}
    finally{setBusy(false);}
  };
  const transition=async(target:"live"|"complete")=>{
    if(!session)return;setBusy(true);setError("");setNotice("");
    try{
      await invoke({action:"transition",broadcast_id:session.broadcast_id,target});
      if(target==="live"){setSession({...session,status:"live"});setNotice("YouTube marked the broadcast live. Check the stream preview in YouTube before sharing it.");}
      else{setSession({...session,status:"complete"});setCompleted(true);setNotice("Broadcast ended. Wait until YouTube finishes processing the replay, then schedule its release below.");}
    }catch(cause){setError(cause instanceof Error?cause.message:"The YouTube broadcast status could not be changed.");}
    finally{setBusy(false);}
  };
  const scheduleArchive=async()=>{
    if(!session)return;const date=new Date(publishAt);
    if(!Number.isFinite(date.getTime())||date.getTime()<=Date.now()){setError("Choose a future public release time.");return;}
    setBusy(true);setError("");setNotice("");
    try{
      await invoke({action:"schedule_archive",broadcast_id:session.broadcast_id,title:title.trim(),description,tags:["Mathematics Clinic","Mathematics","Lesson"],publish_at:date.toISOString()});
      setNotice("The replay has been scheduled as a private video. YouTube will make it public at the selected time, provided the replay has finished processing.");
      setSession(null);setStreamKey("");setIngestion("");setCompleted(false);
    }catch(cause){setError(cause instanceof Error?cause.message:"The replay could not be scheduled. Check that YouTube has finished processing it, then retry.");}
    finally{setBusy(false);}
  };
  return <Card>
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">OBS · Direct YouTube streaming</h3><span className="rounded-full bg-mist px-2 py-1 text-[10px] font-bold">NO LOCAL VIDEO FILE</span></div>
    <p className="mt-1 text-xs text-muted">OBS sends the video directly to YouTube over the internet. This does not save a full video to your phone.</p>
    {!session?<div className="mt-3 space-y-3">
      <label className="block text-xs font-semibold">What are you preparing?</label>
      <select className="min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={mode} onChange={e=>setMode(e.target.value as Mode)}>
        <option value="private_archive">Stream privately now · publish the replay later</option>
        <option value="student_meeting">Live meeting · students watch inside Mathematics Clinic</option>
      </select>
      {mode==="student_meeting"?<label className="block text-xs font-semibold">Student audience<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={audience} onChange={e=>setAudience(e.target.value)}><option value="student">Students</option><option value="parent">Parents</option><option value="teacher">Teachers</option></select></label>:null}
      <label className="block text-xs font-semibold">Broadcast title<Field value={title} onChange={e=>setTitle(e.target.value)} placeholder="Broadcast title"/></label>
      <label className="block text-xs font-semibold">YouTube description<Area value={description} onChange={e=>setDescription(e.target.value)} placeholder="Description"/></label>
      <label className="block text-xs font-semibold">OBS stream start time (Nigeria time)<input type="datetime-local" className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={startAt} onChange={e=>setStartAt(e.target.value)}/></label>
      <p className="text-xs text-muted">{mode==="private_archive"?"The broadcast is Private. Viewers cannot watch it live. After you end it, schedule the processed replay for tomorrow or another date.":"The broadcast is Unlisted so invited students can watch it in the app. It is a real live meeting, not a hidden recording."}</p>
      <Btn className="w-full" disabled={busy} onClick={()=>void create()}>{busy?"Creating YouTube broadcast…":"Create OBS broadcast & get stream key"}</Btn>
    </div>:<div className="mt-3 space-y-3">
      <div className="rounded-xl bg-mist p-3"><p className="text-xs font-bold">{mode==="private_archive"?"PRIVATE RECORDING STREAM":"STUDENT LIVE MEETING"} · {session.status.toUpperCase()}</p><p className="mt-1 text-sm font-semibold">{session.title}</p><p className="text-xs text-muted">Scheduled start: {localTime.format(new Date(session.scheduled_at))}</p></div>
      <div><label className="text-xs font-semibold">OBS Server</label><div className="mt-1 break-all rounded-lg border border-line p-2 text-xs">{ingestion}</div><Btn tone="ghost" className="mt-1 w-full" onClick={()=>void navigator.clipboard.writeText(ingestion)}>Copy server address</Btn></div>
      <div><label className="text-xs font-semibold">OBS Stream Key · keep this secret</label><div className="mt-1 break-all rounded-lg border border-line p-2 text-xs">{streamKey}</div><Btn tone="ghost" className="mt-1 w-full" onClick={()=>void navigator.clipboard.writeText(streamKey)}>Copy stream key</Btn></div>
      <p className="text-xs text-muted">In OBS: Settings → Stream → Service: Custom. Paste the Server and Stream Key above, Apply, then click Start Streaming. Do not share the stream key.</p>
      {session.status!=="live"&&!completed?<Btn className="w-full" disabled={busy} onClick={()=>void transition("live")}>OBS is streaming · Mark broadcast LIVE</Btn>:null}
      {session.status==="live"?<Btn className="w-full" tone="miss" disabled={busy} onClick={()=>void transition("complete")}>Stop OBS stream first · Finish broadcast</Btn>:null}
      {completed&&mode==="private_archive"?<div className="space-y-2 rounded-xl border border-line p-3"><h4 className="font-semibold">Schedule the replay</h4><label className="block text-xs font-semibold">Final YouTube title<Field value={title} onChange={e=>setTitle(e.target.value)}/></label><label className="block text-xs font-semibold">Final caption / description<Area value={description} onChange={e=>setDescription(e.target.value)}/></label><label className="block text-xs font-semibold">Publish automatically (Nigeria time)<input type="datetime-local" className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={publishAt} onChange={e=>setPublishAt(e.target.value)}/></label><Btn className="w-full" disabled={busy} onClick={()=>void scheduleArchive()}>{busy?"Scheduling replay…":"Save caption & schedule public release"}</Btn></div>:null}
      <Btn tone="ghost" className="w-full" disabled={busy} onClick={()=>{setSession(null);setStreamKey("");setIngestion("");setCompleted(false);}}>Close stream details</Btn>
    </div>}
    {error?<p role="alert" className="mt-3 text-sm text-miss">{error}</p>:null}
    {notice?<p role="status" className="mt-3 text-xs text-muted">{notice}</p>:null}
  </Card>;
}
