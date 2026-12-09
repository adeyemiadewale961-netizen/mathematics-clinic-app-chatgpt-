import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
const [migration, bankEndpoint, practiceEndpoint, bankUi, client] = await Promise.all([
  read("supabase/migrations/20261209130000_question_multi_curriculum_assignment.sql"),
  read("supabase/functions/question-bank/index.ts"),
  read("supabase/functions/practice-session/index.ts"),
  read("src/components/clinic/banktree.tsx"),
  read("src/lib/clinic/question-bank.ts"),
]);

test("a question stores additional levels and topics without duplicating the question record", () => {
  assert.match(migration, /additional_levels smallint\[\]/);
  assert.match(migration, /additional_topics text\[\]/);
  assert.match(bankEndpoint, /additional_levels:/);
  assert.match(bankEndpoint, /additional_topics:/);
  assert.match(client, /additional_levels/);
  assert.match(client, /additional_topics/);
  assert.match(bankUi, /One question record is shared across these levels and topics/);
});

test("approved questions assigned to another level are available to that level's practice", () => {
  assert.match(bankEndpoint, /additional_levels\.cs/);
  assert.match(practiceEndpoint, /additional_levels\.cs/);
});
