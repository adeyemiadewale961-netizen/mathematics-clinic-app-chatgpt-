import { useCallback, useEffect, useRef, useState } from "react";
import { Btn, Card } from "@/components/clinic/chrome";
import { playCorrect, playWrong, playTimeUp } from "@/lib/clinic/audio";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";
import { MultiplicationBackgroundMusic } from "@/components/clinic/multiplication-music";

const MULTIPLICATION_TABLE_ENABLED = false; // Temporarily disabled while other app features are tested.

type MultiplicationActivity = {
  available: boolean; activity_type: "progressive" | "hourly_challenge"; session_id: string;
  table_number?: number; questions: { prompt: string; expected_answer?: number }[]; question_index: number;
  correct_count: number; awaiting_next: boolean; seconds_per_question: number; expires_at: string;
};

function createOfflineProgressiveActivity(userId: string): MultiplicationActivity {
  const progressKey = "mc-multiplication-progressive:" + userId;
  const activeKey = "mc-multiplication-offline-active:" + userId;
  try {
    const active = window.localStorage.getItem(activeKey);
    if (active) {
      const parsed = JSON.parse(active) as MultiplicationActivity;
      if (parsed.activity_type === "progressive" && Array.isArray(parsed.questions) && parsed.questions.length) return parsed;
    }
  } catch { /* Start a fresh local session if the saved one is unreadable. */ }
  let progress = { table: 2, attempt: 0 };
  try {
    const saved = JSON.parse(window.localStorage.getItem(progressKey) || "null") as { table?: number; attempt?: number } | null;
    if (saved) progress = { table: Math.min(12, Math.max(2, saved.table ?? 2)), attempt: Math.max(0, saved.attempt ?? 0) };
  } catch { /* Use the first progressive table. */ }
  const table = progress.table;
  const session: MultiplicationActivity = {
    available: true, activity_type: "progressive",
    session_id: "local-progressive:" + userId + ":" + table + ":" + progress.attempt,
    table_number: table,
    questions: Array.from({ length: 12 }, (_, index) => ({ prompt: table + " × " + (index + 1), expected_answer: table * (index + 1) })),
    question_index: 0, correct_count: 0, awaiting_next: false,
    seconds_per_question: 5, expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
  };
  window.localStorage.setItem(progressKey, JSON.stringify({ table, attempt: progress.attempt + 1 }));
  window.localStorage.setItem(activeKey, JSON.stringify(session));
  return session;
}

