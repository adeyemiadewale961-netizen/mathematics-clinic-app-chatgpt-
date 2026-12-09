import type { Choice } from "./types";

export type SplitQuestion = {
  examType: string;
  year: string;
  sourceQuestionNumber: string;
  sourcePart: string;
  prompt: string;
  options: string[];
  correct: Choice | "";
  writtenSolution: string;
};

const BOARDS = ["NABTEB", "NECO", "WAEC", "WASSCE", "JAMB", "DEMO"] as const;

/** Split a page into separate questions and keep any printed working in a separate staff-only draft field. */
export function splitPageText(raw: string): SplitQuestion[] {
  const text = raw.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").trim();
  if (!text) return [];
  const starts = [...text.matchAll(/^(?:19|20)\d{2}\s*\/\s*\S+/gm)].map((m) => m.index ?? 0);
  const chunks = starts.length
    ? starts.map((at, i) => text.slice(at, starts[i + 1] ?? text.length))
    : [text];
  return chunks.map(parseChunk).filter((q): q is SplitQuestion => Boolean(q && q.prompt.length > 12));
}

function parseChunk(chunk: string): SplitQuestion | null {
  const head = chunk.split("\n")[0] ?? "";
  const year = head.match(/^(19|20)\d{2}/)?.[0] ?? "";
  const board = BOARDS.find((b) => new RegExp(b, "i").test(head)) ?? "";
  const solutionAt = chunk.search(/\n\s*Solution\b/i);
  const body = solutionAt >= 0 ? chunk.slice(0, solutionAt) : chunk;
  const solution = solutionAt >= 0 ? chunk.slice(solutionAt) : "";
  const optionRe = /^([A-E])[.)]\s+(.+)$/gm;
  const options: string[] = [];
  let firstOpt = body.length;
  for (const match of body.matchAll(optionRe)) {
    const letter = match[1] as Choice;
    const index = letter.charCodeAt(0) - 65;
    if (match.index !== undefined && match.index < firstOpt) firstOpt = match.index;
    options[index] = (match[2] ?? "").trim();
  }
  const packed = options.filter((o) => o && o.trim());
  const stem = body
    .slice(0, firstOpt)
    .split("\n")
    .slice(1)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  const letter =
    [...solution.matchAll(/\(([A-E])\)/g)].at(-1)?.[1] ??
    [...solution.matchAll(/\b(?:answer|ans\.?)\s*[:-]?\s*([A-E])\b/gi)].at(-1)?.[1] ??
    "";
  return {
    examType: board === "WASSCE" ? "WAEC" : board === "DEMO" ? "" : board,
    year,
    sourceQuestionNumber: head.match(/^(?:19|20)\d{2}\s*[/#-]\s*([A-Za-z0-9-]+)/)?.[1] ?? "",
    sourcePart: head.match(/\b(Section\s+[A-Z0-9]+|Part\s+(?:I{1,3}|IV|V|[0-9]+))\b/i)?.[1] ?? "",
    prompt: stem || head,
    options: packed,
    correct: (letter.toUpperCase() as Choice) || "",
    writtenSolution: solution.replace(/^\s*Solution\b[^\n]*\n?/i, "").trim(),
  };
}

/** The page in the admin's screenshot, transcribed so the desk can be tried before a live snap. */
export const SAMPLE_PAGE = `
2025/1 DEMO
Solve x² - 5x + 6 = 0.
A. 1 and 6
B. 2 and 3
C. -2 and -3
D. 3 and 5
Solution
x² - 5x + 6 = 0
(x - 2)(x - 3) = 0
x = 2 or x = 3
Therefore, the correct answer is (B).

2025/2 DEMO
Solve 2x + 5 = 13.
A. 2
B. 4
C. 5
D. 9
Solution
2x + 5 = 13
2x = 13 - 5 = 8
x = 8 / 2 = 4
Therefore, the correct answer is (B).
`.trim();
