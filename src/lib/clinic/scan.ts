export async function archiveQuestionScan(file: File, scanBatchId: string, questionIds: string[]) {
  if (!supabase) throw new Error("Sign in to archive the original scan.");
  const form = new FormData();
  form.append("action", "archive_question_scan");
  form.append("scan_batch_id", scanBatchId);
  form.append("question_ids", JSON.stringify(questionIds));
  form.append("file", file, file.name || "question-page.jpg");
  const { data, error } = await supabase.functions.invoke("clinic-drive-media", { body: form });
  if (error) {
    const context = error.context;
    if (context instanceof Response) {
      const payload = await context.clone().json().catch(() => null) as { error?: string } | null;
      if (payload?.error) throw new Error(payload.error);
    }
    throw new Error(error.message || "The original page could not be archived to Google Drive.");
  }
  if (data?.error) throw new Error(String(data.error));
  if (!data?.asset?.drive_file_id) throw new Error("Google Drive did not confirm the original scan archive.");
  return data.asset as { id: string; file_name: string; drive_file_id: string };
}

import { supabase } from "@/lib/auth/supabase-client";
import type { SplitQuestion } from "./split-page";

export async function detectQuestions(input: { data: { image: string } }): Promise<{ questions: SplitQuestion[] }> {
  if (!supabase) throw new Error("Secure sign-in is not configured.");
  const { data, error } = await supabase.functions.invoke("scan-exam-page", {
    body: { image: input.data.image },
  });
  if (error) {
    const context = error.context;
    if (context instanceof Response) {
      const payload = await context.clone().json().catch(() => null) as { error?: string } | null;
      if (payload?.error) throw new Error(payload.error);
    }
    throw new Error(error.message || "The page reader could not finish. Try again once.");
  }
  const result = data as { questions?: SplitQuestion[]; error?: string } | null;
  if (!result || result.error) throw new Error(result?.error || "The page reader returned an invalid result.");
  if (!Array.isArray(result.questions)) throw new Error("The page reader returned an invalid question list.");
  return { questions: result.questions };
}
