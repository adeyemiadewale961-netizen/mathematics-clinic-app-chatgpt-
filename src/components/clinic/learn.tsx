import { useEffect, useRef, useState } from "react";
import { Check, Mic, MicOff } from "lucide-react";
import { getCurrentMultiplicationRound, loadPublishedClinicAdverts, recordLearningActivity, submitMultiplicationAnswer, type ClinicPublishedAdvert, type MultiplicationRound } from "@/lib/clinic/backend-auth";
import {
  BarChart3,
  BookOpen,
  Clapperboard,
  Coins,
  HeartHandshake,
  Megaphone,
  MessagesSquare,
  Radio,
  Sparkles,
  Trophy,
  Users,
} from "lucide-react";
import { Area, Btn, Card, Charge, Killed, Shown, SmilePop } from "@/components/clinic/chrome";
import { playCorrect, playWrong } from "@/lib/clinic/audio";
import { compLabel, liveSession, useClinic } from "@/lib/clinic/store";
import { CHOICES, LEVELS, type Choice, type Level, type Screen } from "@/lib/clinic/types";
import { checkYoutubeSubscriptionForLesson, connectYoutubeSubscriptionAccount, type YoutubeSubscriptionResult } from "@/lib/clinic/youtube";
import { startCoinTopup } from "@/lib/clinic/server-wallet";
import { startServerPractice, submitServerPracticeAnswer, type ServerPracticeStart } from "@/lib/clinic/server-practice";

