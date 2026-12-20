import { useCallback, useEffect, useRef, useState } from "react";
import { loadMyCoinBalanceBreakdown, loadPublishedClinicAdverts, type ClinicPublishedAdvert } from "@/lib/clinic/backend-auth";
import {
  BarChart3,
  BookOpen,
  Clapperboard,
  Coins,
  HeartHandshake,
  MessagesSquare,
  Trophy,
  Users,
  Video,
  HandHeart,
  Bell,
  ClipboardList,
  GraduationCap,
  Medal,
  Timer,
  BookMarked,
} from "lucide-react";
import { Area, Btn, Card, Charge, Killed, Shown, SmilePop } from "@/components/clinic/chrome";
import { playCorrect, playWrong } from "@/lib/clinic/audio";
import { compLabel, liveSession, screenTitle, useClinic } from "@/lib/clinic/store";
import { CustomerMenuGrid } from "@/components/clinic/customer-menu-grid";
import { HomeKnowledgeTicker, StudentDoYouKnowPopup } from "@/components/clinic/knowledge-center";
import { CHOICES, LEVELS, type Choice, type Level, type Screen } from "@/lib/clinic/types";
import { checkYoutubeSubscriptionForLesson, connectYoutubeSubscriptionAccount, type YoutubeSubscriptionResult } from "@/lib/clinic/youtube";
import { startServerPractice, submitServerPracticeAnswer, type ServerPracticeStart } from "@/lib/clinic/server-practice";
import { purchaseCloudSolution, loadPurchasedWrittenSolution, loadPurchasedVideoSolution } from "@/lib/clinic/question-bank";
import { supabase } from "@/lib/auth/supabase-client";
import { FamilyHub } from "@/components/clinic/family-hub";
import { FormulaPracticeScreen } from "@/components/clinic/formula-practice";
import { LocalCompetitionDesk } from "@/components/clinic/compete";
import { TeacherHub } from "@/components/clinic/teacher-hub";
import { loadClinicLiveBroadcast, saveClinicLiveBroadcast, watchClinicLiveBroadcast, clinicYoutubeVideoId, type ClinicLiveAudience, type ClinicLiveBroadcast } from "@/lib/clinic/live-broadcast";
import { listClinicNotifications } from "@/lib/clinic/workflows";


export function LiveScreen() {
  const me = useClinic((s) => s.me());
  const [audience, setAudience] = useState<ClinicLiveAudience>("student");
  const [broadcast, setBroadcast] = useState<ClinicLiveBroadcast | null>(null);
  const [draft, setDraft] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [title, setTitle] = useState("Mathematics Clinic Live Meeting");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const director = String(me?.role) === "director";

  useEffect(() => {
    let active = true;
    const refresh = () => void loadClinicLiveBroadcast(audience)
      .then((value) => { if (active) { setBroadcast(value); setScheduledAt(value?.scheduled_at ? new Date(value.scheduled_at).toISOString().slice(0, 16) : ""); setTitle(value?.title || "Mathematics Clinic Live Meeting"); } })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Live status could not be loaded."); });
    refresh();
    const stop = watchClinicLiveBroadcast((value) => {
      if (value.audience === audience) {
        setBroadcast(value);
        setScheduledAt(value.scheduled_at ? new Date(value.scheduled_at).toISOString().slice(0, 16) : "");
        setTitle(value.title || "Mathematics Clinic Live Meeting");
      }
    });
    return () => { active = false; stop(); };
  }, [audience]);

  const save = async (mode: "start" | "schedule" | "end") => {
    setBusy(true); setError("");
    try {
      const videoId = mode === "end" ? null : clinicYoutubeVideoId(draft);
      if (mode === "start" && !videoId) throw new Error("Enter a valid YouTube live link or 11-character video ID.");
      if (mode === "schedule" && !scheduledAt) throw new Error("Choose the meeting date and time first.");
      const next = await saveClinicLiveBroadcast({
        audience,
        youtubeVideoId: mode === "end" ? null : mode === "schedule" ? (broadcast?.youtube_video_id ?? null) : videoId,
        title,
        scheduledAt: mode === "end" ? (broadcast?.scheduled_at ?? null) : scheduledAt ? new Date(scheduledAt).toISOString() : null,
        isLive: mode === "start",
      });
      setBroadcast(next);
      if (mode === "start") setDraft("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Live meeting could not be updated."); }
    finally { setBusy(false); }
  };

  if (!director) return <Card>Live meeting controls are available to the Director only.</Card>;

  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Live meeting control</h2>
      <Card>
        <label className="block text-xs font-semibold">Choose the audience</label>
        <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={audience} onChange={(event) => setAudience(event.target.value as ClinicLiveAudience)}>
          <option value="student">Students</option>
          <option value="parent">Parents</option>
          <option value="teacher">Teachers</option>
        </select>
        <p className="mt-2 text-xs text-muted">Only members of the selected audience will see and join this live meeting.</p>
      </Card>
      {broadcast?.is_live && broadcast.youtube_video_id ? (
        <Card><p className="font-bold text-clinic">LIVE NOW · {audience}</p><p className="mt-1 text-sm">{broadcast.title}</p><iframe className="mt-3 aspect-video w-full rounded-2xl" title="Live meeting" src={`https://www.youtube-nocookie.com/embed/${broadcast.youtube_video_id}?autoplay=1&mute=1&playsinline=1`} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen /></Card>
      ) : (
        <Card><p className="font-semibold">No {audience} live meeting now.</p>{broadcast?.scheduled_at ? <p className="mt-1 text-sm text-muted">Next meeting: {new Date(broadcast.scheduled_at).toLocaleString([], { weekday: "long", hour: "numeric", minute: "2-digit" })}</p> : null}</Card>
      )}
      <Card>
        <p className="font-semibold">Manage {audience} live meeting</p>
        <label className="mt-3 block text-xs font-semibold">Meeting title</label>
        <input className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={title} onChange={(event) => setTitle(event.target.value)} />
        <label className="mt-3 block text-xs font-semibold">Schedule date and time</label>
        <input type="datetime-local" className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} />
        <Btn className="mt-2 w-full" tone="paper" disabled={busy || !scheduledAt} onClick={() => void save("schedule")}>{busy ? "Saving…" : "Save meeting schedule"}</Btn>
        <label className="mt-3 block text-xs font-semibold">YouTube live link</label>
        <input className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Paste YouTube live link" />
        <Btn className="mt-2 w-full" disabled={busy || !draft.trim()} onClick={() => void save("start")}>{busy ? "Starting…" : "Start live meeting"}</Btn>
        {broadcast?.is_live ? <Btn className="mt-2 w-full" tone="ghost" disabled={busy} onClick={() => void save("end")}>End live meeting</Btn> : null}
      </Card>
      {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
    </div>
  );
}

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
    {section==="parent" ? <FamilyHub/> : section==="teacher" ? <TeacherHub/> : <HomeDashboard/>}
  </div>;
}

