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

  const apiKey = Deno.env.get("GEMINI_API_KEY") ?? Deno.env.get("GOOGLE_API_KEY");
  if (!apiKey) return new Response(JSON.stringify({
    error: "Gemini is not configured. Add GEMINI_API_KEY as an Edge Function secret.",
  }), { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  let body: { prompt?: unknown; systemInstruction?: unknown; model?: unknown };
  try { body = await req.json(); } catch {
    return new Response(JSON.stringify({ error: "A valid JSON body is required." }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (typeof body.prompt !== "string" || !body.prompt.trim() || body.prompt.length > 20000) {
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

  const model = typeof body.model === "string" && /^[a-zA-Z0-9.-]{1,80}$/.test(body.model)
    ? body.model : (Deno.env.get("GEMINI_MODEL") ?? "gemini-2.5-flash");
  const payload: Record<string, unknown> = {
    contents: [{ role: "user", parts: [{ text: body.prompt }] }],
    generationConfig: { temperature: 0.3, maxOutputTokens: 4096 },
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
    const text = result?.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text ?? "").join("") ?? "";
    return new Response(JSON.stringify({ text, model }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch {
    return new Response(JSON.stringify({ error: "Could not reach Gemini. Please try again." }), {
      status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
