/**
 * Server-side Supabase Auth token verification.
 *
 * Calls Supabase Auth's authoritative /user endpoint instead of decoding a JWT
 * without verification. This module is deliberately isolated until the browser
 * client and protected routes complete their coordinated cutover.
 */
export type SupabaseVerifiedUser = {
  id: string;
  email: string | null;
};

export type SupabaseAuthConfig = {
  url: string;
  publishableKey: string;
};

type Fetcher = typeof fetch;

function normalizedAuthUrl(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
    throw new Error("Supabase URL must use HTTPS.");
  }
  return `${url.origin}/auth/v1/user`;
}

/**
 * Validate an access token with Supabase Auth and return only its trusted
 * identity fields. Missing configuration or an invalid token returns null;
 * network/server failures throw so callers can fail closed.
 */
export async function verifySupabaseAccessToken(
  accessToken: string | undefined,
  config: SupabaseAuthConfig = {
    url: process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "",
    publishableKey:
      process.env.SUPABASE_PUBLISHABLE_KEY ??
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
      "",
  },
  fetcher: Fetcher = fetch,
): Promise<SupabaseVerifiedUser | null> {
  const token = accessToken?.trim();
  if (!token || !config.url.trim() || !config.publishableKey.trim()) return null;

  const response = await fetcher(normalizedAuthUrl(config.url), {
    method: "GET",
    headers: {
      apikey: config.publishableKey,
      authorization: `Bearer ${token}`,
      accept: "application/json",
    },
  });

  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) {
    throw new Error(`Supabase Auth verification failed (HTTP ${response.status}).`);
  }

  const payload: unknown = await response.json();
  if (!payload || typeof payload !== "object") {
    throw new Error("Supabase Auth returned an invalid user response.");
  }

  const user = payload as { id?: unknown; email?: unknown };
  if (
    typeof user.id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(user.id)
  ) {
    throw new Error("Supabase Auth response did not contain a valid user ID.");
  }

  return {
    id: user.id,
    email: typeof user.email === "string" ? user.email : null,
  };
}
