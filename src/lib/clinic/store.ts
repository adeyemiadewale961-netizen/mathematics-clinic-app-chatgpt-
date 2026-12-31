import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { compactId, digestPin, nextId, pickVault, pushProfile, sendToDrive } from "./cloud";
import { loadClinicAssignments, loadClinicVideoClips, loadMyWalletLedger, moderateClinicAdvert, moderateClinicVideoClip, redeemClinicPoints, registerClinicWithPin, requestClinicAdvert, requestClinicVideoUpload, setClinicAdvertAudioOverride, signInWithClinicPin, signOutClinic, submitClinicAssignment, submitClinicVideoClip, voteForClinicVideoClip } from "./backend-auth";
import {
  ASSOCS,
  canAccessAssociation,
  seedAdverts,
  seedAssignments,
  seedBanners,
  seedFilms,
  seedMessages,
  seedPeople,
  seedPolls,
  seedPosts,
  seedLessonTopics,
  seedQuestions,
} from "./seed";
import type {
  Advert,
  Assignment,
  AssocPost,
  Attempt,
  BannerSlide,
  ChatMessage,
  Choice,
  ClinicFees,
  CompKind,
  CompRules,
  CompStanding,
  CounselingRequest,
  CriticalAlert,
  DriveVault,
  FeatureId,
  Film,
  LedgerEntry,
  LessonTopic,
  Level,
  Notice,
  Person,
  Pin,
  Poll,
  Question,
  ResearchItem,
  Role,
  ScanBox,
  Screen,
  Session,
  StaffTag,
  SubAdmin,
  Submission,
  Suspension,
  TabId,
  TeacherCompTimes,
  VideoClip,
} from "./types";
import { TABS } from "./types";
import { supabase } from "@/lib/auth/supabase-client";

const memory = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