function TttToday() {
  const done = useClinic((s) => s.tttDone);
  const setTttDone = useClinic((s) => s.setTttDone);
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date().getDay()];
  const slots = ["16:00", "17:00", "18:00", "19:00"];
  return (
    <ul className="mt-2 space-y-2">
      {slots.map((slot) => {
        const dateKey = new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 10);
        const key = `${dateKey}-${day}-${slot}`;
        const on = Boolean(done[key]);
        return (
          <li key={key}>
            <button
              className={`flex w-full items-center justify-between rounded-2xl px-3 py-2 text-sm font-semibold ${on ? "bg-clinic text-paper" : "bg-miss/15 text-miss"}`}
              onClick={() => { setTttDone(key, !on); if (!on) void recordLearningActivity("multiplication_table", key, 1, { day, slot }).catch(() => undefined); }}
            >
              <span>
                {day} {slot} · study
              </span>
              <span>{on ? "Done" : "Not done"}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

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
  const raw = value.toLowerCase().replace(/[^a-z0-9 -]/g, " ").trim();
  if (/^\d+$/.test(raw)) return Number(raw);
  const ones: Record<string, number> = {
    zero:0,oh:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,
    ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,
    seventeen:17,eighteen:18,nineteen:19,twenty:20,thirty:30,forty:40,fifty:50,
    sixty:60,seventy:70,eighty:80,ninety:90,
  };
  let total = 0;
  let current = 0;
  for (const word of raw.split(/\s+/).filter((part) => part && part !== "and")) {
    if (word === "hundred") { current = Math.max(1,current) * 100; continue; }
    if (ones[word] === undefined) return null;
    current += ones[word];
  }
  total += current;
  return total <= 144 ? total : null;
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
  const [feedback, setFeedback] = useState("");
  const [result, setResult] = useState<{ rank: number; total: number; points: number; elapsed: number } | null>(null);
  const [error, setError] = useState("");
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const screen = stacks[activeTab]?.at(-1) ?? { name: "home" as const };
  const busy = screen.name === "video" || screen.name === "live" || screen.name === "session" ||
    screen.name === "review" || screen.name === "comp" || screen.name === "competitions" ||
    screen.name === "call";

  useEffect(() => {
    if (!me || me.role !== "student") return;
    let alive = true;
    const check = async () => {
      if (!alive || document.visibilityState !== "visible" || busy || result) return;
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
      } catch {
        // A temporary network interruption should not interrupt a learner's screen.
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 12000);
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { alive = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [me?.id, me?.role, busy, activeTab, screen.name, result]);

  useEffect(() => () => { recognition.current?.stop(); }, []);

  const question = round?.questions?.[answered];
  const startSpeech = () => {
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
  };

  const checkAnswer = async () => {
    if (!round?.attempt_id || !question || checking || !/^\d+$/.test(answer.trim())) return;
    setChecking(true);
    setError("");
    try {
      const response = await submitMultiplicationAnswer(round.attempt_id, answered + 1, Number(answer.trim()));
      if (response.correct) { playCorrect(); setFeedback("Correct!"); }
      else { playWrong(); setFeedback("Not quite. Keep going."); }
      setCorrect(response.correct_count);
      setAnswered((value) => value + 1);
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
    } finally {
      setChecking(false);
    }
  };

  if (!me || me.role !== "student" || (!round && !result)) return null;
  const closeFinished = () => { setResult(null); setRound(null); setFeedback(""); };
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
            <p className="text-sm text-muted">Five quick questions. Answer by speaking or typing.</p>
            <div className="rounded-2xl bg-mist px-4 py-7 text-center">
              <p className="text-xs font-semibold text-muted">QUESTION {answered + 1}</p>
              <p className="mt-2 text-4xl font-bold tabular-nums text-navy">{question?.prompt ?? "Loading question…"}</p>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" aria-label={listening ? "Stop voice input" : "Speak answer"} onClick={() => listening ? recognition.current?.stop() : startSpeech()}
                className={`flex size-16 shrink-0 items-center justify-center rounded-full ${listening ? "bg-miss text-white" : "bg-clinic text-white"}`}>
                {listening ? <MicOff className="size-8" /> : <Mic className="size-8" />}
              </button>
              <input inputMode="numeric" type="number" min="0" max="144" value={answer} onChange={(event) => setAnswer(event.target.value)}
                placeholder="Speak or type your answer" aria-label="Your answer" className="min-h-14 min-w-0 flex-1 rounded-2xl border border-line bg-card px-3 text-lg font-semibold text-ink" />
            </div>
            {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
            {feedback ? <p className="text-center text-sm font-bold text-clinic">{feedback}</p> : null}
            <Btn block tone="clinic" disabled={checking || !/^\d+$/.test(answer.trim()) || !question} onClick={() => void checkAnswer()}>
              <Check className="size-5" />{checking ? "Checking…" : "Check answer"}
            </Btn>
            <p className="text-center text-xs text-muted">Correct answers earn points. Your speed and accuracy determine your state position.</p>
          </>
        )}
      </Card>
    </div>
  );
}

export function LiveScreen() {
  const me = useClinic((s) => s.me());
  const live = useClinic((s) => s.liveYoutube);
  const setLive = useClinic((s) => s.setLive);
  const [draft, setDraft] = useState("");
  const staff = me?.role === "lead" || Boolean(me?.subAdmin);
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Live meeting</h2>
      <p className="text-sm text-muted">One programme for every student, every level. Turn the whole tile off from Settings if you do not want it on the menu.</p>
      {live ? (
        <iframe className="aspect-video w-full rounded-2xl" title="Live programme" src={`https://www.youtube.com/embed/${live}`} allow="autoplay; encrypted-media" />
      ) : (
        <Card>
          <p className="text-lg font-semibold">No live programme ongoing.</p>
        </Card>
      )}
      {staff ? (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setLive(draft);
            setDraft("");
          }}
        >
          <input
            className="min-h-11 flex-1 rounded-2xl border border-line bg-card px-3 text-sm"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Paste a YouTube live link"
            aria-label="Live YouTube link"
          />
          <Btn type="submit">Link</Btn>
        </form>
      ) : null}
      {staff && live ? (
        <Btn tone="ghost" onClick={() => setLive("")}>
          End live
        </Btn>
      ) : null}
    </div>
  );
}

