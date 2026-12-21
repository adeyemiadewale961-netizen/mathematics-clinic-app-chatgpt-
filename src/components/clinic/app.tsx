import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Shell } from "@/components/clinic/chrome";
import { Away, Gate, LockGate, restoreVerifiedClinicSession } from "@/components/clinic/gate";
import { useClinic } from "@/lib/clinic/store";
import { supabase } from "@/lib/auth/supabase-client";
import { registerOneSignalIdentity } from "@/lib/clinic/onesignal";
import { TTTAlarmWatcher, TTTScreen } from "@/components/clinic/ttt";
const YoutubeSubscriptionInvite = lazy(() => import("@/components/clinic/youtube-subscription-invite").then((module) => ({ default: module.YoutubeSubscriptionInvite })));

const AdminScreen = lazy(() => import("@/components/clinic/admin").then(m => ({ default: m.AdminScreen })));
const DirectorAccessGate = lazy(() => import("@/components/clinic/director-access-gate").then(m => ({ default: m.DirectorAccessGate })));
const DirectorControlPanel = lazy(() => import("@/components/clinic/more").then(m => ({ default: m.DirectorControlPanel })));
const LeaderboardScreen = lazy(() => import("@/components/clinic/more").then(m => ({ default: m.LeaderboardScreen })));
const LessonsScreen = lazy(() => import("@/components/clinic/more").then(m => ({ default: m.LessonsScreen })));
const ProgressScreen = lazy(() => import("@/components/clinic/more").then(m => ({ default: m.ProgressScreen })));
const SettingsScreen = lazy(() => import("@/components/clinic/more").then(m => ({ default: m.SettingsScreen })));
const StaffScreen = lazy(() => import("@/components/clinic/more").then(m => ({ default: m.StaffScreen })));
const BankDesk = lazy(() => import("@/components/clinic/more").then(m => ({ default: m.BankDesk })));
const CompDetail = lazy(() => import("@/components/clinic/compete").then(m => ({ default: m.CompDetail })));
const CompeteHome = lazy(() => import("@/components/clinic/compete").then(m => ({ default: m.CompeteHome })));
const AssignmentScreens = lazy(() => import("@/components/clinic/compete").then(m => ({ default: m.AssignmentScreens })));
const VideoVoteScreen = lazy(() => import("@/components/clinic/compete").then(m => ({ default: m.VideoVoteScreen })));
const DifficultAssignmentScreen = lazy(() => import("@/components/clinic/difficult-assignment").then(m => ({ default: m.DifficultAssignmentScreen })));
const PracticeSetup = lazy(() => import("@/components/clinic/learn").then(m => ({ default: m.PracticeSetup })));
const SessionScreen = lazy(() => import("@/components/clinic/learn").then(m => ({ default: m.SessionScreen })));
const ReviewScreen = lazy(() => import("@/components/clinic/learn").then(m => ({ default: m.ReviewScreen })));
const VideoScreen = lazy(() => import("@/components/clinic/learn").then(m => ({ default: m.VideoScreen })));
const HomeScreen = lazy(() => import("@/components/clinic/home").then(m => ({ default: m.HomeScreen })));
const LiveScreen = lazy(() => import("@/components/clinic/learn").then(m => ({ default: m.LiveScreen })));
const CoinDesk = lazy(() => import("@/components/clinic/learn").then(m => ({ default: m.CoinDesk })));
const WorkflowDesk = lazy(() => import("@/components/clinic/workflow-desk").then(m => ({ default: m.WorkflowDesk })));
const AssocScreen = lazy(() => import("@/components/clinic/social").then(m => ({ default: m.AssocScreen })));
const AssociationsScreen = lazy(() => import("@/components/clinic/social").then(m => ({ default: m.AssociationsScreen })));
const CallScreen = lazy(() => import("@/components/clinic/social").then(m => ({ default: m.CallScreen })));
const ChatHome = lazy(() => import("@/components/clinic/social").then(m => ({ default: m.ChatHome })));
const CounselorScreen = lazy(() => import("@/components/clinic/social").then(m => ({ default: m.CounselorScreen })));
const DirectoryScreen = lazy(() => import("@/components/clinic/social").then(m => ({ default: m.DirectoryScreen })));
const GuideScreen = lazy(() => import("@/components/clinic/social").then(m => ({ default: m.GuideScreen })));
const InspectorScreen = lazy(() => import("@/components/clinic/social").then(m => ({ default: m.InspectorScreen })));
const NoticeScreen = lazy(() => import("@/components/clinic/social").then(m => ({ default: m.NoticeScreen })));
const NotificationDetailScreen = lazy(() => import("@/components/clinic/social").then(m => ({ default: m.NotificationDetailScreen })));
const ParentScreen = lazy(() => import("@/components/clinic/social").then(m => ({ default: m.ParentScreen })));
const ProfileScreen = lazy(() => import("@/components/clinic/social").then(m => ({ default: m.ProfileScreen })));
const RoomScreen = lazy(() => import("@/components/clinic/social").then(m => ({ default: m.RoomScreen })));
const SponsorScreen = lazy(() => import("@/components/clinic/social").then(m => ({ default: m.SponsorScreen })));
const TeacherScreen = lazy(() => import("@/components/clinic/social").then(m => ({ default: m.TeacherScreen })));
const DirectorAiAssistant = lazy(() => import("@/components/clinic/director-ai").then(m => ({ default: m.DirectorAiAssistant })));
const StoryStudio = lazy(() => import("@/components/clinic/story-studio").then(m => ({ default: m.StoryStudio })));
const ShareWhatYouLearned = lazy(() => import("@/components/clinic/share-what-you-learned").then(m => ({ default: m.ShareWhatYouLearned })));
const StaffTasksScreen = lazy(() => import("@/components/clinic/staff-tasks").then(m => ({ default: m.StaffTasksScreen })));
const ResearchScreen = lazy(() => import("@/components/clinic/research-screen").then(m => ({ default: m.ResearchScreen })));
const FamilyHub = lazy(() => import("@/components/clinic/family-hub").then(m => ({ default: m.FamilyHub })));
const FormulaScreen = lazy(() => import("@/components/clinic/knowledge-center").then(m => ({ default: m.FormulaScreen })));
const KnowledgeAdminScreen = lazy(() => import("@/components/clinic/knowledge-center").then(m => ({ default: m.KnowledgeAdminScreen })));
const TeacherHub = lazy(() => import("@/components/clinic/teacher-hub").then(m => ({ default: m.TeacherHub })));
const PrayerTimeScreen = lazy(() => import("@/components/clinic/prayer-time").then(m => ({ default: m.PrayerTimeScreen })));

