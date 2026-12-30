import { supabase } from "@/lib/auth/supabase-client";

export type SecureClinicAccount = {
  clinic_id: string;
  role: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  gender: string | null;
  salutation: string | null;
  age: number | null;
  academic_level: number | null;
  marital_status?: "Married" | "Divorced" | null;
  number_of_children?: number | null;
  academic_track: "Science" | "Commercial" | "Arts" | null;
  state: string | null;
  country: string | null;
  profile_photo_url: string | null;
};

export type SecureClinicRoleGrant = {
  role: "director" | "lead" | "admin" | "teacher" | "student" | "parent";
  branch_id: string | null;
};

export type SecureClinicAccountResult =
  | { status: "active"; account: SecureClinicAccount; role_grants: SecureClinicRoleGrant[] }
  | { status: "not_linked" | "awaiting_account_review" | "pending_review" | "suspended" | "archived"; account: null };

export type ClinicAuthResult =
  | { ok: true; clinic_id?: string; requires_sign_in?: boolean }
  | { ok: false; error: string };

export type PhonePinRegistration = {
  phone: string;
  pin: string;
  role: "student" | "teacher" | "parent";
  full_name: string;
  email?: string;
  gender: "Male" | "Female";
  salutation?: "Mr" | "Miss" | "Mrs" | "";
  age: number;
  birth_year: number;
  birth_day?: number;
  birth_month?: number;
  academic_level: number | null;
  academic_track?: "Science" | "Commercial" | "Arts" | null;
  marital_status?: "Married" | "Divorced" | null;
  number_of_children?: number | null;
  parent_qualification?: "Primary school graduate" | "Secondary school graduate" | "First degree (Bachelor's degree)" | "Second degree (Master's degree)" | "Third degree (Doctorate/PhD)" | null;
  occupation?: string | null;
  is_single_parent?: boolean | null;
  wants_to_link_children?: boolean | null;
  requested_child_clinic_id?: string | null;
  teacher_highest_degree?: string;
  teacher_type?: "subject_teacher" | "class_teacher";
  teacher_course_of_study?: string;
  teacher_teaches_mathematics?: boolean;
  teacher_is_science_teacher?: boolean;
  solve_difficult_questions_opt_in?: boolean;
  state?: string;
  country?: string;
  terms_version: string;
  privacy_version: string;
  payment_policy_version: string;
  guardian_consent?: boolean;
  guardian_name?: string;
  guardian_relationship?: string;
  guardian_phone?: string;
};

export type GoogleClinicRegistration = Omit<PhonePinRegistration, "pin">;

/**
 * Exchanges a one-time token returned only after the server has created or
 * verified a phone+PIN account. The PIN itself is never used as an Auth password.
 */
async function establishPhonePinSession(accessToken: string, refreshToken: string): Promise<ClinicAuthResult> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
  if (error) return { ok: false, error: "Phone sign-in could not be completed. Please try again." };
  return { ok: true };
}

async function establishPhonePinSessionFromHash(tokenHash: string): Promise<ClinicAuthResult> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
  if (error) {
    return { ok: false, error: "Phone sign-in could not be completed. Please try again." };
  }
  return { ok: true };
}

/** Creates an active phone+PIN account without Google, SMS, or admin approval. */
export async function registerClinicWithPhonePin(
  input: PhonePinRegistration,
): Promise<ClinicAuthResult> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  const { data, error } = await supabase.functions.invoke("clinic-phone-register", {
    body: {
      phone: input.phone,
      pin: input.pin,
      role: input.role,
      full_name: input.full_name,
      email: input.email || null,
      gender: input.gender,
      salutation: input.salutation || "",
      age: input.age,
      birth_year: input.birth_year,
      birth_day: input.birth_day,
      birth_month: input.birth_month,
      academic_level: input.academic_level,
      marital_status: input.marital_status ?? null,
      number_of_children: input.number_of_children ?? null,
      parent_qualification: input.parent_qualification ?? null,
      occupation: input.occupation ?? null,
      is_single_parent: input.is_single_parent ?? null,
      wants_to_link_children: input.wants_to_link_children ?? null,
      requested_child_clinic_id: input.requested_child_clinic_id?.trim().toUpperCase() || null,
      teacher_highest_degree: input.teacher_highest_degree || null,
      teacher_type: input.teacher_type || null,
      teacher_course_of_study: input.teacher_course_of_study || null,
      teacher_teaches_mathematics: input.teacher_teaches_mathematics ?? null,
      teacher_is_science_teacher: input.teacher_is_science_teacher ?? null,
      solve_difficult_questions_opt_in: input.solve_difficult_questions_opt_in === true,
      academic_track: input.academic_track || null,
      state: input.state || "",
      country: input.country || "",
      terms_version: input.terms_version,
      privacy_version: input.privacy_version,
      payment_policy_version: input.payment_policy_version,
      guardian_consent: input.guardian_consent === true,
      guardian_name: input.guardian_name || "",
      guardian_relationship: input.guardian_relationship || "",
      guardian_phone: input.guardian_phone || "",
    },
  });
  if (data?.ok === true && data?.sign_in_required === true && typeof data?.clinic_id === "string") {
    return { ok: true, clinic_id: data.clinic_id, requires_sign_in: true };
  }
  if (error || data?.ok !== true || (typeof data?.access_token !== "string" || typeof data?.refresh_token !== "string")) {
    return { ok: false, error: "We could not complete your registration. Please check your details and try again." };
  }
  const session = await establishPhonePinSession(data.access_token, data.refresh_token);
  return session.ok ? { ok: true, clinic_id: data.clinic_id } : session;
}

