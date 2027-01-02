import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from "react";
import {
  Bell,
  BarChart3,
  Eye,
  EyeOff,
  BookOpen,
  CalendarDays,
  Check,
  ChevronLeft,
  ClipboardCheck,
  Coins,
  Copy,
  Fingerprint,
  FlaskConical,
  Flag,
  Forward,
  HeartHandshake,
  Heart,
  Home,
  Lock,
  LogOut,
  LayoutGrid,
  Megaphone,
  MessagesSquare,
  Pin,
  Users,
  Share2,
  Search,
  Smile,
  Trophy,
  VolumeX,
  Moon,
  Sun,
  X,
} from "lucide-react";
import { audioContext, playLock, playCorrect, playWrong } from "@/lib/clinic/audio";
import { compactId } from "@/lib/clinic/cloud";
import { screenBrief, screenTitle, useClinic } from "@/lib/clinic/store";
import type { FeatureId, Screen, TabId } from "@/lib/clinic/types";
import { TABS } from "@/lib/clinic/types";
import { supabase } from "@/lib/auth/supabase-client";
import { listClinicNotifications } from "@/lib/clinic/workflows";
import { AnimatedClinicLogo } from "@/components/clinic/splash";
import { ClinicGlobalSearch } from "@/components/clinic/global-search";
import { DEFAULT_HIDDEN_TABS, DEFAULT_MAIN_TABS, DEFAULT_MORE_TABS } from "@/lib/clinic/types";

export function ThemeSwitch() {
  const theme = useClinic((s) => s.theme);
  const setLook = useClinic((s) => s.setLook);
  const dark = theme === "soft";
  return (
    <button type="button" className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/30 bg-white/10 text-white" aria-label={dark ? "Switch to light theme" : "Switch to dark theme"} title={dark ? "Light theme" : "Dark theme"} onClick={() => setLook({ theme: dark ? "light" : "soft", themeChosen: true })}>
      {dark ? <Sun className="size-5" /> : <Moon className="size-5" />}
    </button>
  );
}

export function Btn({
  tone = "navy",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "navy" | "clinic" | "ghost" | "miss" | "paper" }) {
  const tones = {
    navy: "bg-navy text-paper",
    clinic: "bg-clinic text-paper",
    ghost: "bg-transparent text-navy border border-line",
    miss: "bg-miss text-paper",
    paper: "bg-card text-navy border border-line",
  };
  return (
    <button
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl px-4 py-2 text-sm font-semibold disabled:opacity-50 ${tones[tone]} ${className}`}
      {...props}
    />
  );
}

export function Field(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm text-ink outline-none ${props.className ?? ""}`}
    />
  );
}

export function Area(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={`w-full rounded-2xl border border-line bg-card px-3 py-3 text-sm text-ink outline-none ${props.className ?? ""}`}
    />
  );
}

const ChargeCtx = createContext<(req: ChargeRequest) => void>(() => {});
const SensitiveCtx = createContext<(reason: string) => Promise<boolean>>(async () => false);

export function useChargeMenu() {
  return useContext(ChargeCtx);
}
export function useSensitive() {
  return useContext(SensitiveCtx);
}

type ChargeRequest = {
  text: string;
  label: string;
  screen?: Screen;
};

export function Charge({
  text,
  label,
  screen,
  className = "",
  onOpen,
  adminOnly = true,
  children,
}: {
  text: string;
  label: string;
  screen?: Screen;
  className?: string;
  onOpen?: () => void;
  adminOnly?: boolean;
  children: ReactNode;
}) {
  const openMenu = useChargeMenu();
  const me = useClinic((s) => s.me());
  const isGlobalAdmin = Boolean(me && ["director", "admin", "lead", "lead_admin", "manager"].includes(me.role));
  const timer = useRef<number>(0);
  const long = useRef(false);
  const [hot, setHot] = useState(false);

  const clear = () => {
    window.clearTimeout(timer.current);
    setHot(false);
  };

  return (
    <div
      className={`relative ${className}`}
      onPointerDown={(event) => {
        long.current = false;
        if (adminOnly && !isGlobalAdmin) return;
        const target = event.target as HTMLElement;
        const selectionTarget = target.closest("input, textarea, select, button, a, [contenteditable='true'], [contenteditable=''], .allow-text-selection");
        if (selectionTarget) return;
        setHot(true);
        timer.current = window.setTimeout(() => {
          const selection = window.getSelection();
          if (selection && !selection.isCollapsed) {
            setHot(false);
            return;
          }
          long.current = true;
          setHot(false);
          openMenu({ text, label, screen });
        }, 900);
      }}
      onPointerUp={() => {
        clear();
      }}
      onPointerLeave={clear}
      onPointerCancel={clear}
      onClick={() => {
        if (long.current) {
          long.current = false;
          return;
        }
        onOpen?.();
      }}
    >
      {children}
      {hot ? <span className="pointer-events-none absolute inset-0 rounded-card border-2 border-clinic" /> : null}
    </div>
  );
}

const ICONS: Record<TabId, typeof Home> = {
  home: Home,
  lessons: BookOpen,
  favourites: Heart,
  progress: BarChart3,
  more: LayoutGrid,
  difficult: ClipboardCheck,
  competitions: Trophy,
  notifications: Bell,
  assignments: ClipboardCheck,
  chat: MessagesSquare,
  counselor: HeartHandshake,
  sponsor: Megaphone,
  guide: BookOpen,
  leaderboard: Trophy,
  ttt: CalendarDays,
  parents: Users,
  mentees: Users,
  research: FlaskConical,
  formula: BookOpen,
};

