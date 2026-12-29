import { useCallback, useEffect, useMemo, useState } from "react";
import { Search, X, ArrowUpRight } from "lucide-react";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";
import { FEATURES, TABS, type TabId } from "@/lib/clinic/types";

type Kind = "App page" | "App feature" | "Formula" | "Lesson topic" | "Lesson subtopic" | "Lesson video" | "Practice question" | "Assignment" | "Research";
type Result = { id:string; title:string; detail:string; kind:Kind; tab:TabId; target?:string; targetType?:"formula"|"lesson"|"practice"; score:number };
const normalise=(value:unknown)=>String(value??"").toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim();
const scoreText=(value:string,q:string)=>{
 const hay=normalise(value),needle=normalise(q);
 if(!needle||!hay)return 0;
 if(hay===needle)return 100;
 if(hay.startsWith(needle))return 90;
 if(hay.split(" ").some(word=>word.startsWith(needle)))return 82;
 const at=hay.indexOf(needle);return at>=0?70-Math.min(at,25):0;
};
const safePattern=(q:string)=>"%"+q.replace(/[%_,()]/g," ").trim()+"%";
const featureTab=(id:string,group:string):TabId=>{
 const nav=id.startsWith("nav.")?id.slice(4):"";
 if(TABS.some(tab=>tab.id===nav))return nav as TabId;
 if(group==="Learning")return "lessons";
 if(group==="Competitions")return "competitions";
 if(group==="Assignments")return "assignments";
 if(group==="Math Room")return "chat";
 if(group==="Care")return "counselor";
 if(group==="Sponsorship")return "sponsor";
 if(group==="Desk")return "more";
 if(group==="Roles")return "home";
 return "home";
};

