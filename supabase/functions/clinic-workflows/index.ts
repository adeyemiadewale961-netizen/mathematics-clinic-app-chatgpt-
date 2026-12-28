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
  const { data: roleRows, error: roleError } = await db.from("user_roles").select("role,branch_id").eq("user_id", userId);
  if (roleError) return reply({ error: "Account permissions could not be verified." }, 503);
  const roles = new Set((roleRows ?? []).filter((r: { role: string; branch_id?: string | null }) => {
    const role = r.role.toLowerCase();
    return !["director", "admin", "lead", "manager", "lead_admin", "finance"].includes(role) || r.branch_id == null;
  }).map((r: { role: string }) => r.role.toLowerCase()));
  const hasRole = (allowed: string[]) => allowed.some((role) => roles.has(role));
  const requireRole = (allowed: string[]) => hasRole(allowed);
  if (!hasRole(["director","admin"])) {
    const { data: suspension, error: suspensionError } = await db.from("mc_account_suspensions")
      .select("status,expires_at").eq("user_id", userId).maybeSingle();
    if (suspensionError) return reply({ error: "Your account status could not be verified." }, 503);
    if (suspension?.status === "suspended" && (!suspension.expires_at || Date.parse(suspension.expires_at) > Date.now())) {
      return reply({ error: "This account is suspended. Contact Mathematics Clinic administration." }, 403);
    }
    if (suspension?.status === "suspended" && suspension.expires_at && Date.parse(suspension.expires_at) <= Date.now()) {
      await db.from("mc_account_suspensions").update({ status: "active", restored_at: new Date().toISOString() }).eq("user_id", userId);
    }
  }
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply({ error: "A valid JSON request is required." }, 400); }
  const action = asText(body.action, 80);
  const fail = (message: string, status = 400) => reply({ error: message }, status);

  if (action === "local_competition_create") {
    const { data: link, error: linkError } = await db.from("mc_clinic_identity_links")
      .select("clinic_id").eq("user_id", userId).maybeSingle();
    if (linkError || !link) return fail("Your Mathematics Clinic account could not be verified.", 403);
    const { data: account, error: accountError } = await db.from("mc_clinic_accounts")
      .select("clinic_id,account_role,account_status,state,full_name").eq("clinic_id", link.clinic_id).maybeSingle();
    if (accountError || !account || account.account_status !== "active" || account.account_role !== "student") {
      return fail("Only an active student account can host a Local Competition.", 403);
    }
    const title = asText(body.title, 120) || "Local Competition";
    const mode = body.mode === "countdown" ? "countdown" : "normal";
    const questionCount = Number.isInteger(body.question_count) ? Math.max(20, Math.min(200, Number(body.question_count))) : 20;
    const durationMinutes = mode === "countdown" && Number.isInteger(body.duration_minutes)
      ? Math.max(1, Math.min(120, Number(body.duration_minutes))) : 1440;
    const academicLevel = Number(body.level);
    if (![1, 2, 3].includes(academicLevel)) return fail("Choose the academic level for this Local Competition.");
    const requestedDifficulty = ["easy","medium","hard","mixed"].includes(String(body.difficulty)) ? String(body.difficulty) : "easy";
    const requestedTopicNames = Array.isArray(body.topic_names)
      ? [...new Set(body.topic_names.filter((value: unknown) => typeof value === "string").map((value: string) => {
          const raw = value.trim();
          return raw.startsWith("topic:") ? raw.slice(6) : raw.startsWith("subtopic:") ? raw.slice(9) : raw;
        }).filter(Boolean))].slice(0, 40)
      : [];
    if (!requestedTopicNames.length) return fail("Select at least one Question Bank topic or subtopic.");
    const topicTitles = new Set(requestedTopicNames.map((value: string) => value.trim().toLocaleUpperCase()));
    const { data: approvedQuestions, error: questionError } = await db.from("mc_question_bank")
      .select("id,topic,subtopic,additional_topics,tags,options,prompt,difficulty")
      .eq("status", "approved")
      .or("level.eq." + academicLevel + ",additional_levels.cs.{" + academicLevel + "}")
      .limit(1000);
    if (questionError) return fail("Approved Question Bank items could not be loaded.", 503);
    const approvedIds = (approvedQuestions ?? []).map((question: Record<string, unknown>) => String(question.id));
    const { data: answerKeys, error: answerKeysError } = approvedIds.length
      ? await db.from("mc_question_answers").select("question_id").in("question_id", approvedIds)
      : { data: [], error: null };
    if (answerKeysError) return fail("Question answer availability could not be checked.", 503);
    const answerableIds = new Set((answerKeys ?? []).map((row: Record<string, unknown>) => String(row.question_id)));
    const eligibleQuestions = (approvedQuestions ?? []).filter((question: Record<string, unknown>) => {
      const names = [question.topic, question.subtopic, ...(Array.isArray(question.additional_topics) ? question.additional_topics : [])]
        .map((value: unknown) => String(value ?? "").trim().toLocaleUpperCase()).filter(Boolean);
      return names.some((name: string) => topicTitles.has(name))
        && (requestedDifficulty === "mixed" || question.difficulty === requestedDifficulty)
        && answerableIds.has(String(question.id));
    }).filter((question: Record<string, unknown>) =>
      !(Array.isArray(question.tags) && question.tags.includes("x"))
      && typeof question.prompt === "string" && question.prompt.trim()
      && Array.isArray(question.options) && question.options.length >= 2
      && question.options.every((option: unknown) => typeof option === "string" && option.trim())
    );
    for (let i = eligibleQuestions.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [eligibleQuestions[i], eligibleQuestions[j]] = [eligibleQuestions[j], eligibleQuestions[i]];
    }
    if (eligibleQuestions.length < questionCount) {
      return fail("The selected Question Bank topics have only " + eligibleQuestions.length + " approved questions for this level. Choose more topics or a smaller paper.", 409);
    }
    const selectedQuestions = eligibleQuestions.slice(0, questionCount);
    const configuredFee = Math.ceil(questionCount / 20) * 10;
    const now = new Date().toISOString();
    const { data: competition, error: competitionError } = await db.from("mc_competitions").insert({
      title, competition_tier: "local", state_code: null, competition_scope: "private",
      host_branch_id: null, created_for_role: "student", status: "active",
      scheduled_start: now, timezone: "Africa/Lagos",
      settings: { mode, question_count: questionCount, duration_minutes: durationMinutes,
        academic_level: academicLevel, difficulty: requestedDifficulty, selected_topic_names: requestedTopicNames,
        selected_topics: [...topicTitles], entry_fee_coins: configuredFee,
        invite_only: true, created_from: "friend_invite", host_user_id: userId },
      created_by: userId,
    }).select("*").single();
    if (competitionError || !competition) return fail("Your Local Competition could not be created.", 500);
    const { data: stage, error: stageError } = await db.from("mc_competition_stages").insert({
      competition_id: competition.id, stage_number: 1, title: "Local Challenge",
      status: "active", scheduled_start: now, started_at: mode === "countdown" ? null : now, duration_minutes: durationMinutes,
      scoring_rules: { mode, question_count: questionCount, duration_minutes: durationMinutes },
    }).select("*").single();
    if (stageError || !stage) {
      await db.from("mc_competitions").delete().eq("id", competition.id);
      return fail("The Local Competition room could not be opened.", 500);
    }
    const stageQuestionRows = selectedQuestions.map((question: Record<string, unknown>, index: number) => ({
      stage_id: stage.id, question_id: question.id, sort_order: index + 1,
      selected_topic: String(question.topic ?? ""), created_by: userId,
    }));
    const { error: stageQuestionsError } = await db.from("mc_competition_stage_questions").insert(stageQuestionRows);
    if (stageQuestionsError) {
      await db.from("mc_competitions").delete().eq("id", competition.id);
      return fail("The selected Question Bank items could not be attached to this competition.", 500);
    }
    const { data: wallet, error: walletError } = await db.rpc("mc_wallet_post_transaction", {
      p_user_id: userId, p_coin_delta: -configuredFee, p_event_type: "competition_entry",
      p_idempotency_key: "local-comp-create:" + competition.id + ":" + userId,
      p_actor_user_id: userId, p_source_type: "competition", p_source_id: competition.id,
      p_metadata: { question_count: questionCount, mode, configured_fee: configuredFee },
    });
    if (walletError || wallet?.ok === false) {
      await db.from("mc_competitions").delete().eq("id", competition.id);
      return fail(walletError?.message || "You do not have enough coins to create this Local Competition.", 402);
    }
    const { error: entryError } = await db.from("mc_competition_entries").insert({
      competition_id: competition.id, stage_id: stage.id, user_id: userId,
      entry_status: "eligible", entry_coins: wallet && wallet.charged === false ? 0 : configuredFee, score: 0,
    });
    if (entryError) {
      if (!(wallet && wallet.charged === false)) {
        await db.rpc("mc_wallet_post_transaction", {
          p_user_id: userId, p_coin_delta: configuredFee, p_event_type: "reversal",
          p_idempotency_key: "local-comp-refund:" + competition.id + ":" + userId,
          p_actor_user_id: userId, p_source_type: "competition", p_source_id: competition.id,
          p_metadata: { reason: "host_entry_creation_failed", original_fee: configuredFee },
        });
      }
      await db.from("mc_competitions").delete().eq("id", competition.id);
      return fail("Your host entry could not be created. Any charged coins have been returned.", 500);
    }
    return reply({ ok: true, competition, stage, configured_fee: configuredFee,
      charged: !(wallet && wallet.charged === false), wallet,
      host: { clinic_id: account.clinic_id, full_name: account.full_name } }, 201);
  }

  if (action === "local_competition_invite") {
    if (!isUuid(body.competition_id)) return fail("Choose a valid Local Competition.");
    const contact = asText(body.contact, 80);
    if (!contact) return fail("Enter your friend's phone number or Clinic ID.");
    const { data: competition, error: competitionError } = await db.from("mc_competitions")
      .select("id,title,competition_tier,status,created_by")
      .eq("id", body.competition_id).eq("competition_tier", "local").eq("created_by", userId).maybeSingle();
    if (competitionError || !competition || competition.status !== "active") return fail("Only the host can invite friends to an active Local Competition.", 403);
    let targetAccount: Record<string, unknown> | null = null;
    const clinicLookup = await db.from("mc_clinic_accounts")
      .select("clinic_id,full_name,phone,account_role,account_status")
      .eq("clinic_id", contact.toUpperCase()).maybeSingle();
    if (clinicLookup.data) targetAccount = clinicLookup.data;
    if (!targetAccount) {
      const digits = contact.replace(/\D/g, "");
      if (digits.length < 7) return fail("Enter a valid phone number or Mathematics Clinic ID.");
      const phoneLookup = await db.from("mc_clinic_accounts")
        .select("clinic_id,full_name,phone,account_role,account_status")
        .ilike("phone", "%" + digits.slice(-10)).limit(3);
      if (phoneLookup.error) return fail("Friend lookup could not be completed.", 503);
      if ((phoneLookup.data ?? []).length > 1) return fail("More than one account matched that phone number. Use the friend's Clinic ID instead.", 409);
      targetAccount = phoneLookup.data?.[0] ?? null;
    }
    if (!targetAccount || targetAccount.account_status !== "active" || targetAccount.account_role !== "student") {
      return fail("No active student account was found. Ask your friend for their Mathematics Clinic ID.", 404);
    }
    const { data: targetLink, error: targetLinkError } = await db.from("mc_clinic_identity_links")
      .select("user_id").eq("clinic_id", String(targetAccount.clinic_id)).maybeSingle();
    if (targetLinkError || !targetLink?.user_id) return fail("That Clinic account is not ready to receive invitations.", 404);
    if (targetLink.user_id === userId) return fail("You cannot invite yourself.", 400);
    const { data: existing } = await db.from("mc_local_competition_invites")
      .select("id,status").eq("competition_id", competition.id).eq("invitee_user_id", targetLink.user_id).maybeSingle();
    if (existing?.status === "accepted") return fail("This friend has already joined your competition.", 409);
    const { data: invite, error: inviteError } = await db.from("mc_local_competition_invites").upsert({
      competition_id: competition.id, inviter_user_id: userId, invitee_user_id: targetLink.user_id,
      status: "pending", responded_at: null,
    }, { onConflict: "competition_id,invitee_user_id" }).select("*").single();
    if (inviteError || !invite) return fail("The invitation could not be sent.", 500);
    await db.from("mc_notifications").insert({
      user_id: targetLink.user_id, category: "competition", title: "Local Competition invitation",
      body: "You have been invited to " + competition.title + ". Open Competition in Mathematics Clinic to accept or decline.",
      payload: { competition_id: competition.id, invitation_id: invite.id, invitation_type: "local_friend" },
      scheduled_for: new Date().toISOString(), sent_at: new Date().toISOString(),
      idempotency_key: "local-comp-invite:" + invite.id,
    });
    return reply({ ok: true, invite, friend: { clinic_id: targetAccount.clinic_id, full_name: targetAccount.full_name } }, 201);
  }

  if (action === "local_competition_invite_accept_link") {
    if (!isUuid(body.competition_id)) return fail("This competition invitation link is invalid.");
    const competitionId = String(body.competition_id);
    const { data: competition, error: competitionError } = await db.from("mc_competitions")
      .select("id,title,competition_tier,status,created_by,settings")
      .eq("id", competitionId).eq("competition_tier", "local").maybeSingle();
    if (competitionError || !competition || competition.status !== "active") return fail("This Local Competition is no longer available.", 404);
    if (competition.created_by === userId) return fail("You created this competition; you cannot accept your own invitation.", 409);
    const { data: account } = await db.from("mc_clinic_identity_links").select("clinic_id").eq("user_id", userId).maybeSingle();
    if (!account) return fail("Sign in to an active Mathematics Clinic student account to accept this challenge.", 403);
    const { data: clinicAccount } = await db.from("mc_clinic_accounts").select("account_role,account_status").eq("clinic_id", account.clinic_id).maybeSingle();
    if (!clinicAccount || clinicAccount.account_role !== "student" || clinicAccount.account_status !== "active") return fail("Only active student accounts can join a Local Competition.", 403);
    const { data: stage, error: stageError } = await db.from("mc_competition_stages").select("id").eq("competition_id", competitionId).eq("stage_number", 1).eq("status", "active").maybeSingle();
    if (stageError || !stage) return fail("The competition stage is not available.", 404);
    const { data: invite, error: inviteError } = await db.from("mc_local_competition_invites").upsert({
      competition_id: competitionId, inviter_user_id: competition.created_by, invitee_user_id: userId,
      status: "accepted", responded_at: new Date().toISOString(),
    }, { onConflict: "competition_id,invitee_user_id" }).select("*").single();
    if (inviteError || !invite) return fail("The invitation could not be accepted.", 500);
    const { data: existingEntry, error: existingEntryError } = await db.from("mc_competition_entries")
      .select("id").eq("competition_id", competitionId).eq("stage_id", stage.id).eq("user_id", userId).maybeSingle();
    if (existingEntryError) return fail("Your competition entry could not be checked.", 503);
    if (!existingEntry) {
      const { error: entryError } = await db.from("mc_competition_entries").insert({
        competition_id: competitionId, stage_id: stage.id, user_id: userId, entry_status: "eligible", entry_coins: 0, score: 0,
      });
      if (entryError) return fail("Your competition entry could not be created.", 500);
    }
    return reply({ ok: true, invite, competition: { id: competition.id, title: competition.title } });
  }

  if (action === "local_competition_invites_list") {
    const { data: invites, error: invitesError } = await db.from("mc_local_competition_invites")
      .select("*").or("inviter_user_id.eq." + userId + ",invitee_user_id.eq." + userId)
      .order("created_at", { ascending: false }).limit(500);
    if (invitesError) return fail("Local Competition invitations could not be loaded.", 503);
    const rows = invites ?? [];
    const competitionIds = [...new Set(rows.map((row: Record<string, unknown>) => String(row.competition_id)))];
    const userIds = [...new Set(rows.flatMap((row: Record<string, unknown>) => [String(row.inviter_user_id), String(row.invitee_user_id)]))];
    const { data: competitionsRows } = competitionIds.length
      ? await db.from("mc_competitions").select("id,title,status,created_by").in("id", competitionIds)
      : { data: [] };
    const { data: linksRows } = userIds.length
      ? await db.from("mc_clinic_identity_links").select("user_id,clinic_id").in("user_id", userIds)
      : { data: [] };
    const clinicIds = (linksRows ?? []).map((row: Record<string, unknown>) => String(row.clinic_id));
    const { data: accountsRows } = clinicIds.length
      ? await db.from("mc_clinic_accounts").select("clinic_id,full_name").in("clinic_id", clinicIds)
      : { data: [] };
    const compMap = new Map((competitionsRows ?? []).map((row: Record<string, unknown>) => [String(row.id), row]));
    const linkMap = new Map((linksRows ?? []).map((row: Record<string, unknown>) => [String(row.user_id), String(row.clinic_id)]));
    const accountMap = new Map((accountsRows ?? []).map((row: Record<string, unknown>) => [String(row.clinic_id), row]));
    const result = rows.map((row: Record<string, unknown>) => {
      const inviterClinic = linkMap.get(String(row.inviter_user_id));
      const inviteeClinic = linkMap.get(String(row.invitee_user_id));
      return {
        ...row, competition: compMap.get(String(row.competition_id)) ?? null,
        inviter: accountMap.get(inviterClinic ?? "") ?? null,
        invitee: accountMap.get(inviteeClinic ?? "") ?? null,
        direction: row.invitee_user_id === userId ? "incoming" : "outgoing",
      };
    });
    const { data: hostedCompetitions, error: hostedError } = await db.from("mc_competitions")
      .select("id,title,status,scheduled_start,created_at")
      .eq("created_by", userId).eq("competition_tier", "local")
      .order("created_at", { ascending: false }).limit(10);
    if (hostedError) return fail("Your Local Competition rooms could not be loaded.", 503);
    const { data: myAttempts, error: myAttemptsError } = await db.from("mc_local_competition_attempts")
      .select("competition_id").eq("user_id", userId).limit(200);
    if (myAttemptsError) return fail("Your previous Local Competition history could not be loaded.", 503);
    const playedCompetitionIds = [...new Set((myAttempts ?? []).map((row: Record<string, unknown>) => String(row.competition_id)))];
    const { data: opponentAttempts, error: opponentsError } = playedCompetitionIds.length
      ? await db.from("mc_local_competition_attempts").select("user_id").in("competition_id", playedCompetitionIds).neq("user_id", userId).limit(1000)
      : { data: [], error: null };
    if (opponentsError) return fail("Your previous competitors could not be loaded.", 503);
    const opponentIds = [...new Set((opponentAttempts ?? []).map((row: Record<string, unknown>) => String(row.user_id)))];
    const { data: opponentLinks, error: opponentLinksError } = opponentIds.length
      ? await db.from("mc_clinic_identity_links").select("user_id,clinic_id").in("user_id", opponentIds)
      : { data: [], error: null };
    if (opponentLinksError) return fail("Your previous competitors could not be identified.", 503);
    const opponentClinicIds = (opponentLinks ?? []).map((row: Record<string, unknown>) => String(row.clinic_id));
    const { data: opponentAccounts, error: opponentAccountsError } = opponentClinicIds.length
      ? await db.from("mc_clinic_accounts").select("clinic_id,full_name").in("clinic_id", opponentClinicIds)
      : { data: [], error: null };
    if (opponentAccountsError) return fail("Your previous competitors' profiles could not be loaded.", 503);
    const opponentNames = new Map((opponentAccounts ?? []).map((row: Record<string, unknown>) => [String(row.clinic_id), String(row.full_name ?? "Clinic competitor")]));
    const recentOpponents = (opponentLinks ?? []).map((row: Record<string, unknown>) => ({
      user_id: String(row.user_id), clinic_id: String(row.clinic_id), full_name: opponentNames.get(String(row.clinic_id)) ?? "Clinic competitor",
    }));
    return reply({ ok: true, invitations: result, hosted_competitions: hostedCompetitions ?? [], recent_opponents: recentOpponents });
  }

  if (action === "local_competition_invite_respond") {
    if (!isUuid(body.invite_id) || !["accepted","declined"].includes(String(body.response))) return fail("Choose a valid invitation response.");
    const { data: invite, error: inviteError } = await db.from("mc_local_competition_invites")
      .select("*").eq("id", body.invite_id).eq("invitee_user_id", userId).eq("status", "pending").maybeSingle();
    if (inviteError || !invite) return fail("This invitation is no longer available.", 404);
    if (body.response === "accepted") {
      const { data: competition, error: competitionError } = await db.from("mc_competitions")
        .select("id,status,competition_tier").eq("id", invite.competition_id).maybeSingle();
      if (competitionError || !competition || competition.competition_tier !== "local" || competition.status !== "active") {
        return fail("This Local Competition is no longer open.", 409);
      }
      const { data: stage, error: stageError } = await db.from("mc_competition_stages")
        .select("id").eq("competition_id", invite.competition_id).eq("stage_number", 1).eq("status", "active").maybeSingle();
      if (stageError || !stage) return fail("The Local Competition has already closed.", 409);
      const { data: acceptedInvite, error: acceptError } = await db.from("mc_local_competition_invites")
        .update({ status: "accepted", responded_at: new Date().toISOString() })
        .eq("id", invite.id).eq("invitee_user_id", userId).eq("status", "pending").select("*").single();
      if (acceptError || !acceptedInvite) return fail("Your invitation response could not be saved.", 500);
      const { error: entryError } = await db.from("mc_competition_entries").upsert({
        competition_id: invite.competition_id, stage_id: stage.id, user_id: userId,
        entry_status: "eligible", entry_coins: 0, score: 0,
      }, { onConflict: "stage_id,user_id", ignoreDuplicates: true });
      if (entryError) {
        await db.from("mc_local_competition_invites").update({ status: "pending", responded_at: null }).eq("id", invite.id);
        return fail("You could not join this Local Competition. The invitation remains available.", 500);
      }
      return reply({ ok: true, invite: acceptedInvite });
    }
    const { data: updated, error: updateError } = await db.from("mc_local_competition_invites")
      .update({ status: "declined", responded_at: new Date().toISOString() })
      .eq("id", invite.id).eq("invitee_user_id", userId).eq("status", "pending").select("*").single();
    if (updateError || !updated) return fail("Your invitation response could not be saved.", 500);
    return reply({ ok: true, invite: updated });
  }

  if (action === "local_competition_paper_start") {
    if (!isUuid(body.competition_id)) return fail("Choose a valid Local Competition.");
    const { data: competition, error: competitionError } = await db.from("mc_competitions")
      .select("id,status,competition_tier,settings").eq("id", body.competition_id)
      .eq("competition_tier", "local").maybeSingle();
    if (competitionError || !competition || competition.status !== "active") return fail("This Local Competition is no longer open.", 409);
    const { data: stage, error: stageError } = await db.from("mc_competition_stages")
      .select("id,started_at").eq("competition_id", competition.id).eq("stage_number", 1).eq("status", "active").maybeSingle();
    if (stageError || !stage) return fail("The Local Competition paper is not active.", 409);
    const { data: entry, error: entryError } = await db.from("mc_competition_entries")
      .select("id").eq("competition_id", competition.id).eq("stage_id", stage.id).eq("user_id", userId).maybeSingle();
    if (entryError || !entry) return fail("Accept the invitation before opening this competition paper.", 403);
    const { data: links, error: linksError } = await db.from("mc_competition_stage_questions")
      .select("question_id,sort_order").eq("stage_id", stage.id).order("sort_order");
    if (linksError || !links?.length) return fail("This competition has no selected Question Bank paper.", 409);
    const questionIds = links.map((row: Record<string, unknown>) => String(row.question_id));
    const { data: existing, error: existingError } = await db.from("mc_local_competition_attempts")
      .select("*").eq("stage_id", stage.id).eq("user_id", userId).maybeSingle();
    if (existingError) return fail("Your competition attempt could not be checked.", 503);
    if (existing?.status === "disqualified") return fail("This attempt was disqualified by the competition administrator. Contact the competition administrator.", 409);
    let attempt = existing;
    if (attempt?.status === "in_progress" && attempt.deadline_at && Date.parse(String(attempt.deadline_at)) <= Date.now()) {
      const expiredAt = new Date().toISOString();
      await db.from("mc_local_competition_attempts").update({ status: "expired", completed_at: expiredAt }).eq("id", attempt.id).eq("status", "in_progress");
      attempt = { ...attempt, status: "expired", completed_at: expiredAt };
    }
    if (!attempt) {
      const settings = competition.settings && typeof competition.settings === "object" ? competition.settings as Record<string, unknown> : {};
      let sharedStart = stage.started_at as string | null;
      if (settings.mode === "countdown" && !sharedStart) {
        const proposedStart = new Date().toISOString();
        await db.from("mc_competition_stages").update({ started_at: proposedStart }).eq("id", stage.id).is("started_at", null);
        const { data: startedStage, error: startedStageError } = await db.from("mc_competition_stages").select("started_at").eq("id", stage.id).maybeSingle();
        if (startedStageError || !startedStage?.started_at) return fail("The shared countdown could not be started. Please try again.", 503);
        sharedStart = String(startedStage.started_at);
      }
      const duration = Math.max(1, Math.min(120, Number(settings.duration_minutes) || 10));
      const deadline = settings.mode === "countdown" && sharedStart
        ? new Date(Date.parse(sharedStart) + duration * 60_000).toISOString()
        : null;
      const alreadyExpired = Boolean(deadline && Date.parse(deadline) <= Date.now());
      const { data: created, error: createError } = await db.from("mc_local_competition_attempts").insert({
        competition_id: competition.id, stage_id: stage.id, user_id: userId,
        question_ids: questionIds, deadline_at: deadline,
        status: alreadyExpired ? "expired" : "in_progress",
        completed_at: alreadyExpired ? new Date().toISOString() : null,
      }).select("*").single();
      if (createError || !created) return fail("Your competition paper could not be opened.", 503);
      attempt = created;
    }
    const attemptQuestionIds = Array.isArray(attempt.question_ids) ? attempt.question_ids : questionIds;
    const { data: questionRows, error: questionRowsError } = await db.from("mc_question_bank")
      .select("id,level,topic,subtopic,prompt,options,exam_type,exam_year,source_question_number,source_part,difficulty")
      .in("id", attemptQuestionIds).eq("status", "approved");
    if (questionRowsError || !questionRows) return fail("The selected competition questions could not be loaded.", 503);
    const byId = new Map(questionRows.map((row: Record<string, unknown>) => [String(row.id), row]));
    const orderedQuestions = attemptQuestionIds.map((id: string) => byId.get(String(id))).filter(Boolean);
    if (orderedQuestions.length !== attemptQuestionIds.length) return fail("One or more selected questions are no longer approved.", 409);
    return reply({
      ok: true,
      attempt: { id: attempt.id, started_at: attempt.started_at, deadline_at: attempt.deadline_at, status: attempt.status, total: orderedQuestions.length, score: attempt.score, responses: attempt.responses ?? {} },
      questions: orderedQuestions,
    });
  }

  if (action === "local_competition_results") {
    if (!isUuid(body.competition_id)) return fail("Choose a valid Local Competition.");
    const competitionId = String(body.competition_id);
    const { data: competition, error: competitionError } = await db.from("mc_competitions").select("id,created_by,competition_tier,status").eq("id", competitionId).eq("competition_tier", "local").maybeSingle();
    if (competitionError || !competition) return fail("Local Competition not found.", 404);
    if (competition.created_by !== userId) {
      const { data: membership } = await db.from("mc_competition_entries").select("id").eq("competition_id", competitionId).eq("user_id", userId).maybeSingle();
      const { data: invitation } = await db.from("mc_local_competition_invites").select("id").eq("competition_id", competitionId).eq("invitee_user_id", userId).eq("status", "accepted").maybeSingle();
      if (!membership && !invitation) return fail("Only the host and accepted participants can view this private leaderboard.", 403);
    }
    const { data: stage, error: stageError } = await db.from("mc_competition_stages").select("id").eq("competition_id", competitionId).eq("stage_number", 1).maybeSingle();
    if (stageError || !stage) return fail("The competition stage could not be found.", 404);
    const { data: entries, error: entriesError } = await db.from("mc_competition_entries").select("user_id,score,entry_status").eq("competition_id", competitionId).eq("stage_id", stage.id);
    if (entriesError) return fail("Competition participants could not be loaded.", 503);
    const userIds = (entries ?? []).map((row: Record<string, unknown>) => String(row.user_id));
    const { data: attempts, error: attemptsError } = userIds.length ? await db.from("mc_local_competition_attempts").select("user_id,status,completed_at,score").eq("competition_id", competitionId).in("user_id", userIds) : { data: [], error: null };
    if (attemptsError) return fail("Competition scores could not be loaded.", 503);
    const { data: links } = userIds.length ? await db.from("mc_clinic_identity_links").select("user_id,clinic_id").in("user_id", userIds) : { data: [] };
    const clinicIds = (links ?? []).map((row: Record<string, unknown>) => String(row.clinic_id));
    const { data: accounts } = clinicIds.length ? await db.from("mc_clinic_accounts").select("clinic_id,full_name").in("clinic_id", clinicIds) : { data: [] };
    const clinicByUser = new Map((links ?? []).map((row: Record<string, unknown>) => [String(row.user_id), String(row.clinic_id)]));
    const nameByClinic = new Map((accounts ?? []).map((row: Record<string, unknown>) => [String(row.clinic_id), String(row.full_name ?? "Clinic participant")]));
    const attemptByUser = new Map((attempts ?? []).map((row: Record<string, unknown>) => [String(row.user_id), row]));
    const leaderboard = (entries ?? []).map((row: Record<string, unknown>) => {
      const clinicId = clinicByUser.get(String(row.user_id)) ?? "";
      const attempt = attemptByUser.get(String(row.user_id)) as Record<string, unknown> | undefined;
      return { user_id: row.user_id, clinic_id: clinicId, full_name: nameByClinic.get(clinicId) ?? "Clinic participant", score: Number(attempt?.score ?? row.score ?? 0), status: String(attempt?.status ?? "not_started"), completed_at: attempt?.completed_at ?? null, entry_status: row.entry_status };
    }).sort((a: Record<string, unknown>, b: Record<string, unknown>) => Number(b.score) - Number(a.score) || (a.completed_at && b.completed_at ? Date.parse(String(a.completed_at)) - Date.parse(String(b.completed_at)) : a.completed_at ? -1 : b.completed_at ? 1 : 0));
    return reply({ ok: true, leaderboard });
  }

  if (action === "local_competition_focus_event") {
    if (!isUuid(body.attempt_id) || !["app_hidden","app_resumed"].includes(String(body.event_type))) return fail("A valid competition focus event is required.");
    const { data: attempt, error: attemptError } = await db.from("mc_local_competition_attempts")
      .select("id,competition_id,stage_id,status,score,responses,question_ids")
      .eq("id", body.attempt_id).eq("user_id", userId).maybeSingle();
    if (attemptError || !attempt) return fail("Your active competition attempt could not be verified.", 404);
    const eventType = String(body.event_type);
    const now = new Date().toISOString();
    // Log focus changes without automatic disqualification. Mobile browsers emit hidden/pagehide events during refresh and lifecycle restoration.
    const { error: eventError } = await db.from("mc_competition_events").insert({
      competition_id: attempt.competition_id, stage_id: attempt.stage_id, actor_user_id: userId,
      event_type: eventType === "app_hidden" ? "participant_app_hidden" : "participant_app_resumed",
      reason: eventType === "app_hidden" ? "Participant left or minimized the competition app." : "Participant returned to the competition app.",
      payload: { attempt_id: attempt.id, score_at_event: Number(attempt.score ?? 0), answered_questions: Object.keys(attempt.responses ?? {}).length, total_questions: (attempt.question_ids ?? []).length, observed_at: now },
    });
    if (eventError) return fail("The competition integrity event could not be saved.", 503);
    if (eventType === "app_hidden") {
      const { data: staffRows } = await db.from("user_roles").select("user_id,role,branch_id").in("role", ["director","admin","lead","manager"]);
      const recipients = [...new Set((staffRows ?? []).filter((row: Record<string, unknown>) => row.branch_id == null).map((row: Record<string, unknown>) => String(row.user_id)))];
      if (recipients.length) {
        const { data: competition } = await db.from("mc_competitions").select("title").eq("id", attempt.competition_id).maybeSingle();
        await db.from("mc_notifications").insert(recipients.map((recipient) => ({
          user_id: recipient, category: "competition", title: "Competition integrity alert",
          body: "A participant minimized or left the Mathematics Clinic competition screen. Review the competition event log.",
          payload: { competition_id: attempt.competition_id, attempt_id: attempt.id, participant_user_id: userId, event_type: "participant_app_hidden", competition_title: competition?.title ?? "Competition" },
          scheduled_for: now, sent_at: now, is_important: true,
          idempotency_key: "competition-focus:" + attempt.id + ":" + now,
        })));
      }
    }
    return reply({ ok: true, disqualified: false });
  }

  if (action === "local_competition_paper_answer") {
    if (!isUuid(body.attempt_id) || !isUuid(body.question_id) || !["A","B","C","D","E"].includes(String(body.choice))) {
      return fail("The attempt, question, or selected answer is invalid.");
    }
    const { data: attempt, error: attemptError } = await db.from("mc_local_competition_attempts")
      .select("*").eq("id", body.attempt_id).eq("user_id", userId).maybeSingle();
    if (attemptError || !attempt) return fail("Your Local Competition attempt could not be found.", 404);
    if (attempt.status !== "in_progress") return fail("This competition paper is no longer accepting answers.", 409);
    if (attempt.deadline_at && Date.parse(attempt.deadline_at) <= Date.now()) {
      await db.from("mc_local_competition_attempts").update({ status: "expired", completed_at: new Date().toISOString() }).eq("id", attempt.id);
      return fail("The countdown has ended. Your answers have been saved.", 409);
    }
    const questionIds = Array.isArray(attempt.question_ids) ? attempt.question_ids.map(String) : [];
    const questionId = String(body.question_id);
    if (!questionIds.includes(questionId)) return fail("This question is not part of your competition paper.", 403);
    const responses = attempt.responses && typeof attempt.responses === "object" ? attempt.responses as Record<string, unknown> : {};
    if (Object.prototype.hasOwnProperty.call(responses, questionId)) {
      const { data: priorAnswer } = await db.from("mc_question_answers").select("correct_answer").eq("question_id", questionId).maybeSingle();
      return reply({ ok: true, duplicate: true, is_correct: String(priorAnswer?.correct_answer ?? "").toUpperCase() === String(responses[questionId] ?? "").toUpperCase(), score: Number(attempt.score), completed: attempt.status === "completed" });
    }
    const { data: answerRow, error: answerError } = await db.from("mc_question_answers")
      .select("correct_answer").eq("question_id", questionId).maybeSingle();
    if (answerError || !answerRow) return fail("The answer key for this question is not available.", 503);
    const correct = String(answerRow.correct_answer).trim().toUpperCase() === String(body.choice);
    const nextScore = Number(attempt.score) + (correct ? 1 : 0);
    const nextResponses = { ...responses, [questionId]: String(body.choice) };
    const completed = questionIds.every((id: string) => Object.prototype.hasOwnProperty.call(nextResponses, id));
    const { error: saveError } = await db.from("mc_local_competition_attempts").update({
      responses: nextResponses, score: nextScore,
      status: completed ? "completed" : "in_progress",
      completed_at: completed ? new Date().toISOString() : null,
    }).eq("id", attempt.id).eq("user_id", userId).eq("status", "in_progress");
    if (saveError) return fail("Your answer could not be saved.", 503);
    if (completed) {
      await db.from("mc_competition_entries").update({ score: nextScore })
        .eq("competition_id", attempt.competition_id).eq("stage_id", attempt.stage_id).eq("user_id", userId);
    }
    return reply({ ok: true, duplicate: false, is_correct: correct, score: nextScore, completed });
  }

  if (action === "competition_create") {
    if (!requireRole(staffRoles)) return fail("Competition administration permission is required.", 403);
    const title = asText(body.title, 200);
    const tier = asText(body.tier, 40);
    const stages = Array.isArray(body.stages) ? body.stages : [];
    if (!title || !["state", "interstate_pro", "national", "local", "teacher"].includes(tier) || stages.length < 1 || stages.length > 10) return fail("Provide a title, valid competition track, and one to ten stages.");
    const requiredStages = tier === "state" || tier === "interstate_pro" ? 3 : tier === "national" ? 6 : null;
    if (requiredStages !== null && stages.length !== requiredStages) return fail("This competition track requires exactly " + requiredStages + " stages.");
    if ((tier === "state" || tier === "local") && !asText(body.state_code, 30)) return fail("A State/area is required for this competition.");
    if (tier === "state" && stages.some((stage: Record<string, unknown>, index: number) => index < 2 && Number(stage.qualification_percent ?? 50) !== 50)) return fail("State stages 1 and 2 must qualify 50% of participants.");
    if (tier === "interstate_pro" && stages.some((stage: Record<string, unknown>, index: number) => index < 2 && Number(stage.qualification_percent ?? 50) !== 50)) return fail("Interstate Pro stages 1 and 2 must qualify 50% of participants.");
    if (tier === "national" && stages.some((stage: Record<string, unknown>, index: number) => index < 5 && Number(stage.qualification_percent ?? 50) !== 50)) return fail("National stages 1 through 5 must qualify 50% of participants.");
    if (requiredStages !== null && stages.some((stage: Record<string, unknown>, index: number) => index === requiredStages - 1 && (stage.qualification_percent != null || stage.qualification_limit != null))) return fail("The final standard-track stage uses its built-in podium or qualification rule; do not override it.");
    if (requiredStages !== null && stages.some((stage: Record<string, unknown>) => stage.qualification_limit != null)) return fail("Standard competition tracks use their built-in qualification limits.");
    const { data: competition, error } = await db.from("mc_competitions").insert({
      title, competition_tier: tier, state_code: asText(body.state_code, 30) || null,
      competition_scope: ["public","private","branch","state"].includes(String(body.competition_scope)) ? body.competition_scope : (tier === "local" ? "branch" : "public"),
      host_branch_id: isUuid(body.host_branch_id) ? body.host_branch_id : null,
      created_for_role: tier === "teacher" ? "teacher" : "student",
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

  if (action === "competition_reenter_state") {
    if (!isUuid(body.competition_id)) return fail("A valid state competition is required.");
    const { data, error } = await db.rpc("mc_reenter_state_competition", { p_competition_id: body.competition_id, p_user_id: userId });
    if (error) return fail(error.message || "State competition re-entry could not be completed.", error.code === "42501" ? 403 : 400);
    return reply({ ok: true, ...data });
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
    let competitionStatus = next === "active" ? "active" : next === "paused" ? "paused" : next === "cancelled" ? "cancelled" : "scheduled";
    let currentStage = stage.stage_number;
    if (next === "completed") {
      const { data: followingStage, error: followingError } = await db.from("mc_competition_stages")
        .select("id,stage_number,scheduled_start").eq("competition_id", body.competition_id)
        .eq("stage_number", stage.stage_number + 1).maybeSingle();
      if (followingError) return fail("The next competition stage could not be checked.", 503);
      if (followingStage) {
        currentStage = followingStage.stage_number;
        competitionStatus = "scheduled";
        await db.from("mc_competition_stages").update({ status: "scheduled" }).eq("id", followingStage.id).eq("status", "pending");
      } else {
        competitionStatus = "completed";
      }
    }
    const { error: competitionUpdateError } = await db.from("mc_competitions")
      .update({ status: competitionStatus, current_stage: currentStage, updated_at: now }).eq("id", body.competition_id);
    if (competitionUpdateError) return fail("Competition progress could not be advanced.", 500);
    await db.from("mc_competition_events").insert({
      competition_id: body.competition_id, stage_id: body.stage_id, actor_user_id: userId,
      event_type: "stage_" + next, reason: asText(body.reason),
      payload: { stage_number: stage.stage_number, next_stage: currentStage, competition_status: competitionStatus },
    });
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
    if (stage.status !== "completed") {
      const { error: finalizeError } = await db.from("mc_competition_stages")
        .update({ status: "completed", completed_at: new Date().toISOString() }).eq("id", stage.id);
      if (finalizeError) return fail("Stage qualification could not be finalized.", 500);
    }
    const { data: ranked, error } = await db.from("mc_competition_entries")
      .select("id,entry_status,rank").eq("stage_id", stage.id).neq("entry_status", "disqualified");
    if (error) return fail("Final competition rankings could not be loaded.", 500);
    const rows = ranked ?? [];
    const qualified = rows.filter((entry: { entry_status: string }) => entry.entry_status === "qualified").length;
    return reply({ ok: true, entries_ranked: rows.length, qualified, eliminated: rows.filter((entry: { entry_status: string }) => entry.entry_status === "eliminated").length });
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

  if (action === "onesignal_config") {
    const appId = (Deno.env.get("ONESIGNAL_APP_ID") ?? "").trim();
    const apiKey = (Deno.env.get("ONESIGNAL_REST_API_KEY") ?? "").trim();
    // A PEM service-account key is not a OneSignal REST API key. Do not
    // initialise the client SDK when the server-side push credential is malformed.
    const validApiKey = Boolean(apiKey) && !/[\r\n\t ]/.test(apiKey) && !/-----BEGIN .*PRIVATE KEY-----/i.test(apiKey);
    const enabled = Boolean(appId && validApiKey);
    return reply({
      ok: true,
      enabled,
      app_id: enabled ? appId : null,
      reason: enabled ? null : "OneSignal server credentials are missing or invalid.",
    });
  }

  if (action === "notification_broadcast") {
    if (!requireRole(staffRoles)) return fail("Notification administration permission is required.", 403);
    const requestedRoles = Array.isArray(body.audience_roles)
      ? [...new Set(body.audience_roles.filter((role: unknown) => ["student", "teacher", "parent"].includes(String(role))))]
      : [];
    const requestedLevels = Array.isArray(body.academic_levels)
      ? [...new Set(body.academic_levels.map(Number).filter((level: number) => [1, 2, 3].includes(level)))]
      : [1, 2, 3];
    const audienceRoles = requestedRoles.length ? requestedRoles : ["student", "teacher", "parent"];
    const academicLevels = requestedLevels.length ? requestedLevels : [1, 2, 3];
    const title = asText(body.title, 200) || "Mathematics Clinic Notice";
    const message = asText(body.message, 4000);
    const allowedNotificationCategories = ["general", "competition", "ttt", "assignments", "family", "teacher", "multiplication", "learning", "research", "other"];
    const requestedCategory = asText(body.category, 60).toLowerCase();
    const notificationCategory = allowedNotificationCategories.includes(requestedCategory) ? requestedCategory : "general";
    const isImportant = body.is_important === true;
    if (!message) return fail("Write the notification message first.");
    const requestedSchedule = typeof body.scheduled_for === "string" ? Date.parse(body.scheduled_for) : Date.now();
    if (!Number.isFinite(requestedSchedule)) return fail("Choose a valid notification date and time.");
    const scheduledFor = new Date(requestedSchedule).toISOString();
    const recipientIds = new Set<string>();

    for (const role of audienceRoles) {
      let accountQuery = db.from("mc_clinic_accounts")
        .select("clinic_id")
        .eq("account_status", "active")
        .eq("account_role", role)
        .limit(5000);
      if (role === "student") accountQuery = accountQuery.in("academic_level", academicLevels);
      const { data: accounts, error: accountError } = await accountQuery;
      if (accountError) return fail("Notification recipients could not be selected.", 503);
      const clinicIds = (accounts ?? []).map((row: { clinic_id: string }) => row.clinic_id);
      for (let offset = 0; offset < clinicIds.length && recipientIds.size < 5000; offset += 500) {
        const batch = clinicIds.slice(offset, offset + 500);
        const { data: links, error: linksError } = await db.from("mc_clinic_identity_links")
          .select("user_id").in("clinic_id", batch);
        if (linksError) return fail("Notification account links could not be loaded.", 503);
        for (const link of links ?? []) {
          recipientIds.add(String((link as { user_id: string }).user_id));
          if (recipientIds.size >= 5000) break;
        }
      }
      if (recipientIds.size >= 5000) break;
    }
    const userIds = [...recipientIds];
    if (!userIds.length) return fail("No active accounts match the selected notification audience.", 404);
    const broadcastId = crypto.randomUUID();
    const rows = userIds.map((recipientId) => ({
      user_id: recipientId,
      category: notificationCategory,
      is_important: isImportant,
      title,
      body: message,
      payload: { type: "clinic_broadcast", category: notificationCategory, is_important: isImportant, audience_roles: audienceRoles, academic_levels: academicLevels },
      scheduled_for: scheduledFor,
      idempotency_key: "clinic-broadcast:" + broadcastId + ":" + recipientId,
    }));
    const { error: insertError } = await db.from("mc_notifications").insert(rows);
    if (insertError) return fail("The notification could not be added to recipient inboxes.", 500);
    const appId = (Deno.env.get("ONESIGNAL_APP_ID") ?? "").trim();
    const apiKey = (Deno.env.get("ONESIGNAL_REST_API_KEY") ?? "").trim();
    const pushReady = Boolean(appId && apiKey)
      && !/[\r\n\t ]/.test(apiKey)
      && !/-----BEGIN .*PRIVATE KEY-----/i.test(apiKey);
    return reply({ ok: true, queued: userIds.length, scheduled_for: scheduledFor, push_ready: pushReady }, 201);
  }

  if (action === "notification_send") {
    if (!requireRole(staffRoles)) return fail("Notification administration permission is required.", 403);
    const userIds = Array.isArray(body.user_ids) ? [...new Set(body.user_ids.filter(isUuid))].slice(0, 5000) : [];
    const title = asText(body.title, 200);
    if (!userIds.length || !title) return fail("Select recipients and provide a notification title.");
    const rows = userIds.map((id: string) => ({
      user_id: id,
      category: asText(body.category, 60) || "general",
      is_important: body.is_important === true,
      title,
      body: asText(body.message, 4000),
      payload: body.payload && typeof body.payload === "object" ? body.payload : {},
      scheduled_for: typeof body.scheduled_for === "string" ? body.scheduled_for : new Date().toISOString(),
    }));
    const { error } = await db.from("mc_notifications").insert(rows);
    return error
      ? fail("Notifications could not be queued.", 500)
      : reply({ ok: true, queued: rows.length, push: "queued_for_OneSignal_dispatch" }, 201);
  }

  if (action === "invite_create") {
    const requestedReward = Number(body.reward_coins ?? 0);
    if (requestedReward > 0 && (!Number.isInteger(requestedReward) || requestedReward > 100000 || !requireRole(staffRoles))) {
      return fail("Only authorised staff can configure an invitation reward, up to 100,000 coins.", 403);
    }
    const email = asText(body.email, 320).toLowerCase();
    const phone = asText(body.phone, 40);
    if (!email && !phone) return fail("Provide an email address or phone number.");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Enter a valid email address.");
    const inviteCode = crypto.randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase();
    const { data, error } = await db.from("mc_invites").insert({
      inviter_user_id: userId, invite_code: inviteCode, invited_email: email || null, invited_phone: phone || null,
      reward_coins: Number.isInteger(body.reward_coins) ? Math.max(0, Math.min(100000, Number(body.reward_coins))) : 0,
      expires_at: new Date(Date.now() + 30 * 86400000).toISOString(),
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

  if (action === "teacher_payout_reconcile") {
    if (!requireRole(financeRoles)) return fail("Finance permission is required.", 403);
    if (!isUuid(body.teacher_user_id)) return fail("A valid teacher account is required.");
    const gross = Number(body.gross_amount_minor);
    const teacherPercent = Number(body.teacher_percent);
    const reference = asText(body.reference, 180);
    if (!Number.isSafeInteger(gross) || gross <= 0 || !Number.isFinite(teacherPercent) || teacherPercent <= 0 || teacherPercent > 100 || reference.length < 8) {
      return fail("Provide a positive gross amount, teacher share percentage, and unique reference.");
    }
    const { data, error } = await db.rpc("mc_reconcile_teacher_payout", {
      p_teacher_user_id: body.teacher_user_id, p_gross_amount_minor: gross,
      p_teacher_percent: teacherPercent, p_reference: reference, p_actor_user_id: userId,
    });
    return error ? fail(error.message || "Teacher payout reconciliation failed.", 409) : reply({ ok: true, reconciliation: data });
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
    const { data: relationshipSettings, error: relationshipSettingsError } = await db.from("mc_relationship_settings").select("parent_links_enabled").eq("id", true).maybeSingle();
    if (relationshipSettingsError) return fail("Parent connection settings could not be checked.", 503);
    if (relationshipSettings?.parent_links_enabled === false) return fail("Parent–student connections have been temporarily disabled by the Director.", 403);
    const coins = Number(body.coins);
    if (!Number.isInteger(coins) || coins < 1 || coins > 100000) return fail("Enter a valid coin amount.");
    const { data, error } = await db.rpc("mc_create_parent_coin_request", { p_student_user_id: userId, p_requested_coins: coins, p_note: asText(body.note, 300) });
    return error ? fail(error.message || "Parent request could not be created.", 400) : reply(data, 201);
  }


  if (action === "competition_list") {
    const { data, error } = await db.from("mc_competitions")
      .select("id,title,competition_tier,state_code,status,timezone,scheduled_start,current_stage,settings,created_at,created_by,competition_scope,stages:mc_competition_stages(id,stage_number,title,status,scheduled_start,duration_minutes,qualification_percent,qualification_limit)")
      .in("status", ["scheduled","active","paused","completed"]).order("scheduled_start", { ascending: true, nullsFirst: false }).limit(200);
    if (error) return fail("Competition schedule could not be loaded.", 503);
    const { data: inviteRows, error: inviteError } = await db.from("mc_local_competition_invites")
      .select("competition_id").or("inviter_user_id.eq." + userId + ",invitee_user_id.eq." + userId)
      .in("status", ["pending","accepted"]);
    if (inviteError) return fail("Private competition access could not be checked.", 503);
    const { data: entryRows, error: entryError } = await db.from("mc_competition_entries")
      .select("competition_id").eq("user_id", userId);
    if (entryError) return fail("Competition membership could not be checked.", 503);
    const visiblePrivateIds = new Set([
      ...(inviteRows ?? []).map((row: Record<string, unknown>) => String(row.competition_id)),
      ...(entryRows ?? []).map((row: Record<string, unknown>) => String(row.competition_id)),
    ]);
    const visible = (data ?? []).filter((row: Record<string, unknown>) =>
      row.competition_scope !== "private" || row.created_by === userId || visiblePrivateIds.has(String(row.id))
    );
    return reply({ ok: true, competitions: visible });
  }

  if (action === "competition_register") {
    if (!isUuid(body.competition_id)) return fail("A valid competition is required.");
    const { data: competition, error: competitionError } = await db.from("mc_competitions")
      .select("id,status,current_stage,settings,competition_tier,competition_scope").eq("id", body.competition_id).single();
    if (competitionError || !competition || !["scheduled","active"].includes(competition.status)) return fail("This competition is not accepting entries.", 409);
    if (competition.competition_tier === "local" && competition.competition_scope === "private") {
      return fail("This is a private friend competition. Accept the invitation from your Competition inbox to join.", 403);
    }
    const { data: stage, error: stageError } = await db.from("mc_competition_stages")
      .select("id,status").eq("competition_id", competition.id).eq("stage_number", competition.current_stage).single();
    if (stageError || !stage || !["pending","scheduled","active"].includes(stage.status)) return fail("The current competition stage is not open for registration.", 409);
    const { data: existing } = await db.from("mc_competition_entries").select("id").eq("stage_id", stage.id).eq("user_id", userId).maybeSingle();
    if (existing) return fail("You are already registered for this stage.", 409);
    const fee = Number((competition.settings as Record<string, unknown>)?.entry_coins ?? 0);
    if (!Number.isInteger(fee) || fee < 0 || fee > 100000) return fail("Competition entry fee settings are invalid.", 500);
    const { data: entry, error: entryError } = await db.from("mc_competition_entries").insert({
      competition_id: competition.id, stage_id: stage.id, user_id: userId, entry_status: "registered", entry_coins: fee,
    }).select("id,competition_id,stage_id,entry_status,entry_coins,created_at").single();
    if (entryError) return fail("Competition registration could not be saved.", 500);
    if (fee > 0) {
      const { error: debitError } = await db.rpc("mc_wallet_post_transaction", {
        p_user_id: userId, p_coin_delta: -fee, p_event_type: "competition_entry",
        p_idempotency_key: "competition-entry:" + entry.id, p_actor_user_id: userId,
        p_source_type: "competition_entry", p_source_id: entry.id, p_metadata: { competition_id: competition.id, stage_id: stage.id },
      });
      if (debitError) {
        await db.from("mc_competition_entries").delete().eq("id", entry.id).eq("user_id", userId);
        return fail(debitError.message?.includes("Insufficient coin balance") ? "You do not have enough coins to enter this competition." : "Competition entry payment could not be processed.", 402);
      }
    }
    await db.from("mc_competition_events").insert({ competition_id: competition.id, stage_id: stage.id, actor_user_id: userId, event_type: "entry_registered", payload: { entry_id: entry.id, entry_coins: fee } });
    return reply({ ok: true, entry }, 201);
  }

  if (action === "competition_schedule") {
    if (!requireRole(staffRoles)) return fail("Competition administration permission is required.", 403);
    if (!isUuid(body.stage_id)) return fail("A valid competition stage is required.");
    const start = asText(body.scheduled_start, 80);
    if (!start || !Number.isFinite(Date.parse(start)) || Date.parse(start) <= Date.now()) return fail("Choose a future schedule time.");
    const { data, error } = await db.from("mc_competition_stages").update({
      scheduled_start: new Date(start).toISOString(), status: "scheduled",
      duration_minutes: Number.isInteger(body.duration_minutes) ? Math.max(1, Math.min(1440, Number(body.duration_minutes))) : 60,
    }).eq("id", body.stage_id).select("id,competition_id,stage_number,title,status,scheduled_start,duration_minutes").single();
    if (error) return fail("Stage schedule could not be saved.", 500);
    await db.from("mc_competitions").update({ status: "scheduled", scheduled_start: data.scheduled_start, updated_at: new Date().toISOString() }).eq("id", data.competition_id);
    await db.from("mc_competition_events").insert({ competition_id: data.competition_id, stage_id: data.id, actor_user_id: userId, event_type: "stage_scheduled", reason: asText(body.reason), payload: { scheduled_start: data.scheduled_start } });
    return reply({ ok: true, stage: data });
  }

  if (action === "practice_settings_read") {
    const { data, error } = await db.from("mc_practice_settings").select("enabled,coin_cost,question_count,daily_limit,updated_at").eq("id", true).single();
    return error ? fail("Practice settings could not be loaded.", 503) : reply({ ok: true, settings: data });
  }

  if (action === "assignment_create") {
    if (!requireRole(["teacher","director","admin","lead","manager"])) return fail("Approved teacher permission is required.", 403);
    const title = asText(body.title, 240);
    const instructions = asText(body.instructions, 10000);
    const level = Number(body.level);
    const due = asText(body.due_at, 80);
    if (!title || ![1,2,3].includes(level) || (due && !Number.isFinite(Date.parse(due)))) return fail("Provide an assignment title, level, and valid due date.");
    const { data: profile } = await db.from("mc_teacher_profiles").select("status").eq("user_id", userId).maybeSingle();
    if (!requireRole(["director","admin","lead","manager"]) && profile?.status !== "approved") return fail("Your teacher profile must be approved before publishing assignments.", 403);
    const { data, error } = await db.from("mc_assignments").insert({
      teacher_user_id: userId, title, instructions, level, due_at: due ? new Date(due).toISOString() : null,
      status: body.publish === false ? "draft" : "published",
    }).select("*").single();
    return error ? fail("Assignment could not be created.", 500) : reply({ ok: true, assignment: data }, 201);
  }

  if (action === "assignment_list") {
    const { data, error } = await db.from("mc_assignments")
      .select("id,teacher_user_id,title,instructions,level,due_at,status,created_at")
      .in("status", ["published","closed"]).order("created_at", { ascending: false }).limit(200);
    return error ? fail("Assignments could not be loaded.", 503) : reply({ ok: true, assignments: data ?? [] });
  }

  if (action === "assignment_submit") {
    if (!isUuid(body.assignment_id)) return fail("A valid assignment is required.");
    const answer = asText(body.answer, 20000);
    if (!answer) return fail("Write an answer before submitting.");
    const { data: assignment, error: assignmentError } = await db.from("mc_assignments").select("id,status,due_at").eq("id", body.assignment_id).single();
    if (assignmentError || !assignment || assignment.status !== "published" || (assignment.due_at && Date.parse(assignment.due_at) < Date.now())) return fail("This assignment is not accepting submissions.", 409);
    const { data, error } = await db.from("mc_assignment_submissions").upsert({
      assignment_id: body.assignment_id, student_user_id: userId, answer_text: answer, status: "submitted", submitted_at: new Date().toISOString(),
    }, { onConflict: "assignment_id,student_user_id" }).select("id,assignment_id,status,submitted_at").single();
    return error ? fail("Assignment submission could not be saved.", 500) : reply({ ok: true, submission: data }, 201);
  }

  if (action === "assignment_submissions") {
    if (!isUuid(body.assignment_id)) return fail("A valid assignment is required.");
    const { data: assignment } = await db.from("mc_assignments").select("teacher_user_id").eq("id", body.assignment_id).maybeSingle();
    if (!assignment || (assignment.teacher_user_id !== userId && !requireRole(staffRoles))) return fail("Only the assigned teacher or administration can view submissions.", 403);
    const { data, error } = await db.from("mc_assignment_submissions").select("id,student_user_id,answer_text,status,score,feedback,submitted_at,reviewed_at").eq("assignment_id", body.assignment_id).order("submitted_at", { ascending: false });
    return error ? fail("Assignment submissions could not be loaded.", 503) : reply({ ok: true, submissions: data ?? [] });
  }

  if (action === "notifications_list") {
    const { data, error } = await db.from("mc_notifications").select("id,category,is_important,title,body,payload,scheduled_for,sent_at,read_at,created_at").eq("user_id", userId).lte("scheduled_for", new Date().toISOString()).order("created_at", { ascending: false }).limit(500);
    return error ? fail("Notifications could not be loaded.", 503) : reply({ ok: true, notifications: data ?? [] });
  }

  if (action === "notification_read") {
    if (!isUuid(body.notification_id)) return fail("A valid notification is required.");
    const { data, error } = await db.from("mc_notifications").update({ read_at: new Date().toISOString() }).eq("id", body.notification_id).eq("user_id", userId).select("id,read_at").single();
    return error ? fail("Notification could not be marked as read.", 500) : reply({ ok: true, notification: data });
  }

  if (action === "notifications_bulk_read" || action === "notifications_bulk_delete") {
    const ids = Array.isArray(body.notification_ids) ? [...new Set(body.notification_ids.filter((id: unknown) => isUuid(id)))] : [];
    if (!ids.length || ids.length > 500 || ids.length !== body.notification_ids.length) return fail("Select between 1 and 500 valid notifications.");
    const query = db.from("mc_notifications").update({ read_at: new Date().toISOString() }).eq("user_id", userId).in("id", ids);
    if (action === "notifications_bulk_delete") {
      const { error } = await db.from("mc_notifications").delete().eq("user_id", userId).in("id", ids);
      return error ? fail("Selected notifications could not be deleted.", 503) : reply({ ok: true, deleted: ids.length });
    }
    const { error } = await query;
    return error ? fail("Selected notifications could not be marked as read.", 503) : reply({ ok: true, updated: ids.length });
  }

  if (action === "conversations_list") {
    const { data: memberships, error: membershipError } = await db.from("mc_conversation_members").select("conversation_id,member_role,joined_at").eq("user_id", userId);
    if (membershipError) return fail("Conversation memberships could not be loaded.", 503);
    const ids = (memberships ?? []).map((m: { conversation_id: string }) => m.conversation_id);
    if (!ids.length) return reply({ ok: true, conversations: [] });
    const { data, error } = await db.from("mc_conversations").select("id,conversation_type,title,created_by,created_at").in("id", ids).order("created_at", { ascending: false });
    return error ? fail("Conversations could not be loaded.", 503) : reply({ ok: true, conversations: data ?? [] });
  }

  if (action === "messages_list") {
    if (!isUuid(body.conversation_id)) return fail("A valid conversation is required.");
    const { data: member } = await db.from("mc_conversation_members").select("conversation_id").eq("conversation_id", body.conversation_id).eq("user_id", userId).maybeSingle();
    if (!member) return fail("You are not a member of this conversation.", 403);
    const { data, error } = await db.from("mc_messages").select("id,sender_user_id,body,created_at").eq("room_id", body.conversation_id).is("archived_at", null).order("created_at", { ascending: true }).limit(500);
    return error ? fail("Messages could not be loaded.", 503) : reply({ ok: true, messages: data ?? [] });
  }

  if (action === "leaderboard_list") {
    const boardKey = asText(body.board_key, 60) || "competition";
    const period = asText(body.period_key, 40) || "all-time";
    const { data, error } = await db.from("mc_leaderboard_snapshots").select("user_id,score,rank,metrics,generated_at").eq("board_key", boardKey).eq("period_key", period).order("rank", { ascending: true }).limit(100);
    return error ? fail("Leaderboard could not be loaded.", 503) : reply({ ok: true, leaderboard: data ?? [] });
  }

  if (action === "leaderboard_refresh") {
    if (!requireRole(staffRoles)) return fail("Leaderboard administration permission is required.", 403);
    const boardKey = asText(body.board_key, 60) || "competition";
    const period = asText(body.period_key, 40) || "all-time";
    const { data: entries, error } = await db.from("mc_competition_entries").select("user_id,score").in("entry_status", ["qualified","eliminated"]);
    if (error) return fail("Competition results could not be aggregated.", 503);
    const totals = new Map<string, number>();
    for (const entry of entries ?? []) totals.set(entry.user_id, (totals.get(entry.user_id) ?? 0) + Number(entry.score ?? 0));
    const ranked = [...totals.entries()].sort((a,b) => b[1] - a[1]);
    const rows = ranked.map(([id, score], index) => ({ board_key: boardKey, period_key: period, user_id: id, score, rank: index + 1, metrics: { competitions: (entries ?? []).filter((entry: { user_id: string }) => entry.user_id === id).length }, generated_at: new Date().toISOString() }));
    if (rows.length) {
      const { error: saveError } = await db.from("mc_leaderboard_snapshots").upsert(rows, { onConflict: "board_key,period_key,user_id" });
      if (saveError) return fail("Leaderboard snapshot could not be saved.", 500);
    }
    return reply({ ok: true, ranked: rows.length, generated_at: new Date().toISOString() });
  }

  if (action === "invite_list") {
    const { data, error } = await db.from("mc_invites").select("id,invite_code,invited_email,invited_phone,reward_coins,status,expires_at,accepted_at,created_at").eq("inviter_user_id", userId).order("created_at", { ascending: false }).limit(100);
    return error ? fail("Invitations could not be loaded.", 503) : reply({ ok: true, invites: data ?? [] });
  }

  if (action === "invite_accept") {
    const code = asText(body.invite_code, 32).toUpperCase();
    if (!code) return fail("Enter an invitation code.");
    const { data, error } = await db.rpc("mc_accept_invite_and_reward", {
      p_invite_code: code, p_accepting_user: userId,
    });
    return error ? fail(error.message || "Invitation could not be accepted.", 409) : reply({ ok: true, invite: data });
  }

  if (action === "finance_list") {
    if (!requireRole(financeRoles)) return fail("Finance permission is required.", 403);
    const { data, error } = await db.from("mc_finance_ledger").select("id,owner_user_id,actor_user_id,entry_type,category,amount_minor,currency,reference,related_user_id,metadata,created_at").order("created_at", { ascending: false }).limit(500);
    return error ? fail("Finance ledger could not be loaded.", 503) : reply({ ok: true, entries: data ?? [] });
  }

  if (action === "suspensions_list") {
    if (!requireRole(["director","admin"]) && !isUuid(body.target_user_id)) return fail("Account governance permission is required.", 403);
    const target = requireRole(["director","admin"]) ? (isUuid(body.target_user_id) ? body.target_user_id : null) : userId;
    let query = db.from("mc_account_suspensions").select("user_id,status,reason,suspended_by,suspended_at,expires_at,restored_at");
    if (target) query = query.eq("user_id", target);
    const { data, error } = await query.order("suspended_at", { ascending: false }).limit(200);
    return error ? fail("Account status could not be loaded.", 503) : reply({ ok: true, suspensions: data ?? [] });
  }

  return fail("Unsupported workflow action.");
});