function HomeDashboard() {
  const me = useClinic((s) => s.me());
  const banners = useClinic((s) => s.banners);
  const attempts = useClinic((s) => s.attempts);
  const push = useClinic((s) => s.push);
  const setTab = useClinic((s) => s.setTab);
  const shown = useClinic((s) => s.shown);
  const recallTarget = useClinic((s) => s.recallTarget);
  const resumeRecall = useClinic((s) => s.resumeRecall);
  const setRecallTarget = useClinic((s) => s.setRecallTarget);
  const recallTouchStart = useRef<number | null>(null);
  const advertSwipeStart = useRef<number | null>(null);
  const suppressAdvertClick = useRef(false);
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
  const [slide, setSlide] = useState(0);
  const [publishedAdverts, setPublishedAdverts] = useState<ClinicPublishedAdvert[]>([]);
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
    let active = true;
    void loadPublishedClinicAdverts(me?.role ?? "student").then((items) => {
      if (active) setPublishedAdverts(items.filter((item) => Boolean(item.youtube_video_id)));
    }).catch(() => {
      if (active) setPublishedAdverts([]);
    });
    return () => { active = false; };
  }, [me?.role]);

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
    void refreshTaskAlerts();
    const timer=window.setInterval(()=>void refreshTaskAlerts(),60000);
    window.addEventListener("mc-notifications-updated",refreshTaskAlerts);
    window.addEventListener("focus",onResume);
    document.addEventListener("visibilitychange",onResume);
    return ()=>{active=false;window.clearInterval(timer);window.removeEventListener("mc-notifications-updated",refreshTaskAlerts);window.removeEventListener("focus",onResume);document.removeEventListener("visibilitychange",onResume);};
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
    void refreshUnreadChats();
    const timer=window.setInterval(()=>void refreshUnreadChats(),60000);
    window.addEventListener("mc-chat-unread-updated",refreshUnreadChats);
    window.addEventListener("mc-care-unread-updated",refreshUnreadChats);
    window.addEventListener("focus",onResume);
    document.addEventListener("visibilitychange",onResume);
    return ()=>{active=false;window.clearInterval(timer);window.removeEventListener("mc-chat-unread-updated",refreshUnreadChats);
    window.removeEventListener("mc-care-unread-updated",refreshUnreadChats);window.removeEventListener("focus",onResume);document.removeEventListener("visibilitychange",onResume);};
  },[me?.id]);

  const bannerCount = publishedAdverts.length || banners.length;
  useEffect(() => {
    if (!bannerCount || !shown("home.banner")) return;
    const timer = window.setTimeout(() => setSlide((n) => (n + 1) % bannerCount), 12000);
    return () => window.clearTimeout(timer);
  }, [bannerCount, slide, shown]);

  if (!me) return null;
  const roleLabel = me.role === "lead" ? "Director account" : me.role === "student" ? "Student account" : me.role === "parent" ? "Parent account" : "Teacher account";
  const mine = attempts.filter((a) => a.userId === me.id);
  const currentAdvert = publishedAdverts.length ? publishedAdverts[slide % publishedAdverts.length] : null;
  const current = banners[slide % Math.max(banners.length, 1)];
  const bannerYoutubeId = currentAdvert?.youtube_video_id || current?.youtubeId;
  const bannerTitle = currentAdvert?.sponsor || current?.title || "Mathematics Clinic";
  const bannerSubtitle = currentAdvert?.message || current?.subtitle || "";
  const bannerAudio = Boolean(currentAdvert?.audio_override_enabled);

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
      <HomeKnowledgeTicker />
      <p className="py-0.5 text-center text-[11px] font-semibold text-clinic">Please kindly subscribe to our YouTube channel.</p>
      <Shown id="home.banner">
        {bannerYoutubeId ? (
          <button
            type="button"
            className="flex w-full items-center gap-3 overflow-hidden rounded-2xl border-[5px] border-clinic ring-4 ring-amber-400 bg-card p-2 text-left shadow-xl"
            aria-label={`Play full advert: ${bannerTitle}. Swipe left for the next item or right for the previous item.`}
            onPointerDown={(event) => {
              advertSwipeStart.current = event.clientX;
              suppressAdvertClick.current = false;
            }}
            onPointerUp={(event) => {
              const start = advertSwipeStart.current;
              advertSwipeStart.current = null;
              if (start === null) return;
              const delta = event.clientX - start;
              if (Math.abs(delta) > 40 && bannerCount > 1) {
                suppressAdvertClick.current = true;
                setSlide((currentSlide) => (currentSlide + (delta < 0 ? 1 : -1) + bannerCount) % bannerCount);
              }
            }}
            onPointerCancel={() => { advertSwipeStart.current = null; }}
            onClick={() => {
              if (suppressAdvertClick.current) {
                suppressAdvertClick.current = false;
                return;
              }
              push({
                name: "video",
                youtubeId: bannerYoutubeId,
                title: bannerTitle,
                audioOverrideEnabled: bannerAudio,
              });
            }}
          >
            <div className="relative h-[72px] w-32 shrink-0 overflow-hidden rounded-xl bg-black">
              <iframe
                key={bannerYoutubeId}
                className="h-full w-full"
                src={`https://www.youtube-nocookie.com/embed/${bannerYoutubeId}?autoplay=1&mute=1&controls=0&rel=0&playsinline=1&loop=1&playlist=${bannerYoutubeId}&iv_load_policy=3&disablekb=1`}
                title={`${bannerTitle} preview`}
                allow="autoplay; encrypted-media; picture-in-picture"
                tabIndex={-1}
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-extrabold text-ink">{bannerTitle}</p>
              {bannerSubtitle ? <p className="mt-1 line-clamp-2 text-xs text-muted">{bannerSubtitle}</p> : null}
              <p className="mt-1 text-[10px] font-bold text-clinic">{bannerAudio ? "Tap to play with sound" : "Tap to watch advert"}</p>
            </div>
          </button>
        ) : null}
      </Shown>
      <StudentDoYouKnowPopup />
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


