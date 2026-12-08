import { useCallback, useEffect, useMemo, useState } from "react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { MultiScan } from "@/components/clinic/scan";
import { useClinic } from "@/lib/clinic/store";
import { supabase } from "@/lib/auth/supabase-client";
import { createCloudQuestion, listCloudQuestions, reviewCloudQuestion, submitCloudQuestion, updateCloudQuestion, reviseCloudQuestion, type CloudQuestion } from "@/lib/clinic/question-bank";
import { CHOICES, LEVELS, type Choice, type Level, type Question, type StaffTag } from "@/lib/clinic/types";
import { DirectorLessonAdmin } from "@/components/clinic/lesson-admin";

const TAGS: { id: StaffTag; label: string }[] = [
  { id: "?", label: "Investigate" },
  { id: "X", label: "Cancel" },
  { id: "--", label: "Very easy" },
  { id: "-", label: "Easy" },
  { id: "+", label: "Hard" },
  { id: "++", label: "Very hard" },
];

const BAND: Record<Level, string> = {
  1: "Level 1 · Basic 3 to Basic 6",
  2: "Level 2 · JSS 1 to JSS 3",
  3: "Level 3 · SSS 1 to SSS 3",
};

function ytOf(id: string) {
  return id ? `https://www.youtube.com/embed/${id}` : "";
}

