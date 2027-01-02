import { useEffect, useRef, useState } from "react";
import { AdminScreen } from "@/components/clinic/admin";
import { DirectorAccessGate } from "@/components/clinic/director-access-gate";
import { Shell } from "@/components/clinic/chrome";
import { AssignmentScreens, CompDetail, CompeteHome, VideoVoteScreen } from "@/components/clinic/compete";
import { Away, Gate, LockGate, restoreVerifiedClinicSession } from "@/components/clinic/gate";
import { CoinDesk, FavouritesScreen, HomeScreen, LiveScreen, PracticeSetup, ReviewScreen, SessionScreen, VideoScreen } from "@/components/clinic/learn";
import { MultiplicationChallenge } from "@/components/clinic/multiplication";
import { WorkflowDesk } from "@/components/clinic/workflow-desk";
import {
  AssocScreen,
  AssociationsScreen,
  CallScreen,
  ChatHome,
  CounselorScreen,
  DirectoryScreen,
  GuideScreen,
  InspectorScreen,
  NoticeScreen,
  NotificationDetailScreen,
  NotificationSoundWatcher,
  ParentScreen,
  ProfileScreen,
  RoomScreen,
  SponsorScreen,
  TeacherScreen,
} from "@/components/clinic/social";
import { BankDesk, DirectorControlPanel, LeaderboardScreen, LessonsScreen, ProgressScreen, SettingsScreen, StaffScreen } from "@/components/clinic/more";
import { ResearchScreen } from "@/components/clinic/research-screen";
import { useClinic } from "@/lib/clinic/store";
import { supabase } from "@/lib/auth/supabase-client";
import { registerOneSignalIdentity } from "@/lib/clinic/onesignal";
import { DirectorAiAssistant } from "@/components/clinic/director-ai";
import { StoryStudio } from "@/components/clinic/story-studio";
import { ShareWhatYouLearned } from "@/components/clinic/share-what-you-learned";
import { StaffTasksScreen } from "@/components/clinic/staff-tasks";
import { TTTAlarmWatcher, TTTScreen } from "@/components/clinic/ttt";
import { DifficultAssignmentScreen } from "@/components/clinic/difficult-assignment";
import { LivePrivateTutorialScreen } from "@/components/clinic/live-private-tutorial";
import { TeacherTutorialsScreen } from "@/components/clinic/teacher-tutorials";
import { FamilyHub } from "@/components/clinic/family-hub";
import { FormulaScreen, KnowledgeAdminScreen } from "@/components/clinic/knowledge-center";
import { TeacherHub } from "@/components/clinic/teacher-hub";
import { PrayerTimeScreen } from "@/components/clinic/prayer-time";
import { ClinicLoadingScreen } from "@/components/clinic/splash";
import { DirectorRolePreview } from "@/components/clinic/director-role-preview";
import { StudentTutorialAdPopup } from "@/components/clinic/student-tutorial-ad-popup";

type ResearchVideoLock = { key: string; videoId: string; topic: string; question: string };

