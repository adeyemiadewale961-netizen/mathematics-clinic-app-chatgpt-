import { useEffect, useState } from "react";
import {
  BarChart3,
  Bell,
  BookOpen,
  Clapperboard,
  Coins,
  HeartHandshake,
  Megaphone,
  MessagesSquare,
  Radio,
  Sparkles,
  Trophy,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Area, Btn, Card, Charge, Killed, Shown, SmilePop } from "@/components/clinic/chrome";
import { playCorrect, playWrong } from "@/lib/clinic/audio";
import { compLabel, liveSession, useClinic } from "@/lib/clinic/store";
import { CHOICES, LEVELS, type Choice, type Level, type Screen } from "@/lib/clinic/types";

function TttToday() {
  const done = useClinic((s) => s.tttDone);
  const setTttDone = useClinic((s) => s.setTttDone);
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date().getDay()];
  const slots = ["16:00", "17:00", "18:00", "19:00"];
  return (
    <ul className="mt-2 space-y-2">
      {slots.map((slot) => {
        const key = `${day}-${slot}`;
        const on = Boolean(done[key]);
        return (
          <li key={key}>
            <button
              className={`flex w-full items-center justify-between rounded-2xl px-3 py-2 text-sm font-semibold ${on ? "bg-clinic text-paper" : "bg-miss/15 text-miss"}`}
              onClick={() => setTttDone(key, !on)}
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
  const adverts = useClinic((s) => s.adverts);
  const motivations = useClinic((s) => s.motivations ?? []);
  const push = useClinic((s) => s.push);
  const setTab = useClinic((s) => s.setTab);
  const shown = useClinic((s) => s.shown);
  const [slide, setSlide] = useState(0);
  const [showTiles, setShowTiles] = useState(false);
  const canManageAdverts = me?.role === "parent" || me?.role === "teacher" || me?.role === "lead" || Boolean(me?.subAdmin);
  const audienceAllows = (audience: typeof adverts[number]["audience"]) => {
    if (!me) return false;
    if (me.role === "lead" || me.subAdmin) return true;
    if (!audience || audience === "all") return true;
    if (audience === "students") return me.role === "student";
    if (audience === "teachers") return me.role === "teacher";
    if (audience === "parents") return me.role === "parent";
    if (audience === "ts") return me.role === "teacher" || me.role === "student";
    if (audience === "sp") return me.role === "student" || me.role === "parent";
    if (audience === "tp") return me.role === "teacher" || me.role === "parent";
    return false;
  };
  const liveAdverts = adverts.filter((ad) => ad.status === "live" && audienceAllows(ad.audience)).sort((a, b) => b.priority - a.priority);
  const promoCount = liveAdverts.length;

  useEffect(() => {
    if (!promoCount || !shown("home.banner")) {
      setShowTiles(true);
      return;
    }
    const timer = window.setTimeout(() => {
      if (showTiles) {
        setShowTiles(false);
        setSlide((n) => (n + 1) % promoCount);
      } else {
        setShowTiles(true);
      }
    }, showTiles ? 1000 : 5000);
    return () => window.clearTimeout(timer);
  }, [promoCount, showTiles, shown]);

  if (!me) return null;
  const advert = liveAdverts.length ? liveAdverts[slide % liveAdverts.length] : null;
  const now = Date.now();
  const motivation = motivations.find((item) => item.active && (!item.startsAt || new Date(item.startsAt).getTime() <= now) && (!item.endsAt || new Date(item.endsAt).getTime() >= now));

  const tiles: { feature: typeof import("@/lib/clinic/types").FEATURES[number]["id"]; label: string; icon: typeof Trophy; screen?: Screen; tab?: typeof import("@/lib/clinic/types").TABS[number]["id"] }[] = [
    { feature: "nav.assignments", label: "Assignments", icon: BookOpen, tab: "assignments" },
    { feature: "assign.vote", label: "Vote videos", icon: Clapperboard, screen: { name: "videos" } },
    { feature: "nav.chat", label: "Chat", icon: MessagesSquare, tab: "chat" },
    { feature: "assoc", label: "Associations", icon: Users, screen: { name: "associations" } },
    { feature: "nav.counselor", label: "Customer Care", icon: HeartHandshake, tab: "counselor" },
    ...(canSeeAdverts ? [{ feature: "nav.sponsor" as const, label: "Adverts", icon: Megaphone, tab: "sponsor" as const }] : []),
    { feature: "home.analytics", label: "Progress", icon: BarChart3, screen: { name: "progress" } },
    { feature: "comp.spectator", label: "Leaderboard", icon: Trophy, screen: { name: "leaderboard" } },
    { feature: "home.tutorials", label: "Lessons", icon: Clapperboard, tab: "lessons" },
    { feature: "live.meet", label: "Live meeting", icon: Radio, screen: { name: "live" } },
    { feature: "nav.guide", label: "Guide", icon: BookOpen, tab: "guide" },
    { feature: "coins.desk", label: "Coins", icon: Coins, screen: { name: "coins" } },
    { feature: "home.notifications", label: "Notifications", icon: Bell, screen: { name: "notifications" } },
    { feature: "home.settings", label: "Settings", icon: Settings, screen: { name: "settings" } },
    ...(me.role === "lead" || me.subAdmin ? [{ feature: "home.staff" as const, label: "Lead desk", icon: ShieldCheck, screen: { name: "admin" } as Screen }] : []),
    ...(me.role === "teacher" ? [{ feature: "role.teacher" as const, label: "Teacher studio", icon: Users, screen: { name: "teacher" } as Screen }] : []),
    ...(me.role === "parent" ? [{ feature: "role.parent" as const, label: "Parent desk", icon: Users, screen: { name: "parent" } as Screen }] : []),
  ];

  return (
    <div className="space-y-3">
      <Card>
        <p className="text-xs font-semibold uppercase tracking-wide text-clinic">Daily motivation</p>
        <p className="mt-1 text-sm font-semibold text-navy">{motivation?.text ?? "Keep learning one step at a time. Every question you understand is progress."}</p>
      </Card>

      {shown("home.banner") && !showTiles && advert ? (
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wide text-clinic">Approved educational video</p>
          <h2 className="mt-1 font-display text-2xl text-navy">{advert.sponsor}</h2>
          {advert.youtubeVideoId ? <iframe className="mt-2 aspect-video w-full rounded-2xl" title={advert.sponsor} src={`https://www.youtube-nocookie.com/embed/${advert.youtubeVideoId}?autoplay=1&mute=1&playsinline=1`} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen /> : null}
          <p className="mt-2 text-sm text-muted">{advert.message}</p>
          {canManageAdverts ? <Btn className="mt-2" tone="ghost" onClick={() => setTab("sponsor")}>Advert management</Btn> : null}
        </Card>
      ) : null}

      {showTiles || !shown("home.banner") || promoCount === 0 ? (
        <Shown id="home.grid">
          <div className="grid grid-cols-3 gap-2">
            {tiles.filter((tile) => shown(tile.feature)).map((tile) => {
              const Icon = tile.icon;
              return (
                <button
                  key={tile.label}
                  className="flex min-h-24 w-full flex-col items-center justify-center gap-2 rounded-2xl bg-mist px-2 py-3 text-ink"
                  onClick={() => {
                    if (tile.tab) setTab(tile.tab);
                    else if (tile.screen) push(tile.screen);
                  }}
                >
                  <Icon className="size-6 text-clinic" strokeWidth={2} />
                  <span className="text-center text-xs leading-tight font-semibold">{tile.label}</span>
                </button>
              );
            })}
          </div>
        </Shown>
      ) : null}
    </div>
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

export function VideoScreen({ youtubeId, title }: { youtubeId: string; title: string }) {
  const consent = useClinic((s) => s.youtubeConsent);
  const setFlag = useClinic((s) => s.setFlag);
  const [full, setFull] = useState(false);
  if (!consent) {
    return (
      <Card>
        <h2 className="font-display text-2xl text-navy">Before the video</h2>
        <p className="mt-2 text-sm text-muted">
          Lessons stream from YouTube. Nothing is bundled in the app. Agree once, or subscribe on the linked channel, and the player opens.
        </p>
        <div className="mt-4 flex flex-col gap-2">
          <Btn onClick={() => setFlag("youtubeConsent", true)}>I agree</Btn>
          <a
            className="inline-flex min-h-11 items-center justify-center rounded-2xl bg-clinic px-4 text-sm font-semibold text-paper"
            href="https://www.youtube.com/@MATHEMATICSCLINIC-p2d?sub_confirmation=1"
            target="_blank"
            rel="noreferrer"
            onClick={() => setFlag("youtubeConsent", true)}
          >
            Subscribe
          </a>
        </div>
      </Card>
    );
  }
  return (
    <div className="space-y-3">
      <h2 className="font-display text-2xl text-navy">{title}</h2>
      <div className={full ? "fixed inset-0 z-30 bg-ink p-3" : ""}>
        <iframe
          className={full ? "h-full w-full rounded-2xl" : "aspect-video w-full rounded-2xl"}
          src={`https://www.youtube-nocookie.com/embed/${youtubeId}?rel=0`}
          title={title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
        />
        <Btn
          className="mt-3"
          tone="paper"
          onClick={() => {
            setFull((value) => !value);
            const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
            if (!full) void orientation.lock?.("landscape").catch(() => undefined);
            else void orientation.unlock?.();
          }}
        >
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
  if (!me) return null;
  return (
    <div className="space-y-3">
      <Card>
        <p className="text-xs text-clinic">Coin desk</p>
        <p className="font-display text-4xl text-navy tabular-nums">{me.coins}</p>
        <p className="text-sm text-muted">Online payments are not enabled yet. Paystack has not been connected, and the OPay fallback has not yet been linked to verified payment reconciliation. Do not send money or expect coins from the payment buttons until the Director announces that payments are live. Dollar assignment questions are planned at $3. Monthly top-up plans are ₦1,000, ₦2,000, or ₦3,000.</p>
        <div className="mt-3 grid grid-cols-1 gap-2">
          {[
            ["Week", "₦1,000", "7 days of practice + lessons"],
            ["Month", "₦3,000", "30 days plus extra coins"],
            ["Term", "₦8,000", "A school term of clinic access"],
          ].map(([name, price, body]) => (
            <div key={name} className="rounded-2xl border border-line bg-mist px-3 py-3">
              <p className="font-bold">{name} · {price}</p>
              <p className="text-sm">{body}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {["Card", "Bank transfer", "USSD"].map((method) => (
            <Btn key={method} tone="clinic" disabled title="Payments are not enabled yet">
              {method} · coming soon
            </Btn>
          ))}
          <Btn
            tone="ghost"
            onClick={() => {
              const message = redeem();
              if (message) setPayNote(message);
              else setPayNote("1,000 points became 50 coins.");
            }}
          >
            Convert 1,000 points
          </Btn>
        </div>
        <p className="mt-3 text-sm font-semibold text-miss">Payment processing is disabled until secure Paystack verification and OPay transfer reconciliation are implemented.</p>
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