export function ClinicGlobalSearch({ onClose }: { onClose:()=>void }) {
  const setTab=useClinic((s)=>s.setTab);
  const push=useClinic((s)=>s.push);
  const localTopics=useClinic((s)=>s.lessonTopics);
  const localQuestions=useClinic((s)=>s.questions);
  const assignments=useClinic((s)=>s.assignments);
  const research=useClinic((s)=>s.research);
  const [query,setQuery]=useState("");
  const [results,setResults]=useState<Result[]>([]);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("Start typing to search across Mathematics Clinic.");
  const [selectedIndex,setSelectedIndex]=useState(0);

  const search=useCallback(async(q:string,isCurrent:()=>boolean)=>{
    if(!q.trim()){setResults([]);setMessage("Start typing to search across Mathematics Clinic.");setBusy(false);return;}
    setBusy(true);setMessage("");
    const found:Result[]=[];
    const add=(item:Omit<Result,"score">,haystack:string)=>{
      const score=scoreText(haystack,q);
      if(score>0)found.push({...item,score});
    };
    for(const tab of TABS)add({id:"tab:"+tab.id,title:tab.label,detail:"Open this section of the app",kind:"App page",tab:tab.id},tab.label+" "+tab.id);
    for(const feature of FEATURES)add({id:"feature:"+feature.id,title:feature.label,detail:feature.group+" · app feature",kind:"App feature",tab:featureTab(feature.id,feature.group)},feature.label+" "+feature.group+" "+feature.id);

    for(const topic of localTopics){
      add({id:"local-topic:"+topic.id,title:topic.name,detail:"Lesson topic · Level "+topic.level,kind:"Lesson topic",tab:"lessons",target:"legacy:"+topic.id,targetType:"lesson"},topic.name+" "+topic.acronym);
      for(const sub of topic.subs)add({id:"local-sub:"+sub.id,title:sub.name,detail:topic.name+" · Level "+topic.level,kind:"Lesson subtopic",tab:"lessons",target:"legacy:"+topic.id+"|"+sub.id,targetType:"lesson"},sub.name+" "+sub.acronym+" "+topic.name);
    }
    for(const question of localQuestions){
      add({id:"question:"+question.id,title:question.prompt,detail:question.topic+(question.subtopic?" · "+question.subtopic:"")+" · Level "+question.level,kind:"Practice question",tab:"home",target:question.topic,targetType:"practice"},question.topic+" "+(question.subtopic??"")+" "+question.prompt+" "+question.explanation);
    }
    for(const item of assignments)add({id:"assignment:"+item.id,title:item.title,detail:"Assignment · "+item.due,kind:"Assignment",tab:"assignments"},item.title+" "+item.prompt);
    for(const item of research)add({id:"research:"+item.id,title:item.title,detail:"Research project",kind:"Research",tab:"research"},item.title+" "+item.questions.map(x=>x.prompt).join(" "));

    if(supabase&&navigator.onLine){
      const pattern=safePattern(q);
      const [formulaRows,lessonRows,bankRows,videoRows]=await Promise.all([
        supabase.from("mc_clinic_formulas").select("id,title,topic,subtopic,expression,explanation").eq("active",true).or("title.ilike."+pattern+",topic.ilike."+pattern+",subtopic.ilike."+pattern+",expression.ilike."+pattern+",explanation.ilike."+pattern).limit(60),
        supabase.from("mc_lesson_topics").select("id,title,parent_topic_id,description").eq("is_published",true).or("title.ilike."+pattern+",description.ilike."+pattern).limit(80),
        supabase.from("mc_question_bank").select("topic,subtopic").eq("status","approved").or("topic.ilike."+pattern+",subtopic.ilike."+pattern).limit(60),
        supabase.from("mc_lesson_videos").select("id,title").eq("is_published",true).ilike("title",pattern).limit(30)
      ]);
      if(!isCurrent())return;
      if(!formulaRows.error)for(const row of formulaRows.data??[])add({id:"formula:"+row.id,title:row.title,detail:[row.topic,row.subtopic,row.expression].filter(Boolean).join(" · "),kind:"Formula",tab:"formula",target:String(row.id),targetType:"formula"},[row.title,row.topic,row.subtopic,row.expression,row.explanation].join(" "));
      const topics=lessonRows.error?[]:lessonRows.data??[];
      const byId=new Map(topics.map(row=>[row.id,row]));
      for(const row of topics){
        const parent=row.parent_topic_id?byId.get(row.parent_topic_id):null;
        const isSub=Boolean(row.parent_topic_id);
        add({id:"lesson:"+row.id,title:row.title,detail:isSub?(parent?.title??"Lesson subtopic"):"Published lesson topic",kind:isSub?"Lesson subtopic":"Lesson topic",tab:"lessons",target:row.id,targetType:"lesson"},row.title+" "+row.description+" "+(parent?.title??""));
      }
      if(!bankRows.error)for(const row of bankRows.data??[])add({id:"bank:"+row.topic+":"+row.subtopic,title:row.subtopic||row.topic,detail:row.subtopic?row.topic+" · Approved question bank":"Approved question bank topic",kind:row.subtopic?"Lesson subtopic":"Practice question",tab:"home",target:row.topic,targetType:"practice"},row.topic+" "+row.subtopic);
      if(!videoRows.error)for(const row of videoRows.data??[])add({id:"video:"+row.id,title:row.title,detail:"Published lesson video",kind:"Lesson video",tab:"lessons"},row.title);
    }
    if(!isCurrent())return;
    const unique=new Map<string,Result>();
    for(const item of found){const key=item.kind+":"+item.title+":"+item.target;if(!unique.has(key)||unique.get(key)!.score<item.score)unique.set(key,item);}
    const next=[...unique.values()].sort((a,b)=>b.score-a.score||a.kind.localeCompare(b.kind)||a.title.localeCompare(b.title)).slice(0,100);
    setResults(next);setSelectedIndex(0);
    setMessage(next.length?next.length+" matching app destinations and learning resources.":"No matches yet. Try a shorter word or the first few letters.");
    setBusy(false);
  },[localTopics,localQuestions,assignments,research]);

  useEffect(()=>{
    let active=true;
    const timer=window.setTimeout(()=>{void search(query,()=>active);},180);
    return()=>{active=false;window.clearTimeout(timer);};
  },[query,search]);

  const open=(item:Result)=>{
    if(item.targetType==="formula"&&item.target){try{localStorage.setItem("mc-formula-target",item.target);}catch{/* Continue to Formula Library. */}}
    if(item.targetType==="lesson"&&item.target){
      try{
        if(item.target.startsWith("legacy:"))localStorage.setItem("mc-legacy-lesson-target",item.target.slice(7));
        else localStorage.setItem("mc-lesson-topic-target",item.target);
      }catch{/* Continue to Lessons. */}
    }
    if(item.targetType==="practice"&&item.target){
      try{localStorage.setItem("mc-practice-search-topic",item.target);localStorage.setItem("mc-practice-open-tab","topic");}catch{/* Continue to Practice. */}
      setTab("home");push({name:"practice"});onClose();return;
    }
    setTab(item.tab);
    onClose();
  };
  const grouped=useMemo(()=>results,[results]);
  return <div className="fixed inset-0 z-[1000] flex items-start justify-center overflow-y-auto bg-black/65 p-3 pt-[5vh]" role="dialog" aria-modal="true" aria-label="Search Mathematics Clinic">
    <div className="w-full max-w-xl rounded-2xl border border-line bg-card p-4 text-ink shadow-2xl">
      <div className="flex items-center justify-between gap-3"><div><h2 className="text-lg font-extrabold text-navy">Search Mathematics Clinic</h2><p className="mt-0.5 text-xs text-muted">Search the app like an index or glossary.</p></div><button type="button" onClick={onClose} aria-label="Close search" className="grid size-9 place-items-center rounded-full border border-line"><X className="size-4"/></button></div>
      <form className="mt-3 flex gap-2" onSubmit={(event)=>{event.preventDefault();if(grouped[selectedIndex])open(grouped[selectedIndex]);}}>
        <input autoFocus value={query} onChange={(event)=>setQuery(event.target.value)} onKeyDown={(event)=>{if(event.key==="ArrowDown"){event.preventDefault();setSelectedIndex(i=>Math.min(i+1,Math.max(0,grouped.length-1)));}if(event.key==="ArrowUp"){event.preventDefault();setSelectedIndex(i=>Math.max(0,i-1));}}} placeholder="Type any word, e.g. QUAD, TTT, Research…" className="min-h-12 min-w-0 flex-1 rounded-xl border border-line bg-paper px-3 text-sm" />
        <button type="submit" disabled={!grouped.length} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-clinic px-4 text-sm font-bold text-white disabled:opacity-50"><Search className="size-4"/>Open</button>
      </form>
      <p className="mt-2 text-xs text-muted">{busy?"Searching all indexed content…":message}</p>
      <div className="mt-3 max-h-[65vh] space-y-2 overflow-y-auto">
        {grouped.map((item,index)=><button key={item.id} type="button" onClick={()=>open(item)} className={"w-full rounded-xl border p-3 text-left transition-colors "+(selectedIndex===index?"border-clinic bg-clinic/10":"border-line bg-paper")}>
          <span className="inline-flex rounded-full bg-mist px-2 py-1 text-[10px] font-extrabold uppercase tracking-wide text-clinic">{item.kind}</span>
          <span className="mt-1 flex items-center justify-between gap-2 text-sm font-bold text-navy"><span>{item.title}</span><ArrowUpRight className="size-4 shrink-0"/></span>
          {item.detail?<span className="mt-0.5 block text-xs text-muted">{item.detail}</span>:null}
        </button>)}
      </div>
    </div>
  </div>;
}