export function LessonsScreen() {
  const me = useClinic((s) => s.me());
  const topics = useClinic((s) => s.lessonTopics);
  const questions = useClinic((s) => s.questions);
  const hidden = useClinic((s) => s.hiddenLevels);
  const watched = useClinic((s) => s.watched);
  const markWatched = useClinic((s) => s.markWatched);
  const setIntro = useClinic((s) => s.setIntro);
  const post = useClinic((s) => s.postMessage);
  const push = useClinic((s) => s.push);
  const [level, setLevel] = useState<Level | null>(null);
  const [topicId, setTopicId] = useState<string | null>(null);
  const [subId, setSubId] = useState<string | null>(null);
  const [note, setNote] = useState("I don’t agree with this. How about you?");
  const [managedAvailable, setManagedAvailable] = useState(false);
  const [canManageLessonVideos, setCanManageLessonVideos] = useState(false);
  useEffect(() => {
    let active = true;
    if (!supabase || !me) return () => { active = false; };
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return;
      const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", auth.user.id);
      const director = (roles ?? []).some((row: {role:string}) => row.role === "director");
      let assigned = false;
      if (!director) {
        const { data: grant } = await supabase.from("mc_lesson_video_managers").select("user_id").eq("user_id", auth.user.id).maybeSingle();
        assigned = Boolean(grant);
      }
      if (active) setCanManageLessonVideos(director || assigned);
      const { count, error } = await supabase.from("mc_lesson_topics").select("id", { count: "exact", head: true })
        .eq("is_published", true);
      if (active && !error) setManagedAvailable((count ?? 0) > 0);
    })();
    return () => { active = false; };
  }, [me?.id]);
  if (!me) return null;
  if (canManageLessonVideos) return <DirectorLessonAdmin />;
  if (managedAvailable) return <ManagedLessonsScreen />;
  const staff = me.role === "lead" || Boolean(me.subAdmin);
  const allowed = LEVELS.filter((item) => staff || item.id <= me.level);
  const topic = topics.find((item) => item.id === topicId) ?? null;
  const sub = topic?.subs.find((item) => item.id === subId) ?? null;
  const films = questions.filter(
    (q) => topic && sub && q.topic === topic.name && q.subtopic === sub.name && q.tag !== "X" && q.bankStatus !== "draft" && !hidden.includes(q.level),
  );

  const share = (title: string, youtubeId: string) => {
    const url = youtubeId ? `https://youtu.be/${youtubeId}` : title;
    const text = `${note} ${url}`.trim();
    void navigator.clipboard?.writeText(text);
    post(`room-${me.level}`, text);
  };

  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Lessons</h2>
      <p className="text-sm text-muted">
        Level 3 can open Level 2 and Level 1. Level 2 can open Level 1. Level 1 stays on Level 1. Your own level is marked. Green means watched. Red means not yet. Introduction has no bank question. The films under it are solutions from the question bank.
      </p>
      {!level ? (
        <div className="space-y-2">
          {allowed.map((item) => (
            <button
              key={item.id}
              className={`w-full rounded-2xl border px-4 py-3 text-left ${item.id === me.level ? "border-clinic bg-clinic text-paper" : "border-line bg-card"}`}
              onClick={() => setLevel(item.id)}
            >
              <span className="block font-semibold">{item.id === me.level ? "Your level · " : ""}{BAND[item.id]}</span>
            </button>
          ))}
        </div>
      ) : null}
      {level && !topic ? (
        <div className="space-y-2">
          <Btn tone="ghost" onClick={() => setLevel(null)}>All levels</Btn>
          {topics.filter((item) => item.level === level && !hidden.includes(item.level)).map((item) => (
            <button key={item.id} className="w-full rounded-2xl border border-line bg-card px-4 py-3 text-left" onClick={() => setTopicId(item.id)}>
              <span className="font-semibold">{item.name}</span>
              <span className="mt-1 block text-sm text-muted">{item.subs.length} subtopics</span>
            </button>
          ))}
          {!topics.some((item) => item.level === level) ? <p className="text-sm text-muted">No topics yet. Staff add them on the Question Bank desk.</p> : null}
        </div>
      ) : null}
      {topic && !sub ? (
        <div className="space-y-2">
          <Btn tone="ghost" onClick={() => setTopicId(null)}>Topics</Btn>
          <p className="font-semibold">{topic.name}</p>
          {topic.subs.map((item) => (
            <button key={item.id} className="w-full rounded-2xl border border-line bg-card px-4 py-3 text-left" onClick={() => setSubId(item.id)}>
              <span className="font-semibold">{item.name}</span>
            </button>
          ))}
        </div>
      ) : null}
      {topic && sub ? (
        <div className="space-y-3">
          <Btn tone="ghost" onClick={() => setSubId(null)}>{topic.name}</Btn>
          <FilmRow
            title="Introduction"
            youtubeId={sub.introYoutube}
            seen={watched.includes(`intro:${sub.id}`)}
            onWatch={() => {
              markWatched(`intro:${sub.id}`);
              if (sub.introYoutube) push({ name: "video", youtubeId: sub.introYoutube, title: `${topic.name} introduction` });
            }}
            onShare={() => share(`${topic.name} introduction`, sub.introYoutube)}
          />
          {staff ? (
            <IntroLink topicId={topic.id} subId={sub.id} onSave={setIntro} />
          ) : null}
          <p className="text-sm text-muted">Introduction has no question. Each film below is a solution to a bank question.</p>
          {films.map((q) => (
            <Card key={q.id}>
              <p className={`text-sm font-semibold ${watched.includes(q.id) ? "text-clinic" : "text-miss"}`}>{watched.includes(q.id) ? "Watched" : "Not watched"}</p>
              <p className="mt-1 font-semibold">{q.prompt}</p>
              <ul className="mt-2 space-y-1 text-sm">
                {q.options.map((option, index) => (
                  <li key={option}>{CHOICES[index]}. {option}</li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                <Btn
                  onClick={() => {
                    markWatched(q.id);
                    if (q.youtubeId) push({ name: "video", youtubeId: q.youtubeId, title: q.prompt });
                  }}
                >
                  Watch solution
                </Btn>
                <Btn tone="ghost" onClick={() => share(q.prompt, q.youtubeId)}>Share</Btn>
              </div>
              {q.youtubeId ? <iframe className="mt-3 aspect-video w-full rounded-xl" title="Solution" src={ytOf(q.youtubeId)} /> : <p className="mt-2 text-sm text-muted">No solution film linked yet.</p>}
            </Card>
          ))}
          <Field value={note} onChange={(e) => setNote(e.target.value)} aria-label="Share comment" />
        </div>
      ) : null}
    </div>
  );
}


type ManagedTopic = { id: string; title: string; parent_topic_id: string | null };
type ManagedVideo = { id: string; youtube_video_id: string; title: string };
function ManagedLessonsScreen() {
  const me = useClinic((s) => s.me());
  const push = useClinic((s) => s.push);
  const watched = useClinic((s) => s.watched);

  const [topics, setTopics] = useState<ManagedTopic[]>([]);
  const [videos, setVideos] = useState<ManagedVideo[]>([]);
  const [topicLevels, setTopicLevels] = useState<Array<{topic_id:string;academic_level:number}>>([]);
  const [videoTopics, setVideoTopics] = useState<Array<{video_id:string;topic_id:string}>>([]);
  const [selectedLevel, setSelectedLevel] = useState<number>(me?.level ?? 1);
  const [selectedTopic, setSelectedTopic] = useState<string>("");
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!supabase) throw new Error("Lessons service is unavailable.");
      const [topicResult, levelResult, videoResult] = await Promise.all([
        supabase.from("mc_lesson_topics").select("id,title,parent_topic_id").eq("is_published", true).order("sort_order").order("title"),
        supabase.from("mc_lesson_topic_levels").select("topic_id,academic_level"),
        supabase.from("mc_lesson_videos").select("id,youtube_video_id,title").eq("is_published", true).order("title"),
      ]);
      if (topicResult.error) throw topicResult.error;
      if (levelResult.error) throw levelResult.error;
      if (videoResult.error) throw videoResult.error;
      const linksResult = await supabase.from("mc_lesson_video_topics").select("video_id,topic_id");
      if (linksResult.error) throw linksResult.error;
      if (!active) return;
      setTopics((topicResult.data || []) as ManagedTopic[]);
      setTopicLevels((levelResult.data || []) as Array<{topic_id:string;academic_level:number}>);
      setVideos((videoResult.data || []) as ManagedVideo[]);
      setVideoTopics((linksResult.data || []) as Array<{video_id:string;topic_id:string}>);
    };
    void load().catch((e) => { if (active) setError(e instanceof Error ? e.message : "Published lessons could not be loaded."); });
    return () => { active = false; };
  }, [me?.id]);
  if (!me) return null;
  const maximumLevel = me.role === "student" ? me.level : 3;
  const allowedLevels = [1,2,3].filter((n) => n <= maximumLevel);
  const visibleTopicIds = new Set(topicLevels.filter((x) => x.academic_level <= selectedLevel).map((x) => x.topic_id));
  const visibleTopics = topics.filter((x) => visibleTopicIds.has(x.id));
  const chosen = visibleTopics.find((x) => x.id === selectedTopic);
  const childTopics = chosen ? visibleTopics.filter((x) => x.parent_topic_id === chosen.id) : [];
  const linkedVideos = chosen ? videoTopics.filter((x) => x.topic_id === chosen.id)
    .map((x) => videos.find((v) => v.id === x.video_id)).filter((x): x is ManagedVideo => Boolean(x)) : [];
  return <div className="space-y-3">
    <h2 className="font-display text-3xl text-navy">Lessons</h2>
    <p className="text-sm text-muted">Your access is cumulative: Level 2 includes Level 1 lessons, and Level 3 includes Levels 1 and 2. Only lessons published and shared with your association appear here.</p>
    {!chosen ? <>
      <div className="flex flex-wrap gap-2">{allowedLevels.map((n) => <Btn key={n} tone={selectedLevel===n?"clinic":"ghost"} onClick={() => {setSelectedLevel(n);setSelectedTopic("");}}>Level {n}</Btn>)}</div>
      {visibleTopics.filter((topic) => !topic.parent_topic_id).map((topic) => <button key={topic.id} className="w-full rounded-xl border border-line bg-card p-3 text-left" onClick={() => setSelectedTopic(topic.id)}><b>{topic.title}</b><span className="mt-1 block text-xs text-muted">{topic.parent_topic_id ? "Subtopic" : "Topic"}</span></button>)}
      {!visibleTopics.length ? <p className="rounded-xl border border-line p-3 text-sm text-muted">No lessons have been published for this level yet.</p> : null}
    </> : <>
      <Btn tone="ghost" onClick={() => setSelectedTopic("")}>Back to topics</Btn>
      <h3 className="font-semibold">{chosen.title}</h3>
      {childTopics.map((topic) => <button key={topic.id} className="w-full rounded-xl border border-line bg-card p-3 text-left" onClick={() => setSelectedTopic(topic.id)}><b>{topic.title}</b><span className="mt-1 block text-xs text-muted">Subtopic</span></button>)}
      {linkedVideos.map((video) => <Card key={video.id}>
        <p className="text-sm font-semibold">{watched.includes(video.youtube_video_id) ? "Watched" : "Not watched"}</p>
        <p className="mt-1 font-semibold">{video.title}</p>
        <Btn className="mt-3 w-full" onClick={() => push({name:"video",youtubeId:video.youtube_video_id,title:video.title})}>Watch lesson</Btn>
      </Card>)}
      {!linkedVideos.length ? <p className="text-sm text-muted">No published video has been linked to this topic yet.</p> : null}
    </>}
    {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
  </div>;
}

