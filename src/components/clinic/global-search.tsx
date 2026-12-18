import { useState } from "react";
import { Search, X } from "lucide-react";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";

type Result = { id:string; title:string; detail:string; kind:"Formula"|"Lesson"|"Question Bank" };

export function ClinicGlobalSearch({ onClose }: { onClose:()=>void }) {
  const setTab=useClinic((s)=>s.setTab);
  const push=useClinic((s)=>s.push);
  const [query,setQuery]=useState("");
  const [results,setResults]=useState<Result[]>([]);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const run=async()=>{
    const q=query.trim();
    if(!q||!supabase)return;
    setBusy(true);setMessage("");setResults([]);
    try{
      const pattern="%"+q.replace(/[%_,]/g," ").trim()+"%";
      const [formulaRows,lessonRows,bankRows]=await Promise.all([
        supabase.from("mc_clinic_formulas").select("id,title,topic,subtopic").eq("active",true).or("title.ilike."+pattern+",topic.ilike."+pattern+",subtopic.ilike."+pattern).limit(12),
        supabase.from("mc_lesson_topics").select("id,title,description").eq("is_published",true).ilike("title",pattern).limit(12),
        supabase.from("mc_question_bank").select("topic,subtopic").eq("status","approved").ilike("topic",pattern).limit(12)
      ]);
      if(formulaRows.error)throw formulaRows.error;
      if(lessonRows.error)throw lessonRows.error;
      const next:Result[]=[
        ...(formulaRows.data??[]).map((row:any)=>({id:String(row.id),title:String(row.title),detail:[row.topic,row.subtopic].filter(Boolean).join(" · "),kind:"Formula" as const})),
        ...(lessonRows.data??[]).map((row:any)=>({id:String(row.id),title:String(row.title),detail:String(row.description??"Lesson topic"),kind:"Lesson" as const})),
        ...Array.from(new Map((bankRows.data??[]).map((row:any)=>[String(row.topic),row])).values()).map((row:any)=>({id:String(row.topic),title:String(row.topic),detail:row.subtopic?String(row.subtopic):"Approved practice questions",kind:"Question Bank" as const}))
      ];
      setResults(next);
      if(!next.length)setMessage("No matching formulas, lessons, or approved Question Bank topics were found.");
    }catch(error){setMessage(error instanceof Error?error.message:"Search could not be completed. Please try again.");}
    finally{setBusy(false);}
  };
  const open=(item:Result)=>{
    if(item.kind==="Formula"){
      try{localStorage.setItem("mc-formula-target",item.id);}catch{/* Navigation still opens the formula library. */}
      setTab("formula");
    }else if(item.kind==="Lesson"){
      try{localStorage.setItem("mc-lesson-topic-target",item.id);}catch{/* Navigation still opens the lesson catalogue. */}
      setTab("lessons");
    }else{
      try{localStorage.setItem("mc-practice-search-topic",item.title);localStorage.setItem("mc-practice-open-tab","topic");}catch{/* Navigation still opens topic practice. */}
      setTab("home");
      push({name:"practice"});
    }
    onClose();
  };
  return <div className="fixed inset-0 z-[1000] flex items-start justify-center overflow-y-auto bg-black/65 p-3 pt-[8vh]" role="dialog" aria-modal="true" aria-label="Search Mathematics Clinic">
    <div className="w-full max-w-xl rounded-2xl border border-line bg-card p-4 text-ink shadow-2xl">
      <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-extrabold text-navy">Search Mathematics Clinic</h2><button type="button" onClick={onClose} aria-label="Close search" className="grid size-9 place-items-center rounded-full border border-line"><X className="size-4"/></button></div>
      <form className="mt-3 flex gap-2" onSubmit={(event)=>{event.preventDefault();void run();}}>
        <input autoFocus value={query} onChange={(event)=>setQuery(event.target.value)} placeholder="Search formula names or lesson topics…" className="min-h-12 min-w-0 flex-1 rounded-xl border border-line bg-paper px-3 text-sm" />
        <button type="submit" disabled={busy||!query.trim()} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-clinic px-4 text-sm font-bold text-white disabled:opacity-50"><Search className="size-4"/>{busy?"…":"Search"}</button>
      </form>
      <p className="mt-2 text-xs text-muted">Results are labelled Formula, Lesson, or Question Bank so you can open the right part of the app.</p>
      {message?<p role="status" className="mt-3 rounded-xl bg-mist p-3 text-sm">{message}</p>:null}
      <div className="mt-3 space-y-2">
        {results.map((item,index)=><button key={item.kind+item.id+index} type="button" onClick={()=>open(item)} className="w-full rounded-xl border border-line bg-paper p-3 text-left">
          <span className="inline-flex rounded-full bg-mist px-2 py-1 text-[10px] font-extrabold uppercase tracking-wide text-clinic">{item.kind}</span>
          <span className="mt-1 block text-sm font-bold text-navy">{item.title}</span>
          {item.detail?<span className="mt-0.5 block text-xs text-muted">{item.detail}</span>:null}
        </button>)}
      </div>
    </div>
  </div>;
}
