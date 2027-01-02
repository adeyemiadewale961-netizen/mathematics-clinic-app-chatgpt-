import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/auth/supabase-client";
import { loadClinicDriveProfilePhoto } from "@/lib/clinic/backend-auth";
import { Btn, Card, Field } from "@/components/clinic/chrome";
import { DirectorLessonAdmin } from "@/components/clinic/lesson-admin";
import { DirectorAiAssistant } from "@/components/clinic/director-ai";
import { StoryStudio } from "@/components/clinic/story-studio";
import { PayrollDesk } from "@/components/clinic/payroll";
import { BankDesk } from "@/components/clinic/banktree";
import { FeatureAudienceControls } from "@/components/clinic/feature-audience-controls";
import { DirectorSecuritySettings } from "@/components/clinic/director-security";
import { CounsellingLibraryManager, MultiplicationControls } from "@/components/clinic/admin";
import { MultiplicationMusicControls } from "@/components/clinic/multiplication-music";
import { HolidayManagement } from "@/components/clinic/holiday-management";
import { DirectorTeacherDemoDesk } from "@/components/clinic/teacher-demo-verification";
type Branch={id:string;branch_code:string;branch_name:string;status:"active"|"archived"};
type Grant={id:number;user_id:string;role:string;branch_id:string|null};
type Staff={user_id:string;account:{full_name:string;email:string|null;phone:string|null;account_status:string;state:string|null}|null;grants:Grant[]};
type Audit={id:number;action:string;target_type:string;target_id:string|null;details:Record<string,unknown>;created_at:string};
type Competition={id:string;title:string;competition_tier:string;state_code:string|null;status:string;current_stage:number;scheduled_start:string|null;timezone:string};
type CustomerDeskStats={
 generatedAt:string;
 storage:{totalFiles:number;totalBytes:number;buckets:Array<{bucketId:string;files:number;bytes:number}>};
 callLogs:{records:number;estimatedBytes:number;databaseBytes:number;sampledRecords:number;signalingRecords:number;roomMembers:number};
 databaseTables:Array<{tableName:string;bytes:number}>;
 ringtone:{bucketId:string;files:number;bytes:number};
 competition:{competitions:number;events:number;entries:number;scores:number;localAttempts:number;preparationResponses:number};
 content:{lessonUnits:number;lessonVideos:number;questionBank:number;voiceAssets:number;notifications:number;videoClips:number};
 accounts:{students:number;parents:number;teachers:number};
};
const formatResourceBytes=(bytes:number)=>{
 if(!Number.isFinite(bytes)||bytes<=0)return "0 B";
 const units=["B","KB","MB","GB","TB"];let value=bytes,index=0;
 while(value>=1024&&index<units.length-1){value/=1024;index++;}
 return `${value.toFixed(index===0?0:2)} ${units[index]}`;
};
type Tab="overview"|"customerDesk"|"people"|"branches"|"staff"|"permissions"|"settings"|"finance"|"pro"|"payroll"|"competitions"|"lessons"|"questionBank"|"featureAccess"|"audit"|"ai"|"story"|"security"|"multiplication"|"holiday"|"tutorialSafety"|"videoSafety"|"teacherBroadcast";
type DirectoryAccount={clinic_id:string;role:"student"|"teacher"|"parent";full_name:string;photo_url:string|null;has_profile_photo:boolean;state:string|null;country:string|null};
type AdminPermission={permission_key:string;department_key:string;display_name:string;description:string;sensitive:boolean;active:boolean};
type AdminPermissionGrant={id:number;user_id:string;permission_key:string;granted_at:string;grant_note:string|null};
const initials=(name:string)=>name.trim().split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]?.toUpperCase()||"").join("")||"MC";
function DirectoryProfilePhoto({person}:{person:DirectoryAccount}){
 const [photo,setPhoto]=useState(person.photo_url??"");
 useEffect(()=>{
  let active=true;let objectUrl="";
  setPhoto(person.photo_url??"");
  if(!person.has_profile_photo)return;
  void loadClinicDriveProfilePhoto(person.clinic_id).then(url=>{
   objectUrl=url;
   if(active&&url)setPhoto(url);
   else if(url)URL.revokeObjectURL(url);
  }).catch(()=>{});
  return()=>{active=false;if(objectUrl)URL.revokeObjectURL(objectUrl);};
 },[person.clinic_id,person.has_profile_photo,person.photo_url]);
 return <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full border border-line bg-mist">{photo?<img src={photo} alt={person.full_name+" profile"} className="size-full object-cover" loading="lazy" onError={()=>setPhoto("")}/>:<span className="text-sm font-black text-clinic">{initials(person.full_name)}</span>}</div>;
}

const labels:Record<string,string>={international_registration_enabled:"International registration",competition_rewards_enabled:"Show competition rewards",motivation_strip_enabled:"Motivation messages",home_advert_strip_enabled:"Home advert strip",group_meetings_enabled:"Group meetings",voice_changer_enabled:"Voice changer",support_payments_enabled:"Support payments",student_adverts_enabled:"Student adverts",parent_teacher_adverts_enabled:"Parent/teacher adverts",student_advert_submission_enabled:"Student advert submissions"};


