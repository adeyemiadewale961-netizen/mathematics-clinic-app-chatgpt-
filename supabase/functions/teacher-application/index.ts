import { createClient } from "npm:@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const clean = (value: unknown, max = 500) => Array.from(String(value ?? "")).filter((character) => { const code = character.charCodeAt(0); return code >= 32 && code !== 127; }).join("").trim().slice(0, max);
const list = (value: unknown, maxItems = 20) => Array.isArray(value) ? [...new Set(value.map((item) => clean(item, 100)).filter(Boolean))].slice(0, maxItems) : [];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST required." }, 405);
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !anon || !service) return json({ error: "Teacher application service is not configured." }, 503);
  const token = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in first." }, 401);
  const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await auth.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Your secure session has expired." }, 401);
  const user = authData.user;
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const body = await req.json() as Record<string, unknown>;
    const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
      .select("clinic_id").eq("user_id", user.id).maybeSingle();
    if (identityError || !identity?.clinic_id) return json({ error: "Your verified Clinic identity could not be found." }, 403);
    const { data: account, error: accountError } = await admin.from("mc_clinic_accounts")
      .select("clinic_id,account_role,account_status,full_name,profile_photo_drive_id").eq("clinic_id", identity.clinic_id).maybeSingle();
    if (accountError || !account || account.account_role !== "teacher" || account.account_status !== "active") {
      return json({ error: "An active teacher Clinic account is required." }, 403);
    }
    if (!account.profile_photo_drive_id) {
      return json({ error: "A clear Mathematics Clinic profile photo is compulsory for teachers. Upload your photo in Profile before submitting your teacher application." }, 409);
    }
    if (body.action === "get_my_application") {
      const { data: profile, error: profileError } = await admin.from("mc_teacher_profiles")
        .select("display_name,qualification,subjects,biography,highest_degree,course_of_study,teacher_type,state_of_residence,years_experience,strength_topics,weak_topics,reference_id,teaches_mathematics,solve_difficult_questions_opt_in,lapel_microphone_owned,status,cv_document_path,supporting_document_paths,application_submitted_at,demo_assignment_status,demo_drive_folder_id,demo_youtube_destination,demo_assigned_at,application_checklist")
        .eq("user_id", user.id).maybeSingle();
      if (profileError) throw profileError;
      const { data: documents, error: documentsError } = await admin.from("mc_teacher_application_documents")
        .select("id,document_type,original_filename,review_status,uploaded_at,review_note")
        .eq("user_id", user.id).order("uploaded_at", { ascending: false }).limit(30);
      if (documentsError) throw documentsError;
      const { data: teacherStage, error: stageError } = await admin.rpc("mc_teacher_stage", { p_user_id: user.id });
      if (stageError) throw stageError;
      return json({ ok: true, profile: profile ?? null, teacher_stage: Number(teacherStage ?? 1), documents: documents ?? [] });
    }
    const state = clean(body.state_of_residence, 100);
    const years = Number(body.years_experience);
    const subjects = list(body.subjects, 15);
    const strengths = list(body.strength_topics, 30);
    const weaknesses = list(body.weak_topics, 30);
    const qualification = clean(body.qualification, 1000);
    const degree = clean(body.highest_degree, 160);
    const course = clean(body.course_of_study, 160);
    const biography = clean(body.biography, 2500);
    const teacherType = clean(body.teacher_type, 80);
    if (!state || !Number.isInteger(years) || years < 0 || years > 80 || !subjects.length ||
        qualification.length < 5 || degree.length < 2 ||
        course.length < 2 || biography.length < 20 || !teacherType) {
      return json({ error: "Complete your state, experience, subjects, qualifications, course of study and teaching biography." }, 400);
    }
    const { data: existing, error: existingError } = await admin.from("mc_teacher_profiles")
      .select("status,reference_id,cv_document_path,supporting_document_paths,approved_by,approved_at")
      .eq("user_id", user.id).maybeSingle();
    if (existingError) throw existingError;
    const referenceId = existing?.reference_id ?? "MCT-REF-" + crypto.randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase();
    const payload = {
      user_id: user.id, display_name: account.full_name, qualification, subjects, biography,
      highest_degree: degree, course_of_study: course, teacher_type: teacherType,
      state_of_residence: state, years_experience: years, strength_topics: strengths, weak_topics: weaknesses,
      reference_id: referenceId,
      teaches_mathematics: body.teaches_mathematics === true,
      solve_difficult_questions_opt_in: body.solve_difficult_questions_opt_in === true,
      lapel_microphone_owned: body.lapel_microphone_owned === true,
      email_contact: clean(body.email_contact, 200) || user.email || null,
      status: existing?.status === "approved" ? "approved" : "pending",
      approved_by: existing?.approved_by ?? null,
      approved_at: existing?.approved_at ?? null,
      cv_document_path: existing?.cv_document_path ?? null,
      supporting_document_paths: existing?.supporting_document_paths ?? [],
      application_checklist: {
        profile_complete: true, state_captured: true, experience_captured: true,
        subjects_captured: true, credentials_captured: true, strengths_captured: strengths.length > 0,
        weak_topics_captured: weaknesses.length > 0, qualification_captured: true,
        cv_uploaded: Boolean(existing?.cv_document_path), documents_uploaded: Boolean(existing?.supporting_document_paths?.length),
        gear_checklist: {
          smartphone_or_computer: (body.gear_checklist as Record<string, unknown> | undefined)?.smartphone_or_computer === true,
          stable_internet: (body.gear_checklist as Record<string, unknown> | undefined)?.stable_internet === true,
          camera: (body.gear_checklist as Record<string, unknown> | undefined)?.camera === true,
          headset_or_earphones: (body.gear_checklist as Record<string, unknown> | undefined)?.headset_or_earphones === true,
          quiet_teaching_space: (body.gear_checklist as Record<string, unknown> | undefined)?.quiet_teaching_space === true,
        },
      },
      application_submitted_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    const { error: saveError } = await admin.from("mc_teacher_profiles").upsert(payload, { onConflict: "user_id" });
    if (saveError) throw saveError;
    const { data: teacherStage, error: stageError } = await admin.rpc("mc_teacher_stage", { p_user_id: user.id });
    if (stageError) throw stageError;
    return json({ ok: true, reference_id: referenceId, status: payload.status, teacher_stage: Number(teacherStage ?? 3),
      message: "Teacher credentials submitted. Wait for the Global Director to review and approve your application." });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Teacher application could not be saved." }, 400);
  }
});
