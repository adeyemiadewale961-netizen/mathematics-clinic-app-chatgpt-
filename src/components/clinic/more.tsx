// Progress activity and wallet summaries are sourced from mc_practice_attempts, mc_points_accounts and mc_coin_wallets.
import { useCallback, useEffect, useRef, useState } from "react";
import { Share2 } from "lucide-react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { VoiceNote } from "@/components/clinic/social";
import { useClinic } from "@/lib/clinic/store";
import { type Role } from "@/lib/clinic/types";
import { listClinicLeaderboard } from "@/lib/clinic/workflows";
import { supabase } from "@/lib/auth/supabase-client";
import { changeMyClinicPin } from "@/lib/auth/clinic-auth";
import { digestPin } from "@/lib/clinic/cloud";
import { getMyClinicStaffAccess } from "@/lib/clinic/backend-auth";
import { BarChart, Bar, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, LineChart, Line } from "recharts";
import { PolicyLibrary } from "@/components/clinic/legal";

export { LessonsScreen, BankDesk } from "@/components/clinic/banktree";

function speakResearchText(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window) || !text.trim()) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-NG";
  utterance.rate = 0.92;
  window.speechSynthesis.speak(utterance);
}

function ResearchQuestionCard({ title, prompt, options }: { title: string; prompt: string; options: string[] }) {
  const [muted, setMuted] = useState(false);
  const [choice, setChoice] = useState<number | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setMuted(false);
    setChoice(null);
    const node = cardRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        speakResearchText(`${title}. ${prompt}. The options are: ${options.map((option, index) => `Option ${String.fromCharCode(65 + index)}: ${option}`).join(". ")}.`);
        observer.disconnect();
      }
    }, { threshold: 0.55 });
    observer.observe(node);
    return () => observer.disconnect();
  }, [title, prompt, options]);
  const selectOption = (index: number) => {
    setChoice(index);
    const letter = String.fromCharCode(65 + index);
    if (!muted) speakResearchText(`Your opinion is option ${letter}. Your choice is option ${letter}: ${options[index]}.`);
  };
  return (
    <div ref={cardRef} className="mt-3 rounded-xl border border-line bg-paper p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">{prompt}</p>
        <button type="button" className="shrink-0 rounded-full border border-line px-3 py-2 text-xs font-semibold" onClick={() => { setMuted(true); if ("speechSynthesis" in window) window.speechSynthesis.cancel(); }} aria-label="Mute this research question">Mute this question</button>
      </div>
      <div className="mt-2 grid gap-2">
        {options.map((option, index) => {
          const letter = String.fromCharCode(65 + index);
          return <button key={index} type="button" onClick={() => selectOption(index)} className={`min-h-10 rounded-lg border px-3 py-2 text-left text-sm ${choice === index ? "border-clinic bg-clinic/10 font-bold" : "border-line bg-card"}`}>
            <span className="mr-2 font-bold">{letter}.</span>{option}
          </button>;
        })}
      </div>
      {choice !== null ? <p className="mt-2 text-xs font-semibold text-clinic">Your choice is option {String.fromCharCode(65 + choice)}.</p> : null}
      {muted ? <p className="mt-1 text-xs text-muted">This question is muted. The next research question will still read aloud.</p> : null}
    </div>
  );
}