export function HomeScreen() {
  const me = useClinic((s) => s.me());
  const films = useClinic((s) => s.films);
  const banners = useClinic((s) => s.banners);
  const attempts = useClinic((s) => s.attempts);
  const push = useClinic((s) => s.push);
  const setTab = useClinic((s) => s.setTab);
  const shown = useClinic((s) => s.shown);
  const [slide, setSlide] = useState(0);
  const [publishedAdverts, setPublishedAdverts] = useState<ClinicPublishedAdvert[]>([]);

  useEffect(() => {
    let active = true;
    void loadPublishedClinicAdverts(me?.role ?? "student").then((items) => {
      if (active) setPublishedAdverts(items.filter((item) => Boolean(item.youtube_video_id)));
    }).catch(() => {
      if (active) setPublishedAdverts([]);
    });
    return () => { active = false; };
  }, [me?.role]);

  const bannerCount = publishedAdverts.length || banners.length;
  useEffect(() => {
    if (!bannerCount || !shown("home.banner")) return;
    const timer = window.setTimeout(() => setSlide((n) => (n + 1) % bannerCount), 5000);
    return () => window.clearTimeout(timer);
  }, [bannerCount, slide, shown]);

  if (!me) return null;
  const mine = attempts.filter((a) => a.userId === me.id);
  const currentAdvert = publishedAdverts.length ? publishedAdverts[slide % publishedAdverts.length] : null;
  const current = banners[slide % Math.max(banners.length, 1)];
  const bannerYoutubeId = currentAdvert?.youtube_video_id || current?.youtubeId;
  const bannerTitle = currentAdvert?.sponsor || current?.title || "Mathematics Clinic";
  const bannerSubtitle = currentAdvert?.message || current?.subtitle || "";
  const bannerAudio = Boolean(currentAdvert?.audio_override_enabled);

  const tiles: { feature: typeof import("@/lib/clinic/types").FEATURES[number]["id"]; label: string; icon: typeof Trophy; screen?: Screen; tab?: typeof import("@/lib/clinic/types").TABS[number]["id"] }[] = [
    { feature: "drill.session", label: "Practice", icon: Sparkles, screen: { name: "practice" } },
    { feature: "nav.competitions", label: "Competition", icon: Trophy, tab: "competitions" },
    { feature: "nav.assignments", label: "Assignments", icon: BookOpen, tab: "assignments" },
    { feature: "assign.vote", label: "Vote videos", icon: Clapperboard, screen: { name: "videos" } },
    { feature: "nav.chat", label: "Chat", icon: MessagesSquare, tab: "chat" },
    { feature: "assoc", label: "Associations", icon: Users, screen: { name: "associations" } },
    { feature: "nav.counselor", label: "Customer Care", icon: HeartHandshake, tab: "counselor" },
    { feature: "nav.sponsor", label: "Adverts", icon: Megaphone, tab: "sponsor" },
    { feature: "home.analytics", label: "Progress", icon: BarChart3, screen: { name: "progress" } },
    { feature: "comp.spectator", label: "Leaderboard", icon: Trophy, screen: { name: "leaderboard" } },
    { feature: "home.tutorials", label: "Lessons", icon: Clapperboard, screen: { name: "lessons" } },
    { feature: "live.meet", label: "Live meeting", icon: Radio, screen: { name: "live" } },
    { feature: "nav.guide", label: "Guide", icon: BookOpen, tab: "guide" },
    { feature: "coins.desk", label: "Coins", icon: Coins, screen: { name: "coins" } },
  ];

  return (
    <div className="space-y-4">
      {me.role === "teacher" && shown("role.teacher") ? (
        <Card>
          <p className="text-xs font-semibold tracking-wide text-clinic uppercase">Teacher preview</p>
          <h2 className="font-display text-2xl text-navy">The studio is still being furnished</h2>
          <p className="mt-1 text-sm text-muted">Peer hubs, treatment forums, training, jobs, and the assignment queue are open as a preview.</p>
          <Btn className="mt-3" onClick={() => push({ name: "teacher" })}>
            Open studio
          </Btn>
        </Card>
      ) : null}
      {me.role === "parent" && shown("role.parent") ? (
        <Card>
          <p className="text-xs font-semibold tracking-wide text-clinic uppercase">Parent preview</p>
          <h2 className="font-display text-2xl text-navy">The household desk is in preview</h2>
          <Btn className="mt-3" tone="clinic" onClick={() => push({ name: "parent" })}>
            Open parent desk
          </Btn>
        </Card>
      ) : null}









      <Shown id="home.grid">
        <p className="mb-2 text-sm font-semibold">Services</p>
        <div className="grid grid-cols-4 gap-2">
          {tiles
            .filter((tile) => shown(tile.feature))
            .filter((tile) => (tile.feature === "role.teacher" ? me.role === "teacher" || me.role === "lead" : true))
            .filter((tile) => (tile.feature === "role.parent" ? me.role === "parent" || me.role === "lead" : true))
            .map((tile) => {
              const Icon = tile.icon;
              return (
                <Charge key={tile.label} text={tile.label} label={tile.label} screen={tile.screen ?? { name: "home" }}>
                  <button
                    className="flex min-h-20 w-full flex-col items-center justify-center gap-1 rounded-2xl bg-mist px-1 py-2 text-ink"
                    onClick={() => {
                      if (tile.tab) setTab(tile.tab);
                      else if (tile.screen) push(tile.screen);
                    }}
                  >
                    <Icon className="size-5 text-clinic" strokeWidth={2} />
                    <span className="line-clamp-2 text-center text-xs leading-tight font-semibold">{tile.label}</span>
                  </button>
                </Charge>
              );
            })}
        </div>
      </Shown>

      <Shown id="home.banner">
        {bannerYoutubeId ? (
          <button
            type="button"
            className="relative block w-full overflow-hidden rounded-2xl bg-black text-left text-white"
            aria-label={`Play full advert: ${bannerTitle}`}
            onClick={() => push({
              name: "video",
              youtubeId: bannerYoutubeId,
              title: bannerTitle,
              audioOverrideEnabled: bannerAudio,
            })}
          >
            <div className="pointer-events-none aspect-video w-full">
              <iframe
                key={bannerYoutubeId}
                className="h-full w-full"
                src={`https://www.youtube-nocookie.com/embed/${bannerYoutubeId}?autoplay=1&mute=1&controls=0&rel=0&playsinline=1&loop=1&playlist=${bannerYoutubeId}&iv_load_policy=3&disablekb=1`}
                title={`${bannerTitle} preview`}
                allow="autoplay; encrypted-media; picture-in-picture"
                tabIndex={-1}
              />
            </div>
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-3 pb-3 pt-10">
              
              <p className="truncate text-sm font-bold">{bannerTitle}</p>
              {bannerSubtitle ? <p className="truncate text-xs text-white/80">{bannerSubtitle}</p> : null}
              <p className="mt-1 text-xs font-semibold">{bannerAudio ? "Tap to play full advert with sound" : "Tap to watch full advert"}</p>
            </div>
          </button>
        ) : null}
      </Shown>

      <Shown id="home.tutorials">
        <div>
          <h2 className="mb-2 text-sm font-semibold">Featured tutorials</h2>
          <div className="flex gap-3 overflow-x-auto">
            {films.map((film) => (
              <Charge key={film.id} text={film.title} label={film.title} screen={{ name: "video", youtubeId: film.id, title: film.title }}>
                <button className="w-40 text-left" onClick={() => push({ name: "video", youtubeId: film.id, title: film.title })}>
                  <img src={`https://i.ytimg.com/vi/${film.id}/hqdefault.jpg`} alt="" className="h-24 w-40 rounded-2xl object-cover" />
                  <span className="mt-1 block text-xs font-semibold">{film.title}</span>
                </button>
              </Charge>
            ))}
          </div>
        </div>
      </Shown>

      {me.role === "teacher" || me.role === "parent" ? (
        <Btn tone="paper" className="w-full" onClick={() => push({ name: "research" })}>
          Submit research question
        </Btn>
      ) : null}
      <Btn tone="ghost" className="w-full" onClick={() => push({ name: "settings" })}>
        Display, reading, and clinic settings
      </Btn>
      {me.role === "lead" || me.subAdmin ? (
        <Btn tone="paper" className="w-full" onClick={() => push({ name: "admin" })}>
          Open the lead desk
        </Btn>
      ) : null}
    </div>
  );
}


