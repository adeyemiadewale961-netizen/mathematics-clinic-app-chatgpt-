import { createClient, type Provider } from "@supabase/supabase-js";

const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL?.trim() ?? "";
const supabasePublishableKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";

export const supabaseAuthConfigured = Boolean(
  supabaseUrl && supabasePublishableKey,
);

/**
 * Browser Supabase client. The publishable key is designed for client use;
 * authorization is enforced by Supabase Auth and database RLS, never by this key.
 */
export const supabase = supabaseAuthConfigured
  ? createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: "pkce",
        persistSession: true,
      },
    })
  : null;

const allowedProviders = new Set<Provider>(["google", "twitter"]);

export async function getAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session?.access_token ?? null;
}

export async function signIn(
  providerId: string,
  opts: { callbackURL?: string; errorCallbackURL?: string } = {},
): Promise<void> {
  if (!supabase) {
    throw new Error("Supabase sign-in is not configured for this app.");
  }
  if (!allowedProviders.has(providerId as Provider)) {
    throw new Error("This sign-in provider is not supported.");
  }

  const callbackURL = new URL(
    opts.callbackURL ?? "/",
    window.location.origin,
  );
  if (callbackURL.origin !== window.location.origin) {
    throw new Error("Sign-in callback must stay on this app's origin.");
  }

  const { error } = await supabase.auth.signInWithOAuth({
    provider: providerId as Provider,
    options: { redirectTo: callbackURL.toString() },
  });
  if (error) throw error;
}

export async function signOut(redirectTo = "/"): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;

  const destination = new URL(redirectTo, window.location.origin);
  if (destination.origin !== window.location.origin) {
    throw new Error("Sign-out redirect must stay on this app's origin.");
  }
  window.location.assign(destination.toString());
}

/** Supabase providers used by the sign-in screen. */
export const GROK_PROVIDERS = [
  { providerId: "google", label: "Google" },
  { providerId: "twitter", label: "X" },
] as const;

/** Auth UI is enabled only when Supabase Auth is configured and not disabled. */
export const authEnabled =
  import.meta.env.VITE_AUTH_ENABLED !== "false" && supabaseAuthConfigured;

