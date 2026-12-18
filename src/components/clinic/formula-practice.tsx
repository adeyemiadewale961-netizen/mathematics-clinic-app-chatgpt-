import { useMemo, useState } from "react";
import { Btn, Card } from "@/components/clinic/chrome";
import {
  FORMULA_PRACTICE_QUESTIONS,
  FORMULA_PRACTICE_TOPICS,
  FORMULA_PRACTICE_QUESTION_COUNT,
} from "@/lib/clinic/formula-practice-bank";

type Mode = "general" | "topic";

export function FormulaPracticeScreen() {
  const [mode, setMode] = useState<Mode>("general");
  const [topic, setTopic] = useState(FORMULA_PRACTICE_TOPICS[0] ?? "");
  const [topicSearch, setTopicSearch] = useState("");
  const [started, setStarted] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [answered, setAnswered] = useState(0);

  const paper = useMemo(() => {
    const pool = mode === "topic"
      ? FORMULA_PRACTICE_QUESTIONS.filter((question) => question.topic === topic)
      : FORMULA_PRACTICE_QUESTIONS;
    return pool;
  }, [mode, topic]);
  const question = paper[cursor];

  const begin = () => {
    setCursor(0);
    setSelected(null);
    setScore(0);
    setAnswered(0);
    setStarted(true);
  };
  const choose = (index: number) => {
    if (selected !== null || !question) return;
    setSelected(index);
    setAnswered((value) => value + 1);
    if (index === question.correctIndex) setScore((value) => value + 1);
  };
  const next = () => {
    setCursor((value) => value + 1);
    setSelected(null);
  };
  const finish = () => {
    setStarted(false);
    setCursor(0);
    setSelected(null);
  };

  if (!started) {
    return <div className="space-y-3">
      <Card>
        <p className="text-xs font-extrabold uppercase tracking-wide text-clinic">Formula practice bank</p>
        <h2 className="mt-1 font-display text-2xl font-extrabold text-navy">Practise your mathematics formulas</h2>
        <p className="mt-2 text-sm text-muted">{FORMULA_PRACTICE_QUESTION_COUNT.toLocaleString()} multiple-choice questions, organised across {FORMULA_PRACTICE_TOPICS.length} Senior Secondary Mathematics topic groups.</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setMode("general")} className={"min-h-12 rounded-xl px-3 text-sm font-bold " + (mode === "general" ? "bg-navy text-white" : "border border-line bg-card text-ink")}>General Practice</button>
          <button type="button" onClick={() => setMode("topic")} className={"min-h-12 rounded-xl px-3 text-sm font-bold " + (mode === "topic" ? "bg-navy text-white" : "border border-line bg-card text-ink")}>Select a Topic</button>
        </div>
        {mode === "topic" ? <>
          <label className="mt-4 block text-sm font-semibold" htmlFor="formula-practice-topic-search">Search formula topics</label>
          <input id="formula-practice-topic-search" value={topicSearch} onChange={(event)=>setTopicSearch(event.target.value)} placeholder="Type a formula topic" className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm"/>
          <div className="mt-2 max-h-64 space-y-1 overflow-y-auto">
            {FORMULA_PRACTICE_TOPICS.filter((item)=>item.toLowerCase().includes(topicSearch.trim().toLowerCase())).map((item) => <button key={item} type="button" onClick={()=>setTopic(item)} className={"flex min-h-11 w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm "+(topic===item?"border-clinic bg-clinic/10 font-bold text-clinic":"border-line bg-card text-ink")}><span>{item}</span><span className="ml-2 shrink-0 text-xs text-muted">{FORMULA_PRACTICE_QUESTIONS.filter((q) => q.topic === item).length} questions</span></button>)}
          </div>
          <p className="mt-2 text-xs text-muted">Selected: {topic}</p>
        </> : null}
        <div className="mt-3 rounded-xl bg-mist p-3">
          <p className="text-sm font-semibold text-navy">{mode === "general" ? "All formula topics" : topic}</p>
          <p className="mt-1 text-xs text-muted">{paper.length.toLocaleString()} questions available in this practice set. You can stop and return to practise again.</p>
        </div>
        <Btn className="mt-4 w-full" tone="clinic" disabled={!paper.length} onClick={begin}>Start {mode === "general" ? "General" : "Topic"} Practice</Btn>
      </Card>
      <Card>
        <h3 className="font-semibold text-navy">All formula topics</h3>
        <p className="mt-1 text-xs text-muted">Browse the complete list in one continuous view.</p>
        <div className="mt-2 space-y-1">{FORMULA_PRACTICE_TOPICS.map((item) => <button key={item} type="button" onClick={()=>{setTopic(item);setMode("topic");}} className="flex min-h-10 w-full items-center justify-between border-b border-line py-2 text-left text-sm font-medium text-ink"><span>{item}</span><span className="text-xs text-muted">{FORMULA_PRACTICE_QUESTIONS.filter((q) => q.topic === item).length}</span></button>)}</div>
      </Card>
    </div>;
  }

  if (!question) {
    return <Card>
      <p className="text-xs font-extrabold uppercase tracking-wide text-clinic">Practice completed</p>
      <h2 className="mt-2 font-display text-2xl font-extrabold text-navy">Well done!</h2>
      <p className="mt-2 text-sm">Your score is {score} out of {answered} questions.</p>
      <p className="mt-1 text-xs text-muted">{paper.length} questions were available in this set.</p>
      <Btn className="mt-4 w-full" onClick={finish}>Return to formula topics</Btn>
    </Card>;
  }

  return <div className="space-y-3">
    <div className="flex items-center justify-between gap-2">
      <p className="text-xs font-extrabold uppercase tracking-wide text-clinic">{question.topic}</p>
      <p className="text-xs font-semibold text-muted">Question {cursor + 1} of {paper.length}</p>
    </div>
    <div className="h-2 overflow-hidden rounded-full bg-mist"><div className="h-full rounded-full bg-clinic" style={{ width: ((cursor + 1) / paper.length * 100) + "%" }} /></div>
    <Card>
      <p className="text-xs font-semibold text-muted">{question.formulaName}</p>
      <h2 className="mt-2 text-lg font-bold leading-relaxed text-navy">{question.prompt}</h2>
      <div className="mt-4 space-y-2">
        {question.options.map((option, index) => {
          const correct = index === question.correctIndex;
          const chosen = selected === index;
          const style = selected === null ? "border-line bg-card" : correct ? "border-clinic bg-clinic/10 text-clinic" : chosen ? "border-miss bg-miss/10 text-miss" : "border-line bg-card opacity-70";
          return <button key={index} type="button" disabled={selected !== null} onClick={() => choose(index)} className={"min-h-12 w-full rounded-xl border px-3 py-3 text-left text-sm font-semibold " + style}>
            <span className="mr-2 font-extrabold">{String.fromCharCode(65 + index)}.</span>{option}
            {selected !== null && correct ? <span className="float-right">✓</span> : null}
          </button>;
        })}
      </div>
      {selected !== null ? <div className="mt-4 rounded-xl bg-mist p-3">
        <p className={"text-sm font-extrabold " + (selected === question.correctIndex ? "text-clinic" : "text-miss")}>{selected === question.correctIndex ? "Correct!" : "Not quite. Review the correct answer."}</p>
        <p className="mt-2 text-xs font-bold text-navy">Formula: {question.formula}</p>
        <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-ink">{question.explanation}</p>
        <Btn className="mt-3 w-full" onClick={next}>{cursor === paper.length - 1 ? "See my result" : "Next question"}</Btn>
      </div> : null}
    </Card>
    <div className="flex items-center justify-between text-xs text-muted"><span>Score: {score}/{answered}</span><button type="button" className="font-semibold underline" onClick={finish}>Exit practice</button></div>
  </div>;
}
