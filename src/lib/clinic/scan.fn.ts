import { createServerFn } from "@tanstack/react-start";
import type { SplitQuestion } from "./split-page";

const PROMPT = `You read one photographed page of a Nigerian maths exam book.
Return ONLY JSON: {"questions":[{"examType":"WAEC"|"NECO"|"NABTEB"|"JAMB"|"OTHER","year":"2009","prompt":"...","options":["..."],"correct":"A"}]}
Rules:
- One object per numbered exam item on the page (a page often has several).
- examType comes from the heading (NABTEB, NECO, JAMB, otherwise WAEC if it is a year/number item).
- prompt is the question only. Do NOT include the solution, working, or "Solution" heading.
- options are exactly the A–E choices printed. If the item stops at D, do not invent E. If there are no choices, use an empty array.
- correct is the letter at the END of the solution (often in brackets like (D)). If there is no letter, use "".
- Never copy the solution steps into any field.`;

export const detectQuestions = createServerFn({ method: "POST" })
  .validator((input: { image: string }) => {
    const image = (input?.image ?? "").trim();
    if (!image.startsWith("data:image/")) throw new Error("Snap a page photo first.");
    if (image.length > 1_800_000) throw new Error("That photo is still too heavy. Move closer and snap again.");
    return { image };
  })
  .handler(async ({ data }): Promise<{ questions: SplitQuestion[] }> => {
    const apiKey = process.env.XAI_API_KEY;
    if (!apiKey) throw new Error("Page reading is not available right now. Use the sample page or paste the text.");
    const res = await fetch("https://api.x.ai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: "grok-4.5",
        temperature: 0,
        max_tokens: 2500,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: PROMPT },
              { type: "image_url", image_url: { url: data.image } },
            ],
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`The reader could not finish (${res.status}). Try again once.`);
    const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const raw = body.choices?.[0]?.message?.content ?? "";
    const json = raw.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    let parsed: { questions?: SplitQuestion[] };
    try {
      parsed = JSON.parse(json) as { questions?: SplitQuestion[] };
    } catch {
      throw new Error("The reader did not return clean boxes. Snap again with the page flatter.");
    }
    const questions = (parsed.questions ?? [])
      .map((q) => ({
        examType: String(q.examType || "OTHER").slice(0, 12),
        year: String(q.year || "").slice(0, 8),
        prompt: String(q.prompt || "").replace(/\s+/g, " ").trim(),
        options: (q.options ?? []).map((o) => String(o).trim()).filter(Boolean).slice(0, 5),
        correct: (["A", "B", "C", "D", "E"].includes(q.correct) ? q.correct : "") as SplitQuestion["correct"],
      }))
      .filter((q) => q.prompt.length > 8);
    if (!questions.length) throw new Error("No questions were found on that page.");
    return { questions };
  });
