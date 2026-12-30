import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, content-range, x-mc-upload-session","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const b64=(v:string)=>Uint8Array.from(atob(v),c=>c.charCodeAt(0));
async function decrypt(cipher:string,iv:string,keyText:string){const key=await crypto.subtle.importKey("raw",b64(keyText),"AES-GCM",false,["decrypt"]);return new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:b64(iv)},key,b64(cipher)));}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"POST required"},405);
 const url=Deno.env.get("SUPABASE_URL")||"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"",anon=Deno.env.get("SUPABASE_ANON_KEY")||"",clientId=Deno.env.get("YOUTUBE_CLIENT_ID")||"",clientSecret=Deno.env.get("YOUTUBE_CLIENT_SECRET")||"",enc=Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY")||"";
 if(!url||!service||!anon||!clientId||!clientSecret||!enc)return reply({error:"Teacher examination service is not configured. Check the official YouTube connection and server secrets."},503);
 const bearer=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");if(!bearer)return reply({error:"Sign in required."},401);
 const userClient=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+bearer}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:userError}=await userClient.auth.getUser(bearer);if(userError||!user)return reply({error:"Your session could not be verified."},401);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const uploadSessionId=req.headers.get("x-mc-upload-session")||"";
 const body=uploadSessionId?{}:await req.json().catch(()=>null);if(!uploadSessionId&&(!body||typeof body!=="object"))return reply({error:"Invalid request."},400);
 const action=String(body?.action||"");
 const [{data:roles},{data:identity}] = await Promise.all([
  admin.from("user_roles").select("role,branch_id").eq("user_id",user.id),
  admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id",user.id).maybeSingle()
 ]);
 const isDirector=(roles||[]).some((r:any)=>String(r.role).toLowerCase()==="director"&&r.branch_id==null);
 const isStaff=(roles||[]).some((r:any)=>["admin","lead_admin","lead","manager"].includes(String(r.role).toLowerCase())&&r.branch_id==null);
 const {data:account}=identity?.clinic_id?await admin.from("mc_clinic_accounts").select("account_role,account_status").eq("clinic_id",identity.clinic_id).maybeSingle():{data:null};
 const isTeacher=String(account?.account_role||"").toLowerCase()==="teacher"&&account?.account_status==="active";
 const publisher=async()=>{const {data}=await admin.from("mc_teacher_demo_publication_assignments").select("admin_user_id").eq("admin_user_id",user.id).eq("active",true).maybeSingle();return !!data;};
 const isPublisher=isDirector||((isStaff)&&await publisher());
 const access=async()=>{const {data,error}=await admin.from("mc_youtube_live_connection").select("refresh_token_ciphertext,encryption_iv").eq("singleton",true).maybeSingle();if(error||!data)throw new Error("The official Mathematics Clinic YouTube channel is not connected.");const refresh=await decrypt(data.refresh_token_ciphertext,data.encryption_iv,enc);const res=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,refresh_token:refresh,grant_type:"refresh_token"})});const d=await res.json().catch(()=>({}));if(!res.ok||!d.access_token)throw new Error(d.error_description||"Could not refresh the official YouTube connection.");return String(d.access_token);};
 const yt=async(path:string,token:string,method="GET",payload?:unknown)=>{const r=await fetch("https://www.googleapis.com/youtube/v3/"+path,{method,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},...(payload===undefined?{}:{body:JSON.stringify(payload)})});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d?.error?.message||"YouTube request failed ("+r.status+").");return d;};
 try{
  if(uploadSessionId){
   const range=req.headers.get("Content-Range")||"";
   const rangeParts=range.startsWith("bytes ")?range.slice(6).split("/") : [];
   const bounds=rangeParts[0]?.split("-")||[];
   if(rangeParts.length!==2||bounds.length!==2||![...bounds,rangeParts[1]].every(x=>x.length>0&&Number.isSafeInteger(Number(x))&&Number(x)>=0))return reply({error:"A valid upload byte range is required."},400);
   const start=Number(bounds[0]),end=Number(bounds[1]),total=Number(rangeParts[1]);
   const chunk=new Uint8Array(await req.arrayBuffer());
   if(!chunk.length||chunk.length>4*1024*1024||end-start+1!==chunk.length||total<1)return reply({error:"Upload chunk size or range is invalid."},413);
   const {data:session,error:sessionError}=await admin.from("mc_teacher_demo_upload_sessions").select("*").eq("id",uploadSessionId).eq("user_id",user.id).maybeSingle();
   if(sessionError||!session||session.state!=="uploading"||new Date(session.expires_at).getTime()<Date.now())return reply({error:"This YouTube upload session is invalid or expired."},410);
   if(start!==Number(session.uploaded_bytes)||total!==Number(session.total_bytes)||end>=total)return reply({error:"Upload chunks must be sent in order without gaps."},409);
   const channelToken=await access();
   const pushed=await fetch(session.upload_url,{method:"PUT",headers:{Authorization:"Bearer "+channelToken,"Content-Type":session.mime_type,"Content-Range":range},body:chunk});
   if(pushed.status===308){
    const nextRange=pushed.headers.get("Range")||"";
    const nextOffset=nextRange?Number(nextRange.split("-").pop())+1:end+1;
    const {error:updateError}=await admin.from("mc_teacher_demo_upload_sessions").update({uploaded_bytes:nextOffset}).eq("id",uploadSessionId).eq("uploaded_bytes",start);
    if(updateError)throw updateError;
    return reply({ok:true,complete:false,uploaded_bytes:nextOffset,total_bytes:total});
   }
   const uploaded=await pushed.json().catch(()=>({}));
   if(!pushed.ok||!uploaded.id){await admin.from("mc_teacher_demo_upload_sessions").update({state:"failed"}).eq("id",uploadSessionId);return reply({error:uploaded?.error?.message||"YouTube did not complete the upload."},502);}
   const {error:updateError}=await admin.from("mc_teacher_demo_upload_sessions").update({uploaded_bytes:total,youtube_video_id:uploaded.id,state:"complete"}).eq("id",uploadSessionId).eq("uploaded_bytes",start);
   if(updateError)throw updateError;
   return reply({ok:true,complete:true,video_id:uploaded.id,uploaded_bytes:total});
  }
  if(action==="assign_challenge"){
   if(!isDirector)return reply({error:"Only the Global Director can issue a Teacher Approver Examination."},403);
   const teacherId=String(body.teacher_user_id||"");const hours=Number(body.deadline_hours);const qs=Array.isArray(body.questions)?body.questions:[];
   if(!/^[0-9a-f-]{36}$/i.test(teacherId)||![1,2,24].includes(hours)||qs.length!==3||qs.some((q:any)=>typeof q!=="string"||q.trim().length<5||q.length>1000))return reply({error:"Choose an active teacher, three questions and a 1, 2 or 24 hour deadline."},400);
   const {data:tid}=await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id",teacherId).maybeSingle();
   const {data:ta}=tid?.clinic_id?await admin.from("mc_clinic_accounts").select("account_role,account_status").eq("clinic_id",tid.clinic_id).maybeSingle():{data:null};
   const {data:profile}=await admin.from("mc_teacher_profiles").select("status,reference_id").eq("user_id",teacherId).maybeSingle();
   if(ta?.account_role!=="teacher"||ta.account_status!=="active"||profile?.status!=="approved")return reply({error:"Only an active approved teacher can be assigned this examination."},409);
   const now=new Date();const {error}=await admin.from("mc_teacher_profiles").update({demo_assignment_status:"assigned",demo_assigned_at:now.toISOString(),demo_window_hours:hours,demo_deadline_at:new Date(now.getTime()+hours*3600000).toISOString(),demo_questions:qs,broadcast_access_granted:false,broadcast_access_granted_by:null,broadcast_access_granted_at:null}).eq("user_id",teacherId);
   if(error)throw error;
   await admin.from("mc_teacher_demo_videos").delete().eq("teacher_user_id",teacherId);
   return reply({ok:true,deadline_at:new Date(now.getTime()+hours*3600000).toISOString()});
  }
  if(action==="get_assignment"){
   if(!isTeacher)return reply({error:"This examination submission is for approved teacher accounts only."},403);
   const {data:profile,error}=await admin.from("mc_teacher_profiles").select("status,demo_assignment_status,demo_assigned_at,demo_deadline_at,demo_window_hours,demo_questions").eq("user_id",user.id).maybeSingle();
   if(error||!profile)return reply({error:"Teacher application profile not found."},404);
   const {data:videos}=await admin.from("mc_teacher_demo_videos").select("id,slot,file_name,submitted_at,review_status,youtube_video_id,youtube_url,publication_status").eq("teacher_user_id",user.id).order("slot");
   return reply({ok:true,assignment:profile,videos:videos||[]});
  }
  if(action==="customer_library"){
   if(String(account?.account_role||"").toLowerCase()!=="parent"||account?.account_status!=="active")return reply({error:"This examination library is available to verified parent/customer accounts only."},403);
   const {data:videos,error}=await admin.from("mc_teacher_demo_videos").select("id,slot,teacher_user_id,youtube_video_id,youtube_url,submitted_at").eq("publication_status","approved_public").eq("customer_visible",true).eq("youtube_privacy_status","public").not("youtube_video_id","is",null).order("published_at",{ascending:false}).limit(100);
   if(error)throw error;
   const ids=[...new Set((videos||[]).map((v:any)=>v.teacher_user_id))];
   const {data:profiles}=ids.length?await admin.from("mc_teacher_profiles").select("user_id,display_name").in("user_id",ids):{data:[]};
   return reply({ok:true,videos:(videos||[]).map((v:any)=>({...v,teacher_name:(profiles||[]).find((p:any)=>p.user_id===v.teacher_user_id)?.display_name||"Mathematics Clinic teacher"}))});
  }
  if(action==="create_upload"){
   if(!isTeacher)return reply({error:"Only an active teacher can submit this examination."},403);
   const slot=Number(body.slot),mime=String(body.mime_type||""),size=Number(body.size||0);
   if(!Number.isInteger(slot)||slot<1||slot>3||!["video/mp4","video/webm"].includes(mime)||!Number.isSafeInteger(size)||size<1||size>256*1024*1024*1024)return reply({error:"Choose a valid MP4 or WebM video."},400);
   const {data:p}=await admin.from("mc_teacher_profiles").select("display_name,reference_id,qualification,teacher_type,highest_degree,course_of_study,state_of_residence,years_experience,subjects,status,demo_assignment_status,demo_deadline_at,demo_questions").eq("user_id",user.id).maybeSingle();
   if(p?.status!=="approved"||p.demo_assignment_status!=="assigned"||!p.demo_deadline_at||Date.now()>new Date(p.demo_deadline_at).getTime())return reply({error:"There is no active, in-deadline examination assignment."},410);
   const teacherName=String(p.display_name||"Applicant").trim();
   const teacherInfo=[p.reference_id?"Teacher ID: "+p.reference_id:"",p.teacher_type?"Teacher type: "+p.teacher_type:"",p.qualification?"Qualification: "+p.qualification:"",p.highest_degree?"Highest degree: "+p.highest_degree:"",p.course_of_study?"Course of study: "+p.course_of_study:"",p.state_of_residence?"State: "+p.state_of_residence:"",p.years_experience!=null?"Teaching experience: "+p.years_experience+" years":"",Array.isArray(p.subjects)&&p.subjects.length?"Subjects: "+p.subjects.join(", "):""].filter(Boolean).join("\n");
   const title="Teacher Approver Examination | "+teacherName+" | Video "+slot;
   const description="PUBLIC TEACHER ASSESSMENT VIDEO\n\nThis is an examination video submitted by "+teacherName+" as part of the Mathematics Clinic teacher approver selection process. It is an applicant assessment, not an official Mathematics Clinic lesson or an endorsement that the applicant has been approved.\n\n"+teacherInfo+"\n\nVideo "+slot+" of 3. Teacher review and Global Director confirmation are pending.\n\nThe Mathematics Clinic logo and branding are embedded in the video.";
   const token=await access();
   const response=await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status&notifySubscribers=false",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json; charset=UTF-8","X-Upload-Content-Length":String(size),"X-Upload-Content-Type":mime},body:JSON.stringify({snippet:{title,description,tags:["Mathematics Clinic","Teacher Approver Examination","Teacher assessment"],categoryId:"27"},status:{privacyStatus:"public",selfDeclaredMadeForKids:false,embeddable:true}})});
   if(!response.ok)return reply({error:(await response.json().catch(()=>({})))?.error?.message||"YouTube could not prepare the public upload."},502);
   const uploadUrl=response.headers.get("Location");if(!uploadUrl)return reply({error:"YouTube did not return an upload session."},502);
   const {data:session,error:sessionError}=await admin.from("mc_teacher_demo_upload_sessions").insert({user_id:user.id,slot,upload_url:uploadUrl,mime_type:mime,total_bytes:size}).select("id").single();
   if(sessionError||!session)return reply({error:"YouTube upload started, but its secure session could not be saved."},503);
   return reply({ok:true,session_id:session.id,title,privacy_status:"public",chunk_size:4*1024*1024});
  }
  if(action==="register_upload"){
   if(!isTeacher)return reply({error:"Only an active teacher can register an examination upload."},403);
   const slot=Number(body.slot),videoId=String(body.video_id||""),overlay=body.overlay_verified===true,sessionId=String(body.session_id||"");
   if(!Number.isInteger(slot)||slot<1||slot>3||! /^[A-Za-z0-9_-]{11}$/.test(videoId)||!overlay||!sessionId)return reply({error:"A completed YouTube upload and verified permanent Mathematics Clinic video overlay are required."},400);
   const {data:uploadSession}=await admin.from("mc_teacher_demo_upload_sessions").select("id,slot,youtube_video_id,state").eq("id",sessionId).eq("user_id",user.id).maybeSingle();
   if(!uploadSession||uploadSession.state!=="complete"||uploadSession.youtube_video_id!==videoId||Number(uploadSession.slot)!==slot)return reply({error:"The upload session does not confirm this video."},409);
   const {data:p}=await admin.from("mc_teacher_profiles").select("status,demo_assignment_status,demo_deadline_at").eq("user_id",user.id).maybeSingle();
   if(p?.status!=="approved"||p.demo_assignment_status!=="assigned"||!p.demo_deadline_at||Date.now()>new Date(p.demo_deadline_at).getTime())return reply({error:"The examination deadline has passed or the assignment is inactive."},410);
   const values={teacher_user_id:user.id,slot,drive_file_id:null,file_name:"Teacher Approver Examination "+slot,mime_type:String(body.mime_type||"video/mp4"),size_bytes:Number(body.size||1),submitted_at:new Date().toISOString(),review_status:"pending",youtube_video_id:videoId,youtube_url:"https://www.youtube.com/watch?v="+videoId,youtube_watch_url:"https://www.youtube.com/watch?v="+videoId,youtube_privacy_status:"public",publication_status:"awaiting_teacher_review",overlay_verified:true,overlay_version:"mc-logo-top-v1",upload_completed_at:new Date().toISOString(),customer_visible:false,director_decision:"pending"};
   const {error}=await admin.from("mc_teacher_demo_videos").upsert(values,{onConflict:"teacher_user_id,slot"});if(error)throw error;
   const {data:rows}=await admin.from("mc_teacher_demo_videos").select("slot").eq("teacher_user_id",user.id);
   if((rows||[]).length===3)await admin.from("mc_teacher_profiles").update({demo_assignment_status:"submitted"}).eq("user_id",user.id);
   return reply({ok:true,video_id:videoId,submitted_count:(rows||[]).length});
  }
  if(action==="review_queue"){
   if(!isTeacher)return reply({error:"Teacher account required."},403);
   const {data:assigned}=await admin.from("mc_teacher_demo_review_assignments").select("active").eq("reviewer_user_id",user.id).eq("active",true).maybeSingle();
   if(!assigned)return reply({error:"The Director has not assigned you to the examination review team."},403);
   const {data:videos,error}=await admin.from("mc_teacher_demo_videos").select("id,teacher_user_id,slot,file_name,submitted_at,youtube_video_id,youtube_url,publication_status,positive_vote_count,negative_vote_count,teacher_review_threshold_met").not("youtube_video_id","is",null).neq("teacher_user_id",user.id).in("publication_status",["awaiting_teacher_review","teacher_review_passed","awaiting_director_confirmation"]).order("submitted_at",{ascending:false}).limit(200);
   if(error)throw error;
   const ids=(videos||[]).map((v:any)=>v.id);const {data:reviews}=ids.length?await admin.from("mc_teacher_demo_video_reviews").select("demo_video_id,reviewer_user_id,rating,comment").in("demo_video_id",ids):{data:[]};
   const {data:comments}=ids.length?await admin.from("mc_teacher_demo_video_comments").select("id,demo_video_id,author_display_name,body,created_at,youtube_sync_status").in("demo_video_id",ids).order("created_at"): {data:[]};
   return reply({ok:true,videos:(videos||[]).map((v:any)=>({...v,my_review:(reviews||[]).find((r:any)=>r.demo_video_id===v.id&&r.reviewer_user_id===user.id)||null,reviews:(reviews||[]).filter((r:any)=>r.demo_video_id===v.id),comments:(comments||[]).filter((c:any)=>c.demo_video_id===v.id)}))});
  }
  if(action==="submit_review"){
   if(!isTeacher)return reply({error:"Teacher account required."},403);
   const {data:assigned}=await admin.from("mc_teacher_demo_review_assignments").select("active").eq("reviewer_user_id",user.id).eq("active",true).maybeSingle();if(!assigned)return reply({error:"You are not assigned to review these examinations."},403);
   const id=String(body.video_id||""),rating=String(body.rating||"");if(!["good","very_good","fair","bad"].includes(rating))return reply({error:"Select Good, Very Good, Fair or Bad."},400);
   const {data:video}=await admin.from("mc_teacher_demo_videos").select("id,teacher_user_id,publication_status").eq("id",id).maybeSingle();if(!video||video.teacher_user_id===user.id||!["awaiting_teacher_review","teacher_review_passed","awaiting_director_confirmation"].includes(video.publication_status))return reply({error:"This examination is not available for your review."},409);
   const {error}=await admin.from("mc_teacher_demo_video_reviews").upsert({demo_video_id:id,reviewer_user_id:user.id,rating,comment:String(body.comment||"").trim().slice(0,3000)||null,updated_at:new Date().toISOString()},{onConflict:"demo_video_id,reviewer_user_id"});if(error)throw error;
   const {data:all}=await admin.from("mc_teacher_demo_video_reviews").select("rating").eq("demo_video_id",id);
   const total=(all||[]).length,positive=(all||[]).filter((r:any)=>["good","very_good"].includes(r.rating)).length,negative=total-positive,passed=total>0&&positive/total>=2/3;
   await admin.from("mc_teacher_demo_videos").update({positive_vote_count:positive,negative_vote_count:negative,teacher_review_threshold_met:passed,publication_status:passed?"awaiting_director_confirmation":"awaiting_teacher_review"}).eq("id",id);
   return reply({ok:true,total,positive,negative,threshold_met:passed});
  }
  if(action==="comment"){
   const id=String(body.video_id||""),comment=String(body.comment||"").trim().slice(0,3000);if(!comment)return reply({error:"Write a comment first."},400);
   const {data:v}=await admin.from("mc_teacher_demo_videos").select("id,youtube_video_id,publication_status").eq("id",id).maybeSingle();if(!v?.youtube_video_id)return reply({error:"Video not found."},404);
   if(!isTeacher&&!isDirector)return reply({error:"Teacher or Director account required."},403);
   if(isTeacher){const {data:a}=await admin.from("mc_teacher_demo_review_assignments").select("active").eq("reviewer_user_id",user.id).eq("active",true).maybeSingle();if(!a)return reply({error:"Only assigned teachers can comment during examination review."},403);}
   const {data:profile}=await admin.from("mc_teacher_profiles").select("display_name").eq("user_id",user.id).maybeSingle();
   const {data:c,error}=await admin.from("mc_teacher_demo_video_comments").insert({demo_video_id:id,author_user_id:user.id,author_display_name:profile?.display_name||"Mathematics Clinic reviewer",body:comment,youtube_sync_status:"pending"}).select("id").single();if(error)throw error;
   try{const token=await access();const posted=await yt("commentThreads?part=snippet",token,"POST",{snippet:{videoId:v.youtube_video_id,topLevelComment:{snippet:{textOriginal:comment}}}});await admin.from("mc_teacher_demo_video_comments").update({youtube_comment_id:posted?.id||null,youtube_sync_status:"synced",youtube_sync_error:null}).eq("id",c.id);return reply({ok:true,comment_id:c.id,youtube_synced:true});}
   catch(e){await admin.from("mc_teacher_demo_video_comments").update({youtube_sync_status:"failed",youtube_sync_error:String(e).slice(0,500)}).eq("id",c.id);return reply({ok:true,comment_id:c.id,youtube_synced:false,sync_error:e instanceof Error?e.message:"YouTube comment sync failed"});}
  }
  if(action==="direct_approval_queue"){
   if(!isDirector&&!isStaff)return reply({error:"Only the Global Director or an authorised global administrator can approve trusted teachers."},403);
   const {data:profiles,error}=await admin.from("mc_teacher_profiles").select("user_id,display_name,qualification,subjects,years_experience,highest_degree,course_of_study,state_of_residence,application_submitted_at,created_at,status").eq("status","pending").order("created_at",{ascending:false}).limit(300);
   if(error)throw error;
   const ids=(profiles||[]).map((p:any)=>p.user_id);
   const {data:identities}=ids.length?await admin.from("mc_clinic_auth_identities").select("user_id,clinic_id").in("user_id",ids):{data:[]};
   const clinicIds=(identities||[]).map((i:any)=>i.clinic_id);
   const {data:accounts}=clinicIds.length?await admin.from("mc_clinic_accounts").select("clinic_id,full_name,account_role,account_status").in("clinic_id",clinicIds):{data:[]};
   const queue=(profiles||[]).map((p:any)=>{const identity=(identities||[]).find((i:any)=>i.user_id===p.user_id);const account=(accounts||[]).find((a:any)=>a.clinic_id===identity?.clinic_id);return {...p,clinic_id:identity?.clinic_id||null,full_name:account?.full_name||p.display_name,account_role:account?.account_role||null,account_status:account?.account_status||null};}).filter((p:any)=>p.account_role==="teacher"&&["pending_review","active"].includes(p.account_status));
   return reply({ok:true,teachers:queue});
  }
  if(action==="approve_trusted_teacher"){
   if(!isDirector&&!isStaff)return reply({error:"Only the Global Director or an authorised global administrator can approve a trusted teacher."},403);
   const teacherId=String(body.teacher_user_id||"");
   if(!/^[0-9a-f-]{36}$/i.test(teacherId))return reply({error:"Choose a valid teacher application."},400);
   const {data:identity}=await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id",teacherId).maybeSingle();
   if(!identity?.clinic_id)return reply({error:"The teacher account identity could not be found."},404);
   const {data:teacherAccount}=await admin.from("mc_clinic_accounts").select("clinic_id,account_role,account_status,gender,salutation").eq("clinic_id",identity.clinic_id).maybeSingle();
   if(teacherAccount?.account_role!=="teacher"||!["pending_review","active"].includes(String(teacherAccount.account_status||"")))return reply({error:"Only a pending or active teacher account can use direct trusted approval."},409);
   if(teacherAccount.account_status==="pending_review"&&(!teacherAccount.gender||!teacherAccount.salutation))return reply({error:"The teacher must complete the required account profile before approval."},409);
   const {data:profile}=await admin.from("mc_teacher_profiles").select("status").eq("user_id",teacherId).maybeSingle();
   if(!profile)return reply({error:"Teacher application profile not found."},404);
   if(profile.status!=="pending")return reply({error:"This teacher application is no longer pending."},409);
   const now=new Date().toISOString();
   const {error:profileError}=await admin.from("mc_teacher_profiles").update({status:"approved",approved_by:user.id,approved_at:now,demo_assignment_status:"approved",demo_reviewed_by:user.id,demo_reviewed_at:now,updated_at:now}).eq("user_id",teacherId).eq("status","pending");
   if(profileError)throw profileError;
   if(teacherAccount.account_status==="pending_review"){
    const {error:accountError}=await admin.from("mc_clinic_accounts").update({account_status:"active",updated_at:now}).eq("clinic_id",identity.clinic_id).eq("account_status","pending_review");
    if(accountError){await admin.from("mc_teacher_profiles").update({status:"pending",approved_by:null,approved_at:null,demo_assignment_status:"not_assigned",demo_reviewed_by:null,demo_reviewed_at:null,updated_at:new Date().toISOString()}).eq("user_id",teacherId);throw accountError;}
   }
   return reply({ok:true,teacher_user_id:teacherId,approval_method:"trusted_direct",approved_at:now,message:"Trusted teacher approved directly. The examination videos and teacher-review steps were waived."});
  }
  if(action==="director_dashboard"){
   if(!isPublisher)return reply({error:"Only the Global Director or an assigned publication administrator can view this dashboard."},403);
   const {data:videos,error}=await admin.from("mc_teacher_demo_videos").select("id,teacher_user_id,slot,submitted_at,youtube_video_id,youtube_url,youtube_privacy_status,publication_status,positive_vote_count,negative_vote_count,teacher_review_threshold_met,director_decision,overlay_verified").not("youtube_video_id","is",null).order("submitted_at",{ascending:false}).limit(300);if(error)throw error;
   const ids=(videos||[]).map((v:any)=>v.id);const {data:profiles}=ids.length?await admin.from("mc_teacher_profiles").select("user_id,display_name,reference_id").in("user_id",[...new Set((videos||[]).map((v:any)=>v.teacher_user_id))]):{data:[]};
   const {data:reviews}=ids.length?await admin.from("mc_teacher_demo_video_reviews").select("demo_video_id,reviewer_user_id,rating,comment,created_at").in("demo_video_id",ids):{data:[]};
   const {data:comments}=ids.length?await admin.from("mc_teacher_demo_video_comments").select("id,demo_video_id,author_display_name,body,created_at,youtube_sync_status,youtube_sync_error").in("demo_video_id",ids).order("created_at"): {data:[]};
   return reply({ok:true,videos:(videos||[]).map((v:any)=>({...v,teacher:(profiles||[]).find((p:any)=>p.user_id===v.teacher_user_id)||null,reviews:(reviews||[]).filter((r:any)=>r.demo_video_id===v.id),comments:(comments||[]).filter((c:any)=>c.demo_video_id===v.id)}))});
  }
  if(action==="assign_reviewer"||action==="assign_publisher"){
   if(!isDirector)return reply({error:"Only the Global Director can assign examination staff."},403);
   const target=String(body.user_id||"");if(!/^[0-9a-f-]{36}$/i.test(target))return reply({error:"Choose a valid staff account."},400);
   if(action==="assign_reviewer"){const {data:i}=await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id",target).maybeSingle();const {data:a}=i?.clinic_id?await admin.from("mc_clinic_accounts").select("account_role,account_status").eq("clinic_id",i.clinic_id).maybeSingle():{data:null};if(a?.account_role!=="teacher"||a.account_status!=="active")return reply({error:"Reviewer must be an active teacher."},409);const {error}=await admin.from("mc_teacher_demo_review_assignments").upsert({reviewer_user_id:target,assigned_by:user.id,active:true},{onConflict:"reviewer_user_id"});if(error)throw error;}
   else{const {data:r}=await admin.from("user_roles").select("role,branch_id").eq("user_id",target);if(!(r||[]).some((x:any)=>["admin","lead_admin","lead","manager"].includes(String(x.role).toLowerCase())&&x.branch_id==null))return reply({error:"Choose a global administrator account."},409);const {error}=await admin.from("mc_teacher_demo_publication_assignments").upsert({admin_user_id:target,assigned_by:user.id,active:true},{onConflict:"admin_user_id"});if(error)throw error;}
   return reply({ok:true});
  }
  if(action==="set_youtube_visibility"){
   if(!isDirector)return reply({error:"Only the Global Director can change examination video YouTube visibility."},403);
   const id=String(body.video_id||""),visibility=String(body.visibility||"");
   if(!["public","unlisted","private"].includes(visibility))return reply({error:"Choose public, unlisted or private."},400);
   const {data:v,error}=await admin.from("mc_teacher_demo_videos").select("id,youtube_video_id").eq("id",id).maybeSingle();if(error||!v?.youtube_video_id)return reply({error:"Examination video not found."},404);
   const token=await access();
   const update=await fetch("https://www.googleapis.com/youtube/v3/videos?part=status",{method:"PUT",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({id:v.youtube_video_id,status:{privacyStatus:visibility,selfDeclaredMadeForKids:false,embeddable:true}})});
   if(!update.ok)return reply({error:(await update.json().catch(()=>({})))?.error?.message||"YouTube visibility could not be changed."},502);
   const {error:saveError}=await admin.from("mc_teacher_demo_videos").update({youtube_privacy_status:visibility}).eq("id",id);if(saveError)throw saveError;
   return reply({ok:true,privacy_status:visibility});
  }
  if(action==="confirm_publication"){
   if(!isPublisher)return reply({error:"Only the Global Director or an assigned publication administrator can confirm publication."},403);
   const id=String(body.video_id||"");const decision=String(body.decision||"approve");
   const {data:v}=await admin.from("mc_teacher_demo_videos").select("id,youtube_video_id,teacher_review_threshold_met,overlay_verified,publication_status").eq("id",id).maybeSingle();
   if(!v||!v.youtube_video_id)return reply({error:"Examination video not found."},404);
   if(decision==="approve"&&(!v.teacher_review_threshold_met||!v.overlay_verified))return reply({error:"Publication is blocked until the teacher-review threshold and permanent overlay verification both pass."},409);
   const token=await access();
   const current=await yt("videos?part=snippet,status&id="+encodeURIComponent(v.youtube_video_id),token);
   const item=current.items?.[0];if(!item)return reply({error:"The YouTube video could not be found on the connected channel."},404);
   const now=new Date().toISOString();
   const {error}=await admin.from("mc_teacher_demo_videos").update({youtube_privacy_status:item.status?.privacyStatus||"public",publication_status:decision==="approve"?"approved_public":"rejected",director_decision:decision==="approve"?"approved":"rejected",director_decided_by:user.id,director_decided_at:now,published_at:decision==="approve"?now:null,customer_visible:decision==="approve",reviewed_by:user.id,reviewed_at:now}).eq("id",id);
   if(error)throw error;
   return reply({ok:true,privacy_status:item.status?.privacyStatus||"public",customer_visible:decision==="approve",video_url:"https://www.youtube.com/watch?v="+v.youtube_video_id});
  }
  if(action==="get_staff"){
   if(!isDirector)return reply({error:"Only the Global Director can list assigned examination staff."},403);
   const {data:teachers}=await admin.from("mc_clinic_accounts").select("clinic_id,full_name,account_role,account_status").eq("account_role","teacher").eq("account_status","active").limit(500);
   const ids=(teachers||[]).map((x:any)=>x.clinic_id);const {data:identities}=ids.length?await admin.from("mc_clinic_auth_identities").select("clinic_id,user_id").in("clinic_id",ids):{data:[]};
   const {data:admins}=await admin.from("user_roles").select("user_id,role,branch_id").in("role",["admin","lead_admin","lead","manager"]).is("branch_id",null);
   return reply({ok:true,teachers:(teachers||[]).map((x:any)=>({...x,user_id:(identities||[]).find((i:any)=>i.clinic_id===x.clinic_id)?.user_id||null})).filter((x:any)=>x.user_id),admins:admins||[]});
  }
  return reply({error:"Unknown Teacher Approver Examination action."},400);
 }catch(e){return reply({error:e instanceof Error?e.message:"Teacher examination action failed."},503);}
});
