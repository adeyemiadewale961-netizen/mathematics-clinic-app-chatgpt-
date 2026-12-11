import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("../supabase/functions/assignment-retention/index.ts", import.meta.url), "utf8");

test("Retention worker authenticates a private cron secret and honours the Director pause switch", () => {
  assert.match(worker, /mc_get_assignment_retention_secret/);
  assert.match(worker, /x-assignment-retention-secret/);
  assert.match(worker, /auto_delete_enabled/);
  assert.match(worker, /paused: true/);
});

test("Worker deletes Drive originals before purging text from Supabase", () => {
  assert.match(worker, /deleteDriveFile\(driveAccessToken, id\)/);
  assert.match(worker, /question_text: null/);
  assert.match(worker, /solution_text: null/);
  assert.match(worker, /answer_text: null/);
  assert.match(worker, /feedback_text: null/);
  assert.match(worker, /content_deleted_at: stamp/);
});

test("Worker preserves YouTube delivery and does not use Supabase Storage", () => {
  assert.match(worker, /delivery_channel/);
  assert.match(worker, /orderRow\?\.delivery_channel !== "youtube_link"/);
  assert.doesNotMatch(worker, /storage\.from\(/);
});