function FilmRow({ title, youtubeId, seen, onWatch, onShare }: { title: string; youtubeId: string; seen: boolean; onWatch: () => void; onShare: () => void }) {
  return (
    <Card>
      <p className={`text-sm font-semibold ${seen ? "text-clinic" : "text-miss"}`}>{seen ? "Watched" : "Not watched"}</p>
      <p className="font-semibold">{title}</p>
      <div className="mt-2 flex gap-2">
        <Btn onClick={onWatch} disabled={!youtubeId}>Play introduction</Btn>
        <Btn tone="ghost" onClick={onShare}>Share</Btn>
      </div>
      {youtubeId ? <iframe className="mt-3 aspect-video w-full rounded-xl" title={title} src={ytOf(youtubeId)} /> : <p className="mt-2 text-sm text-muted">Staff have not linked the introduction yet.</p>}
    </Card>
  );
}

function IntroLink({ topicId, subId, onSave }: { topicId: string; subId: string; onSave: (topicId: string, subId: string, youtube: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); onSave(topicId, subId, value); setValue(""); }}>
      <Field value={value} onChange={(e) => setValue(e.target.value)} placeholder="Introduction YouTube link" aria-label="Introduction link" />
      <Btn type="submit">Link</Btn>
    </form>
  );
}

const emptyQ = {
  level: 3 as Level,
  topic: "Simultaneous equations",
  subtopic: "Substitution method",
  prompt: "",
  options: ["", "", "", "", ""],
  correct: "A" as Choice,
  explanation: "",
  youtubeId: "",
  notes: "",
  tag: "" as StaffTag | "",
};


