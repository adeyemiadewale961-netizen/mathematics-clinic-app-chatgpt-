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

const PROMPT = `You read one photographed page of a Nigerian maths exam book.
Return only a JSON object with this shape:
{"questions":[{"examType":"","year":"","sourceQuestionNumber":"35","sourcePart":"Section A","prompt":"...","options":["..."],"correct":"A","writtenSolution":"..."}]}
Rules:
- One object per numbered exam item on the page.
- examType is optional. Use WAEC, NECO, NABTEB, JAMB, or OTHER only when explicitly identified; otherwise return an empty string. Never infer WAEC from a year or question number.
- year is the printed exam year, or an empty string if absent.
- sourceQuestionNumber is the original question number printed by the examination/book (for example 35), or an empty string if it is not clearly printed. Do not use the app's generated question code.
- sourcePart is the printed paper/book section or part containing the question (for example Section A, Part II), or an empty string if no part heading is present. Do not invent a part label.
- prompt contains only the question text. Do not include the solution, working, or a "Solution" heading.
- options must be exactly the A-E choices printed, in order. If the item stops at D, do not invent E. If there are no choices, use [].
- correct is the answer letter at the END of the solution (often in brackets like (D)). If no answer letter is printed, use an empty string.
- writtenSolution contains the full written working after the Solution heading, including the final answer line. Keep it separate from the prompt and options. If no solution is printed, use an empty string.
- Never copy solution steps into prompt or options. Do not invent missing working or answers.
- Do not invent missing question text or answers. If a page contains no readable exam questions, return {"questions":[]}.`;

function decodeImage(dataUrl: string): { mimeType: string; data: string } | null {
  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\r\n]+)$/i);
  if (!match) return null;
  return { mimeType: match[1].toLowerCase(), data: match[2].replace(/\s/g, "") };
}

function cleanQuestions(value: unknown) {
  const input = value && typeof value === "object" && "questions" in value
    ? (value as { questions?: unknown }).questions
    : null;
  if (!Array.isArray(input)) return [];
  return input.map((entry) => {
    const q = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
    const options = Array.isArray(q.options) ? q.options
      .filter((option): option is string => typeof option === "string")
      .map((option) => option.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 5) : [];
    const answer = typeof q.correct === "string" ? q.correct.trim().toUpperCase() : "";
    const prompt = typeof q.prompt === "string" ? q.prompt.replace(/\s+/g, " ").trim() : "";
    const exam = typeof q.examType === "string" ? q.examType.trim().toUpperCase() : "";
    return {
      examType: ["WAEC", "NECO", "NABTEB", "JAMB", "OTHER"].includes(exam) ? exam : "",
      year: typeof q.year === "string" || typeof q.year === "number" ? String(q.year).slice(0, 8) : "",
      sourceQuestionNumber: typeof q.sourceQuestionNumber === "string" || typeof q.sourceQuestionNumber === "number" ? String(q.sourceQuestionNumber).trim().slice(0, 40) : "",
      sourcePart: typeof q.sourcePart === "string" ? q.sourcePart.trim().slice(0, 80) : "",
      prompt: prompt.slice(0, 5000),
      options,
      correct: ["A", "B", "C", "D", "E"].includes(answer) && answer.charCodeAt(0) <= 64 + options.length ? answer : "",
      writtenSolution: typeof q.writtenSolution === "string" ? q.writtenSolution.replace(/\r/g, "").trim().slice(0, 8000) : "",
    };
  }).filter((q) => q.prompt.length > 8);
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in before scanning an exam page." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const geminiKey = Deno.env.get("GEMINI_API_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey || !geminiKey) {
    return json({ error: "The secure page reader is not configured yet." }, 503);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);

  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: roles, error: roleError } = await adminClient
    .from("user_roles")
    .select("role,branch_id")
    .eq("user_id", auth.user.id)
    .in("role", ["director", "lead", "admin"])
    .is("branch_id", null)
    .limit(1);
  if (roleError) return json({ error: "Staff access could not be verified. Try again later." }, 503);
  if (!roles?.length) return json({ error: "Only authorised Mathematics Clinic staff can scan exam pages." }, 403);

  let body: { image?: unknown };
  try { body = await request.json(); } catch { return json({ error: "Invalid scan request." }, 400); }
  const image = typeof body?.image === "string" ? body.image.trim() : "";
  if (!image.startsWith("data:image/") || image.length > 1_800_000) {
    return json({ error: "Snap a page photo first. If the photo is too heavy, move closer and snap again." }, 400);
  }
  const decoded = decodeImage(image);
  if (!decoded || decoded.data.length > 1_700_000) {
    return json({ error: "Use a JPEG, PNG, or WebP photo and try again." }, 400);
  }

  let response: Response;
  try {
    response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey },
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [
            { text: PROMPT },
            { inline_data: { mime_type: decoded.mimeType, data: decoded.data } },
          ],
        }],
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 3500,
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              questions: {
                type: "ARRAY",
                items: {
                  type: "OBJECT",
                  properties: {
                    examType: { type: "STRING", enum: ["", "WAEC", "NECO", "NABTEB", "JAMB", "OTHER"] },
                    year: { type: "STRING" },
                    sourceQuestionNumber: { type: "STRING" },
                    sourcePart: { type: "STRING" },
                    prompt: { type: "STRING" },
                    options: { type: "ARRAY", items: { type: "STRING" } },
                    correct: { type: "STRING", enum: ["", "A", "B", "C", "D", "E"] },
                    writtenSolution: { type: "STRING" },
                  },
                  required: ["examType", "year", "sourceQuestionNumber", "sourcePart", "prompt", "options", "correct", "writtenSolution"],
                  propertyOrdering: ["examType", "year", "sourceQuestionNumber", "sourcePart", "prompt", "options", "correct", "writtenSolution"],
                },
              },
            },
            required: ["questions"],
            propertyOrdering: ["questions"],
          },
        },
      }),
    });
  } catch {
    return json({ error: "The page reader could not connect. Check your connection and try again." }, 502);
  }

  if (!response.ok) {
    const status = response.status;
    if (status === 429) return json({ error: "The page reader is busy. Wait a moment and try again." }, 429);
    if (status === 401 || status === 403) return json({ error: "The page reader service key needs attention." }, 503);
    return json({ error: "The reader could not finish. Try again once." }, 502);
  }

  const result = await response.json().catch(() => null) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    promptFeedback?: { blockReason?: string };
  } | null;
  const raw = result?.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim() ?? "";
  if (!raw) {
    if (result?.promptFeedback?.blockReason) return json({ error: "The photo could not be read. Try a clearer, well-lit page." }, 422);
    return json({ error: "The reader returned no questions. Snap again with the page flatter." }, 422);
  }

  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch {
    return json({ error: "The reader did not return clean question boxes. Snap again with the page flatter." }, 502);
  }
  const questions = cleanQuestions(parsed);
  if (!questions.length) return json({ error: "No questions were found on that page." }, 422);
  return json({ questions });
});
