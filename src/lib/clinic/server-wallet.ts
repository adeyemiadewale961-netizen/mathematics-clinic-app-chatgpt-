import { supabase } from "@/lib/auth/supabase-client";

export type CoinLedgerEntry = {
  id: string;
  coin_delta: number;
  balance_after: number;
  event_type: string;
  source_type: string | null;
  source_id: string | null;
  created_at: string;
};

export type CoinWalletSnapshot = {
  coin_balance: number;
};

export type SolutionPurchaseResult = {
  ok: true;
  already_owned: boolean;
  grant_id: string;
  coin_balance: number;
  coin_cost: number;
};

function unavailableMessage() {
  return "Secure coin services are not configured. No coins have been deducted.";
}

/**
 * Read the authenticated user's authoritative Supabase wallet.
 * This intentionally never falls back to the browser's locally persisted coin count.
 */
export async function getServerCoinBalance(): Promise<CoinWalletSnapshot> {
  if (!supabase) throw new Error(unavailableMessage());
  const { data, error } = await supabase.functions.invoke("coin-wallet", {
    body: { action: "get_balance" },
  });
  if (error) throw new Error(error.message || "Coin balance could not be loaded.");
  const balance = Number(data?.coin_balance);
  if (!Number.isSafeInteger(balance) || balance < 0) {
    throw new Error("The server returned an invalid coin balance.");
  }
  return { coin_balance: balance };
}

/** Read the signed-in user's server-owned, append-only coin history. */
export async function getServerCoinHistory(limit = 50): Promise<CoinLedgerEntry[]> {
  if (!supabase) throw new Error(unavailableMessage());
  const safeLimit = Number.isInteger(limit) ? Math.max(1, Math.min(limit, 100)) : 50;
  const { data, error } = await supabase.functions.invoke("coin-wallet", {
    body: { action: "get_history", limit: safeLimit },
  });
  if (error) throw new Error(error.message || "Coin history could not be loaded.");
  if (!Array.isArray(data?.entries)) throw new Error("The server returned an invalid coin history.");
  return data.entries as CoinLedgerEntry[];
}

/**
 * Purchase solution access through the trusted Edge Function.
 * The server derives the user from the Supabase session and chooses the price.
 * Never send a coin amount or user ID from the browser.
 */
export async function purchaseServerSolutionAccess(input: {
  questionId: string;
  accessKind: "written" | "video";
  videoSolutionId?: string;
  idempotencyKey: string;
}): Promise<SolutionPurchaseResult> {
  if (!supabase) throw new Error(unavailableMessage());
  if (!input.questionId || input.idempotencyKey.trim().length < 8) {
    throw new Error("The question or purchase reference is invalid.");
  }
  if (
    (input.accessKind === "written" && input.videoSolutionId) ||
    (input.accessKind === "video" && !input.videoSolutionId)
  ) {
    throw new Error("The selected solution is invalid.");
  }

  const { data, error } = await supabase.functions.invoke("solution-access", {
    body: {
      question_id: input.questionId,
      access_kind: input.accessKind,
      video_solution_id: input.videoSolutionId ?? null,
      idempotency_key: input.idempotencyKey,
    },
  });
  if (error) throw new Error(error.message || "The solution purchase could not be completed.");
  if (
    data?.ok !== true ||
    typeof data.grant_id !== "string" ||
    !Number.isSafeInteger(data.coin_balance) ||
    !Number.isSafeInteger(data.coin_cost)
  ) {
    throw new Error("The server returned an invalid purchase result.");
  }
  return data as SolutionPurchaseResult;
}
