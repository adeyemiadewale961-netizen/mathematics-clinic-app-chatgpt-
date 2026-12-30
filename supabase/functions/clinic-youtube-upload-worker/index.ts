import { createClient } from "npm:@supabase/supabase-js@2";

const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const b64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes));
const unb64=(value:string)=>Uint8Array.from(atob(value),(c)=>c.charCodeAt(0));
async function decrypt(ciphertext:string,ivText:string,keyText:string){
  const raw=unb64(keyText);
  if(raw.length!==32)throw new Error("Google token encryption key is invalid.");
  const key=await crypto.subtle.importKey("raw",raw,"AES-GCM",false,["decrypt"]);
  const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(ivText)},key,unb64(ciphertext));
  return new TextDecoder().decode(plain);
}
async function refreshDriveToken(admin:ReturnType<typeof createClient>){
  const clientId=Deno.env.get("GOOGLE_DRIVE_CLIENT_ID")||"";
  const clientSecret=Deno.env.get("GOOGLE_DRIVE_CLIENT_SECRET")||"";
  const encryptionKey=Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY")||"";
  if(!clientId||!clientSecret||!encryptionKey)throw new Error("Google Drive integration is not configured.");
  const {data:connection,error}=await admin.from("mc_google_drive_connection").select("refresh_token_ciphertext,encryption_iv").eq("singleton",true).maybeSingle();
  if(error||!connection)throw new Error("Google Drive connection is unavailable.");
  const refreshToken=await decrypt(connection.refresh_token_ciphertext,connection.encryption_iv,encryptionKey);
  const response=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,refresh_token:refreshToken,grant_type:"refresh_token"})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.access_token)throw new Error(data.error_description||data.error||"Google Drive sign-in expired.");
  return String(data.access_token);
}
async function refreshYoutubeToken(admin:ReturnType<typeof createClient>){
  const clientId=Deno.env.get("YOUTUBE_CLIENT_ID")||"";
  const clientSecret=Deno.env.get("YOUTUBE_CLIENT_SECRET")||"";
  const encryptionKey=Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY")||"";
  if(!clientId||!clientSecret||!encryptionKey)throw new Error("YouTube integration is not configured.");
  const {data:connection,error}=await admin.from("mc_youtube_live_connection").select("*").eq("singleton",true).maybeSingle();
  if(error||!connection)throw new Error("Connect the official Mathematics Clinic YouTube channel first.");
  const refreshToken=await decrypt(connection.refresh_token_ciphertext,connection.encryption_iv,encryptionKey);
  const response=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,refresh_token:refreshToken,grant_type:"refresh_token"})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.access_token)throw new Error(data.error_description||data.error||"YouTube sign-in expired. Reconnect the channel.");
  return String(data.access_token);
}
async function setThumbnail(admin:ReturnType<typeof createClient>,path:string,videoId:string,accessToken:string){
  const {data:signed,error}=await admin.storage.from("mc-lesson-video-drafts").createSignedUrl(path,180);
  if(error||!signed?.signedUrl)throw new Error("Could not prepare the saved thumbnail.");
  const file=await fetch(signed.signedUrl);
  if(!file.ok)throw new Error("Could not read the saved thumbnail.");
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(bytes.length>2*1024*1024)throw new Error("Thumbnail exceeds YouTube's 2 MB limit.");
  const response=await fetch("https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId="+encodeURIComponent(videoId),{method:"POST",headers:{Authorization:"Bearer "+accessToken,"Content-Type":"image/jpeg"},body:bytes});
  if(!response.ok){const result=await response.json().catch(()=>({}));throw new Error(result?.error?.message||"YouTube thumbnail update failed.");}
}
async function scanDriveVideoSafety(admin:ReturnType<typeof createClient>,driveAccess:string,job:Record<string,any>){
    const {data:monitoring}=await admin.from("mc_video_monitoring_settings").select("enabled").eq("monitoring_key","uploaded").maybeSingle();
    if(monitoring?.enabled===false)return {flagged:false,reportId:null as string|null};

  const apiKey=Deno.env.get("GEMINI_API_KEY")||Deno.env.get("GOOGLE_API_KEY")||"";
  if(!apiKey)throw new Error("GEMINI_API_KEY is required before any lesson or Counseling video can be published.");
  if(job.storage_backend!=="google_drive"||!job.drive_file_id)throw new Error("The full source video is not available in private Google Drive for safety scanning.");
  const mime=String(job.mime_type||"video/webm");
  if(!["video/mp4","video/webm","video/quicktime"].includes(mime))throw new Error("This video format cannot be safely scanned. Convert it to MP4 or WebM before upload.");
  const source=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(String(job.drive_file_id))+"?alt=media",{headers:{Authorization:"Bearer "+driveAccess}});
  if(!source.ok||!source.body)throw new Error("The complete original video could not be read from private Google Drive ("+source.status+").");
  const start=await fetch("https://generativelanguage.googleapis.com/upload/v1beta/files",{method:"POST",headers:{"x-goog-api-key":apiKey,"X-Goog-Upload-Protocol":"resumable","X-Goog-Upload-Command":"start","X-Goog-Upload-Header-Content-Length":String(job.total_bytes),"X-Goog-Upload-Header-Content-Type":mime,"Content-Type":"application/json"},body:JSON.stringify({file:{display_name:"Mathematics Clinic safety review "+String(job.id)}})});
  if(!start.ok)throw new Error("Gemini could not start the private video safety scan ("+start.status+").");
  const uploadUrl=start.headers.get("x-goog-upload-url");
  if(!uploadUrl)throw new Error("Gemini did not return a secure resumable video scan URL.");
  const uploaded=await fetch(uploadUrl,{method:"POST",headers:{"x-goog-upload-offset":"0","x-goog-upload-command":"upload, finalize","Content-Length":String(job.total_bytes)},body:source.body});
  if(!uploaded.ok)throw new Error("Gemini could not receive the complete source video ("+uploaded.status+").");
  const file=await uploaded.json().catch(()=>({}));
  const fileName=String(file?.file?.name||"");
  const fileUri=String(file?.file?.uri||"");
  if(!fileName||!fileUri)throw new Error("Gemini did not confirm the uploaded source video.");
  try{
    let state=String(file?.file?.state||"");
    for(let attempt=0;state==="PROCESSING"&&attempt<30;attempt++){
      await new Promise(resolve=>setTimeout(resolve,2000));
      const poll=await fetch("https://generativelanguage.googleapis.com/v1beta/"+fileName,{headers:{"x-goog-api-key":apiKey}});
      if(!poll.ok)throw new Error("Gemini video processing status could not be checked.");
      const current=await poll.json().catch(()=>({}));state=String(current?.state||"");
      if(state==="FAILED")throw new Error("Gemini could not process this video for safety review.");
    }
    if(state!=="ACTIVE")throw new Error("The video safety scan did not finish. Publication remains on hold.");
    const model=Deno.env.get("GEMINI_SAFETY_MODEL")||"gemini-2.5-flash";
    const review=await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent?key="+encodeURIComponent(apiKey),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{role:"user",parts:[
      {fileData:{mimeType:mime,fileUri}},
      {text:"Perform a complete safety review of this entire Mathematics Clinic video, not just its opening. Identify visible nudity or sexual activity, sexual language, threats, severe abuse or targeted harassment. Do not flag ordinary educational content or neutral discussion. Do not infer age or identity. If possible child sexual exploitation is suspected, flag other_safety_concern and use only the summary 'Urgent child-safety review required'. Return JSON only: {flagged:boolean,category:'nudity_or_sexual_content'|'sexual_language'|'abusive_or_harassing_language'|'other_safety_concern',confidence:number,summary:string,elapsed_ms:number}. If a concern is found, elapsed_ms must be the approximate video timestamp in milliseconds."}
    ]}],generationConfig:{temperature:0,maxOutputTokens:500,responseMimeType:"application/json"}})});
    const result=await review.json().catch(()=>({}));
    if(!review.ok)throw new Error("Gemini full-video safety analysis failed ("+review.status+").");
    const output=result?.candidates?.[0]?.content?.parts?.map((part:{text?:string})=>part.text||"").join("")||"";
    let finding:Record<string,unknown>;try{finding=JSON.parse(output)}catch{throw new Error("Gemini returned an unreadable full-video safety result.");}
    const confidence=Math.min(1,Math.max(0,Number(finding.confidence)||0));
    const flagged=finding.flagged===true&&confidence>=0.72;
    if(!flagged)return {flagged:false,reportId:null as string|null};
    const category=["nudity_or_sexual_content","sexual_language","abusive_or_harassing_language","other_safety_concern"].includes(String(finding.category))?String(finding.category):"other_safety_concern";
    const elapsed=Math.max(0,Math.min(Number(job.total_duration_ms)||86400000,Number(finding.elapsed_ms)||0));
    const kind=job.target_kind==="counseling"?"counseling_upload":"lesson_upload";
    const {data:report,error:reportError}=await admin.from("mc_video_safety_reports").insert({source_kind:kind,source_id:String(job.id),owner_user_id:job.user_id,reported_by_user_id:job.user_id,title:String(job.title||"Mathematics Clinic video"),topic:job.target_kind==="counseling"?"Counseling":"Lesson",elapsed_ms:elapsed,occurred_at:new Date().toISOString(),category,confidence,summary:String(finding.summary||"Potential video safety concern detected.").slice(0,1200),model_name:model}).select("id").single();
    if(reportError||!report)throw new Error("The safety concern was detected but the Director report could not be saved.");
    const {data:directors}=await admin.from("user_roles").select("user_id").in("role",["director","admin","lead","lead_admin"]).is("branch_id",null);
    const recipients=[...new Set((directors??[]).map((row:{user_id:string})=>row.user_id))];
    if(recipients.length)await admin.from("mc_notifications").insert(recipients.map(user_id=>({user_id,category:"Important",title:"Video upload blocked by AI safety scan",body:String(job.title||"Mathematics Clinic video")+" · possible safety concern at "+Math.floor(elapsed/60000)+":"+String(Math.floor(elapsed/1000)%60).padStart(2,"0"),payload:{type:"video_safety_report",report_id:report.id,source_kind:kind,source_id:String(job.id),lesson_timestamp:Math.floor(elapsed/60000)+":"+String(Math.floor(elapsed/1000)%60).padStart(2,"0"),category},is_important:true,idempotency_key:"video-safety:"+report.id+":"+user_id})));
    return {flagged:true,reportId:String(report.id)};
  }finally{
    await fetch("https://generativelanguage.googleapis.com/v1beta/"+fileName,{method:"DELETE",headers:{"x-goog-api-key":apiKey}}).catch(()=>undefined);
  }
}
Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:{"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"content-type, apikey","Access-Control-Allow-Methods":"POST, OPTIONS"}});
  if(req.method!=="POST")return json({error:"POST required"},405);
  const supabaseUrl=Deno.env.get("SUPABASE_URL")||"";
  const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
  if(!supabaseUrl||!serviceKey)return json({error:"Worker is not configured."},503);
  const admin=createClient(supabaseUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  let activeJobId="";
  try{
    const body=await req.json().catch(()=>({})) as Record<string,unknown>;
    const supplied=String(body.worker_token||"");
    if(!/^[a-f0-9]{64}$/.test(supplied))return json({error:"Worker authentication failed."},401);
    const {data:secret,error:secretError}=await admin.from("mc_internal_worker_secrets").select("secret_value").eq("name","lesson_video_upload_worker").maybeSingle();
    if(secretError||!secret||secret.secret_value!==supplied)return json({error:"Worker authentication failed."},401);

    const {data:jobs,error:jobError}=await admin.from("mc_lesson_video_upload_jobs").select("*").in("status",["queued","uploading"]).lte("scheduled_at",new Date().toISOString()).order("scheduled_at").limit(1);
    if(jobError)throw jobError;
    const job=jobs?.[0];
    if(!job)return json({ok:true,processed:false,message:"No scheduled video uploads are due."});
    activeJobId=String(job.id);
    const now=new Date().toISOString();
    await admin.from("mc_lesson_video_upload_jobs").update({status:"uploading",started_at:job.started_at||now,last_error:null,updated_at:now}).eq("id",job.id);
    if(job.video_safety_status!=="passed"){
      if(job.video_safety_status==="blocked")return json({ok:true,processed:false,blocked:true,job_id:job.id});
      await admin.from("mc_lesson_video_upload_jobs").update({video_safety_status:"scanning",updated_at:new Date().toISOString()}).eq("id",job.id);
      const driveAccess=await refreshDriveToken(admin);
      const safety=await scanDriveVideoSafety(admin,driveAccess,job as Record<string,any>);
      if(safety.flagged){
        await admin.from("mc_lesson_video_upload_jobs").update({status:"failed",video_safety_status:"blocked",video_safety_report_id:safety.reportId,last_error:"AI safety scan detected a potential policy violation. Director review is required before any resubmission.",updated_at:new Date().toISOString()}).eq("id",job.id);
        return json({ok:true,processed:true,blocked:true,job_id:job.id,report_id:safety.reportId});
      }
      const {error:safetyUpdateError}=await admin.from("mc_lesson_video_upload_jobs").update({video_safety_status:"passed",video_safety_scanned_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",job.id);
      if(safetyUpdateError)throw new Error("The video passed scanning but its safety clearance could not be saved. YouTube publication remains on hold.");
    }
    const accessToken=await refreshYoutubeToken(admin);
    let uploadUrl=String(job.youtube_upload_url||"");
    let videoId=String(job.youtube_video_id||"");
    if(!uploadUrl&&!videoId){
      const metadata={snippet:{title:job.title,description:String(job.caption||"").slice(0,5000),tags:Array.isArray(job.tags)?job.tags.slice(0,30):["Mathematics Clinic"],categoryId:"27"},status:{privacyStatus:"unlisted",selfDeclaredMadeForKids:false}};
      const init=await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status&notifySubscribers=false",{method:"POST",headers:{Authorization:"Bearer "+accessToken,"Content-Type":"application/json; charset=UTF-8","X-Upload-Content-Length":String(job.total_bytes),"X-Upload-Content-Type":job.mime_type||"video/webm"},body:JSON.stringify(metadata)});
      if(!init.ok){const detail=await init.json().catch(()=>({}));throw new Error(detail?.error?.message||"YouTube could not initialise the scheduled upload ("+init.status+").");}
      uploadUrl=init.headers.get("Location")||"";
      if(!uploadUrl)throw new Error("YouTube did not return a resumable upload session.");
      await admin.from("mc_lesson_video_upload_jobs").update({youtube_upload_url:uploadUrl,updated_at:new Date().toISOString()}).eq("id",job.id);
    }
    let offset=Number(job.uploaded_bytes)||0;
    const chunkSize=8*1024*1024;
    if(!videoId){
      if(job.storage_backend!=="google_drive"||!job.drive_file_id){
        throw new Error("Lesson video uploads must be staged in Google Drive. Supabase Storage video sources are disabled.");
      }
      const driveAccess=await refreshDriveToken(admin);
      const sourceUrl="https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(String(job.drive_file_id))+"?alt=media";
      for(let part=0;part<4&&offset<Number(job.total_bytes);part++){
      const end=Math.min(offset+chunkSize,Number(job.total_bytes))-1;
      const source=await fetch(sourceUrl,{headers:{Authorization:"Bearer "+driveAccess,Range:"bytes="+offset+"-"+end}});
      if(!source.ok&&source.status!==206)throw new Error("Could not retrieve saved video bytes ("+source.status+").");
      const bytes=new Uint8Array(await source.arrayBuffer());
      if(bytes.length!==end-offset+1)throw new Error("Saved video chunk length did not match the requested range.");
      const response=await fetch(uploadUrl,{method:"PUT",headers:{Authorization:"Bearer "+accessToken,"Content-Type":job.mime_type||"video/webm","Content-Range":"bytes "+offset+"-"+end+"/"+job.total_bytes},body:bytes});
      if(response.status===308){
        const range=response.headers.get("Range")||"";
        const match=range.match(/bytes=0-(\d+)/);
        offset=match?Number(match[1])+1:end+1;
        const percent=Math.min(99.99,offset/Number(job.total_bytes)*100);
        const {error:updateError}=await admin.from("mc_lesson_video_upload_jobs").update({uploaded_bytes:offset,progress_percent:Number(percent.toFixed(2)),status:"uploading",retry_count:0,last_error:null,updated_at:new Date().toISOString()}).eq("id",job.id);
        if(updateError)throw updateError;
        continue;
      }
      if(response.status===200||response.status===201){
        const result=await response.json().catch(()=>({}));
        videoId=String(result.id||"");
        if(!videoId)throw new Error("YouTube finished the transfer but did not return a video ID.");
        offset=Number(job.total_bytes);
        const {error:completedTransferError}=await admin.from("mc_lesson_video_upload_jobs").update({youtube_video_id:videoId,uploaded_bytes:offset,progress_percent:100,updated_at:new Date().toISOString()}).eq("id",job.id);
        if(completedTransferError)throw completedTransferError;
        break;
      }
      const detail=await response.json().catch(()=>({}));
      throw new Error(detail?.error?.message||"YouTube upload chunk failed ("+response.status+").");
      }
    }
    if(!videoId){
      await admin.from("mc_lesson_video_upload_jobs").update({uploaded_bytes:offset,progress_percent:Number(Math.min(99.99,offset/Number(job.total_bytes)*100).toFixed(2)),status:"uploading",updated_at:new Date().toISOString()}).eq("id",job.id);
      return json({ok:true,processed:true,job_id:job.id,progress_percent:Number(Math.min(99.99,offset/Number(job.total_bytes)*100).toFixed(2))});
    }
    if(job.thumbnail_path)await setThumbnail(admin,job.thumbnail_path,videoId,accessToken);
    if(job.target_kind==="counseling"){
      let counselingVideoId=job.counseling_video_id;
      if(!counselingVideoId){
        const {data:existingVideo,error:existingError}=await admin.from("mc_lesson_videos").select("id").eq("youtube_video_id",videoId).maybeSingle();
        if(existingError)throw existingError;
        if(existingVideo)counselingVideoId=existingVideo.id;
        else{
          const {data:newVideo,error:newVideoError}=await admin.from("mc_lesson_videos").insert({youtube_video_id:videoId,title:job.title,description:job.caption||"",created_by:job.user_id,updated_by:job.user_id,is_published:false}).select("id").single();
          if(newVideoError||!newVideo)throw new Error("YouTube upload finished, but creating the Counseling video record failed: "+(newVideoError?.message||"No video record returned."));
          counselingVideoId=newVideo.id;
        }
      }
      const topics=Array.isArray(job.counseling_topic_keys)?job.counseling_topic_keys:[];
      const roles=Array.isArray(job.counseling_audience_roles)&&job.counseling_audience_roles.length?job.counseling_audience_roles:["student","parent","teacher"];
      const topicRows=topics.flatMap((topic_key:string)=>roles.map((audience_role:string)=>({video_id:counselingVideoId,topic_key,audience_role})));
      if(topicRows.length){const {error:topicError}=await admin.from("mc_counseling_video_topics").upsert(topicRows,{onConflict:"video_id,topic_key,audience_role"});if(topicError)throw new Error("YouTube upload finished, but linking the Counseling categories failed: "+topicError.message);}
      const {error:jobLinkError}=await admin.from("mc_lesson_video_upload_jobs").update({counseling_video_id:counselingVideoId}).eq("id",job.id);
      if(jobLinkError)throw jobLinkError;
    }else{
      const {error:unitError}=await admin.from("mc_lesson_units").update({youtube_video_id:videoId,thumbnail_path:job.thumbnail_path||null,source_video_path:job.storage_backend==="google_drive"?null:job.source_path,title:job.title,caption:job.caption,audience_roles:job.audience_roles,academic_levels:job.academic_levels,content_kind:job.content_kind}).eq("id",job.lesson_unit_id);
      if(unitError)throw new Error("YouTube upload finished, but linking the video to the lesson failed: "+unitError.message);
    }
    const {error:doneError}=await admin.from("mc_lesson_video_upload_jobs").update({status:"completed",youtube_video_id:videoId,uploaded_bytes:job.total_bytes,progress_percent:100,completed_at:new Date().toISOString(),last_error:null,updated_at:new Date().toISOString()}).eq("id",job.id);
    if(doneError)throw doneError;
    // Only delete the temporary Drive copy after YouTube returned an ID,
    // the lesson link succeeded, and the queue row is durably completed.
    if(job.storage_backend==="google_drive"&&job.drive_file_id){
      const driveAccess=await refreshDriveToken(admin);
      const check=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(String(job.drive_file_id))+"?fields=id,trashed,size",{headers:{Authorization:"Bearer "+driveAccess}});
      if(check.status!==404){
        if(!check.ok)throw new Error("YouTube upload is complete, but the temporary Drive copy could not be verified for safe cleanup.");
        const driveFile=await check.json().catch(()=>({}));
        if(driveFile.id!==job.drive_file_id||driveFile.trashed===true||Number(driveFile.size)!==Number(job.total_bytes))throw new Error("YouTube upload is complete, but the temporary Drive copy did not pass the cleanup verification. It has been retained.");
        const removed=await fetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(String(job.drive_file_id)),{method:"DELETE",headers:{Authorization:"Bearer "+driveAccess}});
        if(!removed.ok&&removed.status!==404)throw new Error("YouTube upload is complete; temporary Drive cleanup failed and will be retried.");
      }
      const {error:cleanupAuditError}=await admin.from("mc_lesson_video_upload_jobs").update({drive_deleted_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",job.id).eq("status","completed");
      if(cleanupAuditError)throw new Error("Temporary Drive copy was deleted, but cleanup confirmation could not be saved. The worker will reconcile this safely on retry.");
    }
    await admin.from("mc_notifications").insert({
      user_id:job.user_id,category:"Notification",title:"Mathematics Clinic video upload complete",
      body:(job.target_kind==="counseling"?"Your Counseling video \"":"Your lesson video \"")+job.title+"\" has finished uploading to YouTube.",
      payload:{kind:job.target_kind==="counseling"?"counseling_video_upload_complete":"lesson_video_upload_complete",job_id:job.id,lesson_unit_id:job.lesson_unit_id,counseling_video_id:job.counseling_video_id,youtube_video_id:videoId},
      scheduled_for:new Date().toISOString(),is_important:true,idempotency_key:"lesson-video-upload:"+job.id+":completed"
    });
    return json({ok:true,processed:true,job_id:job.id,youtube_video_id:videoId,progress_percent:100});
  }catch(error){
    const message=error instanceof Error?error.message:"Scheduled YouTube upload failed.";
    if(activeJobId){
      const {data:current}=await admin.from("mc_lesson_video_upload_jobs").select("retry_count").eq("id",activeJobId).maybeSingle();
      const retries=(Number(current?.retry_count)||0)+1;
      const expiredSession=/\((404|410)\)/.test(message);
      await admin.from("mc_lesson_video_upload_jobs").update({retry_count:retries,last_error:message,status:retries>=8?"failed":"uploading",...(expiredSession?{youtube_upload_url:null,uploaded_bytes:0,progress_percent:0,youtube_video_id:null}:{}),updated_at:new Date().toISOString()}).eq("id",activeJobId);
      if(retries>=8){
        const {data:failedJob}=await admin.from("mc_lesson_video_upload_jobs").select("user_id,title,lesson_unit_id,target_kind,counseling_video_id").eq("id",activeJobId).maybeSingle();
        if(failedJob)await admin.from("mc_notifications").insert({
          user_id:failedJob.user_id,category:"Important",title:"Mathematics Clinic video upload needs attention",
          body:(failedJob.target_kind==="counseling"?"The scheduled Counseling upload for \"":"The scheduled lesson upload for \"")+failedJob.title+"\" could not finish. Open the video upload centre to review the error and retry.",
          payload:{kind:failedJob.target_kind==="counseling"?"counseling_video_upload_failed":"lesson_video_upload_failed",job_id:activeJobId,lesson_unit_id:failedJob.lesson_unit_id,counseling_video_id:failedJob.counseling_video_id,error:message},
          scheduled_for:new Date().toISOString(),is_important:true,idempotency_key:"lesson-video-upload:"+activeJobId+":failed"
        });
      }
    }
    return json({ok:false,error:message},500);
  }
});
