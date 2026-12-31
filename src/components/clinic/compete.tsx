import { useCallback, useEffect, useState } from "react";
import { Area, Btn, Card, Field } from "@/components/clinic/chrome";
import { compLabel, useClinic } from "@/lib/clinic/store";
import { supabase } from "@/lib/auth/supabase-client";
import type { CompKind } from "@/lib/clinic/types";

function formatCompetitionDate(value: unknown) {
  if (typeof value !== "string" || !value) return "Schedule pending";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-NG", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
    hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos",
  }).format(date);
}
import {
  acceptClinicInvite, createClinicInvite, createTeacherAssignment, listAssignmentSubmissions,
  listClinicInvites, listCompetitions, listTeacherAssignments, registerForCompetition, reenterStateCompetition,
  reviewAssignmentSubmission, submitTeacherAssignment, createLocalCompetition,
  inviteFriendToLocalCompetition, listLocalCompetitionInvitations, respondToLocalCompetitionInvitation,
  startLocalCompetitionPaper, answerLocalCompetitionQuestion, recordLocalCompetitionFocusEvent, listLocalCompetitionResults, acceptLocalCompetitionLinkInvite,
} from "@/lib/clinic/workflows";
import {
  loadClinicVideoClips, moderateClinicVideoClip, requestClinicVideoUpload,
  submitClinicVideoClip, voteForClinicVideoClip,
} from "@/lib/clinic/backend-auth";

export function CompeteHome() {
  const push = useClinic((s) => s.push);
  const me = useClinic((s) => s.me());
  const [competitions, setCompetitions] = useState<Record<string, unknown>[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const result = await listCompetitions();
      setCompetitions(Array.isArray(result?.competitions) ? result.competitions : []);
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
        <h2 className="font-display text-3xl text-navy">Competition</h2>
        <Btn tone="ghost" disabled={busy} onClick={() => void refresh()}>Refresh</Btn>
      </div>
      <p className="text-sm text-muted">View upcoming competitions, schedules and registration.</p>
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
                <p className="mt-1 text-xs text-muted">{String(competition.status)} · Stage {String(competition.current_stage ?? 1)} · {formatCompetitionDate(competition.scheduled_start)}</p>
              </button>
            ))}
            {rows.length === 0 ? <p className="mt-2 text-xs text-muted">No {compLabel(item.kind)} competition is currently published.</p> : null}
          </Card>
        );
      })}
      {me?.role === "student" ? <LocalCompetitionDesk /> : null}
      <Card>
        <p className="font-semibold">Local and Teacher competitions</p>
        <p className="mt-1 text-sm text-muted">Register for a local competition or an approved-teacher competition when one is published.</p>
        {competitions.filter((competition) => competition.competition_tier === "local" || (competition.competition_tier === "teacher" && me?.role === "teacher")).map((competition) => (
          <div key={String(competition.id)} className="mt-2 rounded-xl border border-line p-3">
            <p className="font-semibold text-sm">{String(competition.title)}</p>
            <p className="mt-1 text-xs text-muted">{String(competition.competition_tier)} · {String(competition.state_code ?? "Area not specified")} · {String(competition.status)} · {formatCompetitionDate(competition.scheduled_start)}</p>
            {competition.competition_scope === "private"
              ? <p className="mt-2 text-xs font-semibold text-clinic">Private friend room · invitation only</p>
              : <Btn className="mt-2" disabled={busy || !["scheduled","active"].includes(String(competition.status))} onClick={() => void (async () => {
                setBusy(true); setError("");
                try { await registerForCompetition(String(competition.id)); setError(""); await refresh(); }
                catch (cause) { setError(cause instanceof Error ? cause.message : "Registration could not be completed."); }
                finally { setBusy(false); }
              })()}>Register</Btn>}
          </div>
        ))}
        {competitions.filter((competition) => competition.competition_tier === "local" || (competition.competition_tier === "teacher" && me?.role === "teacher")).length === 0 ? <p className="mt-2 text-xs text-muted">No local or teacher competitions are currently published.</p> : null}
      </Card>
      {!busy && competitions.length === 0 ? <p className="text-sm text-muted">There are no published competitions yet.</p> : null}
    </div>
  );
}