/** Creates a new Clinic account under the already-verified Google identity. Phone is optional. */
export async function registerClinicWithGoogle(input: GoogleClinicRegistration): Promise<ClinicAuthResult> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !sessionData.session) return { ok: false, error: "Choose your Google account before continuing." };
  const { data, error } = await supabase.functions.invoke("clinic-phone-register", {
    body: {
      ...input,
      email: "",
      google_create: true,
    },
  });
  if (error || data?.ok !== true || typeof data?.clinic_id !== "string") {
    return { ok: false, error: typeof data?.error === "string" ? data.error : "Google registration could not be completed. Please check your details and try again." };
  }
  return { ok: true, clinic_id: data.clinic_id };
}

/** Verifies a phone+PIN on the server and exchanges a one-time token for a session. */
export async function signInClinicWithPhonePin(
  phone: string,
  pin: string,
  clinicId?: string,
): Promise<ClinicAuthResult> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  const { data, error } = await supabase.functions.invoke("clinic-phone-login", {
    body: { phone, pin, clinic_id: clinicId || undefined },
  });
  if (error || data?.ok !== true || typeof data?.hashed_token !== "string") {
    return { ok: false, error: typeof data?.error === "string"
      ? data.error
      : "We could not sign you in. Check your phone number and PIN, then try again." };
  }
  const session = await establishPhonePinSessionFromHash(data.hashed_token);
  return session.ok ? { ok: true, clinic_id: data.clinic_id } : session;
}

export type ParentLinkedChild = {
  clinic_id: string;
  full_name: string;
  academic_level: number | null;
  state: string | null;
  linked_at: string;
  practice_attempts: number;
  completed_practices: number;
  practice_score: number;
  points_balance: number;
  coin_balance: number;
};

export async function setStudentParentPhone(parentPhone: string): Promise<ClinicAuthResult> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  const { data, error } = await supabase.functions.invoke("clinic-family-links", {
    body: { action: "set_parent_phone", parent_phone: parentPhone },
  });
  if (error || data?.ok !== true) {
    return {
      ok: false,
      error: typeof data?.error === "string" ? data.error : "The parent phone could not be saved.",
    };
  }
  return { ok: true };
}

export async function getStudentParentPhone(): Promise<
  | { ok: true; parent_phone: string }
  | { ok: false; error: string }
> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  const { data, error } = await supabase.functions.invoke("clinic-family-links", {
    body: { action: "get_my_parent_phone" },
  });
  if (error || data?.ok !== true) {
    return { ok: false, error: typeof data?.error === "string" ? data.error : "The saved parent phone could not be loaded." };
  }
  return { ok: true, parent_phone: typeof data.parent_phone === "string" ? data.parent_phone : "" };
}

export async function getParentLinkedChildren(): Promise<
  | { ok: true; children: ParentLinkedChild[] }
  | { ok: false; error: string }
> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  const { data, error } = await supabase.functions.invoke("clinic-family-links", {
    body: { action: "list_children" },
  });
  if (error || data?.ok !== true || !Array.isArray(data.children)) {
    return { ok: false, error: "Your linked children could not be loaded." };
  }
  return { ok: true, children: data.children as ParentLinkedChild[] };
}

export type ParentCoinRequest = {
  request_id: string;
  child_clinic_id: string;
  child_name: string;
  requested_coins: number;
  note: string;
  status: "pending" | "postponed" | "acknowledged" | "accepted" | "fulfilled" | "declined" | "cancelled";
  created_at: string;
  postponed_until?: string | null;
};

async function parentCoinRequestAction<T>(body: Record<string, unknown>): Promise<
  | { ok: true; data: T }
  | { ok: false; error: string }
> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  const { data, error } = await supabase.functions.invoke("clinic-parent-coin-requests", { body });
  if (error || data?.ok !== true) {
    return { ok: false, error: typeof data?.error === "string" ? data.error : "The coin request could not be completed." };
  }
  return { ok: true, data: data as T };
}

export async function requestParentCoins(requestedCoins: number, note = "") {
  return parentCoinRequestAction<{ request_id: string; status: string }>({
    action: "create", requested_coins: requestedCoins, note,
  });
}

export async function listParentCoinRequests() {
  return parentCoinRequestAction<{ requests: ParentCoinRequest[] }>({ action: "list_for_parent" });
}

export async function respondToParentCoinRequest(requestId: string, status: "accepted" | "declined") {
  return parentCoinRequestAction<{ status: string }>({ action: "respond", request_id: requestId, status });
}

export async function postponeParentCoinRequest(requestId: string, minutes: 15 | 30 | 60 | 120 | 360) {
  return parentCoinRequestAction<{ status: string; postponed_until: string }>({
    action: "postpone", request_id: requestId, minutes,
  });
}

export async function cancelParentCoinRequest(requestId: string) {
  return parentCoinRequestAction<{ status: string }>({ action: "cancel", request_id: requestId });
}

/**
 * Starts Google OAuth only. A Google session alone does not grant Clinic access;
 * the user must still pass verifyClinicPinAndEnroll before loading the account.
 */
export async function beginClinicGoogleSignIn(purpose: "signin" | "signup" = "signin"): Promise<ClinicAuthResult> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };

  try {
    if (purpose === "signup") localStorage.setItem("mc-google-signup-pending", "1");
    else localStorage.removeItem("mc-google-signup-pending");
  } catch { /* The default sign-in path still remains secure if storage is unavailable. */ }

  const redirectTo =
    import.meta.env.VITE_SUPABASE_AUTH_REDIRECT_URL?.trim() ||
    new URL(import.meta.env.BASE_URL, window.location.href).toString();
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo,
      queryParams: { prompt: "select_account" },
    },
  });
  if (error) {
    try { localStorage.removeItem("mc-google-signup-pending"); } catch { /* no-op */ }
    return { ok: false, error: "Google sign-in could not be started. Please try again." };
  }
  return { ok: true };
}
/** Verifies the four-digit PIN on the server and enrolls this authenticated device. */
export async function verifyClinicPinAndEnroll(
  clinicId: string,
  pin: string,
): Promise<ClinicAuthResult> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  const normalizedClinicId = clinicId.trim().toUpperCase().replace(/\s+/g, "");
  if (!/^(MCS|MCT|MCP|MCA)[0-9]{2,8}$/.test(normalizedClinicId)) {
    return { ok: false, error: "Enter a valid Clinic ID." };
  }
  if (!/^\d{4}$/.test(pin)) return { ok: false, error: "The Clinic PIN must contain four digits." };

  const { data, error } = await supabase.functions.invoke("clinic-pin-enroll", {
    body: { clinic_id: normalizedClinicId, pin },
  });
  if (error || data?.ok !== true) {
    return {
      ok: false,
      error: typeof data?.error === "string"
        ? data.error
        : "Clinic sign-in could not be completed. Please try again.",
    };
  }
  return { ok: true, clinic_id: normalizedClinicId };
}

/** Loads only the account associated with the PIN-verified Supabase identity. */
export async function loadVerifiedClinicAccount(): Promise<
  | { ok: true; result: SecureClinicAccountResult }
  | { ok: false; error: string }
> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  const { data, error } = await supabase.functions.invoke("clinic-account", {
    body: { action: "get_my_account" },
  });
  if (error) return { ok: false, error: "Your verified Clinic account could not be loaded." };

  if (data?.status === "active" && data.account && Array.isArray(data.role_grants) && data.role_grants.length > 0) {
    const allowedRoles = new Set(["director", "lead", "admin", "teacher", "student", "parent"]);
    const validRoleGrants = data.role_grants.every((grant: unknown) => {
      if (!grant || typeof grant !== "object") return false;
      const item = grant as Record<string, unknown>;
      return allowedRoles.has(String(item.role)) &&
        (item.branch_id === null || typeof item.branch_id === "string");
    });
    if (!validRoleGrants) {
      return { ok: false, error: "The Clinic permissions response was invalid." };
    }
    return {
      ok: true,
      result: {
        status: "active",
        account: data.account as SecureClinicAccount,
        role_grants: data.role_grants as SecureClinicRoleGrant[],
      },
    };
  }
  if (
    data?.status === "not_linked" ||
    data?.status === "awaiting_account_review" ||
    data?.status === "pending_review" ||
    data?.status === "suspended" ||
    data?.status === "archived"
  ) {
    return { ok: true, result: { status: data.status, account: null } };
  }
  return { ok: false, error: "The Clinic account service returned an unexpected response." };
}

