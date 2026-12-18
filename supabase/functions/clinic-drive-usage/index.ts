import { createClient } from "npm:@supabase/supabase-js@2";

const DRIVE_ROOT_FOLDER_ID = "1qCU_WnVR1rwoZ5kbgLqGH8fjcSZuo79G";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});
const b64bytes = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

async function decryptToken(ciphertext: string, iv: string, encodedKey: string) {
  const raw = b64bytes(encodedKey);
  if (raw.length !== 32) throw new Error("The Drive encryption key is invalid.");
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64bytes(iv) }, key, b64bytes(ciphertext));
  return new TextDecoder().decode(clear);
}

async function getAccessToken(refreshToken: string) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: Deno.env.get("GOOGLE_DRIVE_CLIENT_ID")!,
      client_secret: Deno.env.get("GOOGLE_DRIVE_CLIENT_SECRET")!,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = await response.json().catch(() => ({})) as { access_token?: string };
  if (!response.ok || !data.access_token) throw new Error("Google Drive token refresh failed.");
  return data.access_token;
}

async function getDriveToken(admin: ReturnType<typeof createClient>) {
  const encryptionKey = Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY");
  if (!encryptionKey) throw new Error("The Drive encryption key is not configured.");
  const { data, error } = await admin.from("mc_google_drive_connection")
    .select("refresh_token_ciphertext,encryption_iv")
    .eq("singleton", true)
    .single();
  if (error || !data) throw new Error("Google Drive has not been connected.");
  return getAccessToken(await decryptToken(data.refresh_token_ciphertext, data.encryption_iv, encryptionKey));
}

async function driveGet(token: string, url: URL) {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("Google Drive could not provide the storage summary.");
  return data as Record<string, unknown>;
}

async function measureAppFolder(token: string) {
  const folders = [DRIVE_ROOT_FOLDER_ID];
  const visitedFolders = new Set<string>();
  const visitedFiles = new Set<string>();
  let totalBytes = 0;
  let fileCount = 0;

  while (folders.length > 0) {
    const parentId = folders.shift()!;
    if (visitedFolders.has(parentId)) continue;
    visitedFolders.add(parentId);
    let pageToken: string | undefined;

    do {
      const url = new URL("https://www.googleapis.com/drive/v3/files");
      url.searchParams.set("q", `'${parentId}' in parents and trashed = false`);
      url.searchParams.set("pageSize", "1000");
      url.searchParams.set("fields", "nextPageToken,files(id,name,mimeType,size)");
      url.searchParams.set("supportsAllDrives", "true");
      url.searchParams.set("includeItemsFromAllDrives", "true");
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const data = await driveGet(token, url) as {
        files?: Array<{ id?: string; mimeType?: string; size?: string }>;
        nextPageToken?: string;
      };

      for (const file of data.files ?? []) {
        if (!file.id) continue;
        if (file.mimeType === "application/vnd.google-apps.folder") {
          if (!visitedFolders.has(file.id)) folders.push(file.id);
          continue;
        }
        if (visitedFiles.has(file.id)) continue;
        visitedFiles.add(file.id);
        fileCount += 1;
        const size = Number(file.size ?? 0);
        if (Number.isFinite(size) && size > 0) totalBytes += size;
      }
      pageToken = data.nextPageToken;
    } while (pageToken);
  }
  return { fileCount, totalBytes };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "POST required." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !serviceKey || !anonKey) return json({ error: "Drive usage service is not configured." }, 503);

  const authorization = request.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return json({ error: "Sign in is required." }, 401);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const userClient = createClient(url, anonKey, { auth: { persistSession: false } });
  const { data: authData, error: authError } = await userClient.auth.getUser(authorization.slice(7));
  const user = authData.user;
  if (authError || !user) return json({ error: "Your session is invalid. Sign in again." }, 401);

  const body = await request.json().catch(() => ({})) as { action?: string };
  if (body.action !== "summary") return json({ error: "Unknown action." }, 400);

  const { data: roles, error: roleError } = await admin.from("user_roles")
    .select("role,branch_id")
    .eq("user_id", user.id);
  if (roleError) return json({ error: "Administrator access could not be verified." }, 503);
  const isGlobalStaff = (roles ?? []).some((row: { role: string; branch_id: string | null }) =>
    ["director", "admin", "lead", "lead_admin", "manager"].includes(row.role) && row.branch_id == null);
  if (!isGlobalStaff) return json({ error: "Only authorised global administrators can view Drive usage." }, 403);

  try {
    const token = await getDriveToken(admin);
    const [appFolder, about] = await Promise.all([
      measureAppFolder(token),
      driveGet(token, new URL("https://www.googleapis.com/drive/v3/about?fields=storageQuota")),
    ]);
    const quota = (about.storageQuota ?? {}) as {
      limit?: string; usage?: string; usageInDrive?: string; usageInDriveTrash?: string;
    };

    // Queue one important in-app alert for every whole GB milestone. The unique
    // key prevents duplicate alerts on the monitor's one-minute refresh cycle.
    const threshold = 1024 * 1024 * 1024;
    const milestone = Math.floor(appFolder.totalBytes / threshold);
    if (milestone >= 1) {
      const { data: directors } = await admin.from("user_roles")
        .select("user_id")
        .eq("role", "director")
        .is("branch_id", null);
      const rows = [...new Set((directors ?? []).map((row: { user_id: string }) => row.user_id))].map((userId) => ({
        user_id: userId,
        category: "storage",
        title: "Mathematics Clinic Drive storage alert",
        body: `Mathematics Clinic uploads have reached ${milestone} GB. Review Drive storage before adding more files.`,
        payload: { type: "drive_storage_threshold", milestone, app_folder_bytes: appFolder.totalBytes },
        scheduled_for: new Date().toISOString(),
        idempotency_key: `drive-storage-${DRIVE_ROOT_FOLDER_ID}-gb-${milestone}-director-${userId}`,
        is_important: true,
      }));
      if (rows.length) {
        await admin.from("mc_notifications").upsert(rows, { onConflict: "idempotency_key", ignoreDuplicates: true });
        // Push delivery is optional: the in-app notification remains queued if
        // OneSignal credentials are not configured.
        await fetch(`${url}/functions/v1/onesignal-dispatch`, {
          method: "POST",
          headers: {
            apikey: anonKey,
            Authorization: `Bearer ${serviceKey}`,
            "Content-Type": "application/json",
          },
          body: "{}",
        }).catch(() => {});
      }
    }

    return json({
      ok: true,
      measured_at: new Date().toISOString(),
      app_folder_id: DRIVE_ROOT_FOLDER_ID,
      app_file_count: appFolder.fileCount,
      app_folder_bytes: appFolder.totalBytes,
      account_storage_limit_bytes: Number(quota.limit ?? 0),
      account_storage_used_bytes: Number(quota.usage ?? 0),
      drive_storage_used_bytes: Number(quota.usageInDrive ?? 0),
      drive_trash_bytes: Number(quota.usageInDriveTrash ?? 0),
      alert_threshold_bytes: threshold,
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not measure Google Drive usage." }, 503);
  }
});
