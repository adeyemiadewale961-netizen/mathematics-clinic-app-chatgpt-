import { useCallback, useEffect, useState } from "react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";

const CATEGORIES = [
  "Academics", "Moral guidance", "Sexual purity", "Premarital sex",
  "Homework and assignments", "Showing respect", "Lateness to school",
  "Attendance", "Study habits", "Bullying and peer pressure", "Discipline",
  "Career guidance", "Digital responsibility", "Other",
] as const;
const METHODS = [
  { id:"chat",label:"Chat" }, { id:"voice_call",label:"Voice call" },
  { id:"voice_note",label:"Voice note" }, { id:"video_call",label:"Video call" },
] as const;
type AdviceRequest = {
  id:string; requester_name?:string; requester_role?:string; requester_clinic_id?:string;
  academic_level:number; category:string; other_category?:string|null; additional_note?:string|null;
  reason:string; requested_methods:string[]; approved_methods?:string[]; fee_amount_ngn:number;
  payment_status:string; status:string; target_audience?:string; scheduled_at?:string|null;
  speaker_clinic_id?:string|null; speaker_name?:string|null; leader_label?:string|null;
  admin_note?:string|null; created_at:string;
};
function localDateTime(value?:string|null) {
  const date=value?new Date(value):new Date(Date.now()+60*60*1000);
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
}

export function AdviceRequestMenu() {
  const me=useClinic((state)=>state.me());
  const [expanded,setExpanded]=useState(false);
  const [level,setLevel]=useState("1");
  const [category,setCategory]=useState<string>("Academics");
  const [otherCategory,setOtherCategory]=useState("");
  const [note,setNote]=useState("");
  const [reason,setReason]=useState("");
  const [methods,setMethods]=useState<string[]>(["chat"]);
  const [terms,setTerms]=useState(false);
  const [videoDress,setVideoDress]=useState(false);
  const [requests,setRequests]=useState<AdviceRequest[]>([]);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const refresh=useCallback(async()=>{
    if(!supabase)return;
    const {data,error}=await supabase.rpc("mc_list_my_student_advice_requests");
    if(!error)setRequests(Array.isArray(data)?data as AdviceRequest[]:[]);
  },[]);
  useEffect(()=>{void refresh();},[refresh,me?.id]);
  if(!me || !["parent","teacher"].includes(me.role))return null;
  const toggleMethod=(id:string)=>setMethods((current)=>current.includes(id)?current.filter((item)=>item!==id):[...current,id]);
  const submit=async()=>{
    if(!supabase)return;
    setBusy(true);setMessage("");
    const {data,error}=await supabase.rpc("mc_submit_student_advice_request",{
      p_academic_level:Number(level),p_category:category,p_other_category:otherCategory,
      p_additional_note:note,p_reason:reason,p_requested_methods:methods,
      p_terms_accepted:terms,p_video_dress_acknowledged:methods.includes("video_call")?videoDress:true,
    });
    setBusy(false);
    if(error){setMessage(error.message);return;}
    setMessage("Your request has been sent for review. The ₦4,000 fee must be verified before a session is scheduled.");
    setCategory("Academics");setOtherCategory("");setNote("");setReason("");setMethods(["chat"]);setTerms(false);setVideoDress(false);
    void refresh();void data;
  };
  return <Card>
    <button type="button" onClick={()=>setExpanded((value)=>!value)} aria-expanded={expanded} className="flex w-full items-center justify-between gap-3 text-left">
      <span><span className="block font-bold">Advise a Student</span><span className="mt-1 block text-xs text-muted">Request an approved opportunity to guide students.</span></span>
      <span className="rounded-full border border-line px-3 py-1 text-xs font-bold">{expanded?"Close":"Open menu"}</span>
    </button>
    {expanded ? <div className="mt-3 space-y-3 border-t border-line pt-3">
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">
        <strong>Session fee: ₦4,000.</strong> Your request is reviewed by the administrator. The session will be scheduled after payment is verified. This request form does not collect card details or make an in-app payment.
        <p className="mt-2">You must not advertise products or services, use vulgar language, speak against any religion, or speak against parents. Respect students and their families at all times. Please attend your appointment. There is no acceptable excuse for missing a confirmed appointment; a missed session may be cancelled or reassigned.</p>
        <p className="mt-2">For video calls, dress appropriately and professionally. An unsuitable appearance may result in the session being cancelled or reassigned.</p>
      </div>
      <label className="block text-sm font-semibold">Academic level</label>
      <select value={level} onChange={(event)=>setLevel(event.target.value)} className="min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm"><option value="1">Level 1</option><option value="2">Level 2</option><option value="3">Level 3</option></select>
      <label className="block text-sm font-semibold">What would you like to advise students about?</label>
      <select value={category} onChange={(event)=>setCategory(event.target.value)} className="min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm">{CATEGORIES.map((item)=><option key={item} value={item}>{item}</option>)}</select>
      {category==="Other"?<Field value={otherCategory} onChange={(event)=>setOtherCategory(event.target.value)} placeholder="Describe the topic"/>:null}
      <label className="block text-sm font-semibold">Additional note (optional)</label>
      <Area rows={3} value={note} onChange={(event)=>setNote(event.target.value)} placeholder="Add any useful context for the administrator."/>
      <label className="block text-sm font-semibold">Reason for this request</label>
      <Area rows={3} value={reason} onChange={(event)=>setReason(event.target.value)} placeholder="Explain why you would like to advise students."/>
      <div><p className="text-sm font-semibold">Preferred session methods</p><div className="mt-2 grid grid-cols-2 gap-2">{METHODS.map((item)=><label key={item.id} className="flex items-center gap-2 rounded-xl border border-line p-2 text-sm"><input type="checkbox" checked={methods.includes(item.id)} onChange={()=>toggleMethod(item.id)}/>{item.label}</label>)}</div><p className="mt-2 text-[11px] text-muted">Chat and voice notes are supported. Voice and video calls are recorded as preferences; they will only be offered when in-app calling is enabled.</p></div>
      {methods.includes("video_call")?<label className="flex items-start gap-2 rounded-xl border border-line p-3 text-xs"><input type="checkbox" checked={videoDress} onChange={(event)=>setVideoDress(event.target.checked)}/><span>I understand that I must dress appropriately and professionally for a video session.</span></label>:null}
      <label className="flex items-start gap-2 rounded-xl border border-line p-3 text-xs"><input type="checkbox" checked={terms} onChange={(event)=>setTerms(event.target.checked)}/><span>I accept the student guidance rules and understand that the administrator must approve and schedule my session.</span></label>
      <Btn className="w-full" disabled={busy||!reason.trim()||methods.length===0||!terms||(category==="Other"&&!otherCategory.trim())||(methods.includes("video_call")&&!videoDress)} onClick={()=>void submit()}>{busy?"Sending request…":"Send request · ₦4,000"}</Btn>
      {message?<p role="status" className="rounded-xl bg-mist p-3 text-sm">{message}</p>:null}
      <div className="border-t border-line pt-3"><p className="font-semibold">My advice requests</p>{requests.length?requests.map((request)=><div key={request.id} className="mt-2 rounded-xl border border-line p-3 text-xs">
        <p className="font-bold">{request.category} · Level {request.academic_level}</p>
        <p className="mt-1">Status: {request.status.replaceAll("_"," ")} · Fee: {request.payment_status.replaceAll("_"," ")}</p>
        {request.scheduled_at?<p className="mt-1 font-semibold text-clinic">Scheduled: {new Date(request.scheduled_at).toLocaleString("en-NG",{timeZone:"Africa/Lagos"})}</p>:null}
        {request.admin_note?<p className="mt-1">Admin note: {request.admin_note}</p>:null}
      </div>):<p className="mt-2 text-xs text-muted">You have not submitted an advice request.</p>}</div>
    </div>:null}
  </Card>;
}

