import { supabase } from "@/lib/auth/supabase-client";

export type CoinLedgerEntry = {
  id: string; coin_delta: number; balance_after: number; event_type: string;
  source_type: string | null; source_id: string | null; created_at: string;
};
export type CoinWalletSnapshot = { coin_balance: number };
export type SolutionPurchaseResult = {
  ok: true; already_owned: boolean; grant_id: string; coin_balance: number; coin_cost: number;
};

function unavailableMessage() {
  return "Secure coin services are not configured. No coins have been deducted.";
}
export async function purchaseServerSolutionAccess(input: {
  questionId: string; accessKind: "written" | "video"; videoSolutionId?: string; idempotencyKey: string;
}): Promise<SolutionPurchaseResult> {
  if (!supabase) throw new Error(unavailableMessage());
  if (!input.questionId || input.idempotencyKey.trim().length < 8) throw new Error("The question or purchase reference is invalid.");
  if ((input.accessKind === "written" && input.videoSolutionId) || (input.accessKind === "video" && !input.videoSolutionId)) {
    throw new Error("The selected solution is invalid.");
  }
  const { data, error } = await supabase.functions.invoke("solution-access", {
    body: { question_id: input.questionId, access_kind: input.accessKind,
      video_solution_id: input.videoSolutionId ?? null, idempotency_key: input.idempotencyKey },
  });
  if (error) throw new Error(error.message || "The solution purchase could not be completed.");
  if (data?.ok !== true || typeof data.grant_id !== "string" ||
      !Number.isSafeInteger(data.coin_balance) || !Number.isSafeInteger(data.coin_cost)) {
    throw new Error("The server returned an invalid purchase result.");
  }
  return data as SolutionPurchaseResult;
}
