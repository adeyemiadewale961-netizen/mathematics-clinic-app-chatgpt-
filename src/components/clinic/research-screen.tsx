import { useCallback, useEffect, useRef, useState } from "react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";

type Question = { prompt: string; options: string[] };
type Project = { id: string; topic: string; questions: Question[]; status: string; audience?: Record<string, unknown>; duration_days: number; intensive: boolean; anonymous?: boolean; research_code?: string; review_count: number; reviewer_note?: string | null; closes_at?: string | null; result_summary?: string | null; result_view_price_ngn?: number | null; result_pdf_price_ngn?: number | null; owner_role?: string };
type Assignment = { id: string; project_id: string; status: string; mc_research_projects: Project };
type Settings = Record<string, unknown>;

const OPTIONS = ["Very true", "True", "I don't think so", "This is not true"];
const AGE_BANDS = [{id:"under30",label:"Under 30"},{id:"30_34",label:"30–34"},{id:"35_39",label:"35–39"},{id:"40_49",label:"40–49"},{id:"50_59",label:"50–59"},{id:"60_plus",label:"60 and above"}];
const NIGERIAN_STATES = ["Abia","Adamawa","Akwa Ibom","Anambra","Bauchi","Bayelsa","Benue","Borno","Cross River","Delta","Ebonyi","Edo","Ekiti","Enugu","Federal Capital Territory","Gombe","Imo","Jigawa","Kaduna","Kano","Katsina","Kebbi","Kogi","Kwara","Lagos","Nasarawa","Niger","Ogun","Ondo","Osun","Oyo","Plateau","Rivers","Sokoto","Taraba","Yobe","Zamfara"];

