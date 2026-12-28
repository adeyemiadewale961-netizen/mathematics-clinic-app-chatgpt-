import { useCallback, useEffect, useState } from "react";
import { FileText, GraduationCap, RefreshCw, UploadCloud } from "lucide-react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";

type Profile = {
  state_of_residence?: string; years_experience?: number; subjects?: string[]; qualification?: string;
  highest_degree?: string; course_of_study?: string; teacher_type?: string; biography?: string;
  strength_topics?: string[]; weak_topics?: string[]; requested_teaching_level?: number;
  approved_teaching_level?: number | null; reference_id?: string; teaches_mathematics?: boolean;
  solve_difficult_questions_opt_in?: boolean; lapel_microphone_owned?: boolean; status?: string;
  cv_document_path?: string | null; supporting_document_paths?: string[]; demo_assignment_status?: string; demo_drive_folder_id?: string | null; demo_youtube_destination?: string | null; demo_assigned_at?: string | null; application_checklist?: { gear_checklist?: Record<string, boolean> };
};
type Document = { id: string; document_type: string; original_filename: string; review_status: string; uploaded_at: string };

const splitList = (value: string) => value.split(/[,;\n]+/).map((item) => item.trim()).filter(Boolean);

export function TeacherApplicationScreen() {
  const me = useClinic((state) => state.me());
  const [profile, setProfile] = useState<Profile | null>(null);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [stateOfResidence, setStateOfResidence] = useState("");
  const [yearsExperience, setYearsExperience] = useState("0");
  const [subjects, setSubjects] = useState("Mathematics");
  const [requestedLevel, setRequestedLevel] = useState("1");
  const [qualification, setQualification] = useState("");
  const [highestDegree, setHighestDegree] = useState("");
  const [courseOfStudy, setCourseOfStudy] = useState("");
  const [teacherType, setTeacherType] = useState("Mathematics Teacher");
  const [biography, setBiography] = useState("");
  const [strengthTopics, setStrengthTopics] = useState("");
  const [weakTopics, setWeakTopics] = useState("");
  const [emailContact, setEmailContact] = useState("");
  const [teachesMathematics, setTeachesMathematics] = useState(true);
  const [solveToEarn, setSolveToEarn] = useState(false);
  const [lapelMic, setLapelMic] = useState(false);
  const [gearChecklist, setGearChecklist] = useState({ smartphone_or_computer: false, stable_internet: false, camera: false, headset_or_earphones: false, quiet_teaching_space: false });
  const [cvFile, setCvFile] = useState<File | null>(null);
  const [supportingFile, setSupportingFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const invoke = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    if (!supabase) throw new Error("Secure Mathematics Clinic connection is unavailable.");
    const { data, error } = await supabase.functions.invoke("teacher-application", { body: { action, ...extra } });
    if (error || !data?.ok) throw new Error(data?.error || "Teacher application request failed.");
    return data;
  }, []);

  const refresh = useCallback(async () => {
    const result = await invoke("get_my_application");
    const value = result.profile as Profile | null;
    setProfile(value);
    setDocuments(result.documents ?? []);
    if (!value) return;
    setStateOfResidence(value.state_of_residence ?? "");
    setYearsExperience(String(value.years_experience ?? 0));
    setSubjects((value.subjects ?? []).join(", "));
    setRequestedLevel(String(value.requested_teaching_level ?? 1));
    setQualification(value.qualification ?? "");
    setHighestDegree(value.highest_degree ?? "");
    setCourseOfStudy(value.course_of_study ?? "");
    setTeacherType(value.teacher_type ?? "Mathematics Teacher");
    setBiography(value.biography ?? "");
    setStrengthTopics((value.strength_topics ?? []).join(", "));
    setWeakTopics((value.weak_topics ?? []).join(", "));
    setTeachesMathematics(Boolean(value.teaches_mathematics));
    setSolveToEarn(Boolean(value.solve_difficult_questions_opt_in));
    setLapelMic(Boolean(value.lapel_microphone_owned));
    setGearChecklist({ smartphone_or_computer: Boolean(value.application_checklist?.gear_checklist?.smartphone_or_computer), stable_internet: Boolean(value.application_checklist?.gear_checklist?.stable_internet), camera: Boolean(value.application_checklist?.gear_checklist?.camera), headset_or_earphones: Boolean(value.application_checklist?.gear_checklist?.headset_or_earphones), quiet_teaching_space: Boolean(value.application_checklist?.gear_checklist?.quiet_teaching_space) });
  }, [invoke]);

  useEffect(() => {
    if (me?.role !== "teacher") return;
    void refresh().catch((error) => setMessage(error instanceof Error ? error.message : "Application could not load."));
  }, [me?.id, me?.role, refresh]);

  const save = async () => {
    setBusy(true); setMessage("");
    try {
      const result = await invoke("submit", {
        state_of_residence: stateOfResidence, years_experience: Number(yearsExperience),
        subjects: splitList(subjects), requested_teaching_level: Number(requestedLevel),
        qualification, highest_degree: highestDegree, course_of_study: courseOfStudy,
        teacher_type: teacherType, biography, strength_topics: splitList(strengthTopics),
        weak_topics: splitList(weakTopics), email_contact: emailContact,
        teaches_mathematics: teachesMathematics, solve_difficult_questions_opt_in: solveToEarn,
        lapel_microphone_owned: lapelMic, gear_checklist: gearChecklist,
      });
      setMessage("Application profile saved. Reference: " + result.reference_id + ". Your requested level is not approved until the Director reviews it.");
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Application could not be saved."); }
    finally { setBusy(false); }
  };

  const upload = async (kind: "cv" | "supporting") => {
    const file = kind === "cv" ? cvFile : supportingFile;
    if (!file || !supabase) return;
    setBusy(true); setMessage("");
    try {
      const form = new FormData();
      form.append("action", "upload_teacher_application_document");
      form.append("document_type", kind);
      form.append("file", file);
      const { data, error } = await supabase.functions.invoke("clinic-drive-media", { body: form });
      if (error || !data?.ok) throw new Error(data?.error || "Google Drive upload failed.");
      if (kind === "cv") setCvFile(null); else setSupportingFile(null);
      setMessage((kind === "cv" ? "CV" : "Supporting document") + " uploaded securely to the Mathematics Clinic Google Drive.");
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Document upload failed."); }
    finally { setBusy(false); }
  };

  if (me?.role !== "teacher") return null;
  const levelLabel = (value?: number | null) => value === 1 ? "Primary School" : value === 2 ? "JSS 1–3" : value === 3 ? "SS 1–3" : "Not assigned";

  return <div className="space-y-3">
    <Card>
      <div className="flex items-center gap-2"><GraduationCap className="size-5 text-clinic"/><p className="font-semibold">Teacher identity and public profile photo</p></div>
      <p className="mt-2 text-sm font-semibold text-slate-900">A clear face photo is compulsory for every teacher.</p>
      <p className="mt-1 text-xs leading-5 text-muted">Your Mathematics Clinic profile picture and real name will appear on your public tutorial links. Applications and tutorial scheduling are blocked until your photo has been uploaded in Profile.</p>
    </Card>

    <div className="flex items-center gap-2"><GraduationCap className="size-6 text-clinic"/><div><h2 className="font-display text-2xl text-navy">Teacher application and verification</h2><p className="text-xs text-muted">Complete your teaching profile for Director review.</p></div></div>
    {profile ? <Card><div className="flex items-center justify-between gap-2"><div><p className="text-sm font-semibold">Application status: {profile.status ?? "pending"}</p><p className="text-xs text-muted">Reference: {profile.reference_id ?? "Pending"}</p></div><span className="rounded-full bg-mist px-3 py-1 text-xs font-semibold">Approved level: {levelLabel(profile.approved_teaching_level)}</span></div></Card> : null}
    {profile?.demo_assignment_status === "assigned" ? <Card>
      <p className="font-semibold">Director demo assignment</p>
      <p className="mt-1 text-xs text-muted">Your private demo folder and publishing destination have been assigned.</p>
      {profile.demo_drive_folder_id ? <a className="mt-2 inline-block text-sm font-semibold text-clinic underline" href={`https://drive.google.com/drive/folders/${profile.demo_drive_folder_id}`} target="_blank" rel="noreferrer">Open your private demo folder</a> : null}
      {profile.demo_youtube_destination ? <p className="mt-2 text-xs">YouTube destination: <a className="font-semibold text-clinic underline" href={profile.demo_youtube_destination} target="_blank" rel="noreferrer">{profile.demo_youtube_destination}</a></p> : null}
    </Card> : null}
    <Card>
      <p className="font-semibold">Personal and professional details</p>
      <label className="mt-3 block text-sm font-semibold">State of residence<Field className="mt-1" value={stateOfResidence} onChange={(event) => setStateOfResidence(event.target.value)} placeholder="e.g. Rivers State"/></label>
      <label className="mt-3 block text-sm font-semibold">Years of teaching experience<Field className="mt-1" type="number" min="0" max="80" value={yearsExperience} onChange={(event) => setYearsExperience(event.target.value)}/></label>
      <label className="mt-3 block text-sm font-semibold">Subjects you can teach<Field className="mt-1" value={subjects} onChange={(event) => setSubjects(event.target.value)} placeholder="Mathematics, Further Mathematics"/></label>
      <label className="mt-3 block text-sm font-semibold">Request exactly one teaching level<select className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm" value={requestedLevel} onChange={(event) => setRequestedLevel(event.target.value)}><option value="1">Primary School</option><option value="2">JSS 1–3</option><option value="3">SS 1–3</option></select><span className="mt-1 block text-[11px] font-normal text-muted">This is your requested level. Only the Director can approve the level.</span></label>
      <label className="mt-3 block text-sm font-semibold">Highest qualification<Field className="mt-1" value={highestDegree} onChange={(event) => setHighestDegree(event.target.value)} placeholder="e.g. B.Ed, B.Sc, NCE"/></label>
      <label className="mt-3 block text-sm font-semibold">Course of study<Field className="mt-1" value={courseOfStudy} onChange={(event) => setCourseOfStudy(event.target.value)} placeholder="e.g. Mathematics Education"/></label>
      <label className="mt-3 block text-sm font-semibold">Qualification details<Area className="mt-1" rows={3} value={qualification} onChange={(event) => setQualification(event.target.value)} placeholder="Institutions, certificates, professional qualifications and relevant training."/></label>
      <label className="mt-3 block text-sm font-semibold">Teacher type<Field className="mt-1" value={teacherType} onChange={(event) => setTeacherType(event.target.value)} placeholder="e.g. Graduate Teacher"/></label>
      <label className="mt-3 block text-sm font-semibold">Teaching biography<Area className="mt-1" rows={4} value={biography} onChange={(event) => setBiography(event.target.value)} placeholder="Describe your teaching approach, experience and classroom strengths."/></label>
      <label className="mt-3 block text-sm font-semibold">Topics you are strongest in<Area className="mt-1" rows={2} value={strengthTopics} onChange={(event) => setStrengthTopics(event.target.value)} placeholder="Algebra, Geometry, Statistics"/></label>
      <label className="mt-3 block text-sm font-semibold">Topics you need support with<Area className="mt-1" rows={2} value={weakTopics} onChange={(event) => setWeakTopics(event.target.value)} placeholder="List topics where you would like more training."/></label>
      <label className="mt-3 block text-sm font-semibold">Contact email<Field className="mt-1" type="email" value={emailContact} onChange={(event) => setEmailContact(event.target.value)} placeholder="Optional contact email"/></label>
      <div className="mt-3 space-y-2 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={teachesMathematics} onChange={(event) => setTeachesMathematics(event.target.checked)}/> I teach Mathematics.</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={solveToEarn} onChange={(event) => setSolveToEarn(event.target.checked)}/> I opt in to Solve to Earn question-solving opportunities.</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={lapelMic} onChange={(event) => setLapelMic(event.target.checked)}/> I own a lapel microphone (subject to verification).</label>
      </div>
      <div className="mt-3 rounded-xl border border-line p-3">
        <p className="text-sm font-semibold">Online teaching equipment and environment</p>
        <p className="mt-1 text-[11px] text-muted">Tick what you currently have. This helps the Director assess readiness; it does not replace a practical demonstration.</p>
        {([{key:"smartphone_or_computer",label:"A smartphone, tablet or computer for teaching"},{key:"stable_internet",label:"Stable internet connection"},{key:"camera",label:"Working camera for live lessons"},{key:"headset_or_earphones",label:"Headset or earphones for clear audio"},{key:"quiet_teaching_space",label:"A quiet teaching space"}] as const).map(item=><label key={item.key} className="mt-2 flex items-start gap-2 text-xs"><input className="mt-0.5" type="checkbox" checked={gearChecklist[item.key]} onChange={event=>setGearChecklist(current=>({...current,[item.key]:event.target.checked}))}/>{item.label}</label>)}
      </div>
      <Btn className="mt-2 w-full" tone="paper" disabled={busy || !stateOfResidence.trim() || !subjects.trim() || !qualification.trim() || !highestDegree.trim() || !courseOfStudy.trim() || biography.trim().length<20} onClick={() => void save()}>Submit profile for Director review</Btn>
    </Card>
    <Card>
      <div className="flex items-center gap-2"><FileText className="size-5 text-clinic"/><p className="font-semibold">CV and supporting documents</p></div>
      <p className="mt-1 text-xs text-muted">Files are stored in the private Mathematics Clinic Google Drive Teacher Applications folder. Maximum 15 MB per file.</p>
      <label className="mt-3 block text-sm font-semibold">CV (PDF, DOC or DOCX)<input className="mt-1 block w-full rounded-xl border border-line bg-card p-3 text-sm" type="file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(event) => setCvFile(event.target.files?.[0] ?? null)}/></label>
      <Btn className="mt-2 w-full" tone="paper" disabled={busy || !profile || !cvFile} onClick={() => void upload("cv")}><UploadCloud size={15}/>Upload CV to Google Drive</Btn>
      <label className="mt-3 block text-sm font-semibold">Supporting document<input className="mt-1 block w-full rounded-xl border border-line bg-card p-3 text-sm" type="file" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png" onChange={(event) => setSupportingFile(event.target.files?.[0] ?? null)}/></label>
      <Btn className="mt-2 w-full" tone="paper" disabled={busy || !profile || !supportingFile} onClick={() => void upload("supporting")}><UploadCloud size={15}/>Upload supporting document</Btn>
      {documents.map((document) => <div key={document.id} className="mt-2 rounded-lg bg-mist p-2 text-xs"><strong>{document.document_type.toUpperCase()}</strong> · {document.original_filename} · {document.review_status}</div>)}
    </Card>
    {message ? <p role="status" className="rounded-xl bg-mist p-3 text-sm">{message}</p> : null}
    <Btn tone="ghost" disabled={busy} onClick={() => void refresh().catch((error) => setMessage(error.message))}><RefreshCw size={14}/>Refresh application</Btn>
  </div>;
}
