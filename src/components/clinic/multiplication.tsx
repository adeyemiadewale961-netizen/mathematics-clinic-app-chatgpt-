import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Mic, MicOff, Volume2 } from "lucide-react";
import { Btn, Card } from "@/components/clinic/chrome";
import { playCorrect, playWrong } from "@/lib/clinic/audio";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";
import { MultiplicationBackgroundMusic } from "@/components/clinic/multiplication-music";

type SpeechRecognitionLike = {
  lang: string; interimResults: boolean; maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null; onend: (() => void) | null; start: () => void; stop: () => void;
};
type SpeechWindow = Window & { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
type MultiplicationActivity = {
  available: boolean; activity_type: "progressive" | "hourly_challenge"; session_id: string;
  table_number?: number; questions: { prompt: string }[]; question_index: number;
  correct_count: number; awaiting_next: boolean; seconds_per_question: number; expires_at: string;
};

function spokenNumber(value: string): number | null {
  const raw = value.toLowerCase().replace(/[^a-z0-9 -]/g, " ").replace(/-/g, " ").trim()
    .split(/(?: is | equals | equal to )/).pop() ?? "";
  if (/^\d+$/.test(raw)) return Number(raw);
  const numbers: Record<string, number> = {
    zero:0, oh:0, one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9,
    ten:10, eleven:11, twelve:12, thirteen:13, fourteen:14, fifteen:15, sixteen:16,
    seventeen:17, eighteen:18, nineteen:19, twenty:20, thirty:30, forty:40, fifty:50,
    sixty:60, seventy:70, eighty:80, ninety:90,
  };
  let current = 0;
  for (const word of raw.split(/\s+/).filter((part) => part && part !== "and")) {
    if (word === "hundred") { current = Math.max(1, current) * 100; continue; }
    if (numbers[word] === undefined) return null;
    current += numbers[word];
  }
  return current <= 144 ? current : null;
}

export function MultiplicationChallenge() {
  const me = useClinic((s) => s.me());
  const activeTab = useClinic((s) => s.activeTab);
  const stacks = useClinic((s) => s.stacks);
  const [activity, setActivity] = useState<MultiplicationActivity | null>(null);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const [listening, setListening] = useState(false);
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
  const [visibleHeight, setVisibleHeight] = useState(() =>
    typeof window === "undefined" ? 640 : Math.round(window.visualViewport?.height ?? window.innerHeight)
  );
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const answerInput = useRef<HTMLInputElement | null>(null);
  const spokenPromptKey = useRef("");
  const activityRef = useRef<MultiplicationActivity | null>(null);
  const screen = stacks[activeTab]?.at(-1) ?? { name: "home" as const };
  const busy = ["practice", "session", "review", "video", "live", "comp", "competitions", "assignments", "assignment", "call", "lessons", "bank", "bankdesk"].includes(screen.name);

  useEffect(() => { activityRef.current = activity; }, [activity]);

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

  useEffect(() => {
    if (!activity || result || awaitingNext) return;
    const focus = window.setTimeout(() => {
      answerInput.current?.focus({ preventScroll: true });
    }, 120);
    return () => window.clearTimeout(focus);
  }, [activity?.session_id, questionIndex, result, awaitingNext]);

  const speak = useCallback((text: string, onEnd?: () => void) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return false;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-NG";
    utterance.rate = 0.92;
    const voices = window.speechSynthesis.getVoices();
    utterance.voice = voices.find((voice) => voice.lang.toLowerCase() === "en-ng")
      ?? voices.find((voice) => voice.lang.toLowerCase().startsWith("en-gb"))
      ?? voices.find((voice) => voice.lang.toLowerCase().startsWith("en")) ?? null;
    if (onEnd) { utterance.onend = onEnd; utterance.onerror = onEnd; }
    window.speechSynthesis.speak(utterance);
    return true;
  }, []);

  const startListening = useCallback(() => {
    const Speech = (window as SpeechWindow).SpeechRecognition || (window as SpeechWindow).webkitSpeechRecognition;
    if (!Speech) { setError("Voice answers are not supported on this device. Type your answer instead."); return; }
    setError("");
    const recorder = new Speech();
    recorder.lang = "en-NG";
    recorder.interimResults = false;
    recorder.maxAlternatives = 1;
    recorder.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? "";
      const parsed = spokenNumber(transcript);
      setAnswer(parsed === null ? transcript : String(parsed));
      setListening(false);
    };
    recorder.onerror = () => { setListening(false); setError("I could not hear that clearly. Tap the microphone to try again, or type the answer."); };
    recorder.onend = () => setListening(false);
    recognition.current = recorder;
    setListening(true);
    try { recorder.start(); } catch { setListening(false); setError("The microphone could not start. Check microphone permission or type the answer."); }
  }, []);

  const soundReadyCue = useCallback(() => {
    try {
      const AudioContextClass = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioContextClass) {
        const context = new AudioContextClass();
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.frequency.value = 880; gain.gain.value = 0.08;
        oscillator.connect(gain); gain.connect(context.destination);
        oscillator.start(); oscillator.stop(context.currentTime + 0.16);
        oscillator.onended = () => { void context.close(); };
        startListening();
        return;
      }
    } catch { /* microphone can still start without the tone */ }
    startListening();
  }, [startListening]);

  const refreshActivity = useCallback(async () => {
    let next: (MultiplicationActivity & { available: boolean }) | null = null;
    try {
      if (!supabase) throw new Error("offline");
      const { data, error: rpcError } = await supabase.rpc("mc_get_multiplication_activity");
      if (rpcError) throw rpcError;
      next = { ...(data as MultiplicationActivity & { available: boolean }), seconds_per_question: 5 };
    } catch {
      try {
        const cached = window.localStorage.getItem("mc-multiplication-active:" + me?.id);
        if (cached) next = { ...(JSON.parse(cached) as MultiplicationActivity & { available: boolean }), seconds_per_question: 5 };
      } catch { next = null; }
    }
    if (!next?.available) return;
    window.localStorage.setItem("mc-multiplication-active:" + me?.id, JSON.stringify(next));
    setActivity(next);
    let saved: typeof responses = [];
    try { saved = JSON.parse(window.localStorage.getItem("mc-multiplication:" + next.session_id) || "[]"); } catch { saved = []; }
    responsesRef.current = saved; setResponses(saved); setQuestionIndex(saved.length); setAwaitingNext(false);
    questionStartedAt.current = 0;
    setSecondsLeft(5); setTimerActive(false);
    sessionStartedAt.current = performance.now();
  }, [me?.id]);

  useEffect(() => {
    if (!me || me.role !== "student" || busy || result || activity) return;
    let alive = true;
    const check = async () => {
      if (!alive || document.visibilityState !== "visible" || activityRef.current) return;
      try { await refreshActivity(); } catch { /* retry on the next poll */ }
    };
    void check();
    const timer = window.setInterval(() => void check(), 12000);
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { alive = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [me?.id, me?.role, busy, activeTab, screen.name, result, activity, refreshActivity]);

  useEffect(() => {
    if (busy && activity) {
      recognition.current?.stop(); setListening(false); setActivity(null);
      spokenPromptKey.current = "";
      setAwaitingNext(false); setAnswer("");
    }
  }, [busy, activity]);

  useEffect(() => () => {
    recognition.current?.stop();
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  }, []);

  useEffect(() => {
    if (!activity || result || awaitingNext) return;
    const question = activity.questions?.[questionIndex];
    if (!question) return;
    const key = activity.session_id + ":" + questionIndex;
    if (spokenPromptKey.current === key) return;
    spokenPromptKey.current = key;
    // Questions are visual-first; typing never waits for speech or a tone.
  }, [activity, questionIndex, result, awaitingNext, speak, soundReadyCue]);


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
    if (!timedOut && !/^\\d+$/.test(raw.trim())) return;
    setChecking(true); setTimerActive(false); setError("");
    const elapsed=Math.max(0,Math.round(performance.now()-(questionStartedAt.current||performance.now())));
    const factors=question.prompt.match(/(\\d+)\\s*[×x]\\s*(\\d+)/);
    const expected=factors ? Number(factors[1])*Number(factors[2]) : -1;
    const status: "correct"|"wrong"|"time_up" = timedOut || elapsed>5000 ? "time_up" : Number(raw.trim())===expected ? "correct" : "wrong";
    const row={answer:timedOut ? -1 : Number(raw.trim()),elapsed_ms:elapsed,status};
    const rows=[...responsesRef.current,row];
    responsesRef.current=rows; setResponses(rows);
    window.localStorage.setItem("mc-multiplication:"+activity.session_id,JSON.stringify(rows));
    setAnswer(""); setFeedback(status==="correct"?"Correct":status==="wrong"?"Wrong":"Time Up");
    if(status==="correct") playCorrect(); else playWrong();
    if(rows.length>=activity.questions.length){
      submitLock.current=true; await syncBatch(activity,rows);
      setResult({mode:activity.activity_type,correct:rows.filter(x=>x.status==="correct").length,total:activity.questions.length,table:activity.table_number});
      setActivity(null); setChecking(false); submitLock.current=false; speak("Exercise complete."); return;
    }
    window.setTimeout(()=>{
      const next=rows.length; setQuestionIndex(next); setFeedback(""); setChecking(false);
      questionStartedAt.current=performance.now(); setSecondsLeft(5); setTimerActive(true);
      const prompt=activity.questions[next]?.prompt;
      if(prompt) speak(prompt.replace(/(\\d+)\\s*[×x]\\s*(\\d+)\\s*=?/,(m,a,b)=>a+" times "+b)+".");
      window.setTimeout(()=>answerInput.current?.focus({preventScroll:true}),70);
    },250);
  };
  useEffect(() => {
    if (!activity || result || checking || questionIndex >= activity.questions.length) return;
    if (!questionStartedAt.current) questionStartedAt.current = performance.now();
    if (!questionStartedAt.current) return;
    const tick = () => setSecondsLeft(Math.max(0, Math.ceil((5000 - (performance.now() - questionStartedAt.current)) / 1000)));
    tick();
    const interval = window.setInterval(tick, 100);
    const remaining = Math.max(0, 5000 - (performance.now() - questionStartedAt.current));
    const timer = window.setTimeout(() => { void recordAnswer("", true); }, remaining);
    return () => { window.clearTimeout(timer); window.clearInterval(interval); };
  }, [activity?.session_id, questionIndex, result, checking, activity?.seconds_per_question, timerActive]);

  const submitNext = async () => { await recordAnswer(answer); };

  if (!me || me.role !== "student" || busy || (!activity && !result)) return null;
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
            <p className="text-4xl font-bold tabular-nums text-navy">{result.correct} / {result.total}</p>
            {result.mode === "progressive" ? (
              <p className="text-sm text-muted">
                {result.correct >= 9
                  ? result.table === 12
                    ? "You have reached the mastery target for all multiplication tables from 2 to 12. Excellent work."
                    : "You have mastered multiplication table " + result.table + " to a fair level. Your next progressive session will move to table " + ((result.table ?? 2) + 1) + "."
                  : "Keep practising multiplication table " + result.table + ". You need at least 9 correct answers out of 12 to move to the next table."}
              </p>
            ) : (
              <p className="text-sm text-muted">Your state and national positions will be calculated when this hour closes and sent to your notifications.</p>
            )}
            <Btn className="w-full" tone="clinic" onClick={closeFinished}>Finish</Btn>
          </>
        ) : activity ? (
          <>
            <MultiplicationBackgroundMusic userId={me.id} listening={listening} />
            <h2 className="font-display text-2xl text-navy">
              {activity.activity_type === "progressive" ? "Progressive table " + activity.table_number : "Multiplication table challenge"}
            </h2>
            <div className="flex items-center justify-between"><p className="text-xs font-bold text-muted">{questionIndex + 1} / {activity.questions.length}</p><p className="rounded-full bg-mist px-3 py-1 text-sm font-extrabold tabular-nums text-navy">{secondsLeft}s</p></div>
            <div className="rounded-2xl bg-mist px-3 py-3 text-center">
              <p className="text-3xl font-extrabold leading-tight tabular-nums text-navy">{question?.prompt ?? "Loading question…"}</p>
              <button type="button" onClick={() => question && speak(question.prompt.replace(/×/g, " times ").replace(/=/g, " equals ") + ". Speak your answer after the tone.", soundReadyCue)}
                className="mx-auto mt-3 inline-flex min-h-10 items-center gap-2 rounded-full border border-line px-4 text-sm font-semibold text-navy" aria-label="Read question aloud">
                <Volume2 className="size-4" /> Read question aloud
              </button>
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
              <input ref={answerInput} autoFocus inputMode="numeric" type="text" pattern="[0-9]*" enterKeyHint="done"
                onFocus={() => { if (!questionStartedAt.current && !checking) { questionStartedAt.current = performance.now(); setSecondsLeft(5); setTimerActive(true); } }}
                onClick={(event) => { event.currentTarget.focus(); }}
                value={answer} disabled={checking}
                onChange={(event) => setAnswer(event.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
                placeholder="" aria-label="Answer box"
                className="min-h-14 min-w-0 flex-1 rounded-2xl border-2 border-line bg-card px-3 text-xl font-bold text-ink text-center" />
              {!awaitingNext ? (
                <button type="button" aria-label={listening ? "Stop voice input" : "Speak answer"}
                  onClick={() => listening ? recognition.current?.stop() : startListening()}
                  className={`flex size-12 shrink-0 items-center justify-center rounded-xl ${listening ? "bg-miss text-white" : "bg-clinic text-white"}`}>
                  {listening ? <MicOff className="size-6" /> : <Mic className="size-6" />}
                </button>
              ) : null}
            </div>
            {!awaitingNext ? (
              <p className="text-center text-xs text-muted">
                {listening ? "Listening… speak your answer now." : "Enter your answer and tap Submit."}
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
