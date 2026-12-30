import { createClient } from "npm:@supabase/supabase-js@2";

const DRIVE_ROOT_FOLDER_ID = "1qCU_WnVR1rwoZ5kbgLqGH8fjcSZuo79G";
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

async function scanPrivateDriveVideo(admin:ReturnType<typeof createClient>,driveAccess:string,args:{
  const group=args.sourceKind==="live_lesson"||args.sourceKind==="live_counseling"?"live":"uploaded";
  const {data:monitoring}=await admin.from("mc_video_monitoring_settings").select("enabled").eq("monitoring_key",group).maybeSingle();
  if(monitoring?.enabled===false)return {flagged:false,reportId:null as string|null};
fileId:string;mimeType:string;size:number;sourceId:string;ownerId:string;title:string;topic:string;sourceKind:"recorded_tutorial"|"advert_video"|"live_lesson"|"live_counseling"}){
  const apiKey=Deno.env.get("GEMINI_API_KEY")||Deno.env.get("GOOGLE_API_KEY")||"";
  if(!apiKey)throw new Error("Gemini safety review is not configured. The video remains private.");
  if(!["video/mp4","video/webm"].includes(args.mimeType))throw new Error("This tutorial video format cannot be scanned safely. The recording remains private.");
  const source=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(args.fileId)+"?alt=media",{headers:{Authorization:"Bearer "+driveAccess}});
  if(!source.ok||!source.body)throw new Error("The complete private video could not be read from Google Drive.");
  const started=await fetch("https://generativelanguage.googleapis.com/upload/v1beta/files",{method:"POST",headers:{"x-goog-api-key":apiKey,"X-Goog-Upload-Protocol":"resumable","X-Goog-Upload-Command":"start","X-Goog-Upload-Header-Content-Length":String(args.size),"X-Goog-Upload-Header-Content-Type":args.mimeType,"Content-Type":"application/json"},body:JSON.stringify({file:{display_name:"Mathematics Clinic recorded video safety review "+args.sourceId}})});
  if(!started.ok)throw new Error("Gemini could not start the video safety scan.");
  const uploadUrl=started.headers.get("x-goog-upload-url");if(!uploadUrl)throw new Error("Gemini did not return a secure video scan upload URL.");
  const uploaded=await fetch(uploadUrl,{method:"POST",headers:{"x-goog-upload-offset":"0","x-goog-upload-command":"upload, finalize","Content-Length":String(args.size)},body:source.body});
  if(!uploaded.ok)throw new Error("Gemini could not receive the complete video.");
  const file=await uploaded.json().catch(()=>({}));const fileName=String(file?.file?.name||""),fileUri=String(file?.file?.uri||"");
  if(!fileName||!fileUri)throw new Error("Gemini did not confirm the complete video.");
  try{
    let state=String(file?.file?.state||"");
    for(let attempt=0;state==="PROCESSING"&&attempt<30;attempt++){
      await new Promise(resolve=>setTimeout(resolve,2000));
      const poll=await fetch("https://generativelanguage.googleapis.com/v1beta/"+fileName,{headers:{"x-goog-api-key":apiKey}});
      if(!poll.ok)throw new Error("Gemini tutorial processing status could not be checked.");
      const current=await poll.json().catch(()=>({}));state=String(current?.state||"");
      if(state==="FAILED")throw new Error("Gemini could not process the video.");
    }
    if(state!=="ACTIVE")throw new Error("The video safety scan did not finish. It remains private.");
    const model=Deno.env.get("GEMINI_SAFETY_MODEL")||"gemini-2.5-flash";
    const review=await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent?key="+encodeURIComponent(apiKey),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{role:"user",parts:[
      {fileData:{mimeType:args.mimeType,fileUri}},
      {text:"Review the complete Mathematics Clinic video for visible nudity or sexual activity, sexual language, threats, severe abuse or targeted harassment. Do not flag normal teaching, neutral discussion or educational diagrams. Do not infer age or identity. If possible child sexual exploitation is suspected, flag other_safety_concern and use only the summary 'Urgent child-safety review required'. Return JSON only: {flagged:boolean,category:'nudity_or_sexual_content'|'sexual_language'|'abusive_or_harassing_language'|'other_safety_concern',confidence:number,summary:string,elapsed_ms:number}. If a concern is found, elapsed_ms is its approximate video timestamp in milliseconds."}
    ]}],generationConfig:{temperature:0,maxOutputTokens:500,responseMimeType:"application/json"}})});
    const result=await review.json().catch(()=>({}));if(!review.ok)throw new Error("Gemini full tutorial safety analysis failed.");
    const output=result?.candidates?.[0]?.content?.parts?.map((part:{text?:string})=>part.text||"").join("")||"";
    let finding:Record<string,unknown>;try{finding=JSON.parse(output)}catch{throw new Error("Gemini returned an unreadable tutorial safety result.");}
    const confidence=Math.min(1,Math.max(0,Number(finding.confidence)||0));
    if(finding.flagged!==true||confidence<0.72)return {flagged:false,reportId:null as string|null};
    const categories=["nudity_or_sexual_content","sexual_language","abusive_or_harassing_language","other_safety_concern"];
    const category=categories.includes(String(finding.category))?String(finding.category):"other_safety_concern";
    const elapsed=Math.max(0,Math.min(86400000,Number(finding.elapsed_ms)||0));
    const {data:report,error}=await admin.from("mc_video_safety_reports").insert({source_kind:args.sourceKind,source_id:args.sourceId,owner_user_id:args.ownerId,reported_by_user_id:args.ownerId,title:args.title,topic:args.topic,elapsed_ms:elapsed,occurred_at:new Date().toISOString(),category,confidence,summary:String(finding.summary||"Potential video safety concern detected.").slice(0,1200),model_name:model}).select("id").single();
    if(error||!report)throw new Error("The tutorial safety concern was detected but the Director report could not be saved.");
    const {data:directors}=await admin.from("user_roles").select("user_id").in("role",["director","admin","lead","lead_admin"]).is("branch_id",null);
    const recipients=[...new Set((directors??[]).map((row:{user_id:string})=>row.user_id))];
    const minute=Math.floor(elapsed/60000),second=String(Math.floor(elapsed/1000)%60).padStart(2,"0");
    if(recipients.length)await admin.from("mc_notifications").insert(recipients.map(user_id=>({user_id,category:"Important",title:args.sourceKind==="advert_video"?"Advert video safety alert":"Recorded tutorial safety alert",body:args.title+" · "+minute+":"+second+" · Director review required",payload:{type:"video_safety_report",report_id:report.id,source_kind:args.sourceKind,source_id:args.sourceId,lesson_timestamp:minute+":"+second,category},is_important:true,idempotency_key:"video-safety:"+report.id+":"+user_id})));
    return {flagged:true,reportId:String(report.id)};
  }finally{
    await fetch("https://generativelanguage.googleapis.com/v1beta/"+fileName,{method:"DELETE",headers:{"x-goog-api-key":apiKey}}).catch(()=>undefined);
  }
}

