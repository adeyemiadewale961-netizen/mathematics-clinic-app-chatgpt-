import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const backend = readFileSync("src/lib/clinic/backend-auth.ts", "utf8");
const admin = readFileSync("src/components/clinic/admin.tsx", "utf8");
const social = readFileSync("src/components/clinic/social.tsx", "utf8");
const driveFunction = readFileSync("supabase/functions/clinic-drive-media/index.ts", "utf8");
const profileFunction = readFileSync("supabase/functions/clinic-profile-update/index.ts", "utf8");
const accountFunction = readFileSync("supabase/functions/clinic-account/index.ts", "utf8");
const photoMigration = readFileSync("supabase/migrations/20261210205346_private_profile_photo_storage.sql", "utf8");
const driveFunction = readFileSync("supabase/functions/clinic-drive-media/index.ts", "utf8");

test("Drive media client actions require a signed-in Supabase session", () => {
  assert.match(backend, /clinicDriveMediaAction/);
  assert.match(backend, /supabase\.auth\.getSession\(\)/);
  assert.match(backend, /functions\/v1\/clinic-drive-media/);
  assert.match(backend, /listClinicDriveMedia/);
  assert.match(backend, /reviewClinicDriveMedia/);
});

test("admin review desk lists, previews, and records decisions", () => {
  assert.match(admin, /DriveMediaReview/);
  assert.match(admin, /listClinicDriveMedia/);
  assert.match(admin, /previewClinicDriveMedia/);
  assert.match(admin, /reviewClinicDriveMedia/);
  assert.match(admin, /Approve/);
  assert.match(admin, /Reject/);
});

test("advert media use Drive while profile pictures use private Supabase Storage", () => {
  assert.match(social, /uploadClinicDriveMedia\(mediaFile,\s*"advert_video",\s*advertId\)/);
  assert.match(social, /Video attached to advert and submitted for review/);
  assert.match(social, /selected video will upload securely and be linked to this advert request/);
  assert.match(social, /uploadClinicProfilePhoto\(profileImageFile\)/);
  assert.match(backend, /uploadClinicProfilePhoto/);
  assert.match(backend, /functions\/v1\/clinic-profile-update/);
  assert.doesNotMatch(profileFunction, /clinic-profile-photos/);
  assert.match(driveFunction, /upload_profile_photo/);
  assert.match(driveFunction, /get_profile_photo/);
  assert.match(driveFunction, /profile_photo_drive_id/);
  assert.match(profileFunction, /createSignedUrl/);
  assert.doesNotMatch(accountFunction, /createSignedUrl/);
  assert.match(accountFunction, /profile_photo_drive_id/);
  assert.match(photoMigration, /public = false/);
  assert.match(social, /video\/mp4,video\/webm,video\/quicktime/);
  assert.match(social, /image\/jpeg,image\/png,image\/webp/);
});

test("Drive media endpoint handles browser preflight and returns CORS headers", () => {
  assert.match(driveFunction, /Access-Control-Allow-Origin/);
  assert.match(driveFunction, /req\.method === "OPTIONS"/);
  assert.match(driveFunction, /SUPABASE_ANON_KEY/);
});

test("Drive upload helper enforces media MIME and size limits client-side", () => {
  assert.match(backend, /8\*1024\*1024/);
  assert.match(backend, /100\*1024\*1024/);
  assert.match(backend, /allowed\.includes\(file\.type\)/);
  assert.match(backend, /file\.size>maxBytes/);
});