/** Restores an existing Auth session only when the server confirms a PIN-enrolled Clinic identity. */
export async function restoreClinicSession(): Promise<
  | { status: "signed_out" }
  | { status: "signed_in"; result: SecureClinicAccountResult }
  | { status: "error"; error: string }
> {
  if (!supabase) return { status: "error", error: "Secure sign-in is not configured." };

  const { data, error } = await supabase.auth.getSession();
  if (error) return { status: "error", error: "Your saved sign-in could not be checked." };
  if (!data.session) return { status: "signed_out" };

  // A persisted Google session is not sufficient by itself. The server must
  // resolve the identity through mc_clinic_auth_identities before app access.
  const account = await loadVerifiedClinicAccount();
  if (!account.ok) return { status: "error", error: account.error };
  if (account.result.status === "not_linked") {
    return { status: "error", error: "This device has not completed Clinic PIN verification." };
  }
  return { status: "signed_in", result: account.result };
}

export async function signOutClinicIdentity(): Promise<ClinicAuthResult> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  const { error } = await supabase.auth.signOut();
  return error
    ? { ok: false, error: "Sign-out could not be completed. Please try again." }
    : { ok: true };
}


/** Saves the signed-in user's own callable phone number to the private Clinic account record. */
export async function updateMyClinicPhone(phone: string, accountPassword: string, clinicPin: string): Promise<
  | { ok: true; phone: string }
  | { ok: false; error: string }
> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  const { data, error } = await supabase.functions.invoke("clinic-profile-phone", {
    body: { phone, account_password: accountPassword, clinic_pin: clinicPin },
  });
  if (error || data?.ok !== true || typeof data.phone !== "string") {
    return {
      ok: false,
      error: typeof data?.error === "string" ? data.error : "Your contact phone number could not be saved.",
    };
  }
  return { ok: true, phone: data.phone };
}


export type ClinicDirectoryContact = {
  user_id?: string | null;
  can_call?: boolean;
  clinic_id: string;
  full_name: string;
  salutation?: "Mr" | "Miss" | "Mrs" | "";
  phone: string;
  role: string;
  state: string | null;
  email?: string | null; gender?: string | null; age?: number | null; academic_level?: number | null; country?: string | null; profile_photo_url?: string | null; academic_track?: string | null; created_at?: string | null;
};

/** Loads callable phone numbers for active, signed-in Mathematics Clinic members. */
export async function getClinicDirectory(): Promise<
  | { ok: true; contacts: ClinicDirectoryContact[] }
  | { ok: false; error: string }
> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  const { data, error } = await supabase.functions.invoke("clinic-directory", { body: {} });
  if (error || data?.ok !== true || !Array.isArray(data.contacts)) {
    return { ok: false, error: typeof data?.error === "string" ? data.error : "The Clinic contact directory could not be loaded." };
  }
  return { ok: true, contacts: data.contacts as ClinicDirectoryContact[] };
}

export type ClinicWalletLedgerRow = {
  id: string; userId: string; at: number; coins: number; points: number; note: string;
};

export async function loadVerifiedClinicWallet(clinicId: string): Promise<
  | { ok: true; coins: number; points: number; ledger: ClinicWalletLedgerRow[] }
  | { ok: false; error: string }
> {
  if (!supabase) return { ok: false, error: "Secure wallet is not configured." };
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { ok: false, error: "Sign in to load your secure wallet." };
  const [wallet, points, coinLedger, pointsLedger] = await Promise.all([
    supabase.from("mc_coin_wallets").select("balance").eq("user_id", auth.user.id).maybeSingle(),
    supabase.from("mc_points_accounts").select("balance").eq("user_id", auth.user.id).maybeSingle(),
    supabase.from("mc_coin_ledger").select("id,coin_delta,event_type,created_at").eq("user_id", auth.user.id).order("created_at", { ascending: false }).limit(100),
    supabase.from("mc_points_ledger").select("id,points_delta,event_type,created_at").eq("user_id", auth.user.id).order("created_at", { ascending: false }).limit(100),
  ]);
  const failure = wallet.error || points.error || coinLedger.error || pointsLedger.error;
  if (failure) return { ok: false, error: "Your secure wallet could not be loaded. Please try again." };
  const ledger = [
    ...(coinLedger.data ?? []).map((row) => ({ id: row.id, userId: clinicId, at: Date.parse(row.created_at), coins: row.coin_delta, points: 0, note: row.event_type.replaceAll("_", " ") })),
    ...(pointsLedger.data ?? []).map((row) => ({ id: row.id, userId: clinicId, at: Date.parse(row.created_at), coins: 0, points: row.points_delta, note: row.event_type.replaceAll("_", " ") })),
  ].sort((a, b) => b.at - a.at).slice(0, 100);
  return { ok: true, coins: wallet.data?.balance ?? 0, points: points.data?.balance ?? 0, ledger };
}

