import { useEffect, useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Btn, Field, Card, ThemeSwitch, primeAudio } from "@/components/clinic/chrome";
import { compactId } from "@/lib/clinic/cloud";
import { loadClinicAdverts, loadClinicAssignments, loadClinicVideoClips } from "@/lib/clinic/backend-auth";
import { useClinic, type RegisterInput } from "@/lib/clinic/store";
import { registerClinicWithPhonePin, signInClinicWithPhonePin, loadVerifiedClinicAccount, loadVerifiedClinicWallet, restoreClinicSession } from "@/lib/auth/clinic-auth";
import type { Person, Role } from "@/lib/clinic/types";
import { LEVELS, type Level } from "@/lib/clinic/types";
import { beginClinicGoogleSignIn, verifyClinicPinAndEnroll } from "@/lib/auth/clinic-auth";
import { supabase } from "@/lib/auth/supabase-client";
import type { Session } from "@supabase/supabase-js";
import { RegistrationAgreement, CLINIC_TERMS_VERSION, CLINIC_PRIVACY_VERSION } from "@/components/clinic/legal";


const COUNTRY_CODES = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
const COUNTRY_NAMES = new Intl.DisplayNames(["en"], { type: "region" });
function calculateAgeFromBirthDate(year:number,month:number,day:number) {
  const now=new Date();
  let age=now.getUTCFullYear()-year;
  if(now.getUTCMonth()+1<month||(now.getUTCMonth()+1===month&&now.getUTCDate()<day))age--;
  return Math.max(0,age);
}

export async function activateVerifiedAccount(photo = ""): Promise<string | null> {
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
  const id = account.clinic_id.replace(/\s+/g, "").toUpperCase();
  const wallet = await loadVerifiedClinicWallet(id);
  if (!wallet.ok) return wallet.error;
  let assignments: Awaited<ReturnType<typeof loadClinicAssignments>> = [];
  let assignmentsWarning = "";
  let adverts: Awaited<ReturnType<typeof loadClinicAdverts>> = [];
  let videos: Awaited<ReturnType<typeof loadClinicVideoClips>> = [];
  try {
    assignments = await loadClinicAssignments();
    adverts = await loadClinicAdverts();
    videos = await loadClinicVideoClips(id);
  } catch {
    assignmentsWarning = "Your account is active, but some shared records could not be refreshed. Check your connection."; 
  }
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
    level: ([1, 2, 3].includes(Number(account.academic_level)) ? Number(account.academic_level) : 1) as Person["level"],
    pinHash: "",
    photo: photo || account.profile_photo_url || "",
    photoStage: account.profile_photo_url ? "assigned" : "cache",
    photoNote: account.profile_photo_url ? "Secure profile image" : "",
    points: wallet.points,
    coins: wallet.coins,
    graduatedYear: null,
    wardId: null,
    createdAt: Date.now(),
    state: account.state ?? "",
    country: account.country ?? "Nigeria",
  };
  const state = useClinic.getState();
  useClinic.setState({
    people: [...state.people.filter((item) => compactId(item.id) !== id), person],
    ledger: wallet.ledger,
    assignments,
    adverts,
    videos,
    syncMessage: assignmentsWarning || state.syncMessage,
    sessionUserId: id,
    hubOpen: true,
    locked: false,
    rememberedId: id,
    activeTab: "home",
  });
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
    const message = await activateVerifiedAccount();
    if (message) clearLocalSession();
    return;
  }
  // Keep a previously verified local session only for a temporary offline
  // check failure. Definitive authentication failures must return to the gate.
  if (/expired|not completed|not configured/i.test(restored.error)) clearLocalSession();
}

