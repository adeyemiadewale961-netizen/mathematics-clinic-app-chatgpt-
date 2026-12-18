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
  if (!token) return json({ error: "Sign in first." }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Practice service is not configured." }, 503);

  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);
  const userId = auth.user.id;
  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  // Only Director-approved, active student accounts linked to this verified
  // Supabase identity may start or submit a Mathematics Clinic practice paper.
  const { data: identity, error: identityError } = await db
    .from("mc_clinic_auth_identities")
    .select("clinic_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (identityError) return json({ error: "Your Clinic account could not be verified." }, 503);
  if (!identity) return json({ error: "Your Supabase login is not linked to a Mathematics Clinic account." }, 403);

  const { data: clinicAccount, error: accountError } = await db
    .from("mc_clinic_accounts")
    .select("account_role,account_status")
    .eq("clinic_id", identity.clinic_id)
    .maybeSingle();
  if (accountError) return json({ error: "Your Clinic account status could not be checked." }, 503);
  if (clinicAccount?.account_status !== "active" || clinicAccount.account_role !== "student") {
    return json({ error: "An active, approved student account is required for practice." }, 403);
  }

  const { data: suspension, error: suspensionError } = await db.from("mc_account_suspensions")
    .select("status,expires_at").eq("user_id", userId).maybeSingle();
  if (suspensionError) return json({ error: "Your account status could not be verified." }, 503);
  if (suspension?.status === "suspended" && (!suspension.expires_at || Date.parse(suspension.expires_at) > Date.now())) {
    return json({ error: "This account is suspended. Contact Mathematics Clinic administration." }, 403);
  }
  if (suspension?.status === "suspended" && suspension.expires_at && Date.parse(suspension.expires_at) <= Date.now()) {
    await db.from("mc_account_suspensions").update({ status: "active", restored_at: new Date().toISOString() }).eq("user_id", userId);
  }

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }

  if (body.action === "lesson_question_solutions") {
    const ids = Array.isArray(body.question_ids)
      ? [...new Set(body.question_ids.filter((value: unknown) => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value)).map(String))].slice(0, 100)
      : [];
    if (!ids.length) return json({ error: "Choose lesson questions first." }, 400);
    const [settingsResult, writtenResult, videoResult, chargeResult] = await Promise.all([
      db.from("mc_question_bank_settings").select("written_solutions_released,written_solution_coin_cost").eq("id", true).single(),
      db.from("mc_question_solutions").select("question_id").in("question_id", ids).eq("status", "approved"),
      db.from("mc_video_solutions").select("id,question_id,title,coin_cost").in("question_id", ids).eq("is_available", true),
      db.from("mc_coin_charge_controls").select("charges_enabled").eq("id", true).single(),
    ]);
    if (settingsResult.error || writtenResult.error || videoResult.error || chargeResult.error) {
      return json({ error: "Lesson solution availability could not be checked." }, 503);
    }
    const released = Boolean(settingsResult.data?.written_solutions_released);
    const writtenCost = settingsResult.data?.written_solution_coin_cost ?? null;
    const chargeEnabled = Boolean(chargeResult.data?.charges_enabled);
    const writtenReady = new Set((writtenResult.data ?? []).map((row) => String(row.question_id)));
    const videoByQuestion = new Map<string, Array<{id:string;title:string;coin_cost:number}>>();
    for (const video of videoResult.data ?? []) {
      const list = videoByQuestion.get(String(video.question_id)) ?? [];
      list.push({ id: video.id, title: video.title, coin_cost: chargeEnabled ? video.coin_cost : 0 });
      videoByQuestion.set(String(video.question_id), list);
    }
    return json({
      ok: true,
      solutions: ids.map((id) => ({
        question_id: id,
        written_solution_available: released && writtenReady.has(id) && Number.isInteger(writtenCost) && Number(writtenCost) > 0,
        written_solution_coin_cost: chargeEnabled ? writtenCost : 0,
        video_solutions: videoByQuestion.get(id) ?? [],
      })),
    });
  }

  if (body.action === "start") {
    const level = Number(body.level);
    const requestedCount = Number(body.count ?? 10);
    if (![1, 2, 3].includes(level) || !Number.isInteger(requestedCount) || requestedCount < 1 || requestedCount > 100) {
      return json({ error: "Choose a valid level and question count." }, 400);
    }
    const { data: settings, error: settingsError } = await db.from("mc_practice_settings")
      .select("enabled,coin_cost,question_count,daily_limit").eq("id", true).single();
    if (settingsError) return json({ error: "Practice settings could not be loaded." }, 503);
    if (!settings.enabled) return json({ error: "Practice is temporarily paused by Mathematics Clinic administration." }, 403);
    const count = Math.min(requestedCount, Number(settings.question_count));
    if (settings.daily_limit !== null) {
      const localDate = new Intl.DateTimeFormat("en-US", {
        timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit",
      }).formatToParts(new Date());
      const part = (name: string) => localDate.find((item) => item.type === name)?.value ?? "0";
      const since = new Date(Date.UTC(Number(part("year")), Number(part("month")) - 1, Number(part("day"))) - 60 * 60 * 1000);
      const { count: attemptsToday, error: limitError } = await db.from("mc_practice_attempts")
        .select("id", { count: "exact", head: true }).eq("user_id", userId).gte("started_at", since.toISOString());
      if (limitError) return json({ error: "Your daily practice limit could not be checked." }, 503);
      if ((attemptsToday ?? 0) >= Number(settings.daily_limit)) return json({ error: "You have reached today's practice limit." }, 429);
    }
    const requestedTopics = Array.isArray(body.topics)
      ? [...new Set(body.topics.filter((value: unknown) => typeof value === "string").map((value: string) => value.trim().toLocaleUpperCase()).filter(Boolean))].slice(0, 20)
      : [];
    // For watched-lesson Practice Now, use previous answer history to put the
    // learner's weakest watched topics first. If history is unavailable, keep
    // the normal random selection rather than blocking practice.
    const weakTopicRanks = new Map<string, number>();
    if (body.prioritize_weak_topics === true && requestedTopics.length) {
      const { data: pastAttempts, error: historyError } = await db.from("mc_practice_attempts")
        .select("responses").eq("user_id", userId).order("started_at", { ascending: false }).limit(50);
      if (!historyError && pastAttempts?.length) {
        const historyRows: Array<{ questionId: string; correct: boolean }> = [];
        for (const attempt of pastAttempts) {
          const responses = attempt.responses && typeof attempt.responses === "object" && !Array.isArray(attempt.responses)
            ? attempt.responses as Record<string, { is_correct?: unknown }>
            : {};
          for (const [questionId, response] of Object.entries(responses)) {
            if (typeof response?.is_correct === "boolean") historyRows.push({ questionId, correct: response.is_correct });
          }
        }
        const historyIds = [...new Set(historyRows.map((row) => row.questionId))].slice(0, 1000);
        if (historyIds.length) {
          const { data: historyQuestions, error: historyQuestionsError } = await db.from("mc_question_bank")
            .select("id,topic,subtopic,additional_topics").in("id", historyIds);
          if (!historyQuestionsError) {
            const historyById = new Map<string, Array<{ correct: boolean }>>();
            for (const row of historyRows) {
              const list = historyById.get(row.questionId) ?? [];
              list.push({ correct: row.correct });
              historyById.set(row.questionId, list);
            }
            const metrics = new Map<string, { correct: number; total: number }>();
            for (const question of historyQuestions ?? []) {
              const responses = historyById.get(String(question.id)) ?? [];
              const topicKeys = [...new Set([question.topic, question.subtopic, ...(Array.isArray(question.additional_topics) ? question.additional_topics : [])]
                .map((value) => String(value ?? "").trim().toLocaleUpperCase()).filter(Boolean))];
              for (const key of topicKeys) {
                if (!requestedTopics.includes(key)) continue;
                const current = metrics.get(key) ?? { correct: 0, total: 0 };
                for (const response of responses) {
                  current.total += 1;
                  if (response.correct) current.correct += 1;
                }
                metrics.set(key, current);
              }
            }
            const weakestFirst = [...metrics.entries()].sort((a, b) => {
              const accuracyA = a[1].total ? a[1].correct / a[1].total : 1;
              const accuracyB = b[1].total ? b[1].correct / b[1].total : 1;
              return accuracyA - accuracyB || b[1].total - a[1].total;
            });
            weakestFirst.forEach(([topic], index) => weakTopicRanks.set(topic, index));
          }
        }
      }
    }
    const { data: questions, error } = await db.from("mc_question_bank")
      .select("id,level,topic,subtopic,additional_topics,prompt,options,exam_type,exam_year,source_question_number,source_part,difficulty,tags")
      .eq("status", "approved").or(`level.eq.${level},additional_levels.cs.{${level}}`).limit(1000);
    if (error) return json({ error: "Approved questions could not be loaded." }, 503);
    const safe = (questions ?? []).filter((q) =>
      !(Array.isArray(q.tags) && q.tags.includes("x"))
      && typeof q.prompt === "string" && q.prompt.trim()
      && Array.isArray(q.options) && q.options.length >= 2
      && q.options.every((option: unknown) => typeof option === "string" && option.trim())
      && (!requestedTopics.length || [q.topic,q.subtopic,...(Array.isArray(q.additional_topics)?q.additional_topics:[])]
        .some((value: unknown) => requestedTopics.includes(String(value ?? "").trim().toLocaleUpperCase())))
    );
    for (let i = safe.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [safe[i], safe[j]] = [safe[j], safe[i]];
    }
    if (weakTopicRanks.size) {
      const topicRank = (question: { topic: string; subtopic?: string | null; additional_topics?: string[] | null }) => {
        const keys = [question.topic, question.subtopic, ...(question.additional_topics ?? [])]
          .map((value) => String(value ?? "").trim().toLocaleUpperCase());
        return Math.min(...keys.map((key) => weakTopicRanks.get(key) ?? Number.MAX_SAFE_INTEGER));
      };
      safe.sort((a, b) => topicRank(a) - topicRank(b));
    }
    const selected = safe.slice(0, count);
    if (!selected.length) return json({ error: requestedTopics.length ? "There are no approved questions for the selected topics at this level." : "There are no approved questions available at this level." }, 404);
    const questionIds = selected.map((question) => question.id);
    const [bankSettingsResult, writtenSolutionsResult, videoSolutionsResult, chargeControlResult] = await Promise.all([
      db.from("mc_question_bank_settings").select("written_solutions_released,written_solution_coin_cost").eq("id", true).single(),
      db.from("mc_question_solutions").select("question_id,status").in("question_id", questionIds).eq("status", "approved"),
      db.from("mc_video_solutions").select("id,question_id,title,coin_cost").in("question_id", questionIds).eq("is_available", true),
      db.from("mc_coin_charge_controls").select("charges_enabled").eq("id", true).single(),
    ]);
    if (bankSettingsResult.error || writtenSolutionsResult.error || videoSolutionsResult.error || chargeControlResult.error) {
      return json({ error: "Solution availability could not be checked. Please try again." }, 503);
    }
    const writtenReady = new Set((writtenSolutionsResult.data ?? []).map((row) => row.question_id));
    const videosByQuestion = new Map<string, Array<{id:string;title:string;coin_cost:number}>>();
    for (const video of videoSolutionsResult.data ?? []) {
      const list = videosByQuestion.get(video.question_id) ?? [];
      list.push({ id: video.id, title: video.title, coin_cost: video.coin_cost });
      videosByQuestion.set(video.question_id, list);
    }
    const writtenReleased = Boolean(bankSettingsResult.data?.written_solutions_released);
    const writtenPrice = bankSettingsResult.data?.written_solution_coin_cost ?? null;
    const coinChargesEnabled = Boolean(chargeControlResult.data?.charges_enabled);

    const { data: attempt, error: attemptError } = await db.from("mc_practice_attempts")
      .insert({ user_id: userId, question_ids: questionIds })
      .select("id,started_at").single();
    if (attemptError) return json({ error: "Practice attempt could not be started." }, 503);
    const coinCost = Number(settings.coin_cost ?? 0);
    if (coinCost > 0) {
      const { error: debitError } = await db.rpc("mc_wallet_post_transaction", {
        p_user_id: userId, p_coin_delta: -coinCost, p_event_type: "daily_practice",
        p_idempotency_key: "practice:" + attempt.id, p_actor_user_id: userId,
        p_source_type: "practice_attempt", p_source_id: attempt.id,
        p_metadata: { level, question_count: selected.length },
      });
      if (debitError) {
        await db.from("mc_practice_attempts").delete().eq("id", attempt.id).eq("user_id", userId);
        return json({ error: debitError.message?.includes("Insufficient coin balance") ? "You do not have enough coins to start this practice paper." : "Practice payment could not be processed." }, 402);
      }
    }
    return json({
      attempt: { id: attempt.id, started_at: attempt.started_at, total: selected.length, coin_cost: coinCost },
      questions: selected.map(({ id, level, topic, subtopic, prompt, options, exam_type, exam_year, source_question_number, source_part, difficulty }) => ({
        id, level, topic, subtopic, prompt, options, exam_type, exam_year, source_question_number, source_part, difficulty,
        written_solution_available: writtenReleased && writtenReady.has(id) && Number.isInteger(writtenPrice) && Number(writtenPrice) > 0,
        written_solution_coin_cost: coinChargesEnabled ? writtenPrice : 0,
        video_solutions: (videosByQuestion.get(id) ?? []).map((video) => ({ ...video, coin_cost: coinChargesEnabled ? video.coin_cost : 0 })),
      })),
    }, 201);
  }

  if (body.action === "answer") {
    const attemptId = typeof body.attempt_id === "string" ? body.attempt_id : "";
    const questionId = typeof body.question_id === "string" ? body.question_id : "";
    const choice = typeof body.choice === "string" ? body.choice : "";
    if (!attemptId || !questionId || !["A", "B", "C", "D", "E"].includes(choice)) {
      return json({ error: "The attempt, question, or selected option is invalid." }, 400);
    }
    const { data: attempt, error: attemptError } = await db.from("mc_practice_attempts")
      .select("id,question_ids,status").eq("id", attemptId).eq("user_id", userId).maybeSingle();
    if (attemptError) return json({ error: "Practice attempt could not be checked." }, 503);
    if (!attempt) return json({ error: "Practice attempt not found." }, 404);
    if (!attempt.question_ids.includes(questionId)) {
      return json({ error: "This question is not available in the active attempt." }, 409);
    }
    const { data: result, error: submitError } = await db.rpc("mc_submit_practice_answer", {
      p_attempt_id: attemptId,
      p_user_id: userId,
      p_question_id: questionId,
      p_choice: choice,
    });
    if (submitError) return json({ error: "Your answer could not be recorded. Please try again." }, 503);
    return json(result);
  }

  return json({ error: "Unknown practice action." }, 400);
});
