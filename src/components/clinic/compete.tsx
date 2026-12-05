import { useCallback, useEffect, useState } from "react";
import { Btn, Card, Charge } from "@/components/clinic/chrome";
import { compLabel, useClinic } from "@/lib/clinic/store";
import type { CompKind } from "@/lib/clinic/types";
import { listCompetitions, registerForCompetition } from "@/lib/clinic/workflows";

const kinds: { id: CompKind; feature: "comp.general" | "comp.pro" | "comp.national" | "comp.spectator" | "comp.invite"; line: string }[] = [
  { id: "invite", feature: "comp.invite", line: "Friends only. Share a lobby code. This is not the state competition." },
  { id: "general", feature: "comp.general", line: "State competition (Tier 1). Everyone in your state. Easy questions first. The final stage is the hardest. Top ten are eligible for Interstate Pro." },
  { id: "pro", feature: "comp.pro", line: "Interstate Pro (Tier 2). Only those who qualified from the state competition. Harder than Tier 1. One national ranking." },
  { id: "national", feature: "comp.national", line: "National (Tier 3). Final stage uses the hardest questions. Ends with first, second, and third." },
  { id: "spectator", feature: "comp.spectator", line: "Watch the floor without sitting the paper." },
];

export function CompeteHome() {
  const push = useClinic((s) => s.push);
  const shown = useClinic((s) => s.shown);
  const rival = useClinic((s) => s.rival);
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">The arena</h2>
      {rival ? (
        <div className="flex items-center gap-3 rounded-card border border-line bg-card p-3">
          <img src={rival.photo} alt="" className="size-14 rounded-full object-cover" />
          <div>
            <p className="text-sm font-semibold">Compete with {rival.name}</p>
            <p className="text-xs text-muted">Their phone is not shown. Open an invite paper when you are ready.</p>
          </div>
        </div>
      ) : null}
      {kinds
        .filter((item) => shown(item.feature))
        .map((item) => (
          <Charge key={item.id} text={`${compLabel(item.id)}. ${item.line}`} label={compLabel(item.id)} screen={{ name: "comp", kind: item.id }}>
            <button className="w-full rounded-card border border-line bg-card p-4 text-left" onClick={() => push({ name: "comp", kind: item.id })}>
              <span className="block font-semibold">{compLabel(item.id)}</span>
              <span className="mt-1 block text-sm text-muted">{item.line}</span>
            </button>
          </Charge>
        ))}
    </div>
  );
}

function SharedStart({ kind }: { kind: "general" | "pro" | "national" }) {
  const me = useClinic((s) => s.me());
  const opens = useClinic((s) => s.compOpens[kind] ?? 0);
  const setCompOpen = useClinic((s) => s.setCompOpen);
  const staff = me?.role === "lead" || Boolean(me?.subAdmin);
  if (!staff) {
    return (
      <p className="mt-2 text-sm text-muted">
        {opens ? `Shared start is set. Press Start within 90 seconds of that time.` : "Waiting for the clinic to open one shared start."}
      </p>
    );
  }
  return (
    <Btn className="mt-2" tone="paper" onClick={() => setCompOpen(kind, Date.now() + 5_000)}>
      Open this paper for everyone in 5 seconds
    </Btn>
  );
}

export function CompDetail({ kind }: { kind: CompKind }) {
  if (kind === "general" || kind === "pro" || kind === "national") {
    return <ServerCompetitionDetail kind={kind} />;
  }
  return <LegacyCompDetail kind={kind} />;
}

