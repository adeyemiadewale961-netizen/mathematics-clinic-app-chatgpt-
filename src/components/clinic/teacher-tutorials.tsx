import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, CircleDollarSign, ClipboardList, Link2, Radio, Video } from "lucide-react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";

type TutorialClass = {
  id: string; title: string; topic: string; is_random_topic: boolean; academic_level: number;
  scheduled_at: string; fee_kobo: number; currency: string; payment_status: string; status: string;
  youtube_video_id: string | null; recording_url: string | null; recording_storage: string | null;
  recording_status: string; teacher_attribution?: string; created_at: string;
};
type Invite = { class_id: string; student_clinic_id: string; invite_status: string };

const levelLabel = (level: number) => level === 1 ? "Primary School" : level === 2 ? "JSS 1–3" : "SS 1–3";

export function TeacherTutorialsScreen() {
  const me = useClinic((state) => state.me());
  const [tab, setTab] = useState<"schedule" | "classes" | "recordings" | "guide">("schedule");
  const [teacher, setTeacher] = useState<{ clinicId: string; fullName: string; level: number } | null>(null);
  const [feeKobo, setFeeKobo] = useState(100000);
  const [enabled, setEnabled] = useState(false);
  const [classes, setClasses] = useState<TutorialClass[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [randomTopic, setRandomTopic] = useState(false);
  const [scheduledAt, setScheduledAt] = useState("");
  const [ownershipAgreed, setOwnershipAgreed] = useState(false);
  const [studentIds, setStudentIds] = useState("");
  const [selectedClass, setSelectedClass] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const invoke = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    if (!supabase) throw new Error("Secure Mathematics Clinic connection is unavailable.");
    const { data, error } = await supabase.functions.invoke("teacher-tutorials", { body: { action, ...extra } });
    if (error || !data?.ok) throw new Error(data?.error || "The My Tutorials service could not complete the request.");
    return data;
  }, []);

  const refresh = useCallback(async () => {
    const [portal, list] = await Promise.all([invoke("portal"), invoke("list_classes")]);
    setTeacher(portal.teacher);
    setEnabled(Boolean(portal.settings?.enabled));
    setFeeKobo(Number(portal.settings?.base_fee_kobo ?? 100000));
    setClasses(list.classes ?? []);
    setInvites(list.invites ?? []);
  }, [invoke]);

  useEffect(() => {
    if (me?.role !== "teacher") return;
    void refresh().catch((error) => setMessage(error instanceof Error ? error.message : "My Tutorials could not load."));
  }, [me?.id, me?.role, refresh]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const classId = params.get("class_id");
    if (params.get("teacher_tutorial_payment") !== "1" || !classId) return;
    setBusy(true);
    void invoke("verify_payment", { class_id: classId }).then(() => {
      setMessage("Payment verified. Your class is now scheduled. Add your students below.");
      setSelectedClass(classId);
      setTab("classes");
      return refresh();
    }).catch((error) => setMessage(error instanceof Error ? error.message : "Payment verification is pending."))
      .finally(() => {
        setBusy(false);
        params.delete("teacher_tutorial_payment"); params.delete("class_id");
        const query = params.toString();
        window.history.replaceState({}, "", window.location.pathname + (query ? "?" + query : "") + window.location.hash);
      });
  }, [invoke, refresh]);

  const invitedByClass = useMemo(() => {
    const result: Record<string, Invite[]> = {};
    for (const invite of invites) (result[invite.class_id] ??= []).push(invite);
    return result;
  }, [invites]);

  if (!me || me.role !== "teacher") return null;

  const createClass = async () => {
    setBusy(true); setMessage("");
    try {
      const result = await invoke("create_class", {
        title, topic, is_random_topic: randomTopic, academic_level: teacher?.level,
        scheduled_at: new Date(scheduledAt).toISOString(), ownership_agreed: ownershipAgreed,
      });
      window.location.assign(result.authorization_url);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not start class scheduling.");
      setBusy(false);
    }
  };

  const addStudents = async () => {
    setBusy(true); setMessage("");
    try {
      const ids = studentIds.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
      const result = await invoke("add_students", { class_id: selectedClass, student_identifiers: ids });
      setMessage(result.invited_count + " student(s) invited successfully.");
      setStudentIds("");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not invite students.");
    } finally { setBusy(false); }
  };

  const money = "₦" + (feeKobo / 100).toLocaleString("en-NG");
  const dateValue = (value: string) => new Date(value).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" });

  return <div className="space-y-3">
    <div className="flex items-center gap-2"><Video className="size-6 text-clinic"/><div><h2 className="font-display text-3xl text-navy">My Tutorials</h2><p className="text-xs text-muted">Organise and manage your own Mathematics Clinic classes.</p></div></div>
    <div className="grid grid-cols-4 gap-1 rounded-xl bg-mist p-1">
      {(["schedule","classes","recordings","guide"] as const).map((key) => <button key={key} type="button" onClick={() => setTab(key)} className={`rounded-lg px-1 py-2 text-xs font-semibold ${tab===key?"bg-card text-clinic shadow-sm":"text-muted"}`}>{key==="schedule"?"Schedule":key==="classes"?"My Classes":key==="recordings"?"Recordings":"Guide"}</button>)}
    </div>
    {tab === "schedule" ? <Card>
      <p className="font-semibold">Schedule a tutorial class</p>
      <p className="mt-1 text-sm text-muted">The class fee is paid by you to Mathematics Clinic before the class is confirmed. The fee is per class, not per student.</p>
      {!enabled ? <p className="mt-3 rounded-xl bg-mist p-3 text-sm">Teacher-organised tutorials are currently turned off by the Director.</p> : !teacher ? <p className="mt-3 text-sm text-muted">Checking your teacher approval and teaching level…</p> : <>
        <p className="mt-3 rounded-xl bg-mist p-3 text-sm">Your approved level: <strong>{levelLabel(teacher.level)}</strong>. You can only schedule classes at this level.</p>
        <label className="mt-3 block text-sm font-semibold">Class title<Field className="mt-1" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Evening Algebra Revision"/></label>
        <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={randomTopic} onChange={(event) => setRandomTopic(event.target.checked)}/> Random Topic</label>
        {!randomTopic ? <label className="mt-2 block text-sm font-semibold">Topic to teach<Field className="mt-1" value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="Select or enter your approved topic"/></label> : <p className="mt-2 text-xs text-muted">The app will label this session as Random Topic. You must still teach within your approved level and competence.</p>}
        <label className="mt-3 block text-sm font-semibold">Date and time<Field className="mt-1" type="datetime-local" value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)}/></label>
        <div className="mt-3 rounded-xl border border-clinic/30 p-3"><div className="flex items-center justify-between"><span className="text-sm font-semibold">Mathematics Clinic platform fee</span><strong className="text-lg">{money}</strong></div><p className="mt-1 text-xs text-muted">Flat fee for now, whether you invite 1, 10, 20 or more students. The Director may introduce group pricing later.</p></div>
        <label className="mt-3 flex items-start gap-2 text-xs text-muted"><input className="mt-0.5" type="checkbox" checked={ownershipAgreed} onChange={(event) => setOwnershipAgreed(event.target.checked)}/><span>I agree that Mathematics Clinic has access to and ownership rights over the class recording and may store, review, publish, distribute, manage and remove it. I will not remove the mandatory teacher name and MCT Clinic ID attribution.</span></label>
        <Btn className="mt-3 w-full" disabled={busy || !enabled || !teacher || title.trim().length<3 || (!randomTopic && topic.trim().length<2) || !scheduledAt || !ownershipAgreed} onClick={() => void createClass()}><CircleDollarSign className="size-4"/>Pay {money} and schedule class</Btn>
      </>}
    </Card> : null}
    {tab === "classes" ? <Card>
      <div className="flex items-center gap-2"><CalendarDays className="size-4"/><p className="font-semibold">My scheduled classes</p></div>
      {classes.length ? classes.map((item) => <div key={item.id} className="mt-3 rounded-xl border border-line p-3">
        <div className="flex items-start justify-between gap-2"><div><p className="font-semibold">{item.title}</p><p className="text-xs text-muted">{item.topic} · {levelLabel(item.academic_level)}</p><p className="mt-1 text-xs text-muted">{dateValue(item.scheduled_at)}</p></div><span className="rounded-full bg-mist px-2 py-1 text-[10px] font-semibold">{item.payment_status==="paid"?item.status:item.payment_status}</span></div>
        <p className="mt-2 text-xs text-muted">{(invitedByClass[item.id]??[]).length} invited student(s) · {item.currency==="NGN"?"₦"+(item.fee_kobo/100).toLocaleString("en-NG"):""}</p>
        {item.payment_status==="paid" && item.status==="scheduled" ? <Btn className="mt-2 w-full" tone="paper" onClick={() => setSelectedClass(item.id)}>Add or invite students</Btn> : item.payment_status==="awaiting_payment" ? <Btn className="mt-2 w-full" tone="paper" disabled={busy} onClick={() => void invoke("verify_payment",{class_id:item.id}).then(()=>refresh()).then(()=>setMessage("Payment checked.")).catch((error)=>setMessage(error.message))}>Verify payment</Btn> : null}
      </div>) : <p className="mt-2 text-sm text-muted">Your classes will appear here after scheduling.</p>}
      {selectedClass ? <div className="mt-4 border-t border-line pt-3"><p className="font-semibold">Invite students to this class</p><p className="mt-1 text-xs text-muted">Enter student MCS Clinic IDs or registered phone numbers, separated by commas or new lines. Each entry must match exactly one active student account.</p><Area className="mt-2" rows={4} value={studentIds} onChange={(event) => setStudentIds(event.target.value)} placeholder={"MCS001, MCS002\\nMCS003"}/><Btn className="mt-2 w-full" disabled={busy || !studentIds.trim()} onClick={() => void addStudents()}>Invite students</Btn></div> : null}
    </Card> : null}
    {tab === "recordings" ? <Card>
      <div className="flex items-center gap-2"><Link2 className="size-4"/><p className="font-semibold">My tutorial recordings</p></div>
      {classes.filter((item) => item.recording_url || item.youtube_video_id).length ? classes.filter((item) => item.recording_url || item.youtube_video_id).map((item) => <div key={item.id} className="mt-3 rounded-xl border border-line p-3"><p className="font-semibold">{item.title}</p><p className="text-xs text-muted">{item.teacher_attribution ?? "Mathematics Clinic teacher tutorial"}</p><a className="mt-2 inline-block text-sm font-semibold text-clinic underline" href={item.recording_url || "https://www.youtube.com/watch?v="+item.youtube_video_id} target="_blank" rel="noreferrer">Open recording</a></div>) : <p className="mt-2 text-sm text-muted">Completed class recordings will appear here when the live-stream and publishing connection is enabled.</p>}
    </Card> : null}
    {tab === "guide" ? <Card>
      <p className="font-semibold">Teacher guide — Lessons, solving questions and tutoring</p>
      <div className="mt-2 space-y-3 text-sm leading-relaxed">
        <section><p className="font-semibold">1. Solve to Earn</p><p className="text-muted">You may opt in to solve student-submitted questions and assignments, subject to qualification checks, Director approval and the Clinic's review process. Do not promise a solution or contact a child outside approved Clinic channels.</p></section>
        <section><p className="font-semibold">2. Private online tutoring</p><p className="text-muted">Parents can request online lessons for a student. The Clinic handles the booking and teacher allocation process. Home tutoring is currently switched off and cannot be booked.</p></section>
        <section><p className="font-semibold">3. My Tutorials — classes you organise</p><p className="text-muted">You can organise your own one-to-one or group online tutorial for students you mentor or other registered students. You may invite students by their MCS Clinic IDs. Your approved teaching level is compulsory. Choose a topic you are competent to teach or choose Random Topic. The current topic field accepts the topic name; the curriculum-linked topic picker is a later integration.</p></section>
        <section><p className="font-semibold">4. ₦1,000 platform fee</p><p className="text-muted">For now, you pay ₦1,000 once for each scheduled class, whether you invite one student or a large group. The fee is not charged per student. Future group-size pricing may be introduced by the Director. Do not schedule a class before the Paystack payment is verified.</p></section>
        <section><p className="font-semibold">5. Your students and your own charges</p><p className="text-muted">You may invite mentees or any active student whose Clinic ID you know. Any separate fee you agree directly with a student or their parent is your own arrangement; it is not collected or guaranteed by Mathematics Clinic. Always obtain parent/guardian permission before teaching a minor.</p></section>
        <section><p className="font-semibold">6. Live classroom controls</p><p className="text-muted">When the live classroom is released, students will join with cameras off and a microphone for participation; the teacher will have the teaching and presentation controls. This two-way live classroom is not active yet. The teacher is responsible for the lesson, presentation, class conduct and safeguarding. Do not display private student information during a broadcast.</p></section>
        <section><p className="font-semibold">7. Recordings, YouTube and attribution</p><p className="text-muted">Mathematics Clinic must be able to access, review, store and manage class recordings. When the YouTube teacher-tutorial collection is connected, published teacher tutorials will use it and a caption generated by the app. The teacher's full name and MCT Clinic ID must appear in the title/description and cannot be removed. The Director controls publication and external sharing. You may share a recording link externally or to the Teachers Association or Students Awards page only when that destination is enabled by the Director.</p></section>
        <section><p className="font-semibold">8. Quality and child safety</p><p className="text-muted">Use a lapel microphone, a stable tripod/phone holder, good lighting and a clean notebook or whiteboard. Never hold the phone while teaching. Keep your reference details current, teach only within your approved level and subject strengths, and report safeguarding concerns immediately.</p></section>
      </div>
    </Card> : null}
    {message ? <p role="status" className="rounded-xl bg-mist p-3 text-sm">{message}</p> : null}
    <Btn tone="ghost" disabled={busy} onClick={() => void refresh().catch((error)=>setMessage(error.message))}><ClipboardList className="size-4"/>Refresh My Tutorials</Btn>
    <p className="text-[11px] text-muted">Live video, student microphone audio, YouTube publishing and Google Drive fallback are shown as forthcoming until their secure streaming and recording services are connected and tested.</p>
  </div>;
}
