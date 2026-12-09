import { supabase } from "@/lib/auth/supabase-client";

export type CloudVideoSolution = {
  id: string;
  title: string;
  video_url: string;
  coin_cost: number;
  is_available: boolean;
};

export type CloudQuestion = {
  id: string;
  question_code: string | null;
  level: 1 | 2 | 3;
  additional_levels: number[];
  additional_topics: string[];
  topic: string;
  subtopic: string | null;
  method: string | null;
  tags: string[];
  parent_question_id: string | null;
  prompt: string;
  options: string[];
  exam_type: string | null;
  exam_year: string | null;
  source_question_number: string | null;
  source_part: string | null;
  difficulty: "easy" | "medium" | "hard" | null;
  source_kind: "manual" | "single_scan" | "multi_scan" | "import";
  status: "draft" | "pending_review" | "approved" | "rejected" | "archived";
  correct_answer: "A" | "B" | "C" | "D" | "E" | null;
  review_note: string | null;
  created_by: string;
  created_at: string;
  written_solution: string | null;
  solution_status: "draft" | "pending_review" | "approved" | "rejected" | null;
  solution_review_note: string | null;
  video_solutions: CloudVideoSolution[];
};

export type QuestionBankSettings = {
  written_solutions_released: boolean;
  written_solution_coin_cost: number | null;
  coin_charges_enabled: boolean;
  is_director: boolean;
};

async function callQuestionBank<T>(body: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error("Sign in to an authorised Mathematics Clinic staff account to use the secure Question Bank.");
  const { data, error } = await supabase.functions.invoke("question-bank", { body });
  if (error) throw new Error(error.message || "Question Bank request failed.");
  if (data?.error) throw new Error(String(data.error));
  return data as T;
}

export async function listCloudQuestions(filters: {
  level?: 1|2|3; status?: CloudQuestion["status"]; code?: string; topic?: string; tag?: string;
} = {}) {
  const data = await callQuestionBank<{ ok: true; questions: CloudQuestion[] }>({ action: "list_questions", ...filters });
  if (!Array.isArray(data.questions)) throw new Error("The Question Bank returned an invalid list.");
  return data.questions;
}

export async function getQuestionBankSettings() {
  return callQuestionBank<{ ok: true; settings: Omit<QuestionBankSettings, "is_director"|"coin_charges_enabled">; coin_charges_enabled: boolean; is_director: boolean }>({ action: "get_settings" });
}

export async function createCloudQuestion(input: {
  level: 1|2|3; additional_levels?: number[]; additional_topics?: string[]; topic: string; subtopic?: string; method?: string; tags?: string[];
  prompt: string; options: string[]; correct_answer?: "A"|"B"|"C"|"D"|"E";
  exam_type?: string; exam_year?: string; source_question_number?: string; source_part?: string;
  difficulty?: "easy"|"medium"|"hard"; source_kind?: "manual"|"single_scan"|"multi_scan"|"import";
}) {
  return callQuestionBank<{ ok: true; question: { id: string; status: string } }>({ action: "create_question", question: input });
}

export async function submitCloudQuestion(question_id: string) {
  return callQuestionBank<{ ok: true; status: string }>({ action: "submit_question", question_id });
}

export async function reviewCloudQuestion(question_id: string, decision: "approved"|"rejected", note = "") {
  return callQuestionBank<{ ok: true; status: string }>({ action: "review_question", question_id, decision, note });
}

export async function updateCloudQuestion(question_id: string, question: {
  level: 1|2|3; additional_levels?: number[]; additional_topics?: string[]; topic: string; subtopic?: string; method?: string; tags?: string[];
  prompt: string; options: string[]; correct_answer?: "A"|"B"|"C"|"D"|"E";
  exam_type?: string; exam_year?: string; source_question_number?: string; source_part?: string; difficulty?: "easy"|"medium"|"hard"; source_kind?: "manual"|"single_scan"|"multi_scan"|"import";
}) {
  return callQuestionBank<{ ok: true }>({ action: "update_question", question_id, question });
}

