import { supabase } from "@/lib/auth/supabase-client";

export type ClinicWorkflowResult<T = Record<string, unknown>> = { ok: true } & T;

async function invokeClinicWorkflow<T extends Record<string, unknown> = Record<string, unknown>>(
  action: string,
  payload: Record<string, unknown> = {},
): Promise<ClinicWorkflowResult<T>> {
  if (!supabase) throw new Error("Secure Mathematics Clinic workflows require an authenticated Supabase session.");
  const { data, error } = await supabase.functions.invoke("clinic-workflows", {
    body: { action, ...payload },
  });
  if (error) throw new Error(error.message || "The requested Clinic workflow could not be completed.");
  if (data?.ok !== true) throw new Error(typeof data?.error === "string" ? data.error : "The Clinic workflow returned an invalid response.");
  return data as ClinicWorkflowResult<T>;
}

export const createCompetition = (input: {
  title: string;
  tier: "state" | "interstate_pro" | "national" | "local" | "teacher";
  competition_scope?: "public" | "private" | "branch" | "state";
  host_branch_id?: string;
  state_code?: string;
  timezone?: string;
  scheduled_start?: string;
  settings?: Record<string, unknown>;
  stages: Array<{
    title: string;
    scheduled_start?: string;
    duration_minutes?: number;
    qualification_percent?: number;
    qualification_limit?: number;
    scoring_rules?: Record<string, unknown>;
  }>;
}) => invokeClinicWorkflow<{ competition: Record<string, unknown>; stages: Record<string, unknown>[] }>("competition_create", input);

export const transitionCompetitionStage = (input: {
  competition_id: string;
  stage_id: string;
  status: "scheduled" | "active" | "paused" | "completed" | "cancelled";
  reason?: string;
}) => invokeClinicWorkflow<{ stage: Record<string, unknown> }>("competition_transition", input);

export const submitCompetitionScore = (input: {
  entry_id: string;
  criterion: string;
  score: number;
  maximum_score: number;
  comments?: string;
}) => invokeClinicWorkflow<{ score: Record<string, unknown>; total: number }>("competition_score", input);

export const publishCompetitionQualification = (stage_id: string, reason = "") =>
  invokeClinicWorkflow<{ entries_ranked: number; qualified: number; eliminated: number }>("competition_qualify", { stage_id, reason });

export const updatePracticeSettings = (input: {
  enabled?: boolean;
  coin_cost?: number;
  question_count?: number;
  daily_limit?: number | null;
}) => invokeClinicWorkflow<{ settings: Record<string, unknown> }>("practice_settings", input);

export const applyAsTeacher = (input: {
  display_name: string;
  qualification?: string;
  subjects?: string[];
  biography?: string;
}) => invokeClinicWorkflow<{ profile: Record<string, unknown> }>("teacher_profile", input);

export const reviewTeacher = (teacher_user_id: string, status: "approved" | "rejected" | "suspended") =>
  invokeClinicWorkflow<{ profile: Record<string, unknown> }>("teacher_review", { teacher_user_id, status });

export const reviewAssignmentSubmission = (input: {
  submission_id: string;
  score: number;
  feedback?: string;
}) => invokeClinicWorkflow<{ submission: Record<string, unknown> }>("assignment_review", input);

export const queueClinicNotifications = (input: {
  user_ids: string[];
  title: string;
  message?: string;
  category?: string;
  payload?: Record<string, unknown>;
  scheduled_for?: string;
}) => invokeClinicWorkflow<{ queued: number }>("notification_send", input);

export const broadcastClinicNotification = (input: {
  audience_roles: Array<"student" | "teacher" | "parent">;
  academic_levels: number[];
  title: string;
  message: string;
  category?: "general" | "competition" | "ttt" | "assignments" | "family" | "teacher" | "multiplication" | "learning" | "research" | "other";
  is_important?: boolean;
  scheduled_for?: string;
}) => invokeClinicWorkflow<{ queued: number; scheduled_for: string; push_ready: boolean }>("notification_broadcast", input);

