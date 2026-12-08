import { supabase, supabaseAuthConfigured } from "./supabase-client";
import type { Provider } from "@supabase/supabase-js";

const allowedProviders = new Set<Provider>(["google"]);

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

  // Vite BASE_URL is the repository subpath on GitHub Pages (for example,\n  // /mathematics-clinic-app-chatgpt-/). Returning to origin root causes a Pages 404.\n  const callbackURL = new URL(\n    opts.callbackURL ?? import.meta.env.BASE_URL,\n    window.location.origin,\n  );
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

/** Compatibility name retained while sign-in screens are updated. */
export const AUTH_PROVIDERS = [
  { providerId: "google", label: "Google" },
] as const;

export const authEnabled =
  import.meta.env.VITE_AUTH_ENABLED !== "false" && supabaseAuthConfigured;
