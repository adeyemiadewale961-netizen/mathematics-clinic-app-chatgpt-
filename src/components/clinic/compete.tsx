import { useCallback, useEffect, useState } from "react";
import { Area, Btn, Card, Charge, Field } from "@/components/clinic/chrome";
import { compLabel, useClinic } from "@/lib/clinic/store";
import type { CompKind } from "@/lib/clinic/types";
import {
  createTeacherAssignment, listAssignmentSubmissions, listCompetitions, listTeacherAssignments,
  registerForCompetition, reviewAssignmentSubmission, submitTeacherAssignment,
} from "@/lib/clinic/workflows";
import {
  loadClinicVideoClips, moderateClinicVideoClip, requestClinicVideoUpload,
  submitClinicVideoClip, voteForClinicVideoClip,
} from "@/lib/clinic/backend-auth";

const kinds: { id: CompKind; feature: "comp.general" | "comp.pro" | "comp.national" | "comp.spectator" | "comp.invite"; line: string }[] = [
  { id: "invite", feature: "comp.invite", line: "Friends only. Share a lobby code. This is not the state competition." },
  { id: "general", feature: "comp.general", line: "State competition (Tier 1). Everyone in your state. Easy questions first. The final stage is the hardest. Top ten are eligible for Interstate Pro." },
  { id: "pro", feature: "comp.pro", line: "Interstate Pro (Tier 2). Only those who qualified from the state competition. Harder than Tier 1. One national ranking." },
  { id: "national", feature: "comp.national", line: "National (Tier 3). Final stage uses the hardest questions. Ends with first, second, and third." },
  { id: "spectator", feature: "comp.spectator", line: "Watch the floor without sitting the paper." },
];

