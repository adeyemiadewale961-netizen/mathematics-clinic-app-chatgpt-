import { createClient } from "npm:@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});

const rateLimitHash = async (action: string, value: string) => {
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret) throw new Error("Rate-limit signing key is unavailable.");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${action}:${value}`));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, "0")).join("");
};
const requestIp = (request: Request) =>
  (request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0] || "").trim();
const consumeRateLimit = async (
  admin: ReturnType<typeof getAdmin>, action: string, value: string, maxAttempts: number, windowSeconds: number,
) => {
  if (!admin || !value) return { allowed: false, retry: 60 };
  const bucketHash = await rateLimitHash(action, value);
  const { data, error } = await admin.rpc("mc_consume_auth_rate_limit", {
    p_bucket_hash: bucketHash, p_action: action, p_max_attempts: maxAttempts, p_window_seconds: windowSeconds,
  });
  if (error || !Array.isArray(data) || typeof data[0]?.allowed !== "boolean") {
    throw new Error("Authentication rate limiting is unavailable.");
  }
  return { allowed: data[0].allowed as boolean, retry: Number(data[0].retry_after_seconds) || 0 };
};

const phoneDigits = (value: unknown) => typeof value === "string" ? value.replace(/[^0-9]/g, "") : "";
const syntheticEmail = async (phone: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(phone));
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return `phone-${hash}@accounts.mathematicsclinic.invalid`;
};
const internalAuthPassword = async (clinicId: string) => {
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret) throw new Error("Authentication signing key is unavailable.");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key,
    new TextEncoder().encode(`mathematics-clinic-phone-pin-session-v1:${clinicId}`));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, "0")).join("");
};
const getAdmin = () => {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
};
const issuePhoneSession = async (admin: ReturnType<typeof getAdmin>, email: string, clinicId: string) => {
  if (!admin) return null;
  const password = await internalAuthPassword(clinicId);
  const { data, error } = await admin.auth.signInWithPassword({ email, password });
  if (error || !data.session) {
    console.error("phone PIN session issuance failed", { code: error?.status, message: error?.message });
    return null;
  }
  return { access_token: data.session.access_token, refresh_token: data.session.refresh_token };
};

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const admin = getAdmin();
  if (!admin) return json({ error: "Phone registration is not configured." }, 503);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid registration details." }, 400); }
  const directorCreate = body.director_create === true;
  if (directorCreate) {
    const authorization = request.headers.get("Authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : authorization;
    if (!token) return json({ error: "Director sign-in is required to create accounts." }, 401);
    const { data: actor, error: actorError } = await admin.auth.getUser(token);
    if (actorError || !actor.user) return json({ error: "Your Director session has expired. Sign in again." }, 401);
    const { data: grants, error: grantError } = await admin.from("user_roles").select("role,branch_id").eq("user_id", actor.user.id).eq("role", "director").is("branch_id", null).limit(1);
    if (grantError || !grants?.length) return json({ error: "Only the Global Director can create accounts from this page." }, 403);
  }
  const googleCreate = body.google_create === true;
  let googleActor: { id: string; email?: string | null; email_confirmed_at?: string | null; app_metadata?: Record<string, unknown>; identities?: Array<{ provider?: string }> } | null = null;
  if (googleCreate) {
    const { data: googleEnabled, error: googleSettingError } = await admin.rpc("mc_google_signin_enabled");
    if (googleSettingError || googleEnabled !== true) return json({ error: "Google sign-in is currently unavailable. Please use phone number and Clinic PIN sign-in." }, 403);
    const authorization = request.headers.get("Authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : authorization;
    if (!token) return json({ error: "Choose your Google account before creating a Clinic account." }, 401);
    const { data: actor, error: actorError } = await admin.auth.getUser(token);
    if (actorError || !actor.user) return json({ error: "Your Google session has expired. Please choose your Google account again." }, 401);
    const providers = Array.isArray(actor.user.identities) ? actor.user.identities.map((identity) => identity.provider) : [];
    if (actor.user.app_metadata?.provider !== "google" && !providers.includes("google")) return json({ error: "This registration route requires a Google account." }, 403);
    if (!actor.user.email || !actor.user.email_confirmed_at) return json({ error: "Your Google email must be verified before registration." }, 403);
    const { data: existingIdentity, error: identityLookupError } = await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id", actor.user.id).maybeSingle();
    if (identityLookupError) return json({ error: "Your existing Clinic identity could not be checked." }, 503);
    if (existingIdentity?.clinic_id) return json({ ok: true, clinic_id: existingIdentity.clinic_id, google_signup: true, already_registered: true });
    googleActor = actor.user;
  }
  const phone = phoneDigits(body.phone);
  const pin = googleCreate
    ? Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("")
    : typeof body.pin === "string" ? body.pin : "";
  const role = body.role;
  const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
  const email = googleCreate ? String(googleActor?.email || "").trim().toLowerCase() : typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const gender = body.gender;
  const salutation = typeof body.salutation === "string" ? body.salutation : "";
  const age = Number(body.age);
  const level = body.academic_level === null || body.academic_level === undefined || body.academic_level === "" ? null : Number(body.academic_level);
  const academicTrack = typeof body.academic_track === "string" ? body.academic_track : null;
  const maritalStatus = typeof body.marital_status === "string" ? body.marital_status : null;
  const numberOfChildren = body.number_of_children === null || body.number_of_children === undefined ? null : Number(body.number_of_children);
  const parentQualification = typeof body.parent_qualification === "string" ? body.parent_qualification : null;
  const occupation = typeof body.occupation === "string" ? body.occupation.trim() : null;
  const isSingleParent = typeof body.is_single_parent === "boolean" ? body.is_single_parent : null;
  const wantsToLinkChildren = typeof body.wants_to_link_children === "boolean" ? body.wants_to_link_children : null;
  const requestedChildClinicId = typeof body.requested_child_clinic_id === "string" ? body.requested_child_clinic_id.trim().toUpperCase().replace(/\s+/g, "") : null;
  const teacherHighestDegree = typeof body.teacher_highest_degree === "string" ? body.teacher_highest_degree.trim() : "";
  const teacherType = typeof body.teacher_type === "string" ? body.teacher_type : "";
  const teacherCourseOfStudy = typeof body.teacher_course_of_study === "string" ? body.teacher_course_of_study.trim() : "";
  const teacherTeachesMathematics = typeof body.teacher_teaches_mathematics === "boolean" ? body.teacher_teaches_mathematics : null;
  const teacherIsScienceTeacher = typeof body.teacher_is_science_teacher === "boolean" ? body.teacher_is_science_teacher : null;
  const solveDifficultQuestionsOptIn = body.solve_difficult_questions_opt_in === true;
  const state = typeof body.state === "string" ? body.state.trim() : "";
  const country = typeof body.country === "string" ? body.country.trim() : "";
  const termsVersion = typeof body.terms_version === "string" ? body.terms_version.trim() : "";
  const privacyVersion = typeof body.privacy_version === "string" ? body.privacy_version.trim() : "";
  const paymentPolicyVersion = typeof body.payment_policy_version === "string" ? body.payment_policy_version.trim() : "";
  const guardianConsent = body.guardian_consent === true;
  const guardianName = typeof body.guardian_name === "string" ? body.guardian_name.trim() : "";
  const guardianRelationship = typeof body.guardian_relationship === "string" ? body.guardian_relationship.trim() : "";
  const guardianPhone = phoneDigits(body.guardian_phone);
  const birthYear = Number(body.birth_year);
  const birthMonth = Number(body.birth_month);
  const birthDay = Number(body.birth_day);
  const birthDate = new Date(Date.UTC(birthYear, birthMonth - 1, birthDay));
  const today = new Date();
  let calculatedAge = today.getUTCFullYear() - birthYear;
  if (today.getUTCMonth() + 1 < birthMonth || (today.getUTCMonth() + 1 === birthMonth && today.getUTCDate() < birthDay)) calculatedAge--;
  const validBirthDate = Number.isInteger(birthYear) && Number.isInteger(birthMonth) && Number.isInteger(birthDay) &&
    birthYear >= 1900 && birthYear <= today.getUTCFullYear() && birthMonth >= 1 && birthMonth <= 12 && birthDay >= 1 && birthDay <= 31 &&
    birthDate.getUTCFullYear() === birthYear && birthDate.getUTCMonth() + 1 === birthMonth && birthDate.getUTCDate() === birthDay;
  const minor = validBirthDate && calculatedAge < 18;

  if (role === "parent" && (!["Married","Divorced"].includes(String(maritalStatus)) || !Number.isInteger(numberOfChildren) || Number(numberOfChildren)<0 || Number(numberOfChildren)>30)) return json({ error: "Select your marital status and enter the number of children." }, 400);
  const parentQualifications = ["Primary school graduate","Secondary school graduate","First degree (Bachelor's degree)","Second degree (Master's degree)","Third degree (Doctorate/PhD)"];
  if (role === "parent" && !parentQualifications.includes(String(parentQualification))) return json({ error: "Select your highest academic qualification." }, 400);
  if (role === "parent" && wantsToLinkChildren === true && (!requestedChildClinicId || !/^MCS[0-9]{2,8}$/.test(requestedChildClinicId))) return json({ error: "Enter the child’s valid Student ID." }, 400);
  if (role === "parent" && wantsToLinkChildren !== true && requestedChildClinicId) return json({ error: "A Student ID is only accepted when you choose Yes to linking children." }, 400);
  if (role === "parent" && occupation && occupation.length > 120) return json({ error: "Occupation must be 120 characters or fewer." }, 400);
  if (role !== "parent" && (parentQualification !== null || occupation !== null || isSingleParent !== null || wantsToLinkChildren !== null)) return json({ error: "Parent-only details are not valid for this account type." }, 400);
  if (role !== "parent" && (maritalStatus !== null || numberOfChildren !== null)) return json({ error: "Parent details are only valid for parent accounts." }, 400);
  const teacherDegrees = ["NCE","ND","HND","Bachelor's degree","PGDE","Master's degree","Doctorate/PhD","Other"];
  if (role === "teacher" && (!teacherDegrees.includes(teacherHighestDegree) || !["subject_teacher","class_teacher"].includes(teacherType) || teacherCourseOfStudy.length < 2 || teacherCourseOfStudy.length > 120 || typeof teacherTeachesMathematics !== "boolean" || typeof teacherIsScienceTeacher !== "boolean")) {
    return json({ error: "Complete your highest qualification, teacher type, course of study, Mathematics teaching status and Science/non-Science classification." }, 400);
  }
  if (role !== "teacher" && (teacherHighestDegree || teacherType || teacherCourseOfStudy || teacherTeachesMathematics !== null || teacherIsScienceTeacher !== null || solveDifficultQuestionsOptIn)) {
    return json({ error: "Teacher application details are only valid for teacher accounts." }, 400);
  }
  if (country.length < 2 || country.length > 100) return json({ error: "Enter your country." }, 400);
  if (role === "student" && level === 3 && !["Science", "Commercial", "Arts"].includes(String(academicTrack))) return json({ error: "Choose Science, Commercial or Arts for a Level 3 student." }, 400);
  if (!(role === "student" && level === 3) && academicTrack !== null) return json({ error: "A senior-secondary field is only valid for a Level 3 student." }, 400);
  if (!validBirthDate || calculatedAge !== age || age < 5 || age > 99) return json({ error: "Your date of birth and age do not match. Please check the date and try again." }, 400);
  if (termsVersion !== "2026-12-09-v2" || privacyVersion !== "2026-12-09-v2" || paymentPolicyVersion !== "2026-12-09-v2") {
    return json({ error: "Your policy versions are out of date. Refresh the app, review the current Terms of Service, Privacy Policy and Payments Policy, then register again." }, 400);
  }
  if (minor && (!guardianConsent || guardianName.length<2 || guardianName.length>160 || guardianRelationship.length<2 || guardianRelationship.length>60 || guardianPhone.length<8 || guardianPhone.length>15)) {
    return json({ error: "A parent or legal guardian must provide their name, relationship and phone number and confirm consent before a minor can register." }, 400);
  }
  if (!minor && guardianConsent && (guardianName.length<2 || guardianRelationship.length<2 || guardianPhone.length<8 || guardianPhone.length>15)) {
    return json({ error: "Complete the parent or guardian details, or leave guardian consent unchecked." }, 400);
  }
  if (googleCreate) {
    if (phone && (phone.length < 8 || phone.length > 15)) return json({ error: "Enter a valid phone number or leave it blank." }, 400);
    if (!email || !googleActor) return json({ error: "A verified Google email is required." }, 403);
  } else {
    if (phone.length < 8 || phone.length > 15 || !/^\d{4}$/.test(pin)) {
      return json({ error: "A valid phone number and four-digit PIN are required. Email registration is not available." }, 400);
    }
    if (email) return json({ error: "New Clinic accounts must register with a phone number. Email registration is reserved for the Director account." }, 403);
  }
  if (!fullName || fullName.length > 160 || !["student", "teacher", "parent"].includes(String(role)) ||
      !["Male", "Female"].includes(String(gender)) || !Number.isInteger(age) || age < 5 || age > 99 ||
      (role === "student" ? ![1, 2, 3].includes(Number(level)) : level !== null) ||
      ((role === "teacher" || role === "parent") && !["Mr", "Miss", "Mrs"].includes(salutation)) ||
      (role === "student" && salutation !== "")) {
    return json({ error: "Please complete all required registration details correctly." }, 400);
  }
  

 
  try {
    const identifierLimit = googleCreate
      ? await consumeRateLimit(admin, "phone_registration_identifier", String(googleActor?.id || ""), 3, 3600)
      : await consumeRateLimit(admin, "phone_registration_identifier", phone, 3, 3600);
    if (!identifierLimit.allowed) return json({ error: "Too many registration attempts. Please wait before trying again." }, 429);
    const ip = requestIp(request);
    if (ip) {
      const ipLimit = await consumeRateLimit(admin, "phone_registration_ip", ip, 10, 3600);
      if (!ipLimit.allowed) return json({ error: "Too many registration attempts from this connection. Please try again later." }, 429);
    }
  } catch {
    return json({ error: "Registration protection is temporarily unavailable. Please try again shortly." }, 503);
  }

  const authEmail = googleCreate ? email : await syntheticEmail(phone);
  let createdUserId: string | null = googleCreate ? googleActor?.id ?? null : null;
  if (!googleCreate) {
    const randomPassword = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: authEmail,
      email_confirm: true,
      password: randomPassword,
      user_metadata: { full_name: fullName, phone_number: phone, clinic_auth_method: "phone_pin" },
    });
    if (createError || !created.user) {
      console.error("clinic-phone-register auth.createUser failed", { code: createError?.status, message: createError?.message });
      const reason = createError?.message?.toLowerCase().includes("already") || createError?.message?.toLowerCase().includes("registered")
        ? "An authentication account with these details already exists. Use Sign in or contact support to link your existing Clinic account."
        : "Supabase could not create the secure sign-in identity. Confirm the Email provider is enabled in Supabase Auth. Support reference: AUTH_CREATE_USER.";
      return json({ error: reason }, 409);
    }
    createdUserId = created.user.id;
  }
  if (!createdUserId) return json({ error: "Your Google identity could not be verified." }, 401);
  const registeredUserId = createdUserId;
  if (googleCreate) {
    const { data: duplicateEmail, error: duplicateError } = await admin.from("mc_clinic_accounts")
      .select("clinic_id").eq("email", email).maybeSingle();
    if (duplicateError) return json({ error: "Existing Clinic accounts could not be checked." }, 503);
    if (duplicateEmail?.clinic_id) return json({ error: "This Google email is already associated with a Clinic account. Choose Sign in with Google and link that account using its Clinic ID and four-digit PIN." }, 409);
  }

  let createdClinicId: string | null = null;
  const cleanupGoogleRegistration = async (clinicId: string) => {
    await admin.from("mc_policy_acceptances").delete().eq("auth_user_id", registeredUserId);
    await admin.from("mc_notifications").delete().filter("payload->>teacher_user_id", "eq", registeredUserId);
    await admin.from("mc_teacher_profiles").delete().eq("user_id", registeredUserId);
    await admin.from("mc_clinic_pin_security_audit").delete().eq("clinic_id", clinicId).eq("actor_user_id", registeredUserId);
    await admin.from("mc_clinic_auth_identities").delete().eq("user_id", registeredUserId);
    await admin.from("user_roles").delete().eq("user_id", registeredUserId);
    await admin.from("user_profiles").delete().eq("user_id", registeredUserId);
    await admin.from("mc_clinic_accounts").delete().eq("clinic_id", clinicId);
  };

  try {
    const pinHash = await bcrypt.hash(pin, 12);
    const { data: account, error: accountError } = await admin.rpc("mc_register_phone_pin_account_with_track", {
      p_user_id: registeredUserId,
      p_role: role,
      p_full_name: fullName,
      p_phone: phone || null,
      p_email: googleCreate ? email : null,
      p_gender: gender,
      p_salutation: salutation || null,
      p_age: age,
      p_birth_year: Number(body.birth_year),
      p_birth_day: Number(body.birth_day),
      p_birth_month: Number(body.birth_month),
      p_academic_level: level,
      p_academic_track: academicTrack,
      p_state: state || null,
      p_country: country,
      p_pin_hash: pinHash,
    });
    if (accountError || account?.ok !== true) {
      if (!googleCreate) await admin.auth.admin.deleteUser(registeredUserId);
      const message = accountError?.code === "23505"
        ? "This account could not be created because one of its account details conflicts with an existing record."
        : "Your account could not be created. Please check your details and try again.";
      return json({ error: message }, accountError?.code === "23505" ? 409 : 503);
    }

    createdClinicId = account.clinic_id;
    if (googleCreate) {
      const { error: identityUpdateError } = await admin.from("mc_clinic_auth_identities")
        .update({ identity_kind: "google_pin", last_verified_at: new Date().toISOString() })
        .eq("clinic_id", account.clinic_id).eq("user_id", registeredUserId);
      if (identityUpdateError) {
        await cleanupGoogleRegistration(account.clinic_id);
        return json({ error: "Your Google identity could not be linked to the new Clinic account. Please try again." }, 503);
      }
      const { error: verifiedEmailError } = await admin.from("mc_clinic_accounts")
        .update({ email_verified_at: new Date().toISOString() }).eq("clinic_id", account.clinic_id);
      if (verifiedEmailError) {
        await cleanupGoogleRegistration(account.clinic_id);
        return json({ error: "Your verified Google email could not be saved to the Clinic profile. Please try again." }, 503);
      }
      await admin.from("mc_clinic_pin_security_audit").update({ action: "device_enrolled" })
        .eq("clinic_id", account.clinic_id).eq("actor_user_id", registeredUserId).eq("action", "phone_account_registered");
    }

    if (role === "parent") {
      const { error: parentDetailsError } = await admin.from("mc_clinic_accounts").update({ marital_status: maritalStatus, number_of_children: numberOfChildren, parent_qualification: parentQualification, occupation, is_single_parent: isSingleParent, wants_to_link_children: wantsToLinkChildren, requested_child_clinic_id: requestedChildClinicId }).eq("clinic_id", account.clinic_id);
      if (parentDetailsError) { if (googleCreate) await cleanupGoogleRegistration(account.clinic_id); else await admin.auth.admin.deleteUser(registeredUserId); return json({ error: "Parent profile details could not be saved. Please try again." }, 503); }
    }

    if (role === "teacher") {
      const subjects = [...new Set([teacherCourseOfStudy, ...(teacherTeachesMathematics ? ["Mathematics"] : [])])];
      const { error: teacherProfileError } = await admin.from("mc_teacher_profiles").insert({
        user_id: registeredUserId, display_name: fullName, qualification: teacherHighestDegree,
        highest_degree: teacherHighestDegree, teacher_type: teacherType, course_of_study: teacherCourseOfStudy,
        teaches_mathematics: teacherTeachesMathematics, is_science_teacher: teacherIsScienceTeacher, solve_difficult_questions_opt_in: solveDifficultQuestionsOptIn,
        subjects, biography: "", status: "pending",
        application_checklist: { registration_submitted: true, director_review_required: true, solver_opt_in: solveDifficultQuestionsOptIn },
        application_submitted_at: new Date().toISOString(),
      });
      if (teacherProfileError) {
        console.error("teacher profile registration failed", { code: teacherProfileError.code });
        if (googleCreate) await cleanupGoogleRegistration(account.clinic_id); else await admin.auth.admin.deleteUser(registeredUserId);
        return json({ error: "Your teacher application could not be saved. Please try again." }, 503);
      }
      const { data: directors } = await admin.from("user_roles").select("user_id").eq("role", "director").is("branch_id", null);
      if (directors?.length) {
        await admin.from("mc_notifications").insert(directors.map((director: { user_id: string }) => ({
          user_id: director.user_id, category: "teacher_application", title: "New teacher registration for review",
          body: fullName + " has registered as a teacher. Review the qualification and mentoring/solver application in Director controls.",
          payload: { type: "teacher_application", teacher_user_id: registeredUserId, clinic_id: account.clinic_id },
          scheduled_for: new Date().toISOString(), idempotency_key: "teacher-application:" + registeredUserId + ":" + director.user_id,
        })));
      }
    }

    const { error: consentError } = await admin.from("mc_policy_acceptances").insert({
      auth_user_id: registeredUserId,
      clinic_id: account.clinic_id,
      account_role: role,
      terms_version: termsVersion,
      privacy_version: privacyVersion,
      payment_policy_version: paymentPolicyVersion,
      accepted_at: new Date().toISOString(),
      guardian_consent: guardianConsent,
      guardian_name: guardianConsent ? guardianName : null,
      guardian_relationship: guardianConsent ? guardianRelationship : null,
      guardian_phone: guardianConsent ? guardianPhone : null,
      consent_method: "registration_checkbox"
    });
    if (consentError) {
      console.error("clinic-phone-register policy acceptance insert failed", { code: consentError.code });
      if (googleCreate) await cleanupGoogleRegistration(account.clinic_id); else await admin.auth.admin.deleteUser(registeredUserId);
      return json({ error: "Your policy agreement could not be securely recorded. Please try again." }, 503);
    }

    if (directorCreate) return json({ ok: true, clinic_id: account.clinic_id, created_by_director: true });
    if (googleCreate) return json({ ok: true, clinic_id: account.clinic_id, google_signup: true });

    const { error: passwordError } = await admin.auth.admin.updateUserById(registeredUserId, {
      password: await internalAuthPassword(account.clinic_id),
    });
    if (passwordError) {
      console.error("clinic-phone-register internal sign-in preparation failed", { code: passwordError.status, message: passwordError.message });
      return json({ ok: true, clinic_id: account.clinic_id, sign_in_required: true });
    }
    const session = await issuePhoneSession(admin, authEmail, account.clinic_id);
    if (!session) return json({ ok: true, clinic_id: account.clinic_id, sign_in_required: true });
    return json({ ok: true, clinic_id: account.clinic_id, ...session });
  } catch {
    if (googleCreate && createdClinicId) await cleanupGoogleRegistration(createdClinicId);
    else if (!googleCreate && registeredUserId) await admin.auth.admin.deleteUser(registeredUserId);
    return json({ error: "Registration could not be completed. Please try again." }, 503);
  }
});
