import { useEffect, useRef, useState, type ReactNode } from "react";
import { BookOpen, GraduationCap, Home, Users, LockKeyhole } from "lucide-react";
import { getMyClinicStaffAccess, loadSignedInClinicPerson } from "@/lib/clinic/backend-auth";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";

type PreviewRole = "director" | "student" | "parent" | "teacher";
type SwitchAudit = { id: number; target_clinic_id: string; target_role: string; action: string; created_at: string; full_name?: string; account_status?: string };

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
        {switchError ? <p role="alert" className="mb-2 rounded-lg bg-red-500/10 p-2 text-xs text-red-700">{switchError}</p> : null}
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
        {!actingAs && active !== "director" ? <div className="mt-3 space-y-3 rounded-xl border border-clinic/30 bg-mist p-3" role="tabpanel" aria-label={"Open " + active + " account"}>
          <div>
            <p className="text-sm font-bold text-navy">Open a real {active} account</p>
            <p className="mt-1 text-xs leading-5 text-muted">Enter the Clinic ID below, or choose someone from your saved account history.</p>
          </div>
          <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); if (clinicId.trim() && !switching) void switchAccount(); }}>
            <input aria-label={active + " Clinic ID"} value={clinicId} onChange={(event) => setClinicId(event.target.value)} placeholder={"Enter " + active + " Clinic ID"} autoCapitalize="characters" autoCorrect="off" enterKeyHint="go" className="min-h-12 w-full min-w-0 flex-1 rounded-xl border border-line bg-card px-3 py-3 text-base" />
            <button type="submit" disabled={switching || !clinicId.trim()} className="min-h-12 w-full rounded-xl bg-clinic px-4 py-3 text-sm font-bold text-white disabled:opacity-50 sm:w-auto">{switching ? "Opening…" : "Open " + active}</button>
          </form>
          {switchError ? <p role="alert" className="rounded-lg bg-red-500/10 p-2 text-xs text-red-700">{switchError}</p> : null}
          <details className="rounded-xl border border-line bg-card px-3 py-2" open={switchAudit.length > 0}>
            <summary className="cursor-pointer text-sm font-bold text-navy">Previously opened accounts ({switchAudit.length})</summary>
            <div className="mt-2 max-h-64 space-y-2 overflow-y-auto">
              {switchAudit.length ? switchAudit.map((entry) => <button key={entry.target_clinic_id} type="button" onClick={() => { setActive(entry.target_role === "student" || entry.target_role === "parent" || entry.target_role === "teacher" ? entry.target_role : active); setClinicId(entry.target_clinic_id); setSwitchError(""); }} className="flex w-full items-center justify-between gap-2 rounded-lg border border-line bg-mist p-3 text-left">
                <span className="min-w-0">
                  <span className="block break-words text-sm font-bold text-navy">{entry.target_clinic_id} — {entry.full_name || "Name unavailable"}</span>
                  <span className="mt-0.5 block text-xs capitalize text-muted">{entry.target_role}{entry.account_status === "active" ? "" : " · " + (entry.account_status || "status unknown")}</span>
                </span>
                <span className="shrink-0 text-xs font-semibold text-clinic">Select</span>
              </button>) : <p className="py-2 text-xs text-muted">Accounts you successfully open will be saved here for quick access.</p>}
            </div>
          </details>
        </div> : null}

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
        <section role="tabpanel" aria-label={"Open real " + active + " account"} className="space-y-3 rounded-2xl border border-line bg-card p-4">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-clinic/10 p-2 text-clinic"><LockKeyhole size={20} /></div>
            <div>
              <h2 className="text-lg font-bold text-navy">Ready to open the real {active} account</h2>
              <p className="mt-1 text-sm leading-6 text-muted">Enter the Clinic ID in the box above and tap Open {active}. The member's actual profile, dashboard, lessons, records and permissions will load after secure sign-in.</p>
            </div>
          </div>
          <p className="rounded-xl border border-clinic/20 bg-clinic/5 p-3 text-xs leading-5 text-muted">This waiting screen is not a preview and does not contain another person's records. It will be replaced by the real account when the Clinic ID is accepted.</p>
        </section>
      )}
    </div>
  );
}
