import { getRequest } from "@tanstack/react-start/server";
import { verifySupabaseAccessToken } from "./supabase-verify.server";

/** Supabase Auth is the only supported identity provider after cutover. */
const supabaseUrl =
  process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "";
const supabasePublishableKey =
  process.env.SUPABASE_PUBLISHABLE_KEY ??
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
  "";

export const authConfigured = Boolean(
  supabaseUrl.trim() && supabasePublishableKey.trim(),
);
const databaseConfigured = Boolean(process.env.DATABASE_URL?.trim());

if (databaseConfigured && !authConfigured) {
  console.error(
    "[auth] DATABASE_URL is set but Supabase Auth is not configured; " +
      "requireUserId() will reject requests rather than share a dev user.",
  );
}

export const DEV_USER_ID = "dev-user";

export class UnauthorizedError extends Error {
  readonly status = 401;
  constructor() {
    super("Unauthorized");
    this.name = "UnauthorizedError";
  }
}

export type VerifiedUser = { id: string; email: string | null };

export async function getSessionUser(
  bearerToken?: string,
): Promise<VerifiedUser | null> {
  if (!authConfigured) return null;
  const request = getRequest();
  if (!request) return null;

  const authorization = bearerToken
    ? `Bearer ${bearerToken}`
    : request.headers.get("authorization") ?? undefined;
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return null;

  return verifySupabaseAccessToken(token, {
    url: supabaseUrl,
    publishableKey: supabasePublishableKey,
  });
}

export async function requireUserId(bearerToken?: string): Promise<string> {
  if (!authConfigured) {
    if (databaseConfigured) {
      throw new Error(
        "Supabase Auth is not configured but DATABASE_URL is set — " +
          "refusing to fall back to the shared dev user.",
      );
    }
    return DEV_USER_ID;
  }

  const user = await getSessionUser(bearerToken);
  if (!user) throw new UnauthorizedError();
  return user.id;
}
