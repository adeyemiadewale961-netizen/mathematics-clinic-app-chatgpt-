export type Level = 1 | 2 | 3;
export type Choice = "A" | "B" | "C" | "D" | "E";
export type Role = "student" | "teacher" | "parent" | "lead";
export type SubAdmin = "counselor" | "evaluator" | "creator";
export type TabId =
  | "home"
  | "lessons"
  | "favourites"
  | "progress"
  | "more"
  | "difficult"
  | "competitions"
  | "assignments"
  | "chat"
  | "counselor"
  | "sponsor"
  | "guide"
  | "notifications"
  | "leaderboard"
  | "ttt"
  | "parents"
  | "mentees"
  | "research"
  | "formula";

export const CHOICES: Choice[] = ["A", "B", "C", "D", "E"];

export const LEVELS: { id: Level; name: string; band: string }[] = [
  { id: 1, name: "Level 1", band: "Primary" },
  { id: 2, name: "Level 2", band: "Junior Secondary" },
  { id: 3, name: "Level 3", band: "Senior Secondary" },
];

export const FEATURES = [
  { id: "nav.home", label: "Home wing", group: "Navigation" },
  { id: "nav.lessons", label: "Lessons wing", group: "Navigation" },
  { id: "nav.progress", label: "Progress report", group: "Navigation" },
  { id: "nav.more", label: "More menu", group: "Navigation" },
  { id: "nav.settings", label: "Display and app settings", group: "Navigation" },
  { id: "nav.difficult", label: "Submit Difficult Assignment", group: "Navigation" },
  { id: "nav.competitions", label: "Competitions wing", group: "Navigation" },
  { id: "nav.assignments", label: "Assignments wing", group: "Navigation" },
  { id: "nav.chat", label: "Math Room", group: "Navigation" },
  { id: "nav.counselor", label: "Counselor wing", group: "Navigation" },
  { id: "nav.sponsor", label: "Advert wing", group: "Navigation" },
  { id: "nav.guide", label: "App Guide", group: "Navigation" },
  { id: "nav.notifications", label: "Notifications", group: "Navigation" },
  { id: "nav.leaderboard", label: "Leaderboard", group: "Navigation" },
  { id: "nav.ttt", label: "Time / Task Timetable", group: "Navigation" },
  { id: "home.banner", label: "YouTube banner", group: "Home" },
  { id: "home.analytics", label: "Analytics summary", group: "Home" },
  { id: "home.tutorials", label: "Featured tutorials", group: "Home" },
  { id: "home.shortcuts", label: "Quick actions", group: "Home" },
  { id: "home.grid", label: "Picture-box menu", group: "Home" },
  { id: "live.meet", label: "Live meeting", group: "Home" },
  { id: "drill.session", label: "Practice drills", group: "Learning" },
  { id: "comp.general", label: "State Competition", group: "Competitions" },
  { id: "comp.pro", label: "Interstate Pro", group: "Competitions" },
  { id: "comp.national", label: "National stage", group: "Competitions" },
  { id: "comp.spectator", label: "Spectator feed", group: "Competitions" },
  { id: "comp.invite", label: "Invite lobby", group: "Competitions" },
  { id: "assign.hub", label: "Submission hub", group: "Assignments" },
  { id: "assign.verify", label: "Verification feed", group: "Assignments" },
  { id: "assign.vote", label: "Teacher voting queue", group: "Assignments" },
  { id: "chat.rooms", label: "Math Room rooms", group: "Math Room" },
  { id: "chat.voice", label: "Group voice notes", group: "Math Room" },
  { id: "chat.calls", label: "Audio group calls", group: "Math Room" },
  { id: "chat.polls", label: "Group polls", group: "Math Room" },
  { id: "care.library", label: "Counselor film library", group: "Care" },
  { id: "care.live", label: "Live counseling request", group: "Care" },
  { id: "ads.book", label: "Call-to-book adverts", group: "Sponsorship" },
  { id: "ads.pay", label: "In-app advert payment", group: "Sponsorship" },
  { id: "ads.sponsor", label: "Sponsor us", group: "Sponsorship" },
  { id: "header.points", label: "Points counter", group: "Header" },
  { id: "header.coins", label: "Coins counter", group: "Header" },
  { id: "header.switcher", label: "Account switcher", group: "Header" },
  { id: "role.teacher", label: "Teacher studio", group: "Roles" },
  { id: "role.parent", label: "Parent desk", group: "Roles" },
  { id: "nav.parents", label: "Parents area", group: "Navigation" },
  { id: "nav.mentees", label: "Teachers / Mentees area", group: "Navigation" },
  { id: "nav.research", label: "Research area", group: "Navigation" },
  { id: "nav.formula", label: "Formula library", group: "Navigation" },
  { id: "assoc", label: "Associations", group: "Roles" },
  { id: "coins.desk", label: "Coin desk", group: "Desk" },
  { id: "directory", label: "People directory", group: "Desk" },
] as const;

