export type ProfileFields = {
  display_name?: unknown;
  avatar_url?: unknown;
};

export type RoleRecord = { role?: unknown };

export type AuthUserLike = {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown> | null;
};

export type NormalizedAppUser = {
  id: string;
  displayName: string | null;
  primaryEmail: string | null;
  profileImageUrl: string | null;
  roles: string[];
  isDevFallback: false;
};

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * Builds the app-facing identity from a verified Supabase Auth user plus the
 * caller's own RLS-protected profile and role rows. Auth metadata is fallback
 * presentation only; it never grants an application role.
 */
export function normalizeSupabaseAppUser(
  authUser: AuthUserLike,
  profile: ProfileFields | null = null,
  roleRows: RoleRecord[] = [],
): NormalizedAppUser {
  const metadata = authUser.user_metadata ?? {};
  const displayName =
    nonEmptyString(profile?.display_name) ??
    nonEmptyString(metadata.full_name) ??
    nonEmptyString(metadata.name);
  const profileImageUrl =
    nonEmptyString(profile?.avatar_url) ?? nonEmptyString(metadata.avatar_url);

  const roles = [...new Set(
    roleRows
      .map((row) => nonEmptyString(row.role))
      .filter((role): role is string => role !== null),
  )];

  return {
    id: authUser.id,
    displayName,
    primaryEmail: nonEmptyString(authUser.email),
    profileImageUrl,
    roles,
    isDevFallback: false,
  };
}