function uid(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

function ytId(raw: string) {
  const text = raw.trim();
  if (!text) return "";
  const fromUrl = text.replace(/^.*(?:v=|youtu\.be\/|embed\/|live\/)/, "").replace(/[^A-Za-z0-9_-].*$/, "");
  return (fromUrl || text).slice(0, 11);
}

export type Stacks = Record<TabId, Screen[]>;

function emptyStacks(): Stacks {
  return {
    home: [{ name: "home" }],
    lessons: [{ name: "lessons" }],
    favourites: [{ name: "favourites" }],
    progress: [{ name: "progress" }],
    more: [{ name: "more" }],
    difficult: [{ name: "difficult-assignment" }],
    competitions: [{ name: "competitions" }],
    assignments: [{ name: "assignments" }],
    chat: [{ name: "chat" }],
    counselor: [{ name: "counselor" }],
    sponsor: [{ name: "sponsor" }],
    guide: [{ name: "guide" }],
    notifications: [{ name: "notifications" }],
    leaderboard: [{ name: "leaderboard" }],
    ttt: [{ name: "ttt" }],
    parents: [{ name: "parents" }],
    mentees: [{ name: "mentees" }],
    research: [{ name: "research" }],
    formula: [{ name: "formula" }],
  };
}

type RecallTarget = { activeTab: TabId; stacks: Stacks; paperTab: TabId | null; lessonHold: { tab: TabId; screen: Extract<Screen, { name: "video" }> } | null };

type Data = {
  people: Person[];
  questions: Question[];
  scanBoxes: ScanBox[];
  sessions: Session[];
  liveId: string | null;
  attempts: Attempt[];
  assignments: Assignment[];
  submissions: Submission[];
  fees: ClinicFees;
  /** Private labels a learner gives a teacher. Never shown to anyone else. */
  teacherNicks: Record<string, Record<string, string>>;
  videos: VideoClip[];
  suspensions: Suspension[];
  teacherComp: TeacherCompTimes;
  invites: { id: string; by: string; clinicId: string; lessons: number; paid: boolean }[];
  doubleOk: string[];
  messages: ChatMessage[];
  polls: Poll[];
  films: Film[];
  banners: BannerSlide[];
  vaults: DriveVault[];
  ledger: LedgerEntry[];
  notices: Notice[];
  posts: AssocPost[];
  adverts: Advert[];
  requests: CounselingRequest[];
  pins: Pin[];
  hidden: FeatureId[];
  /** Lead-controlled compact navigation preference for this app installation. */
  focusNavigation: boolean;
  audienceVisibility: Record<string, boolean>;
  killChat: boolean;
  killAssignments: boolean;
  killDrills: boolean;
  uploadsSuspended: boolean;
  chatSuspended: boolean;
  alert: CriticalAlert;
  sessionUserId: string | null;
  hubOpen: boolean;
  activeTab: TabId;
  recallTarget: RecallTarget | null;
  stacks: Stacks;
  /** Tab that owns the live paper. Back returns here and does not end the clock. */
  paperTab: TabId | null;
  /** Last lesson. Back returns here if the learner stepped away. */
  lessonHold: { tab: TabId; screen: Extract<Screen, { name: "video" }> } | null;
  coachSeen: boolean;
  youtubeConsent: boolean;
  channelSource: string;
  graduationForce: boolean;
  syncMessage: string;
  toast: string;
  inviteCode: string;
  theme: "light" | "soft";
  themeChosen: boolean;
  textSize: "sm" | "md" | "lg" | "xl";
  tts: boolean;
  practiceDay: string;
  coinNeed: string;
  research: ResearchItem[];
  bankMarks: Record<string, string>;
  retention: "forever" | "90" | "30";
  channelUrl: string;
  pointsPerCoins: number;
  locked: boolean;
  rememberedId: string;
  pinResetDay: string;
  pinResets: number;
  pinResetLimit: number;
  streakBonus: number;
  audioFee: number;
  visits: Record<string, { last: string; streak: number; paid: string }>;
  /** Person picked from a name search to sit a paper with. */
  rival: { id: string; name: string; photo: string } | null;
  /** YouTube id the Director links in front of each competition. */
  compAudio: Partial<Record<CompKind, string>>;
  tttDone: Record<string, boolean>;
  /** YouTube id of the clinic-wide live programme. Empty means none. */
  liveYoutube: string;
  lessonTopics: LessonTopic[];
  hiddenLevels: Level[];
  watched: string[];
  compRules: CompRules;
  standings: CompStanding[];
  fieldScores: { name: string; state: string; kind: CompStanding["kind"]; score: number }[];
  /** Shared clock. Students cannot start a state, pro, or national paper before this time. */
  compOpens: Partial<Record<"general" | "pro" | "national", number>>;
};

type Actions = {
  me: () => Person | null;
  shown: (id: FeatureId) => boolean;
  flash: (text: string) => void;
  login: (code: string, pin: string) => Promise<string | null>;
  enterDesk: (id: string) => void;
  logout: () => void;
  lockDesk: () => void;
  verifyPin: (id: string, pin: string) => Promise<boolean>;
  logoutOthers: () => void;
  register: (input: RegisterInput) => Promise<string | null>;
  resetPin: (email: string, pin: string) => Promise<string | null>;
  switchTo: (id: string) => void;
  setHub: (open: boolean) => void;
  resetNavigationToHome: () => void;
  setRecallTarget: (target: RecallTarget | null) => void;
  resumeRecall: () => void;
  setTab: (tab: TabId) => void;
  push: (screen: Screen) => void;
  pop: () => void;
  closeLessonPlayer: () => void;
  resumeLessonPlayer: () => void;
  tickPaper: () => void;
  startSession: (mode: Session["mode"], level: Level, count: number) => string | null;
  answer: (choice: Choice) => { correct: boolean; done: boolean } | null;
  advance: () => void;
  setHidden: (id: FeatureId, hide: boolean) => void;
  setFocusNavigation: (enabled: boolean) => void;
  setAudienceVisibility: (settings: Record<string, boolean>) => void;
  setKill: (key: "killChat" | "killAssignments" | "killDrills", value: boolean) => void;
  setFlag: (key: "uploadsSuspended" | "chatSuspended" | "youtubeConsent" | "coachSeen" | "graduationForce", value: boolean) => void;
  saveVault: (vault: DriveVault) => void;
  removeVault: (id: string) => void;
  simulateUpload: (sizeMb: number) => string;
  syncNow: () => Promise<void>;
  ingestPhoto: (dataUrl: string) => Promise<void>;
  addQuestion: (q: Omit<Question, "id">) => void;
  submitAssignment: (assignmentId: string, text: string) => Promise<string | null>;
  fileQuestion: (input: { text: string; topic: string; pay: "naira" | "coins" | "usd"; voiceSeconds: number; multi?: boolean }) => string | null;
  addSolution: (submissionId: string, text: string, correct: boolean) => string | null;
  confirmPayout: (submissionId: string) => string | null;
  expireSubmission: (submissionId: string) => void;
  refundSubmission: (submissionId: string) => string | null;
  nameTeacher: (submissionId: string, teacherId: string) => string | null;
  askVoiceExplain: (submissionId: string) => string | null;
  setTeacherNick: (teacherId: string, nick: string) => void;
  setFees: (patch: Partial<ClinicFees>) => void;
  submitClip: (title: string) => Promise<string | null>;
  voteClip: (id: string) => Promise<string | null>;
  setClip: (id: string, status: "pending" | "approved" | "uploaded") => Promise<void>;
  askClipUpload: (id: string, note: string) => Promise<string | null>;
  suspendUser: (userId: string, until: number | null, note: string) => void;
  clearSuspend: (userId: string) => void;
  setTeacherComp: (patch: Partial<TeacherCompTimes>) => void;
  inviteFriend: (clinicId: string) => string | null;
  markInviteLesson: (clinicId: string) => string | null;
  paySalaries: () => string | null;
  doubleApprove: (key: string) => void;
  voteSubmission: (id: string, pass: boolean) => void;
  postMessage: (roomId: string, text: string, voice?: string) => string | null;
  archiveMessage: (id: string) => void;
  restoreMessage: (id: string) => void;
  createPoll: (roomId: string, question: string, options: string[]) => void;
  votePoll: (pollId: string, option: number) => void;
  setBanners: (banners: BannerSlide[]) => void;
  setFilms: (films: Film[]) => void;
  setChannel: (source: string) => void;
  broadcast: (title: string, body: string) => void;
  dismissAlert: () => void;
  notice: (text: string, kind: string) => void;
  pinScreen: (label: string, screen: Screen) => void;
  unpin: (id: string) => void;
  protest: (text: string) => void;
  setSubAdmin: (userId: string, sub: SubAdmin | null) => void;
  graduate: (level: Level) => void;
  buyCoins: (amount: number) => void;
  bookAdvert: (advert: Omit<Advert, "id" | "status" | "paidCoins"> & { pay: boolean }) => Promise<string | null>;
  setAdvert: (id: string, patch: Partial<Advert>) => Promise<void>;
  requestCare: (topic: string, when: string) => void;
  postAssoc: (assocId: string, text: string) => void;
  linkWard: (studentId: string) => string | null;
  cleaner: () => void;
  createInvite: () => string;
  inviteRival: (id: string) => void;
  setCompAudio: (kind: CompKind, youtubeId: string) => void;
  setTttDone: (slot: string, done: boolean) => void;
  setLive: (youtube: string) => void;
  addTopic: (level: Level, name: string, acronym: string) => void;
  addSub: (topicId: string, name: string, acronym: string) => void;
  setIntro: (topicId: string, subId: string, youtube: string) => void;
  saveBankQuestion: (q: Omit<Question, "id" | "code"> & { id?: string }) => void;
  setQuestionTag: (id: string, tag: StaffTag | "") => void;
  loadScan: (boxes: ScanBox[]) => void;
  patchScan: (id: string, patch: Partial<ScanBox>) => void;
  saveScanDrafts: () => string;
  approveScan: (ids: string[]) => string;
  setLevelHidden: (level: Level, hidden: boolean) => void;
  markWatched: (key: string) => void;
  setCompRules: (patch: Partial<CompRules>) => void;
  setCompOpen: (kind: "general" | "pro" | "national", at: number) => void;
  restoreComp: (userId: string, kind: CompStanding["kind"]) => void;
  topUpUsed: (id: string, usedMb: number) => void;
  setLook: (patch: { theme?: "light" | "soft"; themeChosen?: boolean; textSize?: "sm" | "md" | "lg" | "xl"; tts?: boolean; retention?: "forever" | "90" | "30" }) => void;
  clearCoinNeed: () => void;
  watchLesson: () => void;
  redeemPoints: () => Promise<string | null>;
  submitResearch: (title: string, questions: { prompt: string; options: string[] }[], audio?: string) => string | null;
  setResearch: (id: string, status: ResearchItem["status"], pendHours?: number) => void;
  shareResearch: (id: string, roles: Role[], caption: string, voice?: string) => void;
  setMoneyRules: (patch: { pinResetLimit?: number; streakBonus?: number; audioFee?: number }) => void;
  markQuestion: (id: string, mark: string) => void;
  voteQuestion: (id: string, pass: boolean) => void;
  setChannelUrl: (url: string) => void;
};

export type RegisterInput = {
  fullName: string;
  phone: string;
  email: string;
  gender: string;
  salutation?: "Mr" | "Miss" | "Mrs" | "";
  age: number;
  level: Level;
  academicTrack?: "Science" | "Commercial" | "Arts" | "";
  pin: string;
  role: Exclude<Role, "lead">;
  photo: string;
  state?: string;
  country?: string;
  birthYear?: number;
  birthDay?: number;
  birthMonth?: number;
  maritalStatus?: "Married" | "Divorced" | "";
  numberOfChildren?: number;
  parentQualification?: "Primary school graduate" | "Secondary school graduate" | "First degree (Bachelor's degree)" | "Second degree (Master's degree)" | "Third degree (Doctorate/PhD)" | "";
  occupation?: string;
  isSingleParent?: boolean | null;
  wantsToLinkChildren?: boolean | null;
  requestedChildClinicId?: string;
  teacherHighestDegree?: string;
  teacherType?: "subject_teacher" | "class_teacher" | "";
  teacherCourseOfStudy?: string;
  teacherTeachesMathematics?: boolean;
  teacherIsScienceTeacher?: boolean;
  solveDifficultQuestionsOptIn?: boolean;
};

function fresh(): Data {
  return {
    people: seedPeople(),
    questions: seedQuestions(),
    scanBoxes: [],
    sessions: [],
    liveId: null,
    attempts: [],
    assignments: seedAssignments(),
    submissions: [],
    fees: { naira: 100, coins: 100, usd: 3, voiceShort: 10, voiceLong: 30, taxPct: 10 },
    teacherNicks: {},
    videos: [{ id: "clip-demo", ownerId: "MCS 02", title: "Ratio of a line segment", status: "pending", votes: [] }],
    suspensions: [],
    teacherComp: { state: "Sunday 15:00", interstate: "Sunday 16:00", national: "Sunday 17:00" },
    invites: [],
    doubleOk: [],
    messages: seedMessages(),
    polls: seedPolls(),
    films: seedFilms(),
    banners: seedBanners(),
    vaults: [
      {
        id: "vault-a",
        label: "Drive vault A",
        folderId: "",
        uploadUrl: "",
        quotaMb: 200,
        usedMb: 160,
      },
      {
        id: "vault-b",
        label: "Drive vault B",
        folderId: "",
        uploadUrl: "",
        quotaMb: 1024,
        usedMb: 40,
      },
    ],
    ledger: [
      { id: "led-seed", userId: "MCS 01", at: Date.now() - 86_400_000, coins: 6, points: 80, note: "Drill ledger opening" },
    ],
    notices: [
      { id: "n1", at: Date.now() - 3_600_000, text: "Clinic register is on this device until secure Supabase sync is configured.", kind: "system" },
    ],
    posts: seedPosts(),
    adverts: seedAdverts(),
    requests: [],
    pins: [],
    hidden: [],
    focusNavigation: false,
    audienceVisibility: {},
    killChat: false,
    killAssignments: false,
    killDrills: false,
    uploadsSuspended: true,
    chatSuspended: false,
    alert: null,
    sessionUserId: null,
    hubOpen: true,
    activeTab: "home",
    recallTarget: null,
    stacks: emptyStacks(),
    paperTab: null,
    lessonHold: null,
    coachSeen: false,
    youtubeConsent: false,
    channelSource: "@mathematicsclinicnigeria",
    graduationForce: false,
    syncMessage: "Waiting for secure Supabase backend setup.",
    toast: "",
    inviteCode: "MATS-2A",
    theme: "soft",
    themeChosen: false,
    textSize: "md",
    tts: false,
    practiceDay: "",
    coinNeed: "",
    research: [],
    bankMarks: {},
    retention: "forever",
    channelUrl: "https://www.youtube.com/@mathematicsclinicnigeria",
    pointsPerCoins: 50,
    locked: false,
    rememberedId: "MCS01",
    pinResetDay: "",
    pinResets: 0,
    pinResetLimit: 3,
    streakBonus: 2,
    audioFee: 200,
    visits: {},
    rival: null,
    compAudio: {},
    tttDone: {},
    liveYoutube: "",
    lessonTopics: seedLessonTopics(),
    hiddenLevels: [],
    watched: [],
    compRules: { entryCoins: 10, reentryCoins: 10, paperCount: 6, seconds: 45 },
    standings: [],
    fieldScores: [
      { name: "Tolu A.", state: "Lagos", kind: "general", score: 5 },
      { name: "Sade B.", state: "Lagos", kind: "general", score: 4 },
      { name: "Emeka C.", state: "Lagos", kind: "general", score: 6 },
      { name: "Amina D.", state: "Lagos", kind: "general", score: 3 },
      { name: "Femi E.", state: "Lagos", kind: "general", score: 2 },
      { name: "Ngozi F.", state: "Lagos", kind: "general", score: 5 },
      { name: "Kemi G.", state: "Lagos", kind: "general", score: 1 },
      { name: "Ibrahim H.", state: "Kano", kind: "general", score: 6 },
      { name: "Zainab I.", state: "Kano", kind: "general", score: 4 },
      { name: "Chika J.", state: "Enugu", kind: "general", score: 5 },
    ],
    compOpens: {},
  };
}

export const useClinic = create<Data & Actions>()(
  persist(
    (set, get) => ({
      ...fresh(),
      me: () => get().people.find((p) => p.id === get().sessionUserId) ?? null,
      shown: (id) => {
        const state = get();
        const person = state.me();
        const audience = person?.role;
        return !state.hidden.includes(id) && (!audience || state.audienceVisibility[id + ":" + audience] !== false);
      },
      flash: (text) => {
        set({ toast: text });
        window.setTimeout(() => {
          if (get().toast === text) set({ toast: "" });
        }, 2200);
      },
      login: async (code, pin) => {
        if (!/^\d{4}$/.test(pin.trim())) return "The PIN is 4 digits.";
        try {
          const person = await signInWithClinicPin(code, pin.trim());
          let audienceVisibility: Record<string, boolean> = {};
          if (supabase) {
            try {
              const { data } = await supabase.from("mc_feature_audience_settings").select("feature_key,audience,enabled");
              for (const row of data ?? []) audienceVisibility[String(row.feature_key) + ":" + String(row.audience)] = Boolean(row.enabled);
            } catch { audienceVisibility = {}; }
          }
          set({
            audienceVisibility,
            people: [...get().people.filter((p) => p.id !== person.id), person],
            ledger: await loadMyWalletLedger(person.id),
            assignments: await loadClinicAssignments(),
            sessionUserId: person.id,
            hubOpen: true,
            locked: false,
            rememberedId: compactId(person.id),
            activeTab: "home",
            stacks: emptyStacks(),
            recallTarget: null,
            paperTab: null,
            lessonHold: null,
            liveId: null,
          });
          get().notice(`${person.fullName} entered as ${compactId(person.id)}.`, "auth");
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Sign-in failed. Check your details and try again.";
        }
      },
      enterDesk: (id) => {
        const person = get().people.find((p) => p.id === id || compactId(p.id) === compactId(id));
        if (!person) return;
        const today = new Date().toISOString().slice(0, 10);
        const prior = get().visits[person.id];
        set({
          sessionUserId: person.id,
          hubOpen: true,
          locked: false,
          rememberedId: compactId(person.id),
          activeTab: "home",
          stacks: emptyStacks(),
          recallTarget: null,
          paperTab: null,
          lessonHold: null,
          liveId: null,
          visits: { ...get().visits, [person.id]: { last: today, streak: prior?.streak || 1, paid: prior?.paid ?? "" } },
        });
        get().notice(`${person.fullName} opened a preview desk.`, "auth");
      },
      logout: () => {
        void signOutClinic();
        set({
          sessionUserId: null,
          hubOpen: true,
          locked: false,
          liveId: null,
          paperTab: null,
          lessonHold: null,
          recallTarget: null,
          activeTab: "home",
          stacks: emptyStacks(),
        });
      },
      lockDesk: () => {
        const me = get().me();
        set({ locked: true, rememberedId: me ? compactId(me.id) : get().rememberedId });
      },
      verifyPin: async (id, pin) => {
        if (!/^\d{4}$/.test(pin)) return false;
        try {
          await signInWithClinicPin(id, pin);
          return true;
        } catch {
          return false;
        }
      },
      logoutOthers: () => {
        const me = get().me();
        if (!me) return;
        set({ rememberedId: compactId(me.id) });
        get().notice(`${compactId(me.id)} signed out of other phones. Those phones still remember the Clinic ID and only ask for the PIN.`, "auth");
        get().flash("Other phones must enter the PIN again. This phone stays open.");
      },
      register: async (input) => {
        if (!input.photo) return "A profile portrait is required.";
        if (!/^\d{4}$/.test(input.pin)) return "The security PIN must be 4 digits.";
        const email = input.email.trim().toLowerCase();
        if (!input.fullName.trim()) return "Please enter the person's full name.";
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Enter a valid email address, or leave email blank.";
        if (input.gender !== "Male" && input.gender !== "Female") return "Please select Male or Female for gender.";
        if ((input.role === "teacher" || input.role === "parent") && !["Mr", "Miss", "Mrs"].includes(input.salutation ?? "")) return "Please select Mr, Miss, or Mrs.";
        if (input.age < 5 || input.age > 99) return "Age looks out of range.";
        const phone = input.phone.trim().replace(/\s+/g, "");
        if (!phone || phone.replace(/\D/g, "").length < 8) return "Enter a valid phone number.";
        try {
          const person = await registerClinicWithPin({
            fullName: input.fullName.trim(),
            phone,
            email,
            gender: input.gender,
            salutation: input.salutation,
            age: input.age,
            level: input.level,
            pin: input.pin,
            role: input.role,
            state: input.state,
            country: input.country || "Nigeria",
          });
          const registered = { ...person, photo: input.photo, photoStage: "cache" as const, photoNote: "Profile photo is awaiting secure upload." };
          set({
            people: [...get().people.filter((p) => p.id !== registered.id), registered],
            ledger: await loadMyWalletLedger(registered.id),
            assignments: await loadClinicAssignments(),
            sessionUserId: registered.id,
            hubOpen: true,
            locked: false,
            rememberedId: compactId(registered.id),
            activeTab: "home",
            stacks: emptyStacks(),
            recallTarget: null,
            paperTab: null,
            lessonHold: null,
            liveId: null,
          });
          get().notice(`${registered.fullName} registered as ${registered.id}.`, "auth");
          await get().ingestPhoto(input.photo);
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Registration could not be completed. Please try again.";
        }
      },
      resetPin: async (_email, _pin) => {
        return "PIN resets must be completed through a verified recovery process. Please contact the Clinic administrator; this device cannot change your secure PIN locally.";
      },
      switchTo: (id) => {
        if (!get().people.some((p) => p.id === id)) return;
        set({
          sessionUserId: id,
          hubOpen: true,
          liveId: null,
          paperTab: null,
          lessonHold: null,
          recallTarget: null,
          activeTab: "home",
          stacks: emptyStacks(),
        });
      },
      setHub: (open) => set({ hubOpen: open }),
      resetNavigationToHome: () => set({ activeTab: "home", stacks: emptyStacks(), paperTab: null, lessonHold: null }),
      setRecallTarget: (target) => set({ recallTarget: target }),
      resumeRecall: () => {
        const target = get().recallTarget;
        if (target) set({ activeTab: target.activeTab, stacks: target.stacks, paperTab: target.paperTab, lessonHold: target.lessonHold });
      },
      setTab: (tab) => set({ activeTab: tab }),
      push: (screen) => {
        const tab = get().activeTab;
        const stack = get().stacks[tab];
        const last = stack[stack.length - 1];
        if (JSON.stringify(last) === JSON.stringify(screen)) return;
        const lessonHold = screen.name === "video" ? { tab, screen } : get().lessonHold;
        set({ stacks: { ...get().stacks, [tab]: [...stack, screen] }, lessonHold });
      },
      pop: () => {
        const tab = get().activeTab;
        const stack = get().stacks[tab];
        const top = stack[stack.length - 1];
        const session = get().sessions.find((s) => s.id === get().liveId);
        const live = Boolean(session && !session.finished);
        if (live && top?.name !== "session") {
          const paper = get().paperTab ?? tab;
          const base = get().stacks[paper].filter((screen) => screen.name !== "session");
          set({
            activeTab: paper,
            stacks: { ...get().stacks, [paper]: [...base, { name: "session" }] },
          });
          get().flash("Back to the competition. The clock did not stop.");
          return;
        }
        if (live && top?.name === "session") {
          get().flash("The competition is still running. Back will not stop it.");
          return;
        }
        const lesson = get().lessonHold;
        const onLesson = Boolean(lesson && tab === lesson.tab && top?.name === "video" && top.youtubeId === lesson.screen.youtubeId);
        if (onLesson) {
          if (stack.length < 2) return;
          // Keep the lesson player mounted globally; Back minimises it instead of stopping playback.
          set({ stacks: { ...get().stacks, [tab]: stack.slice(0, -1) } });
          return;
        }
        if (stack.length < 2) return;
        set({ stacks: { ...get().stacks, [tab]: stack.slice(0, -1) } });
      },
      resumeLessonPlayer: () => {
        const lesson = get().lessonHold;
        if (!lesson) return;
        const stack = get().stacks[lesson.tab];
        const top = stack[stack.length - 1];
        set({
          activeTab: lesson.tab,
          stacks: top?.name === "video" && top.youtubeId === lesson.screen.youtubeId
            ? get().stacks
            : { ...get().stacks, [lesson.tab]: [...stack, lesson.screen] },
        });
      },
      closeLessonPlayer: () => {
        const lesson = get().lessonHold;
        if (!lesson) return;
        const stack = get().stacks[lesson.tab];
        const nextStack = stack.filter((item) => !(item.name === "video" && item.youtubeId === lesson.screen.youtubeId));
        set({
          lessonHold: null,
          stacks: { ...get().stacks, [lesson.tab]: nextStack.length ? nextStack : [{ name: "lessons" }] },
        });
      },
      tickPaper: () => {
        const session = get().sessions.find((s) => s.id === get().liveId);
        if (!session || session.finished) return;
        const qid = session.questionIds[session.cursor];
        if (!qid || session.answers[qid]) return;
        if (!session.deadlineAt) {
          const ms = get().compRules.seconds * 1000;
          set({
            sessions: get().sessions.map((s) => (s.id === session.id ? { ...s, deadlineAt: Date.now() + ms } : s)),
          });
          return;
        }
        if (Date.now() < session.deadlineAt) return;
        const question = get().questions.find((item) => item.id === qid);
        if (!question) return;
        const wrong = (["A", "B", "C", "D", "E"] as Choice[]).find((letter) => letter !== question.correct) ?? "A";
        get().answer(wrong);
        get().advance();
      },
      startSession: (mode, level, count) => {
        const me = get().me();
        if (!me) return null;
        if (get().killDrills && mode === "drill") return null;
        if (level > me.level && me.role === "student") {
          set({ coinNeed: "This level is above your class. Senior sees junior and primary. Junior sees primary. You cannot open an upper class." });
          return null;
        }
        const day = new Date().toDateString();
        const comp = mode !== "drill" && mode !== "spectator";
        const rules = get().compRules;
        const mine = get().standings.find((row) => row.userId === me.id && row.kind === mode);
        let practiceOnly = false;
        if (comp && mine && !mine.live && mine.fails >= 2) practiceOnly = true;
        if (comp && (mode === "general" || mode === "pro" || mode === "national") && !practiceOnly) {
          const opens = get().compOpens[mode] ?? 0;
          const now = Date.now();
          if (!opens || now + 1500 < opens) {
            set({ coinNeed: "This competition starts at one time for everybody. Wait until the clinic opens it, then press Start competition." });
            return null;
          }
          if (now > opens + 90_000) {
            set({ coinNeed: "This sitting has already started for everyone. Wait for the next shared start." });
            return null;
          }
        }
        if (comp && !practiceOnly) {
            const fee = mine && !mine.live && mine.fails === 1 ? rules.reentryCoins : mine ? 0 : rules.entryCoins;
            if (fee > 0 && me.coins < fee) {
              set({
                coinNeed: `This competition needs ${fee} coins. Watch video lessons under Lessons to earn coins, or purchase coins.`,
              });
              return null;
            }
            if (fee > 0) {
              set({
                people: get().people.map((p) => (p.id === me.id ? { ...p, coins: p.coins - fee } : p)),
                ledger: [
                  { id: uid("led"), userId: me.id, at: Date.now(), coins: -fee, points: 0, note: fee === rules.reentryCoins ? "Re-entry" : "Competition entry" },
                  ...get().ledger,
                ].slice(0, 200),
                standings: mine
                  ? get().standings.map((row) => (row.userId === me.id && row.kind === mode ? { ...row, live: true } : row))
                  : get().standings,
              });
            }
        }
        if (mode === "drill" && get().practiceDay !== `${me.id}:${day}`) {
          if (me.coins < 20) {
            set({
              coinNeed:
                "Practice needs 20 coins for today. Watch video lessons under Lessons to earn coins, or purchase coins.",
            });
            return null;
          }
          set({
            practiceDay: `${me.id}:${day}`,
            people: get().people.map((p) => (p.id === me.id ? { ...p, coins: p.coins - 20 } : p)),
            ledger: [
              { id: uid("led"), userId: me.id, at: Date.now(), coins: -20, points: 0, note: "Daily practice · 20 coins" },
              ...get().ledger,
            ].slice(0, 200),
          });
        }
        const hidden = new Set(get().hiddenLevels);
        const stage = mine?.stage ?? 1;
        const band = stage >= 3 ? "hard" : mode === "general" && stage <= 1 ? "easy" : "mid";
        const tagged = (tag: Question["tag"]) => {
          if (band === "easy") return tag === "--" || tag === "-";
          if (band === "mid") return !tag;
          return tag === "+" || tag === "++";
        };
        const base = get().questions.filter(
          (q) =>
            q.tag !== "X" &&
            (q.bankStatus === undefined || q.bankStatus === "live") &&
            !hidden.has(q.level) &&
            q.level <= (me.role === "student" ? me.level : level) &&
            (mode === "drill" ? q.level === level || q.level <= level : q.level === level),
        );
        const preferred = comp ? base.filter((q) => tagged(q.tag)) : base;
        const pool = preferred.length >= 3 ? preferred : base;
        const size = comp ? rules.paperCount : count;
        const picked = [...pool].sort(() => Math.random() - 0.5).slice(0, Math.min(size, pool.length));
        if (!picked.length) return null;
        const session: Session = {
          id: uid("ses"),
          userId: me.id,
          level,
          mode,
          questionIds: picked.map((q) => q.id),
          answers: {},
          cursor: 0,
          finished: false,
          startedAt: Date.now(),
          finishedAt: null,
          deadlineAt: Date.now() + rules.seconds * 1000,
          practiceOnly,
        };
        const tab = get().activeTab;
        set({
          sessions: [session, ...get().sessions].slice(0, 40),
          liveId: session.id,
          paperTab: tab,
          stacks: {
            ...get().stacks,
            [tab]: [...get().stacks[tab], { name: "session" }],
          },
        });
        return session.id;
      },
      answer: (choice) => {
        const me = get().me();
        const session = get().sessions.find((s) => s.id === get().liveId);
        if (!me || !session || session.finished) return null;
        const qid = session.questionIds[session.cursor];
        if (!qid || session.answers[qid]) return null;
        const question = get().questions.find((q) => q.id === qid);
        if (!question) return null;
        const correct = question.correct === choice;
        const attempt: Attempt = {
          id: uid("try"),
          userId: me.id,
          questionId: qid,
          correct,
          at: Date.now(),
          mode: session.mode,
        };
        const people = get().people.map((p) => {
          if (p.id !== me.id || !correct) return p;
          const streak = get().attempts.filter((a) => a.userId === me.id && a.correct).length + 1;
          const coin = streak % 5 === 0 ? 1 : 0;
          return { ...p, points: p.points + 10, coins: p.coins + coin };
        });
        const ledger = correct
          ? [
              {
                id: uid("led"),
                userId: me.id,
                at: Date.now(),
                points: 10,
                coins: (get().attempts.filter((a) => a.userId === me.id && a.correct).length + 1) % 5 === 0 ? 1 : 0,
                note: `Correct · ${question.topic}`,
              },
              ...get().ledger,
            ].slice(0, 200)
          : get().ledger;
        const sessions = get().sessions.map((s) =>
          s.id === session.id ? { ...s, answers: { ...s.answers, [qid]: choice } } : s,
        );
        set({ attempts: [attempt, ...get().attempts].slice(0, 300), people, ledger, sessions });
        const done = session.cursor >= session.questionIds.length - 1;
        return { correct, done };
      },
      advance: () => {
        const session = get().sessions.find((s) => s.id === get().liveId);
        if (!session) return;
        const qid = session.questionIds[session.cursor];
        if (!qid || !session.answers[qid]) return;
        const last = session.cursor >= session.questionIds.length - 1;
        const sessions = get().sessions.map((s) => {
          if (s.id !== session.id) return s;
          if (last) return { ...s, finished: true, finishedAt: Date.now() };
          return { ...s, cursor: s.cursor + 1, deadlineAt: Date.now() + get().compRules.seconds * 1000 };
        });
        if (last) {
          const tab = get().activeTab;
          const stack = get().stacks[tab].filter((screen) => screen.name !== "session");
          const meNow = get().me();
          const correct = session.questionIds.filter((id) => {
            const q = get().questions.find((item) => item.id === id);
            return q && session.answers[id] === q.correct;
          }).length;
          const total = session.questionIds.length || 1;
          const passed = correct * 2 >= total;
          const stateName = meNow?.state || "Lagos";
          const kind = session.mode;
          let standings = get().standings;
          if (meNow && kind !== "drill" && kind !== "spectator" && !session.practiceOnly) {
            const prev = standings.find((row) => row.userId === meNow.id && row.kind === kind);
            const fails = (prev?.fails ?? 0) + (passed ? 0 : 1);
            const stage = (prev?.stage ?? 1) + (passed ? 1 : 0);
            const next: CompStanding = {
              userId: meNow.id,
              kind,
              stage,
              fails,
              live: passed || fails < 1,
              lastScore: correct,
              lastTotal: total,
              state: stateName,
            };
            if (!passed) next.live = false;
            standings = prev
              ? standings.map((row) => (row.userId === meNow.id && row.kind === kind ? next : row))
              : [...standings, next];
          }
          const peers = get().fieldScores.filter((row) => row.kind === "general" && row.state === stateName);
          const ahead = peers.filter((row) => row.score > correct).length;
          const stateRank = ahead + 1;
          const bonus = Math.max(5, 90 - Math.min(stateRank - 1, 6) * 12);
          const people = meNow
            ? get().people.map((p) => (p.id === meNow.id ? { ...p, points: p.points + bonus } : p))
            : get().people;
          const ledger = meNow
            ? [
                {
                  id: uid("led"),
                  userId: meNow.id,
                  at: Date.now(),
                  points: bonus,
                  coins: 0,
                  note: `Paper ${correct}/${total} · place ${stateRank} in ${stateName}`,
                },
                ...get().ledger,
              ].slice(0, 200)
            : get().ledger;
          set({
            sessions,
            people,
            ledger,
            standings,
            liveId: null,
            paperTab: null,
            stacks: { ...get().stacks, [tab]: [...stack, { name: "review", sessionId: session.id }] },
          });
          void get().syncNow();
          return;
        }
        set({ sessions });
      },
      setAudienceVisibility: (settings) => set((state) => {
        const audience = state.me()?.role;
        const currentTab = TABS.find((tab) => tab.id === state.activeTab);
        if (currentTab && audience && settings[currentTab.feature + ":" + audience] === false) {
          const fallback = TABS.find((tab) => !state.hidden.includes(tab.feature) && settings[tab.feature + ":" + audience] !== false);
          return { audienceVisibility: settings, activeTab: fallback?.id ?? "home" };
        }
        return { audienceVisibility: settings };
      }),
      setHidden: (id, hide) => {
        const hidden = new Set(get().hidden);
        if (hide) hidden.add(id);
        else hidden.delete(id);
        const next = [...hidden];
        let activeTab = get().activeTab;
        const visible = TABS.filter((tab) => !next.includes(tab.feature));
        if (!visible.some((tab) => tab.id === activeTab) && visible[0]) activeTab = visible[0].id;
        set({ hidden: next, activeTab });
      },
      setFocusNavigation: (enabled) => set({ focusNavigation: enabled }),
      setKill: (key, value) => set({ [key]: value }),
      setFlag: (key, value) => set({ [key]: value }),
      saveVault: (vault) => {
        const exists = get().vaults.some((v) => v.id === vault.id);
        set({ vaults: exists ? get().vaults.map((v) => (v.id === vault.id ? vault : v)) : [...get().vaults, vault] });
      },
      removeVault: (id) => set({ vaults: get().vaults.filter((v) => v.id !== id) }),
      simulateUpload: (sizeMb) => {
        const vault = pickVault(get().vaults, sizeMb);
        if (!vault) return `No vault can take ${sizeMb} MB. Add another Google Drive.`;
        set({
          vaults: get().vaults.map((v) => (v.id === vault.id ? { ...v, usedMb: Math.round((v.usedMb + sizeMb) * 10) / 10 } : v)),
        });
        return `${sizeMb} MB assigned to ${vault.label}. Earlier vaults were full or tighter.`;
      },
      syncNow: async () => {
        const me = get().me();
        if (!me) return;
        const active = Boolean(get().liveId);
        const result = await pushProfile(me, active);
        set({ syncMessage: result.message });
      },
      ingestPhoto: async (dataUrl) => {
        const me = get().me();
        if (!me) return;
        if (get().uploadsSuspended) {
          get().flash("The lead has suspended media uploads.");
          return;
        }
        const bytes = Math.ceil((dataUrl.length * 3) / 4);
        const sizeMb = Math.max(0.2, bytes / (1024 * 1024));
        const vault = pickVault(get().vaults, sizeMb);
        let photo = dataUrl;
        let stage: Person["photoStage"] = "cache";
        let note = "In temporary cache, tagged with name, id, and time.";
        if (!vault) {
          note = "Every Drive vault is full. Portrait stayed in cache.";
        } else if (!vault.uploadUrl) {
          stage = "assigned";
          note = `Assigned to ${vault.label} (${vault.folderId || "folder not pasted"}). Cache stays until an upload URL is set.`;
          set({
            vaults: get().vaults.map((v) =>
              v.id === vault.id ? { ...v, usedMb: Math.round((v.usedMb + sizeMb) * 10) / 10 } : v,
            ),
          });
        } else {
          const sent = await sendToDrive(vault, {
            name: `${me.fullName}-${me.id}-${Date.now()}.jpg`,
            dataUrl,
            folderId: vault.folderId,
          });
          if (sent.ok && sent.url) {
            photo = sent.url;
            stage = "drive";
            note = `Flushed cache. Streaming from ${vault.label}.`;
            set({
              vaults: get().vaults.map((v) =>
                v.id === vault.id ? { ...v, usedMb: Math.round((v.usedMb + sizeMb) * 10) / 10 } : v,
              ),
            });
          } else {
            note = sent.message;
          }
        }
        set({
          people: get().people.map((p) => (p.id === me.id ? { ...p, photo, photoStage: stage, photoNote: note } : p)),
        });
        get().flash(note);
      },
      addQuestion: (q) => set({ questions: [...get().questions, { ...q, id: uid("q") }] }),
      submitAssignment: async (assignmentId, text) => {
        const me = get().me();
        if (!me) return "Sign in first.";
        if (get().killAssignments) return "Assignments are paused by the clinic lead.";
        if (!text.trim()) return "Write the working before you send it.";
        try {
          const saved = await submitClinicAssignment(assignmentId, text);
          const submission: Submission = {
            id: saved.id,
            assignmentId,
            userId: me.id,
            text: text.trim(),
            at: saved.at,
            verdict: "pending",
            votes: [],
          };
          set({ submissions: [submission, ...get().submissions] });
          get().notice(`${me.id} submitted an assignment.`, "assignment");
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "The assignment could not be submitted. Please try again.";
        }
      },
      fileQuestion: ({ text, topic, pay, voiceSeconds, multi }) => {
        const me = get().me();
        if (!me) return "Sign in first.";
        if (get().killAssignments) return "Assignments are paused by the clinic lead.";
        if (!text.trim()) return "Write one question before you pay.";
        const fees = get().fees;
        const voice = Math.max(0, Math.round(voiceSeconds || 0));
        const voiceCoins = voice <= 0 ? 0 : voice <= 60 ? fees.voiceShort : fees.voiceLong;
        const coinBill = (pay === "coins" ? fees.coins : 0) + voiceCoins;
        if (coinBill > 0 && me.coins < coinBill) {
          return `You need ${coinBill} coins (${pay === "coins" ? `${fees.coins} for the question` : "question paid in cash"} + ${voiceCoins} for voice). Watch Lessons or buy coins.`;
        }
        const charged = pay === "coins" ? fees.coins : pay === "usd" ? fees.usd : fees.naira;
        const submission: Submission = {
          id: uid("sub"),
          assignmentId: "filed",
          userId: me.id,
          text: text.trim(),
          topic: topic.trim() || "Unsorted",
          at: Date.now(),
          verdict: multi ? "returned" : "pending",
          multiSnap: Boolean(multi),
          votes: [],
          pay,
          charged,
          voiceSeconds: voice,
          voiceCoins,
          expiresAt: null,
          solutions: [],
          paidOut: false,
        };
        set({
          submissions: [submission, ...get().submissions],
          people:
            coinBill > 0
              ? get().people.map((p) => (p.id === me.id ? { ...p, coins: p.coins - coinBill } : p))
              : get().people,
          ledger:
            coinBill > 0
              ? [{ id: uid("led"), userId: me.id, at: Date.now(), coins: -coinBill, points: 0, note: "Assignment filing" }, ...get().ledger]
              : get().ledger,
        });
        const label = pay === "usd" ? `$${charged}` : pay === "naira" ? `₦${charged}` : `${charged} coins`;
        get().notice(`${me.id} filed one question · ${label}.`, "assignment");
        get().flash(
          multi
            ? "More than one question in this snap. The fee stays. No solution and no refund."
            : `Question filed. ${label}${voiceCoins ? ` plus ${voiceCoins} voice coins` : ""}. One question only — extra questions in the same snap are not solved and are not refunded.`,
        );
        return null;
      },
      addSolution: (submissionId, text, correct) => {
        const me = get().me();
        if (!me) return "Sign in first.";
        if (me.role !== "teacher" && me.role !== "lead") return "Only approved teachers file a solution.";
        if (!text.trim()) return "Write the solution.";
        const row = get().submissions.find((s) => s.id === submissionId);
        if (!row) return "That question is gone.";
        if (row.multiSnap) return "This snap had more than one question. No solution.";
        if (row.verdict === "expired" || (row.expiresAt && row.expiresAt < Date.now())) return "This question has expired. No coins attach.";
        if ((row.solutions ?? []).some((s) => s.teacherId === me.id)) return "You already filed a solution.";
        const draft = {
          id: uid("sol"),
          teacherId: me.id,
          text: text.trim(),
          at: Date.now(),
          teacherSaysCorrect: correct,
          adminOk: false,
        };
        set({
          submissions: get().submissions.map((s) =>
            s.id === submissionId ? { ...s, solutions: [...(s.solutions ?? []), draft] } : s,
          ),
        });
        get().notice(`Solution filed on ${submissionId}. Waiting for admin confirmation.`, "assignment");
        return null;
      },
      confirmPayout: (submissionId) => {
        const me = get().me();
        if (!me || (me.role !== "lead" && !me.subAdmin)) return "Only the desk can confirm a solution.";
        const row = get().submissions.find((s) => s.id === submissionId);
        if (!row) return "Missing question.";
        if (row.paidOut) return "Already paid out.";
        if (row.verdict === "expired" || (row.expiresAt && row.expiresAt < Date.now())) {
          set({ submissions: get().submissions.map((s) => (s.id === row.id ? { ...s, verdict: "expired" } : s)) });
          return "Expired. No coins are attached.";
        }
        const marked = (row.solutions ?? []).filter((s) => s.teacherSaysCorrect).sort((a, b) => a.at - b.at);
        if (!marked.length) return "No teacher has marked a solution correct yet.";
        const confirmed = marked.map((s) => ({ ...s, adminOk: true }));
        const first = confirmed[0];
        const rest = confirmed.slice(1, 11);
        const pot = row.pay === "coins" ? row.charged ?? 0 : 0;
        const firstCut = Math.floor(pot * 0.4);
        const each = Math.floor(pot * 0.02);
        const moves: Record<string, number> = {};
        if (firstCut) moves[first.teacherId] = (moves[first.teacherId] ?? 0) + firstCut;
        for (const extra of rest) moves[extra.teacherId] = (moves[extra.teacherId] ?? 0) + each;
        const tax = get().fees.taxPct;
        set({
          submissions: get().submissions.map((s) =>
            s.id === row.id ? { ...s, verdict: "upheld", paidOut: true, solutions: confirmed.concat((row.solutions ?? []).filter((x) => !x.teacherSaysCorrect)) } : s,
          ),
          people: get().people.map((p) => (moves[p.id] ? { ...p, coins: p.coins + moves[p.id] } : p)),
          ledger: [
            ...Object.entries(moves).map(([userId, coins]) => ({
              id: uid("led"),
              userId,
              at: Date.now(),
              coins,
              points: 0,
              note: `Assignment share before ${tax}% tax at month end`,
            })),
            ...get().ledger,
          ],
        });
        const cash =
          row.pay === "coins"
            ? `First teacher ${firstCut} coins (40%). Next ${rest.length} get ${each} coins each (2%). Clinic keeps 40%.`
            : `Cash question (${row.pay === "usd" ? "$" : "₦"}${row.charged}). Same 40 / 40 / 20 split is recorded for the monthly Paystack payout. ${tax}% tax comes off at month end.`;
        get().flash(cash);
        get().notice(`Payout confirmed on ${row.id}.`, "assignment");
        return null;
      },
      expireSubmission: (submissionId) => {
        set({
          submissions: get().submissions.map((s) =>
            s.id === submissionId ? { ...s, verdict: "expired", expiresAt: Date.now() } : s,
          ),
        });
        get().flash("Question expired. A later correct answer earns nothing.");
      },
      setTeacherNick: (teacherId, nick) => {
        const me = get().me();
        if (!me) return;
        const mine = { ...(get().teacherNicks[me.id] ?? {}), [teacherId]: nick.trim() };
        set({ teacherNicks: { ...get().teacherNicks, [me.id]: mine } });
      },
      setFees: (patch) => set({ fees: { ...get().fees, ...patch } }),
      refundSubmission: (submissionId) => {
        const me = get().me();
        if (!me || (me.role !== "lead" && !me.subAdmin)) return "Only the desk can refund.";
        const row = get().submissions.find((s) => s.id === submissionId);
        if (!row) return "Missing question.";
        if (row.multiSnap) return "A multi-question snap is never refunded.";
        if ((row.solutions ?? []).length) return "A solution was filed. No automatic refund.";
        if (row.verdict === "returned") return "Already refunded.";
        const back = row.pay === "coins" ? (row.charged ?? 0) + (row.voiceCoins ?? 0) : 0;
        set({
          submissions: get().submissions.map((s) => (s.id === row.id ? { ...s, verdict: "returned" } : s)),
          people: back ? get().people.map((p) => (p.id === row.userId ? { ...p, coins: p.coins + back } : p)) : get().people,
        });
        get().flash(back ? `Refunded ${back} coins. Cash refunds are marked for Paystack.` : "Marked for a manual Paystack refund.");
        return null;
      },
      nameTeacher: (submissionId, teacherId) => {
        const me = get().me();
        if (!me) return "Sign in first.";
        if (me.coins < 300) return "Naming a teacher costs 300 coins. Watch Lessons or buy coins.";
        set({
          people: get().people.map((p) => (p.id === me.id ? { ...p, coins: p.coins - 300 } : p)),
          submissions: get().submissions.map((s) => (s.id === submissionId ? { ...s, namedTeacherId: teacherId } : s)),
          ledger: [{ id: uid("led"), userId: me.id, at: Date.now(), coins: -300, points: 0, note: "Named teacher" }, ...get().ledger],
        });
        get().flash("Teacher requested. Other teachers can still answer. The 40 / 40 / 20 split still applies.");
        return null;
      },
      askVoiceExplain: (submissionId) => {
        const me = get().me();
        if (!me) return "Sign in first.";
        if (me.coins < 300) return "A voice explanation costs 300 coins. Watch Lessons or buy coins.";
        set({
          people: get().people.map((p) => (p.id === me.id ? { ...p, coins: p.coins - 300 } : p)),
          ledger: [{ id: uid("led"), userId: me.id, at: Date.now(), coins: -300, points: 0, note: `Voice explain ${submissionId}` }, ...get().ledger],
        });
        get().flash("Voice explanation requested. Real voice only — no changer.");
        return null;
      },
      submitClip: async (title) => {
        const me = get().me();
        if (!me) return "Sign in first.";
        if (!title.trim()) return "Name the video.";
        try {
          const saved = await submitClinicVideoClip(title);
          const clip: VideoClip = { id: saved.id, ownerId: me.id, title: title.trim(), status: "pending", votes: [], voteCount: 0 };
          set({ videos: [clip, ...get().videos.filter((item) => item.id !== clip.id)] });
          get().flash("Video submission saved securely and is awaiting approval.");
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "The video submission could not be saved.";
        }
      },
      voteClip: async (id) => {
        const me = get().me();
        if (!me) return "Sign in first.";
        if (me.role !== "teacher" && me.role !== "lead") return "Teachers vote on videos.";
        const clip = get().videos.find((v) => v.id === id);
        if (!clip) return "Missing video.";
        try {
          const result = await voteForClinicVideoClip(id);
          if (result.duplicate) return "You already voted.";
          set({
            people: get().people.map((p) => p.id === me.id ? { ...p, coins: result.balance } : p),
            videos: get().videos.map((v) => v.id === id ? { ...v, voteCount: (v.voteCount ?? v.votes.length) + 1 } : v),
            ledger: await loadMyWalletLedger(me.id),
          });
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Your video vote could not be recorded.";
        }
      },
      setClip: async (id, status) => {
        try {
          await moderateClinicVideoClip(id, status);
          set({ videos: get().videos.map((v) => v.id === id ? { ...v, status } : v) });
        } catch (error) {
          get().flash(error instanceof Error ? error.message : "Video status could not be updated.");
        }
      },
      askClipUpload: async (id, note) => {
        const me = get().me();
        if (!me) return "Sign in first.";
        const clip = get().videos.find((v) => v.id === id);
        if (!clip || clip.ownerId !== me.id) return "Only the owner can ask.";
        if (clip.status !== "approved") return "Ask only after the video is approved.";
        try {
          const result = await requestClinicVideoUpload(id, note.trim() || "Please publish.");
          set({
            videos: get().videos.map((v) => v.id === id ? { ...v, uploadAsk: note.trim() || "Please publish." } : v),
            people: get().people.map((p) => p.id === me.id ? { ...p, coins: result.balance } : p),
            ledger: await loadMyWalletLedger(me.id),
          });
          get().flash("Upload request sent.");
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "The upload request could not be saved.";
        }
      },
      suspendUser: (userId, until, note) => {
        set({ suspensions: [{ userId, until, note }, ...get().suspensions.filter((s) => s.userId !== userId)] });
        get().flash(until ? "Suspension set." : "Permanent block set.");
      },
      clearSuspend: (userId) => set({ suspensions: get().suspensions.filter((s) => s.userId !== userId) }),
      setTeacherComp: (patch) => set({ teacherComp: { ...get().teacherComp, ...patch } }),
      inviteFriend: (clinicId) => {
        const me = get().me();
        if (!me) return "Sign in first.";
        const id = clinicId.trim();
        if (!id) return "Enter their clinic number.";
        if (get().invites.some((row) => row.by === me.id && row.clinicId === id)) return "Already invited.";
        set({ invites: [{ id: uid("inv"), by: me.id, clinicId: id, lessons: 0, paid: false }, ...get().invites] });
        get().flash("Invite noted. You earn 10 coins after they watch 3 lessons.");
        return null;
      },
      markInviteLesson: (clinicId) => {
        const me = get().me();
        if (!me || (me.role !== "lead" && !me.subAdmin)) return "Desk only.";
        const row = get().invites.find((item) => item.clinicId === clinicId.trim() && !item.paid);
        if (!row) return "No open invite for that id.";
        const lessons = row.lessons + 1;
        const paid = lessons >= 3;
        set({
          invites: get().invites.map((item) => (item.id === row.id ? { ...item, lessons, paid } : item)),
          people: paid ? get().people.map((p) => (p.id === row.by ? { ...p, coins: p.coins + 10 } : p)) : get().people,
        });
        if (paid) get().flash("Invitee reached 3 lessons. Inviter received 10 coins.");
        return null;
      },
      paySalaries: () => {
        const me = get().me();
        if (!me || me.role !== "lead") return "Lead only.";
        if (!get().doubleOk.includes("salary")) return "Director has not double-approved Pay Salary yet.";
        const tax = get().fees.taxPct;
        get().flash(`Salary batch prepared. ${tax}% tax is held. Paystack pays the rest. Only Director and Lead see the figures.`);
        get().notice("Pay Salary ran.", "salary");
        return null;
      },
      doubleApprove: (key) => {
        const me = get().me();
        if (!me || me.role !== "lead") return;
        if (get().doubleOk.includes(key)) return;
        set({ doubleOk: [...get().doubleOk, key] });
        get().flash("Director double-approval recorded for this action.");
      },
      voteSubmission: (id, pass) => {
        const me = get().me();
        if (!me) return;
        set({
          submissions: get().submissions.map((s) => {
            if (s.id !== id) return s;
            const votes = [...s.votes.filter((v) => v.userId !== me.id), { userId: me.id, pass }];
            const ups = votes.filter((v) => v.pass).length;
            const verdict = ups >= 1 && pass ? "upheld" : !pass ? "returned" : s.verdict;
            return { ...s, votes, verdict };
          }),
        });
      },
      postMessage: (roomId, text, voice) => {
        const me = get().me();
        if (!me) return "Sign in first.";
        if (get().chatSuspended || get().killChat) return "Mathematics Group messaging is paused. The history stays.";
        if (voice && get().uploadsSuspended) return "Voice uploads are suspended.";
        if (voice && me.coins < 5) return "A voice note costs 5 coins for up to one minute. Watch Lessons or buy coins.";
        if (!text.trim() && !voice) return "Write something first.";
        const message: ChatMessage = {
          id: uid("msg"),
          roomId,
          userId: me.id,
          text: text.trim() || "Voice note",
          voice,
          at: Date.now(),
        };
        set({
          messages: [...get().messages, message],
          people: voice
            ? get().people.map((p) => (p.id === me.id ? { ...p, coins: p.coins - 5 } : p))
            : get().people,
        });
        return null;
      },
      archiveMessage: (id) =>
        set({ messages: get().messages.map((m) => (m.id === id ? { ...m, archived: true } : m)) }),
      restoreMessage: (id) =>
        set({ messages: get().messages.map((m) => (m.id === id ? { ...m, archived: false } : m)) }),
      createPoll: (roomId, question, options) => {
        const me = get().me();
        if (!me) return;
        const poll: Poll = {
          id: uid("poll"),
          roomId,
          question: question.trim() || "What's your opinion?",
          options: options.map((o) => o.trim()).filter(Boolean).slice(0, 6),
          votes: {},
          by: me.id,
          at: Date.now(),
        };
        if (poll.options.length < 2) return;
        set({ polls: [poll, ...get().polls] });
        get().notice(`Opinion opened: ${poll.question}`, "poll");
      },
      votePoll: (pollId, option) => {
        const me = get().me();
        if (!me) return;
        set({
          polls: get().polls.map((p) => (p.id === pollId ? { ...p, votes: { ...p.votes, [me.id]: option } } : p)),
        });
      },
      setBanners: (banners) => set({ banners }),
      // Keep the channel catalogue separate from question solutions. Staff must
      // deliberately attach a selected video to the correct topic/question.
      setFilms: (films) => set({ films }),
      setChannel: (source) => set({ channelSource: source }),
      broadcast: (title, body) => set({ alert: { id: uid("alert"), title, body } }),
      dismissAlert: () => set({ alert: null }),
      notice: (text, kind) => set({ notices: [{ id: uid("note"), at: Date.now(), text, kind }, ...get().notices].slice(0, 120) }),
      pinScreen: (label, screen) => set({ pins: [{ id: uid("pin"), label, screen }, ...get().pins].slice(0, 12) }),
      unpin: (id) => set({ pins: get().pins.filter((p) => p.id !== id) }),
      protest: (text) => {
        const me = get().me();
        get().notice(`Protest from ${me?.id ?? "guest"}: ${text}`, "protest");
        get().flash("Protest is on the lead's audit.");
      },
      setSubAdmin: (userId, sub) =>
        set({ people: get().people.map((p) => (p.id === userId ? { ...p, subAdmin: sub } : p)) }),
      graduate: (level) => {
        const me = get().me();
        if (!me) return;
        set({
          people: get().people.map((p) =>
            p.id === me.id ? { ...p, level, graduatedYear: new Date().getFullYear() } : p,
          ),
          graduationForce: false,
        });
        get().notice(`${me.id} confirmed level ${level}.`, "graduation");
      },
      buyCoins: (_amount) => {
        // Never mint coins from a browser-supplied amount. Coin purchases stay
        // disabled until a verified Paystack server workflow credits the wallet.
        get().flash("Coin purchases are not available until verified Paystack payments are connected.");
      },
      bookAdvert: async (advert) => {
        const me = get().me();
        if (!me) return "Sign in first.";
        if (advert.pay && me.coins < 30) return "Not enough coins for a paid placement.";
        try {
          const saved = await requestClinicAdvert({
            sponsor: advert.sponsor,
            message: advert.message,
            days: advert.days,
            priority: advert.priority,
            audience: advert.audience ?? "all",
            pay: advert.pay,
          });
          const row: Advert = {
            id: saved.advert_id,
            sponsor: advert.sponsor,
            message: advert.message,
            days: advert.days,
            priority: advert.priority,
            status: saved.status === "scheduled" ? "scheduled" : "requested",
            paidCoins: advert.pay ? 30 : 0,
            audience: advert.audience ?? "all",
            audioOverrideEnabled: false,
          };
          const ledger = await loadMyWalletLedger(me.id);
          set({
            adverts: [row, ...get().adverts.filter((item) => item.id !== row.id)],
            ledger,
            people: saved.balance == null
              ? get().people
              : get().people.map((p) => p.id === me.id ? { ...p, coins: Number(saved.balance) } : p),
          });
          get().notice(`Advert from ${row.sponsor} is ${row.status}.`, "advert");
          return `created:${saved.advert_id}`;
        } catch (error) {
          return error instanceof Error ? error.message : "The advert request could not be completed.";
        }
      },
      setAdvert: async (id, patch) => {
        const current = get().adverts.find((item) => item.id === id);
        if (!current) return;
        try {
          if (patch.audioOverrideEnabled !== undefined) {
            await setClinicAdvertAudioOverride(id, patch.audioOverrideEnabled);
            set({ adverts: get().adverts.map((item) => item.id === id ? { ...item, audioOverrideEnabled: patch.audioOverrideEnabled } : item) });
            get().flash(patch.audioOverrideEnabled ? "Advert audio override enabled for this advert." : "Advert audio override disabled.");
            return;
          }
          if (!patch.status) return;
          await moderateClinicAdvert(id, patch.status, patch.declineNote ?? "");
          set({ adverts: get().adverts.map((item) => item.id === id ? { ...item, ...patch } : item) });
        } catch (error) {
          get().flash(error instanceof Error ? error.message : "Advert setting could not be updated.");
        }
      },
      requestCare: (topic, when) => {
        const me = get().me();
        if (!me) return;
        set({ requests: [{ id: uid("care"), userId: me.id, topic, when, at: Date.now() }, ...get().requests] });
        get().notice(`${me.id} asked for counseling: ${topic}`, "care");
        get().flash("The counselor desk has your request.");
      },
      postAssoc: (assocId, text) => {
        const me = get().me();
        if (!me || !canAccessAssociation(me.role, assocId, Boolean(me.subAdmin)) || !text.trim()) return;
        const post: AssocPost = { id: uid("ap"), assocId, userId: me.id, text: text.trim(), at: Date.now() };
        set({ posts: [post, ...get().posts] });
      },
      linkWard: (studentId) => {
        const me = get().me();
        if (!me) return "Sign in first.";
        const ward = get().people.find((p) => p.id.toLowerCase() === studentId.trim().toLowerCase() && p.role === "student");
        if (!ward) return "No student wears that id.";
        set({ people: get().people.map((p) => (p.id === me.id ? { ...p, wardId: ward.id } : p)) });
        return null;
      },
      cleaner: () => {
        const cutoff = Date.now() - 30 * 86_400_000;
        set({
          notices: get().notices.filter((n) => !n.archived && n.at > cutoff),
          messages: get().messages.filter((m) => !m.archived || m.at > cutoff),
          polls: get().polls.filter((p) => !p.archived),
        });
        get().flash("Caches cleared. Profiles, scores, and the coin ledger stayed.");
      },
      createInvite: () => {
        const code = `MATS-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
        set({ inviteCode: code });
        return code;
      },
      inviteRival: (id) => {
        const person = get().people.find((p) => p.id === id);
        if (!person) return;
        set({ rival: { id: person.id, name: person.fullName, photo: person.photo } });
        get().flash(`Ready to compete with ${person.fullName}. Phone stays hidden.`);
      },
      setCompAudio: (kind, youtubeId) => {
        const id = youtubeId.trim().replace(/^.*(?:v=|youtu\.be\/|embed\/)/, "").slice(0, 11);
        set({ compAudio: { ...get().compAudio, [kind]: id } });
        get().flash(id ? "Competition audio linked from your channel." : "Competition audio cleared.");
      },
      setCompRules: (patch) => set({ compRules: { ...get().compRules, ...patch } }),
      setCompOpen: (kind, at) => {
        set({ compOpens: { ...get().compOpens, [kind]: at } });
        get().flash("This competition will start for everyone at the same time.");
      },
      restoreComp: (userId, kind) => {
        set({
          standings: get().standings.map((row) =>
            row.userId === userId && row.kind === kind ? { ...row, live: true, fails: 0 } : row,
          ),
        });
        get().flash("Learner is live again.");
      },
      setTttDone: (slot, done) => set({ tttDone: { ...get().tttDone, [slot]: done } }),
      setLive: (youtube) => {
        const id = youtube.trim().replace(/^.*(?:v=|youtu\.be\/|embed\/|live\/)/, "").replace(/[^A-Za-z0-9_-].*$/, "").slice(0, 11);
        set({ liveYoutube: id });
        get().flash(id ? "Live programme is on for every level." : "Live programme cleared.");
      },
      addTopic: (level, name, acronym) => {
        const topic: LessonTopic = {
          id: uid("top"),
          level,
          name: name.trim(),
          acronym: acronym.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6),
          subs: [],
        };
        if (!topic.name || !topic.acronym) return;
        set({ lessonTopics: [...get().lessonTopics, topic] });
      },
      addSub: (topicId, name, acronym) => {
        const sub = {
          id: uid("sub"),
          name: name.trim(),
          acronym: acronym.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6),
          introYoutube: "",
        };
        if (!sub.name || !sub.acronym) return;
        set({
          lessonTopics: get().lessonTopics.map((t) => (t.id === topicId ? { ...t, subs: [...t.subs, sub] } : t)),
        });
      },
      setIntro: (topicId, subId, youtube) => {
        const id = ytId(youtube);
        set({
          lessonTopics: get().lessonTopics.map((t) =>
            t.id === topicId ? { ...t, subs: t.subs.map((s) => (s.id === subId ? { ...s, introYoutube: id } : s)) } : t,
          ),
        });
      },
      saveBankQuestion: (q) => {
        const topics = get().lessonTopics;
        const topic = topics.find((t) => t.level === q.level && t.name === q.topic);
        const sub = topic?.subs.find((s) => s.name === q.subtopic);
        const acronym = topic?.acronym || q.topicAcronym || "GEN";
        const subA = sub?.acronym || q.subAcronym || "GEN";
        const siblings = get().questions.filter((item) => item.topic === q.topic && item.subtopic === q.subtopic);
        const n = String(siblings.length + (q.id ? 0 : 1)).padStart(2, "0");
        const code = q.id ? get().questions.find((item) => item.id === q.id)?.code || `QB-${acronym}-${subA}-${n}` : `QB-${acronym}-${subA}-${n}`;
        const next: Question = { ...q, id: q.id || uid("q"), code, topicAcronym: acronym, subAcronym: subA, youtubeId: ytId(q.youtubeId) };
        if (q.id && get().questions.some((item) => item.id === q.id)) {
          set({ questions: get().questions.map((item) => (item.id === q.id ? { ...item, ...next, id: q.id } : item)) });
        } else {
          set({ questions: [...get().questions, next] });
        }
        get().flash("Question saved in the bank.");
      },
      setQuestionTag: (id, tag) => set({ questions: get().questions.map((q) => (q.id === id ? { ...q, tag } : q)) }),
      loadScan: (boxes) => set({ scanBoxes: boxes }),
      patchScan: (id, patch) =>
        set({ scanBoxes: (get().scanBoxes ?? []).map((b) => (b.id === id ? { ...b, ...patch } : b)) }),
      saveScanDrafts: () => {
        const kept = (get().scanBoxes ?? []).filter((b) => b.kept && b.status !== "approved");
        if (!kept.length) return "Nothing kept to save.";
        set({
          scanBoxes: (get().scanBoxes ?? []).map((b) =>
            b.kept && b.status !== "approved" ? { ...b, status: "draft" } : b,
          ),
        });
        return `Saved ${kept.length} as a bulk draft. Not live. Open each one and check the answer before approval.`;
      },
      approveScan: (ids) => {
        const wanted = new Set(ids);
        const boxes = (get().scanBoxes ?? []).filter((b) => wanted.has(b.id));
        if (!boxes.length) return "Pick a saved draft first.";
        const blocked = boxes.filter((b) => !b.checked || b.status !== "draft" || !b.kept);
        if (blocked.length) return `${blocked.length} still need an individual check. Approval will not run on an unchecked scan.`;
        const missing = boxes.filter((b) => !b.prompt.trim() || !b.correct || b.options.length < 2);
        if (missing.length) return "Each approved item needs a stem, at least two options, and a correct letter.";
        const made: Question[] = boxes.map((b) => ({
          id: uid("q"),
          level: b.level,
          topic: b.topic || "Scanned",
          prompt: b.prompt.trim(),
          options: b.options,
          correct: b.correct as Choice,
          explanation: "",
          youtubeId: "",
          examType: b.examType,
          year: b.year,
          difficulty: b.difficulty ?? undefined,
          crossLevels: b.crossLevels,
          bankStatus: "live",
          notes: "",
        }));
        const questions = [...get().questions];
        for (const q of made) {
          const topic = get().lessonTopics.find((t) => t.level === q.level && t.name === q.topic);
          const n = String(questions.filter((item) => item.topic === q.topic).length + 1).padStart(2, "0");
          questions.push({ ...q, code: `QB-${topic?.acronym || "SC"}-${n}`, topicAcronym: topic?.acronym || "SC" });
        }
        set({
          questions,
          scanBoxes: (get().scanBoxes ?? []).map((b) => (wanted.has(b.id) ? { ...b, status: "approved" } : b)),
        });
        return `${made.length} now live. Solutions were never stored.`;
      },
      setLevelHidden: (level, hidden) => {
        const cur = get().hiddenLevels.filter((item) => item !== level);
        set({ hiddenLevels: hidden ? [...cur, level] : cur });
      },
      markWatched: (key) => {
        if (get().watched.includes(key)) return;
        set({ watched: [...get().watched, key] });
      },
      topUpUsed: (id, usedMb) =>
        set({ vaults: get().vaults.map((v) => (v.id === id ? { ...v, usedMb } : v)) }),
      setLook: (patch) => set(patch),
      clearCoinNeed: () => set({ coinNeed: "" }),
      watchLesson: () => {
        const me = get().me();
        if (!me) return;
        set({
          people: get().people.map((p) => (p.id === me.id ? { ...p, coins: p.coins + 4, points: p.points + 5 } : p)),
          ledger: [{ id: uid("led"), userId: me.id, at: Date.now(), coins: 4, points: 5, note: "Lesson watched" }, ...get().ledger].slice(0, 200),
        });
        get().flash("Lesson counted. +4 coins.");
      },
      redeemPoints: async () => {
        const me = get().me();
        if (!me) return "Sign in first.";
        if (me.points < 1000) return "You need 1,000 points to convert them into coins.";
        try {
          const result = await redeemClinicPoints();
          set({
            people: get().people.map((p) => p.id === me.id
              ? { ...p, points: result.points_balance, coins: result.coin_balance }
              : p),
            ledger: [{
              id: uid("led"),
              userId: me.id,
              at: Date.now(),
              coins: result.coins_credited ?? 50,
              points: -(result.points_spent ?? 1000),
              note: "Secure points conversion",
            }, ...get().ledger].slice(0, 200),
          });
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "Points conversion failed. Please try again.";
        }
      },
      submitResearch: (title, questions, audio) => {
        const me = get().me();
        if (!me) return "Sign in first.";
        if (me.role === "student") return "Research is filed by teachers and parents.";
        const audioCoins = audio ? Math.max(1, Math.round(get().audioFee / 50)) : 0;
        const cost = 20 + audioCoins;
        if (me.coins < cost) {
          set({ coinNeed: `Filing research takes the coin stand-in for the fee${audio ? ` plus ₦${get().audioFee} for a voice note` : ""}. Watch Lessons or purchase coins.` });
          return "Not enough coins.";
        }
        const item: ResearchItem = {
          id: uid("rs"),
          userId: me.id,
          title: title.trim() || "Untitled research",
          questions,
          status: "pending",
          pendHours: 0,
          paid: true,
          at: Date.now(),
          audio,
        };
        set({
          research: [item, ...get().research],
          people: get().people.map((p) => (p.id === me.id ? { ...p, coins: p.coins - cost } : p)),
        });
        return null;
      },
      setResearch: (id, status, pendHours = 0) =>
        set({ research: get().research.map((item) => (item.id === id ? { ...item, status, pendHours } : item)) }),
      shareResearch: (id, roles, caption, voice) => {
        const me = get().me();
        if (!me || (me.role !== "lead" && !me.subAdmin)) return;
        set({
          research: get().research.map((item) =>
            item.id === id ? { ...item, shareTo: roles, caption, shareVoice: voice || item.shareVoice } : item,
          ),
        });
        get().notice(`Research shared to ${roles.join(", ")}.`, "research");
        get().flash("Shared across those accounts.");
      },
      setMoneyRules: (patch) => set(patch),
      markQuestion: (id, mark) => set({ bankMarks: { ...get().bankMarks, [id]: mark } }),
      voteQuestion: (id, pass) => {
        const me = get().me();
        if (!me) return;
        get().notice(`${me.fullName} ${pass ? "approved" : "declined"} ${id}. Two of three managers publish it. A decline flags the Director.`, "bank");
        if (pass) get().flash("Vote recorded. Staff cannot see one another's votes.");
        else get().flash("Decline recorded. Director is flagged.");
      },
      setChannelUrl: (url) => set({ channelUrl: url }),
    }),
    {
      name: "mats-clinic-v1",
      version: 6,
      migrate: (persistedState) => {
        const saved = persistedState as Partial<Data>;
        const stacks = emptyStacks();
        const savedStacks = saved.stacks as Partial<Stacks> | undefined;
        for (const tab of Object.keys(stacks) as TabId[]) {
          const candidate = savedStacks?.[tab];
          if (Array.isArray(candidate) && candidate.length > 0) stacks[tab] = candidate;
        }
        const activeTab = saved.activeTab && stacks[saved.activeTab]?.length ? saved.activeTab : "home";
        return {
          ...saved,
          films: [],
          banners: [],
          lessonTopics: seedLessonTopics(),
          uploadsSuspended: true,
          focusNavigation: false,
          activeTab,
          stacks,
          recallTarget: null,
        };
      },
      storage: createJSONStorage(() => (typeof window === "undefined" ? memory : localStorage)),
      skipHydration: true,
      partialize: (state) => {
        const {
          me: _me,
          shown: _shown,
          flash: _flash,
          login: _login,
          enterDesk: _enterDesk,
          logout: _logout,
          lockDesk: _lockDesk,
          verifyPin: _verifyPin,
          logoutOthers: _logoutOthers,
          register: _register,
          resetPin: _resetPin,
          switchTo: _switchTo,
          setHub: _setHub,
          resetNavigationToHome: _resetNavigationToHome,
          setRecallTarget: _setRecallTarget,
          resumeRecall: _resumeRecall,
          setTab: _setTab,
          push: _push,
          pop: _pop,
          startSession: _startSession,
          answer: _answer,
          advance: _advance,
          setHidden: _setHidden,
          setFocusNavigation: _setFocusNavigation,
          setKill: _setKill,
          setFlag: _setFlag,
          saveVault: _saveVault,
          removeVault: _removeVault,
          simulateUpload: _simulateUpload,
          syncNow: _syncNow,
          ingestPhoto: _ingestPhoto,
          addQuestion: _addQuestion,
          submitAssignment: _submitAssignment,
          voteSubmission: _voteSubmission,
          postMessage: _postMessage,
          archiveMessage: _archiveMessage,
          restoreMessage: _restoreMessage,
          createPoll: _createPoll,
          votePoll: _votePoll,
          setBanners: _setBanners,
          setFilms: _setFilms,
          setChannel: _setChannel,
          broadcast: _broadcast,
          dismissAlert: _dismissAlert,
          notice: _notice,
          pinScreen: _pinScreen,
          unpin: _unpin,
          protest: _protest,
          setSubAdmin: _setSubAdmin,
          graduate: _graduate,
          buyCoins: _buyCoins,
          bookAdvert: _bookAdvert,
          setAdvert: _setAdvert,
          requestCare: _requestCare,
          postAssoc: _postAssoc,
          linkWard: _linkWard,
          cleaner: _cleaner,
          createInvite: _createInvite,
          inviteRival: _inviteRival,
          setCompAudio: _setCompAudio,
          setTttDone: _setTttDone,
          setLive: _setLive,
          addTopic: _addTopic,
          addSub: _addSub,
          setIntro: _setIntro,
          saveBankQuestion: _saveBankQuestion,
          setQuestionTag: _setQuestionTag,
          loadScan: _loadScan,
          patchScan: _patchScan,
          saveScanDrafts: _saveScanDrafts,
          approveScan: _approveScan,
          setLevelHidden: _setLevelHidden,
          markWatched: _markWatched,
          setCompRules: _setCompRules,
          setCompOpen: _setCompOpen,
          restoreComp: _restoreComp,
          topUpUsed: _topUpUsed,
          ...data
        } = state;
        return data;
      },
    },
  ),
);

export function screenTitle(screen: Screen) {
  switch (screen.name) {
    case "home":
      return "Clinic floor";
    case "more":
      return "More";
    case "difficult-assignment":
      return "Submit Difficult Assignment";
    case "live-private-tutorial":
      return "Live Private Tutorial";
    case "teacher-tutorials":
      return "My Tutorials";
    case "practice":
      return "Practice";
    case "session":
      return "Session";
    case "review":
      return "Review";
    case "progress":
      return "Progress Report";
    case "video":
      return "Film";
    case "competitions":
      return "Competition";
    case "comp":
      return "Competition";
    case "assignments":
      return "Assignments";
    case "assignment":
      return "Assignment";
    case "chat":
      return "Chat";
    case "room":
      return "Room";
    case "call":
      return "Audio class";
    case "counselor":
      return "Counselor";
    case "sponsor":
      return "Sponsorship";
    case "guide":
      return "How to use";
    case "admin":
      return "Lead desk";
    case "profile":
      return "Record";
    case "coins":
      return "Coin desk";
    case "notifications":
      return "Notices";
    case "notification-detail":
      return "Notification";
    case "directory":
      return "Directory";
    case "inspector":
      return "Inspector";
    case "associations":
      return "Associations";
    case "assoc":
      return ASSOCS.find((a) => a.id === screen.id)?.title ?? "Association";
    case "teacher":
      return "Teacher studio";
    case "parent":
      return "Parent desk";
    case "parents":
      return "Parents / Children";
    case "mentees":
      return "Teachers / Mentees";
    case "bank":
      return "Question bank";
    case "videos":
      return "Video votes";
    case "favourites":
      return "Favourites";
    case "ttt":
      return "Time / Task Timetable";
    default:
      return "Clinic";
  }
}

export function liveSession(sessions: Session[], liveId: string | null) {
  return sessions.find((s) => s.id === liveId) ?? null;
}

export function compLabel(kind: CompKind) {
  if (kind === "general") return "State competition (Tier 1)";
  if (kind === "pro") return "Interstate Pro (Tier 2)";
  if (kind === "national") return "National (Tier 3)";
  if (kind === "spectator") return "Spectator feed";
  return "Local invite";
}

export function screenBrief(screen: Screen) {
  switch (screen.name) {
    case "competitions":
      return "This is Competition. Local invite is only for friends you choose, and they join with a code you share. State competition (Tier 1) is everyone in your state, and it starts at one shared time. Interstate Pro (Tier 2) is only for those who qualified from Tier 1. National (Tier 3) ends with first, second, and third. Early stages use easier questions. The final stage uses the hardest questions.";
    case "comp":
      if (screen.kind === "invite") return "Local invite is not the state competition. You share a lobby code so only your friends join this paper. State, Pro, and National do not use this code.";
      if (screen.kind === "general") return "State competition (Tier 1). You compete with everybody in your state. It starts at the same time for everyone. Stage one uses easy questions. Later stages get harder. The final stage uses the hardest questions. The top ten in the state are eligible for Interstate Pro.";
      if (screen.kind === "pro") return "Interstate Pro (Tier 2). Only learners who came through from the state competition are eligible. Questions are harder than Tier 1. The final stage uses the hardest set. Ranking is one national list, not by state.";
      if (screen.kind === "national") return "National (Tier 3). More stages. The last stage is the hardest questions. It ends with first, second, and third.";
      return "Spectator feed. Watch the floor without sitting the paper.";
    case "practice":
      return "Daily practice refreshes memory. The first practice of the day costs coins. If you are short, watch Lessons or purchase coins.";
    case "sponsor":
      return "Adverts. Upload costs one thousand naira first. A voice note is optional and costs extra, set by admin. If declined for readjustment, staff type or speak the reason. The voice is changed so the speaker is not recognised.";
    default:
      return `Welcome to ${screenTitle(screen)}. Read the cards on this screen. They say exactly what you can do here.`;
  }
}
