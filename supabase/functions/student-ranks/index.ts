import { createClient } from "npm:@supabase/supabase-js@2";
import { FORMULA_PRACTICE_QUESTIONS, FORMULA_PRACTICE_TOPICS } from "./formula-practice-bank.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const clean = (value: unknown, max = 160) => String(value ?? "").trim().slice(0, max);
const safeQuestion = (q: typeof FORMULA_PRACTICE_QUESTIONS[number]) => ({
  id: q.id, topic: q.topic, formulaName: q.formulaName, formula: q.formula, prompt: q.prompt, options: q.options,
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST required." }, 405);
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !anon || !service) return json({ error: "Student rank service is not configured." }, 503);
  const token = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in first." }, 401);
  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your secure session has expired. Sign in again." }, 401);
  const userId = auth.user.id;
  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  try {
    const { data: identity, error: identityError } = await db.from("mc_clinic_auth_identities")
      .select("clinic_id").eq("user_id", userId).maybeSingle();
    if (identityError) throw identityError;
    if (!identity?.clinic_id) return json({ error: "Your Mathematics Clinic account is not linked to this secure login." }, 403);
    const { data: account, error: accountError } = await db.from("mc_clinic_accounts")
      .select("clinic_id,account_role,account_status").eq("clinic_id", identity.clinic_id).maybeSingle();
    if (accountError) throw accountError;
    if (!account || account.account_status !== "active") return json({ error: "An active Mathematics Clinic account is required." }, 403);

    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    const action = clean(body.action, 40);

    if (action === "rank") {
      if (account.account_role === "student") {
        const { data, error } = await db.rpc("mc_student_rank_evidence", { p_user_id: userId });
        if (error) throw error;
        return json({ ok: true, role: "student", ...data });
      }
      if (account.account_role === "parent") {
        const { count, error } = await db.from("mc_parent_child_links")
          .select("child_clinic_id", { count: "exact", head: true }).eq("parent_clinic_id", identity.clinic_id);
        if (error) throw error;
        const children = count ?? 0;
        return json({ ok: true, role: "parent", rank: children > 0 ? 2 : 1, linked_children: children });
      }
      if (account.account_role === "teacher") {
        const [{ data: rank, error: rankError }, { data: settings, error: settingsError },
          { data: profile, error: profileError }, { data: competitionEntries, error: entriesError },
          { data: localAttempts, error: attemptsError }] = await Promise.all([
          db.rpc("mc_teacher_rank", { p_user_id: userId }),
          db.from("mc_teacher_rank_settings").select("rank2_requires_competition_participation,rank3_requires_credentials_submission,rank4_requires_director_approval").eq("singleton", true).maybeSingle(),
          db.from("mc_teacher_profiles").select("application_submitted_at,status").eq("user_id", userId).maybeSingle(),
          db.from("mc_competition_entries").select("id").eq("user_id", userId).limit(1),
          db.from("mc_local_competition_attempts").select("id").eq("user_id", userId).limit(1),
        ]);
        if (rankError || settingsError || profileError || entriesError || attemptsError) throw new Error("Your teacher rank evidence could not be loaded.");
        return json({
          ok: true, role: "teacher", rank: Number(rank ?? 1),
          teacher_progress: {
            rank2_requires_competition_participation: settings?.rank2_requires_competition_participation !== false,
            competition_participated: Boolean(competitionEntries?.length || localAttempts?.length),
            rank3_requires_credentials_submission: settings?.rank3_requires_credentials_submission !== false,
            credentials_submitted: Boolean(profile?.application_submitted_at),
            rank4_requires_director_approval: settings?.rank4_requires_director_approval !== false,
            director_approved: profile?.status === "approved",
          },
        });
      }
      return json({ ok: true, role: account.account_role, rank: null });
    }

    if (account.account_role !== "student") return json({ error: "Formula practice is available to student accounts." }, 403);

    if (action === "formula_catalog") {
      const counts = new Map<string, number>();
      for (const q of FORMULA_PRACTICE_QUESTIONS) counts.set(q.topic, (counts.get(q.topic) ?? 0) + 1);
      return json({ ok: true, topics: FORMULA_PRACTICE_TOPICS, question_count: FORMULA_PRACTICE_QUESTIONS.length,
        topic_counts: Object.fromEntries(counts) });
    }

    if (action === "formula_paper") {
      const mode = clean(body.mode, 12);
      const topic = clean(body.topic, 160);
      if (mode !== "general" && mode !== "topic") return json({ error: "Choose General Practice or a topic." }, 400);
      if (mode === "topic" && !FORMULA_PRACTICE_TOPICS.includes(topic)) return json({ error: "Choose a valid formula topic." }, 400);
      const selected = mode === "topic" ? FORMULA_PRACTICE_QUESTIONS.filter((q) => q.topic === topic) : FORMULA_PRACTICE_QUESTIONS;
      return json({ ok: true, questions: selected.map(safeQuestion) });
    }

    if (action === "formula_answer") {
      const questionId = clean(body.question_id, 32);
      const choiceIndex = Number(body.choice_index);
      if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex > 3) return json({ error: "Choose one of the four answer options." }, 400);
      const question = FORMULA_PRACTICE_QUESTIONS.find((q) => q.id === questionId);
      if (!question) return json({ error: "This formula question is not recognised by the server." }, 404);
      const isCorrect = choiceIndex === question.correctIndex;
      const { error: saveError } = await db.from("mc_student_formula_practice_answers").upsert({
        user_id: userId, question_id: question.id, topic: question.topic,
        chosen_index: choiceIndex, is_correct: isCorrect,
      }, { onConflict: "user_id,question_id", ignoreDuplicates: true });
      if (saveError) throw saveError;
      const { data: recorded, error: recordedError } = await db.from("mc_student_formula_practice_answers")
        .select("chosen_index,is_correct").eq("user_id", userId).eq("question_id", question.id).single();
      if (recordedError || !recorded) throw recordedError ?? new Error("Your first answer could not be verified.");
      const { count, error: countError } = await db.from("mc_student_formula_practice_answers")
        .select("question_id", { count: "exact", head: true }).eq("user_id", userId).eq("is_correct", true);
      if (countError) throw countError;
      const { data: rank, error: rankError } = await db.rpc("mc_student_rank_evidence", { p_user_id: userId });
      if (rankError) throw rankError;
      return json({
        ok: true, is_correct: recorded.is_correct === true, choice_index: recorded.chosen_index,
        correct_option: question.options[question.correctIndex], explanation: question.explanation,
        correct_formula_questions: count ?? 0, rank: Number(rank?.rank ?? 1),
      });
    }

    return json({ error: "Unknown student-rank action." }, 400);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Student rank request failed." }, 400);
  }
});
