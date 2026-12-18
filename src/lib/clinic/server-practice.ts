import { supabase } from "@/lib/auth/supabase-client";

export type ServerPracticeQuestion = {
  id: string;
  level: 1 | 2 | 3;
  topic: string;
  subtopic: string | null;
  prompt: string;
  options: string[];
  exam_type: string | null;
  exam_year: string | null;
  source_question_number: string | null;
  source_part: string | null;
  difficulty: "easy" | "medium" | "hard" | null;
  written_solution_available: boolean;
  written_solution_coin_cost: number | null;
  video_solutions: Array<{id:string;title:string;coin_cost:number}>;
};

export type ServerPracticeAttempt = {
  id: string;
  started_at: string;
  total: number;
};

export type ServerPracticeStart = {
  attempt: ServerPracticeAttempt;
  questions: ServerPracticeQuestion[];
};

export type ServerPracticeAnswerResult = {
  ok: true;
  duplicate: boolean;
  is_correct: boolean;
  score: number;
  completed?: boolean;
};

function unavailableMessage() {
  return "Secure practice is not available until you sign in with an authorised Mathematics Clinic account.";
}

/**
 * Starts a server-owned practice attempt. Correct answers are never returned
 * to this browser helper. Existing local/PIN login is deliberately not bridged.
 */
export async function startServerPractice(input: {
  level: 1 | 2 | 3;
  count?: number;
  topics?: string[];
  prioritizeWeakTopics?: boolean;
}): Promise<ServerPracticeStart> {
  if (!supabase) throw new Error(unavailableMessage());
  const count = input.count ?? 10;
  if (![1, 2, 3].includes(input.level) || !Number.isInteger(count) || count < 1 || count > 100) {
    throw new Error("Choose a valid level and a question count between 1 and 100.");
  }

  const { data, error } = await supabase.functions.invoke("practice-session", {
    body: { action: "start", level: input.level, count, topics: (input.topics ?? []).slice(0, 20), prioritize_weak_topics: input.prioritizeWeakTopics === true },
  });
  if (error) throw new Error(error.message || "Practice could not be started.");
  if (
    typeof data?.attempt?.id !== "string" ||
    !Array.isArray(data.questions) ||
    data.questions.length !== data.attempt.total ||
    data.questions.some((question: ServerPracticeQuestion) =>
      typeof question.id !== "string" ||
      ![1, 2, 3].includes(question.level) ||
      typeof question.prompt !== "string" ||
      !Array.isArray(question.options) ||
      question.options.some((option) => typeof option !== "string")
    )
  ) {
    throw new Error("The server returned an invalid practice paper.");
  }
  return data as ServerPracticeStart;
}

/**
 * Submits one choice. The server checks the private answer key and owns the
 * score. The browser never sends a user ID, score, or correctness flag.
 */
export async function submitServerPracticeAnswer(input: {
  attemptId: string;
  questionId: string;
  choice: "A" | "B" | "C" | "D" | "E";
}): Promise<ServerPracticeAnswerResult> {
  if (!supabase) throw new Error(unavailableMessage());
  if (!input.attemptId || !input.questionId || !["A", "B", "C", "D", "E"].includes(input.choice)) {
    throw new Error("The attempt, question, or selected option is invalid.");
  }

  const { data, error } = await supabase.functions.invoke("practice-session", {
    body: {
      action: "answer",
      attempt_id: input.attemptId,
      question_id: input.questionId,
      choice: input.choice,
    },
  });
  if (error) throw new Error(error.message || "Your answer could not be submitted.");
  if (
    data?.ok !== true ||
    typeof data.duplicate !== "boolean" ||
    typeof data.is_correct !== "boolean" ||
    !Number.isSafeInteger(data.score) ||
    data.score < 0
  ) {
    throw new Error("The server returned an invalid answer result.");
  }
  return data as ServerPracticeAnswerResult;
}
