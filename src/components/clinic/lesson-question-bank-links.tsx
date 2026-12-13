import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/auth/supabase-client";
import { Btn, Card } from "@/components/clinic/chrome";
import { purchaseCloudSolution, loadPurchasedVideoSolution, loadPurchasedWrittenSolution } from "@/lib/clinic/question-bank";

type BankQuestion = { id: string; level: number; topic: string; subtopic: string | null; prompt: string; options: string[]; exam_type: string | null; exam_year: string | null };
type QuestionLink = { id: string; question_id: string; is_classwork: boolean; sort_order: number };
type VideoSolution = { id: string; question_id: string; title: string; coin_cost: number };
type SolutionMeta = { written_solution_available: boolean; written_solution_coin_cost: number | null; video_solutions: VideoSolution[] };
const youtubeEmbedUrl = (value: string) => {
  const id = value.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([A-Za-z0-9_-]{11})/)?.[1];
  return id ? "https://www.youtube-nocookie.com/embed/" + id : value;
};

export function LessonQuestionBankLinks({ topicId, topicTitle, lessonUnitId, canEdit, canUnlockSolutions }: {
  topicId: string; topicTitle: string; lessonUnitId: string; canEdit: boolean; canUnlockSolutions: boolean;
}) {
  const [questions, setQuestions] = useState<BankQuestion[]>([]);
  const [links, setLinks] = useState<QuestionLink[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [classwork, setClasswork] = useState<string[]>([]);
  const [solutionMeta, setSolutionMeta] = useState<Record<string,SolutionMeta>>({});
  const [unlockedVideos, setUnlockedVideos] = useState<Record<string,{id:string;title:string;video_url:string}>>({});
  const [unlockedWritten, setUnlockedWritten] = useState<Record<string,string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    if (!supabase || !lessonUnitId) return;
    void (async () => {
      const [topicResult, linkResult] = await Promise.all([
        supabase.from("mc_lesson_topics").select("id,title,parent_topic_id").eq("id",topicId).maybeSingle(),
        supabase.from("mc_lesson_unit_questions").select("id,question_id,is_classwork,sort_order").eq("lesson_unit_id",lessonUnitId).order("sort_order"),
      ]);
      if (topicResult.error) throw topicResult.error;
      if (linkResult.error) throw linkResult.error;
      const parentId = topicResult.data?.parent_topic_id;
      let parentTitle = "";
      if (parentId) {
        const parent = await supabase.from("mc_lesson_topics").select("title").eq("id",parentId).maybeSingle();
        if (parent.error) throw parent.error;
        parentTitle = parent.data?.title ?? "";
      }
      const questionResult = await supabase.from("mc_question_bank")
        .select("id,level,topic,subtopic,prompt,options,exam_type,exam_year")
        .eq("status","approved").order("created_at",{ascending:false}).limit(1000);
      if (questionResult.error) throw questionResult.error;
      if (!active) return;
      const linkedRows = (linkResult.data ?? []) as QuestionLink[];
      const linkedIds = new Set(linkedRows.map((row)=>row.question_id));
      const candidateRows = (questionResult.data ?? []) as BankQuestion[];
      const filtered = canEdit
        ? candidateRows.filter((question) => {
            const primary = question.topic.trim().toLocaleUpperCase();
            const secondary = (question.subtopic ?? "").trim().toLocaleUpperCase();
            const title = topicTitle.trim().toLocaleUpperCase();
            const parent = parentTitle.trim().toLocaleUpperCase();
            return primary === title || secondary === title;
          })
        : candidateRows.filter((question)=>linkedIds.has(question.id));
      const visibleIds = canEdit ? filtered.map((question)=>question.id) : [...linkedIds];
      const solutionResult = canUnlockSolutions && !canEdit && visibleIds.length
        ? await supabase.functions.invoke("practice-session",{body:{action:"lesson_question_solutions",question_ids:visibleIds}})
        : {data:{solutions:[]},error:null};
      if (solutionResult.error) throw solutionResult.error;
      const meta = (solutionResult.data?.solutions ?? []) as Array<SolutionMeta & {question_id:string}>;
      setSolutionMeta(Object.fromEntries(meta.map((item)=>[item.question_id,item])));
      setQuestions(filtered);
      setLinks(linkedRows);
      setSelected(linkedRows.map((row)=>row.question_id));
      setClasswork(linkedRows.filter((row)=>row.is_classwork).map((row)=>row.question_id));
    })().catch((cause)=>{ if(active) setError(cause instanceof Error ? cause.message : "Lesson questions could not be loaded."); });
    return ()=>{active=false;};
  },[topicId,topicTitle,lessonUnitId,canEdit,canUnlockSolutions]);

  const visibleQuestions = useMemo(()=>questions.filter((question)=>canEdit || links.some((link)=>link.question_id===question.id)),[questions,links,canEdit]);
  const unlockWritten = async (questionId: string) => {
    setBusy(true);setError("");setNotice("");
    try {
      await purchaseCloudSolution({question_id:questionId,access_kind:"written"});
      const written = await loadPurchasedWrittenSolution(questionId);
      setUnlockedWritten((current)=>({...current,[questionId]:written}));
      setNotice("Written solution unlocked using the coin wallet.");
    } catch(cause) { setError(cause instanceof Error ? cause.message : "Written solution could not be unlocked."); }
    finally { setBusy(false); }
  };

  const unlockVideo = async (video: VideoSolution) => {
    setBusy(true);setError("");setNotice("");
    try {
      await purchaseCloudSolution({question_id:video.question_id,access_kind:"video",video_solution_id:video.id});
      const unlocked = await loadPurchasedVideoSolution(video.id);
      setUnlockedVideos((current)=>({...current,[video.id]:unlocked}));
      setNotice("Video solution unlocked using the coin wallet.");
    } catch(cause) { setError(cause instanceof Error ? cause.message : "Video solution could not be unlocked."); }
    finally { setBusy(false); }
  };

  const save = async () => {
    if (!supabase || !lessonUnitId || !selected.length) return;
    setBusy(true);setError("");setNotice("");
    try {
      const {data:auth}=await supabase.auth.getUser();
      if(!auth.user)throw new Error("Sign in again before linking questions.");
      const rows=selected.map((questionId,index)=>({
        lesson_unit_id:lessonUnitId,question_id:questionId,sort_order:index+1,
        is_classwork:classwork.includes(questionId),created_by:auth.user.id,
      }));
      const {error}=await supabase.from("mc_lesson_unit_questions").upsert(rows,{onConflict:"lesson_unit_id,question_id"});
      if(error)throw error;
      const {data:updated,error:loadError}=await supabase.from("mc_lesson_unit_questions").select("id,question_id,is_classwork,sort_order").eq("lesson_unit_id",lessonUnitId).order("sort_order");
      if(loadError)throw loadError;
      setLinks((updated??[]) as QuestionLink[]);
      setNotice("Question Bank links saved. Classwork is available without a separate question unlock; written and video solutions keep their existing coin controls.");
    }catch(cause){setError(cause instanceof Error?cause.message:"Lesson questions could not be saved.");}
    finally{setBusy(false);}
  };

  if(!lessonUnitId)return null;
  if(!canEdit && !visibleQuestions.length)return null;
  return <section className="mt-3 rounded-xl border border-line p-3">
    <h5 className="font-semibold">{canEdit?"Attach Question Bank items":"Questions for this lesson"}</h5>
    <p className="mt-1 text-xs text-muted">{canEdit?"Select approved questions from this topic. Mark any that should be free classwork. Add the question's YouTube solution separately in its Question Bank record.":"These questions come directly from the approved Question Bank."}</p>
    {error?<p role="alert" className="mt-2 text-sm text-miss">{error}</p>:null}
    {notice?<p role="status" className="mt-2 text-xs text-clinic">{notice}</p>:null}
    <div className="mt-2 space-y-3">
      {visibleQuestions.map((question)=>{
        const link=links.find((row)=>row.question_id===question.id);
        return <div key={question.id} className="border-b border-line pb-3 last:border-0">
          {canEdit?<label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={selected.includes(question.id)} onChange={(event)=>setSelected((current)=>event.target.checked?[...current,question.id]:current.filter((id)=>id!==question.id))}/><span><b>Level {question.level} · {question.topic}{question.subtopic?" / "+question.subtopic:""}</b><span className="mt-1 block">{question.prompt}</span><span className="mt-1 block text-xs text-muted">{[question.exam_type,question.exam_year].filter(Boolean).join(" · ")||"Question Bank"}</span></span></label>:<div>
            <p className="text-xs font-semibold text-clinic">{link?.is_classwork?"CLASSWORK · UNLOCKED":"LESSON QUESTION"}</p>
            <p className="mt-1 text-sm font-semibold">{question.prompt}</p>
            <ul className="mt-2 space-y-1 text-sm">{question.options.map((option,index)=><li key={index}>{String.fromCharCode(65+index)}. {option}</li>)}</ul>
            <p className="mt-2 text-xs text-muted">Solutions are separately controlled through the Question Bank coin-unlock settings.</p>
            {solutionMeta[question.id]?.written_solution_available ? <div className="mt-2">
              {unlockedWritten[question.id] ? <details className="rounded-lg bg-mist p-3" open><summary className="cursor-pointer text-sm font-semibold">Written solution</summary><p className="mt-2 whitespace-pre-wrap text-sm">{unlockedWritten[question.id]}</p></details>
                : <Btn className="w-full" disabled={busy} onClick={()=>void unlockWritten(question.id)}>Unlock written solution · {solutionMeta[question.id].written_solution_coin_cost ?? 0} coins</Btn>}
            </div> : null}
            {(solutionMeta[question.id]?.video_solutions ?? []).map((video)=><div key={video.id} className="mt-2">
              {unlockedVideos[video.id] ? <div className="aspect-video overflow-hidden rounded-lg bg-black"><iframe className="h-full w-full" src={youtubeEmbedUrl(unlockedVideos[video.id].video_url)} title={unlockedVideos[video.id].title} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen/></div>
                : <Btn className="w-full" disabled={busy} onClick={()=>void unlockVideo(video)}>Unlock video solution · {video.coin_cost} coins</Btn>}
            </div>)}
          </div>}
          {canEdit&&selected.includes(question.id)?<label className="ml-6 mt-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={classwork.includes(question.id)} onChange={(event)=>setClasswork((current)=>event.target.checked?[...current,question.id]:current.filter((id)=>id!==question.id))}/> Set as free classwork</label>:null}
        </div>;
      })}
      {!visibleQuestions.length?<p className="text-sm text-muted">No approved Question Bank questions match this topic yet.</p>:null}
    </div>
    {canEdit?<Btn className="mt-3" disabled={busy||!selected.length} onClick={()=>void save()}>Save questions in this lesson</Btn>:null}
  </section>;
}
