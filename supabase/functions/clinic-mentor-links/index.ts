import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
type Account = { clinic_id: string; account_role: string; account_status: string; full_name: string };
Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sign in to manage teacher–student links." }, 401);
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Mentor linking is not configured." }, 503);
  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your sign-in could not be verified." }, 401);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid mentor request." }, 400); }
  const userId = auth.user.id;
  const text = (value: unknown, max = 200) => typeof value === "string" ? value.trim().slice(0, max) : "";
  const { data: identity } = await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id", userId).eq("identity_kind", "phone_pin").maybeSingle();
  const { data: own } = identity?.clinic_id
    ? await admin.from("mc_clinic_accounts").select("clinic_id,account_role,account_status,full_name").eq("clinic_id", identity.clinic_id).maybeSingle()
    : { data: null };
  const settings = async () => {
    const { data, error } = await admin.from("mc_relationship_settings").select("parent_links_enabled,teacher_links_enabled").eq("id", true).maybeSingle();
    if (error) throw new Error("Relationship settings could not be checked.");
    return { parent_links_enabled: data?.parent_links_enabled !== false, teacher_links_enabled: data?.teacher_links_enabled !== false };
  };
  const notify = async (recipient: string, title: string, message: string, payload: Record<string, unknown>, key: string) => {
    await admin.from("mc_notifications").insert({ user_id: recipient, category: "teacher_mentoring", title, body: message, payload, scheduled_for: new Date().toISOString(), idempotency_key: key });
  };
  const approvedTeacher = async (clinicId: string) => {
    const { data: account } = await admin.from("mc_clinic_accounts").select("account_role,account_status").eq("clinic_id", clinicId).maybeSingle();
    if (account?.account_role !== "teacher" || account.account_status !== "active") return null;
    const { data: teacherIdentity } = await admin.from("mc_clinic_auth_identities").select("user_id").eq("clinic_id", clinicId).eq("identity_kind", "phone_pin").maybeSingle();
    if (!teacherIdentity?.user_id) return null;
    const { data: profile } = await admin.from("mc_teacher_profiles").select("status").eq("user_id", teacherIdentity.user_id).maybeSingle();
    return profile?.status === "approved" ? teacherIdentity.user_id : null;
  };
  if (body.action === "relationship_settings") {
    if (!own || own.account_status !== "active") return json({ error: "An active Clinic account is required." }, 403);
    try { return json({ ok: true, settings: await settings() }); }
    catch (error) { return json({ error: error instanceof Error ? error.message : "Settings unavailable." }, 503); }
  }
  const parentReadActions = new Set(["parent_list_teachers", "parent_list_tasks"]);
  if (!own || own.account_status !== "active" || (!["teacher", "student"].includes(own.account_role) && !(own.account_role === "parent" && parentReadActions.has(String(body.action))))) {
    return json({ error: "This mentoring area is not available to your account." }, 403);
  }
  let enabled: { parent_links_enabled: boolean; teacher_links_enabled: boolean };
  try { enabled = await settings(); } catch (error) { return json({ error: error instanceof Error ? error.message : "Settings unavailable." }, 503); }
  if (!enabled.teacher_links_enabled && body.action !== "relationship_settings") return json({ error: "Teacher–student mentoring has been temporarily disabled by the Director." }, 403);
  if (body.action === "capacity_status") {
    if (own.account_role !== "teacher") return json({ error: "Only teachers have mentee capacity settings." }, 403);
    const [{ data: profile }, { data: requests }, { data: rank }, { data: earnedCapacity }, { count }, { data: completedRows, error: completedError }] = await Promise.all([
      admin.from("mc_teacher_profiles").select("status,application_submitted_at").eq("user_id", userId).maybeSingle(),
      admin.from("mc_teacher_capacity_requests").select("id,requested_capacity,amount_ngn,payment_status,status,admin_note,created_at").eq("teacher_user_id", userId).order("created_at", { ascending: false }).limit(5),
      admin.rpc("mc_teacher_rank", { p_user_id: userId }),
      admin.rpc("mc_teacher_earned_mentee_capacity", { p_user_id: userId }),
      admin.from("mc_teacher_student_links").select("id", { count: "exact", head: true }).eq("teacher_clinic_id", own.clinic_id).eq("status", "active"),
      admin.from("mc_competition_entries").select("competition_id,mc_competition_stages!inner(status)").eq("user_id", userId),
    ]);
    if (completedError) return json({ error: "Your completed competition history could not be checked." }, 503);
    const completedCompetitions = [...new Set((completedRows ?? []).filter((row: Record<string, unknown>) => {
      const stage = row.mc_competition_stages as Record<string, unknown> | null;
      return stage?.status === "completed";
    }).map((row: Record<string, unknown>) => String(row.competition_id)))].length;
    return json({ ok: true, rank: Number(rank ?? 1), active_mentees: count ?? 0, capacity: Number(earnedCapacity ?? 2), completed_competitions: completedCompetitions, credentials_submitted: Boolean(profile?.application_submitted_at), application_status: profile?.status ?? "not_submitted", requests: requests ?? [] });
  }
  if (body.action === "request_capacity_expansion") {
    if (own.account_role !== "teacher" || !await approvedTeacher(own.clinic_id)) return json({ error: "Only approved teachers can request a capacity increase." }, 403);
    const requested = Number(body.requested_capacity);
    if (!Number.isInteger(requested) || requested < 1 || requested > 10000) return json({ error: "Choose a capacity greater than your current limit and no more than 10,000." }, 400);
    const { data: profile } = await admin.from("mc_teacher_profiles").select("mentee_capacity").eq("user_id", userId).maybeSingle();
    const { data: settingsRow } = await admin.from("mc_teacher_capacity_settings").select("default_capacity,expansion_price_ngn").eq("id", true).maybeSingle();
    const current = Number(profile?.mentee_capacity ?? settingsRow?.default_capacity ?? 20);
    if (requested <= current) return json({ error: "Your requested capacity must be higher than your current limit." }, 400);
    const { data: pending } = await admin.from("mc_teacher_capacity_requests").select("id").eq("teacher_user_id", userId).eq("status", "pending").limit(1).maybeSingle();
    if (pending) return json({ error: "You already have a capacity expansion request awaiting payment confirmation or Director review." }, 409);
    const fee = Number(settingsRow?.expansion_price_ngn ?? 1000);
    const { data: created, error } = await admin.from("mc_teacher_capacity_requests").insert({ teacher_user_id: userId, requested_capacity: requested, amount_ngn: fee, payment_status: "pending", status: "pending" }).select("id,requested_capacity,amount_ngn,payment_status,status").single();
    if (error || !created) return json({ error: "Your capacity expansion request could not be saved." }, 503);
    return json({ ok: true, request: created, message: "Your request is saved. The Director will confirm the ₦" + fee + " payment and approve the new limit." }, 201);
  }
  if (body.action === "admin_list_capacity_requests" || body.action === "admin_update_capacity_settings") {
    const { data: grants } = await admin.from("user_roles").select("role,branch_id").eq("user_id", userId);
    if (!(grants ?? []).some((g: Record<string, unknown>) => ["director", "lead", "admin"].includes(String(g.role)) && g.branch_id === null)) return json({ error: "Only the Global Director or an authorised global administrator can manage teacher capacity." }, 403);
    if (body.action === "admin_update_capacity_settings") {
      const defaultCapacity = Number(body.default_capacity), expansionPrice = Number(body.expansion_price_ngn);
      if (!Number.isInteger(defaultCapacity) || defaultCapacity < 1 || defaultCapacity > 10000 || !Number.isInteger(expansionPrice) || expansionPrice < 0 || expansionPrice > 100000000) return json({ error: "Enter a valid default capacity and expansion price." }, 400);
      const { data, error } = await admin.from("mc_teacher_capacity_settings").update({ default_capacity: defaultCapacity, expansion_price_ngn: expansionPrice, updated_by: userId, updated_at: new Date().toISOString() }).eq("id", true).select("*").single();
      if (error) return json({ error: "Teacher capacity settings could not be saved." }, 503);
      await admin.from("mc_teacher_profiles").update({ mentee_capacity: defaultCapacity }).eq("mentee_capacity_is_custom", false);
      return json({ ok: true, settings: data });
    }
    const [{ data: requests, error }, { data: settingsRow }] = await Promise.all([
      admin.from("mc_teacher_capacity_requests").select("*").eq("status", "pending").order("created_at", { ascending: true }).limit(200),
      admin.from("mc_teacher_capacity_settings").select("*").eq("id", true).maybeSingle(),
    ]);
    if (error) return json({ error: "Teacher capacity requests could not be loaded." }, 503);
    const userIds = [...new Set((requests ?? []).map((x: Record<string, unknown>) => String(x.teacher_user_id)))];
    const { data: identities } = userIds.length ? await admin.from("mc_clinic_auth_identities").select("user_id,clinic_id").in("user_id", userIds).eq("identity_kind", "phone_pin") : { data: [] };
    const clinics = (identities ?? []).map((x: Record<string, unknown>) => String(x.clinic_id));
    const { data: accounts } = clinics.length ? await admin.from("mc_clinic_accounts").select("clinic_id,full_name").in("clinic_id", clinics) : { data: [] };
    const nameByUser = new Map((identities ?? []).map((x: Record<string, unknown>) => [String(x.user_id), String((accounts ?? []).find((a: Record<string, unknown>) => a.clinic_id === x.clinic_id)?.full_name ?? "Teacher") + " · " + String(x.clinic_id)]));
    return json({ ok: true, requests: (requests ?? []).map((x: Record<string, unknown>) => ({ ...x, teacher_label: nameByUser.get(String(x.teacher_user_id)) ?? "Teacher" })), settings: settingsRow });
  }
  if (body.action === "admin_review_capacity_expansion") {
    const { data: grants } = await admin.from("user_roles").select("role,branch_id").eq("user_id", userId);
    if (!(grants ?? []).some((g: Record<string, unknown>) => ["director", "lead", "admin"].includes(String(g.role)) && g.branch_id === null)) return json({ error: "Only the Global Director or an authorised global administrator can approve capacity increases." }, 403);
    const requestId = text(body.request_id, 64), decision = String(body.decision ?? ""), note = text(body.admin_note, 500);
    if (!/^[0-9a-f-]{36}$/i.test(requestId) || !["approve", "reject"].includes(decision)) return json({ error: "Choose a valid capacity request and decision." }, 400);
    const { data: capacityRequest } = await admin.from("mc_teacher_capacity_requests").select("*").eq("id", requestId).eq("status", "pending").maybeSingle();
    if (!capacityRequest) return json({ error: "This capacity request is no longer pending." }, 404);
    if (decision === "approve" && body.payment_confirmed !== true) return json({ error: "Confirm that the ₦" + capacityRequest.amount_ngn + " payment has been received before approving the increase." }, 402);
    const nextStatus = decision === "approve" ? "approved" : "rejected";
    const { error: updateError } = await admin.from("mc_teacher_capacity_requests").update({ payment_status: decision === "approve" ? "confirmed" : "rejected", status: nextStatus, admin_note: note || null, reviewed_by: userId, reviewed_at: new Date().toISOString() }).eq("id", requestId).eq("status", "pending");
    if (updateError) return json({ error: "The capacity request could not be reviewed." }, 503);
    if (decision === "approve") {
      const { error: profileError } = await admin.from("mc_teacher_profiles").update({ mentee_capacity: capacityRequest.requested_capacity, mentee_capacity_is_custom: true }).eq("user_id", capacityRequest.teacher_user_id);
      if (profileError) return json({ error: "Payment was confirmed but the teacher capacity could not be updated. Please retry the approval." }, 503);
    }
    await admin.from("mc_director_audit_log").insert({ actor_user_id: userId, action: "teacher_capacity_" + nextStatus, target_type: "teacher_capacity_request", target_id: requestId, details: { requested_capacity: capacityRequest.requested_capacity, amount_ngn: capacityRequest.amount_ngn, payment_confirmed: decision === "approve", note } });
    return json({ ok: true, status: nextStatus, requested_capacity: capacityRequest.requested_capacity });
  }

  if (body.action === "teacher_profile_status") {
    if (own.account_role !== "teacher") return json({ error: "Teacher profile information is available only to teacher accounts." }, 403);
    const { data: profile, error } = await admin.from("mc_teacher_profiles")
      .select("status,highest_degree,teacher_type,course_of_study,teaches_mathematics,solve_difficult_questions_opt_in,lapel_microphone_owned,lapel_microphone_verified_at")
      .eq("user_id", userId).maybeSingle();
    if (error || !profile) return json({ error: "Your teacher application could not be loaded." }, 503);
    return json({ ok: true, profile });
  }
  if (body.action === "request_link") {
    const otherId = text(body.other_clinic_id, 32).toUpperCase().replace(/\s+/g, "");
    if (!/^MCT[0-9]{2,8}$/.test(own.account_role === "student" ? otherId : "MCT00") && own.account_role === "student") return json({ error: "Enter the teacher's valid Clinic ID (MCT followed by the number)." }, 400);
    if (!/^MCS[0-9]{2,8}$/.test(own.account_role === "teacher" ? otherId : "MCS00") && own.account_role === "teacher") return json({ error: "Enter the student's valid Clinic ID (MCS followed by the number)." }, 400);
    if (!otherId || otherId === own.clinic_id) return json({ error: "Enter the other person's Clinic ID." }, 400);
    const otherRole = own.account_role === "teacher" ? "student" : "teacher";
    const { data: other } = await admin.from("mc_clinic_accounts").select("clinic_id,account_role,account_status,full_name").eq("clinic_id", otherId).maybeSingle();
    if (!other || other.account_role !== otherRole || other.account_status !== "active") return json({ error: otherRole === "teacher" ? "No active teacher account was found with that Clinic ID." : "No active student account was found with that Clinic ID." }, 404);
    const teacherClinic = own.account_role === "teacher" ? own.clinic_id : other.clinic_id;
    const studentClinic = own.account_role === "student" ? own.clinic_id : other.clinic_id;
    const requesterIsTeacher = own.account_role === "teacher";
    {
      const { data: teacherIdentity } = await admin.from("mc_clinic_auth_identities").select("user_id").eq("clinic_id", teacherClinic).eq("identity_kind", "phone_pin").maybeSingle();
      const [{ data: capacityData }, { count: activeCount }] = await Promise.all([
        teacherIdentity?.user_id ? admin.rpc("mc_teacher_earned_mentee_capacity", { p_user_id: teacherIdentity.user_id }) : Promise.resolve({ data: 2 }),
        admin.from("mc_teacher_student_links").select("id", { count: "exact", head: true }).eq("teacher_clinic_id", teacherClinic).eq("status", "active"),
      ]);
      const capacity = Number(capacityData ?? 2);
      if ((activeCount ?? 0) >= capacity) return json({ error: "This teacher has reached the current limit of " + capacity + " active mentees. The teacher must request a paid capacity increase before another student can connect.", capacity_limit: capacity, earned_competition_places: Math.max(0, capacity - 2) }, 409);
    }
    const { data: existing, error: lookupError } = await admin.from("mc_teacher_student_links").select("id,status,requested_by_user_id").eq("teacher_clinic_id", teacherClinic).eq("student_clinic_id", studentClinic).maybeSingle();
    if (lookupError) return json({ error: "The existing mentoring link could not be checked." }, 503);
    if (existing?.status === "active") return json({ error: "These teacher and student accounts are already linked." }, 409);
    if (existing?.status === "pending_confirmation") return json({ ok: true, request_id: existing.id, message: "A request is already waiting for the other account to confirm." });
    let requestId = "";
    if (existing) {
      const { data, error } = await admin.from("mc_teacher_student_links").update({ requested_by_user_id: userId, status: "pending_confirmation", updated_at: new Date().toISOString(), confirmed_at: null, revoked_at: null }).eq("id", existing.id).select("id").single();
      if (error || !data) return json({ error: "The mentoring request could not be restarted." }, 503);
      requestId = data.id;
    } else {
      const { data, error } = await admin.from("mc_teacher_student_links").insert({ teacher_clinic_id: teacherClinic, student_clinic_id: studentClinic, requested_by_user_id: userId, status: "pending_confirmation" }).select("id").single();
      if (error || !data) return json({ error: "The mentoring request could not be created." }, 503);
      requestId = data.id;
    }
    const recipientClinic = requesterIsTeacher ? studentClinic : teacherClinic;
    const { data: recipient } = await admin.from("mc_clinic_auth_identities").select("user_id").eq("clinic_id", recipientClinic).eq("identity_kind", "phone_pin").maybeSingle();
    if (recipient?.user_id) await notify(recipient.user_id, "Teacher–student mentoring request", own.full_name + " wants to connect with your Mathematics Clinic account. Open the Teachers/Mentees area to accept or decline.", { type: "mentor_link_request", request_id: requestId }, "mentor-link-request:" + requestId + ":" + recipient.user_id + ":" + Date.now());
    if (requesterIsTeacher) {
      const { data: familyLinks, error: familyError } = await admin.from("mc_parent_child_links").select("parent_clinic_id").eq("child_clinic_id", studentClinic);
      if (familyError) return json({ error: "The teacher request was created, but parent notifications could not be prepared. Please refresh." }, 503);
      for (const familyLink of familyLinks ?? []) {
        const { data: parentIdentity } = await admin.from("mc_clinic_auth_identities").select("user_id").eq("clinic_id", familyLink.parent_clinic_id).eq("identity_kind", "phone_pin").maybeSingle();
        if (parentIdentity?.user_id) await notify(parentIdentity.user_id, "Teacher link request for your child", own.full_name + " has requested to connect with your child " + String(other.full_name) + ". Your child must confirm the request before the teacher is linked.", { type: "child_teacher_link_request", request_id: requestId, child_clinic_id: studentClinic, teacher_clinic_id: teacherClinic }, "child-teacher-link-request:" + requestId + ":" + parentIdentity.user_id);
      }
    }
    return json({ ok: true, request_id: requestId, message: "Request sent. The other account must confirm it. The request does not expire." });
  }

  if (body.action === "list_link_requests") {
    const column = own.account_role === "teacher" ? "teacher_clinic_id" : "student_clinic_id";
    const { data, error } = await admin.from("mc_teacher_student_links").select("id,teacher_clinic_id,student_clinic_id,status,created_at,requested_by_user_id").eq(column, own.clinic_id).eq("status", "pending_confirmation").order("created_at", { ascending: false }).limit(100);
    if (error) return json({ error: "Mentoring requests could not be loaded." }, 503);
    const requests = await Promise.all((data ?? []).map(async (row) => {
      const otherClinic = own.account_role === "teacher" ? row.student_clinic_id : row.teacher_clinic_id;
      const { data: other } = await admin.from("mc_clinic_accounts").select("full_name").eq("clinic_id", otherClinic).maybeSingle();
      return { ...row, other_name: other?.full_name ?? "Clinic member", other_clinic_id: otherClinic, can_accept: row.requested_by_user_id !== userId };
    }));
    return json({ ok: true, requests });
  }

  if (body.action === "accept_link_request" || body.action === "decline_link_request") {
    const requestId = text(body.request_id, 64);
    const column = own.account_role === "teacher" ? "teacher_clinic_id" : "student_clinic_id";
    const { data: link, error } = await admin.from("mc_teacher_student_links").select("*").eq("id", requestId).eq(column, own.clinic_id).eq("status", "pending_confirmation").maybeSingle();
    if (error || !link || link.requested_by_user_id === userId) return json({ error: "This request is not waiting for your confirmation." }, 404);
    const otherClinic = own.account_role === "teacher" ? link.student_clinic_id : link.teacher_clinic_id;
    if (body.action === "decline_link_request") {
      const { error: updateError } = await admin.from("mc_teacher_student_links").update({ status: "declined", updated_at: new Date().toISOString() }).eq("id", requestId);
      if (updateError) return json({ error: "The mentoring request could not be declined." }, 503);
      return json({ ok: true, message: "The request was declined." });
    }
    const teacherClinic = link.teacher_clinic_id;
    const { data: studentAccount } = await admin.from("mc_clinic_accounts").select("account_role,account_status").eq("clinic_id", link.student_clinic_id).maybeSingle();
    if (studentAccount?.account_role !== "student" || studentAccount.account_status !== "active") return json({ error: "The student account is no longer active." }, 409);
    // The database function locks the teacher profile and performs the
    // capacity check + link activation atomically, preventing simultaneous
    // acceptances from exceeding the paid mentee limit.
    const { data: activation, error: activationError } = await admin.rpc("mc_teacher_activate_link_with_capacity", {
      p_link_id: requestId,
      p_teacher_clinic_id: teacherClinic,
    });
    if (activationError) return json({ error: "The mentoring link could not be activated safely. Please try again." }, 503);
    if (!activation?.ok) {
      if (activation?.reason === "capacity_reached") return json({
        error: "This teacher has reached the current limit of " + Number(activation.capacity || 20) + " active mentees. The teacher must request a paid capacity increase before another student can connect.",
        capacity_limit: Number(activation.capacity || 20),
      }, 409);
      return json({ error: "This mentoring request is no longer waiting for confirmation." }, 409);
    }
    const { data: otherIdentity } = await admin.from("mc_clinic_auth_identities").select("user_id").eq("clinic_id", otherClinic).eq("identity_kind", "phone_pin").maybeSingle();
    if (otherIdentity?.user_id) await notify(otherIdentity.user_id, "Teacher–student mentoring connected", "The other account accepted your request. The mentoring connection is now active.", { type: "mentor_link_confirmed", request_id: requestId }, "mentor-link-confirmed:" + requestId + ":" + Date.now());
    return json({ ok: true, message: "Teacher and student accounts are now connected." });
  }

  if (body.action === "list_mentees" || body.action === "list_mentors") {
    const wantsMentees = body.action === "list_mentees";
    if ((wantsMentees && own.account_role !== "teacher") || (!wantsMentees && own.account_role !== "student")) return json({ error: "This list is not available to your account role." }, 403);
    const column = wantsMentees ? "teacher_clinic_id" : "student_clinic_id";
    const otherColumn = wantsMentees ? "student_clinic_id" : "teacher_clinic_id";
    const data: Record<string, unknown>[] = [];
    for (let offset = 0; ; offset += 1000) {
      const page = await admin.from("mc_teacher_student_links").select("id," + otherColumn + ",created_at")
        .eq(column, own.clinic_id).eq("status", "active").order("created_at", { ascending: true }).range(offset, offset + 999);
      if (page.error) return json({ error: "Your mentoring connections could not be loaded." }, 503);
      data.push(...(page.data ?? []) as Record<string, unknown>[]);
      if ((page.data ?? []).length < 1000) break;
    }
    const clinicIds = [...new Set(data.map((row) => String(row[otherColumn])))];
    const [accountsResult, identitiesResult] = clinicIds.length ? await Promise.all([
      admin.from("mc_clinic_accounts").select("clinic_id,full_name,academic_level,academic_track").in("clinic_id", clinicIds).eq("account_status", "active"),
      admin.from("mc_clinic_auth_identities").select("clinic_id,user_id").in("clinic_id", clinicIds).eq("identity_kind", "phone_pin"),
    ]) : [{ data: [], error: null }, { data: [], error: null }];
    if (accountsResult.error || identitiesResult.error) return json({ error: "Connected account details could not be loaded." }, 503);
    const accountByClinic = new Map((accountsResult.data ?? []).map((row: Record<string, unknown>) => [String(row.clinic_id), row]));
    const userByClinic = new Map((identitiesResult.data ?? []).map((row: Record<string, unknown>) => [String(row.clinic_id), String(row.user_id)]));
    const list = data.map((row) => {
      const otherClinic = String(row[otherColumn]);
      const account = accountByClinic.get(otherClinic);
      const otherUserId = userByClinic.get(otherClinic);
      if (!account || !otherUserId) return null;
      return { id: row.id, clinic_id: account.clinic_id, full_name: account.full_name, academic_level: account.academic_level, academic_track: account.academic_track, other_user_id: otherUserId, linked_at: row.created_at };
    }).filter(Boolean);
    return json({ ok: true, [wantsMentees ? "mentees" : "mentors"]: list });
  }

  if (body.action === "parent_list_teachers" || body.action === "parent_list_tasks") {
    if (own.account_role !== "parent") return json({ error: "Only parent accounts can view this family summary." }, 403);
    const { data: familyLinks, error: familyError } = await admin.from("mc_parent_child_links").select("child_clinic_id").eq("parent_clinic_id", own.clinic_id);
    if (familyError) return json({ error: "Your linked children could not be checked." }, 503);
    const childIds = [...new Set((familyLinks ?? []).map((row: Record<string, unknown>) => String(row.child_clinic_id)))];
    if (!childIds.length) return json({ ok: true, ...(body.action === "parent_list_teachers" ? { teachers: [] } : { tasks: [] }) });
    const { data: activeLinks, error: linksError } = await admin.from("mc_teacher_student_links")
      .select("id,teacher_clinic_id,student_clinic_id,created_at")
      .in("student_clinic_id", childIds).eq("status", "active").order("created_at", { ascending: true });
    if (linksError) return json({ error: "Your children's teacher links could not be loaded." }, 503);
    const teacherIds = [...new Set((activeLinks ?? []).map((row: Record<string, unknown>) => String(row.teacher_clinic_id)))];
    const [teacherAccountsResult, childAccountsResult] = await Promise.all([
      teacherIds.length ? admin.from("mc_clinic_accounts").select("clinic_id,full_name").in("clinic_id", teacherIds) : Promise.resolve({ data: [], error: null }),
      admin.from("mc_clinic_accounts").select("clinic_id,full_name").in("clinic_id", childIds),
    ]);
    if (teacherAccountsResult.error || childAccountsResult.error) return json({ error: "Family account names could not be loaded." }, 503);
    const teacherNames = new Map((teacherAccountsResult.data ?? []).map((row: Record<string, unknown>) => [String(row.clinic_id), String(row.full_name ?? "Teacher")]));
    const childNames = new Map((childAccountsResult.data ?? []).map((row: Record<string, unknown>) => [String(row.clinic_id), String(row.full_name ?? "Child")]));
    if (body.action === "parent_list_teachers") {
      const grouped = new Map<string, { clinic_id: string; full_name: string; children: { clinic_id: string; full_name: string; linked_at: string }[] }>();
      for (const link of activeLinks ?? []) {
        const teacherId = String(link.teacher_clinic_id), childId = String(link.student_clinic_id);
        if (!grouped.has(teacherId)) grouped.set(teacherId, { clinic_id: teacherId, full_name: teacherNames.get(teacherId) ?? "Teacher", children: [] });
        grouped.get(teacherId)!.children.push({ clinic_id: childId, full_name: childNames.get(childId) ?? "Child", linked_at: String(link.created_at ?? "") });
      }
      return json({ ok: true, teachers: [...grouped.values()] });
    }
    const { data: tasks, error: tasksError } = await admin.from("mc_teacher_student_tasks")
      .select("id,teacher_clinic_id,student_clinic_id,title,instructions,created_at,completed_at")
      .in("student_clinic_id", childIds).order("created_at", { ascending: false }).limit(300);
    if (tasksError) return json({ error: "Tasks assigned by your children's teachers could not be loaded." }, 503);
    return json({ ok: true, tasks: (tasks ?? []).map((task: Record<string, unknown>) => ({
      ...task,
      teacher_name: teacherNames.get(String(task.teacher_clinic_id)) ?? "Teacher",
      child_name: childNames.get(String(task.student_clinic_id)) ?? "Child",
    })) });
  }

  if (body.action === "create_task") {
    if (own.account_role !== "teacher") return json({ error: "Only teachers can assign mentoring tasks." }, 403);
    const studentClinic = text(body.student_clinic_id, 32).toUpperCase();
    const title = text(body.title, 120), instructions = text(body.instructions, 2000);
    if (title.length < 2) return json({ error: "Enter a task title." }, 400);
    const { data: link } = await admin.from("mc_teacher_student_links").select("id").eq("teacher_clinic_id", own.clinic_id).eq("student_clinic_id", studentClinic).eq("status", "active").maybeSingle();
    if (!link) return json({ error: "You can only assign tasks to a student who confirmed a link with you." }, 403);
    const { data: task, error } = await admin.from("mc_teacher_student_tasks").insert({ teacher_clinic_id: own.clinic_id, student_clinic_id: studentClinic, title, instructions }).select("id,title,instructions,created_at,completed_at").single();
    if (error || !task) return json({ error: "The task could not be assigned." }, 503);
    const { data: identity } = await admin.from("mc_clinic_auth_identities").select("user_id").eq("clinic_id", studentClinic).eq("identity_kind", "phone_pin").maybeSingle();
    if (identity?.user_id) await notify(identity.user_id, "New task from your teacher", title + (instructions ? " — " + instructions : ""), { type: "mentor_task", task_id: task.id }, "mentor-task:" + task.id);
    return json({ ok: true, task, message: "Task sent to the student's Teachers/Mentors area." });
  }

  if (body.action === "list_tasks") {
    let query = admin.from("mc_teacher_student_tasks").select("id,teacher_clinic_id,student_clinic_id,title,instructions,created_at,completed_at");
    query = own.account_role === "student" ? query.eq("student_clinic_id", own.clinic_id) : query.eq("teacher_clinic_id", own.clinic_id);
    const { data, error } = await query.order("created_at", { ascending: false }).limit(200);
    if (error) return json({ error: "Mentoring tasks could not be loaded." }, 503);
    const tasks = await Promise.all((data ?? []).map(async (task) => {
      const otherClinic = own.account_role === "student" ? task.teacher_clinic_id : task.student_clinic_id;
      const { data: other } = await admin.from("mc_clinic_accounts").select("full_name").eq("clinic_id", otherClinic).maybeSingle();
      return { ...task, other_name: other?.full_name ?? "Clinic member" };
    }));
    return json({ ok: true, tasks });
  }

  if (body.action === "complete_task") {
    if (own.account_role !== "student") return json({ error: "Only the assigned student can complete this task." }, 403);
    const taskId = text(body.task_id, 64);
    const { data: task, error } = await admin.from("mc_teacher_student_tasks").update({ completed_at: new Date().toISOString(), completed_by_user_id: userId }).eq("id", taskId).eq("student_clinic_id", own.clinic_id).is("completed_at", null).select("id,teacher_clinic_id,title").maybeSingle();
    if (error) return json({ error: "The task could not be marked complete." }, 503);
    if (!task) return json({ error: "This task is already complete or was not assigned to your account." }, 404);
    const { data: teacherIdentity } = await admin.from("mc_clinic_auth_identities").select("user_id").eq("clinic_id", task.teacher_clinic_id).eq("identity_kind", "phone_pin").maybeSingle();
    if (teacherIdentity?.user_id) await notify(teacherIdentity.user_id, "Student completed a mentoring task", own.full_name + " completed: " + task.title, { type: "mentor_task_completed", task_id: task.id }, "mentor-task-completed:" + task.id);
    return json({ ok: true, message: "Task marked as completed. Your teacher has been notified." });
  }

  return json({ error: "Unsupported mentoring action." }, 400);
});