async function userDriveToken(admin: ReturnType<typeof createClient>, userId: string) {
  const { data, error } = await admin.from("mc_user_drive_connections")
    .select("refresh_token_ciphertext,encryption_iv").eq("user_id", userId).maybeSingle();
  if (error || !data) throw new Error("The file owner must connect their own Google Drive first.");
  return getAccessToken(await decryptToken(data.refresh_token_ciphertext, data.encryption_iv, Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY")!));
}

async function verifyPersonalDriveBackup(admin: ReturnType<typeof createClient>, ownerUserId: string, sourceDriveFileId: string) {
  const { data: backup, error } = await admin.from("mc_user_file_backups")
    .select("backup_drive_file_id,size_bytes,verified_at")
    .eq("owner_user_id", ownerUserId).eq("source_drive_file_id", sourceDriveFileId).maybeSingle();
  if (error || !backup?.verified_at) return false;
  try {
    const token = await userDriveToken(admin, ownerUserId);
    const response = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(backup.backup_drive_file_id) + "?fields=id,size,trashed", {
      headers: { Authorization: "Bearer " + token },
    });
    if (!response.ok) return false;
    const file = await response.json().catch(() => ({})) as { id?: string; size?: string; trashed?: boolean };
    return file.id === backup.backup_drive_file_id && file.trashed !== true && Number(file.size) === Number(backup.size_bytes);
  } catch {
    return false;
  }
}

async function ensureDriveFolder(token: string, name: string, parentId?: string) {
  const escaped = name.replace(/\\\\/g, "\\\\\\\\").replace(/'/g, "\\\\'");
  const clauses = ["mimeType='application/vnd.google-apps.folder'", "trashed=false", `name='${escaped}'`];
  if (parentId) clauses.push(`'${parentId}' in parents`);
  const query = new URLSearchParams({ q: clauses.join(" and "), fields: "files(id,name)", pageSize: "1" });
  const listed = await fetch(`https://www.googleapis.com/drive/v3/files?${query}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const found = await listed.json().catch(() => ({})) as { files?: { id?: string }[] };
  if (!listed.ok) throw new Error("Could not inspect the Mathematics Clinic Drive folders.");
  if (found.files?.[0]?.id) return found.files[0].id;
  const created = await fetch("https://www.googleapis.com/drive/v3/files?fields=id,name", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", ...(parentId ? { parents: [parentId] } : {}) }),
  });
  const folder = await created.json().catch(() => ({})) as { id?: string };
  if (!created.ok || !folder.id) throw new Error("Could not create an automatic Question Bank folder.");
  return folder.id;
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
  const { data: roles } = await admin.from("user_roles").select("role,branch_id").eq("user_id", user.id);
  const { data: roleIdentity } = await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id", user.id).maybeSingle();
  const { data: linkedAccount } = roleIdentity?.clinic_id
    ? await admin.from("mc_clinic_accounts").select("account_role").eq("clinic_id", roleIdentity.clinic_id).maybeSingle()
    : { data: null };
  // This endpoint manages shared/global Drive media. Branch-scoped role grants
  // remain excluded; the linked Clinic account role is also checked server-side.
  const staff = (roles ?? []).some((r: {role:string;branch_id?:string|null}) =>
    ["director","admin","lead","lead_admin","manager"].includes(r.role) && r.branch_id == null)
    || ["director","admin","lead","lead_admin","manager"].includes(String(linkedAccount?.account_role ?? "").toLowerCase());

  if(action==="release_live_backup_after_safety_review"){
    const {data:director}=await admin.from("user_roles").select("id").eq("user_id",user.id).eq("role","director").is("branch_id",null).maybeSingle();
    if(!director)return json({error:"Only the Global Director can clear a blocked live backup."},403);
    const reportId=String(form.get("report_id")??"").trim();
    const {data:report,error:reportError}=await admin.from("mc_video_safety_reports").select("id,source_kind,source_id,review_status").eq("id",reportId).maybeSingle();
    if(reportError||!report||!["live_lesson","live_counseling"].includes(String(report.source_kind))||report.review_status!=="false_positive")return json({error:"Only a live-backup report already marked false positive by the Global Director can be cleared."},409);
    const {data:backup,error:backupError}=await admin.from("mc_lesson_live_backups").select("id,broadcast_id,video_safety_status,status").eq("broadcast_id",report.source_id).maybeSingle();
    if(backupError||!backup||backup.status!=="stored"||backup.video_safety_status!=="blocked")return json({error:"The blocked live backup could not be verified."},404);
    const {error:updateError}=await admin.from("mc_lesson_live_backups").update({video_safety_status:"passed",video_safety_scanned_at:new Date().toISOString()}).eq("id",backup.id).eq("video_safety_status","blocked");
    if(updateError)return json({error:"The live backup could not be cleared. Retry the Director review action."},503);
    return json({ok:true,released:true,broadcast_id:backup.broadcast_id});
  }

  if(action==="release_tutorial_recording_after_safety_review"){
    const {data:director}=await admin.from("user_roles").select("id").eq("user_id",user.id).eq("role","director").is("branch_id",null).maybeSingle();
    if(!director)return json({error:"Only the Global Director can release a reviewed tutorial recording."},403);
    const reportId=String(form.get("report_id")??"").trim();
    const {data:report,error:reportError}=await admin.from("mc_video_safety_reports").select("id,source_kind,source_id,review_status").eq("id",reportId).maybeSingle();
    if(reportError||!report||report.source_kind!=="recorded_tutorial"||report.review_status!=="false_positive")return json({error:"Only a recorded-tutorial report already marked false positive by the Global Director can be released."},409);
    const {data:upload,error:uploadError}=await admin.from("mc_teacher_tutorial_recording_uploads").select("id,session_id,teacher_user_id,drive_file_id,status,video_safety_status").eq("session_id",report.source_id).maybeSingle();
    if(uploadError||!upload||!upload.drive_file_id||upload.video_safety_status!=="blocked")return json({error:"The blocked tutorial recording could not be verified for release."},404);
    const token=await driveToken(admin);
    const permission=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(upload.drive_file_id)+"/permissions",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({type:"anyone",role:"reader"})});
    if(!permission.ok&&permission.status!==409)return json({error:"The video was reviewed, but Google Drive could not enable class-link viewing. It remains private."},502);
    const now=new Date().toISOString();
    const {error:updateError}=await admin.from("mc_teacher_tutorial_recording_uploads").update({status:"stored",video_safety_status:"passed",video_safety_scanned_at:now}).eq("id",upload.id).eq("video_safety_status","blocked");
    if(updateError)return json({error:"Google Drive permission was enabled, but the recording clearance record could not be saved. Contact support before sharing the link."},503);
    const {error:sessionError}=await admin.from("mc_teacher_tutorial_sessions").update({recording_drive_file_id:upload.drive_file_id,recording_status:"stored",session_status:"completed",live_ended_at:now,updated_at:now}).eq("id",upload.session_id).eq("teacher_user_id",upload.teacher_user_id);
    if(sessionError)return json({error:"The recording was cleared, but its class link could not be updated. Contact support before sharing the link."},503);
    return json({ok:true,released:true,session_id:upload.session_id});
  }

  // Keep global administrators informed about every Learning Video upload result.
  // Notification failures are logged but never conceal the original upload result.
  async function notifyMediaAdmins(title: string, message: string, severity: "success" | "critical", mediaId?: string) {
    try {
      const { data: adminRows, error: adminLookupError } = await admin.from("user_roles")
        .select("user_id,role,branch_id")
        .in("role", ["director", "admin", "lead", "lead_admin", "manager"])
        .is("branch_id", null);
      if (adminLookupError) throw adminLookupError;
      const recipients = [...new Set((adminRows ?? []).map((row: {user_id:string}) => row.user_id).filter(Boolean))];
      if (!recipients.length) return;
      const { error: noticeError } = await admin.from("mc_notifications").insert(recipients.map((userId) => ({
        user_id: userId,
        category: "student_advert_publishing",
        is_important: true,
        title,
        body: message,
        payload: { media_kind: "advert_video", severity, color: severity === "critical" ? "red" : "green", ...(mediaId ? { media_id: mediaId } : {}) },
        scheduled_for: new Date().toISOString(),
      })));
      if (noticeError) throw noticeError;
    } catch (error) {
      console.error("Learning Video admin notification failed:", error);
    }
  }

  if (action === "upload_profile_photo") {
    const file = form.get("file");
    if (!(file instanceof File)) return json({ error: "Choose a profile picture to upload." }, 400);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size < 1 || file.size > 8 * 1024 * 1024) {
      return json({ error: "Choose a JPEG, PNG or WebP image up to 4 MB." }, 413);
    }
    const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
      .select("clinic_id").eq("user_id", user.id).maybeSingle();
    if (identityError || !identity?.clinic_id) return json({ error: "Your verified Clinic account could not be found." }, 403);
    const { data: account, error: accountError } = await admin.from("mc_clinic_accounts")
      .select("account_status,profile_photo_drive_id").eq("clinic_id", identity.clinic_id).maybeSingle();
    if (accountError || !account || account.account_status !== "active") return json({ error: "Your active Clinic account could not be verified." }, 403);
    try {
      const token = await driveToken(admin);
      let folder = await ensureDriveFolder(token, "Mathematics Clinic");
      folder = await ensureDriveFolder(token, "Profile Pictures", folder);
      folder = await ensureDriveFolder(token, identity.clinic_id, folder);
      const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const fileName = `MC-PROFILE-${identity.clinic_id}-${Date.now()}.${extension}`;
      const multipart = new FormData();
      multipart.append("metadata", new Blob([JSON.stringify({
        name: fileName, mimeType: audioMime, parents: [folder],
        description: "Mathematics Clinic user profile picture. Private account media.",
      })], { type: "application/json" }));
      multipart.append("file", file, fileName);
      const uploaded = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size", {
        method: "POST", headers: { Authorization: `Bearer ${token}` }, body: multipart,
      });
      const saved = await uploaded.json().catch(() => ({})) as { id?: string };
      if (!uploaded.ok || !saved.id) return json({ error: "Google Drive could not save your profile picture. Check the connected Drive account." }, 502);
      const { error: saveError } = await admin.from("mc_clinic_accounts").update({
        profile_photo_drive_id: saved.id, profile_photo_url: null, updated_at: new Date().toISOString(),
      }).eq("clinic_id", identity.clinic_id);
      if (saveError) {
        return json({ error: "The picture reached Drive, but the account reference could not be saved. The uploaded file was kept and has not been deleted; contact an administrator to recover it." }, 503);
      }
      // Keep the previous profile photo in Drive. Replacing a profile picture must never erase a user's earlier file.
      return json({ ok: true, profile_photo_drive_id: saved.id }, 201);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Google Drive profile-photo upload failed." }, 503);
    }
  }

  if (action === "assign_teacher_demo") {
    const globalDirector = (roles ?? []).some((r: {role:string;branch_id?:string|null}) => r.role === "director" && r.branch_id == null)
      && roleIdentity?.clinic_id === "MCA01";
    if (!globalDirector) return json({ error: "Only the Global Director can assign teacher demo work." }, 403);
    const teacherUserId = String(form.get("teacher_user_id") ?? "");
    const youtubeDestination = String(form.get("youtube_destination") ?? "").trim().slice(0, 500);
    if (!/^[0-9a-f-]{36}$/i.test(teacherUserId)) return json({ error: "Choose a valid teacher account." }, 400);
    let youtubeUrl: URL;
    try { youtubeUrl = new URL(youtubeDestination); } catch { return json({ error: "Enter a valid YouTube destination URL." }, 400); }
    if (youtubeUrl.protocol !== "https:" || !["youtube.com","www.youtube.com","m.youtube.com"].includes(youtubeUrl.hostname)) {
      return json({ error: "Demo destination must be an HTTPS YouTube URL." }, 400);
    }
    const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
      .select("clinic_id").eq("user_id", teacherUserId).maybeSingle();
    if (identityError || !identity?.clinic_id) return json({ error: "Teacher Clinic ID could not be verified." }, 403);
    const { data: account, error: accountError } = await admin.from("mc_clinic_accounts")
      .select("account_role,account_status").eq("clinic_id", identity.clinic_id).maybeSingle();
    if (accountError || account?.account_role !== "teacher" || account.account_status !== "active") return json({ error: "An active teacher account is required." }, 403);
    const { data: profile, error: profileError } = await admin.from("mc_teacher_profiles")
      .select("status,reference_id").eq("user_id", teacherUserId).maybeSingle();
    if (profileError || profile?.status !== "approved" || !profile.reference_id) return json({ error: "Only a verified teacher with an application reference can receive a demo assignment." }, 409);
    try {
      const token = await driveToken(admin);
      let folder = await ensureDriveFolder(token, "Mathematics Clinic");
      folder = await ensureDriveFolder(token, "Teacher Demos", folder);
      folder = await ensureDriveFolder(token, identity.clinic_id, folder);
      folder = await ensureDriveFolder(token, profile.reference_id, folder);
      const { error: updateError } = await admin.from("mc_teacher_profiles").update({
        demo_drive_folder_id: folder, demo_youtube_destination: youtubeUrl.toString(),
        demo_assignment_status: "assigned", demo_assigned_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }).eq("user_id", teacherUserId);
      if (updateError) return json({ error: "Demo folder created but teacher assignment could not be saved. The folder was kept for recovery." }, 503);
      return json({ ok: true, teacher_clinic_id: identity.clinic_id, reference_id: profile.reference_id,
        demo_drive_folder_id: folder, demo_drive_folder_url: "https://drive.google.com/drive/folders/" + folder,
        youtube_destination: youtubeUrl.toString(), demo_assignment_status: "assigned" }, 201);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Teacher demo folder could not be created." }, 503);
    }
  }

  if (action === "upload_teacher_application_document") {
    const file = form.get("file");
    const documentType = String(form.get("document_type") ?? "supporting");
    if (!(file instanceof File)) return json({ error: "Choose a CV or supporting document." }, 400);
    const allowed = ["application/pdf","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","image/jpeg","image/png"];
    if (!allowed.includes(file.type) || file.size < 1 || file.size > 15 * 1024 * 1024) return json({ error: "Choose a PDF, DOC, DOCX, JPEG or PNG file up to 15 MB." }, 413);
    if (!["cv","supporting"].includes(documentType)) return json({ error: "Choose CV or supporting document." }, 400);
    const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
      .select("clinic_id").eq("user_id", user.id).maybeSingle();
    if (identityError || !identity?.clinic_id) return json({ error: "Your verified Clinic identity could not be found." }, 403);
    const { data: account, error: accountError } = await admin.from("mc_clinic_accounts")
      .select("account_role,account_status,full_name").eq("clinic_id", identity.clinic_id).maybeSingle();
    if (accountError || !account || account.account_role !== "teacher" || account.account_status !== "active") return json({ error: "An active teacher account is required." }, 403);
    const { data: profile, error: profileError } = await admin.from("mc_teacher_profiles")
      .select("reference_id,supporting_document_paths,application_checklist").eq("user_id", user.id).maybeSingle();
    if (profileError || !profile) return json({ error: "Save your teacher application profile before uploading documents." }, 409);
    try {
      const token = await driveToken(admin);
      let folder = await ensureDriveFolder(token, "Mathematics Clinic");
      folder = await ensureDriveFolder(token, "Teacher Applications", folder);
      folder = await ensureDriveFolder(token, identity.clinic_id, folder);
      folder = await ensureDriveFolder(token, documentType === "cv" ? "CV" : "Supporting Documents", folder);
      const extension = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase().replace(/[^a-z0-9]/g,"") : "file";
      const fileName = (profile.reference_id || identity.clinic_id) + "-" + documentType.toUpperCase() + "-" + Date.now() + "." + extension;
      const multipart = new FormData();
      multipart.append("metadata", new Blob([JSON.stringify({
        name: fileName, mimeType: file.type, parents: [folder],
        description: "Private Mathematics Clinic teacher application document. Access restricted to authorised Director review.",
      })], { type: "application/json" }));
      multipart.append("file", file, fileName);
      const uploaded = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size", {
        method: "POST", headers: { Authorization: "Bearer " + token }, body: multipart,
      });
      const saved = await uploaded.json().catch(() => ({})) as { id?: string; name?: string };
      if (!uploaded.ok || !saved.id) return json({ error: "Google Drive could not save this teacher document." }, 502);
      const { error: documentError } = await admin.from("mc_teacher_application_documents").insert({
        user_id: user.id, document_type: documentType, storage_path: saved.id,
        original_filename: file.name, review_status: "pending",
      });
      if (documentError) return json({ error: "The file reached Google Drive but its secure application record failed. The Drive file was retained; contact Customer Care before retrying." }, 503);
      const supporting = Array.isArray(profile.supporting_document_paths) ? profile.supporting_document_paths : [];
      const checklist = profile.application_checklist && typeof profile.application_checklist === "object" ? profile.application_checklist : {};
      const update = documentType === "cv"
        ? await admin.from("mc_teacher_profiles").update({ cv_document_path: saved.id, application_checklist: { ...checklist, cv_uploaded: true }, updated_at: new Date().toISOString() }).eq("user_id", user.id)
        : await admin.from("mc_teacher_profiles").update({ supporting_document_paths: [...supporting, saved.id], application_checklist: { ...checklist, documents_uploaded: true }, updated_at: new Date().toISOString() }).eq("user_id", user.id);
      if (update.error) return json({ error: "The document was uploaded but the profile link failed. The file remains in Drive for recovery." }, 503);
      return json({ ok: true, document_type: documentType, file_id: saved.id, file_name: saved.name ?? fileName });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Teacher document upload failed." }, 503);
    }
  }

  if (action === "retry_lesson_video_youtube_upload") {
    if (!staff) return json({error:"Only authorised Mathematics Clinic lesson administrators can retry lesson uploads."},403);
    const jobId=String(form.get("job_id")??"").trim();
    if(!jobId)return json({error:"A lesson upload job is required."},400);
    const {data:job,error:jobError}=await admin.from("mc_lesson_video_upload_jobs")
      .select("id,status,drive_file_id,storage_backend,user_id")
      .eq("id",jobId).maybeSingle();
    if(jobError)throw jobError;
    if(!job||job.storage_backend!=="google_drive"||!job.drive_file_id)return json({error:"The retained Google Drive lesson video is unavailable for retry."},404);
    if(!["failed","uploading"].includes(job.status))return json({error:"Only a failed or interrupted Drive-to-YouTube upload can be retried."},409);
    const {error:updateError}=await admin.from("mc_lesson_video_upload_jobs").update({
      status:"queued",retry_count:0,last_error:null,updated_at:new Date().toISOString()
    }).eq("id",jobId).eq("storage_backend","google_drive").not("drive_file_id","is",null);
    if(updateError)throw updateError;
    return json({ok:true,job_id:jobId,status:"queued"});
  }

  if (action === "list_lesson_live_backups") {
    if (!staff) return json({error:"Only authorised lesson administrators can view live backup uploads."},403);
    const {data,error}=await admin.from("mc_lesson_live_backups")
      .select("id,broadcast_id,file_name,mime_type,total_bytes,uploaded_bytes,status,last_error,target_kind,created_at,drive_file_id,verified_at,deleted_at,video_safety_status,video_safety_report_id,video_safety_scanned_at")
      .order("created_at",{ascending:false}).limit(50);
    if(error)throw error;
    return json({ok:true,backups:data??[]});
  }

  if (action === "start_lesson_live_backup") {
    if (!staff) return json({error:"Only authorised lesson administrators can save a live backup."},403);
    const targetKind=String(form.get("target_kind")??"lesson");
    const lessonUnitId=String(form.get("lesson_unit_id")??"").trim();
    const counselingTopicKeys=String(form.get("counseling_topic_keys")??"").split(",").map(x=>x.trim()).filter(Boolean);
    const broadcastId=String(form.get("broadcast_id")??"").trim();
    const fileName=String(form.get("file_name")??"live-backup.webm").trim().slice(0,255);
    const mimeType=String(form.get("mime_type")??"").toLowerCase();
    const totalBytes=Number(form.get("total_bytes"));
    if(!["lesson","counseling"].includes(targetKind)||((targetKind==="lesson")&&!lessonUnitId)||((targetKind==="counseling")&&!counselingTopicKeys.length)||!broadcastId||!["video/mp4","video/webm","video/quicktime"].includes(mimeType)||!Number.isSafeInteger(totalBytes)||totalBytes<1||totalBytes>256*1024*1024*1024)return json({error:"A lesson or Counseling target, live broadcast, supported local backup file and valid size are required."},400);
    const {data:live,error:liveError}=await admin.from("mc_youtube_live_sessions").select("lesson_unit_id,status,target_kind,counseling_topic_keys").eq("broadcast_id",broadcastId).maybeSingle();
    if(liveError||!live||live.target_kind!==targetKind||(targetKind==="lesson"&&live.lesson_unit_id!==lessonUnitId)||(targetKind==="counseling"&&counselingTopicKeys.some(key=>!(live.counseling_topic_keys??[]).includes(key))))return json({error:"The selected YouTube live session does not belong to this target."},404);
    const token=await driveToken(admin);
    const folder=await ensureDriveFolder(token,"Lesson Live Backups",DRIVE_ROOT_FOLDER_ID);
    const safeName=fileName.replace(/[^A-Za-z0-9._-]+/g,"_").slice(-160);
    const started=await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size",{
      method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json; charset=UTF-8","X-Upload-Content-Type":mimeType,"X-Upload-Content-Length":String(totalBytes)},
      body:JSON.stringify({name:"MC-LIVE-BACKUP-"+broadcastId+"-"+safeName,mimeType,parents:[folder],description:"Private local backup for Mathematics Clinic YouTube live session. Retain until the YouTube replay has been processed, verified and linked to its lesson."})
    });
    const uploadUrl=started.headers.get("Location");
    if(!started.ok||!uploadUrl)return json({error:"Google Drive could not start the live-backup upload."},502);
    const {data:backup,error:backupError}=await admin.from("mc_lesson_live_backups").insert({user_id:user.id,lesson_unit_id:targetKind==="lesson"?lessonUnitId:null,target_kind:targetKind,counseling_topic_keys:targetKind==="counseling"?counselingTopicKeys:[],broadcast_id:broadcastId,file_name:safeName,mime_type:mimeType,total_bytes:totalBytes,status:"staging"}).select("id").single();
    if(backupError||!backup)return json({error:"The private live-backup record could not be created."},503);
    const {error:sessionError}=await admin.from("mc_lesson_live_backup_sessions").insert({backup_id:backup.id,user_id:user.id,upload_url:uploadUrl});
    if(sessionError){await admin.from("mc_lesson_live_backups").delete().eq("id",backup.id);throw sessionError;}
    return json({ok:true,backup_id:backup.id,next_offset:0,chunk_size:4*1024*1024});
  }

  if (action === "upload_lesson_live_backup_chunk") {
    if (!staff) return json({error:"Only authorised lesson administrators can upload a live backup."},403);
    const backupId=String(form.get("backup_id")??"").trim();
    const offset=Number(form.get("offset"));
    const total=Number(form.get("total"));
    const file=form.get("file");
    if(!backupId||!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(total)||total<1||!(file instanceof File)||file.size<1||file.size>4*1024*1024)return json({error:"A valid live-backup chunk of up to 4 MB is required."},400);
    const {data:backup,error:backupError}=await admin.from("mc_lesson_live_backups").select("id,user_id,total_bytes,uploaded_bytes,mime_type,status").eq("id",backupId).eq("user_id",user.id).maybeSingle();
    if(backupError)throw backupError;
    if(!backup||backup.status!=="staging")return json({error:"This live-backup upload is not active."},404);
    const {data:session,error:sessionError}=await admin.from("mc_lesson_live_backup_sessions").select("upload_url").eq("backup_id",backupId).eq("user_id",user.id).maybeSingle();
    if(sessionError||!session?.upload_url)return json({error:"The private Drive backup session is unavailable."},409);
    if(offset!==Number(backup.uploaded_bytes)||total!==Number(backup.total_bytes))return json({error:"Live-backup offset mismatch. Resume from the saved offset.",next_offset:Number(backup.uploaded_bytes)},409);
    const end=offset+file.size-1;if(end>=total)return json({error:"Chunk exceeds the declared backup size."},400);
    const uploaded=await fetch(session.upload_url,{method:"PUT",headers:{"Content-Type":backup.mime_type,"Content-Range":"bytes "+offset+"-"+end+"/"+total},body:file});
    if(uploaded.status===308){
      const range=uploaded.headers.get("Range")||"";const match=range.match(/bytes=0-(\d+)/);const nextOffset=match?Number(match[1])+1:end+1;
      const {error:updateError}=await admin.from("mc_lesson_live_backups").update({uploaded_bytes:nextOffset}).eq("id",backupId).eq("status","staging").eq("uploaded_bytes",offset);
      if(updateError)throw updateError;return json({ok:true,completed:false,next_offset:nextOffset});
    }
    if(!uploaded.ok)return json({error:"Google Drive interrupted the live-backup transfer at byte "+offset+". Resume from the saved offset."},502);
    const saved=await uploaded.json().catch(()=>null) as {id?:string;name?:string;size?:string}|null;
    if(!saved?.id||Number(saved.size??total)!==total)return json({error:"Google Drive did not confirm the complete live backup. The local file is still required for retry."},502);
    const {error:completeError}=await admin.from("mc_lesson_live_backups").update({drive_file_id:saved.id,file_name:saved.name??backupId,uploaded_bytes:total,status:"stored",verified_at:new Date().toISOString()}).eq("id",backupId).eq("status","staging");
    if(completeError)throw completeError;
    await admin.from("mc_lesson_live_backup_sessions").delete().eq("backup_id",backupId).eq("user_id",user.id);
    return json({ok:true,completed:true,backup_id:backupId,drive_file_id:saved.id});
  }

  if(action==="scan_lesson_live_backup"){
    if(!staff)return json({error:"Only authorised lesson administrators can scan a live backup."},403);
    const backupId=String(form.get("backup_id")??"").trim();
    const {data:backup,error:backupError}=await admin.from("mc_lesson_live_backups").select("id,user_id,broadcast_id,drive_file_id,file_name,mime_type,total_bytes,status,target_kind,video_safety_status").eq("id",backupId).eq("user_id",user.id).maybeSingle();
    if(backupError||!backup||backup.status!=="stored"||!backup.drive_file_id)return json({error:"The complete private live backup could not be verified."},404);
    if(backup.video_safety_status==="blocked")return json({ok:true,flagged:true,video_safety_status:"blocked",report_id:null});
    if(backup.video_safety_status==="passed")return json({ok:true,flagged:false,video_safety_status:"passed"});
    await admin.from("mc_lesson_live_backups").update({video_safety_status:"scanning"}).eq("id",backup.id);
    try{
      const token=await driveToken(admin);
      const safety=await scanPrivateDriveVideo(admin,token,{fileId:backup.drive_file_id,mimeType:backup.mime_type,size:Number(backup.total_bytes),sourceId:backup.broadcast_id,ownerId:backup.user_id,title:backup.target_kind==="counseling"?"Mathematics Clinic Counseling live replay":"Mathematics Clinic lesson live replay",topic:backup.target_kind==="counseling"?"Counseling":"Lesson",sourceKind:backup.target_kind==="counseling"?"live_counseling":"live_lesson"});
      if(safety.flagged){
        await admin.from("mc_lesson_live_backups").update({video_safety_status:"blocked",video_safety_report_id:safety.reportId}).eq("id",backup.id);
        await notifyMediaAdmins("Live video backup blocked by AI safety review","A lesson or Counseling live backup was blocked before it could be linked inside Mathematics Clinic. Review the timestamped report in the Director video safety desk.","critical",backup.id);
        return json({ok:true,flagged:true,video_safety_status:"blocked",report_id:safety.reportId});
      }
      const {error:updateError}=await admin.from("mc_lesson_live_backups").update({video_safety_status:"passed",video_safety_scanned_at:new Date().toISOString()}).eq("id",backup.id);
      if(updateError)throw updateError;
      return json({ok:true,flagged:false,video_safety_status:"passed"});
    }catch(scanError){
      await admin.from("mc_lesson_live_backups").update({video_safety_status:"failed"}).eq("id",backup.id);
      return json({error:(scanError instanceof Error?scanError.message:"Live video safety scan failed.")+" The backup remains in Drive and cannot be linked or deleted."},503);
    }
  }

  if (action === "delete_lesson_live_backup") {
    if (!staff) return json({error:"Only authorised lesson administrators can clean up a live backup."},403);
    const broadcastId=String(form.get("broadcast_id")??"").trim();
    const {data:backup,error:backupError}=await admin.from("mc_lesson_live_backups").select("id,drive_file_id,status,lesson_unit_id,broadcast_id").eq("broadcast_id",broadcastId).maybeSingle();
    if(backupError)throw backupError;
    if(!backup||backup.status==="deleted")return json({ok:true,deleted:false});
    if(!backup.drive_file_id||backup.status!=="stored")return json({error:"The Google Drive live backup is not fully stored yet. Keep the local recording."},409);
    const {data:safetyGate}=await admin.from("mc_lesson_live_backups").select("video_safety_status").eq("id",backup.id).maybeSingle();
    if(safetyGate?.video_safety_status!=="passed")return json({error:"The live backup cannot be deleted until its complete AI safety scan passes and the replay is linked."},409);
    const {data:live}=await admin.from("mc_youtube_live_sessions").select("status,target_kind").eq("broadcast_id",broadcastId).maybeSingle();
    let replayLinked=false;
    if(live?.target_kind==="lesson"){const {data:unit}=await admin.from("mc_lesson_units").select("youtube_video_id").eq("id",backup.lesson_unit_id).maybeSingle();replayLinked=unit?.youtube_video_id===broadcastId;}
    else if(live?.target_kind==="counseling"){const {data:video}=await admin.from("mc_lesson_videos").select("id").eq("youtube_video_id",broadcastId).maybeSingle();replayLinked=!!video?.id;}
    if(live?.status!=="complete"||!replayLinked)return json({error:"The YouTube replay has not yet been verified and linked. The Drive backup will be retained."},409);
    const token=await driveToken(admin);
    const removed=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(backup.drive_file_id),{method:"DELETE",headers:{Authorization:"Bearer "+token}});
    if(!removed.ok&&removed.status!==404)return json({error:"The verified YouTube replay is linked, but Google Drive has not confirmed backup deletion. Retry cleanup later."},502);
    const {error:updateError}=await admin.from("mc_lesson_live_backups").update({status:"deleted",deleted_at:new Date().toISOString()}).eq("id",backup.id).eq("status","stored");
    if(updateError)throw updateError;
    return json({ok:true,deleted:true,broadcast_id:broadcastId});
  }

  if (action === "start_lesson_video_upload") {
    if (!staff) return json({error:"Only authorised Mathematics Clinic lesson administrators can upload lesson videos."},403);
    const targetKind=String(form.get("target_kind")??"lesson");
    const lessonUnitId=String(form.get("lesson_unit_id")??"").trim();
    const counselingTopicKeys=String(form.get("counseling_topic_keys")??"").split(",").map(x=>x.trim()).filter(Boolean);
    const counselingAudienceRoles=String(form.get("counseling_audience_roles")??"student,parent,teacher").split(",").map(x=>x.trim()).filter(x=>["all","student","parent","teacher"].includes(x));
    const title=String(form.get("title")??"").trim().slice(0,100);
    const caption=String(form.get("caption")??"").trim().slice(0,5000);
    const originalFileName=String(form.get("original_file_name")??"video").trim().slice(0,255);
    const mimeType=String(form.get("mime_type")??"").toLowerCase();
    const totalBytes=Number(form.get("total_bytes"));
    const scheduledAtText=String(form.get("scheduled_at")??"").trim();
    const scheduledAt=scheduledAtText?new Date(scheduledAtText):new Date();
    const tags=String(form.get("tags")??"Mathematics Clinic").split(",").map(x=>x.trim()).filter(Boolean).slice(0,30);
    if(!["lesson","counseling"].includes(targetKind)||((targetKind==="lesson")&&!lessonUnitId)||((targetKind==="counseling")&&(!counselingTopicKeys.length||!counselingAudienceRoles.length))||title.length<3||!["video/mp4","video/webm","video/quicktime"].includes(mimeType)||!Number.isSafeInteger(totalBytes)||totalBytes<1||totalBytes>256*1024*1024*1024||!Number.isFinite(scheduledAt.getTime()))
      return json({error:"Choose a lesson or Counseling topic, title, supported video file, size and valid upload time."},400);
    if(targetKind==="lesson"){
      const {data:unit,error:unitError}=await admin.from("mc_lesson_units").select("id,youtube_video_id").eq("id",lessonUnitId).maybeSingle();
      if(unitError)throw unitError;if(!unit)return json({error:"The selected lesson unit does not exist."},404);
      if(unit.youtube_video_id)return json({error:"This lesson already has a YouTube video. Select an empty lesson unit."},409);
    }else{
      const {data:categories,error:categoryError}=await admin.from("mc_counseling_categories").select("category_key").in("category_key",counselingTopicKeys).eq("active",true);
      if(categoryError)throw categoryError;if((categories??[]).length!==new Set(counselingTopicKeys).size)return json({error:"One or more selected Counseling categories are unavailable."},409);
    }
    const token=await driveToken(admin);
    const folder=await ensureDriveFolder(token,targetKind==="counseling"?"Counseling Videos":"Lesson Videos",DRIVE_ROOT_FOLDER_ID);
    const safeTitle=title.replace(/[^A-Za-z0-9_-]+/g,"_").slice(0,70);
    const fileName=(targetKind==="counseling"?"MC-COUNSELING-":"MC-LESSON-")+safeTitle+"-"+new Date().toISOString().replace(/[:.]/g,"-")+(mimeType==="video/mp4"?".mp4":mimeType==="video/quicktime"?".mov":".webm");
    const started=await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size",{
      method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json; charset=UTF-8","X-Upload-Content-Type":mimeType,"X-Upload-Content-Length":String(totalBytes)},
      body:JSON.stringify({name:fileName,mimeType,parents:[folder],description:targetKind==="counseling"?"Temporary private Mathematics Clinic Counseling video staging. Deleted only after verified YouTube upload and category linking.":"Temporary Mathematics Clinic lesson video staging. This file is deleted only after verified YouTube upload and lesson linking."})
    });
    const uploadUrl=started.headers.get("Location");
    if(!started.ok||!uploadUrl)return json({error:"Google Drive could not start the resumable lesson-video upload."},502);
    const {data:job,error:jobError}=await admin.from("mc_lesson_video_upload_jobs").insert({
      user_id:user.id,lesson_unit_id:targetKind==="lesson"?lessonUnitId:null,target_kind:targetKind,counseling_topic_keys:targetKind==="counseling"?counselingTopicKeys:[],counseling_audience_roles:targetKind==="counseling"?counselingAudienceRoles:[],source_path:null,storage_backend:"google_drive",drive_uploaded_bytes:0,drive_file_name:fileName,original_file_name:originalFileName,title,caption,tags,audience_roles:["student","parent","teacher"],
      academic_levels:[1,2,3],content_kind:"lesson",scheduled_at:scheduledAt.toISOString(),status:"staging",
      total_bytes:totalBytes,uploaded_bytes:0,progress_percent:0,mime_type:mimeType
    }).select("id,drive_uploaded_bytes,drive_file_name").single();
    if(jobError)throw jobError;
    const {error:sessionError}=await admin.from("mc_lesson_video_drive_sessions").insert({job_id:job.id,user_id:user.id,upload_url:uploadUrl});
    if(sessionError){
      await admin.from("mc_lesson_video_upload_jobs").delete().eq("id",job.id).eq("user_id",user.id);
      throw sessionError;
    }
    return json({ok:true,job_id:job.id,file_name:job.drive_file_name,next_offset:0,chunk_size:4*1024*1024});
  }

  if (action === "upload_lesson_video_chunk") {
    if (!staff) return json({error:"Only authorised Mathematics Clinic lesson administrators can upload lesson videos."},403);
    const jobId=String(form.get("job_id")??"").trim();
    const offset=Number(form.get("offset"));
    const total=Number(form.get("total"));
    const file=form.get("file");
    if(!jobId||!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(total)||total<1||!(file instanceof File)||file.size<1||file.size>4*1024*1024)
      return json({error:"A valid lesson-video upload chunk of up to 8 MB is required."},400);
    const {data:job,error:jobError}=await admin.from("mc_lesson_video_upload_jobs")
      .select("id,user_id,drive_uploaded_bytes,total_bytes,mime_type,status")
      .eq("id",jobId).eq("user_id",user.id).maybeSingle();
    if(jobError)throw jobError;
    if(!job||job.status!=="staging")return json({error:"This Drive staging upload is not active."},404);
    const {data:session,error:sessionError}=await admin.from("mc_lesson_video_drive_sessions").select("upload_url").eq("job_id",jobId).eq("user_id",user.id).maybeSingle();
    if(sessionError||!session?.upload_url)return json({error:"The private Drive upload session is unavailable. Contact an administrator to resume safely."},409);
    if(offset!==Number(job.drive_uploaded_bytes)||total!==Number(job.total_bytes))return json({error:"Upload offset mismatch. Resume from the saved offset.",next_offset:Number(job.drive_uploaded_bytes)},409);
    const end=offset+file.size-1;
    if(end>=total)return json({error:"Chunk exceeds the declared video size."},400);
    const uploaded=await fetch(session.upload_url,{method:"PUT",headers:{"Content-Type":job.mime_type,"Content-Range":"bytes "+offset+"-"+end+"/"+total},body:file});
    if(uploaded.status===308){
      const range=uploaded.headers.get("Range")||"";
      const match=range.match(/bytes=0-(\d+)/);
      const nextOffset=match?Number(match[1])+1:end+1;
      const {error:updateError}=await admin.from("mc_lesson_video_upload_jobs").update({drive_uploaded_bytes:nextOffset,updated_at:new Date().toISOString()}).eq("id",jobId).eq("status","staging").eq("drive_uploaded_bytes",offset);
      if(updateError)throw updateError;
      return json({ok:true,completed:false,next_offset:nextOffset});
    }
    if(!uploaded.ok)return json({error:"Google Drive interrupted the lesson-video transfer at byte "+offset+". The saved upload can be resumed."},502);
    const saved=await uploaded.json().catch(()=>null) as {id?:string;name?:string;size?:string}|null;
    if(!saved?.id||Number(saved.size??total)!==total)return json({error:"Google Drive did not confirm the complete lesson video. The temporary upload has been retained."},502);
    const {error:completeError}=await admin.from("mc_lesson_video_upload_jobs").update({
      drive_file_id:saved.id,drive_file_name:saved.name??job.drive_file_name,
      drive_uploaded_bytes:total,storage_backend:"google_drive",status:"queued",updated_at:new Date().toISOString()
    }).eq("id",jobId).eq("status","staging");
    if(completeError)throw completeError;
    await admin.from("mc_lesson_video_drive_sessions").delete().eq("job_id",jobId).eq("user_id",user.id);
    return json({ok:true,completed:true,job_id:jobId,drive_file_id:saved.id,file_name:saved.name??null,next_step:"scheduled_youtube_upload"});
  }

  if (action === "start_tutorial_recording_upload") {
    const sessionId = String(form.get("session_id") ?? "").trim();
    const mimeType = String(form.get("mime_type") ?? "video/webm").toLowerCase();
    if (!sessionId || !["video/webm","video/mp4"].includes(mimeType)) return json({ error: "A valid tutorial session and WebM/MP4 recording are required." }, 400);
    const { data: session, error: sessionError } = await admin.from("mc_teacher_tutorial_sessions")
      .select("id,teacher_user_id,teacher_clinic_id,title,starts_at,payment_status,session_status")
      .eq("id", sessionId).maybeSingle();
    if (sessionError) throw sessionError;
    if (!session || session.teacher_user_id !== user.id) return json({ error: "Only the teacher who owns this class can start its recording." }, 403);
    if (session.payment_status !== "paid" || !["live","scheduled"].includes(session.session_status)) return json({ error: "Only an active, paid tutorial can be recorded." }, 409);
    const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
      .select("clinic_id").eq("user_id", user.id).maybeSingle();
    if (identityError || !identity?.clinic_id || identity.clinic_id !== session.teacher_clinic_id) return json({ error: "Teacher identity could not be verified." }, 403);
    const { data: account, error: accountError } = await admin.from("mc_clinic_accounts")
      .select("profile_photo_drive_id,account_role,account_status").eq("clinic_id", identity.clinic_id).maybeSingle();
    if (accountError || account?.account_role !== "teacher" || account.account_status !== "active" || !account.profile_photo_drive_id) return json({ error: "An active teacher account with a profile photo is required to record this class." }, 403);
    const now = new Date();
    const stamp = now.toISOString().replace(/[:.]/g,"-");
    const safeTitle = String(session.title ?? "Tutorial").replace(/[^A-Za-z0-9_-]+/g,"_").slice(0,64);
    const fileName = "MC-TUTORIAL-" + identity.clinic_id + "-" + safeTitle + "-" + stamp + (mimeType === "video/mp4" ? ".mp4" : ".webm");
    const token = await driveToken(admin);
    let folder = await ensureDriveFolder(token,"Teacher Tutorials",DRIVE_ROOT_FOLDER_ID);
    folder = await ensureDriveFolder(token,identity.clinic_id,folder);
    folder = await ensureDriveFolder(token,String(now.getUTCFullYear()),folder);
    folder = await ensureDriveFolder(token,String(now.getUTCMonth()+1).padStart(2,"0"),folder);
    const started = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size,webViewLink",{
      method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json; charset=UTF-8","X-Upload-Content-Type":mimeType},
      body:JSON.stringify({name:fileName,mimeType,parents:[folder],description:"Mathematics Clinic third-party teacher tutorial recording. Teacher: "+identity.clinic_id+". Session: "+sessionId+". Stored privately in the Mathematics Clinic Google Drive."})
    });
    const uploadUrl = started.headers.get("Location");
    if (!started.ok || !uploadUrl) return json({error:"Google Drive could not create a resumable tutorial recording upload."},502);
    const {data:upload,error:saveError}=await admin.from("mc_teacher_tutorial_recording_uploads").upsert({
      session_id:sessionId,teacher_user_id:user.id,upload_url:uploadUrl,file_name:fileName,mime_type:mimeType,
      uploaded_bytes:0,file_size_bytes:null,drive_file_id:null,status:"uploading",updated_at:new Date().toISOString()
    },{onConflict:"session_id"}).select("id").single();
    if(saveError)throw saveError;
    const {error:sessionUpdateError}=await admin.from("mc_teacher_tutorial_sessions").update({recording_status:"recording",updated_at:new Date().toISOString()}).eq("id",sessionId);
    if(sessionUpdateError)throw sessionUpdateError;
    return json({ok:true,upload_id:upload.id,file_name:fileName,chunk_size:8*1024*1024});
  }

  if (action === "upload_tutorial_recording_chunk") {
    const uploadId=String(form.get("upload_id")??"").trim();
    const sessionId=String(form.get("session_id")??"").trim();
    const offset=Number(form.get("offset"));
    const totalText=String(form.get("total")??"*").trim();
    const file=form.get("file");
    if(!uploadId||!sessionId||!Number.isSafeInteger(offset)||offset<0||!(file instanceof File)||file.size<1||file.size>8*1024*1024)
      return json({error:"A valid recording chunk of up to 8 MB is required."},400);
    const {data:upload,error:uploadError}=await admin.from("mc_teacher_tutorial_recording_uploads")
      .select("id,session_id,teacher_user_id,upload_url,file_name,mime_type,uploaded_bytes,status")
      .eq("id",uploadId).eq("session_id",sessionId).eq("teacher_user_id",user.id).maybeSingle();
    if(uploadError)throw uploadError;
    if(!upload||upload.status!=="uploading")return json({error:"This recording upload is not active."},404);
    if(offset!==Number(upload.uploaded_bytes))return json({error:"Recording upload offset mismatch. Refresh the upload before retrying.",next_offset:Number(upload.uploaded_bytes)},409);
    if(file.type&&file.type.split(";")[0]!==upload.mime_type)return json({error:"Recording chunk type does not match the original upload."},400);
    const end=offset+file.size-1;
    const total=totalText==="*"?"*":String(Number(totalText));
    if(total!=="*"&&(!Number.isSafeInteger(Number(total))||Number(total)<=end))return json({error:"Invalid final recording size."},400);
    const uploaded=await fetch(upload.upload_url,{method:"PUT",headers:{"Content-Type":upload.mime_type,"Content-Range":"bytes "+offset+"-"+end+"/"+total},body:file});
    if(uploaded.status===308){
      const nextOffset=end+1;
      const {error:updateError}=await admin.from("mc_teacher_tutorial_recording_uploads").update({uploaded_bytes:nextOffset,updated_at:new Date().toISOString()}).eq("id",uploadId).eq("uploaded_bytes",offset);
      if(updateError)throw updateError;
      return json({ok:true,completed:false,next_offset:nextOffset});
    }
    if(!uploaded.ok)return json({error:"Google Drive did not accept recording bytes "+offset+"–"+end+". The upload can be retried."},502);
    const saved=await uploaded.json().catch(()=>null) as {id?:string;name?:string;mimeType?:string;size?:string;webViewLink?:string}|null;
    if(!saved?.id)return json({error:"Google Drive did not confirm the final recording file."},502);
    const fileSize=Number(saved.size??(total==="*"?end+1:Number(total)));
    const token=await driveToken(admin);
    const {data:sessionForScan,error:sessionScanError}=await admin.from("mc_teacher_tutorial_sessions").select("title,topic").eq("id",sessionId).eq("teacher_user_id",user.id).maybeSingle();
    if(sessionScanError||!sessionForScan)throw new Error("The tutorial session could not be verified for its safety review.");
    await admin.from("mc_teacher_tutorial_recording_uploads").update({video_safety_status:"scanning",uploaded_bytes:fileSize,file_size_bytes:fileSize,drive_file_id:saved.id,updated_at:new Date().toISOString()}).eq("id",uploadId).eq("status","uploading");
    let safety:{flagged:boolean;reportId:string|null};
    try{
      safety=await scanPrivateDriveVideo(admin,token,{fileId:saved.id,mimeType:upload.mime_type,size:fileSize,sourceId:sessionId,ownerId:user.id,title:String(sessionForScan.title||"Teacher tutorial"),topic:String(sessionForScan.topic||""),sourceKind:"recorded_tutorial"});
    }catch(scanError){
      const message=scanError instanceof Error?scanError.message:"Tutorial safety scan failed.";
      await admin.from("mc_teacher_tutorial_recording_uploads").update({status:"failed",video_safety_status:"failed",updated_at:new Date().toISOString()}).eq("id",uploadId);
      await admin.from("mc_teacher_tutorial_sessions").update({recording_status:"failed",session_status:"completed",live_ended_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",sessionId).eq("teacher_user_id",user.id);
      return json({error:message+" The recording remains private in Google Drive and is not available to students."},503);
    }
    if(safety.flagged){
      await admin.from("mc_teacher_tutorial_recording_uploads").update({status:"failed",video_safety_status:"blocked",video_safety_report_id:safety.reportId,updated_at:new Date().toISOString()}).eq("id",uploadId);
      await admin.from("mc_teacher_tutorial_sessions").update({recording_status:"failed",session_status:"completed",live_ended_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",sessionId).eq("teacher_user_id",user.id);
      return json({error:"AI safety review detected a potential concern. The recording has been kept private and the Global Director has been notified. It will not be published until reviewed."},409);
    }
    const {error:safetyPassedError}=await admin.from("mc_teacher_tutorial_recording_uploads").update({video_safety_status:"passed",video_safety_scanned_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",uploadId);
    if(safetyPassedError)throw new Error("The recording passed scanning but its safety clearance could not be saved. It remains private.");
    const permission=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(saved.id)+"/permissions",{
      method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      body:JSON.stringify({type:"anyone",role:"reader"})
    });
    if(!permission.ok)return json({error:"The recording passed safety review and reached Google Drive, but public class-link viewing permission could not be enabled. The file has been kept safely."},502);
    const {error:completeError}=await admin.from("mc_teacher_tutorial_recording_uploads").update({
      uploaded_bytes:fileSize,file_size_bytes:fileSize,drive_file_id:saved.id,status:"stored",updated_at:new Date().toISOString()
    }).eq("id",uploadId).eq("status","uploading");
    if(completeError)throw completeError;
    const {error:sessionError}=await admin.from("mc_teacher_tutorial_sessions").update({
      recording_drive_file_id:saved.id,recording_status:"stored",session_status:"completed",live_ended_at:new Date().toISOString(),updated_at:new Date().toISOString()
    }).eq("id",sessionId).eq("teacher_user_id",user.id);
    if(sessionError)throw sessionError;
    return json({ok:true,completed:true,drive_file_id:saved.id,file_name:saved.name??upload.file_name,web_view_link:saved.webViewLink??null,size_bytes:fileSize});
  }

  if (action === "check_public_tutorial_recording") {
    const slug=String(form.get("public_link_slug")??"").trim();
    if(!/^[A-Za-z0-9_-]{20,80}$/.test(slug))return json({error:"Invalid public tutorial link."},400);
    const {data:session,error:sessionError}=await admin.from("mc_teacher_tutorial_sessions")
      .select("id,recording_drive_file_id,recording_status,session_status,payment_status,access_mode")
      .eq("public_link_slug",slug).eq("access_mode","public").maybeSingle();
    if(sessionError)throw sessionError;
    if(!session||session.payment_status!=="paid"||!session.recording_drive_file_id||!["stored","published"].includes(session.recording_status))
      return json({ok:true,available:false});
    const token=await driveToken(admin);
    const check=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(session.recording_drive_file_id)+"?fields=id,trashed,mimeType",{
      headers:{Authorization:"Bearer "+token}
    });
    if(check.status===404)return json({ok:true,available:false});
    if(!check.ok)return json({error:"Google Drive recording availability could not be verified."},503);
    const file=await check.json().catch(()=>null);
    return json({ok:true,available:Boolean(file?.id&&file?.trashed!==true&&String(file?.mimeType??"").startsWith("video/"))});
  }

  if (action === "get_public_teacher_photo") {
    const slug = String(body.public_link_slug ?? "").trim();
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(slug)) return json({ error: "This public class link is invalid." }, 400);
    const { data: session, error: sessionError } = await admin.from("mc_teacher_tutorial_sessions")
      .select("teacher_clinic_id,access_mode,payment_status").eq("public_link_slug", slug).maybeSingle();
    if (sessionError || !session || session.access_mode !== "public" || session.payment_status !== "paid") {
      return json({ error: "Public class teacher profile is unavailable." }, 404);
    }
    const { data: teacher, error: teacherError } = await admin.from("mc_clinic_accounts")
      .select("profile_photo_drive_id,account_role,account_status").eq("clinic_id", session.teacher_clinic_id).maybeSingle();
    if (teacherError || !teacher || teacher.account_role !== "teacher" || teacher.account_status !== "active" || !teacher.profile_photo_drive_id) {
      return json({ error: "This teacher has not uploaded a profile picture." }, 404);
    }
    try {
      const token = await driveToken(admin);
      const imageResponse = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(teacher.profile_photo_drive_id) + "?alt=media", {
        headers: { Authorization: "Bearer " + token },
      });
      if (!imageResponse.ok || !imageResponse.body) return json({ error: "The teacher profile picture could not be retrieved." }, 404);
      return new Response(imageResponse.body, {
        headers: { ...corsHeaders, "Content-Type": imageResponse.headers.get("Content-Type") ?? "image/jpeg",
          "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" },
      });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Teacher profile picture retrieval failed." }, 503);
    }
  }

  if (action === "get_profile_photo") {
    const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
      .select("clinic_id").eq("user_id", user.id).maybeSingle();
    if (identityError || !identity?.clinic_id) return json({ error: "Your verified Clinic account could not be found." }, 403);
    const requestedClinicId = String(form.get("clinic_id") ?? "").trim();
    const targetClinicId = requestedClinicId || identity.clinic_id;
    if (requestedClinicId && requestedClinicId !== identity.clinic_id) {
      const globalDirector = (roles ?? []).some((role: {role:string;branch_id?:string|null}) => role.role === "director" && role.branch_id == null);
      if (!globalDirector) return json({ error: "Only the Global Director can view another member's profile picture." }, 403);
    }
    const { data: account, error: accountError } = await admin.from("mc_clinic_accounts")
      .select("account_role,account_status,profile_photo_drive_id").eq("clinic_id", targetClinicId).maybeSingle();
    if (accountError || !account || account.account_status !== "active") return json({ error: "The active Clinic profile could not be verified." }, 403);
    if (requestedClinicId && !["student","parent","teacher"].includes(String(account.account_role))) {
      return json({ error: "The Director photo viewer is limited to student, parent and teacher profiles." }, 403);
    }
    if (!account.profile_photo_drive_id) return json({ error: "No profile picture has been saved." }, 404);
    try {
      const token = await driveToken(admin);
      const imageResponse = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(account.profile_photo_drive_id)}?alt=media`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!imageResponse.ok || !imageResponse.body) return json({ error: "The profile picture could not be retrieved from Google Drive." }, 502);
      return new Response(imageResponse.body, {
        headers: {
          ...corsHeaders, "Content-Type": imageResponse.headers.get("Content-Type") ?? "image/jpeg",
          "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
        },
      });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Google Drive profile-photo retrieval failed." }, 503);
    }
  }

  if (action === "archive_question_scan") {
    const globalStaff = (roles ?? []).some((r: {role:string;branch_id?:string|null}) =>
      ["director","admin","lead"].includes(r.role) && r.branch_id == null);
    if (!globalStaff) return json({ error: "Only globally authorised Question Bank staff can archive original scan pages." }, 403);
    const file = form.get("file");
    const batchId = String(form.get("scan_batch_id") ?? "").trim();
    if (!(file instanceof File)) return json({ error: "Choose the original page image first." }, 400);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(batchId)) {
      return json({ error: "The scan batch reference is invalid." }, 400);
    }
    const allowed = ["image/jpeg","image/png","image/webp"];
    if (!allowed.includes(file.type) || file.size < 1 || file.size > 20 * 1024 * 1024) {
      return json({ error: "Original scan must be a JPEG, PNG or WebP image under 20 MB." }, 413);
    }
    let relatedIds: string[] = [];
    try {
      const parsed = JSON.parse(String(form.get("question_ids") ?? "[]"));
      if (!Array.isArray(parsed) || parsed.length > 100 || parsed.some((x) => typeof x !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x))) {
        return json({ error: "The related question references are invalid." }, 400);
      }
      relatedIds = [...new Set(parsed)];
    } catch { return json({ error: "The related question references are invalid." }, 400); }
    const { data: prior } = await admin.from("mc_question_scan_assets")
      .select("id,file_name,mime_type,size_bytes,drive_file_id,related_question_ids")
      .eq("owner_user_id", user.id).eq("scan_batch_id", batchId).maybeSingle();
    if (prior) return json({ asset: prior, already_archived: true });
    const token = await driveToken(admin);
    const now = new Date();
    const year = String(now.getUTCFullYear());
    const month = String(now.getUTCMonth() + 1).padStart(2, "0");
    let folder = await ensureDriveFolder(token, "Mathematics Clinic");
    folder = await ensureDriveFolder(token, "Question Bank", folder);
    folder = await ensureDriveFolder(token, "Original Scans", folder);
    folder = await ensureDriveFolder(token, year, folder);
    folder = await ensureDriveFolder(token, month, folder);
    const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const date = now.toISOString().replace(/[-:]/g, "").replace(/\\.\\d{3}Z$/, "Z");
    const fileName = `MC-QB-SCAN-${date}-${batchId.slice(0,8)}.${extension}`;
    const multipart = new FormData();
    multipart.append("metadata", new Blob([JSON.stringify({
      name: fileName, mimeType: file.type, parents: [folder],
      description: "Original Mathematics Clinic Question Bank page scan. Generated and filed automatically by the app.",
    })], { type: "application/json" }));
    multipart.append("file", file, fileName);
    const uploaded = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size", {
      method: "POST", headers: { Authorization: `Bearer ${token}` }, body: multipart,
    });
    const driveFile = await uploaded.json().catch(() => ({})) as {id?:string;name?:string;mimeType?:string;size?:string};
    if (!uploaded.ok || !driveFile.id) return json({ error: "Google Drive could not store the original scan page." }, 502);
    const { data: asset, error: saveError } = await admin.from("mc_question_scan_assets").insert({
      owner_user_id: user.id, scan_batch_id: batchId, drive_file_id: driveFile.id,
      file_name: driveFile.name ?? fileName, mime_type: driveFile.mimeType ?? file.type,
      size_bytes: Number(driveFile.size ?? file.size), related_question_ids: relatedIds,
    }).select("id,file_name,mime_type,size_bytes,drive_file_id,related_question_ids").single();
    if (saveError) {
      return json({ error: "The image reached Google Drive but its secure archive record failed. The original Drive file was kept; contact an administrator to recover it before retrying." }, 500);
    }
    return json({ asset, already_archived: false }, 201);
  }

  if (action === "register_lesson_voice_asset") {
    if(!staff)return json({error:"Only authorised lesson administrators can attach voice notes to lessons."},403);
    const lessonUnitId=String(form.get("lesson_unit_id")??"").trim();
    const driveFileId=String(form.get("drive_file_id")??"").trim();
    const {data:voice,error:voiceError}=await admin.from("mc_chat_voice_drive_assets").select("drive_file_id,file_name,mime_type,size_bytes,owner_user_id").eq("drive_file_id",driveFileId).maybeSingle();
    if(voiceError||!voice||voice.owner_user_id!==user.id)return json({error:"The private Google Drive voice note could not be verified as your upload."},404);
    const {data:unit,error:unitError}=await admin.from("mc_lesson_units").select("id").eq("id",lessonUnitId).maybeSingle();
    if(unitError||!unit)return json({error:"The target lesson unit could not be found."},404);
    const {data:asset,error:saveError}=await admin.from("mc_lesson_unit_voice_assets").upsert({owner_user_id:user.id,lesson_unit_id:lessonUnitId,drive_file_id:voice.drive_file_id,file_name:voice.file_name,mime_type:voice.mime_type,size_bytes:voice.size_bytes},{onConflict:"drive_file_id"}).select("id,drive_file_id,file_name,mime_type,size_bytes").single();
    if(saveError||!asset)return json({error:"The voice note reached Google Drive but its lesson attachment record could not be saved."},503);
    return json({asset});
  }

  if (action === "get_lesson_voice_asset") {
    if(!staff)return json({error:"Only authorised lesson administrators can retrieve lesson voice notes."},403);
    const assetId=String(form.get("asset_id")??"").trim();
    const {data:asset,error:assetError}=await admin.from("mc_lesson_unit_voice_assets").select("drive_file_id,mime_type,lesson_unit_id").eq("id",assetId).maybeSingle();
    if(assetError||!asset)return json({error:"The lesson voice note could not be found."},404);
    const token=await driveToken(admin);
    const response=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(asset.drive_file_id)+"?alt=media",{headers:{Authorization:"Bearer "+token}});
    if(!response.ok||!response.body)return json({error:"Google Drive could not retrieve the lesson voice note."},502);
    return new Response(response.body,{headers:{...corsHeaders,"Content-Type":asset.mime_type||"audio/webm","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
  }

  if (action === "upload_chat_voice") {
    const file = form.get("file");
    if (!(file instanceof File)) return json({ error: "A voice-note file is required." }, 400);
    const audioMime = file.type.toLowerCase().split(";")[0] ?? "";
    const allowed = ["audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg", "audio/wav", "audio/x-wav"];
    if (!allowed.includes(audioMime) || file.size < 1) {
      return json({ error: "Voice notes must be a supported, non-empty audio file." }, 400);
    }
    const { data: identity } = await admin.from("mc_clinic_auth_identities")
      .select("clinic_id").eq("user_id", user.id).maybeSingle();
    if (!identity?.clinic_id) return json({ error: "Your verified Clinic account could not be found." }, 403);
    const { data: account } = await admin.from("mc_clinic_accounts")
      .select("full_name,account_role,account_status").eq("clinic_id", identity.clinic_id).maybeSingle();
    if (!account || account.account_status !== "active") return json({ error: "Your active Clinic account could not be verified." }, 403);
    const accountRole = String(account.account_role ?? "").toLowerCase();
    const folderName = ["director", "admin", "lead", "lead_admin", "manager"].includes(accountRole)
      ? "Admin Voice Notes"
      : accountRole === "teacher" ? "Teacher Voice Notes"
      : accountRole === "parent" ? "Parent Voice Notes"
      : accountRole === "student" ? "Student Voice Notes" : "";
    if (!folderName) return json({ error: "This account role is not enabled for chat voice notes." }, 403);
    try {
      const token = await driveToken(admin);
      const now = new Date();
      const year = String(now.getUTCFullYear());
      const month = String(now.getUTCMonth() + 1).padStart(2, "0");
      let folder = DRIVE_ROOT_FOLDER_ID;
      folder = await ensureDriveFolder(token, "Mathematics Clinic Voice Notes", folder);
      folder = await ensureDriveFolder(token, folderName, folder);
      folder = await ensureDriveFolder(token, year, folder);
      folder = await ensureDriveFolder(token, month, folder);
      const extension = audioMime === "audio/mp4" ? "m4a" : audioMime === "audio/ogg" ? "ogg"
        : audioMime === "audio/mpeg" ? "mp3" : audioMime.includes("wav") ? "wav" : "webm";
      const stamp = now.toISOString().replace(/[:.]/g, "-");
      const safeName = String(account.full_name ?? "Member").replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 48);
      const fileName = "MC-VOICE-" + safeName + "-" + identity.clinic_id + "-" + stamp + "." + extension;
      const metadata = {
        name: fileName, mimeType: file.type, parents: [folder],
        description: "Private Mathematics Clinic chat voice note. Access is mediated by the app.",
      };
      const session = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Type": file.type,
          "X-Upload-Content-Length": String(file.size),
        },
        body: JSON.stringify(metadata),
      });
      const sessionUrl = session.headers.get("Location");
      if (!session.ok || !sessionUrl) return json({ error: "Google Drive could not start a resumable voice-note upload." }, 502);
      const chunkSize = 8 * 1024 * 1024;
      let offset = 0;
      let saved: { id?: string; name?: string; mimeType?: string; size?: string } | null = null;
      while (offset < file.size) {
        const end = Math.min(offset + chunkSize, file.size);
        const chunk = file.slice(offset, end);
        const uploaded = await fetch(sessionUrl, {
          method: "PUT",
          headers: {
            "Content-Type": file.type,
            "Content-Length": String(chunk.size),
            "Content-Range": "bytes " + offset + "-" + (end - 1) + "/" + file.size,
          },
          body: chunk,
        });
        if (uploaded.status === 308) {
          offset = end;
          continue;
        }
        if (!uploaded.ok) return json({ error: "Google Drive interrupted the resumable voice-note upload at byte " + offset + ". Retry the upload; the unfinished recording remains on this phone." }, 502);
        saved = await uploaded.json().catch(() => null) as { id?: string; name?: string; mimeType?: string; size?: string } | null;
        if (!saved?.id) return json({ error: "Google Drive did not confirm the completed voice-note upload." }, 502);
        offset = end;
      }
      if (!saved?.id) return json({ error: "Google Drive did not complete the resumable voice-note upload." }, 502);
      const { data: asset, error: saveError } = await admin.from("mc_chat_voice_drive_assets").insert({
        owner_user_id: user.id, clinic_id: identity.clinic_id, account_role: accountRole,
        drive_file_id: saved.id, file_name: saved.name ?? fileName,
        mime_type: saved.mimeType ?? audioMime, size_bytes: Number(saved.size ?? file.size),
      }).select("drive_file_id,file_name,mime_type,size_bytes").single();
      if (saveError) {
        return json({ error: "The voice note reached Drive but its secure app record could not be saved. The original file was kept; contact an administrator to recover it before retrying." }, 500);
      }
      return json({ voice: asset }, 201);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Google Drive voice-note upload failed." }, 503);
    }
  }

  if (action === "get_chat_voice") {
    const roomId = String(form.get("room_id") ?? "").trim();
    const voicePath = String(form.get("voice_path") ?? "").trim();
    const driveFileId = voicePath.split("/").at(-1)?.replace(/^drive:/, "") ?? "";
    if (!roomId || !voicePath.startsWith(roomId + "/") || !driveFileId) return json({ error: "Invalid voice-note reference." }, 400);
    const { data: member } = await admin.from("mc_conversation_members")
      .select("conversation_id").eq("conversation_id", roomId).eq("user_id", user.id).maybeSingle();
    const { data: message } = member ? await admin.from("mc_messages")
      .select("id,voice_path,archived_at,sender_user_id").eq("room_id", roomId).eq("voice_path", voicePath).maybeSingle() : { data: null };
    if (member && (!message || message.archived_at)) return json({ error: "This voice note is no longer available." }, 404);
    let careAllowed = false;
    if (!member) {
      const { data: care } = await admin.from("mc_counseling_requests")
        .select("id,user_id,voice_path,staff_voice_path").eq("id", roomId).maybeSingle();
      careAllowed = Boolean(care && (care.voice_path === voicePath || care.staff_voice_path === voicePath)
        && (care.user_id === user.id || staff));
      if (!careAllowed) return json({ error: "You are not allowed to listen to this Customer Care voice note." }, 403);
    }
    const { data: asset } = await admin.from("mc_chat_voice_drive_assets")
      .select("drive_file_id,file_name,mime_type,owner_user_id").eq("drive_file_id", driveFileId).is("deleted_at", null).maybeSingle();
    if (!asset || asset.owner_user_id !== voicePath.split("/")[1]
      || (message && message.sender_user_id !== asset.owner_user_id)) return json({ error: "Voice note not found in Drive." }, 404);
    const token = await driveToken(admin);
    const response = await fetch("https://www.googleapis.com/drive/v3/files/" + asset.drive_file_id + "?alt=media", {
      headers: { Authorization: "Bearer " + token },
    });
    if (!response.ok || !response.body) return json({ error: "Could not retrieve the voice note from Google Drive." }, 502);
    return new Response(response.body, {
      headers: { ...corsHeaders, "Content-Type": asset.mime_type, "Content-Disposition": "inline; filename*=UTF-8''" + encodeURIComponent(asset.file_name), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  }

  if (action === "delete_care_request") {
    const requestId = String(form.get("request_id") ?? "").trim();
    if (!requestId) return json({ error: "A Customer Care message ID is required." }, 400);
    const { data: request } = await admin.from("mc_counseling_requests")
      .select("id,user_id,voice_path,staff_voice_path").eq("id", requestId).maybeSingle();
    if (!request) return json({ error: "Customer Care message not found." }, 404);
    if (request.user_id !== user.id && !staff) return json({ error: "Only the sender or authorised staff can delete this message." }, 403);
    const paths = [request.voice_path, request.staff_voice_path].filter((path): path is string => Boolean(path));
    // Preflight every user-owned Drive voice note before deleting any part of the request.
    for (const path of paths) {
      const driveFileId = path.split("/").at(-1)?.replace(/^drive:/, "") ?? "";
      if (!path.includes("/drive:") || !driveFileId) {
        return json({ error: "Deletion blocked: this older voice note has no verified personal Google Drive backup record. It has been kept." }, 409);
      }
      const { data: asset } = await admin.from("mc_chat_voice_drive_assets")
        .select("drive_file_id,owner_user_id,deleted_at").eq("drive_file_id", driveFileId).maybeSingle();
      if (asset && !asset.deleted_at && !await verifyPersonalDriveBackup(admin, asset.owner_user_id, driveFileId)) {
        return json({ error: "Deletion blocked: the owner must first verify a backup in their own Google Drive. No file or message was deleted." }, 409);
      }
    }
    let token: string | null = null;
    for (const path of paths) {
      const driveFileId = path.split("/").at(-1)?.replace(/^drive:/, "") ?? "";
      if (path.includes("/drive:") && driveFileId) {
        const { data: asset } = await admin.from("mc_chat_voice_drive_assets")
          .select("drive_file_id").eq("drive_file_id", driveFileId).is("deleted_at", null).maybeSingle();
        if (asset) {
          token ??= await driveToken(admin);
          const deleted = await fetch("https://www.googleapis.com/drive/v3/files/" + asset.drive_file_id, {
            method: "DELETE", headers: { Authorization: "Bearer " + token },
          });
          if (!deleted.ok && deleted.status !== 404) return json({ error: "A voice note could not be deleted from Google Drive." }, 502);
          await admin.from("mc_chat_voice_drive_assets").update({ deleted_at: new Date().toISOString() }).eq("drive_file_id", driveFileId);
        }
      } else if (path) {
        await admin.storage.from("mc-chat-voice").remove([path]);
      }
    }
    const { error: deleteError } = await admin.from("mc_counseling_requests").delete().eq("id", requestId);
    if (deleteError) return json({ error: "The Customer Care message could not be deleted." }, 500);
    return json({ ok: true });
  }

  if (action === "delete_chat_voice") {
    const voicePath = String(form.get("voice_path") ?? "").trim();
    const driveFileId = voicePath.split("/").at(-1)?.replace(/^drive:/, "") ?? "";
    if (!driveFileId) return json({ error: "Invalid voice-note reference." }, 400);
    const { data: asset } = await admin.from("mc_chat_voice_drive_assets")
      .select("drive_file_id,owner_user_id").eq("drive_file_id", driveFileId).is("deleted_at", null).maybeSingle();
    if (!asset) return json({ ok: true, already_deleted: true });
    const { data: message } = await admin.from("mc_messages")
      .select("sender_user_id,archived_at,voice_path").eq("voice_path", voicePath).maybeSingle();
    if (message && (!message.archived_at || message.voice_path !== voicePath)) return json({ error: "Delete the chat message before removing its stored voice note." }, 409);
    let careRequest: { id: string; user_id: string; voice_path: string | null; staff_voice_path: string | null } | null = null;
    if (!message) {
      const requestId = voicePath.split("/")[0];
      const { data } = await admin.from("mc_counseling_requests")
        .select("id,user_id,voice_path,staff_voice_path").eq("id", requestId).maybeSingle();
      careRequest = data;
      if (!careRequest || (careRequest.voice_path !== voicePath && careRequest.staff_voice_path !== voicePath)) return json({ error: "Voice note is not attached to an active message." }, 404);
    }
    const ownerAllowed = asset.owner_user_id === user.id;
    const staffAllowed = staff && (Boolean(message) || Boolean(careRequest));
    if (!ownerAllowed && !staffAllowed) return json({ error: "Only the sender or authorised staff can delete this voice note." }, 403);
    if (!await verifyPersonalDriveBackup(admin, asset.owner_user_id, driveFileId)) {
      return json({ error: "Deletion blocked: the file owner must first verify a backup in their own Google Drive. The Mathematics Clinic copy has been kept." }, 409);
    }
    const token = await driveToken(admin);
    const deleted = await fetch("https://www.googleapis.com/drive/v3/files/" + asset.drive_file_id, {
      method: "DELETE", headers: { Authorization: "Bearer " + token },
    });
    if (!deleted.ok && deleted.status !== 404) return json({ error: "Google Drive could not delete the voice note." }, 502);
    if (careRequest) {
      const patch = careRequest.voice_path === voicePath
        ? { voice_path: null, voice_seconds: null, updated_at: new Date().toISOString() }
        : { staff_voice_path: null, staff_voice_seconds: null, updated_at: new Date().toISOString() };
      await admin.from("mc_counseling_requests").update(patch).eq("id", careRequest.id);
    }
    await admin.from("mc_chat_voice_drive_assets").update({ deleted_at: new Date().toISOString() }).eq("drive_file_id", driveFileId);
    return json({ ok: true });
  }

  if (action === "upload") {
    const file = form.get("file"), kind = String(form.get("kind") ?? "advert_video");
    if (!(file instanceof File)) {
      if (kind === "advert_video") await notifyMediaAdmins("Learning Video upload failed", "A video submission reached the upload service without a valid file. Please check the Learning Videos queue and service logs.", "critical");
      return json({ error: "A file is required." }, 400);
    }
    if (!["advert_video","profile_photo"].includes(kind)) return json({ error: "Unsupported media type." }, 400);
    const allowed = kind === "profile_photo" ? ["image/jpeg","image/png","image/webp"] : ["video/mp4","video/webm","video/quicktime"];
    const max = kind === "profile_photo" ? 8*1024*1024 : 100*1024*1024;
    if (!allowed.includes(file.type) || file.size < 1 || file.size > max) {
      if (kind === "advert_video") await notifyMediaAdmins("Learning Video upload failed", "A Learning Video was rejected by file validation (unsupported format or file size). The student was not given an approval link.", "critical");
      return json({ error: "File type or size is not allowed." }, 413);
    }
    const advertId = String(form.get("advert_id") ?? "").trim() || null;
    if (advertId) {
      const { data: advert } = await admin.from("mc_adverts").select("id,owner_user_id").eq("id",advertId).maybeSingle();
      if (!advert || (advert.owner_user_id !== user.id && !staff)) return json({ error: "Advert not found or access denied." }, 403);
    }
    try {
      const token = await driveToken(admin);
      const name = file.name.replace(/[\\/\0]/g,"_").slice(0,180);
      const multipart = new FormData();
      const parents = kind === "advert_video"
        ? [await ensureDriveFolder(token, "Student Advert", await ensureDriveFolder(token, "Mathematics Clinic"))]
        : undefined;
      multipart.append("metadata", new Blob([JSON.stringify({name,mimeType:file.type,...(parents ? {parents} : {})})],{type:"application/json"}));
      multipart.append("file",file,name);
      const upload = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size",{method:"POST",headers:{Authorization:`Bearer ${token}`},body:multipart});
      const savedDrive = await upload.json().catch(()=>({})) as {id?:string;name?:string;mimeType?:string;size?:string};
      if (!upload.ok || !savedDrive.id) {
        if (kind === "advert_video") await notifyMediaAdmins("Learning Video upload failed", `Google Drive did not confirm the video upload (HTTP ${upload.status}). The student was not given an approval link.`, "critical");
        return json({error:"Google Drive upload failed."},502);
      }
      const {data:media,error} = await admin.from("mc_drive_media").insert({owner_user_id:user.id,media_kind:kind,drive_file_id:savedDrive.id,file_name:savedDrive.name??name,mime_type:savedDrive.mimeType??file.type,size_bytes:Number(savedDrive.size??file.size),related_advert_id:advertId,video_safety_status:kind==="advert_video"?"scanning":"not_scanned"}).select("id,file_name,mime_type,size_bytes,review_status,created_at,video_safety_status").single();
      if (error) {
        if (kind === "advert_video") await notifyMediaAdmins("Learning Video upload needs attention", "The video reached Google Drive, but Mathematics Clinic could not save its review record. The original file was kept in Drive for administrator recovery.", "critical");
        return json({error:"File uploaded but its review record could not be saved. The original Drive file was kept; contact an administrator to recover it before retrying."},500);
      }
      if(kind==="advert_video"){
        try{
          const safety=await scanPrivateDriveVideo(admin,token,{fileId:savedDrive.id,mimeType:savedDrive.mimeType??file.type,size:Number(savedDrive.size??file.size),sourceId:media.id,ownerId:user.id,title:"Student Learning Video · "+(savedDrive.name??name),topic:"Advert submission",sourceKind:"advert_video"});
          if(safety.flagged){
            await admin.from("mc_drive_media").update({review_status:"rejected",video_safety_status:"blocked",video_safety_report_id:safety.reportId,review_note:"AI safety review detected a potential policy concern."}).eq("id",media.id);
            await notifyMediaAdmins("Learning Video rejected by AI safety review","A submitted Learning Video was blocked before administrator approval. Review its timestamped safety report in the Director video safety desk.","critical",media.id);
            return json({media:{...media,review_status:"rejected",video_safety_status:"blocked"},safety_blocked:true},201);
          }
          const {error:safetyUpdateError}=await admin.from("mc_drive_media").update({video_safety_status:"passed",video_safety_scanned_at:new Date().toISOString()}).eq("id",media.id);
          if(safetyUpdateError)throw safetyUpdateError;
          media.video_safety_status="passed";
        }catch(scanError){
          await admin.from("mc_drive_media").update({video_safety_status:"failed"}).eq("id",media.id);
          await notifyMediaAdmins("Learning Video safety scan needs attention","A submitted Learning Video could not complete its AI safety scan. It remains pending and cannot be approved until the scan succeeds.","critical",media.id);
          return json({error:(scanError instanceof Error?scanError.message:"AI video safety scan failed.")+" The video remains pending and cannot be approved."},503);
        }
        await notifyMediaAdmins("Learning Video received","A new Learning Video passed the AI safety scan and is awaiting administrator content approval.","success",media.id);
      }
      return json({media},201);
    } catch (error) {
      if (kind === "advert_video") await notifyMediaAdmins("Learning Video upload failed", "The upload stopped before Mathematics Clinic could confirm a saved video. Please check the Drive connection and upload logs.", "critical");
      return json({error:error instanceof Error ? error.message : "Google Drive upload failed."},503);
    }
  }
  if (action === "report_upload_failure") {
    const reason = String(form.get("failure_message") ?? "").trim().slice(0, 500);
    await notifyMediaAdmins(
      "Learning Video upload failed",
      "A student's Learning Video upload did not return a confirmed result to the app. " + (reason || "The connection was interrupted before completion was confirmed.") + " Please review the upload queue and check whether the video arrived.",
      "critical",
    );
    return json({ ok: true, reported: true });
  }
  if (action === "my_advert_videos") {
    const { data: items, error } = await admin.from("mc_drive_media")
      .select("id,file_name,mime_type,size_bytes,review_status,review_note,video_safety_status,video_safety_report_id,created_at")
      .eq("owner_user_id", user.id).eq("media_kind", "advert_video")
      .order("created_at", { ascending: false }).limit(30);
    if (error) return json({ error: "Could not load your submitted videos." }, 500);
    return json({ media: items ?? [] });
  }
  if (action === "download_my_approved_advert") {
    const mediaId = String(form.get("media_id") ?? "").trim();
    if (!mediaId) return json({ error: "Video reference is required." }, 400);
    const { data: media } = await admin.from("mc_drive_media")
      .select("drive_file_id,mime_type,file_name,review_status,owner_user_id,media_kind,video_safety_status")
      .eq("id", mediaId).maybeSingle();
    if (!media || media.owner_user_id !== user.id || media.media_kind !== "advert_video" || media.review_status !== "approved" || media.video_safety_status !== "passed") {
      return json({ error: "Only your own approved video can be shared." }, 403);
    }
    const token = await driveToken(admin);
    const response = await fetch("https://www.googleapis.com/drive/v3/files/" + media.drive_file_id + "?alt=media", { headers: { Authorization: "Bearer " + token } });
    if (!response.ok || !response.body) return json({ error: "Could not retrieve your approved video." }, 502);
    return new Response(response.body, { headers: { ...corsHeaders, "Content-Type": media.mime_type, "Content-Disposition": "inline; filename*=UTF-8''" + encodeURIComponent(media.file_name), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  }
  if (action === "list") {
    if (!staff) return json({error:"Administrator access required."},403);
    const {data:items,error}=await admin.from("mc_drive_media").select("id,owner_user_id,media_kind,file_name,mime_type,size_bytes,related_advert_id,review_status,video_safety_status,video_safety_report_id,created_at,reviewed_by,reviewed_at,review_note").order("created_at",{ascending:false}).limit(200);
    if(error) return json({error:"Could not load media review queue."},500);
    return json({media:items??[]});
  }
  if (action === "review") {
    if (!staff) return json({error:"Administrator access required."},403);
    const mediaId=String(form.get("media_id")??"");
    const status=String(form.get("review_status")??"");
    const note=String(form.get("review_note")??"").trim().slice(0,1000);
    if(!mediaId || !["approved","rejected"].includes(status)) return json({error:"A valid media ID and review decision are required."},400);
    const {data:before,error:beforeError}=await admin.from("mc_drive_media").select("id,media_kind,video_safety_status").eq("id",mediaId).maybeSingle();
    if(beforeError||!before)return json({error:"Media record not found."},404);
    if(status==="approved"&&before.media_kind==="advert_video"&&before.video_safety_status!=="passed")return json({error:"This advert video cannot be approved until its complete AI safety scan passes. Current scan status: "+String(before.video_safety_status)+"."},409);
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
      admin.from("user_roles").select("role,branch_id").eq("user_id", user.id),
    ]);
    const { data: account } = identity
      ? await admin.from("mc_clinic_accounts").select("account_role").eq("clinic_id", identity.clinic_id).maybeSingle()
      : { data: null };
    const staff = (roleRows ?? []).some((r: { role: string; branch_id?: string | null }) =>
      ["director", "manager", "admin", "lead", "lead_admin"].includes(r.role) && r.branch_id == null);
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
      .select("id,owner_user_id,drive_file_id,mime_type,file_name,size_bytes,video_safety_status")
      .eq("related_advert_id", advertId)
      .eq("media_kind", "advert_video")
      .eq("review_status", "approved")
      .order("created_at", { ascending: false })
      .limit(1).maybeSingle();
    if (!media) return json({ error: "No approved advert video is available yet." }, 404);
    const token = await driveToken(admin);
    if(media.video_safety_status!=="passed"){
      try{
        const safety=await scanPrivateDriveVideo(admin,token,{fileId:media.drive_file_id,mimeType:media.mime_type,size:Number(media.size_bytes),sourceId:media.id,ownerId:media.owner_user_id,title:"Approved advert · "+media.file_name,topic:"Advert playback",sourceKind:"advert_video"});
        if(safety.flagged){
          await admin.from("mc_drive_media").update({review_status:"rejected",video_safety_status:"blocked",video_safety_report_id:safety.reportId,review_note:"AI safety review blocked this video before playback."}).eq("id",media.id);
          return json({error:"This advert video was blocked by its AI safety scan. The Global Director has been notified."},409);
        }
        const {error:safetyUpdateError}=await admin.from("mc_drive_media").update({video_safety_status:"passed",video_safety_scanned_at:new Date().toISOString()}).eq("id",media.id);
        if(safetyUpdateError)throw safetyUpdateError;
      }catch(scanError){
        await admin.from("mc_drive_media").update({video_safety_status:"failed"}).eq("id",media.id);
        return json({error:(scanError instanceof Error?scanError.message:"Advert safety scan failed.")+" Playback remains blocked until scanning succeeds."},503);
      }
    }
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