type TutorialSafetyReport={id:string;session_id:string;teacher_user_id:string;teacher_clinic_id:string;tutorial_title:string;tutorial_topic:string;elapsed_ms:number;occurred_at:string;lesson_timestamp:string;category:string;confidence:number;summary:string;transcript_excerpt:string;model_name:string;review_status:string;review_note:string;reviewed_at:string|null};
function TutorialSafetyReports(){
 const [reports,setReports]=useState<TutorialSafetyReport[]>([]);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(""),[error,setError]=useState("");
 const [notes,setNotes]=useState<Record<string,string>>({});
 const refresh=useCallback(async()=>{
  if(!supabase)throw new Error("Mathematics Clinic is not connected.");
  const {data,error:invokeError}=await supabase.functions.invoke("tutorial-safety-monitor",{body:{action:"admin_list"}});
  if(invokeError||data?.ok!==true)throw new Error(data?.error||invokeError?.message||"Safety reports could not be loaded.");
  setReports(Array.isArray(data.reports)?data.reports:[]);
 },[]);
 useEffect(()=>{let active=true;void refresh().catch(e=>{if(active)setError(e instanceof Error?e.message:"Safety reports could not be loaded.");}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[refresh]);
 const review=async(reportId:string,status:string)=>{
  if(!supabase)return;
  setBusy(reportId);setError("");
  try{
   const {data,error:invokeError}=await supabase.functions.invoke("tutorial-safety-monitor",{body:{action:"admin_review",report_id:reportId,review_status:status,review_note:notes[reportId]??""}});
   if(invokeError||data?.ok!==true)throw new Error(data?.error||invokeError?.message||"Review could not be saved.");
   await refresh();
  }catch(e){setError(e instanceof Error?e.message:"Review could not be saved.");}
  finally{setBusy("");}
 };
 const label=(value:string)=>value==="nudity_or_sexual_content"?"Nudity / sexual content":value==="sexual_language"?"Sexual language":value==="abusive_or_harassing_language"?"Abuse / harassment":"Other safety concern";
 return <div className="space-y-3">
  <Card><div className="flex items-center justify-between gap-2"><div><h3 className="font-semibold">Live tutorial safety reports</h3><p className="mt-1 text-xs text-muted">Gemini flags are time-stamped against the lesson clock. Review each report; no teacher or student is automatically punished.</p></div><Btn tone="ghost" disabled={loading||!!busy} onClick={()=>{setLoading(true);void refresh().catch(e=>setError(e instanceof Error?e.message:"Refresh failed.")).finally(()=>setLoading(false));}}>Refresh</Btn></div></Card>
  {error?<p role="alert" className="rounded-xl bg-miss/10 p-3 text-sm text-miss">{error}</p>:null}
  {loading?<p className="text-sm text-muted">Loading safety reports…</p>:null}
  {!loading&&!reports.length?<Card><p className="text-sm text-muted">No safety reports have been generated yet.</p></Card>:null}
  {reports.map(report=><Card key={report.id} className="space-y-2">
   <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-sm">{label(report.category)}</b><span className="rounded-full border border-line px-2 py-1 text-[11px] font-semibold">{report.review_status.replaceAll("_"," ")}</span></div>
   <p className="text-sm font-semibold">{report.tutorial_title||"Teacher tutorial"} · {report.tutorial_topic}</p><p className="text-sm">{report.summary}</p>
   <div className="grid grid-cols-2 gap-2 text-xs text-muted"><span>Lesson time: <b className="text-main">{report.lesson_timestamp}</b></span><span>Confidence: <b className="text-main">{Math.round(Number(report.confidence)*100)}%</b></span><span>Teacher Clinic ID: <b className="text-main">{report.teacher_clinic_id||"Not available"}</b></span><span>Reported: {new Date(report.occurred_at).toLocaleString("en-NG",{timeZone:"Africa/Lagos"})} WAT</span></div>
   {report.transcript_excerpt?<p className="rounded-lg bg-mist p-2 text-xs">Speech excerpt: “{report.transcript_excerpt}”</p>:null}
   <label className="block text-xs text-muted">Administrator review note<textarea className="mt-1 w-full rounded-xl border border-line bg-card p-2 text-sm text-main" rows={2} value={notes[report.id]??report.review_note??""} onChange={e=>setNotes(v=>({...v,[report.id]:e.target.value}))} placeholder="Record what you checked and any follow-up."/></label>
   <div className="flex flex-wrap gap-2"><Btn tone="paper" disabled={!!busy} onClick={()=>void review(report.id,"reviewed")}>Mark reviewed</Btn><Btn tone="ghost" disabled={!!busy} onClick={()=>void review(report.id,"false_positive")}>False positive</Btn><Btn tone="miss" disabled={!!busy} onClick={()=>void review(report.id,"action_required")}>Action required</Btn><Btn tone="ghost" disabled={!!busy} onClick={()=>void review(report.id,"closed")}>Close</Btn></div>
  </Card>)}
 </div>;
}

type SharedVideoSafetyReport={id:string;source_kind:string;source_id:string;title:string;topic:string;elapsed_ms:number;occurred_at:string;lesson_timestamp:string;category:string;confidence:number;summary:string;transcript_excerpt:string;review_status:string;review_note:string;reviewed_at:string|null};
function SharedVideoSafetyReports(){
 const [reports,setReports]=useState<SharedVideoSafetyReport[]>([]);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(""),[error,setError]=useState("");
 const [notes,setNotes]=useState<Record<string,string>>({});
 const refresh=useCallback(async()=>{
  if(!supabase)throw new Error("Mathematics Clinic is not connected.");
  const {data,error:invokeError}=await supabase.functions.invoke("video-safety-monitor",{body:{action:"admin_list"}});
  if(invokeError||data?.ok!==true)throw new Error(data?.error||invokeError?.message||"Video safety reports could not be loaded.");
  setReports(Array.isArray(data.reports)?data.reports:[]);
 },[]);
 useEffect(()=>{let active=true;void refresh().catch(e=>{if(active)setError(e instanceof Error?e.message:"Video safety reports could not be loaded.");}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[refresh]);
 const review=async(reportId:string,status:string)=>{
  if(!supabase)return;setBusy(reportId);setError("");
  try{
   const {data,error:invokeError}=await supabase.functions.invoke("video-safety-monitor",{body:{action:"admin_review",report_id:reportId,review_status:status,review_note:notes[reportId]??""}});
   if(invokeError||data?.ok!==true)throw new Error(data?.error||invokeError?.message||"Review could not be saved.");
   const current=reports.find(item=>item.id===reportId);
   if(status==="false_positive"&&current?.source_kind==="recorded_tutorial"){
    const form=new FormData();form.set("action","release_tutorial_recording_after_safety_review");form.set("report_id",reportId);
    const {data:release,error:releaseError}=await supabase.functions.invoke("clinic-drive-media",{body:form});
    if(releaseError||release?.ok!==true)throw new Error(release?.error||releaseError?.message||"The report was cleared, but the tutorial recording remains private and could not be released.");
   }
   if(status==="false_positive"&&(current?.source_kind==="live_lesson"||current?.source_kind==="live_counseling")){
    const form=new FormData();form.set("action","release_live_backup_after_safety_review");form.set("report_id",reportId);
    const {data:release,error:releaseError}=await supabase.functions.invoke("clinic-drive-media",{body:form});
    if(releaseError||release?.ok!==true)throw new Error(release?.error||releaseError?.message||"The report was cleared, but the live backup remains held.");
   }
   await refresh();
  }catch(e){setError(e instanceof Error?e.message:"Review could not be saved.");}
  finally{setBusy("");}
 };
 const label=(value:string)=>value==="nudity_or_sexual_content"?"Nudity / sexual content":value==="sexual_language"?"Sexual language":value==="abusive_or_harassing_language"?"Abuse / harassment":"Other safety concern";
 const source=(value:string)=>value.replaceAll("_"," ");
 return <div className="space-y-3">
  <Card><div className="flex items-center justify-between gap-2"><div><h3 className="font-semibold">All video safety reports</h3><p className="mt-1 text-xs text-muted">Shared moderation reports across connected video sources. Times are measured from the start of the source video/session. Review findings before taking action.</p></div><Btn tone="ghost" disabled={loading||!!busy} onClick={()=>{setLoading(true);void refresh().catch(e=>setError(e instanceof Error?e.message:"Refresh failed.")).finally(()=>setLoading(false));}}>Refresh</Btn></div></Card>
  {error?<p role="alert" className="rounded-xl bg-miss/10 p-3 text-sm text-miss">{error}</p>:null}
  {loading?<p className="text-sm text-muted">Loading video safety reports…</p>:null}
  {!loading&&!reports.length?<Card><p className="text-sm text-muted">No shared video safety reports have been generated yet.</p></Card>:null}
  {reports.map(report=><Card key={report.id} className="space-y-2">
   <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-sm">{label(report.category)}</b><span className="rounded-full border border-line px-2 py-1 text-[11px] font-semibold">{report.review_status.replaceAll("_"," ")}</span></div>
   <p className="text-sm font-semibold">{report.title||"Mathematics Clinic video"}</p><p className="text-sm">{report.summary}</p>
   <div className="grid grid-cols-2 gap-2 text-xs text-muted"><span>Source: <b className="text-main">{source(report.source_kind)}</b></span><span>Video time: <b className="text-main">{report.lesson_timestamp}</b></span><span>Confidence: <b className="text-main">{Math.round(Number(report.confidence)*100)}%</b></span><span>Reported: {new Date(report.occurred_at).toLocaleString("en-NG",{timeZone:"Africa/Lagos"})} WAT</span></div>
   {report.topic?<p className="text-xs text-muted">Topic: {report.topic}</p>:null}
   {report.transcript_excerpt?<p className="rounded-lg bg-mist p-2 text-xs">Speech excerpt: “{report.transcript_excerpt}”</p>:null}
   <label className="block text-xs text-muted">Administrator review note<textarea className="mt-1 w-full rounded-xl border border-line bg-card p-2 text-sm text-main" rows={2} value={notes[report.id]??report.review_note??""} onChange={e=>setNotes(v=>({...v,[report.id]:e.target.value}))} placeholder="Record what you checked and any follow-up."/></label>
   <div className="flex flex-wrap gap-2"><Btn tone="paper" disabled={!!busy} onClick={()=>void review(report.id,"reviewed")}>Mark reviewed</Btn><Btn tone="ghost" disabled={!!busy} onClick={()=>void review(report.id,"false_positive")}>False positive</Btn><Btn tone="miss" disabled={!!busy} onClick={()=>void review(report.id,"action_required")}>Action required</Btn><Btn tone="ghost" disabled={!!busy} onClick={()=>void review(report.id,"closed")}>Close</Btn></div>
  </Card>)}
 </div>;
}

type FeaturePlanItem={feature_key:string;display_name:string;category:string;access_tier:"free"|"pro"};
function DirectorFeaturePlan(){
 const [features,setFeatures]=useState<FeaturePlanItem[]>([]);
 const [price,setPrice]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const invoke=useCallback(async(action:string,extra:Record<string,unknown>={})=>{
  if(!supabase)throw new Error("Secure Director service unavailable.");
  const {data,error}=await supabase.functions.invoke("director-control",{body:{action,...extra}});
  if(error)throw new Error(error.message);if(data?.error)throw new Error(data.error);return data;
 },[]);
 const refresh=useCallback(async()=>{
  setBusy(true);setError("");
  try{const d=await invoke("feature_plan_overview");setFeatures(d.features||[]);setPrice(d.subscription?.monthly_price_kobo==null?"":String(Number(d.subscription.monthly_price_kobo)/100));}
  catch(e){setError(e instanceof Error?e.message:"Feature plan could not be loaded.");}
  finally{setBusy(false);}
 },[invoke]);
 useEffect(()=>{void refresh();},[refresh]);
 const saveTier=async(key:string,tier:"free"|"pro")=>{
  setBusy(true);setError("");setNotice("");
  try{await invoke("set_feature_tier",{feature_key:key,access_tier:tier});setNotice("Feature tier saved and recorded in the Director audit.");}
  catch(e){setError(e instanceof Error?e.message:"Feature tier could not be saved.");}
  finally{setBusy(false);await refresh();}
 };
 const savePrice=async()=>{
  const amount=price.trim()===""?null:Math.round(Number(price)*100);
  if(amount!==null&&(!Number.isSafeInteger(amount)||amount<100||amount>100000000)){setError("Enter a valid monthly price in naira or leave it blank.");return;}
  setBusy(true);setError("");setNotice("");
  try{await invoke("set_subscription_price",{monthly_price_kobo:amount});setNotice("Monthly price draft saved. Subscription sales remain disabled until Google Play Billing and subscription entitlements are implemented.");}
  catch(e){setError(e instanceof Error?e.message:"Subscription price could not be saved.");}
  finally{setBusy(false);}
 };
 return <div className="space-y-3">
  <Card>
   <h3 className="font-semibold">Director Free / Pro feature plan</h3>
   <p className="mt-1 text-xs text-muted">Choose which listed features are intended to be Free or Pro. These are plan settings only: Pro access is not yet enforced and subscription checkout is not enabled.</p>
   <div className="mt-3 space-y-2">
    {features.map(item=><div key={item.feature_key} className="flex items-center justify-between gap-3 rounded-xl border border-line p-3">
     <div className="min-w-0"><p className="text-sm font-semibold">{item.display_name}</p><p className="text-xs text-muted">{item.category}</p></div>
     <select aria-label={item.display_name+" access tier"} className="rounded-xl border border-line bg-card p-2 text-sm" value={item.access_tier} disabled={busy} onChange={e=>void saveTier(item.feature_key,e.target.value as "free"|"pro")}><option value="free">Free</option><option value="pro">Pro</option></select>
    </div>)}
   </div>
   <Btn className="mt-3 w-full" tone="ghost" disabled={busy} onClick={()=>void refresh()}>Refresh feature list</Btn>
  </Card>
  <Card>
   <h3 className="font-semibold">Future monthly subscription price</h3>
   <p className="mt-1 text-xs text-muted">Save a draft price in naira. This does not activate subscriptions or charge anyone.</p>
   <label className="mt-3 block text-xs text-muted">Monthly price (₦) · leave blank if undecided<input type="number" min="1" step="1" className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm" value={price} onChange={e=>setPrice(e.target.value)} placeholder="Not set"/></label>
   <Btn className="mt-3 w-full" disabled={busy} onClick={()=>void savePrice()}>Save monthly price draft</Btn>
   <p className="mt-2 text-xs text-muted">Subscription sales are deliberately disabled until Google Play Billing, server-side subscription verification, renewals, cancellations and Pro entitlement checks are completed.</p>
  </Card>
  {error?<p role="alert" className="text-sm text-miss">{error}</p>:null}
  {notice?<p className="text-sm text-clinic">{notice}</p>:null}
 </div>;
}


type StatePopulation={state_name:string;registered_students:number;registered_parents:number;registered_teachers:number;branch_id:string|null;branch_status:string|null};

function StateBranchManagement({branches,onRefresh,saving}:{branches:Branch[];onRefresh:()=>Promise<void>;saving:boolean}){
 const [enabled,setEnabled]=useState(false),[rows,setRows]=useState<StatePopulation[]>([]);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const stateBranches=branches.filter(branch=>branch.branch_code.startsWith("NG-"));
 const refresh=useCallback(async()=>{
  if(!supabase)return;
  setLoading(true);setError("");
  try{
   const [settingResult,populationResult]=await Promise.all([
    supabase.from("mc_app_settings").select("branch_mode_enabled").eq("id",true).single(),
    supabase.rpc("mc_director_get_state_population")
   ]);
   if(settingResult.error)throw settingResult.error;
   if(populationResult.error)throw populationResult.error;
   setEnabled(Boolean(settingResult.data?.branch_mode_enabled));
   setRows((populationResult.data||[]) as StatePopulation[]);
  }catch(cause){setError(cause instanceof Error?cause.message:"State branch information could not be loaded.");}
  finally{setLoading(false);}
 },[]);
 useEffect(()=>{void refresh();},[refresh]);
 const toggleMode=async(next:boolean)=>{
  if(!supabase)return;
  setBusy(true);setError("");setNotice("");
  try{
   const {error}=await supabase.rpc("mc_director_set_branch_mode",{p_enabled:next});
   if(error)throw error;
   setEnabled(next);
   setNotice(next?"State branch mode enabled. Only activated states will receive new registrations.":"State branch mode switched off. The country remains under the national hub.");
   await refresh();
  }catch(cause){setError(cause instanceof Error?cause.message:"Branch mode could not be changed.");}
  finally{setBusy(false);}
 };
 const setStateStatus=async(branch:Branch)=>{
  if(!supabase)return;
  setBusy(true);setError("");setNotice("");
  try{
   const {data,error}=await supabase.functions.invoke("director-control",{body:{action:"update_branch",branch_id:branch.id,status:branch.status==="active"?"archived":"active"}});
   if(error)throw error;if(data?.error)throw new Error(data.error);
   setNotice(branch.status==="active"?branch.branch_name+" paused.":" "+branch.branch_name+" activated.");
   await onRefresh();await refresh();
  }catch(cause){setError(cause instanceof Error?cause.message:"The state branch could not be updated.");}
  finally{setBusy(false);}
 };
 return <div className="space-y-3">
  <Card>
   <h3 className="font-semibold">National hub and state branches</h3>
   <p className="mt-1 text-sm text-muted">The country continues to work as one team while this switch is OFF. The 36 states and FCT are prepared in the background; no one is separated into state teams until you turn this ON.</p>
   <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line p-3">
    <div><b className="text-sm">State branch mode</b><p className="text-xs text-muted">{enabled?"ON · activated states are separate":"OFF · everyone works under the national hub"}</p></div>
    <Btn tone={enabled?"miss":"clinic"} disabled={busy||loading} onClick={()=>void toggleMode(!enabled)}>{busy?"Saving…":enabled?"Turn OFF":"Turn ON"}</Btn>
   </div>
   <p className="mt-2 text-xs text-muted">When ON, new registrations are assigned automatically to their selected state only if that state has been activated. Dormant states remain part of the national hub. Turning this OFF returns the app to one national operating mode without deleting branch records.</p>
   {notice?<p role="status" className="mt-2 text-sm text-clinic">{notice}</p>:null}
   {error?<p role="alert" className="mt-2 text-sm text-miss">{error}</p>:null}
  </Card>
  <Card>
   <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">State population</h3><Btn tone="ghost" disabled={loading||busy} onClick={()=>void refresh()}>Refresh</Btn></div>
   <p className="mt-1 text-xs text-muted">Use these figures to decide when a state has enough learners to open a branch. Counts are registered accounts, not estimates.</p>
   {loading?<p className="mt-3 text-sm text-muted">Loading state figures…</p>:<div className="mt-2 space-y-2">{rows.map(row=><div key={row.state_name} className="rounded-xl border border-line p-3"><div className="flex items-center justify-between gap-2"><b className="text-sm">{row.state_name}</b><span className="text-xs text-muted">{row.branch_status==="active"?"Branch active":"National hub"}</span></div><div className="mt-2 grid grid-cols-3 gap-2 text-center"><div><b className="text-lg tabular-nums">{row.registered_students}</b><p className="text-[11px] text-muted">Students</p></div><div><b className="text-lg tabular-nums">{row.registered_parents}</b><p className="text-[11px] text-muted">Parents</p></div><div><b className="text-lg tabular-nums">{row.registered_teachers}</b><p className="text-[11px] text-muted">Teachers</p></div></div></div>)}</div>}
  </Card>
  <Card>
   <h3 className="font-semibold">Activate states gradually ({stateBranches.filter(branch=>branch.status==="active").length}/37 active)</h3>
   <p className="mt-1 text-xs text-muted">You can prepare or pause each state separately. Activating a state does not automatically create staff accounts or move existing users.</p>
   <div className="mt-3 space-y-2">{stateBranches.map(branch=><div key={branch.id} className="flex items-center justify-between gap-3 rounded-xl border border-line p-3"><div className="min-w-0"><b className="text-sm">{branch.branch_name}</b><p className="text-xs text-muted">{branch.branch_code}</p></div><Btn tone={branch.status==="active"?"miss":"paper"} disabled={busy||saving} onClick={()=>void setStateStatus(branch)}>{branch.status==="active"?"Pause":"Activate"}</Btn></div>)}</div>
  </Card>
 </div>;
}

function GoogleSignInControls() {
 const [enabled,setEnabled]=useState(false),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[note,setNote]=useState("");
 const refresh=useCallback(async()=>{
  if(!supabase){setLoading(false);setNote("Secure database connection unavailable.");return;}
  const{data,error}=await supabase.rpc("mc_google_signin_enabled");
  if(error)throw error;
  setEnabled(data===true);setLoading(false);
 },[]);
 useEffect(()=>{void refresh().catch(e=>{setLoading(false);setNote(e instanceof Error?e.message:"Could not load Google sign-in setting.");});},[refresh]);
 const save=async(next:boolean)=>{
  if(!supabase||busy)return;setBusy(true);setNote("");
  try{
   const{data:auth,error:authError}=await supabase.auth.getUser();
   if(authError||!auth.user)throw new Error("Please sign in again.");
   const{error}=await supabase.from("mc_app_settings").update({google_sign_in_enabled:next,updated_by:auth.user.id,updated_at:new Date().toISOString()}).eq("id",true);
   if(error)throw error;
   await refresh();
   setNote(next?"Google sign-in is now available on the welcome screen.":"Google sign-in is OFF. Its option disappears from the welcome screen.");
  }catch(e){setNote(e instanceof Error?e.message:"Could not save Google sign-in setting.");}
  finally{setBusy(false);}
 };
 return <Card><h3 className="font-semibold">Google sign-in / sign-up</h3><p className="mt-1 text-sm text-muted">Switch this off to remove Google from the opening screen. Phone number and PIN registration/sign-in remain available. New Google account creation is also blocked by the backend while this switch is off.</p><div className="mt-3 flex items-center justify-between gap-3"><span className="text-sm font-semibold">{loading?"Checking setting…":enabled?"Google sign-in is ON":"Google sign-in is OFF"}</span><Btn disabled={loading||busy} tone={enabled?"miss":"clinic"} onClick={()=>void save(!enabled)}>{busy?"Saving…":enabled?"Turn Google OFF":"Turn Google ON"}</Btn></div>{note?<p role="status" className="mt-2 text-xs text-muted">{note}</p>:null}</Card>;
}

export function DirectorControlPanel(){
 const [tab,setTab]=useState<Tab>("overview"),[visitedTabs,setVisitedTabs]=useState<Set<Tab>>(()=>new Set<Tab>(["overview"])),[branches,setBranches]=useState<Branch[]>([]),[staff,setStaff]=useState<Staff[]>([]),[settings,setSettings]=useState<Record<string,unknown>>({}),[audit,setAudit]=useState<Audit[]>([]),[competitions,setCompetitions]=useState<Competition[]>([]),[reasons,setReasons]=useState<Record<string,string>>({});
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [directory,setDirectory]=useState<DirectoryAccount[]>([]),[directoryRole,setDirectoryRole]=useState<"student"|"teacher"|"parent">("student"),[directoryLoading,setDirectoryLoading]=useState(false);
 const [financeDraft,setFinanceDraft]=useState<Record<string,string|boolean>>({}),[coinChargingEnabled,setCoinChargingEnabled]=useState(false),[lessonRewardsEnabled,setLessonRewardsEnabled]=useState(true),[lessonRewardRate,setLessonRewardRate]=useState("0");
 const [code,setCode]=useState(""),[name,setName]=useState(""),[target,setTarget]=useState(""),[role,setRole]=useState("admin"),[branchId,setBranchId]=useState(""),[names,setNames]=useState<Record<string,string>>({});
 const [permissionCatalog,setPermissionCatalog]=useState<AdminPermission[]>([]),[permissionGrants,setPermissionGrants]=useState<AdminPermissionGrant[]>([]),[permissionTarget,setPermissionTarget]=useState(""),[permissionKey,setPermissionKey]=useState(""),[permissionNote,setPermissionNote]=useState("");
 const [customerDeskStats,setCustomerDeskStats]=useState<CustomerDeskStats|null>(null),[customerDeskLoading,setCustomerDeskLoading]=useState(false),[customerDeskError,setCustomerDeskError]=useState(""),[customerHistoryClearing,setCustomerHistoryClearing]=useState(false);
 const tabRef=useRef<Tab>(tab);
 useEffect(()=>{tabRef.current=tab;},[tab]);
 useEffect(()=>{
  const handleDirectorBack=(event:Event)=>{
   if(tabRef.current!=="overview"){event.preventDefault();setTab("overview");}
  };
  window.addEventListener("mc-director-back-request",handleDirectorBack);
  return ()=>window.removeEventListener("mc-director-back-request",handleDirectorBack);
 },[]);
 const openTab=(next:Tab)=>{setTab(next);setVisitedTabs(previous=>new Set(previous).add(next));};
 const invoke=useCallback(async(action:string,extra:Record<string,unknown>={})=>{if(!supabase)throw new Error("Secure Director service unavailable.");const {data,error}=await supabase.functions.invoke("director-control",{body:{action,...extra}});if(error)throw new Error(error.message);if(data?.error)throw new Error(data.error);return data;},[]);
 const loadCustomerDeskStats=useCallback(async()=>{
  if(!supabase)throw new Error("Secure Director service unavailable.");
  setCustomerDeskLoading(true);setCustomerDeskError("");
  try{
   const {data,error}=await supabase.functions.invoke("care-live",{body:{op:"resource_stats"}});
   if(error)throw new Error(error.message);
   if(data?.error)throw new Error(data.error);
   setCustomerDeskStats(data as CustomerDeskStats);
  }catch(cause){
   const message=cause instanceof Error?cause.message:"Customer Desk statistics could not be loaded.";
   setCustomerDeskError(message);throw cause;
  }finally{setCustomerDeskLoading(false);}
 },[]);
 const clearAllCustomerCallLogs=async()=>{
  if(customerHistoryClearing||!supabase)return;
  if(!window.confirm("Clear call history from every student, parent and teacher account? This will not delete active calls or the underlying audit records."))return;
  setCustomerHistoryClearing(true);setError("");setNotice("");
  try{
   const {data,error}=await supabase.functions.invoke("care-live",{body:{op:"clear_all_customer_history"}});
   if(error)throw new Error(error.message);
   if(data?.error)throw new Error(data.error);
   setNotice(`Cleared ${Number(data?.clearedCalls??0)} call records from ${Number(data?.customersAffected??0)} customer histories.`);
   await loadCustomerDeskStats();
  }catch(cause){setError(cause instanceof Error?cause.message:"Customer call histories could not be cleared.");}
  finally{setCustomerHistoryClearing(false);}
 };
 const refresh=useCallback(async()=>{setLoading(true);setError("");try{const d=await invoke("overview");setBranches(d.branches||[]);setStaff(d.staff||[]);setSettings(d.settings||{});setAudit(d.audit||[]);const coin=d.finance?.coin_settings||{},practice=d.finance?.practice_settings||{},coinControls=d.finance?.coin_controls||{};setCoinChargingEnabled(Boolean(coinControls.charges_enabled));setLessonRewardsEnabled(Boolean(coinControls.lesson_watch_rewards_enabled));setLessonRewardRate(String(coinControls.lesson_watch_coins_per_hour??0));setCompetitions(d.competitions||[]);setFinanceDraft({points_required_per_conversion:String(coin.points_required_per_conversion??1000),coins_per_conversion:String(coin.coins_per_conversion??50),practice_enabled:Boolean(practice.enabled),practice_coin_cost:String(practice.coin_cost??4),practice_question_count:String(practice.question_count??10),practice_daily_limit:practice.daily_limit==null?"":String(practice.daily_limit)});}catch(e){setError(e instanceof Error?e.message:"Unable to load Director records.");}finally{setLoading(false);}},[invoke]);
 useEffect(()=>{void refresh();},[refresh]);
 useEffect(()=>{
  if(tab!=="people")return;
  let active=true;setDirectoryLoading(true);
  void invoke("accounts_directory").then(d=>{if(active)setDirectory(Array.isArray(d.accounts)?d.accounts:[]);})
   .catch(e=>{if(active)setError(e instanceof Error?e.message:"People profiles could not be loaded.");})
   .finally(()=>{if(active)setDirectoryLoading(false);});
  return()=>{active=false;};
 },[tab,invoke]);
 useEffect(()=>{if(tab!=="permissions"||loading)return;let cancelled=false;void invoke("admin_permissions").then(d=>{if(!cancelled){setPermissionCatalog(d.permissions||[]);setPermissionGrants(d.grants||[]);}}).catch(e=>{if(!cancelled)setError(e instanceof Error?e.message:"Unable to load department permissions.");});return()=>{cancelled=true;};},[tab,loading,invoke]);
 useEffect(()=>{if(tab!=="customerDesk")return;void loadCustomerDeskStats().catch(()=>undefined);},[tab,loadCustomerDeskStats]);
 const run=async(work:()=>Promise<unknown>,message:string)=>{setSaving(true);setError("");setNotice("");try{await work();setNotice(message);await refresh();}catch(e){setError(e instanceof Error?e.message:"Operation failed.");}finally{setSaving(false);}};
 const tabs: [Tab,string][] = ([["customerDesk","Customer Desk & Resources"],["people","Students, parents & teachers"],["branches","Branches"],["staff","Staff & roles"],["permissions","Department permissions"],["settings","App controls"],["finance","Finance"],["pro","Free / Pro plan"],["payroll","Payroll"],["competitions","Competitions"],["lessons","Lessons"],["questionBank","Question Bank"],["featureAccess","Relationships & feature access"],["audit","Audit history"],["security","Security & recovery"],["ai","Director AI"],["story","Story Studio"],["multiplication","Multiplication table"],["holiday","Holiday"],["tutorialSafety","Tutorial safety reports"],["videoSafety","All video safety reports"],["teacherBroadcast","Teacher broadcast access"]] as [Tab,string][]).sort((a,b)=>a[1].localeCompare(b[1]));
 return <div className="space-y-3">
  <div className="flex items-start justify-between gap-2"><div>{tab==="overview"?<><h2 className="font-display text-2xl text-navy">Director Mathematics Clinic</h2><p className="text-xs text-muted">DMC · choose a department</p></>:<><Btn tone="ghost" onClick={()=>openTab("overview")}>← Director home</Btn><h2 className="mt-2 font-display text-2xl text-navy">{tabs.find(([id])=>id===tab)?.[1]||"Director room"}</h2></>}</div><Btn tone="ghost" onClick={()=>{if(tab==="customerDesk")void loadCustomerDeskStats().catch(()=>undefined);else void refresh();}} disabled={loading||saving||customerDeskLoading}>Refresh</Btn></div>
  {tab==="overview"?<div className="flex flex-col gap-2">{tabs.map(([id,label])=><button key={id} onClick={()=>openTab(id)} className="min-h-24 rounded-xl border border-line bg-card p-4 text-left text-sm font-semibold shadow-sm"><span className="block">{label}</span><span className="mt-2 block text-xs font-normal text-muted">Open {label.toLowerCase()} room →</span></button>)}</div>:null}
  {error?<p role="alert" className="rounded-xl bg-miss/10 p-3 text-sm text-miss">{error}</p>:null}{notice?<p role="status" className="rounded-xl border border-line p-3 text-sm">{notice}</p>:null}{loading?<p className="text-sm text-muted">Loading Director records…</p>:null}
  {tab==="customerDesk"?<div className="space-y-3">
   <Card>
    <div className="flex items-center justify-between gap-2"><div><h3 className="font-semibold">Customer call-history management</h3><p className="mt-1 text-xs text-muted">Clear call histories from all student, parent and teacher accounts. Active calls and the underlying audit records are preserved.</p></div></div>
    <Btn className="mt-3 w-full" tone="miss" disabled={customerHistoryClearing||customerDeskLoading} onClick={()=>void clearAllCustomerCallLogs()}>{customerHistoryClearing?"Clearing customer histories…":"Clear all customer call logs"}</Btn>
   </Card>
   {customerDeskError?<p role="alert" className="rounded-xl bg-miss/10 p-3 text-sm text-miss">{customerDeskError}</p>:null}
   {customerDeskLoading&&!customerDeskStats?<p className="text-sm text-muted">Loading live resource statistics…</p>:null}
   {customerDeskStats?<>
    <div className="grid grid-cols-2 gap-2">
     <Card><p className="text-xs text-muted">Storage used</p><p className="mt-1 text-xl font-bold tabular-nums">{formatResourceBytes(customerDeskStats.storage.totalBytes)}</p><p className="text-xs text-muted">{customerDeskStats.storage.totalFiles.toLocaleString()} files</p></Card>
     <Card><p className="text-xs text-muted">Call logs</p><p className="mt-1 text-xl font-bold tabular-nums">{customerDeskStats.callLogs.records.toLocaleString()}</p><p className="text-xs text-muted">Database size {formatResourceBytes(customerDeskStats.callLogs.databaseBytes)}</p></Card>
     <Card><p className="text-xs text-muted">Ringtone audio</p><p className="mt-1 text-xl font-bold tabular-nums">{formatResourceBytes(customerDeskStats.ringtone.bytes)}</p><p className="text-xs text-muted">{customerDeskStats.ringtone.files} audio files</p></Card>
     <Card><p className="text-xs text-muted">Competition records</p><p className="mt-1 text-xl font-bold tabular-nums">{(customerDeskStats.competition.events+customerDeskStats.competition.entries+customerDeskStats.competition.scores+customerDeskStats.competition.localAttempts+customerDeskStats.competition.preparationResponses).toLocaleString()}</p><p className="text-xs text-muted">{customerDeskStats.competition.competitions} competitions</p></Card>
    </div>
    <Card><h3 className="font-semibold">Storage by backend bucket</h3><p className="mt-1 text-xs text-muted">File sizes are measured from the actual objects in Supabase Storage.</p>
     <div className="mt-3 space-y-2">{customerDeskStats.storage.buckets.map(bucket=><div key={bucket.bucketId} className="rounded-lg border border-line p-3"><div className="flex items-center justify-between gap-2"><span className="break-all text-sm font-semibold">{bucket.bucketId}</span><span className="shrink-0 text-sm font-bold tabular-nums">{formatResourceBytes(bucket.bytes)}</span></div><p className="mt-1 text-xs text-muted">{bucket.files.toLocaleString()} files</p></div>)}</div>
    </Card>
    <Card><h3 className="font-semibold">Ringtone usage</h3><p className="mt-1 text-sm text-muted">{customerDeskStats.ringtone.files} ringtone files currently use {formatResourceBytes(customerDeskStats.ringtone.bytes)} in the backend.</p></Card>
    <Card><h3 className="font-semibold">Database table sizes</h3><p className="mt-1 text-xs text-muted">Actual PostgreSQL table size, including indexes and related storage.</p><div className="mt-3 space-y-2">{customerDeskStats.databaseTables.slice(0,12).map(table=><div key={table.tableName} className="flex items-center justify-between gap-3 rounded-lg border border-line p-2"><span className="break-all text-xs font-semibold">{table.tableName.replaceAll("_"," ")}</span><span className="shrink-0 text-xs font-bold tabular-nums">{formatResourceBytes(table.bytes)}</span></div>)}</div></Card>
    <Card><h3 className="font-semibold">Competition statistics</h3><div className="mt-2 grid grid-cols-2 gap-3 text-sm">{[["Competitions",customerDeskStats.competition.competitions],["Events",customerDeskStats.competition.events],["Entries",customerDeskStats.competition.entries],["Scores",customerDeskStats.competition.scores],["Local attempts",customerDeskStats.competition.localAttempts],["Preparation responses",customerDeskStats.competition.preparationResponses]].map(([label,value])=><div key={label}><p className="text-xs text-muted">{label}</p><p className="font-semibold tabular-nums">{Number(value).toLocaleString()}</p></div>)}</div></Card>
    <Card><h3 className="font-semibold">Other application records</h3><div className="mt-2 grid grid-cols-2 gap-3 text-sm">{[["Lesson units",customerDeskStats.content.lessonUnits],["Lesson videos",customerDeskStats.content.lessonVideos],["Question bank",customerDeskStats.content.questionBank],["Voice assets",customerDeskStats.content.voiceAssets],["Notifications",customerDeskStats.content.notifications],["Video clips",customerDeskStats.content.videoClips],["Students",customerDeskStats.accounts.students],["Parents",customerDeskStats.accounts.parents],["Teachers",customerDeskStats.accounts.teachers],["RTC signals",customerDeskStats.callLogs.signalingRecords],["RTC room members",customerDeskStats.callLogs.roomMembers]].map(([label,value])=><div key={label}><p className="text-xs text-muted">{label}</p><p className="font-semibold tabular-nums">{Number(value).toLocaleString()}</p></div>)}</div></Card>
    <p className="text-[11px] text-muted">Call-log size is an estimate based on the stored call records; other storage sizes are read from file metadata. Last updated {new Date(customerDeskStats.generatedAt).toLocaleString()}.</p>
   </>:null}
  </div>:null}
  {!loading&&tab==="people"?<div className="space-y-3">
   <Card><h3 className="font-semibold">People directory</h3><p className="mt-1 text-xs text-muted">Registered students, parents and teachers. Pictures come from the saved Clinic profile-photo storage.</p>
    <div className="mt-3 grid grid-cols-3 gap-2">{(["student","parent","teacher"] as const).map(r=><Btn key={r} tone={directoryRole===r?"clinic":"paper"} onClick={()=>setDirectoryRole(r)}>{r==="student"?"Students":r==="parent"?"Parents":"Teachers"}</Btn>)}</div>
    {directoryLoading?<p className="mt-3 text-sm text-muted">Loading profiles…</p>:null}
    {!directoryLoading&&directory.filter(p=>p.role===directoryRole).length===0?<p className="mt-3 text-sm text-muted">No active {directoryRole} profiles found.</p>:null}
    <div className="mt-3 space-y-2">{directory.filter(p=>p.role===directoryRole).map(person=><div key={person.clinic_id} className="flex items-center gap-3 rounded-xl border border-line p-3">
     <DirectoryProfilePhoto person={person}/>
     <div className="min-w-0"><p className="truncate text-sm font-semibold">{person.full_name}</p><p className="text-xs text-muted">{person.clinic_id} · {person.role}</p><p className="text-[11px] text-muted">{[person.state,person.country].filter(Boolean).join(", ")||"Location not supplied"}</p></div>
    </div>)}</div>
   </Card>
  </div>:null}
  {!loading&&tab==="branches"?<div className="space-y-3"><StateBranchManagement branches={branches} onRefresh={refresh} saving={saving}/><Card><h3 className="font-semibold">Create branch</h3><Field className="mt-2" value={code} onChange={e=>setCode(e.target.value.toUpperCase())} placeholder="Branch code e.g. PHC01" aria-label="Branch code"/><Field className="mt-2" value={name} onChange={e=>setName(e.target.value)} placeholder="Branch name" aria-label="Branch name"/><Btn className="mt-3 w-full" disabled={saving||code.trim().length<2||name.trim().length<2} onClick={()=>void run(async()=>{await invoke("create_branch",{branch_code:code,branch_name:name});setCode("");setName("");},"Branch created and audited.")}>Create branch</Btn></Card>
  <Card><h3 className="font-semibold">Registered branches ({branches.length})</h3>{branches.map(b=><div key={b.id} className="mt-3 rounded-xl border border-line p-3"><div className="flex justify-between gap-2"><b>{b.branch_name}</b><span className="text-xs text-muted">{b.status}</span></div><p className="text-xs text-muted">{b.branch_code}</p><Field className="mt-2" value={names[b.id]??b.branch_name} onChange={e=>setNames(v=>({...v,[b.id]:e.target.value}))} aria-label="Branch name"/><div className="mt-2 flex flex-wrap gap-2"><Btn tone="paper" disabled={saving||!names[b.id]?.trim()} onClick={()=>void run(()=>invoke("update_branch",{branch_id:b.id,branch_name:names[b.id],status:b.status}),"Branch name updated and audited.")}>Save name</Btn>{b.status==="active"?<Btn tone="ghost" disabled={saving} onClick={()=>void run(()=>invoke("update_branch",{branch_id:b.id,status:"archived"}),"Branch archived; records preserved.")}>Archive</Btn>:<Btn disabled={saving} onClick={()=>void run(()=>invoke("update_branch",{branch_id:b.id,status:"active"}),"Branch reactivated.")}>Reactivate</Btn>}</div></div>)}</Card></div>:null}
  {!loading&&tab==="staff"?<div className="space-y-3"><Card><h3 className="font-semibold">Assign role</h3><label className="mt-2 block text-xs">Account</label><select className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm" value={target} onChange={e=>setTarget(e.target.value)}><option value="">Choose account</option>{staff.map(s=><option key={s.user_id} value={s.user_id}>{s.account?.full_name||s.user_id} · {s.account?.email||s.account?.phone||"No contact"}</option>)}</select><label className="mt-2 block text-xs">Role</label><select className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm" value={role} onChange={e=>setRole(e.target.value)}>{["lead","admin","teacher","student","parent"].map(r=><option key={r}>{r}</option>)}</select><label className="mt-2 block text-xs">Branch scope</label><select className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm" value={branchId} onChange={e=>setBranchId(e.target.value)}><option value="">Global scope</option>{branches.filter(b=>b.status==="active").map(b=><option key={b.id} value={b.id}>{b.branch_name}</option>)}</select><Btn className="mt-3 w-full" disabled={saving||!target||(role==="admin"&&!branchId)||(role==="lead"&&!!branchId)} onClick={()=>void run(()=>invoke("assign_role",{user_id:target,role,branch_id:branchId||null}),"Role assigned and audited.")}>Assign role</Btn><p className="mt-2 text-xs text-muted">Director grants are protected. Branch Admin roles should be assigned to a specific active branch.</p></Card>
  <Card><h3 className="font-semibold">Assigned staff ({staff.length})</h3>{staff.map(s=><div key={s.user_id} className="mt-3 rounded-xl border border-line p-3"><b>{s.account?.full_name||"Unlinked account"}</b><p className="text-xs text-muted">{s.account?.email||s.account?.phone||s.user_id} · {s.account?.account_status||"Auth account"}</p>{s.grants.map(g=><div key={g.id} className="flex items-center justify-between gap-2 border-t border-line py-2 text-sm"><span>{g.role} · {g.branch_id?branches.find(b=>b.id===g.branch_id)?.branch_name||"Branch":"Global"}</span>{g.role!=="director"?<button className="text-xs text-miss underline" disabled={saving} onClick={()=>void run(()=>invoke("revoke_role",{assignment_id:g.id}),"Role revoked and audited.")}>Revoke</button>:<span className="text-xs text-muted">Protected</span>}</div>)}</div>)}</Card></div>:null}
  {!loading&&tab==="permissions"?<div className="space-y-3"><Card><h3 className="font-semibold">Department permissions</h3><p className="mt-1 text-xs text-muted">All grants start disabled. Only the Director can grant or revoke these permissions. Sensitive actions still require their separate confirmation control.</p><Btn className="mt-2" tone="ghost" disabled={saving} onClick={()=>void run(async()=>{const d=await invoke("admin_permissions");setPermissionCatalog(d.permissions||[]);setPermissionGrants(d.grants||[]);},"Permission catalog refreshed.")}>Load / refresh permissions</Btn><label className="mt-3 block text-xs">Staff account<select className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm" value={permissionTarget} onChange={e=>setPermissionTarget(e.target.value)}><option value="">Choose account</option>{staff.map(s=><option key={s.user_id} value={s.user_id}>{s.account?.full_name||s.user_id}</option>)}</select></label><label className="mt-2 block text-xs">Permission<select className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm" value={permissionKey} onChange={e=>setPermissionKey(e.target.value)}><option value="">Choose permission</option>{permissionCatalog.map(p=><option key={p.permission_key} value={p.permission_key}>{p.department_key} · {p.display_name}{p.sensitive?" · sensitive":""}</option>)}</select></label><Field className="mt-2" value={permissionNote} onChange={e=>setPermissionNote(e.target.value)} placeholder="Reason / scope note (optional)" aria-label="Permission grant note"/><Btn className="mt-3 w-full" disabled={saving||!permissionTarget||!permissionKey} onClick={()=>void run(()=>invoke("set_admin_permission",{user_id:permissionTarget,permission_key:permissionKey,granted:true,note:permissionNote}),"Permission granted.")}>Grant permission</Btn></Card><Card><h3 className="font-semibold">Active grants ({permissionGrants.length})</h3>{permissionGrants.map(g=><div key={g.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2 text-sm"><span>{staff.find(s=>s.user_id===g.user_id)?.account?.full_name||g.user_id}<span className="block text-xs text-muted">{g.permission_key}</span></span><Btn tone="miss" disabled={saving} onClick={()=>void run(()=>invoke("set_admin_permission",{user_id:g.user_id,permission_key:g.permission_key,granted:false}),"Permission revoked.")}>Revoke</Btn></div>)}</Card></div>:null}
  {!loading&&tab==="settings"?<><GoogleSignInControls/><Card><h3 className="font-semibold">Global app controls</h3><p className="mt-1 text-xs text-muted">Changes are checked by the Director-only backend and audited.</p>{Object.entries(labels).map(([key,label])=><label key={key} className="flex items-center justify-between gap-3 border-b border-line py-3 text-sm"><span>{label}</span><input type="checkbox" checked={Boolean(settings[key])} disabled={saving} onChange={e=>void run(()=>invoke("update_settings",{changes:{[key]:e.target.checked}}),"Setting saved and audited.")}/></label>)}
  </Card></>:null}
  {!loading&&tab==="tutorialSafety"?<TutorialSafetyReports/>:null}
  {!loading&&tab==="videoSafety"?<SharedVideoSafetyReports/>:null}
  {!loading&&tab==="teacherBroadcast"?<DirectorTeacherDemoDesk/>:null}
  {!loading&&tab==="finance"?<Card><h3 className="font-semibold">Earned-coin usage & practice settings</h3><p className="mt-1 text-xs text-muted">Coin sales are disabled. This panel controls earned-coin spending and learning rewards only. Paid services and future subscriptions will have separate pricing.</p><div className="mt-3 rounded-xl border border-line p-3"><div className="flex items-center justify-between gap-3"><div><b className="text-sm">Enable earned-coin spending</b><p className="text-xs text-muted">This affects coin deductions for configured activities; it does not sell or purchase coins. Keep disabled until each permitted use is reviewed.</p></div><input type="checkbox" checked={coinChargingEnabled} disabled={saving} onChange={e=>void run(()=>invoke("set_coin_charging",{enabled:e.target.checked}),e.target.checked?"Coin charging enabled.":"Coin charging disabled; balances and fee settings preserved.")}/></div><div className="mt-3 border-t border-line pt-3"><label className="flex items-center justify-between gap-3 text-sm"><span>Enable lesson watch-hour rewards</span><input type="checkbox" checked={lessonRewardsEnabled} disabled={saving} onChange={e=>setLessonRewardsEnabled(e.target.checked)}/></label><label className="mt-2 block text-xs text-muted">Coins earned per verified watch hour<input type="number" min="0" max="10000" step="1" className="mt-1 w-full rounded-xl border border-line bg-card p-2 text-sm text-main" value={lessonRewardRate} onChange={e=>setLessonRewardRate(e.target.value)}/></label><Btn className="mt-2 w-full" disabled={saving||!Number.isInteger(Number(lessonRewardRate))||Number(lessonRewardRate)<0||Number(lessonRewardRate)>10000} onClick={()=>void run(()=>invoke("update_lesson_watch_rewards",{enabled:lessonRewardsEnabled,coins_per_hour:Number(lessonRewardRate)}),"Lesson watch-hour reward settings saved.")}>Save lesson rewards</Btn><p className="mt-2 text-xs text-muted">Verified watch time is measured by the server. This reward remains available even while coin charges are switched off.</p></div></div>
   <div className="mt-3 grid grid-cols-2 gap-2">
    {([["points_required_per_conversion","Points required per conversion"],["coins_per_conversion","Coins per conversion"],["practice_coin_cost","Practice cost (coins)"],["practice_question_count","Questions per practice"],["practice_daily_limit","Daily practice limit (blank = unlimited)"]] as [string,string][]).map(([key,label])=><label key={key} className="text-xs text-muted">{label}<input type="number" min="0" className="mt-1 w-full rounded-xl border border-line bg-card p-2 text-sm text-main" value={String(financeDraft[key]??"")} onChange={e=>setFinanceDraft(v=>({...v,[key]:e.target.value}))}/></label>)}
   </div>
   <label className="flex items-center justify-between gap-2 border-b border-line py-3 text-sm"><span>Enable paid practice</span><input type="checkbox" checked={Boolean(financeDraft.practice_enabled)} onChange={e=>setFinanceDraft(v=>({...v,practice_enabled:e.target.checked}))}/></label>
   <Btn className="mt-3 w-full" disabled={saving} onClick={()=>void run(async()=>{const changes:Record<string,unknown>={...financeDraft};for(const k of ["points_required_per_conversion","coins_per_conversion","practice_coin_cost","practice_question_count"])changes[k]=Number(financeDraft[k]);if(financeDraft.practice_daily_limit==="")delete changes.practice_daily_limit;else changes.practice_daily_limit=Number(financeDraft.practice_daily_limit);await invoke("update_finance_settings",{changes});},"Finance settings saved and audited.")}>Save finance settings</Btn>
  </Card>:null}
  {visitedTabs.has("pro")?<div hidden={tab!=="pro"}><DirectorFeaturePlan/></div>:null}
  {visitedTabs.has("payroll")?<div hidden={tab!=="payroll"}><PayrollDesk/></div>:null}
  {!loading&&tab==="competitions"?<Card><h3 className="font-semibold">Competition controls</h3><p className="mt-1 text-xs text-muted">Only the global Director can pause or resume a competition here. A reason is required and an in-app notice is created for participants.</p>{competitions.length?competitions.map(comp=><div key={comp.id} className="mt-3 rounded-xl border border-line p-3"><div className="flex items-start justify-between gap-2"><div><b>{comp.title}</b><p className="text-xs text-muted">{comp.competition_tier.replaceAll("_"," ")}{comp.state_code?" · "+comp.state_code:""} · Stage {comp.current_stage}</p></div><span className="text-xs text-muted">{comp.status}</span></div><textarea className="mt-2 w-full rounded-xl border border-line bg-card p-2 text-sm" rows={2} placeholder="Reason (10–500 characters)" value={reasons[comp.id]||""} onChange={e=>setReasons(v=>({...v,[comp.id]:e.target.value}))}/><Btn className="mt-2 w-full" tone={comp.status==="paused"?"paper":"ghost"} disabled={saving||reasons[comp.id]?.trim().length<10||!["active","scheduled","paused"].includes(comp.status)} onClick={()=>void run(()=>invoke("set_competition_status",{competition_id:comp.id,competition_action:comp.status==="paused"?"resume":"pause",reason:reasons[comp.id]}),comp.status==="paused"?"Competition resumed and participants notified.":"Competition paused and participants notified.")}>{comp.status==="paused"?"Resume competition":"Pause competition"}</Btn></div>):<p className="mt-2 text-sm text-muted">No competitions have been created yet. Once competitions exist, their status and controls will appear here.</p>}</Card>:null}
  {visitedTabs.has("lessons")?<div hidden={tab!=="lessons"} className="space-y-3"><DirectorLessonAdmin/><CounsellingLibraryManager/></div>:null}
  {visitedTabs.has("questionBank")?<div hidden={tab!=="questionBank"}><BankDesk/></div>:null}
  {visitedTabs.has("featureAccess")?<div hidden={tab!=="featureAccess"}><FeatureAudienceControls/></div>:null}
  {visitedTabs.has("ai")?<div hidden={tab!=="ai"}><DirectorAiAssistant/></div>:null}
   {visitedTabs.has("multiplication")?<div hidden={tab!=="multiplication"} className="space-y-3"><MultiplicationControls/><MultiplicationMusicControls/></div>:null}
  {visitedTabs.has("holiday")?<div hidden={tab!=="holiday"}><HolidayManagement/></div>:null}
  {visitedTabs.has("story")?<div hidden={tab!=="story"}><StoryStudio/></div>:null}
  {!loading&&tab==="audit"?<Card><h3 className="font-semibold">Director audit history</h3>{audit.length?audit.map(a=><div key={a.id} className="mt-3 rounded-xl border border-line p-3"><b className="text-sm">{a.action.replaceAll("_"," ")}</b><p className="text-xs text-muted">{a.target_type} · {a.target_id||"Global"} · {new Date(a.created_at).toLocaleString()}</p><pre className="mt-1 whitespace-pre-wrap break-words text-[11px] text-muted">{JSON.stringify(a.details,null,2)}</pre></div>):<p className="mt-2 text-sm text-muted">No Director actions recorded yet.</p>}</Card>:null}
  {saving?<p className="text-xs text-muted">Saving Director change…</p>:null}
 </div>;
}
