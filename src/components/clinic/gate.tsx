import { useEffect, useState, type ComponentProps } from "react";
import { Check, Eye, EyeOff, X } from "lucide-react";
import { playCorrect, playWrong } from "@/lib/clinic/audio";
import { Btn, Field, Card, ThemeSwitch, primeAudio } from "@/components/clinic/chrome";
import { compactId } from "@/lib/clinic/cloud";
import { loadClinicAdverts, loadClinicAssignments, loadClinicVideoClips } from "@/lib/clinic/backend-auth";
import { useClinic, type RegisterInput } from "@/lib/clinic/store";
import { registerClinicWithPhonePin, registerClinicWithGoogle, signInClinicWithPhonePin, beginClinicGoogleSignIn, verifyClinicPinAndEnroll, loadVerifiedClinicAccount, loadVerifiedClinicWallet, restoreClinicSession, startClinicPinRecovery, verifyClinicPinRecoveryOtp, resetClinicPinAfterEmailOtp, requestClinicPinRecoveryAdminHelp } from "@/lib/auth/clinic-auth";
import type { Person, Role } from "@/lib/clinic/types";
import { LEVELS, type Level } from "@/lib/clinic/types";
import { supabase } from "@/lib/auth/supabase-client";
import { RegistrationAgreement, CLINIC_TERMS_VERSION, CLINIC_PRIVACY_VERSION } from "@/components/clinic/legal";
import { AnimatedClinicLogo, ClinicLoadingScreen } from "@/components/clinic/splash";
import COUNTRY_STATE_DATA from "@/data/country-states.json";
const COUNTRY_STATE_LOOKUP = COUNTRY_STATE_DATA as unknown as Record<string, string[]>;


function calculateAgeFromBirthDate(year:number,month:number,day:number) {
  const now=new Date();
  let age=now.getUTCFullYear()-year;
  if(now.getUTCMonth()+1<month||(now.getUTCMonth()+1===month&&now.getUTCDate()<day))age--;
  return Math.max(0,age);
}

export async function activateVerifiedAccount(photo = "", options: { preserveNavigation?: boolean } = {}): Promise<string | null> {
  const loaded = await loadVerifiedClinicAccount();
  if (!loaded.ok) return loaded.error;
  if (loaded.result.status !== "active" || !loaded.result.account) {
    return "This Clinic account is not active yet. Please contact the Clinic administrator.";
  }
  const account = loaded.result.account;
  const staffGrants = loaded.result.role_grants.filter(
    (grant) => ["director", "lead", "admin"].includes(grant.role),
  );
  const hasGlobalStaffGrant = staffGrants.some((grant) => grant.branch_id === null);
  if (staffGrants.length > 0 && !hasGlobalStaffGrant) {
    return "This staff account is limited to a branch. Branch-scoped access will open when branch controls are connected.";
  }
  const role: Role = hasGlobalStaffGrant
    ? "lead"
    : account.role === "teacher" || account.role === "parent"
      ? account.role
      : "student";
  const id = account.clinic_id.replace(/\\s+/g, "").toUpperCase();
  const state = useClinic.getState();
  const cachedPerson = state.people.find((item) => compactId(item.id) === id);
  const person: Person = {
    id,
    role,
    subAdmin: null,
    fullName: account.full_name,
    phone: account.phone ?? "",
    email: account.email ?? "",
    gender: account.gender ?? "",
    salutation: (account.salutation ?? "") as Person["salutation"],
    age: account.age ?? 0,
    level: role === "parent" ? 3 : ([1, 2, 3].includes(Number(account.academic_level)) ? Number(account.academic_level) : 1) as Person["level"],
    academicTrack: account.academic_track ?? null,
    pinHash: "",
    photo: photo || account.profile_photo_url || cachedPerson?.photo || "",
    photoStage: account.profile_photo_url ? "assigned" : cachedPerson?.photoStage ?? "cache",
    photoNote: account.profile_photo_url ? "Secure profile image" : cachedPerson?.photoNote ?? "",
    points: cachedPerson?.points ?? 0,
    coins: cachedPerson?.coins ?? 0,
    graduatedYear: null,
    wardId: null,
    createdAt: cachedPerson?.createdAt ?? Date.now(),
    state: account.state ?? "",
    country: account.country ?? "Nigeria",
  };
  useClinic.setState({
    people: [...state.people.filter((item) => compactId(item.id) !== id), person],
    sessionUserId: id,
    hubOpen: true,
    locked: false,
    rememberedId: id,
    activeTab: options.preserveNavigation ? state.activeTab : "home",
  });

  // Open the verified account first. Wallet history and shared catalogues are
  // refreshed in the background so several nonessential requests do not hold
  // the learner on the sign-in screen.
  void Promise.all([
    loadVerifiedClinicWallet(id).catch(() => null),
    loadClinicAssignments().catch(() => null),
    loadClinicAdverts().catch(() => null),
    loadClinicVideoClips(id).catch(() => null),
  ]).then(([wallet, assignmentsResult, advertsResult, videosResult]) => {
    const current = useClinic.getState();
    if (current.sessionUserId !== id) return;
    const assignments = assignmentsResult ?? [];
    const adverts = advertsResult ?? [];
    const videos = videosResult ?? [];
    const assignmentsWarning = !wallet?.ok || assignmentsResult === null || advertsResult === null || videosResult === null
      ? "Your account is open, but some account records could not be refreshed. Check your connection."
      : "";
    useClinic.setState({
      ...(wallet?.ok ? {
        people: current.people.map((item) => compactId(item.id) === id
          ? { ...item, points: wallet.points, coins: wallet.coins }
          : item),
        ledger: wallet.ledger,
      } : {}),
      ...(assignmentsResult !== null ? { assignments } : {}),
      ...(advertsResult !== null ? { adverts } : {}),
      ...(videosResult !== null ? { videos } : {}),
      syncMessage: assignmentsWarning || current.syncMessage,
    });
  }).catch(() => undefined);
  return null;
}

export async function restoreVerifiedClinicSession() {
  const restored = await restoreClinicSession();
  const clearLocalSession = () => useClinic.setState({ sessionUserId: null, locked: false, liveId: null });
  if (restored.status === "signed_out") {
    clearLocalSession();
    return;
  }
  if (restored.status === "signed_in") {
    if (restored.result.status !== "active" || !restored.result.account) {
      clearLocalSession();
      return;
    }
    const message = await activateVerifiedAccount("", { preserveNavigation: true });
    if (message) clearLocalSession();
    return;
  }
  // Keep a previously verified local session only for a temporary offline
  // check failure. Definitive authentication failures must return to the gate.
  if (/expired|not completed|not configured/i.test(restored.error)) clearLocalSession();
}

