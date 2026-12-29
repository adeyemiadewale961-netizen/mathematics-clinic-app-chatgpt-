import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/auth/supabase-client";
import { Btn, Card } from "@/components/clinic/chrome";
import { purchaseCloudSolution, loadPurchasedVideoSolution, loadPurchasedWrittenSolution } from "@/lib/clinic/question-bank";

type BankQuestion = { id: string; level: number; topic: string; subtopic: string | null; additional_topics: string[] | null; prompt: string; options: string[]; exam_type: string | null; exam_year: string | null };
type QuestionLink = { id: string; question_id: string; is_classwork: boolean; sort_order: number };
type VideoSolution = { id: string; question_id: string; title: string; coin_cost: number };
type SolutionMeta = { written_solution_available: boolean; written_solution_coin_cost: number | null; video_solutions: VideoSolution[] };
const youtubeEmbedUrl = (value: string) => {
  const id = value.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([A-Za-z0-9_-]{11})/)?.[1];
  return id ? "https://www.youtube-nocookie.com/embed/" + id : value;
};

export function LessonQuestionBankLinks({ lessonUnitId, topicId = "", topicTitle = "", subtopicTitle = "", canEdit, canUnlockSolutions, onSelectedQuestionsChange }: {
  lessonUnitId: string; topicId?: string; topicTitle?: string; subtopicTitle?: string; canEdit: boolean; canUnlockSolutions: boolean; onSelectedQuestionsChange?: (prompts: string[]) => void;
}) {
  const [questions, setQuestions] = useState<BankQuestion[]>([]);
  const [bankTopicOptions, setBankTopicOptions] = useState<string[]>([]);
  const [questionTopicFilter, setQuestionTopicFilter] = useState(subtopicTitle || topicTitle);
  const [links, setLinks] = useState<QuestionLink[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [classwork, setClasswork] = useState<string[]>([]);
  const [solutionMeta, setSolutionMeta] = useState<Record<string,SolutionMeta>>({});
  const [unlockedVideos, setUnlockedVideos] = useState<Record<string,{id:string;title:string;video_url:string}>>({});
  const [unlockedWritten, setUnlockedWritten] = useState<Record<string,string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [aiQuestion,setAiQuestion]=useState<{level:number;prompt:string;options:string[];correct_answer:string;method:string;difficulty:string}|null>(null);
  const [aiQuestionBusy,setAiQuestionBusy]=useState(false);

  useEffect(() => {
    let active = true;
    if (!supabase) return;
    void (async () => {
      const [linkResult, questionResult] = await Promise.all([
        lessonUnitId ? supabase.from("mc_lesson_unit_questions").select("id,question_id,is_classwork,sort_order").eq("lesson_unit_id",lessonUnitId).order("sort_order") : Promise.resolve({data:[],error:null}),
        supabase.from("mc_question_bank").select("id,level,topic,subtopic,additional_topics,prompt,options,exam_type,exam_year").eq("status","approved").order("created_at",{ascending:false}).limit(1000),
      ]);
      if (linkResult.error) throw linkResult.error;
      if (questionResult.error) throw questionResult.error;
      if (!active) return;
      const linkedRows = (linkResult.data ?? []) as QuestionLink[];
      const linkedIds = new Set(linkedRows.map((row)=>row.question_id));
      const candidateRows = (questionResult.data ?? []) as BankQuestion[];
      const topicNames = new Set<string>();
      for (const question of candidateRows) {
        if (question.topic) topicNames.add(question.topic);
        if (question.subtopic) topicNames.add(question.subtopic);
        for (const extra of question.additional_topics ?? []) if (extra) topicNames.add(extra);
      }
      setBankTopicOptions([...topicNames].sort((a,b)=>a.localeCompare(b)));
      const linkedQuestions = candidateRows.filter((question)=>linkedIds.has(question.id));
      const solutionResult = canUnlockSolutions && !canEdit && linkedQuestions.length
        ? await supabase.functions.invoke("practice-session",{body:{action:"lesson_question_solutions",question_ids:linkedQuestions.map(question=>question.id)}})
        : {data:{solutions:[]},error:null};
      if (solutionResult.error) throw solutionResult.error;
      const meta = (solutionResult.data?.solutions ?? []) as Array<SolutionMeta & {question_id:string}>;
      setSolutionMeta(Object.fromEntries(meta.map((item)=>[item.question_id,item])));
      setQuestions(canEdit?candidateRows:linkedQuestions);
      setLinks(linkedRows);
      setSelected(linkedRows.map((row)=>row.question_id));
      setClasswork(linkedRows.filter((row)=>row.is_classwork).map((row)=>row.question_id));
    })().catch((cause)=>{ if(active) setError(cause instanceof Error ? cause.message : "Lesson questions could not be loaded."); });
    return ()=>{active=false;};
  },[lessonUnitId,topicTitle,canEdit,canUnlockSolutions]);

  useEffect(()=>{if(canEdit)setQuestionTopicFilter(subtopicTitle||topicTitle);},[subtopicTitle,topicTitle,canEdit]);
  useEffect(()=>{if(!onSelectedQuestionsChange)return;onSelectedQuestionsChange(questions.filter(q=>selected.includes(q.id)).map(q=>q.prompt));},[questions,selected,onSelectedQuestionsChange]);

  const visibleQuestions = useMemo(()=>questions.filter((question)=>{
    const scoped=(!topicTitle&&!subtopicTitle)||question.topic===topicTitle||question.subtopic===subtopicTitle||(question.additional_topics??[]).includes(topicTitle)||(question.additional_topics??[]).includes(subtopicTitle);
    const manualFilter=!questionTopicFilter||question.topic===questionTopicFilter||question.subtopic===questionTopicFilter||(question.additional_topics??[]).includes(questionTopicFilter);
    return canEdit?(scoped||manualFilter):links.some((link)=>link.question_id===question.id);
  }),[questions,links,canEdit,questionTopicFilter,topicTitle,subtopicTitle]);
  const generateAiQuestion=async()=>{
    if(!supabase)return;setAiQuestionBusy(true);setError("");setNotice("");setAiQuestion(null);
    try{
      let level=3;
      if(topicId){const {data:levelRows}=await supabase.from("mc_lesson_topic_levels").select("academic_level").eq("topic_id",topicId).order("academic_level").limit(1);if(levelRows?.[0]?.academic_level)level=Number(levelRows[0].academic_level);}
      const {data,error}=await supabase.functions.invoke("clinic-gemini",{body:{systemInstruction:"You are a careful Nigerian mathematics examiner. Generate one original, unambiguous multiple-choice mathematics question for the specified topic and subtopic. Calculate the answer exactly. Return only valid JSON with keys prompt, options (four strings), correct_answer (A, B, C or D), method, difficulty. No markdown fences.",prompt:"Create one original Level "+level+" Mathematics Clinic question. Topic: "+topicTitle+". Subtopic: "+subtopicTitle+". It must assess this subtopic directly, use clear age-appropriate language, have exactly four plausible options, exactly one correct answer, and a concise worked method. Return strict JSON only."}});
      if(error)throw error;if(data?.error)throw new Error(String(data.error));
      const raw=String(data?.text??"").trim().replace(/^\x60{3}(?:json)?/i,"").replace(/\x60{3}$/,"").trim();
      const parsed=JSON.parse(raw);
      if(typeof parsed.prompt!=="string"||!parsed.prompt.trim()||!Array.isArray(parsed.options)||parsed.options.length!==4||parsed.options.some((option:unknown)=>typeof option!=="string"||!option.trim())||!["A","B","C","D"].includes(String(parsed.correct_answer)))throw new Error("AI did not return a complete four-option question with a correct answer.");
      setAiQuestion({level,prompt:parsed.prompt.trim(),options:parsed.options.map((option:string)=>option.trim()),correct_answer:String(parsed.correct_answer),method:typeof parsed.method==="string"?parsed.method.trim():"",difficulty:typeof parsed.difficulty==="string"?parsed.difficulty:"medium"});
    }catch(e){setError(e instanceof Error?e.message:"AI could not generate a question for this subtopic.");}
    finally{setAiQuestionBusy(false);}
  };
  const addAiQuestionToLesson=async()=>{
    if(!supabase||!aiQuestion||!lessonUnitId)return;setAiQuestionBusy(true);setError("");setNotice("");
    try{
      const {data:created,error:createError}=await supabase.functions.invoke("question-bank",{body:{action:"create_question",question:{level:aiQuestion.level,topic:topicTitle,subtopic:subtopicTitle,prompt:aiQuestion.prompt,options:aiQuestion.options,correct_answer:aiQuestion.correct_answer,method:aiQuestion.method,difficulty:aiQuestion.difficulty,source_kind:"manual",tags:["ai_generated","lesson"]}}});
      if(createError)throw createError;if(created?.error)throw new Error(String(created.error));const questionId=String(created?.question?.id??"");if(!questionId)throw new Error("The AI question draft could not be created.");
      const {data:submitted,error:submitError}=await supabase.functions.invoke("question-bank",{body:{action:"submit_question",question_id:questionId}});if(submitError)throw submitError;if(submitted?.error)throw new Error(String(submitted.error));
      const {data:reviewed,error:reviewError}=await supabase.functions.invoke("question-bank",{body:{action:"review_question",question_id:questionId,decision:"approved",note:"AI-generated question reviewed and approved by the Global Director for this lesson."}});if(reviewError)throw reviewError;if(reviewed?.error)throw new Error(String(reviewed.error));
      const {data:auth}=await supabase.auth.getUser();if(!auth.user)throw new Error("Sign in again before attaching the generated question.");
      const {data:link,error:linkError}=await supabase.from("mc_lesson_unit_questions").insert({lesson_unit_id:lessonUnitId,question_id:questionId,is_classwork:false,sort_order:links.length+1,created_by:auth.user.id}).select("id,question_id,is_classwork,sort_order").single();if(linkError)throw linkError;
      const createdQuestion:BankQuestion={id:questionId,level:aiQuestion.level,topic:topicTitle,subtopic:subtopicTitle,additional_topics:[],prompt:aiQuestion.prompt,options:aiQuestion.options,exam_type:null,exam_year:null};
      setQuestions(current=>[createdQuestion,...current]);setSelected(current=>[...current,questionId]);setLinks(current=>[...current,link]);setAiQuestion(null);setNotice("AI-generated question was reviewed, approved and attached to this lesson.");
    }catch(e){setError(e instanceof Error?e.message:"The AI question could not be approved and attached.");}
    finally{setAiQuestionBusy(false);}
  };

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
    if (!supabase || !lessonUnitId) return;
    setBusy(true);setError("");setNotice("");
    try {
      const {data:auth}=await supabase.auth.getUser();
      if(!auth.user)throw new Error("Sign in again before linking questions.");
      const rows=selected.map((questionId,index)=>({
        lesson_unit_id:lessonUnitId,question_id:questionId,sort_order:index+1,
        is_classwork:classwork.includes(questionId),created_by:auth.user.id,
      }));
      if(rows.length){
        const {error}=await supabase.from("mc_lesson_unit_questions").upsert(rows,{onConflict:"lesson_unit_id,question_id"});
        if(error)throw error;
      }
      const removal=supabase.from("mc_lesson_unit_questions").delete().eq("lesson_unit_id",lessonUnitId);
      const {error:removeError}=selected.length
        ? await removal.not("question_id","in",`(${selected.join(",")})`)
        : await removal;
      if(removeError)throw removeError;
      const {data:updated,error:loadError}=await supabase.from("mc_lesson_unit_questions").select("id,question_id,is_classwork,sort_order").eq("lesson_unit_id",lessonUnitId).order("sort_order");
      if(loadError)throw loadError;
      setLinks((updated??[]) as QuestionLink[]);
      setNotice("Question Bank links saved. Classwork is available without a separate question unlock; written and video solutions keep their existing coin controls.");
    }catch(cause){setError(cause instanceof Error?cause.message:"Lesson questions could not be saved.");}
    finally{setBusy(false);}
  };

  if(!canEdit && !visibleQuestions.length)return null;
  return <section className="mt-3 rounded-xl border border-line p-3">
    <h5 className="font-semibold">{canEdit?"Attach Question Bank items":"Questions for this lesson"}</h5>
    <p className="mt-1 text-xs text-muted">{canEdit?"Questions are filtered to this lesson topic and subtopic first. Select approved items and mark free classwork; selected order is saved with the lesson.":"These questions come directly from the approved Question Bank."}</p>
    {canEdit?<select className="mt-2 min-h-10 w-full rounded-lg border border-line bg-card px-3 text-sm" value={questionTopicFilter} onChange={(event)=>setQuestionTopicFilter(event.target.value)}><option value="">All Question Bank topics</option>{bankTopicOptions.map((topic)=><option key={topic} value={topic}>{topic}</option>)}</select>:null}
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
      {!visibleQuestions.length?<div className="rounded-xl border border-dashed border-line p-3"><p className="text-sm text-muted">No approved Question Bank questions match this topic and subtopic yet.</p>{canEdit?<Btn className="mt-2" tone="ghost" disabled={aiQuestionBusy} onClick={()=>void generateAiQuestion()}>{aiQuestionBusy?"Generating question…":"Generate a question with AI"}</Btn>:null}</div>:null}
    </div>
    {aiQuestion?<div className="mt-3 rounded-xl border border-clinic p-3"><p className="text-xs font-semibold text-clinic">AI-GENERATED QUESTION · REVIEW BEFORE ADDING</p><p className="mt-2 text-sm font-semibold">{aiQuestion.prompt}</p><ul className="mt-2 space-y-1 text-sm">{aiQuestion.options.map((option,index)=><li key={index}>{String.fromCharCode(65+index)}. {option}</li>)}</ul><p className="mt-2 text-xs text-muted">Proposed answer: {aiQuestion.correct_answer} · {aiQuestion.method}</p><div className="mt-3 flex flex-wrap gap-2"><Btn disabled={aiQuestionBusy} onClick={()=>void addAiQuestionToLesson()}>Approve and add to this lesson</Btn><Btn tone="ghost" disabled={aiQuestionBusy} onClick={()=>setAiQuestion(null)}>Discard</Btn></div></div>:null}
    {canEdit?<Btn className="mt-3" disabled={busy||!lessonUnitId} onClick={()=>void save()}>{lessonUnitId?"Save selected questions":"Save the lesson first to attach questions"}</Btn>:null}
  </section>;
}