export function MultiplicationChallenge() {
  const me = useClinic((s) => s.me());
  const activeTab = useClinic((s) => s.activeTab);
  const stacks = useClinic((s) => s.stacks);
  const [activity, setActivity] = useState<MultiplicationActivity | null>(null);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const [checking, setChecking] = useState(false);
  const [awaitingNext, setAwaitingNext] = useState(false);
  const [responses, setResponses] = useState<{answer:number;elapsed_ms:number;status:"correct"|"wrong"|"time_up"}[]>([]);
  const responsesRef = useRef<typeof responses>([]);
  const questionStartedAt = useRef(0);
  const sessionStartedAt = useRef(0);
  const submitLock = useRef(false);
  const [feedback, setFeedback] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(5);
  const [timerActive, setTimerActive] = useState(false);
  const [result, setResult] = useState<{ mode: "progressive" | "hourly_challenge"; correct: number; total: number; table?: number } | null>(null);
  const [error, setError] = useState("");
  const [pageVisible, setPageVisible] = useState(() => typeof document === "undefined" || document.visibilityState === "visible");
  const [visibleHeight, setVisibleHeight] = useState(() =>
    typeof window === "undefined" ? 640 : Math.round(window.visualViewport?.height ?? window.innerHeight)
  );
  const answerInput = useRef<HTMLInputElement | null>(null);
  const spokenPromptKey = useRef("");
  const activityRef = useRef<MultiplicationActivity | null>(null);
  const screen = stacks[activeTab]?.at(-1) ?? { name: "home" as const };
  const busy = ["practice", "session", "review", "video", "live", "comp", "competitions", "assignments", "assignment", "call", "lessons", "bank", "bankdesk"].includes(screen.name);

  useEffect(() => { activityRef.current = activity; }, [activity]);

  // Pause all multiplication audio and its question clock whenever the app is
  // backgrounded/minimised. Keep the current question and typed answer intact.
  useEffect(() => {
    const updateVisibility = () => setPageVisible(document.visibilityState === "visible");
    const onPageHide = () => setPageVisible(false);
    const onPageShow = () => setPageVisible(true);
    document.addEventListener("visibilitychange", updateVisibility);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", updateVisibility);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  // Android WebView's visual viewport shrinks when the numeric keyboard opens.
  // Keep the challenge anchored at the top and size it to the remaining visible area.
  useEffect(() => {
    const viewport = window.visualViewport;
    const update = () => setVisibleHeight(Math.round(viewport?.height ?? window.innerHeight));
    update();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  // Do not steal focus on Android WebView: the learner's tap opens the keyboard
  // and starts the question clock inside the same user gesture.

  const speak = useCallback((text: string, onEnd?: () => void) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return false;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-NG";
    utterance.rate = 0.92;
    utterance.volume = 0.5;
    const voices = window.speechSynthesis.getVoices();
    utterance.voice = voices.find((voice) => voice.lang.toLowerCase() === "en-ng")
      ?? voices.find((voice) => voice.lang.toLowerCase().startsWith("en-gb"))
      ?? voices.find((voice) => voice.lang.toLowerCase().startsWith("en")) ?? null;
    if (onEnd) { utterance.onend = onEnd; utterance.onerror = onEnd; }
    window.speechSynthesis.speak(utterance);
    return true;
  }, []);

  const refreshActivity = useCallback(async () => {
    let next: (MultiplicationActivity & { available: boolean }) | null = null;
    try {
      if (!supabase || !navigator.onLine) throw new Error("offline");
      const { data, error: rpcError } = await supabase.rpc("mc_get_multiplication_activity");
      if (rpcError) throw rpcError;
      next = { ...(data as MultiplicationActivity & { available: boolean }), seconds_per_question: 5 };
    } catch {
      try {
        const cached = window.localStorage.getItem("mc-multiplication-active:" + me?.id);
        if (cached) {
          const savedActivity = JSON.parse(cached) as MultiplicationActivity & { available: boolean };
          if (navigator.onLine || savedActivity.activity_type === "progressive") next = { ...savedActivity, seconds_per_question: 5 };
        }
      } catch { next = null; }
    }
    if (next && !next.available) {
      try { window.localStorage.removeItem("mc-multiplication-active:" + me?.id); } catch { /* Ignore unavailable local storage. */ }
      next = null;
    }
    // The progressive tables are a local learning feature, not a rated challenge.
    // If no server challenge is running (or the phone is offline), continue locally.
    if (!next?.available && me?.id) next = createOfflineProgressiveActivity(me.id);
    if (!next?.available) return;
    if (!Array.isArray(next.questions) || next.questions.length === 0) { setError("The question set could not be loaded. Please try again."); return; }
    if (!next.session_id.startsWith("local-progressive:")) window.localStorage.setItem("mc-multiplication-active:" + me?.id, JSON.stringify(next));
    setActivity(next);
    let saved: typeof responses = [];
    try { saved = JSON.parse(window.localStorage.getItem("mc-multiplication:" + next.session_id) || "[]"); } catch { saved = []; }
    responsesRef.current = saved; setResponses(saved);
    if (saved.length >= next.questions.length) {
      const pendingKey = "mc-multiplication:" + next.session_id;
      const payload = { session_id: next.session_id, answers: saved, total_elapsed_ms: saved.reduce((sum, row) => sum + row.elapsed_ms, 0) };
      window.localStorage.setItem(pendingKey, JSON.stringify(saved));
      window.localStorage.setItem(pendingKey + ":pending", JSON.stringify(payload));
      setResult({ mode: next.activity_type, correct: saved.filter((row) => row.status === "correct").length, total: next.questions.length, table: next.table_number });
      setActivity(null);
      return;
    }
    setQuestionIndex(saved.length); setAwaitingNext(false);
    questionStartedAt.current = performance.now();
    setSecondsLeft(5); setTimerActive(true);
    sessionStartedAt.current = performance.now();
  }, [me?.id]);

  useEffect(() => {
    if (!MULTIPLICATION_TABLE_ENABLED || !me || me.role !== "student" || busy || result || activity) return;
    let alive = true;
    const check = async () => {
      if (!alive || document.visibilityState !== "visible" || activityRef.current) return;
      try { await refreshActivity(); } catch { /* retry on the next poll */ }
    };
    void check();
    const timer = window.setInterval(() => void check(), 5000);
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { alive = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [me?.id, me?.role, busy, activeTab, screen.name, result, activity, refreshActivity]);

  useEffect(() => {
    if ((busy || !pageVisible) && activity) {
      // Leaving the challenge or minimising the app stops speech and the clock,
      // while preserving the current question and typed answer.
      window.speechSynthesis?.cancel();
      spokenPromptKey.current = "";
      questionStartedAt.current = 0;
      setTimerActive(false);
    } else if (pageVisible && !busy && activity && !awaitingNext && !result) {
      questionStartedAt.current = performance.now();
      setSecondsLeft(5);
      setTimerActive(true);
    }
  }, [busy, pageVisible, activity, awaitingNext, result]);

  useEffect(() => () => {
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  }, []);

  useEffect(() => {
    if (!activity || busy || !pageVisible || result || awaitingNext || questionIndex >= activity.questions.length) return;
    const key = activity.session_id + ":" + questionIndex;
    if (spokenPromptKey.current === key) return;
    spokenPromptKey.current = key;
    if (!questionStartedAt.current) questionStartedAt.current = performance.now();
    setSecondsLeft(5);
    setTimerActive(true);
    const prompt = activity.questions[questionIndex]?.prompt;
    if (prompt) speak(prompt.replace(/(\d+)\s*[×x]\s*(\d+)\s*=?/, (match, a, b) => a + " times " + b) + ".");
    return;
  }, [activity?.session_id, questionIndex, result, awaitingNext, busy, pageVisible, speak]);


  const syncBatch = async (session: MultiplicationActivity, rows: typeof responses) => {
    const key = "mc-multiplication:" + session.session_id;
    const totalElapsed = rows.reduce((sum, row) => sum + row.elapsed_ms, 0);
    const payload = { session_id: session.session_id, answers: rows, total_elapsed_ms: totalElapsed };
    window.localStorage.setItem(key, JSON.stringify(rows));
    try {
      if (!supabase || !navigator.onLine) throw new Error("offline");
      const { error: rpcError } = await supabase.rpc("mc_submit_multiplication_session_batch", {
        p_session_id: payload.session_id, p_answers: payload.answers, p_total_elapsed_ms: payload.total_elapsed_ms,
      });
      if (rpcError) throw rpcError;
      window.localStorage.removeItem(key); window.localStorage.removeItem(key + ":pending");
    } catch { window.localStorage.setItem(key + ":pending", JSON.stringify(payload)); }
  };
  const syncPending = async () => {
    if (!supabase || !navigator.onLine) return;
    for (let i=0;i<window.localStorage.length;i++) {
      const key=window.localStorage.key(i);
      if (!key?.startsWith("mc-multiplication:") || !key.endsWith(":pending")) continue;
      try {
        const payload=JSON.parse(window.localStorage.getItem(key)||"null");
        const { error: syncError }=await supabase.rpc("mc_submit_multiplication_session_batch",{
          p_session_id:payload.session_id,p_answers:payload.answers,p_total_elapsed_ms:payload.total_elapsed_ms
        });
        if (!syncError) { window.localStorage.removeItem(key); window.localStorage.removeItem(key.slice(0,-8)); }
      } catch { /* retry on reconnect */ }
    }
  };
  useEffect(() => {
    void syncPending();
    const online=()=>void syncPending();
    const visible=()=>{if(document.visibilityState==="visible") void syncPending();};
    window.addEventListener("online",online); document.addEventListener("visibilitychange",visible);
    const timer=window.setInterval(()=>void syncPending(),15000);
    return ()=>{window.removeEventListener("online",online);document.removeEventListener("visibilitychange",visible);window.clearInterval(timer);};
  }, []);
  const recordAnswer = async (raw: string, timedOut=false) => {
    if (!activity || checking || submitLock.current || !question) return;
    if (!timedOut && !/^\d+$/.test(raw.trim())) return;
    setChecking(true); setTimerActive(false); setError("");
    const elapsed=Math.max(0,Math.round(performance.now()-(questionStartedAt.current||performance.now())));
    // Mark locally on the phone. Progressive questions carry their answer with
    // the question; server-provided prompts are parsed locally as a safe fallback.
    const factors=question.prompt.match(/(\d+)\s*[×x*]\s*(\d+)/i);
    const expected=Number.isFinite(question.expected_answer)
      ? Number(question.expected_answer)
      : factors ? Number(factors[1])*Number(factors[2]) : -1;
    // The timer callback alone decides when time is up. A valid submitted answer
    // must not be turned into a timeout merely because WebView processing took >5s.
    const status: "correct"|"wrong"|"time_up" = timedOut ? "time_up" : Number(raw.trim())===expected ? "correct" : "wrong";
    const row={answer:timedOut ? -1 : Number(raw.trim()),elapsed_ms:elapsed,status};
    const rows=[...responsesRef.current,row];
    responsesRef.current=rows; setResponses(rows);
    window.localStorage.setItem("mc-multiplication:"+activity.session_id,JSON.stringify(rows));
    setAnswer(""); setFeedback(status==="correct"?"Correct":status==="wrong"?"Wrong":"Time Up"); setAwaitingNext(true);
    if(status==="correct") playCorrect(0.5); else if(status==="wrong") playWrong(0.5); else playTimeUp(0.5);
    if(rows.length>=activity.questions.length){
      submitLock.current=true;
      const correct = rows.filter(x=>x.status==="correct").length;
      if (activity.session_id.startsWith("local-progressive:")) {
        const progressKey = "mc-multiplication-progressive:" + me?.id;
        const activeKey = "mc-multiplication-offline-active:" + me?.id;
        const nextTable = correct >= 9 ? Math.min(12, (activity.table_number ?? 2) + 1) : (activity.table_number ?? 2);
        try {
          const saved = JSON.parse(window.localStorage.getItem(progressKey) || "{}") as { attempt?: number };
          window.localStorage.setItem(progressKey, JSON.stringify({ table: nextTable, attempt: saved.attempt ?? 1 }));
          window.localStorage.removeItem(activeKey);
          window.localStorage.removeItem("mc-multiplication:" + activity.session_id);
        } catch { /* The current session result remains visible even if storage is full. */ }
      } else {
        await syncBatch(activity,rows);
      }
      setResult({mode:activity.activity_type,correct,total:activity.questions.length,table:activity.table_number});
      setActivity(null); setChecking(false); submitLock.current=false; speak("Exercise complete."); return;
    }
    window.setTimeout(()=>{
      const next=rows.length; setQuestionIndex(next); setFeedback(""); setChecking(false);
      questionStartedAt.current=performance.now(); setSecondsLeft(5); setTimerActive(true);
      setAwaitingNext(false);
      // Keep the same answer input focused so Android leaves the keyboard open.
    },250);
  };
  useEffect(() => {
    if (!activity || busy || !pageVisible || result || checking || questionIndex >= activity.questions.length || !timerActive) return;
    if (!questionStartedAt.current) return;
    const tick = () => setSecondsLeft(Math.max(0, Math.ceil((5000 - (performance.now() - questionStartedAt.current)) / 1000)));
    tick();
    const interval = window.setInterval(tick, 100);
    const remaining = Math.max(0, 5000 - (performance.now() - questionStartedAt.current));
    const timer = window.setTimeout(() => { void recordAnswer("", true); }, remaining);
    return () => { window.clearTimeout(timer); window.clearInterval(interval); };
  }, [activity?.session_id, questionIndex, result, checking, activity?.seconds_per_question, timerActive, busy, pageVisible]);

  const submitNext = async () => { await recordAnswer(answer); };

  if (!MULTIPLICATION_TABLE_ENABLED || !me || me.role !== "student" || busy || (!activity && !result)) return null;
  const question = activity?.questions?.[questionIndex];
  const closeFinished = () => { setResult(null); setActivity(null); setAnswer(""); setFeedback(""); setResponses([]); responsesRef.current=[]; questionStartedAt.current=0; sessionStartedAt.current=0; };
  return (
    <div className="fixed inset-x-0 top-0 z-[80] flex justify-center overflow-hidden bg-black/70 p-2"
      style={{ height: visibleHeight }} role="dialog" aria-modal="true" aria-label="Multiplication table activity">
      <div className="w-full max-w-md overflow-y-auto overscroll-contain" style={{ maxHeight: Math.max(160, visibleHeight - 16) }}>
      <Card className="w-full space-y-2 p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-wide text-clinic">Mathematics Clinic</p>
          {result ? <span className="text-xs font-semibold text-muted">Completed</span> : <span className="text-xs font-semibold text-muted">Personal progress</span>}
        </div>
        {result ? (
          <>
            <h2 className="font-display text-2xl text-navy">{result.mode === "progressive" ? "Your table progress" : "Hourly challenge submitted"}</h2>
            <p className="text-2xl font-bold text-navy">You scored {result.correct} out of {result.total}.</p>
            {result.mode === "progressive" ? (
              <p className="text-sm text-muted">
                {result.correct >= 9
                  ? result.table === 12
                    ? "You have reached the mastery target for all multiplication tables from 2 to 12. Excellent work."
                    : "You have mastered multiplication table " + result.table + " to a fair level. Your next progressive session will move to table " + ((result.table ?? 2) + 1) + "."
                  : "You have not mastered multiplication table " + result.table + " yet. You scored " + result.correct + " out of 12. You need at least 9 correct answers to move to table " + ((result.table ?? 2) + 1) + ", so we will give you table " + result.table + " again for more practice."}
              </p>
            ) : (
              <p className="text-sm text-muted">Your state and national positions will be calculated when this hour closes and sent to your notifications.</p>
            )}
            <Btn className="w-full" tone="clinic" onClick={closeFinished}>Finish</Btn>
          </>
        ) : activity ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl text-navy">{activity.activity_type === "progressive" ? "Progressive table " + activity.table_number : "Multiplication table challenge"}</h2>
              <MultiplicationBackgroundMusic userId={me.id} listening={busy || !pageVisible} />
            </div>
            <div className="flex items-center justify-between"><p className="text-xs font-bold text-muted">{questionIndex + 1} / {activity.questions.length}</p><p className="rounded-full bg-mist px-3 py-1 text-sm font-extrabold tabular-nums text-navy">{secondsLeft}s</p></div>
            <div className="rounded-2xl bg-mist px-3 py-3 text-center">
              <p className="text-3xl font-extrabold leading-tight tabular-nums text-navy">{question?.prompt ?? "Preparing your question…"}</p>

            </div>
            {awaitingNext ? (
              <div className="rounded-xl bg-mist p-3 text-center">
                <p className="font-semibold text-navy">{feedback}</p>
              </div>
            ) : null}
            <div className="flex items-center gap-2">
              <Btn tone="clinic" className="min-h-14 shrink-0 rounded-2xl px-4 text-base font-extrabold shadow-md"
                disabled={checking || (!awaitingNext && (!/^\d+$/.test(answer.trim()) || !question))}
                onClick={() => void submitNext()}>
                {checking ? "Saving…" : "Submit"}
              </Btn>
              <input ref={answerInput} inputMode="numeric" type="text" pattern="[0-9]*" enterKeyHint="done"
                value={answer}
                onChange={(event) => setAnswer(event.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
                placeholder="" aria-label="Answer box"
                className="min-h-14 min-w-0 flex-1 rounded-2xl border-2 border-line bg-card px-3 text-xl font-bold text-ink text-center" />

            </div>
            {!awaitingNext ? (
              <p className="text-center text-xs text-muted">
                Enter your answer and tap Submit.
              </p>
            ) : null}
            {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
          </>
        ) : null}
      </Card>
      </div>
    </div>
  );
}