export function CompeteHome() {
  const push = useClinic((s) => s.push);
  const [competitions, setCompetitions] = useState<Record<string, unknown>[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const result = await listCompetitions();
      setCompetitions(result.competitions);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Competition schedules could not be loaded.");
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const tiers: Array<{ kind: "general" | "pro" | "national"; tier: string; description: string }> = [
    { kind: "general", tier: "state", description: "State competition (Tier 1). Qualify through the state stages for Interstate Pro." },
    { kind: "pro", tier: "interstate_pro", description: "Interstate Pro (Tier 2). Compete with qualified contestants from across states." },
    { kind: "national", tier: "national", description: "National (Tier 3). The final national competition and podium." },
  ];
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-3xl text-navy">The arena</h2>
        <Btn tone="ghost" disabled={busy} onClick={() => void refresh()}>Refresh</Btn>
      </div>
      <p className="text-sm text-muted">Competition schedules and registration are managed by the Mathematics Clinic server.</p>
      {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
      {tiers.map((item) => {
        const rows = competitions.filter((competition) => competition.competition_tier === item.tier);
        return (
          <Card key={item.tier}>
            <p className="font-semibold">{compLabel(item.kind)}</p>
            <p className="mt-1 text-sm text-muted">{item.description}</p>
            {rows.map((competition) => (
              <button key={String(competition.id)} className="mt-2 w-full rounded-xl border border-line p-3 text-left" onClick={() => push({ name: "comp", kind: item.kind })}>
                <p className="text-sm font-semibold">{String(competition.title)}</p>
                <p className="mt-1 text-xs text-muted">{String(competition.status)} · Stage {String(competition.current_stage ?? 1)} · {String(competition.scheduled_start ?? "Schedule pending")}</p>
              </button>
            ))}
            {rows.length === 0 ? <p className="mt-2 text-xs text-muted">No {compLabel(item.kind)} competition is currently published.</p> : null}
          </Card>
        );
      })}
      {!busy && competitions.length === 0 ? <p className="text-sm text-muted">There are no published competitions yet.</p> : null}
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
  const [videos, setVideos] = useState<Array<{id:string;ownerId:string;title:string;status:"pending"|"approved"|"uploaded";voteCount:number;uploadAsk?:string}>>([]);
  const [title, setTitle] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const desk = me?.role === "lead" || Boolean(me?.subAdmin);
  const refresh = async () => {
    if (!me) return;
    setBusy(true);
    try {
      setVideos(await loadClinicVideoClips(me.id));
      setErr("");
    } catch (cause) {
      setErr(cause instanceof Error ? cause.message : "Video submissions could not be loaded.");
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => { if (me) void refresh(); }, [me?.id]);
  if (!me) return null;
  const perform = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setErr("");
    try {
      await action();
      await refresh();
    } catch (cause) {
      setErr(cause instanceof Error ? cause.message : "The video action could not be completed.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-3xl text-navy">Vote for Video Approval</h2>
        <Btn tone="ghost" disabled={busy} onClick={() => void refresh()}>Refresh</Btn>
      </div>
      <p className="text-sm text-muted">Votes and approval status are recorded by Supabase. A vote costs 10 coins. No download button.</p>
      <Card>
        <Field value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Video title" aria-label="Video title"/>
        {err ? <p role="alert" className="mt-2 text-sm text-miss">{err}</p> : null}
        <Btn className="mt-2" disabled={busy || !title.trim()} onClick={() => void perform(async () => { await submitClinicVideoClip(title); setTitle(""); })}>Submit for approval</Btn>
      </Card>
      {videos.map((clip) => (
        <Card key={clip.id}>
          <p className="text-xs font-semibold uppercase text-clinic">{clip.status}</p>
          <p className="font-semibold">{clip.title}</p>
          <p className="text-sm text-muted">{clip.voteCount} votes</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Btn tone="paper" disabled={busy} onClick={() => void perform(() => voteForClinicVideoClip(clip.id))}>Vote · 10 coins</Btn>
            {clip.ownerId === me.id && clip.status === "approved" ? (
              <Btn disabled={busy} onClick={() => void perform(() => requestClinicVideoUpload(clip.id, "Please publish."))}>Request upload · 10 coins</Btn>
            ) : null}
            {desk ? <>
              <Btn tone="ghost" disabled={busy} onClick={() => void perform(() => moderateClinicVideoClip(clip.id, "pending"))}>Pending</Btn>
              <Btn tone="ghost" disabled={busy} onClick={() => void perform(() => moderateClinicVideoClip(clip.id, "approved"))}>Approved</Btn>
              <Btn tone="ghost" disabled={busy} onClick={() => void perform(() => moderateClinicVideoClip(clip.id, "uploaded"))}>Uploaded</Btn>
            </> : null}
          </div>
          {clip.uploadAsk ? <p className="mt-2 text-sm">Upload note: {clip.uploadAsk}</p> : null}
        </Card>
      ))}
      {!busy && videos.length === 0 ? <p className="text-sm text-muted">No video submissions yet.</p> : null}
    </div>
  );
}

export function AssignmentScreens({ id }: { id?: string }) {
  const me = useClinic((s) => s.me());
  const manager = Boolean(me && ["director","admin","lead","manager"].includes(me.role));
  const teacher = Boolean(me && me.role === "teacher");
  const [assignments, setAssignments] = useState<Record<string, unknown>[]>([]);
  const [submissions, setSubmissions] = useState<Record<string, unknown>[]>([]);
  const [assignmentId, setAssignmentId] = useState(id ?? "");
  const [answer, setAnswer] = useState("");
  const [title, setTitle] = useState("");
  const [instructions, setInstructions] = useState("");
  const [level, setLevel] = useState<1|2|3>(1);
  const [selectedSubmission, setSelectedSubmission] = useState("");
  const [score, setScore] = useState(0);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const result = await listTeacherAssignments();
      setAssignments(result.assignments);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Assignments could not be loaded from the server.");
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const loadSubmissions = async (targetId: string) => {
    setBusy(true);
    try {
      const result = await listAssignmentSubmissions(targetId);
      setSubmissions(result.submissions);
      setAssignmentId(targetId);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Submissions could not be loaded.");
    } finally {
      setBusy(false);
    }
  };
  const run = async (task: () => Promise<unknown>, success: string) => {
    setBusy(true);
    setMessage("");
    try {
      await task();
      setMessage(success);
      await refresh();
      if (assignmentId && (teacher || manager)) await loadSubmissions(assignmentId);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The assignment action could not be completed.");
    } finally {
      setBusy(false);
    }
  };

  if (!me) return null;
  const staff = teacher || manager;
  const visibleAssignments = assignments;
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Assignments</h2>
      <p className="text-sm text-muted">Assignments, submissions and marking are saved as authenticated Supabase records.</p>
      {message ? <p role="status" className="rounded-xl bg-mist p-3 text-sm">{message}</p> : null}
      {staff ? (
        <Card>
          <h3 className="font-semibold">Publish an assignment</h3>
          <Field className="mt-2" value={title} onChange={(event)=>setTitle(event.target.value)} placeholder="Assignment title" aria-label="Assignment title"/>
          <Area className="mt-2" value={instructions} onChange={(event)=>setInstructions(event.target.value)} placeholder="Instructions" aria-label="Assignment instructions"/>
          <label className="mt-2 block text-sm">Level
            <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={level} onChange={(event)=>setLevel(Number(event.target.value) as 1|2|3)}>
              <option value={1}>Level 1</option><option value={2}>Level 2</option><option value={3}>Level 3</option>
            </select>
          </label>
          <Btn className="mt-2" disabled={busy || !title.trim()} onClick={()=>void run(async()=>{
            await createTeacherAssignment({title,instructions,level});
            setTitle("");setInstructions("");
          },"Assignment published to the server.")}>Publish assignment</Btn>
        </Card>
      ) : null}
      <Card>
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold">Published assignments</h3>
          <Btn tone="ghost" disabled={busy} onClick={()=>void refresh()}>Refresh</Btn>
        </div>
        {visibleAssignments.map((item)=>(
          <div key={String(item.id)} className="mt-3 rounded-xl border border-line p-3">
            <p className="font-semibold">{String(item.title)}</p>
            <p className="mt-1 text-xs text-muted">Level {String(item.level)} · {String(item.status)} · Due {String(item.due_at ?? "No deadline")}</p>
            <p className="mt-2 whitespace-pre-wrap text-sm">{String(item.instructions ?? "")}</p>
            {staff ? <Btn className="mt-2" tone="paper" disabled={busy} onClick={()=>void loadSubmissions(String(item.id))}>View submissions</Btn> : (
              <>
                <Area className="mt-2" value={assignmentId===item.id?answer:""} onChange={(event)=>{setAssignmentId(String(item.id));setAnswer(event.target.value);}} placeholder="Write your answer" aria-label="Assignment answer"/>
                <Btn className="mt-2" disabled={busy || !answer.trim()} onClick={()=>void run(async()=>{
                  await submitTeacherAssignment(String(item.id),answer);
                  setAssignmentId(String(item.id));setAnswer("");
                },"Your assignment answer was submitted.")}>Submit answer</Btn>
              </>
            )}
          </div>
        ))}
        {!busy && visibleAssignments.length===0 ? <p className="mt-2 text-sm text-muted">No published assignments are available.</p> : null}
      </Card>
      {staff && assignmentId ? (
        <Card>
          <h3 className="font-semibold">Server submissions</h3>
          <Btn tone="ghost" disabled={busy} onClick={()=>void loadSubmissions(assignmentId)}>Refresh submissions</Btn>
          {submissions.map((row)=>(
            <div key={String(row.id)} className="mt-2 rounded-xl border border-line p-3">
              <p className="text-xs text-muted">{String(row.student_user_id)} · {String(row.status)}</p>
              <p className="mt-1 whitespace-pre-wrap text-sm">{String(row.answer_text)}</p>
              <p className="mt-1 text-xs text-muted">Score: {String(row.score ?? "Not marked")}</p>
              <Btn className="mt-2" tone="paper" onClick={()=>setSelectedSubmission(String(row.id))}>Mark this submission</Btn>
            </div>
          ))}
          {selectedSubmission ? <>
            <label className="mt-3 block text-sm">Score (0–100)
              <input className="mt-1 min-h-11 w-full rounded-2xl border border-line px-3" type="number" min="0" max="100" value={score} onChange={(event)=>setScore(Math.max(0,Math.min(100,Number(event.target.value)||0)))}/>
            </label>
            <Area className="mt-2" value={feedback} onChange={(event)=>setFeedback(event.target.value)} placeholder="Teacher feedback" aria-label="Teacher feedback"/>
            <Btn className="mt-2" disabled={busy} onClick={()=>void run(()=>reviewAssignmentSubmission({submission_id:selectedSubmission,score,feedback}),"Submission marked and saved.")}>Save marking</Btn>
          </> : null}
        </Card>
      ) : null}
    </div>
  );
}
