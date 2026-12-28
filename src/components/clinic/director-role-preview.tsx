import { useEffect, useRef, useState, type ReactNode } from "react";
import { BookOpen, GraduationCap, Home, Users, Trophy, ClipboardCheck, MessageCircle, HeartHandshake, Megaphone, Bell, BarChart3, CalendarClock, FlaskConical, LayoutGrid } from "lucide-react";
import { TABS, DEFAULT_MAIN_TABS, type TabId } from "@/lib/clinic/types";
import { getMyClinicStaffAccess, loadSignedInClinicPerson } from "@/lib/clinic/backend-auth";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";

type PreviewRole = "director" | "student" | "parent" | "teacher";
type SwitchAudit = { id: number; target_clinic_id: string; target_role: string; action: string; created_at: string; full_name?: string; account_status?: string };

function DirectorReturnButton({ onReturn, disabled }: { onReturn: () => void; disabled: boolean }) {
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const drag = useRef<{ pointerId: number; dx: number; dy: number; moved: boolean } | null>(null);
  return <>
    <style>{`@keyframes mc-director-return-pulse { 0%, 48% { background:#c62828; box-shadow:0 0 0 0 rgba(198,40,40,.55); } 49%,100% { background:#8f1010; box-shadow:0 0 0 7px rgba(198,40,40,.08); } }`}</style>
    <button type="button" disabled={disabled} aria-label="Return"
      onPointerDown={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        drag.current = { pointerId: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top, moved: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const current = drag.current;
        if (!current || current.pointerId !== event.pointerId) return;
        const dx = event.clientX - current.dx, dy = event.clientY - current.dy;
        if (Math.abs(dx - (position?.left ?? event.currentTarget.getBoundingClientRect().left)) > 4 || Math.abs(dy - (position?.top ?? event.currentTarget.getBoundingClientRect().top)) > 4) current.moved = true;
        if (current.moved) setPosition({ left: Math.max(0, Math.min(window.innerWidth - 58, dx)), top: Math.max(8, Math.min(window.innerHeight - 70, dy)) });
      }}
      onPointerUp={(event) => {
        const current = drag.current;
        if (current?.pointerId === event.pointerId) {
          const moved = current.moved;
          drag.current = null;
          if (!moved) onReturn();
        }
      }}
      onPointerCancel={() => { drag.current = null; }}
      style={{ position:"fixed", left:position?.left, top:position?.top, right:position ? "auto" : 16, bottom:position ? "auto" : "calc(env(safe-area-inset-bottom) + 84px)", zIndex:95, touchAction:"none", animation:"mc-director-return-pulse .85s steps(1,end) infinite" }}
      className="flex size-14 items-center justify-center rounded-full border-2 border-white text-white shadow-2xl disabled:opacity-60">
      <Home size={25} strokeWidth={3} />
    </button>
  </>;
}

