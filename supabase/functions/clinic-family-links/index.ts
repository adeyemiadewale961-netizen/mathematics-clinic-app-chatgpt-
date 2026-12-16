import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sign in to manage family links." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "Family linking is not configured." }, 503);

  const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your sign-in could not be verified." }, 401);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid family-link request." }, 400); }

  const userId = auth.user.id;
  const reply = (value: unknown, status = 200) => json(value, status);
  const asText = (value: unknown, max = 200) => typeof value === "string" ? value.trim().slice(0, max) : "";
  const { data: ownIdentity } = await admin.from("mc_clinic_auth_identities")
    .select("clinic_id").eq("user_id", userId).maybeSingle();
  const { data: ownAccount } = ownIdentity?.clinic_id
    ? await admin.from("mc_clinic_accounts").select("clinic_id,account_role,account_status,full_name,birth_year,birth_month,birth_day")
        .eq("clinic_id", ownIdentity.clinic_id).maybeSingle()
    : { data: null };
  const hashCode = async (value: string) => {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest)).map((part) => part.toString(16).padStart(2, "0")).join("");
  };
  const notifyUser = async (recipient: string, title: string, message: string, payload: Record<string, unknown>, key: string) => {
    await admin.from("mc_notifications").insert({
      user_id: recipient, category: "family_link", title, body: message, payload,
      scheduled_for: new Date().toISOString(), idempotency_key: key,
    });
  };

  if (body.action === "request_link") {
    if (!ownAccount || ownAccount.account_status !== "active" || !["parent", "student"].includes(ownAccount.account_role)) {
      return reply({ error: "Only an active parent or student account can request a family link." }, 403);
    }
    const otherId = asText(body.other_clinic_id, 32).toUpperCase().replace(/\\s+/g, "");
    if (!otherId) return reply({ error: "Enter the other person's Clinic ID." }, 400);
    const otherRole = ownAccount.account_role === "student" ? "parent" : "student";
    const { data: other, error: otherError } = await admin.from("mc_clinic_accounts")
      .select("clinic_id,account_role,account_status,full_name,birth_year,birth_month,birth_day").eq("clinic_id", otherId).maybeSingle();
    if (otherError || !other || other.account_role !== otherRole || other.account_status !== "active") {
      return reply({ error: otherRole === "parent" ? "No active parent account was found with that Clinic ID." : "No active student account was found with that Clinic ID." }, 404);
    }
    const childId = ownAccount.account_role === "student" ? ownAccount.clinic_id : other.clinic_id;
    const parentId = ownAccount.account_role === "parent" ? ownAccount.clinic_id : other.clinic_id;
    const childAccount = ownAccount.account_role === "student" ? ownAccount : other;
    const parentAccount = ownAccount.account_role === "parent" ? ownAccount : other;
    const birthDate = (account: {birth_year?:number|null;birth_month?:number|null;birth_day?:number|null}) => {
      const y = Number(account.birth_year), m = Number(account.birth_month), d = Number(account.birth_day);
      if (!Number.isInteger(y) || y < 1900 || !Number.isInteger(m) || m < 1 || m > 12 || !Number.isInteger(d) || d < 1 || d > 31) return null;
      const value = new Date(Date.UTC(y, m - 1, d));
      return value.getUTCFullYear() === y && value.getUTCMonth() === m - 1 && value.getUTCDate() === d ? value : null;
    };
    const childDob = birthDate(childAccount), parentDob = birthDate(parentAccount);
    if (!childDob || !parentDob) return reply({ error: "The date of birth on both accounts must be verified before family linking. Please contact Customer Care." }, 400);
    const minimumParentDob = new Date(childDob.getTime());
    minimumParentDob.setUTCFullYear(minimumParentDob.getUTCFullYear() - 12);
    if (parentDob.getTime() > minimumParentDob.getTime()) return reply({ error: "The parent account must be at least 12 years older than the student. Contact Customer Care if the details are incorrect." }, 403);
    const { data: existing } = await admin.from("mc_parent_child_links").select("parent_clinic_id")
      .eq("child_clinic_id", childId).maybeSingle();
    if (existing) return reply({ error: existing.parent_clinic_id === parentId ? "These accounts are already linked." : "This child is already linked to another parent. Contact Customer Care to review the existing link." }, 409);
    const { data: pending } = await admin.from("mc_family_link_requests").select("id")
      .eq("child_clinic_id", childId).eq("parent_clinic_id", parentId)
      .in("status", ["pending_parent_code", "awaiting_child_code"]).maybeSingle();
    if (pending) return reply({ ok: true, request_id: pending.id, message: "A family-link request is already waiting for approval." });
    const { data: created, error: createError } = await admin.from("mc_family_link_requests")
      .insert({ child_clinic_id: childId, parent_clinic_id: parentId, requested_by_user_id: userId })
      .select("id").single();
    if (createError || !created) return reply({ error: "The family-link request could not be created." }, 503);
    const recipientClinicId = ownAccount.account_role === "student" ? parentId : childId;
    const { data: recipient } = await admin.from("mc_clinic_auth_identities").select("user_id")
      .eq("clinic_id", recipientClinicId).limit(1).maybeSingle();
    if (recipient?.user_id) await notifyUser(recipient.user_id, "Family-link request received",
      ownAccount.account_role === "student" ? "A student has requested to link to your parent account. Review the request and generate a verification code if you recognise the child." : "A parent has requested to link your student account. Review the request and enter the verification code shared by the parent.",
      { type: "family_link_request", request_id: created.id }, "family-link-request:" + created.id + ":" + recipient.user_id);
    return reply({ ok: true, request_id: created.id, message: "Request sent. The other account must review it before linking can finish." });
  }

  if (body.action === "list_link_requests") {
    if (!ownAccount || !["parent", "student"].includes(ownAccount.account_role)) return reply({ error: "Family-link requests are only available to parents and students." }, 403);
    const column = ownAccount.account_role === "parent" ? "parent_clinic_id" : "child_clinic_id";
    const { data, error } = await admin.from("mc_family_link_requests")
      .select("id,child_clinic_id,parent_clinic_id,status,created_at,code_expires_at")
      .eq(column, ownAccount.clinic_id).in("status", ["pending_parent_code", "awaiting_child_code"])
      .order("created_at", { ascending: false });
    if (error) return reply({ error: "Family-link requests could not be loaded." }, 503);
    const rows = await Promise.all((data ?? []).map(async (row) => {
      const otherId = ownAccount.account_role === "parent" ? row.child_clinic_id : row.parent_clinic_id;
      const { data: other } = await admin.from("mc_clinic_accounts").select("full_name")
        .eq("clinic_id", otherId).maybeSingle();
      return { ...row, other_name: other?.full_name ?? "", other_clinic_id: otherId };
    }));
    return reply({ ok: true, requests: rows });
  }

  if (body.action === "generate_link_code") {
    if (!ownAccount || ownAccount.account_role !== "parent" || ownAccount.account_status !== "active") return reply({ error: "Only the parent account can generate the verification code." }, 403);
    const requestId = asText(body.request_id, 64);
    const { data: linkRequest, error } = await admin.from("mc_family_link_requests").select("*")
      .eq("id", requestId).eq("parent_clinic_id", ownAccount.clinic_id).eq("status", "pending_parent_code").maybeSingle();
    if (error || !linkRequest) return reply({ error: "This request is no longer waiting for a parent code." }, 404);
    const random = new Uint32Array(1);
    crypto.getRandomValues(random);
    const code = String(random[0] % 1000000).padStart(6, "0");
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const { error: updateError } = await admin.from("mc_family_link_requests").update({
      status: "awaiting_child_code", code_hash: await hashCode(code), code_expires_at: expiresAt,
      code_attempts: 0, updated_at: new Date().toISOString(),
    }).eq("id", requestId);
    if (updateError) return reply({ error: "The verification code could not be generated." }, 503);
    const { data: childIdentity } = await admin.from("mc_clinic_auth_identities").select("user_id")
      .eq("clinic_id", linkRequest.child_clinic_id).limit(1).maybeSingle();
    if (childIdentity?.user_id) await notifyUser(childIdentity.user_id, "Your parent has approved the link request",
      "Your parent has generated a verification code. Ask them for the six-digit code and enter it in Link Parent to finish linking.",
      { type: "family_link_code_ready", request_id: requestId }, "family-link-code-ready:" + requestId);
    return reply({ ok: true, code, expires_at: expiresAt, message: "Share this six-digit code with the child. It expires in 10 minutes and can be used once." });
  }

  if (body.action === "confirm_link_code") {
    if (!ownAccount || ownAccount.account_role !== "student" || ownAccount.account_status !== "active") return reply({ error: "Only the child student account can enter the verification code." }, 403);
    const requestId = asText(body.request_id, 64);
    const code = asText(body.code, 6);
    if (!/^\\d{6}$/.test(code)) return reply({ error: "Enter the six-digit code from your parent." }, 400);
    const { data: linkRequest, error } = await admin.from("mc_family_link_requests").select("*")
      .eq("id", requestId).eq("child_clinic_id", ownAccount.clinic_id).eq("status", "awaiting_child_code").maybeSingle();
    if (error || !linkRequest) return reply({ error: "No active parent verification request was found." }, 404);
    if (!linkRequest.code_expires_at || new Date(linkRequest.code_expires_at).getTime() < Date.now()) {
      await admin.from("mc_family_link_requests").update({ status: "expired", code_hash: null, updated_at: new Date().toISOString() }).eq("id", requestId);
      return reply({ error: "This code has expired. Ask your parent to generate a new one." }, 410);
    }
    if ((linkRequest.code_attempts ?? 0) >= 5) return reply({ error: "Too many incorrect attempts. Ask your parent to generate a new code." }, 429);
    if (await hashCode(code) !== linkRequest.code_hash) {
      await admin.from("mc_family_link_requests").update({ code_attempts: (linkRequest.code_attempts ?? 0) + 1, updated_at: new Date().toISOString() }).eq("id", requestId);
      return reply({ error: "That code is incorrect. Check the six digits with your parent." }, 400);
    }
    const { data: existing } = await admin.from("mc_parent_child_links").select("parent_clinic_id").eq("child_clinic_id", ownAccount.clinic_id).maybeSingle();
    if (existing && existing.parent_clinic_id !== linkRequest.parent_clinic_id) return reply({ error: "This child is already linked to another parent. Contact Customer Care." }, 409);
    if (!existing) {
      const { error: insertError } = await admin.from("mc_parent_child_links").insert({
        child_clinic_id: ownAccount.clinic_id, parent_clinic_id: linkRequest.parent_clinic_id, linked_by: userId,
      });
      if (insertError) return reply({ error: "The family link could not be saved. Contact Customer Care if this continues." }, 503);
    }
    await admin.from("mc_family_link_requests").update({
      status: "approved", code_hash: null, code_expires_at: null,
      confirmed_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    }).eq("id", requestId);
    const { data: parentIdentity } = await admin.from("mc_clinic_auth_identities").select("user_id")
      .eq("clinic_id", linkRequest.parent_clinic_id).limit(1).maybeSingle();
    if (parentIdentity?.user_id) await notifyUser(parentIdentity.user_id, "Child linked successfully",
      ownAccount.full_name + " has entered your verification code. The family link is now active.",
      { type: "family_link_confirmed", request_id: requestId, child_clinic_id: ownAccount.clinic_id },
      "family-link-confirmed:" + requestId);
    return reply({ ok: true, message: "Your parent link is now active." });
  }

  if (body.action === "set_parent_phone") {
    return reply({ error: "Direct phone-number linking is disabled. Use the verified Clinic ID and one-time code process." }, 410);
  }

  if (body.action === "set_parent_phone") {
    const { count: failedAttempts, error: attemptsError } = await admin.from("mc_family_link_attempts")
      .select("id", { count: "exact", head: true })
      .eq("student_user_id", userId).eq("succeeded", false)
      .gte("attempted_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
    if (attemptsError) return reply({ error: "Link attempts could not be checked." }, 503);
    if ((failedAttempts ?? 0) >= 3) {
      return reply({ error: "For your safety, further parent-link attempts are paused. Please contact Customer Care for help.", customer_care_required: true, attempts: failedAttempts }, 429);
    }
    const phone = typeof body.parent_phone === "string" ? body.parent_phone : "";
    const { data, error } = await admin.rpc("mc_set_student_parent_phone", {
      p_student_user_id: auth.user.id,
      p_parent_phone: phone,
    });
    if (error) {
      await admin.from("mc_family_link_attempts").insert({ student_user_id: userId, succeeded: false, error_code: error.code ?? "link_error" });
      const { count } = await admin.from("mc_family_link_attempts").select("id", { count: "exact", head: true })
        .eq("student_user_id", userId).eq("succeeded", false)
        .gte("attempted_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
      const required = (count ?? 0) >= 3;
      const message = error.code === "P0002" || error.code === "21000" || error.code === "22023"
        ? error.message
        : "The parent link could not be saved. Please try again.";
      return reply({ error: required ? message + " Please contact Customer Care for help." : message, customer_care_required: required, attempts: count ?? 0 }, error.code === "42501" ? 403 : required ? 429 : 400);
    }
    await admin.from("mc_family_link_attempts").insert({ student_user_id: userId, succeeded: true });
    if (data?.parent_clinic_id) {
      const { data: parentIdentity } = await admin.from("mc_clinic_auth_identities")
        .select("user_id").eq("clinic_id", data.parent_clinic_id).limit(1).maybeSingle();
      if (parentIdentity?.user_id) {
        await admin.from("mc_notifications").insert({
          user_id: parentIdentity.user_id, category: "family_link",
          title: "A student linked your parent account",
          body: "A Mathematics Clinic student account has linked to you as a parent or guardian. Please check your Parent Desk.",
          payload: { type: "student_parent_linked", student_clinic_id: data.student_clinic_id ?? null },
          scheduled_for: new Date().toISOString(),
          idempotency_key: "student-parent-linked:" + userId + ":" + parentIdentity.user_id,
        });
      }
    }
    return reply(data);
  }

  if (body.action === "customer_care_request") {
    const message = asText(body.message, 2000);
    if (message.length < 5) return reply({ error: "Please describe the issue in at least five characters." }, 400);
    const { data: identity } = await admin.from("mc_clinic_identity_links").select("clinic_id").eq("user_id", userId).maybeSingle();
    const { data: request, error } = await admin.from("mc_family_support_requests")
      .insert({ requester_user_id: userId, requester_clinic_id: identity?.clinic_id ?? null, message })
      .select("id").single();
    if (error || !request) return reply({ error: "Your Customer Care request could not be sent. Please try again." }, 503);
    const { data: admins } = await admin.from("user_roles").select("user_id").in("role", ["director", "admin", "lead", "lead_admin"]);
    const recipients = [...new Set((admins ?? []).map((row: { user_id: string }) => row.user_id).filter(Boolean))];
    if (recipients.length) {
      await admin.from("mc_notifications").insert(recipients.map((recipient) => ({
        user_id: recipient, category: "customer_care", title: "New family-link support request",
        body: "A student has requested help with parent linking. Open the support request queue.",
        payload: { type: "family_link_support", request_id: request.id },
        scheduled_for: new Date().toISOString(),
        idempotency_key: "family-link-support:" + request.id + ":" + recipient,
      })));
    }
    return reply({ ok: true, request_id: request.id, message: "Your message has been sent to Mathematics Clinic Customer Care." });
  }

  if (body.action === "child_app_minimized") {
    const { data: identity, error: identityError } = await admin.from("mc_clinic_identity_links")
      .select("clinic_id").eq("user_id", userId).maybeSingle();
    if (identityError || !identity?.clinic_id) return reply({ error: "Student account could not be verified." }, 403);
    const { data: student, error: studentError } = await admin.from("mc_clinic_accounts")
      .select("clinic_id,full_name,account_role,account_status").eq("clinic_id", identity.clinic_id).maybeSingle();
    if (studentError || !student || student.account_role !== "student" || student.account_status !== "active") {
      return reply({ error: "Only active student accounts can send this alert." }, 403);
    }
    const { data: links, error: linksError } = await admin.from("mc_parent_child_links")
      .select("parent_clinic_id").eq("child_clinic_id", student.clinic_id);
    if (linksError) return reply({ error: "Parent link could not be checked." }, 503);
    const recipients: string[] = [];
    for (const link of links ?? []) {
      const { data: parentIdentity } = await admin.from("mc_clinic_auth_identities")
        .select("user_id").eq("clinic_id", link.parent_clinic_id).limit(1).maybeSingle();
      if (parentIdentity?.user_id) recipients.push(parentIdentity.user_id);
    }
    const uniqueRecipients = [...new Set(recipients)];
    if (!uniqueRecipients.length) return reply({ ok: true, notified: 0, reason: "No linked parent account." });
    const bucket = Math.floor(Date.now() / (10 * 60 * 1000));
    const rows = uniqueRecipients.map((recipient) => ({
      user_id: recipient, category: "child_activity", title: "Your child left Mathematics Clinic",
      body: student.full_name + " has minimized or left the Mathematics Clinic app.",
      payload: { type: "child_app_minimized", student_clinic_id: student.clinic_id },
      scheduled_for: new Date().toISOString(),
      idempotency_key: "child-minimized:" + student.clinic_id + ":" + bucket + ":" + recipient,
    }));
    const { error: notificationError } = await admin.from("mc_notifications").upsert(rows, { onConflict: "idempotency_key", ignoreDuplicates: true });
    if (notificationError) return reply({ error: "Parent notification could not be queued." }, 503);
    return reply({ ok: true, notified: uniqueRecipients.length });
  }

  if (body.action === "get_my_parent_phone") {
    const { data, error } = await admin.rpc("mc_get_student_parent_phone", {
      p_student_user_id: auth.user.id,
    });
    if (error) return json({ error: "Your saved parent phone could not be loaded." }, 403);
    return json({ ok: true, parent_phone: data || "" });
  }

  if (body.action === "list_children") {
    const { data, error } = await admin.rpc("mc_get_parent_linked_children", {
      p_parent_user_id: auth.user.id,
    });
    if (error) return json({ error: "Your linked children could not be loaded." }, 403);
    const children = await Promise.all((data || []).map(async (child: {
      clinic_id: string; full_name: string; academic_level: number | null;
      state: string | null; linked_at: string;
    }) => {
      const { data: identity } = await admin.from("mc_clinic_auth_identities")
        .select("user_id").eq("clinic_id", child.clinic_id).limit(1).maybeSingle();
      if (!identity?.user_id) {
        return { ...child, practice_attempts: 0, completed_practices: 0, practice_score: 0, points_balance: 0, coin_balance: 0 };
      }
      const [attempts, points, coins] = await Promise.all([
        admin.from("mc_practice_attempts").select("id,score,status")
          .eq("user_id", identity.user_id),
        admin.from("mc_points_accounts").select("balance")
          .eq("user_id", identity.user_id).maybeSingle(),
        admin.from("mc_coin_wallets").select("balance")
          .eq("user_id", identity.user_id).maybeSingle(),
      ]);
      const rows = attempts.data || [];
      return {
        ...child,
        practice_attempts: rows.length,
        completed_practices: rows.filter((row: { status: string }) => row.status === "completed").length,
        practice_score: rows.reduce((sum: number, row: { score: number }) => sum + (row.score || 0), 0),
        points_balance: points.data?.balance ?? 0,
        coin_balance: coins.data?.balance ?? 0,
      };
    }));
    return json({ ok: true, children });
  }

  return json({ error: "Unsupported family-link action." }, 400);
});
