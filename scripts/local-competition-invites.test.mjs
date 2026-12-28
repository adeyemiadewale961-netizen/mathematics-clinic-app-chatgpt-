import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
const [migration, endpoint, workflows, ui] = await Promise.all([
  read("supabase/migrations/20261209150000_local_competition_friend_invites.sql"),
  read("supabase/functions/clinic-workflows/index.ts"),
  read("src/lib/clinic/workflows.ts"),
  read("src/components/clinic/compete.tsx"),
]);

test("local friend invitations are private, deduplicated, and do not retain raw phone numbers", () => {
  assert.match(migration, /unique \(competition_id, invitee_user_id\)/);
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all .* from anon,authenticated/i);
  assert.match(migration, /raw phone numbers are never retained/i);
});

test("students can host anytime local rooms and invite existing students by Clinic ID or phone", () => {
  assert.match(endpoint, /local_competition_create/);
  assert.match(endpoint, /local_competition_invite/);
  assert.match(endpoint, /account_role !== "student"/);
  assert.match(endpoint, /phoneLookup/);
  assert.match(endpoint, /contact\.replace\(\/\\D\/g, ""\)/);
  assert.match(endpoint, /clinicLookup/);
  assert.match(endpoint, /local_competition_invite_respond/);
  assert.match(endpoint, /Math\.ceil\(questionCount \/ 20\) \* 10/);
  assert.match(endpoint, /p_event_type: "competition_entry"/);
  assert.match(endpoint, /mc_notifications/);
  assert.match(endpoint, /mode === "countdown" && Number\.isInteger/);
  assert.match(endpoint, /Log focus changes without automatic disqualification/);
});

test("the app exposes multi-friend invitations and accept/decline controls", () => {
  assert.match(workflows, /createLocalCompetition/);
  assert.match(workflows, /inviteFriendToLocalCompetition/);
  assert.match(workflows, /respondToLocalCompetitionInvitation/);
  assert.match(ui, /invite your friends/i);
  assert.match(ui, /Friend's phone number or Clinic ID/);
  assert.match(ui, /Accept/);
  assert.match(ui, /Decline/);
});

test("Normal local competitions remain untimed while Countdown uses its selected duration", async () => {
  const scheduler = await read("supabase/migrations/20261209160000_local_normal_mode_untimed.sql");
  assert.match(scheduler, /c\.competition_tier = 'local'/);
  assert.match(scheduler, /coalesce\(c\.settings->>'mode', 'normal'\) = 'normal'/);
});

test("private local competition results are restricted to hosts and accepted participants", () => {
  assert.match(endpoint, /local_competition_results/);
  assert.match(endpoint, /Only the host and accepted participants can view this private leaderboard/);
  assert.match(endpoint, /full_name: nameByClinic/);
});

test("countdown is shared by all participants and refresh can resume completed papers", () => {
  assert.match(endpoint, /started_at: mode === "countdown" \? null : now/);
  assert.match(endpoint, /Date\.parse\(sharedStart\) \+ duration \* 60_000/);
  assert.match(endpoint, /attempt: \{ id: attempt\.id, started_at: attempt\.started_at, deadline_at: attempt\.deadline_at, status: attempt\.status/);
  assert.match(ui, /Shared competition countdown/);
  assert.match(ui, /mc-local-competition-active-id/);
});