function CloudPractice({ level }: { level: Level }) {
  const [paper, setPaper] = useState<ServerPracticeStart | null>(null);
  const [cursor, setCursor] = useState(0);
  const [picked, setPicked] = useState<"A"|"B"|"C"|"D"|"E"|null>(null);
  const [result, setResult] = useState<{correct:boolean;score:number}|null>(null);
  const [finalScore, setFinalScore] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const question = paper?.questions[cursor];
  const start = async () => {
    setBusy(true); setError("");
    try { const next = await startServerPractice({level,count:10}); setPaper(next); setCursor(0); setPicked(null); setResult(null); setFinalScore(0); }
    catch (e) { setError(e instanceof Error ? e.message : "Secure practice could not start."); }
    finally { setBusy(false); }
  };
  const answer = async (choice: "A"|"B"|"C"|"D"|"E") => {
    if (!paper || !question || picked) return;
    setBusy(true); setPicked(choice); setError("");
    try {
      const checked = await submitServerPracticeAnswer({attemptId:paper.attempt.id,questionId:question.id,choice});
      setResult({correct:checked.is_correct,score:checked.score}); setFinalScore(checked.score);
    } catch (e) { setPicked(null); setError(e instanceof Error ? e.message : "Answer could not be checked."); }
    finally { setBusy(false); }
  };
  return (
    <Card>
      <h3 className="font-semibold">Secure cloud practice</h3>
      <p className="mt-1 text-sm text-muted">Practise with questions selected for your level. Your answers are checked automatically.</p>
      {!paper ? <Btn className="mt-2" disabled={busy} onClick={()=>void start()}>{busy?"Starting…":"Start secure practice"}</Btn> : question ? <>
        <p className="mt-3 text-xs font-semibold text-clinic">Question {cursor+1} of {paper.questions.length}</p>
        <p className="mt-1 font-semibold">{question.prompt}</p>
        <div className="mt-2 space-y-2">{question.options.map((option,index)=>{
          const letter = CHOICES[index] as "A"|"B"|"C"|"D"|"E";
          return <button key={letter} disabled={busy||Boolean(picked)} className="block min-h-11 w-full rounded-xl border border-line p-3 text-left text-sm disabled:opacity-60" onClick={()=>void answer(letter)}>{letter}. {option}</button>;
        })}</div>
        {result ? <div className="mt-3"><p className="font-semibold">{result.correct?"Correct answer.":"Not correct."} Score: {result.score}</p><Btn className="mt-2" onClick={()=>{setCursor((n)=>n+1);setPicked(null);setResult(null);}}>{cursor===paper.questions.length-1?"Finish paper":"Next question"}</Btn></div>:null}
      </> : <div className="mt-3"><p className="font-semibold">Paper completed.</p><p className="text-sm text-muted">Final score: {finalScore} / {paper.questions.length}</p><Btn className="mt-2" tone="paper" onClick={()=>{setPaper(null);setCursor(0);setResult(null);setPicked(null);setFinalScore(0);}}>Start another paper</Btn></div>}
      {error?<p role="alert" className="mt-2 text-sm text-miss">{error}</p>:null}
    </Card>
  );
}

