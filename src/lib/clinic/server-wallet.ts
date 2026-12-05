import { supabase } from "@/lib/auth/supabase-client";

export type CoinLedgerEntry = {
  id: string; coin_delta: number; balance_after: number; event_type: string;
  source_type: string | null; source_id: string | null; created_at: string;
};
export type CoinWalletSnapshot = { coin_balance: number };
export type SolutionPurchaseResult = {
  ok: true; already_owned: boolean; grant_id: string; coin_balance: number; coin_cost: number;
};
export type CoinTopupResult = {
  ok: true; reference: string; authorization_url: string;
  amount_kobo: number; coins: number; friday_promo?: boolean; reused?: boolean;
};
function unavailableMessage() {
  return "Secure coin services are not configured. No coins have been deducted.";
}
export async function getServerCoinBalance(): Promise<CoinWalletSnapshot> {
  if (!supabase) throw new Error(unavailableMessage());
  const { data, error } = await supabase.functions.invoke("coin-wallet", { body: { action: "get_balance" } });
  if (error) throw new Error(error.message || "Coin balance could not be loaded.");
  const balance = Number(data?.coin_balance);
  if (!Number.isSafeInteger(balance) || balance < 0) throw new Error("The server returned an invalid coin balance.");
  return { coin_balance: balance };
}
export async function getServerCoinHistory(limit = 50): Promise<CoinLedgerEntry[]> {
  if (!supabase) throw new Error(unavailableMessage());
  const safeLimit = Number.isInteger(limit) ? Math.max(1, Math.min(limit, 100)) : 50;
  const { data, error } = await supabase.functions.invoke("coin-wallet", { body: { action: "get_history", limit: safeLimit } });
  if (error) throw new Error(error.message || "Coin history could not be loaded.");
  if (!Array.isArray(data?.entries)) throw new Error("The server returned an invalid coin history.");
  return data.entries as CoinLedgerEntry[];
}
export async function initializeCoinTopup(packageId: "small" | "large", requestId = crypto.randomUUID()): Promise<CoinTopupResult> {
  if (!supabase) throw new Error(unavailableMessage());
  const { data, error } = await supabase.functions.invoke("paystack-initialize", {
    body: { package: packageId, request_id: requestId },
  });
  if (error) throw new Error(error.message || "Paystack checkout could not be initialized.");
  if (data?.ok !== true || typeof data.authorization_url !== "string" ||
      typeof data.reference !== "string" || !Number.isSafeInteger(data.amount_kobo) ||
      !Number.isSafeInteger(data.coins)) {
    throw new Error(data?.error || "The payment service returned an invalid checkout.");
  }
  return data as CoinTopupResult;
}
export async function startCoinTopup(packageId: "small" | "large") {
  const checkout = await initializeCoinTopup(packageId);
  window.location.assign(checkout.authorization_url);
  return checkout;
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
