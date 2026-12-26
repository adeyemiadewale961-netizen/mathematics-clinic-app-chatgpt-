import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/auth/supabase-client";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { LessonQuestionBankLinks } from "@/components/clinic/lesson-question-bank-links";

type Topic={id:string;title:string;parent_topic_id:string|null;sort_order:number};
type Unit={id:string;topic_id:string;unit_type:"introduction"|"lesson";lesson_number:number|null;title:string;youtube_video_id:string|null;video_url:string|null;classwork_title:string;classwork_content:string;sort_order:number;is_published:boolean};

export function LessonUnitPlanner(){
  const [topics,setTopics]=useState<Topic[]>([]);
  const [topicId,setTopicId]=useState("");
  const [units,setUnits]=useState<Unit[]>([]);
  const [unitType,setUnitType]=useState<"introduction"|"lesson">("introduction");
  const [title,setTitle]=useState("Introduction");
  const [classworkTitle,setClassworkTitle]=useState("Classwork");
  const [classworkContent,setClassworkContent]=useState("");
  const [editing,setEditing]=useState<string|null>(null);
  const [showEditor,setShowEditor]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");

  const refreshTopics=useCallback(async()=>{
    if(!supabase)return;
    const {data,error}=await supabase.from("mc_lesson_topics").select("id,title,parent_topic_id,sort_order").order("sort_order").order("title");
    if(error)throw error;
    const rows=(data??[]) as Topic[];setTopics(rows);
    if(!topicId&&rows.length){const leaves=rows.filter(row=>!rows.some(child=>child.parent_topic_id===row.id));setTopicId((leaves[0]??rows[0]).id);}
  },[topicId]);
  const refreshUnits=useCallback(async()=>{
    if(!supabase||!topicId){setUnits([]);return;}
    const {data,error}=await supabase.from("mc_lesson_units").select("id,topic_id,unit_type,lesson_number,title,youtube_video_id,video_url,classwork_title,classwork_content,sort_order,is_published").eq("topic_id",topicId).order("sort_order").order("lesson_number");
    if(error)throw error;setUnits((data??[]) as Unit[]);
  },[topicId]);
  useEffect(()=>{void refreshTopics().catch(e=>setError(e.message||"Topics could not be loaded."));},[refreshTopics]);
  useEffect(()=>{void refreshUnits().catch(e=>setError(e.message||"Lesson units could not be loaded."));},[refreshUnits]);

  const topicLabels=useMemo(()=>topics.map(topic=>{
    const parts=[topic.title];let parent=topics.find(item=>item.id===topic.parent_topic_id);let guard=0;
    while(parent&&guard++<8){parts.unshift(parent.title);parent=topics.find(item=>item.id===parent!.parent_topic_id);}
    return {id:topic.id,label:parts.join(" › ")};
  }).sort((a,b)=>a.label.localeCompare(b.label)),[topics]);
  const intro=units.find(unit=>unit.unit_type==="introduction");
  const lessons=units.filter(unit=>unit.unit_type==="lesson").sort((a,b)=>(a.lesson_number??0)-(b.lesson_number??0));
  const nextLessonNumber=(lessons.reduce((max,unit)=>Math.max(max,unit.lesson_number??0),0)+1);

  const startNew=(type:"introduction"|"lesson")=>{
    setEditing(null);setShowEditor(true);setUnitType(type);setTitle(type==="introduction"?"Introduction":"Lesson "+nextLessonNumber);
    setClassworkTitle("Classwork");setClassworkContent("");setError("");setNotice("");
  };
  const edit=(unit:Unit)=>{
    setEditing(unit.id);setShowEditor(true);setUnitType(unit.unit_type);setTitle(unit.title);setClassworkTitle(unit.classwork_title);setClassworkContent(unit.classwork_content);setError("");setNotice("");
  };
  const save=async()=>{
    if(!supabase||!topicId)return;setBusy(true);setError("");setNotice("");
    try{
      const {data:auth}=await supabase.auth.getUser();if(!auth.user)throw new Error("Sign in again before saving the lesson plan.");
      if(!title.trim())throw new Error("Enter a title for this lesson unit.");
      const existing=editing?units.find(unit=>unit.id===editing):unitType==="introduction"?intro:lessons.find(unit=>unit.lesson_number===nextLessonNumber);
      const payload={topic_id:topicId,unit_type:unitType,lesson_number:unitType==="lesson"?(existing?.lesson_number??nextLessonNumber):null,title:title.trim(),classwork_title:classworkTitle.trim()||"Classwork",classwork_content:classworkContent.trim(),sort_order:unitType==="introduction"?0:((existing?.lesson_number??nextLessonNumber)*100),created_by:auth.user.id};
      if(existing){const {error}=await supabase.from("mc_lesson_units").update(payload).eq("id",existing.id);if(error)throw error;setNotice("Lesson details updated.");}
      else{const {error}=await supabase.from("mc_lesson_units").insert(payload);if(error)throw error;setNotice("Lesson unit created. You can now attach several Question Bank questions below.");}
      await refreshUnits();setEditing(null);setShowEditor(false);
    }catch(cause){setError(cause instanceof Error?cause.message:"Lesson unit could not be saved.");}
    finally{setBusy(false);}
  };
  const togglePublished=async(unit:Unit)=>{
    if(!supabase)return;setBusy(true);setError("");setNotice("");
    try{const {error}=await supabase.from("mc_lesson_units").update({is_published:!unit.is_published}).eq("id",unit.id);if(error)throw error;await refreshUnits();setNotice(unit.is_published?"Lesson moved to draft.":"Lesson published.");}
    catch(cause){setError(cause instanceof Error?cause.message:"Publication status could not be changed.");}
    finally{setBusy(false);}
  };
  const current=editing?units.find(unit=>unit.id===editing):null;
  return <Card>
    <h4 className="font-semibold">Plan lessons before recording</h4>
    <p className="mt-1 text-xs text-muted">Choose a topic or subtopic, prepare its Introduction and Lesson 1, Lesson 2, and attach every question you intend to solve before opening OBS.</p>
    <label className="mt-3 block text-xs font-semibold">Curriculum topic / subtopic</label>
    <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={topicId} onChange={e=>{setTopicId(e.target.value);setEditing(null);}}>{topicLabels.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select>
    <div className="mt-3 flex flex-wrap gap-2">
      <Btn tone="paper" disabled={busy||!!intro} onClick={()=>startNew("introduction")}>{intro?"Introduction already exists":"Add Introduction"}</Btn>
      <Btn disabled={busy} onClick={()=>startNew("lesson")}>Add Lesson {nextLessonNumber}</Btn>
    </div>
    {showEditor?<div className="mt-3 space-y-2 rounded-xl border border-line p-3">
      <p className="text-sm font-semibold">{editing?"Edit lesson unit":unitType==="introduction"?"New Introduction":"New Lesson "+nextLessonNumber}</p>
      <label className="block text-xs font-semibold">Unit title<Field value={title} onChange={e=>setTitle(e.target.value)}/></label>
      <label className="block text-xs font-semibold">Classwork heading<Field value={classworkTitle} onChange={e=>setClassworkTitle(e.target.value)}/></label>
      <label className="block text-xs font-semibold">Classwork instructions / content<Area value={classworkContent} onChange={e=>setClassworkContent(e.target.value)} placeholder="Add the classwork students should attempt after the lesson."/></label>
      <div className="flex gap-2"><Btn disabled={busy} onClick={()=>void save()}>{busy?"Saving…":"Save lesson details"}</Btn><Btn tone="ghost" disabled={busy} onClick={()=>{setEditing(null);setShowEditor(false);}}>Cancel</Btn></div>
    </div>:null}
    <div className="mt-4 space-y-3">
      {intro?<div className="rounded-xl border border-line p-3"><div className="flex items-start justify-between gap-2"><div><p className="font-semibold">Introduction</p><p className="text-xs text-muted">{intro.title} · {intro.is_published?"Published":"Draft"}</p></div><div className="flex gap-1"><Btn tone="ghost" onClick={()=>edit(intro)}>Edit</Btn><Btn tone="paper" disabled={busy} onClick={()=>void togglePublished(intro)}>{intro.is_published?"Unpublish":"Publish"}</Btn></div></div><LessonQuestionBankLinks key={intro.id} lessonUnitId={intro.id} topicTitle={topics.find(t=>t.id===topicId)?.title??""} canEdit canUnlockSolutions={false}/></div>:null}
      {lessons.map(unit=><div key={unit.id} className="rounded-xl border border-line p-3"><div className="flex items-start justify-between gap-2"><div><p className="font-semibold">Lesson {unit.lesson_number}</p><p className="text-xs text-muted">{unit.title} · {unit.is_published?"Published":"Draft"}</p></div><div className="flex gap-1"><Btn tone="ghost" onClick={()=>edit(unit)}>Edit</Btn><Btn tone="paper" disabled={busy} onClick={()=>void togglePublished(unit)}>{unit.is_published?"Unpublish":"Publish"}</Btn></div></div><LessonQuestionBankLinks key={unit.id} lessonUnitId={unit.id} topicTitle={topics.find(t=>t.id===topicId)?.title??""} canEdit canUnlockSolutions={false}/></div>)}
      {!intro&&!lessons.length?<p className="text-sm text-muted">No lesson units have been prepared for this topic yet. Add an Introduction or Lesson 1 above.</p>:null}
    </div>
    {error?<p role="alert" className="mt-3 text-sm text-miss">{error}</p>:null}
    {notice?<p role="status" className="mt-3 text-xs text-clinic">{notice}</p>:null}
  </Card>;
}