export function PracticeSetup() {
  const me = useClinic((s) => s.me());
  const kill = useClinic((s) => s.killDrills);
  const sessions = useClinic((s) => s.sessions);
  const start = useClinic((s) => s.startSession);
  const push = useClinic((s) => s.push);
  const [level, setLevel] = useState<Level>(me?.level ?? 1);
  if (!me) return null;
  return (
    <Killed on={kill} label="Drills are paused">
      <div className="space-y-4">
        <CloudPractice level={level} />
        <Card>
          <h2 className="font-display text-2xl text-navy">Practice today</h2>
          <p className="mt-1 text-sm text-muted">Costs 20 coins the first time you sit today. One correct letter, A through E. You only see your class and the classes below it.</p>
          <div className="mt-3 flex gap-2">
            {LEVELS.filter((item) => item.id <= me.level || me.role !== "student").map((item) => (
              <button
                key={item.id}
                className={`min-h-11 flex-1 rounded-2xl text-sm font-semibold ${level === item.id ? "bg-navy text-paper" : "bg-mist text-navy"}`}
                onClick={() => setLevel(item.id)}
              >
                {item.band.split(" ")[0]}
              </button>
            ))}
          </div>
          <Btn
            className="mt-4 w-full"
            tone="clinic"
            onClick={() => {
              start("drill", level, 10);
            }}
          >
            Begin
          </Btn>
        </Card>
        <h3 className="text-sm font-semibold">Archive</h3>
        <ul className="space-y-2">
          {sessions
            .filter((s) => s.userId === me.id)
            .slice(0, 6)
            .map((session) => (
              <li key={session.id}>
                <button className="w-full rounded-2xl border border-line bg-card px-3 py-3 text-left text-sm" onClick={() => push({ name: "review", sessionId: session.id })}>
                  {session.mode} · Level {session.level} · {session.finished ? "closed" : "open"}
                </button>
              </li>
            ))}
        </ul>
      </div>
    </Killed>
  );
}

