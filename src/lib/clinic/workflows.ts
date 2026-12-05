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
  tier: "state" | "interstate_pro" | "national";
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

export const createClinicInvite = (input: { email?: string; phone?: string }) =>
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