export function Shell({ children }: { children: ReactNode }) {
  const me = useClinic((s) => s.me());
  const setAudienceVisibility = useClinic((s) => s.setAudienceVisibility);
  const shown = useClinic((s) => s.shown);
  const activeTab = useClinic((s) => s.activeTab);
  const stacks = useClinic((s) => s.stacks);
  const setTab = useClinic((s) => s.setTab);
  const resetNavigationToHome = useClinic((s) => s.resetNavigationToHome);
  const pop = useClinic((s) => s.pop);
  const toast = useClinic((s) => s.toast);
  const toastIsSuccess = /success|saved|created|updated|published|approved|completed|pinned|forwarded|copied|submitted|activated|assigned|recorded|unlocked|correct/i.test(toast) && !/could not|not saved|failed|incorrect|wrong|error|unable|blocked/i.test(toast);
  const flash = useClinic((s) => s.flash);
  const alert = useClinic((s) => s.alert);
  const logout = useClinic((s) => s.logout);
  const login = useClinic((s) => s.login);
  const push = useClinic((s) => s.push);
  const setFlag = useClinic((s) => s.setFlag);
  const graduationForce = useClinic((s) => s.graduationForce);
  const graduate = useClinic((s) => s.graduate);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" ? true : navigator.onLine);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [switcher, setSwitcher] = useState(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [tabFocused, setTabFocused] = useState(false);
  const [tabsPickerOpen, setTabsPickerOpen] = useState(false);
  const [directorDualNavigation, setDirectorDualNavigation] = useState(false);
  useEffect(() => {
    const update = (event: Event) => setDirectorDualNavigation(Boolean((event as CustomEvent<{ enabled?: boolean }>).detail?.enabled));
    window.addEventListener("mc-director-dual-navigation", update);
    return () => window.removeEventListener("mc-director-dual-navigation", update);
  }, []);
  const [competitionFocusLock, setCompetitionFocusLock] = useState(() => sessionStorage.getItem("mc-local-competition-active") === "1");
  const [knownAccounts, setKnownAccounts] = useState<Array<{ id: string; fullName: string; photo: string; role?: string }>>([]);
  const [charge, setCharge] = useState<ChargeRequest | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const [sensitive, setSensitive] = useState<{ reason: string; resolve: (ok: boolean) => void } | null>(null);
  const [noticesOpen, setNoticesOpen] = useState(false);
  const [noticeOff, setNoticeOff] = useState<Record<string, boolean>>({});
  const noticeHold = useRef<number | null>(null);
  const [staffHint, setStaffHint] = useState(false);
  const [exitHint, setExitHint] = useState(false);
  const [exitConfirm, setExitConfirm] = useState(false);
  const allowExitOnce = useRef(false);
  const lastRootBackAt = useRef(0);
  const tabHistory = useRef<TabId[]>([]);
  const previousTab = useRef<TabId>(activeTab);
  const exitHintTimer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number; lock: "x" | "y" | null } | null>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const hold = useRef<number | null>(null);
  const theme = useClinic((s) => s.theme);
  const logo = theme === "soft" ? `${import.meta.env.BASE_URL}brand/logo-dark.jpg` : `${import.meta.env.BASE_URL}brand/logo.jpg`;
  const textSize = useClinic((s) => s.textSize);
  const setLook = useClinic((s) => s.setLook);
  const lockDesk = useClinic((s) => s.lockDesk);
  const coinNeed = useClinic((s) => s.coinNeed);
  const clearCoinNeed = useClinic((s) => s.clearCoinNeed);
  const [switchPin, setSwitchPin] = useState("");
  const [switchPinVisible, setSwitchPinVisible] = useState(false);
  const [switchTarget, setSwitchTarget] = useState<string | null>(null);
  const [switchFeedback, setSwitchFeedback] = useState<"wrong" | "success" | null>(null);
  const focusNavigation = useClinic((s) => s.focusNavigation);
  const taskbarRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const taskbar = taskbarRef.current;
    const activeItem = taskbar?.querySelector<HTMLElement>(`[data-tab-id="${activeTab}"]`);
    if (!taskbar || !activeItem) return;
    const left = activeItem.offsetLeft - (taskbar.clientWidth - activeItem.clientWidth) / 2;
    taskbar.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
  }, [activeTab]);
  const staffTriggered = useRef(false);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);

  useEffect(() => {
    if (!me?.id) {
      setUnreadNotificationCount(0);
      return;
    }
    let active = true;
    const refreshUnread = async () => {
      try {
        const result = await listClinicNotifications();
        let count = result.notifications.filter((notice) => !notice.read_at).length;
        if (supabase) {
          const { data, error } = await supabase.functions.invoke("clinic-security-notifications", { body: { action: "list" } });
          if (!error && Array.isArray(data?.notifications)) {
            count += data.notifications.filter((notice: { read_at?: string | null }) => !notice.read_at).length;
          }
        }
        if (active) setUnreadNotificationCount(count);
      } catch {
        // Keep the last known unread count during a temporary network failure.
      }
    };
    const onUpdated = () => { void refreshUnread(); };
    void refreshUnread();
    const timer = window.setInterval(() => void refreshUnread(), 20000);
    window.addEventListener("mc-notifications-updated", onUpdated);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("mc-notifications-updated", onUpdated);
    };
  }, [me?.id]);

  useEffect(() => {
    const client=supabase;
    if (!me?.id || !client) { setUnreadChatCount(0); return; }
    let active=true;
    const refreshChatUnread=async()=>{
      const {data,error}=await client.rpc("mc_list_unread_chat_rooms");
      if(active&&!error)setUnreadChatCount(Array.isArray(data)?data.reduce((sum,row)=>sum+Math.max(0,Number(row.unread_count)||0),0):0);
    };
    const onUpdated=()=>void refreshChatUnread();
    void refreshChatUnread();
    const timer=window.setInterval(refreshChatUnread,15000);
    window.addEventListener("mc-chat-unread-updated",onUpdated);
    return ()=>{active=false;window.clearInterval(timer);window.removeEventListener("mc-chat-unread-updated",onUpdated);};
  },[me?.id]);

  const [switchRoleFilter, setSwitchRoleFilter] = useState<string | null>(null);
  useEffect(() => {
    const openSwitcher = (event: Event) => {
      const role = (event as CustomEvent<{role?:string}>).detail?.role;
      setSwitchRoleFilter(role || null);
      setSwitchTarget(null);setSwitchPin("");setSwitchPinVisible(false);
      setSwitcher(true);
    };
    window.addEventListener("mc-open-account-switcher", openSwitcher);
    return () => window.removeEventListener("mc-open-account-switcher", openSwitcher);
  }, []);

  const [menuMain, setMenuMain] = useState<TabId[]>(DEFAULT_MAIN_TABS);
  const [menuMore, setMenuMore] = useState<TabId[]>(DEFAULT_MORE_TABS);
  const [menuHidden, setMenuHidden] = useState<TabId[]>(DEFAULT_HIDDEN_TABS);
  useEffect(() => {
    let live = true;
    const load = async () => {
      if (!supabase) return;
      const { data } = await supabase.from("mc_customer_menu_layout").select("menu_key,item_order").in("menu_key",["main","more","hidden"]);
      if (live && data) {
        const mainRow = data.find((row) => row.menu_key === "main");
        const moreRow = data.find((row) => row.menu_key === "more");
        const hiddenRow = data.find((row) => row.menu_key === "hidden");
        const allowed = TABS.map((item) => item.id).filter((id) => id !== "more");
        if (mainRow?.item_order?.length) {
          const main = [...new Set((mainRow.item_order as string[]).filter((id): id is TabId => allowed.includes(id as Exclude<TabId, "more">)))];
          if (!main.includes("home")) main.unshift("home");
          if (!main.includes("research")) main.push("research");
          setMenuMain(main);
        }
        if (moreRow?.item_order) {
          const more = [...new Set((moreRow.item_order as string[]).filter((id): id is TabId => id !== "research" && allowed.includes(id as Exclude<TabId, "more">)))];
          setMenuMore(more);
        }
        if (hiddenRow?.item_order) {
          const hidden = [...new Set((hiddenRow.item_order as string[]).filter((id): id is TabId => allowed.includes(id as Exclude<TabId, "more">)))].filter((id) => id !== "home");
          setMenuHidden(hidden);
        }
      }
    };
    void load();
    const update = () => { void load(); };
    window.addEventListener("mc-menu-layout-updated", update);
    return () => { live = false; window.removeEventListener("mc-menu-layout-updated", update); };
  }, []);
  const forcedRelationshipTabs: TabId[] = [];
  const tabs = [...menuMain, ...menuMore.filter((id) => !menuMain.includes(id)), ...forcedRelationshipTabs]
    .filter((id, index, all) => all.indexOf(id) === index)
    .map((id) => TABS.find((tab) => tab.id === id))
    .filter((tab): tab is (typeof TABS)[number] => Boolean(tab && tab.id !== "more" && tab.id !== "parents" && tab.id !== "mentees" && tab.id !== "formula" && (tab.id !== "assignments" || me?.role === "lead") && (!menuHidden.includes(tab.id) || forcedRelationshipTabs.includes(tab.id)) && shown(tab.feature) && (tab.id !== "sponsor" || me?.role !== "student")))
    .map((tab) => tab.id === "parents" ? { ...tab, label: me?.role === "parent" ? "Children" : "Parents" } : tab.id === "mentees" ? { ...tab, label: me?.role === "teacher" ? "Mentees" : "Teachers" } : tab.id === "lessons" ? { ...tab, label: me?.role === "student" ? "Lessons" : "Academic" } : tab.id === "difficult" ? { ...tab, label: "Submit" } : tab)
    .sort((a, b) => Number(a.id === "counselor") - Number(b.id === "counselor"));
  const [progressReminderDay, setProgressReminderDay] = useState(() => new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", weekday: "short" }).format(new Date()));
  useEffect(() => {
    const refreshDay = () => setProgressReminderDay(new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", weekday: "short" }).format(new Date()));
    const timer = window.setInterval(refreshDay, 60_000);
    refreshDay();
    return () => window.clearInterval(timer);
  }, []);
  const progressReminder = (me?.role === "teacher" && progressReminderDay === "Mon")
    || ((me?.role === "student" || me?.role === "parent") && progressReminderDay === "Sun");
  // Persisted navigation can be incomplete after an app update or interrupted storage write.
  // Always provide a safe root stack so the entire app can still open and recover.
  const stack = Array.isArray(stacks?.[activeTab]) && stacks[activeTab].length
    ? stacks[activeTab]
    : [{ name: activeTab === "home" ? "home" as const : "home" as const }];
  const screen = stack[stack.length - 1] ?? { name: "home" as const };
  const atRoot = stack.length < 2;
  const title = screenTitle(screen);

  useEffect(() => {
    if (previousTab.current !== activeTab) {
      tabHistory.current = [...tabHistory.current.filter((tab) => tab !== previousTab.current), previousTab.current].slice(-20);
      previousTab.current = activeTab;
    }
  }, [activeTab]);

  useEffect(() => {
    if (!focusNavigation) {
      setTabFocused(false);
      setTabsPickerOpen(false);
    }
  }, [focusNavigation]);

  useEffect(() => {
    if (!me) return;
    const key = "mc-remembered-accounts-v1";
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "[]") as Array<{ id: string; fullName: string; photo: string }>;
      const current = { id: me.id, fullName: me.fullName, photo: me.photo || "", role: me.role };
      const next = [current, ...saved.filter((account) => account.id !== current.id)];
      localStorage.setItem(key, JSON.stringify(next));
      setKnownAccounts(next);
    } catch { setKnownAccounts([{ id: me.id, fullName: me.fullName, photo: me.photo || "", role: me.role }]); }
  }, [me?.id, me?.fullName, me?.photo]);

  useEffect(() => {
    const onCreated = (event: Event) => {
      const account = (event as CustomEvent<{id?:string;fullName?:string;photo?:string;role?:string}>).detail;
      if (!account?.id || !account.fullName) return;
      setKnownAccounts((current) => {
        const next = [{ id: account.id!, fullName: account.fullName!, photo: account.photo || "", role: account.role || "student" }, ...current.filter((item) => item.id !== account.id)];
        try { localStorage.setItem("mc-remembered-accounts-v1", JSON.stringify(next)); } catch { /* Keep the in-memory switch option for this session. */ }
        return next;
      });
    };
    window.addEventListener("mc-account-created", onCreated);
    return () => window.removeEventListener("mc-account-created", onCreated);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.size = textSize;
  }, [theme, textSize]);
  useEffect(() => {
    const client = supabase;
    if (!me || !["student", "teacher", "parent"].includes(me.role) || !client) return;
    const channel = client
      .channel("mc-feature-visibility-" + me.role)
      .on("postgres_changes", { event: "*", schema: "public", table: "mc_feature_audience_settings" }, async () => {
        const { data, error } = await client.from("mc_feature_audience_settings").select("feature_key,audience,enabled");
        if (error) return;
        const next: Record<string, boolean> = {};
        for (const row of data ?? []) next[String(row.feature_key) + ":" + String(row.audience)] = Boolean(row.enabled);
        setAudienceVisibility(next);
      })
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [me?.role, setAudienceVisibility]);
  useEffect(() => {
    const syncLock = (event?: Event) => {
      const detail = (event as CustomEvent<{active?:boolean}> | undefined)?.detail;
      const active = typeof detail?.active === "boolean" ? detail.active : sessionStorage.getItem("mc-local-competition-active") === "1";
      setCompetitionFocusLock(active);
    };
    window.addEventListener("mc-competition-focus-lock", syncLock);
    const onResume = () => syncLock();
    window.addEventListener("pageshow", onResume);
    return () => { window.removeEventListener("mc-competition-focus-lock", syncLock); window.removeEventListener("pageshow", onResume); };
  }, []);

  useEffect(() => {
    const resume = () => {
      if (document.visibilityState !== "visible") return;
      // Re-open the realtime transport after Android/WebView suspends the page.
      try { supabase?.realtime.connect(); } catch { /* Realtime also retries automatically. */ }
      window.dispatchEvent(new Event("mc-app-resumed"));
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, []);

  const leaveOrBack = () => {
    if (charge) { setCharge(null); return; }
    const directorBack = new Event("mc-director-back-request", { cancelable: true });
    window.dispatchEvent(directorBack);
    if (directorBack.defaultPrevented) return;
    const notificationBack = new Event("mc-notifications-back-request", { cancelable: true });
    window.dispatchEvent(notificationBack);
    if (notificationBack.defaultPrevented) return;
    const lessonBack = new Event("mc-lessons-back-request", { cancelable: true });
    window.dispatchEvent(lessonBack);
    if (lessonBack.defaultPrevented) return;
    if (screen.name === "dmc") {
      const directorBack = new Event("mc-director-back-request", { cancelable: true });
      window.dispatchEvent(directorBack);
      if (directorBack.defaultPrevented) return;
      pop();
      setTabFocused(false);
      return;
    }
    if (atRoot) {
      const previous = tabHistory.current.pop();
      if (previous && previous !== activeTab) {
        setTab(previous);
        setTabFocused(false);
        return;
      }
    }
    pop();
  };

  useEffect(() => {
    const pushState = () => history.pushState({ matsHub: true }, "");
    pushState();
    const onPop = () => {
      if (allowExitOnce.current) { allowExitOnce.current = false; return; }
      if (sessionStorage.getItem("mc-local-competition-active") === "1") { pushState(); return; }
      if (atRoot && activeTab === "home") {
        const now = Date.now();
        if (now - lastRootBackAt.current <= 2000) {
          lastRootBackAt.current = 0;
          setExitHint(false);
          setExitConfirm(true);
          if (exitHintTimer.current !== null) window.clearTimeout(exitHintTimer.current);
          exitHintTimer.current = null;
          pushState();
          return;
        }
        lastRootBackAt.current = now;
        setExitHint(true);
        if (exitHintTimer.current !== null) window.clearTimeout(exitHintTimer.current);
        exitHintTimer.current = window.setTimeout(() => {
          lastRootBackAt.current = 0;
          exitHintTimer.current = null;
          setExitHint(false);
        }, 2000);
        pushState();
        return;
      }
      leaveOrBack();
      pushState();
    };
    const onNativeBack = (event: Event) => {
      event.preventDefault();
      if (sessionStorage.getItem("mc-local-competition-active") === "1" || exitConfirm) return;
      onPop();
    };
    const onBackKey = (event: KeyboardEvent) => {
      if (!(event.key==="Escape" || event.key==="BrowserBack" || event.keyCode===4)) return;
      const target=event.target as HTMLElement|null;
      if(target && (target.isContentEditable || ["INPUT","TEXTAREA","SELECT"].includes(target.tagName))) return;
      event.preventDefault();
      if (sessionStorage.getItem("mc-local-competition-active") === "1" || exitConfirm) return;
      onPop();
    };
    window.addEventListener("popstate", onPop);
    // AppMint / Android WebViews dispatch this event for the physical Back button.
    window.addEventListener("backbutton", onNativeBack);
    window.addEventListener("keydown",onBackKey);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("backbutton", onNativeBack);
      window.removeEventListener("keydown",onBackKey);
    };
    // The listener should stay with the latest stack.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atRoot, activeTab, stack.length, focusNavigation, tabFocused, exitConfirm]);

  const liveId = useClinic((s) => s.liveId);
  const sessions = useClinic((s) => s.sessions);
  const lessonHold = useClinic((s) => s.lessonHold);
  const tickPaper = useClinic((s) => s.tickPaper);
  const live = sessions.find((item) => item.id === liveId);
  const paperLive = Boolean(live && !live.finished);
  const onPaper = screen.name === "session";
  const onLesson = Boolean(
    lessonHold && activeTab === lessonHold.tab && screen.name === "video" && screen.youtubeId === lessonHold.screen.youtubeId,
  );
  const backNeeded = paperLive || Boolean(lessonHold) || !atRoot;

  useEffect(() => {
    const timer = window.setInterval(() => tickPaper(), 1000);
    return () => window.clearInterval(timer);
  }, [tickPaper]);

  const goTab = (dir: number) => {
    if (directorDualNavigation) {
      window.dispatchEvent(new CustomEvent("mc-member-swipe", { detail: { direction: dir } }));
      return;
    }
    const index = tabs.findIndex((tab) => tab.id === activeTab);
    const next = tabs[index + dir];
    if (next) setTab(next.id);
  };

  const august = new Date().getMonth() === 7 || graduationForce;

  return (
    <ChargeCtx.Provider value={setCharge}>
      <SensitiveCtx.Provider
        value={(reason) =>
          new Promise((resolve) => {
            setSensitive({ reason, resolve });
          })
        }
      >
        <div className="mx-auto flex min-h-dvh max-w-3xl flex-col bg-paper">
          <style>{`@keyframes mc-progress-blink { 0%, 49% { background-color: #2563eb; color: #ffffff; } 50%, 100% { background-color: transparent; color: inherit; } } .mc-progress-blink { animation: mc-progress-blink 1s steps(1,end) infinite; }`}</style>
          {!competitionFocusLock ? <header className="sticky top-0 z-20 border-b border-line bg-bar px-3 pt-2 pb-2 text-white">
            <div className="flex min-w-0 items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <button aria-label="Mathematics Clinic settings" className="size-9 shrink-0 overflow-hidden rounded-xl bg-card"
                  onPointerDown={() => { staffTriggered.current = false; hold.current = window.setTimeout(() => { staffTriggered.current = true; setStaffHint(true); }, 2000); }}
                  onPointerUp={() => { if (hold.current) window.clearTimeout(hold.current); }}
                  onPointerLeave={() => { if (hold.current) window.clearTimeout(hold.current); }}
                  onClick={() => { if (!staffTriggered.current) push({ name: "settings" }); }}>
                  {screen.name === "home" ? (
                    <AnimatedClinicLogo theme={theme} className="size-9 rounded-xl object-contain" />
                  ) : (
                    <img src={logo} alt="" className="size-9 bg-black object-cover" />
                  )}
                </button>
                <span className="whitespace-nowrap text-base font-extrabold tracking-tight">Mathematics Clinic</span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button type="button" className="size-9 shrink-0 overflow-hidden rounded-full border border-white/40 bg-white/10" aria-label="Switch account" title="Switch account" onClick={() => setSwitcher(true)}>
                  <img src={me?.photo || logo} alt="" className="size-9 object-cover" />
                </button>
                <ThemeSwitch />
              </div>
            </div>
            <div className="mt-2 flex min-w-0 items-center gap-2 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <button className="size-9 shrink-0 overflow-hidden rounded-full border border-white/30 bg-white/10" aria-label="Profile and account options" title="Open profile" onClick={() => push({ name: "profile" })}>
                <img src={me?.photo || logo} alt="" className="size-9 object-cover" />
              </button>
              <button className="min-w-0 shrink-0 text-left leading-tight" onClick={() => push({ name: "profile" })}>
                <span className="block whitespace-nowrap text-sm font-bold">{me?.fullName} {me?.id ? `(${compactId(me.id)})` : ""}</span>
              </button>
            </div>
            <div className="mt-2 flex min-w-0 items-center gap-3 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {shown("header.points") ? <span className="shrink-0 text-xs font-semibold tabular-nums">{me?.points ?? 0} pts</span> : null}
              {shown("header.coins") ? <button className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-clinic tabular-nums" onClick={() => push({ name: "coins" })}><Coins className="size-4" />{me?.coins ?? 0}</button> : null}
              <button type="button" className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/30 bg-white/10 text-white" aria-label="Search Mathematics Clinic" title="Search" onClick={() => setGlobalSearchOpen(true)}><Search className="size-5" /></button>
              <button type="button" className={`relative inline-flex size-9 shrink-0 items-center justify-center rounded-full border ${activeTab === "notifications" ? "border-white bg-white text-red-700 shadow-sm" : unreadNotificationCount > 0 ? "border-red-400 bg-red-600 text-white" : "border-white/30 bg-white/10 text-white"}`} aria-label={unreadNotificationCount > 0 ? `Notifications, ${unreadNotificationCount} unread` : "Notifications"} title="Notifications" onClick={() => push({ name: "notifications" })}>
                <Bell className="size-5" />
                {unreadNotificationCount > 0 ? <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-white px-1 text-center text-[9px] font-black leading-4 text-red-700">{unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}</span> : null}
              </button>

            </div>
            <div className="order-4 mt-2 flex items-center gap-1 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {backNeeded || tabFocused || (focusNavigation && activeTab !== "home" && atRoot) ? (
                <button
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-white"
                  onClick={leaveOrBack}
                  aria-label={atRoot && activeTab !== "lessons" && (tabFocused || (focusNavigation && activeTab !== "home")) ? "Return to Home" : "Back"}
                  title={atRoot && activeTab !== "lessons" && (tabFocused || (focusNavigation && activeTab !== "home")) ? "Return to Home" : "Back"}
                >
                  <ChevronLeft className="size-5" />
                </button>
              ) : null}

              {focusNavigation && activeTab !== "home" ? (
                <button
                  className="inline-flex min-h-9 items-center gap-1 rounded-full bg-white/15 px-3 text-xs font-bold text-white"
                  aria-label={tabsPickerOpen ? "Hide tabs" : "Show tabs"}
                  aria-expanded={tabsPickerOpen}
                  onClick={() => setTabsPickerOpen((open) => !open)}
                >
                  <LayoutGrid className="size-4" />
                  {tabsPickerOpen ? "Close" : "Tabs"}
                </button>
              ) : null}
              <button className="inline-flex size-9 items-center justify-center rounded-full bg-white/15 text-white" aria-label="Share this screen"
                onClick={async () => {
                  const shareText = "Mathematics Clinic · " + title + "\n" + screenBrief(screen);
                  try {
                    if (navigator.share) await navigator.share({ title: "Mathematics Clinic · " + title, text: shareText, url: window.location.href });
                    else if (navigator.clipboard) { await navigator.clipboard.writeText(shareText + "\n" + window.location.href); flash("Screen details copied. You can now share them."); }
                    else flash("Sharing is not available on this device.");
                  } catch (error) { if (!(error instanceof DOMException && error.name === "AbortError")) flash("This screen could not be shared."); }
                }}>
                <Share2 className="size-4" />
              </button>
              <span className="inline-flex size-9 items-center justify-center rounded-full bg-white/10 text-white/60" role="img" aria-label="Mathematics Clinic voice is being prepared" title="Mathematics Clinic voice is being prepared"><VolumeX className="size-5" /></span>
              <button
                className="inline-flex size-9 items-center justify-center rounded-full bg-white/15 text-xs font-bold text-white"
                aria-label="Text size"
                onClick={() => {
                  const order = ["sm", "md", "lg", "xl"] as const;
                  const next = order[(order.indexOf(textSize) + 1) % order.length];
                  setLook({ textSize: next });
                }}
              >
                {textSize.toUpperCase()}
              </button>
              <button
                className="inline-flex size-9 items-center justify-center rounded-full bg-white/15 text-white"
                aria-label="Lock this phone"
                onClick={() => {
                  playLock();
                  lockDesk();
                }}
              >
                <Lock className="size-5" />
              </button>

            </div>
            {noticesOpen ? (
              <div className="mt-2 space-y-2 rounded-2xl bg-white/10 p-3 text-sm">
                <p className="font-bold">Hold the bell to choose alerts. Tap a row to turn it off or on.</p>
                {[
                  ["alerts", "Alerts — competitions and deadlines"],
                  ["readme", "Read-me — explains each section once a day"],
                  ["research", "Research questions"],
                  ["care", "Customer Care"],
                  ["adverts", "Adverts"],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    className="flex min-h-11 w-full items-center justify-between rounded-xl bg-white/10 px-3 text-left font-semibold"
                    onClick={() => setNoticeOff((current) => ({ ...current, [id]: !current[id] }))}
                  >
                    {label}
                    <span>{noticeOff[id] ? "Off" : "On"}</span>
                  </button>
                ))}
                <button className="text-xs font-bold underline" onClick={() => setNoticesOpen(false)}>
                  Close
                </button>
              </div>
            ) : null}
          </header> : <div className="sticky top-0 z-30 border-b border-clinic bg-bar px-4 py-3 text-center text-sm font-bold text-white">Competition in progress — do not minimize or switch apps. Leaving this screen is recorded.</div>}
          {globalSearchOpen ? <ClinicGlobalSearch onClose={() => setGlobalSearchOpen(false)} /> : null}

          <main
            key={`${activeTab}-${stack.length}-${screen.name}`}
            ref={mainRef}
            className="screen-zoom flex-1 px-3 py-4"
            style={{ touchAction: "pan-y" }}
            onPointerDown={(event) => {
              if (!atRoot) { start.current = null; return; }
              if (event.pointerType === "mouse" && event.button !== 0) return;
              start.current = { x: event.clientX, y: event.clientY, lock: null };
              try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Pointer capture is optional in older WebViews. */ }
            }}
            onPointerMove={(event) => {
              if (!atRoot || !start.current) return;
              const dx = event.clientX - start.current.x;
              const dy = event.clientY - start.current.y;
              if (!start.current.lock) {
                if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
                start.current.lock = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
              }
              if (start.current.lock === "x" && mainRef.current) mainRef.current.style.transform = `translate3d(${Math.max(-80, Math.min(80, dx))}px, 0, 0)`;
            }}
            onPointerUp={(event) => {
              if (atRoot && start.current?.lock === "x") {
                const dx = event.clientX - start.current.x;
                if (dx > 56) goTab(-1);
                else if (dx < -56) goTab(1);
              }
              start.current = null;
              touchStart.current = null;
              if (mainRef.current) mainRef.current.style.transform = "";
            }}
            onPointerCancel={() => {
              start.current = null;
              if (mainRef.current) mainRef.current.style.transform = "";
            }}
            onTouchStart={(event) => {
              if (!atRoot) { touchStart.current = null; return; }
              const touch = event.changedTouches[0];
              if (touch) touchStart.current = { x: touch.clientX, y: touch.clientY };
            }}
            onTouchEnd={(event) => {
              if (!atRoot) { touchStart.current = null; start.current = null; if (mainRef.current) mainRef.current.style.transform = ""; return; }
              const touch = event.changedTouches[0];
              const origin = touchStart.current;
              touchStart.current = null;
              if (!touch || !origin) return;
              const dx = touch.clientX - origin.x;
              const dy = touch.clientY - origin.y;
              if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.25) goTab(dx > 0 ? -1 : 1);
              start.current = null;
              if (mainRef.current) mainRef.current.style.transform = "";
            }}
            onTouchCancel={() => {
              touchStart.current = null;
              start.current = null;
              if (mainRef.current) mainRef.current.style.transform = "";
            }}
          >
            {paperLive && !onPaper ? (
              <div className="mb-4 rounded-card border border-clinic bg-card p-4">
                <p className="text-sm font-bold text-navy">Competition is still running</p>
                <p className="mt-1 text-sm text-muted">The clock did not stop. Press Back to return to the paper.</p>
                <Btn className="mt-3" onClick={() => pop()}>
                  Return to competition
                </Btn>
              </div>
            ) : null}
            {!paperLive && lessonHold && !onLesson ? (
              <div className="mb-4 rounded-card border border-line bg-card p-4">
                <p className="text-sm font-bold text-navy">Lesson is still open</p>
                <p className="mt-1 text-sm text-muted">Press Back to continue {lessonHold.screen.title}.</p>
                <Btn className="mt-3" tone="navy" onClick={() => pop()}>
                  Return to lesson
                </Btn>
              </div>
            ) : null}
            {coinNeed ? (
              <div className="mb-4 rounded-card border border-clinic bg-card p-4">
                <p className="text-base font-bold text-navy">You need coins</p>
                <p className="mt-2 text-sm font-semibold">{coinNeed}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Btn tone="clinic" onClick={() => { clearCoinNeed(); push({ name: "lessons" }); }}>
                    Watch lessons
                  </Btn>
                  <Btn onClick={() => { clearCoinNeed(); push({ name: "coins" }); }}>Purchase coins</Btn>
                  <Btn tone="ghost" onClick={clearCoinNeed}>Close</Btn>
                </div>
              </div>
            ) : null}
            {exitHint ? (
              <div role="status" className="mb-3 rounded-xl border border-line bg-card px-4 py-3 text-center text-sm font-semibold text-navy">
                Press Back again within 2 seconds to exit Mathematics Clinic.
              </div>
            ) : null}
            {exitConfirm ? (
              <div className="fixed inset-0 z-[12000] flex items-center justify-center bg-black/65 p-5" role="dialog" aria-modal="true" aria-labelledby="mc-exit-title">
                <section className="w-full max-w-sm rounded-2xl border border-line bg-card p-5 text-center shadow-2xl">
                  <h2 id="mc-exit-title" className="text-lg font-extrabold text-ink">Do you want to exit Mathematics Clinic?</h2>
                  <p className="mt-2 text-sm text-muted">Your saved lesson progress will remain available when you return.</p>
                  <div className="mt-5 grid grid-cols-2 gap-3">
                    <Btn tone="ghost" onClick={() => { setExitConfirm(false); lastRootBackAt.current = 0; }}>Stay</Btn>
                    <Btn onClick={() => { setExitConfirm(false); allowExitOnce.current = true; window.history.back(); }}>Yes, exit</Btn>
                  </div>
                </section>
              </div>
            ) : null}
            {staffHint ? (
              <div className="mb-4 rounded-card border border-line bg-card p-4">
                <p className="text-sm font-semibold">Staff gate</p>
                <p className="mt-1 text-sm text-muted">Fingerprint, monthly key, and the secret question stay with the people who were briefed. Choose a desk only if you were assigned one.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Btn onClick={() => { setStaffHint(false); push({ name: "staff" }); }}>Open staff desk</Btn>
                  <Btn tone="ghost" onClick={() => setStaffHint(false)}>Close</Btn>
                </div>
              </div>
            ) : null}
            {children}
          </main>
          {!competitionFocusLock && me && !atRoot ? (
            <button
              type="button"
              onClick={() => { resetNavigationToHome(); setTabFocused(false); setTabsPickerOpen(false); }}
              aria-label="Go to Mathematics Clinic home"
              title="Home"
              className="fixed bottom-[max(5.5rem,calc(env(safe-area-inset-bottom)+4.75rem))] left-3 z-40 flex size-11 items-center justify-center rounded-full border border-white/20 bg-navy text-white shadow-xl"
            >
              <Home className="size-5" strokeWidth={2.7} />
            </button>
          ) : null}
          {switchFeedback ? (
            <div role="alert" aria-live="assertive" className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75">
              <div className={`flex size-56 items-center justify-center rounded-full border-8 bg-card shadow-2xl ${switchFeedback === "wrong" ? "border-red-600 text-red-600" : "border-green-600 text-green-600"}`}>
                {switchFeedback === "wrong" ? <X className="size-40" strokeWidth={5} /> : <Check className="size-40" strokeWidth={5} />}
              </div>
            </div>
          ) : null}

          {!competitionFocusLock && !directorDualNavigation && (atRoot || tabsPickerOpen) ? (
            <nav ref={taskbarRef} aria-label="Main sections" className="sticky bottom-0 z-20 mt-auto flex shrink-0 gap-1 overflow-x-auto overscroll-x-contain touch-pan-x border-t border-line bg-card px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            {tabs.map((tab) => {
              const Icon = ICONS[tab.id];
              const on = tab.id === activeTab;
              return (
                <button
                  key={tab.id}
                  data-tab-id={tab.id}
                  className={`mc-taskbar-item flex min-h-11 min-w-[72px] shrink-0 flex-col items-center justify-center rounded-2xl px-2 text-xs font-bold ${tab.id === "progress" && progressReminder ? "mc-progress-blink" : on ? (theme === "soft" ? "bg-clinic text-[#07111f] ring-2 ring-white/70 shadow-md" : "bg-navy text-paper shadow-md") : tab.id === "notifications" && unreadNotificationCount > 0 || tab.id === "chat" && unreadChatCount > 0 ? "bg-red-50 text-red-700" : (theme === "soft" ? "bg-transparent text-ink/70" : "bg-transparent text-ink")}`}
                  onClick={() => { setTab(tab.id); setTabFocused(false); setTabsPickerOpen(false); }}
                  aria-label={tab.label}
                >
                  <span className="relative inline-flex"><Icon className="mc-taskbar-icon size-6" strokeWidth={2.4} />{tab.id === "notifications" && unreadNotificationCount > 0 ? <span className="absolute -right-2 -top-1 min-w-4 rounded-full bg-red-600 px-1 text-center text-[9px] font-black leading-4 text-white">{unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}</span> : tab.id === "chat" && unreadChatCount > 0 ? <span className="absolute -right-2 -top-1 min-w-3 rounded-full bg-red-600 px-1 text-center text-[9px] font-black leading-4 text-white">{unreadChatCount > 99 ? "99+" : unreadChatCount}</span> : null}</span>
                  <span className="max-w-full whitespace-normal break-words text-center leading-tight">{tab.label}</span>{tab.id === "lessons" && me?.role !== "student" ? <span className="text-[10px] font-semibold leading-none">Lesson</span> : null}{tab.id === "difficult" ? <><span className="text-[10px] font-semibold leading-none">Difficult</span><span className="text-[10px] font-semibold leading-none">Question</span></> : null}
                </button>
              );
            })}
            </nav>
          ) : null}



          {toast ? (
            toastIsSuccess ? (
              <div role="status" aria-live="polite" className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 p-4">
                <div className="flex min-h-[34vh] w-full max-w-md flex-col items-center justify-center rounded-3xl border-2 border-green-500 bg-card px-6 py-8 text-center text-ink shadow-2xl">
                  <span className="mb-4 flex size-28 items-center justify-center rounded-full bg-green-600 text-white shadow-lg"><Check className="size-20" strokeWidth={4} /></span>
                  <span className="text-xl font-extrabold">Completed successfully</span>
                  <span className="mt-2 text-base font-semibold">{toast}</span>
                </div>
              </div>
            ) : (
              <div role="status" aria-live="polite" className="fixed bottom-24 left-1/2 z-30 flex max-w-[min(92vw,24rem)] -translate-x-1/2 flex-col items-center rounded-2xl border border-line bg-card px-5 py-3 text-center text-sm font-bold text-ink shadow-xl">
                {/could not|not saved|failed|incorrect|wrong|error|unable|blocked|does not|doesn.t/i.test(toast) ? <X className="mb-1 size-10 text-red-600" strokeWidth={3.5} /> : null}
                <span>{toast}</span>
              </div>
            )
          ) : null}
        </div>

        {switcher ? (
          <div className="fixed inset-0 z-[60] flex min-h-dvh flex-col bg-paper text-ink" role="dialog" aria-modal="true" aria-label="Switch account">
            <header className="flex shrink-0 items-center justify-between border-b border-line bg-bar px-4 py-3 text-white">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-white/70">Mathematics Clinic</p>
                <h2 className="text-xl font-bold">{switchTarget ? "Confirm account" : switchRoleFilter ? "Choose "+switchRoleFilter+" account" : "Switch account"}</h2>
              </div>
              <button type="button" aria-label="Close account switcher" className="inline-flex size-11 items-center justify-center rounded-xl bg-white/10" onClick={() => { setSwitcher(false); setSwitchTarget(null); setSwitchPin(""); setSwitchPinVisible(false); setSwitchRoleFilter(null); }}>
                <X className="size-6" />
              </button>
            </header>
            {switchTarget ? (
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-5 py-6" style={{ paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))" }}>
                {(() => { const selected = knownAccounts.find((account) => account.id === switchTarget); return selected ? (
                  <div className="mx-auto mt-4 w-full max-w-md">
                    <button type="button" className="mb-6 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-clinic" onClick={() => { setSwitchTarget(null); setSwitchPin(""); setSwitchPinVisible(false); }}>
                      <ChevronLeft className="size-5" /> Back to accounts
                    </button>
                    <section className="rounded-3xl border border-clinic bg-clinic/10 p-5 text-center">
                      <img src={selected.photo || logo} alt="" className="mx-auto size-20 rounded-full border-2 border-clinic object-cover" />
                      <h3 className="mt-3 text-xl font-bold text-ink">{selected.fullName}</h3>
                      <p className="mt-1 text-sm font-semibold text-muted">{selected.role ? `${selected.role[0].toUpperCase()}${selected.role.slice(1)} account` : "Clinic account"}</p>
                      <p className="mt-1 text-sm font-bold text-ink">Clinic ID: {compactId(selected.id)}</p>
                      <span className="mt-3 inline-flex rounded-full bg-clinic px-3 py-1 text-xs font-bold text-white">Selected account</span>
                    </section>
                    <form className="mt-7 space-y-4" onSubmit={async (event) => {
                      event.preventDefault();
                      if (switchPin.length !== 4) { flash("Enter the four-digit PIN for this account."); return; }
                      const error = await login(switchTarget, switchPin);
                      if (error) {
                        setSwitchFeedback("wrong");
                        playWrong();
                        window.setTimeout(() => setSwitchFeedback(null), 1000);
                        return;
                      }
                      setSwitchFeedback("success");
                      playCorrect();
                      window.setTimeout(() => {
                        setSwitcher(false);
                        setSwitchPin("");
                        setSwitchTarget(null);
                        setSwitchPinVisible(false);
                        setSwitchFeedback(null);
                      }, 650);
                    }}>
                      <div>
                        <label className="mb-2 block text-base font-bold text-ink" htmlFor="mc-switch-account-pin">Enter this account's 4-digit PIN</label>
                        <div className="relative">
                          <Field id="mc-switch-account-pin" value={switchPin} onChange={(event) => setSwitchPin(event.target.value.replace(/\\D/g, "").slice(0, 4))} inputMode="numeric" autoComplete="off" maxLength={4} type={switchPinVisible ? "text" : "password"} className="pr-14 text-center text-xl tracking-[0.4em]" aria-label="Account PIN" placeholder="••••" />
                          <button type="button" className="absolute right-1 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-xl border border-line bg-card text-ink shadow-sm" onClick={() => setSwitchPinVisible((visible) => !visible)} aria-label={switchPinVisible ? "Hide PIN" : "Show PIN"} aria-pressed={switchPinVisible}>
                            {switchPinVisible ? <EyeOff size={21} aria-hidden="true" /> : <Eye size={21} aria-hidden="true" />}
                          </button>
                        </div>
                        <p className="mt-2 text-xs text-muted">Your PIN unlocks only the selected account.</p>
                      </div>
                      <Btn type="submit" className="w-full min-h-14 text-base" disabled={switchPin.length !== 4}>Switch to this account</Btn>
                      <Btn type="button" tone="ghost" className="w-full" onClick={() => { setSwitchTarget(null); setSwitchPin(""); setSwitchPinVisible(false); }}>Cancel</Btn>
                    </form>
                  </div>
                ) : null; })()}
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5" style={{ paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))" }}>
                <div className="mx-auto w-full max-w-md">
                  <p className="mb-2 text-sm text-muted">Choose the saved account you want to open. You will confirm it on the next screen.</p>
                  <p className="mb-4 rounded-xl bg-mist px-3 py-3 text-sm font-semibold text-ink">Currently using: {me?.role ? `${me.role[0].toUpperCase()}${me.role.slice(1)} account` : "Clinic account"}</p>
                  <ul className="space-y-3">
                    {knownAccounts.filter(account=>!switchRoleFilter||account.role?.toLowerCase()===switchRoleFilter).length === 0 ? <li className="rounded-xl bg-mist p-4 text-sm text-muted">No saved {switchRoleFilter || "Clinic"} accounts are recorded on this phone yet. Sign in to that account once, then it will appear here for quick access.</li> : null}
                    {knownAccounts.filter(account=>!switchRoleFilter||account.role?.toLowerCase()===switchRoleFilter).map((account) => {
                      const isActive = account.id === me?.id;
                      return (
                        <li key={account.id}>
                          <button type="button" disabled={isActive} className={`flex min-h-16 w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-colors ${isActive ? "border-clinic bg-clinic/10" : "border-line bg-card hover:bg-mist"}`} aria-pressed={isActive} onClick={() => { if (isActive) return; setSwitchTarget(account.id); setSwitchPin(""); setSwitchPinVisible(false); }}>
                            <img src={account.photo || logo} alt="" className="size-12 rounded-full object-cover" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-base font-bold">{account.fullName}</span>
                              <span className="block text-xs text-muted">{account.role ? `${account.role[0].toUpperCase()}${account.role.slice(1)} account` : "Clinic account"} · Clinic ID: {compactId(account.id)}</span>
                            </span>
                            {isActive ? <span className="shrink-0 rounded-full bg-clinic px-2 py-1 text-[10px] font-bold text-white">Active now</span> : <span className="shrink-0 text-sm font-bold text-clinic">Select</span>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="mt-8 border-t border-line pt-4 space-y-2">
                    <Btn type="button" tone="clinic" className="w-full" onClick={() => {
                      try { localStorage.setItem("mc-open-register-on-gate", "1"); } catch { /* The welcome page still offers Sign up. */ }
                      setConfirmSignOut(false);
                      setSwitcher(false);
                      logout();
                    }}>
                      Create account
                    </Btn>
                    <Btn type="button" tone="ghost" className="w-full" onClick={() => setConfirmSignOut(true)}>
                      <LogOut className="size-4" /> Sign out of this account
                    </Btn>
                    <p className="text-center text-xs text-muted">Create account opens registration. Sign out asks for confirmation first.</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : null}

        {confirmSignOut ? (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-5" role="alertdialog" aria-modal="true" aria-labelledby="mc-signout-title" aria-describedby="mc-signout-description">
            <div className="w-full max-w-sm rounded-3xl border border-line bg-card p-5 text-ink shadow-2xl">
              <h2 id="mc-signout-title" className="text-lg font-bold">Confirm sign out</h2>
              <p id="mc-signout-description" className="mt-3 text-sm text-muted">Are you sure you want to sign out?</p>
              <div className="mt-6 grid grid-cols-2 gap-3">
                <Btn type="button" tone="ghost" className="w-full" onClick={() => setConfirmSignOut(false)}>No</Btn>
                <Btn type="button" tone="clinic" className="w-full" onClick={() => {
                  setConfirmSignOut(false);
                  setSwitcher(false);
                  setSwitchTarget(null);
                  setSwitchPin("");
                  setSwitchPinVisible(false);
                  logout();
                }}>Yes</Btn>
              </div>
            </div>
          </div>
        ) : null}

        {charge ? (
          <ChargeSheet
            request={charge}
            onClose={() => setCharge(null)}
            canPoll={Boolean(me && (me.role === "lead" || me.subAdmin === "counselor" || me.subAdmin === "creator"))}
          />
        ) : null}

        {alert ? <CriticalAlertCard /> : null}
        {sensitive ? (
          <Biometric
            reason={sensitive.reason}
            onResult={(ok) => {
              sensitive.resolve(ok);
              setSensitive(null);
            }}
          />
        ) : null}
        {august && me && me.graduatedYear !== new Date().getFullYear() ? <Graduation /> : null}
      </SensitiveCtx.Provider>
    </ChargeCtx.Provider>
  );
}

function Graduation() {
  const me = useClinic((s) => s.me());
  const graduate = useClinic((s) => s.graduate);
  if (!me) return null;
  const next = Math.min(3, me.level + 1) as 1 | 2 | 3;
  return (
    <Sheet title="August graduation" onClose={() => graduate(me.level)}>
      <p className="text-sm text-muted">
        Confirm the academic level for this year. You can stay on Level {me.level} or step to Level {next}. The window runs through 31 August.
      </p>
      <div className="mt-4 flex gap-2">
        <Btn tone="ghost" onClick={() => graduate(me.level)}>
          Stay on {me.level}
        </Btn>
        <Btn tone="clinic" onClick={() => graduate(next)}>
          Advance to {next}
        </Btn>
      </div>
    </Sheet>
  );
}

function CriticalAlertCard() {
  const alert = useClinic((s) => s.alert);
  const dismiss = useClinic((s) => s.dismissAlert);
  const [left, setLeft] = useState(2);
  useEffect(() => {
    const started = performance.now();
    const timer = window.setInterval(() => {
      const remain = Math.max(0, 2 - (performance.now() - started) / 1000);
      setLeft(remain);
      if (remain <= 0) window.clearInterval(timer);
    }, 100);
    return () => window.clearInterval(timer);
  }, [alert?.id]);
  if (!alert) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4">
      <section className="flex min-h-[50vh] w-full max-w-lg flex-col justify-between rounded-card bg-card p-6">
        <div>
          <p className="text-xs font-semibold tracking-wide text-clinic uppercase">Clinic lead</p>
          <h2 className="mt-2 font-display text-3xl text-navy">{alert.title}</h2>
          <p className="mt-3 text-sm">{alert.body}</p>
        </div>
        <Btn tone="navy" disabled={left > 0} onClick={() => dismiss()}>
          {left > 0 ? `Dismiss in ${left.toFixed(1)}s` : "Dismiss"}
        </Btn>
      </section>
    </div>
  );
}

function Biometric({ reason, onResult }: { reason: string; onResult: (ok: boolean) => void }) {
  const [pin, setPin] = useState("");
  const [note, setNote] = useState("Hold the mark, or use your PIN.");
  const holding = useRef<number>(0);

  const tryNative = async () => {
    if (!window.PublicKeyCredential) {
      setNote("This browser has no platform authenticator. Use the PIN.");
      return;
    }
    try {
      const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      if (!available) {
        setNote("No fingerprint sensor is exposed. Use the PIN.");
        return;
      }
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { name: "Mathematics Clinic" },
          user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "clinic", displayName: "Clinic" },
          pubKeyCredParams: [{ type: "public-key", alg: -7 }],
          authenticatorSelection: { userVerification: "required", authenticatorAttachment: "platform" },
          timeout: 20000,
        },
      });
      onResult(true);
    } catch {
      setNote("Biometric was cancelled. The PIN still opens the desk.");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-4 sm:items-center">
      <section className="w-full max-w-md rounded-card bg-card p-5">
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-display text-2xl text-navy">Confirm it is you</h2>
          <button aria-label="Close" onClick={() => onResult(false)}>
            <X className="size-5" />
          </button>
        </div>
        <p className="mt-1 text-sm text-muted">{reason}</p>
        <button
          className="mx-auto mt-4 flex size-24 items-center justify-center rounded-full bg-navy text-paper"
          onPointerDown={() => {
            holding.current = window.setTimeout(() => onResult(true), 700);
          }}
          onPointerUp={() => window.clearTimeout(holding.current)}
          onPointerLeave={() => window.clearTimeout(holding.current)}
          onClick={() => void tryNative()}
        >
          <Fingerprint className="size-10" />
        </button>
        <p className="mt-2 text-center text-xs text-muted">{note}</p>
        <form
          className="mt-4 flex gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            const { digestPin } = await import("@/lib/clinic/cloud");
            const me = useClinic.getState().me();
            if (!me) return onResult(false);
            const hash = await digestPin(pin);
            onResult(hash === me.pinHash);
          }}
        >
          <Field value={pin} onChange={(event) => setPin(event.target.value)} inputMode="numeric" placeholder="4-digit PIN" maxLength={4} aria-label="Security PIN" />
          <Btn type="submit">PIN</Btn>
        </form>
      </section>
    </div>
  );
}

