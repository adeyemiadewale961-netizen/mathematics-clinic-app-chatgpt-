import { createClient } from "npm:@supabase/supabase-js@2";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const clean=(v:unknown,n=1200)=>Array.from(String(v??"")).filter(c=>{const x=c.charCodeAt(0);return x>=32&&x!==127}).join("").trim().slice(0,n);
const stamp=(ms:number)=>{const s=Math.floor(ms/1000);return String(Math.floor(s/60)).padStart(2,"0")+":"+String(s%60).padStart(2,"0")};
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"POST required."},405);
 const url=Deno.env.get("SUPABASE_URL")||"",anon=Deno.env.get("SUPABASE_ANON_KEY")||"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"",key=Deno.env.get("GEMINI_API_KEY")||Deno.env.get("GOOGLE_API_KEY")||"";
 if(!url||!anon||!service||!key)return json({error:"Video safety service is not configured."},503);
 const bearer=req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];if(!bearer)return json({error:"Sign in required."},401);
 const authClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:auth,error:authError}=await authClient.auth.getUser(bearer);if(authError||!auth.user)return json({error:"Your session has expired."},401);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const body=await req.json().catch(()=>null) as Record<string,unknown>|null;if(!body)return json({error:"Valid JSON required."},400);

 const action=clean(body.action,30);
 const {data:directorAccess}=await admin.from("user_roles").select("id").eq("user_id",auth.user.id).eq("role","director").is("branch_id",null).maybeSingle();
 if(action==="monitoring_settings"){
  if(!directorAccess)return json({error:"Global Director access required."},403);
  const {data:settings,error:settingsError}=await admin.from("mc_video_monitoring_settings").select("monitoring_key,enabled");
  if(settingsError)return json({error:"Monitoring settings could not be loaded."},503);
  const defaults={uploaded:true,live:true,streams:true};
  const current={...defaults,...Object.fromEntries((settings??[]).map((item:{monitoring_key:string;enabled:boolean})=>[item.monitoring_key,item.enabled]))};
  if(body.enabled!==undefined){
   const key=clean(body.monitoring_key,30);
   if(!["uploaded","live","streams"].includes(key)||typeof body.enabled!=="boolean")return json({error:"Choose Uploaded, Live or Streams and a valid on/off value."},400);
   const {error:saveError}=await admin.from("mc_video_monitoring_settings").upsert({monitoring_key:key,enabled:body.enabled,updated_by:auth.user.id,updated_at:new Date().toISOString()},{onConflict:"monitoring_key"});
   if(saveError)return json({error:"The Monitoring setting could not be saved."},503);
   current[key]=body.enabled;
  }
  return json({ok:true,settings:current});
 }
 if(action==="analyze_segment"){
  const kind=clean(body.source_kind,40);
  const group=["recorded_tutorial","lesson_upload","counseling_upload","advert_video"].includes(kind)?"uploaded":["live_tutorial","live_lesson","live_counseling"].includes(kind)?"live":kind==="phone_studio"?"streams":"";
  if(group){
   const {data:setting}=await admin.from("mc_video_monitoring_settings").select("enabled").eq("monitoring_key",group).maybeSingle();
   if(setting?.enabled===false)return json({ok:true,monitoring_disabled:true,source_kind:kind});
  }

 if(action==="analyze_segment"){
  const kind=clean(body.source_kind,40),sourceId=clean(body.source_id,120),title=clean(body.title,120),topic=clean(body.topic,180);
  const allowed=["live_tutorial","live_lesson","live_counseling","recorded_tutorial","lesson_upload","counseling_upload","phone_studio","advert_video","other_app_video"];
  if(!allowed.includes(kind)||!sourceId)return json({error:"A supported video source and source ID are required."},400);
  const {data:roles}=await admin.from("user_roles").select("role,branch_id").eq("user_id",auth.user.id);
  let verifiedSessionStartedAt=0;
  const isGlobalStaff=(roles??[]).some((r:{role:string;branch_id?:string|null})=>["director","admin","lead","lead_admin"].includes(r.role)&&r.branch_id==null);
  if(kind==="live_tutorial"){
   const {data:session,error:sessionError}=await admin.from("mc_teacher_tutorial_sessions")
    .select("id,teacher_user_id,title,topic,session_status,live_started_at")
    .eq("id",sourceId).maybeSingle();
   if(sessionError)return json({error:"The live tutorial session could not be verified."},503);
   if(!session||session.teacher_user_id!==auth.user.id||session.session_status!=="live"||!session.live_started_at)
    return json({error:"Only the teacher who owns an active live tutorial may submit its safety samples."},403);
   verifiedSessionStartedAt=Date.parse(session.live_started_at);
  }else if(!isGlobalStaff){
   return json({error:"Only authorised global staff may submit moderation samples for this video source."},403);
  }
  const image=typeof body.image_base64==="string"?body.image_base64.replace(/^data:image\/[\w.+-]+;base64,/,""):"";
  const audio=typeof body.audio_base64==="string"?body.audio_base64.replace(/^data:audio\/[\w.+-]+;base64,/,""):"";
  const transcript=clean(body.transcript,3000),clientElapsed=Math.max(0,Math.min(86400000,Number(body.elapsed_ms)||0));
  const elapsed=verifiedSessionStartedAt?Math.max(0,Math.min(86400000,Date.now()-verifiedSessionStartedAt)):clientElapsed;
  if((!image||image.length>1800000)&&(!audio||audio.length>1500000)&&!transcript)return json({error:"Provide a small frame, audio segment or speech transcript."},400);
  const im=clean(body.image_mime_type||"image/jpeg",40),am=clean(body.audio_mime_type||"audio/webm",60).split(";")[0];
  if(image&&!["image/jpeg","image/png","image/webp"].includes(im))return json({error:"Unsupported image format."},400);
  if(audio&&!["audio/webm","audio/ogg","audio/wav","audio/mp4","audio/mpeg"].includes(am))return json({error:"Unsupported audio format."},400);
  const parts:Record<string,unknown>[]=[{text:[
   "Review this sample from a Mathematics Clinic video for safety. Identify visible nudity or sexual activity, sexual language, threats, severe abuse or targeted harassment.",
   "Do not flag normal educational diagrams, neutral discussion or ordinary mathematics content. Do not infer age or identity.",
   "If possible child sexual exploitation is suspected, flag other_safety_concern and say only 'Urgent child-safety review required'. Do not describe explicit details.",
   "Return JSON only: {flagged:boolean,category:'nudity_or_sexual_content'|'sexual_language'|'abusive_or_harassing_language'|'other_safety_concern',confidence:number,summary:string,transcript_excerpt:string}.",
   "Flag only clear concerns, confidence 0..1. Source: "+kind+"; title: "+title+"; topic: "+topic+".",
   transcript?"Speech transcript: "+transcript:"",audio?"Analyse the attached audio for spoken words and harmful language.":""
  ].join("\n")}];
  if(image)parts.push({inlineData:{mimeType:im,data:image}});
  if(audio)parts.push({inlineData:{mimeType:am,data:audio}});
  const model=Deno.env.get("GEMINI_SAFETY_MODEL")||"gemini-2.5-flash";
  try{
   const upstream=await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent?key="+encodeURIComponent(key),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{role:"user",parts}],generationConfig:{temperature:0,maxOutputTokens:450,responseMimeType:"application/json"}})});
   const result=await upstream.json().catch(()=>({}));if(!upstream.ok)return json({error:"Gemini review failed: "+clean(result?.error?.message,200)},502);
   const output=result?.candidates?.[0]?.content?.parts?.map((p:{text?:string})=>p.text||"").join("")||"";
   let finding:Record<string,unknown>;try{finding=JSON.parse(output)}catch{return json({error:"Safety model returned an unreadable result."},502)}
   const confidence=Number(finding.confidence)||0,flagged=finding.flagged===true&&confidence>=0.72;
   if(!flagged)return json({ok:true,flagged:false,source_kind:kind,source_id:sourceId,model});
   const cats=["nudity_or_sexual_content","sexual_language","abusive_or_harassing_language","other_safety_concern"];
   const category=cats.includes(String(finding.category))?String(finding.category):"other_safety_concern";
   const {data:report,error}=await admin.from("mc_video_safety_reports").insert({source_kind:kind,source_id:sourceId,owner_user_id:auth.user.id,reported_by_user_id:auth.user.id,title,topic,elapsed_ms:elapsed,occurred_at:new Date().toISOString(),category,confidence:Math.min(1,Math.max(0,confidence)),summary:clean(finding.summary||"Potential video safety concern detected."),transcript_excerpt:clean(finding.transcript_excerpt,500),model_name:model}).select("id,source_kind,source_id,elapsed_ms,occurred_at,category,confidence,summary,review_status").single();
   if(error)return json({error:"The concern was detected but the Director report could not be saved."},503);
   const {data:directors}=await admin.from("user_roles").select("user_id").in("role",["director","admin","lead","lead_admin"]).is("branch_id",null);
   const recipients=[...new Set((directors??[]).map((r:{user_id:string})=>r.user_id))];
   if(recipients.length)await admin.from("mc_notifications").insert(recipients.map(user_id=>({user_id,category:"Important",title:"Video safety alert",body:title+" · "+stamp(elapsed)+" · "+clean(finding.summary,500),payload:{type:"video_safety_report",report_id:report.id,source_kind:kind,source_id:sourceId,lesson_timestamp:stamp(elapsed),category},is_important:true,idempotency_key:"video-safety:"+report.id+":"+user_id})));
   return json({ok:true,flagged:true,report:{...report,lesson_timestamp:stamp(elapsed)},model});
  }catch{return json({error:"Video safety analysis could not reach Gemini."},502)}
 }
 const {data:director}=await admin.from("user_roles").select("id").eq("user_id",auth.user.id).eq("role","director").is("branch_id",null).maybeSingle();
 if(!director)return json({error:"Global Director access required."},403);
 if(action==="admin_list"){
  const {data,error}=await admin.from("mc_video_safety_reports").select("*").order("created_at",{ascending:false}).limit(200);
  if(error)return json({error:"Video safety reports could not be loaded."},503);
  return json({ok:true,reports:(data??[]).map(r=>({...r,lesson_timestamp:stamp(Number(r.elapsed_ms))}))});
 }
 if(action==="admin_review"){
  const id=clean(body.report_id,64),status=clean(body.review_status,30);
  if(!/^[0-9a-f-]{36}$/i.test(id)||!["reviewed","false_positive","action_required","closed"].includes(status))return json({error:"Invalid review outcome."},400);
  const {data:existing,error:existingError}=await admin.from("mc_video_safety_reports").select("id,source_kind,source_id").eq("id",id).maybeSingle();
  if(existingError||!existing)return json({error:"Safety report could not be found."},404);
  const {data,error}=await admin.from("mc_video_safety_reports").update({review_status:status,review_note:clean(body.review_note,1000),reviewed_by:auth.user.id,reviewed_at:new Date().toISOString()}).eq("id",id).select("id,review_status,review_note,reviewed_at").maybeSingle();
  if(error||!data)return json({error:"Report review could not be saved."},503);
  if(status==="false_positive"&&["lesson_upload","counseling_upload"].includes(String(existing.source_kind))){
   const {error:releaseError}=await admin.from("mc_lesson_video_upload_jobs").update({status:"queued",video_safety_status:"passed",video_safety_scanned_at:new Date().toISOString(),last_error:null,updated_at:new Date().toISOString()}).eq("id",existing.source_id).eq("video_safety_status","blocked");
   if(releaseError)return json({error:"The report was reviewed, but the blocked upload could not be released. Please retry the Director review action."},503);
  }
  return json({ok:true,report:data});
 }
 return json({error:"Unknown video safety action."},400);
});