function CloudQuestionBank() {
  const [rows, setRows] = useState<CloudQuestion[]>([]);
  const [status, setStatus] = useState<CloudQuestion["status"] | "all">("all");
  const [level, setLevel] = useState<Level>(3);
  const [topic, setTopic] = useState("");
  const [subtopic, setSubtopic] = useState("");
  const [method, setMethod] = useState("");
  const [tags, setTags] = useState("");
  const [codeSearch, setCodeSearch] = useState("");
  const [tagSearch, setTagSearch] = useState("");
  const [editId, setEditId] = useState("");
  const [revisionSourceId, setRevisionSourceId] = useState("");
  const [prompt, setPrompt] = useState("");
  const [options, setOptions] = useState(["","","","",""]);
  const [correct, setCorrect] = useState<Choice>("A");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    setBusy(true);
    try { setRows(await listCloudQuestions({ ...(status === "all" ? {} : { status }), level, code: codeSearch, tag: tagSearch })); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Cloud Question Bank could not be loaded."); }
    finally { setBusy(false); }
  }, [codeSearch,level,status,tagSearch]);
  useEffect(() => { void refresh(); }, [refresh]);
  const create = async () => {
    setBusy(true); setError("");
    try {
      const question = {
        level, topic, subtopic, method, tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean),
        prompt, options, correct_answer: correct, source_kind: "manual" as const,
      };
      if (revisionSourceId) {
        await reviseCloudQuestion(revisionSourceId, question);
        setRevisionSourceId("");
      } else if (editId) {
        await updateCloudQuestion(editId, question);
        setEditId("");
      } else {
        await createCloudQuestion(question);
      }
      setPrompt(""); setOptions(["","","","",""]); setMethod(""); setTags(""); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Question draft could not be saved."); }
    finally { setBusy(false); }
  };
  const act = async (task: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await task(); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Question workflow action failed."); }
    finally { setBusy(false); }
  };
  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Cloud Question Bank</h3>
        <Btn tone="ghost" disabled={busy} onClick={() => void refresh()}>Refresh</Btn>
      </div>
      <p className="mt-1 text-xs text-muted">Questions and answer keys are protected. Only authorised staff can view correct answers or review submissions.</p>
      {error ? <p role="alert" className="mt-2 text-sm text-miss">{error}</p> : null}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className="text-sm">Level<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-2" value={level} onChange={(e)=>setLevel(Number(e.target.value) as Level)}><option value={1}>Level 1</option><option value={2}>Level 2</option><option value={3}>Level 3</option></select></label>
        <label className="text-sm">Status<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-2" value={status} onChange={(e)=>setStatus(e.target.value as typeof status)}><option value="all">All statuses</option><option value="draft">Draft</option><option value="pending_review">Pending review</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="archived">Archived</option></select></label>
      </div>
      <Field className="mt-2" value={topic} onChange={(e)=>setTopic(e.target.value)} placeholder="Topic" aria-label="Cloud question topic"/>
      <Field className="mt-2" value={subtopic} onChange={(e)=>setSubtopic(e.target.value)} placeholder="Subtopic" aria-label="Cloud question subtopic"/>
      <Field className="mt-2" value={method} onChange={(e)=>setMethod(e.target.value)} placeholder="Solution method (used in QB code)" aria-label="Question method"/>
      <Field className="mt-2" value={tags} onChange={(e)=>setTags(e.target.value)} placeholder="Tags separated by commas" aria-label="Question tags"/>
      <Field className="mt-2" value={codeSearch} onChange={(e)=>setCodeSearch(e.target.value)} placeholder="Filter by QB code" aria-label="Filter question code"/>
      <Field className="mt-2" value={tagSearch} onChange={(e)=>setTagSearch(e.target.value)} placeholder="Filter by tag" aria-label="Filter question tag"/>
      <Area className="mt-2" value={prompt} onChange={(e)=>setPrompt(e.target.value)} placeholder="Question text" aria-label="Cloud question text"/>
      {options.map((value,index)=><Field key={index} className="mt-2" value={value} onChange={(e)=>setOptions((old)=>old.map((item,i)=>i===index?e.target.value:item))} placeholder={"Option "+CHOICES[index]} aria-label={"Cloud option "+CHOICES[index]}/>)}
      <label className="mt-2 block text-sm">Correct answer<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-2" value={correct} onChange={(e)=>setCorrect(e.target.value as Choice)}>{CHOICES.map((choice)=><option key={choice} value={choice}>{choice}</option>)}</select></label>
      <Btn className="mt-2" disabled={busy || !topic.trim() || !prompt.trim() || options.filter((x)=>x.trim()).length<2 || CHOICES.indexOf(correct)>=options.length} onClick={()=>void create()}>
        {editId ? "Save question edits" : revisionSourceId ? "Save revision draft" : "Save secure draft"}
      </Btn>
      <div className="mt-3 space-y-2">
        {rows.map((row)=><div key={row.id} className="rounded-xl border border-line p-3">
          <p className="text-xs font-semibold text-clinic">{row.question_code || row.id} · L{row.level} · {row.status}</p>
          <p className="mt-1 font-semibold">{row.prompt}</p>
          <p className="text-xs text-muted">{row.topic}{row.subtopic ? " · "+row.subtopic : ""}{row.method ? " · "+row.method : ""} · Correct: {row.correct_answer || "Not set"}</p>
          {row.tags?.length ? <p className="mt-1 text-xs text-muted">Tags: {row.tags.join(", ")}</p> : null}
          {row.status==="draft" || row.status==="rejected" ? <div className="mt-2 flex flex-wrap gap-2">
            <Btn tone="paper" disabled={busy} onClick={()=>{setEditId(row.id);setRevisionSourceId("");setTopic(row.topic);setSubtopic(row.subtopic||"");setMethod(row.method||"");setTags((row.tags||[]).join(", "));setPrompt(row.prompt);setOptions([...row.options,"","","","",""].slice(0,5));setCorrect(row.correct_answer||"A");}}>Edit draft</Btn>
            <Btn disabled={busy} onClick={()=>void act(()=>submitCloudQuestion(row.id))}>Submit for review</Btn>
          </div> : null}
          {row.status==="approved" ? <Btn className="mt-2" tone="paper" disabled={busy} onClick={()=>{setRevisionSourceId(row.id);setEditId("");setTopic(row.topic);setSubtopic(row.subtopic||"");setMethod(row.method||"");setTags((row.tags||[]).join(", "));setPrompt(row.prompt);setOptions([...row.options,"","","","",""].slice(0,5));setCorrect(row.correct_answer||"A");}}>Create revision draft</Btn> : null}
          {row.status==="pending_review" ? <div className="mt-2 flex flex-wrap gap-2"><Btn disabled={busy} onClick={()=>void act(()=>reviewCloudQuestion(row.id,"approved"))}>Approve</Btn><Btn tone="miss" disabled={busy} onClick={()=>void act(()=>reviewCloudQuestion(row.id,"rejected"))}>Reject</Btn></div> : null}
        </div>)}
        {!busy && rows.length===0 ? <p className="text-sm text-muted">No matching cloud questions.</p> : null}
      </div>
    </Card>
  );
}

