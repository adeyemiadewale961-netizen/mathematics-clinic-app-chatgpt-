import { createClient } from "npm:@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const allowedQuestions = new Set([
  "first_school", "childhood_nickname", "first_teacher", "first_street", "first_pet", "first_book", "first_job",
]);
const normaliseAnswer = (value: string) => value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
const hmac = async (value: string, secret: string) => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
};

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Director recovery is not configured." }, 503);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const publicClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });

  const requireDirector = async () => {
    const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return { user: null, error: json({ error: "Sign in as Director first." }, 401) };
    const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: auth, error: authError } = await authClient.auth.getUser(token);
    if (authError || !auth.user) return { user: null, error: json({ error: "Your session has expired. Sign in again." }, 401) };
    const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
      .select("clinic_id,identity_kind").eq("user_id", auth.user.id).maybeSingle();
    if (identityError || identity?.clinic_id !== "MCA01" || identity.identity_kind !== "google_pin") return { user: null, error: json({ error: "Global Director permission is required." }, 403) };
    const { data: grant, error: grantError } = await admin.from("user_roles").select("id")
      .eq("user_id", auth.user.id).eq("role", "director").is("branch_id", null).maybeSingle();
    if (grantError) return { user: null, error: json({ error: "Director permission could not be verified." }, 503) };
    if (!grant) return { user: null, error: json({ error: "Global Director permission is required." }, 403) };
    return { user: auth.user, error: null };
  };

  const rateLimit = async (email: string, action: string) => {
    const bucketHash = await hmac("director_security:" + action + ":" + email, service);
    const { data, error } = await admin.rpc("mc_consume_auth_rate_limit", {
      p_bucket_hash: bucketHash, p_action: action, p_max_attempts: 5, p_window_seconds: 900,
    });
    if (error || !Array.isArray(data) || typeof data[0]?.allowed !== "boolean") return { error: json({ error: "Recovery protection is temporarily unavailable." }, 503) };
    if (!data[0].allowed) return { error: json({ error: "Too many attempts. Please wait before trying again." }, 429) };
    return { error: null };
  };

  const getDirectorAccount = async (email: string) => {
    const { data: account, error } = await admin.from("mc_clinic_accounts")
      .select("clinic_id,email,pin_hash,pin_hash_scheme,account_status")
      .eq("clinic_id", "MCA01").maybeSingle();
    if (error) return { account: null, error: json({ error: "Director account could not be checked." }, 503) };
    if (!account || account.account_status !== "active" || (account.email ?? "").trim().toLowerCase() !== email) {
      return { account: null, error: json({ error: "The recovery details could not be verified." }, 403) };
    }
    const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
      .select("user_id,identity_kind").eq("clinic_id", "MCA01").maybeSingle();
    if (identityError || !identity?.user_id || identity.identity_kind !== "google_pin") {
      return { account: null, error: json({ error: "Director sign-in identity could not be verified." }, 403) };
    }
    const { data: authUser, error: authUserError } = await admin.auth.admin.getUserById(identity.user_id);
    if (authUserError || (authUser.user?.email ?? "").trim().toLowerCase() !== email) {
      return { account: null, error: json({ error: "Director sign-in identity could not be verified." }, 403) };
    }
    const { data: grants, error: grantsError } = await admin.from("user_roles")
      .select("role,branch_id").eq("user_id", identity.user_id);
    if (grantsError) return { account: null, error: json({ error: "Director permissions could not be verified." }, 503) };
    if (!(grants ?? []).some((grant) => grant.role === "director" && grant.branch_id === null)) {
      return { account: null, error: json({ error: "Director permissions could not be verified." }, 403) };
    }
    return { account, error: null };
  };

  const verifyAnswers = async (answersValue: unknown) => {
    if (!Array.isArray(answersValue) || answersValue.length !== 3) return false;
    const answers = answersValue as Array<Record<string, unknown>>;
    const submitted = new Map<string, string>();
    for (const item of answers) {
      const key = typeof item.question_key === "string" ? item.question_key : "";
      const answer = typeof item.answer === "string" ? normaliseAnswer(item.answer) : "";
      if (!allowedQuestions.has(key) || answer.length < 3 || answer.length > 120 || submitted.has(key)) return false;
      submitted.set(key, answer);
    }
    const { data: rows, error } = await admin.from("mc_director_security_answers")
      .select("question_key,answer_hash").eq("clinic_id", "MCA01");
    if (error || !rows || rows.length !== 3 || submitted.size !== 3) return false;
    const checks = await Promise.all(rows.map(async (row) => {
      const answer = submitted.get(row.question_key);
      if (!answer) return false;
      try { return await bcrypt.compare(answer, row.answer_hash); } catch { return false; }
    }));
    return checks.every(Boolean);
  };

  const action = typeof body.action === "string" ? body.action : "";
  if (["get_questions", "save_questions", "reset_pin", "password_reset_email"].includes(action)) {
    return json({ error: "This legacy recovery route has been retired. Use the separate Director Lead Desk security controls in Profile." }, 410);
  }
  if (action === "get_questions" || action === "save_questions") {
    const auth = await requireDirector();
    if (auth.error || !auth.user) return auth.error ?? json({ error: "Director authentication required." }, 401);
    if (action === "get_questions") {
      const { data, error } = await admin.from("mc_director_security_answers")
        .select("question_key").eq("clinic_id", "MCA01").order("question_key");
      if (error) return json({ error: "Security questions could not be loaded." }, 503);
      return json({ question_keys: (data ?? []).map((row) => row.question_key) });
    }

    const currentPin = typeof body.current_pin === "string" ? body.current_pin : "";
    const answersValue = body.answers;
    const limited = await rateLimit(auth.user.email ?? auth.user.id, "director_security_enrollment");
    if (limited.error) return limited.error;
    if (!/^\d{4}$/.test(currentPin) || !Array.isArray(answersValue) || answersValue.length !== 3) {
      return json({ error: "Enter your current four-digit PIN and three security questions with answers." }, 400);
    }
    const { data: account, error: accountError } = await admin.from("mc_clinic_accounts")
      .select("account_status,pin_hash,pin_hash_scheme").eq("clinic_id", "MCA01").maybeSingle();
    if (accountError || account?.account_status !== "active" || !account?.pin_hash || account.pin_hash_scheme !== "bcrypt") {
      return json({ error: "Your Director PIN could not be verified." }, 503);
    }
    let pinMatches = false;
    try { pinMatches = await bcrypt.compare(currentPin, account.pin_hash); } catch { pinMatches = false; }
    if (!pinMatches) {
      await admin.rpc("mc_clinic_record_pin_failure_with_alert", { p_clinic_id: "MCA01", p_actor_user_id: auth.user.id, p_attempted_phone: null, p_attempted_phone_verified: false });
      return json({ error: "Your current PIN is incorrect." }, 403);
    }
    const { error: clearPinError } = await admin.rpc("mc_clinic_clear_pin_failures", { p_clinic_id: "MCA01" });
    if (clearPinError) return json({ error: "PIN verified, but the security counter could not be cleared." }, 503);

    const rows: Array<{ clinic_id: string; question_key: string; answer_hash: string; updated_by: string }> = [];
    const seen = new Set<string>();
    for (const item of answersValue as Array<Record<string, unknown>>) {
      const key = typeof item.question_key === "string" ? item.question_key : "";
      const answer = typeof item.answer === "string" ? normaliseAnswer(item.answer) : "";
      if (!allowedQuestions.has(key) || seen.has(key) || answer.length < 3 || answer.length > 120) {
        return json({ error: "Choose three different questions and enter answers of at least three characters." }, 400);
      }
      seen.add(key);
      rows.push({ clinic_id: "MCA01", question_key: key, answer_hash: await bcrypt.hash(answer, 12), updated_by: auth.user.id });
    }
    const { error: saveError } = await admin.from("mc_director_security_answers")
      .upsert(rows, { onConflict: "clinic_id,question_key" });
    if (saveError) return json({ error: "Your security answers could not be saved." }, 503);
    const { error: staleError } = await admin.from("mc_director_security_answers")
      .delete().eq("clinic_id", "MCA01").not("question_key", "in", "(" + [...seen].join(",") + ")");
    if (staleError) return json({ error: "Security answers were saved, but old question entries could not be cleared. Save the three questions again." }, 503);
    const { error: auditError } = await admin.from("mc_director_security_audit").insert({
      clinic_id: "MCA01", actor_user_id: auth.user.id, action: "security_questions_saved",
    });
    if (auditError) return json({ error: "Security questions were saved, but the audit record could not be written." }, 503);
    return json({ ok: true, message: "Your three security questions have been saved securely." });
  }

  if (action === "reset_pin" || action === "password_reset_email") {
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Enter the Director's registered email address." }, 400);
    const limited = await rateLimit(email, "director_security_recovery");
    if (limited.error) return limited.error;
    const { account, error: accountFailure } = await getDirectorAccount(email);
    if (accountFailure || !account) return accountFailure ?? json({ error: "Recovery details could not be verified." }, 403);
    const verified = await verifyAnswers(body.answers);
    if (!verified) return json({ error: "The security answers could not be verified. Please check them and try again." }, 403);

    if (action === "reset_pin") {
      const newPin = typeof body.new_pin === "string" ? body.new_pin : "";
      if (!/^\d{4}$/.test(newPin)) return json({ error: "Choose a new four-digit PIN." }, 400);
      const pinHash = await bcrypt.hash(newPin, 12);
      const { error: updateError } = await admin.from("mc_clinic_accounts").update({
        pin_hash: pinHash, pin_hash_scheme: "bcrypt", pin_hash_updated_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("clinic_id", "MCA01");
      if (updateError) return json({ error: "The Director PIN could not be reset." }, 503);
      const { error: clearError } = await admin.rpc("mc_clinic_clear_pin_failures", { p_clinic_id: "MCA01" });
      if (clearError) return json({ error: "The PIN was changed, but security counters could not be cleared. Contact support." }, 503);
      const { error: auditError } = await admin.from("mc_director_security_audit").insert({
        clinic_id: "MCA01", actor_user_id: null, action: "pin_reset_with_security_questions",
      });
      if (auditError) return json({ error: "The PIN was changed, but the audit record could not be saved. Contact support." }, 503);
      return json({ ok: true, message: "The Director PIN has been reset. Sign in again using the new PIN." });
    }

    const { error: resetError } = await publicClient.auth.resetPasswordForEmail(email);
    if (resetError) return json({ error: "The password reset email could not be sent. Check Supabase Auth email settings." }, 503);
    const { error: auditError } = await admin.from("mc_director_security_audit").insert({
      clinic_id: "MCA01", actor_user_id: null, action: "password_reset_email_sent",
    });
    if (auditError) return json({ error: "The email was requested, but the audit record could not be saved." }, 503);
    return json({ ok: true, message: "Security answers verified. A password reset link has been requested for the Director email." });
  }

  return json({ error: "Unsupported Director security action." }, 400);
});
