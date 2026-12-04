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