export function SessionScreen() {
  const questions = useClinic((s) => s.questions);
  const sessions = useClinic((s) => s.sessions);
  const liveId = useClinic((s) => s.liveId);
  const answer = useClinic((s) => s.answer);
  const advance = useClinic((s) => s.advance);
  const session = liveSession(sessions, liveId);
  const [feedback, setFeedback] = useState<null | { correct: boolean }>(null);
  const [now, setNow] = useState(() => Date.now());
  const qid = session?.questionIds[session.cursor];
  const question = questions.find((item) => item.id === qid);
  const picked = question && session ? session.answers[question.id] : undefined;
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    setFeedback(null);
  }, [qid]);
  if (!session) {
    return (
      <Card>
        <p className="text-sm">No paper is open.</p>
      </Card>
    );
  }
  if (!question) return null;
  const left = Math.max(0, Math.ceil(((session.deadlineAt ?? session.startedAt + 45_000) - now) / 1000));
  return (
    <div className="space-y-4">
      <p className="text-xs font-semibold tracking-wide text-muted uppercase">
        {session.mode === "drill" ? "Practice" : compLabel(session.mode)} · {session.cursor + 1} / {session.questionIds.length} · {left}s left
      </p>
      <p className="text-sm font-semibold text-navy">This paper keeps running if you open another tab. Back brings you here and does not stop the clock.</p>
      <Card>
        <p className="text-xs text-clinic">{question.examType ? `${question.examType}${question.year ? ` ${question.year}` : ""} · ` : ""}{question.topic}</p>
        <h2 className="mt-1 font-display text-2xl text-navy">{question.prompt}</h2>
        <div className="mt-4 space-y-2">
          {question.options.map((option, index) => {
            const letter = CHOICES[index] as Choice;
            const selected = picked === letter;
            const reveal = Boolean(picked);
            const isCorrect = letter === question.correct;
            const tone = !reveal ? "border-line" : isCorrect ? "border-clinic bg-mist" : selected ? "border-miss" : "border-line opacity-70";
            return (
              <button
                key={letter}
                disabled={Boolean(picked)}
                className={`flex min-h-11 w-full items-center gap-3 rounded-2xl border px-3 py-2 text-left text-sm ${tone}`}
                onClick={() => {
                  const result = answer(letter);
                  if (!result) return;
                  if (result.correct) playCorrect();
                  else playWrong();
                  setFeedback({ correct: result.correct });
                }}
              >
                <span className="flex size-8 items-center justify-center rounded-full bg-navy text-xs font-semibold text-paper">{letter}</span>
                {option}
              </button>
            );
          })}
        </div>
        {feedback ? (
          <div className="mt-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">{feedback.correct ? "Correct." : "Not this one."}</p>
              <SmilePop show={feedback.correct} />
            </div>
            <Btn
              onClick={() => {
                setFeedback(null);
                advance();
              }}
            >
              {session.cursor >= session.questionIds.length - 1 ? "Review" : "Next"}
            </Btn>
          </div>
        ) : null}
      </Card>
    </div>
  );
}

export function ReviewScreen({ sessionId }: { sessionId: string }) {
  const sessions = useClinic((s) => s.sessions);
  const questions = useClinic((s) => s.questions);
  const films = useClinic((s) => s.films);
  const push = useClinic((s) => s.push);
  const session = sessions.find((item) => item.id === sessionId);
  const standing = useClinic((s) => s.standings.find((row) => row.userId === s.me()?.id && session && row.kind === session.mode));
  if (!session) return <Card>That paper is not on this device.</Card>;
  const rows = session.questionIds
    .map((id) => questions.find((q) => q.id === id))
    .filter((q) => q != null);
  const score = rows.filter((q) => session.answers[q.id] === q.correct).length;
  const stateRank = score >= Math.ceil(rows.length / 2) ? 4 : 8;
  const points = Math.max(5, 90 - (stateRank - 1) * 8);
  return (
    <div className="space-y-3">
      <Card>
        <p className="text-xs text-clinic">End of session · same window for everyone online</p>
        <h2 className="font-display text-3xl text-navy tabular-nums">
          {score} / {rows.length}
        </h2>
        <p className="mt-2 text-sm font-bold">
          {session.mode === "drill"
            ? "Practice paper. This does not change your competition stage."
            : session.practiceOnly
              ? "Practice only. You are not live until staff put you back."
              : standing && standing.live
                ? `Advanced. You are on stage ${standing.stage}. ${standing.kind === "general" && standing.stage > 1 ? "A strong place in your state can send you toward the top ten for Tier 2." : ""}`
                : standing
                  ? standing.fails >= 2
                    ? "Eliminated from the live field. You can still practise. Staff can put you back."
                    : "You missed the cut (about half). Re-enter from the competition screen for extra coins, or practise without staying live."
                  : "Paper closed."}
        </p>
        <p className="text-sm font-semibold text-clinic">+{points} points for this rank. Better place means more points.</p>
        <p className="text-sm text-muted">Open any miss, or watch the solution for every question.</p>
      </Card>
      {rows.map((question, index) => {
        const picked = session.answers[question.id];
        const ok = picked === question.correct;
        const film = question.youtubeId || films[index % Math.max(films.length, 1)]?.id || "";
        return (
          <Card key={question.id} className={ok ? "" : "border-miss"}>
            <p className="text-sm font-semibold">
              {index + 1}. {question.prompt}
            </p>
            <p className="mt-1 text-sm text-muted">
              You chose {picked ?? "—"} · Answer {question.correct}. {question.explanation}
            </p>
            {film ? (
              <Btn className="mt-3" tone="ghost" onClick={() => push({ name: "video", youtubeId: film, title: question.prompt })}>
                <Clapperboard className="size-4" /> Watch solution
              </Btn>
            ) : null}
          </Card>
        );
      })}
    </div>
  );
}

