import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/auth/supabase-client";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";

type Video={id:string;slot:number;drive_file_id:string;file_name:string;submitted_at:string;review_status:string;review_note:string};
type Application={user_id:string;clinic_id:string|null;display_name:string;status:string;reference_id:string|null;demo_assignment_status:string;demo_assigned_at:string|null;demo_deadline_at:string|null;demo_window_hours:number|null;demo_questions:string[];broadcast_access_granted:boolean;videos:Video[]};
async function invoke(action:string,fields:Record<string,string>={},file?:File){
 if(!supabase)throw new Error("Mathematics Clinic connection unavailable.");
 const body=new FormData();body.set("action",action);for(const [k,v] of Object.entries(fields))body.set(k,v);if(file)body.set("file",file);
 const {data,error}=await supabase.functions.invoke("clinic-drive-media",{body});
 if(error||!data?.ok){let message=data?.error||error?.message||"Request failed.";try{if(error&&"context" in error){const response=(error as {context?:Response}).context;if(response){const detail=await response.clone().json().catch(()=>null);message=detail?.error||message;}}}catch{/* ignore malformed error payload */}throw new Error(message);}
 return data;
}
const wat=(value:string)=>new Date(value).toLocaleString("en-NG",{timeZone:"Africa/Lagos"});
export function TeacherDemoSubmission(){
 const [assignment,setAssignment]=useState<Record<string,unknown>|null>(null),[videos,setVideos]=useState<Video[]>([]),[files,setFiles]=useState<Record<number,File|null>>({}),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const refresh=useCallback(async()=>{const d=await invoke("get_my_teacher_demo_assignment");setAssignment(d.assignment);setVideos(d.videos||[]);},[]);
 useEffect(()=>{void refresh().catch(e=>setMessage(e.message));},[refresh]);
 const questions=Array.isArray(assignment?.demo_questions)?assignment!.demo_questions as string[]:[];
 const deadline=String(assignment?.demo_deadline_at||"");
 const active=assignment?.demo_assignment_status==="assigned"||assignment?.demo_assignment_status==="submitted";
 const expired=!!deadline&&Date.now()>new Date(deadline).getTime();
 return <Card>
  <h3 className="font-semibold">Teacher identity demonstration</h3>
  {!assignment?<p className="mt-2 text-sm text-muted">No teacher application profile was found.</p>:assignment.demo_assignment_status==="not_assigned"?<p className="mt-2 text-sm text-muted">The Director has not issued your three-video identity challenge yet.</p>:<>
   <p className="mt-1 text-sm text-muted">Record yourself answering each question. Upload all three videos before the Director's deadline. Your phone clock cannot extend the server deadline.</p>
   <p className="mt-2 text-xs font-semibold">Assigned: {deadline?wat(String(assignment.demo_assigned_at)): "—"} · Deadline: {deadline?wat(deadline):"Not set"} · Window: {String(assignment.demo_window_hours||"—")} hour(s)</p>
   {expired?<p className="mt-2 rounded-xl bg-miss/10 p-3 text-sm">This submission window has expired. Contact the Director for a new challenge.</p>:null}
   {questions.map((q,i)=>{const v=videos.find(x=>x.slot===i+1);return <div key={i} className="mt-3 rounded-xl border border-line p-3"><b className="text-sm">Demo video {i+1}</b><p className="mt-1 whitespace-pre-wrap text-sm">{q}</p>{v?<p className="mt-2 text-xs text-muted">Submitted {wat(v.submitted_at)} · Review: {v.review_status}</p>:<><input className="mt-2 block w-full text-sm" type="file" accept="video/mp4,video/webm" capture="user" disabled={busy||expired} onChange={e=>setFiles(old=>({...old,[i+1]:e.target.files?.[0]||null}))}/><Btn className="mt-2" disabled={busy||expired||!files[i+1]} onClick={()=>{const f=files[i+1];if(!f)return;setBusy(true);setMessage("");void invoke("submit_teacher_demo_video",{slot:String(i+1)},f).then(async()=>{setFiles(old=>({...old,[i+1]:null}));await refresh();setMessage("Demo video "+(i+1)+" submitted securely.");}).catch(e=>setMessage(e.message)).finally(()=>setBusy(false));}}>Submit video {i+1}</Btn></>}</div>;})}
   <p className="mt-2 text-xs text-muted">{videos.length} of 3 videos submitted. Each video is stored privately in Mathematics Clinic Google Drive.</p>
  </>}
  {message?<p role="status" className="mt-2 text-sm">{message}</p>:null}
 </Card>;
}