export function ClinicRoot() {
  const [booted, setBooted] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const cachedUserId = useClinic((s) => s.sessionUserId);
  const theme = useClinic((s) => s.theme);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const competitionLinkHandled = useRef(false);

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
      // Keep the persisted tab and screen stack so Chrome refresh resumes where the learner was.
      if (!state.themeChosen) state.setLook({ theme: "soft", themeChosen: true });
      document.documentElement.dataset.theme = useClinic.getState().theme;
      // Render immediately from the persisted app state. A previously verified
      // local session can open the cached app while Supabase verification runs
      // in the background; a fresh install waits for that check before showing Gate.
      if (live) setBooted(true);
      // Never leave the launch screen hanging if Supabase Auth or account
      // verification is slow/unreachable. A cached verified session can still
      // open immediately; otherwise show the sign-in gate after this deadline.
      const restore = (async () => {
        try {
          const savedDirector = sessionStorage.getItem("mc-director-return-session-v1");
          if (savedDirector && supabase) {
            const parsed = JSON.parse(savedDirector) as { access_token?: string; refresh_token?: string };
            if (typeof parsed.access_token === "string" && typeof parsed.refresh_token === "string") {
              const restored = await supabase.auth.setSession({ access_token: parsed.access_token, refresh_token: parsed.refresh_token });
              if (!restored.error) sessionStorage.removeItem("mc-director-return-session-v1");
            } else sessionStorage.removeItem("mc-director-return-session-v1");
          }
        } catch {
          // If the temporary Director restore record is malformed, discard it and let normal session recovery run.
          sessionStorage.removeItem("mc-director-return-session-v1");
        }
        await restoreVerifiedClinicSession();
      })().catch(() => undefined);
      await Promise.race([
        restore,
        new Promise<void>((resolve) => window.setTimeout(resolve, 8000)),
      ]);
      if (live) setSessionReady(true);
    }).catch(() => {
      // Storage can be unavailable or contain damaged JSON on a PWA install.
      // Always release the launch screen and show the sign-in gate in that case.
      if (live) {
        setBooted(true);
        setSessionReady(true);
      }
    });
    const hydrationFallback = window.setTimeout(() => {
      // A stalled IndexedDB/localStorage hydration must never leave a black screen.
      if (live) {
        setBooted(true);
        setSessionReady(true);
      }
    }, 6000);
    return () => {
      live = false;
      window.clearTimeout(hydrationFallback);
    };
  }, []);

  useEffect(() => {
    if (!sessionReady || !cachedUserId || competitionLinkHandled.current) return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has("local_competition_invite")) return;
    competitionLinkHandled.current = true;
    const state = useClinic.getState();
    state.setTab("home");
    state.push({ name: "practice" });
  }, [sessionReady, cachedUserId]);

  if (!booted || (!cachedUserId && !sessionReady)) return <ClinicLoadingScreen theme={theme} label="Opening Mathematics Clinic…" />;

  return <ClinicApp passwordRecovery={passwordRecovery} onPasswordRecoveryComplete={() => setPasswordRecovery(false)} />;
}