export function StudentAdviceAdmin() {
  const [requests,setRequests]=useState<AdviceRequest[]>([]);
  const [drafts,setDrafts]=useState<Record<string,{target:string;methods:string[];scheduledAt:string;speakerClinicId:string;leader:string;note:string}>>({});
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const refresh=useCallback(async()=>{
    if(!supabase)return;
    const {data,error}=await supabase.rpc("mc_list_student_advice_requests");
    if(error){setMessage(error.message);return;}
    const list=Array.isArray(data)?data as AdviceRequest[]:[];
    setRequests(list);
    setDrafts((current)=>Object.fromEntries(list.map((request)=>[request.id,current[request.id]??{
      target:request.target_audience??"students",methods:request.approved_methods?.length?request.approved_methods:request.requested_methods,
      scheduledAt:localDateTime(request.scheduled_at),speakerClinicId:request.speaker_clinic_id??"",leader:request.leader_label??"",note:request.admin_note??"",
    }])));
  },[]);
  useEffect(()=>{void refresh();const timer=window.setInterval(()=>void refresh(),30000);return()=>window.clearInterval(timer);},[refresh]);
  const updateDraft=(id:string,patch:Partial<{target:string;methods:string[];scheduledAt:string;speakerClinicId:string;leader:string;note:string}>)=>setDrafts((current)=>({...current,[id]:{...current[id],...patch}}));
  const update=async(request:AdviceRequest,patch:Record<string,unknown>,success:string)=>{
    if(!supabase)return;setBusy(true);setMessage("");
    const {error}=await supabase.rpc("mc_update_student_advice_request",{p_request_id:request.id,...patch});
    setBusy(false);if(error){setMessage(error.message);return;}setMessage(success);void refresh();
  };
  const toggle=(id:string,method:string)=>{const current=drafts[id]?.methods??[];updateDraft(id,{methods:current.includes(method)?current.filter((x)=>x!==method):[...current,method]});};
  return <div className="space-y-3">
    <div className="flex items-center justify-between gap-2"><div><h3 className="font-bold">Student advice requests</h3><p className="text-xs text-muted">Review requestor profiles, verify the ₦4,000 fee and schedule approved sessions.</p></div><Btn tone="paper" onClick={()=>void refresh()}>Refresh</Btn></div>
    {requests.length?requests.map((request)=><Card key={request.id}>
      <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-bold">{request.requester_name??"Account"} · {request.requester_role} · {request.requester_clinic_id}</p><p className="text-xs text-muted">Requested {new Date(request.created_at).toLocaleString()}</p></div><span className="rounded-full border border-line px-2 py-1 text-[10px] font-bold">{request.status.replaceAll("_"," ")}</span></div>
      <p className="mt-2 text-sm font-semibold">Level {request.academic_level} · {request.category==="Other"?request.other_category:request.category}</p>
      <p className="mt-2 whitespace-pre-wrap text-sm">{request.reason}</p>
      {request.additional_note?<p className="mt-2 whitespace-pre-wrap text-xs text-muted">Additional note: {request.additional_note}</p>:null}
      <p className="mt-2 text-xs">Requested methods: {request.requested_methods.join(", ")}</p>
      <p className="mt-1 text-xs font-semibold">Fee ₦{request.fee_amount_ngn.toLocaleString()} · {request.payment_status.replaceAll("_"," ")}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Btn tone="paper" disabled={busy||request.payment_status==="verified"} onClick={()=>void update(request,{p_payment_status:"verified"},"₦4,000 marked as verified.")}>Mark ₦4,000 received</Btn>
        <Btn tone="paper" disabled={busy||request.payment_status==="rejected"} onClick={()=>void update(request,{p_payment_status:"rejected"},"Payment marked as not verified.")}>Reject payment</Btn>
        <Btn tone="miss" disabled={busy||request.status==="rejected"} onClick={()=>void update(request,{p_status:"rejected"},"Advice request rejected.")}>Reject request</Btn>
      </div>
      <div className="mt-3 space-y-2 border-t border-line pt-3">
        <label className="block text-xs font-semibold">Who will receive the advice?</label>
        <select value={drafts[request.id]?.target??"students"} onChange={(event)=>updateDraft(request.id,{target:event.target.value})} className="min-h-10 w-full rounded-xl border border-line bg-card px-3 text-sm"><option value="students">Students · Math Room</option><option value="parents">Parents · Parents' Room</option></select>
        <p className="text-xs font-semibold">Approved methods</p><div className="grid grid-cols-2 gap-2">{METHODS.map((method)=><label key={method.id} className="flex items-center gap-2 rounded-lg border border-line p-2 text-xs"><input type="checkbox" checked={(drafts[request.id]?.methods??[]).includes(method.id)} onChange={()=>toggle(request.id,method.id)}/>{method.label}</label>)}</div>
        <label className="block text-xs font-semibold">Session date and time (Nigeria time)</label><input type="datetime-local" value={drafts[request.id]?.scheduledAt??""} onChange={(event)=>updateDraft(request.id,{scheduledAt:event.target.value})} className="min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm"/>
        <label className="block text-xs font-semibold">Invited speaker Clinic ID (optional)</label><Field value={drafts[request.id]?.speakerClinicId??""} onChange={(event)=>updateDraft(request.id,{speakerClinicId:event.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,20)})} placeholder="Teacher or parent Clinic ID"/>
        <label className="block text-xs font-semibold">Session leader name / label</label><Field value={drafts[request.id]?.leader??""} onChange={(event)=>updateDraft(request.id,{leader:event.target.value})} placeholder="Name or MC code"/>
        <label className="block text-xs font-semibold">Administrator note</label><Area rows={2} value={drafts[request.id]?.note??""} onChange={(event)=>updateDraft(request.id,{note:event.target.value})} placeholder="Optional note to the requestor"/>
        <Btn className="w-full" disabled={busy||request.payment_status!=="verified"||!drafts[request.id]?.scheduledAt||drafts[request.id]?.methods.length===0||(!drafts[request.id]?.speakerClinicId.trim()&&!drafts[request.id]?.leader.trim())} onClick={()=>void update(request,{
          p_status:"scheduled",p_scheduled_at:new Date(drafts[request.id].scheduledAt).toISOString(),
          p_target_audience:drafts[request.id].target,p_approved_methods:drafts[request.id].methods,
          p_speaker_clinic_id:drafts[request.id].speakerClinicId.trim()||null,p_leader_label:drafts[request.id].leader.trim()||null,
          p_admin_note:drafts[request.id].note.trim()||null,
        },"Advice session scheduled and room members notified.")}>Schedule session and invite speaker</Btn>
      </div>
    </Card>):<Card><p className="text-sm text-muted">No advice requests have been submitted.</p></Card>}
    {message?<p role="status" className="rounded-xl bg-mist p-3 text-sm">{message}</p>:null}
  </div>;
}