function safeYoutubeEmbed(value: string) {
  try {
    const url = new URL(value);
    let id = "";
    if (url.hostname === "youtu.be") id = url.pathname.slice(1);
    else if (url.hostname === "youtube.com" || url.hostname.endsWith(".youtube.com")) {
      if (url.pathname === "/watch") id = url.searchParams.get("v") || "";
      else if (url.pathname.startsWith("/embed/")) id = url.pathname.split("/")[2] || "";
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? "https://www.youtube-nocookie.com/embed/" + id : "";
  } catch { return ""; }
}

function CloudPractice({ level, topicMode = false, watchedOnly = false }: { level: Level; topicMode?: boolean; watchedOnly?: boolean }) {
  const [paper, setPaper] = useState<ServerPracticeStart | null>(null);
  const [cursor, setCursor] = useState(0);
  const [picked, setPicked] = useState<"A"|"B"|"C"|"D"|"E"|null>(null);
  const [result, setResult] = useState<{correct:boolean;score:number}|null>(null);
  const [finalScore, setFinalScore] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [solutionBusy, setSolutionBusy] = useState(false);
  const [solutionNote, setSolutionNote] = useState("");
  const [writtenSolution, setWrittenSolution] = useState("");
  const [videoSolution, setVideoSolution] = useState<{id:string;title:string;video_url:string}|null>(null);
  const [coinBalance, setCoinBalance] = useState<number|null>(null);
  const [topicOptions, setTopicOptions] = useState<Array<{value:string;label:string}>>([]);
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);
  const [topicSearch, setTopicSearch] = useState("");
  const watchedVideoIds = useClinic((s) => s.watched);
  const question = paper?.questions[cursor];
  useEffect(() => {
    let active = true;
    if (!supabase) return;
    void supabase.from("mc_question_bank").select("level,additional_levels,topic,subtopic,additional_topics").eq("status","approved").order("topic").limit(1000)
      .then(({data,error}) => {
        if (!active || error) return;
        const rows = (data ?? []) as Array<{level:number;additional_levels:number[]|null;topic:string;subtopic:string|null;additional_topics:string[]|null}>;
        const watchedTopics = new Set<string>();
        if (watchedOnly) {
          try {
            const catalogue = JSON.parse(localStorage.getItem("mc-published-lesson-catalogue-v1") || "{}") as {topics?:Array<{id:string;title:string}>;videos?:Array<{id:string;youtube_video_id:string}>;videoTopics?:Array<{video_id:string;topic_id:string}>};
            const titles = new Map((catalogue.topics ?? []).map((item) => [item.id, item.title.trim().toLowerCase()]));
            const watchedRows = new Set((catalogue.videos ?? []).filter((video)=>watchedVideoIds.includes(video.youtube_video_id)).map((video)=>video.id));
            for (const link of catalogue.videoTopics ?? []) if (watchedRows.has(link.video_id)) {
              const title = titles.get(link.topic_id);
              if (title) watchedTopics.add(title);
            }
          } catch { /* No cached lesson catalogue: show the empty watched-lessons state. */ }
        }
        const options = new Map<string,string>();
        for (const row of rows) {
          if (Number(row.level) !== level && !(row.additional_levels ?? []).map(Number).includes(level)) continue;
          if (watchedOnly && !watchedTopics.has(String(row.topic || "").trim().toLowerCase())) continue;
          if (row.topic) options.set("topic:"+row.topic,row.topic);
          if (!watchedOnly && row.subtopic) options.set("subtopic:"+row.subtopic,"↳ "+row.topic+" — "+row.subtopic);
          if (!watchedOnly) for (const extra of row.additional_topics ?? []) options.set("subtopic:"+extra,"↳ "+row.topic+" — "+extra);
        }
        const next = [...options].map(([value,label])=>({value,label}));
        setTopicOptions(next);
        if (watchedOnly) setSelectedTopicIds(next.map((item) => item.value));
      });
    return () => { active = false; };
  }, [level, watchedOnly, watchedVideoIds]);
  useEffect(() => {
    if (topicMode && topicOptions.length) {
      try {
        const target=localStorage.getItem("mc-practice-search-topic");
        if(target){
          const match=topicOptions.find((item)=>item.label.toLowerCase()===target.toLowerCase() || item.value==="topic:"+target);
          if(match)setSelectedTopicIds((current)=>current.includes(match.value)?current:[...current,match.value]);
          localStorage.removeItem("mc-practice-search-topic");
        }
      } catch {/* Keep the topic picker usable without local storage. */}
    }
  }, [topicMode, topicOptions]);
  const start = async () => {
    setBusy(true); setError("");
    try { if ((topicMode || watchedOnly) && !selectedTopicIds.length) throw new Error(watchedOnly ? "Watch a Mathematics Clinic lesson first. Practice Now will then use questions from its topic." : "Choose at least one topic or subtopic before starting."); const selectedTitles = selectedTopicIds.map((value) => value.startsWith("topic:") ? value.slice(6) : value.startsWith("subtopic:") ? value.slice(9) : value); const next = await startServerPractice({level,count:topicMode?100:5,topics:selectedTitles,prioritizeWeakTopics:watchedOnly}); setPaper(next); setCursor(0); setPicked(null); setResult(null); setFinalScore(0); setWrittenSolution(""); setVideoSolution(null); setSolutionNote(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Secure practice could not start."); }
    finally { setBusy(false); }
  };
  const answer = async (choice: "A"|"B"|"C"|"D"|"E") => {
    if (!paper || !question || picked) return;
    setBusy(true); setPicked(choice); setError("");
    try {
      const checked = await submitServerPracticeAnswer({attemptId:paper.attempt.id,questionId:question.id,choice});
      setResult({correct:checked.is_correct,score:checked.score}); setFinalScore(checked.score);
      setWrittenSolution(""); setVideoSolution(null); setSolutionNote("");
    } catch (e) { setPicked(null); setError(e instanceof Error ? e.message : "Answer could not be checked."); }
    finally { setBusy(false); }
  };
  const unlockWritten = async () => {
    if (!question) return;
    setSolutionBusy(true); setSolutionNote("");
    try {
      const receipt = await purchaseCloudSolution({question_id:question.id,access_kind:"written"});
      setCoinBalance(receipt.coin_balance);
      setWrittenSolution(await loadPurchasedWrittenSolution(question.id));
      setSolutionNote(receipt.already_owned ? "You already own this solution; no extra coins were deducted." : "Written solution unlocked. " + receipt.coin_cost + " coins charged.");
    } catch (e) { setSolutionNote(e instanceof Error ? e.message : "Written solution could not be unlocked."); }
    finally { setSolutionBusy(false); }
  };
  const unlockVideo = async (videoId: string) => {
    if (!question) return;
    setSolutionBusy(true); setSolutionNote("");
    try {
      const receipt = await purchaseCloudSolution({question_id:question.id,access_kind:"video",video_solution_id:videoId});
      setCoinBalance(receipt.coin_balance);
      setVideoSolution(await loadPurchasedVideoSolution(videoId));
      setSolutionNote(receipt.already_owned ? "You already own this video solution; no extra coins were deducted." : "Video solution unlocked. " + receipt.coin_cost + " coins charged.");
    } catch (e) { setSolutionNote(e instanceof Error ? e.message : "Video solution could not be unlocked."); }
    finally { setSolutionBusy(false); }
  };
  const nextQuestion = () => {
    setCursor((n)=>n+1); setPicked(null); setResult(null); setWrittenSolution(""); setVideoSolution(null); setSolutionNote("");
  };
  return (
    <Card>
      <h3 className="font-semibold">{watchedOnly ? "Practice from lessons you have watched" : topicMode ? "Select Topic Practice" : "Secure cloud practice"}</h3>
      <p className="mt-1 text-sm text-muted">{watchedOnly ? "Get five questions from topics covered by lessons you have watched. Watch more lessons to expand this practice set." : "Practise with approved questions for your level. Your answers are checked securely. The current Question Bank contains Level 3 questions only; Level 1 and Level 2 papers will appear when those levels are added and approved."}</p>
      {!paper ? <>
        {!watchedOnly ? <>
          <label className="mt-3 block text-sm font-semibold" htmlFor="mc-practice-topic-search">Search topics</label>
          <input id="mc-practice-topic-search" value={topicSearch} onChange={(event)=>setTopicSearch(event.target.value)} placeholder="Search a topic or subtopic" className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm"/>
          <p className="mt-2 text-xs text-muted">All available topics are listed below. Select one or more.</p>
          <div className="max-h-64 space-y-1 overflow-y-auto">
            {topicOptions.filter((topic)=>topic.label.toLowerCase().includes(topicSearch.trim().toLowerCase())).map((topic) => <label key={topic.value} className="flex min-h-11 items-center gap-2 border-b border-line py-2 text-sm"><input type="checkbox" checked={selectedTopicIds.includes(topic.value)} onChange={(event) => setSelectedTopicIds((current) => event.target.checked ? [...current, topic.value] : current.filter((id) => id !== topic.value))}/><span>{topic.label}</span></label>)}
            {topicOptions.length===0 ? <p className="py-3 text-sm text-muted">No approved topics are available for this level yet.</p> : null}
          </div>
        </> : <div className="mt-3 rounded-xl bg-mist p-3"><p className="text-sm font-semibold">Your watched-lesson topics</p><p className="mt-1 text-xs text-muted">{topicOptions.length ? topicOptions.map((item)=>item.label).join(" · ") : "No matching watched lesson topics yet. Watch a lesson first."}</p></div>}
        <Btn className="mt-3 w-full" disabled={busy || ((topicMode || watchedOnly) && !selectedTopicIds.length)} onClick={()=>void start()}>{busy?"Starting…":watchedOnly?"Start 5 questions from my lessons":topicMode?"Start topic practice":"Start secure practice"}</Btn>
      </> : question ? <>
        <p className="mt-3 text-xs font-semibold text-clinic">Question {cursor+1} of {paper.questions.length}</p>
        <p className="mt-1 text-xs font-semibold text-clinic">{[question.exam_type,question.exam_year,question.source_question_number ? "No. "+question.source_question_number : "",question.source_part].filter(Boolean).join(" · ") || question.topic}</p>
        <p className="mt-1 font-semibold">{question.prompt}</p>
        <div className="mt-2 space-y-2">{question.options.map((option,index)=>{
          const letter = CHOICES[index] as "A"|"B"|"C"|"D"|"E";
          return <button key={letter} disabled={busy||Boolean(picked)} className="block min-h-11 w-full rounded-xl border border-line p-3 text-left text-sm disabled:opacity-60" onClick={()=>void answer(letter)}>{letter}. {option}</button>;
        })}</div>
        {result ? <div className="mt-3">
          <p className="font-semibold">{result.correct?"Correct answer.":"Not correct."} Score: {result.score}</p>
          <div className="mt-3 rounded-xl border border-line p-3">
            <p className="font-semibold">Solutions</p>
            <p className="mt-1 text-xs text-muted">Each solution is purchased separately. Your answer and score are already saved.</p>
            {question.written_solution_available ? <Btn className="mt-2 w-full" disabled={solutionBusy || Boolean(writtenSolution)} onClick={()=>void unlockWritten()}>{question.written_solution_coin_cost===0?"Unlock written solution · coin charges paused":"Unlock written solution · "+question.written_solution_coin_cost+" coins"}</Btn> : null}
            {question.video_solutions.map((video)=><Btn key={video.id} className="mt-2 w-full" tone="paper" disabled={solutionBusy || videoSolution?.id===video.id} onClick={()=>void unlockVideo(video.id)}>{video.coin_cost===0?"Unlock video solution · coin charges paused":"Unlock video solution · "+video.coin_cost+" coins"}</Btn>)}
            {!question.written_solution_available && question.video_solutions.length===0 ? <p className="mt-2 text-sm text-muted">No solution has been released for this question yet.</p> : null}
            {writtenSolution ? <div className="mt-3 rounded-lg bg-mist p-3"><p className="text-sm font-semibold">Written solution</p><p className="mt-2 whitespace-pre-wrap text-sm">{writtenSolution}</p></div> : null}
            {videoSolution ? <div className="mt-3 rounded-lg border border-line p-3"><p className="text-sm font-semibold">{videoSolution.title}</p>{safeYoutubeEmbed(videoSolution.video_url) ? <div className="mt-2 aspect-video overflow-hidden rounded-lg bg-black"><iframe className="h-full w-full" src={safeYoutubeEmbed(videoSolution.video_url)} title={videoSolution.title} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen/></div> : <a className="mt-2 inline-block text-sm font-semibold underline" href={videoSolution.video_url} target="_blank" rel="noreferrer">Open video solution</a>}</div> : null}
            {solutionNote ? <p role="status" className="mt-2 text-xs text-muted">{solutionNote}</p> : null}
            {coinBalance !== null ? <p className="mt-1 text-xs text-muted">Wallet balance after purchase: {coinBalance} coins</p> : null}
          </div>
          <Btn className="mt-3" onClick={nextQuestion}>{cursor===paper.questions.length-1?"Finish paper":"Next question"}</Btn>
        </div> : null}
      </> : <div className="mt-3"><p className="font-semibold">Paper completed.</p><p className="text-sm text-muted">Final score: {finalScore} / {paper.questions.length}</p><Btn className="mt-2" tone="paper" onClick={()=>{setPaper(null);setCursor(0);setResult(null);setPicked(null);setFinalScore(0);}}>Start another paper</Btn></div>}
      {error?<p role="alert" className="mt-2 text-sm text-miss">{error}</p>:null}
    </Card>
  );
}

export function PracticeSetup() {
  const me = useClinic((s) => s.me());
  const kill = useClinic((s) => s.killDrills);
  const sessions = useClinic((s) => s.sessions);
  const start = useClinic((s) => s.startSession);
  const push = useClinic((s) => s.push);
  const [level, setLevel] = useState<Level>(me?.level ?? 1);
  const [activeTab, setActiveTab] = useState<"now"|"topic"|"formulas"|"local">(() => { try { const target=localStorage.getItem("mc-practice-open-tab"); if(target==="topic"){localStorage.removeItem("mc-practice-open-tab");return "topic";} } catch {/* Use the default tab. */} return "now"; });
  if (!me) return null;
  const tabs = [
    {id:"now" as const,label:"Practice Now"},
    {id:"topic" as const,label:"Select Topic Practice"},
    {id:"formulas" as const,label:"Formula Practice Questions"},
    {id:"local" as const,label:"Practice with a Friend"},
  ];
  return (
    <Killed on={kill} label="Practice is paused">
      <div className="space-y-4">
        <div role="tablist" aria-label="Practice sections" className="grid grid-cols-2 gap-2 rounded-xl bg-mist p-1 sm:grid-cols-4">
          {tabs.map((tab) => <button key={tab.id} type="button" role="tab" aria-selected={activeTab===tab.id} onClick={() => setActiveTab(tab.id)} className={"min-h-12 rounded-lg px-2 py-2 text-xs font-extrabold leading-tight "+(activeTab===tab.id?"bg-navy text-white":"text-ink")}>{tab.label}</button>)}
        </div>
        {activeTab==="now" ? <>
          {me.role === "student" ? <CloudPractice level={level} watchedOnly /> : <Card>Practice Now is available from a student account.</Card>}
          <Card>
            <h2 className="font-display text-xl text-navy">Offline practice</h2>
            <p className="mt-1 text-sm text-muted">A small set of questions saved on this device is available without an internet connection.</p>
            <div className="mt-3 flex gap-2">
              {LEVELS.filter((item) => item.id <= me.level || me.role !== "student").map((item) => (
                <button key={item.id} className={`min-h-11 flex-1 rounded-2xl text-sm font-semibold ${level === item.id ? "bg-navy text-paper" : "bg-mist text-navy"}`} onClick={() => setLevel(item.id)}>{item.band.split(" ")[0]}</button>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">Offline practice remains separate from the watched-lesson Practice Now paper.</p>
            <Btn className="mt-3 w-full" tone="clinic" onClick={() => start("drill", level, 2)}>Practise 2 offline questions</Btn>
          </Card>
          <h3 className="text-sm font-semibold">Recent practice</h3>
          <ul className="space-y-2">
            {sessions.filter((s) => s.userId === me.id).slice(0, 6).map((session) => (
              <li key={session.id}><button className="w-full rounded-2xl border border-line bg-card px-3 py-3 text-left text-sm" onClick={() => push({ name: "review", sessionId: session.id })}>{session.mode} · Level {session.level} · {session.finished ? "closed" : "open"}</button></li>
            ))}
          </ul>
        </> : null}
        {activeTab==="topic" ? <CloudPractice level={level} topicMode /> : null}
        {activeTab==="formulas" ? <FormulaPracticeScreen /> : null}
        {activeTab==="local" ? (me.role === "student" ? <LocalCompetitionDesk /> : <Card>Practice with a Friend is available from a student account.</Card>) : null}
      </div>
    </Killed>
  );
}

export function SessionScreen() {
  const questions = useClinic((s) => s.questions);
  const sessions = useClinic((s) => s.sessions);
  const liveId = useClinic((s) => s.liveId);
  const answer = useClinic((s) => s.answer);
  const advance = useClinic((s) => s.advance);
  const session = liveSession(sessions, liveId);
  const [feedback, setFeedback] = useState<null | { correct: boolean }>(null);
  const [now, setNow] = useState(() => Date.now());
  const qid = session?.questionIds[session.cursor];
  const question = questions.find((item) => item.id === qid);
  const picked = question && session ? session.answers[question.id] : undefined;
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    setFeedback(null);
  }, [qid]);
  if (!session) {
    return (
      <Card>
        <p className="text-sm">No paper is open.</p>
      </Card>
    );
  }
  if (!question) return null;
  const left = Math.max(0, Math.ceil(((session.deadlineAt ?? session.startedAt + 45_000) - now) / 1000));
  return (
    <div className="space-y-4">
      <p className="text-xs font-semibold tracking-wide text-muted uppercase">
        {session.mode === "drill" ? "Practice" : compLabel(session.mode)} · {session.cursor + 1} / {session.questionIds.length} · {left}s left
      </p>
      <p className="text-sm font-semibold text-navy">This paper keeps running if you open another tab. Back brings you here and does not stop the clock.</p>
      <Card>
        <p className="text-xs text-clinic">{question.examType ? `${question.examType}${question.year ? ` ${question.year}` : ""} · ` : ""}{question.topic}</p>
        <h2 className="mt-1 font-display text-2xl text-navy">{question.prompt}</h2>
        <div className="mt-4 space-y-2">
          {question.options.map((option, index) => {
            const letter = CHOICES[index] as Choice;
            const selected = picked === letter;
            const reveal = Boolean(picked);
            const isCorrect = letter === question.correct;
            const tone = !reveal ? "border-line" : isCorrect ? "border-clinic bg-mist" : selected ? "border-miss" : "border-line opacity-70";
            return (
              <button
                key={letter}
                disabled={Boolean(picked)}
                className={`flex min-h-11 w-full items-center gap-3 rounded-2xl border px-3 py-2 text-left text-sm ${tone}`}
                onClick={() => {
                  const result = answer(letter);
                  if (!result) return;
                  if (result.correct) playCorrect();
                  else playWrong();
                  setFeedback({ correct: result.correct });
                }}
              >
                <span className="flex size-8 items-center justify-center rounded-full bg-navy text-xs font-semibold text-paper">{letter}</span>
                {option}
              </button>
            );
          })}
        </div>
        {feedback ? (
          <div className="mt-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">{feedback.correct ? "Correct." : "Not this one."}</p>
              <SmilePop show={feedback.correct} />
            </div>
            <Btn
              onClick={() => {
                setFeedback(null);
                advance();
              }}
            >
              {session.cursor >= session.questionIds.length - 1 ? "Review" : "Next"}
            </Btn>
          </div>
        ) : null}
      </Card>
    </div>
  );
}

export function ReviewScreen({ sessionId }: { sessionId: string }) {
  const sessions = useClinic((s) => s.sessions);
  const questions = useClinic((s) => s.questions);
  const films = useClinic((s) => s.films);
  const push = useClinic((s) => s.push);
  const session = sessions.find((item) => item.id === sessionId);
  const standing = useClinic((s) => s.standings.find((row) => row.userId === s.me()?.id && session && row.kind === session.mode));
  if (!session) return <Card>That paper is not on this device.</Card>;
  const rows = session.questionIds
    .map((id) => questions.find((q) => q.id === id))
    .filter((q) => q != null);
  const score = rows.filter((q) => session.answers[q.id] === q.correct).length;
  const stateRank = score >= Math.ceil(rows.length / 2) ? 4 : 8;
  const points = Math.max(5, 90 - (stateRank - 1) * 8);
  return (
    <div className="space-y-3">
      <Card>
        <p className="text-xs text-clinic">End of session · same window for everyone online</p>
        <h2 className="font-display text-3xl text-navy tabular-nums">
          {score} / {rows.length}
        </h2>
        <p className="mt-2 text-sm font-bold">
          {session.mode === "drill"
            ? "Practice paper. This does not change your competition stage."
            : session.practiceOnly
              ? "Practice only. You are not live until staff put you back."
              : standing && standing.live
                ? `Advanced. You are on stage ${standing.stage}. ${standing.kind === "general" && standing.stage > 1 ? "A strong place in your state can send you toward the top ten for Tier 2." : ""}`
                : standing
                  ? standing.fails >= 2
                    ? "Eliminated from the live field. You can still practise. Staff can put you back."
                    : "You missed the cut (about half). Re-enter from the competition screen for extra coins, or practise without staying live."
                  : "Paper closed."}
        </p>
        <p className="text-sm font-semibold text-clinic">+{points} points for this rank. Better place means more points.</p>
        <p className="text-sm text-muted">Open any miss, or watch the solution for every question.</p>
      </Card>
      {rows.map((question, index) => {
        const picked = session.answers[question.id];
        const ok = picked === question.correct;
        const film = question.youtubeId || films[index % Math.max(films.length, 1)]?.id || "";
        return (
          <Card key={question.id} className={ok ? "" : "border-miss"}>
            <p className="text-sm font-semibold">
              {index + 1}. {question.prompt}
            </p>
            <p className="mt-1 text-sm text-muted">
              You chose {picked ?? "—"} · Answer {question.correct}. {question.explanation}
            </p>
            {film ? (
              <Btn className="mt-3" tone="ghost" onClick={() => push({ name: "video", youtubeId: film, title: question.prompt })}>
                <Clapperboard className="size-4" /> Watch solution
              </Btn>
            ) : null}
          </Card>
        );
      })}
    </div>
  );
}

type YouTubePlayerInstance = { getCurrentTime: () => number; getDuration: () => number; destroy: () => void };
type YouTubePlayerApi = {
  Player: new (element: HTMLElement, options: { videoId: string; playerVars?: Record<string, string | number>; events?: { onStateChange?: (event: { data: number }) => void } }) => YouTubePlayerInstance;
  PlayerState: { PLAYING: number; ENDED: number };
};
declare global { interface Window { YT?: YouTubePlayerApi; onYouTubeIframeAPIReady?: () => void } }
function loadYouTubePlayerApi(): Promise<YouTubePlayerApi> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  return new Promise((resolve) => {
    const prior = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prior?.(); if (window.YT) resolve(window.YT); };
    if (!document.querySelector('script[data-mc-youtube-api="true"]')) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api"; script.async = true; script.dataset.mcYoutubeApi = "true";
      document.head.appendChild(script);
    }
  });
}

