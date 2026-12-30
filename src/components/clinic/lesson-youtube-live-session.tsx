import { useEffect, useState } from "react";
import { supabase } from "@/lib/auth/supabase-client";
import { Btn } from "@/components/clinic/chrome";

type Session={id:string;broadcast_id:string;title:string;scheduled_at:string;ingestion_address:string;status:string;lesson_unit_id:string|null;privacy_status:string};
const input="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm";
const localDateTime=(date:Date)=>new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
export function LessonYoutubeLiveSession({lessonUnitId="",targetKind="lesson",counselingTopicKeys=[],initialMode="phone",title,caption}:{lessonUnitId?:string;targetKind?:"lesson"|"counseling";counselingTopicKeys?:string[];initialMode?:"phone"|"obs";title:string;caption:string}){
 const [mode,setMode]=useState<"phone"|"obs">(initialMode);
 useEffect(()=>setMode(initialMode),[initialMode]);
 const [scheduledAt,setScheduledAt]=useState(()=>localDateTime(new Date(Date.now()+5*60*1000)));
 const [session,setSession]=useState<Session|null>(null);
 const [streamKey,setStreamKey]=useState("");
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState("");
 const [error,setError]=useState("");
 const [backupFile,setBackupFile]=useState<File|null>(null);
 const [backupId,setBackupId]=useState("");
 const [backupOffset,setBackupOffset]=useState(0);
 const [backupProgress,setBackupProgress]=useState(0);
 const [backupStored,setBackupStored]=useState(false);
 const [backupAutoStarted,setBackupAutoStarted]=useState(false);
 const call=async(action:string,extra:Record<string,unknown>={})=>{
  if(!supabase)throw new Error("Secure Mathematics Clinic connection is unavailable.");
  const {data,error}=await supabase.functions.invoke("clinic-youtube-live",{body:{action,...extra}});
  if(error)throw error;if(data?.error)throw new Error(String(data.error));return data;
 };
 const prepare=async()=>{
  if(!scheduledAt){setError("Choose a future start time for the YouTube broadcast.");return;}
  setBusy(true);setError("");setNotice("");
  try{const data=await call("create_broadcast",{title:(title||(targetKind==="counseling"?"Mathematics Clinic Counseling":"Mathematics Clinic lesson")).slice(0,100),description:caption||"Mathematics Clinic video",scheduled_at:new Date(scheduledAt).toISOString(),audience:"all",privacy_status:"unlisted",lesson_unit_id:targetKind==="lesson"?lessonUnitId:null,target_kind:targetKind,counseling_topic_keys:counselingTopicKeys});setSession(data.session as Session);setStreamKey(String(data.stream_key||""));setNotice("YouTube live session prepared. Copy the RTMP address and stream key into your selected encoder.");}
  catch(e){setError(e instanceof Error?e.message:"YouTube live session could not be prepared.");}
  finally{setBusy(false);}
 };
 const transition=async(target:"live"|"complete")=>{
  if(!session)return;setBusy(true);setError("");setNotice("");
  try{const data=await call("transition",{broadcast_id:session.broadcast_id,target});setSession({...session,status:String(data.status||target)});setNotice(target==="live"?"YouTube confirms the broadcast is live. Keep the encoder's local backup recording running.":"Broadcast stopped. Wait for YouTube to finish processing the replay, then verify and link it to this lesson.");}
  catch(e){setError(e instanceof Error?e.message:"Broadcast status could not be changed.");}
  finally{setBusy(false);}
 };
 const uploadBackup=async()=>{
  if(!session||!backupFile)return;
  if(session.status!=="complete"){setError("End the YouTube broadcast before transferring its local backup to Drive.");return;}
  setBusy(true);setError("");setNotice("");
  try{
   let id=backupId;let offset=backupOffset;
   if(!id){const start=new FormData();start.set("action","start_lesson_live_backup");start.set("lesson_unit_id",lessonUnitId);start.set("target_kind",targetKind);start.set("counseling_topic_keys",counselingTopicKeys.join(","));start.set("broadcast_id",session.broadcast_id);start.set("file_name",backupFile.name);start.set("mime_type",backupFile.type||"video/webm");start.set("total_bytes",String(backupFile.size));const {data,error}=await supabase!.functions.invoke("clinic-drive-media",{body:start});if(error)throw error;if(data?.error)throw new Error(String(data.error));id=String(data.backup_id);setBackupId(id);offset=Number(data.next_offset)||0;setBackupOffset(offset);}
   const chunkSize=4*1024*1024;
   while(offset<backupFile.size){const chunk=backupFile.slice(offset,Math.min(offset+chunkSize,backupFile.size));const form=new FormData();form.set("action","upload_lesson_live_backup_chunk");form.set("backup_id",id);form.set("offset",String(offset));form.set("total",String(backupFile.size));form.set("file",chunk,backupFile.name);const {data,error}=await supabase!.functions.invoke("clinic-drive-media",{body:form});if(error)throw error;if(data?.error){if(Number.isSafeInteger(data.next_offset)){offset=Number(data.next_offset);setBackupOffset(offset);}throw new Error(String(data.error));}offset=Number(data?.next_offset??backupFile.size);setBackupOffset(offset);setBackupProgress(Math.min(100,Math.round(offset/backupFile.size*100)));}
   setBackupStored(true);setNotice("The live recording backup is verified in private Google Drive. It will remain there until YouTube replay verification and lesson linking are complete.");
  }catch(e){setError(e instanceof Error?e.message:"The live backup could not be stored. Keep the local recording and resume the Drive transfer.");}
  finally{setBusy(false);}
 };
 useEffect(()=>{if(session?.status==="complete"&&backupFile&&!backupStored&&!busy&&!backupAutoStarted){setBackupAutoStarted(true);void uploadBackup();}},[session?.status,backupFile,backupStored,busy,backupAutoStarted]);
 const verify=async()=>{
  if(!session)return;
  if(!backupStored){setError("Upload and verify the local encoder recording in Google Drive before linking the live replay.");return;}
  setBusy(true);setError("");setNotice("");
  try{
   const safetyForm=new FormData();safetyForm.set("action","scan_lesson_live_backup");safetyForm.set("backup_id",backupId);
   const {data:safety,error:safetyError}=await supabase!.functions.invoke("clinic-drive-media",{body:safetyForm});
   if(safetyError||safety?.error)throw new Error(String(safety?.error||safetyError?.message||"The live backup safety scan could not finish."));
   if(safety?.flagged===true||safety?.video_safety_status!=="passed")throw new Error("AI safety review detected a possible concern. The live replay is not linked into Mathematics Clinic, and the Drive backup is being retained for Director review.");
   const data=await call("link_completed_lesson",{broadcast_id:session.broadcast_id});
   const cleanup=new FormData();cleanup.set("action","delete_lesson_live_backup");cleanup.set("broadcast_id",session.broadcast_id);
   const {data:removed,error:cleanupError}=await supabase!.functions.invoke("clinic-drive-media",{body:cleanup});
   if(cleanupError||removed?.error)throw new Error(String(removed?.error||cleanupError?.message||"Drive backup cleanup is pending."));
   setNotice("YouTube replay passed the full AI safety scan, was verified and linked. The temporary Drive backup has been removed.");
  }
  catch(e){setError(e instanceof Error?e.message:"YouTube replay is not ready to link.");}
  finally{setBusy(false);}
 };
 return <section className="mt-3 rounded-xl border border-line p-3">
  <h5 className="font-semibold">YouTube Live · Phone encoder or OBS</h5>
  <p className="mt-1 text-xs text-muted">Both options stream directly to the Mathematics Clinic YouTube channel using RTMP. The encoder must also record a local backup. Do not stop or discard that backup until the replay has been processed and verified.</p>
  {!session?<><div className="mt-2 grid grid-cols-2 gap-2">{(["phone","obs"] as const).map(value=><button type="button" key={value} onClick={()=>setMode(value)} className={"rounded-lg border p-2 text-sm font-semibold "+(mode===value?"border-clinic bg-clinic/10":"border-line")}>{value==="phone"?"Phone encoder":"OBS Studio"}</button>)}</div><label className="mt-2 block text-xs font-semibold">Scheduled start time<input className={input} type="datetime-local" value={scheduledAt} onChange={e=>setScheduledAt(e.target.value)}/></label><Btn className="mt-3 w-full" disabled={busy} onClick={()=>void prepare()}>{busy?"Preparing YouTube…":"Prepare "+(mode==="obs"?"OBS":"Phone")+" YouTube Live"}</Btn></>:<>
   <p className="mt-2 text-sm font-semibold">{session.title} · {session.status}</p>
   <label className="mt-2 block text-xs">RTMP server<input readOnly className={input} value={session.ingestion_address}/></label>
   <Btn tone="ghost" className="mt-2 w-full" onClick={()=>void navigator.clipboard.writeText(session.ingestion_address)}>Copy RTMP server</Btn>
   <label className="mt-2 block text-xs">Stream key<input readOnly type="password" className={input} value={streamKey}/></label>
   <Btn tone="ghost" className="mt-2 w-full" onClick={()=>void navigator.clipboard.writeText(streamKey)}>Copy stream key</Btn>
   <p className="mt-2 rounded-lg bg-mist p-2 text-xs">In {mode==="obs"?"OBS: Settings → Stream, choose Custom, then paste the server and key. Enable Start Recording and save locally.":"your RTMP mobile encoder, choose Custom RTMP, then paste the server and key. Enable local recording before starting."} Start the encoder first so YouTube detects the incoming stream.</p>
   <div className="mt-3 rounded-xl border border-dashed border-clinic p-3"><b className="text-sm">Private Google Drive live backup</b><p className="mt-1 text-xs text-muted">After the broadcast, choose the local recording created by {mode==="obs"?"OBS":"your phone encoder"}. This is a separate copy from the YouTube replay.</p><input className="mt-2 block w-full text-xs" type="file" accept="video/mp4,video/webm,video/quicktime" onChange={e=>{const next=e.target.files?.[0]??null;if(backupFile&&next&&(backupFile.name!==next.name||backupFile.size!==next.size)){setBackupId("");setBackupOffset(0);setBackupProgress(0);}setBackupFile(next);setBackupStored(false);setBackupAutoStarted(false);}}/><p className="mt-1 text-xs text-muted">{backupFile?backupFile.name+" · "+(backupFile.size/1048576).toFixed(1)+" MB":backupStored?"Backup stored in Drive":"No local backup selected"}</p>{backupProgress>0&&backupProgress<100?<div className="mt-2 h-2 overflow-hidden rounded bg-mist"><div className="h-full bg-clinic" style={{width:backupProgress+"%"}}/></div>:null}<Btn className="mt-2 w-full" tone="ghost" disabled={busy||!backupFile||backupStored||session.status!=="complete"} onClick={()=>void uploadBackup()}>{backupStored?"Private Drive backup verified":backupId?"Resume Drive backup upload":"End broadcast to auto-upload backup"}</Btn></div>
   <div className="mt-3 grid grid-cols-2 gap-2"><Btn disabled={busy} onClick={()=>void transition("live")}>Start broadcast</Btn><Btn tone="miss" disabled={busy} onClick={()=>void transition("complete")}>End broadcast</Btn></div>
   <Btn className="mt-2 w-full" tone="ghost" disabled={busy||!backupStored} onClick={()=>void verify()}>Verify processed replay, link lesson and clean up Drive backup</Btn>
  </>}
  {error?<p role="alert" className="mt-2 text-xs text-miss">{error}</p>:null}{notice?<p role="status" className="mt-2 text-xs text-muted">{notice}</p>:null}
 </section>;
}
