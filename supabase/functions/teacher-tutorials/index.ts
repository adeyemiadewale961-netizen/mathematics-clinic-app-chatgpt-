import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const text = (value: unknown, max = 500) => String(value ?? "").trim().slice(0, max);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const paystack = Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
  if (!url || !anon || !service) return json({ error: "Tutorial service is not configured." }, 503);
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\\s+/i, "");
  if (!token) return json({ error: "Sign in required." }, 401);
  const userClient = createClient(url, anon, { global: { headers: { Authorization: "Bearer " + token } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await userClient.auth.getUser(token);
  if (authError || !user) return json({ error: "Your session could not be verified." }, 401);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  const teacherContext = async () => {
    const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
      .select("clinic_id").eq("user_id", user.id).maybeSingle();
    if (identityError) throw identityError;
    if (!identity?.clinic_id) throw new Error("Your teacher Clinic ID could not be verified.");
    const { data: account, error: accountError } = await admin.from("mc_clinic_accounts")
      .select("clinic_id,account_role,account_status,full_name").eq("clinic_id", identity.clinic_id).maybeSingle();
    if (accountError) throw accountError;
    if (!account || account.account_role !== "teacher" || account.account_status !== "active") throw new Error("An active teacher account is required.");
    const { data: profile, error: profileError } = await admin.from("mc_teacher_profiles")
      .select("status,approved_teaching_level").eq("user_id", user.id).maybeSingle();
    if (profileError) throw profileError;
    if (profile?.status !== "approved") throw new Error("Only Director-approved teachers can schedule tutorials.");
    if (![1,2,3].includes(Number(profile.approved_teaching_level))) throw new Error("The Director must confirm your single approved teaching level before you can schedule tutorials.");
    return { clinicId: identity.clinic_id as string, fullName: String(account.full_name ?? "Mathematics Clinic Teacher"), level: Number(profile.approved_teaching_level) };
  };

  try {
    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    const action = text(body.action, 40);
    if (action === "portal") {
      const teacher = await teacherContext();
      const { data: settings, error } = await admin.from("mc_teacher_tutorial_settings").select("enabled,pricing_mode,base_fee_kobo,future_pricing_rules").eq("singleton", true).maybeSingle();
      if (error) throw error;
      return json({ ok: true, teacher, settings: settings ?? { enabled: false, base_fee_kobo: 100000, pricing_mode: "flat" } });
    }
    if (action === "create_class") {
      const teacher = await teacherContext();
      if (!paystack) return json({ error: "Nigerian naira checkout is not configured. No class or payment has been created." }, 503);
      const { data: settings, error: settingsError } = await admin.from("mc_teacher_tutorial_settings")
        .select("enabled,base_fee_kobo,pricing_mode").eq("singleton", true).maybeSingle();
      if (settingsError) throw settingsError;
      if (!settings?.enabled) return json({ error: "Teacher-organised tutorials are temporarily disabled by the Director." }, 409);
      const title = text(body.title, 120);
      const topic = text(body.topic, 180);
      const randomTopic = body.is_random_topic === true;
      const level = Number(body.academic_level);
      const scheduledAt = new Date(String(body.scheduled_at ?? ""));
      if (title.length < 3) return json({ error: "Enter a class title." }, 400);
      if (!randomTopic && topic.length < 2) return json({ error: "Choose or enter the topic you will teach." }, 400);
      if (![1,2,3].includes(level) || level !== teacher.level) return json({ error: "Your tutorial must use your Director-approved teaching level." }, 400);
      if (!Number.isFinite(scheduledAt.getTime()) || scheduledAt.getTime() < Date.now() + 10 * 60 * 1000) return json({ error: "Choose a class time at least 10 minutes from now." }, 400);
      if (body.ownership_agreed !== true) return json({ error: "Accept the Mathematics Clinic recording ownership and access agreement before scheduling." }, 400);
      if (!user.email) return json({ error: "A verified email address is required for Paystack checkout." }, 409);
      const feeKobo = Number(settings.base_fee_kobo ?? 100000);
      if (!Number.isSafeInteger(feeKobo) || feeKobo < 0) throw new Error("The Director's class fee configuration is invalid.");
      const attribution = teacher.fullName + " · " + teacher.clinicId + " · Mathematics Clinic";
      const { data: record, error: insertError } = await admin.from("mc_teacher_tutorial_classes").insert({
        teacher_user_id: user.id, teacher_clinic_id: teacher.clinicId, title,
        topic: randomTopic ? "Random Topic" : topic, is_random_topic: randomTopic,
        academic_level: level, scheduled_at: scheduledAt.toISOString(), fee_kobo: feeKobo,
        currency: "NGN", teacher_attribution: attribution, ownership_agreed_at: new Date().toISOString(),
      }).select("id,title,topic,is_random_topic,academic_level,scheduled_at,fee_kobo,currency,status,payment_status").single();
      if (insertError || !record) throw insertError ?? new Error("Could not create the tutorial payment record.");
      const reference = "MCTUT-" + crypto.randomUUID().replaceAll("-", "");
      const { error: referenceError } = await admin.from("mc_teacher_tutorial_classes")
        .update({ paystack_reference: reference }).eq("id", record.id).eq("teacher_user_id", user.id);
      if (referenceError) throw referenceError;
      const base = Deno.env.get("APP_BASE_URL") ?? "";
      const callback = base ? base.replace(/\\/$/, "") + "/?teacher_tutorial_payment=1&class_id=" + encodeURIComponent(record.id) : undefined;
      const response = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: { Authorization: "Bearer " + paystack, "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email, amount: feeKobo, currency: "NGN", reference, ...(callback ? { callback_url: callback } : {}),
          metadata: { tutorial_class_id: record.id, teacher_user_id: user.id, teacher_clinic_id: teacher.clinicId, service: "mathematics_clinic_teacher_tutorial" } }),
      });
      const payment = await response.json().catch(() => null);
      if (!response.ok || payment?.status !== true || !payment?.data?.authorization_url) {
        await admin.from("mc_teacher_tutorial_classes").update({ payment_status: "failed", status: "cancelled" }).eq("id", record.id);
        return json({ error: "Paystack could not start the ₦ tutorial fee payment. No class was confirmed." }, 502);
      }
      return json({ ok: true, class: record, authorization_url: payment.data.authorization_url, reference });
    }
    if (action === "verify_payment") {
      await teacherContext();
      if (!paystack) return json({ error: "Paystack verification is not configured." }, 503);
      const classId = text(body.class_id, 64);
      const { data: record, error: recordError } = await admin.from("mc_teacher_tutorial_classes")
        .select("id,teacher_user_id,fee_kobo,currency,paystack_reference,payment_status,status")
        .eq("id", classId).eq("teacher_user_id", user.id).maybeSingle();
      if (recordError) throw recordError;
      if (!record || !record.paystack_reference) return json({ error: "Tutorial payment record not found." }, 404);
      if (record.payment_status === "paid") return json({ ok: true, payment_status: "paid", status: record.status });
      const response = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(record.paystack_reference), { headers: { Authorization: "Bearer " + paystack } });
      const result = await response.json().catch(() => null);
      const paid = response.ok && result?.status === true && result?.data?.status === "success" &&
        result.data.reference === record.paystack_reference && result.data.currency === "NGN" &&
        result.data.amount === Number(record.fee_kobo);
      if (!paid) return json({ error: "Paystack has not confirmed the exact ₦ amount yet. Your class remains unconfirmed.", payment_status: "pending" }, 409);
      const { error: updateError } = await admin.from("mc_teacher_tutorial_classes").update({
        payment_status: "paid", status: "scheduled", updated_at: new Date().toISOString(),
      }).eq("id", record.id).eq("teacher_user_id", user.id).eq("payment_status", "awaiting_payment");
      if (updateError) throw updateError;
      return json({ ok: true, payment_status: "paid", status: "scheduled" });
    }
    if (action === "add_students") {
      await teacherContext();
      const classId = text(body.class_id, 64);
      const identifiers = Array.isArray(body.student_identifiers) ? [...new Set(body.student_identifiers.map((x) => text(x, 40)).filter(Boolean))] : [];
      if (!identifiers.length || identifiers.length > 100) return json({ error: "Enter between 1 and 100 student Clinic IDs or registered phone numbers." }, 400);
      const { data: tutorial, error: tutorialError } = await admin.from("mc_teacher_tutorial_classes")
        .select("id,status,payment_status").eq("id", classId).eq("teacher_user_id", user.id).maybeSingle();
      if (tutorialError) throw tutorialError;
      if (!tutorial || tutorial.payment_status !== "paid" || tutorial.status !== "scheduled") return json({ error: "Pay and confirm the class before inviting students." }, 409);
      const validIds: string[] = [];
      const unresolved: string[] = [];
      for (const identifier of identifiers) {
        const clinicId = identifier.toUpperCase().replace(/\\s+/g, "");
        let matches: Array<{ clinic_id: string; account_role: string; account_status: string }> = [];
        if (/^MCS[0-9]{2,8}$/.test(clinicId)) {
          const { data, error } = await admin.from("mc_clinic_accounts").select("clinic_id,account_role,account_status").eq("clinic_id", clinicId);
          if (error) throw error;
          matches = data ?? [];
        } else {
          const digits = identifier.replace(/[^0-9]/g, "");
          if (digits.length < 10 || digits.length > 15) { unresolved.push(identifier); continue; }
          const { data, error } = await admin.from("mc_clinic_accounts").select("clinic_id,account_role,account_status").ilike("phone", "%" + digits.slice(-10));
          if (error) throw error;
          matches = data ?? [];
        }
        if (matches.length !== 1 || matches[0].account_role !== "student" || matches[0].account_status !== "active") {
          unresolved.push(identifier); continue;
        }
        validIds.push(matches[0].clinic_id);
      }
      if (unresolved.length) return json({ error: "Could not uniquely verify these as active student accounts. Check the MCS IDs or registered phone numbers: " + unresolved.join(", ") }, 400);
      const { data: identities, error: identitiesError } = await admin.from("mc_clinic_auth_identities").select("clinic_id,user_id").in("clinic_id", validIds);
      if (identitiesError) throw identitiesError;
      const userByClinic = new Map((identities ?? []).map((x: { clinic_id: string; user_id: string }) => [x.clinic_id, x.user_id]));
      if (validIds.some((id) => !userByClinic.has(id))) return json({ error: "One or more student accounts do not yet have a verified login." }, 409);
      const rows = validIds.map((id) => ({ class_id: classId, teacher_user_id: user.id, student_user_id: userByClinic.get(id), student_clinic_id: id }));
      const { error: inviteError } = await admin.from("mc_teacher_tutorial_invites").upsert(rows, { onConflict: "class_id,student_user_id", ignoreDuplicates: true });
      if (inviteError) throw inviteError;
      return json({ ok: true, invited_count: rows.length, student_clinic_ids: validIds });
    }
    if (action === "list_classes") {
      const teacher = await teacherContext();
      const { data: classes, error: classesError } = await admin.from("mc_teacher_tutorial_classes")
        .select("id,title,topic,is_random_topic,academic_level,scheduled_at,fee_kobo,currency,payment_status,status,youtube_video_id,recording_url,recording_storage,recording_status,teacher_attribution,created_at")
        .eq("teacher_user_id", user.id).order("scheduled_at", { ascending: false }).limit(100);
      if (classesError) throw classesError;
      const classIds = (classes ?? []).map((x: { id: string }) => x.id);
      const { data: invites, error: invitesError } = classIds.length ? await admin.from("mc_teacher_tutorial_invites")
        .select("class_id,student_clinic_id,invite_status").in("class_id", classIds) : { data: [], error: null };
      if (invitesError) throw invitesError;
      return json({ ok: true, teacher, classes: classes ?? [], invites: invites ?? [] });
    }
    return json({ error: "Unknown teacher tutorial action." }, 400);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Teacher tutorial request failed." }, 400);
  }
});
