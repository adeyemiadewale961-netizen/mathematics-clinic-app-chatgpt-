import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
const [ui, migration, router, panel, gemini] = await Promise.all([
  read("src/components/clinic/story-studio.tsx"),
  read("supabase/migrations/20261209110000_story_studio_scheduling_foundation.sql"),
  read("src/components/clinic/app.tsx"),
  read("src/components/clinic/director-panel.tsx"),
  read("supabase/functions/clinic-gemini/index.ts"),
]);

test("Story Studio supports saved scripts, export, review and episode scheduling", () => {
  assert.match(ui, /mc_story_series/);
  assert.match(ui, /mc_story_episodes/);
  assert.match(ui, /Export script/);
  assert.match(ui, /ready_for_review/);
  assert.match(ui, /scheduled_publish_at/);
  assert.match(ui, /Africa\/Lagos/);
});

test("Story Studio tables are private and biometric references require explicit consent", () => {
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /consent_confirmed and consent_confirmed_at is not null/);
  assert.match(migration, /private storage/i);
});

test("Story Studio is available from Director control and route", () => {
  assert.match(router, /case "story-studio"/);
  assert.match(panel, /Story Studio/);
});

test("Gemini allows only Director AI or Story Studio delegated permissions", () => {
  assert.match(gemini, /operations_security\.use_director_ai/);
  assert.match(gemini, /advert_media\.manage_story_studio/);
});
