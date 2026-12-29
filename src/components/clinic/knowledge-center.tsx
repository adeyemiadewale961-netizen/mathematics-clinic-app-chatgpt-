import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bookmark, Lightbulb, Save, Search, Trash2 } from "lucide-react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { useClinic } from "@/lib/clinic/store";
import { supabase } from "@/lib/auth/supabase-client";
import { broadcastClinicNotification } from "@/lib/clinic/workflows";

type Formula = { id:string; section_number:number; section_title:string; topic:string; subtopic:string|null; title:string; expression:string; explanation:string|null; active:boolean; show_in_banner:boolean; is_most_important:boolean; sort_order:number };
type Advert = { id:string; sponsor:string; message:string; audience:string; duration_days:number; priority:number; status:string; youtube_video_id:string|null; created_at:string };
type BannerMessage = { id:string; message:string; message_type:"motivation"|"notification"; audience_roles:string[]; academic_levels:number[]; display_seconds:number; schedule_mode:"anytime"|"scheduled"; starts_at:string|null; ends_at:string|null; active:boolean; priority:number };
type Fact = { id:string; title:string; body:string; explanation:string|null; audience_roles:string[]; academic_levels:number[]; active:boolean; starts_at:string|null; ends_at:string|null; priority:number };
type TutorialAccessRequest = { id:string; teacher_user_id:string; completed_competitions:number; solve_difficult_questions_opt_in:boolean; teacher_note:string; requested_at:string; teacher:{clinic_id:string;full_name:string} };
const SECTIONS = ["Introduction to Algebraic Expressions","Algebra","Trigonometry","Geometry and Mensuration","Statistics and Probability","Calculus — A-Level / Advanced Level","Additional Topics — WAEC Extension"];
const ROLES = ["student","teacher","parent"];
const dayKey = () => new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Lagos"}).format(new Date());
const BUILT_IN_MOTIVATION = [
  { id: "time", label: "Time", body: "Time is one of your greatest resources. Use each study session wisely, begin now, and let today's effort make tomorrow easier." },
  { id: "endurance", label: "Endurance", body: "Great progress takes patience. When a topic feels difficult, slow down, practise again, and keep moving forward one step at a time." },
  { id: "perseverance", label: "Never give up", body: "A wrong answer is not the end of your story; it is a clue showing you what to learn next. Do not give up—try another method and keep going." },
  { id: "study", label: "Study", body: "Study with purpose: understand the idea, work through examples, ask questions, and practise without rushing. Small lessons learned well become strong knowledge." },
  { id: "consistency", label: "Consistency", body: "You do not have to do everything in one day. A little focused study every day builds confidence, skill, and lasting success." },
];

