import { useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { authEnabled } from "./client";
import { supabase } from "./supabase-client";
import { normalizeSupabaseAppUser, type ProfileFields, type RoleRecord } from "./current-user-profile";

/** Normalized user shape used across the app, auth on or off. */
export type AppUser = {
  id: string;
  displayName: string | null;
  primaryEmail: string | null;
  profileImageUrl: string | null;
  roles: string[];
  phone: string | null;
  country: string | null;
  state: string | null;
  gender: string | null;
  birthYear: number | null;
  academicLevel: 1 | 2 | 3 | null;
  isDevFallback: boolean;
};

export const DEV_USER: AppUser = {
  id: "dev-user",
  displayName: "Dev User",
  primaryEmail: "dev@example.com",
  profileImageUrl: null,
  roles: [],
  phone: null,
  country: null,
  state: null,
  gender: null,
  birthYear: null,
  academicLevel: null,
  isDevFallback: true,
};

export type CurrentUserState = {
  user: AppUser | null;
  isPending: boolean;
};

const DEV_STATE: CurrentUserState = { user: DEV_USER, isPending: false };

export function useCurrentUserState(): CurrentUserState {
  if (!authEnabled) return DEV_STATE;
  // eslint-disable-next-line react-hooks/rules-of-hooks -- authEnabled is constant for the app's lifetime
  return useSupabaseSessionUserState();
}

function useSupabaseSessionUserState(): CurrentUserState {
  const [session, setSession] = useState<Session | null>(null);
  const [isPending, setIsPending] = useState(true);
  const [profile, setProfile] = useState<ProfileFields | null>(null);
  const [roles, setRoles] = useState<RoleRecord[]>([]);

  useEffect(() => {
    if (!supabase) {
      setIsPending(false);
      return;
    }

    let active = true;
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      setProfile(null);
      setRoles([]);
      setIsPending(false);
    });

    void supabase.auth.getSession().then(({ data: result, error }) => {
      if (!active) return;
      setSession(error ? null : result.session);
      setIsPending(false);
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user) {
      setProfile(null);
      setRoles([]);
      return;
    }

    let active = true;
    const userId = session.user.id;

    void Promise.all([
      supabase
        .from("user_profiles")
        .select("display_name, avatar_url, phone, country, state, gender, birth_year, academic_level")
        .eq("user_id", userId)
        .maybeSingle(),
      supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", userId),
    ]).then(([profileResult, roleResult]) => {
      if (!active) return;
      setProfile(profileResult.error ? null : profileResult.data);
      setRoles(roleResult.error ? [] : (roleResult.data ?? []));
    }).catch(() => {
      // A profile lookup outage must not invalidate a verified Auth session.
      if (!active) return;
      setProfile(null);
      setRoles([]);
    });

    return () => {
      active = false;
    };
  }, [session?.user?.id]);

  const user = useMemo(() => {
    if (!session?.user) return null;
    return normalizeSupabaseAppUser(session.user, profile, roles);
  }, [session, profile, roles]);

  return useMemo(() => ({ user, isPending }), [user, isPending]);
}

export function useCurrentUser(): AppUser | null {
  return useCurrentUserState().user;
}
