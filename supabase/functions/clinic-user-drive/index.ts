import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, GET, OPTIONS" };
const json = (body: unknown, status=200) => new Response(JSON.stringify(body), {status,headers:{...cors,"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
const b64 = (s:string) => Uint8Array.from(atob(s), c=>c.charCodeAt(0));
const toB64 = (b:Uint8Array) => btoa(String.fromCharCode(...b));
const hex = (b:Uint8Array) => [...b].map(x=>x.toString(16).padStart(2,"0")).join("");
async function sha(s:string){return hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))));}
async function encrypt(s:string,keyB64:string){const raw=b64(keyB64);if(raw.length!==32)throw new Error("Invalid token encryption key.");const k=await crypto.subtle.importKey("raw",raw,"AES-GCM",false,["encrypt"]);const iv=crypto.getRandomValues(new Uint8Array(12));const c=await crypto.subtle.encrypt({name:"AES-GCM",iv},k,new TextEncoder().encode(s));return {ciphertext:toB64(new Uint8Array(c)),iv:toB64(iv)};}
async function decrypt(cipher:string,iv:string,keyB64:string){const raw=b64(keyB64);if(raw.length!==32)throw new Error("Invalid token encryption key.");const k=await crypto.subtle.importKey("raw",raw,"AES-GCM",false,["decrypt"]);const clear=await crypto.subtle.decrypt({name:"AES-GCM",iv:b64(iv)},k,b64(cipher));return new TextDecoder().decode(clear);}
async function tokenFromRefresh(refresh:string){const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:Deno.env.get("GOOGLE_DRIVE_CLIENT_ID")!,client_secret:Deno.env.get("GOOGLE_DRIVE_CLIENT_SECRET")!,refresh_token:refresh,grant_type:"refresh_token"})});const d=await r.json().catch(()=>({})) as {access_token?:string};if(!r.ok||!d.access_token)throw new Error("Google Drive token refresh failed.");return d.access_token;}
async function getUserDriveToken(admin:any,userId:string){const {data,error}=await admin.from("mc_user_drive_connections").select("refresh_token_ciphertext,encryption_iv").eq("user_id",userId).maybeSingle();if(error||!data)throw new Error("Connect your own Google Drive before backing up or deleting this file.");return tokenFromRefresh(await decrypt(data.refresh_token_ciphertext,data.encryption_iv,Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY")!));}
async function getCentralDriveToken(admin:any){const {data,error}=await admin.from("mc_google_drive_connection").select("refresh_token_ciphertext,encryption_iv").eq("singleton",true).single();if(error||!data)throw new Error("Mathematics Clinic storage is not connected.");return tokenFromRefresh(await decrypt(data.refresh_token_ciphertext,data.encryption_iv,Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY")!));}
async function verifyBackup(admin:any,userId:string,sourceId:string){const {data}=await admin.from("mc_user_file_backups").select("backup_drive_file_id,size_bytes,verified_at").eq("owner_user_id",userId).eq("source_drive_file_id",sourceId).maybeSingle();if(!data?.verified_at)return false;const token=await getUserDriveToken(admin,userId);const r=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(data.backup_drive_file_id)+"?fields=id,size,trashed,mimeType",{headers:{Authorization:"Bearer "+token}});if(!r.ok)return false;const file=await r.json().catch(()=>({})) as {id?:string;size?:string;trashed?:boolean};return file.id===data.backup_drive_file_id&&!file.trashed&&Number(file.size)===Number(data.size_bytes);}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),anon=Deno.env.get("SUPABASE_ANON_KEY"),enc=Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY"),clientId=Deno.env.get("GOOGLE_DRIVE_CLIENT_ID"),clientSecret=Deno.env.get("GOOGLE_DRIVE_CLIENT_SECRET");
 if(!url||!service||!anon||!enc||!clientId||!clientSecret)return json({error:"Personal Google Drive backup is not configured."},503);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const redirectUri=url.replace(/\/$/,"")+"/functions/v1/google-drive-oauth";
 if(req.method==="GET"){
  const u=new URL(req.url),code=u.searchParams.get("code"),state=u.searchParams.get("state");
  if(u.searchParams.has("error"))return new Response("<h2>Google Drive connection cancelled. Return to Mathematics Clinic.</h2>",{headers:{"Content-Type":"text/html; charset=utf-8"}});
  if(!code||!state)return json({error:"Incomplete Google sign-in response."},400);
  const {data:row}=await admin.from("mc_user_drive_oauth_states").select("user_id").eq("state_hash",await sha(state)).is("consumed_at",null).gt("expires_at",new Date().toISOString()).maybeSingle();
  if(!row)return json({error:"This Google sign-in link expired or was already used."},400);
  const {data:used}=await admin.from("mc_user_drive_oauth_states").update({consumed_at:new Date().toISOString()}).eq("state_hash",await sha(state)).is("consumed_at",null).select("user_id").maybeSingle();
  if(!used)return json({error:"This Google sign-in link was already used."},400);
  const tr=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({code,client_id:clientId,client_secret:clientSecret,redirect_uri:redirectUri,grant_type:"authorization_code"})});
  const td=await tr.json().catch(()=>({})) as {access_token?:string;refresh_token?:string};
  if(!tr.ok||!td.access_token||!td.refresh_token)return json({error:"Google did not grant offline Drive access. Please reconnect and approve access."},502);
  const pr=await fetch("https://www.googleapis.com/oauth2/v2/userinfo",{headers:{Authorization:"Bearer "+td.access_token}});
  const profile=await pr.json().catch(()=>({})) as {email?:string};
  if(!pr.ok||!profile.email)return json({error:"Could not verify the Google account email."},502);
  const encrypted=await encrypt(td.refresh_token,enc);
  const {error}=await admin.from("mc_user_drive_connections").upsert({user_id:used.user_id,google_email:profile.email,refresh_token_ciphertext:encrypted.ciphertext,encryption_iv:encrypted.iv,updated_at:new Date().toISOString()},{onConflict:"user_id"});
  if(error)return json({error:"Google Drive was authorised but the secure connection could not be saved."},503);
  return new Response("<!doctype html><meta name='viewport' content='width=device-width'><main style='font:16px system-ui;padding:28px'><h2>Google Drive connected</h2><p>Your personal Google Drive ("+profile.email.replace(/[&<>"]/g,"")+") is connected to Mathematics Clinic.</p><p>Return to the app and tap Back up again. You may close this page.</p></main>",{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}});
 }
 if(req.method!=="POST")return json({error:"POST required."},405);
 const auth=req.headers.get("Authorization")??"";if(!auth.startsWith("Bearer "))return json({error:"Sign in required."},401);
 const client=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:authError}=await client.auth.getUser(auth.slice(7));if(authError||!user)return json({error:"Invalid session."},401);
 const form=await req.formData().catch(()=>null);if(!form)return json({error:"Expected form data."},400);
 const action=String(form.get("action")??"");
 if(action==="connect"){
  const state=toB64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
  const {error}=await admin.from("mc_user_drive_oauth_states").insert({state_hash:await sha(state),user_id:user.id,expires_at:new Date(Date.now()+10*60*1000).toISOString()});
  if(error)return json({error:"Could not start Google Drive sign-in."},503);
  const authUrl=new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.search=new URLSearchParams({client_id:clientId,redirect_uri:redirectUri,response_type:"code",scope:"openid email https://www.googleapis.com/auth/drive.file",access_type:"offline",prompt:"consent",include_granted_scopes:"true",state}).toString();
  return json({url:authUrl.toString()});
 }
 if(action==="status"){
  const {data}=await admin.from("mc_user_drive_connections").select("google_email,connected_at").eq("user_id",user.id).maybeSingle();
  const path=String(form.get("voice_path")??"").trim();
  let backupVerified=false;
  if(path){
    const sourceId=path.split("/").at(-1)?.replace(/^drive:/,"")??"";
    if(sourceId) backupVerified=await verifyBackup(admin,user.id,sourceId);
  }
  return json({connected:Boolean(data),google_email:data?.google_email??null,connected_at:data?.connected_at??null,backup_verified:backupVerified});
 }
 if(action==="backup_chat_voice"){
  const path=String(form.get("voice_path")??"").trim(),parts=path.split("/"),sourceId=parts.at(-1)?.replace(/^drive:/,"")??"",uploaderId=parts[1]??"";
  if(!sourceId||!uploaderId||parts.length<3||!path.includes("/drive:"))return json({error:"Invalid voice-note reference."},400);
  const {data:asset}=await admin.from("mc_chat_voice_drive_assets").select("drive_file_id,file_name,mime_type,size_bytes,owner_user_id,deleted_at").eq("drive_file_id",sourceId).maybeSingle();
  if(!asset||asset.owner_user_id!==uploaderId||asset.deleted_at)return json({error:"The original app file is unavailable."},404);
  // A sender or an authorised recipient may preserve a voice note in their own Drive.
  const {data:member}=await admin.from("mc_conversation_members").select("conversation_id").eq("conversation_id",parts[0]).eq("user_id",user.id).maybeSingle();
  const {data:message}=member?await admin.from("mc_messages").select("id,archived_at,sender_user_id,voice_path").eq("room_id",parts[0]).eq("voice_path",path).maybeSingle():{data:null};
  const {data:care}=!message?await admin.from("mc_counseling_requests").select("id,user_id,voice_path,staff_voice_path").eq("id",parts[0]).maybeSingle():{data:null};
  const canAccessChat=Boolean(member&&message&&!message.archived_at&&message.sender_user_id===uploaderId);
  const canAccessCare=Boolean(care&&(care.voice_path===path||care.staff_voice_path===path)&&(care.user_id===user.id||uploaderId===user.id));
  if(!canAccessChat&&!canAccessCare)return json({error:"You are not authorised to back up this voice note."},403);
  const existing=await verifyBackup(admin,user.id,sourceId);
  if(existing){const {data:record}=await admin.from("mc_user_file_backups").select("backup_drive_file_id,file_name,size_bytes,verified_at").eq("owner_user_id",user.id).eq("source_drive_file_id",sourceId).single();return json({backup:record,already_backed_up:true});}
  const central=await getCentralDriveToken(admin),personal=await getUserDriveToken(admin,user.id);
  const download=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(sourceId)+"?alt=media",{headers:{Authorization:"Bearer "+central}});
  if(!download.ok)return json({error:"Could not retrieve the original Mathematics Clinic file."},502);
  const blob=await download.blob();if(!blob.size||blob.size!==Number(asset.size_bytes))return json({error:"The original file size could not be verified. No backup was recorded."},409);
  const metadata={name:asset.file_name,mimeType:asset.mime_type,description:"Personal backup copied from Mathematics Clinic. Original app file may be removed only after verification."};
  const multipart=new FormData();multipart.append("metadata",new Blob([JSON.stringify(metadata)],{type:"application/json"}));multipart.append("file",blob,asset.file_name);
  const uploaded=await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,mimeType",{method:"POST",headers:{Authorization:"Bearer "+personal},body:multipart});
  const saved=await uploaded.json().catch(()=>({})) as {id?:string;name?:string;size?:string;mimeType?:string};
  if(!uploaded.ok||!saved.id)return json({error:"Your personal Google Drive did not confirm the backup upload."},502);
  const check=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(saved.id)+"?fields=id,size,trashed,mimeType",{headers:{Authorization:"Bearer "+personal}});
  const verified=await check.json().catch(()=>({})) as {id?:string;size?:string;trashed?:boolean};
  if(!check.ok||verified.id!==saved.id||verified.trashed||Number(verified.size)!==blob.size){return json({error:"The upload completed but Google Drive verification failed. The Mathematics Clinic original has been kept."},409);}
  const {data:backup,error}=await admin.from("mc_user_file_backups").upsert({owner_user_id:user.id,source_kind:canAccessCare?"care_voice":"chat_voice",source_drive_file_id:sourceId,backup_drive_file_id:saved.id,file_name:saved.name??asset.file_name,mime_type:saved.mimeType??asset.mime_type,size_bytes:Number(saved.size??blob.size),verified_at:new Date().toISOString()},{onConflict:"owner_user_id,source_kind,source_drive_file_id"}).select("backup_drive_file_id,file_name,size_bytes,verified_at").single();
  if(error)return json({error:"The personal backup exists, but Mathematics Clinic could not save its verification record. Keep the original app copy and contact support."},503);
  return json({backup,verified:true});
 }
 if(action==="delete_backend_voice"){
  const sourceId=String(form.get("drive_file_id")??"").trim(),confirmed=String(form.get("confirmed")??"")==="true";
  if(!sourceId||!confirmed)return json({error:"Explicit confirmation is required."},400);
  const {data:asset}=await admin.from("mc_chat_voice_drive_assets").select("drive_file_id,owner_user_id,deleted_at").eq("drive_file_id",sourceId).maybeSingle();
  if(!asset||asset.owner_user_id!==user.id)return json({error:"Only the file owner can remove this app copy."},403);
  if(asset.deleted_at)return json({ok:true,already_deleted:true});
  if(!await verifyBackup(admin,user.id,sourceId))return json({error:"Deletion blocked: a verified copy in your personal Google Drive is required. Your Mathematics Clinic file has not been deleted."},409);
  const token=await getCentralDriveToken(admin);
  const removed=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(sourceId),{method:"DELETE",headers:{Authorization:"Bearer "+token}});
  if(!removed.ok&&removed.status!==404)return json({error:"The app copy could not be deleted. Your personal backup remains untouched."},502);
  await admin.from("mc_chat_voice_drive_assets").update({deleted_at:new Date().toISOString()}).eq("drive_file_id",sourceId);
  return json({ok:true,personal_backup_kept:true,device_copy_not_touched:true});
 }
 return json({error:"Unknown action."},400);
});
