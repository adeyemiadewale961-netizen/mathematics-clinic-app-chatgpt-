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

  const token = request.headers.get("Authorization")?.match(/^Bearer\\s+(.+)$/i)?.[1];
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
    .from("mc_clinic_identity_links")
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

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }

  if (body.action === "start") {
    const level = Number(body.level);
    const count = Number(body.count ?? 10);
    if (![1, 2, 3].includes(level) || !Number.isInteger(count) || count < 1 || count > 100) {
      return json({ error: "Choose a valid level and question count." }, 400);
    }
    const { data: questions, error } = await db.from("mc_question_bank")
      .select("id,level,topic,subtopic,prompt,options,exam_type,exam_year,difficulty")
      .eq("status", "approved").eq("level", level).limit(500);
    if (error) return json({ error: "Approved questions could not be loaded." }, 503);
    const safe = (questions ?? []).filter((q) =>
      typeof q.prompt === "string" && q.prompt.trim()
      && Array.isArray(q.options) && q.options.length >= 2
      && q.options.every((option: unknown) => typeof option === "string" && option.trim())
    );
    for (let i = safe.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [safe[i], safe[j]] = [safe[j], safe[i]];
    }
    const selected = safe.slice(0, count);
    if (!selected.length) return json({ error: "There are no approved questions available at this level." }, 404);
    const { data: attempt, error: attemptError } = await db.from("mc_practice_attempts")
      .insert({ user_id: userId, question_ids: selected.map((q) => q.id) })
      .select("id,started_at").single();
    if (attemptError) return json({ error: "Practice attempt could not be started." }, 503);
    return json({
      attempt: { id: attempt.id, started_at: attempt.started_at, total: selected.length },
      questions: selected.map(({ id, level, topic, subtopic, prompt, options, exam_type, exam_year, difficulty }) =>
        ({ id, level, topic, subtopic, prompt, options, exam_type, exam_year, difficulty })
      ),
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
    if (attempt.status !== "in_progress" || !attempt.question_ids.includes(questionId)) {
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