function ServerCompetitionDetail({ kind }: { kind: "general" | "pro" | "national" }) {
  const me = useClinic((s) => s.me());
  const [competitions, setCompetitions] = useState<Record<string, unknown>[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const tier = kind === "general" ? "state" : kind === "pro" ? "interstate_pro" : "national";
  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const result = await listCompetitions();
      setCompetitions(result.competitions);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The competition schedule could not be loaded.");
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  if (!me) return null;
  const matching = competitions.filter((item) => item.competition_tier === tier);
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">{compLabel(kind)}</h2>
      <p className="text-sm text-muted">Competition schedules, stages, registration and progress are loaded from Mathematics Clinic's Supabase records.</p>
      <Btn tone="ghost" disabled={busy} onClick={() => void refresh()}>Refresh schedule</Btn>
      {message ? <p role="alert" className="text-sm text-miss">{message}</p> : null}
      {matching.map((competition) => {
        const stages = Array.isArray(competition.stages) ? competition.stages as Record<string, unknown>[] : [];
        const accepting = competition.status === "scheduled" || competition.status === "active";
        return (
          <Card key={String(competition.id)}>
            <p className="font-semibold">{String(competition.title ?? "Competition")}</p>
            <p className="mt-1 text-sm text-muted">{String(competition.status)} · {String(competition.state_code ?? "All states")} · Starts {String(competition.scheduled_start ?? "To be announced")}</p>
            <p className="mt-2 text-sm">Current stage: {String(competition.current_stage ?? 1)}</p>
            <div className="mt-2 space-y-1">
              {stages.map((stage) => (
                <p key={String(stage.id)} className="text-xs text-muted">
                  Stage {String(stage.stage_number)} · {String(stage.title)} · {String(stage.status)} · {String(stage.scheduled_start ?? "Time pending")}
                </p>
              ))}
            </div>
            <Btn className="mt-3" disabled={busy || !accepting} onClick={() => void (async () => {
              setBusy(true);
              setMessage("");
              try {
                await registerForCompetition(String(competition.id));
                setMessage("Your registration is recorded on the server.");
                await refresh();
              } catch (error) {
                setMessage(error instanceof Error ? error.message : "Registration could not be completed.");
              } finally {
                setBusy(false);
              }
            })()}>Register with server</Btn>
          </Card>
        );
      })}
      {!busy && matching.length === 0 ? <p className="rounded-xl border border-line p-3 text-sm text-muted">No {compLabel(kind)} competition is currently scheduled.</p> : null}
    </div>
  );
}

function LegacyCompDetail({ kind }: { kind: CompKind }) {
  const me = useClinic((s) => s.me());
  const rules = useClinic((s) => s.compRules);
  const standings = useClinic((s) => s.standings);
  const startSession = useClinic((s) => s.startSession);
  const setCompRules = useClinic((s) => s.setCompRules);
  const restoreComp = useClinic((s) => s.restoreComp);
  const createInvite = useClinic((s) => s.createInvite);
  const inviteCode = useClinic((s) => s.inviteCode);
  const coinNeed = useClinic((s) => s.coinNeed);
  if (!me) return null;
  const line = kinds.find((item) => item.id === kind)?.line ?? "";
  const standing = standings.find((row) => row.userId === me.id && row.kind === kind);
  const staff = me.role === "lead" || Boolean(me.subAdmin);
  const label =
    standing && !standing.live && standing.fails === 1
      ? `Re-enter · ${rules.reentryCoins} coins`
      : standing && !standing.live
        ? "Practise this paper"
        : "Start competition";
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">{compLabel(kind)}</h2>
      <Card>
        <p className="text-sm text-muted">{line}</p>
        <p className="mt-2 text-sm">Entry {rules.entryCoins} coins. Re-entry {rules.reentryCoins} coins. {rules.paperCount} questions, {rules.seconds}s each.</p>
        {coinNeed ? <p className="mt-2 text-sm font-semibold text-miss">{coinNeed}</p> : null}
        <Btn
          className="mt-3"
          onClick={() => startSession(kind === "spectator" ? "spectator" : kind, me.level, rules.paperCount)}
        >
          {kind === "spectator" ? "Watch" : label}
        </Btn>
        {kind === "invite" ? (
          <Btn className="mt-2" tone="paper" onClick={() => createInvite()}>
            {inviteCode ? `Lobby ${inviteCode}` : "Create lobby code"}
          </Btn>
        ) : null}
        {kind === "general" || kind === "pro" || kind === "national" ? <SharedStart kind={kind} /> : null}
        {staff && standing && !standing.live && kind !== "spectator" ? (
          <Btn className="mt-2" tone="paper" onClick={() => restoreComp(me.id, kind)}>
            Put this learner back live
          </Btn>
        ) : null}
        {staff ? (
          <div className="mt-3 space-y-2">
            <p className="font-semibold">Paper rules</p>
            <label className="block text-sm">Entry coins
              <input className="mt-1 min-h-11 w-full rounded-2xl border border-line px-3" type="number" value={rules.entryCoins} onChange={(e) => setCompRules({ entryCoins: Number(e.target.value) || 0 })} />
            </label>
            <label className="block text-sm">Re-entry coins
              <input className="mt-1 min-h-11 w-full rounded-2xl border border-line px-3" type="number" value={rules.reentryCoins} onChange={(e) => setCompRules({ reentryCoins: Number(e.target.value) || 0 })} />
            </label>
            <label className="block text-sm">Questions
              <input className="mt-1 min-h-11 w-full rounded-2xl border border-line px-3" type="number" value={rules.paperCount} onChange={(e) => setCompRules({ paperCount: Number(e.target.value) || 1 })} />
            </label>
            <label className="block text-sm">Seconds each
              <input className="mt-1 min-h-11 w-full rounded-2xl border border-line px-3" type="number" value={rules.seconds} onChange={(e) => setCompRules({ seconds: Number(e.target.value) || 15 })} />
            </label>
          </div>
        ) : null}
      </Card>
    </div>
  );
}