function ChargeSheet({
  request,
  onClose,
  canPoll,
}: {
  request: ChargeRequest;
  onClose: () => void;
  canPoll: boolean;
}) {
  const flash = useClinic((s) => s.flash);
  const pinScreen = useClinic((s) => s.pinScreen);
  const protest = useClinic((s) => s.protest);
  const postMessage = useClinic((s) => s.postMessage);
  const createPoll = useClinic((s) => s.createPoll);
  const [mode, setMode] = useState<"menu" | "rooms" | "protest" | "poll">("menu");
  const [reason, setReason] = useState("");
  const [question, setQuestion] = useState("What's your opinion?");
  const [options, setOptions] = useState(["Clear enough", "Needs another example", "Too hard for this level", "Just right"]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(request.text);
      flash("Copied.");
    } catch {
      flash("Copy was blocked. Select the text instead.");
    }
    onClose();
  };

  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: "Mathematics Clinic", text: request.text });
      else await navigator.clipboard.writeText(request.text);
      flash("Share sheet opened.");
    } catch {
      flash("Share closed.");
    }
    onClose();
  };

  return (
    <Sheet title="Hold actions" onClose={onClose}>
      {mode === "menu" ? (
        <div className="grid grid-cols-2 gap-2">
          <Btn
            tone="paper"
            onClick={() => {
              if (request.screen) pinScreen(request.label, request.screen);
              flash("Pinned to the floor.");
              onClose();
            }}
          >
            <Pin className="size-4" /> Pin
          </Btn>
          <Btn tone="paper" onClick={() => setMode("rooms")}>
            <Forward className="size-4" /> Forward
          </Btn>
          <Btn tone="paper" onClick={() => void copy()}>
            <Copy className="size-4" /> Copy
          </Btn>
          <Btn tone="paper" onClick={() => void share()}>
            <Share2 className="size-4" /> Share
          </Btn>
          <Btn tone="paper" onClick={() => setMode("protest")}>
            <Flag className="size-4" /> Protest
          </Btn>
          {canPoll && useClinic.getState().shown("chat.polls") ? (
            <Btn tone="clinic" onClick={() => setMode("poll")}>
              Opinion
            </Btn>
          ) : null}
        </div>
      ) : null}
      {mode === "rooms" ? (
        <div className="space-y-2">
          {["room-1", "room-2", "room-3", "room-all"].map((roomId) => (
            <Btn
              key={roomId}
              tone="paper"
              className="w-full"
              onClick={() => {
                const error = postMessage(roomId, `Forwarded: ${request.text}`);
                flash(error ?? "Forwarded into the room.");
                onClose();
              }}
            >
              {roomId}
            </Btn>
          ))}
        </div>
      ) : null}
      {mode === "protest" ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            protest(`${request.label}: ${reason || "No detail given."}`);
            onClose();
          }}
        >
          <Area value={reason} onChange={(event) => setReason(event.target.value)} placeholder="What should the lead see?" />
          <Btn type="submit" className="w-full">
            File protest
          </Btn>
        </form>
      ) : null}
      {mode === "poll" ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            createPoll("room-all", question, options);
            flash("Opinion is on the whole-clinic board.");
            onClose();
          }}
        >
          <Field value={question} onChange={(event) => setQuestion(event.target.value)} aria-label="Opinion question" />
          {options.map((option, index) => (
            <Field
              key={index}
              value={option}
              aria-label={`Option ${index + 1}`}
              onChange={(event) => setOptions(options.map((item, i) => (i === index ? event.target.value : item)))}
            />
          ))}
          <button
            type="button"
            className="text-sm font-semibold text-navy"
            onClick={() => setOptions([...options, `Option ${options.length + 1}`])}
          >
            Add an option
          </button>
          <Btn type="submit" tone="clinic" className="w-full">
            Publish opinion
          </Btn>
        </form>
      ) : null}
    </Sheet>
  );
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink/40 p-3 sm:items-center">
      <section className="max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-card bg-card p-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="font-display text-2xl text-navy">{title}</h2>
          <button aria-label="Close" className="inline-flex size-11 items-center justify-center" onClick={onClose}>
            <X className="size-5" />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-card border border-line bg-card p-4 ${className}`}>{children}</section>;
}

export function SmilePop({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-clinic px-2 py-1 text-xs font-semibold text-paper">
      <Smile className="size-4" /> Well held
    </span>
  );
}

export function Shown({ id, children }: { id: FeatureId; children: ReactNode }) {
  const shown = useClinic((s) => s.shown);
  if (!shown(id)) return null;
  return <>{children}</>;
}

export function Killed({ on, children, label }: { on: boolean; children: ReactNode; label: string }) {
  if (!on) return <>{children}</>;
  return (
    <Card>
      <p className="text-sm font-semibold">{label}</p>
      <p className="mt-1 text-sm text-muted">The lead paused this wing. Nothing was deleted.</p>
    </Card>
  );
}

export function primeAudio() {
  audioContext();
}

export function Mark({ ok }: { ok?: boolean }) {
  return ok ? <Check className="size-4 text-clinic" /> : null;
}
