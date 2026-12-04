export type ProfileFields = {
  display_name?: unknown;
  avatar_url?: unknown;
  phone?: unknown;
  country?: unknown;
  state?: unknown;
  gender?: unknown;
  birth_year?: unknown;
  academic_level?: unknown;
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
  phone: string | null;
  country: string | null;
  state: string | null;
  gender: string | null;
  birthYear: number | null;
  academicLevel: 1 | 2 | 3 | null;
  roles: string[];
  isDevFallback: false;
};

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function validInteger(value: unknown, minimum: number, maximum: number): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= minimum && value <= maximum
    ? value
    : null;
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
  const academicLevel = validInteger(profile?.academic_level, 1, 3) as 1 | 2 | 3 | null;
  const birthYear = validInteger(profile?.birth_year, 1900, 2100);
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
    phone: nonEmptyString(profile?.phone),
    country: nonEmptyString(profile?.country),
    state: nonEmptyString(profile?.state),
    gender: nonEmptyString(profile?.gender),
    birthYear,
    academicLevel,
    roles,
    isDevFallback: false,
  };
}