export function ResearchScreen() {
  const me = useClinic((s) => s.me());
  const items = useClinic((s) => s.research);
  const submit = useClinic((s) => s.submitResearch);
  const setResearch = useClinic((s) => s.setResearch);
  const [title, setTitle] = useState("What's your opinion?");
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
      <h2 className="font-display text-3xl text-navy">What's your opinion?</h2>
      {me.role !== "student" ? (
        <Card>
          <p className="text-sm text-muted">Create a short research question. Each option should be brief (ideally one line). Questions and options are read aloud automatically; participants can mute the current question only.</p>
          <Field value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Research title" aria-label="Research title" />
          <Area className="mt-2" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Research question" aria-label="Research question" />
          <Area className="mt-2" value={options} onChange={(e) => setOptions(e.target.value.split("\n").map((line) => line.slice(0, 70)).join("\n"))} placeholder="One short option per line" aria-label="Answer options" />
          <p className="mt-1 text-xs text-muted">Keep each option to 70 characters or fewer. Add or remove lines to match the question (including True/False questions).</p>
          <label className="mt-2 flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={audioOn} onChange={(e) => setAudioOn(e.target.checked)} />
            Attach an optional voice note · extra ₦{audioFee}
          </label>
          {audioOn ? <VoiceNote disabled={false} onSave={setVoice} /> : null}
          {voice && audioOn ? <audio controls src={voice} className="mt-2 w-full" /> : null}
          {error ? <p className="mt-2 text-sm text-miss">{error}</p> : null}
          <Btn
            className="mt-3"
            tone="clinic"
            onClick={() => {
              const cleanOptions = options.split("\n").map((s) => s.trim().slice(0, 70)).filter(Boolean).slice(0, 6);
              if (!prompt.trim() || cleanOptions.length < 2) {
                setError("Enter a research question and at least two short answer options.");
                return;
              }
              const message = submit(title.trim() || "What's your opinion?", [{ prompt: prompt.trim(), options: cleanOptions }], audioOn ? voice || "voice-note" : undefined);
              setError(message ?? "");
              if (!message) {
                setTitle("What's your opinion?");
                setPrompt("");
                setOptions("Yes\nNo");
                setVoice("");
                setAudioOn(false);
              }
            }}
          >
            Pay and submit
          </Btn>
        </Card>
      ) : (
        <p className="text-sm">Research questions and their options are read aloud automatically. Select your answer; your selected option will be spoken back to you.</p>
      )}
      <ul className="space-y-2">
        {visible.map((item) => (
          <li key={item.id} className="rounded-2xl border border-line bg-card p-3 text-sm">
            <p className="font-semibold">{item.title}</p>
            {item.audio && item.audio.startsWith("data:") ? <audio controls src={item.audio} className="mt-2 w-full" /> : item.audio ? <p className="text-xs text-clinic">Voice note attached</p> : null}
            {item.caption ? <p className="text-sm">{item.caption}</p> : null}
            {item.shareVoice ? <audio controls src={item.shareVoice} className="mt-2 w-full" /> : null}
            {item.questions.map((question, index) => <ResearchQuestionCard key={`${item.id}-${index}`} title={item.title} prompt={question.prompt} options={question.options} />)}
            {item.shareTo?.length ? <p className="mt-2 text-xs text-muted">Shared to {item.shareTo.join(", ")}</p> : null}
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

type LearningActivityRow = {
  id: string;
  activity_type: "practice_questions" | "multiplication_table" | "competition_attempt" | "lesson_watched" | "new_lesson_viewed";
  quantity: number;
  source_id: string;
  occurred_at: string;
  metadata: Record<string, unknown> | null;
  child_clinic_id?: string;
  child_user_id?: string;
};

function lagosDateKey(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return new Date(date.getTime() + 60 * 60 * 1000).toISOString().slice(0, 10);
}

function activityLabel(type: LearningActivityRow["activity_type"]) {
  return ({
    practice_questions: "Practice questions",
    multiplication_table: "Multiplication-table practice",
    competition_attempt: "Competition attempted",
    lesson_watched: "Lessons watched",
    new_lesson_viewed: "New lessons viewed",
  })[type];
}

function activityCounts(rows: LearningActivityRow[]) {
  const result = { practice: 0, tables: 0, competitions: 0, lessons: 0, newLessons: 0 };
  for (const row of rows) {
    if (row.activity_type === "practice_questions") result.practice += Number(row.quantity || 0);
    if (row.activity_type === "multiplication_table") result.tables += Number(row.quantity || 0);
    if (row.activity_type === "competition_attempt") result.competitions += Number(row.quantity || 0);
    if (row.activity_type === "lesson_watched") result.lessons += Number(row.quantity || 0);
    if (row.activity_type === "new_lesson_viewed") result.newLessons += Number(row.quantity || 0);
  }
  return result;
}

export function ProgressScreen() {
  const me = useClinic((s) => s.me());
  const flash = useClinic((s) => s.flash);
  const [activities, setActivities] = useState<LearningActivityRow[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDay, setSelectedDay] = useState(lagosDateKey(new Date()));
  const [period, setPeriod] = useState<"week" | "month">("week");

  const refresh = useCallback(async () => {
    if (!supabase) {
      setError("Your progress could not be loaded right now.");
      return;
    }
    setLoading(true);
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || !auth.user) throw new Error("Sign in to view your progress.");
      const since = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000).toISOString();
      if (me?.role === "parent") {
        const result = await supabase.rpc("mc_get_parent_child_learning_activity", { p_since: since });
        if (result.error) throw result.error;
        setActivities((result.data ?? []) as LearningActivityRow[]);
      } else {
        const result = await supabase
          .from("mc_learning_activity")
          .select("id,activity_type,quantity,source_id,occurred_at,metadata")
          .eq("user_id", auth.user.id)
          .gte("occurred_at", since)
          .order("occurred_at", { ascending: false })
          .limit(3000);
        if (result.error) throw result.error;
        setActivities((result.data ?? []) as LearningActivityRow[]);
      }
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your progress could not be loaded. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [me?.role]);

  useEffect(() => { if (me) void refresh(); }, [me?.id, me?.role, refresh]);

  const today = new Date(Date.now() + 60 * 60 * 1000);
  const todayUTC = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const weekStart = new Date(todayUTC);
  weekStart.setUTCDate(weekStart.getUTCDate() - weekStart.getUTCDay() + weekOffset * 7);
  const weekKeys = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(weekStart);
    date.setUTCDate(date.getUTCDate() + index);
    return date.toISOString().slice(0, 10);
  });
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const monthDays = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)).getUTCDate();
  const monthKeys = Array.from({ length: monthDays }, (_, index) => {
    const date = new Date(monthStart);
    date.setUTCDate(index + 1);
    return date.toISOString().slice(0, 10);
  });
  const rowsForDay = (key: string) => activities.filter((row) => lagosDateKey(row.occurred_at) === key);
  const weekData = weekKeys.map((key, index) => {
    const counts = activityCounts(rowsForDay(key));
    return {
      key,
      label: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][index],
      ...counts,
      total: counts.practice + counts.tables + counts.competitions + counts.lessons + counts.newLessons,
    };
  });
  const monthData = monthKeys.map((key) => {
    const counts = activityCounts(rowsForDay(key));
    const day = Number(key.slice(-2));
    return {
      key,
      label: String(day),
      ...counts,
      total: counts.practice + counts.tables + counts.competitions + counts.lessons + counts.newLessons,
    };
  });
  const chartData = period === "week" ? weekData : monthData;

  const multiplicationProgress = Object.values(activities.reduce((groups, row) => {
    if (row.activity_type !== "multiplication_table" || row.metadata?.mode !== "progressive") return groups;
    const tableNumber = Number(row.metadata?.table_number);
    const correct = Number(row.metadata?.correct);
    const total = Number(row.metadata?.total ?? 12);
    if (!Number.isInteger(tableNumber) || tableNumber < 2 || tableNumber > 12 || !Number.isFinite(correct) || total <= 0) return groups;
    const key = String(tableNumber);
    const current = groups[key] ?? { table: "Table " + tableNumber, totalCorrect: 0, totalQuestions: 0, sessions: 0 };
    current.totalCorrect += correct;
    current.totalQuestions += total;
    current.sessions += 1;
    groups[key] = current;
    return groups;
  }, {} as Record<string, { table: string; totalCorrect: number; totalQuestions: number; sessions: number }>))
    .map((row) => ({ ...row, averageCorrect: Number((row.totalCorrect / row.sessions).toFixed(1)) }))
    .sort((a, b) => Number(a.table.slice(6)) - Number(b.table.slice(6)));

  const hourlyChallengeScores = activities
    .filter((row) => row.activity_type === "multiplication_table" && row.metadata?.mode === "hourly_challenge")
    .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))
    .slice(-20)
    .map((row) => ({
      label: new Date(row.occurred_at).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
      score: Number(row.metadata?.correct ?? 0),
    }));


  const selectedRows = rowsForDay(selectedDay).sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  const selectedCounts = activityCounts(selectedRows);
  const weekTotals = activityCounts(activities.filter((row) => weekKeys.includes(lagosDateKey(row.occurred_at))));
  const monthTotals = activityCounts(activities.filter((row) => monthKeys.includes(lagosDateKey(row.occurred_at))));
  const reportTitle = period === "week"
    ? `Weekly progress · ${weekKeys[0]} to ${weekKeys[6]}`
    : `Monthly progress · ${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, "0")}`;
  const shareReport = async () => {
    const totals = period === "week" ? weekTotals : monthTotals;
    const text = [
      "Mathematics Clinic progress report",
      reportTitle,
      `Practice questions: ${totals.practice}`,
      `Multiplication-table practice: ${totals.tables}`,
      `Competitions attempted: ${totals.competitions}`,
      `Lessons watched: ${totals.lessons}`,
      `New lessons viewed: ${totals.newLessons}`,
    ].join("\\n");
    try {
      if (navigator.share) await navigator.share({ title: "Mathematics Clinic progress", text, url: window.location.href });
      else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        flash("Progress report copied. You can now share it.");
      } else flash("Sharing is not available on this device.");
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) flash("The report could not be shared.");
    }
  };

  if (!me) return null;
  const totals = period === "week" ? weekTotals : monthTotals;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-3xl text-navy">{me.role === "parent" ? "Children’s progress report" : "Progress report"}</h2>
        <div className="flex gap-2">
          <Btn tone="ghost" disabled={loading} onClick={() => void refresh()}>Refresh</Btn>
          <Btn tone="clinic" onClick={() => void shareReport()}><Share2 className="size-4" />Share</Btn>
        </div>
      </div>
      {me.role === "parent" ? <p className="text-sm text-muted">This report combines learning activity for children linked to your parent account. Link a child’s Clinic account to include their progress here.</p> : null}
      <div className="flex gap-2">
        <Btn tone={period === "week" ? "navy" : "paper"} onClick={() => setPeriod("week")}>Weekly</Btn>
        <Btn tone={period === "month" ? "navy" : "paper"} onClick={() => setPeriod("month")}>Monthly</Btn>
      </div>
      {period === "week" ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-card p-2">
          <Btn tone="ghost" onClick={() => { const previous = new Date(weekStart); previous.setUTCDate(previous.getUTCDate() - 7); setWeekOffset((value) => value - 1); setSelectedDay(previous.toISOString().slice(0, 10)); }}>Previous week</Btn>
          <span className="text-xs font-semibold">{weekKeys[0]} – {weekKeys[6]}</span>
          <Btn tone="ghost" disabled={weekOffset === 0} onClick={() => { const next = new Date(weekStart); next.setUTCDate(next.getUTCDate() + 7); setWeekOffset((value) => value + 1); setSelectedDay(next.toISOString().slice(0, 10)); }}>Next week</Btn>
        </div>
      ) : (
        <p className="text-sm text-muted">{today.toLocaleDateString("en-NG", { month: "long", year: "numeric", timeZone: "UTC" })}</p>
      )}
      {error ? <p role="alert" className="rounded-xl bg-miss/10 p-3 text-sm text-miss">{error}</p> : null}
      {loading ? <p className="text-sm text-muted">Loading your activity…</p> : null}
      <div className="grid grid-cols-2 gap-2">
        {[
          ["Practice questions", totals.practice],
          ["Multiplication tables", totals.tables],
          ["Competitions attempted", totals.competitions],
          ["Lessons watched", totals.lessons],
          ["New lessons viewed", totals.newLessons],
        ].map(([label, value]) => (
          <Card key={String(label)}><p className="text-2xl font-bold tabular-nums text-navy">{value}</p><p className="text-xs text-muted">{label}</p></Card>
        ))}
      </div>
      <Card className="!bg-mist">
        <h3 className="font-semibold">{period === "week" ? "Daily activity — weekly bar chart" : "Daily activity — monthly bar chart"}</h3>
        <p className="mt-1 text-xs text-muted">Each coloured section represents a type of learning activity. Taller bars mean more activity on that day.</p>
        <div className="mt-3 h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 8, bottom: 4, left: -18 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
              <Tooltip />
              <Bar dataKey="practice" name="Practice questions" stackId="a" fill="#1d4ed8" />
              <Bar dataKey="tables" name="Multiplication tables" stackId="a" fill="#0f766e" />
              <Bar dataKey="competitions" name="Competitions" stackId="a" fill="#b45309" />
              <Bar dataKey="lessons" name="Lessons watched" stackId="a" fill="#7c3aed" />
              <Bar dataKey="newLessons" name="New lessons" stackId="a" fill="#be123c" />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <h3 className="mt-4 font-semibold">Improvement trend</h3>
        <div className="mt-2 h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 8, right: 8, bottom: 4, left: -18 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
              <Tooltip />
              <Line type="monotone" dataKey="total" name="Activity" stroke="#0f766e" strokeWidth={3} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>
      <Card className="!bg-mist">
        <h3 className="font-semibold">Multiplication-table mastery</h3>
        <p className="mt-1 text-xs text-muted">Average correct answers in your 12-question progressive sessions. A score of 9 or more is the mastery target for each table.</p>
        {multiplicationProgress.length ? (
          <div className="mt-3 h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={multiplicationProgress} margin={{ top: 8, right: 8, bottom: 4, left: -18 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="table" tick={{ fontSize: 10 }} />
                <YAxis domain={[0, 12]} allowDecimals={false} tick={{ fontSize: 10 }} />
                <Tooltip />
                <Bar dataKey="averageCorrect" name="Average correct out of 12" fill="#0f766e" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : <p className="mt-3 text-sm text-muted">Your table-by-table progress graph will appear after your first progressive session.</p>}
      </Card>
      <Card className="!bg-mist">
        <h3 className="font-semibold">Hourly challenge score trend</h3>
        <p className="mt-1 text-xs text-muted">Your latest completed 12-question challenges, showing how your scores are changing.</p>
        {hourlyChallengeScores.length ? (
          <div className="mt-3 h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={hourlyChallengeScores} margin={{ top: 8, right: 8, bottom: 4, left: -18 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={{ fontSize: 9 }} />
                <YAxis domain={[0, 12]} allowDecimals={false} tick={{ fontSize: 10 }} />
                <Tooltip />
                <Line type="monotone" dataKey="score" name="Correct out of 12" stroke="#1d4ed8" strokeWidth={3} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : <p className="mt-3 text-sm text-muted">Your hourly challenge score graph will appear after your first completed challenge.</p>}
      </Card>
      {period === "week" ? (
        <Card>
          <h3 className="font-semibold">Daily activity this week</h3>
          <div className="mt-3 grid grid-cols-7 gap-1">
            {weekData.map((day) => (
              <button key={day.key} onClick={() => setSelectedDay(day.key)} className={`rounded-xl border px-1 py-2 text-center ${selectedDay === day.key ? "border-clinic bg-mist" : "border-line bg-card"}`}>
                <span className="block text-[10px] font-semibold">{day.label}</span>
                <span className="block text-sm font-bold tabular-nums">{day.total}</span>
              </button>
            ))}
          </div>
          <p className="mt-3 text-sm font-semibold">{selectedDay} · Daily activity</p>
          <div className="mt-2 space-y-2">
            {selectedRows.length ? selectedRows.map((row) => (
              <div key={row.id} className="flex items-center justify-between gap-2 rounded-xl border border-line p-2 text-sm">
                <span>{activityLabel(row.activity_type)}{typeof row.metadata?.title === "string" ? ` · ${row.metadata.title}` : ""}</span>
                <span className="font-semibold tabular-nums">+{row.quantity}</span>
              </div>
            )) : <p className="text-sm text-muted">No recorded activity for this day yet.</p>}
          </div>
          <p className="mt-3 text-xs text-muted">
            Practice: {selectedCounts.practice} questions · Tables: {selectedCounts.tables} · Competitions: {selectedCounts.competitions} · Lessons: {selectedCounts.lessons}
          </p>
        </Card>
      ) : null}
      <p className="text-xs text-muted">Your weekly report runs from Sunday to Saturday. Your leaderboard remains separate and shows competition standings.</p>
    </div>
  );
}