export function Gate({ forcePasswordRecovery = false, onPasswordRecoveryComplete }: { forcePasswordRecovery?: boolean; onPasswordRecoveryComplete?: () => void }) {
  
  const theme = useClinic((s) => s.theme);
  const logo = theme === "soft" ? `${import.meta.env.BASE_URL}brand/logo-dark.jpg` : `${import.meta.env.BASE_URL}brand/logo.jpg`;
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  const [mode, setMode] = useState<"enter" | "register" | "reset" | "set-password">(forcePasswordRecovery ? "set-password" : "enter");
  const [clinicId, setClinicId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loginFeedback, setLoginFeedback] = useState<"wrong" | "success" | null>(null);
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [createdClinicId, setCreatedClinicId] = useState("");
  const [createdClinicPhoto, setCreatedClinicPhoto] = useState("");
  const [policyAccepted,setPolicyAccepted]=useState(false);
  const [guardianConsent,setGuardianConsent]=useState(false);
  const [guardianName,setGuardianName]=useState("");
  const [guardianRelationship,setGuardianRelationship]=useState("");
  const [guardianPhone,setGuardianPhone]=useState("");
  const [googleClinicId, setGoogleClinicId] = useState("");
  const [googlePin, setGooglePin] = useState("");
  const [googleLinkRequired, setGoogleLinkRequired] = useState(false);
  const [googleSignupRequired, setGoogleSignupRequired] = useState(false);
  const [googleEmail, setGoogleEmail] = useState("");
  const [googleSignInEnabled, setGoogleSignInEnabled] = useState(false);

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let active = true;
    const refreshGoogleSetting = async () => {
      try {
        const { data, error } = await client.rpc("mc_google_signin_enabled");
        if (active) setGoogleSignInEnabled(!error && data === true);
      } catch {
        if (active) setGoogleSignInEnabled(false);
      }
    };
    void refreshGoogleSetting();
    const timer = window.setInterval(() => { void refreshGoogleSetting(); }, 10000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  const [recoveryIdentifier, setRecoveryIdentifier] = useState("");
  const [recoveryChallengeId, setRecoveryChallengeId] = useState("");
  const [recoveryRequestId, setRecoveryRequestId] = useState("");
  const [recoveryOtp, setRecoveryOtp] = useState("");
  const [recoveryNewPin, setRecoveryNewPin] = useState("");
  const [recoveryConfirmPin, setRecoveryConfirmPin] = useState("");
  const [recoveryStep, setRecoveryStep] = useState<"identify" | "otp" | "new-pin" | "admin">("identify");

  useEffect(() => {
    try {
      if (localStorage.getItem("mc-open-register-on-gate") === "1") {
        localStorage.removeItem("mc-open-register-on-gate");
        setMode("register");
      }
    } catch { /* Registration remains available from the sign-in screen. */ }
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let active = true;
    let handled = false;
    const handleGoogleSession = async () => {
      if (handled) return;
      handled = true;
      const { data: sessionData } = await client.auth.getSession();
      if (!active) return;
      setGoogleEmail(sessionData.session?.user?.email ?? "");
      let signupRequested = false;
      try {
        signupRequested = localStorage.getItem("mc-google-signup-pending") === "1";
        localStorage.removeItem("mc-google-signup-pending");
      } catch { /* Sign-in can still proceed without local storage. */ }
      const verified = await loadVerifiedClinicAccount();
      if (!active) return;
      if (verified.ok && verified.result.status === "active") {
        const message = await activateVerifiedAccount();
        if (active && message) setError(message);
      } else if (verified.ok && verified.result.status === "not_linked") {
        setGoogleSignupRequired(false);
        setGoogleLinkRequired(true);
        setMode("enter");
        setError(signupRequested
          ? "Your Google account is verified. If you already have a Clinic account, link it here. If you are new, choose the create-account option below. Your Gmail password is never requested."
          : "Google is signed in. Enter your existing Clinic ID and PIN once to link this Google account to your existing Clinic account. This is a Clinic PIN, not your Gmail password.");
      } else if (!verified.ok) {
        setError(verified.error);
      }
    };
    const { data: listener } = client.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        setMode("set-password");
        setError("");
      } else if (event === "SIGNED_IN" && session) {
        void Promise.resolve().then(handleGoogleSession);
      }
    });
    void client.auth.getSession().then(({ data }) => {
      if (data.session) void handleGoogleSession();
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  const [form, setForm] = useState<RegisterInput>({
    fullName: "",
    phone: "",
    email: "",
    gender: "",
    salutation: "",
    age: 0,
    level: 1,
    academicTrack: "",
    pin: "",
    role: "student",
    photo: "",
    state: "",
    country: "Nigeria",
    birthYear: undefined,
    birthDay: undefined,
    birthMonth: undefined,
    maritalStatus: "",
    numberOfChildren: undefined,
    parentQualification: "",
    occupation: "",
    isSingleParent: null,
    wantsToLinkChildren: null,
    requestedChildClinicId: "",
    teacherHighestDegree: "",
    teacherType: "",
    teacherCourseOfStudy: "",
    teacherTeachesMathematics: undefined,
    teacherIsScienceTeacher: undefined,
    solveDifficultQuestionsOptIn: false,
  });

  const hasCompleteBirthDate = Boolean(form.birthYear && form.birthMonth && form.birthDay);
  const isMinor = Boolean(hasCompleteBirthDate && calculateAgeFromBirthDate(form.birthYear!,form.birthMonth!,form.birthDay!) < 18);
  const loginIdentifierIsEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clinicId.trim());

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col bg-paper px-4 py-6">
      {busy ? <ClinicLoadingScreen theme={theme} label="Please wait…" /> : null}
      <div className="mb-4 flex items-center justify-between">
        <p className="text-xs font-semibold tracking-wide text-muted uppercase">Theme</p>
        <ThemeSwitch />
      </div>
      {theme === "soft" ? (
        <div className="mb-2 flex flex-col items-center">
          <AnimatedClinicLogo theme={theme} className="mx-auto block size-32 rounded-2xl object-contain" />
          <h1 className="mc-brand-write mt-2 text-center text-2xl font-extrabold tracking-tight text-white">Mathematics Clinic</h1>
        </div>
      ) : (
        <>
          <AnimatedClinicLogo theme={theme} className="mx-auto mb-2 block size-28 rounded-2xl object-contain" />
          <p className="mt-2 text-center text-xs font-semibold tracking-wide text-muted">Welcome to</p>
          <h1 className="mt-1 text-center text-[clamp(2rem,8vw,3rem)] font-extrabold leading-[1.05] tracking-tight text-navy">
            <span className="block whitespace-nowrap">Mathematics</span>
            <span className="block">Clinic</span>
          </h1>
        </>
      )}
      <p className="mt-2 text-center text-sm text-muted">
        {googleSignInEnabled ? "Sign in with Google, or use your registered phone number and 4-digit PIN." : "Sign in with your registered phone number and 4-digit PIN."}
      </p>



      {mode === "enter" ? (
        <div className="mt-6 space-y-4">
          {googleSignInEnabled ? <>
          <button
            type="button"
            className="flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-line bg-card px-4 py-3 text-sm font-bold"
            disabled={busy || !supabase}
            onClick={async () => {
              primeAudio();
              setBusy(true);
              setError("");
              const result = await beginClinicGoogleSignIn();
              if (!result.ok) {
                setBusy(false);
                setError(result.error);
              }
            }}
          >
            <svg aria-hidden="true" viewBox="0 0 48 48" className="size-5">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.46 13.72 17.74 9.5 24 9.5Z"/>
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.75 7.18l7.73 6C44.43 37.9 46.98 31.8 46.98 24.55Z"/>
              <path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.52 2.56 10.78l7.97-6.19Z"/>
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.14 1.44-4.88 2.3-8.18 2.3-6.26 0-11.55-4.22-13.46-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"/>
            </svg>
            {busy ? "Opening Google…" : "Sign in with Google"}
          </button>

          {googleLinkRequired ? (
            <form className="space-y-3 rounded-xl border border-line p-4" onSubmit={async (event) => {
              event.preventDefault();
              setBusy(true);
              setError("");
              const linked = await verifyClinicPinAndEnroll(googleClinicId, googlePin);
              if (!linked.ok) {
                setBusy(false);
                setError(linked.error);
                return;
              }
              setGoogleLinkRequired(false);
              setGooglePin("");
              const message = await activateVerifiedAccount();
              setBusy(false);
              setError(message ?? "");
            }}>
              <p className="text-sm font-semibold">Link Google to your existing Clinic account</p>
              <p className="text-xs text-muted">This one-time check keeps your existing account, role, children and records. It will not create a second Clinic account.</p>
              <label className="block text-sm font-semibold">Your Clinic ID
                <Field className="mt-1" value={googleClinicId} onChange={(event) => setGoogleClinicId(event.target.value.toUpperCase())} placeholder="e.g. MCP01" aria-label="Clinic ID" />
              </label>
              <label className="block text-sm font-semibold">Your 4-digit Clinic PIN
                <SecretField className="mt-1" value={googlePin} onChange={(event) => setGooglePin(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" maxLength={4} aria-label="4-digit Clinic PIN" />
              </label>
              <Btn type="submit" className="w-full" disabled={busy || !googleClinicId.trim() || googlePin.length !== 4}>{busy ? "Linking…" : "Link my existing account"}</Btn>
              <Btn type="button" tone="ghost" className="w-full" disabled={busy} onClick={() => { setGoogleLinkRequired(false); setGoogleSignupRequired(true); setMode("register"); setError("Create a new Clinic account with this Google identity. Phone number is optional."); }}>I am new — create a Clinic account</Btn>
            </form>
          ) : null}

          </> : null}
          {googleSignInEnabled ? <div className="flex items-center gap-3 text-xs text-muted"><span className="h-px flex-1 bg-line" /><span>OR</span><span className="h-px flex-1 bg-line" /></div> : null}
          <form className="space-y-3" onSubmit={async (event) => {
            event.preventDefault();
            primeAudio();
            setBusy(true);
            setError("");
            const result = await signInClinicWithPhonePin(clinicId, pin, accountId);
            if (!result.ok) {
              setBusy(false);
              setError(result.error);
              setLoginFeedback("wrong");
              playWrong();
              window.setTimeout(() => setLoginFeedback(null), 1000);
              return;
            }
            playCorrect();
            setLoginFeedback(null);
            const message = await activateVerifiedAccount();
            setBusy(false);
            setLoginFeedback(null);
            setError(message ?? "");
          }}>
            <p className="text-center text-xs text-muted">Sign in with your phone number or Clinic ID and 4-digit PIN.</p>
            <label className="block text-sm font-semibold">Phone number <span className="font-normal text-muted">(optional if you enter your Clinic ID)</span>
              <Field className="mt-1" type="tel" value={clinicId} onChange={(event) => setClinicId(event.target.value)} placeholder="Registered phone number" aria-label="Phone number" />
            </label>
            <label className="block text-sm font-semibold">Clinic ID <span className="font-normal text-muted">(needed if your phone is shared; can be used alone)</span>
              <Field className="mt-1" value={accountId} onChange={(event) => setAccountId(event.target.value.toUpperCase())} placeholder="Enter Clinic ID" aria-label="Clinic ID" />
            </label>
            <label className="block text-sm font-semibold">4-digit PIN
              <SecretField className="mt-1" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" maxLength={4} aria-label="4-digit PIN" />
            </label>
            {error ? <p className="text-sm text-miss">{error}</p> : null}
            <Btn type="submit" className="w-full" disabled={busy || (!clinicId.trim() && !accountId.trim()) || pin.length !== 4}>{busy ? "Signing in…" : "Enter the hub"}</Btn></form>
        </div>
      ) : null}

      {mode === "register" && !createdClinicId ? (
        <form
          noValidate
          className="mt-6 space-y-3"
          onSubmit={async (event) => {
            event.preventDefault();
            primeAudio();
            setError("");
            if (!form.fullName.trim()) { setError("Enter your full name."); return; }
            if ((!googleSignupRequired && form.phone.replace(/\D/g, "").length < 8) || (form.phone && (form.phone.replace(/\D/g, "").length < 8 || form.phone.replace(/\D/g, "").length > 15))) { setError("Enter a valid phone number or leave it blank when using Google."); return; }
            if (!form.country) { setError("Select your country."); return; }
            if (!form.gender) { setError("Select your gender."); return; }
            if (!form.birthYear || !form.birthMonth || !form.birthDay) { setError("Enter your complete date of birth."); return; }
            if ((form.role === "parent" || form.role === "teacher") && !form.salutation) { setError("Select your title."); return; }
            if (form.role === "parent" && !form.parentQualification) { setError("Select your highest academic qualification."); return; }
            if (form.role === "parent" && !form.maritalStatus) { setError("Select your marital status."); return; }
            if (form.role === "parent" && (form.numberOfChildren === undefined || form.numberOfChildren === null || form.numberOfChildren < 0)) { setError("Enter the number of children."); return; }
            if (form.role === "teacher" && !form.teacherHighestDegree) { setError("Select your highest degree or teaching qualification."); return; }
            if (form.role === "teacher" && !form.teacherType) { setError("Choose whether you are a subject teacher or class teacher."); return; }
            if (form.role === "teacher" && (form.teacherCourseOfStudy ?? "").trim().length < 2) { setError("Enter your course of study."); return; }
            if (form.role === "teacher" && typeof form.teacherTeachesMathematics !== "boolean") { setError("Tell us whether you teach Mathematics."); return; }
            if (!policyAccepted) { setError("Please read and accept the Terms of Service and Privacy Policy before registering."); return; }
            if (form.role === "parent" && form.wantsToLinkChildren === true && !/^MCS\s?\d{2,8}$/i.test((form.requestedChildClinicId ?? "").trim())) { setError("Enter the child’s valid Student ID (MCS followed by the student number)."); return; }
            if (form.role === "student" && form.level === 3 && !form.academicTrack) { setError("Choose Science, Commercial or Arts for a Level 3 student."); return; }
            if (form.role === "student" && ![1,2,3].includes(form.level)) { setError("Choose your academic level."); return; }
            if (isMinor && (!guardianConsent || guardianName.trim().length < 2 || guardianRelationship.trim().length < 2 || guardianPhone.replace(/\D/g,"").length < 8)) { setError("A parent or legal guardian must complete the consent details for a minor."); return; }
            if (!googleSignupRequired) {
              if (form.pin !== confirmPin) { setError("The two PIN entries do not match. Please enter the same PIN twice."); return; }
              if (!/^\d{4}$/.test(form.pin)) { setError("Your PIN must contain exactly 4 digits."); return; }
              if (form.phone.replace(/\D/g, "").length < 8 || form.phone.replace(/\D/g, "").length > 15) { setError("Enter a valid phone number. Email registration is not available."); return; }
            }
            if (!form.fullName.trim()) { setError("Enter your full name."); return; }
            const dob = new Date(Date.UTC(form.birthYear ?? 0, (form.birthMonth ?? 0) - 1, form.birthDay ?? 0));
            if (!form.birthYear || !form.birthMonth || !form.birthDay || dob.getUTCFullYear() !== form.birthYear || dob.getUTCMonth() + 1 !== form.birthMonth || dob.getUTCDate() !== form.birthDay || form.birthYear > 2026) { setError("Enter a valid date of birth (day, month and year)."); return; }
            if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) { setError("Enter a valid email address or leave it blank."); return; }
            setBusy(true);
            try {
              const registrationDetails = {
                phone: form.phone,
                role: form.role,
                full_name: form.fullName,
                email: "",
                gender: form.gender as "Male" | "Female",
                salutation: form.salutation,
                age: form.age,
                birth_year: form.birthYear ?? 0,
                birth_day: form.birthDay ?? 0,
                birth_month: form.birthMonth ?? 0,
                academic_level: form.role === "student" ? form.level : null,
                academic_track: form.role === "student" && form.level === 3 ? form.academicTrack as "Science" | "Commercial" | "Arts" : null,
                marital_status: form.role === "parent" ? form.maritalStatus || null : null,
                number_of_children: form.role === "parent" ? form.numberOfChildren ?? null : null,
                parent_qualification: form.role === "parent" ? form.parentQualification || null : null,
                occupation: form.role === "parent" ? form.occupation?.trim() || null : null,
                is_single_parent: form.role === "parent" ? form.isSingleParent ?? null : null,
                wants_to_link_children: form.role === "parent" ? form.wantsToLinkChildren ?? null : null,
                requested_child_clinic_id: form.role === "parent" && form.wantsToLinkChildren === true ? (form.requestedChildClinicId ?? "").trim().toUpperCase().replace(/\s+/g, "") : null,
                teacher_highest_degree: form.role === "teacher" ? form.teacherHighestDegree : undefined,
                teacher_type: form.role === "teacher" ? form.teacherType as "subject_teacher" | "class_teacher" : undefined,
                teacher_course_of_study: form.role === "teacher" ? form.teacherCourseOfStudy?.trim() : undefined,
                teacher_teaches_mathematics: form.role === "teacher" ? form.teacherTeachesMathematics : undefined,
                teacher_is_science_teacher: form.role === "teacher" ? form.teacherIsScienceTeacher : undefined,
                solve_difficult_questions_opt_in: form.role === "teacher" ? form.solveDifficultQuestionsOptIn === true : false,
                state: form.state,
                country: form.country,
                terms_version: CLINIC_TERMS_VERSION,
                privacy_version: CLINIC_PRIVACY_VERSION,
                payment_policy_version: "2026-12-09-v2",
                guardian_consent: isMinor ? guardianConsent : false,
                guardian_name: isMinor ? guardianName : "",
                guardian_relationship: isMinor ? guardianRelationship : "",
                guardian_phone: isMinor ? guardianPhone : "",
              };
              const result = googleSignupRequired
                ? await registerClinicWithGoogle(registrationDetails)
                : await registerClinicWithPhonePin({ ...registrationDetails, pin: form.pin });
              if (!result.ok) { setError(result.error); return; }
              if (result.requires_sign_in) {
                setClinicId(form.phone);
                setPin(form.pin);
                setMode("enter");
                setError("Your account is ready. Sign in with your phone number and PIN to continue.");
                return;
              }
              setCreatedClinicId(result.clinic_id ?? "");
              setCreatedClinicPhoto(form.photo);
              if (googleSignupRequired) {
                const message = await activateVerifiedAccount(form.photo);
                if (message) setError(message);
              }
            } catch {
              setError("We could not complete your registration. Please try again.");
            } finally {
              setBusy(false);
            }
          }}
        >
          {googleSignInEnabled && !googleSignupRequired ? <button type="button" className="flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-line bg-card px-4 py-3 text-sm font-bold" disabled={busy || !supabase} onClick={async () => { primeAudio(); setBusy(true); setError(""); const result = await beginClinicGoogleSignIn("signup"); if (!result.ok) { setBusy(false); setError(result.error); } }}> <span aria-hidden="true" className="font-black text-lg">G</span> Sign up with Google</button> : null}
          {googleSignupRequired ? <div className="rounded-xl border border-clinic/30 bg-card px-3 py-3"><p className="text-xs font-semibold uppercase tracking-wide text-clinic">Verified Google account</p><p className="mt-1 break-all text-sm font-semibold">{googleEmail || "Google account selected"}</p><p className="mt-1 text-xs text-muted">No Gmail password or Clinic PIN is needed for this new Google-based account.</p></div> : null}
          <label className="block text-sm font-semibold">Role<select className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm" value={form.role} onChange={(event) => { const role = event.target.value as RegisterInput["role"]; setForm({ ...form, role, salutation: role === "student" ? "" : form.salutation }); }}>{/* role is deliberately the first registration choice */}<option value="student">Student</option><option value="parent">Parent</option><option value="teacher">Teacher</option></select></label>
          <Field placeholder="Full name" value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} aria-label="Full name" />
          <Field type="tel" required={!googleSignupRequired} placeholder={googleSignupRequired ? "Phone number (optional)" : "Registered phone number (required)"} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} aria-label="Phone number" />
          <label className="block text-sm font-semibold">Country<select className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm" value={form.country ?? "Nigeria"} onChange={(event) => setForm({ ...form, country: event.target.value, state: "" })} aria-label="Country" required><option value="">Select your country</option>{Object.keys(COUNTRY_STATE_DATA).sort((a,b)=>a.localeCompare(b)).map((country) => <option key={country} value={country}>{country}</option>)}</select></label>
          <label className="block text-sm font-semibold">State / Province / Region<input list="mc-state-options" className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm" placeholder="Type to search your state or region" value={form.state ?? ""} onChange={(event) => setForm({ ...form, state: event.target.value })} aria-label="State, province or region" /><datalist id="mc-state-options">{(COUNTRY_STATE_LOOKUP[form.country ?? ""] ?? []).map((state: string)=><option key={state} value={state}/>)}</datalist></label>
          <div className="grid grid-cols-3 gap-2"><label className="block text-sm font-semibold">Day<Field className="mt-1" type="number" min="1" max="31" value={form.birthDay ?? ""} required onChange={(event) => { const raw=event.target.value; const day=raw===""?undefined:Number(raw); setForm({ ...form, birthDay: day, age: form.birthYear&&form.birthMonth&&day ? calculateAgeFromBirthDate(form.birthYear,form.birthMonth,day) : 0 }); }} /></label><label className="block text-sm font-semibold">Month<select className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm" value={form.birthMonth ?? ""} required aria-label="Month of birth" onChange={(event) => { const month=event.target.value===""?undefined:Number(event.target.value); setForm({ ...form, birthMonth: month, age: form.birthYear&&month&&form.birthDay ? calculateAgeFromBirthDate(form.birthYear,month,form.birthDay) : 0 }); }}><option value="">Select month</option>{Array.from({length:12},(_,i)=><option key={i+1} value={i+1}>{new Date(2000,i,1).toLocaleString("en",{month:"long"})}</option>)}</select></label><label className="block text-sm font-semibold">Year<Field className="mt-1" type="number" min="1900" max="2026" value={form.birthYear ?? ""} required onChange={(event) => { const raw=event.target.value; const year=raw===""?undefined:Number(raw); setForm({ ...form, birthYear: year, age: year&&form.birthMonth&&form.birthDay ? calculateAgeFromBirthDate(year,form.birthMonth,form.birthDay) : 0 }); }} /></label></div><p className="text-xs text-muted">Enter your date of birth. {hasCompleteBirthDate ? `Calculated age: ${calculateAgeFromBirthDate(form.birthYear!,form.birthMonth!,form.birthDay!)} years.` : "Your age will be calculated automatically."}</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm font-semibold">
              Gender
              <select
                required
                className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm"
                value={form.gender}
                onChange={(event) => setForm({ ...form, gender: event.target.value })}
              >
                <option value="">Select gender</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
              </select>
            </label>
            
          </div>
          {form.role === "student" ? <label className="block text-sm font-semibold">Academic level<select required className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm" value={form.level} onChange={(event) => setForm({ ...form, level: Number(event.target.value) as Level, academicTrack: Number(event.target.value) === 3 ? form.academicTrack : "" })}>{LEVELS.map((level) => <option key={level.id} value={level.id}>{level.name} · {level.band}</option>)}</select></label> : null}
          {form.role === "parent" ? <>
            <label className="block text-sm font-semibold">Highest academic qualification
              <select required className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm" value={form.parentQualification ?? ""} onChange={(event)=>setForm({...form,parentQualification:event.target.value as RegisterInput["parentQualification"]})}>
                <option value="">Select your highest qualification</option>
                <option value="Primary school graduate">Primary school graduate</option>
                <option value="Secondary school graduate">Secondary school graduate</option>
                <option value="First degree (Bachelor's degree)">First degree (Bachelor's degree)</option>
                <option value="Second degree (Master's degree)">Second degree (Master's degree)</option>
                <option value="Third degree (Doctorate/PhD)">Third degree (Doctorate/PhD)</option>
              </select>
            </label>
            <label className="block text-sm font-semibold">Occupation (optional)
              <Field className="mt-1" placeholder="Enter your occupation" value={form.occupation ?? ""} onChange={(event)=>setForm({...form,occupation:event.target.value})} />
            </label>
            <label className="block text-sm font-semibold">Marital status
              <select required className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm" value={form.maritalStatus ?? ""} onChange={(event)=>setForm({...form,maritalStatus:event.target.value as "Married"|"Divorced"|""})}>
                <option value="">Select marital status</option><option value="Married">Married</option><option value="Divorced">Divorced</option>
              </select>
            </label>
            <label className="block text-sm font-semibold">Number of children
              <Field className="mt-1" type="number" min="0" max="30" value={form.numberOfChildren ?? ""} onChange={(event)=>setForm({...form,numberOfChildren:event.target.value===""?undefined:Number(event.target.value)})} required />
            </label>
            <label className="block text-sm font-semibold">Are you a single parent? (optional)
              <select className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm" value={form.isSingleParent === null || form.isSingleParent === undefined ? "" : form.isSingleParent ? "yes" : "no"} onChange={(event)=>setForm({...form,isSingleParent:event.target.value===""?null:event.target.value==="yes"})}>
                <option value="">Prefer not to answer</option><option value="yes">Yes</option><option value="no">No</option>
              </select>
            </label>
            <label className="block text-sm font-semibold">Do you want to link your children's accounts to this account? (optional)
              <select className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm" value={form.wantsToLinkChildren === null || form.wantsToLinkChildren === undefined ? "" : form.wantsToLinkChildren ? "yes" : "no"} onChange={(event)=>setForm({...form,wantsToLinkChildren:event.target.value===""?null:event.target.value==="yes"})}>
                <option value="">No selection</option><option value="yes">Yes</option><option value="no">No</option>
              </select>
            </label>
            {form.wantsToLinkChildren === true ? <label className="block text-sm font-semibold">Child’s Student ID<Field className="mt-1" value={form.requestedChildClinicId ?? ""} onChange={(event) => setForm({ ...form, requestedChildClinicId: event.target.value.toUpperCase() })} placeholder="MCS1234" aria-label="Child Student ID" required /></label> : null}
          </> : null}
          {form.role === "teacher" ? <>
            <Card>
              <h3 className="font-semibold">Teacher registration details</h3>
              <p className="mt-1 text-xs text-muted">These details help Mathematics Clinic understand your teaching background. Teacher approval requires a lapel microphone declaration and Director verification. Paid solver eligibility additionally requires your opt-in and an open assignment service.</p>
              <label className="mt-3 block text-sm font-semibold">Highest degree / teaching qualification
                <select required className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm" value={form.teacherHighestDegree ?? ""} onChange={(event)=>setForm({...form,teacherHighestDegree:event.target.value})}>
                  <option value="">Select highest qualification</option>
                  <option value="NCE">NCE</option><option value="ND">National Diploma (ND)</option><option value="HND">Higher National Diploma (HND)</option>
                  <option value="Bachelor's degree">Bachelor's degree</option><option value="PGDE">Postgraduate Diploma in Education (PGDE)</option>
                  <option value="Master's degree">Master's degree</option><option value="Doctorate/PhD">Doctorate / PhD</option><option value="Other">Other recognised teaching qualification</option>
                </select>
              </label>
              <label className="mt-3 block text-sm font-semibold">Are you a subject teacher or a class teacher?
                <select required className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm" value={form.teacherType ?? ""} onChange={(event)=>setForm({...form,teacherType:event.target.value as "subject_teacher"|"class_teacher"|""})}>
                  <option value="">Choose teacher type</option><option value="subject_teacher">Subject teacher</option><option value="class_teacher">Class teacher</option>
                </select>
              </label>
              <label className="mt-3 block text-sm font-semibold">What was your course of study in school?
                <Field className="mt-1" value={form.teacherCourseOfStudy ?? ""} onChange={(event)=>setForm({...form,teacherCourseOfStudy:event.target.value})} placeholder="e.g. Mathematics Education, Physics, Primary Education" maxLength={120}/>
              </label>
              <label className="mt-3 block text-sm font-semibold">Do you teach Mathematics?
                <select required className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm" value={form.teacherTeachesMathematics === undefined ? "" : form.teacherTeachesMathematics ? "yes" : "no"} onChange={(event)=>setForm({...form,teacherTeachesMathematics:event.target.value===""?undefined:event.target.value==="yes"})}>
                  <option value="">Choose Yes or No</option><option value="yes">Yes</option><option value="no">No</option>
                </select>
              </label>
              <label className="mt-3 block text-sm font-semibold">Are you a Science teacher?
                <select required className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm" value={form.teacherIsScienceTeacher === undefined ? "" : form.teacherIsScienceTeacher ? "yes" : "no"} onChange={(event)=>setForm({...form,teacherIsScienceTeacher:event.target.value===""?undefined:event.target.value==="yes"})}>
                  <option value="">Choose Yes or No</option><option value="yes">Yes, Science teacher</option><option value="no">No, non-Science teacher</option>
                </select>
              </label>
              <label className="mt-4 flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1 size-4" checked={form.solveDifficultQuestionsOptIn === true} onChange={(event)=>setForm({...form,solveDifficultQuestionsOptIn:event.target.checked})}/>
                <span><strong>Solve to Earn</strong><span className="mt-1 block text-xs font-normal text-muted">I want to be considered for paid question solving, submitted assignments, private home lessons and private online lessons. Each service is subject to qualification checks and Director approval.</span></span>
              </label>
            </Card>
          </> : null}
          {form.role === "student" && form.level === 3 ? <label className="block text-sm font-semibold">Senior secondary field of study<select required className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm" value={form.academicTrack ?? ""} onChange={(event) => setForm({ ...form, academicTrack: event.target.value as RegisterInput["academicTrack"] })}><option value="">Choose your field</option><option value="Science">Science</option><option value="Commercial">Commercial</option><option value="Arts">Arts</option></select></label> : null}
          {(form.role === "teacher" || form.role === "parent") ? (
            <label className="block text-sm font-semibold">
              Title
              <select required className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm" value={form.salutation ?? ""} onChange={(event) => setForm({ ...form, salutation: event.target.value as "Mr" | "Miss" | "Mrs" | "" })}>
                <option value="">Select title</option>
                <option value="Mr">Mr</option>
                <option value="Miss">Miss</option>
                <option value="Mrs">Mrs</option>
              </select>
            </label>
          ) : null}
          {isMinor ? (
            <Card>
              <h3 className="font-semibold">Parent or legal guardian consent</h3>
              <p className="mt-1 text-sm text-muted">Because the date of birth entered indicates that this learner is under 18, a parent or legal guardian must complete this section and confirm that they authorise the learner's registration.</p>
              <Field className="mt-2" value={guardianName} onChange={e=>setGuardianName(e.target.value)} placeholder="Parent/guardian full name" aria-label="Parent or guardian full name"/>
              <Field className="mt-2" value={guardianRelationship} onChange={e=>setGuardianRelationship(e.target.value)} placeholder="Relationship to learner (e.g. mother, father, guardian)" aria-label="Relationship to learner"/>
              <Field className="mt-2" type="tel" value={guardianPhone} onChange={e=>setGuardianPhone(e.target.value)} placeholder="Parent/guardian phone number" aria-label="Parent or guardian phone number"/>
              <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 size-4" checked={guardianConsent} onChange={e=>setGuardianConsent(e.target.checked)}/><span>I am the parent or legal guardian named above. I authorise this learner's Mathematics Clinic account and consent to the processing of the learner's information as described in the Privacy Policy.</span></label>
            </Card>
          ) : null}
          <RegistrationAgreement checked={policyAccepted} onChange={setPolicyAccepted}/>
          {!googleSignupRequired ? <>
            <label className="block text-sm font-semibold">
              Create 4-digit PIN
              <SecretField className="mt-1" placeholder="Enter PIN" value={form.pin} onChange={(event) => setForm({ ...form, pin: event.target.value.replace(/\D/g, "").slice(0, 4) })} inputMode="numeric" maxLength={4} aria-label="Create 4-digit PIN" />
            </label>
            <label className="block text-sm font-semibold">
              Confirm 4-digit PIN
              <SecretField className="mt-1" placeholder="Enter the same PIN again" value={confirmPin} onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" maxLength={4} aria-label="Confirm 4-digit PIN" />
            </label>
          </> : null}
          <label className="block text-sm font-semibold">
            Profile portrait (optional)
            <input
              className="mt-1 block w-full text-sm"
              type="file"
              accept="image/*"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                const dataUrl = await compress(file);
                setForm({ ...form, photo: dataUrl });
              }}
            />
          </label>
          {form.photo ? <img src={form.photo} alt="" className="size-16 rounded-full object-cover" /> : null}
          {error ? <p className="text-sm text-miss">{error}</p> : null}
          <Btn type="submit" className="w-full" tone="clinic" disabled={busy}>
            Sign up
          </Btn>
        </form>
      ) : null}

      {createdClinicId ? <Card>
        <h2 className="text-lg font-bold">Your Clinic Number has been created</h2>
        <p className="mt-2 text-sm text-muted">{googleSignupRequired ? "Keep this Clinic number safe. You can sign in with the same Google account you selected. Your phone number is optional." : "Keep this number safe. Use it together with your registered phone number and four-digit PIN when contacting the Clinic."}</p>
        <p className="my-3 rounded-xl bg-mist px-4 py-3 text-center text-2xl font-bold tracking-widest text-clinic">{createdClinicId}</p>
        <Btn type="button" className="w-full" disabled={busy} onClick={async () => { setBusy(true); const message = await activateVerifiedAccount(createdClinicPhoto); setBusy(false); setError(message ?? ""); }}>{busy ? "Opening your account…" : "Continue to Mathematics Clinic"}</Btn>
      </Card> : null}

      {mode === "set-password" ? <form className="mt-6 space-y-3 rounded-2xl border border-line bg-card p-4" onSubmit={async (event) => {
        event.preventDefault();
        if (newPassword.length < 8) { setError("Choose a password with at least 8 characters."); return; }
        if (newPassword !== confirmNewPassword) { setError("The two password entries do not match."); return; }
        if (!supabase) { setError("Secure sign-in is not configured."); return; }
        setBusy(true);
        const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
        if (updateError) { setBusy(false); setError("The Director password could not be saved. Please request a new setup link."); return; }
        await supabase.auth.signOut();
        useClinic.setState({ sessionUserId: null, hubOpen: false, locked: false, liveId: null });
        onPasswordRecoveryComplete?.();
        setBusy(false);
        setNewPassword("");
        setConfirmNewPassword("");
        setPassword("");
        setMode("enter");
        setError("Director access is through Sign in with Google.");
      }}>
        <h2 className="font-semibold">Set Director password</h2>
        <SecretField value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="New password (at least 8 characters)" aria-label="New Director password" autoComplete="new-password" />
        <SecretField value={confirmNewPassword} onChange={(event) => setConfirmNewPassword(event.target.value)} placeholder="Confirm new password" aria-label="Confirm Director password" autoComplete="new-password" />
        {error ? <p className="text-sm text-miss">{error}</p> : null}
        <Btn type="submit" className="w-full" disabled={busy}>{busy ? "Saving password…" : "Save Director password"}</Btn>
      </form> : null}

      {mode === "reset" ? (
        <div className="mt-6 space-y-3 rounded-2xl border border-line bg-card p-4">
          <h2 className="font-semibold">Forgot your Clinic PIN?</h2>
          <p className="text-sm text-muted">Recover access with a one-time email code. If email cannot receive the message, your request goes to the Clinic administrator. Your existing PIN is never sent to anyone.</p>
          {recoveryStep === "identify" ? (
            <form className="space-y-3" onSubmit={async (event) => {
              event.preventDefault(); setBusy(true); setError("");
              const result = await startClinicPinRecovery(recoveryIdentifier);
              setBusy(false);
              if (!result.ok) { setError(result.error); return; }
              if (result.status === "otp_sent") { setRecoveryChallengeId(result.challenge_id); setRecoveryStep("otp"); setError("A one-time code has been sent to your registered verified profile email. It expires in 5 minutes."); }
              else if (result.status === "administrator") { setRecoveryStep("admin"); setError("No verified recovery email is linked to this account. Your request has been sent to the Clinic administrator, who will call you, verify your identity and help you reset your PIN."); }
              else { setError("We could not match those details to an active Clinic account. Check your phone number or Clinic ID."); }
            }}>
              <label className="block text-sm font-semibold">Registered phone number or Clinic ID
                <Field className="mt-1" value={recoveryIdentifier} onChange={(event) => setRecoveryIdentifier(event.target.value)} placeholder="Phone number or e.g. MCP01" aria-label="Registered phone number or Clinic ID" />
              </label>
              {error ? <p role="status" className="text-sm text-clinic">{error}</p> : null}
              <Btn type="submit" className="w-full" disabled={busy || !recoveryIdentifier.trim()}>{busy ? "Checking recovery options…" : "Continue"}</Btn>
            </form>
          ) : null}
          {recoveryStep === "otp" ? (
            <form className="space-y-3" onSubmit={async (event) => {
              event.preventDefault(); setBusy(true); setError("");
              const result = await verifyClinicPinRecoveryOtp(recoveryChallengeId, recoveryOtp);
              setBusy(false);
              if (!result.ok) { setError(result.error); if (result.administrator) setRecoveryStep("admin"); return; }
              setRecoveryRequestId(result.recovery_request_id); setRecoveryStep("new-pin"); setError("Your email code is verified. Choose a new four-digit PIN.");
            }}>
              <label className="block text-sm font-semibold">Six-digit email code
                <Field className="mt-1" inputMode="numeric" maxLength={6} value={recoveryOtp} onChange={(event) => setRecoveryOtp(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="Enter OTP" aria-label="Six-digit email code" />
              </label>
              {error ? <p role="status" className="text-sm text-clinic">{error}</p> : null}
              <Btn type="submit" className="w-full" disabled={busy || recoveryOtp.length !== 6}>{busy ? "Verifying…" : "Verify email code"}</Btn>
              <Btn type="button" tone="ghost" className="w-full" disabled={busy} onClick={async () => {
                setBusy(true); setError("");
                const fallback = await requestClinicPinRecoveryAdminHelp(recoveryChallengeId);
                setBusy(false);
                if (!fallback.ok) { setError(fallback.error); return; }
                setRecoveryStep("admin");
                setError("Your request has been sent to the Clinic administrator. They will verify your identity and help you reset your PIN.");
              }}>I didn't receive the code — contact administrator</Btn>
            </form>
          ) : null}
          {recoveryStep === "new-pin" ? (
            <form className="space-y-3" onSubmit={async (event) => {
              event.preventDefault();
              if (!/^\d{4}$/.test(recoveryNewPin) || recoveryNewPin !== recoveryConfirmPin) { setError("Enter the same four-digit PIN twice."); return; }
              setBusy(true); setError("");
              const result = await resetClinicPinAfterEmailOtp(recoveryChallengeId, recoveryRequestId, recoveryNewPin);
              setBusy(false);
              if (!result.ok) { setError(result.error); return; }
              setRecoveryNewPin(""); setRecoveryConfirmPin(""); setRecoveryOtp(""); setRecoveryStep("identify"); setMode("enter");
              setRecoveryIdentifier(""); setRecoveryChallengeId(""); setRecoveryRequestId("");
              setError("Your Clinic PIN has been reset successfully. Sign in with your new PIN.");
            }}>
              <label className="block text-sm font-semibold">New four-digit PIN
                <SecretField className="mt-1" value={recoveryNewPin} onChange={(event) => setRecoveryNewPin(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" maxLength={4} aria-label="New four-digit PIN" />
              </label>
              <label className="block text-sm font-semibold">Confirm new PIN
                <SecretField className="mt-1" value={recoveryConfirmPin} onChange={(event) => setRecoveryConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" maxLength={4} aria-label="Confirm new PIN" />
              </label>
              {error ? <p role="status" className="text-sm text-clinic">{error}</p> : null}
              <Btn type="submit" className="w-full" disabled={busy || recoveryNewPin.length !== 4 || recoveryConfirmPin.length !== 4}>{busy ? "Saving new PIN…" : "Save new PIN"}</Btn>
            </form>
          ) : null}
          {recoveryStep === "admin" ? (
            <div className="space-y-3">
              <p role="status" className="text-sm text-clinic">{error || "Your request is with the Clinic administrator."}</p>
              <Btn className="w-full" tone="ghost" onClick={() => { setRecoveryStep("identify"); setRecoveryIdentifier(""); setError(""); }}>Start another recovery request</Btn>
            </div>
          ) : null}
        </div>
      ) : null}

      {loginFeedback ? (
        <div role="alert" aria-live="assertive" className="fixed inset-0 z-[150] flex items-center justify-center bg-black/80">
          <div className={`flex size-56 items-center justify-center rounded-full border-8 bg-card shadow-2xl ${loginFeedback === "wrong" ? "border-red-600 text-red-600" : "border-green-600 text-green-600"}`}>
            {loginFeedback === "wrong" ? <X className="size-40" strokeWidth={5} /> : <Check className="size-40" strokeWidth={5} />}
          </div>
        </div>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-4 text-sm font-semibold">
        <button className={mode === "enter" ? "rounded-lg bg-mist px-3 py-2 text-clinic underline underline-offset-4" : "rounded-lg px-3 py-2 text-muted"} onClick={() => { setMode("enter"); setError(""); }}>
          Sign in
        </button>
        <button className={mode === "register" ? "rounded-lg bg-mist px-3 py-2 text-clinic underline underline-offset-4" : "rounded-lg px-3 py-2 text-muted"} onClick={() => { setMode("register"); setError(""); setConfirmPin(""); setPolicyAccepted(false); setGuardianConsent(false); setGuardianName(""); setGuardianRelationship(""); setGuardianPhone(""); }}>
          Sign up
        </button>
        <button className={mode === "reset" ? "rounded-lg bg-mist px-3 py-2 text-clinic underline underline-offset-4" : "rounded-lg px-3 py-2 text-muted underline underline-offset-4"} onClick={() => { setMode("reset"); setRecoveryStep("identify"); setRecoveryIdentifier(""); setRecoveryOtp(""); setRecoveryNewPin(""); setRecoveryConfirmPin(""); setError(""); }}>
          Forgot password?
        </button>
      </div>

    </main>
  );
}

export function LockGate() {
  const remembered = useClinic((s) => s.rememberedId);
  
  const theme = useClinic((s) => s.theme);
  const logo = theme === "soft" ? `${import.meta.env.BASE_URL}brand/logo-dark.jpg` : `${import.meta.env.BASE_URL}brand/logo.jpg`;
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center bg-paper px-6 text-center">
      <img src={logo} alt="" className="h-24 w-auto bg-black object-contain" />
      <h1 className="mt-4 font-display text-4xl text-navy">Locked</h1>
      <p className="mt-2 text-sm text-muted">{remembered || "Your Clinic account"} is locked on this phone. Enter your registered phone number and 4-digit PIN.</p>
      <form
        className="mt-4 w-full space-y-3"
        onSubmit={async (event) => {
          event.preventDefault();
          const result = await signInClinicWithPhonePin(phone, pin, remembered);
          if (!result.ok) { setError(result.error); return; }
          const message = await activateVerifiedAccount();
          setError(message ?? "");
        }}
      >
        <Field type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} aria-label="Phone number" placeholder="Registered phone number" />
        <SecretField value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" maxLength={4} aria-label="PIN" placeholder="4-digit PIN" />
        {error ? <p className="text-sm text-miss">{error}</p> : null}
        <Btn type="submit" className="w-full">Unlock</Btn>
      </form>
    </main>
  );
}

export function Away() {
  const setHub = useClinic((s) => s.setHub);
  const me = useClinic((s) => s.me());
  const theme = useClinic((s) => s.theme);
  const logo = theme === "soft" ? `${import.meta.env.BASE_URL}brand/logo-dark.jpg` : `${import.meta.env.BASE_URL}brand/logo.jpg`;
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center bg-paper px-6 text-center">
      <img src={logo} alt="" className="h-24 w-auto bg-black object-contain" />
      <h1 className="mt-4 font-display text-4xl text-navy">Outside the hub</h1>
      <p className="mt-2 text-sm text-muted">
        {me?.fullName}, you left with a second press on the double arrow. The register is still yours.
      </p>
      <Btn className="mt-6" onClick={() => setHub(true)}>
        Return to the hub
      </Btn>
    </main>
  );
}


function SecretField({
  className = "",
  ...props
}: ComponentProps<typeof Field>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className={`relative ${className}`}>
      <Field {...props} type={visible ? "text" : "password"} className="pr-12" />
      <button
        type="button"
        className="absolute right-2 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-muted"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? "Hide PIN" : "Show PIN"}
        aria-pressed={visible}
      >
        {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
    </div>
  );
}

function compress(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the portrait."));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 480 / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.72));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
