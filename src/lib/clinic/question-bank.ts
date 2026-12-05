import { supabase } from "@/lib/auth/supabase-client";

export type CloudQuestion = {
  id: string;
  question_code: string | null;
  level: 1 | 2 | 3;
  topic: string;
  subtopic: string | null;
  method: string | null;
  tags: string[];
  parent_question_id: string | null;
  prompt: string;
  options: string[];
  exam_type: string | null;
  exam_year: string | null;
  difficulty: "easy" | "medium" | "hard" | null;
  source_kind: "manual" | "single_scan" | "multi_scan" | "import";
  status: "draft" | "pending_review" | "approved" | "rejected" | "archived";
  correct_answer: "A" | "B" | "C" | "D" | "E" | null;
  review_note: string | null;
  created_at: string;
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

export async function createCloudQuestion(input: {
  level: 1|2|3; topic: string; subtopic?: string; method?: string; tags?: string[];
  prompt: string; options: string[]; correct_answer: "A"|"B"|"C"|"D"|"E";
  exam_type?: string; exam_year?: string;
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
  level: 1|2|3; topic: string; subtopic?: string; method?: string; tags?: string[];
  prompt: string; options: string[]; correct_answer: "A"|"B"|"C"|"D"|"E";
  exam_type?: string; exam_year?: string; difficulty?: "easy"|"medium"|"hard";
}) {
  return callQuestionBank<{ ok: true }>({ action: "update_question", question_id, question });
}

export async function reviseCloudQuestion(question_id: string, question: Partial<{
  level: 1|2|3; topic: string; subtopic: string; method: string; tags: string[];
  prompt: string; options: string[]; correct_answer: "A"|"B"|"C"|"D"|"E";
  exam_type: string; exam_year: string; difficulty: "easy"|"medium"|"hard";
}> = {}) {
  return callQuestionBank<{ ok: true; question: { id: string; question_code: string; status: string; parent_question_id: string } }>(
    { action: "revise_question", question_id, question },
  );
}