function MultiplicationLeaderboardPanel() {
  const [data, setData] = useState<{
    available?: boolean; score?: number; state_rank?: number; national_rank?: number;
    state_total?: number; national_total?: number;
    standings?: { name: string; state: string; score: number; state_rank: number; national_rank: number }[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    try {
      const { data: result, error: rpcError } = await supabase.rpc("mc_get_my_hourly_multiplication_leaderboard");
      if (rpcError) throw rpcError;
      setData(result as typeof data);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Multiplication standings could not be loaded.");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Hourly multiplication challenge</h3>
        <Btn tone="ghost" disabled={loading} onClick={() => void refresh()}>Refresh</Btn>
      </div>
      {loading ? <p className="mt-2 text-sm text-muted">Loading your latest result…</p> : null}
      {error ? <p role="alert" className="mt-2 text-sm text-miss">{error}</p> : null}
      {!loading && !error && !data?.available ? <p className="mt-2 text-sm text-muted">Your latest state and national result will appear here after you complete an hourly challenge and the hour closes.</p> : null}
      {data?.available ? <>
        <p className="mt-2 text-3xl font-bold tabular-nums text-navy">{data.score} / 5</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-mist p-3"><p className="text-xs text-muted">State rank</p><p className="text-2xl font-bold">#{data.state_rank}</p><p className="text-xs text-muted">of {data.state_total}</p></div>
          <div className="rounded-xl bg-mist p-3"><p className="text-xs text-muted">National rank</p><p className="text-2xl font-bold">#{data.national_rank}</p><p className="text-xs text-muted">of {data.national_total}</p></div>
        </div>
        <h4 className="mt-3 text-sm font-semibold">National top 10</h4>
        <ol className="mt-2 space-y-1">
          {(data.standings ?? []).slice(0, 10).map((row) => (
            <li key={row.national_rank} className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-2 text-xs">
              <span>#{row.national_rank} · {row.name} <span className="text-muted">({row.state})</span></span>
              <span className="font-semibold tabular-nums">{row.score}/5</span>
            </li>
          ))}
        </ol>
      </> : null}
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
      setError(cause instanceof Error ? cause.message : "The leaderboard could not be loaded. Please try again.");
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
      <p className="text-xs text-muted">Official competition standings.</p>
      <MultiplicationLeaderboardPanel />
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
  { key: "tts", title: "Mathematics Clinic voice", body: "Automatic reading is muted for now. The app will use the approved Mathematics Clinic voice recording when voice narration is connected; it will not substitute the phone’s generic synthetic voice." },
  { key: "retention", title: "Deleted items", body: "Choose how long deleted records are retained." },
  { key: "practice", title: "Daily practice", body: "The first practice of the day costs 20 coins. If you are short, the clinic tells you to watch Lessons or purchase coins." },
  { key: "care", title: "Customer Care calls", body: "You call the clinic. A call costs 10 coins per minute. Watch Lessons or buy coins if you do not have enough." },
  { key: "bank", title: "Question Bank", body: "Every question has a private number and staff tags. Learners only see Question 1, Question 2. Two of three managers must approve a new question, and they cannot see each other's votes." },
];

export function SettingsScreen() {
  const theme = useClinic((s) => s.theme);
  const textSize = useClinic((s) => s.textSize);
  const retention = useClinic((s) => s.retention);
  const setLook = useClinic((s) => s.setLook);
  const setTab = useClinic((s) => s.setTab);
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
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmNewPin, setConfirmNewPin] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const [pinMessage, setPinMessage] = useState("");
  const [isClinicDirector, setIsClinicDirector] = useState(false);
  const [liveUpdateIndicatorEnabled, setLiveUpdateIndicatorEnabled] = useState(() => localStorage.getItem("mc-live-update-indicator-enabled") !== "0");
  const [counselorCallsEnabled, setCounselorCallsEnabled] = useState(false);
  const [counselorCallsProviderReady, setCounselorCallsProviderReady] = useState(false);
  const [callControlBusy, setCallControlBusy] = useState(false);
  const [callControlMessage, setCallControlMessage] = useState("");
  useEffect(() => {
    let active = true;
    void (async () => {
      if (!supabase) return;
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return;
      const { data: grant } = await supabase.from("user_roles").select("user_id")
        .eq("user_id", auth.user.id).eq("role", "director").is("branch_id", null).maybeSingle();
      if (!active || !grant) return;
      setIsClinicDirector(true);
      const { data: settings } = await supabase.from("mc_app_settings")
        .select("counselor_calls_enabled,counselor_calls_provider_ready").eq("id", true).maybeSingle();
      if (active) {
        setCounselorCallsProviderReady(Boolean(settings?.counselor_calls_provider_ready));
        setCounselorCallsEnabled(Boolean(settings?.counselor_calls_enabled && settings?.counselor_calls_provider_ready));
      }
    })();
    return () => { active = false; };
  }, []);
  const updateLiveUpdateIndicator = async (enabled: boolean) => {
    localStorage.setItem("mc-live-update-indicator-enabled", enabled ? "1" : "0");
    setLiveUpdateIndicatorEnabled(enabled);
    if (!enabled) {
      try {
        const response = await fetch("https://raw.githubusercontent.com/adeyemiadewale961-netizen/mathematics-clinic-app-chatgpt-/supabase-only-no-grok-no-vercel/public/deployment-status.json?dismiss=" + Date.now(), { cache: "no-store" });
        if (response.ok) {
          const marker = await response.json() as { commit?: string };
          if (marker.commit) localStorage.setItem("mc-live-update-indicator-dismissed-sha", marker.commit);
        }
      } catch { /* The Director's off switch is saved locally even if the status check is offline. */ }
    }
    window.dispatchEvent(new CustomEvent("mc-update-indicator-setting-changed", { detail: { enabled } }));
  };
  const updateCounselorCallControl = async (enabled: boolean) => {
    if (!supabase || !isClinicDirector) return;
    setCallControlBusy(true); setCallControlMessage("");
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Please sign in again.");
      const { error } = await supabase.from("mc_app_settings").update({
        counselor_calls_enabled: enabled, updated_by: auth.user.id, updated_at: new Date().toISOString(),
      }).eq("id", true);
      if (error) throw error;
      setCounselorCallsEnabled(enabled);
      setCallControlMessage(enabled ? "Counselor calling enabled." : "Counselor calling locked.");
    } catch (e) { setCallControlMessage(e instanceof Error ? e.message : "The call setting could not be updated."); }
    finally { setCallControlBusy(false); }
  };
  const submitPinChange = async () => {
    setPinMessage("");
    if (!/^\d{4}$/.test(currentPin) || !/^\d{4}$/.test(newPin)) { setPinMessage("Enter four digits for each PIN."); return; }
    if (newPin !== confirmNewPin) { setPinMessage("The new PIN entries do not match."); return; }
    if (currentPin === newPin) { setPinMessage("Choose a different new PIN."); return; }
    setPinBusy(true);
    const result = await changeMyClinicPin(currentPin, newPin);
    setPinBusy(false);
    if (!result.ok) { setPinMessage(result.error); return; }
    if (me) {
      const pinHash = await digestPin(newPin);
      useClinic.setState((state) => ({ people: state.people.map((person) => person.id === me.id ? { ...person, pinHash } : person) }));
    }
    setCurrentPin(""); setNewPin(""); setConfirmNewPin("");
    setPinMessage("Your PIN has been changed successfully.");
  };
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Settings</h2>
      <Card>
        <p className="font-semibold">Customer Care</p>
        <p className="mt-1 text-sm text-muted">Open the Customer Care tab to send a support message or request help from the Clinic team.</p>
        <Btn className="mt-3 w-full" tone="clinic" onClick={() => setTab("counselor")}>Open Customer Care</Btn>
      </Card>
      <PolicyLibrary/>
      <Card>
        <p className="font-semibold">Change your Clinic PIN</p>
        <p className="mt-1 text-sm text-muted">Enter your current four-digit PIN, then choose and confirm a new one. Your PIN is verified and updated securely.</p>
        <label className="mt-3 block text-sm font-semibold">Current PIN<Field className="mt-1" type="password" inputMode="numeric" maxLength={4} value={currentPin} onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, "").slice(0, 4))} /></label>
        <label className="mt-2 block text-sm font-semibold">New PIN<Field className="mt-1" type="password" inputMode="numeric" maxLength={4} value={newPin} onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 4))} /></label>
        <label className="mt-2 block text-sm font-semibold">Confirm new PIN<Field className="mt-1" type="password" inputMode="numeric" maxLength={4} value={confirmNewPin} onChange={(e) => setConfirmNewPin(e.target.value.replace(/\D/g, "").slice(0, 4))} /></label>
        {pinMessage ? <p role="status" className="mt-2 text-sm">{pinMessage}</p> : null}
        <Btn className="mt-3" tone="clinic" disabled={pinBusy} onClick={() => void submitPinChange()}>{pinBusy ? "Changing PIN…" : "Change PIN"}</Btn>
      </Card>

      {isClinicDirector ? (
        <Card>
          <p className="font-semibold">Live update indicator</p>
          <p className="mt-1 text-sm text-muted">When Cloudflare successfully publishes a new version, the Mathematics Clinic logo turns completely white. This switch controls that update sign on this device.</p>
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-sm font-semibold">{liveUpdateIndicatorEnabled ? "Update sign enabled" : "Update sign turned off"}</span>
            <Btn tone={liveUpdateIndicatorEnabled ? "miss" : "clinic"} onClick={() => void updateLiveUpdateIndicator(!liveUpdateIndicatorEnabled)}>{liveUpdateIndicatorEnabled ? "Turn off sign" : "Turn on sign"}</Btn>
          </div>
        </Card>
      ) : null}
      {isClinicDirector ? (
        <Card>
          <p className="font-semibold">Counselor calling control</p>
          <p className="mt-1 text-sm text-muted">Calling remains locked until the clinic has its telephony account and server configuration ready. The Director can enable it here when that setup is complete.</p>
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-sm font-semibold">{counselorCallsEnabled ? "Calling enabled" : "Calling locked"}</span>
            <Btn tone={counselorCallsEnabled ? "miss" : "clinic"} disabled={callControlBusy || (!counselorCallsProviderReady && !counselorCallsEnabled)} onClick={() => void updateCounselorCallControl(!counselorCallsEnabled)}>{callControlBusy ? "Saving…" : counselorCallsEnabled ? "Lock calling" : "Enable calling"}</Btn>
          </div>
          {!counselorCallsProviderReady ? <p className="mt-2 text-xs text-muted">Provider setup is not marked ready yet. The Director enable switch will unlock after the calling service has been configured and verified.</p> : null}
          {callControlMessage ? <p role="status" className="mt-2 text-xs text-muted">{callControlMessage}</p> : null}
        </Card>
      ) : null}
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


