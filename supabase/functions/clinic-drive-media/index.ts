import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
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
    body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_DRIVE_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_DRIVE_CLIENT_SECRET")!, refresh_token: refreshToken, grant_type: "refresh_token" }),
  });
  const data = await response.json().catch(() => ({})) as { access_token?: string };
  if (!response.ok || !data.access_token) throw new Error("Google Drive token refresh failed.");
  return data.access_token;
}
async function driveToken(admin: ReturnType<typeof createClient>) {
  const { data, error } = await admin.from("mc_google_drive_connection").select("refresh_token_ciphertext,encryption_iv").eq("singleton", true).single();
  if (error || !data) throw new Error("Google Drive has not been connected.");
  return getAccessToken(await decryptToken(data.refresh_token_ciphertext, data.encryption_iv, Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY")!));
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST required." }, 405);
  const url = Deno.env.get("SUPABASE_URL"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), key = Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY");
  if (!url || !service || !key || !Deno.env.get("SUPABASE_ANON_KEY") || !Deno.env.get("GOOGLE_DRIVE_CLIENT_ID") || !Deno.env.get("GOOGLE_DRIVE_CLIENT_SECRET")) return json({ error: "Drive media service is not configured." }, 503);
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
    const file = form.get("file"), kind = String(form.get("kind") ?? "advert_video");
    if (!(file instanceof File)) return json({ error: "A file is required." }, 400);
    if (!["advert_video","profile_photo"].includes(kind)) return json({ error: "Unsupported media type." }, 400);
    const allowed = kind === "profile_photo" ? ["image/jpeg","image/png","image/webp"] : ["video/mp4","video/webm","video/quicktime"];
    const max = kind === "profile_photo" ? 8*1024*1024 : 100*1024*1024;
    if (!allowed.includes(file.type) || file.size < 1 || file.size > max) return json({ error: "File type or size is not allowed." }, 413);
    const advertId = String(form.get("advert_id") ?? "").trim() || null;
    if (advertId) {
      const { data: advert } = await admin.from("mc_adverts").select("id,owner_user_id").eq("id",advertId).maybeSingle();
      if (!advert || (advert.owner_user_id !== user.id && !staff)) return json({ error: "Advert not found or access denied." }, 403);
    }
    const token = await driveToken(admin);
    const name = file.name.replace(/[\\/\0]/g,"_").slice(0,180);
    const multipart = new FormData();
    multipart.append("metadata", new Blob([JSON.stringify({name,mimeType:file.type})],{type:"application/json"}));
    multipart.append("file",file,name);
    const upload = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size",{method:"POST",headers:{Authorization:`Bearer ${token}`},body:multipart});
    const savedDrive = await upload.json().catch(()=>({})) as {id?:string;name?:string;mimeType?:string;size?:string};
    if (!upload.ok || !savedDrive.id) return json({error:"Google Drive upload failed."},502);
    const {data:media,error} = await admin.from("mc_drive_media").insert({owner_user_id:user.id,media_kind:kind,drive_file_id:savedDrive.id,file_name:savedDrive.name??name,mime_type:savedDrive.mimeType??file.type,size_bytes:Number(savedDrive.size??file.size),related_advert_id:advertId}).select("id,file_name,mime_type,size_bytes,review_status,created_at").single();
    if (error) { await fetch(`https://www.googleapis.com/drive/v3/files/${savedDrive.id}`,{method:"DELETE",headers:{Authorization:`Bearer ${token}`}}).catch(()=>{}); return json({error:"File uploaded but its review record could not be saved."},500); }
    return json({media},201);
  }
  if (action === "list") {
    if (!staff) return json({error:"Administrator access required."},403);
    const {data:items,error}=await admin.from("mc_drive_media").select("id,owner_user_id,media_kind,file_name,mime_type,size_bytes,related_advert_id,review_status,created_at,reviewed_by,reviewed_at,review_note").order("created_at",{ascending:false}).limit(200);
    if(error) return json({error:"Could not load media review queue."},500);
    return json({media:items??[]});
  }
  if (action === "review") {
    if (!staff) return json({error:"Administrator access required."},403);
    const mediaId=String(form.get("media_id")??"");
    const status=String(form.get("review_status")??"");
    const note=String(form.get("review_note")??"").trim().slice(0,1000);
    if(!mediaId || !["approved","rejected"].includes(status)) return json({error:"A valid media ID and review decision are required."},400);
    const {data,error}=await admin.from("mc_drive_media").update({review_status:status,reviewed_by:user.id,reviewed_at:new Date().toISOString(),review_note:note||null}).eq("id",mediaId).select("id,review_status,reviewed_by,reviewed_at,review_note").maybeSingle();
    if(error) return json({error:"Could not save media review."},500);
    if(!data) return json({error:"Media record not found."},404);
    return json({media:data});
  }
  if (action === "play_advert") {
    const advertId = String(form.get("advert_id") ?? "").trim();
    if (!advertId) return json({ error: "Advert ID is required." }, 400);
    const { data: advert } = await admin.from("mc_adverts")
      .select("id,status,audience,audio_override_enabled")
      .eq("id", advertId).maybeSingle();
    if (!advert || !["approved", "published"].includes(advert.status)) {
      return json({ error: "This advert is not published." }, 404);
    }
    const [{ data: identity }, { data: roleRows }] = await Promise.all([
      admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id", user.id).maybeSingle(),
      admin.from("user_roles").select("role").eq("user_id", user.id),
    ]);
    const { data: account } = identity
      ? await admin.from("mc_clinic_accounts").select("account_role").eq("clinic_id", identity.clinic_id).maybeSingle()
      : { data: null };
    const staff = (roleRows ?? []).some((r: { role: string }) => ["director", "manager", "admin", "lead", "lead_admin"].includes(r.role));
    const role = staff ? "teacher" : String(account?.account_role ?? "");
    const audience = String(advert.audience ?? "all");
    const audienceAllowed =
      audience === "all" ||
      (audience === "teachers" && (role === "teacher" || staff)) ||
      (audience === "students" && role === "student") ||
      (audience === "parents" && role === "parent") ||
      (audience === "ts" && (role === "teacher" || role === "student" || staff)) ||
      (audience === "sp" && (role === "student" || role === "parent")) ||
      (audience === "tp" && (role === "teacher" || role === "parent" || staff));
    if (!audienceAllowed) return json({ error: "This advert is not available to your account." }, 403);
    const { data: media } = await admin.from("mc_drive_media")
      .select("drive_file_id,mime_type,file_name")
      .eq("related_advert_id", advertId)
      .eq("media_kind", "advert_video")
      .eq("review_status", "approved")
      .order("created_at", { ascending: false })
      .limit(1).maybeSingle();
    if (!media) return json({ error: "No approved advert video is available yet." }, 404);
    const token = await driveToken(admin);
    const response = await fetch(`https://www.googleapis.com/drive/v3/files/${media.drive_file_id}?alt=media`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok || !response.body) return json({ error: "Could not load the approved advert video." }, 502);
    return new Response(response.body, {
      headers: {
        ...corsHeaders,
        "Content-Type": media.mime_type,
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(media.file_name)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  if (action === "preview") {
    if (!staff) return json({error:"Administrator access required."},403);
    const mediaId=String(form.get("media_id")??"");
    const {data:media}=await admin.from("mc_drive_media").select("drive_file_id,mime_type,file_name").eq("id",mediaId).maybeSingle();
    if (!media) return json({error:"Media not found."},404);
    const token=await driveToken(admin);
    const response=await fetch(`https://www.googleapis.com/drive/v3/files/${media.drive_file_id}?alt=media`,{headers:{Authorization:`Bearer ${token}`}});
    if (!response.ok||!response.body) return json({error:"Could not retrieve media preview."},502);
    return new Response(response.body,{headers:{"Content-Type":media.mime_type,"Content-Disposition":`inline; filename*=UTF-8''${encodeURIComponent(media.file_name)}`,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...corsHeaders}});
  }
  return json({error:"Unknown action."},400);
});