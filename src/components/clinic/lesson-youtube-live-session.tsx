import { useState } from "react";
import { supabase } from "@/lib/auth/supabase-client";
import { Btn } from "@/components/clinic/chrome";

type Session={id:string;broadcast_id:string;title:string;scheduled_at:string;ingestion_address:string;status:string;lesson_unit_id:string|null;privacy_status:string};
const input="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm";
export function LessonYoutubeLiveSession({lessonUnitId,title,caption}:{lessonUnitId:string;title:string;caption:string}){
 const [mode,setMode]=useState<"phone"|"obs">("obs");
 const [scheduledAt,setScheduledAt]=useState("");
 const [session,setSession]=useState<Session|null>(null);
 const [streamKey,setStreamKey]=useState("");
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState("");
 const [error,setError]=useState("");
 const call=async(action:string,extra:Record<string,unknown>={})=>{
  if(!supabase)throw new Error("Secure Mathematics Clinic connection is unavailable.");
  const {data,error}=await supabase.functions.invoke("clinic-youtube-live",{body:{action,...extra}});
  if(error)throw error;if(data?.error)throw new Error(String(data.error));return data;
 };
 const prepare=async()=>{
  if(!scheduledAt){setError("Choose a future start time for the YouTube broadcast.");return;}
  setBusy(true);setError("");setNotice("");
  try{const data=await call("create_broadcast",{title:(title||"Mathematics Clinic lesson").slice(0,100),description:caption||"Mathematics Clinic lesson",scheduled_at:new Date(scheduledAt).toISOString(),audience:"all",privacy_status:"unlisted",lesson_unit_id:lessonUnitId});setSession(data.session as Session);setStreamKey(String(data.stream_key||""));setNotice("YouTube live session prepared. Copy the RTMP address and stream key into your selected encoder.");}
  catch(e){setError(e instanceof Error?e.message:"YouTube live session could not be prepared.");}
  finally{setBusy(false);}
 };
 const transition=async(target:"live"|"complete")=>{
  if(!session)return;setBusy(true);setError("");setNotice("");
  try{const data=await call("transition",{broadcast_id:session.broadcast_id,target});setSession({...session,status:String(data.status||target)});setNotice(target==="live"?"YouTube confirms the broadcast is live. Keep the encoder's local backup recording running.":"Broadcast stopped. Wait for YouTube to finish processing the replay, then verify and link it to this lesson.");}
  catch(e){setError(e instanceof Error?e.message:"Broadcast status could not be changed.");}
  finally{setBusy(false);}
 };
 const verify=async()=>{
  if(!session)return;setBusy(true);setError("");setNotice("");
  try{const data=await call("link_completed_lesson",{broadcast_id:session.broadcast_id});setNotice("YouTube replay processed and verified. Video "+data.video_id+" is now linked to this lesson.");}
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
   <div className="mt-3 grid grid-cols-2 gap-2"><Btn disabled={busy} onClick={()=>void transition("live")}>Start broadcast</Btn><Btn tone="miss" disabled={busy} onClick={()=>void transition("complete")}>End broadcast</Btn></div>
   <Btn className="mt-2 w-full" tone="ghost" disabled={busy} onClick={()=>void verify()}>Verify processed replay and link lesson</Btn>
  </>}
  {error?<p role="alert" className="mt-2 text-xs text-miss">{error}</p>:null}{notice?<p role="status" className="mt-2 text-xs text-muted">{notice}</p>:null}
 </section>;
}