export function BankDesk() {
  const me = useClinic((s) => s.me());
  const topics = useClinic((s) => s.lessonTopics);
  const questions = useClinic((s) => s.questions);
  const hidden = useClinic((s) => s.hiddenLevels);
  const addTopic = useClinic((s) => s.addTopic);
  const addSub = useClinic((s) => s.addSub);
  const save = useClinic((s) => s.saveBankQuestion);
  const setTag = useClinic((s) => s.setQuestionTag);
  const setLevelHidden = useClinic((s) => s.setLevelHidden);
  const [search, setSearch] = useState("");
  const [hasSubs, setHasSubs] = useState(true);
  const [topicName, setTopicName] = useState("");
  const [topicA, setTopicA] = useState("");
  const [topicLevel, setTopicLevel] = useState<Level>(3);
  const [subName, setSubName] = useState("");
  const [subA, setSubA] = useState("");
  const [topicId, setTopicId] = useState("t-se");
  const [draft, setDraft] = useState(emptyQ);
  const [editId, setEditId] = useState<string | undefined>();

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return questions.filter((q) => {
      const code = (q.code || "").toLowerCase();
      const blob = `${code} ${q.topic} ${q.subtopic || ""} ${q.prompt}`.toLowerCase();
      return !needle || blob.includes(needle);
    });
  }, [questions, search]);

  if (!me || (me.role !== "lead" && me.subAdmin !== "creator" && !me.subAdmin)) {
    return <Card><p className="text-sm">The Question Bank is a staff desk. Open it from Staff.</p></Card>;
  }

  const chosen = topics.find((t) => t.id === topicId);

  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Question Bank</h2>
      <CloudQuestionBank />
      <MultiScan level={chosen?.level ?? topicLevel} topic={chosen?.name || "Scanned"} />
      <p className="text-sm text-muted">Codes such as QB-SE-SM-01 stay with staff. Learners never see them. Cancelled questions stay on record but leave practice and lessons.</p>
      <Card>
        <p className="font-semibold">Show or hide a level</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {LEVELS.map((item) => (
            <Btn key={item.id} tone={hidden.includes(item.id) ? "paper" : "ghost"} onClick={() => setLevelHidden(item.id, !hidden.includes(item.id))}>
              L{item.id} {hidden.includes(item.id) ? "hidden" : "shown"}
            </Btn>
          ))}
        </div>
      </Card>
      <Card>
        <p className="font-semibold">New topic</p>
        <p className="mt-1 text-sm text-muted">Does this topic have subtopics or methods?</p>
        <label className="mt-2 flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={hasSubs} onChange={(e) => setHasSubs(e.target.checked)} />
          Yes — I will add an acronym for each method
        </label>
        <Field className="mt-2" value={topicName} onChange={(e) => setTopicName(e.target.value)} placeholder="Topic name" aria-label="Topic name" />
        <Field className="mt-2" value={topicA} onChange={(e) => setTopicA(e.target.value)} placeholder="Topic acronym, e.g. SE" aria-label="Topic acronym" />
        <select className="mt-2 min-h-11 w-full rounded-2xl border border-line bg-card px-3" value={topicLevel} onChange={(e) => setTopicLevel(Number(e.target.value) as Level)} aria-label="Topic level">
          {LEVELS.map((item) => <option key={item.id} value={item.id}>{BAND[item.id]}</option>)}
        </select>
        <Btn className="mt-3" onClick={() => { addTopic(topicLevel, topicName, topicA); setTopicName(""); setTopicA(""); }}>Save topic</Btn>
        {hasSubs && chosen ? (
          <div className="mt-3 space-y-2">
            <p className="text-sm font-semibold">Add a subtopic to {chosen.name}</p>
            <Field value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="Method name" aria-label="Subtopic name" />
            <Field value={subA} onChange={(e) => setSubA(e.target.value)} placeholder="Acronym, e.g. SM" aria-label="Subtopic acronym" />
            <Btn tone="paper" onClick={() => { addSub(chosen.id, subName, subA); setSubName(""); setSubA(""); }}>Add subtopic</Btn>
          </div>
        ) : null}
        <label className="mt-3 block text-sm font-semibold">Working topic
          <select className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3" value={topicId} onChange={(e) => setTopicId(e.target.value)}>
            {topics.map((t) => <option key={t.id} value={t.id}>{BAND[t.level].slice(0, 8)} · {t.name} ({t.acronym})</option>)}
          </select>
        </label>
      </Card>
      <Card>
        <p className="font-semibold">{editId ? "Edit question" : "New question"}</p>
        <Area className="mt-2" value={draft.prompt} onChange={(e) => setDraft({ ...draft, prompt: e.target.value })} placeholder="Question stem" aria-label="Stem" />
        {draft.options.map((option, index) => (
          <Field key={CHOICES[index]} className="mt-2" value={option} onChange={(e) => {
            const options = [...draft.options];
            options[index] = e.target.value;
            setDraft({ ...draft, options });
          }} placeholder={`Option ${CHOICES[index]}`} aria-label={`Option ${CHOICES[index]}`} />
        ))}
        <select className="mt-2 min-h-11 w-full rounded-2xl border border-line bg-card px-3" value={draft.correct} onChange={(e) => setDraft({ ...draft, correct: e.target.value as Choice })} aria-label="Correct option">
          {CHOICES.map((c) => <option key={c} value={c}>Correct: {c}</option>)}
        </select>
        <select className="mt-2 min-h-11 w-full rounded-2xl border border-line bg-card px-3" value={draft.subtopic} onChange={(e) => setDraft({ ...draft, subtopic: e.target.value, topic: chosen?.name || draft.topic, level: chosen?.level || draft.level })} aria-label="Subtopic">
          {(chosen?.subs.length ? chosen.subs : [{ id: "x", name: draft.subtopic || "General", acronym: "GEN", introYoutube: "" }]).map((s) => (
            <option key={s.id} value={s.name}>{s.name} ({s.acronym})</option>
          ))}
        </select>
        <Field className="mt-2" value={draft.youtubeId} onChange={(e) => setDraft({ ...draft, youtubeId: e.target.value })} placeholder="Solution YouTube link" aria-label="Solution link" />
        <Area className="mt-2" value={draft.notes || ""} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} placeholder="Solution notes (optional)" aria-label="Notes" />
        <Btn className="mt-3" onClick={() => {
          if (!draft.prompt.trim() || draft.options.some((o) => !o.trim())) return;
          save({ ...draft, topic: chosen?.name || draft.topic, level: chosen?.level || draft.level, id: editId });
          setEditId(undefined);
          setDraft({ ...emptyQ, topic: chosen?.name || emptyQ.topic, level: chosen?.level || emptyQ.level, subtopic: chosen?.subs[0]?.name || emptyQ.subtopic });
        }}>Save question</Btn>
      </Card>
      <Field value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search code, topic, or stem" aria-label="Search bank" />
      {rows.slice(0, 30).map((q) => (
        <QuestionCard key={q.id} q={q} onTag={(tag) => setTag(q.id, tag)} onEdit={() => {
          setEditId(q.id);
          setDraft({
            level: q.level,
            topic: q.topic,
            subtopic: q.subtopic || "",
            prompt: q.prompt,
            options: [...q.options, "", "", "", "", ""].slice(0, 5),
            correct: q.correct,
            explanation: q.explanation,
            youtubeId: q.youtubeId,
            notes: q.notes || "",
            tag: q.tag || "",
          });
        }} />
      ))}
    </div>
  );
}

function QuestionCard({ q, onTag, onEdit }: { q: Question; onTag: (tag: StaffTag) => void; onEdit: () => void }) {
  return (
    <Card>
      <p className="text-xs font-semibold text-clinic">L{q.level} · {q.code || "No code yet"} {q.tag ? `· ${q.tag}` : ""}</p>
      <p className="mt-1 font-semibold">{q.prompt}</p>
      <p className="text-sm text-muted">{q.topic}{q.subtopic ? ` · ${q.subtopic}` : ""}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {TAGS.map((tag) => (
          <Btn key={tag.id} tone={q.tag === tag.id ? "navy" : "ghost"} onClick={() => onTag(tag.id)}>{tag.id}</Btn>
        ))}
        <Btn tone="paper" onClick={onEdit}>Edit</Btn>
      </div>
    </Card>
  );
}