/** Changes the signed-in Clinic account PIN after verifying the current PIN on the server. */
export async function changeMyClinicPin(currentPin: string, newPin: string): Promise<ClinicAuthResult> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  if (!/^\d{4}$/.test(currentPin) || !/^\d{4}$/.test(newPin) || currentPin === newPin) {
    return { ok: false, error: "Enter a valid current PIN and a different four-digit new PIN." };
  }
  const { data, error } = await supabase.functions.invoke("clinic-pin-change", { body: { current_pin: currentPin, new_pin: newPin } });
  if (error || data?.ok !== true) return { ok: false, error: typeof data?.error === "string" ? data.error : "Your PIN could not be changed. Please try again." };
  return { ok: true };
}

export type ClinicProfileUpdate = {
  full_name: string;
  salutation?: "Mr" | "Miss" | "Mrs" | "";
  gender: string;
  state: string;
  country: string;
  birth_year?: number | null;
  academic_level?: number;
};

/** Updates only the signed-in user's own Clinic account and profile row. */
export async function updateMyClinicProfile(profile: ClinicProfileUpdate): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  const { data, error } = await supabase.functions.invoke("clinic-profile-update", { body: profile });
  if (error || data?.ok !== true) {
    return { ok: false, error: typeof data?.error === "string" ? data.error : "Your profile could not be saved. Please try again." };
  }
  return { ok: true };
}


export type ClinicPinRecoveryStart =
  | { ok: true; status: "otp_sent"; challenge_id: string }
  | { ok: true; status: "administrator" | "submitted" | "not_found" }
  | { ok: false; error: string };

export async function startClinicPinRecovery(identifier: string): Promise<ClinicPinRecoveryStart> {
  if (!supabase) return { ok: false, error: "Secure recovery is not configured." };
  const { data, error } = await supabase.functions.invoke("clinic-email-security", { body: { action: "recovery_start", identifier: identifier.trim() } });
  if (error || data?.ok !== true) return { ok: false, error: typeof data?.error === "string" ? data.error : "Email PIN recovery could not be started." };
  if (data.status === "otp_sent" && typeof data.challenge_id === "string") return { ok: true, status: "otp_sent", challenge_id: data.challenge_id };
  if (data.status === "not_found") return { ok: true, status: "not_found" };
  if (data.status === "administrator") return { ok: true, status: "administrator" };
  return { ok: false, error: "No verified recovery email is available for this account." };
}

export async function verifyClinicPinRecoveryOtp(challengeId: string, otp: string): Promise<{ ok: true; recovery_request_id: string } | { ok: false; error: string; administrator?: boolean }> {
  if (!supabase) return { ok: false, error: "Secure recovery is not configured." };
  const { data, error } = await supabase.functions.invoke("clinic-email-security", { body: { action: "recovery_verify", challenge_id: challengeId, otp } });
  if (error || data?.ok !== true || typeof data?.challenge_id !== "string") return { ok: false, error: typeof data?.error === "string" ? data.error : "The email code could not be verified." };
  return { ok: true, recovery_request_id: data.challenge_id };
}

export async function resetClinicPinAfterEmailOtp(challengeId: string, recoveryRequestId: string, newPin: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!supabase) return { ok: false, error: "Secure recovery is not configured." };
  const { data, error } = await supabase.functions.invoke("clinic-email-security", { body: { action: "recovery_reset", challenge_id: recoveryRequestId || challengeId, new_pin: newPin } });
  if (error || data?.ok !== true) return { ok: false, error: typeof data?.error === "string" ? data.error : "Your PIN could not be reset with this email code." };
  return { ok: true };
}

export async function requestClinicPinRecoveryAdminHelp(challengeId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!supabase) return { ok: false, error: "Secure recovery is not configured." };
  const { data, error } = await supabase.functions.invoke("clinic-email-security", { body: { action: "recovery_admin_fallback", challenge_id: challengeId } });
  if (error || data?.ok !== true) return { ok: false, error: typeof data?.error === "string" ? data.error : "The administrator request could not be sent." };
  return { ok: true };
}
