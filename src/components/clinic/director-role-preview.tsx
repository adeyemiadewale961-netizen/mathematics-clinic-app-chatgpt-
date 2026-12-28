import { useEffect, useRef, useState, type ReactNode } from "react";
import { BookOpen, ClipboardList, GraduationCap, Home, Users, Eye, LockKeyhole, Bell, CalendarDays, CalendarClock, ChartNoAxesColumnIncreasing, Trophy, Video, Heart, BarChart3 } from "lucide-react";
import { getMyClinicStaffAccess, loadSignedInClinicPerson } from "@/lib/clinic/backend-auth";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";
import { DirectorPricingManager } from "@/components/clinic/director-pricing-manager";

type PreviewRole = "director" | "student" | "parent" | "teacher";
type SwitchAudit = { id: number; target_clinic_id: string; target_role: string; action: string; created_at: string };

const ROLE_CONTENT: Record<Exclude<PreviewRole, "director">, {
  title: string;
  subtitle: string;
  items: { icon: typeof Home; title: string; detail: string }[];
}> = {
  student: {
    title: "Student home preview",
    subtitle: "The student-facing experience, shown without signing in as or accessing another student.",
    items: [
      { icon: BookOpen, title: "Lessons", detail: "Official Mathematics Clinic topics, subtopics and lesson videos." },
      { icon: ClipboardList, title: "Practice and assignments", detail: "Practice questions, classwork and assigned tasks." },
      { icon: Trophy, title: "Competitions", detail: "Available competitions, attempts and results." },
      { icon: ChartNoAxesColumnIncreasing, title: "Progress", detail: "Learning progress, achievements and reports." },
      { icon: Video, title: "Live invited tutorials", detail: "Invitations to eligible teacher-led live classes." },
      { icon: Bell, title: "Notifications and TTT", detail: "Student notifications and personal timetable." },
    ],
  },
  parent: {
    title: "Parent home preview",
    subtitle: "The parent-facing experience. This preview does not reveal any child's private records.",
    items: [
      { icon: Users, title: "Linked children", detail: "Switch between children who have securely linked their accounts." },
      { icon: ChartNoAxesColumnIncreasing, title: "Progress reports", detail: "Review each linked child's learning progress." },
      { icon: CalendarClock, title: "Private lessons", detail: "Request and manage lessons for a child." },
      { icon: Heart, title: "Family hub", detail: "Family support and parent-child account tools." },
      { icon: Bell, title: "Parent notifications", detail: "Receive relevant updates for linked children." },
    ],
  },
  teacher: {
    title: "Teacher home preview",
    subtitle: "The teacher-facing experience, without granting teacher permissions or starting a class.",
    items: [
      { icon: GraduationCap, title: "Teacher profile", detail: "Approved teaching level, profile and teacher identity." },
      { icon: Video, title: "My tutorials", detail: "Schedule classes, manage invitations and access recordings." },
      { icon: ClipboardList, title: "Assignments", detail: "Review eligible student work and teacher tasks." },
      { icon: Users, title: "Students and mentees", detail: "Manage authorised student relationships." },
      { icon: BookOpen, title: "Teaching resources", detail: "Access approved lessons and teaching materials." },
      { icon: Bell, title: "Teacher notifications", detail: "Receive class, task and account updates." },
    ],
  },
};

