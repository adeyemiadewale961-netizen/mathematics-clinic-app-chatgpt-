import { useEffect, useRef, useState } from "react";
import { Check, Mic, MicOff, Volume2 } from "lucide-react";
import { Btn, Card } from "@/components/clinic/chrome";
import { playCorrect, playWrong } from "@/lib/clinic/audio";
import { getCurrentMultiplicationRound, submitMultiplicationAnswer, type MultiplicationRound } from "@/lib/clinic/backend-auth";
import { useClinic } from "@/lib/clinic/store";

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

function spokenNumber(value: string): number | null {
  const raw = (value.toLowerCase().replace(/[^a-z0-9 -]/g, " ").replace(/-/g, " ").trim().split(/(?: is | equals | equal to )/).pop() ?? "");
  if (/^\d+$/.test(raw)) return Number(raw);
  const numbers: Record<string, number> = {
    zero:0,oh:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,
    ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,
    seventeen:17,eighteen:18,nineteen:19,twenty:20,thirty:30,forty:40,fifty:50,
    sixty:60,seventy:70,eighty:80,ninety:90,
  };
  let current = 0;
  for (const word of raw.split(/\s+/).filter((part) => part && part !== "and")) {
    if (word === "hundred") { current = Math.max(1,current) * 100; continue; }
    if (numbers[word] === undefined) return null;
    current += numbers[word];
  }
  return current <= 144 ? current : null;
}

