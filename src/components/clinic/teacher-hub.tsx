import { useCallback, useEffect, useState } from "react";
import { Users, Bell, Check, X, Send, ClipboardList, RefreshCw, CalendarDays } from "lucide-react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { useClinic } from "@/lib/clinic/store";
import { supabase } from "@/lib/auth/supabase-client";
import { AdviceRequestMenu } from "@/components/clinic/student-advice";
import { StudentAccountCreator } from "@/components/clinic/student-account-creator";
import { TeacherDemoSubmission, TeacherExamReviewDesk } from "@/components/clinic/teacher-demo-verification";

type LinkRequest = { id: string; other_name: string; other_clinic_id: string; can_accept: boolean; created_at: string };
type Member = { id: string; clinic_id: string; full_name: string; academic_level: number | null; linked_at: string };
type Task = { id: string; title: string; instructions: string; created_at: string; completed_at: string | null; other_name: string };
type TeacherProfile = { status: string; solve_difficult_questions_opt_in: boolean; lapel_microphone_owned: boolean; lapel_microphone_verified_at: string | null; highest_degree: string; teacher_type: string; course_of_study: string; teaches_mathematics: boolean };

export function TeacherHub() {
  const me = useClinic((state) => state.me());
  const setTab = useClinic((state) => state.setTab);
  const teacher = me?.role === "teacher";
  const [clinicId, setClinicId] = useState("");
  const [selected, setSelected] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [title, setTitle] = useState("");
  const [instructions, setInstructions] = useState("");
  const [requests, setRequests] = useState<LinkRequest[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [teacherProfile, setTeacherProfile] = useState<TeacherProfile | null>(null);
  const [ownsMicrophone, setOwnsMicrophone] = useState(false);
  const [microphoneNote, setMicrophoneNote] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [capacityInfo, setCapacityInfo] = useState<{rank:number;completed_competitions:number;credentials_submitted:boolean;application_status:string;active_mentees:number;capacity:number;requests:Array<{id:string;requested_capacity:number;amount_ngn:number;payment_status:string;status:string}>}|null>(null);
  const [requestedCapacity, setRequestedCapacity] = useState("30");

  const invoke = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    if (!supabase) throw new Error("Secure connection unavailable.");
    const { data, error } = await supabase.functions.invoke("clinic-mentor-links", { body: { action, ...extra } });
    if (error || !data?.ok) { let detail=data?.error; try { if(!detail && error && "context" in error){const response=(error as {context?:Response}).context;if(response){const body=await response.clone().json().catch(()=>null);detail=body?.error||body?.message;}} } catch { /* The response body may not be JSON; use the safe fallback message. */ } throw new Error(detail || "We could not reach the teacher-link service. Check your connection and try Refresh again."); }
    return data;
  }, []);

  const refresh = useCallback(async () => {
    if (!me) return;
    try {
      const setting = await invoke("relationship_settings");
      const on = Boolean(setting.settings?.teacher_links_enabled);
      setEnabled(on);
      if (teacher) setTeacherProfile(null);
      if (!on) { setRequests([]); setMembers([]); setTasks([]); setMessage("Teacher–student mentoring has been turned off by the Director."); return; }
      const [requestResult, memberResult, taskResult, capacityResult] = await Promise.all([
        invoke("list_link_requests"),
        invoke(teacher ? "list_mentees" : "list_mentors"),
        invoke("list_tasks"),
        teacher ? invoke("capacity_status") : Promise.resolve(null),
      ]);
      if (capacityResult) setCapacityInfo(capacityResult);
      setRequests(requestResult.requests ?? []);
      const list = (teacher ? memberResult.mentees : memberResult.mentors) ?? [];
      setMembers(list);
      setSelected((current) => current && list.some((item: Member) => item.clinic_id === current) ? current : list[0]?.clinic_id ?? "");
      setTasks(taskResult.tasks ?? []);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Your mentoring area could not be loaded.");
    }
  }, [me?.id, teacher, invoke]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 20000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true); setMessage("");
    try { await action(); await refresh(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "The request could not be completed."); }
    finally { setBusy(false); }
  };

  const openTTT = (studentClinicId: string) => {
    try { localStorage.setItem("mc-ttt-open-child-clinic", studentClinicId); } catch { /* The TTT selector remains available. */ }
    setTab("ttt");
  };

  if (!me || (!teacher && me.role !== "student")) return null;
  const selectedStudent = members.find((member) => member.clinic_id === selected);
  const visibleMembers = members.filter((member) => (member.full_name + " " + member.clinic_id).toLowerCase().includes(memberSearch.trim().toLowerCase()));

  return <div className="space-y-3">
    <AdviceRequestMenu />
    {teacher ? <><TeacherDemoSubmission/><TeacherExamReviewDesk/></> : null}
    <div className="flex items-center gap-2"><Users className="size-6 text-clinic"/><div><h2 className="font-display text-3xl text-navy">{teacher ? "Students / Mentees" : "Teachers / Mentors"}</h2><p className="text-xs text-muted">{teacher ? "Connect with students who have confirmed you as their mentor." : "Connect with teachers who can guide and support your learning."}</p></div></div>{teacher?<StudentAccountCreator/>:null}
    {teacher && capacityInfo ? <Card>
      <div className="flex items-center justify-between gap-2"><p className="font-semibold">Teacher Rank {capacityInfo.rank}</p><span className="text-sm font-bold">{capacityInfo.active_mentees} / {capacityInfo.capacity}</span></div>
      <p className="mt-1 text-xs text-muted">You currently have {capacityInfo.capacity} mentorship places: 2 starting places plus {capacityInfo.completed_competitions} completed competition(s). Each completed competition earns one additional student place. Your current rank is Rank {capacityInfo.rank}.</p>
      <label className="mt-3 block text-sm font-semibold">Request a higher mentorship limit<Field className="mt-1" type="number" min={capacityInfo.capacity+1} max="10000" value={requestedCapacity} onChange={e=>setRequestedCapacity(e.target.value)}/></label>
      <Btn className="mt-2 w-full" disabled={busy||Number(requestedCapacity)<=capacityInfo.capacity||Number(requestedCapacity)>10000} onClick={()=>void run(async()=>{const result=await invoke("request_capacity_expansion",{requested_capacity:Number(requestedCapacity)});setMessage(result.message||"Capacity request saved.");})}>Request a Director-approved capacity increase</Btn>
      {capacityInfo.requests?.slice(0,3).map(r=><p key={r.id} className="mt-2 text-xs text-muted">Requested limit {r.requested_capacity} · payment {r.payment_status} · approval {r.status}</p>)}
    </Card>:null}
    {!enabled ? <Card><p className="font-semibold">Mentoring connections are currently disabled</p><p className="mt-1 text-sm text-muted">The Director can turn teacher–student connections back on. Your existing records are preserved.</p></Card> : <>
      <Card>
        <p className="font-semibold">{teacher ? "Connect a student" : "Request a teacher as your mentor"}</p>
        <p className="mt-1 text-xs text-muted">Enter the other person's Clinic ID. The other person can accept or decline it. A link becomes active after both accounts confirm.</p>
        <label className="mt-3 block text-sm font-semibold">{teacher ? "Student Clinic ID" : "Teacher Clinic ID"}</label>
        <Field className="mt-1" value={clinicId} onChange={(event) => setClinicId(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,20))} placeholder={teacher ? "MCS1234" : "MCT1234"}/>
        <Btn className="mt-2 w-full" disabled={busy || !clinicId.trim()} onClick={() => void run(async () => {
          const result = await invoke("request_link", { other_clinic_id: clinicId.trim() });
          setClinicId("");
          setMessage(result.message || "Request sent. The other account must confirm.");
        })}><Send className="size-4"/>Send connection request</Btn>
      </Card>
      <Card>
        <div className="flex items-center gap-2 font-semibold"><Bell className="size-4"/>Pending requests</div>
        {requests.length ? requests.map((request) => <div key={request.id} className="mt-3 rounded-xl border border-line p-3">
          <p className="font-semibold">{request.other_name} · {request.other_clinic_id}</p>
          <p className="mt-1 text-xs text-muted">Request received/sent {new Date(request.created_at).toLocaleString()}</p>
          {request.can_accept ? <div className="mt-2 flex gap-2">
            <Btn disabled={busy} onClick={() => void run(async () => { await invoke("accept_link_request", { request_id: request.id }); setMessage("Teacher and student are now connected."); })}><Check className="size-4"/>Accept</Btn>
            <Btn tone="paper" disabled={busy} onClick={() => void run(async () => { await invoke("decline_link_request", { request_id: request.id }); })}><X className="size-4"/>Decline</Btn>
          </div> : <p className="mt-2 text-xs text-clinic">Waiting for the other account to confirm.</p>}
        </div>) : <p className="mt-2 text-sm text-muted">No pending requests.</p>}
      </Card>
      <Card>
        <div className="flex items-center justify-between gap-2"><p className="font-semibold">{teacher ? "My mentees" : "My teachers / mentors"}</p><span className="text-xs text-muted">{members.length} connected</span></div>
        {members.length ? <Field className="mt-2" value={memberSearch} onChange={(event)=>setMemberSearch(event.target.value)} placeholder="Search by student name or Clinic ID"/> : null}
        {members.length ? visibleMembers.map((member) => <div key={member.clinic_id} className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3">
          <div className="min-w-0"><p className="font-semibold">{member.full_name}</p><p className="text-xs text-muted">{member.clinic_id}{member.academic_level ? " · Level " + member.academic_level : ""}</p></div>
          {teacher ? <Btn className="min-h-9 px-3 text-xs" disabled={busy} onClick={() => openTTT(member.clinic_id)}><CalendarDays className="size-4"/>Manage TTT</Btn> : null}
        </div>) : <p className="mt-2 text-sm text-muted">{teacher ? "No students have confirmed a mentoring link yet." : "No teacher has been linked yet."}</p>}
        {members.length > 0 && visibleMembers.length === 0 ? <p className="mt-2 text-sm text-muted">No connected accounts match that search.</p> : null}
      </Card>
      {teacher ? <Card>
        <p className="font-semibold">Send a task or TTT instruction</p>
        <label className="mt-2 block text-sm">Student</label>
        <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={selected} onChange={(event) => setSelected(event.target.value)}><option value="">Choose a linked mentee</option>{members.map((member) => <option key={member.clinic_id} value={member.clinic_id}>{member.full_name} · {member.clinic_id}</option>)}</select>
        <label className="mt-2 block text-sm">Task title</label><Field className="mt-1" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Today's mathematics practice"/>
        <label className="mt-2 block text-sm">Instructions</label><Area className="mt-1" rows={3} value={instructions} onChange={(event) => setInstructions(event.target.value)} placeholder="Describe what the student should do. For timetable changes, use Manage TTT to set the exact time, task and target."/>
        <Btn className="mt-2 w-full" disabled={busy || !selected || title.trim().length < 2} onClick={() => void run(async () => { await invoke("create_task", { student_clinic_id: selected, title, instructions }); setTitle(""); setInstructions(""); setMessage("Task sent to the student's Teachers/Mentors area."); })}><Send className="size-4"/>Send task to mentee</Btn>
        {selectedStudent ? <p className="mt-2 text-xs text-muted">Selected: {selectedStudent.full_name} · {selectedStudent.clinic_id}</p> : null}
      </Card> : null}
      <Card>
        <div className="flex items-center gap-2 font-semibold"><ClipboardList className="size-4"/>{teacher ? "Tasks sent to mentees" : "Tasks from your teachers"}</div>
        {tasks.length ? tasks.map((task) => <div key={task.id} className="mt-2 rounded-xl border border-line p-3">
          <p className="font-semibold">{task.title}</p><p className="text-xs text-muted">{task.other_name} · {new Date(task.created_at).toLocaleString()}</p>
          {task.instructions ? <p className="mt-2 whitespace-pre-wrap text-sm">{task.instructions}</p> : null}
          <p className="mt-2 text-xs font-semibold">{task.completed_at ? "Completed" : "Pending"}</p>
          {!teacher && !task.completed_at ? <Btn className="mt-2" disabled={busy} onClick={() => void run(async () => { const result = await invoke("complete_task", { task_id: task.id }); setMessage(result.message || "Task completed."); })}><Check className="size-4"/>Mark completed</Btn> : null}
        </div>) : <p className="mt-2 text-sm text-muted">No mentoring tasks yet.</p>}
      </Card>
    </>}
    {message ? <p role="status" className="rounded-xl bg-mist p-3 text-sm">{message}</p> : null}
    <Btn tone="ghost" disabled={busy} onClick={() => void refresh()}><RefreshCw className="size-4"/>Refresh mentoring area</Btn>
  </div>;
}
