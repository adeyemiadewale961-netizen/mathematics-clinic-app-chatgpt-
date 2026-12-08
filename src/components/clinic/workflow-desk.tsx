import { useCallback, useEffect, useState } from "react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { useClinic } from "@/lib/clinic/store";
import { supabase } from "@/lib/auth/supabase-client";
import {
  acceptClinicInvite, applyAsTeacher, createClinicConversation, createClinicInvite,
  createTeacherAssignment, createCompetition, listAssignmentSubmissions, listClinicConversations, listClinicFinance, listClinicMessages,
  listClinicInvites, listClinicLeaderboard, listClinicNotifications, listClinicSuspensions,
  listCompetitions, listTeacherAssignments, markClinicNotificationRead, postFinanceLedgerEntry,
  publishCompetitionQualification, queueClinicNotifications, readPracticeSettings, registerForCompetition, reviewAssignmentSubmission, reviewTeacher, submitCompetitionScore, transitionCompetitionStage,
  refreshClinicLeaderboard, requestParentCoins, restoreClinicAccount, scheduleCompetitionStage, reconcileTeacherPayout,
  sendClinicMessage, submitTeacherAssignment, suspendClinicAccount,
  updatePracticeSettings,
} from "@/lib/clinic/workflows";

type Row = Record<string, unknown>;
const show = (value: unknown) => typeof value === "string" ? value : JSON.stringify(value ?? "");