export async function reviseCloudQuestion(question_id: string, question: Partial<{
  level: 1|2|3; additional_levels: number[]; additional_topics: string[]; topic: string; subtopic: string; method: string; tags: string[];
  prompt: string; options: string[]; correct_answer: "A"|"B"|"C"|"D"|"E";
  exam_type: string; exam_year: string; source_question_number: string; source_part: string; difficulty: "easy"|"medium"|"hard";
}> = {}) {
  return callQuestionBank<{ ok: true; question: { id: string; question_code: string; status: string; parent_question_id: string } }>(
    { action: "revise_question", question_id, question },
  );
}

export async function saveCloudWrittenSolution(question_id: string, written_solution: string) {
  return callQuestionBank<{ ok: true; solution: { id: string; status: string } }>({
    action: "save_written_solution", question_id, written_solution,
  });
}

export async function submitCloudWrittenSolution(question_id: string) {
  return callQuestionBank<{ ok: true; status: string }>({ action: "submit_written_solution", question_id });
}

export async function reviewCloudWrittenSolution(question_id: string, decision: "approved"|"rejected", note = "") {
  return callQuestionBank<{ ok: true; status: string }>({ action: "review_written_solution", question_id, decision, note });
}

export async function saveCloudVideoSolution(question_id: string, input: {
  video_solution_id?: string; title: string; video_url: string; coin_cost: number; is_available: boolean;
}) {
  return callQuestionBank<{ ok: true; video_solution: CloudVideoSolution }>({
    action: "save_video_solution", question_id, ...input,
  });
}

export async function setWrittenSolutionRelease(enabled: boolean) {
  return callQuestionBank<{ ok: true; written_solutions_released: boolean }>({ action: "set_written_release", enabled });
}

export async function setWrittenSolutionPrice(coin_cost: number) {
  return callQuestionBank<{ ok: true; settings: QuestionBankSettings }>({ action: "set_written_price", coin_cost });
}

export type SolutionPurchaseReceipt = {
  ok: true;
  already_owned: boolean;
  coin_balance: number;
  coin_cost: number;
};

export async function purchaseCloudSolution(input: {
  question_id: string; access_kind: "written"|"video"; video_solution_id?: string;
}) {
  if (!supabase) throw new Error("Sign in to buy solution access.");
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID() : String(Date.now()) + "-" + Math.random().toString(36).slice(2);
  const { data, error } = await supabase.functions.invoke("solution-access", {
    body: {
      question_id: input.question_id,
      access_kind: input.access_kind,
      ...(input.video_solution_id ? { video_solution_id: input.video_solution_id } : {}),
      idempotency_key: "solution-" + random,
    },
  });
  if (error) throw new Error(error.message || "Solution purchase could not be completed.");
  if (data?.error) throw new Error(String(data.error));
  if (data?.ok !== true || !Number.isInteger(data.coin_balance)) throw new Error("The solution service returned an invalid receipt.");
  return data as SolutionPurchaseReceipt;
}

export async function loadPurchasedWrittenSolution(question_id: string) {
  if (!supabase) throw new Error("Secure solution access is unavailable.");
  const { data, error } = await supabase.from("mc_question_solutions")
    .select("written_solution").eq("question_id", question_id).maybeSingle();
  if (error) throw new Error(error.message || "Written solution could not be loaded.");
  if (!data?.written_solution) throw new Error("Written solution access is not available for this question.");
  return data.written_solution as string;
}

export async function loadPurchasedVideoSolution(video_solution_id: string) {
  if (!supabase) throw new Error("Secure solution access is unavailable.");
  const { data, error } = await supabase.from("mc_video_solutions")
    .select("id,title,video_url").eq("id", video_solution_id).maybeSingle();
  if (error) throw new Error(error.message || "Video solution could not be loaded.");
  if (!data?.video_url) throw new Error("Video solution access is not available.");
  return data as { id: string; title: string; video_url: string };
}
