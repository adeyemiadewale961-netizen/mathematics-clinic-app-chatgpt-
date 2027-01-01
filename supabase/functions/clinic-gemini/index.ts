import { createClient } from "npm:@supabase/supabase-js@2";

import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), {
    status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

  const token = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return new Response(JSON.stringify({ error: "Sign in with an authorised Director account first." }), {
    status: 401, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) return new Response(JSON.stringify({
    error: "Director AI authentication is not configured.",
  }), { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  const authClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return new Response(JSON.stringify({ error: "Your session has expired. Sign in again." }), {
    status: 401, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: directorGrant, error: roleError } = await admin.from("user_roles")
    .select("id").eq("user_id", auth.user.id).eq("role", "director").is("branch_id", null).maybeSingle();
  if (roleError) return new Response(JSON.stringify({ error: "Director access could not be verified." }), {
    status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
  if (!directorGrant) {
    const { data: aiPermission, error: aiPermissionError } = await admin.rpc("mc_has_department_permission", {
      p_user_id: auth.user.id, p_permission_key: "operations_security.use_director_ai",
    });
    if (aiPermissionError) return new Response(JSON.stringify({ error: "Director AI permission could not be checked." }), {
      status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
    const { data: storyPermission, error: storyPermissionError } = await admin.rpc("mc_has_department_permission", {
      p_user_id: auth.user.id, p_permission_key: "advert_media.manage_story_studio",
    });
    if (storyPermissionError) return new Response(JSON.stringify({ error: "Story Studio permission could not be checked." }), {
      status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
    if (!aiPermission && !storyPermission) return new Response(JSON.stringify({ error: "Gemini is available only to the Director and staff explicitly authorised for Director AI or Story Studio." }), {
      status: 403, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  const apiKey = Deno.env.get("GEMINI_API_KEY") ?? Deno.env.get("GOOGLE_API_KEY");
  if (!apiKey) return new Response(JSON.stringify({
    error: "Gemini is not configured. Add GEMINI_API_KEY as an Edge Function secret.",
  }), { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  let body: { prompt?: unknown; systemInstruction?: unknown; model?: unknown; mode?: unknown; audioBase64?: unknown; audioMimeType?: unknown };
  try { body = await req.json(); } catch {
    return new Response(JSON.stringify({ error: "A valid JSON body is required." }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const diarizeMode = body.mode === "diarize";
  if (!diarizeMode && (typeof body.prompt !== "string" || !body.prompt.trim() || body.prompt.length > 20000)) {
    return new Response(JSON.stringify({ error: "prompt must be a non-empty string of at most 20,000 characters." }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (body.systemInstruction !== undefined &&
      (typeof body.systemInstruction !== "string" || body.systemInstruction.length > 5000)) {
    return new Response(JSON.stringify({ error: "systemInstruction must be a string of at most 5,000 characters." }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const imageMode = body.mode === "image";
  if (body.mode !== undefined && body.mode !== "text" && !imageMode && !diarizeMode) return new Response(JSON.stringify({ error: "mode must be text, image or diarize." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  if (diarizeMode && (typeof body.audioBase64 !== "string" || body.audioBase64.length < 100 || body.audioBase64.length > 18_000_000 || typeof body.audioMimeType !== "string" || !["audio/wav", "audio/mpeg", "audio/mp3", "audio/ogg"].includes(body.audioMimeType))) {
    return new Response(JSON.stringify({ error: "A supported WAV, MP3 or OGG audio recording under the processing limit is required." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
  const model = typeof body.model === "string" && /^[a-zA-Z0-9.-]{1,80}$/.test(body.model)
    ? body.model : imageMode ? "gemini-2.5-flash-image" : (Deno.env.get("GEMINI_MODEL") ?? "gemini-2.5-flash");
  const diarizePrompt = "Listen to this interview audio and perform speaker diarization. Return ONLY valid JSON, no markdown, with shape {\\"segments\\":[{\\"start\\":0.0,\\"end\\":1.2,\\"speaker\\":\\"S1\\",\\"confidence\\":0.9}],\\"speakers\\":[{\\"id\\":\\"S1\\",\\"description\\":\\"brief audible voice description\\"}]}. Use stable IDs S1, S2, etc. Split the entire recording into consecutive speech turns, preserve speaker identity consistently, use seconds, no overlapping segments, and do not infer real names, gender, school identity or other personal identity. Include every audible speech turn. If uncertain, retain the most likely speaker and lower confidence. Do not include silence. Audio transcription is not required.";
  const payload: Record<string, unknown> = {
    contents: [{ role: "user", parts: diarizeMode
      ? [{ text: diarizePrompt }, { inlineData: { mimeType: body.audioMimeType, data: body.audioBase64 } }]
      : [{ text: body.prompt }] }],
    generationConfig: imageMode
      ? { temperature: 0.7, responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "16:9" } }
      : { temperature: 0.1, maxOutputTokens: diarizeMode ? 8192 : 4096 },
  };
  if (typeof body.systemInstruction === "string" && body.systemInstruction.trim()) {
    payload.systemInstruction = { parts: [{ text: body.systemInstruction }] };
  }

  try {
    const upstream = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) },
    );
    const result = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const message = typeof result?.error?.message === "string" ? result.error.message : "Gemini request failed.";
      return new Response(JSON.stringify({ error: message }), {
        status: upstream.status === 429 ? 429 : 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const parts = result?.candidates?.[0]?.content?.parts ?? [];
    const text = parts.map((part: { text?: string }) => part.text ?? "").join("");
    const imagePart = imageMode ? parts.find((part: { inlineData?: { mimeType?: string; data?: string }; inline_data?: { mime_type?: string; data?: string } }) => part.inlineData?.data || part.inline_data?.data) : null;
    const image = imagePart ? {
      mime_type: imagePart.inlineData?.mimeType ?? imagePart.inline_data?.mime_type ?? "image/png",
      data: imagePart.inlineData?.data ?? imagePart.inline_data?.data,
    } : null;
    if (diarizeMode) {
      const cleaned = text.replace(/^\x60\x60\x60(?:json)?\s*/i, "").replace(/\s*\x60\x60\x60$/, "").trim();
      let parsed: unknown;
      try { parsed = JSON.parse(cleaned); } catch { return new Response(JSON.stringify({ error: "Gemini could not reliably separate the speakers in this recording. Please retry with a clearer recording." }), { status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" } }); }
      if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { segments?: unknown }).segments) || !Array.isArray((parsed as { speakers?: unknown }).speakers)) return new Response(JSON.stringify({ error: "Speaker analysis returned an invalid result. Please retry." }), { status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ diarization: parsed, model }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    if (imageMode && !image?.data) return new Response(JSON.stringify({ error: text || "Gemini did not return an image. Try a clearer prompt." }), { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    return new Response(JSON.stringify({ text, model, image }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch {
    return new Response(JSON.stringify({ error: "Could not reach Gemini. Please try again." }), {
      status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