type YouTubePlayerInstance = { getCurrentTime: () => number; getDuration: () => number; destroy: () => void };
type YouTubePlayerApi = {
  Player: new (element: HTMLElement, options: { videoId: string; playerVars?: Record<string, string | number>; events?: { onStateChange?: (event: { data: number }) => void } }) => YouTubePlayerInstance;
  PlayerState: { PLAYING: number };
};
declare global { interface Window { YT?: YouTubePlayerApi; onYouTubeIframeAPIReady?: () => void } }
function loadYouTubePlayerApi(): Promise<YouTubePlayerApi> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  return new Promise((resolve) => {
    const prior = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prior?.(); if (window.YT) resolve(window.YT); };
    if (!document.querySelector('script[data-mc-youtube-api="true"]')) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api"; script.async = true; script.dataset.mcYoutubeApi = "true";
      document.head.appendChild(script);
    }
  });
}

export function VideoScreen({ youtubeId, title, audioOverrideEnabled = false }: { youtubeId: string; title: string; audioOverrideEnabled?: boolean }) {
  const consent = useClinic((s) => s.youtubeConsent);
  const setFlag = useClinic((s) => s.setFlag);
  const channel = useClinic((s) => s.channelSource);
  const [full, setFull] = useState(false);
  const [subscription, setSubscription] = useState<YoutubeSubscriptionResult | null>(null);
  const [subscriptionError, setSubscriptionError] = useState("");
  const [checkingSubscription, setCheckingSubscription] = useState(false);
  const playerMount = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!consent) return;
    let active = true; let player: YouTubePlayerInstance | null = null; let watchTimer: number | null = null; let recorded = false;
    void loadYouTubePlayerApi().then((api) => {
      if (!active || !playerMount.current) return;
      player = new api.Player(playerMount.current, {
        videoId: youtubeId,
        playerVars: { autoplay: 1, playsinline: 1, rel: 0, mute: audioOverrideEnabled ? 0 : 1, enablejsapi: 1, origin: window.location.origin },
        events: { onStateChange: (event) => {
          if (event.data === api.PlayerState.PLAYING) {
            if (watchTimer !== null) window.clearInterval(watchTimer);
            watchTimer = window.setInterval(() => {
              if (!player || recorded) return;
              const duration = player.getDuration(); const current = player.getCurrentTime();
              if (duration > 0 && current >= duration * 0.8) {
                recorded = true; if (watchTimer !== null) window.clearInterval(watchTimer);
                void recordLearningActivity("lesson_watched", youtubeId, 1, { title }).catch(() => undefined);
                void recordLearningActivity("new_lesson_viewed", youtubeId, 1, { title }).catch(() => undefined);
              }
            }, 3000);
          } else if (watchTimer !== null) { window.clearInterval(watchTimer); watchTimer = null; }
        } },
      });
    }).catch(() => undefined);
    return () => { active = false; if (watchTimer !== null) window.clearInterval(watchTimer); player?.destroy(); };
  }, [consent, youtubeId, title, audioOverrideEnabled]);
  useEffect(() => {
    if (!consent) return;
    let active = true; setCheckingSubscription(true);
    void checkYoutubeSubscriptionForLesson().then((result) => { if (active) { setSubscription(result); setSubscriptionError(""); } })
      .catch((error: unknown) => { if (active) setSubscriptionError(error instanceof Error ? error.message : "Subscription status could not be checked."); })
      .finally(() => { if (active) setCheckingSubscription(false); });
    return () => { active = false; };
  }, [consent]);
  if (!consent) return (
    <Card><h2 className="font-display text-2xl text-navy">Before the video</h2>
      <p className="mt-2 text-sm text-muted">Lessons stream from YouTube. Nothing is bundled in the app. Agree once, or subscribe on the linked channel, and the player opens.</p>
      <div className="mt-4 flex flex-col gap-2"><Btn onClick={() => setFlag("youtubeConsent", true)}>I agree</Btn>
        <a className="inline-flex min-h-11 items-center justify-center rounded-2xl bg-clinic px-4 text-sm font-semibold text-paper" href={"https://www.youtube.com/" + (channel.startsWith("UC") ? "channel/" + channel : "@" + channel.replace(/^@/, ""))} target="_blank" rel="noreferrer" onClick={() => setFlag("youtubeConsent", true)}>Subscribe</a>
      </div></Card>
  );
  return (
    <div className="space-y-3"><h2 className="font-display text-2xl text-navy">{title}</h2>
      <Card>
        {checkingSubscription ? <p className="text-sm text-muted">Checking your YouTube subscription…</p> : null}
        {subscription?.subscribed ? <p className="text-sm font-semibold text-clinic">Thank you for subscribing to Mathematics Clinic Nigeria.</p> : null}
        {subscription?.reminder_due ? <p className="text-sm font-semibold text-navy">{subscription.reminder}</p> : null}
        {subscriptionError ? <p className="text-sm text-muted">{subscriptionError}</p> : null}
        {!subscription?.subscribed ? <div className="mt-2 flex flex-wrap gap-2">
          <Btn tone="ghost" onClick={() => void connectYoutubeSubscriptionAccount().catch((error: unknown) => setSubscriptionError(error instanceof Error ? error.message : "Google connection failed."))}>Connect Google to check subscription</Btn>
          <a className="inline-flex min-h-10 items-center rounded-2xl bg-clinic px-3 text-xs font-semibold text-paper" href="https://www.youtube.com/@mathematicsclinicnigeria" target="_blank" rel="noreferrer">Subscribe on YouTube</a>
        </div> : null}
      </Card>
      <div className={full ? "fixed inset-0 z-30 bg-ink p-3" : ""}>
        <div ref={playerMount} className={full ? "h-full w-full rounded-2xl" : "aspect-video w-full rounded-2xl"} />
        <Btn className="mt-3" tone="paper" onClick={() => { setFull((value) => !value); const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }; if (!full) void orientation.lock?.("landscape").catch(() => undefined); else void orientation.unlock?.(); }}>
          {full ? "Leave wide screen" : "Wide screen"}
        </Btn>
      </div>
    </div>
  );
}