export function HomeKnowledgeTicker() {
  const me = useClinic(s=>s.me());
  const [formulas,setFormulas] = useState<Formula[]>([]);
  const [messages,setMessages] = useState<BannerMessage[]>([]);
  const [adverts,setAdverts] = useState<Advert[]>([]);
  const [index,setIndex] = useState(0);
  const [direction,setDirection] = useState(1);
  const swipeStart=useRef<number|null>(null);
  const suppressClick=useRef(false);
  useEffect(()=>{
    if(!supabase || !me) return;
    let live=true;
    const load=async()=>{
      const now=new Date().toISOString();
      const [formulaResult,m,a]=await Promise.all([
        supabase!.functions.invoke("clinic-formula-library",{body:{action:"list"}}),
        supabase!.from("mc_motivational_messages").select("*").eq("active",true).order("priority",{ascending:false}).order("created_at",{ascending:false}).limit(100),
        supabase!.from("mc_adverts").select("id,sponsor,message,audience,duration_days,priority,status,youtube_video_id,created_at").eq("status","published").order("priority",{ascending:false}).order("created_at",{ascending:false}).limit(50)
      ]);
      if(!live)return;
      if(!formulaResult.error&&formulaResult.data?.ok){
        setFormulas(((formulaResult.data.formulas??[]) as Formula[]).filter(item=>item.show_in_banner));
      }else{
        const fallback=await supabase!.from("mc_clinic_formulas").select("*").eq("active",true).eq("show_in_banner",true).order("sort_order");
        if(!fallback.error)setFormulas((fallback.data??[]) as Formula[]);
      }
      if(!m.error)setMessages(((m.data??[]) as BannerMessage[]).filter(x=>
        (x.audience_roles??ROLES).includes(me.role) &&
        (me.role!=="student" || (x.academic_levels??[1,2,3]).includes(Number(me.level))) &&
        (x.schedule_mode!=="scheduled" || (!!x.starts_at && new Date(x.starts_at)<=new Date(now))) &&
        (!x.ends_at || new Date(x.ends_at)>new Date(now))
      ));
      if(!a.error)setAdverts(((a.data??[]) as Advert[]).filter(x=>{
        const audienceOk=me.role==="lead"||x.audience==="all"||x.audience===me.role||(me.role==="student"&&["students","ts","sp"].includes(x.audience))||(me.role==="teacher"&&["teachers","tp","ts"].includes(x.audience))||(me.role==="parent"&&["parents","tp","sp"].includes(x.audience));
        return audienceOk&&new Date(x.created_at).getTime()+Math.max(1,x.duration_days)*86400000>Date.now();
      }));
    };
    void load();
    const channel=supabase.channel("mc-home-knowledge-"+me.role)
      .on("postgres_changes",{event:"*",schema:"public",table:"mc_clinic_formulas"},()=>void load())
      .on("postgres_changes",{event:"*",schema:"public",table:"mc_motivational_messages"},()=>void load())
      .on("postgres_changes",{event:"*",schema:"public",table:"mc_adverts"},()=>void load())
      .subscribe();
    return()=>{live=false;void supabase?.removeChannel(channel);};
  },[me?.id,me?.role,me?.level]);
  const items=useMemo(()=>{
    // Parents receive practical app guidance, never formula banners. Students and teachers retain formula banners.
    const formulaItems=me?.role==="parent"?[]:formulas.map(f=>({kind:"formula" as const,id:f.id,label:f.title,body:f.expression,detail:f.explanation||"",sub:f.topic+" · "+(f.subtopic||f.section_title),seconds:12}));
    const messageItems=[
      ...adverts.map(ad=>({kind:"advert" as const,id:ad.id,label:ad.sponsor,body:ad.message,detail:ad.youtube_video_id?"Video available":"",sub:"Clinic advert",seconds:12})),
      ...messages.map(m=>({kind:"message" as const,id:m.id,label:m.message_type==="notification"?"Clinic notice":"Motivation",body:m.message,detail:"",sub:"Mathematics Clinic",seconds:12})),
      ...(me?.role==="parent"?[]:BUILT_IN_MOTIVATION.map(m=>({kind:"message" as const,id:"built-in-"+m.id,label:"Motivation · "+m.label,body:m.body,detail:"",sub:"Keep learning. Keep growing.",seconds:8})))
    ];
    const mixed:Array<{kind:"formula"|"message"|"advert";id:string;label:string;body:string;detail:string;sub:string;seconds:number}>=[];
    for(let i=0;i<Math.max(formulaItems.length,messageItems.length);i++){
      if(i%2===0){if(messageItems[i])mixed.push(messageItems[i]);if(formulaItems[i])mixed.push(formulaItems[i]);}
      else{if(formulaItems[i])mixed.push(formulaItems[i]);if(messageItems[i])mixed.push(messageItems[i]);}
    }
    return mixed;
  },[formulas,messages,adverts]);
  useEffect(()=>{if(items.length<2)return;const timer=window.setTimeout(()=>{setDirection(1);setIndex(n=>(n+1)%items.length);},12000);return()=>window.clearTimeout(timer);},[items,index]);
  if(!items.length)return <div className="overflow-hidden rounded-xl border border-line bg-mist px-3 py-2 text-center text-sm font-semibold text-navy">Let inspiration find expression. Keep learning, keep growing.</div>;
  const item=items[index%items.length];
  const frameColor=(value:string)=>/trigonometry/i.test(value)?"#7c3aed":/geometry|mensuration/i.test(value)?"#0891b2":/statistics|probability/i.test(value)?"#16a34a":/calculus|advanced/i.test(value)?"#ea580c":/algebra/i.test(value)?"#2563eb":"#c026d3";
  const frame=item.kind==="formula"?frameColor(item.sub):item.kind==="advert"?"#0f766e":"#64748b";
  const move=(step:number)=>{setDirection(step);setIndex(n=>(n+step+items.length)%items.length);};
  return <><style>{`@keyframes mc-banner-enter-next{from{opacity:0;transform:translateX(28px)}to{opacity:1;transform:translateX(0)}}@keyframes mc-banner-enter-prev{from{opacity:0;transform:translateX(-28px)}to{opacity:1;transform:translateX(0)}}.mc-banner-next{animation:mc-banner-enter-next .28s ease-out}.mc-banner-prev{animation:mc-banner-enter-prev .28s ease-out}`}</style><button type="button" style={{borderColor:frame,borderWidth:5,boxShadow:"0 0 0 3px #ffffff, 0 0 0 7px #f59e0b, 0 12px 28px rgba(15,23,42,.24)"}} className="mc-knowledge-banner mx-auto flex min-h-[220px] w-full max-w-full flex-col justify-center overflow-hidden rounded-2xl bg-white p-3 text-left touch-pan-y select-none shadow-xl" onPointerDown={e=>{swipeStart.current=e.clientX;suppressClick.current=false;}} onPointerUp={e=>{if(swipeStart.current===null)return;const delta=e.clientX-swipeStart.current;swipeStart.current=null;if(Math.abs(delta)>40){suppressClick.current=true;move(delta<0?1:-1);}}} onPointerCancel={()=>{swipeStart.current=null;}} aria-label="Swipe left for the next message or right for the previous message">
    <div key={item.kind+item.id} className={direction>0?"mc-banner-next":"mc-banner-prev"}>
      <div className="flex items-center gap-2"><span className="shrink-0 rounded-full bg-clinic/10 px-2 py-1 text-[10px] font-extrabold uppercase text-clinic">{item.kind==="formula"?"Formula":item.kind==="advert"?"Advert":"Clinic message"}</span><span className="min-w-0 flex-1 truncate text-xs font-bold text-navy">{item.sub}</span><span className="shrink-0 text-[10px] text-muted">{items.length>1?"Swipe to browse":"Mathematics Clinic"}</span></div>
      <p className="mc-knowledge-copy mt-1 text-sm font-black leading-snug text-slate-950 [text-shadow:0_0_0.35px_currentColor]">{item.label}</p><p className="mc-knowledge-copy mt-1 whitespace-normal break-words text-sm font-black leading-snug text-slate-950 [text-shadow:0_0_0.45px_currentColor]">{item.body}</p>{item.detail?<p className="mc-knowledge-detail mt-1 whitespace-pre-wrap text-xs font-semibold leading-snug text-slate-700">{item.detail}</p>:null}
      <div className="mt-1 flex items-center justify-between gap-2"><p className="min-w-0 truncate text-[10px] font-semibold text-muted">{item.label}</p><div className="flex shrink-0 items-center gap-1" aria-label={`Message ${index+1} of ${items.length}`}>{items.map((entry,i)=><span key={entry.kind+entry.id} className={`h-1.5 rounded-full ${i===index?"w-4 bg-clinic":"w-1.5 bg-clinic/30"}`}/>)}</div></div>
    </div>
  </button></>;
}

