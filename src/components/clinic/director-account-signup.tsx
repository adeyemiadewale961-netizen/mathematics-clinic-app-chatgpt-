import { useMemo, useState, type FormEvent } from "react";
import { CheckCircle2, UserPlus } from "lucide-react";
import { Btn, Card, Field } from "@/components/clinic/chrome";
import { RegistrationAgreement, CLINIC_TERMS_VERSION, CLINIC_PRIVACY_VERSION } from "@/components/clinic/legal";
import { supabase } from "@/lib/auth/supabase-client";
import COUNTRY_STATE_DATA from "@/data/country-states.json";

type MemberRole = "student" | "parent" | "teacher";
type Props = {
  role: MemberRole;
  onCancel: () => void;
  onOpenCreated: (clinicId: string) => void;
};
const statesByCountry = COUNTRY_STATE_DATA as unknown as Record<string, string[]>;
const countries = Object.keys(statesByCountry).sort((a, b) => a.localeCompare(b));
const PAYMENT_POLICY_VERSION = "2026-12-09-v2";
const TEACHER_DEGREES = ["NCE", "ND", "HND", "Bachelor's degree", "PGDE", "Master's degree", "Doctorate/PhD", "Other"];

function getAge(day: number, month: number, year: number) {
  const now = new Date();
  let age = now.getUTCFullYear() - year;
  if (now.getUTCMonth() + 1 < month || (now.getUTCMonth() + 1 === month && now.getUTCDate() < day)) age--;
  return age;
}

