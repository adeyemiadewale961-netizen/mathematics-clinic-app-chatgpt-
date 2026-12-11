import { useCallback, useEffect, useState } from "react";
import { FileText, RefreshCw, UploadCloud } from "lucide-react";
import { Btn, Card, Area } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";

type Attachment={path:string;preview_url:string|null};
type Submission={id:string;submission_number:number;solution_text:string;status:string;review_note:string;created_at:string;attachments:Attachment[]};
type WorkOrder={id:string;service_type:"picture"|"recorded_video"|"live";question_text:string;level:number;amount_kobo:number;status:string;created_at:string;attachments:Attachment[];submission:Submission|null};
const names:Record<string,string>={picture:"Picture solution",recorded_video:"Recorded video solution",live:"Interactive live solution"};
const formatMoney=(kobo:number)=>"₦"+(kobo/100).toLocaleString("en-NG");
export function AssignmentTeacherWorkbench(){
 const [orders,setOrders]=useState<WorkOrder[]>([]),[drafts,setDrafts]=useState<Record<string,string>>({}),[files,setFiles]=useState<Record<string,File[]>>({});
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const invoke=useCallback(async(action:string,extra:Record<string,unknown>={})=>{if(!supabase)throw new Error("Secure assignment service unavailable.");const {data,error}=await supabase.functions.invoke("assignment-teacher",{body:{action,...extra}});if(error)throw new Error(error.message);if(data?.error)throw new Error(data.error);return data;},[]);
 const refresh=useCallback(async()=>{setBusy(true);setError("");try{const data=await invoke("list_my_orders");setOrders(data.orders||[]);}catch(e){setError(e instanceof Error?e.message:"Your assigned work could not be loaded.");}finally{setBusy(false);}},[invoke]);
 useEffect(()=>{void refresh();},[refresh]);
 const submit=async(order:WorkOrder)=>{
  setBusy(true);setError("");setNotice("");
  try{
   const selected=files[order.id]??[];if(selected.length>5)throw new Error("Choose no more than five solution files.");
   const paths:string[]=[];
   for(const file of selected){
    if(file.size>25*1024*1024)throw new Error(file.name+" is larger than 25 MB.");
    const ticket=await invoke("create_solution_upload",{order_id:order.id,file_name:file.name,mime_type:file.type});
    const uploaded=await supabase!.storage.from("mc-assignment-uploads").uploadToSignedUrl(ticket.path,ticket.token,file,{contentType:file.type,upsert:false});
    if(uploaded.error)throw new Error("Could not upload "+file.name+": "+uploaded.error.message);
    paths.push(ticket.path);
   }
   await invoke("submit_solution",{order_id:order.id,solution_text:drafts[order.id]??"",attachment_paths:paths});
   setDrafts(v=>({...v,[order.id]:""}));setFiles(v=>({...v,[order.id]:[]}));setNotice("Solution submitted to the Director's quality-review queue.");await refresh();
  }catch(e){setError(e instanceof Error?e.message:"Solution submission failed.");}
  finally{setBusy(false);}
 };
 return <div className="space-y-3">
  <div><p className="text-xs font-semibold uppercase tracking-wide text-clinic">Teacher-only workspace</p><h2 className="font-display text-3xl text-navy">Paid assignment workbench</h2><p className="mt-1 text-sm text-muted">Only jobs assigned to your approved teacher account appear here. Student and parent identities are not shown.</p></div>
  <Card><div className="flex items-center justify-between gap-2"><h3 className="font-semibold">My assigned jobs ({orders.length})</h3><Btn tone="ghost" disabled={busy} onClick={()=>void refresh()}><RefreshCw className="size-4"/>{busy?"Loading…":"Refresh"}</Btn></div>
   {orders.length===0&&!busy?<p className="mt-3 text-sm text-muted">No paid assignment jobs are assigned to you at the moment.</p>:null}
   {orders.map(order=><article key={order.id} className="mt-3 rounded-xl border border-line p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">{names[order.service_type]} · Level {order.level}</p><span className="rounded-full bg-mist px-2 py-1 text-xs font-semibold">{order.status}</span></div>
    <p className="mt-1 text-xs text-muted">{formatMoney(order.amount_kobo)} · {new Date(order.created_at).toLocaleString("en-NG")} · {order.id.slice(0,8).toUpperCase()}</p>
    <div className="mt-3 rounded-xl bg-mist p-3"><p className="text-xs font-semibold text-muted">Customer's question</p><p className="mt-1 whitespace-pre-wrap text-sm">{order.question_text}</p></div>
    {order.attachments.length?<div className="mt-2 flex flex-wrap gap-2">{order.attachments.map((a,i)=>a.preview_url?<a key={a.path} href={a.preview_url} target="_blank" rel="noreferrer" className="text-sm font-semibold text-clinic underline">Open question attachment {i+1}</a>:null)}</div>:null}
    {order.submission?<div className="mt-3 rounded-xl border border-line p-3"><p className="text-xs font-semibold">Your latest submission · #{order.submission.submission_number} · {order.submission.status}</p><p className="mt-1 whitespace-pre-wrap text-sm">{order.submission.solution_text}</p>{order.submission.review_note?<p className="mt-2 text-sm text-miss">Director feedback: {order.submission.review_note}</p>:null}{order.submission.attachments?.map((a,i)=>a.preview_url?<a key={a.path} className="mt-2 block text-sm text-clinic underline" href={a.preview_url} target="_blank" rel="noreferrer">Open your submitted file {i+1}</a>:null)}</div>:null}
    {["assigned","in_progress"].includes(order.status)?<div className="mt-3 space-y-2"><label className="block text-xs font-semibold">Worked solution / explanation<Area rows={6} value={drafts[order.id]??""} onChange={e=>setDrafts(v=>({...v,[order.id]:e.target.value}))} placeholder="Show each mathematical step clearly. Explain the method and final answer."/></label><label className="flex items-center gap-2 rounded-xl border border-line p-3 text-sm"><UploadCloud className="size-5"/><span>Add solution files (optional, up to 5)</span><input className="min-w-0 flex-1 text-xs" type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf,video/mp4" onChange={e=>setFiles(v=>({...v,[order.id]:Array.from(e.target.files??[])}))}/></label>{(files[order.id]??[]).map(f=><p key={f.name+f.size} className="text-xs text-muted">{f.name} · {(f.size/1048576).toFixed(1)} MB</p>)}<Btn className="w-full" disabled={busy||(drafts[order.id]??"").trim().length<20} onClick={()=>void submit(order)}><FileText className="size-4"/>Submit for quality review</Btn></div>:null}
   </article>)}
  </Card>
  {error?<p role="alert" className="text-sm text-miss">{error}</p>:null}{notice?<p role="status" className="text-sm text-clinic">{notice}</p>:null}
 </div>;
}
