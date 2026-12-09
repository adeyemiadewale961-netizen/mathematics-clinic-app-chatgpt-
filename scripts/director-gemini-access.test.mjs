import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
const [endpoint, panel, migration, directorControl, staffScreen, appRouter] = await Promise.all([
  read("supabase/functions/clinic-gemini/index.ts"),
  read("src/components/clinic/director-panel.tsx"),
  read("supabase/migrations/20261209120000_director_gemini_permission.sql"),
  read("supabase/functions/director-control/index.ts"),
  read("src/components/clinic/more.tsx"),
  read("src/components/clinic/app.tsx"),
]);

test("Gemini endpoint requires a verified authenticated user", () => {
  assert.match(endpoint, /Authorization/);
  assert.match(endpoint, /authClient\.auth\.getUser\(token\)/);
  assert.match(endpoint, /status: 401/);
});

test("Gemini endpoint restricts use to global Director or explicitly delegated staff", () => {
  assert.match(endpoint, /role", "director"/);
  assert.match(endpoint, /operations_security\.use_director_ai/);
  assert.match(endpoint, /status: 403/);
});

test("Director panel exposes the Gemini assistant and delegated permission catalog key", () => {
  assert.match(panel, /DirectorAiAssistant/);
  assert.match(migration, /operations_security\.use_director_ai/);
});

test("delegated AI users receive a protected staff entry point", () => {
  assert.match(directorControl, /check_ai_access/);
  assert.match(directorControl, /operations_security\.use_director_ai/);
  assert.match(staffScreen, /Director AI assistant/);
  assert.match(staffScreen, /canUseDirectorAi/);
  assert.match(appRouter, /case "director-ai"/);
});