export function VideoScreen({ youtubeId, title, audioOverrideEnabled = false }: { youtubeId: string; title: string; audioOverrideEnabled?: boolean }) {
  const me = useClinic((s) => s.me());
  const consent = useClinic((s) => s.youtubeConsent);
  const setFlag = useClinic((s) => s.setFlag);
  const markWatched = useClinic((s) => s.markWatched);
  const channel = useClinic((s) => s.channelSource);
  const [full, setFull] = useState(false);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" ? true : navigator.onLine);
  const [subscription, setSubscription] = useState<YoutubeSubscriptionResult | null>(null);
  const [subscriptionError, setSubscriptionError] = useState("");
  const [checkingSubscription, setCheckingSubscription] = useState(false);
  const [watchCount, setWatchCount] = useState(0);
  const [trackingAvailable, setTrackingAvailable] = useState(false);
  const [watchStatus, setWatchStatus] = useState("");
  const playerMount = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  useEffect(() => {
    setWatchCount(0);
    setTrackingAvailable(false);
    setWatchStatus("");
    if (!supabase || !me || !youtubeId) return;
    let active = true;
    void supabase.rpc("mc_get_my_lesson_watch_count", { p_youtube_video_id: youtubeId }).then(({ data, error }) => {
      if (active && !error) { const count=Number(data)||0; setWatchCount(count); if(count>0)setTrackingAvailable(true); }
    });
    return () => { active = false; };
  }, [me?.id, youtubeId]);
  useEffect(() => {
    if (!consent || !online || !supabase) return;
    let active = true;
    let player: YouTubePlayerInstance | null = null;
    let watchTimer: number | null = null;
    let watchSessionId: string | null = null;
    let sessionStarting = false;
    const sendProgress = (ended = false, isPlaying = true) => {
      if (!player || !watchSessionId || !supabase) return;
      const duration = Math.floor(player.getDuration());
      if (duration <= 0) return;
      void supabase.rpc("mc_record_lesson_watch_progress", {
        p_session_id: watchSessionId,
        p_player_seconds: Math.floor(player.getCurrentTime()),
        p_duration_seconds: duration,
        p_is_playing: !ended && isPlaying,
        p_is_ended: ended,
      }).then(({ data, error }) => {
        if (!active || error || !data) return;
        const result = data as { watched_seconds?:number; coins_awarded?:number; points_awarded?:number; completed?:boolean; watch_count?:number };
        if (typeof result.watch_count === "number") setWatchCount(result.watch_count);
        if ((result.coins_awarded ?? 0) > 0) setWatchStatus("80% reached — lesson coin reward earned.");
        if (result.completed) {
          markWatched(youtubeId);
          setWatchStatus("Completed watch #"+String(result.watch_count ?? watchCount+1)+" — +"+String(result.points_awarded ?? 0)+" points.");
          window.dispatchEvent(new Event("mc-lesson-watch-updated"));
        }
      });
    };
    void loadYouTubePlayerApi().then((api) => {
      if (!active || !playerMount.current) return;
      player = new api.Player(playerMount.current, {
        videoId: youtubeId,
        playerVars: { autoplay: 1, playsinline: 1, rel: 0, mute: audioOverrideEnabled ? 0 : 1, enablejsapi: 1, origin: window.location.origin },
        events: { onStateChange: (event) => {
          if (event.data === api.PlayerState.PLAYING) {
            if (!watchSessionId && !sessionStarting) {
              sessionStarting = true;
              void supabase!.rpc("mc_start_lesson_watch_session", { p_youtube_video_id: youtubeId }).then(({ data, error }) => {
                if (!error && active && data) { watchSessionId = String(data); setTrackingAvailable(true); }
                sessionStarting = false;
              }, () => { sessionStarting = false; });
            }
            if (watchTimer !== null) window.clearInterval(watchTimer);
            watchTimer = window.setInterval(() => sendProgress(false, true), 3000);
          } else {
            sendProgress(false, true);
            if (watchTimer !== null) { window.clearInterval(watchTimer); watchTimer = null; }
            if (event.data === api.PlayerState.ENDED) sendProgress(true, false);
          }
        } },
      });
    }).then(() => undefined, () => undefined);
    return () => { active = false; if (watchTimer !== null) window.clearInterval(watchTimer); player?.destroy(); };
  }, [consent, online, youtubeId, title, audioOverrideEnabled, me?.id, markWatched]);
  useEffect(() => {
    if (!consent || !online) return;
    let active = true; setCheckingSubscription(true);
    void checkYoutubeSubscriptionForLesson().then((result) => { if (active) { setSubscription(result); setSubscriptionError(""); } })
      .catch((error: unknown) => { if (active) setSubscriptionError(error instanceof Error ? error.message : "Subscription status could not be checked."); })
      .finally(() => { if (active) setCheckingSubscription(false); });
    return () => { active = false; };
  }, [consent, online]);
  if (!consent) return (
    <Card><h2 className="font-display text-2xl text-navy">Before the video</h2>
      <p className="mt-2 text-sm text-muted">Lessons stream from YouTube and play here inside Mathematics Clinic. You can watch without subscribing. If you enjoy the lessons, please subscribe to our YouTube channel.</p>
      <div className="mt-4 flex flex-col gap-2"><Btn onClick={() => setFlag("youtubeConsent", true)}>I agree</Btn>
        <a className="inline-flex min-h-11 items-center justify-center rounded-2xl bg-clinic px-4 text-sm font-semibold text-paper" href={"https://www.youtube.com/" + (channel.startsWith("UC") ? "channel/" + channel : "@" + channel.replace(/^@/, ""))} target="_blank" rel="noreferrer" onClick={() => setFlag("youtubeConsent", true)}>Please subscribe on our YouTube channel</a>
      </div></Card>
  );
  return (
    <div className="space-y-3"><h2 className="font-display text-2xl text-navy">{title}</h2>
      <Card>
        {checkingSubscription ? <p className="text-sm text-muted">Checking your YouTube subscription…</p> : null}
        {subscription?.subscribed ? <p className="text-sm font-semibold text-clinic">Thank you for subscribing to Mathematics Clinic Nigeria.</p> : null}
        {subscription?.reminder_due ? <p className="text-sm font-semibold text-navy">{subscription.reminder}</p> : null}
        {subscriptionError ? <p className="text-sm text-muted">{subscriptionError}</p> : null}
        {!subscription?.subscribed ? <div className="mt-2 flex flex-wrap gap-2">
          <Btn tone="ghost" onClick={() => void connectYoutubeSubscriptionAccount().catch((error: unknown) => setSubscriptionError(error instanceof Error ? error.message : "Google connection failed."))}>Connect Google to check subscription</Btn>
          <a className="inline-flex min-h-10 items-center rounded-2xl bg-clinic px-3 text-xs font-semibold text-paper" href="https://www.youtube.com/@mathematicsclinicnigeria" target="_blank" rel="noreferrer">Subscribe on YouTube</a>
        </div> : null}
      </Card>
      {!online ? <Card><p className="font-semibold text-navy">You are offline.</p><p className="mt-1 text-sm text-muted">Your lesson topics and subtopics remain available. Connect to the internet to stream this YouTube lesson.</p></Card> : <div className={full ? "fixed inset-0 z-30 bg-ink p-3" : ""}>
        <div ref={playerMount} className={full ? "h-full w-full rounded-2xl" : "aspect-video w-full rounded-2xl"} />
        <>{trackingAvailable?<p className="mt-2 text-xs font-semibold text-clinic">{watchCount>0?"Watched "+watchCount+" "+(watchCount===1?"time":"times"):"Not fully watched yet"}</p>:null}{watchStatus?<p role="status" className="text-xs font-semibold text-clinic">{watchStatus}</p>:trackingAvailable?<p className="text-xs text-muted">80% is required for the coin reward. The watch count and points are recorded only when the video finishes.</p>:null}</>
        <Btn className="mt-3" tone="paper" onClick={() => { setFull((value) => !value); const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }; if (!full) void orientation.lock?.("landscape").then(() => undefined, () => undefined); else void orientation.unlock?.(); }}>
          {full ? "Leave wide screen" : "Wide screen"}
        </Btn>
      </div>}
    </div>
  );
}