type ResearchVideoLock = { key: string; videoId: string; topic: string; question: string };

export function ClinicRoot() {
  const [booted, setBooted] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const cachedUserId = useClinic((s) => s.sessionUserId);
  const [passwordRecovery, setPasswordRecovery] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setPasswordRecovery(true);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    let live = true;
    void Promise.resolve(useClinic.persist.rehydrate()).then(async () => {
      if (!live) return;
      const state = useClinic.getState();
      // Keep the previous destination available for an optional recall after returning Home.
      const previousStack = state.stacks[state.activeTab] ?? [];
      const hadPreviousActivity = state.activeTab !== "home" || previousStack.length > 1;
      state.setRecallTarget(hadPreviousActivity ? { activeTab: state.activeTab, stacks: state.stacks, paperTab: state.paperTab, lessonHold: state.lessonHold } : null);
      state.resetNavigationToHome();
      if (!state.themeChosen) state.setLook({ theme: "soft", themeChosen: true });
      document.documentElement.dataset.theme = useClinic.getState().theme;
      // Render immediately from the persisted app state. A previously verified
      // local session can open the cached app while Supabase verification runs
      // in the background; a fresh install waits for that check before showing Gate.
      if (live) setBooted(true);
      try {
        // Do not leave Android WebView showing an empty page if the network-backed
        // session verification stalls. Let the sign-in gate appear after 8 seconds;
        // a verification that finishes later can still restore the session.
        await Promise.race([
          restoreVerifiedClinicSession(),
          new Promise<void>((resolve) => window.setTimeout(resolve, 8000)),
        ]);
      } catch {
        // The verified-session helper preserves a valid local session on transient outages.
      }
      if (live) setSessionReady(true);
    }).catch(() => {
      if (live) setBooted(true);
    });
    return () => { live = false; };
  }, []);

  if (!booted || (!cachedUserId && !sessionReady)) return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-[#103f78] px-6 text-center text-white" aria-busy="true" aria-label="Opening Mathematics Clinic">
      <img src={`${import.meta.env.BASE_URL}brand/logo-dark.jpg`} alt="Mathematics Clinic" className="h-28 w-28 rounded-2xl border border-white/25 bg-black object-contain shadow-xl" />
      <div className="text-xl font-extrabold tracking-wide">Mathematics Clinic</div>
      <div className="h-1.5 w-36 overflow-hidden rounded-full bg-white/20"><div className="h-full w-1/2 animate-pulse rounded-full bg-white" /></div>
      <p className="max-w-xs text-sm text-white/85">Opening your learning clinic…</p>
    </main>
  );

  return <ClinicApp passwordRecovery={passwordRecovery} onPasswordRecoveryComplete={() => setPasswordRecovery(false)} />;
}

