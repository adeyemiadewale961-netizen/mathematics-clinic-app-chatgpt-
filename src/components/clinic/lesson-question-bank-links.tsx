import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/auth/supabase-client";
import { Btn, Card, Field } from "@/components/clinic/chrome";

type Topic = { id: string; title: string; parent_topic_id: string | null };
type Unit = { id: string; title: string; unit_type: "introduction" | "lesson"; lesson_number: number | null; is_published: boolean };
type BankQuestion = { id: string; level: number; topic: string; subtopic: string | null; prompt: string; options: string[]; exam_type: string | null; exam_year: string | null; status: string };

export function LessonQuestionBankLinks() {
  const [topics, setTopics] = useState<Topic[]>([]);
  const [topicId, setTopicId] = useState("");
  const [units, setUnits] = useState<Unit[]>([]);
  const [unitId, setUnitId] = useState("");
  const [questions, setQuestions] = useState<BankQuestion[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [classwork, setClasswork] = useState<string[]>([]);
  const [unitTitle, setUnitTitle] = useState("");
  const [lessonNumber, setLessonNumber] = useState("1");
  const [unitType, setUnitType] = useState<"introduction" | "lesson">("lesson");
  const [published, setPublished] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (!supabase) return;
    void Promise.all([
      supabase.from("mc_lesson_topics").select("id,title,parent_topic_id").order("sort_order"),
      supabase.from("mc_question_bank").select("id,level,topic,subtopic,prompt,options,exam_type,exam_year,status").eq("status","approved").order("created_at",{ascending:false}).limit(1000),
    ]).then(([topicResult, questionResult]) => {
      if (!active) return;
      if (topicResult.error) throw topicResult.error;
      if (questionResult.error) throw questionResult.error;
      setTopics((topicResult.data ?? []) as Topic[]);
      setQuestions((questionResult.data ?? []) as BankQuestion[]);
    }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "The lesson Question Bank could not be loaded."); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    if (!supabase || !topicId) { setUnits([]); setUnitId(""); return; }
    void supabase.from("mc_lesson_units").select("id,title,unit_type,lesson_number,is_published")
      .eq("topic_id",topicId).order("sort_order")
      .then(({data,error}) => {
        if (!active) return;
        if (error) { setError(error.message); return; }
        const rows = (data ?? []) as Unit[];
        setUnits(rows);
        setUnitId((current) => rows.some((row) => row.id === current) ? current : rows[0]?.id ?? "");
      });
    return () => { active = false; };
  }, [topicId]);

  const selectedTopic = topics.find((topic) => topic.id === topicId);
  const eligibleQuestions = useMemo(() => {
    if (!selectedTopic) return [];
    const parent = topics.find((topic) => topic.id === selectedTopic.parent_topic_id);
    const selectedTitle = selectedTopic.title.trim().toLocaleUpperCase();
    const parentTitle = parent?.title.trim().toLocaleUpperCase();
    return questions.filter((question) => {
      const primary = question.topic.trim().toLocaleUpperCase();
      const secondary = (question.subtopic ?? "").trim().toLocaleUpperCase();
      return primary === selectedTitle || secondary === selectedTitle
        || (parentTitle && primary === parentTitle && secondary === selectedTitle);
    });
  }, [questions, selectedTopic, topics]);

  const createUnit = async () => {
    if (!supabase || !topicId) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Sign in again before creating a lesson.");
      const title = unitTitle.trim();
      if (title.length < 2) throw new Error("Enter a lesson title.");
      const number = unitType === "lesson" ? Number(lessonNumber) : null;
      if (unitType === "lesson" && (!Number.isInteger(number) || number < 1)) throw new Error("Enter a valid lesson number.");
      const { data, error } = await supabase.from("mc_lesson_units").insert({
        topic_id: topicId, unit_type: unitType, lesson_number: number, title,
        is_published: published, created_by: auth.user.id, sort_order: units.length + 1,
      }).select("id,title,unit_type,lesson_number,is_published").single();
      if (error) throw error;
      const row = data as Unit;
      setUnits((current) => [...current, row]);
      setUnitId(row.id);
      setUnitTitle("");
      setMessage("Lesson unit created. You can now attach Question Bank items below.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The lesson unit could not be created."); }
    finally { setBusy(false); }
  };

  const attachQuestions = async () => {
    if (!supabase || !unitId || !selected.length) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Sign in again before linking questions.");
      const rows = selected.map((questionId, index) => ({
        lesson_unit_id: unitId, question_id: questionId,
        sort_order: index + 1, is_classwork: classwork.includes(questionId),
        created_by: auth.user.id,
      }));
      const { error } = await supabase.from("mc_lesson_unit_questions").upsert(rows,{onConflict:"lesson_unit_id,question_id"});
      if (error) throw error;
      setMessage(selected.length + " approved Question Bank item(s) linked to this lesson. Classwork items remain available without a solution unlock; solution purchases keep their existing coin controls.");
      setSelected([]); setClasswork([]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Questions could not be linked to this lesson."); }
    finally { setBusy(false); }
  };

  return <Card>
    <div><h4 className="font-semibold">Build lessons from the Question Bank</h4><p className="mt-1 text-xs text-muted">Create an introduction or numbered lesson, then attach one or more approved questions. Mark selected questions as free classwork. Their written and YouTube solutions continue to use the separate Question Bank coin-release settings.</p></div>
    {error ? <p role="alert" className="mt-2 text-sm text-miss">{error}</p> : null}
    {message ? <p role="status" className="mt-2 text-sm text-clinic">{message}</p> : null}
    <label className="mt-3 block text-xs font-semibold">Curriculum topic / subtopic</label>
    <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={topicId} onChange={(event)=>setTopicId(event.target.value)}>
      <option value="">Choose a topic</option>
      {topics.map((topic)=><option key={topic.id} value={topic.id}>{topic.parent_topic_id ? "↳ " : ""}{topic.title}</option>)}
    </select>
    <div className="mt-3 grid grid-cols-2 gap-2">
      <select className="min-h-11 rounded-xl border border-line bg-card px-2 text-sm" value={unitType} onChange={(event)=>setUnitType(event.target.value as "introduction"|"lesson")}>
        <option value="introduction">Introduction</option><option value="lesson">Numbered lesson</option>
      </select>
      {unitType === "lesson" ? <Field value={lessonNumber} onChange={(event)=>setLessonNumber(event.target.value)} placeholder="Lesson number" aria-label="Lesson number"/> : <div/>}
    </div>
    <Field className="mt-2" value={unitTitle} onChange={(event)=>setUnitTitle(event.target.value)} placeholder={unitType === "introduction" ? "General introduction title" : "Lesson title"} aria-label="Lesson title"/>
    <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={published} onChange={(event)=>setPublished(event.target.checked)}/> Publish this lesson unit immediately</label>
    <Btn className="mt-2" disabled={busy || !topicId || !unitTitle.trim()} onClick={()=>void createUnit()}>Create lesson unit</Btn>
    {units.length ? <>
      <label className="mt-3 block text-xs font-semibold">Select lesson unit to add questions</label>
      <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={unitId} onChange={(event)=>setUnitId(event.target.value)}>
        {units.map((unit)=><option key={unit.id} value={unit.id}>{unit.unit_type === "introduction" ? "Introduction" : "Lesson " + unit.lesson_number} · {unit.title}{unit.is_published ? " · Published" : " · Draft"}</option>)}
      </select>
      <p className="mt-3 text-xs font-semibold text-muted">Approved Question Bank items for this topic ({eligibleQuestions.length})</p>
      <div className="mt-2 max-h-72 space-y-3 overflow-y-auto rounded-xl border border-line p-3">
        {eligibleQuestions.map((question)=><div key={question.id} className="border-b border-line pb-3 last:border-0">
          <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={selected.includes(question.id)} onChange={(event)=>setSelected((current)=>event.target.checked?[...current,question.id]:current.filter((id)=>id!==question.id))}/><span><b>Level {question.level} · {question.topic}{question.subtopic ? " / "+question.subtopic : ""}</b><span className="mt-1 block">{question.prompt}</span><span className="mt-1 block text-xs text-muted">{[question.exam_type,question.exam_year].filter(Boolean).join(" · ") || "Question Bank"}</span></span></label>
          {selected.includes(question.id) ? <label className="ml-6 mt-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={classwork.includes(question.id)} onChange={(event)=>setClasswork((current)=>event.target.checked?[...current,question.id]:current.filter((id)=>id!==question.id))}/> Set as unlocked classwork</label> : null}
        </div>)}
        {!eligibleQuestions.length ? <p className="text-sm text-muted">No approved Question Bank items match this curriculum entry yet.</p> : null}
      </div>
      <Btn className="mt-2" disabled={busy || !unitId || !selected.length} onClick={()=>void attachQuestions()}>Attach selected questions to lesson</Btn>
    </> : null}
  </Card>;
}
