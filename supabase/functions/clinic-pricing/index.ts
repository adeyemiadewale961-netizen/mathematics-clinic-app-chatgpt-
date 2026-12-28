import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const code = /^[A-Z]{3}$/;
const country = /^[A-Z]{2}$/;
const serviceKey = /^[a-z0-9_]{2,80}$/;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "POST required." }, 405);
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !anon || !service) return reply({ error: "Pricing service is not configured." }, 503);
  const token = req.headers.get("Authorization")?.match(/^Bearer\\s+(.+)$/i)?.[1];
  if (!token) return reply({ error: "Sign in first." }, 401);
  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return reply({ error: "Your secure session has expired." }, 401);
  const actorId = auth.user.id;
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
    .select("clinic_id").eq("user_id", actorId).maybeSingle();
  if (identityError) return reply({ error: "Clinic identity could not be checked." }, 503);
  const { data: directorGrant, error: directorError } = await admin.from("user_roles")
    .select("id").eq("user_id", actorId).eq("role", "director").is("branch_id", null).maybeSingle();
  if (directorError) return reply({ error: "Director permission could not be checked." }, 503);
  const isDirector = Boolean(directorGrant && identity?.clinic_id === "MCA01");
  const { data: delegated, error: delegatedError } = await admin.from("mc_pricing_editor_grants")
    .select("can_edit_global,country_codes,enabled").eq("user_id", actorId).eq("enabled", true).maybeSingle();
  if (delegatedError) return reply({ error: "Pricing delegation could not be checked." }, 503);
  const canEditGlobal = isDirector || Boolean(delegated?.can_edit_global);
  const canEditCountry = (cc: string | null) => isDirector || canEditGlobal || Boolean(cc && delegated?.country_codes?.includes(cc));

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply({ error: "Invalid request body." }, 400); }
  const action = String(body.action ?? "");

  if (action === "set_tutorials_enabled") {
    if (!isDirector) return reply({ error: "Only the Global Director can enable or pause teacher-organised tutorials." }, 403);
    const enabled = body.enabled === true;
    if (enabled && (!Deno.env.get("LIVEKIT_API_KEY") || !Deno.env.get("LIVEKIT_API_SECRET") || !Deno.env.get("LIVEKIT_URL") || Deno.env.get("LIVEKIT_WEB_CLIENT_READY") !== "true")) return reply({ error: "Live tutorials cannot be enabled until LiveKit server credentials and the browser classroom client have both been configured and verified." }, 409);
    const { data: before } = await admin.from("mc_teacher_tutorial_live_settings").select("enabled").eq("singleton", true).maybeSingle();
    const { error } = await admin.from("mc_teacher_tutorial_live_settings").upsert({
      singleton: true, enabled, updated_by: actorId, updated_at: new Date().toISOString(),
    }, { onConflict: "singleton" });
    if (error) return reply({ error: "Teacher tutorial settings could not be updated." }, 503);
    const { error: auditError } = await admin.from("mc_pricing_audit_log").insert({
      actor_user_id: actorId, action: "set_tutorials_enabled",
      details: { before: Boolean(before?.enabled), after: enabled },
    });
    if (auditError) return reply({ error: "Setting changed but the audit record failed. Contact support." }, 503);
    return reply({ ok: true, enabled });
  }

  if (action === "generate_price_suggestions") {
    if (!isDirector) return reply({ error: "Only the Global Director can generate suggested international prices." }, 403);
    // Fetch a fresh NGN-base reference rate table at generation time.
    // This is an indicative mid-market guide, not a bank quote or payment-provider guarantee.
    let fx: { rates?: Record<string, number>; time_last_update_utc?: string; time_last_update_unix?: number; result?: string } | null = null;
    try {
      const response = await fetch("https://open.er-api.com/v6/latest/NGN", { headers: { "Accept": "application/json" }, signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error("FX provider returned HTTP " + response.status);
      fx = await response.json();
    } catch {
      return reply({ error:"The live exchange-rate provider is temporarily unavailable. No stale rate was substituted; please try again." },503);
    }
    if (!fx || fx.result !== "success" || !fx.rates || !Number.isFinite(Number(fx.time_last_update_unix))) {
      return reply({ error:"The exchange-rate provider returned an invalid or incomplete rate table." },503);
    }
    const rates = fx.rates;
    const rateAsOf = new Date(Number(fx.time_last_update_unix) * 1000).toISOString().slice(0,10);
    const [baseRows, currencies] = await Promise.all([
      admin.from("mc_service_prices").select("service_key,amount_minor,country_code").eq("currency_code","NGN").eq("active",true).is("effective_until",null),
      admin.from("mc_currency_catalog").select("currency_code,minor_unit").neq("currency_code","NGN")
    ]);
    if (baseRows.error || currencies.error) return reply({ error:"Base prices or currency catalogue could not be loaded." },503);
    const pending: Array<Record<string, unknown>> = [];
    const roundNice = (value:number) => {
      if (value <= 0) return 0;
      const step = value < 1 ? 1 : value < 10 ? 1 : value < 100 ? 5 : value < 1000 ? 10 : value < 10000 ? 100 : 1000;
      return Math.ceil(value / step) * step;
    };
    const baseByService = new Map<string, { service_key: string; amount_minor: number; country_code: string | null }>();
    for (const row of baseRows.data ?? []) {
      if (row.country_code !== null && row.country_code !== "NG") continue;
      const current = baseByService.get(row.service_key);
      if (!current || row.country_code === "NG") baseByService.set(row.service_key, row);
    }
    for (const base of baseByService.values()) for (const currency of currencies.data ?? []) {
      const rate = rates[currency.currency_code];
      if (!rate) continue;
      const digits = Number(currency.minor_unit ?? 2);
      const baseMajor = Number(base.amount_minor) / 100;
      const suggestedMajor = roundNice(baseMajor * rate);
      pending.push({
        service_key:base.service_key,currency_code:currency.currency_code,country_code:null,
        suggested_amount_minor:Math.round(suggestedMajor * Math.pow(10,digits)),
        base_amount_minor:Number(base.amount_minor),base_currency_code:"NGN",rate_per_ngn:rate,
        rate_source:"ExchangeRate-API live NGN reference feed",rate_as_of:rateAsOf,
        rounding_method:"Indicative mid-market conversion rounded upward to a simple local price",status:"pending"
      });
    }
    if (!pending.length) return reply({ ok:true,generated:0,suggestions:[] });
    const { error: clearError } = await admin.from("mc_service_price_suggestions").delete().eq("status","pending");
    if (clearError) return reply({ error:"Previous pending suggestions could not be refreshed." },503);
    const { error: insertError } = await admin.from("mc_service_price_suggestions").insert(pending);
    if (insertError) return reply({ error:"Suggested prices could not be saved: " + insertError.message },503);
    const { data:suggestions,error } = await admin.from("mc_service_price_suggestions")
      .select("id,service_key,currency_code,country_code,suggested_amount_minor,base_amount_minor,rate_per_ngn,rate_as_of,rounding_method,status")
      .eq("status","pending").order("service_key").order("currency_code").limit(1000);
    if (error) return reply({ error:"Suggestions were saved but could not be loaded." },503);
    return reply({ ok:true,generated:pending.length,suggestions:suggestions ?? [],rate_source:"ExchangeRate-API",rate_as_of:rateAsOf });
  }

  if (action === "dismiss_price_suggestion") {
    if (!isDirector) return reply({ error:"Only the Global Director can dismiss suggested prices." },403);
    const id = String(body.suggestion_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return reply({ error:"Invalid price suggestion." },400);
    const { error } = await admin.from("mc_service_price_suggestions").update({
      status:"dismissed",reviewed_at:new Date().toISOString(),reviewed_by:actorId
    }).eq("id",id).eq("status","pending");
    if (error) return reply({ error:"Suggestion could not be dismissed." },503);
    return reply({ ok:true });
  }

  if (action === "resolve_price") {
    const serviceKeyValue = String(body.service_key ?? "");
    const currencyCode = String(body.currency_code ?? "").toUpperCase();
    const countryCode = body.country_code == null ? null : String(body.country_code).toUpperCase();
    if (!serviceKey.test(serviceKeyValue) || !code.test(currencyCode) || (countryCode && !country.test(countryCode))) {
      return reply({ error: "Invalid service, currency or country." }, 400);
    }
    const { data: currencyRow, error: currencyError } = await admin.from("mc_currency_catalog")
      .select("currency_code,minor_unit,enabled,provider_supported").eq("currency_code", currencyCode).maybeSingle();
    if (currencyError) return reply({ error: "Currency availability could not be checked." }, 503);
    if (!currencyRow?.enabled || !currencyRow.provider_supported) return reply({ error: "This currency is not enabled for checkout with the configured payment provider." }, 409);
    const { data: priceRows, error: priceError } = await admin.from("mc_service_prices")
      .select("id,service_key,currency_code,country_code,amount_minor,effective_from,effective_until")
      .eq("service_key", serviceKeyValue).eq("currency_code", currencyCode).eq("active", true)
      .lte("effective_from", new Date().toISOString()).is("effective_until", null);
    if (priceError) return reply({ error: "Service price could not be loaded." }, 503);
    const selected = (priceRows ?? []).find((p) => p.country_code === countryCode) ??
      (priceRows ?? []).find((p) => p.country_code === null);
    if (!selected) return reply({ error: "No price has been configured for this service and currency." }, 404);
    return reply({ ok: true, price: selected, minor_unit: currencyRow.minor_unit, currency_code: currencyCode });
  }

  if (action === "catalog") {
    const [currencies, services, prices, tutorialSettings] = await Promise.all([
      admin.from("mc_currency_catalog").select("currency_code,currency_name,minor_unit,enabled,provider_supported,provider_notes").order("currency_name"),
      admin.from("mc_pricing_services").select("service_key,display_name,description,billing_unit,active").order("display_name"),
      admin.from("mc_service_prices").select("id,service_key,currency_code,country_code,amount_minor,active,effective_from,effective_until,created_at").order("created_at", { ascending: false }).limit(500),
      admin.from("mc_teacher_tutorial_live_settings").select("enabled").eq("singleton", true).maybeSingle(),
    ]);
    if (currencies.error || services.error || prices.error || tutorialSettings.error) return reply({ error: "Pricing catalogue could not be loaded." }, 503);
    const livekitConfiguration = {
      server_url: Boolean(Deno.env.get("LIVEKIT_URL")),
      api_key: Boolean(Deno.env.get("LIVEKIT_API_KEY")),
      api_secret: Boolean(Deno.env.get("LIVEKIT_API_SECRET")),
      browser_client: Deno.env.get("LIVEKIT_WEB_CLIENT_READY") === "true",
    };
    const livekitReady = Object.values(livekitConfiguration).every(Boolean);
    return reply({ ok: true, currencies: currencies.data, services: services.data, prices: prices.data, tutorials_enabled: Boolean(tutorialSettings.data?.enabled), livekit_ready: livekitReady, livekit_configuration: livekitConfiguration, can_edit_global: canEditGlobal, is_global_director: isDirector, editable_countries: isDirector || canEditGlobal ? ["*"] : delegated?.country_codes ?? [] });
  }

  if (action === "approved_teachers_for_demo") {
    if (!isDirector) return reply({ error: "Only the Global Director can assign teacher demo work." }, 403);
    const { data, error } = await admin.from("mc_teacher_profiles")
      .select("user_id,display_name,reference_id,demo_assignment_status,approved_teaching_level")
      .eq("status", "approved").order("display_name").limit(200);
    if (error) return reply({ error: "Approved teacher list could not be loaded." }, 503);
    const ids = (data ?? []).map((item) => item.user_id);
    const { data: identities, error: identityError } = ids.length ? await admin.from("mc_clinic_auth_identities")
      .select("user_id,clinic_id").in("user_id", ids) : { data: [], error: null };
    if (identityError) return reply({ error: "Teacher Clinic IDs could not be loaded." }, 503);
    return reply({ ok: true, teachers: (data ?? []).map((item) => ({
      ...item, clinic_id: identities?.find((identity) => identity.user_id === item.user_id)?.clinic_id ?? "",
    })) });
  }

  if (action === "teacher_documents") {
    if (!isDirector) return reply({ error: "Only the Global Director can review teacher documents." }, 403);
    const { data, error } = await admin.from("mc_teacher_application_documents")
      .select("id,user_id,document_type,storage_path,original_filename,review_status,review_note,uploaded_at")
      .eq("review_status", "pending").order("uploaded_at", { ascending: true }).limit(100);
    if (error) return reply({ error: "Teacher documents could not be loaded." }, 503);
    const ids = [...new Set((data ?? []).map((item) => item.user_id))];
    const { data: identities, error: identityError } = ids.length ? await admin.from("mc_clinic_auth_identities")
      .select("user_id,clinic_id").in("user_id", ids) : { data: [], error: null };
    if (identityError) return reply({ error: "Teacher identities could not be loaded." }, 503);
    const clinicIds = (identities ?? []).map((item) => item.clinic_id);
    const { data: accounts, error: accountError } = clinicIds.length ? await admin.from("mc_clinic_accounts")
      .select("clinic_id,full_name").in("clinic_id", clinicIds) : { data: [], error: null };
    if (accountError) return reply({ error: "Teacher names could not be loaded." }, 503);
    return reply({ ok: true, documents: (data ?? []).map((item) => ({
      ...item, clinic_id: identities?.find((identity) => identity.user_id === item.user_id)?.clinic_id ?? "",
      full_name: accounts?.find((account) => account.clinic_id === identities?.find((identity) => identity.user_id === item.user_id)?.clinic_id)?.full_name ?? "Teacher",
    })) });
  }

  if (action === "review_teacher_document") {
    if (!isDirector) return reply({ error: "Only the Global Director can review teacher documents." }, 403);
    const documentId = String(body.document_id ?? "");
    const decision = body.decision === "accept" ? "accepted" : body.decision === "reject" ? "rejected" : "";
    if (!/^[0-9a-f-]{36}$/i.test(documentId) || !decision) return reply({ error: "Choose a valid teacher document and review decision." }, 400);
    const { data: document, error: documentError } = await admin.from("mc_teacher_application_documents")
      .select("id,user_id,document_type,review_status").eq("id", documentId).maybeSingle();
    if (documentError || !document || document.review_status !== "pending") return reply({ error: "This teacher document is no longer pending review." }, 409);
    const { error } = await admin.from("mc_teacher_application_documents").update({
      review_status: decision, reviewed_by: actorId, reviewed_at: new Date().toISOString(),
      review_note: String(body.review_note ?? "").slice(0, 1000),
    }).eq("id", documentId).eq("review_status", "pending");
    if (error) return reply({ error: "Teacher document review could not be saved." }, 503);
    await admin.from("mc_pricing_audit_log").insert({
      actor_user_id: actorId, action: "review_teacher_document", target_user_id: document.user_id,
      details: { document_id: documentId, document_type: document.document_type, decision },
    });
    return reply({ ok: true, decision });
  }

  if (action === "pending_teacher_applications") {
    if (!isDirector) return reply({ error: "Only the Global Director can review teacher applications." }, 403);
    const { data, error } = await admin.from("mc_teacher_profiles")
      .select("user_id,display_name,qualification,subjects,highest_degree,course_of_study,teacher_type,state_of_residence,years_experience,strength_topics,weak_topics,requested_teaching_level,reference_id,teaches_mathematics,solve_difficult_questions_opt_in,lapel_microphone_owned,cv_document_path,supporting_document_paths,application_submitted_at,application_checklist")
      .eq("status", "pending").order("application_submitted_at", { ascending: true }).limit(100);
    if (error) return reply({ error: "Pending teacher applications could not be loaded." }, 503);
    const ids = (data ?? []).map((item) => item.user_id);
    const { data: identities, error: identityError } = ids.length ? await admin.from("mc_clinic_auth_identities")
      .select("user_id,clinic_id").in("user_id", ids) : { data: [], error: null };
    if (identityError) return reply({ error: "Teacher Clinic IDs could not be loaded." }, 503);
    const clinicIds = (identities ?? []).map((item) => item.clinic_id);
    const { data: accounts, error: accountError } = clinicIds.length ? await admin.from("mc_clinic_accounts")
      .select("clinic_id,full_name").in("clinic_id", clinicIds) : { data: [], error: null };
    if (accountError) return reply({ error: "Teacher account names could not be loaded." }, 503);
    return reply({ ok: true, applications: (data ?? []).map((item) => ({
      ...item, clinic_id: identities?.find((identity) => identity.user_id === item.user_id)?.clinic_id ?? "",
      full_name: accounts?.find((account) => account.clinic_id === identities?.find((identity) => identity.user_id === item.user_id)?.clinic_id)?.full_name ?? item.display_name,
    })) });
  }

  if (action === "review_teacher_application") {
    if (!isDirector) return reply({ error: "Only the Global Director can approve teacher applications." }, 403);
    const teacherId = String(body.teacher_user_id ?? "");
    const decision = body.decision === "approve" ? "approve" : body.decision === "reject" ? "reject" : "";
    const level = Number(body.approved_level);
    if (!/^[0-9a-f-]{36}$/i.test(teacherId) || !decision || (decision === "approve" && ![1,2,3].includes(level))) {
      return reply({ error: "Choose a valid teacher application, decision and one approved teaching level." }, 400);
    }
    const { data: profile, error: profileError } = await admin.from("mc_teacher_profiles")
      .select("status,requested_teaching_level,reference_id,cv_document_path").eq("user_id", teacherId).maybeSingle();
    if (profileError || !profile || profile.status !== "pending") return reply({ error: "This teacher application is no longer pending." }, 409);
    if (decision === "approve") {
      if (!profile.cv_document_path) return reply({ error: "The teacher must upload a CV before approval." }, 409);
      const { data: acceptedCv, error: cvError } = await admin.from("mc_teacher_application_documents")
        .select("id").eq("user_id", teacherId).eq("document_type", "cv").eq("review_status", "accepted").maybeSingle();
      if (cvError) return reply({ error: "CV verification status could not be checked." }, 503);
      if (!acceptedCv) return reply({ error: "A Director must accept the uploaded CV in the document verification queue before approving this teacher." }, 409);
    }
    const referenceId = profile.reference_id || "MCT-REF-" + crypto.randomUUID().replace(/-/g, "").slice(0,10).toUpperCase();
    const { error } = await admin.from("mc_teacher_profiles").update({
      status: decision === "approve" ? "approved" : "rejected",
      approved_teaching_level: decision === "approve" ? level : null,
      approved_by: actorId, approved_at: new Date().toISOString(), reference_id: referenceId,
      updated_at: new Date().toISOString(),
    }).eq("user_id", teacherId).eq("status", "pending");
    if (error) return reply({ error: "Teacher application decision could not be saved." }, 503);
    await admin.from("mc_pricing_audit_log").insert({
      actor_user_id: actorId, action: "review_teacher_application", target_user_id: teacherId,
      details: { decision, approved_level: decision === "approve" ? level : null, reference_id: referenceId },
    });
    return reply({ ok: true, decision, approved_level: decision === "approve" ? level : null, reference_id: referenceId });
  }

  if (action === "unassigned_teacher_levels") {
    if (!isDirector) return reply({ error: "Only the Global Director can assign initial teaching levels." }, 403);
    const { data, error } = await admin.from("mc_teacher_profiles")
      .select("user_id,display_name,qualification,subjects,highest_degree,course_of_study")
      .eq("status", "approved").is("approved_teaching_level", null).order("created_at", { ascending: true }).limit(100);
    if (error) return reply({ error: "Approved teachers awaiting level assignment could not be loaded." }, 503);
    const ids = (data ?? []).map((item) => item.user_id);
    const { data: identities, error: identityError } = ids.length ? await admin.from("mc_clinic_auth_identities")
      .select("user_id,clinic_id").in("user_id", ids) : { data: [], error: null };
    if (identityError) return reply({ error: "Teacher Clinic IDs could not be loaded." }, 503);
    const clinicIds = (identities ?? []).map((item) => item.clinic_id);
    const { data: accounts, error: accountError } = clinicIds.length ? await admin.from("mc_clinic_accounts")
      .select("clinic_id,full_name").in("clinic_id", clinicIds) : { data: [], error: null };
    if (accountError) return reply({ error: "Teacher account names could not be loaded." }, 503);
    return reply({ ok: true, teachers: (data ?? []).map((item) => ({
      ...item, clinic_id: identities?.find((identity) => identity.user_id === item.user_id)?.clinic_id ?? "",
      full_name: accounts?.find((account) => account.clinic_id === identities?.find((identity) => identity.user_id === item.user_id)?.clinic_id)?.full_name ?? item.display_name,
    })) });
  }

  if (action === "set_initial_teacher_level") {
    if (!isDirector) return reply({ error: "Only the Global Director can assign an initial teaching level." }, 403);
    const teacherId = String(body.teacher_user_id ?? "");
    const level = Number(body.level);
    if (!/^[0-9a-f-]{36}$/i.test(teacherId) || ![1,2,3].includes(level)) return reply({ error: "Choose a valid approved teacher and teaching level." }, 400);
    const { data: profile, error: profileError } = await admin.from("mc_teacher_profiles")
      .select("status,approved_teaching_level").eq("user_id", teacherId).maybeSingle();
    if (profileError || !profile || profile.status !== "approved" || profile.approved_teaching_level != null) return reply({ error: "This teacher is not eligible for initial level assignment." }, 409);
    const { error } = await admin.from("mc_teacher_profiles").update({
      approved_teaching_level: level, updated_at: new Date().toISOString(),
    }).eq("user_id", teacherId).is("approved_teaching_level", null);
    if (error) return reply({ error: "Initial teaching level could not be saved." }, 503);
    await admin.from("mc_pricing_audit_log").insert({
      actor_user_id: actorId, action: "set_initial_teacher_level", target_user_id: teacherId,
      details: { approved_teaching_level: level },
    });
    return reply({ ok: true, approved_teaching_level: level });
  }

  if (action === "level_requests") {
    if (!isDirector) return reply({ error: "Only the Global Director can review teaching-level requests." }, 403);
    const { data, error } = await admin.from("mc_teacher_level_requests")
      .select("id,teacher_user_id,current_level,requested_level,reason,status,created_at")
      .eq("status", "pending").order("created_at", { ascending: true }).limit(100);
    if (error) return reply({ error: "Teacher level requests could not be loaded." }, 503);
    const ids = (data ?? []).map((item) => item.teacher_user_id);
    const { data: identities, error: identityError } = ids.length ? await admin.from("mc_clinic_auth_identities")
      .select("user_id,clinic_id").in("user_id", ids) : { data: [], error: null };
    if (identityError) return reply({ error: "Teacher identities could not be loaded." }, 503);
    const clinicIds = (identities ?? []).map((item) => item.clinic_id);
    const { data: accounts, error: accountError } = clinicIds.length ? await admin.from("mc_clinic_accounts")
      .select("clinic_id,full_name").in("clinic_id", clinicIds) : { data: [], error: null };
    if (accountError) return reply({ error: "Teacher names could not be loaded." }, 503);
    const nameByUser = new Map((identities ?? []).map((item) => [item.user_id, accounts?.find((account) => account.clinic_id === item.clinic_id)?.full_name ?? "Teacher"]));
    return reply({ ok: true, requests: (data ?? []).map((item) => ({ ...item, teacher_name: nameByUser.get(item.teacher_user_id) ?? "Teacher" })) });
  }

  if (action === "review_level") {
    if (!isDirector) return reply({ error: "Only the Global Director can approve an additional teaching level." }, 403);
    const requestId = String(body.request_id ?? "");
    const decision = body.decision === "approve" ? "approved" : body.decision === "decline" ? "declined" : "";
    if (!/^[0-9a-f-]{36}$/i.test(requestId) || !decision) return reply({ error: "Choose a valid request and decision." }, 400);
    const { data: request, error: requestError } = await admin.from("mc_teacher_level_requests")
      .select("id,teacher_user_id,current_level,requested_level,status").eq("id", requestId).maybeSingle();
    if (requestError) return reply({ error: "Teaching-level request could not be checked." }, 503);
    if (!request || request.status !== "pending") return reply({ error: "This request has already been reviewed." }, 409);
    if (decision === "approved") {
      const { data: profile, error: profileReadError } = await admin.from("mc_teacher_profiles")
        .select("approved_teaching_level").eq("user_id", request.teacher_user_id).maybeSingle();
      if (profileReadError || !profile) return reply({ error: "Teacher profile could not be checked." }, 503);
      const { error: profileUpdateError } = await admin.from("mc_teacher_profiles")
        .update({ approved_teaching_level: request.requested_level, updated_at: new Date().toISOString() })
        .eq("user_id", request.teacher_user_id);
      if (profileUpdateError) return reply({ error: "Approved teaching level could not be updated." }, 503);
      const { error: requestUpdateError } = await admin.from("mc_teacher_level_requests").update({
        status: decision, reviewed_by: actorId, reviewed_at: new Date().toISOString(),
        review_note: String(body.review_note ?? "").slice(0, 1000), updated_at: new Date().toISOString(),
      }).eq("id", requestId).eq("status", "pending");
      if (requestUpdateError) {
        await admin.from("mc_teacher_profiles").update({ approved_teaching_level: profile.approved_teaching_level }).eq("user_id", request.teacher_user_id);
        return reply({ error: "Request approval could not be recorded. The previous teaching level was restored." }, 503);
      }
    } else {
      const { error } = await admin.from("mc_teacher_level_requests").update({
        status: decision, reviewed_by: actorId, reviewed_at: new Date().toISOString(),
        review_note: String(body.review_note ?? "").slice(0, 1000), updated_at: new Date().toISOString(),
      }).eq("id", requestId).eq("status", "pending");
      if (error) return reply({ error: "Request decision could not be saved." }, 503);
    }
    await admin.from("mc_pricing_audit_log").insert({
      actor_user_id: actorId, action: "review_teacher_level_request", target_user_id: request.teacher_user_id,
      details: { request_id: requestId, decision, previous_level: request.current_level, requested_level: request.requested_level },
    });
    return reply({ ok: true, decision });
  }

  if (action === "audit") {
    if (!isDirector && !delegated) return reply({ error: "Pricing audit access is restricted to authorised pricing editors." }, 403);
    const { data, error } = await admin.from("mc_pricing_audit_log").select("id,actor_user_id,action,service_key,currency_code,country_code,old_amount_minor,new_amount_minor,target_user_id,details,created_at").order("created_at", { ascending: false }).limit(100);
    if (error) return reply({ error: "Pricing audit history could not be loaded." }, 503);
    return reply({ ok: true, audit: data ?? [] });
  }

  if (!isDirector && action === "grant_editor") return reply({ error: "Only the Global Director can delegate pricing permissions." }, 403);
  if (action === "grant_editor") {
    const target = String(body.user_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(target) || target === actorId) return reply({ error: "Choose a valid other Director or staff account." }, 400);
    const canGlobal = body.can_edit_global === true;
    const countries = Array.isArray(body.country_codes) ? [...new Set(body.country_codes.map((x) => String(x).toUpperCase()))] : [];
    if (countries.some((x) => !country.test(x))) return reply({ error: "Country permissions must use two-letter country codes." }, 400);
    const { data: roleRows, error: roleError } = await admin.from("user_roles").select("role").eq("user_id", target);
    if (roleError) return reply({ error: "The target account's role could not be checked." }, 503);
    if (!(roleRows ?? []).some((r) => ["director", "admin", "lead"].includes(r.role))) return reply({ error: "Pricing access can only be delegated to authorised clinic staff or another Director." }, 403);
    const { error } = await admin.from("mc_pricing_editor_grants").upsert({
      user_id: target, can_edit_global: canGlobal, country_codes: countries, enabled: body.enabled !== false,
      granted_by: actorId, updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    if (error) return reply({ error: "Pricing permission could not be saved." }, 503);
    const { error: auditError } = await admin.from("mc_pricing_audit_log").insert({
      actor_user_id: actorId, action: "grant_editor", target_user_id: target,
      details: { can_edit_global: canGlobal, country_codes: countries, enabled: body.enabled !== false },
    });
    if (auditError) return reply({ error: "Permission saved, but its audit record failed. Contact support before further edits." }, 503);
    return reply({ ok: true });
  }

  if (action === "set_currency_provider") {
    if (!isDirector) return reply({ error: "Only the Global Director can change payment-provider currency availability." }, 403);
    const currencyCode = String(body.currency_code ?? "").toUpperCase();
    if (!code.test(currencyCode)) return reply({ error: "Invalid currency code." }, 400);
    const enabled = body.enabled === true;
    const supported = body.provider_supported === true;
    const providerNotes = String(body.provider_notes ?? "").trim().slice(0, 500);
    if (enabled && (!supported || providerNotes.length < 10)) return reply({ error: "A currency cannot be enabled until provider support is confirmed and the verification evidence is recorded." }, 409);
    const { data: previous } = await admin.from("mc_currency_catalog").select("enabled,provider_supported").eq("currency_code", currencyCode).maybeSingle();
    const { error } = await admin.from("mc_currency_catalog").update({
      enabled, provider_supported: supported, provider_notes: providerNotes, updated_at: new Date().toISOString(),
    }).eq("currency_code", currencyCode);
    if (error) return reply({ error: "Currency settings could not be updated." }, 503);
    const { error: auditError } = await admin.from("mc_pricing_audit_log").insert({
      actor_user_id: actorId, action: "set_currency_provider", currency_code: currencyCode,
      details: { before: previous, after: { enabled, provider_supported: supported, provider_notes: providerNotes } },
    });
    if (auditError) return reply({ error: "Currency changed but its audit record failed. Contact support before further changes." }, 503);
    return reply({ ok: true });
  }

  if (action === "set_price") {
    const serviceKeyValue = String(body.service_key ?? "");
    const currencyCode = String(body.currency_code ?? "").toUpperCase();
    const countryCode = body.country_code == null || body.country_code === "" ? null : String(body.country_code).toUpperCase();
    const amount = Number(body.amount_minor);
    if (!serviceKey.test(serviceKeyValue) || !code.test(currencyCode) || (countryCode && !country.test(countryCode)) || !Number.isSafeInteger(amount) || amount < 0 || amount > 9000000000000000) {
      return reply({ error: "Enter a valid service, currency, optional country and amount in minor currency units." }, 400);
    }
    if (!canEditCountry(countryCode)) return reply({ error: "You do not have permission to edit prices for this country." }, 403);
    const [serviceRow, currencyRow] = await Promise.all([
      admin.from("mc_pricing_services").select("service_key").eq("service_key", serviceKeyValue).maybeSingle(),
      admin.from("mc_currency_catalog").select("currency_code").eq("currency_code", currencyCode).maybeSingle(),
    ]);
    if (serviceRow.error || currencyRow.error) return reply({ error: "Pricing records could not be validated." }, 503);
    if (!serviceRow.data || !currencyRow.data) return reply({ error: "Unknown service or currency." }, 404);
    let previousQuery = admin.from("mc_service_prices").select("amount_minor,id")
      .eq("service_key", serviceKeyValue).eq("currency_code", currencyCode).eq("active", true).is("effective_until", null);
    previousQuery = countryCode ? previousQuery.eq("country_code", countryCode) : previousQuery.is("country_code", null);
    const { data: previousPrice, error: previousError } = await previousQuery.maybeSingle();
    if (previousError) return reply({ error: "The previous price could not be checked safely." }, 503);
    const { data: staged, error: insertError } = await admin.from("mc_service_prices").insert({
      service_key: serviceKeyValue, currency_code: currencyCode, country_code: countryCode,
      amount_minor: amount, active: false, created_by: actorId,
    }).select("id").single();
    if (insertError || !staged) return reply({ error: "The new price could not be staged." }, 503);
    let oldQuery = admin.from("mc_service_prices").update({ active: false, effective_until: new Date().toISOString() })
      .eq("service_key", serviceKeyValue).eq("currency_code", currencyCode).eq("active", true).is("effective_until", null);
    oldQuery = countryCode ? oldQuery.eq("country_code", countryCode) : oldQuery.is("country_code", null);
    const { error: retireError } = await oldQuery;
    if (retireError) {
      await admin.from("mc_service_prices").delete().eq("id", staged.id);
      return reply({ error: "The previous price could not be safely retired. No new price was activated." }, 503);
    }
    const { error: activateError } = await admin.from("mc_service_prices").update({ active: true }).eq("id", staged.id);
    if (activateError) return reply({ error: "The price was staged but could not be activated. Contact support before checkout." }, 503);
    const { error: auditError } = await admin.from("mc_pricing_audit_log").insert({
      actor_user_id: actorId, action: "set_price", service_key: serviceKeyValue, currency_code: currencyCode,
      country_code: countryCode, old_amount_minor: previousPrice?.amount_minor ?? null, new_amount_minor: amount, details: { price_id: staged.id, previous_price_id: previousPrice?.id ?? null },
    });
    if (auditError) return reply({ error: "Price activated, but the audit record failed. Contact support before further edits." }, 503);
    if (body.suggestion_id && /^[0-9a-f-]{36}$/i.test(String(body.suggestion_id))) {
      await admin.from("mc_service_price_suggestions").update({ status:"applied",reviewed_at:new Date().toISOString(),reviewed_by:actorId })
        .eq("id",String(body.suggestion_id)).eq("status","pending");
    }
    return reply({ ok: true, price_id: staged.id });
  }
  return reply({ error: "Unknown pricing action." }, 400);
});