export function MultiplicationChallenge() {
  const me = useClinic((s) => s.me());
  const activeTab = useClinic((s) => s.activeTab);
  const stacks = useClinic((s) => s.stacks);
  const [round, setRound] = useState<MultiplicationRound | null>(null);
  const [answered, setAnswered] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [answer, setAnswer] = useState("");
  const [listening, setListening] = useState(false);
  const [checking, setChecking] = useState(false);
  const [submittedFeedback, setSubmittedFeedback] = useState<string | null>(null);
  const [result, setResult] = useState<{ rank: number; total: number; points: number; elapsed: number } | null>(null);
  const [error, setError] = useState("");
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const spokenPromptKey = useRef("");
  const spokenFeedback = useRef("");
  const screen = stacks[activeTab]?.at(-1) ?? { name: "home" as const };
  const busy = ["video","live","session","review","comp","competitions","call"].includes(screen.name);

  useEffect(() => {
    if (!me || me.role !== "student") return;
    let alive = true;
    const check = async () => {
      if (!alive || document.visibilityState !== "visible" || busy || result || round) return;
      try {
        const next = await getCurrentMultiplicationRound();
        if (!alive) return;
        if (!next.available) {
          if (round && next.completed) setRound(null);
          return;
        }
        setRound(next);
        setAnswered(next.answered ?? 0);
        setCorrect(next.correct_so_far ?? 0);
      } catch { /* retry on the next check */ }
    };
    void check();
    const timer = window.setInterval(() => void check(), 12000);
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { alive = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [me?.id, me?.role, busy, activeTab, screen.name, result, round]);

  useEffect(() => () => {
    recognition.current?.stop();
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  }, []);

  const speak = (text: string, onEnd?: () => void) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return false;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-NG";
    if (onEnd) utterance.onend = onEnd;
    utterance.rate = 0.92;
    const voices = window.speechSynthesis.getVoices();
    utterance.voice = voices.find((voice) => voice.lang.toLowerCase() === "en-ng")
      ?? voices.find((voice) => voice.lang.toLowerCase().startsWith("en-gb"))
      ?? voices.find((voice) => voice.lang.toLowerCase().startsWith("en"))
      ?? null;
    window.speechSynthesis.speak(utterance);
    return true;
  };

  useEffect(() => {
    if (!round || result) return;
    const question = round.questions?.[answered];
    if (!question) return;
    const key = String(round.round_id ?? round.attempt_id) + ":" + answered;
    if (spokenPromptKey.current === key) return;
    spokenPromptKey.current = key;
    const spokenQuestion = question.prompt.replace(/×/g, " times ").replace(/=/g, " equals ");
    const beginListening = () => {
      try {
        const AudioContextClass = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioContextClass) {
          const context = new AudioContextClass();
          const oscillator = context.createOscillator();
          const gain = context.createGain();
          oscillator.frequency.value = 880;
          gain.gain.value = 0.08;
          oscillator.connect(gain); gain.connect(context.destination);
          oscillator.start(); oscillator.stop(context.currentTime + 0.16);
          oscillator.onended = () => { void context.close(); startSpeech(); };
          return;
        }
      } catch { /* continue to voice input */ }
      startSpeech();
    };
    if (!speak("Question " + (answered + 1) + ". " + spokenQuestion + ". Speak now.", beginListening)) beginListening();
  }, [round?.round_id, round?.attempt_id, answered, result]);

  function startSpeech() {
    const Speech = (window as SpeechWindow).SpeechRecognition || (window as SpeechWindow).webkitSpeechRecognition;
    if (!Speech) { setError("Voice typing is not supported here. Type the answer instead."); return; }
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
    recorder.onerror = () => { setListening(false); setError("I could not hear that clearly. Please try again or type the answer."); };
    recorder.onend = () => setListening(false);
    recognition.current = recorder;
    setListening(true);
    recorder.start();
  }

  const checkAnswer = async () => {
    const question = round?.questions?.[answered];
    if (!round?.attempt_id || !question || checking || !/^\d+$/.test(answer.trim())) return;
    setChecking(true);
    setError("");
    try {
      const response = await submitMultiplicationAnswer(round.attempt_id, answered + 1, Number(answer.trim()));
      if (response.correct) {
        playCorrect();
        spokenFeedback.current = "Correct. Well done.";
      } else {
        playWrong();
        spokenFeedback.current = "That is not correct. Keep trying.";
      }
      speak(spokenFeedback.current);
      setCorrect(response.correct_count);
      setSubmittedFeedback(response.correct ? "Correct. Well done." : "That is not correct.");
      setAnswer("");
      if (response.completed) {
        setResult({
          rank: response.state_rank ?? 0,
          total: response.state_total ?? 0,
          points: response.points_awarded ?? response.correct_count,
          elapsed: response.elapsed_ms ?? 0,
        });
        setRound(null);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your answer could not be checked. Try again.");
    } finally { setChecking(false); }
  };

  if (!me || me.role !== "student" || (!round && !result)) return null;
  const closeFinished = () => { setResult(null); setRound(null); };
  const question = round?.questions?.[answered];
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-3" role="dialog" aria-modal="true" aria-label="Multiplication table challenge">
      <Card className="w-full max-w-md space-y-4">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold uppercase tracking-wide text-clinic">Mathematics Clinic</p>
          <span className="text-xs font-semibold text-muted">{result ? "Completed" : `Question ${Math.min(answered + 1,5)} of 5`}</span>
        </div>
        {result ? (
          <>
            <h2 className="font-display text-2xl text-navy">Your result</h2>
            <p className="text-4xl font-bold tabular-nums text-navy">{result.points} / 5</p>
            <p className="text-sm text-muted">Points earned: {result.points}. Time: {(result.elapsed / 1000).toFixed(1)} seconds.</p>
            <div className="rounded-2xl bg-mist p-4">
              <p className="text-sm font-semibold">Your state position</p>
              <p className="mt-1 text-3xl font-bold text-navy">{result.rank ? `#${result.rank}` : "—"}</p>
              <p className="text-xs text-muted">Among {result.total} completed participants in your state for this round</p>
            </div>
            <Btn className="w-full" tone="clinic" onClick={closeFinished}>Finish</Btn>
          </>
        ) : (
          <>
            <h2 className="font-display text-2xl text-navy">Multiplication table</h2>
            <p className="text-sm text-muted">A new five-question round starts every 10 minutes. It stays open until you finish. Answer by speaking or typing.</p>
            <div className="rounded-2xl bg-mist px-4 py-7 text-center">
              <p className="text-xs font-semibold text-muted">QUESTION {answered + 1}</p>
              <p className="mt-2 text-4xl font-bold tabular-nums text-navy">{question?.prompt ?? "Loading question…"}</p>
              <button type="button" onClick={() => question && speak("Question " + (answered + 1) + ". " + question.prompt.replace(/×/g, " times ").replace(/=/g, " equals "))}
                className="mx-auto mt-3 inline-flex min-h-10 items-center gap-2 rounded-full border border-line px-4 text-sm font-semibold text-navy" aria-label="Read question aloud">
                <Volume2 className="size-4" /> Read question aloud
              </button>
            </div>
            {submittedFeedback ? <div className="rounded-xl bg-mist p-3 text-center"><p className="font-semibold text-navy">{submittedFeedback}</p><Btn className="mt-3 w-full" tone="clinic" onClick={() => { setSubmittedFeedback(null); setAnswered((value) => value + 1); }}>Next question</Btn></div> : <>
            <div className="flex items-center gap-2">
              <button type="button" aria-label={listening ? "Stop voice input" : "Speak answer"} onClick={() => listening ? recognition.current?.stop() : startSpeech()}
                className={`flex size-16 shrink-0 items-center justify-center rounded-full ${listening ? "bg-miss text-white" : "bg-clinic text-white"}`}>
                {listening ? <MicOff className="size-8" /> : <Mic className="size-8" />}
              </button>
              <input inputMode="numeric" type="number" min="0" max="144" value={answer} onChange={(event) => setAnswer(event.target.value)}
                placeholder="Speak or type your answer" aria-label="Your answer" className="min-h-14 min-w-0 flex-1 rounded-2xl border border-line bg-card px-3 text-lg font-semibold text-ink" />
            </div>
            {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
            <Btn className="w-full" tone="clinic" disabled={checking || !/^\d+$/.test(answer.trim()) || !question} onClick={() => void checkAnswer()}>
              <Check className="size-5" />{checking ? "Checking…" : "Check answer"}
            </Btn>
            <p className="text-center text-xs text-muted">Correct answers earn points. Your speed and accuracy determine your state position.</p>
            </>}
          </>
        )}
      </Card>
    </div>
  );
}