export function DirectorRolePreview({ children }: { children: ReactNode }) {
  const [allowed, setAllowed] = useState(false);
  const [checked, setChecked] = useState(false);
  const [active, setActive] = useState<PreviewRole>("director");
  const [clinicId, setClinicId] = useState("");
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState("");
  const [switchAudit, setSwitchAudit] = useState<SwitchAudit[]>([]);
  const [actingAs, setActingAs] = useState<{ clinicId: string; fullName: string; role: PreviewRole } | null>(null);
  const [savedMembers, setSavedMembers] = useState<Partial<Record<"student" | "parent" | "teacher", { clinicId: string; fullName: string; role: PreviewRole }>>>({});
  const memberSessions = useRef<Partial<Record<"student" | "parent" | "teacher", { session: { access_token: string; refresh_token: string }; snapshot: ReturnType<typeof useClinic.getState> }>>>({});
  const directorSession = useRef<{ access_token: string; refresh_token: string } | null>(null);
  const directorSnapshot = useRef<ReturnType<typeof useClinic.getState> | null>(null);
  const memberSnapshot = useRef<ReturnType<typeof useClinic.getState> | null>(null);
  const memberMode = useRef(false);
  const memberTab = useClinic((state) => state.activeTab);
  const [directorTab, setDirectorTab] = useState<TabId>("home");

  useEffect(() => {
    let live = true;
    let attempts = 0;
    let checking = false;
    let timer: number | undefined;
    const checkAccess = async () => {
      if (!live || checking) return;
      checking = true;
      try {
        // ClinicRoot may render a cached account before Supabase has restored
        // its session. Do not permanently hide Director tools during that gap.
        const { data } = await supabase!.auth.getSession();
        if (!data.session?.user) {
          checking = false;
          attempts += 1;
          if (attempts < 40 && live) timer = window.setTimeout(checkAccess, 300);
          else if (live) setChecked(true);
          return;
        }
        const access = await getMyClinicStaffAccess();
        if (live) {
          // Keep the Director shortcut available even when the current auth
          // session is a member account. The server-side restore record is the
          // durable fallback if a browser refresh or token rotation invalidates
          // the locally saved Director refresh token.
          const savedDirector = Boolean(directorSession.current || sessionStorage.getItem("mc-director-return-session-v1"));
          let serverCanRestore = false;
          if (!access.isDirector && !savedDirector) {
            const { data: restoreStatus } = await supabase!.functions.invoke("director-account-switch", {
              body: { action: "restore_status" },
            });
            serverCanRestore = Boolean(restoreStatus?.ok && restoreStatus?.can_restore);
          }
          setAllowed(Boolean(access.isDirector || savedDirector || serverCanRestore));
          setChecked(true);
        }
      } catch {
        attempts += 1;
        if (live && attempts < 3) {
          checking = false;
          timer = window.setTimeout(checkAccess, 700);
          return;
        }
        if (live) {
          // A temporary staff-access lookup failure must never remove the
          // Director's return control while a member session is active. Check
          // the server recovery record as well as the local token.
          const savedDirector = Boolean(directorSession.current || sessionStorage.getItem("mc-director-return-session-v1"));
          let serverCanRestore = false;
          if (!savedDirector) {
            try {
              const { data: restoreStatus } = await supabase!.functions.invoke("director-account-switch", {
                body: { action: "restore_status" },
              });
              serverCanRestore = Boolean(restoreStatus?.ok && restoreStatus?.can_restore);
            } catch { /* Keep the local return path available if recovery status is offline. */ }
          }
          setAllowed(Boolean(savedDirector || serverCanRestore));
          setChecked(true);
        }
      } finally {
        checking = false;
      }
    };
    const subscription = supabase?.auth.onAuthStateChange((_event, session) => {
      if (session?.user && live) {
        if (timer) window.clearTimeout(timer);
        timer = window.setTimeout(() => void checkAccess(), 0);
      }
    }).data.subscription;
    void checkAccess();
    return () => {
      live = false;
      if (timer) window.clearTimeout(timer);
      subscription?.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!allowed || actingAs || !supabase) return;
    let live = true;
    const raw = sessionStorage.getItem("mc-active-preview-session-v1");
    if (!raw) return;
    void (async () => {
      try {
        const saved = JSON.parse(raw) as { role?: PreviewRole; clinicId?: string; access_token?: string; refresh_token?: string };
        if (!saved.role || !["student","parent","teacher"].includes(saved.role) || !saved.clinicId || !saved.access_token || !saved.refresh_token) { sessionStorage.removeItem("mc-active-preview-session-v1"); return; }
        const { data: directorAuth, error: directorError } = await supabase!.auth.getSession();
        if (!live || directorError || !directorAuth.session) return;
        directorSession.current = { access_token: directorAuth.session.access_token, refresh_token: directorAuth.session.refresh_token };
        sessionStorage.setItem("mc-director-return-session-v1", JSON.stringify(directorSession.current));
        const current = useClinic.getState();
        let directorNav: Partial<Pick<typeof current,"activeTab"|"stacks"|"paperTab"|"lessonHold">> = {};
        try { const navRaw = sessionStorage.getItem("mc-director-nav-snapshot-v1"); if (navRaw) directorNav = JSON.parse(navRaw); } catch { sessionStorage.removeItem("mc-director-nav-snapshot-v1"); }
        directorSnapshot.current = { ...current, ...directorNav };
        const memberRole = saved.role as "student" | "parent" | "teacher";
        const restored = await supabase!.auth.setSession({ access_token: saved.access_token, refresh_token: saved.refresh_token });
        if (!live) return;
        if (restored.error || !restored.data.session) {
          sessionStorage.removeItem("mc-active-preview-session-v1");
          setSwitchError("The saved member session has expired. Please reopen that member from the Director account.");
          return;
        }
        const person = await loadSignedInClinicPerson();
        if (!live || person.id !== saved.clinicId || person.role !== saved.role) throw new Error("Saved account verification failed.");
        const snapshot = useClinic.getState();
        memberMode.current = true;
        useClinic.setState({ ...snapshot, people: [...snapshot.people.filter((item) => item.id !== person.id), person], sessionUserId: person.id, hubOpen: true, locked: false });
        memberSnapshot.current = useClinic.getState();
        memberSessions.current[memberRole] = { session: { access_token: restored.data.session.access_token, refresh_token: restored.data.session.refresh_token }, snapshot: useClinic.getState() };
        sessionStorage.setItem("mc-active-preview-session-v1", JSON.stringify({ role: memberRole, clinicId: person.id, access_token: restored.data.session.access_token, refresh_token: restored.data.session.refresh_token }));
        setSavedMembers((items) => ({ ...items, [saved.role as "student"|"parent"|"teacher"]: { clinicId: person.id, fullName: person.fullName, role: saved.role as PreviewRole } }));
        setActingAs({ clinicId: person.id, fullName: person.fullName, role: saved.role });
        setActive(saved.role); setDirectorTab(directorNav.activeTab ?? "home");
      } catch { if (live) { sessionStorage.removeItem("mc-active-preview-session-v1"); setSwitchError("The saved member page could not be restored. The Director account remains available."); } }
    })();
    return () => { live = false; };
  }, [allowed, actingAs]);

  useEffect(() => {
    const unsubscribe = useClinic.subscribe((state) => {
      if (memberMode.current) memberSnapshot.current = state;
      else if (savedMembers) {
        directorSnapshot.current = state;
        if (state.activeTab !== directorTab) setDirectorTab(state.activeTab);
      }
    });
    return unsubscribe;
  }, [savedMembers]);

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

  const switchAccount = async (requestedClinicId = clinicId, requestedRole = active) => {
    if (!supabase || !requestedClinicId.trim() || requestedRole === "director") return;
    setSwitching(true); setSwitchError("");
    let targetSessionEstablished = false;
    try {
      if (!directorSession.current) {
        const { data, error } = await supabase.auth.getSession();
        if (error || !data.session) throw new Error("The Global Director session could not be preserved.");
        directorSession.current = { access_token: data.session.access_token, refresh_token: data.session.refresh_token };
        directorSnapshot.current = useClinic.getState();
        sessionStorage.setItem("mc-director-nav-snapshot-v1", JSON.stringify({ activeTab: directorSnapshot.current.activeTab, stacks: directorSnapshot.current.stacks, paperTab: directorSnapshot.current.paperTab, lessonHold: directorSnapshot.current.lessonHold }));
      }
      if (!actingAs) {
        directorSnapshot.current = useClinic.getState();
        sessionStorage.setItem("mc-director-nav-snapshot-v1", JSON.stringify({ activeTab: directorSnapshot.current.activeTab, stacks: directorSnapshot.current.stacks, paperTab: directorSnapshot.current.paperTab, lessonHold: directorSnapshot.current.lessonHold }));
      }
      if (directorSession.current) sessionStorage.setItem("mc-director-return-session-v1", JSON.stringify(directorSession.current));
      const { data, error } = await supabase.functions.invoke("director-account-switch", {
        body: { action: "switch", clinic_id: requestedClinicId.trim().toUpperCase() },
      });
      if (error || !data?.ok || !data.hashed_token) throw new Error(data?.error || "Account switching could not be completed.");
      if (data.account_role !== requestedRole) throw new Error("That Clinic ID belongs to a " + String(data.account_role || "different") + " account. Select the matching tab and enter its Clinic ID.");
      const verified = await supabase.auth.verifyOtp({ token_hash: data.hashed_token, type: "magiclink" });
      if (verified.error) throw new Error("The temporary account session could not be verified. Please try again.");
      targetSessionEstablished = true;
      memberMode.current = true;
      const person = await loadSignedInClinicPerson();
      const role = person.role === "student" || person.role === "parent" || person.role === "teacher" ? person.role : "director";
      applyPerson(person);
      setActingAs({ clinicId: person.id, fullName: person.fullName, role });
      const { data: memberAuth } = await supabase.auth.getSession();
      if (memberAuth.session && role !== "director") {
        memberSessions.current[role] = { session: { access_token: memberAuth.session.access_token, refresh_token: memberAuth.session.refresh_token }, snapshot: useClinic.getState() };
        sessionStorage.setItem("mc-active-preview-session-v1", JSON.stringify({ role, clinicId: person.id, access_token: memberAuth.session.access_token, refresh_token: memberAuth.session.refresh_token }));
      }
      setSavedMembers((current) => ({ ...current, [role]: { clinicId: person.id, fullName: person.fullName, role } }));
      setActive(role);
      setClinicId("");
      setDirectorTab(directorSnapshot.current?.activeTab ?? "home");
      memberSnapshot.current = useClinic.getState();
    } catch (error) {
      let message = error instanceof Error ? error.message : "Account switching failed.";
      // Treat switching as a transaction: if target sign-in succeeds but account
      // loading fails, restore the saved Director session so the next attempt works.
      if (targetSessionEstablished && directorSession.current) {
        const restored = await supabase.auth.setSession(directorSession.current);
        if (!restored.error) sessionStorage.removeItem("mc-director-return-session-v1");
        memberMode.current = false;
        if (restored.error) {
          message += " Your Director session could not be restored automatically; please sign in again.";
        }
      }
      setSwitchError(message);
    } finally { setSwitching(false); }
  };

  const returnToDirector = async () => {
    if (!supabase || switching) return;
    if (!directorSession.current) {
      try {
        const raw = sessionStorage.getItem("mc-director-return-session-v1");
        if (raw) directorSession.current = JSON.parse(raw) as { access_token: string; refresh_token: string };
      } catch { sessionStorage.removeItem("mc-director-return-session-v1"); }
    }
    setSwitching(true); setSwitchError("");
    try {
      memberMode.current = false;
      let restoredSession: { access_token: string; refresh_token: string } | null = null;
      if (directorSession.current) {
        const localRestore = await supabase.auth.setSession(directorSession.current);
        if (!localRestore.error && localRestore.data.session) restoredSession = localRestore.data.session;
      }
      // The server keeps a protected Director-return record as a second path.
      // Use it when the locally cached refresh token has expired or was rotated.
      if (!restoredSession) {
        const { data, error } = await supabase.functions.invoke("director-account-switch", {
          body: { action: "restore" },
        });
        if (error || !data?.ok || !data.hashed_token) {
          memberMode.current = true;
          throw new Error(data?.error || "The Director return session could not be restored. Please sign in again.");
        }
        const verified = await supabase.auth.verifyOtp({ token_hash: data.hashed_token, type: "magiclink" });
        if (verified.error || !verified.data.session) {
          memberMode.current = true;
          throw new Error("The secure Director return link could not be verified. Please sign in again.");
        }
        restoredSession = verified.data.session;
      }
      directorSession.current = { access_token: restoredSession.access_token, refresh_token: restoredSession.refresh_token };
      sessionStorage.removeItem("mc-director-return-session-v1");
      sessionStorage.removeItem("mc-active-preview-session-v1");
      if (directorSnapshot.current) useClinic.setState(directorSnapshot.current);
      setActingAs(null);
      setActive("director");
    } catch (error) {
      memberMode.current = true;
      setSwitchError(error instanceof Error ? error.message : "Could not return to the Director account.");
    } finally { setSwitching(false); }
  };

  const reopenMember = async (role: "student" | "parent" | "teacher", tab: TabId = "home") => {
    if (!supabase || !directorSession.current) return;
    const cached = memberSessions.current[role];
    const personInfo = savedMembers[role];
    if (!cached || !personInfo) { setActive(role); setClinicId(""); return; }
    setSwitching(true); setSwitchError("");
    try {
      sessionStorage.setItem("mc-director-return-session-v1", JSON.stringify(directorSession.current));
      const { data, error } = await supabase.auth.setSession(cached.session);
      if (error || !data.session) throw new Error("The saved " + role + " session could not be restored. Open the account again using its Clinic ID.");
      cached.session = { access_token: data.session.access_token, refresh_token: data.session.refresh_token };
      sessionStorage.setItem("mc-active-preview-session-v1", JSON.stringify({ role, clinicId: personInfo.clinicId, access_token: data.session.access_token, refresh_token: data.session.refresh_token }));
      memberMode.current = true;
      const person = await loadSignedInClinicPerson();
      useClinic.setState({ ...cached.snapshot, people: [...cached.snapshot.people.filter((item) => item.id !== person.id), person], sessionUserId: person.id, activeTab: tab });
      memberSnapshot.current = useClinic.getState();
      setActingAs({ clinicId: person.id, fullName: person.fullName, role });
      setActive(role);
    } catch (error) {
      setSwitchError(error instanceof Error ? error.message : "Could not reopen the member account.");
      sessionStorage.removeItem("mc-active-preview-session-v1");
      await supabase.auth.setSession(directorSession.current);
      memberMode.current = false; setActingAs(null); setActive("director");
      if (directorSnapshot.current) useClinic.setState(directorSnapshot.current);
    } finally { setSwitching(false); }
  };

  useEffect(() => {
    const onDirectorTab = (event: Event) => {
      const tab = (event as CustomEvent<{ tab: TabId }>).detail?.tab;
      if (!tab) return;
      if (actingAs) {
        memberSnapshot.current = useClinic.getState();
        setDirectorTab(tab);
        void returnToDirector().then(() => useClinic.setState({ activeTab: tab }));
      } else { setDirectorTab(tab); useClinic.setState({ activeTab: tab }); }
    };
    const onDirectorBack = (event: Event) => {
      if (!actingAs) return;
      event.preventDefault();
      void returnToDirector();
    };
    const onMemberSwipe = (event: Event) => {
      const direction = (event as CustomEvent<{ direction: number }>).detail?.direction;
      if (!direction || !actingAs || actingAs.role === "director") return;
      const current = useClinic.getState().activeTab;
      const index = navTabs.findIndex((tab) => tab.id === current);
      const next = navTabs[index + (direction < 0 ? -1 : 1)];
      if (!next) return;
      useClinic.setState({ activeTab: next.id });
      memberSnapshot.current = useClinic.getState();
      const cached = memberSessions.current[actingAs.role];
      if (cached) memberSessions.current[actingAs.role] = { ...cached, snapshot: useClinic.getState() };
    };
    const onMemberTab = (event: Event) => {
      const tab = (event as CustomEvent<{ tab: TabId }>).detail?.tab;
      if (!tab) return;
      if (actingAs) {
        useClinic.setState({ activeTab: tab });
        memberSnapshot.current = useClinic.getState();
        if (supabase && actingAs.role !== "director") void supabase.auth.getSession().then(({ data }) => {
          if (data.session && actingAs.role !== "director") memberSessions.current[actingAs.role] = { session: { access_token: data.session.access_token, refresh_token: data.session.refresh_token }, snapshot: useClinic.getState() };
        });
      } else if (active === "student" || active === "parent" || active === "teacher") void reopenMember(active, tab);
    };
    window.addEventListener("mc-director-back-request", onDirectorBack);
    window.addEventListener("mc-director-nav-select", onDirectorTab);
    window.addEventListener("mc-member-nav-select", onMemberTab);
    window.addEventListener("mc-member-swipe", onMemberSwipe);
    return () => {
      window.removeEventListener("mc-director-back-request", onDirectorBack);
      window.removeEventListener("mc-director-nav-select", onDirectorTab);
      window.removeEventListener("mc-member-nav-select", onMemberTab);
      window.removeEventListener("mc-member-swipe", onMemberSwipe);
    };
  }, [actingAs]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("mc-director-dual-navigation", { detail: { enabled: Boolean(actingAs), actingAs: Boolean(actingAs), role: actingAs?.role ?? "director" } }));
  }, [actingAs, memberTab, directorTab]);

  // Keep the shared audit feed strictly separated by the selected account role.
  const roleAudit = active === "director" ? [] : switchAudit.filter((entry) => entry.target_role === active);

  const navIcons: Record<TabId, typeof Home> = {
    home: Home, more: LayoutGrid, formula: BookOpen, lessons: BookOpen, difficult: ClipboardCheck, competitions: Trophy,
    assignments: ClipboardCheck, chat: MessageCircle, counselor: HeartHandshake,
    sponsor: Megaphone, guide: BookOpen, notifications: Bell, progress: BarChart3,
    leaderboard: Trophy, ttt: CalendarClock, parents: Users, mentees: Users, research: FlaskConical,
  };
  const navTabs = DEFAULT_MAIN_TABS.map((id) => TABS.find((tab) => tab.id === id)).filter((tab): tab is (typeof TABS)[number] => Boolean(tab));
  const renderNav = (kind: "director" | "member", selected: TabId) => (
    <nav aria-label={kind === "director" ? "Director navigation" : "Selected member navigation"} className="flex w-full gap-1 overflow-x-auto overscroll-x-contain border-t border-line bg-card px-2 py-1.5 touch-pan-x" style={{ WebkitOverflowScrolling: "touch" }}>
      {navTabs.map((tab) => {
        const Icon = navIcons[tab.id];
        return <button key={tab.id} type="button" onClick={() => window.dispatchEvent(new CustomEvent(kind === "director" ? "mc-director-nav-select" : "mc-member-nav-select", { detail: { tab: tab.id } }))}
          className={`flex min-h-10 min-w-[62px] shrink-0 flex-col items-center justify-center rounded-xl px-1.5 text-[10px] font-bold ${selected === tab.id ? "bg-clinic text-white" : "text-ink/75"}`}>
          <Icon className="size-5" /><span className="max-w-[68px] text-center leading-tight">{tab.label}</span>
        </button>;
      })}
    </nav>
  );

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
        {!actingAs ? <div className="flex gap-1.5 overflow-x-auto overscroll-x-contain pb-1 snap-x snap-mandatory" role="tablist" aria-label="Account experience preview" style={{ WebkitOverflowScrolling: "touch" }}>
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const selected = active === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={async () => {
                  if (tab.id === "director") { if (actingAs) await returnToDirector(); else { setActive("director"); setClinicId(""); } }
                  else if (actingAs && tab.id !== actingAs.role) {
                    const currentRole = actingAs.role;
                    if (supabase && currentRole !== "director") {
                      const { data } = await supabase.auth.getSession();
                      if (data.session) memberSessions.current[currentRole] = { session: { access_token: data.session.access_token, refresh_token: data.session.refresh_token }, snapshot: useClinic.getState() };
                    }
                    await returnToDirector();
                    if (tab.id === "student" || tab.id === "parent" || tab.id === "teacher") {
                      if (savedMembers[tab.id]) await reopenMember(tab.id);
                      else { setActive(tab.id); setClinicId(""); }
                    }
                  } else if (actingAs && tab.id === actingAs.role) return;
                  else if ((tab.id === "student" || tab.id === "parent" || tab.id === "teacher") && savedMembers[tab.id]) await reopenMember(tab.id);
                  else { setActive(tab.id); setClinicId(""); setSwitchError(""); }
                }}
                className={`flex min-h-14 min-w-[76px] shrink-0 snap-start flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 text-xs font-bold transition ${selected ? "bg-clinic text-white shadow" : "border border-line bg-mist text-ink"}`}
              >
                <Icon size={17} />
                {tab.label}
              </button>
            );
          })}
        </div> : actingAs ? <div className="mb-2 inline-flex items-center rounded-full bg-clinic/10 px-3 py-2 text-xs font-bold capitalize text-clinic" aria-label={actingAs.role + " account tab"}>{actingAs.role} account</div> : null}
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
          <details className="rounded-xl border border-line bg-card px-3 py-2" open={roleAudit.length > 0}>
            <summary className="cursor-pointer text-sm font-bold text-navy">Previously opened {active} accounts ({roleAudit.length})</summary>
            <div className="mt-2 max-h-64 space-y-2 overflow-y-auto">
              {roleAudit.length ? roleAudit.map((entry) => <button key={entry.target_clinic_id} type="button" disabled={switching} onClick={() => { const role = entry.target_role === "student" || entry.target_role === "parent" || entry.target_role === "teacher" ? entry.target_role : active; setActive(role); setClinicId(entry.target_clinic_id); setSwitchError(""); void switchAccount(entry.target_clinic_id, role); }} className="flex w-full items-center justify-between gap-2 rounded-lg border border-line bg-mist p-3 text-left disabled:opacity-50">
                <span className="min-w-0">
                  <span className="block break-words text-sm font-bold text-navy">{entry.target_clinic_id} — {entry.full_name || "Name unavailable"}</span>
                  <span className="mt-0.5 block text-xs capitalize text-muted">{entry.target_role}{entry.account_status === "active" ? "" : " · " + (entry.account_status || "status unknown")}</span>
                </span>
                <span className="shrink-0 text-xs font-semibold text-clinic">Select</span>
              </button>) : <p className="py-2 text-xs text-muted">No previously opened {active} accounts. Only {active} Clinic IDs will appear in this tab.</p>}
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
      ) : null}
      {actingAs ? <div className="fixed inset-x-0 bottom-0 z-[70] pb-[env(safe-area-inset-bottom)]">
        {renderNav("member", memberTab)}
      </div> : null}
      {actingAs ? <div className="h-16" aria-hidden="true" /> : null}
      <DirectorReturnButton onReturn={() => void returnToDirector()} disabled={switching} />
    </div>
  );
}
