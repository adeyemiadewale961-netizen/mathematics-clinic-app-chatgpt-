import type { Choice } from "./types";

export type SplitQuestion = {
  examType: string;
  year: string;
  prompt: string;
  options: string[];
  correct: Choice | "";
};

const BOARDS = ["NABTEB", "NECO", "WAEC", "WASSCE", "JAMB"] as const;

/** Split a page of exam text into questions. Solutions are dropped; only the final answer letter is kept. */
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
  const board = BOARDS.find((b) => new RegExp(b, "i").test(head)) ?? (year ? "WAEC" : "OTHER");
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
    [...solution.matchAll(/\b(?:answer|ans\.?)\s*[:\-]?\s*([A-E])\b/gi)].at(-1)?.[1] ??
    "";
  return {
    examType: board === "WASSCE" ? "WAEC" : board,
    year,
    prompt: stem || head,
    options: packed,
    correct: (letter.toUpperCase() as Choice) || "",
  };
}

/** The page in the admin's screenshot, transcribed so the desk can be tried before a live snap. */
export const SAMPLE_PAGE = `
2009/4 (Nov) Work problems
If 3 times a certain number is subtracted from twice the square of the number the result is 5. What are the possible values of the number?
A. 5, 1
B. 1, 2½
C. ½, 5
D. 5, ½
Solution
Let the number be x. The working is not stored.
x = 1 or 5/2 i.e. 1, 2½ (B)

1995/7c
The product of two consecutive positive odd numbers is 195. By constructing a quadratic equation and solving it, find the two numbers.
Solution
The working is not stored.
Since the numbers are positive we disregard -15. Thus y = 13 and y + 2 = 15.

2003/40 NABTEB
Find two consecutive numbers whose product is 156.
A. 12 and 13
B. 15 and 16
C. -12 and 13
D. -13 and 12
E. -12 and -13
Solution
Let the numbers be x and x + 1. The working is not stored.
x = -13 or 12 (D)

2014/1 Neco (Nov) Exercise 4.39
The sum of two consecutive odd numbers is -4. Find the two numbers.
A. 3 and -1
B. -3 and -1
C. 3 and 1
D. -3 and 4
Solution
The working is not stored.
The two numbers are -3 and -1 (B)
`.trim();