function ClinicApp({ passwordRecovery, onPasswordRecoveryComplete }: { passwordRecovery: boolean; onPasswordRecoveryComplete: () => void }) {
  const userId = useClinic((s) => s.sessionUserId);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("quick_share_connect") !== "1" || !supabase) return;
    let active = true;
    void (async () => {
      try {
        const returnTo = params.get("return_to") || "";
        const target = new URL(returnTo);
        if (target.origin !== "https://my-share.adeyemiadewale961.workers.dev" || target.pathname !== "/") {
          throw new Error("The My Share return address is not trusted.");
        }
        const { data, error } = await supabase.auth.getSession();
        if (error || !data.session?.access_token) throw new Error("Please sign in to Mathematics Clinic first, then connect My Share again.");
        const response = await fetch("https://mqykebttvxfwrtcyfpdf.supabase.co/functions/v1/quick-share", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "apikey": "sb_publishable_rbB9VnA8ZsOdySTYApSXxA_-JXWYtR1",
            "Authorization": "Bearer " + data.session.access_token,
          },
          body: JSON.stringify({ action: "create_invite" }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.token) throw new Error(result.error || "The Global Director invitation could not be created.");
        target.searchParams.set("invite", result.token);
        target.searchParams.set("director_created", "1");
        window.location.replace(target.toString());
      } catch (cause) {
        if (!active) return;
        window.history.replaceState({}, "", window.location.pathname);
        window.alert(cause instanceof Error ? cause.message : "My Share connection failed.");
      }
    })();
    return () => { active = false; };
  }, [userId]);
  useEffect(() => {
    if (!userId) return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has("tutorial_invite") && !params.has("tutorial_public")) return;
    const state = useClinic.getState();
    const stack = state.stacks[state.activeTab] ?? [];
    const current = stack[stack.length - 1];
    if (current?.name !== "teacher-tutorials") state.push({ name: "teacher-tutorials" });
  }, [userId]);
  const hub = useClinic((s) => s.hubOpen);
  const locked = useClinic((s) => s.locked);
  const push = useClinic((s) => s.push);
  const recallTarget = useClinic((s) => s.recallTarget);
  const resumeRecall = useClinic((s) => s.resumeRecall);
  const setRecallTarget = useClinic((s) => s.setRecallTarget);
  const [recallSeconds, setRecallSeconds] = useState(15);
  const [showRecoveryEmailReminder, setShowRecoveryEmailReminder] = useState(false);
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
    void (async () => {
      try {
        const [topicResult, levelResult, videoResult, linkResult] = await Promise.all([
          supabase.from("mc_lesson_topics").select("id,title,parent_topic_id,description,is_published,sort_order").eq("is_published", true).order("sort_order").order("title"),
          supabase.from("mc_lesson_topic_levels").select("topic_id,academic_level"),
          supabase.from("mc_lesson_videos").select("id,youtube_video_id,title").eq("is_published", true).order("title"),
          supabase.from("mc_lesson_video_topics").select("video_id,topic_id"),
        ]);
        if (!active || topicResult.error || levelResult.error || videoResult.error || linkResult.error) return;
        const videos = videoResult.data ?? [];
        const videoIds = new Set(videos.map((video) => video.id));
        localStorage.setItem("mc-published-lesson-catalogue-v1", JSON.stringify({
          savedAt: Date.now(),
          topics: topicResult.data ?? [],
          videos,
          topicLevels: levelResult.data ?? [],
          videoTopics: (linkResult.data ?? []).filter((link) => videoIds.has(link.video_id)),
        }));
      } catch { /* The cached lesson catalogue remains available during network interruptions. */ }
    })();
    return () => { active = false; };
  }, [userId]);
  useEffect(() => {
    if (userId) void registerOneSignalIdentity(userId);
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
    const timer = window.setInterval(() => void checkAssignedResearch(), 30000);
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
    if (!userId || !client) return;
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
  }, [userId]);

  if (passwordRecovery || !userId) return <Gate forcePasswordRecovery={passwordRecovery} onPasswordRecoveryComplete={onPasswordRecoveryComplete} />;
  if (locked) return <LockGate />;
  if (!hub) return <Away />;
  return (
    <Shell>
      <DirectorRolePreview><Screens /></DirectorRolePreview>
      <LessonPlayerOverlay />
      <StudentTutorialAdPopup />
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
      <MultiplicationChallenge />
      <NotificationSoundWatcher />
      <TTTAlarmWatcher />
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
  return <ScreenContent />;
}

function LessonPlayerOverlay() {
  const active = useClinic((s) => s.activeTab);
  const stacks = useClinic((s) => s.stacks);
  const lessonHold = useClinic((s) => s.lessonHold);
  const closeLessonPlayer = useClinic((s) => s.closeLessonPlayer);
  const screen = stacks[active][stacks[active].length - 1] ?? { name: "home" as const };
  if (!lessonHold) return null;
  return <VideoScreen
    youtubeId={lessonHold.screen.youtubeId}
    title={lessonHold.screen.title}
    audioOverrideEnabled={lessonHold.screen.audioOverrideEnabled}
    queue={lessonHold.screen.queue}
    minimized={screen.name !== "video"}
    onClose={closeLessonPlayer}
  />;
}

function ScreenContent() {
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
    case "live-private-tutorial":
      return <LivePrivateTutorialScreen />;
    case "teacher-tutorials":
      return <TeacherTutorialsScreen />;
    case "practice":
      return <PracticeSetup />;
    case "session":
      return <SessionScreen />;
    case "review":
      return <ReviewScreen sessionId={screen.sessionId} />;
    case "video":
      return null;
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
    case "favourites":
      return <FavouritesScreen />;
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