export { DirectorControlPanel } from "@/components/clinic/director-panel";

export function StaffScreen() {
  const me = useClinic((s) => s.me());
  const push = useClinic((s) => s.push);
  const [director, setDirector] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const [canAccessQuestionBank, setCanAccessQuestionBank] = useState(false);
  const [canUseDirectorAi, setCanUseDirectorAi] = useState(false);
  const [canManageStoryStudio, setCanManageStoryStudio] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const access = await getMyClinicStaffAccess();
        if (live) {
          setDirector(access.isDirector);
          setAllowed(access.canAccessLeadDesk);
          setCanAccessQuestionBank(access.canAccessQuestionBank);
        }
      } catch {
        if (live) {
          setDirector(false);
          setAllowed(false);
          setCanAccessQuestionBank(false);
        }
      } finally {
        if (live) setChecking(false);
      }
    })();
    return () => { live = false; };
  }, [me?.id]);

  useEffect(() => {
    let live = true;
    void (async () => {
      if (!allowed) {
        setCanUseDirectorAi(false);
        setCanManageStoryStudio(false);
        return;
      }
      try {
        if (!supabase) return;
        const [aiResult, storyResult] = await Promise.all([
          supabase.functions.invoke("director-control", { body: { action: "check_ai_access" } }),
          supabase.functions.invoke("director-control", { body: { action: "check_story_access" } }),
        ]);
        if (live) {
          setCanUseDirectorAi(!aiResult.error && aiResult.data?.can_use_ai === true);
          setCanManageStoryStudio(!storyResult.error && storyResult.data?.can_manage_story_studio === true);
        }
      } catch {
        if (live) { setCanUseDirectorAi(false); setCanManageStoryStudio(false); }
      }
    })();
    return () => { live = false; };
  }, [allowed, me?.id]);

  if (!me) return null;
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Staff</h2>
      {checking ? <p className="text-sm text-muted">Verifying your assigned Clinic permissions…</p> : null}
      {director ? (
        <div className="flex justify-end">
          <button type="button" aria-label="Open Global Director controls" title="Global Director" className="h-5 w-5 rounded-sm border border-line bg-card/50" onClick={() => push({ name: "dmc" })} />
        </div>
      ) : null}
      {!checking && !allowed ? <p className="text-sm text-muted">No Lead or Branch Admin permission is assigned to this signed-in account.</p> : null}
      {allowed ? (
        <div className="space-y-2">
          <p className="text-sm">Staff desk · access is verified from your current Supabase role grants.</p>
          {canAccessQuestionBank ? <Btn className="w-full" onClick={() => push({ name: "bankdesk" })}>Question Bank</Btn> : null}
          <Btn className="w-full" tone="paper" onClick={() => push({ name: "staff-tasks" })}>My assigned tasks</Btn>
          {canUseDirectorAi ? <Btn className="w-full" tone="paper" onClick={() => push({ name: "director-ai" })}>Director AI assistant</Btn> : null}
          {canManageStoryStudio ? <Btn className="w-full" tone="paper" onClick={() => push({ name: "story-studio" })}>Story Studio</Btn> : null}
          <Btn className="w-full" tone="paper" onClick={() => push({ name: "workflow" })}>Live workflow desk</Btn>
          <Btn className="w-full" tone="paper" onClick={() => push({ name: "admin" })}>Open Lead Admin desk</Btn>
          <Btn className="w-full" tone="ghost" onClick={() => push({ name: "research" })}>Research queue</Btn>
        </div>
      ) : null}
    </div>
  );
}
