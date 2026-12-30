import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in to view the Clinic contact directory." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Clinic directory is not configured." }, 503);

  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  // Only Director/Manager/Admin/Lead staff may see every member's phone number.
  // Ordinary members see staff and only the peer roles currently enabled by the Director.
  const { data: grants, error: grantsError } = await admin
    .from("user_roles")
    .select("role, branch_id")
    .eq("user_id", auth.user.id);
  if (grantsError) return json({ error: "Your Clinic permissions could not be checked." }, 503);

  const staffRoles = new Set(["director", "manager", "admin", "lead", "lead_admin"]);
  const canCallAllMembers = (grants ?? []).some((grant: { role: string; branch_id?: string | null }) =>
    staffRoles.has(String(grant.role).toLowerCase()) && grant.branch_id == null);
  const isCustomerCare = (grants ?? []).some((grant: { role: string; branch_id?: string | null }) =>
    String(grant.role).toLowerCase() === "customer_care" && grant.branch_id == null) ||
    (Deno.env.get("CARE_STAFF_USER_IDS") ?? "").split(",").map(value => value.trim()).includes(auth.user.id);
  const { data: myIdentity, error: myIdentityError } = await admin.from("mc_clinic_identity_links")
    .select("clinic_id").eq("user_id", auth.user.id).maybeSingle();
  if (myIdentityError) return json({ error: "Your Clinic identity could not be checked." }, 503);
  let myRole = "unknown";
  if (myIdentity?.clinic_id) {
    const { data: myAccount, error: myAccountError } = await admin.from("mc_clinic_accounts")
      .select("account_role").eq("clinic_id", myIdentity.clinic_id).maybeSingle();
    if (myAccountError) return json({ error: "Your Clinic role could not be checked." }, 503);
    myRole = String(myAccount?.account_role ?? "unknown").toLowerCase();
  }
  const { data: callSettings, error: callSettingsError } = await admin.from("mc_app_settings")
    .select("call_customer_care_enabled,counselor_calls_enabled,call_parent_to_parent_enabled,call_teacher_to_teacher_enabled,call_student_to_student_enabled,call_parent_to_student_enabled,call_parent_to_teacher_enabled,call_teacher_to_student_enabled")
    .eq("id", true).maybeSingle();
  if (callSettingsError) return json({ error: "Call permissions could not be checked." }, 503);
  const customerCareEnabled = Boolean(callSettings?.call_customer_care_enabled && callSettings?.counselor_calls_enabled);
  const allowedPeerRoles = new Set<string>();
  if (myRole === "parent") {
    if (callSettings?.call_parent_to_parent_enabled) allowedPeerRoles.add("parent");
    if (callSettings?.call_parent_to_student_enabled) allowedPeerRoles.add("student");
    if (callSettings?.call_parent_to_teacher_enabled) allowedPeerRoles.add("teacher");
  } else if (myRole === "teacher") {
    if (callSettings?.call_teacher_to_teacher_enabled) allowedPeerRoles.add("teacher");
    if (callSettings?.call_parent_to_teacher_enabled) allowedPeerRoles.add("parent");
    if (callSettings?.call_teacher_to_student_enabled) allowedPeerRoles.add("student");
  } else if (myRole === "student") {
    if (callSettings?.call_student_to_student_enabled) allowedPeerRoles.add("student");
    if (callSettings?.call_parent_to_student_enabled) allowedPeerRoles.add("parent");
    if (callSettings?.call_teacher_to_student_enabled) allowedPeerRoles.add("teacher");
  }

  const { data, error } = await admin
    .from("mc_clinic_accounts")
    .select("clinic_id, full_name, phone, account_role, state, email, gender, age, academic_level, country, profile_photo_url, academic_track, created_at")
    .eq("account_status", "active")
    .not("phone", "is", null)
    .order("full_name", { ascending: true })
    .limit(2000);

  if (error) return json({ error: "The Clinic contact directory could not be loaded." }, 503);

  const clinicIds = (data ?? []).map((account) => account.clinic_id);
  const { data: identityRows, error: identityError } = clinicIds.length
    ? await admin.from("mc_clinic_identity_links").select("clinic_id,user_id").in("clinic_id", clinicIds)
    : { data: [], error: null };
  if (identityError) return json({ error: "Clinic call identities could not be loaded." }, 503);
  const userIdByClinicId = new Map((identityRows ?? []).map((row: {clinic_id:string;user_id:string}) => [row.clinic_id, row.user_id]));

  const contacts = (data ?? [])
    .filter((account) =>
      typeof account.phone === "string" &&
      account.phone.trim().length > 0 &&
      (canCallAllMembers || ["director", "manager", "admin", "lead", "lead_admin"].includes(String(account.account_role).toLowerCase()) || String(account.account_role).toLowerCase() === "customer_care" || allowedPeerRoles.has(String(account.account_role).toLowerCase()) || (isCustomerCare && customerCareEnabled && ["parent", "teacher", "student"].includes(String(account.account_role).toLowerCase())))
    )
    .map((account) => {
      const accountRole = String(account.account_role).toLowerCase();
      const managementTarget = ["director", "manager", "admin", "lead", "lead_admin"].includes(accountRole);
      const customerTarget = ["parent", "teacher", "student"].includes(accountRole);
      return {
      user_id: userIdByClinicId.get(account.clinic_id) ?? null,
      can_call: canCallAllMembers ? managementTarget || (isCustomerCare && customerCareEnabled && customerTarget) : isCustomerCare ? customerCareEnabled && customerTarget : allowedPeerRoles.has(accountRole),
      clinic_id: account.clinic_id,
      full_name: account.full_name,
      phone: canCallAllMembers || staffTarget ? account.phone : "",
      role: account.account_role,
      state: account.state,
      email: canCallAllMembers ? account.email : null,
      gender: canCallAllMembers ? account.gender : null,
      age: canCallAllMembers ? account.age : null,
      academic_level: canCallAllMembers ? account.academic_level : null,
      country: canCallAllMembers ? account.country : null,
      profile_photo_url: canCallAllMembers ? account.profile_photo_url : null,
      academic_track: canCallAllMembers ? account.academic_track : null,
      created_at: canCallAllMembers ? account.created_at : null,
    }; });

  return json({ ok: true, contacts, can_call_all_members: canCallAllMembers });
});
