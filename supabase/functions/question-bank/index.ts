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
type Action =
  | "create_question" | "update_question" | "revise_question" | "submit_question" | "review_question" | "list_questions"
  | "save_written_solution" | "submit_written_solution" | "review_written_solution"
  | "set_written_release" | "set_written_price" | "get_settings" | "save_video_solution";
const staffRoles = ["director", "lead", "admin"];

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in first." }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Question Bank service is not configured." }, 503);

  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);
  const userId = auth.user.id;
  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: roles, error: roleError } = await db.from("user_roles")
    .select("role,branch_id").eq("user_id", userId).in("role", staffRoles);
  if (roleError) return json({ error: "Staff permission could not be checked." }, 503);
  const globalRoles = (roles ?? []).filter((row) => row.branch_id === null);
  if (!globalRoles.length) return json({ error: "Only globally authorised Mathematics Clinic staff can manage the shared Question Bank." }, 403);
  const isDirector = globalRoles.some((row) => row.role === "director");

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const action = body.action as Action;
  const validActions: Action[] = [
    "create_question", "update_question", "revise_question", "submit_question", "review_question", "list_questions",
    "save_written_solution", "submit_written_solution", "review_written_solution",
    "set_written_release", "set_written_price", "get_settings", "save_video_solution",
  ];
  if (!validActions.includes(action)) return json({ error: "Unknown Question Bank action." }, 400);

  const audit = async (event: string, questionId: string | null, solutionId: string | null, note = "") => {
    const { error } = await db.from("mc_question_review_audit").insert({
      question_id: questionId, solution_id: solutionId, actor_id: userId, action: event, note: note.slice(0, 1000),
    });
    return error;
  };
  const questionFields = (input: Record<string, unknown>) => ({
    level: input.level,
    additional_levels: Array.isArray(input.additional_levels)
      ? [...new Set(input.additional_levels.map(Number).filter((value) => [1,2,3].includes(value) && value !== Number(input.level)))].slice(0, 2)
      : [],
    additional_topics: Array.isArray(input.additional_topics)
      ? [...new Set(input.additional_topics.filter((value): value is string => typeof value === "string").map((value) => value.trim().slice(0, 120)).filter((value) => value && value.toLowerCase() !== String(input.topic ?? "").trim().toLowerCase()))].slice(0, 20)
      : [],
    topic: typeof input.topic === "string" ? input.topic.trim() : "",
    subtopic: typeof input.subtopic === "string" ? input.subtopic.trim() : null,
    prompt: typeof input.prompt === "string" ? input.prompt.trim() : "",
    options: Array.isArray(input.options) ? input.options : [],
    exam_type: typeof input.exam_type === "string" ? input.exam_type.trim() || null : null,
    exam_year: typeof input.exam_year === "string" ? input.exam_year.trim() || null : null,
    source_question_number: typeof input.source_question_number === "string" ? input.source_question_number.trim().slice(0, 40) || null : null,
    source_part: typeof input.source_part === "string" ? input.source_part.trim().slice(0, 80) || null : null,
    difficulty: input.difficulty ?? null,
    source_kind: ["manual", "single_scan", "multi_scan", "import"].includes(String(input.source_kind))
      ? input.source_kind : "manual",
    method: typeof input.method === "string" ? input.method.trim().slice(0, 120) : null,
    tags: Array.isArray(input.tags)
      ? [...new Set(input.tags.filter((tag): tag is string => typeof tag === "string").map((tag) => tag.trim().toLowerCase()).filter(Boolean))].slice(0, 20)
      : [],
  });

  if (action === "get_settings") {
    const [settingsResult, chargesResult] = await Promise.all([
      db.from("mc_question_bank_settings").select("written_solutions_released,written_solution_coin_cost").eq("id", true).single(),
      db.from("mc_coin_charge_controls").select("charges_enabled").eq("id", true).single(),
    ]);
    if (settingsResult.error || chargesResult.error) return json({ error: "Question Bank settings could not be loaded." }, 503);
    return json({ ok: true, settings: settingsResult.data, coin_charges_enabled: Boolean(chargesResult.data?.charges_enabled), is_director: isDirector });
  }

  if (action === "list_questions") {
    const level = Number(body.level);
    const status = typeof body.status === "string" ? body.status : "";
    let query = db.from("mc_question_bank")
      .select("id,question_code,level,additional_levels,topic,additional_topics,subtopic,method,tags,parent_question_id,prompt,options,exam_type,exam_year,source_question_number,difficulty,source_kind,status,review_note,created_by,created_at")
      .order("created_at", { ascending: false }).limit(500);
    if ([1,2,3].includes(level)) query = query.or(`level.eq.${level},additional_levels.cs.{${level}}`);
    if (["draft","pending_review","approved","rejected","archived"].includes(status)) query = query.eq("status", status);
    const codeSearch = typeof body.code === "string" ? body.code.trim().slice(0, 80) : "";
    const topicSearch = typeof body.topic === "string" ? body.topic.trim().slice(0, 120) : "";
    const tagSearch = typeof body.tag === "string" ? body.tag.trim().toLowerCase().slice(0, 40) : "";
    if (codeSearch) query = query.ilike("question_code", `%${codeSearch}%`);
    if (tagSearch) query = query.contains("tags", [tagSearch]);
    const { data: questions, error } = await query;
    if (error) return json({ error: "Question Bank records could not be loaded." }, 503);
    const filteredQuestions = topicSearch
      ? (questions ?? []).filter((q) => String(q.topic ?? "").toLowerCase().includes(topicSearch.toLowerCase())
          || (Array.isArray(q.additional_topics) && q.additional_topics.some((value: string) => value.toLowerCase().includes(topicSearch.toLowerCase()))))
      : (questions ?? []);
    const ids = filteredQuestions.map((q) => q.id);
    const [answersResult, solutionsResult, videosResult] = ids.length ? await Promise.all([
      db.from("mc_question_answers").select("question_id,correct_answer").in("question_id", ids),
      db.from("mc_question_solutions").select("question_id,written_solution,status,review_note").in("question_id", ids),
      db.from("mc_video_solutions").select("id,question_id,title,video_url,coin_cost,is_available").in("question_id", ids),
    ]) : [
      { data: [], error: null }, { data: [], error: null }, { data: [], error: null },
    ];
    if (answersResult.error) return json({ error: "Private answer keys could not be loaded." }, 503);
    if (solutionsResult.error) return json({ error: "Written solution drafts could not be loaded." }, 503);
    if (videosResult.error) return json({ error: "Video solution records could not be loaded." }, 503);
    const answerMap = new Map((answersResult.data ?? []).map((row: { question_id: string; correct_answer: string }) => [row.question_id, row.correct_answer]));
    const solutionMap = new Map((solutionsResult.data ?? []).map((row: { question_id: string; written_solution: string; status: string; review_note: string | null }) => [row.question_id, row]));
    const videoMap = new Map<string, Array<{id:string;title:string;video_url:string;coin_cost:number;is_available:boolean}>>();
    for (const video of videosResult.data ?? []) {
      const list = videoMap.get(video.question_id) ?? [];
      list.push({ id: video.id, title: video.title, video_url: video.video_url, coin_cost: video.coin_cost, is_available: video.is_available });
      videoMap.set(video.question_id, list);
    }
    return json({ ok: true, questions: filteredQuestions.map((question) => {
      const solution = solutionMap.get(question.id);
      return {
        ...question,
        correct_answer: answerMap.get(question.id) ?? null,
        written_solution: solution?.written_solution ?? null,
        solution_status: solution?.status ?? null,
        solution_review_note: solution?.review_note ?? null,
        video_solutions: videoMap.get(question.id) ?? [],
      };
    }) });
  }

  if (action === "set_written_release") {
    if (!isDirector) return json({ error: "Only the Director can change the global written-solution release switch." }, 403);
    if (typeof body.enabled !== "boolean") return json({ error: "Choose ON or OFF." }, 400);
    if (body.enabled) {
      const { data: current } = await db.from("mc_question_bank_settings").select("written_solution_coin_cost").eq("id", true).maybeSingle();
      if (!Number.isInteger(current?.written_solution_coin_cost) || Number(current?.written_solution_coin_cost) < 1) {
        return json({ error: "Set a positive written-solution coin price before releasing written solutions." }, 409);
      }
    }
    const { error } = await db.rpc("mc_director_update_question_bank_settings", {
      p_actor_user_id: userId, p_changes: { written_solutions_released: body.enabled },
    });
    if (error) return json({ error: "The release setting could not be saved." }, 500);
    const auditError = await audit("written_release_changed", null, null, body.enabled ? "Written solutions released globally." : "Written solutions hidden globally.");
    if (auditError) return json({ error: "Setting changed, but the audit record failed. Contact the Director before continuing." }, 500);
    return json({ ok: true, written_solutions_released: body.enabled });
  }

  if (action === "set_written_price") {
    if (!isDirector) return json({ error: "Only the Director can set the written-solution coin price." }, 403);
    const coinCost = Number(body.coin_cost);
    if (!Number.isInteger(coinCost) || coinCost < 1 || coinCost > 10000) {
      return json({ error: "Set a whole-number price between 1 and 10,000 coins." }, 400);
    }
    const { data, error } = await db.rpc("mc_director_update_question_bank_settings", {
      p_actor_user_id: userId, p_changes: { written_solution_coin_cost: coinCost },
    });
    if (error) return json({ error: "The written-solution price could not be saved." }, 500);
    return json({ ok: true, settings: data });
  }

  if (action === "create_question") {
    const input = body.question && typeof body.question === "object" ? body.question as Record<string, unknown> : {};
    const fields = questionFields(input);
    const correctAnswer = typeof input.correct_answer === "string" ? input.correct_answer : "";
    if (!fields.topic || !fields.prompt || ![1, 2, 3].includes(Number(fields.level))
      || (correctAnswer !== "" && !["A", "B", "C", "D", "E"].includes(correctAnswer))) {
      return json({ error: "A valid level, topic, and question text are required." }, 400);
    }
    const { data, error } = await db.from("mc_question_bank").insert({
      ...fields, level: Number(fields.level), status: "draft", created_by: userId, updated_by: userId,
    }).select("id,status").single();
    if (error) return json({ error: "The question draft could not be saved." }, 500);
    if (correctAnswer) {
      const { error: answerError } = await db.from("mc_question_answers")
        .insert({ question_id: data.id, correct_answer: correctAnswer });
      if (answerError) return json({ error: "The question was saved, but its private answer key could not be saved." }, 500);
    }
    const auditError = await audit("question_draft_saved", data.id, null, "Question draft created.");
    if (auditError) return json({ error: "Draft saved, but audit logging failed. Contact the Director." }, 500);
    return json({ ok: true, question: data }, 201);
  }

  const questionId = typeof body.question_id === "string" ? body.question_id : "";
  if (!questionId) return json({ error: "A question ID is required." }, 400);
  const { data: question, error: questionError } = await db.from("mc_question_bank")
    .select("id,status,level,topic,subtopic,method,tags,prompt,options,exam_type,exam_year,source_question_number,difficulty,source_kind,question_code,created_by").eq("id", questionId).maybeSingle();
  if (questionError) return json({ error: "Question could not be loaded." }, 500);
  if (!question) return json({ error: "Question not found." }, 404);
  const { data: answerRow, error: answerError } = await db.from("mc_question_answers")
    .select("correct_answer").eq("question_id", questionId).maybeSingle();
  if (answerError) return json({ error: "The private answer key could not be loaded." }, 500);

  if (action === "revise_question") {
    if (question.status !== "approved") return json({ error: "Only an approved question can be revised." }, 409);
    if (!answerRow?.correct_answer) return json({ error: "The approved question's private answer key is unavailable." }, 503);
    const input = body.question && typeof body.question === "object" ? body.question as Record<string, unknown> : {};
    const fields = questionFields({ ...question, ...input });
    const correctAnswer = typeof input.correct_answer === "string" && input.correct_answer ? input.correct_answer : String(answerRow.correct_answer);
    if (![1, 2, 3].includes(Number(fields.level)) || !fields.topic || !fields.prompt
      || !["A", "B", "C", "D", "E"].includes(correctAnswer)) {
      return json({ error: "A valid level, topic, question text, and correct answer are required for a revision." }, 400);
    }
    const { data: revision, error: revisionError } = await db.from("mc_question_bank").insert({
      ...fields, level: Number(fields.level), status: "draft", created_by: userId,
      updated_by: userId, parent_question_id: questionId,
    }).select("id,question_code,status,parent_question_id").single();
    if (revisionError) return json({ error: "The revision draft could not be created." }, 500);
    const { error: revisionAnswerError } = await db.from("mc_question_answers")
      .insert({ question_id: revision.id, correct_answer: correctAnswer });
    if (revisionAnswerError) return json({ error: "Revision draft exists, but its private answer key could not be copied." }, 500);
    const auditError = await audit("question_draft_saved", revision.id, null, "Revision of " + questionId + " created.");
    if (auditError) return json({ error: "Revision saved, but audit logging failed." }, 500);
    return json({ ok: true, question: revision }, 201);
  }

  if (action === "update_question") {
    const input = body.question && typeof body.question === "object" ? body.question as Record<string, unknown> : {};
    const fields = questionFields(input);
    const correctAnswer = typeof input.correct_answer === "string" ? input.correct_answer : "";
    if (question.status === "approved" || question.status === "archived" || question.status === "pending_review") {
      return json({ error: "Approved or archived questions cannot be edited in place. Create a revision workflow first." }, 409);
    }
    if (![1, 2, 3].includes(Number(fields.level)) || !fields.topic || !fields.prompt
      || (correctAnswer !== "" && !["A", "B", "C", "D", "E"].includes(correctAnswer))) {
      return json({ error: "A valid level, topic, and question text are required when saving edits; the answer key may be left unconfirmed in a draft." }, 400);
    }
    const { error } = await db.from("mc_question_bank")
      .update({ ...fields, level: Number(fields.level), updated_by: userId }).eq("id", questionId);
    if (error) return json({ error: "Question changes could not be saved." }, 500);
    const answerSave = correctAnswer
      ? await db.from("mc_question_answers").upsert({ question_id: questionId, correct_answer: correctAnswer }, { onConflict: "question_id" })
      : await db.from("mc_question_answers").delete().eq("question_id", questionId);
    if (answerSave.error) return json({ error: "Question saved, but its private answer key could not be updated." }, 500);
    return json({ ok: true });
  }

  if (action === "submit_question") {
    if (question.status === "approved" || question.status === "archived") return json({ error: "This question cannot be submitted in its current state." }, 409);
    const answerIndex = ["A", "B", "C", "D", "E"].indexOf(String(answerRow?.correct_answer ?? ""));
    if (!String(question.prompt ?? "").trim() || !Array.isArray(question.options) || question.options.length < 2
      || question.options.some((option) => typeof option !== "string" || !option.trim())
      || answerIndex < 0 || answerIndex >= question.options.length) {
      return json({ error: "Complete the question, add at least two options, and select its correct answer before review." }, 400);
    }
    const { error } = await db.from("mc_question_bank").update({ status: "pending_review", updated_by: userId }).eq("id", questionId);
    if (error) return json({ error: "Question could not be submitted for review." }, 500);
    const auditError = await audit("question_submitted", questionId, null);
    if (auditError) return json({ error: "Submitted, but audit logging failed. Contact the Director." }, 500);
    return json({ ok: true, status: "pending_review" });
  }

  if (action === "review_question") {
    const decision = body.decision;
    if (question.created_by === userId && !isDirector) return json({ error: "A different staff member must review this submission." }, 403);
    if (question.status !== "pending_review") return json({ error: "Only a question awaiting review can be approved or rejected." }, 409);
    if (decision !== "approved" && decision !== "rejected") return json({ error: "Choose approve or reject." }, 400);
    const note = typeof body.note === "string" ? body.note.trim() : "";
    const { error } = await db.from("mc_question_bank").update({
      status: decision, reviewed_by: userId, reviewed_at: new Date().toISOString(), review_note: note, updated_by: userId,
    }).eq("id", questionId);
    if (error) return json({ error: "The review decision could not be saved." }, 500);
    const auditError = await audit(decision === "approved" ? "question_approved" : "question_rejected", questionId, null, note);
    if (auditError) return json({ error: "Decision saved, but audit logging failed. Contact the Director." }, 500);
    return json({ ok: true, status: decision });
  }

  if (action === "save_written_solution" || action === "submit_written_solution") {
    const solutionText = typeof body.written_solution === "string" ? body.written_solution.trim() : "";
    if (!solutionText) return json({ error: "Enter the written solution first." }, 400);
    if (action === "submit_written_solution" && question.status !== "approved") {
      return json({ error: "Approve the question before submitting its written solution for review." }, 409);
    }
    const { data: existing, error: existingError } = await db.from("mc_question_solutions")
      .select("id,status").eq("question_id", questionId).maybeSingle();
    if (existingError) return json({ error: "The written solution could not be loaded." }, 500);
    if (existing?.status === "approved") return json({ error: "An approved solution must go through a formal revision process before editing." }, 409);
    if (existing?.status === "pending_review") return json({ error: "This solution is awaiting review. Wait for the reviewer to approve or return it before editing." }, 409);
    const status = action === "submit_written_solution" ? "pending_review" : "draft";
    const { data, error } = await db.from("mc_question_solutions").upsert({
      question_id: questionId, written_solution: solutionText,
      status, created_by: existing ? undefined : userId, updated_by: userId,
    }, { onConflict: "question_id" }).select("id,status").single();
    if (error) return json({ error: "Written solution draft could not be saved." }, 500);
    const auditError = await audit(action === "submit_written_solution" ? "solution_submitted" : "solution_draft_saved", questionId, data.id,
      action === "submit_written_solution" ? "Written solution submitted for review." : "Written solution draft saved.");
    if (auditError) return json({ error: "Solution saved, but audit logging failed. Contact the Director." }, 500);
    return json({ ok: true, solution: data });
  }

  if (action === "save_video_solution") {
    if (question.status !== "approved") return json({ error: "Approve the question before adding its video solution." }, 409);
    if (body.is_available === true && !isDirector) return json({ error: "Only the Director can publish a video solution." }, 403);
    if (question.status !== "approved" && body.is_available === true) {
      return json({ error: "Approve the question before making its video solution available." }, 409);
    }
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const videoUrl = typeof body.video_url === "string" ? body.video_url.trim() : "";
    const coinCost = Number(body.coin_cost);
    if (!title || !/^https:\/\//i.test(videoUrl) || !Number.isInteger(coinCost) || coinCost < 1) {
      return json({ error: "Enter a title, secure HTTPS video link, and whole-number coin price." }, 400);
    }
    const videoId = typeof body.video_solution_id === "string" ? body.video_solution_id : "";
    const payload = {
      question_id: questionId, title, video_url: videoUrl, coin_cost: coinCost,
      is_available: body.is_available === true, updated_by: userId,
      ...(videoId ? {} : { created_by: userId }),
    };
    const query = videoId
      ? db.from("mc_video_solutions").update(payload).eq("id", videoId).eq("question_id", questionId)
      : db.from("mc_video_solutions").insert(payload);
    const { data, error } = await query.select("id,title,coin_cost,is_available").single();
    if (error) return json({ error: "Video solution could not be saved." }, 500);
    const auditError = await audit("video_solution_changed", questionId, null, "Video solution metadata updated.");
    if (auditError) return json({ error: "Video saved, but audit logging failed. Contact the Director." }, 500);
    return json({ ok: true, video_solution: data });
  }

  if (action === "review_written_solution") {
    const decision = body.decision;
    if (decision !== "approved" && decision !== "rejected") return json({ error: "Choose approve or reject." }, 400);
    if (question.status !== "approved") return json({ error: "Approve the question before approving its written solution." }, 409);
    const { data: solution, error: solutionError } = await db.from("mc_question_solutions")
      .select("id,status,written_solution,created_by").eq("question_id", questionId).maybeSingle();
    if (solutionError) return json({ error: "Written solution could not be loaded." }, 500);
    if (solution?.created_by === userId && !isDirector) return json({ error: "A different staff member must review this written solution." }, 403);
    if (!solution || solution.status !== "pending_review" || !solution.written_solution.trim()) {
      return json({ error: "Only a complete written solution awaiting review can be approved." }, 409);
    }
    const note = typeof body.note === "string" ? body.note.trim() : "";
    const { error } = await db.from("mc_question_solutions").update({
      status: decision, reviewed_by: userId, reviewed_at: new Date().toISOString(), review_note: note, updated_by: userId,
    }).eq("id", solution.id);
    if (error) return json({ error: "The written-solution review could not be saved." }, 500);
    const auditError = await audit(decision === "approved" ? "solution_approved" : "solution_rejected", questionId, solution.id, note);
    if (auditError) return json({ error: "Decision saved, but audit logging failed. Contact the Director." }, 500);
    return json({ ok: true, status: decision, globally_released: false });
  }

  return json({ error: "Action not implemented." }, 400);
});
