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
  const [questionTimeLimit, setQuestionTimeLimit] = useState(7);
  const [countdown, setCountdown] = useState(7);
  const [questionTimerReady, setQuestionTimerReady] = useState(false);
  const autoSubmitKey = useRef("");
  const [awaitingNext, setAwaitingNext] = useState(false);
  const [feedback, setFeedback] = useState("");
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

  // Read multiplication questions aloud with the clearest available English male voice.
  // Android WebView exposes the voices installed on the device; prefer explicitly male voices.
  const speak = useCallback((text: string, onEnd?: () => void) => {
    if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") return false;
    const synthesis = window.speechSynthesis;
    synthesis.cancel();
    const voices = synthesis.getVoices();
    const englishVoices = voices.filter((voice) => /^en([_-]|$)/i.test(voice.lang) && !/female|woman/i.test(voice.name));
    const maleVoice = englishVoices.find((voice) =>
      /male|david|mark|daniel|george|james|guy|ryan|arthur|oliver|tom|fred|matthew|alex/i.test(voice.name)
    ) ?? englishVoices.find((voice) => /google|microsoft|english/i.test(voice.name));
    const utterance = new SpeechSynthesisUtterance(text);
    if (maleVoice) utterance.voice = maleVoice;
    utterance.lang = maleVoice?.lang ?? "en-GB";
    utterance.rate = 0.98;
    utterance.pitch = 1.12;
    utterance.volume = 1;
    if (onEnd) utterance.onend = onEnd;
    synthesis.speak(utterance);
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
    if (!supabase) return;
    const { data, error: rpcError } = await supabase.rpc("mc_get_multiplication_activity");
    if (rpcError) throw rpcError;
    const next = data as MultiplicationActivity & { available: boolean };
    if (!next?.available) return;
    if (next.awaiting_next) {
      const { data: advanced, error: advanceError } = await supabase.rpc("mc_advance_multiplication_session", { p_session_id: next.session_id });
      if (advanceError) throw advanceError;
      if (advanced !== true) throw new Error("The next multiplication question could not be resumed.");
    }
    setActivity(next);
    setQuestionIndex(next.question_index);
    setAwaitingNext(false);
    setAnswer("");
    setFeedback("");
  }, []);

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
    const spokenQuestion = question.prompt.replace(/(\\d+)\\s*[×x]\\s*(\\d+)\\s*=?/, (_match, left: string, right: string) => `${left} times ${right}`);
    speak(spokenQuestion);
  }, [activity, questionIndex, result, awaitingNext, speak, soundReadyCue]);

  const question = activity?.questions?.[questionIndex];

  const submitNext = async (forcedAnswer?: number) => {
    if (!supabase || !activity || checking || awaitingNext || (forcedAnswer === undefined && !/^\d+$/.test(answer.trim()))) return;
    const submittedAnswer = forcedAnswer ?? Number(answer.trim());
    setChecking(true); setError("");
    try {
      const { data, error: rpcError } = await supabase.rpc("mc_submit_multiplication_session_answer", {
        p_session_id: activity.session_id, p_answer: submittedAnswer,
      });
      if (rpcError) throw rpcError;
      const response = data as { correct: boolean; completed: boolean; correct_count: number; total: number; question_number: number; time_expired?: boolean };
      const feedbackText = response.correct ? "Correct" : "Wrong";
      if (response.correct) playCorrect(); else playWrong();
      if (response.completed) {
        speak(response.correct ? "Correct. Session complete." : "Wrong. Session complete.");
        setResult({ mode: activity.activity_type, correct: response.correct_count, total: response.total, table: activity.table_number });
        setActivity(null); setAwaitingNext(false);
      } else {
        setAwaitingNext(true);
        setFeedback(feedbackText + ". Next question.");
        const { data: advanced, error: advanceError } = await supabase.rpc("mc_advance_multiplication_session", { p_session_id: activity.session_id });
        if (advanceError) throw advanceError;
        if (advanced === true) {
          const nextIndex = response.question_number;
          const nextPrompt = activity.questions[nextIndex]?.prompt;
          spokenPromptKey.current = activity.session_id + ":" + nextIndex;
          setQuestionIndex(nextIndex); setAwaitingNext(false); setFeedback(""); setAnswer("");
          if (nextPrompt) {
            const spokenQuestion = nextPrompt
              .replace(/(\d+)\s*[×x]\s*(\d+)\s*=?/, (_, left: string, right: string) => {
                const words = ["zero","one","two","three","four","five","six","seven","eight","nine","ten","eleven","twelve"];
                const a = Number(left); const b = Number(right);
                return `${words[a] ?? left} times ${words[b] ?? right}`;
              });
            speak(feedbackText + ". Next question. " + spokenQuestion + ".");
          }
          window.setTimeout(() => answerInput.current?.focus({ preventScroll: true }), 80);
        }
      }
    } catch (cause) {
      autoSubmitKey.current = "";
      setError(cause instanceof Error ? cause.message : "Your answer could not be checked. Please try again.");
    } finally { setChecking(false); }
  };

  useEffect(() => {
    if (!activity || !question || result || awaitingNext || checking) return;
    let active = true;
    setQuestionTimeLimit(activity.seconds_per_question || 7);
    setQuestionTimerReady(false);
    if (supabase) {
      void supabase.rpc("mc_get_multiplication_question_time_limit", { p_session_id: activity.session_id })
        .then(({ data, error: rpcError }) => {
          if (active) {
            if (!rpcError && Number.isFinite(Number(data))) setQuestionTimeLimit(Math.max(1, Number(data)));
            setQuestionTimerReady(true);
          }
        });
    } else setQuestionTimerReady(true);
    return () => { active = false; };
  }, [activity?.session_id, questionIndex, question?.prompt, result, awaitingNext, checking]);

  useEffect(() => {
    if (!activity || !question || result || awaitingNext || checking || !questionTimerReady) return;
    const key = activity.session_id + ":" + questionIndex;
    const duration = Math.max(1, questionTimeLimit);
    const startedAt = Date.now();
    setCountdown(duration);
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, duration - Math.floor((Date.now() - startedAt) / 1000));
      setCountdown(remaining);
      if (remaining === 0) {
        window.clearInterval(timer);
        if (autoSubmitKey.current !== key) {
          autoSubmitKey.current = key;
          void submitNext(-1);
        }
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [activity?.session_id, questionIndex, question?.prompt, questionTimeLimit, questionTimerReady, result, awaitingNext, checking]);

  useEffect(() => {
    if (!activity || !question || result || awaitingNext || checking || !answer.trim()) return;
    const match = question.prompt.match(/(\d+)\s*[×x]\s*(\d+)/i);
    if (!match) return;
    const expected = Number(match[1]) * Number(match[2]);
    const digits = answer.trim();
    const ready = expected < 10 ? digits.length >= 1 : digits.length >= 2;
    if (!ready) return;
    const key = activity.session_id + ":" + questionIndex;
    if (autoSubmitKey.current === key) return;
    autoSubmitKey.current = key;
    void submitNext(Number(digits));
  }, [answer, activity?.session_id, questionIndex, question?.prompt, result, awaitingNext, checking]);




  if (!me || me.role !== "student" || busy || (!activity && !result)) return null;
  const closeFinished = () => { setResult(null); setActivity(null); setAnswer(""); setFeedback(""); };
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
            <div className="flex items-center justify-between text-xs font-bold text-muted"><span>{questionIndex + 1} / {activity.questions.length}</span><span className="rounded-full bg-clinic/10 px-3 py-1 text-clinic">Time: {countdown}</span></div>
            <div className="rounded-2xl bg-mist px-3 py-3 text-center">
              <p className="text-3xl font-extrabold leading-tight tabular-nums text-navy">{question?.prompt ?? "Loading question…"}</p>
              <button type="button" onClick={() => { if (question) speak(question.prompt.replace(/(\\d+)\\s*[×x]\\s*(\\d+)\\s*=?/, (_match, left: string, right: string) => `${left} times ${right}`)); }} className="mx-auto mt-3 inline-flex min-h-10 items-center gap-2 rounded-full border border-line px-4 text-sm font-semibold text-muted" aria-label="Read multiplication question aloud">
                <Volume2 className="size-4" /> Bright male read-aloud · tap to repeat
              </button>
            </div>
            {awaitingNext ? (
              <div className="rounded-xl bg-mist p-3 text-center">
                <p className="font-semibold text-navy">{feedback}</p>
              </div>
            ) : null}
            <div className="sticky bottom-0 z-10 flex items-center gap-2 bg-card py-2 pb-[env(safe-area-inset-bottom)]">
              <input ref={answerInput} autoFocus inputMode="numeric" type="text" pattern="[0-9]*" enterKeyHint="done"
                value={answer} disabled={awaitingNext || checking}
                onFocus={(event) => { const input = event.currentTarget; window.setTimeout(() => input.scrollIntoView({ block: "center", behavior: "smooth" }), 120); }}
                onChange={(event) => setAnswer(event.target.value.replace(/[^0-9]/g, "").slice(0, 2))}
                placeholder="Answer" aria-label="Answer box"
                className="min-h-14 min-w-0 flex-1 rounded-2xl border-2 border-line bg-card px-3 text-xl font-bold text-ink text-center" />
              <button type="button" aria-label={listening ? "Stop voice input" : "Speak answer"}
                  onClick={() => listening ? recognition.current?.stop() : startListening()}
                  className={`flex size-12 shrink-0 items-center justify-center rounded-xl ${listening ? "bg-miss text-white" : "bg-clinic text-white"}`}>
                  {listening ? <MicOff className="size-6" /> : <Mic className="size-6" />}
                </button>
            </div>
            {!awaitingNext ? (
              <p className="text-center text-xs text-muted">
                {listening ? "Listening… speak your answer now." : "Answer within the time limit. The next question opens automatically."}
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