export function Gate() {
  
  const theme = useClinic((s) => s.theme);
  const logo = theme === "soft" ? `${import.meta.env.BASE_URL}brand/logo-dark.jpg` : `${import.meta.env.BASE_URL}brand/logo.jpg`;
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  const [mode, setMode] = useState<"enter" | "register" | "reset">("enter");
  const [clinicId, setClinicId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [googleSession, setGoogleSession] = useState(false);
  const [googleClinicId, setGoogleClinicId] = useState("");
  const [googlePin, setGooglePin] = useState("");
  const [policyAccepted,setPolicyAccepted]=useState(false);
  const [guardianConsent,setGuardianConsent]=useState(false);
  const [guardianName,setGuardianName]=useState("");
  const [guardianRelationship,setGuardianRelationship]=useState("");
  const [guardianPhone,setGuardianPhone]=useState("");

  // Resume the Google OAuth callback/session and expose the Clinic PIN step.
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    const revealGoogleVerification = (session: Session | null) => {
      const provider = session?.user?.app_metadata?.provider;
      const identities = session?.user?.identities ?? [];
      if (provider === "google" || identities.some((identity) => identity.provider === "google")) {
        if (alive) {
          setGoogleSession(true);
          setError("");
        }
      }
    };
    void supabase.auth.getSession().then(({ data }) => revealGoogleVerification(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      revealGoogleVerification(session);
    });
    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, []);
  const [form, setForm] = useState<RegisterInput>({
    fullName: "",
    phone: "",
    email: "",
    gender: "",
    salutation: "",
    age: 14,
    level: 1,
    pin: "",
    role: "student",
    photo: "",
    state: "",
    country: "Nigeria",
    birthYear: 2012,
    birthDay: undefined,
    birthMonth: undefined,
  });

  const isMinor = Boolean(form.birthYear && calculateAgeFromBirthDate(form.birthYear,form.birthMonth??1,form.birthDay??1) < 18);

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col bg-paper px-4 py-6">
      <div className="mb-4 flex items-center justify-between">
        <p className="text-xs font-semibold tracking-wide text-muted uppercase">Theme</p>
        <ThemeSwitch />
      </div>
      <img src={logo} alt="Mathematics Clinic" className="mx-auto h-28 w-auto bg-black object-contain" />
      <h1 className="mt-4 text-center font-display text-4xl text-navy">Mathematics Clinic</h1>
      <p className="mt-2 text-center text-sm text-muted">
        Sign in with Google, your registered email address, or phone number and 4-digit PIN.
      </p>



      {mode === "enter" ? (
        <form
          className="mt-6 space-y-3"
          onSubmit={async (event) => {
            event.preventDefault();
            primeAudio();
            setBusy(true);
            const result = await signInClinicWithPhonePin(clinicId, pin, accountId);
            setBusy(false);
            if (!result.ok) { setError(result.error); return; }
            const message = await activateVerifiedAccount();
            setError(message ?? "");
          }}
        >
          <p className="text-center text-xs text-muted">
            Sign in securely with the phone number and 4-digit PIN registered to your Clinic account.
          </p>
          <label className="block text-sm font-semibold">
            Phone number or email
            <Field className="mt-1" type="text" value={clinicId} onChange={(event) => setClinicId(event.target.value)} placeholder="Phone number or registered email" aria-label="Phone number or email" />
          </label>
          <label className="block text-sm font-semibold">
            Clinic ID (only if the phone and PIN identify more than one account)
            <Field className="mt-1" value={accountId} onChange={(event) => setAccountId(event.target.value.toUpperCase())} placeholder="Optional Clinic ID" aria-label="Optional Clinic ID" />
          </label>
          <label className="block text-sm font-semibold">
            4-digit PIN
            <SecretField className="mt-1" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" maxLength={4} aria-label="4-digit PIN" />
          </label>
          {error ? <p className="text-sm text-miss">{error}</p> : null}
          <Btn type="submit" className="w-full" disabled={busy}>
            {busy ? "Signing in…" : "Enter the hub"}
          </Btn>
        </form>
      ) : null}

      {mode === "register" ? (
        <form
          className="mt-6 space-y-3"
          onSubmit={async (event) => {
            event.preventDefault();
            primeAudio();
            if (!policyAccepted) { setError("Please read and accept the Terms of Service and Privacy Policy before registering."); return; }
            if (isMinor && (!guardianConsent || guardianName.trim().length < 2 || guardianRelationship.trim().length < 2 || guardianPhone.replace(/\D/g,"").length < 8)) { setError("A parent or legal guardian must complete the consent details for a minor."); return; }
            if (form.pin !== confirmPin) {
              setError("The two PIN entries do not match. Please enter the same PIN twice.");
              return;
            }
            if (!/^\d{4}$/.test(form.pin)) {
              setError("Your PIN must contain exactly 4 digits.");
              return;
            }
            if (!form.phone.trim() && !form.email.trim()) { setError("Enter either a phone number or an email address."); return; }
            if (!form.fullName.trim()) { setError("Enter your full name."); return; }
            const dob = new Date(Date.UTC(form.birthYear ?? 0, (form.birthMonth ?? 0) - 1, form.birthDay ?? 0));
            if (!form.birthYear || !form.birthMonth || !form.birthDay || dob.getUTCFullYear() !== form.birthYear || dob.getUTCMonth() + 1 !== form.birthMonth || dob.getUTCDate() !== form.birthDay || form.birthYear > 2026) { setError("Enter a valid date of birth (day, month and year)."); return; }
            if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) { setError("Enter a valid email address or leave it blank."); return; }
            setBusy(true);
            const result = await registerClinicWithPhonePin({
              phone: form.phone,
              pin: form.pin,
              role: form.role,
              full_name: form.fullName,
              email: form.email,
              gender: form.gender as "Male" | "Female",
              salutation: form.salutation,
              age: form.age,
              birth_year: form.birthYear ?? 0,
              birth_day: form.birthDay ?? 0,
              birth_month: form.birthMonth ?? 0,
              academic_level: form.level,
              state: form.state,
              country: form.country,
              terms_version: CLINIC_TERMS_VERSION,
              privacy_version: CLINIC_PRIVACY_VERSION,
              payment_policy_version: "2026-12-09-v1",
              guardian_consent: isMinor ? guardianConsent : false,
              guardian_name: isMinor ? guardianName : "",
              guardian_relationship: isMinor ? guardianRelationship : "",
              guardian_phone: isMinor ? guardianPhone : "",
            });
            setBusy(false);
            if (!result.ok) { setError(result.error); return; }
            const message = await activateVerifiedAccount(form.photo);
            setError(message ?? "");
          }}
        >
          <Field placeholder="Full name" value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} aria-label="Full name" />
          <Field type="email" placeholder="Email (optional)" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} aria-label="Email (optional)" />
          <Field type="tel" placeholder="Phone number (optional if email is provided)" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} aria-label="Phone number" />
          <label className="block text-sm font-semibold">Country<select className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm" value={form.country ?? "Nigeria"} onChange={(event) => setForm({ ...form, country: event.target.value, state: "" })} aria-label="Country" required><option value="">Select your country</option>{COUNTRY_CODES.map((code) => <option key={code} value={COUNTRY_NAMES.of(code) ?? code}>{COUNTRY_NAMES.of(code) ?? code}</option>)}</select></label>
          <label className="block text-sm font-semibold">State / Province / Region<Field className="mt-1" placeholder="Enter your state, province or region" value={form.state ?? ""} onChange={(event) => setForm({ ...form, state: event.target.value })} aria-label="State, province or region" /></label>
          <div className="grid grid-cols-3 gap-2"><label className="block text-sm font-semibold">Day<Field className="mt-1" type="number" min="1" max="31" value={form.birthDay ?? ""} required onChange={(event) => setForm({ ...form, birthDay: Math.max(1, Math.min(31, Number(event.target.value) || 1)), age: form.birthYear ? calculateAgeFromBirthDate(form.birthYear,form.birthMonth??1,Math.max(1,Math.min(31,Number(event.target.value)||1))) : form.age })} /></label><label className="block text-sm font-semibold">Month<Field className="mt-1" type="number" min="1" max="12" value={form.birthMonth ?? ""} required onChange={(event) => setForm({ ...form, birthMonth: Math.max(1, Math.min(12, Number(event.target.value) || 1)), age: form.birthYear ? calculateAgeFromBirthDate(form.birthYear,Math.max(1,Math.min(12,Number(event.target.value)||1)),form.birthDay??1) : form.age })} /></label><label className="block text-sm font-semibold">Year<Field className="mt-1" type="number" min="1900" max="2026" value={form.birthYear ?? ""} required onChange={(event) => { const year = Number(event.target.value); const month = form.birthMonth ?? 1; const day = form.birthDay ?? 1; setForm({ ...form, birthYear: year, age: year ? calculateAgeFromBirthDate(year,month,day) : 0 }); }} /></label></div><p className="text-xs text-muted">Enter your date of birth. Age is calculated from the year.</p>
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
          <label className="block text-sm font-semibold">
            Academic level
            <select
              className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm"
              value={form.level}
              onChange={(event) => setForm({ ...form, level: Number(event.target.value) as Level })}
            >
              {LEVELS.map((level) => (
                <option key={level.id} value={level.id}>
                  {level.name} · {level.band}
                </option>
              ))}
            </select>
          </label>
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
          <label className="block text-sm font-semibold">
            Role
            <select
              className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm"
              value={form.role}
              onChange={(event) => { const role = event.target.value as RegisterInput["role"]; setForm({ ...form, role, salutation: role === "student" ? "" : form.salutation }); }}
            >
              <option value="student">Student</option>
              <option value="teacher">Teacher</option>
              <option value="parent">Parent</option>
            </select>
          </label>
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
          <label className="block text-sm font-semibold">
            Create 4-digit PIN
            <SecretField className="mt-1" placeholder="Enter PIN" value={form.pin} onChange={(event) => setForm({ ...form, pin: event.target.value.replace(/\D/g, "").slice(0, 4) })} inputMode="numeric" maxLength={4} aria-label="Create 4-digit PIN" />
          </label>
          <label className="block text-sm font-semibold">
            Confirm 4-digit PIN
            <SecretField className="mt-1" placeholder="Enter the same PIN again" value={confirmPin} onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" maxLength={4} aria-label="Confirm 4-digit PIN" />
          </label>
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
            Create my record
          </Btn>
        </form>
      ) : null}

      {mode === "reset" ? (
        <div className="mt-6 space-y-3 rounded-2xl border border-line bg-card p-4">
          <p className="font-semibold">Free PIN recovery</p>
          <p className="text-sm text-muted">
            Accounts with an email address will receive a one-time code by email. We will not send SMS messages. If the account has no email address, an administrator will handle the request and verify the account manually.
          </p>
          <p className="text-sm text-muted">
            Email OTP delivery and administrator recovery are not connected in this preview yet. No code is generated or displayed by this app, and no PIN is changed here.
          </p>
        </div>
      ) : null}

      {mode === "enter" ? <div className="mt-4 space-y-3"><Btn type="button" tone="paper" className="w-full" onClick={async () => { setBusy(true); const result = await beginClinicGoogleSignIn(); setBusy(false); if (!result.ok) setError(result.error); }}>Continue with Google</Btn>{googleSession ? <div className="space-y-2 rounded-2xl border border-line bg-card p-3"><p className="text-sm font-semibold">Complete Clinic account verification</p><Field placeholder="Clinic ID" value={googleClinicId} onChange={(e) => setGoogleClinicId(e.target.value.toUpperCase())} /><Field placeholder="4-digit Clinic PIN" type="password" inputMode="numeric" value={googlePin} onChange={(e) => setGooglePin(e.target.value.replace(/\D/g, "").slice(0,4))} /><Btn type="button" className="w-full" disabled={busy} onClick={async () => { setBusy(true); const verified = await verifyClinicPinAndEnroll(googleClinicId, googlePin); if (!verified.ok) { setBusy(false); setError(verified.error); return; } const message = await activateVerifiedAccount(); setBusy(false); setError(message ?? ""); }}>Verify and continue</Btn></div> : null}</div> : null}
      <div className="mt-4 flex flex-wrap gap-4 text-sm font-semibold">
        <button className={mode === "enter" ? "rounded-lg bg-mist px-3 py-2 text-clinic underline underline-offset-4" : "rounded-lg px-3 py-2 text-muted"} onClick={() => { setMode("enter"); setError(""); }}>
          Sign in
        </button>
        <button className={mode === "register" ? "rounded-lg bg-mist px-3 py-2 text-clinic underline underline-offset-4" : "rounded-lg px-3 py-2 text-muted"} onClick={() => { setMode("register"); setError(""); setConfirmPin(""); setPolicyAccepted(false); setGuardianConsent(false); setGuardianName(""); setGuardianRelationship(""); setGuardianPhone(""); }}>
          Register
        </button>
        <button className={mode === "reset" ? "rounded-lg bg-mist px-3 py-2 text-clinic underline underline-offset-4" : "rounded-lg px-3 py-2 text-muted underline underline-offset-4"} onClick={() => { setMode("reset"); setError(""); }}>
          Reset PIN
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