export function CoinDesk() {
  const me = useClinic((s) => s.me());
  const ledger = useClinic((s) => s.ledger);
  const redeem = useClinic((s) => s.redeemPoints);
  const [payNote, setPayNote] = useState("");
  const [balance, setBalance] = useState<{ total: number; purchased: number; bonus: number } | null>(null);
  useEffect(() => {
    let active = true;
    if (me) void loadMyCoinBalanceBreakdown().then((value) => { if (active) setBalance(value); }).then(() => undefined, () => undefined);
    return () => { active = false; };
  }, [me?.id]);
  if (!me) return null;
  return (
    <div className="space-y-3">
      <Card>
        <p className="text-xs text-clinic">Coin desk</p>
        <p className="font-display text-4xl text-navy tabular-nums">{balance?.total ?? me.coins}</p>
        <div className="mt-2 grid grid-cols-3 gap-2 text-sm">
          <div className="rounded-xl bg-mist p-2"><p className="font-bold tabular-nums">{Math.max(0, (balance?.total ?? me.coins) - (balance?.purchased ?? 0) - (balance?.bonus ?? 0))}</p><p className="text-xs text-muted">Earned</p></div>
          <div className="rounded-xl bg-mist p-2"><p className="font-bold tabular-nums">{balance?.bonus ?? 0}</p><p className="text-xs text-muted">Gifted bonus</p></div>
          <div className="rounded-xl bg-mist p-2"><p className="font-bold tabular-nums">{balance?.purchased ?? 0}</p><p className="text-xs text-muted">Legacy purchases</p></div>
        </div>
        <p className="text-sm text-muted">Coins are earned through approved learning activities and rewards. They are not sold for cash. Eligible earned coins may be used for competition participation under the competition rules. Payments for paid services are made separately.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn
            tone="ghost"
            onClick={async () => {
              setPayNote("Converting points securely...");
              const message = await redeem();
              if (message) setPayNote(message);
              else setPayNote("Points converted successfully.");
            }}
          >
            Convert 1,000 points
          </Btn>
        </div>
        <p className="mt-3 text-sm text-muted">Coins are added after your payment is confirmed.</p>
        {payNote ? <p className="mt-3 text-sm font-semibold">{payNote}</p> : null}
      </Card>
      <ul className="space-y-2">
        {ledger
          .filter((row) => row.userId === me.id)
          .slice(0, 8)
          .map((row) => (
            <li key={row.id} className="rounded-2xl border border-line bg-card px-3 py-2 text-sm">
              <span className="font-semibold tabular-nums">
                {row.coins ? `${row.coins > 0 ? "+" : ""}${row.coins} coins` : ""} {row.points ? `+${row.points} pts` : ""}
              </span>
              <span className="mt-1 block text-muted">{row.note}</span>
            </li>
          ))}
      </ul>
    </div>
  );
}
