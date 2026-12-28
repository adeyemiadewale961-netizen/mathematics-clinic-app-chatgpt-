import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const backend = readFileSync("src/lib/clinic/backend-auth.ts", "utf8");
const admin = readFileSync("src/components/clinic/admin.tsx", "utf8");
const social = readFileSync("src/components/clinic/social.tsx", "utf8");
const driveFunction = readFileSync("supabase/functions/clinic-drive-media/index.ts", "utf8");
const profileFunction = readFileSync("supabase/functions/clinic-profile-update/index.ts", "utf8");
const accountFunction = readFileSync("supabase/functions/clinic-account/index.ts", "utf8");
const directorFunction = readFileSync("supabase/functions/director-control/index.ts", "utf8");
const driveMigration = readFileSync("supabase/migrations/20261210222000_profile_pictures_google_drive_only.sql", "utf8");

test("Drive media client actions require a signed-in Supabase session", () => {
  assert.match(backend, /clinicDriveMediaAction/);
  assert.match(backend, /supabase\.auth\.getSession\(\)/);
  assert.match(backend, /functions\/v1\/clinic-drive-media/);
  assert.match(backend, /listClinicDriveMedia/);
  assert.match(backend, /reviewClinicDriveMedia/);
});

test("admin review desk lists, previews, and records decisions", () => {
  assert.match(admin, /DriveMediaReview/);
  assert.match(admin, /Connect App 1 Google Drive/);
  assert.match(admin, /google-drive-oauth/);
  assert.match(admin, /listClinicDriveMedia/);
  assert.match(admin, /previewClinicDriveMedia/);
  assert.match(admin, /reviewClinicDriveMedia/);
  assert.match(admin, /Approve/);
  assert.match(admin, /Reject/);
});

test("advert and member profile photos use Google Drive; the Director keeps the approved private backend portrait", () => {
  assert.match(social, /uploadClinicDriveMedia\(mediaFile,\s*"advert_video",\s*advertId\)/);
  assert.match(social, /makeCroppedProfilePhoto\(profileImageFile/);
  assert.match(social, /uploadClinicProfilePhoto\(croppedFile\)/);
  assert.match(backend, /uploadClinicProfilePhoto/);
  assert.match(backend, /loadClinicDriveProfilePhoto/);
  assert.match(backend, /functions\/v1\/clinic-drive-media/);
  assert.match(driveFunction, /upload_profile_photo/);
  assert.match(driveFunction, /get_profile_photo/);
  assert.match(driveFunction, /profile_photo_drive_id/);
  assert.doesNotMatch(profileFunction, /clinic-profile-photos|createSignedUrl|storage\.from/);
  assert.match(accountFunction, /profile_photo_drive_id\.endsWith\("\/MCA01\.jpg"\)/);
  assert.match(accountFunction, /storage\.from\("clinic-profile-photos"\)\.createSignedUrl/);
  assert.doesNotMatch(directorFunction, /clinic-profile-photos|createSignedUrl|storage\.from/);
  assert.match(directorFunction, /has_profile_photo/);
  assert.match(driveFunction, /requestedClinicId/);
  assert.match(driveFunction, /globalDirector/);
  assert.match(driveMigration, /profile_photo_drive_id/);
  assert.match(driveMigration, /drop column if exists profile_photo_path/);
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

test("personal Google Drive backup is verified before backend voice-note deletion", () => {
  const personalDrive = readFileSync("supabase/functions/clinic-user-drive/index.ts", "utf8");
  const oauth = readFileSync("supabase/functions/google-drive-oauth/index.ts", "utf8");
  const migration = readFileSync("supabase/migrations/20261219081521_user_owned_drive_backup_and_verified_retention.sql", "utf8");
  assert.match(personalDrive, /backup_chat_voice/);
  assert.match(personalDrive, /backup_verified/);
  assert.match(personalDrive, /delete_backend_voice/);
  assert.match(personalDrive, /verifyBackup\(admin,user\.id,sourceId\)/);
  assert.match(oauth, /mc_user_drive_connections/);
  assert.match(migration, /mc_user_file_backups/);
  assert.match(migration, /enable row level security/);
  assert.match(driveFunction, /verifyPersonalDriveBackup/);
  assert.match(driveFunction, /Deletion blocked: the file owner must first verify a backup/);
  assert.match(backend, /saveLocalClinicVoice/);
  assert.match(backend, /backupMyClinicVoiceToPersonalDrive/);
  assert.match(social, /VoiceBackupControls/);
});