export function StudentDoYouKnowPopup() {
  const me=useClinic(s=>s.me());
  const [fact,setFact]=useState<Fact|null>(null);
  const [open,setOpen]=useState(false);
  useEffect(()=>{
    if(!me || me.role!=="student" || !supabase)return;
    let live=true;
    const key="mc-do-you-know:"+me.id+":"+dayKey();
    let count=0;
    try{count=Number(localStorage.getItem(key)||0);}catch{/* Continue without persisting the daily counter if local storage is unavailable. */}
    if(count>=3)return;
    void supabase.from("mc_do_you_know_items").select("*").eq("active",true).order("priority",{ascending:false}).limit(100)
      .then(({data,error})=>{
        if(!live||error||!data?.length)return;
        const now=Date.now();
        const eligible=(data as Fact[]).filter(x=>(x.audience_roles??["student"]).includes("student")&&(x.academic_levels??[1,2,3]).includes(Number(me.level))&&(!x.starts_at||new Date(x.starts_at).getTime()<=now)&&(!x.ends_at||new Date(x.ends_at).getTime()>now));
        if(!eligible.length)return;
        setFact(eligible[count%eligible.length]);
        try{localStorage.setItem(key,String(count+1));}catch{/* Storage may be disabled; continue with the current screen state. */}
        setOpen(true);
      });
    return()=>{live=false;};
  },[me?.id,me?.role,me?.level]);
  if(!open||!fact)return null;
  return <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="mc-dyk-title">
    <Card className="w-full max-w-sm space-y-3">
      <div className="flex items-center justify-between gap-2"><div className="flex items-center gap-2 text-clinic"><Lightbulb className="size-5"/><span className="text-xs font-extrabold uppercase tracking-wide">A little knowledge for today</span></div><button type="button" aria-label="Close knowledge pop-up" className="rounded-full px-2 py-1 text-lg font-bold text-muted" onClick={()=>setOpen(false)}>×</button></div>
      <h2 id="mc-dyk-title" className="font-display text-2xl font-extrabold text-navy">{fact.title}</h2>
      <p className="text-base font-semibold leading-relaxed text-ink">{fact.body}</p>
      {fact.explanation?<p className="rounded-xl bg-mist p-3 text-sm font-bold text-navy">{fact.explanation}</p>:null}
      <div className="flex justify-end"><Btn tone="clinic" onClick={()=>setOpen(false)}>Got it</Btn></div>
      <p className="text-center text-[10px] text-muted">You can see up to three knowledge pop-ups each day.</p>
    </Card>
  </div>;
}

