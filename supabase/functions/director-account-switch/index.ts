import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST required." }, 405);
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !anon || !service) return json({ error: "Account switching is not configured." }, 503);
  const token = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in with the Global Director account first." }, 401);
  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your Director session has expired." }, 401);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const action = String(body.action ?? "");
  const isReturnAction = action === "restore" || action === "restore_status";
  const { data: grant, error: grantError } = await admin.from("user_roles").select("role,branch_id")
    .eq("user_id", auth.user.id).eq("role", "director").is("branch_id", null).maybeSingle();
  if (grantError) return json({ error: "Director permission could not be verified." }, 503);
  if (!grant && !isReturnAction) return json({ error: "Only the Global Director can switch into another account." }, 403);
  if (action === "restore_status") {
    const { data: prior, error: priorError } = await admin.from("mc_director_account_switch_audit")
      .select("id").eq("target_user_id", auth.user.id).eq("action", "switch_token_issued")
      .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (priorError) return json({ error: "The Director return session could not be checked." }, 503);
    return json({ ok: true, can_restore: Boolean(prior) });
  }
  if (action === "restore") {
    // A refresh destroys the browser-only saved Director session. Allow the
    // exact account previously opened by a Director to request a one-time return.
    const { data: prior, error: priorError } = await admin.from("mc_director_account_switch_audit")
      .select("id,director_user_id,target_user_id,created_at")
      .eq("target_user_id", auth.user.id)
      .eq("action", "switch_token_issued")
      .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (priorError) return json({ error: "The Director return session could not be checked." }, 503);
    if (!prior) return json({ error: "There is no active Director testing session to return to. Please sign in with your Director Clinic ID and PIN." }, 404);
    const { data: director, error: directorError } = await admin.auth.admin.getUserById(prior.director_user_id);
    if (directorError || !director.user?.email) return json({ error: "The original Director account could not be restored. Please sign in with the Director Clinic ID and PIN." }, 409);
    const { data: directorGrant, error: directorGrantError } = await admin.from("user_roles").select("role")
      .eq("user_id", prior.director_user_id).eq("role", "director").is("branch_id", null).maybeSingle();
    if (directorGrantError || !directorGrant) return json({ error: "The original account no longer has Global Director permission." }, 403);
    const { data: link, error: linkError } = await admin.auth.admin.generateLink({
      type: "magiclink", email: director.user.email,
    });
    if (linkError || !link.properties?.hashed_token) return json({ error: "A secure Director return link could not be created. Please sign in with your Director Clinic ID and PIN." }, 503);
    const { data: claimed, error: claimError } = await admin.from("mc_director_account_switch_audit")
      .update({ action: "director_restore_token_issued" })
      .eq("id", prior.id).eq("action", "switch_token_issued")
      .select("id").maybeSingle();
    if (claimError || !claimed) return json({ error: "This Director return link has already been used. Please sign in with your Director Clinic ID and PIN." }, 409);
    return json({ ok: true, hashed_token: link.properties.hashed_token });
  }
  if (action === "resume_target") {
    if (!grant) return json({ error: "Only the Global Director can reopen a previously selected member account." }, 403);
    const clinicId = String(body.clinic_id ?? "").trim().toUpperCase().replace(/\\s+/g, "");
    if (!/^[A-Z]{2,5}0*\\d{1,12}$/.test(clinicId)) return json({ error: "Choose a valid previously opened Clinic ID." }, 400);
    const { data: history, error: historyError } = await admin.from("mc_director_account_switch_audit")
      .select("id,target_role").eq("director_user_id", auth.user.id).eq("target_clinic_id", clinicId)
      .eq("action", "switch_token_issued").order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (historyError) return json({ error: "Your account history could not be verified." }, 503);
    if (!history) return json({ error: "This account is not in your Director testing history. Open it by Clinic ID first." }, 404);
    const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
      .select("user_id").eq("clinic_id", clinicId).maybeSingle();
    if (identityError || !identity) return json({ error: "This member no longer has a linked secure sign-in." }, 404);
    const { data: member, error: memberError } = await admin.auth.admin.getUserById(identity.user_id);
    if (memberError || !member.user?.email) return json({ error: "This member's secure sign-in identity could not be reopened." }, 409);
    const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email: member.user.email });
    if (linkError || !link.properties?.hashed_token) return json({ error: "A secure member sign-in could not be prepared." }, 503);
    return json({ ok: true, hashed_token: link.properties.hashed_token, account_role: history.target_role, clinic_id: clinicId });
  }
  if (action === "audit") {
    const { data: audit, error: auditError } = await admin.from("mc_director_account_switch_audit")
      .select("id,target_clinic_id,target_role,action,created_at")
      .eq("director_user_id", auth.user.id).order("created_at", { ascending: false }).limit(100);
    if (auditError) return json({ error: "Account-switch history could not be loaded." }, 503);
    const latestByClinic = new Map<string, typeof audit[number]>();
    for (const entry of audit ?? []) {
      if (!latestByClinic.has(entry.target_clinic_id)) latestByClinic.set(entry.target_clinic_id, entry);
    }
    const recent = [...latestByClinic.values()];
    const ids = recent.map((entry) => entry.target_clinic_id);
    const { data: accounts, error: accountsError } = ids.length
      ? await admin.from("mc_clinic_accounts").select("clinic_id,full_name,account_role,account_status").in("clinic_id", ids)
      : { data: [], error: null };
    if (accountsError) return json({ error: "Account names could not be loaded for your history." }, 503);
    const byClinic = new Map((accounts ?? []).map((account) => [account.clinic_id, account]));
    return json({ ok: true, audit: recent.map((entry) => ({
      ...entry,
      full_name: byClinic.get(entry.target_clinic_id)?.full_name ?? "Name unavailable",
      account_status: byClinic.get(entry.target_clinic_id)?.account_status ?? "unknown",
    })) });
  }
  const clinicId = String(body.clinic_id ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (action !== "switch" || !/^[A-Z]{2,5}0*\d{1,12}$/.test(clinicId)) return json({ error: "Enter a valid Mathematics Clinic ID." }, 400);
  const { data: account, error: accountError } = await admin.from("mc_clinic_accounts")
    .select("clinic_id,account_role,account_status").eq("clinic_id", clinicId).maybeSingle();
  if (accountError) return json({ error: "The selected account could not be checked." }, 503);
  if (!account || account.account_status !== "active") return json({ error: "That Clinic account was not found or is not active." }, 404);
  const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
    .select("user_id").eq("clinic_id", clinicId).maybeSingle();
  if (identityError || !identity?.user_id) return json({ error: "This account has no active secure sign-in identity." }, 404);
  if (identity.user_id === auth.user.id) return json({ error: "You are already signed in to this account." }, 409);
  const { data: target, error: targetError } = await admin.auth.admin.getUserById(identity.user_id);
  if (targetError || !target.user?.email) return json({ error: "The selected account cannot be securely opened because its sign-in identity is incomplete." }, 409);
  const { count: recentSwitches, error: rateError } = await admin.from("mc_director_account_switch_audit")
    .select("id", { count: "exact", head: true })
    .eq("director_user_id", auth.user.id)
    .gte("created_at", new Date(Date.now() - 10 * 60 * 1000).toISOString());
  if (rateError) return json({ error: "Account-switch security checks are temporarily unavailable." }, 503);
  if ((recentSwitches ?? 0) >= 20) return json({ error: "For security, please wait before opening more accounts." }, 429);

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: target.user.email,
  });
  if (linkError || !link.properties?.hashed_token) return json({ error: "A secure temporary sign-in could not be created for this account." }, 503);

  const { error: auditError } = await admin.from("mc_director_account_switch_audit").insert({
    director_user_id: auth.user.id,
    target_user_id: identity.user_id,
    target_clinic_id: account.clinic_id,
    target_role: account.account_role,
    action: "switch_token_issued",
  });
  if (auditError) return json({ error: "The account switch could not be audited, so access was not granted." }, 503);
  return json({ ok: true, hashed_token: link.properties.hashed_token, account_role: account.account_role, clinic_id: account.clinic_id });
});