export const createClinicInvite = (input: { email?: string; phone?: string; reward_coins?: number }) =>
  invokeClinicWorkflow<{ invite: Record<string, unknown> }>("invite_create", input);

export const suspendClinicAccount = (target_user_id: string, reason: string, expires_at?: string) =>
  invokeClinicWorkflow<{ suspension: Record<string, unknown> }>("account_suspend", { target_user_id, reason, expires_at });

export const restoreClinicAccount = (target_user_id: string) =>
  invokeClinicWorkflow<{ suspension: Record<string, unknown> }>("account_restore", { target_user_id });

export const postFinanceLedgerEntry = (input: {
  owner_user_id?: string;
  entry_type: "credit" | "debit" | "tax" | "commission" | "payout" | "refund" | "adjustment";
  category: string;
  amount_minor: number;
  currency?: string;
  reference: string;
  related_user_id?: string;
  metadata?: Record<string, unknown>;
}) => invokeClinicWorkflow<{ entry: Record<string, unknown> }>("ledger_post", input);

export const createClinicConversation = (input: {
  type?: "direct" | "group" | "support" | "class";
  title?: string;
  member_user_ids?: string[];
}) => invokeClinicWorkflow<{ conversation: Record<string, unknown>; member_count: number }>("conversation_create", input);

export const sendClinicMessage = (conversation_id: string, message: string) =>
  invokeClinicWorkflow<{ message: Record<string, unknown> }>("message_send", { conversation_id, message });

export const requestParentCoins = (coins: number, note = "") =>
  invokeClinicWorkflow<{ request_id: string; status: string }>("parent_coin_request", { coins, note });


export const listCompetitions = () => invokeClinicWorkflow<{ competitions: Array<Record<string, unknown>> }>("competition_list");
export const reenterStateCompetition = (competition_id: string) => invokeClinicWorkflow<{ entry_id: string; stage_id: string; configured_fee: number; charged: boolean }>("competition_reenter_state", { competition_id });
export const scheduleCompetitionStage = (input: { stage_id: string; scheduled_start: string; duration_minutes?: number; reason?: string }) =>
  invokeClinicWorkflow<{ stage: Record<string, unknown> }>("competition_schedule", input);
export const readPracticeSettings = () => invokeClinicWorkflow<{ settings: Record<string, unknown> }>("practice_settings_read");
export const createTeacherAssignment = (input: { title: string; instructions: string; level: 1 | 2 | 3; due_at?: string; publish?: boolean }) =>
  invokeClinicWorkflow<{ assignment: Record<string, unknown> }>("assignment_create", input);
export const listTeacherAssignments = () => invokeClinicWorkflow<{ assignments: Array<Record<string, unknown>> }>("assignment_list");
export const submitTeacherAssignment = (assignment_id: string, answer: string) =>
  invokeClinicWorkflow<{ submission: Record<string, unknown> }>("assignment_submit", { assignment_id, answer });
export const listAssignmentSubmissions = (assignment_id: string) =>
  invokeClinicWorkflow<{ submissions: Array<Record<string, unknown>> }>("assignment_submissions", { assignment_id });
export const listClinicNotifications = () => invokeClinicWorkflow<{ notifications: Array<Record<string, unknown>> }>("notifications_list");
export const markClinicNotificationRead = (notification_id: string) =>
  invokeClinicWorkflow<{ notification: Record<string, unknown> }>("notification_read", { notification_id });
export const manageClinicNotifications = (action: "read" | "delete", notification_ids: string[]) =>
  invokeClinicWorkflow<{ updated?: number; deleted?: number }>(
    action === "read" ? "notifications_bulk_read" : "notifications_bulk_delete",
    { notification_ids },
  );
export const listClinicConversations = () => invokeClinicWorkflow<{ conversations: Array<Record<string, unknown>> }>("conversations_list");
export const listClinicMessages = (conversation_id: string) =>
  invokeClinicWorkflow<{ messages: Array<Record<string, unknown>> }>("messages_list", { conversation_id });
export const listClinicLeaderboard = (board_key = "competition", period_key = "all-time") =>
  invokeClinicWorkflow<{ leaderboard: Array<Record<string, unknown>> }>("leaderboard_list", { board_key, period_key });
