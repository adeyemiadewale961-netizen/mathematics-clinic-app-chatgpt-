import { createClient } from "npm:@supabase/supabase-js@2";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});
const b64bytes = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function decryptToken(ciphertext: string, iv: string, encodedKey: string) {
  const raw = b64bytes(encodedKey);
  if (raw.length !== 32) throw new Error("Invalid server encryption key.");
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64bytes(iv) }, key, b64bytes(ciphertext));
  return new TextDecoder().decode(clear);
}
async function getAccessToken(refreshToken: string) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: Deno.env.get("GOOGLE_DRIVE_CLIENT_ID")!,
      client_secret: Deno.env.get("GOOGLE_DRIVE_CLIENT_SECRET")!,
      refresh_token: refreshToken, grant_type: "refresh_token",
    }),
  });
  const data = await response.json().catch(() => ({})) as { access_token?: string };
  if (!response.ok || !data.access_token) throw new Error("Google Drive token refresh failed.");
  return data.access_token;
}
async function driveToken(admin: ReturnType<typeof createClient>) {
  const { data, error } = await admin.from("mc_google_drive_connection")
    .select("refresh_token_ciphertext,encryption_iv").eq("singleton", true).single();
  if (error || !data) throw new Error("Google Drive has not been connected.");
  const refresh = await decryptToken(data.refresh_token_ciphertext, data.encryption_iv, Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY")!);
  return getAccessToken(refresh);
}
Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "POST required." }, 405);
  const url = Deno.env.get("SUPABASE_URL"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const key = Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY");
  if (!url || !service || !key || !Deno.env.get("GOOGLE_DRIVE_CLIENT_ID") || !Deno.env.get("GOOGLE_DRIVE_CLIENT_SECRET"))
    return json({ error: "Drive media service is not configured." }, 503);
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ error: "Sign-in required." }, 401);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });
  const { data: authData, error: authError } = await userClient.auth.getUser(auth.slice(7));
  const user = authData.user;
  if (authError || !user) return json({ error: "Invalid session." }, 401);
  const form = await req.formData().catch(() => null);
  if (!form) return json({ error: "Expected multipart form data." }, 400);
  const action = String(form.get("action") ?? "");
  const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", user.id);
  const staff = (roles ?? []).some((r: {role:string}) => ["director","admin","lead"].includes(r.role));
  if (action === "upload") {
    const file = form.get("file");
    const kind = String(form.get("kind") ?? "advert_video");
    if (!(file instanceof File)) return json({ error: "A file is required." }, 400);
    if (!["advert_video","profile_photo"].includes(kind)) return json({ error: "Unsupported media type." }, 400);
    const allowed = kind === "profile_photo"
      ? ["image/jpeg","image/png","image/webp"]
      : ["video/mp4","video/webm","video/quicktime"];
    const max = kind === "profile_photo" ? 8 * 1024 * 1024 : 100 * 1024 * 1024;
    if (!allowed.includes(file.type) || file.size < 1 || file.size > max)
      return json({ error: "File type or size is not allowed." }, 413);
    const advertId = String(form.get("advert_id") ?? "").trim() || null;
    if (advertId) {
      const { data: advert } = await admin.from("mc_adverts").select("id,owner_user_id").eq("id",advertId).maybeSingle();
      if (!advert || (advert.owner_user_id !== user.id && !staff)) return json({ error: "Advert not found or access denied." }, 403);
    }
    const token = await driveToken(admin);
    const metadata = { name: file.name.replace(/[\\/\0]/g,"_").slice(0,180), mimeType: file.type };
    const multipart = new FormData();
    multipart.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
    multipart.append("file", file, metadata.name);
    const upload = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size", {
      method:"POST", headers:{Authorization:`Bearer ${token}`}, body:multipart,
    });
    const uploaded = await upload.json().catch(()=>({})) as {id?:string;name?:string;mimeType?:string;size?:string};
    if (!upload.ok || !uploaded.id) return json({error:"Google Drive upload failed."},502);
    const { data: saved, error } = await admin.from("mc_drive_media").insert({
      owner_user_id:user.id, media_kind:kind, drive_file_id:uploaded.id,
      file_name:uploaded.name ?? metadata.name, mime_type:uploaded.mimeType ?? file.type,
      size_bytes:Number(uploaded.size ?? file.size), related_advert_id:advertId,
    }).select("id,file_name,mime_type,size_bytes,review_status,created_at").single();
    if (error) {
      await fetch(`https://www.googleapis.com/drive/v3/files/${uploaded.id}`,{method:"DELETE",headers:{Authorization:`Bearer ${token}`}}).catch(()=>{});
      return json({error:"File uploaded but its review record could not be saved."},500);
    }
    return json({media:saved},201);
  }
  if (action === "preview") {
    if (!staff) return json({error:"Administrator access required."},403);
    const mediaId = String(form.get("media_id") ?? "");
    const { data: media } = await admin.from("mc_drive_media").select("drive_file_id,mime_type,file_name").eq("id",mediaId).maybeSingle();
    if (!media) return json({error:"Media not found."},404);
    const token = await driveToken(admin);
    const fileResponse = await fetch(`https://www.googleapis.com/drive/v3/files/${media.drive_file_id}?alt=media`,{headers:{Authorization:`Bearer ${token}`}});
    if (!fileResponse.ok || !fileResponse.body) return json({error:"Could not retrieve media preview."},502);
    return new Response(fileResponse.body,{headers:{"Content-Type":media.mime_type,"Content-Disposition":`inline; filename*=UTF-8''${encodeURIComponent(media.file_name)}`,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
  }
  return json({error:"Unknown action."},400);
});