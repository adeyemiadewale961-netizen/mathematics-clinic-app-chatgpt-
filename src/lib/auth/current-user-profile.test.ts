import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalizeSupabaseAppUser } from "./current-user-profile.ts";

describe("normalizeSupabaseAppUser", () => {
  it("prefers the RLS-protected profile over OAuth display metadata", () => {
    const user = normalizeSupabaseAppUser(
      {
        id: "7f7f7f7f-1111-4111-8111-111111111111",
        email: "learner@example.com",
        user_metadata: { full_name: "OAuth Name", avatar_url: "https://example.com/oauth.png" },
      },
      { display_name: "Clinic Name", avatar_url: "https://example.com/profile.png" },
      [{ role: "student" }],
    );
    assert.equal(user.displayName, "Clinic Name");
    assert.equal(user.profileImageUrl, "https://example.com/profile.png");
    assert.deepEqual(user.roles, ["student"]);
    assert.equal(user.primaryEmail, "learner@example.com");
    assert.equal(user.isDevFallback, false);
  });

  it("uses metadata only as a display fallback and grants no roles from metadata", () => {
    const user = normalizeSupabaseAppUser({
      id: "7f7f7f7f-1111-4111-8111-111111111111",
      user_metadata: { name: "OAuth Name", role: "director" },
    });
    assert.equal(user.displayName, "OAuth Name");
    assert.deepEqual(user.roles, []);
  });

  it("deduplicates valid role rows and ignores malformed values", () => {
    const user = normalizeSupabaseAppUser(
      { id: "7f7f7f7f-1111-4111-8111-111111111111" },
      null,
      [{ role: "teacher" }, { role: "teacher" }, { role: "" }, { role: 42 }],
    );
    assert.deepEqual(user.roles, ["teacher"]);
  });
});