export function ResearchScreen() {
  const me = useClinic((s) => s.me());
  const [tab,setTab]=useState<"active"|"general"|"mine">("active");
  const [myTab,setMyTab]=useState<"create"|"pending"|"approved">("create");
  const [projects,setProjects]=useState<Project[]>([]);
  const [active,setActive]=useState<Assignment[]>([]);
  const [queue,setQueue]=useState<Project[]>([]);
  const [payments,setPayments]=useState<Array<Record<string,unknown>>>([]);
  const [settings,setSettings]=useState<Settings>({});
  const [durationPricesText,setDurationPricesText]=useState("{}");
  const [audienceCategoriesText,setAudienceCategoriesText]=useState("[]");
  const [editing,setEditing]=useState<Project|null>(null);
  const [topic,setTopic]=useState("");
  const [questions,setQuestions]=useState<Question[]>([{prompt:"",options:[...OPTIONS]}]);
  const [duration,setDuration]=useState(7);
  const [intensive,setIntensive]=useState(false);
  const [roles,setRoles]=useState<string[]>(["student"]);
  const [levels,setLevels]=useState<number[]>([1,2,3]);
  const [researchStates,setResearchStates]=useState<string[]>([]);
  const [anonymous,setAnonymous]=useState(false);
  const [generalTab,setGeneralTab]=useState<"parents"|"teachers"|"students">("students");
  const [tracks,setTracks]=useState<string[]>(["Science","Arts","Commercial"]);
  const [parentAges,setParentAges]=useState<string[]>(AGE_BANDS.map(x=>x.id));
  const [teacherScience,setTeacherScience]=useState<"all"|"science"|"non_science">("all");
  const [mathOnly,setMathOnly]=useState(false);
  const [maxRecipients,setMaxRecipients]=useState("100");
  const [audienceLoadedProjectId,setAudienceLoadedProjectId]=useState<string|null>(null);
  const [projectPriceDrafts,setProjectPriceDrafts]=useState<Record<string,{view:string;pdf:string}>>({});
  const [answerProject,setAnswerProject]=useState<Project|null>(null);
  const [answers,setAnswers]=useState<Record<string,string>>({});
  const [message,setMessage]=useState("");
  const autoSaveKey=useRef("");
  const autoSaveFailedKey=useRef("");
  const [busy,setBusy]=useState(false);
  const [reviewNotes,setReviewNotes]=useState<Record<string,string>>({});
  const [viewProject,setViewProject]=useState<Project|null>(null);
  const [reportCode,setReportCode]=useState("");
  const [reportData,setReportData]=useState<any>(null);
  const isAdmin=me?.role==="lead"||me?.role==="director"||me?.role==="admin";

  const call=useCallback(async(action:string,extra:Record<string,unknown>={})=>{
    if(!supabase)throw new Error("Secure connection unavailable.");
    const{data,error}=await supabase.functions.invoke("clinic-research",{body:{action,...extra}});
    if(error||!data?.ok)throw new Error(data?.error||error?.message||"Research request failed.");
    return data;
  },[]);
  const refresh=useCallback(async()=>{
    if(!me)return;
    try{
      const [s,m,a,g,q,pay]=await Promise.all([
        call("settings"),call("my_research"),call("active_research"),call("general_research"),
        (me.role==="lead")?call("admin_list"):Promise.resolve({projects:[]}),
        (me.role==="lead")?call("admin_payments"):Promise.resolve({payments:[]})
      ]);
      setSettings(s.settings||{});setDurationPricesText(JSON.stringify(s.settings?.duration_prices||{},null,2));setAudienceCategoriesText(JSON.stringify(s.settings?.audience_categories||[],null,2));setProjects(m.projects||[]);setActive(a.assignments||[]);setQueue(q.projects||[]);setPayments(pay.payments||[]);
      if(tab==="general")setProjects(g.projects||[]);
      setMessage("");
    }catch(e){setMessage(e instanceof Error?e.message:"Research could not be loaded.");}
  },[me?.id,me?.role,me?.subAdmin,call,tab]);
  useEffect(()=>{void refresh();},[refresh]);
  useEffect(()=>{
    if(tab==="active"&&!answerProject&&active.length>0&&active[0].mc_research_projects){
      setAnswers({});
      setAnswerProject(active[0].mc_research_projects);
    }
  },[tab,active,answerProject]);
  useEffect(()=>{if(!answerProject)return;try{const utterance=new SpeechSynthesisUtterance("Please be faithful with this question. It is for research purposes.");utterance.lang="en-NG";window.speechSynthesis?.cancel();window.speechSynthesis?.speak(utterance);}catch{/* Spoken reminder is optional on devices without speech support. */}},[answerProject]);
  const n=(key:string, fallback:number)=>Number(settings[key]??fallback);
  const durationPriceMap=(settings.duration_prices as Record<string,number>|undefined)||{};
  const durationOptions=[7,14,21,30,60,180,365].filter(d=>d<=21||Object.prototype.hasOwnProperty.call(durationPriceMap,String(d)));
  const priceForDuration=Number(durationPriceMap[String(duration)]??0);
  const draftSnapshot=JSON.stringify({topic,questions,anonymous,audience:me?.role==="student"?{roles:["student"]}:{roles,levels,tracks,parent_age_bands:parentAges,teacher_science:teacherScience,mathematics_teachers_only:mathOnly,states:researchStates},duration_days:duration,intensive});
  const save=async()=>{
    setBusy(true);setMessage("");
    try{
      const result=await call("save_draft",{project_id:editing?.id,topic,questions,audience:me?.role==="student"?{roles:["student"]}:{roles,levels,tracks,parent_age_bands:parentAges,teacher_science:teacherScience,mathematics_teachers_only:mathOnly,states:researchStates},anonymous,duration_days:duration,intensive});
      setEditing(result.project);autoSaveKey.current=draftSnapshot;autoSaveFailedKey.current="";setMessage("Draft saved. You can continue editing before submission.");await refresh();
    }catch(e){setMessage(e instanceof Error?e.message:"Draft could not be saved.");}finally{setBusy(false);}
  };
  useEffect(()=>{
    if(tab!=="mine"||!topic.trim()||questions.length===0||questions.some(q=>!q.prompt.trim())||busy||autoSaveKey.current===draftSnapshot||autoSaveFailedKey.current===draftSnapshot)return;
    const timer=window.setTimeout(async()=>{
      setBusy(true);
      try{
        const result=await call("save_draft",{project_id:editing?.id,topic,questions,audience:me?.role==="student"?{}:{roles,levels,tracks,parent_age_bands:parentAges,teacher_science:teacherScience,mathematics_teachers_only:mathOnly},duration_days:duration,intensive});
        setEditing(result.project);autoSaveKey.current=draftSnapshot;autoSaveFailedKey.current="";setProjects(current=>[result.project,...current.filter(item=>item.id!==result.project.id)]);setMessage("Draft saved automatically.");
      }catch(e){autoSaveFailedKey.current=draftSnapshot;setMessage(e instanceof Error?e.message:"Automatic draft save failed. Edit the draft or use Save draft to retry.");}
      finally{setBusy(false);}
    },1200);
    return()=>window.clearTimeout(timer);
  },[tab,draftSnapshot,editing?.id,busy,call,me?.role,topic,questions,anonymous,roles,levels,tracks,parentAges,teacherScience,mathOnly,researchStates,duration,intensive]);
  if(!me)return null;
  const requestPayment=async(kind:string,id:string)=>{
    setBusy(true);setMessage("");
    try{const result=await call("request_payment",{project_id:id,payment_kind:kind});setMessage(result.message||("Payment request created: ₦"+result.amount_ngn));await refresh();}
    catch(e){setMessage(e instanceof Error?e.message:"Payment request failed.");}finally{setBusy(false);}
  };
  const requestProjectFees=async(p:Project)=>{
    setBusy(true);setMessage("");
    try{
      if(me.role==="student"){const coin=await call("request_payment",{project_id:p.id,payment_kind:"student_coin"});setMessage(coin.message||"Coins used for research.");await refresh();return;}
      const kinds:string[]=[];
      if(p.status==="review_required"){if(n("resubmission_fee_ngn",200)>0)kinds.push("resubmission");}
      else{
        if(n("submission_fee_ngn",1000)>0)kinds.push("submission");
        if(Number((settings.duration_prices as Record<string,number>|undefined)?.[String(p.duration_days)]??0)>0)kinds.push("duration");
        if(p.intensive&&n("intensive_fee_ngn",5000)>0)kinds.push("intensive");
        const a=p.audience||{};const states=Array.isArray(a.states)?a.states as string[]:[];const selectedRoles=Array.isArray(a.roles)?a.roles as string[]:[];if(n("per_state_fee_ngn",0)>0)kinds.push("state_scope");if(selectedRoles.length>1&&n("multi_role_fee_ngn",0)>0)kinds.push("multi_role");
      }
      for(const kind of kinds)await call("request_payment",{project_id:p.id,payment_kind:kind});
      setMessage("Required research fees have been sent to the Admin payment queue. Submission unlocks after confirmation.");
      await refresh();
    }catch(e){setMessage(e instanceof Error?e.message:"Research fees could not be requested.");}finally{setBusy(false);}
  };
  const openResult=async(id:string)=>{setBusy(true);setReportData(null);try{const r=await call("report_data",{project_id:id});setReportData(r.report);setViewProject(projects.find(p=>p.id===id)||viewProject);setMessage("Paid research analysis loaded.");}catch(e){setMessage(e instanceof Error?e.message:"Pay ₦200 and wait for confirmation before viewing this result.");}finally{setBusy(false);}};
  const verifyResearchCode=async()=>{setBusy(true);setReportData(null);try{const r=await call("verify_report",{research_code:reportCode});setViewProject(r.project);setMessage("Research code verified. Pay the viewing fee to open its analysis.");}catch(e){setMessage(e instanceof Error?e.message:"Research code could not be verified.");}finally{setBusy(false);}};
  const downloadResult=async(id:string)=>{setBusy(true);try{const r=await call("download_pdf",{project_id:id});setMessage(r.message||"PDF download is not yet enabled.");}catch(e){setMessage(e instanceof Error?e.message:"Pay and wait for confirmation before downloading.");}finally{setBusy(false);}};
  const submit=async(kind:"submit"|"resubmit",id:string)=>{
    setBusy(true);setMessage("");
    try{await call(kind,{project_id:id});setMessage("Research sent to the Admin review queue.");await refresh();}
    catch(e){setMessage(e instanceof Error?e.message:"Research could not be submitted.");}finally{setBusy(false);}
  };
  const toggle=(values:string[],value:string,set:(v:string[])=>void)=>set(values.includes(value)?values.filter(x=>x!==value):[...values,value]);
  const startEdit=(p?:Project)=>{
    setEditing(p||null);setTopic(p?.topic||"");setQuestions(p?.questions?.length?p.questions.map(q=>({prompt:q.prompt,options:q.options})): [{prompt:"",options:[...OPTIONS]}]);
    setDuration(p?.duration_days||7);setIntensive(Boolean(p?.intensive));
    const a=p?.audience||{};setRoles(Array.isArray(a.roles)?a.roles as string[]:["student"]);setLevels(Array.isArray(a.levels)?a.levels as number[]:[1,2,3]);setTracks(Array.isArray(a.tracks)?a.tracks as string[]:["Science","Arts","Commercial"]);setParentAges(Array.isArray(a.parent_age_bands)?a.parent_age_bands as string[]:AGE_BANDS.map(x=>x.id));setResearchStates(Array.isArray(a.states)?a.states as string[]:[]);setAnonymous(Boolean(p?.anonymous));
    setTab("mine");
  };
  const review=async(p:Project,decision:"approve"|"review"|"reject")=>{
    setBusy(true);try{await call("admin_review",{project_id:p.id,decision,note:reviewNotes[p.id]||""});setMessage("Review decision saved.");await refresh();}catch(e){setMessage(e instanceof Error?e.message:"Review failed.");}finally{setBusy(false);}
  };
  const saveResearchSettings=async()=>{setBusy(true);try{let duration_prices:Record<string,number>={};let audience_categories:unknown[]=[];try{duration_prices=JSON.parse(durationPricesText);}catch{throw new Error("Enter valid JSON for duration prices.");}try{audience_categories=JSON.parse(audienceCategoriesText);}catch{throw new Error("Enter valid JSON for audience categories.");}const changes:Record<string,unknown>={duration_prices,audience_categories};for(const k of ["extra_question_fee_ngn","submission_fee_ngn","resubmission_fee_ngn","result_view_fee_ngn","result_pdf_fee_ngn","intensive_fee_ngn","max_research_per_student_per_day","student_research_coin_fee","per_state_fee_ngn","multi_role_fee_ngn"])changes[k]=Number(settings[k]);await call("admin_settings_update",{changes});setMessage("Research prices, audience categories and distribution settings saved.");await refresh();}catch(e){setMessage(e instanceof Error?e.message:"Research settings could not be saved.");}finally{setBusy(false);}};
  const confirmPayment=async(id:string)=>{setBusy(true);try{await call("admin_confirm_payment",{payment_id:id,confirmed:true});setMessage("Payment confirmed.");await refresh();}catch(e){setMessage(e instanceof Error?e.message:"Payment could not be confirmed.");}finally{setBusy(false);}};
  const saveProjectPrices=async(p:Project)=>{setBusy(true);try{const prices=projectPriceDrafts[p.id];await call("admin_update_project_prices",{project_id:p.id,result_view_price_ngn:Number(prices?.view??p.result_view_price_ngn??n("result_view_fee_ngn",200)),result_pdf_price_ngn:Number(prices?.pdf??p.result_pdf_price_ngn??n("result_pdf_fee_ngn",1000))});setMessage("Prices saved for this research.");await refresh();}catch(e){setMessage(e instanceof Error?e.message:"Research prices could not be saved.");}finally{setBusy(false);}};
  const publish=async(p:Project)=>{
    setBusy(true);try{
      const saved=p.audience||{};
      const edited=audienceLoadedProjectId===p.id;
      const publishRoles=edited?roles:(Array.isArray(saved.roles)?saved.roles as string[]:["student"]);
      const publishLevels=edited?levels:(Array.isArray(saved.levels)?saved.levels as number[]:[1,2,3]);
      const publishTracks=edited?tracks:(Array.isArray(saved.tracks)?saved.tracks as string[]:["Science","Arts","Commercial"]);
      const publishParentAges=edited?parentAges:(Array.isArray(saved.parent_age_bands)?saved.parent_age_bands as string[]:AGE_BANDS.map(x=>x.id));
      const publishTeacherScience=edited?teacherScience:((saved.teacher_science as typeof teacherScience)||"all");
      const publishMathOnly=edited?mathOnly:saved.mathematics_teachers_only===true;
      const publishStates=edited?researchStates:(Array.isArray(saved.states)?saved.states as string[]:[]);
      const result=await call("admin_publish",{project_id:p.id,roles:publishRoles,levels:publishLevels,tracks:publishTracks,parent_age_bands:publishParentAges,teacher_science:publishTeacherScience,mathematics_teachers_only:publishMathOnly,states:publishStates,max_recipients:edited?(Number(maxRecipients)||Number(saved.max_recipients)||100):(Number(saved.max_recipients)||100),duration_days:p.duration_days,result_view_price_ngn:Number(projectPriceDrafts[p.id]?.view??p.result_view_price_ngn??n("result_view_fee_ngn",200)),result_pdf_price_ngn:Number(projectPriceDrafts[p.id]?.pdf??p.result_pdf_price_ngn??n("result_pdf_fee_ngn",1000))});
      setMessage("Research published to "+result.recipients+" eligible respondents.");await refresh();
    }catch(e){setMessage(e instanceof Error?e.message:"Publishing failed.");}finally{setBusy(false);}
  };
  const shareResearchQuestion=async(p:Project,index:number,association:"parent"|"teacher")=>{
    if(!supabase||!isAdmin)return;const q=p.questions?.[index];if(!q?.prompt)return;setBusy(true);setMessage("");
    try{const body="MATHEMATICS CLINIC NIGERIA · OFFICIAL RESEARCH QUESTION\\nResearch: "+p.topic+"\\nQuestion: "+q.prompt+"\\nFour response options: "+q.options.join(" | ")+"\\nResearch code: "+(p.research_code||"Pending code")+"\\nShared by Mathematics Clinic Administration.";const{error}=await supabase.rpc("mc_send_association_message",{p_association_id:association,p_body:body,p_voice_path:null,p_voice_seconds:null,p_idempotency_key:"research-share:"+p.id+":"+index+":"+association});if(error)throw error;setMessage("Research question shared in the "+association+" Mathematics Room.");}catch(e){setMessage(e instanceof Error?e.message:"The research question could not be shared to the Mathematics Room.");}finally{setBusy(false);}
  };
  const submitAnswers=async()=>{
    if(!answerProject)return;setBusy(true);
    try{await call("respond",{project_id:answerProject.id,answers});setAnswerProject(null);setAnswers({});setMessage("Thank you. Your response has been submitted.");await refresh();}
    catch(e){setMessage(e instanceof Error?e.message:"Your response could not be saved.");}finally{setBusy(false);}
  };
  return <div className="space-y-3">
    <div><h2 className="font-display text-3xl text-navy">Mathematics Clinic Nigeria · Research</h2><p className="text-xs text-muted">Answer assigned studies, explore published research or manage your own research projects.</p></div>
    <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="Research sections">
      {(["active","general","mine"] as const).map((v)=><button key={v} role="tab" aria-selected={tab===v} onClick={()=>setTab(v)} className={`rounded-xl px-2 py-3 text-sm font-bold ${tab===v?"bg-clinic text-white":"bg-card border border-line"}`}>{v==="active"?"Active Research":v==="general"?"General Research":"My Research"}</button>)}
    </div>
    {message?<p role="status" className="rounded-xl bg-paper p-3 text-sm">{message}</p>:null}
    {tab==="active"&&!answerProject?<div className="space-y-2">
      {active.length===0?<Card><p className="text-sm text-muted">No active research is assigned to you right now.</p></Card>:active.map(a=><Card key={a.id}><p className="font-semibold">Research questionnaire</p><p className="mt-1 text-xs text-muted">Please complete this questionnaire. Your assigned research remains here until you submit it.</p><Btn className="mt-3 w-full" onClick={()=>{setAnswerProject(a.mc_research_projects);setAnswers({});}}>Open questionnaire</Btn></Card>)}
    </div>:null}
    {tab==="active"&&answerProject?<Card>
      <p className="font-semibold">Research questionnaire</p><p className="text-xs text-muted">Please be faithful with this question. It is for research purposes.</p>
      {answerProject.questions.map((q,i)=><div key={i} className="mt-4 border-t border-line pt-3"><p className="font-medium">{i+1}. {q.prompt}</p><div className="mt-2 space-y-2">{q.options.map(o=><label key={o} className="flex items-center gap-2 text-sm"><input type="radio" name={"q"+i} checked={answers[String(i)]===o} onChange={()=>setAnswers(x=>({...x,[String(i)]:o}))}/>{o}</label>)}</div></div>)}
      <Btn className="mt-4 w-full" disabled={busy||answerProject.questions.some((_,i)=>!answers[String(i)])} onClick={()=>void submitAnswers()}>{busy?"Submitting…":"Submit completed research"}</Btn>
    </Card>:null}
    {tab==="general"?<div className="space-y-2"><div className="grid grid-cols-3 gap-2" role="tablist" aria-label="General research categories">{(["parents","teachers","students"] as const).filter(v=>me.role!=="student"||v==="students").map(v=><button key={v} type="button" role="tab" aria-selected={generalTab===v} onClick={()=>setGeneralTab(v)} className={`rounded-xl px-2 py-3 text-xs font-bold ${generalTab===v?"bg-clinic text-white":"bg-card border border-line"}`}>{v==="parents"?"Parent Research":v==="teachers"?"Teachers Research":"Students Research"}</button>)}</div><Card><p className="text-sm text-muted">Published research. Analysis access costs ₦200 and document download costs ₦1,000 unless the Director changes the prices.</p><label className="mt-3 block text-sm font-semibold">Find a report using its Mathematics Clinic Research Code<Field className="mt-1" value={reportCode} onChange={e=>setReportCode(e.target.value.toUpperCase())} placeholder="MCN-XXXXXXXXXX"/></label><Btn className="mt-2 w-full" tone="paper" disabled={busy||!reportCode.trim()} onClick={()=>void verifyResearchCode()}>Search research code</Btn></Card>{viewProject?<Card><p className="font-semibold">{viewProject.topic}</p><p className="text-xs text-muted">Research code: {viewProject.research_code||reportCode}</p><div className="mt-2 flex flex-wrap gap-2"><Btn disabled={busy} onClick={()=>void requestPayment("view_result",viewProject.id)}>Pay ₦{Number(viewProject.result_view_price_ngn??n("result_view_fee_ngn",200)).toLocaleString()} to view analysis</Btn><Btn tone="paper" disabled={busy} onClick={()=>void openResult(viewProject.id)}>Open analysis (after payment)</Btn></div></Card>:null}{reportData?<Card><p className="font-semibold">Research analysis · Mathematics Clinic Nigeria</p><p className="text-xs text-muted">Research code: {reportData.research_code} · Respondents: {reportData.total_respondents}</p><div className="mt-3 grid grid-cols-3 gap-2">{["student","teacher","parent"].map(role=><div key={role} className="rounded-xl bg-paper p-2"><p className="text-xs capitalize">{role}s</p><p className="text-xl font-bold">{reportData.role_counts?.[role]||0}</p><p className="text-xs text-muted">{reportData.role_percentages?.[role]||0}%</p></div>)}</div><p className="mt-3 text-sm font-semibold">Respondent interpretation</p><p className="text-sm">The study received {reportData.total_respondents} completed responses. Students represented {reportData.role_percentages?.student||0}% of respondents, teachers represented {reportData.role_percentages?.teacher||0}%, and parents represented {reportData.role_percentages?.parent||0}%. These percentages describe the composition of the respondent group.</p>{(reportData.questions||[]).map((q:any,i:number)=><div key={i} className="mt-3 border-t border-line pt-3"><p className="font-semibold">{i+1}. {q.question}</p><div className="mt-2 space-y-2">{q.options.map((o:any)=><div key={o.option}><div className="flex justify-between text-xs"><span>{o.option}</span><strong>{o.count} · {o.percent}%</strong></div><div className="mt-1 h-2 rounded-full bg-line"><div className="h-2 rounded-full bg-clinic" style={{width:o.percent+"%"}}/></div></div>)}</div>{q.options.length?<p className="mt-2 text-xs text-muted">The most selected response was “{[...q.options].sort((a:any,b:any)=>b.count-a.count)[0]?.option}”. This describes the leading response among participants who answered this item.</p>:null}</div>)}<p className="mt-3 text-xs text-muted">Researcher: {reportData.anonymous?"Anonymous · "+reportData.researcher?.role:reportData.researcher?.name+" · "+reportData.researcher?.clinic_id}</p></Card>:null}{projects.filter(p=>["active","completed","approved"].includes(p.status)&&((me.role==="student"||generalTab==="students")?p.owner_role==="student":generalTab==="parents"?p.owner_role==="parent":p.owner_role==="teacher")).map(p=><Card key={p.id}><p className="font-semibold">{p.topic}</p><p className="text-xs text-muted">{p.status}</p>{isAdmin?<div className="mt-2 grid grid-cols-2 gap-2"><label className="text-xs font-semibold">View result (₦)<Field type="number" min="0" value={projectPriceDrafts[p.id]?.view??String(p.result_view_price_ngn??n("result_view_fee_ngn",100))} onChange={e=>setProjectPriceDrafts(x=>({...x,[p.id]:{view:e.target.value,pdf:x[p.id]?.pdf??String(p.result_pdf_price_ngn??n("result_pdf_fee_ngn",500))}}))}/></label><label className="text-xs font-semibold">PDF download (₦)<Field type="number" min="0" value={projectPriceDrafts[p.id]?.pdf??String(p.result_pdf_price_ngn??n("result_pdf_fee_ngn",500))} onChange={e=>setProjectPriceDrafts(x=>({...x,[p.id]:{view:x[p.id]?.view??String(p.result_view_price_ngn??n("result_view_fee_ngn",100)),pdf:e.target.value}}))}/></label><Btn className="col-span-2" tone="paper" disabled={busy} onClick={()=>void saveProjectPrices(p)}>Save prices for this research</Btn></div>:null}<p className="mt-2 text-xs text-muted">Analysis viewing: ₦200. Document download: ₦1,000. Students, parents and teachers can pay through the app.</p><div className="mt-3 flex flex-wrap gap-2">{me.role!=="student"&&Number(p.result_view_price_ngn??n("result_view_fee_ngn",100))>0?<Btn tone="paper" disabled={busy} onClick={()=>void requestPayment("view_result",p.id)}>Request view · ₦{Number(p.result_view_price_ngn??n("result_view_fee_ngn",100)).toLocaleString()}</Btn>:null}{me.role==="student"&&Number(p.result_view_price_ngn??n("result_view_fee_ngn",100))>0?<p className="text-xs text-muted">Ask a parent to view this paid research result.</p>:<Btn tone="ghost" disabled={busy} onClick={()=>void openResult(p.id)}>View result{Number(p.result_view_price_ngn??n("result_view_fee_ngn",100))>0?" after payment":""}</Btn>}{me.role!=="student"&&Number(p.result_pdf_price_ngn??n("result_pdf_fee_ngn",500))>0?<Btn tone="ghost" disabled={busy} onClick={()=>void requestPayment("download_pdf",p.id)}>Request PDF · ₦{Number(p.result_pdf_price_ngn??n("result_pdf_fee_ngn",500)).toLocaleString()}</Btn>:null}{me.role==="student"&&Number(p.result_pdf_price_ngn??n("result_pdf_fee_ngn",500))>0?<p className="text-xs text-muted">Ask a parent to arrange paid PDF access.</p>:<Btn tone="ghost" disabled={busy} onClick={()=>void downloadResult(p.id)}>Download PDF</Btn>}</div></Card>)}</div>:null}
    {tab==="mine"?<div className="space-y-3">
      <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="My research tabs">
        {(["create","pending","approved"] as const).map(v=><button key={v} type="button" role="tab" aria-selected={myTab===v} onClick={()=>setMyTab(v)} className={`rounded-xl px-2 py-3 text-xs font-bold ${myTab===v?"bg-clinic text-white":"bg-card border border-line"}`}>{v==="create"?"Create new research":v==="pending"?"Pending research":"Approved research"}</button>)}
      </div>
      {myTab==="create"&&((me.role==="teacher"||me.role==="parent")||me.role==="student")?<Card>
        <div className="flex items-center justify-between"><p className="font-semibold">{editing?"Edit research draft":"Create a research project"}</p><span className="text-xs text-muted">{me.role}</span></div>
        <p className="mt-1 text-xs text-muted">Example topic: Investigating the reasons for children’s failure in Mathematics. Respondents see the questions, not the research topic.</p>
        <label className="mt-3 block text-sm font-semibold">Research topic<textarea className="mt-1 min-h-20 w-full rounded-xl border border-line bg-card p-3 text-sm" value={topic} onChange={e=>setTopic(e.target.value)} placeholder="Enter your research topic"/></label>
        {questions.map((q,i)=><div key={i} className="mt-3 rounded-xl border border-line p-3"><p className="text-sm font-bold">Question {i+1}</p><Area className="mt-2" value={q.prompt} onChange={e=>setQuestions(xs=>xs.map((x,j)=>j===i?{...x,prompt:e.target.value}:x))} placeholder="My Mathematics teachers are always very scary."/><div className="mt-2 grid grid-cols-2 gap-2">{q.options.map((o,j)=><Field key={j} value={o} onChange={e=>setQuestions(xs=>xs.map((x,k)=>k===i?{...x,options:x.options.map((v,z)=>z===j?e.target.value:v)}:x))}/>)}</div></div>)}
        <div className="mt-3 flex flex-wrap gap-2"><Btn tone="paper" disabled={questions.length>=100||busy||(!editing&&questions.length>=5)} onClick={()=>{if(me.role!=="student"&&questions.length>=5&&editing&&n("extra_question_fee_ngn",1000)>0)void requestPayment("extra_questions",editing.id);setQuestions(x=>[...x,{prompt:"",options:[...OPTIONS]}]);}}>Add question ({questions.length<=5?questions.length+"/5":questions.length+" total"})</Btn><Btn tone="ghost" disabled={questions.length<=1} onClick={()=>setQuestions(x=>x.slice(0,-1))}>Remove last</Btn></div>
        {questions.length>=5?<p className="text-xs text-muted">More than five questions requires the additional-question fee (₦{n("extra_question_fee_ngn",1000)}).</p>:null}
        {me.role!=="student"?<div className="mt-4 space-y-2 border-t border-line pt-3">
          <p className="font-semibold text-sm">Intended audience</p>
          {["student","parent","teacher"].map(r=><label key={r} className="mr-3 inline-flex items-center gap-1 text-sm"><input type="checkbox" checked={roles.includes(r)} onChange={()=>toggle(roles,r,setRoles)}/>{r==="student"?"Students":r==="parent"?"Parents":"Teachers"}</label>)}
          <p className="mt-2 text-sm font-semibold">Student levels and tracks</p>{[1,2,3].map(l=><label key={l} className="mr-3 inline-flex items-center gap-1 text-sm"><input type="checkbox" checked={levels.includes(l)} onChange={()=>setLevels(x=>x.includes(l)?x.filter(v=>v!==l):[...x,l])}/>{l===1?"Level 1 · Primary":l===2?"Level 2 · JSS1–JSS3":"Level 3 · Senior Secondary"}</label>)}<p className="mt-1 text-xs text-muted">Level 4 · Campus/Tertiary is being prepared but is not available yet.</p>
          {levels.includes(3)?["Science","Commercial","Arts"].map(t=><label key={t} className="mr-3 inline-flex items-center gap-1 text-sm"><input type="checkbox" checked={tracks.includes(t)} onChange={()=>toggle(tracks,t,setTracks)}/>{t}</label>):null}
          <p className="mt-2 text-sm font-semibold">Research locations · Nigerian states</p><p className="text-xs text-muted">Select every state where you want respondents. Unselected means nationwide.</p><div className="mt-2 grid grid-cols-2 gap-2">{NIGERIAN_STATES.map(state=><label key={state} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={researchStates.includes(state)} onChange={()=>toggle(researchStates,state,setResearchStates)}/>{state}</label>)}</div><p className="mt-2 text-xs text-muted">{researchStates.length===0?"Nationwide · all states":researchStates.length+" state(s) selected."}</p><p className="mt-2 text-sm font-semibold">Parent age ranges</p>{AGE_BANDS.map(x=><label key={x.id} className="mr-3 inline-flex items-center gap-1 text-sm"><input type="checkbox" checked={parentAges.includes(x.id)} onChange={()=>toggle(parentAges,x.id,setParentAges)}/>{x.label}</label>)}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={mathOnly} onChange={e=>setMathOnly(e.target.checked)}/>Mathematics teachers only</label>
          <label className="block text-sm">Teacher group<select className="mt-1 w-full rounded-xl border border-line bg-card p-2" value={teacherScience} onChange={e=>setTeacherScience(e.target.value as typeof teacherScience)}><option value="all">All teachers</option><option value="science">Science teachers</option><option value="non_science">Non-science teachers</option></select></label>
        </div>:<p className="mt-3 text-xs text-muted">Student research is routed to student peers selected by the Director and paid for with coins only.</p>}
        <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={anonymous} onChange={e=>setAnonymous(e.target.checked)}/><span><strong>Submit anonymously</strong><span className="block text-xs text-muted">When this is on, people viewing or downloading your research will not see your name. They may see your role (Student, Parent or Teacher). Mathematics Clinic administrators can still see your identity.</span></span></label><label className="mt-3 block text-sm">Research duration<select className="mt-1 w-full rounded-xl border border-line bg-card p-2" value={duration} onChange={e=>setDuration(Number(e.target.value))}>{durationOptions.map(d=><option key={d} value={d}>{d===7?"1 week":d===14?"2 weeks":d===21?"3 weeks":d===30?"1 month":d===60?"2 months":d===180?"6 months":"1 year"}</option>)}</select></label>
        {me.role!=="student"?<label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={intensive} onChange={e=>setIntensive(e.target.checked)}/>Intensive Research · extra ₦{n("intensive_fee_ngn",5000)}</label>:null}
        <p className="mt-2 text-xs text-muted">Initial duration fee: ₦{priceForDuration}. Admin can change all prices and reach rules.</p>
        <div className="mt-3 grid grid-cols-2 gap-2"><Btn tone="paper" disabled={busy||!topic.trim()||questions.some(q=>!q.prompt.trim())} onClick={()=>void save()}>{busy?"Saving…":"Save draft"}</Btn>{editing?<Btn disabled={busy} onClick={()=>void requestProjectFees(editing)}>{me.role==="student"?"Use coins":"Request required fees"}</Btn>:<Btn disabled>Save draft first</Btn>}</div>
        {editing?<div className="mt-2 flex gap-2"><Btn className="flex-1" disabled={busy} onClick={()=>void submit(editing.status==="review_required"?"resubmit":"submit",editing.id)}>{editing.status==="review_required"?"Resubmit":"Submit for review"}</Btn><Btn tone="ghost" onClick={()=>startEdit()}>New</Btn></div>:null}
      </Card>:null}
      {myTab==="pending"?<div className="space-y-2">{projects.filter(p=>["draft","pending","review_required"].includes(p.status)).map(p=><Card key={p.id}><p className="font-semibold">{p.topic}</p><p className="text-xs text-muted">{p.status} · {p.questions?.length||0} questions · review round {p.review_count||0}</p>{p.reviewer_note?<p className="mt-2 rounded-lg bg-paper p-2 text-sm">Admin note: {p.reviewer_note}</p>:null}<div className="mt-3 grid grid-cols-2 gap-2"><Btn tone="paper" onClick={()=>startEdit(p)}>Edit / save draft</Btn><Btn disabled={busy||p.status==="pending"} onClick={()=>void requestProjectFees(p)}>Submit / request fees</Btn></div>{p.status!=="pending"?<Btn className="mt-2 w-full" tone="clinic" disabled={busy} onClick={()=>void submit(p.status==="review_required"?"resubmit":"submit",p.id)}>Submit for review</Btn>:null}</Card>)}</div>:null}
      {myTab==="approved"?<div className="space-y-2">{projects.filter(p=>["approved","active","completed"].includes(p.status)).map(p=><Card key={p.id}><p className="font-semibold">{p.topic}</p><p className="text-xs text-muted">{p.status} · {p.questions?.length||0} questions · reference will appear on the approved report</p><Btn className="mt-2 w-full" tone="paper" onClick={()=>setTab("general")}>Open in General Research</Btn></Card>)}</div>:null}
    </div>:null}
    {isAdmin&&tab!=="active"?<div className="space-y-2">
      <h3 className="font-semibold">Director research review queue</h3>
      {queue.map(p=><Card key={p.id}><p className="font-semibold">{p.topic}</p><p className="text-xs text-muted">{p.owner_role} · {p.questions?.length||0} questions · review cycle {p.review_count||0}</p>{p.status==="approved"?<div className="mt-3 rounded-xl border border-line p-3"><p className="text-sm font-semibold">Share a research question in Mathematics Room</p>{p.questions.map((q,index)=><div key={index} className="mt-2 border-t border-line pt-2"><p className="text-xs">{index+1}. {q.prompt}</p><div className="mt-2 flex flex-wrap gap-2"><Btn tone="paper" disabled={busy} onClick={()=>void shareResearchQuestion(p,index,"teacher")}>Share to Teachers Room</Btn><Btn tone="paper" disabled={busy} onClick={()=>void shareResearchQuestion(p,index,"parent")}>Share to Parents Room</Btn></div></div>)}</div>:null}<Btn className="mt-2" tone="ghost" onClick={()=>{const a=p.audience||{};setRoles(Array.isArray(a.roles)?a.roles as string[]:["student"]);setLevels(Array.isArray(a.levels)?a.levels as number[]:[1,2,3]);setTracks(Array.isArray(a.tracks)?a.tracks as string[]:["Science","Arts","Commercial"]);setParentAges(Array.isArray(a.parent_age_bands)?a.parent_age_bands as string[]:AGE_BANDS.map(x=>x.id));setTeacherScience((a.teacher_science as typeof teacherScience)||"all");setMathOnly(a.mathematics_teachers_only===true);setResearchStates(Array.isArray(a.states)?a.states as string[]:[]);setMaxRecipients(String(a.max_recipients||100));setAudienceLoadedProjectId(p.id);}}>Load researcher’s audience selections for editing</Btn><Area className="mt-2" value={reviewNotes[p.id]||""} onChange={e=>setReviewNotes(x=>({...x,[p.id]:e.target.value}))} placeholder="Note to researcher (required when returning for review)"/><div className="mt-2 flex flex-wrap gap-2"><Btn disabled={busy} onClick={()=>void review(p,"approve")}>Approve</Btn><Btn tone="paper" disabled={busy||!reviewNotes[p.id]?.trim()} onClick={()=>void review(p,"review")}>Return for review</Btn><Btn tone="ghost" disabled={busy} onClick={()=>void review(p,"reject")}>Reject</Btn></div>{p.status==="approved"?<div className="mt-3 space-y-2"><p className="text-sm font-semibold">Publish audience</p><div className="mt-2 space-y-2 rounded-xl bg-paper p-3"><p className="text-sm font-semibold">Audience controls</p><label className="block text-xs font-semibold">Apply a saved audience category<select className="mt-1 w-full rounded-xl border border-line bg-card p-2" defaultValue="" onChange={e=>{const presets=Array.isArray(settings.audience_categories)?settings.audience_categories as Array<Record<string,unknown>>:[];const preset=presets.find((item,index)=>String(index)===e.target.value);if(!preset)return;setAudienceLoadedProjectId(p.id);setRoles(Array.isArray(preset.roles)?preset.roles as string[]:[]);setLevels(Array.isArray(preset.levels)?preset.levels as number[]:[]);setTracks(Array.isArray(preset.tracks)?preset.tracks as string[]:[]);setParentAges(Array.isArray(preset.parent_age_bands)?preset.parent_age_bands as string[]:[]);setTeacherScience((preset.teacher_science as typeof teacherScience)||"all");setMathOnly(preset.mathematics_teachers_only===true);setMaxRecipients(String(preset.max_recipients||100));}}><option value="">Choose saved category</option>{(Array.isArray(settings.audience_categories)?settings.audience_categories as Array<Record<string,unknown>>:[]).map((item,index)=><option key={index} value={String(index)}>{String(item.label||"Audience "+(index+1))}</option>)}</select></label><Btn tone="paper" className="w-full" onClick={()=>{setRoles(["student","parent","teacher"]);setLevels([1,2,3]);setTracks(["Science","Commercial","Arts"]);setResearchStates([]);setParentAges(AGE_BANDS.map(x=>x.id));setTeacherScience("all");setMathOnly(false);setMaxRecipients("10000");}}>Select all eligible audiences</Btn>{["student","parent","teacher"].map(r=><label key={r} className="mr-3 inline-flex items-center gap-1 text-xs"><input type="checkbox" checked={roles.includes(r)} onChange={()=>toggle(roles,r,setRoles)}/>{r}</label>)}<p className="text-xs font-semibold">Student levels</p>{[1,2,3].map(l=><label key={l} className="mr-3 inline-flex items-center gap-1 text-xs"><input type="checkbox" checked={levels.includes(l)} onChange={()=>setLevels(x=>x.includes(l)?x.filter(v=>v!==l):[...x,l])}/>{l===1?"Level 1 · Primary":l===2?"Level 2 · JSS1–JSS3":"Level 3 · Senior Secondary"}</label>)}{levels.includes(3)?["Science","Commercial","Arts"].map(t=><label key={t} className="mr-3 inline-flex items-center gap-1 text-xs"><input type="checkbox" checked={tracks.includes(t)} onChange={()=>toggle(tracks,t,setTracks)}/>{t}</label>):null}<p className="mt-2 text-xs font-semibold">Selected states</p><div className="grid grid-cols-2 gap-1">{NIGERIAN_STATES.map(st=><label key={st} className="inline-flex items-center gap-1 text-xs"><input type="checkbox" checked={researchStates.includes(st)} onChange={()=>toggle(researchStates,st,setResearchStates)}/>{st}</label>)}</div><p className="text-xs text-muted">{researchStates.length?researchStates.length+" selected":"Nationwide"}</p><p className="text-xs font-semibold">Parent age ranges</p>{AGE_BANDS.map(x=><label key={x.id} className="mr-2 inline-flex items-center gap-1 text-xs"><input type="checkbox" checked={parentAges.includes(x.id)} onChange={()=>toggle(parentAges,x.id,setParentAges)}/>{x.label}</label>)}<select className="mt-2 w-full rounded-xl border border-line bg-card p-2 text-xs" value={teacherScience} onChange={e=>setTeacherScience(e.target.value as typeof teacherScience)}><option value="all">All teachers</option><option value="science">Science teachers</option><option value="non_science">Non-Science teachers</option></select><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={mathOnly} onChange={e=>setMathOnly(e.target.checked)}/>Mathematics teachers only</label></div><div className="grid grid-cols-2 gap-2"><label className="text-xs font-semibold">View result price (₦)<Field type="number" min="0" value={projectPriceDrafts[p.id]?.view??String(p.result_view_price_ngn??n("result_view_fee_ngn",100))} onChange={e=>setProjectPriceDrafts(x=>({...x,[p.id]:{view:e.target.value,pdf:x[p.id]?.pdf??String(p.result_pdf_price_ngn??n("result_pdf_fee_ngn",500))}}))}/></label><label className="text-xs font-semibold">Download PDF price (₦)<Field type="number" min="0" value={projectPriceDrafts[p.id]?.pdf??String(p.result_pdf_price_ngn??n("result_pdf_fee_ngn",500))} onChange={e=>setProjectPriceDrafts(x=>({...x,[p.id]:{view:x[p.id]?.view??String(p.result_view_price_ngn??n("result_view_fee_ngn",100)),pdf:e.target.value}}))}/></label></div><Field value={maxRecipients} onChange={e=>setMaxRecipients(e.target.value)} placeholder="Maximum recipients"/><p className="text-xs text-muted">Set either price to ₦0 to make that action free for this research.</p><Btn className="w-full" onClick={()=>void publish(p)}>Publish to selected audience</Btn></div>:null}</Card>)}
      <Card><p className="font-semibold">Research payment confirmations</p>{payments.length?payments.map((payment:any)=><div key={String(payment.id)} className="mt-2 rounded-xl border border-line p-3"><p className="text-sm font-semibold">{String(payment.payment_kind).replaceAll("_"," ")} · {String((payment.mc_research_projects as any)?.topic||"Research")}</p><p className="text-xs text-muted">₦{Number(payment.amount_ngn||0).toLocaleString()} · {Number(payment.amount_coins||0)} coins · {String(payment.status)}</p><Btn className="mt-2" disabled={busy} onClick={()=>void confirmPayment(String(payment.id))}>Confirm payment received</Btn></div>):<p className="mt-2 text-sm text-muted">No pending research payments.</p>}</Card>
      <Card><p className="font-semibold">Research pricing and distribution controls</p><p className="text-xs text-muted">All fees and respondent limits are editable by the Director.</p><div className="mt-2 grid grid-cols-2 gap-2">{["extra_question_fee_ngn","submission_fee_ngn","resubmission_fee_ngn","result_view_fee_ngn","result_pdf_fee_ngn","intensive_fee_ngn","per_state_fee_ngn","multi_role_fee_ngn","max_research_per_student_per_day","student_research_coin_fee"].map(k=><label key={k} className="text-xs font-semibold">{k.replaceAll("_"," ")}<Field className="mt-1" type="number" value={String(settings[k]??0)} onChange={e=>setSettings(x=>({...x,[k]:Number(e.target.value)}))}/></label>)}</div><label className="mt-3 block text-xs font-semibold">Duration prices (JSON: days → naira)<Area className="mt-1" value={durationPricesText} onChange={e=>setDurationPricesText(e.target.value)}/></label><label className="mt-3 block text-xs font-semibold">Reusable audience categories (JSON list)<Area className="mt-1 min-h-28" value={audienceCategoriesText} onChange={e=>setAudienceCategoriesText(e.target.value)} placeholder={'[{"label":"Level 3 Science students","roles":["student"],"levels":[3],"tracks":["Science"],"parent_age_bands":[]}]'}/></label><p className="text-xs text-muted">Each category is a reusable audience preset with label, roles, levels, tracks, optional parent_age_bands, teacher_science and mathematics_teachers_only.</p><Btn className="mt-2 w-full" disabled={busy} onClick={()=>void saveResearchSettings()}>Save Research settings</Btn></Card>
    </div>:null}
  </div>;
}