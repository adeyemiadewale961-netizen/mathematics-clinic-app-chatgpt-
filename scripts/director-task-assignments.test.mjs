import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
const [migration, endpoint, ai, staff] = await Promise.all([
  read("supabase/migrations/20261209180000_director_task_assignments.sql"),
  read("supabase/functions/director-control/index.ts"),
  read("src/components/clinic/director-ai.tsx"),
  read("src/components/clinic/staff-tasks.tsx"),
]);

test("Director tasks are private and can only be assigned by the global Director", () => {
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all .* from public,anon,authenticated/i);
  assert.match(endpoint, /if\(body\.action==="task_create"\)/);
  assert.match(endpoint, /else if\(!isDirector\)return reply\(\{error:"Global Director permission required\."\},403\)/);
  assert.match(endpoint, /staff_task_assigned/);
});

test("Managers receive tasks and can update their own progress", () => {
  assert.match(endpoint, /if\(body\.action==="my_tasks"\)/);
  assert.match(endpoint, /if\(body\.action==="task_update"\)/);
  assert.match(endpoint, /task\.assigned_to!==actorId/);
  assert.match(ai, /Assign a task to a manager/);
  assert.match(staff, /My assigned tasks/);
  assert.match(staff, /Complete/);
});
