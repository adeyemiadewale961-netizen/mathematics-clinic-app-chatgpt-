import { createClient } from "@supabase/supabase-js";

export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() || "https://mqykebttvxfwrtcyfpdf.supabase.co";
export const supabasePublishableKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || "sb_publishable_rbB9VnA8ZsOdySTYApSXxA_-JXWYtR1";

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
        experimental: { passkey: true },
      },
    })
  : null;

export async function getAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session?.access_token ?? null;
}
