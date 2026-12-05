import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const backend = readFileSync("src/lib/clinic/backend-auth.ts", "utf8");
const admin = readFileSync("src/components/clinic/admin.tsx", "utf8");
const social = readFileSync("src/components/clinic/social.tsx", "utf8");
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

test("advert and profile media use the secure Drive upload endpoint", () => {
  assert.match(social, /uploadClinicDriveMedia\(mediaFile,\s*"advert_video",\s*advertId\)/);\n  assert.match(social, /Video attached to advert and submitted for review/);\n  assert.match(social, /selected video will upload securely and be linked to this advert request/);
  assert.match(social, /uploadClinicDriveMedia\(profileImageFile,\s*"profile_photo"\)/);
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
