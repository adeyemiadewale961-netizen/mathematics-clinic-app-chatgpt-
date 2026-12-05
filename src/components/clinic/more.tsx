import { useCallback, useEffect, useState } from "react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { VoiceNote } from "@/components/clinic/social";
import { useClinic } from "@/lib/clinic/store";
import { type Role } from "@/lib/clinic/types";
import { listClinicLeaderboard } from "@/lib/clinic/workflows";
import { supabase } from "@/lib/auth/supabase-client";

export { LessonsScreen, BankDesk } from "@/components/clinic/banktree";

export function ResearchScreen() {
  const me = useClinic((s) => s.me());
  const items = useClinic((s) => s.research);
  const submit = useClinic((s) => s.submitResearch);
  const setResearch = useClinic((s) => s.setResearch);
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [options, setOptions] = useState("Yes\nNo");
  const [audioOn, setAudioOn] = useState(false);
  const [voice, setVoice] = useState("");
  const [shareVoice, setShareVoice] = useState("");
  const [error, setError] = useState("");
  const [caption, setCaption] = useState("Please answer this.");
  const audioFee = useClinic((s) => s.audioFee);
  const share = useClinic((s) => s.shareResearch);
  if (!me) return null;
  const visible = items.filter(
    (item) => me.role === "lead" || me.subAdmin || item.userId === me.id || item.shareTo?.includes(me.role),
  );
  const send = (id: string, roles: Role[]) => share(id, roles, caption, shareVoice || undefined);
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Research</h2>
      <p className="text-sm text-muted">Teachers and parents pay first. A voice note adds ₦{audioFee} (admin can change it). Lead can share one paper to students, teachers, parents, or the admin desk, with a caption and a voice note.</p>
      {me.role !== "student" ? (
        <Card>
          <Field value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Research title" aria-label="Title" />
          <Area className="mt-2" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Question" aria-label="Question" />
          <Area className="mt-2" value={options} onChange={(e) => setOptions(e.target.value)} placeholder="One option per line" aria-label="Options" />
          <label className="mt-2 flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={audioOn} onChange={(e) => setAudioOn(e.target.checked)} />
            Attach a voice note · extra ₦{audioFee}
          </label>
          {audioOn ? <VoiceNote disabled={false} onSave={setVoice} /> : null}
          {voice && audioOn ? <audio controls src={voice} className="mt-2 w-full" /> : null}
          {error ? <p className="mt-2 text-sm text-miss">{error}</p> : null}
          <Btn
            className="mt-3"
            tone="clinic"
            onClick={() => {
              const message = submit(title, [{ prompt, options: options.split("\n").map((s) => s.trim()).filter(Boolean) }], audioOn ? voice || "voice-note" : undefined);
              setError(message ?? "");
              if (!message) {
                setTitle("");
                setPrompt("");
                setVoice("");
                setAudioOn(false);
              }
            }}
          >
            Pay and submit
          </Btn>
        </Card>
      ) : (
        <p className="text-sm">Live research appears here after approval or when it is shared to students. Each answer adds points. 1,000 points can become 50 coins.</p>
      )}
      <ul className="space-y-2">
        {visible.map((item) => (
          <li key={item.id} className="rounded-2xl border border-line bg-card p-3 text-sm">
            <p className="font-semibold">{item.title}</p>
            {item.audio && item.audio.startsWith("data:") ? <audio controls src={item.audio} className="mt-2 w-full" /> : item.audio ? <p className="text-xs text-clinic">Voice note attached</p> : null}
            {item.caption ? <p className="text-sm">{item.caption}</p> : null}
            {item.shareVoice ? <audio controls src={item.shareVoice} className="mt-2 w-full" /> : null}
            {item.shareTo?.length ? <p className="text-xs text-muted">Shared to {item.shareTo.join(", ")}</p> : null}
            <p className="text-muted">{item.status}{item.pendHours ? ` · pend ${item.pendHours}h` : ""}</p>
            {me.role === "lead" || me.subAdmin ? (
              <div className="mt-2 space-y-2">
                <Field value={caption} onChange={(e) => setCaption(e.target.value)} aria-label="Share caption" />
                <VoiceNote disabled={false} onSave={setShareVoice} />
                <div className="flex flex-wrap gap-2">
                  <Btn onClick={() => setResearch(item.id, "live")}>Approve</Btn>
                  <Btn tone="ghost" onClick={() => setResearch(item.id, "pended", 4)}>Pend 4h</Btn>
                  <Btn tone="ghost" onClick={() => send(item.id, ["student"])}>Students</Btn>
                  <Btn tone="ghost" onClick={() => send(item.id, ["teacher"])}>Teachers</Btn>
                  <Btn tone="ghost" onClick={() => send(item.id, ["parent"])}>Parents</Btn>
                  <Btn tone="ghost" onClick={() => send(item.id, ["lead"])}>Admin desk</Btn>
                </div>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ProgressScreen() {
  const me = useClinic((s) => s.me());
  const [attempts, setAttempts] = useState<Array<{id:string;score:number;status:string;question_ids:string[];started_at:string;completed_at:string|null}>>([]);
  const [points, setPoints] = useState(0);
  const [coins, setCoins] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const refresh = useCallback(async () => {
    if (!supabase) {
      setError("Progress service is unavailable.");
      return;
    }
    setLoading(true);
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || !auth.user) throw new Error("Sign in to view your progress.");
      const [attemptResult, pointResult, coinResult] = await Promise.all([
        supabase.from("mc_practice_attempts").select("id,score,status,question_ids,started_at,completed_at").eq("user_id", auth.user.id).order("started_at", { ascending: false }).limit(500),
        supabase.from("mc_points_accounts").select("balance").eq("user_id", auth.user.id).maybeSingle(),
        supabase.from("mc_coin_wallets").select("balance").eq("user_id", auth.user.id).maybeSingle(),
      ]);
      if (attemptResult.error) throw attemptResult.error;
      if (pointResult.error) throw pointResult.error;
      if (coinResult.error) throw coinResult.error;
      setAttempts((attemptResult.data ?? []) as typeof attempts);
      setPoints(Number(pointResult.data?.balance ?? 0));
      setCoins(Number(coinResult.data?.balance ?? 0));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your server progress could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { if (me) void refresh(); }, [me?.id, refresh]);
  if (!me) return null;
  const completed = attempts.filter((attempt) => attempt.status === "completed");
  const answered = attempts.reduce((total, attempt) => total + Math.max(0, Object.keys((attempt as unknown as { responses?: Record<string, unknown> }).responses ?? {}).length), 0);
  const correct = completed.reduce((total, attempt) => total + Number(attempt.score ?? 0), 0);
  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-3xl text-navy">Progress</h2>
        <Btn tone="ghost" disabled={loading} onClick={() => void refresh()}>Refresh</Btn>
      </div>
      <p className="mt-2 text-sm">Server-recorded practice sessions: {attempts.length}. Completed: {completed.length}. Correct answers: {correct}.</p>
      <p className="mt-2 text-sm">Points balance: {points}. Coin balance: {coins}.</p>
      {error ? <p role="alert" className="mt-2 text-sm text-miss">{error}</p> : null}
      <div className="mt-3 space-y-2">
        {attempts.slice(0, 20).map((attempt) => (
          <div key={attempt.id} className="flex items-center justify-between rounded-xl border border-line p-2 text-xs">
            <span>{new Date(attempt.started_at).toLocaleString()} · {attempt.status}</span>
            <span className="font-semibold tabular-nums">{attempt.score} / {attempt.question_ids.length}</span>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted">Balances and practice results are read from your authenticated Supabase account, not local device counters.</p>
    </Card>
  );
}

export function LeaderboardScreen() {
  const me = useClinic((s) => s.me());
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const result = await listClinicLeaderboard("competition", "all-time");
      setRows(result.leaderboard);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The server leaderboard could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  if (!me) return null;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-3xl text-navy">Leaderboard</h2>
        <Btn tone="ghost" disabled={loading} onClick={() => void refresh()}>Refresh</Btn>
      </div>
      <p className="text-xs text-muted">Official competition standings are read from server-generated Supabase snapshots.</p>
      {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
      <ol className="space-y-2">
        {rows.map((row) => (
          <li key={String(row.user_id)} className="flex justify-between rounded-2xl border border-line bg-card px-3 py-3 text-sm">
            <span>#{String(row.rank)} · {String(row.user_id)}</span>
            <span className="font-semibold tabular-nums">{String(row.score)}</span>
          </li>
        ))}
      </ol>
      {!loading && !error && rows.length === 0 ? <p className="rounded-xl border border-line p-3 text-sm text-muted">No official standings have been published yet.</p> : null}
    </div>
  );
}

const SETTINGS: { key: string; title: string; body: string }[] = [
  { key: "theme", title: "Soft night colours", body: "Turns the clinic from a pale green paper to a WhatsApp-like dark green. It is not pure black and white, so it is easier on the eyes." },
  { key: "size", title: "Text size", body: "Medium is the default. Small, large, and extra large change every screen at once." },
  { key: "tts", title: "Read aloud", body: "When on, opening a screen speaks a short welcome. Mute it from the speaker button in the header at any time." },
  { key: "retention", title: "Deleted-item memory", body: "The hidden Director view keeps deleted records forever by default. Switch to 90 days or 30 days if you want old deletions to drop. Text logs stay light. Videos stay on Drive, not in the database." },
  { key: "practice", title: "Daily practice", body: "The first practice of the day costs 20 coins. If you are short, the clinic tells you to watch Lessons or purchase coins." },
  { key: "care", title: "Customer Care calls", body: "You call the clinic. A call costs 10 coins per minute. Watch Lessons or buy coins if you do not have enough." },
  { key: "bank", title: "Question Bank", body: "Every question has a private number and staff tags. Learners only see Question 1, Question 2. Two of three managers must approve a new question, and they cannot see each other's votes." },
];

export function SettingsScreen() {
  const theme = useClinic((s) => s.theme);
  const textSize = useClinic((s) => s.textSize);
  const retention = useClinic((s) => s.retention);
  const setLook = useClinic((s) => s.setLook);
  const channel = useClinic((s) => s.channelUrl);
  const setChannelUrl = useClinic((s) => s.setChannelUrl);
  const me = useClinic((s) => s.me());
  const people = useClinic((s) => s.people);
  const visits = useClinic((s) => s.visits);
  const pinResetLimit = useClinic((s) => s.pinResetLimit);
  const streakBonus = useClinic((s) => s.streakBonus);
  const audioFee = useClinic((s) => s.audioFee);
  const setMoneyRules = useClinic((s) => s.setMoneyRules);
  const active = people.filter((person) => Boolean(visits[person.id]?.last)).length;
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Settings</h2>
      {SETTINGS.map((item) => (
        <Card key={item.key}>
          <p className="font-semibold">{item.title}</p>
          <p className="mt-1 text-sm text-muted">{item.body}</p>
        </Card>
      ))}
      <div className="flex flex-wrap gap-2">
        <Btn tone={theme === "light" ? "navy" : "ghost"} onClick={() => setLook({ theme: "light", themeChosen: true })}>Day</Btn>
        <Btn tone={theme === "soft" ? "navy" : "ghost"} onClick={() => setLook({ theme: "soft", themeChosen: true })}>Dark</Btn>
      </div>
      <div className="flex flex-wrap gap-2">
        {(["sm", "md", "lg", "xl"] as const).map((size) => (
          <Btn key={size} tone={textSize === size ? "clinic" : "ghost"} onClick={() => setLook({ textSize: size })}>
            {size === "sm" ? "Small" : size === "md" ? "Medium" : size === "lg" ? "Large" : "Extra large"}
          </Btn>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {(["forever", "90", "30"] as const).map((value) => (
          <Btn key={value} tone={retention === value ? "navy" : "ghost"} onClick={() => setLook({ retention: value })}>
            {value === "forever" ? "Keep forever" : `${value} days`}
          </Btn>
        ))}
      </div>
      {me?.role === "lead" ? (
        <Card>
          <p className="font-semibold">Register and money rules</p>
          <p className="mt-1 text-sm text-muted">{people.length} people on the register. {active} have signed in on this device. Four days in a row pays the streak bonus. Email PIN resets stop after the daily limit and notify an admin. Voice notes on research use the audio fee. Every amount here is editable.</p>
          <label className="mt-2 block text-sm font-semibold">Daily email PIN resets
            <Field className="mt-1" type="number" value={pinResetLimit} onChange={(e) => setMoneyRules({ pinResetLimit: Number(e.target.value) || 1 })} />
          </label>
          <label className="mt-2 block text-sm font-semibold">Streak coins after 4 days
            <Field className="mt-1" type="number" value={streakBonus} onChange={(e) => setMoneyRules({ streakBonus: Number(e.target.value) || 0 })} />
          </label>
          <label className="mt-2 block text-sm font-semibold">Research voice-note fee (₦)
            <Field className="mt-1" type="number" value={audioFee} onChange={(e) => setMoneyRules({ audioFee: Number(e.target.value) || 0 })} />
          </label>
        </Card>
      ) : null}
      {me?.role === "lead" ? (
        <Card>
          <p className="font-semibold">YouTube channel</p>
          <p className="mt-1 text-sm text-muted">Paste the channel link. Subscribe on the Lessons screen opens it.</p>
          <Field className="mt-2" value={channel} onChange={(e) => setChannelUrl(e.target.value)} aria-label="YouTube channel" />
        </Card>
      ) : null}
    </div>
  );
}

export function StaffScreen() {
  const me = useClinic((s) => s.me());
  const push = useClinic((s) => s.push);
  const [step, setStep] = useState<"ask" | "in">("ask");
  const [answer, setAnswer] = useState("");
  if (!me) return null;
  const allowed = me.role === "lead" || Boolean(me.subAdmin);
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Staff</h2>
      {!allowed ? <p className="text-sm text-muted">This box does nothing for a normal account.</p> : null}
      {allowed && step === "ask" ? (
        <Card>
          <p className="font-semibold">Secret question</p>
          <p className="mt-1 text-sm text-muted">What name did the Director give you for this check? Demo answer for the lead desk: Adeyemi.</p>
          <Field className="mt-2" value={answer} onChange={(e) => setAnswer(e.target.value)} aria-label="Secret answer" />
          <Btn className="mt-3" onClick={() => setStep(answer.trim().toLowerCase() === "adeyemi" || me.role === "teacher" ? "in" : "ask")}>Continue</Btn>
        </Card>
      ) : null}
      {allowed && step === "in" ? (
        <div className="space-y-2">
          <p className="text-sm">Duty hours: managers 7am–7pm, sub-admins 8am–5pm. Late replies deduct salary by the amount the Director sets. Every serious mistake needs a deliberate confirmation.</p>
          <Btn className="w-full" onClick={() => push({ name: "bankdesk" })}>Question Bank</Btn>
          <Btn className="w-full" tone="paper" onClick={() => push({ name: "workflow" })}>Live workflow desk</Btn>
          <Btn className="w-full" tone="paper" onClick={() => push({ name: "admin" })}>Lead tools</Btn>
          <Btn className="w-full" tone="ghost" onClick={() => push({ name: "research" })}>Research queue</Btn>
          {me.role === "lead" ? (
            <Card>
              <p className="text-sm font-semibold">Management responsibilities</p>
              <p className="mt-1 text-sm text-muted">Content, questions, research, escalations; customer care, chat limits, and adverts; payments, YouTube, broadcasts, and coin rules. Refunds remain with the Director.</p>
            </Card>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