export function DirectorAccountSignup({ role, onCancel, onOpenCreated }: Props) {
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState<"Male" | "Female" | "">("");
  const [salutation, setSalutation] = useState<"Mr" | "Miss" | "Mrs" | "">("");
  const [country, setCountry] = useState("Nigeria");
  const [state, setState] = useState("");
  const [academicLevel, setAcademicLevel] = useState("1");
  const [academicTrack, setAcademicTrack] = useState("");
  const [parentQualification, setParentQualification] = useState("");
  const [maritalStatus, setMaritalStatus] = useState<"Married" | "Divorced" | "">("");
  const [numberOfChildren, setNumberOfChildren] = useState("");
  const [occupation, setOccupation] = useState("");
  const [isSingleParent, setIsSingleParent] = useState<"yes" | "no" | "">("");
  const [wantsToLinkChildren, setWantsToLinkChildren] = useState<"yes" | "no">("no");
  const [childClinicId, setChildClinicId] = useState("");
  const [teacherDegree, setTeacherDegree] = useState("");
  const [teacherType, setTeacherType] = useState<"subject_teacher" | "class_teacher" | "">("");
  const [courseOfStudy, setCourseOfStudy] = useState("");
  const [teachesMathematics, setTeachesMathematics] = useState<"yes" | "no" | "">("");
  const [isScienceTeacher, setIsScienceTeacher] = useState<"yes" | "no" | "">("");
  const [solveDifficultQuestions, setSolveDifficultQuestions] = useState(false);
  const [guardianConsent, setGuardianConsent] = useState(false);
  const [guardianName, setGuardianName] = useState("");
  const [guardianRelationship, setGuardianRelationship] = useState("");
  const [guardianPhone, setGuardianPhone] = useState("");
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [createdClinicId, setCreatedClinicId] = useState("");

  const availableStates = useMemo(() => statesByCountry[country] ?? [], [country]);
  const [year, month, day] = dateOfBirth ? dateOfBirth.split("-").map(Number) : [0, 0, 0];
  const age = year && month && day ? getAge(day, month, year) : 0;
  const isMinor = age > 0 && age < 18;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (!supabase) { setError("Mathematics Clinic is not connected."); return; }
    if (fullName.trim().length < 2) { setError("Enter the account holder's full name."); return; }
    const phoneDigits = phone.replace(/\D/g, "");
    if (phoneDigits.length < 8 || phoneDigits.length > 15) { setError("Enter a valid phone number."); return; }
    if (!/^\d{4}$/.test(pin) || pin !== confirmPin) { setError("Enter and confirm the same four-digit PIN."); return; }
    if (!day || !month || !year || age < 5 || age > 99) { setError("Enter a valid date of birth. The account holder must be between 5 and 99 years old."); return; }
    if (!gender || !country) { setError("Complete the gender and country fields."); return; }
    if (role !== "student" && !salutation) { setError("Select the account holder's title."); return; }
    if (role === "student" && !["1", "2", "3"].includes(academicLevel)) { setError("Choose the student's academic level."); return; }
    if (role === "student" && academicLevel === "3" && !["Science", "Commercial", "Arts"].includes(academicTrack)) { setError("Choose the Level 3 academic track."); return; }
    if (role === "parent") {
      if (!parentQualification || !maritalStatus || numberOfChildren === "" || !Number.isInteger(Number(numberOfChildren)) || Number(numberOfChildren) < 0 || Number(numberOfChildren) > 30) {
        setError("Complete the parent's qualification, marital status and number of children."); return;
      }
      if (wantsToLinkChildren === "yes" && !/^MCS\s?\d{2,8}$/i.test(childClinicId.trim())) { setError("Enter the child's valid Student ID (MCS followed by the number)."); return; }
    }
    if (role === "teacher") {
      if (!TEACHER_DEGREES.includes(teacherDegree) || !teacherType || courseOfStudy.trim().length < 2 || teachesMathematics === "" || isScienceTeacher === "") {
        setError("Complete the teacher's qualification, teacher type, course of study and teaching classifications."); return;
      }
    }
    if (isMinor && (!guardianConsent || guardianName.trim().length < 2 || guardianRelationship.trim().length < 2 || guardianPhone.replace(/\D/g, "").length < 8 || guardianPhone.replace(/\D/g, "").length > 15)) {
      setError("A parent or legal guardian must complete and confirm the consent details for an account holder under 18."); return;
    }
    if (!policyAccepted) { setError("Review and accept the Terms of Service, Privacy Policy and Payments Policy."); return; }

    setBusy(true);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("clinic-phone-register", {
        body: {
          director_create: true,
          phone: phone.trim(),
          pin,
          role,
          full_name: fullName.trim(),
          email: "",
          gender,
          salutation: role === "student" ? "" : salutation,
          age,
          birth_year: year,
          birth_day: day,
          birth_month: month,
          academic_level: role === "student" ? Number(academicLevel) : null,
          academic_track: role === "student" && academicLevel === "3" ? academicTrack : null,
          marital_status: role === "parent" ? maritalStatus : null,
          number_of_children: role === "parent" ? Number(numberOfChildren) : null,
          parent_qualification: role === "parent" ? parentQualification : null,
          occupation: role === "parent" ? occupation.trim() || null : null,
          is_single_parent: role === "parent" ? (isSingleParent === "" ? null : isSingleParent === "yes") : null,
          wants_to_link_children: role === "parent" ? wantsToLinkChildren === "yes" : null,
          requested_child_clinic_id: role === "parent" && wantsToLinkChildren === "yes" ? childClinicId.trim().toUpperCase().replace(/\s+/g, "") : null,
          teacher_highest_degree: role === "teacher" ? teacherDegree : null,
          teacher_type: role === "teacher" ? teacherType : null,
          teacher_course_of_study: role === "teacher" ? courseOfStudy.trim() : null,
          teacher_teaches_mathematics: role === "teacher" ? teachesMathematics === "yes" : null,
          teacher_is_science_teacher: role === "teacher" ? isScienceTeacher === "yes" : null,
          solve_difficult_questions_opt_in: role === "teacher" && solveDifficultQuestions,
          state: state.trim(),
          country,
          terms_version: CLINIC_TERMS_VERSION,
          privacy_version: CLINIC_PRIVACY_VERSION,
          payment_policy_version: PAYMENT_POLICY_VERSION,
          guardian_consent: isMinor && guardianConsent,
          guardian_name: isMinor ? guardianName.trim() : "",
          guardian_relationship: isMinor ? guardianRelationship.trim() : "",
          guardian_phone: isMinor ? guardianPhone.trim() : "",
        },
      });
      if (invokeError || data?.ok !== true || typeof data?.clinic_id !== "string") {
        throw new Error(data?.error || invokeError?.message || "The new Clinic account could not be created.");
      }
      setCreatedClinicId(data.clinic_id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account registration failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  if (createdClinicId) {
    return <Card className="space-y-3">
      <div className="flex items-center gap-2 text-green-700"><CheckCircle2 className="size-6"/><h3 className="font-bold">New {role} account created</h3></div>
      <p className="text-sm text-muted">The Global Director remains signed in. Give the account holder their Clinic ID and four-digit PIN securely.</p>
      <div className="rounded-xl border border-clinic/30 bg-mist p-4 text-center">
        <p className="text-xs font-semibold uppercase text-muted">New Clinic ID</p>
        <p className="mt-1 text-2xl font-black tracking-widest text-clinic">{createdClinicId}</p>
      </div>
      {role === "teacher" ? <p className="text-xs text-muted">The teacher profile will remain pending Director review where required.</p> : null}
      <Btn className="w-full" onClick={() => onOpenCreated(createdClinicId)}>Open this {role} account</Btn>
      <Btn tone="paper" className="w-full" onClick={onCancel}>Done</Btn>
    </Card>;
  }

  return <Card className="space-y-3">
    <div className="flex items-center gap-2"><UserPlus className="size-5"/><h3 className="font-bold">Sign up a new {role} account</h3></div>
    <p className="text-xs text-muted">This creates a separate phone-and-PIN Clinic account using the Director-authorised registration route. Your Global Director session stays signed in.</p>
    <form className="space-y-3" onSubmit={(event) => void submit(event)}>
      <label className="block text-sm font-semibold">Full name<Field className="mt-1" value={fullName} onChange={event => setFullName(event.target.value)} placeholder="Full name" /></label>
      <label className="block text-sm font-semibold">Phone number<Field className="mt-1" type="tel" value={phone} onChange={event => setPhone(event.target.value)} placeholder="Account phone number" /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-sm font-semibold">Create 4-digit PIN<Field className="mt-1" type="password" inputMode="numeric" maxLength={4} value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="4 digits" /></label>
        <label className="block text-sm font-semibold">Confirm PIN<Field className="mt-1" type="password" inputMode="numeric" maxLength={4} value={confirmPin} onChange={event => setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="4 digits" /></label>
      </div>
      <label className="block text-sm font-semibold">Date of birth<Field className="mt-1" type="date" value={dateOfBirth} onChange={event => setDateOfBirth(event.target.value)} max={new Date().toISOString().slice(0, 10)} /></label>
      {dateOfBirth && age > 0 ? <p className="text-xs text-muted">Calculated age: {age} years.</p> : null}
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-sm font-semibold">Gender<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={gender} onChange={event => setGender(event.target.value as typeof gender)}><option value="">Select gender</option><option value="Female">Female</option><option value="Male">Male</option></select></label>
        {role !== "student" ? <label className="block text-sm font-semibold">Title<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={salutation} onChange={event => setSalutation(event.target.value as typeof salutation)}><option value="">Select title</option><option value="Mr">Mr</option><option value="Miss">Miss</option><option value="Mrs">Mrs</option></select></label> : null}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="block text-sm font-semibold">Country<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={country} onChange={event => { setCountry(event.target.value); setState(""); }}><option value="">Select country</option>{countries.map(item => <option key={item} value={item}>{item}</option>)}</select></label>
        <label className="block text-sm font-semibold">State / region<input list="mc-director-signup-states" className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={state} onChange={event => setState(event.target.value)} placeholder="Select or enter state"/><datalist id="mc-director-signup-states">{availableStates.map(item => <option key={item} value={item}/>)}</datalist></label>
      </div>
      {role === "student" ? <>
        <label className="block text-sm font-semibold">Academic level<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={academicLevel} onChange={event => { setAcademicLevel(event.target.value); setAcademicTrack(""); }}><option value="1">Level 1</option><option value="2">Level 2</option><option value="3">Level 3</option></select></label>
        {academicLevel === "3" ? <label className="block text-sm font-semibold">Academic track<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={academicTrack} onChange={event => setAcademicTrack(event.target.value)}><option value="">Select track</option><option value="Science">Science</option><option value="Commercial">Commercial</option><option value="Arts">Arts</option></select></label> : null}
      </> : null}
      {role === "parent" ? <>
        <label className="block text-sm font-semibold">Highest academic qualification<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={parentQualification} onChange={event => setParentQualification(event.target.value)}><option value="">Select qualification</option><option>Primary school graduate</option><option>Secondary school graduate</option><option>First degree (Bachelor's degree)</option><option>Second degree (Master's degree)</option><option>Third degree (Doctorate/PhD)</option></select></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-sm font-semibold">Marital status<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={maritalStatus} onChange={event => setMaritalStatus(event.target.value as typeof maritalStatus)}><option value="">Select status</option><option value="Married">Married</option><option value="Divorced">Divorced</option></select></label>
          <label className="block text-sm font-semibold">Number of children<Field className="mt-1" type="number" min="0" max="30" value={numberOfChildren} onChange={event => setNumberOfChildren(event.target.value)} placeholder="Number" /></label>
        </div>
        <label className="block text-sm font-semibold">Occupation (optional)<Field className="mt-1" value={occupation} onChange={event => setOccupation(event.target.value)} placeholder="Occupation"/></label>
        <label className="block text-sm font-semibold">Are you a single parent? (optional)<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={isSingleParent} onChange={event => setIsSingleParent(event.target.value as typeof isSingleParent)}><option value="">Prefer not to answer</option><option value="yes">Yes</option><option value="no">No</option></select></label>
        <label className="block text-sm font-semibold">Do you want to link a child's account now?<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={wantsToLinkChildren} onChange={event => setWantsToLinkChildren(event.target.value as typeof wantsToLinkChildren)}><option value="no">No, link later</option><option value="yes">Yes</option></select></label>
        {wantsToLinkChildren === "yes" ? <label className="block text-sm font-semibold">Child's Student ID<Field className="mt-1" value={childClinicId} onChange={event => setChildClinicId(event.target.value.toUpperCase())} placeholder="MCS1234"/></label> : null}
      </> : null}
      {role === "teacher" ? <>
        <Card className="space-y-2">
          <h4 className="font-semibold">Teacher registration details</h4>
          <label className="block text-sm font-semibold">Highest degree / qualification<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={teacherDegree} onChange={event => setTeacherDegree(event.target.value)}><option value="">Select qualification</option>{TEACHER_DEGREES.map(item => <option key={item} value={item}>{item}</option>)}</select></label>
          <label className="block text-sm font-semibold">Teacher type<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={teacherType} onChange={event => setTeacherType(event.target.value as typeof teacherType)}><option value="">Select type</option><option value="subject_teacher">Subject teacher</option><option value="class_teacher">Class teacher</option></select></label>
          <label className="block text-sm font-semibold">Course of study<Field className="mt-1" value={courseOfStudy} onChange={event => setCourseOfStudy(event.target.value)} placeholder="Course of study"/></label>
          <label className="block text-sm font-semibold">Do you teach Mathematics?<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={teachesMathematics} onChange={event => setTeachesMathematics(event.target.value as typeof teachesMathematics)}><option value="">Select answer</option><option value="yes">Yes</option><option value="no">No</option></select></label>
          <label className="block text-sm font-semibold">Are you a Science teacher?<select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3" value={isScienceTeacher} onChange={event => setIsScienceTeacher(event.target.value as typeof isScienceTeacher)}><option value="">Select answer</option><option value="yes">Yes</option><option value="no">No</option></select></label>
          <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={solveDifficultQuestions} onChange={event => setSolveDifficultQuestions(event.target.checked)}/>I am interested in volunteering to solve difficult student questions.</label>
        </Card>
      </> : null}
      {isMinor ? <Card className="space-y-2">
        <h4 className="font-semibold">Parent or legal guardian consent</h4>
        <p className="text-xs text-muted">The date of birth indicates this account holder is under 18. A parent or legal guardian must complete this section.</p>
        <Field value={guardianName} onChange={event => setGuardianName(event.target.value)} placeholder="Parent / guardian full name"/>
        <Field value={guardianRelationship} onChange={event => setGuardianRelationship(event.target.value)} placeholder="Relationship to account holder"/>
        <Field type="tel" value={guardianPhone} onChange={event => setGuardianPhone(event.target.value)} placeholder="Parent / guardian phone number"/>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={guardianConsent} onChange={event => setGuardianConsent(event.target.checked)}/>I am the parent or legal guardian named above and authorise this account registration.</label>
      </Card> : null}
      <RegistrationAgreement checked={policyAccepted} onChange={setPolicyAccepted}/>
      {error ? <p role="alert" className="rounded-lg bg-red-500/10 p-2 text-sm text-red-700">{error}</p> : null}
      <Btn type="submit" className="w-full" disabled={busy}>{busy ? "Creating account…" : "Create " + role + " account"}</Btn>
      <Btn type="button" tone="paper" className="w-full" disabled={busy} onClick={onCancel}>Cancel</Btn>
    </form>
  </Card>;
}