export function CoinDesk() {
  const me = useClinic((s) => s.me());
  const ledger = useClinic((s) => s.ledger);
  const redeem = useClinic((s) => s.redeemPoints);
  const [payNote, setPayNote] = useState("");
  const [payBusy, setPayBusy] = useState(false);
  if (!me) return null;
  return (
    <div className="space-y-3">
      <Card>
        <p className="text-xs text-clinic">Coin desk</p>
        <p className="font-display text-4xl text-navy tabular-nums">{me.coins}</p>
        <p className="text-sm text-muted">View your coin balance and transaction history. Payments are securely confirmed before coins are added. Assignment questions paid in US dollars remain $3.</p>
        <div className="mt-3 grid grid-cols-1 gap-2">
          <div className="rounded-2xl border border-line bg-mist px-3 py-3">
            <p className="font-bold">100 coins · ₦100</p>
            <p className="text-sm">Standard coin package</p>
          </div>
          <div className="rounded-2xl border border-line bg-mist px-3 py-3">
            <p className="font-bold">200 coins · ₦190</p>
            <p className="text-sm">Discounted coin package</p>
          </div>
          <div className="rounded-2xl border border-line bg-mist px-3 py-3">
            <p className="font-bold">Friday promotion · 120 coins per ₦100</p>
            <p className="text-sm">Available only when the Director enables the promotion.</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn tone="clinic" disabled={payBusy} onClick={async () => {
            setPayBusy(true);
            setPayNote("Opening secure Paystack checkout...");
            try { await startCoinTopup("small"); }
            catch (error) {
              setPayNote(error instanceof Error ? error.message : "Paystack checkout could not be opened.");
              setPayBusy(false);
            }
          }}>
            Buy 100 coins · ₦100
          </Btn>
          <Btn tone="clinic" disabled={payBusy} onClick={async () => {
            setPayBusy(true);
            setPayNote("Opening secure Paystack checkout...");
            try { await startCoinTopup("large"); }
            catch (error) {
              setPayNote(error instanceof Error ? error.message : "Paystack checkout could not be opened.");
              setPayBusy(false);
            }
          }}>
            Buy 200 coins · ₦190
          </Btn>
          <Btn
            tone="ghost"
            onClick={async () => {
              setPayNote("Converting points securely...");
              const message = await redeem();
              if (message) setPayNote(message);
              else setPayNote("Points converted successfully.");
            }}
          >
            Convert 1,000 points
          </Btn>
        </div>
        <p className="mt-3 text-sm text-muted">Coins are added after your payment is confirmed.</p>
        {payNote ? <p className="mt-3 text-sm font-semibold">{payNote}</p> : null}
      </Card>
      <ul className="space-y-2">
        {ledger
          .filter((row) => row.userId === me.id)
          .slice(0, 8)
          .map((row) => (
            <li key={row.id} className="rounded-2xl border border-line bg-card px-3 py-2 text-sm">
              <span className="font-semibold tabular-nums">
                {row.coins ? `${row.coins > 0 ? "+" : ""}${row.coins} coins` : ""} {row.points ? `+${row.points} pts` : ""}
              </span>
              <span className="mt-1 block text-muted">{row.note}</span>
            </li>
          ))}
      </ul>
    </div>
  );
}