export function LocalCompetitionDesk() {
  const me = useClinic((s) => s.me());
  const [rooms, setRooms] = useState<Array<Record<string, unknown>>>([]);
  const [invitations, setInvitations] = useState<Array<Record<string, unknown>>>([]);
  const [recentPeople, setRecentPeople] = useState<Array<{user_id:string;clinic_id:string;full_name:string}>>([]);
  const [title, setTitle] = useState("Local Competition");
  const [mode, setMode] = useState<"normal" | "countdown">("normal");
  const [questionCount, setQuestionCount] = useState("20");
  const [academicLevel, setAcademicLevel] = useState(String(me?.level ?? 1));
  const [difficulty, setDifficulty] = useState<"easy"|"medium"|"hard"|"mixed">("easy");
  const [durationMinutes, setDurationMinutes] = useState("10");
  const [topicOptions, setTopicOptions] = useState<Array<{value:string;label:string}>>([]);
  const [availableLevels, setAvailableLevels] = useState<number[]>([]);
  const [approvedQuestionRows, setApprovedQuestionRows] = useState<Array<{level:number;additional_levels?:number[];difficulty:string|null;topic:string;subtopic:string|null;additional_topics:string[]|null}>>([]);
  const [resultsByCompetition, setResultsByCompetition] = useState<Record<string,Array<Record<string,unknown>>>>({});
  const [loadingResults, setLoadingResults] = useState<string|null>(null);
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);
  const [contacts, setContacts] = useState<Record<string, string>>({});
  const [selectedPhoneContacts, setSelectedPhoneContacts] = useState<Record<string, Array<{name:string;phone:string}>>>({});
  const [recentOpponentSearch, setRecentOpponentSearch] = useState("");
  const [contactPickerBusy, setContactPickerBusy] = useState<string | null>(null);
  const [linkedCompetitionId, setLinkedCompetitionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [activeCompetitionId, setActiveCompetitionId] = useState<string | null>(() => sessionStorage.getItem("mc-local-competition-active-id"));
  const refresh = useCallback(async () => {
    try {
      const result = await listLocalCompetitionInvitations();
      setRooms(Array.isArray(result?.hosted_competitions) ? result.hosted_competitions : []);
      setInvitations(Array.isArray(result?.invitations) ? result.invitations : []);
      setRecentPeople(Array.isArray(result?.recent_opponents) ? result.recent_opponents : []);
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Local Competition invitations could not be loaded.");
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const linkedCompetition = params.get("local_competition_invite");
    if (!linkedCompetition) return;
    setLinkedCompetitionId(linkedCompetition);
    params.delete("local_competition_invite");
    const query = params.toString();
    window.history.replaceState({}, "", window.location.pathname + (query ? "?" + query : "") + window.location.hash);
  }, []);
  const acceptLinkedCompetition = async () => {
    if (!linkedCompetitionId) return;
    setBusy(true); setMessage("");
    try {
      const result = await acceptLocalCompetitionLinkInvite(linkedCompetitionId);
      setLinkedCompetitionId(null);
      setMessage("You joined " + String(result.competition?.title ?? "the Local Competition") + ". Open the paper when you are ready.");
      await refresh();
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : "This competition invitation could not be accepted."); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    let active = true;
    if (!supabase) return;
    void supabase.from("mc_question_bank").select("level,additional_levels,difficulty,topic,subtopic,additional_topics").eq("status","approved").order("topic").limit(1000)
      .then(({data,error}) => {
        if (!active) return;
        if (error) { setMessage("Approved Question Bank records could not be loaded: " + error.message); return; }
        const rows = (data ?? []) as Array<{level:number;additional_levels?:number[];difficulty:string|null;topic:string;subtopic:string|null;additional_topics:string[]|null}>;
        setApprovedQuestionRows(rows);
        const levels = [...new Set(rows.flatMap((row) => [Number(row.level), ...(row.additional_levels ?? []).map(Number)]).filter((value) => [1,2,3].includes(value)))].sort();
        setAvailableLevels(levels);
        setAcademicLevel((current) => levels.includes(Number(current)) ? current : String(levels[0] ?? current));
        const options = new Map<string,string>();
        for (const row of rows) { if (row.topic) options.set("topic:"+row.topic,row.topic); if (row.subtopic) options.set("subtopic:"+row.subtopic,"↳ "+row.topic+" — "+row.subtopic); for (const extra of row.additional_topics ?? []) options.set("subtopic:"+extra,"↳ "+row.topic+" — "+extra); }
        const loadedOptions = [...options].map(([value,label])=>({value,label}));
        setTopicOptions(loadedOptions);
        setSelectedTopicIds((current) => current.length ? current : loadedOptions.filter((topic) => topic.value.startsWith("topic:")).map((topic) => topic.value));
      });
    return () => { active = false; };
  }, []);
  const createRoom = async () => {
    setBusy(true); setMessage("");
    try {
      if (!selectedTopicIds.length) throw new Error("Select at least one Question Bank topic or subtopic for this competition.");
      const result = await createLocalCompetition({ title: title.trim() || "Local Competition", mode, question_count: Number(questionCount), topic_names: selectedTopicIds, level: Number(academicLevel) as 1 | 2 | 3, difficulty, duration_minutes: mode === "countdown" ? Number(durationMinutes) : undefined });
      setMessage(result.charged ? `Your Local Competition is open. ${result.configured_fee} coins were charged. Invite friends using their phone number or Clinic ID.` : `Your Local Competition is open. The configured ${result.configured_fee}-coin fee was not charged because coin charging is temporarily disabled. Invite your friends.`);
      setTitle("Local Competition");
      await refresh();
      setContacts((current) => ({ ...current, [String(result.competition.id)]: current[String(result.competition.id)] ?? "" }));
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "The Local Competition could not be created.");
    } finally { setBusy(false); }
  };
  const pickPhoneContact = async (competitionId: string) => {
    setContactPickerBusy(competitionId);
    try {
      const picker = (navigator as Navigator & { contacts?: { select: (properties: string[], options: { multiple: boolean }) => Promise<Array<{ name?: string[]; tel?: string[] }>> } }).contacts;
      if (!picker) throw new Error("Your browser does not provide the phone contact picker. Enter the number manually or use the SMS app.");
      const selected = await picker.select(["name", "tel"], { multiple: true });
      const people = selected.flatMap((person) => {
        const phone = person.tel?.find((value) => value.trim());
        return phone ? [{ name: person.name?.[0]?.trim() || phone, phone }] : [];
      });
      if (!people.length) throw new Error("The selected contacts have no phone numbers.");
      setSelectedPhoneContacts((current) => {
        const existing = current[competitionId] ?? [];
        const merged = [...existing];
        for (const person of people) if (!merged.some((item) => item.phone.replace(/\\D/g, "") === person.phone.replace(/\\D/g, ""))) merged.push(person);
        return { ...current, [competitionId]: merged };
      });
      setContacts((current) => ({ ...current, [competitionId]: people[0].phone }));
      setMessage(people.length + " phone contact(s) selected. Invite each person from the selected list.");
    } catch (cause) {
      if (cause instanceof Error && cause.name !== "AbortError") setMessage(cause.message || "Contact selection was cancelled.");
    } finally { setContactPickerBusy(null); }
  };
  const invite = async (competitionId: string, selectedContact?: string) => {
    const contact = (selectedContact ?? (contacts[competitionId] ?? "")).trim();
    if (!contact) return;
    setBusy(true); setMessage("");
    try {
      const result = await inviteFriendToLocalCompetition(competitionId, contact);
      setMessage("Invitation sent to " + result.friend.full_name + " (" + result.friend.clinic_id + ").");
      setContacts((current) => ({ ...current, [competitionId]: "" }));
      setSelectedPhoneContacts((current) => ({ ...current, [competitionId]: (current[competitionId] ?? []).filter((item) => item.phone !== contact) }));
      await refresh();
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "Friend invitation could not be sent.";
      if (/no active student account was found|not ready to receive invitations/i.test(reason)) {
        const inviter = String(me?.fullName ?? "Your Mathematics Clinic friend");
        const link = new URL(window.location.pathname, window.location.origin);
        link.searchParams.set("local_competition_invite", competitionId);
        const smsBody = inviter + " invited you to a private Mathematics Clinic Local Competition. Install/open Mathematics Clinic and accept the challenge here: " + link.toString();
        setMessage("This number is not registered as an active Mathematics Clinic student. Opening your phone's SMS app so you can send the invitation using your own SIM.");
        window.location.href = "sms:" + encodeURIComponent(contact) + "?body=" + encodeURIComponent(smsBody);
      } else setMessage(reason);
    } finally { setBusy(false); }
  };
  const loadResults = async (competitionId: string) => {
    setLoadingResults(competitionId); setMessage("");
    try { const result = await listLocalCompetitionResults(competitionId); setResultsByCompetition((current) => ({ ...current, [competitionId]: Array.isArray(result?.leaderboard) ? result.leaderboard : [] })); }
    catch (cause) { setMessage(cause instanceof Error ? cause.message : "Competition results could not be loaded."); }
    finally { setLoadingResults(null); }
  };
  const respond = async (inviteId: string, response: "accepted" | "declined") => {
    setBusy(true); setMessage("");
    try {
      await respondToLocalCompetitionInvitation(inviteId, response);
      setMessage(response === "accepted" ? "You have joined the Local Competition." : "Invitation declined.");
      await refresh();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Your response could not be saved.");
    } finally { setBusy(false); }
  };
  const incoming = invitations.filter((item) => item.direction === "incoming" && item.status === "pending");
  const joined = invitations.filter((item) => item.direction === "incoming" && item.status === "accepted");
  const outgoing = invitations.filter((item) => item.direction === "outgoing");
  const selectedNames = selectedTopicIds.map((value) => value.startsWith("topic:") ? value.slice(6) : value.startsWith("subtopic:") ? value.slice(9) : value).map((value) => value.trim().toLocaleUpperCase());
  const levelQuestionRows = approvedQuestionRows.filter((row) => Number(row.level) === Number(academicLevel) || (row.additional_levels ?? []).map(Number).includes(Number(academicLevel)));
  const selectedTopicRows = selectedNames.length ? levelQuestionRows.filter((row) => [row.topic,row.subtopic,...(row.additional_topics ?? [])].filter(Boolean).some((value) => selectedNames.includes(String(value).trim().toLocaleUpperCase()))) : levelQuestionRows;
  const availableDifficultyCounts = { easy:selectedTopicRows.filter((row)=>row.difficulty==="easy").length, medium:selectedTopicRows.filter((row)=>row.difficulty==="medium").length, hard:selectedTopicRows.filter((row)=>row.difficulty==="hard").length, mixed:selectedTopicRows.length };
  const availableForDifficulty = availableDifficultyCounts[difficulty] ?? 0;
  if (activeCompetitionId) return <LocalCompetitionPaper competitionId={activeCompetitionId} onClose={() => { setActiveCompetitionId(null); sessionStorage.removeItem("mc-local-competition-active-id"); window.dispatchEvent(new CustomEvent("mc-competition-focus-lock", { detail: { active: false } })); void refresh(); }} />;
  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">Local Competition — invite your friends</p>
        <span className="rounded-full bg-clinic/10 px-2 py-1 text-xs font-semibold text-clinic">Anytime</span>
      </div>
      <p className="mt-1 text-sm text-muted">Create a private challenge whenever you want—even at night or midnight. Invite more than one friend using a Mathematics Clinic ID or phone number.</p>
      {linkedCompetitionId ? <div className="mt-3 rounded-xl border-2 border-clinic bg-clinic/5 p-3"><p className="font-bold text-sm">You have been invited to a private Local Competition.</p><p className="mt-1 text-xs text-muted">Accept this challenge to join the inviter's room. You will not be charged coins for accepting.</p><Btn className="mt-2 w-full" disabled={busy} onClick={() => void acceptLinkedCompetition()}>{busy ? "Joining…" : "Accept this challenge"}</Btn></div> : null}
      <p className="rounded-lg border border-line p-2 text-xs text-muted">Live Question Bank availability: {selectedTopicIds.length ? "selected topics" : "all approved topics"} have {selectedTopicRows.length} approved questions for Level {academicLevel}. Counts update when you change the level, topics or difficulty. The server verifies that every selected question has an approved answer key before opening the room.</p>
      {!availableLevels.includes(Number(me?.level)) && availableLevels.length ? <p className="text-xs font-semibold text-clinic">Your account level currently has no approved Local Competition questions. Level {academicLevel} has been selected because it is the available level for the test. Ask friends to use the same level for a fair challenge.</p> : null}
      <Field value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Competition name" aria-label="Local Competition name" />
      <label className="mt-2 block text-xs font-semibold text-muted">Academic level</label>
      <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={academicLevel} onChange={(event) => setAcademicLevel(event.target.value)} aria-label="Competition academic level">
        <option value="1" disabled={!availableLevels.includes(1)}>Level 1 · Primary{availableLevels.includes(1)?"":" · questions awaiting approval"}</option><option value="2" disabled={!availableLevels.includes(2)}>Level 2 · Junior Secondary{availableLevels.includes(2)?"":" · questions awaiting approval"}</option><option value="3" disabled={!availableLevels.includes(3)}>Level 3 · Senior Secondary{availableLevels.includes(3)?"":" · questions awaiting approval"}</option>
      </select>
      <label className="mt-2 block text-xs font-semibold text-muted">Question difficulty</label>
      <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={difficulty} onChange={(event)=>setDifficulty(event.target.value as "easy"|"medium"|"hard"|"mixed")} aria-label="Question difficulty">
        <option value="easy" disabled={(availableDifficultyCounts.easy ?? 0) < Number(questionCount)}>Easy · {availableDifficultyCounts.easy ?? 0} approved</option><option value="medium" disabled={(availableDifficultyCounts.medium ?? 0) < Number(questionCount)}>Medium · {availableDifficultyCounts.medium ?? 0} approved</option><option value="hard" disabled={(availableDifficultyCounts.hard ?? 0) < Number(questionCount)}>Hard · {availableDifficultyCounts.hard ?? 0} approved</option><option value="mixed" disabled={(availableDifficultyCounts.mixed ?? 0) < Number(questionCount)}>Mixed · {availableDifficultyCounts.mixed ?? 0} approved</option>
      </select>
      <label className="mt-2 block text-xs font-semibold text-muted">Choose Question Bank topics and subtopics</label>
      <div className="mt-2 flex flex-wrap items-center gap-2"><Btn tone="ghost" onClick={() => setSelectedTopicIds(topicOptions.filter((topic) => topic.value.startsWith("topic:")).map((topic) => topic.value))}>Select all main topics</Btn><Btn tone="ghost" onClick={() => setSelectedTopicIds([])}>Clear selection</Btn><span className="text-xs text-muted">{selectedTopicIds.length} selected</span></div>
      <div role="group" aria-label="Question Bank topics and subtopics" className="mt-2 max-h-52 space-y-2 overflow-y-auto rounded-xl border border-line p-3">
        {topicOptions.map((topic) => <label key={topic.value} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selectedTopicIds.includes(topic.value)} onChange={(event) => setSelectedTopicIds((current) => event.target.checked ? [...current, topic.value] : current.filter((id) => id !== topic.value))} /><span>{topic.label}</span></label>)}
        {!topicOptions.length ? <p className="text-xs text-muted">Approved Question Bank topics are loading or unavailable.</p> : null}
      </div>
      <p className="text-xs text-muted">Questions will be drawn only from approved Question Bank items under the selected Question Bank topics and level. Levels without approved questions are disabled.</p>
      <label className="mt-2 block text-xs font-semibold text-muted">Competition mode</label>
      <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={mode} onChange={(event) => setMode(event.target.value as "normal" | "countdown")} aria-label="Local Competition mode">
        <option value="normal">Normal · same question count for everyone</option>
        <option value="countdown">Countdown · answer as many as possible before time ends</option>
      </select>
      {mode === "countdown" ? <p className="mt-1 text-xs text-muted">The shared countdown begins when the first participant opens the paper. Invite everyone before starting; all participants receive the same deadline.</p> : null}
      <label className="mt-2 block text-xs font-semibold text-muted">Question count</label>
      <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={questionCount} onChange={(event) => setQuestionCount(event.target.value)} aria-label="Question count">
        {[20,40,60,80,100,120,140,160,180,200].map((count) => <option key={count} value={String(count)} disabled={count > availableForDifficulty}>{count} questions · {Math.ceil(count / 20) * 10} coins if charges are enabled{count > availableForDifficulty ? " · insufficient approved questions" : ""}</option>)}
      </select>
      <p className="text-xs text-muted">Approved questions matching this level and topic selection: Easy {availableDifficultyCounts.easy} · Medium {availableDifficultyCounts.medium} · Hard {availableDifficultyCounts.hard} · Mixed {availableDifficultyCounts.mixed}.</p>
      {mode === "countdown" ? <>
        <label className="mt-2 block text-xs font-semibold text-muted">Countdown duration</label>
        <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={durationMinutes} onChange={(event) => setDurationMinutes(event.target.value)} aria-label="Countdown duration">
          {[5,10,15,20,30,45,60,90,120].map((minutes) => <option key={minutes} value={String(minutes)}>{minutes} minutes</option>)}
        </select>
      </> : null}
      <p className="mt-2 text-xs text-muted">The host pays {Math.ceil(Number(questionCount) / 20) * 10} coins to open the challenge. Each extra set of 20 questions adds 10 coins. Normal mode has no countdown; Countdown uses the selected time limit.</p>
      <Btn className="mt-2" disabled={busy || !availableLevels.includes(Number(academicLevel)) || availableForDifficulty < Number(questionCount)} onClick={() => void createRoom()}>Create Local Competition</Btn>
      {rooms.map((room) => {
        const id = String(room.id);
        const roomInvites = outgoing.filter((item) => item.competition_id === id);
        return (
          <div key={id} className="mt-3 rounded-xl border border-line p-3">
            <p className="font-semibold text-sm">{String(room.title ?? "Local Competition")}</p>
            <p className="mt-1 text-xs text-muted">Private friend challenge · {String(room.status)}</p>
            <Btn className="mt-2 w-full" disabled={busy} onClick={() => { sessionStorage.setItem("mc-local-competition-active-id", id); setActiveCompetitionId(id); }}>Start / resume competition paper</Btn>
            <Btn className="mt-2 w-full" tone="ghost" disabled={loadingResults===id} onClick={() => void loadResults(id)}>{loadingResults===id ? "Loading leaderboard…" : "View participants and leaderboard"}</Btn>
            {resultsByCompetition[id] ? <div className="mt-2 rounded-lg border border-line p-2"><p className="text-xs font-bold">Competition leaderboard</p>{resultsByCompetition[id].length ? resultsByCompetition[id].map((row,index)=><div key={String(row.user_id)} className="flex items-center justify-between gap-2 border-b border-line py-2 text-xs last:border-0"><span>{index===0?"🥇 1st":index===1?"🥈 2nd":index===2?"🥉 3rd":(index+1)+". "+""} {String(row.full_name)} · {String(row.clinic_id)}</span><strong>{String(row.score)} points</strong></div>) : <p className="mt-1 text-xs text-muted">No accepted participants yet.</p>}</div> : null}
            <Field value={contacts[id] ?? ""} onChange={(event) => setContacts((current) => ({ ...current, [id]: event.target.value }))} placeholder="Friend's phone number or Clinic ID" aria-label="Friend phone number or Clinic ID" />
            <div className="mt-2 flex flex-wrap gap-2"><Btn tone="paper" disabled={busy || contactPickerBusy===id} onClick={() => void pickPhoneContact(id)}>{contactPickerBusy===id ? "Opening contacts…" : "Choose from phone contacts"}</Btn><Btn disabled={busy || !(contacts[id] ?? "").trim()} onClick={() => void invite(id)}>Check & invite</Btn></div>
            {(selectedPhoneContacts[id] ?? []).length ? <div className="mt-3 rounded-lg border border-line p-2"><p className="text-xs font-bold">Selected phone contacts</p>{(selectedPhoneContacts[id] ?? []).map((person) => <div key={person.phone} className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-paper p-2"><span className="min-w-0 text-xs"><strong>{person.name}</strong><span className="block text-muted">{person.phone}</span></span><div className="flex shrink-0 gap-1"><Btn disabled={busy} onClick={() => void invite(id, person.phone)}>Invite</Btn><Btn tone="ghost" disabled={busy} onClick={() => setSelectedPhoneContacts((current) => ({ ...current, [id]: (current[id] ?? []).filter((item) => item.phone !== person.phone) }))}>Remove</Btn></div></div>)}</div> : null}
            {recentPeople.length ? <div className="mt-3 rounded-lg border border-line p-2"><p className="text-xs font-bold">People you have competed with before</p><Field value={recentOpponentSearch} onChange={(event) => setRecentOpponentSearch(event.target.value)} placeholder="Search former competitors by name or Clinic ID" aria-label="Search former competitors" />{recentPeople.filter((person) => (String(person.full_name ?? "") + " " + String(person.clinic_id ?? "")).toLowerCase().includes(recentOpponentSearch.trim().toLowerCase())).map((person) => <button type="button" key={String(person.clinic_id)} className="mt-2 mr-2 rounded-full border border-line px-3 py-1 text-xs" onClick={() => setContacts((current) => ({ ...current, [id]: String(person.clinic_id) }))}>{String(person.full_name ?? "Friend")} · {String(person.clinic_id)}</button>)}{!recentPeople.some((person) => (String(person.full_name ?? "") + " " + String(person.clinic_id ?? "")).toLowerCase().includes(recentOpponentSearch.trim().toLowerCase())) ? <p className="mt-2 text-xs text-muted">No former competitors match this search.</p> : null}</div> : null}
            {roomInvites.map((item) => {
              const friend = item.invitee as Record<string, unknown> | null;
              return <p key={String(item.id)} className="mt-2 text-xs text-muted">{String(friend?.full_name ?? "Friend")} · {String(item.status)}</p>;
            })}
          </div>
        );
      })}
      {joined.length ? <div className="mt-3 border-t border-line pt-3">
        <p className="font-semibold text-sm">Competitions you have joined</p>
        {joined.map((item) => {
          const competition = item.competition as Record<string, unknown> | null;
          return <div key={String(item.id)} className="mt-2 rounded-xl border border-line p-3">
            <p className="text-sm font-semibold">{String(competition?.title ?? "Local Competition")}</p>
            <Btn className="mt-2 w-full" disabled={busy} onClick={() => { sessionStorage.setItem("mc-local-competition-active-id", String(item.competition_id)); setActiveCompetitionId(String(item.competition_id)); }}>Open competition paper</Btn>
            <Btn className="mt-2 w-full" tone="ghost" disabled={loadingResults===String(item.competition_id)} onClick={() => void loadResults(String(item.competition_id))}>View leaderboard</Btn>
            {resultsByCompetition[String(item.competition_id)] ? resultsByCompetition[String(item.competition_id)].map((row,index)=><p key={String(row.user_id)} className="mt-1 text-xs text-muted">{index+1}. {String(row.full_name)} · {String(row.score)} points</p>) : null}
          </div>;
        })}
      </div> : null}
      {incoming.length ? <div className="mt-3 border-t border-line pt-3">
        <p className="font-semibold text-sm">Invitations waiting for you</p>
        {incoming.map((item) => {
          const host = item.inviter as Record<string, unknown> | null;
          const competition = item.competition as Record<string, unknown> | null;
          return <div key={String(item.id)} className="mt-2 rounded-xl border border-line p-3">
            <p className="text-sm font-semibold">{String(competition?.title ?? "Local Competition")}</p>
            <p className="text-xs text-muted">Invited by {String(host?.full_name ?? "a Clinic student")}</p>
            <div className="mt-2 flex gap-2">
              <Btn disabled={busy} onClick={() => void respond(String(item.id), "accepted")}>Accept</Btn>
              <Btn tone="ghost" disabled={busy} onClick={() => void respond(String(item.id), "declined")}>Decline</Btn>
            </div>
          </div>;
        })}
      </div> : null}
      {message ? <p role="status" className="mt-2 text-sm text-muted">{message}</p> : null}
      <Btn className="mt-2" tone="ghost" disabled={busy} onClick={() => void refresh()}>Refresh invitations</Btn>
    </Card>
  );
}

function LocalCompetitionPaper({ competitionId, onClose }: { competitionId: string; onClose: () => void }) {
  const [paper, setPaper] = useState<{attempt:{id:string;started_at:string;deadline_at:string|null;status?:string;total:number;score:number;responses:Record<string,string>};questions:Array<Record<string,unknown>>}|null>(null);
  const [cursor, setCursor] = useState(0);
  const [picked, setPicked] = useState<"A"|"B"|"C"|"D"|"E"|null>(null);
  const [result, setResult] = useState<{correct:boolean;score:number;completed:boolean}|null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [clockNow, setClockNow] = useState(Date.now());
  useEffect(() => {
    if (!paper?.attempt.deadline_at || result?.completed) return;
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [paper?.attempt.deadline_at, result?.completed]);
  useEffect(() => {
    if (paper?.attempt.deadline_at && clockNow >= Date.parse(paper.attempt.deadline_at) && !result?.completed) {
      setResult({ correct: false, score: Number(paper.attempt.score ?? 0), completed: true });
    }
  }, [clockNow, paper?.attempt.deadline_at, paper?.attempt.score, result?.completed]);
  useEffect(() => {
    let active = true;
    void startLocalCompetitionPaper(competitionId).then((value) => {
      if (active) { setPaper(value); sessionStorage.setItem("mc-local-competition-attempt-id", value.attempt.id); sessionStorage.setItem("mc-local-competition-active", "1"); window.dispatchEvent(new CustomEvent("mc-competition-focus-lock", { detail: { active: true } })); const nextIndex = value.questions.findIndex((question) => !Object.prototype.hasOwnProperty.call(value.attempt.responses ?? {}, String(question.id))); setCursor(nextIndex < 0 ? value.questions.length : nextIndex); if (value.attempt.status === "completed" || value.attempt.status === "expired") setResult({ correct: false, score: Number(value.attempt.score ?? 0), completed: true }); }
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : "The competition paper could not be opened.");
    });
    return () => { active = false; };
  }, [competitionId]);
  useEffect(() => {
    if (!paper || result?.completed) return;
    let lastEventAt = 0;
    const report = (eventType: "app_hidden" | "app_resumed") => {
      const now = Date.now();
      if (now - lastEventAt < 1500) return;
      lastEventAt = now;
      void recordLocalCompetitionFocusEvent(paper.attempt.id, eventType).then((response) => {
        if (eventType === "app_hidden" && response.disqualified) { setError("You left or minimized the competition screen. This attempt has been disqualified. You may return to the competition later, but missed questions cannot be recovered."); setPaper(null); }
      }).catch(() => setError("The competition exit event could not be confirmed with the server. Keep this screen open and reconnect to the internet."));
    };
    const onVisibility = () => { if (document.visibilityState === "hidden") report("app_hidden"); else report("app_resumed"); };
    const onPageHide = () => report("app_hidden");
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", () => report("app_resumed"));
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [paper?.attempt.id, result?.completed]);
  const question = paper?.questions[cursor];
  const options = Array.isArray(question?.options) ? question.options as unknown[] : [];
  const answer = async (choice:"A"|"B"|"C"|"D"|"E") => {
    if (!paper || !question || picked) return;
    setBusy(true);setError("");setPicked(choice);
    try {
      const checked = await answerLocalCompetitionQuestion(paper.attempt.id,String(question.id),choice);
      setPaper((current) => current ? { ...current, attempt: { ...current.attempt, score: checked.score, responses: { ...current.attempt.responses, [String(question.id)]: choice }, status: checked.completed ? "completed" : current.attempt.status } } : current);
      setResult({correct:checked.is_correct,score:checked.score,completed:checked.completed});
    } catch (cause) {
      setPicked(null);
      setError(cause instanceof Error ? cause.message : "Your answer could not be submitted.");
    } finally { setBusy(false); }
  };
  if (!paper) return <Card><Btn tone="ghost" onClick={onClose}>Back</Btn><p className="mt-3 text-sm text-muted">{error || "Opening your competition paper…"}</p></Card>;
  if (!question || result?.completed) return <Card>
    <h3 className="font-semibold">{paper.attempt.status === "expired" ? "Local Competition time expired" : "Local Competition completed"}</h3>
    <p className="mt-2 text-sm">Final score: {result?.score ?? paper.attempt.score} / {paper.questions.length}</p>
    <p className="mt-1 text-xs text-muted">Your answers were checked and saved by the Mathematics Clinic server.</p>
    <Btn className="mt-3" onClick={onClose}>Return to invitations</Btn>
  </Card>;
  return <Card>
    <div className="mb-3 rounded-xl border border-clinic bg-clinic/10 p-3"><p className="text-sm font-bold">Competition mode is active</p><p className="mt-1 text-xs">Keep the competition screen open while answering. App exits and returns are recorded for review; refreshing the page restores your saved attempt.</p></div><div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-muted">Question {cursor+1} of {paper.questions.length}</span></div>
    {paper.attempt.deadline_at ? <p className="mt-2 text-sm font-bold text-clinic">Time remaining: {Math.floor(Math.max(0,Math.ceil((Date.parse(paper.attempt.deadline_at)-clockNow)/1000))/60).toString().padStart(2,"0")}:{(Math.max(0,Math.ceil((Date.parse(paper.attempt.deadline_at)-clockNow)/1000))%60).toString().padStart(2,"0")} · Shared competition countdown</p> : <p className="mt-2 text-xs text-muted">Normal mode · No countdown</p>}
    <p className="mt-3 text-xs font-semibold text-clinic">{[question.exam_type,question.exam_year,question.source_question_number ? "No. "+question.source_question_number : "",question.source_part].filter(Boolean).join(" · ") || String(question.topic ?? "")}</p>
    <p className="mt-2 text-lg font-semibold">{String(question.prompt ?? "")}</p>
    <div className="mt-3 space-y-2">
      {options.map((option,index)=>{
        const letter=["A","B","C","D","E"][index] as "A"|"B"|"C"|"D"|"E";
        return <button key={letter} disabled={busy||Boolean(picked)||Boolean(paper.attempt.deadline_at&&Date.parse(paper.attempt.deadline_at)<=clockNow)} className="block min-h-12 w-full rounded-xl border border-line p-3 text-left text-sm disabled:opacity-60" onClick={()=>void answer(letter)}>{letter}. {String(option)}</button>;
      })}
    </div>
    {result ? <div className="mt-3 rounded-xl border border-line p-3">
      <p className="font-semibold">{result.correct?"Correct answer.":"Not correct."} Score: {result.score}</p>
      <Btn className="mt-2 w-full" onClick={()=>{setCursor((value)=>value+1);setPicked(null);setResult(null);}}>Next question</Btn>
    </div> : null}
    {error ? <p role="alert" className="mt-2 text-sm text-miss">{error}</p> : null}
  </Card>;
}

export function CompDetail({ kind }: { kind: CompKind }) {
  return <ServerCompetitionDetail kind={kind} />;
}

function ServerCompetitionDetail({ kind }: { kind: CompKind }) {
  const me = useClinic((s) => s.me());
  const [competitions, setCompetitions] = useState<Record<string, unknown>[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [invites, setInvites] = useState<Record<string, unknown>[]>([]);
  const [contact, setContact] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const tier = kind === "general" ? "state" : kind === "pro" ? "interstate_pro" : "national";
  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const result = await listCompetitions();
      setCompetitions(result.competitions);
      if (kind === "invite") {
        const inviteResult = await listClinicInvites();
        setInvites(inviteResult.invites);
      }
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The competition schedule could not be loaded. Please try again.");
    } finally {
      setBusy(false);
    }
  }, [kind]);
  useEffect(() => { void refresh(); }, [refresh]);
  if (!me) return null;
  const matching = kind === "spectator"
    ? competitions.filter((item) => item.status === "active")
    : ["general", "pro", "national"].includes(kind)
      ? competitions.filter((item) => item.competition_tier === tier)
      : [];
  if (kind === "invite") {
    return (
      <div className="space-y-3">
        <h2 className="font-display text-3xl text-navy">Invitations</h2>
        <Card>
          <Field value={contact} onChange={(event) => setContact(event.target.value)} placeholder="Friend's email or phone" aria-label="Invitee contact"/>
          <Btn className="mt-2" disabled={busy || !contact.trim()} onClick={() => void (async () => {
            setBusy(true);
            try {
              const isEmail = contact.includes("@");
              await createClinicInvite(isEmail ? { email: contact.trim() } : { phone: contact.trim() });
              setContact("");
              await refresh();
            } catch (error) { setMessage(error instanceof Error ? error.message : "Invitation could not be created."); }
            finally { setBusy(false); }
          })()}>Create invitation</Btn>
        </Card>
        <Card>
          <Field value={inviteCode} onChange={(event) => setInviteCode(event.target.value.toUpperCase())} placeholder="Invitation code" aria-label="Invitation code"/>
          <Btn className="mt-2" disabled={busy || !inviteCode.trim()} onClick={() => void (async () => {
            setBusy(true);
            try {
              await acceptClinicInvite(inviteCode.trim());
              setInviteCode("");
              setMessage("Invitation accepted. Your reward has been added.");
              await refresh();
            } catch (error) { setMessage(error instanceof Error ? error.message : "Invitation could not be accepted."); }
            finally { setBusy(false); }
          })()}>Accept invitation</Btn>
          {invites.map((invite) => <p key={String(invite.id)} className="mt-2 text-xs text-muted">{String(invite.invite_code)} · {String(invite.status)} · {String(invite.reward_coins)} reward coins</p>)}
        </Card>
        {message ? <p role="status" className="text-sm text-muted">{message}</p> : null}
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">{compLabel(kind)}</h2>
      <p className="text-sm text-muted">{kind === "spectator" ? "Watch the published live competition stages." : "View competition schedules, stages, registration and your progress."}</p>
      <Btn tone="ghost" disabled={busy} onClick={() => void refresh()}>Refresh schedule</Btn>
      {message ? <p role="alert" className="text-sm text-miss">{message}</p> : null}
      {matching.map((competition) => {
        const stages = Array.isArray(competition.stages) ? competition.stages as Record<string, unknown>[] : [];
        const accepting = competition.status === "scheduled" || competition.status === "active";
        return (
          <Card key={String(competition.id)}>
            <p className="font-semibold">{String(competition.title ?? "Competition")}</p>
            <p className="mt-1 text-sm text-muted">{String(competition.status)} · {String(competition.state_code ?? "All states")} · {formatCompetitionDate(competition.scheduled_start)}</p>
            <p className="mt-2 text-sm">Current stage: {String(competition.current_stage ?? 1)}</p>
            <div className="mt-2 space-y-1">
              {stages.map((stage) => (
                <p key={String(stage.id)} className="text-xs text-muted">
                  Stage {String(stage.stage_number)} · {String(stage.title)} · {String(stage.status)} · {String(stage.scheduled_start ?? "Time pending")}
                </p>
              ))}
            </div>
            {kind !== "spectator" ? <Btn className="mt-3" disabled={busy || !accepting} onClick={() => void (async () => {
              setBusy(true);
              setMessage("");
              try {
                await registerForCompetition(String(competition.id));
                setMessage("Your registration is complete.");
                await refresh();
              } catch (error) {
                setMessage(error instanceof Error ? error.message : "Registration could not be completed.");
              } finally {
                setBusy(false);
              }
            })()}>Register</Btn> : null}
            {kind === "general" && competition.status !== "completed" ? <Btn className="mt-2" tone="ghost" disabled={busy} onClick={() => void (async () => {
              setBusy(true); setMessage("");
              try {
                const result = await reenterStateCompetition(String(competition.id));
                setMessage(result.charged ? "Stage 2 re-entry completed. 10 coins were charged." : "Stage 2 re-entry completed. The 10-coin fee is saved but charging is temporarily disabled.");
                await refresh();
              } catch (error) { setMessage(error instanceof Error ? error.message : "Re-entry is not available for this account."); }
              finally { setBusy(false); }
            })()}>Stage 1 re-entry · 10 coins</Btn> : null}
            {kind === "spectator" ? <p className="mt-3 text-sm font-semibold text-clinic">Live stage · {String(competition.current_stage ?? 1)}</p> : null}
          </Card>
        );
      })}
      {!busy && matching.length === 0 ? <p className="rounded-xl border border-line p-3 text-sm text-muted">No {kind === "spectator" ? "live competition" : compLabel(kind) + " competition"} is currently scheduled.</p> : null}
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
  if (!me || me.role !== "teacher") return null;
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
      <p className="text-sm text-muted">Vote to support a video. Each vote costs 10 coins.</p>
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
      setMessage(error instanceof Error ? error.message : "Assignments could not be loaded. Please try again.");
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
      <p className="text-sm text-muted">View assignments, submit your work and check your feedback.</p>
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
          },"Assignment published.")}>Publish assignment</Btn>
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
          <h3 className="font-semibold">Submissions</h3>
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