export function VideoVoteScreen() {
  const me = useClinic((s) => s.me());
  const videos = useClinic((s) => s.videos);
  const voteClip = useClinic((s) => s.voteClip);
  const submitClip = useClinic((s) => s.submitClip);
  const setClip = useClinic((s) => s.setClip);
  const askClipUpload = useClinic((s) => s.askClipUpload);
  const [title, setTitle] = useState("");
  const [err, setErr] = useState("");
  if (!me) return null;
  const desk = me.role === "lead" || Boolean(me.subAdmin);
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Vote for Video Approval</h2>
      <p className="text-sm text-muted">A vote costs 10 coins. Status is Pending, Approved, or Uploaded. Watermarked in-app viewing. No download button.</p>
      <Card>
        <input className="min-h-11 w-full rounded-2xl border border-line px-3" value={title} placeholder="Video title" onChange={(e) => setTitle(e.target.value)} />
        {err ? <p className="mt-2 text-sm text-miss">{err}</p> : null}
        <Btn className="mt-2" onClick={async () => setErr(await submitClip(title) ?? "")}>Submit for approval</Btn>
      </Card>
      {videos.map((clip) => (
        <Card key={clip.id}>
          <p className="text-xs font-semibold uppercase text-clinic">{clip.status}</p>
          <p className="font-semibold">{clip.title}</p>
          <p className="text-sm text-muted">{clip.voteCount ?? clip.votes.length} votes</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Btn tone="paper" onClick={async () => setErr(await voteClip(clip.id) ?? "")}>Vote · 10 coins</Btn>
            {clip.ownerId === me.id && clip.status === "approved" ? (
              <Btn onClick={async () => setErr(await askClipUpload(clip.id, "Please publish.") ?? "")}>Request upload · 10 coins</Btn>
            ) : null}
            {desk ? (
              <>
                <Btn tone="ghost" onClick={() => setClip(clip.id, "pending")}>Pending</Btn>
                <Btn tone="ghost" onClick={() => setClip(clip.id, "approved")}>Approved</Btn>
                <Btn tone="ghost" onClick={() => setClip(clip.id, "uploaded")}>Uploaded</Btn>
              </>
            ) : null}
          </div>
          {clip.uploadAsk ? <p className="mt-2 text-sm">Upload note: {clip.uploadAsk}</p> : null}
        </Card>
      ))}
    </div>
  );
}

