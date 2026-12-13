import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, Volume2 } from "lucide-react";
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
  const [feedback, setFeedback] = useState("");
  const [result, setResult] = useState<{ mode: "progressive" | "hourly_challenge"; correct: number; total: number; table?: number } | null>(null);
  const [error, setError] = useState("");
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const answerInput = useRef<HTMLInputElement | null>(null);
  const spokenPromptKey = useRef("");
  const activityRef = useRef<MultiplicationActivity | null>(null);
  const screen = stacks[activeTab]?.at(-1) ?? { name: "home" as const };
  const busy = ["practice", "session", "review", "video", "live", "comp", "competitions", "assignments", "assignment", "call", "lessons", "bank", "bankdesk"].includes(screen.name);

  useEffect(() => { activityRef.current = activity; }, [activity]);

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
    if (!supabase) return;
    const { data, error: rpcError } = await supabase.rpc("mc_get_multiplication_activity");
    if (rpcError) throw rpcError;
    const next = data as MultiplicationActivity & { available: boolean };
    if (!next?.available) return;
    setActivity(next);
    setQuestionIndex(next.awaiting_next ? Math.max(0, next.question_index - 1) : next.question_index);
    setAwaitingNext(Boolean(next.awaiting_next));
    if (next.awaiting_next) setFeedback("Your answer has been saved. Press Next to continue.");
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
    const spokenQuestion = question.prompt.replace(/×/g, " times ").replace(/=/g, " equals ");
    if (!speak(spokenQuestion + ". Speak your answer after the tone.", soundReadyCue)) soundReadyCue();
  }, [activity, questionIndex, result, awaitingNext, speak, soundReadyCue]);

  const submitNext = async () => {
    if (!supabase || !activity || checking || awaitingNext || !/^\d+$/.test(answer.trim())) return;
    setChecking(true); setError("");
    try {
      const { data, error: rpcError } = await supabase.rpc("mc_submit_multiplication_session_answer", {
        p_session_id: activity.session_id, p_answer: Number(answer.trim()),
      });
      if (rpcError) throw rpcError;
      const response = data as { correct: boolean; completed: boolean; correct_count: number; total: number; question_number: number; time_expired?: boolean };
      const feedbackText = response.correct ? "Correct. Well done." : response.time_expired
        ? "Time is up. That answer was not counted as correct." : "That is not correct. Keep going.";
      if (response.correct) playCorrect(); else playWrong();
      if (response.completed) {
        speak(feedbackText);
        setResult({ mode: activity.activity_type, correct: response.correct_count, total: response.total, table: activity.table_number });
        setActivity(null); setAwaitingNext(false);
      } else {
        setAwaitingNext(true);
        setFeedback(feedbackText);
        const { data: advanced, error: advanceError } = await supabase.rpc("mc_advance_multiplication_session", { p_session_id: activity.session_id });
        if (advanceError) throw advanceError;
        if (advanced === true) {
          const nextIndex = response.question_number;
          const nextPrompt = activity.questions[nextIndex]?.prompt;
          spokenPromptKey.current = activity.session_id + ":" + nextIndex;
          setQuestionIndex(nextIndex); setAwaitingNext(false); setFeedback(""); setAnswer("");
          const readNext = () => {
            if (nextPrompt) {
              const spokenQuestion = nextPrompt.replace(/×/g, " times ").replace(/=/g, " equals ");
              if (!speak(spokenQuestion + ". Speak your answer after the tone.", soundReadyCue)) soundReadyCue();
            }
          };
          if (!speak(feedbackText, readNext)) readNext();
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your answer could not be checked. Please try again.");
    } finally { setChecking(false); }
  };

  const nextQuestion = async () => {
    if (!supabase || !activity || !awaitingNext || checking) return;
    setChecking(true);
    try {
      const { data, error: rpcError } = await supabase.rpc("mc_advance_multiplication_session", { p_session_id: activity.session_id });
      if (rpcError) throw rpcError;
      if (data !== true) throw new Error("The next question could not be opened. Please try again.");
      setQuestionIndex((value) => value + 1); setAwaitingNext(false); setFeedback(""); setAnswer("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The next question could not be opened.");
    } finally { setChecking(false); }
  };

  const cancelHourly = async () => {
    if (!supabase || !activity || activity.activity_type !== "hourly_challenge") return;
    setChecking(true);
    try {
      const { error: rpcError } = await supabase.rpc("mc_cancel_hourly_multiplication_session", { p_session_id: activity.session_id });
      if (rpcError) throw rpcError;
      recognition.current?.stop(); setActivity(null); setAnswer(""); setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The challenge could not be cancelled.");
    } finally { setChecking(false); }
  };

  if (!me || me.role !== "student" || busy || (!activity && !result)) return null;
  const question = activity?.questions?.[questionIndex];
  const closeFinished = () => { setResult(null); setActivity(null); setAnswer(""); setFeedback(""); };
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-3" role="dialog" aria-modal="true" aria-label="Multiplication table activity">
      <Card className="w-full max-w-md space-y-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-wide text-clinic">Mathematics Clinic</p>
          {result ? <span className="text-xs font-semibold text-muted">Completed</span> : activity?.activity_type === "hourly_challenge" ? (
            <Btn tone="ghost" disabled={checking} onClick={() => void cancelHourly()}><X className="size-4" />Cancel</Btn>
          ) : <span className="text-xs font-semibold text-muted">Personal progress</span>}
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
            <p className="text-sm text-muted">
              {activity.activity_type === "progressive"
                ? "Twelve different questions from this table. Complete the session to build your personal mastery record."
                : "Five questions for the hourly state and national challenge. You may cancel this round; cancelled or missed rounds are not carried forward."}
            </p>
            <div className="rounded-2xl bg-mist px-4 py-7 text-center">
              <p className="text-xs font-semibold text-muted">QUESTION {questionIndex + 1} OF {activity.questions.length}</p>
              <p className="mt-2 text-4xl font-bold tabular-nums text-navy">{question?.prompt ?? "Loading question…"}</p>
              <button type="button" onClick={() => question && speak(question.prompt.replace(/×/g, " times ").replace(/=/g, " equals ") + ". Speak your answer after the tone.", soundReadyCue)}
                className="mx-auto mt-3 inline-flex min-h-10 items-center gap-2 rounded-full border border-line px-4 text-sm font-semibold text-navy" aria-label="Read question aloud">
                <Volume2 className="size-4" /> Read question aloud
              </button>
            </div>
            {awaitingNext ? (
              <div className="rounded-xl bg-mist p-3 text-center">
                <p className="font-semibold text-navy">{feedback}</p>
                <Btn className="mt-3 w-full" tone="clinic" disabled={checking} onClick={() => void nextQuestion()}>Next question</Btn>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <button type="button" aria-label={listening ? "Stop voice input" : "Speak answer"} onClick={() => listening ? recognition.current?.stop() : startListening()}
                    className={`flex size-16 shrink-0 items-center justify-center rounded-full ${listening ? "bg-miss text-white" : "bg-clinic text-white"}`}>
                    {listening ? <MicOff className="size-8" /> : <Mic className="size-8" />}
                  </button>
                  <input inputMode="numeric" type="number" min="0" max="144" value={answer} onChange={(event) => setAnswer(event.target.value)}
                    placeholder="Speak or type your answer" aria-label="Your answer" className="min-h-14 min-w-0 flex-1 rounded-2xl border border-line bg-card px-3 text-lg font-semibold text-ink" />
                </div>
                <p className="text-center text-xs text-muted">
                  {listening ? "Listening… speak your answer now." : "You have " + activity.seconds_per_question + " seconds for each answer. Press Next to submit what you said."}
                </p>
                {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
                <Btn className="w-full" tone="clinic" disabled={checking || !/^\d+$/.test(answer.trim()) || !question} onClick={() => void submitNext()}>
                  <Check className="size-5" />{checking ? "Checking…" : "Next"}
                </Btn>
              </>
            )}
            {!awaitingNext && error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
          </>
        ) : null}
      </Card>
    </div>
  );
}
