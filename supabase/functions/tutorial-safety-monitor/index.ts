import { createClient } from "npm:@supabase/supabase-js@2";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const clean = (value: unknown, max = 1200) => Array.from(String(value ?? "")).filter((character) => { const code = character.charCodeAt(0); return code >= 32 && code !== 127; }).join("").trim().slice(0, max);
const mmss = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "POST required." }, 405);
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const apiKey = Deno.env.get("GEMINI_API_KEY") ?? Deno.env.get("GOOGLE_API_KEY") ?? "";
  if (!url || !anon || !service || !apiKey) return reply({ error: "Tutorial safety monitoring is not configured. Ask the Director to check the Gemini service secret." }, 503);
  const bearer = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!bearer) return reply({ error: "Sign in required." }, 401);
  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(bearer);
  if (authError || !auth.user) return reply({ error: "Your session has expired." }, 401);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return reply({ error: "A valid JSON request is required." }, 400);
  const action = clean(body.action, 30);

  if (action === "analyze_segment") {
    const sessionId = clean(body.session_id, 64);
    if (!/^[0-9a-f-]{36}$/i.test(sessionId)) return reply({ error: "A valid tutorial session is required." }, 400);
    const { data: session, error: sessionError } = await admin.from("mc_teacher_tutorial_sessions")
      .select("id,teacher_user_id,teacher_clinic_id,title,topic,session_status,live_started_at")
      .eq("id", sessionId).maybeSingle();
    if (sessionError) return reply({ error: "The tutorial session could not be checked." }, 503);
    if (!session || session.teacher_user_id !== auth.user.id) return reply({ error: "Only the teacher running this tutorial can submit monitoring segments." }, 403);
    if (session.session_status !== "live" || !session.live_started_at) return reply({ error: "The tutorial is not live yet." }, 409);
    const image = typeof body.image_base64 === "string" ? body.image_base64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "") : "";
    const audio = typeof body.audio_base64 === "string" ? body.audio_base64.replace(/^data:audio\/[a-zA-Z0-9.+-]+;base64,/, "") : "";
    const transcript = clean(body.transcript, 3000);
    if ((!image || image.length > 1_800_000) && (!audio || audio.length > 1_500_000) && !transcript) return reply({ error: "A small video frame, audio segment or speech transcript is required." }, 400);
    const mime = clean(body.image_mime_type || "image/jpeg", 40);
    if (image && !["image/jpeg","image/png","image/webp"].includes(mime)) return reply({ error: "Unsupported frame format." }, 400);
    const audioMime = clean(body.audio_mime_type || "audio/webm", 60);
    if (audio && !["audio/webm","audio/ogg","audio/wav","audio/mp4","audio/mpeg"].includes(audioMime.split(";")[0])) return reply({ error: "Unsupported audio format." }, 400);
    const parts: Array<Record<string, unknown>> = [{
      text: [
        "You are a safety reviewer for a live mathematics tutoring classroom. Review the supplied classroom frame and/or speech transcript.",
        "Flag only clearly concerning material: visible nudity or sexual activity; sexual language directed at or involving a participant; threats, severe abuse, or targeted harassment.",
        "Do not flag ordinary anatomy diagrams, legitimate educational content, mathematics vocabulary, or neutral discussion. Do not infer age or identity.",
        "If a frame appears to depict possible child sexual abuse or exploitation, set category other_safety_concern and summary 'Urgent child-safety review required'; do not describe explicit details.",
        "Return ONLY JSON: {flagged:boolean, category:'nudity_or_sexual_content'|'sexual_language'|'abusive_or_harassing_language'|'other_safety_concern', confidence:number, summary:string, transcript_excerpt:string}.",
        "Use flagged=false when there is no clear violation. Confidence must be 0 to 1.",
        "Class: " + clean(session.title, 120) + "; topic: " + clean(session.topic, 180) + ".",
        transcript ? "Recognised speech transcript: " + transcript : "No speech transcript was supplied.",
        audio ? "Analyse the attached short audio clip for spoken words, sexual language, threats, abuse and harassment." : "",
      ].join("\n"),
    }];
    if (image) parts.push({ inlineData: { mimeType: mime, data: image } });
    if (audio) parts.push({ inlineData: { mimeType: audioMime.split(";")[0], data: audio } });
    const model = Deno.env.get("GEMINI_SAFETY_MODEL") ?? "gemini-2.5-flash";
    try {
      const upstream = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent?key=" + encodeURIComponent(apiKey), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0, maxOutputTokens: 500, responseMimeType: "application/json" } }),
      });
      const result = await upstream.json().catch(() => ({}));
      if (!upstream.ok) return reply({ error: "Gemini safety analysis failed. " + clean(result?.error?.message, 250) }, upstream.status === 429 ? 429 : 502);
      const output = result?.candidates?.[0]?.content?.parts?.map((part: {text?:string}) => part.text ?? "").join("") ?? "";
      let finding: Record<string, unknown>;
      try { finding = JSON.parse(output); } catch { return reply({ error: "Gemini returned an unreadable safety result." }, 502); }
      const flagged = finding.flagged === true && Number(finding.confidence) >= 0.72;
      if (!flagged) return reply({ ok: true, flagged: false, model });
      const category = ["nudity_or_sexual_content","sexual_language","abusive_or_harassing_language","other_safety_concern"].includes(String(finding.category))
        ? String(finding.category) : "other_safety_concern";
      const started = Date.parse(session.live_started_at);
      const segmentDuration = audio ? Math.min(20000, Math.max(0, Number(body.segment_duration_ms) || 0)) : 0;
      const elapsedMs = Math.max(0, Date.now() - started - segmentDuration);
      const occurredAt = new Date().toISOString();
      const summary = clean(finding.summary || "A potential tutorial safety concern was detected.", 1200);
      const excerpt = clean(finding.transcript_excerpt || "", 500);
      const { data: report, error: insertError } = await admin.from("mc_tutorial_safety_reports").insert({
        session_id: session.id, teacher_user_id: session.teacher_user_id, reported_by_user_id: auth.user.id,
        tutorial_title: clean(session.title, 120), tutorial_topic: clean(session.topic, 180), teacher_clinic_id: clean(session.teacher_clinic_id, 32),
        elapsed_ms: elapsedMs, occurred_at: occurredAt, category,
        confidence: Math.min(1, Math.max(0, Number(finding.confidence) || 0)),
        summary, transcript_excerpt: excerpt, model_name: model,
      }).select("id,elapsed_ms,occurred_at,category,confidence,summary,review_status").single();
      if (insertError) return reply({ error: "The safety concern was detected but could not be saved for administrators." }, 503);
      const { data: directors } = await admin.from("user_roles").select("user_id")
        .in("role", ["director","admin","lead","lead_admin"]).is("branch_id", null);
      const timestamp = mmss(elapsedMs);
      const recipients = [...new Set((directors ?? []).map((row: {user_id:string}) => row.user_id))];
      if (recipients.length) {
        await admin.from("mc_notifications").insert(recipients.map((userId) => ({
          user_id: userId, category: "Important", title: "Tutorial safety alert",
          body: session.title + " · " + timestamp + " · " + summary,
          payload: { type: "tutorial_safety_report", report_id: report.id, session_id: session.id, lesson_timestamp: timestamp, category },
          is_important: true, idempotency_key: "tutorial-safety:" + report.id + ":" + userId,
        })));
      }
      return reply({ ok: true, flagged: true, report: { ...report, lesson_timestamp: timestamp }, model });
    } catch {
      return reply({ error: "The live safety review could not reach Gemini. Monitoring will retry on the next segment." }, 502);
    }
  }

  const { data: staff, error: staffError } = await admin.from("user_roles").select("id")
    .eq("user_id", auth.user.id).eq("role", "director").is("branch_id", null).maybeSingle();
  if (staffError || !staff) return reply({ error: "Global Director access is required to view or review safety reports." }, 403);
  if (action === "admin_list") {
    const { data, error } = await admin.from("mc_tutorial_safety_reports")
      .select("id,session_id,teacher_user_id,teacher_clinic_id,tutorial_title,tutorial_topic,elapsed_ms,occurred_at,category,confidence,summary,transcript_excerpt,model_name,review_status,review_note,reviewed_at")
      .order("created_at", { ascending: false }).limit(100);
    if (error) return reply({ error: "Safety reports could not be loaded." }, 503);
    return reply({ ok: true, reports: (data ?? []).map((row) => ({ ...row, lesson_timestamp: mmss(Number(row.elapsed_ms)) })) });
  }
  if (action === "admin_review") {
    const reportId = clean(body.report_id, 64);
    const status = clean(body.review_status, 30);
    const note = clean(body.review_note, 1000);
    if (!/^[0-9a-f-]{36}$/i.test(reportId) || !["reviewed","false_positive","action_required","closed"].includes(status))
      return reply({ error: "Choose a valid report and review outcome." }, 400);
    const { data, error } = await admin.from("mc_tutorial_safety_reports").update({
      review_status: status, review_note: note, reviewed_by: auth.user.id, reviewed_at: new Date().toISOString(),
    }).eq("id", reportId).select("id,review_status,review_note,reviewed_at").maybeSingle();
    if (error || !data) return reply({ error: "The safety report could not be updated." }, 503);
    return reply({ ok: true, report: data });
  }
  return reply({ error: "Unknown safety-monitor action." }, 400);
});