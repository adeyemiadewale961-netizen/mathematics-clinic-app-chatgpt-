import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  BarChart3, BookOpen, HeartHandshake, MessagesSquare, Trophy, Users, Video,
  HandHeart, Bell, ClipboardList, GraduationCap, Medal, Timer, BookMarked,
} from "lucide-react";
import { Btn, Card, Charge, Shown } from "@/components/clinic/chrome";
import { screenTitle, useClinic } from "@/lib/clinic/store";
import { CustomerMenuGrid } from "@/components/clinic/customer-menu-grid";
import { supabase } from "@/lib/auth/supabase-client";
import { listClinicNotifications } from "@/lib/clinic/workflows";
import type { Screen } from "@/lib/clinic/types";

const FamilyHub = lazy(() => import("@/components/clinic/family-hub").then((module) => ({ default: module.FamilyHub })));
const TeacherHub = lazy(() => import("@/components/clinic/teacher-hub").then((module) => ({ default: module.TeacherHub })));

export function HomeScreen() {
  const me = useClinic((s) => s.me());
  const [section,setSection] = useState<"student"|"parent"|"teacher">("student");
  const sections = me?.role === "student"
    ? [{id:"student" as const,label:"Student Home"},{id:"parent" as const,label:"Parent"},{id:"teacher" as const,label:"Teacher"}]
    : me?.role === "parent"
      ? [{id:"student" as const,label:"Home"},{id:"parent" as const,label:"Parent"}]
      : me?.role === "teacher"
        ? [{id:"student" as const,label:"Home"},{id:"teacher" as const,label:"Teacher"}]
        : [];
  return <div className="space-y-3">
    {sections.length ? <div className="grid grid-cols-3 gap-1 rounded-xl bg-mist p-1" aria-label="Home sections">
      {sections.map(item=><button key={item.id} type="button" aria-pressed={section===item.id} onClick={()=>setSection(item.id)} className={"min-h-11 rounded-lg border-2 px-2 text-xs font-extrabold transition-colors "+(section===item.id?"border-clinic bg-clinic text-white shadow-md":"border-line bg-card text-ink")}>{item.label}</button>)}
    </div> : null}
    {section==="parent" ? <Suspense fallback={<div className="rounded-xl border border-line bg-card p-3 text-sm text-muted">Opening parent desk…</div>}><FamilyHub/></Suspense> : section==="teacher" ? <Suspense fallback={<div className="rounded-xl border border-line bg-card p-3 text-sm text-muted">Opening teacher desk…</div>}><TeacherHub/></Suspense> : <HomeDashboard/>}
  </div>;
}