export const refreshClinicLeaderboard = (board_key = "competition", period_key = "all-time") =>
  invokeClinicWorkflow<{ ranked: number }>("leaderboard_refresh", { board_key, period_key });
export const listClinicInvites = () => invokeClinicWorkflow<{ invites: Array<Record<string, unknown>> }>("invite_list");
export const acceptClinicInvite = (invite_code: string) =>
  invokeClinicWorkflow<{ invite: Record<string, unknown> }>("invite_accept", { invite_code });
export const listClinicFinance = () => invokeClinicWorkflow<{ entries: Array<Record<string, unknown>> }>("finance_list");
export const listClinicSuspensions = (target_user_id?: string) =>
  invokeClinicWorkflow<{ suspensions: Array<Record<string, unknown>> }>("suspensions_list", { target_user_id });


export const registerForCompetition = (competition_id: string) =>
  invokeClinicWorkflow<{ entry: Record<string, unknown> }>("competition_register", { competition_id });

export const createLocalCompetition = (input: {
  title?: string;
  mode: "normal" | "countdown";
  question_count: number;
  topic_names: string[];
  level: 1 | 2 | 3;
  difficulty: "easy" | "medium" | "hard" | "mixed";
  duration_minutes?: number;
}) => invokeClinicWorkflow<{
  competition: Record<string, unknown>; stage: Record<string, unknown>;
  configured_fee: number; charged: boolean;
}>("local_competition_create", input);
export const inviteFriendToLocalCompetition = (competition_id: string, contact: string) =>
  invokeClinicWorkflow<{ invite: Record<string, unknown>; friend: { clinic_id: string; full_name: string } }>("local_competition_invite", { competition_id, contact });
export const acceptLocalCompetitionLinkInvite = (competition_id: string) =>
  invokeClinicWorkflow<{ invite: Record<string, unknown>; competition: { id: string; title: string } }>("local_competition_invite_accept_link", { competition_id });
export const listLocalCompetitionInvitations = () =>
  invokeClinicWorkflow<{ invitations: Array<Record<string, unknown>>; hosted_competitions: Array<Record<string, unknown>>; recent_opponents: Array<{user_id:string;clinic_id:string;full_name:string}> }>("local_competition_invites_list");
export const respondToLocalCompetitionInvitation = (invite_id: string, response: "accepted" | "declined") =>
  invokeClinicWorkflow<{ invite: Record<string, unknown> }>("local_competition_invite_respond", { invite_id, response });
export const startLocalCompetitionPaper = (competition_id: string) =>
  invokeClinicWorkflow<{ attempt: { id: string; started_at: string; deadline_at: string | null; status?: string; total: number; score: number; responses: Record<string,string> }; questions: Array<Record<string, unknown>> }>("local_competition_paper_start", { competition_id });
export const answerLocalCompetitionQuestion = (attempt_id: string, question_id: string, choice: "A"|"B"|"C"|"D"|"E") =>
  invokeClinicWorkflow<{ duplicate: boolean; is_correct: boolean; score: number; completed: boolean }>("local_competition_paper_answer", { attempt_id, question_id, choice });
export const recordLocalCompetitionFocusEvent = (attempt_id: string, event_type: "app_hidden" | "app_resumed") =>
  invokeClinicWorkflow<{ disqualified: boolean }>("local_competition_focus_event", { attempt_id, event_type });
export const listLocalCompetitionResults = (competition_id: string) =>
  invokeClinicWorkflow<{ leaderboard: Array<Record<string, unknown>> }>("local_competition_results", { competition_id });

export const reconcileTeacherPayout = (input: {
  teacher_user_id: string;
  gross_amount_minor: number;
  teacher_percent: number;
  reference: string;
}) => invokeClinicWorkflow<{ reconciliation: {
  ok: boolean; duplicate: boolean; gross_amount_minor: number; teacher_gross_minor: number;
  tax_minor: number; payout_minor: number; commission_minor: number;
} }>("teacher_payout_reconcile", input);