export type FeatureId = (typeof FEATURES)[number]["id"];

export type Screen =
  | { name: "home" }
  | { name: "prayer-time" }
  | { name: "more" }
  | { name: "formula" }
  | { name: "knowledge-admin" }
  | { name: "difficult-assignment" }
  | { name: "live-private-tutorial" }
  | { name: "teacher-tutorials" }
  | { name: "practice" }
  | { name: "session" }
  | { name: "review"; sessionId: string }
  | { name: "video"; youtubeId: string; title: string; audioOverrideEnabled?: boolean; queue?: { youtubeId: string; title: string }[] }
  | { name: "competitions" }
  | { name: "comp"; kind: CompKind }
  | { name: "assignments" }
  | { name: "assignment"; id: string }
  | { name: "chat" }
  | { name: "room"; id: string }
  | { name: "call"; id: string }
  | { name: "counselor" }
  | { name: "sponsor" }
  | { name: "guide" }
  | { name: "admin" }
  | { name: "dmc" }
  | { name: "director-ai" }
  | { name: "story-studio" }
  | { name: "share-what-learned" }
  | { name: "staff-tasks" }
  | { name: "profile" }
  | { name: "coins" }
  | { name: "notifications" }
  | { name: "notification-detail"; id: string; source?: "announcement" | "security" }
  | { name: "directory" }
  | { name: "inspector"; userId: string }
  | { name: "associations" }
  | { name: "assoc"; id: string }
  | { name: "teacher" }
  | { name: "parent" }
  | { name: "parents" }
  | { name: "mentees" }
  | { name: "bank" }
  | { name: "lessons" }
  | { name: "favourites" }
  | { name: "live" }
  | { name: "research" }
  | { name: "progress" }
  | { name: "leaderboard" }
  | { name: "ttt" }
  | { name: "settings" }
  | { name: "bankdesk" }
  | { name: "staff" }
  | { name: "workflow" }
  | { name: "videos" };

export type CompKind = "general" | "pro" | "national" | "spectator" | "invite";

export type Person = {
  id: string;
  role: Role;
  subAdmin: SubAdmin | null;
  fullName: string;
  phone: string;
  email: string;
  gender: string;
  salutation?: "Mr" | "Miss" | "Mrs" | "";
  age: number;
  level: Level;
  academicTrack?: "Science" | "Commercial" | "Arts" | null;
  pinHash: string;
  photo: string;
  photoStage: "cache" | "assigned" | "drive" | "private";
  photoNote: string;
  points: number;
  coins: number;
  graduatedYear: number | null;
  wardId: string | null;
  createdAt: number;
  state?: string;
  country?: string;
};

export type StaffTag = "?" | "X" | "--" | "-" | "+" | "++";