export function DirectorRolePreview({ children }: { children: ReactNode }) {
  const [allowed, setAllowed] = useState(false);
  const [checked, setChecked] = useState(false);
  const [active, setActive] = useState<PreviewRole>("director");
  const [clinicId, setClinicId] = useState("");
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState("");
  const [switchAudit, setSwitchAudit] = useState<SwitchAudit[]>([]);
  const [actingAs, setActingAs] = useState<{ clinicId: string; fullName: string; role: PreviewRole } | null>(null);
  const directorSession = useRef<{ access_token: string; refresh_token: string } | null>(null);

  useEffect(() => {
    let live = true;
    void getMyClinicStaffAccess()
      .then((access) => { if (live) setAllowed(access.isDirector); })
      .catch(() => { if (live) setAllowed(false); })
      .finally(() => { if (live) setChecked(true); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!allowed || actingAs || !supabase) return;
    let active = true;
    void supabase.functions.invoke("director-account-switch", { body: { action: "audit" } })
      .then(({ data, error }) => { if (active && !error && data?.ok) setSwitchAudit((data.audit ?? []) as SwitchAudit[]); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [allowed, actingAs]);

  const applyPerson = (person: Awaited<ReturnType<typeof loadSignedInClinicPerson>>) => {
    useClinic.setState((state) => ({
      people: [...state.people.filter((item) => item.id !== person.id), person],
      sessionUserId: person.id,
      hubOpen: true,
      locked: false,
      activeTab: "home",
      stacks: { ...state.stacks, home: [{ name: "home" }] },
      recallTarget: null,
      paperTab: null,
      lessonHold: null,
    }));
  };

  const switchAccount = async () => {
    if (!supabase || !clinicId.trim() || active === "director") return;
    setSwitching(true); setSwitchError("");
    let targetSessionEstablished = false;
    try {
      if (!directorSession.current) {
        const { data, error } = await supabase.auth.getSession();
        if (error || !data.session) throw new Error("The Global Director session could not be preserved.");
        directorSession.current = { access_token: data.session.access_token, refresh_token: data.session.refresh_token };
      }
      const { data, error } = await supabase.functions.invoke("director-account-switch", {
        body: { action: "switch", clinic_id: clinicId.trim().toUpperCase() },
      });
      if (error || !data?.ok || !data.hashed_token) throw new Error(data?.error || "Account switching could not be completed.");
      if (data.account_role !== active) throw new Error("That Clinic ID belongs to a " + String(data.account_role || "different") + " account. Select the matching tab and enter its Clinic ID.");
      const verified = await supabase.auth.verifyOtp({ token_hash: data.hashed_token, type: "magiclink" });
      if (verified.error) throw new Error("The temporary account session could not be verified. Please try again.");
      targetSessionEstablished = true;
      const person = await loadSignedInClinicPerson();
      const role = person.role === "student" || person.role === "parent" || person.role === "teacher" ? person.role : "director";
      applyPerson(person);
      setActingAs({ clinicId: person.id, fullName: person.fullName, role });
      setActive(role);
      setClinicId("");
    } catch (error) {
      let message = error instanceof Error ? error.message : "Account switching failed.";
      // Treat switching as a transaction: if target sign-in succeeds but account
      // loading fails, restore the saved Director session so the next attempt works.
      if (targetSessionEstablished && directorSession.current) {
        const restored = await supabase.auth.setSession(directorSession.current);
        if (restored.error) {
          message += " Your Director session could not be restored automatically; please sign in again.";
        }
      }
      setSwitchError(message);
    } finally { setSwitching(false); }
  };

  const returnToDirector = async () => {
    if (!supabase || !directorSession.current) return;
    setSwitching(true); setSwitchError("");
    try {
      const { error } = await supabase.auth.setSession(directorSession.current);
      if (error) throw new Error("The saved Director session could not be restored. Please sign in again.");
      const person = await loadSignedInClinicPerson();
      applyPerson(person);
      directorSession.current = null;
      setActingAs(null);
      setActive("director");
    } catch (error) {
      setSwitchError(error instanceof Error ? error.message : "Could not return to the Director account.");
    } finally { setSwitching(false); }
  };

  if (!checked || !allowed) return <>{children}</>;

  const tabs: { id: PreviewRole; label: string; icon: typeof Home }[] = [
    { id: "director", label: "Director", icon: Home },
    { id: "student", label: "Student", icon: BookOpen },
    { id: "parent", label: "Parent", icon: Users },
    { id: "teacher", label: "Teacher", icon: GraduationCap },
  ];

  return (
    <div className="space-y-3">
      <section className="rounded-2xl border border-clinic/30 bg-card p-3 shadow-sm">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-navy">Account experience</p>
            <p className="text-xs text-muted">{actingAs ? "Signed in as " + actingAs.fullName + " · " + actingAs.clinicId : "Global Director · switch into a real account"}</p>
          </div>
          <span className="rounded-full bg-clinic/10 px-2 py-1 text-[10px] font-bold text-clinic">{actingAs ? "ACCOUNT SESSION" : "DIRECTOR ACCESS"}</span>
        </div>
        {actingAs ? <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-clinic/30 bg-clinic/5 p-2">
          <p className="text-xs font-semibold text-navy">Testing {actingAs.role} account: {actingAs.fullName}</p>
          <button type="button" disabled={switching} onClick={() => void returnToDirector()} className="rounded-lg bg-clinic px-3 py-2 text-xs font-bold text-white">Return to Director</button>
        </div> : null}
        {!actingAs && active !== "director" ? <div className="mb-2 space-y-2 rounded-xl border border-clinic/20 bg-mist p-3">
          <p className="text-xs font-semibold text-navy">Open a real {active} account</p>
          <p className="text-[11px] leading-5 text-muted">Select the {active} tab, enter that person's Clinic ID, and open their actual Mathematics Clinic account. Their own profile, lessons, dashboard, records and role permissions will load.</p>
          <div className="flex gap-2">
            <input aria-label={active + " Clinic ID"} value={clinicId} onChange={(event) => setClinicId(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && clinicId.trim() && !switching) { event.preventDefault(); void switchAccount(); } }} placeholder={"Enter " + active + " Clinic ID"} autoCapitalize="characters" autoCorrect="off" enterKeyHint="go" className="min-w-0 flex-1 rounded-xl border border-line bg-card px-3 py-2 text-sm" />
            <button type="button" disabled={switching || !clinicId.trim()} onClick={() => void switchAccount()} className="rounded-xl bg-clinic px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{switching ? "Opening…" : "Open " + active}</button>
          </div>
        </div> : null}
        {switchError ? <p role="alert" className="mb-2 rounded-lg bg-red-500/10 p-2 text-xs text-red-700">{switchError}</p> : null}
        {!actingAs ? <details className="mb-2 rounded-xl border border-line bg-mist px-3 py-2">
          <summary className="cursor-pointer text-xs font-bold text-navy">Recent account-switch history ({switchAudit.length})</summary>
          <div className="mt-2 space-y-2">
            {switchAudit.length ? switchAudit.slice(0, 10).map((entry) => <div key={entry.id} className="flex items-center justify-between gap-3 border-t border-line pt-2 text-xs">
              <span className="font-semibold text-navy">{entry.target_clinic_id} · {entry.target_role}</span>
              <time className="shrink-0 text-muted">{new Date(entry.created_at).toLocaleString()}</time>
            </div>) : <p className="pt-2 text-xs text-muted">No account switches have been recorded yet.</p>}
          </div>
        </details> : null}
        <div className="flex gap-1.5 overflow-x-auto overscroll-x-contain pb-1 snap-x snap-mandatory" role="tablist" aria-label="Account experience preview" style={{ WebkitOverflowScrolling: "touch" }}>
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const selected = active === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => { if (actingAs) { if (tab.id === "director") void returnToDirector(); else setActive(actingAs.role); } else { setActive(tab.id); setClinicId(""); setSwitchError(""); } }}
                className={`flex min-h-14 min-w-[76px] shrink-0 snap-start flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 text-xs font-bold transition ${selected ? "bg-clinic text-white shadow" : "border border-line bg-mist text-ink"}`}
              >
                <Icon size={17} />
                {tab.label}
              </button>
            );
          })}
        </div>
      </section>

      {actingAs ? (
        <div role="tabpanel" aria-label={actingAs.role + " account"}>
          {children}
        </div>
      ) : active === "director" ? (
        <div role="tabpanel" aria-label="Director account">
          {children}
        </div>
      ) : (
        <section role="tabpanel" className="space-y-3 rounded-2xl border border-line bg-card p-4">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-clinic/10 p-2 text-clinic"><Eye size={20} /></div>
            <div>
              <h2 className="text-lg font-bold text-navy">{ROLE_CONTENT[active].title}</h2>
              <p className="mt-1 text-xs leading-5 text-muted">{ROLE_CONTENT[active].subtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-800">
            <LockKeyhole size={15} />
            Read-only preview. No account switching, payments, messages or changes are enabled.
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {ROLE_CONTENT[active].items.map((item) => {
              const Icon = item.icon;
              return (
                <article key={item.title} className="flex gap-3 rounded-xl border border-line bg-mist p-3">
                  <div className="mt-0.5 text-clinic"><Icon size={18} /></div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-navy">{item.title}</h3>
                    <p className="mt-1 text-xs leading-5 text-muted">{item.detail}</p>
                  </div>
                </article>
              );
            })}
          </div>
          <p className="text-[11px] leading-5 text-muted">
            This first preview build shows the role-specific navigation and feature areas using safe descriptive content. It does not impersonate a real user or expose live student, parent or teacher records.
          </p>
        </section>
      )}
    </div>
  );
}