export function FormulaScreen() {
  const me=useClinic(s=>s.me());
  const setTab=useClinic(s=>s.setTab);
  const [items,setItems]=useState<Formula[]>([]);
  const [search,setSearch]=useState("");
  const [searchOpen,setSearchOpen]=useState(false);
  const [selected,setSelected]=useState("");
  const [category,setCategory]=useState<"general"|"important"|"pinned">("general");
  const [pinned,setPinned]=useState<string[]>([]);
  const [loading,setLoading]=useState(true);
  const [loadError,setLoadError]=useState("");
  useEffect(()=>{try{const saved=localStorage.getItem("mc-formula-pins:"+String(me?.id??"guest"));if(saved)setPinned(JSON.parse(saved) as string[]);}catch{/* Ignore unavailable storage. */}},[me?.id]);
  const loadFormulas=useCallback(async()=>{
    if(!supabase){setLoadError("Secure Formula Library connection is unavailable.");setLoading(false);return;}
    setLoading(true);setLoadError("");
    try{
      const {data,error}=await supabase.functions.invoke("clinic-formula-library",{body:{action:"list"}});
      if(error||!data?.ok){
        const fallback=await supabase.from("mc_clinic_formulas").select("*").eq("active",true).order("section_number").order("sort_order");
        if(fallback.error)throw new Error(data?.error||fallback.error.message||"Formula Library could not be loaded.");
        setItems((fallback.data??[]) as Formula[]);
      }else{
        setItems((data.formulas??[]) as Formula[]);
      }
      try{const target=localStorage.getItem("mc-formula-target")||"";if(target){setSelected(target);localStorage.removeItem("mc-formula-target");}}catch{/* Ignore unavailable storage. */}
    }catch(error){setItems([]);setLoadError(error instanceof Error?error.message:"Formula Library could not be loaded. Please retry.");}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{void loadFormulas();},[loadFormulas]);
  const filtered=items.filter(x=>(x.id+" "+x.title+" "+x.topic+" "+(x.subtopic||"")+" "+x.expression).toLowerCase().includes(search.trim().toLowerCase())).filter(x=>category==="important"?x.is_most_important:category==="pinned"?pinned.includes(x.id):true);

  const active=items.find(x=>x.id===selected);
  const togglePin=(id:string)=>setPinned(current=>{const next=current.includes(id)?current.filter(x=>x!==id):[...current,id];try{localStorage.setItem("mc-formula-pins:"+String(me?.id??"guest"),JSON.stringify(next));}catch{/* Keep the in-memory pin. */}return next;});
  return <div className="space-y-3">
    <div className="flex items-center justify-between"><h2 className="font-display text-2xl font-extrabold text-navy">Formula Library</h2><Btn tone="ghost" onClick={()=>setTab("home")}>Home</Btn></div>
    <button type="button" onClick={()=>{setSearchOpen(v=>!v);setSelected("");}} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-clinic bg-card px-4 text-sm font-bold text-clinic"><Search className="size-4"/> Search formulas</button>
    {searchOpen?<div className="space-y-1"><label className="block text-sm font-semibold">Type a word or topic</label><input autoFocus value={search} onChange={e=>{setSearch(e.target.value);setSelected("");}} placeholder="e.g. average, area, probability…" aria-label="Search formulas" className="min-h-12 w-full rounded-xl border border-line bg-card px-4 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-clinic"/><button type="button" className="text-xs font-semibold text-muted underline" onClick={()=>{setSearch("");setSearchOpen(false);}}>Close search</button></div>:null}
    <div className="grid grid-cols-3 gap-1 rounded-xl bg-mist p-1">{([{id:"general",label:"General"},{id:"important",label:"Most important"},{id:"pinned",label:"Pinned"}] as const).map(item=><button key={item.id} onClick={()=>{setCategory(item.id);setSelected("");}} className={"min-h-10 rounded-lg px-1 text-xs font-bold "+(category===item.id?"bg-navy text-white":"text-ink")}>{item.label}{item.id==="pinned"?" ("+pinned.length+")":""}</button>)}</div>
    {active?<Card className="border-clinic bg-white text-slate-950"><div className="flex items-center justify-between gap-2"><span className="text-xs font-extrabold text-clinic">{active.id}</span><div className="flex items-center gap-3"><button onClick={()=>togglePin(active.id)} className="inline-flex items-center gap-1 text-xs font-bold text-clinic"><Bookmark className={"size-4 "+(pinned.includes(active.id)?"fill-current":"")}/>{pinned.includes(active.id)?"Pinned":"Pin formula"}</button><button className="text-xs font-bold text-muted underline" onClick={()=>setSelected("")}>Back to list</button></div></div>
      <h3 className="mt-3 font-sans text-xl font-black text-slate-950">{active.title}</h3><p className="mt-1 text-xs font-semibold text-slate-700">{active.section_title} · {active.topic}{active.subtopic?" · "+active.subtopic:""}</p>
      {active.is_most_important?<p className="mt-3 inline-flex rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">Most important formula</p>:null}
      <div className="mx-auto my-5 flex aspect-square w-full max-w-sm flex-col items-center justify-center rounded-2xl border-[5px] bg-white p-5 text-center shadow-md" style={{borderColor:/trigonometry/i.test(active.topic)?"#7c3aed":/geometry|mensuration/i.test(active.topic)?"#0891b2":/statistics|probability/i.test(active.topic)?"#16a34a":/calculus|advanced/i.test(active.topic)?"#ea580c":/algebra/i.test(active.topic)?"#2563eb":"#c026d3"}}><p className="mb-3 font-sans text-sm font-black uppercase tracking-wider text-slate-800">{active.title}</p><p className="font-sans text-3xl font-black leading-relaxed tracking-wide text-slate-950" aria-label={"Mathematical formula: "+active.expression}>{active.expression}</p></div>
      {active.explanation?<div className="space-y-2 rounded-xl bg-white p-3"><h4 className="font-sans text-sm font-black text-slate-950">How to understand it</h4><p className="whitespace-pre-wrap font-sans text-sm font-semibold leading-7 text-slate-900">{active.explanation}</p></div>:null}<Btn className="mt-4 w-full" tone="ghost" onClick={()=>setSelected("")}>Return to formulas</Btn></Card>:null}
    {loading?<Card>Loading formulas…</Card>:null}{loadError&&!loading?<Card><p className="text-sm font-semibold text-red-700">Formula Library unavailable</p><p className="mt-1 text-xs text-muted">{loadError}</p><Btn className="mt-2 w-full" tone="paper" onClick={()=>void loadFormulas()}>Retry loading formulas</Btn></Card>:null}
    {!active&&<div className="space-y-1">{filtered.map(f=><button key={f.id} className="flex min-h-12 w-full items-center gap-2 rounded-xl border border-slate-300 bg-white p-3 text-left" onClick={()=>setSelected(f.id)}><span className="min-w-0 flex-1"><span className="block font-sans text-sm font-black text-slate-950">{f.title}</span><span className="mt-0.5 block text-xs font-semibold text-slate-700">{f.topic}{f.subtopic?" · "+f.subtopic:""}</span></span>{f.is_most_important?<span className="shrink-0 text-[10px] font-bold text-amber-700">Important</span>:null}<span className="text-clinic">›</span></button>)}</div>}
    {!loading&&!filtered.length?<Card>{category==="pinned"?"You have not pinned any formulas yet. Open a formula and tap Pin formula.":category==="important"?"No formulas have been marked Most important yet.":"No formulas match your search."}</Card>:null}
  </div>;
}

export function KnowledgeAdminScreen() {
  const me=useClinic(s=>s.me());
  const [facts,setFacts]=useState<Fact[]>([]);
  const [messages,setMessages]=useState<BannerMessage[]>([]);
  const [formulas,setFormulas]=useState<Formula[]>([]);
  const [kind,setKind]=useState<"fact"|"message"|"formula">("fact");
  const [title,setTitle]=useState("");
  const [notificationTitle,setNotificationTitle]=useState("Mathematics Clinic Notice");
  const [notificationCategory,setNotificationCategory]=useState<"general"|"competition"|"ttt"|"assignments"|"family"|"teacher"|"multiplication"|"learning"|"research"|"other">("general");
  const [notificationImportant,setNotificationImportant]=useState(false);
  const [body,setBody]=useState("");
  const [explanation,setExplanation]=useState("");
  const [section,setSection]=useState("5");
  const [topic,setTopic]=useState("Measures of Central Tendency and Dispersion (Basic)");
  const [subtopic,setSubtopic]=useState("Ungrouped data");
  const [code,setCode]=useState("FM-017");
  const [isMostImportant,setIsMostImportant]=useState(false);
  const [duration,setDuration]=useState("8");
  const [schedule,setSchedule]=useState("anytime");
  const [starts,setStarts]=useState("");
  const [ends,setEnds]=useState("");
  const [roles,setRoles]=useState("student,teacher,parent");
  const [levels,setLevels]=useState("1,2,3");
  const [busy,setBusy]=useState(false);
  const [note,setNote]=useState("");
  const [rank2Competition,setRank2Competition]=useState(true);
  const [rank3Credentials,setRank3Credentials]=useState(true);
  const [rank4Approval,setRank4Approval]=useState(true);
  const [tutorialCompetitionMinimum,setTutorialCompetitionMinimum]=useState("3");
  const [rankSettingsNote,setRankSettingsNote]=useState("");
  const [tutorialAccessRequests,setTutorialAccessRequests]=useState<TutorialAccessRequest[]>([]);
  const [confirmedTutorialPayments,setConfirmedTutorialPayments]=useState<Record<string,boolean>>({});

  const refresh=useCallback(async()=>{
    if(!supabase)return;
    const [a,b,c]=await Promise.all([
      supabase.from("mc_do_you_know_items").select("*").order("priority",{ascending:false}),
      supabase.from("mc_motivational_messages").select("*").order("created_at",{ascending:false}).limit(100),
      supabase.from("mc_clinic_formulas").select("*").order("section_number").order("sort_order")
    ]);
    setFacts((a.data??[]) as Fact[]);setMessages((b.data??[]) as BannerMessage[]);setFormulas((c.data??[]) as Formula[]);
    const [{data:rankData},{data:accessData}]=await Promise.all([
      supabase.functions.invoke("teacher-tutorial-sessions",{body:{action:"admin_rank_settings"}}),
      supabase.functions.invoke("teacher-tutorial-sessions",{body:{action:"admin_list_tutorial_access_requests"}})
    ]);
    if(rankData?.ok){
      setRank2Competition(rankData.rank_settings?.rank2_requires_competition_participation!==false);
      setRank3Credentials(rankData.rank_settings?.rank3_requires_credentials_submission!==false);
      setRank4Approval(rankData.rank_settings?.rank4_requires_director_approval!==false);
      setTutorialCompetitionMinimum(String(rankData.tutorial_settings?.minimum_completed_competitions??3));
    }
    if(accessData?.ok)setTutorialAccessRequests((accessData.requests??[]) as TutorialAccessRequest[]);
  },[]);
  useEffect(()=>{void refresh();},[refresh]);
  if(me?.role!=="lead")return <Card>Director access only.</Card>;
  const publish=async()=>{
    if(!supabase||!body.trim())return;
    setBusy(true);setNote("");
    try{
      let successNote="Published successfully.";
      const {data:auth}=await supabase.auth.getUser();if(!auth.user)throw new Error("Sign in again.");
      const audience_roles=roles.split(",").map(x=>x.trim()).filter(x=>ROLES.includes(x));
      const academic_levels=levels.split(",").map(Number).filter(x=>[1,2,3].includes(x));
      let error:any=null;
      if(kind==="fact"){
        const r=await supabase.from("mc_do_you_know_items").insert({title:title.trim()||"Do You Know?",body:body.trim(),explanation:explanation.trim()||null,audience_roles:audience_roles.length?audience_roles:["student"],academic_levels:academic_levels.length?academic_levels:[3],created_by:auth.user.id,active:true,priority:10,starts_at:schedule==="scheduled"&&starts?new Date(starts).toISOString():null,ends_at:schedule==="scheduled"&&ends?new Date(ends).toISOString():null});error=r.error;
      }else if(kind==="message"){
        const isNotification=title==="Notification";
        if(isNotification&&schedule==="scheduled"&&!starts)throw new Error("Choose the start date and time for this scheduled notification.");
        const scheduledAt=schedule==="scheduled"&&starts?new Date(starts).toISOString():undefined;
        const r=await supabase.from("mc_motivational_messages").insert({message:body.trim(),message_type:isNotification?"notification":"motivation",audience_roles:audience_roles.length?audience_roles:ROLES,academic_levels:academic_levels.length?academic_levels:[1,2,3],display_seconds:Math.max(3,Math.min(300,Number(duration)||8)),schedule_mode:schedule,starts_at:scheduledAt??null,ends_at:schedule==="scheduled"&&ends?new Date(ends).toISOString():null,created_by:auth.user.id,active:true,priority:10});error=r.error;
        if(!error&&isNotification){
          const broadcast=await broadcastClinicNotification({
            audience_roles:(audience_roles.length?audience_roles:ROLES) as Array<"student"|"teacher"|"parent">,
            academic_levels:academic_levels.length?academic_levels:[1,2,3],
            title:notificationTitle.trim()||"Mathematics Clinic Notice",
            message:body.trim(),
            category:notificationCategory,
            is_important:notificationImportant,
            scheduled_for:scheduledAt
          });
          successNote=`Notification added to ${broadcast.queued} recipient inboxes. ${broadcast.push_ready?"Phone push credentials are present; delivery will be verified on the next send.":"In-app notifications are ready; phone push still needs the OneSignal REST API key corrected."}`;
        }
      }else{
        const r=await supabase.from("mc_clinic_formulas").insert({id:code.trim(),section_number:Number(section),section_title:SECTIONS[Number(section)-1],topic:topic.trim(),subtopic:subtopic.trim()||null,title:title.trim()||"Formula",expression:body.trim(),explanation:explanation.trim()||null,created_by:auth.user.id,sort_order:formulas.length+1,active:true,show_in_banner:true,is_most_important:isMostImportant});error=r.error;
      }
      if(error)throw error;
      setTitle("");setBody("");setExplanation("");setNotificationImportant(false);setIsMostImportant(false);setNote(successNote);await refresh();
    }catch(e){setNote(e instanceof Error?e.message:"Could not publish this item.");}
    finally{setBusy(false);}
  };
  const saveRankSettings=async()=>{
    if(!supabase)return;
    setBusy(true);setRankSettingsNote("");
    try{
      const {data,error}=await supabase.functions.invoke("teacher-tutorial-sessions",{body:{
        action:"admin_update_rank_settings",
        rank2_requires_competition_participation:rank2Competition,
        rank3_requires_credentials_submission:rank3Credentials,
        rank4_requires_director_approval:rank4Approval,
        minimum_completed_competitions:Number(tutorialCompetitionMinimum)
      }});
      if(error||!data?.ok)throw new Error(data?.error||"Teacher rank settings could not be saved.");
      setRankSettingsNote("Teacher rank and tutorial eligibility rules saved.");
    }catch(e){setRankSettingsNote(e instanceof Error?e.message:"Settings could not be saved.");}
    finally{setBusy(false);}
  };
  const reviewTutorialAccess=async(id:string,decision:"approve"|"reject")=>{
    if(!supabase)return;
    setBusy(true);setRankSettingsNote("");
    try{
      const {data,error}=await supabase.functions.invoke("teacher-tutorial-sessions",{body:{
        action:"admin_review_tutorial_access",request_id:id,decision,
        payment_confirmed:decision==="approve"&&confirmedTutorialPayments[id]===true,
        director_note:"Reviewed by the Global Director."
      }});
      if(error||!data?.ok)throw new Error(data?.error||"Tutorial access request could not be reviewed.");
      setRankSettingsNote(decision==="approve"?"Tutorial access granted after payment confirmation.":"Tutorial access request rejected.");
      await refresh();
    }catch(e){setRankSettingsNote(e instanceof Error?e.message:"Request review failed.");}
    finally{setBusy(false);}
  };
  const deactivate=async(table:string,id:string)=>{
    if(!supabase)return;setBusy(true);
    const {error}=await supabase.from(table).update({active:false,updated_at:new Date().toISOString()}).eq("id",id);
    setBusy(false);setNote(error?error.message:"Item removed from publication.");await refresh();
  };
  return <div className="space-y-3">
    <h2 className="font-display text-2xl font-extrabold text-navy">Knowledge & Notification Studio</h2>
    <p className="text-sm text-muted">Manage student knowledge pop-ups, the six-second swipeable home banner, scheduled messages and the formula library.</p>
    <Card>
      <h3 className="font-bold">Teacher Rank & Tutorial Eligibility Rules</h3>
      <p className="mt-1 text-xs text-muted">These rules apply to teacher accounts only. Parents and students do not have ranks. You can change the progression conditions here.</p>
      <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={rank2Competition} onChange={e=>setRank2Competition(e.target.checked)}/> Rank 2 requires competition participation</label>
      <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={rank3Credentials} onChange={e=>setRank3Credentials(e.target.checked)}/> Rank 3 requires credentials/application submission</label>
      <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={rank4Approval} onChange={e=>setRank4Approval(e.target.checked)}/> Rank 4 requires Director approval</label>
      <label className="mt-3 block text-sm font-semibold">Completed teacher competitions required to activate tutorials<Field className="mt-1" type="number" min="1" max="1000" value={tutorialCompetitionMinimum} onChange={e=>setTutorialCompetitionMinimum(e.target.value)}/></label>
      <p className="mt-1 text-xs text-muted">Tutorial access also requires registration for difficult-question solving, unless the Director grants a paid override.</p>
      <Btn className="mt-3 w-full" disabled={busy||!Number.isInteger(Number(tutorialCompetitionMinimum))||Number(tutorialCompetitionMinimum)<1||Number(tutorialCompetitionMinimum)>1000} onClick={()=>void saveRankSettings()}>Save teacher rank rules</Btn>
      {rankSettingsNote?<p role="status" className="mt-2 text-xs text-muted">{rankSettingsNote}</p>:null}
    </Card>
    <Card>
      <h3 className="font-bold">Teacher Tutorial Access Requests</h3>
      <p className="mt-1 text-xs text-muted">Review teachers requesting a Director override. Confirm payment and other requirements before approving.</p>
      {tutorialAccessRequests.length===0?<p className="mt-2 text-sm text-muted">No pending tutorial access requests.</p>:tutorialAccessRequests.map(r=><div key={r.id} className="mt-3 rounded-xl border border-line p-3">
        <p className="text-sm font-semibold">{r.teacher.full_name} · {r.teacher.clinic_id}</p>
        <p className="mt-1 text-xs text-muted">{r.completed_competitions} completed competitions · difficult-question registration: {r.solve_difficult_questions_opt_in?"Yes":"No"}</p>
        {r.teacher_note?<p className="mt-1 text-xs">{r.teacher_note}</p>:null}
        <label className="mt-2 flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={Boolean(confirmedTutorialPayments[r.id])} onChange={e=>setConfirmedTutorialPayments(v=>({...v,[r.id]:e.target.checked}))}/> I confirm the required payment has been received</label>
        <div className="mt-2 flex gap-2"><Btn disabled={busy||!confirmedTutorialPayments[r.id]} onClick={()=>void reviewTutorialAccess(r.id,"approve")}>Approve access</Btn><Btn tone="paper" disabled={busy} onClick={()=>void reviewTutorialAccess(r.id,"reject")}>Reject</Btn></div>
      </div>)}
    </Card>
    <div className="grid grid-cols-3 gap-1">{(["fact","message","formula"] as const).map(x=><button key={x} onClick={()=>setKind(x)} className={"rounded-xl px-2 py-2 text-xs font-bold "+(kind===x?"bg-navy text-white":"bg-mist text-ink")}>{x==="fact"?"Do You Know":x==="message"?"Banner":"Formula"}</button>)}</div>
    {kind==="formula"?<><label className="flex items-center gap-2 rounded-xl border border-clinic/30 bg-clinic/5 p-3 text-sm font-semibold"><input type="checkbox" checked={isMostImportant} onChange={e=>setIsMostImportant(e.target.checked)} className="size-4"/> Mark as a Most important formula</label><Field value={code} onChange={e=>setCode(e.target.value)} placeholder="FM-017" aria-label="Permanent formula ID"/><select className="w-full rounded-xl border border-line bg-card p-3" value={section} onChange={e=>setSection(e.target.value)}>{SECTIONS.map((s,i)=><option key={s} value={i+1}>Section {i+1}: {s}</option>)}</select><Field value={topic} onChange={e=>setTopic(e.target.value)} placeholder="Lesson topic"/><Field value={subtopic} onChange={e=>setSubtopic(e.target.value)} placeholder="Subtopic (optional)"/></>:null}
    {kind!=="message"?<Field value={title} onChange={e=>setTitle(e.target.value)} placeholder={kind==="fact"?"Do You Know? heading":"Formula name"} aria-label="Title"/>:<select className="w-full rounded-xl border border-line bg-card p-3" value={title} onChange={e=>setTitle(e.target.value)}><option value="">Motivation</option><option value="Notification">Notification</option></select>}
    {kind==="message"&&title==="Notification"?<><Field value={notificationTitle} onChange={e=>setNotificationTitle(e.target.value)} placeholder="Notification title" aria-label="Notification title"/><select className="w-full rounded-xl border border-line bg-card p-3" value={notificationCategory} onChange={e=>setNotificationCategory(e.target.value as typeof notificationCategory)} aria-label="Notification category"><option value="general">General</option><option value="competition">Competition</option><option value="ttt">TTT / Timetable</option><option value="assignments">Assignments</option><option value="family">Parent &amp; Family</option><option value="teacher">Teacher / Mentee</option><option value="multiplication">Multiplication</option><option value="learning">Learning</option><option value="research">Research</option><option value="other">Other / Unspecified</option></select><label className="flex items-center gap-2 rounded-xl border border-miss/30 bg-miss/5 p-3 text-sm font-semibold"><input type="checkbox" checked={notificationImportant} onChange={e=>setNotificationImportant(e.target.checked)} className="size-4"/> Mark this notification as IMPORTANT</label></>:null}
    <Area rows={3} value={body} onChange={e=>setBody(e.target.value)} placeholder={kind==="fact"?"Write a short knowledge fact…":kind==="formula"?"Enter the formula expression…":"Write the banner message…"}/>
    {kind!=="message"?<Area rows={2} value={explanation} onChange={e=>setExplanation(e.target.value)} placeholder="Explanation or worked note (optional)"/>:null}
    {kind==="message"?<Field type="number" value={duration} onChange={e=>setDuration(e.target.value)} placeholder="Display seconds (default 8)" aria-label="Display duration in seconds"/>:null}
    <Field value={roles} onChange={e=>setRoles(e.target.value)} placeholder="Audience roles: student,teacher,parent" aria-label="Audience roles"/>
    <Field value={levels} onChange={e=>setLevels(e.target.value)} placeholder="Academic levels: 1,2,3" aria-label="Academic levels"/>
    <select className="w-full rounded-xl border border-line bg-card p-3" value={schedule} onChange={e=>setSchedule(e.target.value)}><option value="anytime">Show anytime</option><option value="scheduled">Schedule for a date/time</option></select>
    {schedule==="scheduled"?<><label className="block text-xs font-semibold">Start date and time (Nigeria time)<Field type="datetime-local" value={starts} onChange={e=>setStarts(e.target.value)}/></label><label className="block text-xs font-semibold">End date and time (optional)<Field type="datetime-local" value={ends} onChange={e=>setEnds(e.target.value)}/></label></>:null}
    <Btn className="w-full" disabled={busy||!body.trim()} onClick={()=>void publish()}><Save className="size-4"/>{busy?"Publishing…":"Publish to Mathematics Clinic"}</Btn>
    {note?<p role="status" className="text-sm text-muted">{note}</p>:null}
    <Card><h3 className="font-bold">Published Do You Know items</h3>{facts.map(x=><div key={x.id} className="flex items-start gap-2 border-b border-line py-2"><p className="min-w-0 flex-1 text-sm">{x.body}</p><button disabled={busy} onClick={()=>void deactivate("mc_do_you_know_items",x.id)} aria-label="Remove knowledge item"><Trash2 className="size-4 text-muted"/></button></div>)}</Card>
    <Card><h3 className="font-bold">Banner motivations and notifications</h3>{messages.map(x=><div key={x.id} className="flex items-start gap-2 border-b border-line py-2"><div className="min-w-0 flex-1"><p className="text-sm font-semibold">{x.message}</p><p className="text-[10px] text-muted">{x.message_type} · {x.schedule_mode} · {x.display_seconds}s</p></div><button disabled={busy} onClick={()=>void deactivate("mc_motivational_messages",x.id)} aria-label="Remove banner message"><Trash2 className="size-4 text-muted"/></button></div>)}</Card>
    <Card><h3 className="font-bold">Formula library · {formulas.length} entries</h3>{formulas.map(x=><div key={x.id} className="flex items-start gap-2 border-b border-line py-2"><div className="min-w-0 flex-1"><p className="text-xs font-bold text-clinic">{x.id} · {x.topic}</p><p className="text-sm">{x.title}: {x.expression}</p></div><button disabled={busy} onClick={()=>void deactivate("mc_clinic_formulas",x.id)} aria-label="Remove formula"><Trash2 className="size-4 text-muted"/></button></div>)}</Card>
  </div>;
}
