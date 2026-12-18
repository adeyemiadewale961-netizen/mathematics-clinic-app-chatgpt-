import { createClient } from "npm:@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const hmac = async (value: string, secret: string) => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(sig), b => b.toString(16).padStart(2, "0")).join("");
};
async function driveToken(admin: ReturnType<typeof createClient>) {
  const encoded = Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY") ?? "";
  const raw = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  if (raw.length !== 32) throw new Error("Google Drive encryption key is not configured correctly.");
  const { data, error } = await admin.from("mc_google_drive_connection").select("refresh_token_ciphertext,encryption_iv").eq("singleton", true).single();
  if (error || !data) throw new Error("Google Drive is not connected.");
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Uint8Array.from(atob(data.encryption_iv), c => c.charCodeAt(0)) }, key, Uint8Array.from(atob(data.refresh_token_ciphertext), c => c.charCodeAt(0)));
  const refreshToken = new TextDecoder().decode(clear);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_DRIVE_CLIENT_ID") ?? "", client_secret: Deno.env.get("GOOGLE_DRIVE_CLIENT_SECRET") ?? "", refresh_token: refreshToken, grant_type: "refresh_token" }),
  });
  const payload = await response.json().catch(() => ({})) as { access_token?: string };
  if (!response.ok || !payload.access_token) throw new Error("Google Drive could not authorize the profile-picture transfer.");
  return payload.access_token;
}
async function folder(token: string, name: string, parent?: string) {
  const escaped = name.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const clauses = ["mimeType='application/vnd.google-apps.folder'", "trashed=false", `name='${escaped}'`];
  if (parent) clauses.push(`'${parent}' in parents`);
  const params = new URLSearchParams({ q: clauses.join(" and "), fields: "files(id)", pageSize: "1" });
  const foundResponse = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, { headers: { Authorization: `Bearer ${token}` } });
  const found = await foundResponse.json().catch(() => ({})) as { files?: { id?: string }[] };
  if (!foundResponse.ok) throw new Error("Could not inspect the Mathematics Clinic Drive folders.");
  if (found.files?.[0]?.id) return found.files[0].id;
  const createdResponse = await fetch("https://www.googleapis.com/drive/v3/files?fields=id", {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", ...(parent ? { parents: [parent] } : {}) }),
  });
  const created = await createdResponse.json().catch(() => ({})) as { id?: string };
  if (!createdResponse.ok || !created.id) throw new Error("Could not create the Mathematics Clinic profile-picture folder.");
  return created.id;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST required." }, 405);
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Profile migration service is not configured." }, 503);
  const token = req.headers.get("Authorization")?.match(/^Bearer\\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in as Director first." }, 401);
  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  if (body.action !== "migrate_non_director_photos") return json({ error: "Unsupported action." }, 400);
  const pin = typeof body.director_pin === "string" ? body.director_pin : "";
  if (!/^\\d{4}$/.test(pin)) return json({ error: "Enter the Director's four-digit PIN to finalize this move." }, 400);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities").select("clinic_id,identity_kind").eq("user_id", auth.user.id).maybeSingle();
  if (identityError || identity?.clinic_id !== "MCA01" || identity.identity_kind !== "google_pin") return json({ error: "Only the verified Global Director account can finalize this move." }, 403);
  const email = (auth.user.email ?? "").trim().toLowerCase();
  const { data: director, error: directorError } = await admin.from("mc_clinic_accounts").select("email,account_status,pin_hash,pin_hash_scheme").eq("clinic_id", "MCA01").maybeSingle();
  if (directorError || !director || director.account_status !== "active" || (director.email ?? "").trim().toLowerCase() !== email || !director.pin_hash || director.pin_hash_scheme !== "bcrypt") return json({ error: "The Director account could not be securely verified." }, 403);
  const { data: grant, error: grantError } = await admin.from("user_roles").select("id").eq("user_id", auth.user.id).eq("role", "director").is("branch_id", null).maybeSingle();
  if (grantError || !grant) return json({ error: "Global Director permission is required." }, 403);
  const bucketHash = await hmac("director_profile_photo_migration:" + email, service);
  const { data: limit, error: limitError } = await admin.rpc("mc_consume_auth_rate_limit", { p_bucket_hash: bucketHash, p_action: "director_profile_photo_migration", p_max_attempts: 5, p_window_seconds: 900 });
  if (limitError || !Array.isArray(limit) || typeof limit[0]?.allowed !== "boolean") return json({ error: "PIN protection is temporarily unavailable. Please try later." }, 503);
  if (!limit[0].allowed) return json({ error: "Too many attempts. Please wait 15 minutes before trying again." }, 429);
  let matches = false;
  try { matches = await bcrypt.compare(pin, director.pin_hash); } catch { matches = false; }
  if (!matches) {
    await admin.rpc("mc_clinic_record_pin_failure", { p_clinic_id: "MCA01" });
    return json({ error: "The Director PIN is incorrect. No pictures were moved." }, 403);
  }
  const { error: clearError } = await admin.rpc("mc_clinic_clear_pin_failures", { p_clinic_id: "MCA01" });
  if (clearError) return json({ error: "PIN verified, but the security counter could not be cleared. No pictures were moved." }, 503);

  try {
    const drive = await driveToken(admin);
    let root = await folder(drive, "Mathematics Clinic");
    root = await folder(drive, "Profile Pictures", root);
    const { data: accounts, error: accountsError } = await admin.from("mc_clinic_accounts").select("clinic_id,profile_photo_drive_id").not("profile_photo_drive_id", "is", null);
    if (accountsError) throw new Error("Clinic account photo records could not be loaded.");
    const results: { clinic_id: string; status: string }[] = [];
    let moved = 0;
    for (const account of accounts ?? []) {
      const clinicId = String(account.clinic_id);
      const oldPath = String(account.profile_photo_drive_id ?? "");
      if (clinicId === "MCA01") { results.push({ clinic_id: clinicId, status: "director_picture_kept_in_supabase" }); continue; }
      if (!oldPath || !oldPath.includes("/")) { results.push({ clinic_id: clinicId, status: "already_drive_or_no_storage_path" }); continue; }
      const { data: accountIdentity } = await admin.from("mc_clinic_auth_identities").select("user_id").eq("clinic_id", clinicId).maybeSingle();
      if (accountIdentity?.user_id) {
        const { data: directorGrant } = await admin.from("user_roles").select("id").eq("user_id", accountIdentity.user_id).eq("role", "director").is("branch_id", null).maybeSingle();
        if (directorGrant) { results.push({ clinic_id: clinicId, status: "director_account_skipped" }); continue; }
      }
      const { data: image, error: downloadError } = await admin.storage.from("clinic-profile-photos").download(oldPath);
      if (downloadError || !image) { results.push({ clinic_id: clinicId, status: "source_photo_not_found_in_supabase" }); continue; }
      const mime = image.type && image.type.startsWith("image/") ? image.type : "image/jpeg";
      const extension = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
      const destination = await folder(drive, clinicId, root);
      const fileName = `MC-PROFILE-${clinicId}.${extension}`;
      const multipart = new FormData();
      multipart.append("metadata", new Blob([JSON.stringify({ name: fileName, mimeType: mime, parents: [destination], description: "Private Mathematics Clinic account profile picture." })], { type: "application/json" }));
      multipart.append("file", image, fileName);
      const upload = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size", { method: "POST", headers: { Authorization: `Bearer ${drive}` }, body: multipart });
      const saved = await upload.json().catch(() => ({})) as { id?: string };
      if (!upload.ok || !saved.id) { results.push({ clinic_id: clinicId, status: "drive_upload_failed_source_preserved" }); continue; }
      const { data: updated, error: updateError } = await admin.from("mc_clinic_accounts").update({ profile_photo_drive_id: saved.id, profile_photo_url: null, updated_at: new Date().toISOString() }).eq("clinic_id", clinicId).eq("profile_photo_drive_id", oldPath).select("clinic_id").maybeSingle();
      if (updateError || !updated) {
        await fetch(`https://www.googleapis.com/drive/v3/files/${saved.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${drive}` } }).catch(() => {});
        results.push({ clinic_id: clinicId, status: "database_update_failed_source_preserved" });
        continue;
      }
      const { error: removeError } = await admin.storage.from("clinic-profile-photos").remove([oldPath]);
      if (removeError) {
        results.push({ clinic_id: clinicId, status: "moved_to_drive_old_supabase_copy_remains" });
      } else {
        moved += 1;
        results.push({ clinic_id: clinicId, status: "moved_to_drive_supabase_copy_removed" });
      }
    }
    return json({ ok: true, moved, results, director_picture_preserved: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Profile-picture migration failed." }, 503);
  }
});