export function AssignmentScreens({ id }: { id?: string }) {
  const me = useClinic((s) => s.me());
  const fees = useClinic((s) => s.fees);
  const people = useClinic((s) => s.people);
  const submissions = useClinic((s) => s.submissions);
  const nicks = useClinic((s) => s.teacherNicks);
  const fileQuestion = useClinic((s) => s.fileQuestion);
  const addSolution = useClinic((s) => s.addSolution);
  const confirmPayout = useClinic((s) => s.confirmPayout);
  const expireSubmission = useClinic((s) => s.expireSubmission);
  const refundSubmission = useClinic((s) => s.refundSubmission);
  const nameTeacher = useClinic((s) => s.nameTeacher);
  const askVoiceExplain = useClinic((s) => s.askVoiceExplain);
  const setTeacherNick = useClinic((s) => s.setTeacherNick);
  const push = useClinic((s) => s.push);

  const [text, setText] = useState("");
  const [topic, setTopic] = useState("");
  const [pay, setPay] = useState<"naira" | "coins" | "usd">("naira");
  const [voice, setVoice] = useState(0);
  const [multi, setMulti] = useState(false);
  const [err, setErr] = useState("");
  const [sol, setSol] = useState("");
  const [nick, setNick] = useState("");

  if (!me) return null;

  const teachers = people.filter((p) => p.role === "teacher" || p.role === "lead");
  const labelFor = (teacherId: string, index: number) => nicks[me.id]?.[teacherId] || `Teacher ${index + 1}`;
  const filed = submissions.filter((s) => s.assignmentId === "filed");
  const open = id ? filed.find((s) => s.id === id) : null;
  const queue = me.role === "teacher" || me.role === "lead" ? filed : filed.filter((s) => s.userId === me.id);
  const desk = me.role === "lead" || Boolean(me.subAdmin);
  const voiceCoins = voice <= 0 ? 0 : voice <= 60 ? fees.voiceShort : fees.voiceLong;
  const answered = (row: (typeof filed)[number]) => (row.solutions ?? []).some((s) => s.teacherSaysCorrect) || row.verdict === "upheld";

  if (open) {
    return (
      <div className="space-y-3">
        <h2 className="font-display text-3xl text-navy">One question</h2>
        <Card>
          <p className={`text-xs font-semibold uppercase ${answered(open) ? "text-clinic" : "text-miss"}`}>
            {answered(open) ? "Answered" : open.verdict === "expired" ? "Expired" : open.verdict === "returned" ? "Refunded" : "Unanswered"}
          </p>
          <p className="mt-1 text-sm text-muted">{open.topic || "Unsorted"}</p>
          <p className="mt-2 font-semibold">{open.text}</p>
          {me.role === "teacher" || me.role === "lead" ? <p className="mt-1 text-xs text-muted">Student name is hidden.</p> : null}
          <p className="mt-2 text-sm">
            Paid {open.pay === "usd" ? `$${open.charged}` : open.pay === "coins" ? `${open.charged} coins` : `₦${open.charged}`}
            {open.voiceCoins ? ` · voice ${open.voiceCoins} coins` : ""}
          </p>
          {open.multiSnap ? <p className="mt-2 text-sm font-semibold text-miss">More than one question. No solution. No refund.</p> : null}
        </Card>
        {(open.solutions ?? []).map((draft) => {
          const index = Math.max(0, teachers.findIndex((t) => t.id === draft.teacherId));
          return (
            <Card key={draft.id}>
              <p className="text-sm font-semibold">{labelFor(draft.teacherId, index)}</p>
              <p className="mt-1 text-sm">{draft.text}</p>
              <p className="mt-1 text-xs text-muted">{draft.teacherSaysCorrect ? "Marked correct" : "Not marked correct"}{draft.adminOk ? " · admin confirmed" : ""}</p>
              {me.id === open.userId ? (
                <div className="mt-2 flex gap-2">
                  <input className="min-h-11 flex-1 rounded-2xl border border-line px-3" value={nick} placeholder="Private name for this teacher" onChange={(e) => setNick(e.target.value)} />
                  <Btn tone="paper" onClick={() => { setTeacherNick(draft.teacherId, nick); setNick(""); }}>Save</Btn>
                </div>
              ) : null}
            </Card>
          );
        })}
        {(me.role === "teacher" || me.role === "lead") && !open.multiSnap && open.verdict !== "expired" && open.verdict !== "returned" ? (
          <Card>
            <p className="font-semibold">File a written solution</p>
            <textarea className="mt-2 w-full rounded-2xl border border-line px-3 py-3" rows={4} value={sol} onChange={(e) => setSol(e.target.value)} placeholder="Worked solution" />
            {err ? <p className="mt-2 text-sm text-miss">{err}</p> : null}
            <div className="mt-2 flex flex-wrap gap-2">
              <Btn onClick={() => setErr(addSolution(open.id, sol, true) ?? "")}>Mark correct</Btn>
              <Btn tone="paper" onClick={() => setErr(addSolution(open.id, sol, false) ?? "")}>File without mark</Btn>
            </div>
          </Card>
        ) : null}
        {me.id === open.userId && !open.multiSnap ? (
          <Card>
            <p className="font-semibold">Optional extras</p>
            <p className="mt-1 text-sm text-muted">Request a particular teacher: 300 coins. Others may still answer. Same 40 / 40 / 20 split. Voice after the written solution: 300 coins. Real voice only.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {teachers.filter((t) => t.role === "teacher").map((t, index) => (
                <Btn key={t.id} tone="paper" onClick={() => setErr(nameTeacher(open.id, t.id) ?? "")}>Ask {labelFor(t.id, index)} · 300</Btn>
              ))}
              <Btn tone="clinic" onClick={() => setErr(askVoiceExplain(open.id) ?? "")}>Voice explanation · 300 coins</Btn>
            </div>
            {err ? <p className="mt-2 text-sm text-miss">{err}</p> : null}
          </Card>
        ) : null}
        {desk ? (
          <Card>
            <p className="font-semibold">Desk</p>
            <p className="mt-1 text-sm text-muted">Confirm: first correct 40%, clinic 40%, next up to ten correct teachers 2% each. Expire blocks later coin payouts. Refund only if nobody answered. Real-money payment and payout processing are not enabled yet.</p>
            {err ? <p className="mt-2 text-sm text-miss">{err}</p> : null}
            <div className="mt-2 flex flex-wrap gap-2">
              <Btn onClick={() => setErr(confirmPayout(open.id) ?? "")}>Confirm payout</Btn>
              <Btn tone="paper" onClick={() => expireSubmission(open.id)}>Expire</Btn>
              <Btn tone="ghost" onClick={() => setErr(refundSubmission(open.id) ?? "")}>Manual refund</Btn>
            </div>
          </Card>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Assignments</h2>
      <p className="text-sm text-muted">One question. Demo coins stay on this device. Real-money card and bank-transfer payments are not enabled yet.</p>
      {me.role === "student" || me.role === "parent" ? (
        <Card>
          <p className="font-semibold">File one question</p>
          <p className="mt-2 text-sm font-semibold">One question only. If this snap has more than one question, there is no refund and no solution.</p>
          <textarea className="mt-2 w-full rounded-2xl border border-line px-3 py-3" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write exactly one question" />
          <input className="mt-2 min-h-11 w-full rounded-2xl border border-line px-3" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Topic (optional)" />
          <div className="mt-3 grid grid-cols-3 gap-2">
            {([
              ["naira", `₦${fees.naira}`],
              ["coins", `${fees.coins} coins`],
              ["usd", `$${fees.usd}`],
            ] as const).map(([key, label]) => (
              <button key={key} type="button" className={`min-h-11 rounded-2xl border px-2 text-sm font-semibold ${pay === key ? "border-clinic bg-clinic text-paper" : "border-line bg-card text-navy"}`} onClick={() => setPay(key)}>
                {label}
              </button>
            ))}
          </div>
          <label className="mt-3 block text-sm">
            Voice seconds with the question. 0 is none. Up to 60s is {fees.voiceShort} coins. Longer is {fees.voiceLong} coins.
            <input className="mt-1 min-h-11 w-full rounded-2xl border border-line px-3" type="number" min={0} value={voice} onChange={(e) => setVoice(Number(e.target.value) || 0)} />
          </label>
          {voiceCoins ? <p className="mt-1 text-xs text-muted">Voice adds {voiceCoins} coins.</p> : null}
          <label className="mt-3 flex items-start gap-2 text-sm">
            <input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} />
            <span>This snap has more than one question.</span>
          </label>
          {err ? <p className="mt-2 text-sm text-miss">{err}</p> : null}
          <Btn className="mt-3" onClick={() => {
            const message = fileQuestion({ text, topic, pay, voiceSeconds: voice, multi });
            setErr(message ?? "");
            if (!message) { setText(""); setTopic(""); setVoice(0); setMulti(false); }
          }}>Pay and file</Btn>
        </Card>
      ) : null}
      {queue.map((row) => (
        <button key={row.id} className={`w-full rounded-card border p-3 text-left ${answered(row) ? "border-clinic bg-card" : "border-miss bg-card"}`} onClick={() => push({ name: "assignment", id: row.id })}>
          <span className={`text-xs font-semibold uppercase ${answered(row) ? "text-clinic" : "text-miss"}`}>{answered(row) ? "Answered" : "Unanswered"}</span>
          <span className="mt-1 block font-semibold">{row.topic || "Unsorted"}</span>
          <span className="mt-1 block text-sm text-muted">{row.text}</span>
        </button>
      ))}
      {!queue.length ? <p className="text-sm text-muted">No questions on the desk yet.</p> : null}
    </div>
  );
}