function HomeDashboard() {
  const me = useClinic((s) => s.me());
  const attempts = useClinic((s) => s.attempts);
  const push = useClinic((s) => s.push);
  const setTab = useClinic((s) => s.setTab);
  const shown = useClinic((s) => s.shown);
  const recallTarget = useClinic((s) => s.recallTarget);
  const resumeRecall = useClinic((s) => s.resumeRecall);
  const setRecallTarget = useClinic((s) => s.setRecallTarget);
  const recallTouchStart = useRef<number | null>(null);
  const [showResumePrompt, setShowResumePrompt] = useState(() => {
    if (!recallTarget) return false;
    try {
      if (window.sessionStorage.getItem("mc-resume-prompt-shown") === "1") return false;
      window.sessionStorage.setItem("mc-resume-prompt-shown", "1");
    } catch {
      // If session storage is unavailable, still show the one-time prompt for this Home mount.
    }
    return true;
  });
  const dismissRecall = useCallback(() => { setShowResumePrompt(false); setRecallTarget(null); }, [setRecallTarget]);
  const [pendingParentTask, setPendingParentTask] = useState(false);
  const [pendingTeacherTask, setPendingTeacherTask] = useState(false);
  const [pendingChatMessages, setPendingChatMessages] = useState(false);
  const [pendingCareMessages, setPendingCareMessages] = useState(false);

  useEffect(() => {
    if (!recallTarget) return;
    const timer = window.setTimeout(dismissRecall, 5 * 60 * 1000);
    return () => window.clearTimeout(timer);
  }, [recallTarget, dismissRecall]);

  useEffect(() => {
    if (!me) return;
    let active=true;
    let inFlight=false;
    const refreshTaskAlerts=async()=>{
      if(inFlight || document.visibilityState!=="visible") return;
      inFlight=true;
      try {
        const result=await listClinicNotifications();
        if(!active)return;
        const unread=result.notifications.filter((item)=>!item.read_at);
        const types=unread.map((item)=>{
          const payload=item.payload&&typeof item.payload==="object"?item.payload as Record<string,unknown>:{};
          return String(payload.type??"");
        });
        setPendingParentTask(types.some((type)=>["parent_task","parent_task_due","parent_task_completed","ttt_alarm_response"].includes(type)));
        setPendingTeacherTask(types.some((type)=>["mentor_task","mentor_task_completed","mentor_task_due"].includes(type)));
      } catch {/* Keep the previous home alert state until the next refresh. */}
      finally { inFlight=false; }
    };
    const onResume=()=>{if(document.visibilityState==="visible")void refreshTaskAlerts();};
    const initial=window.setTimeout(()=>void refreshTaskAlerts(),5000);
    const timer=window.setInterval(()=>void refreshTaskAlerts(),120000);
    window.addEventListener("mc-notifications-updated",refreshTaskAlerts);
    window.addEventListener("focus",onResume);
    document.addEventListener("visibilitychange",onResume);
    return ()=>{active=false;window.clearTimeout(initial);window.clearInterval(timer);window.removeEventListener("mc-notifications-updated",refreshTaskAlerts);window.removeEventListener("focus",onResume);document.removeEventListener("visibilitychange",onResume);};
  },[me?.id]);

  useEffect(() => {
    const client=supabase;
    if (!me || !client) return;
    let active=true;
    let inFlight=false;
    const refreshUnreadChats=async()=>{
      if(inFlight || document.visibilityState!=="visible") return;
      inFlight=true;
      try {
        const [chat,care]=await Promise.all([
          client.rpc("mc_list_unread_chat_rooms"),
          client.rpc("mc_list_unread_care_messages"),
        ]);
        if(!active)return;
        if(!chat.error)setPendingChatMessages(Array.isArray(chat.data)&&chat.data.some((row:Record<string,unknown>)=>Number(row.unread_count)>0));
        if(!care.error)setPendingCareMessages(Number(care.data)>0);
      } catch {/* Keep the last known unread indicators until the next refresh. */}
      finally { inFlight=false; }
    };
    const onResume=()=>{if(document.visibilityState==="visible")void refreshUnreadChats();};
    const initial=window.setTimeout(()=>void refreshUnreadChats(),8000);
    const timer=window.setInterval(()=>void refreshUnreadChats(),120000);
    window.addEventListener("mc-chat-unread-updated",refreshUnreadChats);
    window.addEventListener("mc-care-unread-updated",refreshUnreadChats);
    window.addEventListener("focus",onResume);
    document.addEventListener("visibilitychange",onResume);
    return ()=>{active=false;window.clearTimeout(initial);window.clearInterval(timer);window.removeEventListener("mc-chat-unread-updated",refreshUnreadChats);
    window.removeEventListener("mc-care-unread-updated",refreshUnreadChats);window.removeEventListener("focus",onResume);document.removeEventListener("visibilitychange",onResume);};
  },[me?.id]);

  if (!me) return null;
  const roleLabel = me.role === "lead" ? "Director account" : me.role === "student" ? "Student account" : me.role === "parent" ? "Parent account" : "Teacher account";
  const mine = attempts.filter((a) => a.userId === me.id);

  const tiles: { id: string; feature: typeof import("@/lib/clinic/types").FEATURES[number]["id"]; label: string; icon: typeof Trophy; screen?: Screen; tab?: typeof import("@/lib/clinic/types").TABS[number]["id"] }[] = [
    { id: "nav.lessons", feature: "nav.lessons", label: "Lessons", icon: BookOpen, tab: "lessons" },
    { id: "nav.competitions", feature: "nav.competitions", label: "Competition", icon: Trophy, tab: "competitions" },
    { id: "nav.difficult", feature: "nav.difficult", label: "Submit Difficult Assignment", icon: ClipboardList, screen: { name: "difficult-assignment" } },
    { id: "nav.assignments", feature: "nav.assignments", label: "Tasks", icon: ClipboardList, tab: "assignments" },
    { id: "nav.progress", feature: "nav.progress", label: "Progress Report", icon: BarChart3, tab: "progress" },
    { id: "nav.leaderboard", feature: "nav.leaderboard", label: "Leaderboard", icon: Medal, tab: "leaderboard" },
    { id: "nav.research", feature: "nav.research", label: "Research", icon: BookMarked, tab: "research" },
    { id: "nav.chat", feature: "nav.chat", label: "Chat", icon: MessagesSquare, tab: "chat" },
    { id: "nav.counselor", feature: "nav.counselor", label: "Customer Care", icon: HeartHandshake, tab: "counselor" },
    { id: "nav.sponsor", feature: "nav.sponsor", label: "Sponsor", icon: HandHeart, tab: "sponsor" },
    { id: "nav.guide", feature: "nav.guide", label: "App Guide", icon: GraduationCap, tab: "guide" },
    { id: "nav.notifications", feature: "nav.notifications", label: "Notifications", icon: Bell, tab: "notifications" },
    { id: "nav.ttt", feature: "nav.ttt", label: "TTT", icon: Timer, tab: "ttt" },
    { id: "nav.parents", feature: "nav.parents", label: "Parents / Children", icon: Users, tab: "parents" },
    { id: "nav.mentees", feature: "nav.mentees", label: "Teachers / Mentees", icon: GraduationCap, tab: "mentees" },
    { id: "home.prayer-time", feature: "nav.home", label: "Prayer Time", icon: HandHeart, screen: { name: "prayer-time" } },
    { id: "home.share-learned", feature: "nav.home", label: "Share what you learned", icon: Video, screen: { name: "share-what-learned" } },
  ];

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between px-1" aria-label={roleLabel}>
        <p className="text-xs font-extrabold uppercase tracking-wide text-clinic">{roleLabel}</p>
        <p className="text-[10px] font-semibold text-muted">Mathematics Clinic</p>
      </div>
      {recallTarget ? (
        <div className="rounded-2xl border border-clinic/40 bg-card px-4 py-3" onTouchStart={(event) => { recallTouchStart.current = event.touches[0]?.clientX ?? null; }} onTouchEnd={(event) => { const start = recallTouchStart.current; const end = event.changedTouches[0]?.clientX; if (start !== null && end !== undefined && Math.abs(end - start) > 65) dismissRecall(); recallTouchStart.current = null; }}>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold text-ink">Recall your last activity</p>
              <p className="truncate text-xs text-muted">Last: {screenTitle(recallTarget.stacks[recallTarget.activeTab]?.[recallTarget.stacks[recallTarget.activeTab].length - 1] ?? { name: recallTarget.activeTab })}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1"><Btn tone="clinic" className="shrink-0" onClick={() => { resumeRecall(); setShowResumePrompt(false); }}>Recall</Btn><button type="button" aria-label="Dismiss last activity" className="grid size-9 place-items-center rounded-full text-muted" onClick={dismissRecall}>×</button></div>
          </div>
        </div>
      ) : null}
      {showResumePrompt && recallTarget ? (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="resume-activity-title">
          <div className="w-full max-w-sm rounded-2xl border border-line bg-card p-5 shadow-xl">
            <p className="text-xs font-semibold uppercase tracking-wide text-clinic">Welcome back</p>
            <h2 id="resume-activity-title" className="mt-2 text-lg font-bold text-ink">Do you want to continue what you were doing?</h2>
            <p className="mt-2 text-sm text-muted">Your last activity was: {screenTitle(recallTarget.stacks[recallTarget.activeTab]?.[recallTarget.stacks[recallTarget.activeTab].length - 1] ?? { name: recallTarget.activeTab })}.</p>
            <div className="mt-4 flex gap-2">
              <Btn tone="clinic" className="flex-1" onClick={() => { resumeRecall(); setShowResumePrompt(false); }}>Yes, continue</Btn>
              <Btn tone="paper" className="flex-1" onClick={() => setShowResumePrompt(false)}>No, stay home</Btn>
            </div>
          </div>
        </div>
      ) : null}
      {me.role === "teacher" && shown("role.teacher") ? (
        <Card>
          <p className="text-xs font-semibold tracking-wide text-clinic uppercase">Teacher preview</p>
          <h2 className="font-display text-2xl text-navy">The studio is still being furnished</h2>
          <p className="mt-1 text-sm text-muted">Peer hubs, treatment forums, training, jobs, and the assignment queue are open as a preview.</p>
          <Btn className="mt-3" onClick={() => push({ name: "teacher" })}>
            Open studio
          </Btn>
        </Card>
      ) : null}
      {me.role === "parent" && shown("role.parent") ? (
        <Card>
          <p className="text-xs font-semibold tracking-wide text-clinic uppercase">Parent preview</p>
          <h2 className="font-display text-2xl text-navy">The household desk is in preview</h2>
          <Btn className="mt-3" tone="clinic" onClick={() => push({ name: "parent" })}>
            Open parent desk
          </Btn>
        </Card>
      ) : null}
      {/* Home performance test: temporarily pause the remote formula ticker, daily fact query, and autoplaying advert preview. Their dedicated screens and stored content remain intact. */}
      {me.role === "lead" ? <button type="button" className="w-full rounded-xl border border-line bg-card px-3 py-3 text-sm font-bold text-clinic" onClick={() => push({ name: "knowledge-admin" })}>Knowledge & Notification Studio</button> : null}
      <Shown id="home.grid">
        <p className="mb-2 text-sm font-semibold">Services</p>
        <CustomerMenuGrid
          items={tiles.map((tile) => {
              const Icon = tile.icon;
              return {
                id: tile.id,
                label: tile.label,
                visible: (tile.feature !== "nav.sponsor" || me.role !== "student")
                  && (tile.feature !== "nav.parents" || me.role === "parent" || me.role === "student" || me.role === "lead")
                  && (tile.feature !== "nav.mentees" || me.role === "teacher" || me.role === "lead"),
                content: (
                  <Charge text={tile.label} label={tile.label} screen={tile.screen ?? { name: "home" }}>
                    <button
                      className={`mc-home-service-tile flex min-h-14 min-w-0 w-full flex-col items-center justify-center gap-0.5 rounded-xl border px-1.5 py-1.5 text-center ${tile.tab==="parents"&&pendingParentTask?"mc-notification-blink":tile.tab==="mentees"&&pendingTeacherTask?"mc-notification-blink":tile.tab==="chat"&&pendingChatMessages?"mc-notification-blink":tile.tab==="counselor"&&pendingCareMessages?"mc-notification-blink":""}`}
                      onClick={() => {
                        if (tile.tab) setTab(tile.tab);
                        else if (tile.screen) push(tile.screen);
                      }}
                    >
                      <Icon className="size-4 text-current" strokeWidth={2} />
                      <span className="line-clamp-2 max-w-full break-words text-center text-[11px] leading-tight font-bold">{tile.tab==="parents"&&me.role==="student"?"Parents & Tasks":tile.tab==="mentees"&&me.role==="teacher"?"Teachers & Tasks":tile.label}</span>
                    </button>
                  </Charge>
                ),
              };
            })}
        />
      </Shown>

      {shown("nav.research") ? <Btn tone="paper" className="w-full" onClick={() => push({ name: "research" })}>
        {me.role === "student" ? "Open Research" : "Research"}
      </Btn> : null}
      <Btn tone="ghost" className="w-full" onClick={() => push({ name: "settings" })}>
        Display, reading, and clinic settings
      </Btn>
      {me.role === "lead" || me.subAdmin ? (
        <Btn tone="paper" className="w-full" onClick={() => push({ name: "admin" })}>
          Open the lead desk
        </Btn>
      ) : null}
    </div>
  );
}