export type Question = {
  id: string;
  level: Level;
  topic: string;
  prompt: string;
  options: string[];
  correct: Choice;
  explanation: string;
  youtubeId: string;
  /** Staff-only pieces. Learners never see code or tag. */
  topicAcronym?: string;
  subtopic?: string;
  subAcronym?: string;
  code?: string;
  tag?: StaffTag | "";
  notes?: string;
  /** Shown to learners, e.g. WAEC, NECO, NABTEB, JAMB. */
  examType?: string;
  year?: string;
  difficulty?: "easy" | "medium" | "hard";
  crossLevels?: Level[];
  /** Missing or live = usable. Drafts stay off practice until staff approve. */
  bankStatus?: "live" | "draft";
};

export type ScanBox = {
  id: string;
  examType: string;
  year: string;
  sourceQuestionNumber: string;
  sourcePart: string;
  prompt: string;
  options: string[];
  correct: Choice | "";
  writtenSolution: string;
  cloudQuestionId?: string;
  level: Level;
  crossLevels: Level[];
  difficulty: "easy" | "medium" | "hard" | null;
  topic: string;
  subtopic: string;
  kept: boolean;
  checked: boolean;
  status: "inbox" | "draft" | "pending_review" | "approved";
};
export type LessonSub = { id: string; name: string; acronym: string; introYoutube: string };
export type LessonTopic = { id: string; level: Level; name: string; acronym: string; subs: LessonSub[] };

export type Session = {
  id: string;
  userId: string;
  level: Level;
  mode: "drill" | CompKind;
  questionIds: string[];
  answers: Partial<Record<string, Choice>>;
  cursor: number;
  finished: boolean;
  startedAt: number;
  finishedAt: number | null;
  /** Wall-clock deadline for the current question. Survives leaving the screen. */
  deadlineAt: number;
  practiceOnly?: boolean;
};

export type CompRules = {
  entryCoins: number;
  reentryCoins: number;
  paperCount: number;
  seconds: number;
};

export type CompStanding = {
  userId: string;
  kind: "general" | "pro" | "national" | "invite";
  stage: number;
  fails: number;
  live: boolean;
  lastScore: number;
  lastTotal: number;
  state: string;
};

export type Attempt = {
  id: string;
  userId: string;
  questionId: string;
  correct: boolean;
  at: number;
  mode: string;
};

export type Assignment = {
  id: string;
  level: Level;
  title: string;
  prompt: string;
  due: string;
  archived?: boolean;
};

export type Submission = {
  id: string;
  assignmentId: string;
  userId: string;
  text: string;
  at: number;
  verdict: "pending" | "upheld" | "returned" | "expired";
  votes: { userId: string; pass: boolean }[];
  archived?: boolean;
  /** How the learner paid. Coin pots are what teachers can actually be paid from here. */
  pay?: "naira" | "coins" | "usd";
  /** Amount charged in that currency (naira, coins, or dollars). */
  charged?: number;
  voiceSeconds?: number;
  voiceCoins?: number;
  topic?: string;
  expiresAt?: number | null;
  solutions?: SolutionDraft[];
  paidOut?: boolean;
  /** Snap contained more than one question. Paid, but never solved and never refunded. */
  multiSnap?: boolean;
  namedTeacherId?: string;
};

export type SolutionDraft = {
  id: string;
  teacherId: string;
  text: string;
  at: number;
  teacherSaysCorrect: boolean;
  adminOk: boolean;
};

export type ClinicFees = {
  naira: number;
  coins: number;
  usd: number;
  voiceShort: number;
  voiceLong: number;
  taxPct: number;
};

export type ChatMessage = {
  id: string;
  roomId: string;
  userId: string;
  text: string;
  at: number;
  voice?: string;
  archived?: boolean;
  pinned?: boolean;
};

export type Poll = {
  id: string;
  roomId: string;
  question: string;
  options: string[];
  votes: Record<string, number>;
  by: string;
  at: number;
  archived?: boolean;
};

export type Film = { id: string; title: string; level: Level };

export type BannerSlide = {
  id: string;
  title: string;
  subtitle: string;
  youtubeId: string;
  seconds: number;
};

export type DriveVault = {
  id: string;
  label: string;
  folderId: string;
  uploadUrl: string;
  quotaMb: number;
  usedMb: number;
};