function ClinicApp({ passwordRecovery, onPasswordRecoveryComplete }: { passwordRecovery: boolean; onPasswordRecoveryComplete: () => void }) {
  const userId = useClinic((s) => s.sessionUserId);
  const currentRole = useClinic((s) => s.me()?.role);
  const hub = useClinic((s) => s.hubOpen);
  const locked = useClinic((s) => s.locked);
  const push = useClinic((s) => s.push);
  const recallTarget = useClinic((s) => s.recallTarget);
  const resumeRecall = useClinic((s) => s.resumeRecall);
  const setRecallTarget = useClinic((s) => s.setRecallTarget);
  const [recallSeconds, setRecallSeconds] = useState(15);
  const [showRecoveryEmailReminder, setShowRecoveryEmailReminder] = useState(false);
  const [showYoutubeInvite, setShowYoutubeInvite] = useState(false);
  const [researchVideoLock, setResearchVideoLock] = useState<ResearchVideoLock | null>(null);
  const checkAssignedResearchRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!userId || !recallTarget) return;
    setRecallSeconds(15);
    const timer = window.setInterval(() => {
      setRecallSeconds((seconds) => {
        if (seconds <= 1) {
          window.clearInterval(timer);
          setRecallTarget(null);
          return 0;
        }
        return seconds - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [userId, Boolean(recallTarget), setRecallTarget]);

  useEffect(() => {
    if (!userId || !supabase) return;
    let active = true;
    void supabase.functions.invoke("clinic-email-security", { body: { action: "email_status" } }).then(({ data, error }) => {
      if (!active || error || data?.ok !== true || data.verified === true) return;
      const firstKey = `mc-recovery-email-first-seen:${userId}`;
      const promptKey = `mc-recovery-email-last-prompt:${userId}`;
      const now = Date.now();
      let firstSeen = Number(localStorage.getItem(firstKey) || 0);
      if (!firstSeen) { firstSeen = now; localStorage.setItem(firstKey, String(firstSeen)); }
      const lastPrompt = Number(localStorage.getItem(promptKey) || 0);
      if (now - firstSeen >= 7 * 24 * 60 * 60 * 1000 && (!lastPrompt || now - lastPrompt >= 7 * 24 * 60 * 60 * 1000)) {
        setShowRecoveryEmailReminder(true);
        localStorage.setItem(promptKey, String(now));
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [userId]);
  useEffect(() => {
    if (!userId || !supabase || !navigator.onLine) return;
    let active = true;
    const cacheKey = "mc-published-lesson-catalogue-v1";
    const isFreshCache = () => {
      try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || "null") as { savedAt?: number } | null;
        return Boolean(cached?.savedAt && Date.now() - cached.savedAt < 6 * 60 * 60 * 1000);
      } catch { return false; }
    };
    // Keep lesson metadata prefetch for offline access, but delay it so AppMint can finish first-screen rendering first.
    if (isFreshCache()) return;
    const timer = window.setTimeout(() => {
      const state = useClinic.getState();
      const currentStack = state.stacks[state.activeTab] ?? [];
      const currentScreen = currentStack[currentStack.length - 1]?.name ?? "home";
      // Lessons loads its own catalogue. Do not start a second copy of the
      // same four requests while that screen is already loading.
      if (!active || !navigator.onLine || isFreshCache() || currentScreen === "lessons") return;
      void (async () => {
        try {
          const [topicResult, levelResult, videoResult, linkResult] = await Promise.all([
            supabase!.from("mc_lesson_topics").select("id,title,parent_topic_id,description,is_published,sort_order").eq("is_published", true).order("sort_order").order("title"),
            supabase!.from("mc_lesson_topic_levels").select("topic_id,academic_level"),
            supabase!.from("mc_lesson_videos").select("id,youtube_video_id,title").eq("is_published", true).order("title"),
            supabase!.from("mc_lesson_video_topics").select("video_id,topic_id"),
          ]);
          if (!active || topicResult.error || levelResult.error || videoResult.error || linkResult.error) return;
          const videos = videoResult.data ?? [];
          const videoIds = new Set(videos.map((video) => video.id));
          localStorage.setItem(cacheKey, JSON.stringify({
            savedAt: Date.now(),
            topics: topicResult.data ?? [],
            videos,
            topicLevels: levelResult.data ?? [],
            videoTopics: (linkResult.data ?? []).filter((link) => videoIds.has(link.video_id)),
          }));
        } catch { /* The cached lesson catalogue remains available during network interruptions. */ }
      })();
    }, 10000);
    return () => { active = false; window.clearTimeout(timer); };
  }, [userId]);
  useEffect(() => {
    if (userId) void registerOneSignalIdentity(userId);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    const timer = window.setTimeout(() => setShowYoutubeInvite(true), 10000);
    return () => window.clearTimeout(timer);
  }, [userId]);
  useEffect(() => {
    const client = supabase;
    if (!userId || !client) return;
    let live = true;
    const checkAssignedResearch = async () => {
      if (!live || document.visibilityState !== "visible") return;
      try {
        const { data, error } = await client.functions.invoke("clinic-research", { body: { action: "active_research" } });
        if (!live || error || !data?.ok || !Array.isArray(data.assignments)) return;
        const assignments = data.assignments as Array<{project_id:string;mc_research_projects?:{id:string;topic?:string;questions?:Array<{prompt?:string;youtube_video_id?:string}>}}>;
        const nextVideo = assignments.flatMap((assignment) => {
          const project = assignment.mc_research_projects;
          return (project?.questions ?? []).map((question, index) => {
            const videoId = String(question.youtube_video_id ?? "").trim();
            const key = "mc-research-video-watched:" + userId + ":" + assignment.project_id + ":" + index + ":" + videoId;
            return videoId ? { key, videoId, topic: String(project?.topic ?? "Mathematics Clinic Research"), question: String(question.prompt ?? "") } : null;
          }).filter((item): item is ResearchVideoLock => Boolean(item));
        }).find((item) => localStorage.getItem(item.key) !== "1");
        if (nextVideo) {
          setResearchVideoLock(nextVideo);
          useClinic.getState().setTab("research");
          return;
        }
        const state = useClinic.getState();
        const stack = state.stacks[state.activeTab] ?? [];
        const currentScreen = stack[stack.length - 1]?.name ?? "home";
        if (state.activeTab === "home" && currentScreen === "home" && assignments.length > 0) state.setTab("research");
      } catch { /* Retry when the app resumes or on the next scheduled check. */ }
    };
    checkAssignedResearchRef.current = () => { void checkAssignedResearch(); };
    void checkAssignedResearch();
    const timer = window.setInterval(() => void checkAssignedResearch(), 60000);
    const onResume = () => void checkAssignedResearch();
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("focus", onResume);
    return () => {
      live = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("focus", onResume);
      checkAssignedResearchRef.current = () => {};
    };
  }, [userId]);

  useEffect(() => {
    const client = supabase;
    // Only student accounts need to notify a linked parent when leaving the app.
    // Avoid sending requests that the backend correctly rejects for other roles.
    if (!userId || !client || currentRole !== "student") return;
    let lastSent = 0;
    let pending = false;
    const notifyParent = () => {
      if (pending || Date.now() - lastSent < 60_000) return;
      pending = true;
      void client.functions.invoke("clinic-family-links", { body: { action: "child_app_minimized" } })
        .then(() => { lastSent = Date.now(); })
        .catch(() => undefined)
        .finally(() => { pending = false; });
    };
    const onVisibility = () => { if (document.visibilityState === "hidden") notifyParent(); };
    const onPageHide = () => notifyParent();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [userId, currentRole]);

  if (passwordRecovery || !userId) return <Gate forcePasswordRecovery={passwordRecovery} onPasswordRecoveryComplete={onPasswordRecoveryComplete} />;
  if (locked) return <LockGate />;
  if (!hub) return <Away />;
  return (
    <Shell>
      <Suspense fallback={<div className="min-h-40 rounded-xl border border-line bg-card p-4 text-sm text-muted" role="status">Opening Mathematics Clinic…</div>}><Screens /></Suspense>
      {recallTarget && recallSeconds > 0 ? <div className="fixed inset-x-0 top-3 z-[90] flex justify-center px-3 pointer-events-none">
        <section className="pointer-events-auto w-full max-w-sm rounded-2xl border border-clinic bg-card p-4 text-center shadow-2xl" role="dialog" aria-modal="false" aria-label="Continue previous activity">
          <p className="text-xs font-bold uppercase tracking-wide text-clinic">Previous activity</p>
          <h2 className="mt-1 text-base font-bold text-navy">Continue from where you stopped?</h2>
          <p className="mt-1 text-xs text-muted">This reminder closes in {recallSeconds} seconds.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" className="min-h-11 rounded-xl bg-clinic px-3 text-sm font-bold text-white" onClick={() => { resumeRecall(); setRecallTarget(null); }}>Continue</button>
            <button type="button" className="min-h-11 rounded-xl border border-line bg-mist px-3 text-sm font-bold text-ink" onClick={() => setRecallTarget(null)}>Cancel</button>
          </div>
        </section>
      </div> : null}
      {researchVideoLock ? <ResearchVideoLockOverlay lock={researchVideoLock} onEnded={() => {
        localStorage.setItem(researchVideoLock.key, "1");
        setResearchVideoLock(null);
        window.setTimeout(() => checkAssignedResearchRef.current(), 500);
      }} /> : null}
      <TTTAlarmWatcher />
      {showYoutubeInvite ? <Suspense fallback={null}><YoutubeSubscriptionInvite clinicUserId={userId} /></Suspense> : null}
      {showRecoveryEmailReminder ? <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="clinic-recovery-email-title">
        <div className="w-full max-w-sm rounded-2xl border border-line bg-card p-5 shadow-2xl">
          <h2 id="clinic-recovery-email-title" className="text-lg font-bold text-navy">Add an email for easy PIN recovery</h2>
          <p className="mt-2 text-sm text-muted">Add and verify a recovery email now. If you ever forget your PIN, Mathematics Clinic can send a one-time code to your email.</p>
          <button className="mt-4 w-full rounded-xl bg-clinic px-4 py-3 text-sm font-semibold text-white" onClick={() => { setShowRecoveryEmailReminder(false); push({ name: "profile" }); }}>Add recovery email</button>
          <button className="mt-2 w-full rounded-xl px-4 py-3 text-sm font-semibold text-muted" onClick={() => setShowRecoveryEmailReminder(false)}>Remind me later</button>
        </div>
      </div> : null}
    </Shell>
  );
}

function ResearchVideoLockOverlay({ lock, onEnded }: { lock: ResearchVideoLock; onEnded: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const onEndedRef = useRef(onEnded);
  useEffect(() => { onEndedRef.current = onEnded; }, [onEnded]);
  useEffect(() => {
    let active = true;
    let player: { destroy?: () => void } | null = null;
    let timer = 0;
    const createPlayer = () => {
      const api = (window as any).YT;
      if (!active || !api?.Player || !host.current) return;
      player = new api.Player(host.current, {
        width: "100%", height: "100%", videoId: lock.videoId,
        playerVars: { autoplay: 1, controls: 1, rel: 0, playsinline: 1 },
        events: { onStateChange: (event: { data: number }) => { if (event.data === 0) onEndedRef.current(); } },
      });
    };
    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const script = document.createElement("script"); script.src = "https://www.youtube.com/iframe_api"; document.head.appendChild(script);
    }
    timer = window.setInterval(() => { if ((window as any).YT?.Player) { window.clearInterval(timer); createPlayer(); } }, 100);
    return () => { active = false; window.clearInterval(timer); player?.destroy?.(); };
  }, [lock.videoId]);
  return <div className="fixed inset-0 z-[10000] flex items-center justify-center overflow-y-auto bg-navy p-4 text-white" role="dialog" aria-modal="true" aria-labelledby="research-video-lock-title">
    <div className="w-full max-w-2xl space-y-4">
      <p className="text-xs font-bold uppercase tracking-widest text-clinic">Mathematics Clinic · Research</p>
      <h2 id="research-video-lock-title" className="text-2xl font-bold">Please watch this research video</h2>
      <p className="text-sm text-white/80">{lock.topic}</p>
      {lock.question ? <p className="rounded-xl border border-white/20 p-3 text-sm">{lock.question}</p> : null}
      <div className="aspect-video overflow-hidden rounded-xl bg-black"><div ref={host} className="h-full w-full" /></div>
      <p className="text-center text-sm text-white/80">Other Mathematics Clinic sections are temporarily unavailable. They will return when this video finishes.</p>
    </div>
  </div>;
}

function Screens() {
  const active = useClinic((s) => s.activeTab);
  const stacks = useClinic((s) => s.stacks);
  const screen = stacks[active][stacks[active].length - 1] ?? { name: "home" as const };

  switch (screen.name) {
    case "home":
      return <HomeScreen />;
    case "more":
      return <HomeScreen />;
    case "difficult-assignment":
      return <DifficultAssignmentScreen />;
    case "practice":
      return <PracticeSetup />;
    case "session":
      return <SessionScreen />;
    case "review":
      return <ReviewScreen sessionId={screen.sessionId} />;
    case "video":
      return <VideoScreen youtubeId={screen.youtubeId} title={screen.title} audioOverrideEnabled={screen.audioOverrideEnabled} />;
    case "competitions":
      return <CompeteHome />;
    case "comp":
      return <CompDetail kind={screen.kind} />;
    case "assignments":
      return <AssignmentScreens />;
    case "assignment":
      return <AssignmentScreens id={screen.id} />;
    case "chat":
      return <ChatHome />;
    case "room":
      return <RoomScreen id={screen.id} />;
    case "call":
      return <CallScreen id={screen.id} />;
    case "counselor":
      return <CounselorScreen />;
    case "sponsor":
      return <SponsorScreen />;
    case "guide":
      return <GuideScreen />;
    case "admin":
      return <DirectorAccessGate mode="staff"><AdminScreen /></DirectorAccessGate>;
    case "dmc":
      return <DirectorAccessGate mode="director"><DirectorControlPanel /></DirectorAccessGate>;
    case "director-ai":
      return <DirectorAiAssistant />;
    case "story-studio":
      return <StoryStudio />;
    case "share-what-learned":
      return <ShareWhatYouLearned />;
    case "staff-tasks":
      return <StaffTasksScreen />;
    case "profile":
      return <ProfileScreen />;
    case "coins":
      return <CoinDesk />;
    case "notifications":
      return <NoticeScreen />;
    case "notification-detail":
      return <NotificationDetailScreen id={screen.id} source={screen.source} />;
    case "directory":
      return <DirectoryScreen />;
    case "inspector":
      return <InspectorScreen userId={screen.userId} />;
    case "associations":
      return <AssociationsScreen />;
    case "assoc":
      return <AssocScreen id={screen.id} />;
    case "teacher":
      return <TeacherScreen />;
    case "parent":
      return <ParentScreen />;
    case "parents":
      return <FamilyHub />;
    case "mentees":
      return <TeacherHub />;
    case "bank":
      return <BankDesk />;
    case "lessons":
      return <LessonsScreen />;
    case "live":
      return <LiveScreen />;
    case "research":
      return <ResearchScreen />;
    case "formula":
      return <FormulaScreen />;
    case "knowledge-admin":
      return <DirectorAccessGate mode="director"><KnowledgeAdminScreen /></DirectorAccessGate>;
    case "progress":
      return <ProgressScreen />;
    case "leaderboard":
      return <LeaderboardScreen />;
    case "settings":
      return <SettingsScreen />;
    case "bankdesk":
      return <BankDesk />;
    case "staff":
      return <StaffScreen />;
    case "workflow":
      return <WorkflowDesk />;
    case "videos":
      return <VideoVoteScreen />;
    case "ttt":
      return <TTTScreen />;
    case "prayer-time":
      return <PrayerTimeScreen />;
    default:
      return <HomeScreen />;
  }
}
