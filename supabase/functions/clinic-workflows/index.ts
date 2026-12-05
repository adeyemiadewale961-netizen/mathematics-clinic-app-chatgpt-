import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const staffRoles = ["director", "admin", "lead", "manager"];
const financeRoles = ["director", "admin", "finance"];
const asText = (v: unknown, max = 2000) => typeof v === "string" ? v.trim().slice(0, max) : "";
const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  const token = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return reply({ error: "Sign in first." }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return reply({ error: "Workflow service is not configured." }, 503);
  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return reply({ error: "Your session has expired." }, 401);
  const userId = auth.user.id;
  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: roleRows, error: roleError } = await db.from("user_roles").select("role").eq("user_id", userId);
  if (roleError) return reply({ error: "Account permissions could not be verified." }, 503);
  const roles = new Set((roleRows ?? []).map((r: { role: string }) => r.role.toLowerCase()));
  const hasRole = (allowed: string[]) => allowed.some((role) => roles.has(role));
  const requireRole = (allowed: string[]) => hasRole(allowed);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply({ error: "A valid JSON request is required." }, 400); }
  const action = asText(body.action, 80);
  const fail = (message: string, status = 400) => reply({ error: message }, status);

  if (action === "competition_create") {
    if (!requireRole(staffRoles)) return fail("Competition administration permission is required.", 403);
    const title = asText(body.title, 200);
    const tier = asText(body.tier, 40);
    const stages = Array.isArray(body.stages) ? body.stages : [];
    if (!title || !["state", "interstate_pro", "national"].includes(tier) || stages.length < 1 || stages.length > 10) return fail("Provide a title, valid tier, and one to ten stages.");
    const { data: competition, error } = await db.from("mc_competitions").insert({
      title, competition_tier: tier, state_code: asText(body.state_code, 30) || null,
      status: body.scheduled_start ? "scheduled" : "draft",
      scheduled_start: typeof body.scheduled_start === "string" ? body.scheduled_start : null,
      timezone: asText(body.timezone, 80) || "Africa/Lagos", settings: body.settings && typeof body.settings === "object" ? body.settings : {},
      created_by: userId,
    }).select("*").single();
    if (error) return fail("Competition could not be created.", 500);
    const stageRows = stages.map((stage: Record<string, unknown>, index: number) => ({
      competition_id: competition.id, stage_number: index + 1, title: asText(stage.title, 200) || `Stage ${index + 1}`,
      scheduled_start: typeof stage.scheduled_start === "string" ? stage.scheduled_start : null,
      duration_minutes: Number.isInteger(stage.duration_minutes) ? Math.max(1, Math.min(1440, Number(stage.duration_minutes))) : 60,
      qualification_percent: stage.qualification_percent == null ? null : Number(stage.qualification_percent),
      qualification_limit: stage.qualification_limit == null ? null : Number(stage.qualification_limit),
      scoring_rules: stage.scoring_rules && typeof stage.scoring_rules === "object" ? stage.scoring_rules : {},
    }));
    const { data: createdStages, error: stageError } = await db.from("mc_competition_stages").insert(stageRows).select("*");
    if (stageError) {
      await db.from("mc_competitions").delete().eq("id", competition.id);
      return fail("Competition stages could not be created; the competition record was rolled back.", 500);
    }
    return reply({ ok: true, competition, stages: createdStages }, 201);
  }

  if (action === "competition_transition") {
    if (!requireRole(staffRoles)) return fail("Competition administration permission is required.", 403);
    if (!isUuid(body.competition_id) || !isUuid(body.stage_id)) return fail("A valid competition and stage are required.");
    const next = asText(body.status, 30);
    if (!["scheduled", "active", "paused", "completed", "cancelled"].includes(next)) return fail("Unsupported stage transition.");
    if (next === "cancelled" && !roles.has("director")) return fail("Only the Director can cancel a competition sitting.", 403);
    if ((next === "paused" || next === "cancelled") && !asText(body.reason, 2000)) return fail("A reason is required for pausing or cancelling a sitting.");
    const now = new Date().toISOString();
    const { data: stage, error } = await db.from("mc_competition_stages").update({
      status: next, ...(next === "active" ? { started_at: now } : {}),
      ...(next === "completed" ? { completed_at: now } : {}),
    }).eq("id", body.stage_id).eq("competition_id", body.competition_id).select("*").single();
    if (error) return fail("Stage transition could not be saved.", 500);
    const competitionStatus = next === "active" ? "active" : next === "paused" ? "paused" : next === "completed" ? "active" : next === "cancelled" ? "cancelled" : "scheduled";
    await db.from("mc_competitions").update({ status: competitionStatus, current_stage: stage.stage_number, updated_at: now }).eq("id", body.competition_id);
    await db.from("mc_competition_events").insert({ competition_id: body.competition_id, stage_id: body.stage_id, actor_user_id: userId, event_type: "stage_" + next, reason: asText(body.reason), payload: { stage_number: stage.stage_number } });
    return reply({ ok: true, stage });
  }

  if (action === "competition_score") {
    if (!requireRole(["director", "admin", "lead", "manager", "teacher"])) return fail("Approved judge permission is required.", 403);
    if (!isUuid(body.entry_id)) return fail("A valid competition entry is required.");
    const criterion = asText(body.criterion, 100);
    const score = Number(body.score);
    const maximum = Number(body.maximum_score);
    if (!criterion || !Number.isFinite(score) || !Number.isFinite(maximum) || maximum <= 0 || score < 0 || score > maximum) return fail("Enter a valid score within the criterion maximum.");
    const { data, error } = await db.from("mc_competition_scores").upsert({
      entry_id: body.entry_id, judge_user_id: userId, criterion, score, maximum_score: maximum, comments: asText(body.comments),
    }, { onConflict: "entry_id,judge_user_id,criterion" }).select("*").single();
    if (error) return fail("Score could not be recorded.", 500);
    const { data: scores, error: aggregateError } = await db.from("mc_competition_scores").select("score,maximum_score").eq("entry_id", body.entry_id);
    if (aggregateError) return fail("Score was recorded but aggregate could not be refreshed.", 500);
    const total = (scores ?? []).reduce((sum: number, item: { score: number; maximum_score: number }) => sum + Number(item.score), 0);
    const maximumTotal = (scores ?? []).reduce((sum: number, item: { maximum_score: number }) => sum + Number(item.maximum_score), 0);
    const normalized = maximumTotal ? total / maximumTotal * 100 : 0;
    const { error: entryError } = await db.from("mc_competition_entries").update({ score: normalized }).eq("id", body.entry_id);
    if (entryError) return fail("Score saved but entry total could not be refreshed.", 500);
    return reply({ ok: true, score: data, total: normalized, criteria_count: scores?.length ?? 0 });
  }

  if (action === "competition_qualify") {
    if (!requireRole(staffRoles)) return fail("Competition administration permission is required.", 403);
    if (!isUuid(body.stage_id)) return fail("A valid stage is required.");
    const { data: stage, error: stageError } = await db.from("mc_competition_stages").select("*").eq("id", body.stage_id).single();
    if (stageError) return fail("Stage not found.", 404);
    const { data: entries, error } = await db.from("mc_competition_entries").select("id,score,entry_status").eq("stage_id", stage.id).neq("entry_status", "disqualified").order("score", { ascending: false });
    if (error) return fail("Competition entries could not be ranked.", 500);
    const rows = entries ?? [];
    const percentCount = stage.qualification_percent == null ? rows.length : Math.ceil(rows.length * Number(stage.qualification_percent) / 100);
    const limit = stage.qualification_limit == null ? rows.length : Number(stage.qualification_limit);
    const qualifyCount = Math.min(rows.length, percentCount, limit);
    const updates = await Promise.all(rows.map((entry: { id: string }, index: number) => db.from("mc_competition_entries").update({
      rank: index + 1, entry_status: index < qualifyCount ? "qualified" : "eliminated",
      qualified_at: index < qualifyCount ? new Date().toISOString() : null,
    }).eq("id", entry.id)));
    if (updates.some((result) => result.error)) return fail("Some rankings could not be saved; rerun qualification to reconcile.", 500);
    await db.from("mc_competition_events").insert({ competition_id: stage.competition_id, stage_id: stage.id, actor_user_id: userId, event_type: "qualification_published", reason: asText(body.reason), payload: { entries: rows.length, qualified: qualifyCount } });
    return reply({ ok: true, entries_ranked: rows.length, qualified: qualifyCount, eliminated: rows.length - qualifyCount });
  }

  if (action === "practice_settings") {
    if (!requireRole(staffRoles)) return fail("Practice administration permission is required.", 403);
    const patch: Record<string, unknown> = { updated_by: userId, updated_at: new Date().toISOString() };
    if (typeof body.enabled === "boolean") patch.enabled = body.enabled;
    if (Number.isInteger(body.coin_cost) && Number(body.coin_cost) >= 0) patch.coin_cost = Number(body.coin_cost);
    if (Number.isInteger(body.question_count) && Number(body.question_count) >= 1 && Number(body.question_count) <= 100) patch.question_count = Number(body.question_count);
    if (body.daily_limit === null || (Number.isInteger(body.daily_limit) && Number(body.daily_limit) > 0)) patch.daily_limit = body.daily_limit;
    const { data, error } = await db.from("mc_practice_settings").upsert({ id: true, ...patch }).select("*").single();
    return error ? fail("Practice settings could not be saved.", 500) : reply({ ok: true, settings: data });
  }

  if (action === "teacher_profile") {
    const displayName = asText(body.display_name, 160);
    if (!displayName) return fail("A teacher display name is required.");
    const { data, error } = await db.from("mc_teacher_profiles").upsert({
      user_id: userId, display_name: displayName, qualification: asText(body.qualification, 500),
      subjects: Array.isArray(body.subjects) ? body.subjects.filter((x) => typeof x === "string").slice(0, 30) : [],
      biography: asText(body.biography, 4000), status: "pending",
    }).select("user_id,display_name,qualification,subjects,biography,status").single();
    return error ? fail("Teacher application could not be saved.", 500) : reply({ ok: true, profile: data }, 201);
  }

  if (action === "teacher_review") {
    if (!requireRole(staffRoles) || !isUuid(body.teacher_user_id)) return fail("A valid teacher review permission and account are required.", 403);
    const status = asText(body.status, 20);
    if (!["approved", "rejected", "suspended"].includes(status)) return fail("Unsupported teacher decision.");
    const { data, error } = await db.from("mc_teacher_profiles").update({
      status, approved_by: userId, approved_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    }).eq("user_id", body.teacher_user_id).select("user_id,status,approved_by,approved_at").single();
    return error ? fail("Teacher decision could not be saved.", 500) : reply({ ok: true, profile: data });
  }

  if (action === "assignment_review") {
    if (!isUuid(body.submission_id)) return fail("A valid assignment submission is required.");
    const { data: submission, error: loadError } = await db.from("mc_assignment_submissions").select("id,assignment_id").eq("id", body.submission_id).single();
    if (loadError) return fail("Submission not found.", 404);
    const { data: assignment } = await db.from("mc_assignments").select("teacher_user_id").eq("id", submission.assignment_id).single();
    if (assignment?.teacher_user_id !== userId && !requireRole(staffRoles)) return fail("Only the assigned teacher or administration can mark this work.", 403);
    const score = Number(body.score);
    if (!Number.isFinite(score) || score < 0 || score > 100) return fail("Score must be between zero and one hundred.");
    const { data, error } = await db.from("mc_assignment_submissions").update({
      score, feedback: asText(body.feedback, 5000), status: "marked", reviewed_by: userId, reviewed_at: new Date().toISOString(),
    }).eq("id", body.submission_id).select("*").single();
    return error ? fail("Assignment review could not be saved.", 500) : reply({ ok: true, submission: data });
  }

  if (action === "notification_send") {
    if (!requireRole(staffRoles)) return fail("Notification administration permission is required.", 403);
    const userIds = Array.isArray(body.user_ids) ? [...new Set(body.user_ids.filter(isUuid))].slice(0, 5000) : [];
    const title = asText(body.title, 200);
    if (!userIds.length || !title) return fail("Select recipients and provide a notification title.");
    const rows = userIds.map((id: string) => ({ user_id: id, category: asText(body.category, 60) || "general", title, body: asText(body.message, 4000), payload: body.payload && typeof body.payload === "object" ? body.payload : {}, scheduled_for: typeof body.scheduled_for === "string" ? body.scheduled_for : new Date().toISOString() }));
    const { error } = await db.from("mc_notifications").insert(rows);
    return error ? fail("Notifications could not be queued.", 500) : reply({ ok: true, queued: rows.length }, 201);
  }

  if (action === "invite_create") {
    const email = asText(body.email, 320).toLowerCase();
    const phone = asText(body.phone, 40);
    if (!email && !phone) return fail("Provide an email address or phone number.");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Enter a valid email address.");
    const inviteCode = crypto.randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase();
    const { data, error } = await db.from("mc_invites").insert({
      inviter_user_id: userId, invite_code: inviteCode, invited_email: email || null, invited_phone: phone || null,
      reward_coins: 0, expires_at: new Date(Date.now() + 30 * 86400000).toISOString(),
    }).select("id,invite_code,invited_email,invited_phone,status,expires_at").single();
    return error ? fail("Invitation could not be created.", 500) : reply({ ok: true, invite: data }, 201);
  }

  if (action === "account_suspend" || action === "account_restore") {
    if (!requireRole(["director", "admin"]) || !isUuid(body.target_user_id)) return fail("Director or admin permission and a valid target account are required.", 403);
    if (body.target_user_id === userId) return fail("You cannot suspend or restore your own account.");
    if (action === "account_suspend") {
      const reason = asText(body.reason, 2000);
      if (!reason) return fail("A reason is required for account suspension.");
      const { data, error } = await db.from("mc_account_suspensions").upsert({
        user_id: body.target_user_id, status: "suspended", reason, suspended_by: userId,
        suspended_at: new Date().toISOString(), expires_at: typeof body.expires_at === "string" ? body.expires_at : null,
        restored_by: null, restored_at: null,
      }).select("user_id,status,reason,suspended_at,expires_at").single();
      return error ? fail("Account suspension could not be recorded.", 500) : reply({ ok: true, suspension: data });
    }
    const { data, error } = await db.from("mc_account_suspensions").update({
      status: "active", restored_by: userId, restored_at: new Date().toISOString(),
    }).eq("user_id", body.target_user_id).select("user_id,status,restored_at").single();
    return error ? fail("Account restoration could not be recorded.", 500) : reply({ ok: true, suspension: data });
  }

  if (action === "ledger_post") {
    if (!requireRole(financeRoles)) return fail("Finance permission is required.", 403);
    const amount = Number(body.amount_minor);
    const reference = asText(body.reference, 180);
    const type = asText(body.entry_type, 30);
    if (!Number.isSafeInteger(amount) || amount <= 0 || !reference || !["credit","debit","tax","commission","payout","refund","adjustment"].includes(type)) return fail("Provide a valid positive amount, unique reference, and ledger entry type.");
    const owner = isUuid(body.owner_user_id) ? body.owner_user_id : null;
    const { data, error } = await db.from("mc_finance_ledger").insert({
      owner_user_id: owner, actor_user_id: userId, entry_type: type, category: asText(body.category, 100) || "manual",
      amount_minor: amount, currency: asText(body.currency, 3).toUpperCase() || "NGN", reference,
      related_user_id: isUuid(body.related_user_id) ? body.related_user_id : null,
      metadata: body.metadata && typeof body.metadata === "object" ? body.metadata : {},
    }).select("*").single();
    return error ? fail("Ledger posting failed; references are unique and cannot be duplicated.", 409) : reply({ ok: true, entry: data }, 201);
  }

  if (action === "conversation_create") {
    const memberIds = Array.isArray(body.member_user_ids) ? [...new Set([userId, ...body.member_user_ids.filter(isUuid)])].slice(0, 100) : [userId];
    const { data: conversation, error } = await db.from("mc_conversations").insert({
      conversation_type: ["direct","group","support","class"].includes(asText(body.type, 20)) ? body.type : "direct",
      title: asText(body.title, 160), created_by: userId,
    }).select("*").single();
    if (error) return fail("Conversation could not be created.", 500);
    const { error: membersError } = await db.from("mc_conversation_members").insert(memberIds.map((id: string) => ({
      conversation_id: conversation.id, user_id: id, member_role: id === userId ? "owner" : "member",
    })));
    if (membersError) {
      await db.from("mc_conversations").delete().eq("id", conversation.id);
      return fail("Conversation membership could not be created; conversation was rolled back.", 500);
    }
    return reply({ ok: true, conversation, member_count: memberIds.length }, 201);
  }

  if (action === "message_send") {
    if (!isUuid(body.conversation_id)) return fail("A valid conversation is required.");
    const { data: membership } = await db.from("mc_conversation_members").select("conversation_id").eq("conversation_id", body.conversation_id).eq("user_id", userId).maybeSingle();
    if (!membership) return fail("You are not a member of this conversation.", 403);
    const message = asText(body.message, 10000);
    if (!message) return fail("Message text cannot be empty.");
    const { data, error } = await db.from("mc_messages").insert({
      room_id: body.conversation_id, sender_user_id: userId, body: message,
    }).select("*").single();
    return error ? fail("Message could not be sent.", 500) : reply({ ok: true, message: data }, 201);
  }

  if (action === "parent_coin_request") {
    const coins = Number(body.coins);
    if (!Number.isInteger(coins) || coins < 1 || coins > 100000) return fail("Enter a valid coin amount.");
    const { data, error } = await db.rpc("mc_create_parent_coin_request", { p_student_user_id: userId, p_requested_coins: coins, p_note: asText(body.note, 300) });
    return error ? fail(error.message || "Parent request could not be created.", 400) : reply(data, 201);
  }

  return fail("Unsupported workflow action.");
});