export type LedgerEntry = {
  id: string;
  userId: string;
  at: number;
  coins: number;
  points: number;
  note: string;
};

export type Notice = { id: string; at: number; text: string; kind: string; archived?: boolean };

export type AssocPost = { id: string; assocId: string; userId: string; text: string; at: number; archived?: boolean };

export type Advert = {
  id: string;
  sponsor: string;
  message: string;
  days: number;
  priority: number;
  status: "requested" | "scheduled" | "live" | "readjust";
  paidCoins: number;
  declineNote?: string;
  audience?: "teachers" | "students" | "parents" | "ts" | "sp" | "tp" | "all";
  /** Explicit per-advert staff sound override. Defaults off. */
  audioOverrideEnabled?: boolean;
};

export type VideoClip = {
  id: string;
  ownerId: string;
  title: string;
  status: "pending" | "approved" | "uploaded";
  votes: string[];
  voteCount?: number;
  uploadAsk?: string;
};

export type Suspension = {
  userId: string;
  until: number | null;
  note: string;
};

export type TeacherCompTimes = {
  state: string;
  interstate: string;
  national: string;
};

export type CounselingRequest = {
  id: string;
  userId: string;
  topic: string;
  when: string;
  at: number;
};

export type Pin = { id: string; label: string; screen: Screen };

export type CriticalAlert = { id: string; title: string; body: string } | null;

export type ResearchItem = {
  id: string;
  userId: string;
  title: string;
  questions: { prompt: string; options: string[] }[];
  status: "draft" | "pending" | "live" | "pended";
  pendHours: number;
  paid: boolean;
  at: number;
  audio?: string;
  caption?: string;
  shareTo?: Role[];
  shareVoice?: string;
};

export type BankVote = { managerId: string; pass: boolean };

export const TABS: { id: TabId; label: string; feature: FeatureId; root: Screen }[] = [
  { id: "home", label: "Home", feature: "nav.home", root: { name: "home" } },
  { id: "lessons", label: "Lessons", feature: "nav.lessons", root: { name: "lessons" } },
  { id: "favourites", label: "Favourites", feature: "nav.lessons", root: { name: "favourites" } },
  { id: "difficult", label: "Submit Difficult Assignment", feature: "nav.difficult", root: { name: "difficult-assignment" } },
  { id: "competitions", label: "Competition", feature: "nav.competitions", root: { name: "competitions" } },
  { id: "assignments", label: "Tasks", feature: "nav.assignments", root: { name: "assignments" } },
  { id: "chat", label: "Math Room", feature: "nav.chat", root: { name: "chat" } },
  { id: "counselor", label: "Customer Care", feature: "nav.counselor", root: { name: "counselor" } },
  { id: "sponsor", label: "Ads", feature: "nav.sponsor", root: { name: "sponsor" } },
  { id: "guide", label: "App Guide", feature: "nav.guide", root: { name: "guide" } },
  { id: "notifications", label: "Notifications", feature: "nav.notifications", root: { name: "notifications" } },
  { id: "progress", label: "Progress Report", feature: "nav.progress", root: { name: "progress" } },
  { id: "leaderboard", label: "Leaderboard", feature: "nav.leaderboard", root: { name: "leaderboard" } },
  { id: "ttt", label: "TTT", feature: "nav.ttt", root: { name: "ttt" } },
  { id: "parents", label: "Parents", feature: "nav.parents", root: { name: "parents" } },
  { id: "mentees", label: "Teachers / Mentees", feature: "nav.mentees", root: { name: "mentees" } },
  { id: "research", label: "Research", feature: "nav.research", root: { name: "research" } },
];

export const DEFAULT_MAIN_TABS: TabId[] = ["home", "lessons", "favourites", "competitions", "difficult", "progress", "leaderboard", "research", "counselor", "chat", "sponsor", "guide", "notifications", "ttt", "parents"];
export const DEFAULT_MORE_TABS: TabId[] = [];

export const DEFAULT_HIDDEN_TABS: TabId[] = [];
