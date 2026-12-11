import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const endpoint = await readFile(new URL("../supabase/functions/clinic-drive-media/index.ts", import.meta.url), "utf8");
const oauth = await readFile(new URL("../supabase/functions/google-drive-oauth/index.ts", import.meta.url), "utf8");
const director = await readFile(new URL("../src/components/clinic/director-assignment-desk.tsx", import.meta.url), "utf8");

test("Director can inspect Drive connection status without exposing refresh tokens", () => {
  assert.match(endpoint, /action === "connection_status"/);
  assert.match(endpoint, /if \(!staff\) return json\(\{ error: "Director access required\." \}, 403\)/);
  assert.match(endpoint, /select\("google_email,connected_at,updated_at"\)/);
  const statusAction = endpoint.slice(endpoint.indexOf('if (action === "connection_status")'), endpoint.indexOf('if (action === "upload_profile_photo")'));
  assert.doesNotMatch(statusAction, /refresh_token_ciphertext|encryption_iv/);
  assert.match(director, /Google Drive connection/);
  assert.match(director, /Check status/);
});

test("Drive OAuth stores an encrypted refresh token only after the approved account completes consent", () => {
  assert.match(oauth, /oneapp366@gmail.com/);
  assert.match(oauth, /encryptToken\(tokenData\.refresh_token, encryptionKey\)/);
  assert.match(oauth, /mc_google_drive_connection/);
  assert.match(oauth, /GOOGLE_TOKEN_ENCRYPTION_KEY/);
  assert.match(director, /functions\/v1\/google-drive-oauth/);
});