export function DirectorTeacherDemoDesk(){
 const [applications,setApplications]=useState<Application[]>([]),[teacherId,setTeacherId]=useState(""),[hours,setHours]=useState("24"),[questions,setQuestions]=useState(["","", ""]),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const refresh=useCallback(async()=>{const d=await invoke("list_teacher_demo_reviews");setApplications(d.applications||[]);},[]);
 useEffect(()=>{void refresh().catch(e=>setMessage(e.message));},[refresh]);
 const run=async(fn:()=>Promise<unknown>,success:string)=>{setBusy(true);setMessage("");try{await fn();await refresh();setMessage(success);}catch(e){setMessage(e instanceof Error?e.message:"Action failed.");}finally{setBusy(false);}};
 const chosen=applications.find(x=>x.user_id===teacherId);
 const assign=()=>run(()=>invoke("assign_teacher_demo",{teacher_user_id:teacherId,youtube_destination:"https://www.youtube.com",deadline_hours:hours,questions:JSON.stringify(questions)}),"Three-question challenge assigned; the deadline is running on the server.");
 return <div className="space-y-3">
  <Card><div className="flex items-center justify-between gap-2"><div><h3 className="font-semibold">Teacher demo verification</h3><p className="mt-1 text-xs text-muted">Assign three questions, review all three private videos, then separately grant broadcast eligibility.</p></div><Btn tone="ghost" disabled={busy} onClick={()=>void refresh()}>Refresh</Btn></div>
   <label className="mt-3 block text-sm font-semibold">Approved teacher<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={teacherId} onChange={e=>setTeacherId(e.target.value)}><option value="">Choose teacher by name and Clinic ID</option>{applications.map(a=><option key={a.user_id} value={a.user_id}>{a.display_name} · {a.clinic_id||"Clinic ID unavailable"} · {a.demo_assignment_status}</option>)}</select></label>
   <label className="mt-3 block text-sm font-semibold">Submission deadline<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={hours} onChange={e=>setHours(e.target.value)}><option value="1">1 hour</option><option value="2">2 hours</option><option value="24">24 hours</option></select></label>
   {questions.map((q,i)=><label key={i} className="mt-2 block text-sm font-semibold">Identity question {i+1}<Area className="mt-1" rows={2} value={q} onChange={e=>setQuestions(old=>old.map((v,n)=>n===i?e.target.value:v))} placeholder={"Enter the unique demonstration question "+(i+1)}/></label>)}
   <Btn className="mt-3 w-full" disabled={busy||!teacherId||questions.some(q=>q.trim().length<5)} onClick={()=>void assign()}>Assign three-video challenge</Btn>
  </Card>
  {applications.filter(a=>a.demo_assignment_status!=="not_assigned").map(a=><Card key={a.user_id}>
   <div className="flex flex-wrap items-start justify-between gap-2"><div><b>{a.display_name}</b><p className="text-xs text-muted">{a.clinic_id||"No Clinic ID"} · {a.reference_id||"No reference"}</p></div><span className="rounded-full border border-line px-2 py-1 text-xs">{a.demo_assignment_status}</span></div>
   <p className="mt-1 text-xs text-muted">Deadline: {a.demo_deadline_at?wat(a.demo_deadline_at):"Not assigned"} · {a.videos.length}/3 submitted</p>
   {a.videos.map(v=><div key={v.id} className="mt-2 rounded-xl border border-line p-2 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><span>Video {v.slot} · {v.review_status}</span><a className="text-clinic underline" href={"https://drive.google.com/file/d/"+v.drive_file_id+"/view"} target="_blank" rel="noreferrer">Open private Drive video</a></div>{v.review_note?<p className="mt-1 text-xs text-muted">{v.review_note}</p>:null}<div className="mt-2 flex gap-2"><Btn disabled={busy} onClick={()=>void run(()=>invoke("review_teacher_demo_video",{video_id:v.id,decision:"accepted",note:"Identity demonstration accepted by Global Director."}),"Video marked accepted.")}>Accept</Btn><Btn tone="miss" disabled={busy} onClick={()=>void run(()=>invoke("review_teacher_demo_video",{video_id:v.id,decision:"rejected",note:"Identity demonstration requires a new review."}),"Video marked rejected.")}>Reject</Btn></div></div>)}
   {a.videos.length===3&&a.videos.every(v=>v.review_status==="accepted")&&!a.broadcast_access_granted?<Btn className="mt-3 w-full" disabled={busy} onClick={()=>{if(confirm("Grant YouTube broadcast eligibility to "+a.display_name+" ("+(a.clinic_id||"Clinic ID unknown")+")?"))void run(()=>invoke("grant_teacher_broadcast_access",{teacher_user_id:a.user_id}),"Broadcast eligibility granted. YouTube key remains protected.");}}>Grant YouTube Broadcast Access</Btn>:null}
   {a.broadcast_access_granted?<div className="mt-3"><p className="text-sm font-semibold">Broadcast eligibility granted</p><Btn className="mt-2" tone="miss" disabled={busy} onClick={()=>void run(()=>invoke("revoke_teacher_broadcast_access",{teacher_user_id:a.user_id}),"Broadcast eligibility revoked.")}>Revoke access</Btn></div>:null}
  </Card>)}
  {message?<p role="status" className="rounded-xl bg-mist p-3 text-sm">{message}</p>:null}
 </div>;
}