export function WorkflowDesk() {
  const me = useClinic((s) => s.me());
  const push = useClinic((s) => s.push);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [competitions, setCompetitions] = useState<Row[]>([]);
  const [assignments, setAssignments] = useState<Row[]>([]);
  const [notifications, setNotifications] = useState<Row[]>([]);
  const [conversations, setConversations] = useState<Row[]>([]);
  const [finance, setFinance] = useState<Row[]>([]);
  const [invites, setInvites] = useState<Row[]>([]);
  const [leaderboard, setLeaderboard] = useState<Row[]>([]);
  const [suspensions, setSuspensions] = useState<Row[]>([]);
  const [practice, setPractice] = useState<Row>({});
  const [competitionTitle, setCompetitionTitle] = useState("");
  const [competitionState, setCompetitionState] = useState("");
  const [competitionTier, setCompetitionTier] = useState<"state"|"interstate_pro"|"national"|"local"|"teacher">("state");
  const [stageCount, setStageCount] = useState(3);
  const [stageId, setStageId] = useState("");
  const [competitionId, setCompetitionId] = useState("");
  const [stageStatus, setStageStatus] = useState<"active"|"paused"|"completed"|"cancelled">("active");
  const [stageReason, setStageReason] = useState("");
  const [entryCoins, setEntryCoins] = useState(0);
  const [scoreEntry, setScoreEntry] = useState("");
  const [criterion, setCriterion] = useState("Accuracy");
  const [scoreValue, setScoreValue] = useState(0);
  const [scoreMaximum, setScoreMaximum] = useState(10);
  const [schedule, setSchedule] = useState("");
  const [assignmentTitle, setAssignmentTitle] = useState("");
  const [assignmentInstructions, setAssignmentInstructions] = useState("");
  const [assignmentLevel, setAssignmentLevel] = useState<1|2|3>(1);
  const [assignmentId, setAssignmentId] = useState("");
  const [answer, setAnswer] = useState("");
  const [teacherName, setTeacherName] = useState("");
  const [teacherCv, setTeacherCv] = useState<File | null>(null);
  const [teacherSupportingDocs, setTeacherSupportingDocs] = useState<File[]>([]);
  const [teacherQualification, setTeacherQualification] = useState("");
  const [teacherSubjects, setTeacherSubjects] = useState("Mathematics");
  const [teacherReviewId, setTeacherReviewId] = useState("");
  const [teacherDecision, setTeacherDecision] = useState<"approved"|"rejected"|"suspended">("approved");
  const [submissionRows, setSubmissionRows] = useState<Row[]>([]);
  const [reviewSubmissionId, setReviewSubmissionId] = useState("");
  const [reviewScore, setReviewScore] = useState(0);
  const [reviewFeedback, setReviewFeedback] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRewardCoins, setInviteRewardCoins] = useState(0);
  const [payoutTeacherId, setPayoutTeacherId] = useState("");
  const [payoutGross, setPayoutGross] = useState(10000);
  const [payoutPercent, setPayoutPercent] = useState(40);
  const [payoutReference, setPayoutReference] = useState("");
  const [coins, setCoins] = useState(100);
  const [notifyIds, setNotifyIds] = useState("");
  const [notifyTitle, setNotifyTitle] = useState("");
  const [notifyBody, setNotifyBody] = useState("");
  const [conversationTitle, setConversationTitle] = useState("");
  const [conversationMembers, setConversationMembers] = useState("");
  const [chatMessages, setChatMessages] = useState<Row[]>([]);
  const [conversationId, setConversationId] = useState("");
  const [chatText, setChatText] = useState("");
  const [ledgerOwner, setLedgerOwner] = useState("");
  const [ledgerAmount, setLedgerAmount] = useState(10000);
  const [ledgerReference, setLedgerReference] = useState("");
  const [targetUser, setTargetUser] = useState("");
  const [suspensionReason, setSuspensionReason] = useState("");
  const [board, setBoard] = useState("competition");

  const staff = Boolean(me && ["lead","director","admin","teacher"].includes(me.role));
  const manager = Boolean(me && ["lead","director","admin"].includes(me.role));
  const financeStaff = Boolean(me && ["director","admin","finance"].includes(me.role));

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const tasks: Promise<unknown>[] = [
        listCompetitions().then((x) => setCompetitions(x.competitions)),
        listTeacherAssignments().then((x) => setAssignments(x.assignments)),
        listClinicNotifications().then((x) => setNotifications(x.notifications)),
        listClinicConversations().then((x) => setConversations(x.conversations)),
        listClinicInvites().then((x) => setInvites(x.invites)),
        listClinicLeaderboard(board).then((x) => setLeaderboard(x.leaderboard)),
        readPracticeSettings().then((x) => setPractice(x.settings)),
      ];
      if (financeStaff) tasks.push(listClinicFinance().then((x) => setFinance(x.entries)));
      if (manager) tasks.push(listClinicSuspensions().then((x) => setSuspensions(x.suspensions)));
      const settled = await Promise.allSettled(tasks);
      const failures = settled.filter((x) => x.status === "rejected");
      setMessage(failures.length ? failures.length + " data sections could not be refreshed; check the signed-in account permissions." : "All available workflow data refreshed.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Refresh failed.");
    } finally {
      setBusy(false);
    }
  }, [board, financeStaff, manager]);

  useEffect(() => { void refresh(); }, [refresh]);

  const run = async (task: () => Promise<unknown>, success: string) => {
    setBusy(true);
    setMessage("");
    try { await task(); setMessage(success); await refresh(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "The workflow could not be completed."); }
    finally { setBusy(false); }
  };

  if (!me) return null;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div><h2 className="font-display text-3xl text-navy">Live workflow desk</h2><p className="text-xs text-muted">Manage clinic operations</p></div>
        <Btn tone="ghost" disabled={busy} onClick={() => void refresh()}>Refresh</Btn>
      </div>
      {message ? <p role="status" className="rounded-xl bg-mist p-3 text-sm">{message}</p> : null}

      <Card>
        <h3 className="font-semibold">Competition stages and scheduling</h3>
        <p className="text-xs text-muted">Create stage plans, schedule stages, pause/restart with a reason, publish qualification and review the live schedule.</p>
        {manager ? <>
          <Field className="mt-2" value={competitionTitle} onChange={(e) => setCompetitionTitle(e.target.value)} placeholder="Competition title" aria-label="Competition title"/>
          <select className="mt-2 min-h-11 w-full rounded-2xl border border-line bg-card px-3" value={competitionTier} onChange={(e) => { const next=e.target.value as typeof competitionTier; setCompetitionTier(next); setStageCount(next==="national"?6:next==="local"?1:3); }}>
            <option value="state">State tier</option><option value="interstate_pro">Interstate Pro</option><option value="national">National</option><option value="local">Local competition</option><option value="teacher">Teacher competition</option>
          </select>
          <Field className="mt-2" value={competitionState} onChange={(e)=>setCompetitionState(e.target.value)} placeholder="State / area (for State or Local competitions)" aria-label="Competition state"/>
          <label className="mt-2 block text-sm">Stages{(competitionTier==="state"||competitionTier==="interstate_pro")?" (fixed at 3)":competitionTier==="national"?" (fixed at 6)":" (1–10)"}<input className="mt-1 min-h-11 w-full rounded-2xl border border-line px-3" type="number" min="1" max="10" disabled={competitionTier==="state"||competitionTier==="interstate_pro"||competitionTier==="national"} value={stageCount} onChange={(e) => setStageCount(Math.max(1,Math.min(10,Number(e.target.value)||1)))}/></label>
          <Btn className="mt-2" disabled={busy || !competitionTitle.trim() || ((competitionTier==="state"||competitionTier==="local")&&!competitionState.trim())} onClick={() => void run(async () => {
            await createCompetition({title:competitionTitle,tier:competitionTier,state_code:competitionState.trim()||undefined,timezone:"Africa/Lagos",competition_scope:competitionTier==="local"?"state":"public",settings:{entry_coins:entryCoins},stages:Array.from({length:stageCount},(_,i)=>({title:"Stage "+(i+1),duration_minutes:60,...(i===stageCount-1?{}:{qualification_percent:50})}))});
            setCompetitionTitle("");
          },"Competition and stages created.")}>Create competition</Btn>
          <Field className="mt-3" value={stageId} onChange={(e) => setStageId(e.target.value)} placeholder="Stage UUID for scheduling / qualification" aria-label="Stage ID"/>
          <p className="mt-2 text-xs text-muted">Agreed weekly starts (Nigeria WAT): State Saturday 12:00, Interstate Pro Saturday 15:00, National Saturday 18:00. Choose the actual date and time below; local and teacher competitions are scheduled by their host.</p>
          <label className="mt-2 block text-sm">Schedule start<input className="mt-1 min-h-11 w-full rounded-2xl border border-line px-3" type="datetime-local" value={schedule} onChange={(e) => setSchedule(e.target.value)}/></label>
          <div className="mt-2 flex flex-wrap gap-2">
            <Btn tone="paper" disabled={busy || !stageId || !schedule} onClick={() => void run(() => scheduleCompetitionStage({stage_id:stageId,scheduled_start:new Date(schedule).toISOString()}),"Stage scheduled.")}>Schedule stage</Btn>
            <Btn tone="paper" disabled={busy || !stageId} onClick={() => void run(() => publishCompetitionQualification(stageId),"Qualification published.")}>Publish qualification</Btn>
          </div>
          <Field className="mt-2" value={competitionId} onChange={(e)=>setCompetitionId(e.target.value)} placeholder="Competition UUID for registration" aria-label="Competition UUID"/>
          <label className="mt-2 block text-sm">Entry fee (coins)<input className="mt-1 min-h-11 w-full rounded-2xl border border-line px-3" type="number" min="0" value={entryCoins} onChange={(e)=>setEntryCoins(Math.max(0,Number(e.target.value)||0))}/></label>
          <Btn className="mt-2" disabled={busy || !competitionId} onClick={()=>void run(()=>registerForCompetition(competitionId),"Competition registration completed.")}>Register for competition</Btn>
          <label className="mt-2 block text-sm">Stage transition<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-2" value={stageStatus} onChange={(e)=>setStageStatus(e.target.value as typeof stageStatus)}><option value="active">Start / resume</option><option value="paused">Pause</option><option value="completed">Complete</option><option value="cancelled">Cancel sitting (Director only)</option></select></label>
          <Field className="mt-2" value={stageReason} onChange={(e)=>setStageReason(e.target.value)} placeholder="Reason for pause or cancellation" aria-label="Stage transition reason"/>
          <Btn className="mt-2" disabled={busy || !stageId || !competitionId || ((stageStatus==="paused"||stageStatus==="cancelled")&&!stageReason.trim())} onClick={()=>void run(()=>transitionCompetitionStage({competition_id:competitionId,stage_id:stageId,status:stageStatus,reason:stageReason}),"Stage status updated.")}>Apply stage transition</Btn>
          <Field className="mt-3" value={scoreEntry} onChange={(e)=>setScoreEntry(e.target.value)} placeholder="Competition entry UUID" aria-label="Competition entry UUID"/>
          <Field className="mt-2" value={criterion} onChange={(e)=>setCriterion(e.target.value)} placeholder="Scoring criterion" aria-label="Scoring criterion"/>
          <div className="mt-2 grid grid-cols-2 gap-2"><Field type="number" value={scoreValue} onChange={(e)=>setScoreValue(Number(e.target.value)||0)} aria-label="Score"/><Field type="number" value={scoreMaximum} onChange={(e)=>setScoreMaximum(Number(e.target.value)||1)} aria-label="Maximum score"/></div>
          <Btn className="mt-2" disabled={busy || !scoreEntry || !criterion.trim() || scoreMaximum<=0 || scoreValue<0 || scoreValue>scoreMaximum} onClick={()=>void run(()=>submitCompetitionScore({entry_id:scoreEntry,criterion,score:scoreValue,maximum_score:scoreMaximum}),"Competition score recorded.")}>Submit judge score</Btn>
        </> : <p className="mt-2 text-sm text-muted">Competition creation and administration are available to authorised managers.</p>}
        <div className="mt-3 space-y-2">{competitions.map((row) => <div key={show(row.id)} className="rounded-xl border border-line p-2 text-sm"><p className="font-semibold">{show(row.title)} · {show(row.competition_tier)}</p><p>{show(row.status)} · {show(row.scheduled_start)} · Stage {show(row.current_stage)}</p></div>)}</div>
      </Card>

      <Card>
        <h3 className="font-semibold">Practice settings and Question Bank</h3>
        <p className="mt-1 text-sm text-muted">Current practice settings: {show(practice)}</p>
        {manager ? <div className="mt-2 flex flex-wrap gap-2">
          <Btn tone="paper" disabled={busy} onClick={() => void run(() => updatePracticeSettings({enabled:true,coin_cost:Number(practice.coin_cost??4),question_count:Number(practice.question_count??10),daily_limit:practice.daily_limit===null?null:Number(practice.daily_limit??10)}),"Practice enabled and settings saved.")}>Save / enable practice</Btn>
          <Btn tone="ghost" onClick={() => push({name:"bankdesk"})}>Open secure Question Bank desk</Btn>
        </div> : <Btn className="mt-2" tone="ghost" onClick={() => push({name:"bankdesk"})}>Open Question Bank</Btn>}
      </Card>

      <Card>
        <h3 className="font-semibold">Teacher profile and assignments</h3>
        <Field className="mt-2" value={teacherName} onChange={(e) => setTeacherName(e.target.value)} placeholder="Teacher display name" aria-label="Teacher name"/>
        <Field className="mt-2" value={teacherQualification} onChange={(e) => setTeacherQualification(e.target.value)} placeholder="Qualification" aria-label="Teacher qualification"/>
        <Field className="mt-2" value={teacherSubjects} onChange={(e) => setTeacherSubjects(e.target.value)} placeholder="Subjects separated by commas" aria-label="Teacher subjects"/>
        <label className="mt-3 block text-xs text-muted">Curriculum Vitae (required; PDF, Word or image, maximum 10 MB)<input className="mt-1 block w-full text-sm" type="file" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png" onChange={(e)=>setTeacherCv(e.target.files?.[0]||null)}/></label>
        <label className="mt-3 block text-xs text-muted">Supporting documents (optional; select multiple)<input className="mt-1 block w-full text-sm" type="file" multiple accept=".pdf,.doc,.docx,.jpg,.jpeg,.png" onChange={(e)=>setTeacherSupportingDocs(Array.from(e.target.files||[]))}/></label>
        <Btn className="mt-2" disabled={busy || !teacherName.trim() || !teacherCv} onClick={() => void run(async()=>{
          const client=supabase;if(!client||!teacherCv)throw new Error("A CV and secure connection are required.");
          const {data:auth}=await client.auth.getUser();if(!auth.user)throw new Error("Sign in again before submitting your application.");
          const uploadDocument=async(file:File,documentType:"cv"|"other")=>{
            if(file.size>10*1024*1024)throw new Error(file.name+" exceeds the 10 MB document limit.");
            const path=auth.user.id+"/"+crypto.randomUUID()+"-"+file.name.replace(/[^A-Za-z0-9._-]/g,"_");
            const uploaded=await client.storage.from("mc-teacher-applications").upload(path,file,{upsert:false,contentType:file.type||"application/octet-stream"});
            if(uploaded.error)throw uploaded.error;
            const saved=await client.from("mc_teacher_application_documents").insert({user_id:auth.user.id,document_type:documentType,storage_path:path,original_filename:file.name});
            if(saved.error)throw saved.error;
          };
          await applyAsTeacher({display_name:teacherName,qualification:teacherQualification,subjects:teacherSubjects.split(",").map((x)=>x.trim()).filter(Boolean)});
          await uploadDocument(teacherCv,"cv");
          for(const file of teacherSupportingDocs)await uploadDocument(file,"other");
          setTeacherCv(null);setTeacherSupportingDocs([]);
        },"Teacher application and documents submitted.")}>Submit teacher application</Btn>
        {manager ? <>
          <Field className="mt-3" value={teacherReviewId} onChange={(e)=>setTeacherReviewId(e.target.value)} placeholder="Teacher user UUID" aria-label="Teacher user UUID"/>
          <select className="mt-2 min-h-11 w-full rounded-2xl border border-line bg-card px-3" value={teacherDecision} onChange={(e)=>setTeacherDecision(e.target.value as typeof teacherDecision)}><option value="approved">Approve</option><option value="rejected">Reject</option><option value="suspended">Suspend teacher</option></select>
          <Btn className="mt-2" disabled={busy || !teacherReviewId} onClick={()=>void run(()=>reviewTeacher(teacherReviewId,teacherDecision),"Teacher decision saved.")}>Review teacher application</Btn>
        </> : null}
        {staff ? <>
          <Field className="mt-3" value={assignmentTitle} onChange={(e) => setAssignmentTitle(e.target.value)} placeholder="Assignment title" aria-label="Assignment title"/>
          <Area className="mt-2" value={assignmentInstructions} onChange={(e) => setAssignmentInstructions(e.target.value)} placeholder="Assignment instructions" aria-label="Assignment instructions"/>
          <select className="mt-2 min-h-11 w-full rounded-2xl border border-line bg-card px-3" value={assignmentLevel} onChange={(e) => setAssignmentLevel(Number(e.target.value) as 1|2|3)}><option value={1}>Level 1</option><option value={2}>Level 2</option><option value={3}>Level 3</option></select>
          <Btn className="mt-2" disabled={busy || !assignmentTitle.trim()} onClick={() => void run(async()=>{await createTeacherAssignment({title:assignmentTitle,instructions:assignmentInstructions,level:assignmentLevel});setAssignmentTitle("");setAssignmentInstructions("");},"Assignment published.")}>Publish assignment</Btn>
        </> : null}
        <div className="mt-3 space-y-2">{assignments.map((row)=><div key={show(row.id)} className="rounded-xl border border-line p-2 text-sm"><p className="font-semibold">{show(row.title)}</p><p>Level {show(row.level)} · due {show(row.due_at)}</p><p>{show(row.instructions)}</p></div>)}</div>
        <Field className="mt-3" value={assignmentId} onChange={(e)=>setAssignmentId(e.target.value)} placeholder="Assignment UUID" aria-label="Assignment ID"/>
        <Area className="mt-2" value={answer} onChange={(e)=>setAnswer(e.target.value)} placeholder="Student answer" aria-label="Assignment answer"/>
        <Btn className="mt-2" disabled={busy || !assignmentId || !answer.trim()} onClick={()=>void run(()=>submitTeacherAssignment(assignmentId,answer),"Assignment submitted.")}>Submit assignment answer</Btn>
        {staff ? <Btn className="mt-2" tone="paper" disabled={busy || !assignmentId} onClick={()=>void run(async()=>{const result=await listAssignmentSubmissions(assignmentId);setSubmissionRows(result.submissions);},"Assignment submissions loaded.")}>Load submissions for this assignment</Btn> : null}
        {submissionRows.map((row)=><div key={show(row.id)} className="mt-2 rounded-xl border border-line p-2 text-sm"><p className="font-semibold">{show(row.student_user_id)} · {show(row.status)}</p><p>{show(row.answer_text)}</p><p>Score: {show(row.score)} · {show(row.feedback)}</p><Btn tone="ghost" onClick={()=>setReviewSubmissionId(show(row.id))}>Select for marking</Btn></div>)}
        {staff && reviewSubmissionId ? <><label className="mt-2 block text-sm">Score (0–100)<input className="mt-1 min-h-11 w-full rounded-2xl border border-line px-3" type="number" min="0" max="100" value={reviewScore} onChange={(e)=>setReviewScore(Number(e.target.value)||0)}/></label><Area className="mt-2" value={reviewFeedback} onChange={(e)=>setReviewFeedback(e.target.value)} placeholder="Teacher feedback" aria-label="Teacher feedback"/><Btn className="mt-2" disabled={busy} onClick={()=>void run(()=>reviewAssignmentSubmission({submission_id:reviewSubmissionId,score:reviewScore,feedback:reviewFeedback}),"Assignment marked.")}>Save marking</Btn></> : null}
      </Card>

      <Card>
        <h3 className="font-semibold">Parent requests and invitations</h3>
        <label className="block text-sm">Coins requested<input className="mt-1 min-h-11 w-full rounded-2xl border border-line px-3" type="number" min="1" value={coins} onChange={(e)=>setCoins(Number(e.target.value)||1)}/></label>
        <Btn className="mt-2" disabled={busy} onClick={()=>void run(()=>requestParentCoins(coins,"Coin purchase request"),"Parent coin request submitted.")}>Request coins from linked parent</Btn>
        <Field className="mt-3" value={inviteEmail} onChange={(e)=>setInviteEmail(e.target.value)} placeholder="Invitee email" aria-label="Invitee email"/>
        <label className="mt-2 block text-sm">Reward coins after successful acceptance<input className="mt-1 min-h-11 w-full rounded-2xl border border-line px-3" type="number" min="0" max="100000" value={inviteRewardCoins} onChange={(e)=>setInviteRewardCoins(Math.max(0,Math.min(100000,Number(e.target.value)||0)))}/></label>
        <Btn className="mt-2" disabled={busy || !inviteEmail.trim()} onClick={()=>void run(async()=>{await createClinicInvite({email:inviteEmail,reward_coins:inviteRewardCoins});setInviteEmail("");},"Invitation created.")}>Create invitation</Btn>
        <Field className="mt-3" value={inviteCode} onChange={(e)=>setInviteCode(e.target.value)} placeholder="Invitation code" aria-label="Invitation code"/>
        <Btn className="mt-2" disabled={busy || !inviteCode.trim()} onClick={()=>void run(()=>acceptClinicInvite(inviteCode),"Invitation accepted.")}>Accept invitation</Btn>
        <div className="mt-3 space-y-1 text-sm">{invites.map((row)=><p key={show(row.id)}>{show(row.invite_code)} · {show(row.status)}</p>)}</div>
      </Card>

      <Card>
        <h3 className="font-semibold">Messaging and notifications</h3>
        <Field className="mt-2" value={conversationTitle} onChange={(e)=>setConversationTitle(e.target.value)} placeholder="New conversation title" aria-label="Conversation title"/>
        <Field className="mt-2" value={conversationMembers} onChange={(e)=>setConversationMembers(e.target.value)} placeholder="Other member UUIDs, comma-separated" aria-label="Conversation members"/>
        <Btn className="mt-2" disabled={busy} onClick={()=>void run(async()=>{const result=await createClinicConversation({type:"direct",title:conversationTitle,member_user_ids:conversationMembers.split(",").map((x)=>x.trim()).filter(Boolean)});setConversationId(show(result.conversation.id));setConversationTitle("");setConversationMembers("");},"Conversation created.")}>Create private conversation</Btn>
        <div className="mt-2 space-y-1 text-sm">{conversations.map((row)=><button key={show(row.id)} className="block underline" onClick={()=>setConversationId(show(row.id))}>{show(row.title)||show(row.id)}</button>)}</div>
        <Field className="mt-3" value={conversationId} onChange={(e)=>setConversationId(e.target.value)} placeholder="Conversation UUID" aria-label="Conversation ID"/>
        <Area className="mt-2" value={chatText} onChange={(e)=>setChatText(e.target.value)} placeholder="Message" aria-label="Message"/>
        <Btn className="mt-2" disabled={busy || !conversationId || !chatText.trim()} onClick={()=>void run(async()=>{await sendClinicMessage(conversationId,chatText);setChatText("");},"Message sent.")}>Send message</Btn>
        <Btn className="mt-2" tone="ghost" disabled={busy || !conversationId} onClick={()=>void run(async()=>{const result=await listClinicMessages(conversationId);setChatMessages(result.messages);},"Conversation messages loaded.")}>Load messages</Btn>
        <div className="mt-2 space-y-1 text-xs">{chatMessages.map((row)=><p key={show(row.id)}>{show(row.created_at)} · {show(row.sender_user_id)}: {show(row.body)}</p>)}</div>
        {manager ? <>
          <Field className="mt-3" value={notifyIds} onChange={(e)=>setNotifyIds(e.target.value)} placeholder="Recipient user UUIDs, comma-separated" aria-label="Notification recipient IDs"/>
          <Field className="mt-2" value={notifyTitle} onChange={(e)=>setNotifyTitle(e.target.value)} placeholder="Notification title" aria-label="Notification title"/>
          <Area className="mt-2" value={notifyBody} onChange={(e)=>setNotifyBody(e.target.value)} placeholder="Notification message" aria-label="Notification message"/>
          <Btn className="mt-2" disabled={busy || !notifyIds.trim() || !notifyTitle.trim()} onClick={()=>void run(()=>queueClinicNotifications({user_ids:notifyIds.split(",").map((x)=>x.trim()),title:notifyTitle,message:notifyBody}),"Notifications queued.")}>Queue notifications</Btn>
        </> : null}
        <div className="mt-3 space-y-2">{notifications.map((row)=><div key={show(row.id)} className="rounded-xl border border-line p-2 text-sm"><p className="font-semibold">{show(row.title)}</p><p>{show(row.body)}</p>{!row.read_at?<Btn tone="ghost" onClick={()=>void run(()=>markClinicNotificationRead(show(row.id)),"Notification marked read.")}>Mark read</Btn>:<span className="text-xs text-muted">Read</span>}</div>)}</div>
      </Card>

      {financeStaff ? <Card>
        <h3 className="font-semibold">Teacher payout and commission reconciliation</h3>
        <p className="mt-1 text-xs text-muted">Records the teacher's gross share, profile tax withholding, net payout and clinic commission in the append-only finance ledger. This records reconciliation; it does not initiate a bank transfer.</p>
        <Field className="mt-2" value={payoutTeacherId} onChange={(e)=>setPayoutTeacherId(e.target.value)} placeholder="Approved teacher user UUID" aria-label="Payout teacher UUID"/>
        <label className="mt-2 block text-sm">Gross revenue (minor currency units)<input className="mt-1 min-h-11 w-full rounded-2xl border border-line px-3" type="number" min="1" value={payoutGross} onChange={(e)=>setPayoutGross(Math.max(1,Number(e.target.value)||1))}/></label>
        <label className="mt-2 block text-sm">Teacher share (%)<input className="mt-1 min-h-11 w-full rounded-2xl border border-line px-3" type="number" min="0.01" max="100" step="0.01" value={payoutPercent} onChange={(e)=>setPayoutPercent(Math.max(0.01,Math.min(100,Number(e.target.value)||0.01)))}/></label>
        <Field className="mt-2" value={payoutReference} onChange={(e)=>setPayoutReference(e.target.value)} placeholder="Unique reconciliation reference" aria-label="Payout reference"/>
        <Btn className="mt-2" disabled={busy || !payoutTeacherId || payoutGross<=0 || !payoutReference.trim()} onClick={()=>void run(async()=>{await reconcileTeacherPayout({teacher_user_id:payoutTeacherId,gross_amount_minor:payoutGross,teacher_percent:payoutPercent,reference:payoutReference});setPayoutReference("");},"Teacher payout reconciliation saved.")}>Reconcile teacher payout</Btn>
      </Card> : null}

      {financeStaff ? <Card>
        <h3 className="font-semibold">Finance ledger</h3>
        <Field className="mt-2" value={ledgerOwner} onChange={(e)=>setLedgerOwner(e.target.value)} placeholder="Owner user UUID (optional)" aria-label="Ledger owner"/>
        <label className="mt-2 block text-sm">Amount in minor units<input className="mt-1 min-h-11 w-full rounded-2xl border border-line px-3" type="number" min="1" value={ledgerAmount} onChange={(e)=>setLedgerAmount(Number(e.target.value)||1)}/></label>
        <Field className="mt-2" value={ledgerReference} onChange={(e)=>setLedgerReference(e.target.value)} placeholder="Unique ledger reference" aria-label="Ledger reference"/>
        <Btn className="mt-2" disabled={busy || !ledgerReference.trim()} onClick={()=>void run(()=>postFinanceLedgerEntry({owner_user_id:ledgerOwner||undefined,entry_type:"adjustment",category:"admin-adjustment",amount_minor:ledgerAmount,currency:"NGN",reference:ledgerReference}),"Ledger entry posted.")}>Post ledger adjustment</Btn>
        <div className="mt-3 space-y-1 text-xs">{finance.slice(0,30).map((row)=><p key={show(row.id)}>{show(row.created_at)} · {show(row.entry_type)} · {show(row.amount_minor)} {show(row.currency)} · {show(row.reference)}</p>)}</div>
      </Card> : null}

      <Card>
        <h3 className="font-semibold">Leaderboard</h3>
        <Field className="mt-2" value={board} onChange={(e)=>setBoard(e.target.value)} placeholder="Board key" aria-label="Board key"/>
        {manager?<Btn className="mt-2" tone="paper" disabled={busy} onClick={()=>void run(()=>refreshClinicLeaderboard(board),"Leaderboard refreshed.")}>Refresh leaderboard</Btn>:null}
        <div className="mt-3 space-y-1 text-sm">{leaderboard.map((row)=><p key={show(row.user_id)}>#{show(row.rank)} · {show(row.user_id)} · {show(row.score)}</p>)}</div>
      </Card>

      {manager ? <Card>
        <h3 className="font-semibold">Account suspension controls</h3>
        <Field className="mt-2" value={targetUser} onChange={(e)=>setTargetUser(e.target.value)} placeholder="Target user UUID" aria-label="Target user UUID"/>
        <Area className="mt-2" value={suspensionReason} onChange={(e)=>setSuspensionReason(e.target.value)} placeholder="Reason for suspension" aria-label="Suspension reason"/>
        <div className="mt-2 flex flex-wrap gap-2">
          <Btn tone="miss" disabled={busy || !targetUser || !suspensionReason.trim()} onClick={()=>void run(()=>suspendClinicAccount(targetUser,suspensionReason),"Account suspended.")}>Suspend account</Btn>
          <Btn tone="paper" disabled={busy || !targetUser} onClick={()=>void run(()=>restoreClinicAccount(targetUser),"Account restored.")}>Restore account</Btn>
        </div>
        <div className="mt-3 space-y-1 text-sm">{suspensions.map((row)=><p key={show(row.user_id)}>{show(row.user_id)} · {show(row.status)} · {show(row.reason)}</p>)}</div>
      </Card> : null}
    </div>
  );
}
