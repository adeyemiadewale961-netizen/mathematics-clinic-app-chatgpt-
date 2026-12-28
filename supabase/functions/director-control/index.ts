import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed."},405);
 const token=req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];if(!token)return reply({error:"Sign in first."},401);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service)return reply({error:"Director service is not configured."},503);
 const authClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:auth,error:authError}=await authClient.auth.getUser(token);
 if(authError||!auth.user)return reply({error:"Your session has expired. Sign in again."},401);
 const actorId=auth.user.id,admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 let body:Record<string,unknown>;try{body=await req.json();}catch{return reply({error:"Invalid request body."},400);}
 const {data:directorGrant,error:grantError}=await admin.from("user_roles").select("id").eq("user_id",actorId).eq("role","director").is("branch_id",null).maybeSingle();
 if(grantError)return reply({error:"Director permission could not be verified."},503);
 const isDirector=!!directorGrant;
 const accessChecks:Record<string,string>={check_ai_access:"operations_security.use_director_ai",check_story_access:"advert_media.manage_story_studio"};
 const accessKey=accessChecks[String(body.action)];
 if(accessKey){
  if(isDirector)return reply({allowed:true,can_use_ai:body.action==="check_ai_access",can_manage_story_studio:body.action==="check_story_access"});
  const {data:hasPermission,error:permissionError}=await admin.rpc("mc_has_department_permission",{p_user_id:actorId,p_permission_key:accessKey});
  if(permissionError)return reply({error:"The requested staff permission could not be checked."},503);
  return reply({allowed:Boolean(hasPermission),can_use_ai:body.action==="check_ai_access"&&Boolean(hasPermission),can_manage_story_studio:body.action==="check_story_access"&&Boolean(hasPermission)});
 }
 if(body.action==="my_tasks"){
  const query=admin.from("mc_director_tasks").select("*").order("created_at",{ascending:false}).limit(100);
  const {data:tasks,error}=isDirector
    ? await query.or("assigned_by.eq."+actorId+",assigned_to.eq."+actorId)
    : await query.eq("assigned_to",actorId);
  if(error)return reply({error:"Your assigned tasks could not be loaded."},503);
  const ids=[...new Set((tasks??[]).map((task:Record<string,unknown>)=>String(task.assigned_to)))];
  const links=ids.length?await admin.from("mc_clinic_auth_identities").select("user_id,clinic_id").in("user_id",ids):{data:[],error:null};
  if(links.error)return reply({error:"Task assignee profiles could not be loaded."},503);
  const clinicIds=(links.data??[]).map((row:Record<string,unknown>)=>String(row.clinic_id));
  const profiles=clinicIds.length?await admin.from("mc_clinic_accounts").select("clinic_id,full_name").in("clinic_id",clinicIds):{data:[],error:null};
  if(profiles.error)return reply({error:"Task assignee names could not be loaded."},503);
  const profileMap=new Map((links.data??[]).map((row:Record<string,unknown>)=>[String(row.user_id),profiles.data?.find((p:Record<string,unknown>)=>p.clinic_id===row.clinic_id)?.full_name??"Staff member"]));
  return reply({tasks:(tasks??[]).map((task:Record<string,unknown>)=>({...task,assignee_name:profileMap.get(String(task.assigned_to))??"Staff member"}))});
 }
 if(body.action==="task_update"){
  if(!uuid.test(String(body.task_id??"")))return reply({error:"A valid task is required."},400);
  const status=String(body.status??"");
  if(!["in_progress","blocked","completed"].includes(status))return reply({error:"Choose a valid task status."},400);
  const {data:task,error:taskError}=await admin.from("mc_director_tasks").select("id,assigned_to,status,due_at").eq("id",body.task_id).maybeSingle();
  if(taskError||!task)return reply({error:"Task not found."},404);
  if(!isDirector&&task.assigned_to!==actorId)return reply({error:"Only the assigned staff member or Director can update this task."},403);
  if(!isDirector&&task.status==="completed")return reply({error:"This completed task report is locked. Contact your manager if a correction is required."},409);
  if(!isDirector&&task.due_at&&Date.parse(task.due_at)<Date.now())return reply({error:"The deadline has passed. This task will remain recorded for the monthly report; contact your manager if an exception is required."},409);
  const {data:updated,error:updateError}=await admin.from("mc_director_tasks").update({
    status,...(typeof body.staff_response==="string"?{staff_response:body.staff_response.trim().slice(0,4000)}:{}),
    updated_at:new Date().toISOString(),completed_at:status==="completed"?new Date().toISOString():null,
  }).eq("id",body.task_id).select("*").single();
  if(updateError)return reply({error:"Task update could not be saved."},500);
  if(isDirector&&task.assigned_to!==actorId)await admin.from("mc_notifications").insert({
    user_id:task.assigned_to,category:"staff_task",title:"Task status updated by Director",
    body:"The Director updated the status of one of your assigned tasks to "+status+".",
    payload:{task_id:task.id,status},scheduled_for:new Date().toISOString(),sent_at:new Date().toISOString(),
    idempotency_key:"director-task-update:"+task.id+":"+status+":"+Date.now(),
  });
  return reply({task:updated});
 }
 if(body.action==="customer_menu_layout_get"){
  const menuKey=String(body.menu_key??"");
  if(menuKey!=="home_tiles")return reply({error:"Unknown customer menu."},400);
  const {data,error}=await admin.from("mc_customer_menu_layout").select("item_order,updated_at").eq("menu_key",menuKey).maybeSingle();
  if(error)return reply({error:"Customer menu order could not be loaded."},503);
  let canManage=isDirector;
  if(!canManage){
   const {data:allowed,error:permissionError}=await admin.rpc("mc_has_department_permission",{p_user_id:actorId,p_permission_key:"operations_security.manage_customer_menu"});
   if(permissionError)return reply({error:"Menu permission could not be checked."},503);
   canManage=Boolean(allowed);
  }
  return reply({item_order:data?.item_order??null,can_manage:canManage});
 }
 const isAuditRead=body.action==="audit";
 const financeActions=new Set(["update_finance_settings","set_coin_charging","update_lesson_watch_rewards"]);
 const isMenuSave=body.action==="customer_menu_layout_save";
 if(!isDirector&&(isAuditRead||financeActions.has(String(body.action))||isMenuSave)){
  const permissionKey=isAuditRead?"operations_security.view_audit":isMenuSave?"operations_security.manage_customer_menu":"finance.manage_coin_controls";
  const {data:hasPermission,error:permissionError}=await admin.rpc("mc_has_department_permission",{p_user_id:actorId,p_permission_key:permissionKey});
  if(permissionError)return reply({error:"Department permission could not be verified."},503);
  if(!hasPermission)return reply({error:"Global Director permission or the required department permission is required."},403);
 
}else if(!isDirector)return reply({error:"Global Director permission required."},403);
 if(body.action==="accounts_directory"){
  const {data:accounts,error:accountsError}=await admin.from("mc_clinic_accounts")
   .select("clinic_id,account_role,full_name,profile_photo_url,profile_photo_drive_id,state,country")
   .in("account_role",["student","teacher","parent"]).eq("account_status","active")
   .order("full_name",{ascending:true}).limit(1000);
  if(accountsError)return reply({error:"Student, teacher and parent profiles could not be loaded."},503);
  const photoPaths=new Map<string,string>();
  const storage=admin.storage.from("clinic-profile-photos");
  const {data:folders,error:folderError}=await storage.list("",{limit:1000});
  if(folderError)return reply({error:"Profile-photo storage could not be checked."},503);
  for(const folder of folders??[]){
   if(folder.id!==null||folder.metadata!==null)continue;
   const {data:files}=await storage.list(folder.name,{limit:1000});
   for(const file of files??[]){
    const match=file.name.match(/^(MCA\\d+|MCS\\d+|MCT\\d+)\\.(?:jpg|jpeg|png|webp)$/i);
    if(match)photoPaths.set(match[1].toUpperCase(),folder.name+"/"+file.name);
   }
  }
  const directory=await Promise.all((accounts??[]).map(async(account:Record<string,unknown>)=>{
   let photo=typeof account.profile_photo_url==="string"?account.profile_photo_url:"";
   if(!photo){
    const path=photoPaths.get(String(account.clinic_id).toUpperCase());
    if(path){const {data}=await storage.createSignedUrl(path,3600);photo=data?.signedUrl??"";}
   }
   if(!photo&&typeof account.profile_photo_drive_id==="string"&&/^[A-Za-z0-9_-]{20,}$/.test(account.profile_photo_drive_id)){
    photo="https://drive.google.com/thumbnail?id="+encodeURIComponent(account.profile_photo_drive_id)+"&sz=w256";
   }
   return {clinic_id:account.clinic_id,role:account.account_role,full_name:account.full_name,photo_url:photo||null,state:account.state,country:account.country};
  }));
  return reply({accounts:directory});
 }
 if(body.action==="feature_visibility_overview"){
  const {data,error}=await admin.from("mc_feature_audience_settings").select("feature_key,audience,enabled,updated_at").order("feature_key");
  if(error)return reply({error:"Feature visibility settings could not be loaded."},503);
  return reply({settings:data??[]});
 }
 if(body.action==="customer_menu_layout_save"){
  const menuKey=String(body.menu_key??"");
  const itemOrder=body.item_order;
  const allowedIds=new Set(["nav.home","nav.assignments","assign.vote","nav.chat","assoc","nav.counselor","nav.sponsor","home.analytics","comp.spectator","home.tutorials","live.meet","nav.guide","coins.desk"]);
  if(menuKey!=="home_tiles"||!Array.isArray(itemOrder)||itemOrder.length>30||itemOrder.some((id)=>typeof id!=="string"||!allowedIds.has(id))||new Set(itemOrder).size!==itemOrder.length)
   return reply({error:"The customer menu order contains invalid or duplicate items."},400);
  const {data,error}=await admin.from("mc_customer_menu_layout").upsert({menu_key:menuKey,item_order:itemOrder,updated_by:actorId,updated_at:new Date().toISOString()},{onConflict:"menu_key"}).select("menu_key,item_order,updated_at").single();
  if(error)return reply({error:"Customer menu order could not be saved."},500);
  await admin.from("mc_director_audit_log").insert({actor_user_id:actorId,action:"customer_menu_reordered",target_type:"customer_menu",target_id:menuKey,details:{item_order:itemOrder}});
  return reply({layout:data});
 }
 if(body.action==="set_feature_visibility"){
  const featureKey=String(body.feature_key??"").trim();
  const audience=String(body.audience??"");
  if(!/^[a-z][a-z0-9._-]{1,79}$/.test(featureKey)||!["student","teacher","parent"].includes(audience)||typeof body.enabled!=="boolean")
   return reply({error:"Choose a valid feature, audience and On/Off value."},400);
  const {data,error}=await admin.from("mc_feature_audience_settings").upsert({
   feature_key:featureKey,audience,enabled:body.enabled,updated_by:actorId,updated_at:new Date().toISOString()
  },{onConflict:"feature_key,audience"}).select("feature_key,audience,enabled,updated_at").single();
  if(error)return reply({error:"Feature visibility could not be saved."},500);
  await admin.from("mc_director_audit_log").insert({
   actor_user_id:actorId,action:"feature_audience_visibility_changed",target_type:"feature",
   target_id:featureKey,details:{audience,enabled:body.enabled}
  });
  return reply({setting:data});
 }

 if(body.action==="relationship_settings_overview"){
  const {data,error}=await admin.from("mc_relationship_settings").select("parent_links_enabled,teacher_links_enabled,updated_at").eq("id",true).maybeSingle();
  if(error)return reply({error:"Relationship controls could not be loaded."},503);
  return reply({settings:data??{parent_links_enabled:true,teacher_links_enabled:true}});
 }
 if(body.action==="set_relationship_setting"){
  const key=String(body.setting_key??"");
  if(!["parent_links_enabled","teacher_links_enabled"].includes(key)||typeof body.enabled!=="boolean")
   return reply({error:"Choose a valid parent or teacher connection switch."},400);
  const changes:Record<string,unknown>={[key]:body.enabled,updated_by:actorId,updated_at:new Date().toISOString()};
  const {data,error}=await admin.from("mc_relationship_settings").upsert({id:true,...changes},{onConflict:"id"}).select("parent_links_enabled,teacher_links_enabled,updated_at").single();
  if(error)return reply({error:"The relationship setting could not be saved."},500);
  await admin.from("mc_director_audit_log").insert({actor_user_id:actorId,action:"relationship_connection_setting_changed",target_type:"relationship_setting",target_id:key,details:{enabled:body.enabled}});
  return reply({settings:data});
 }
 if(body.action==="teacher_applications_overview"){
  const {data:profiles,error}=await admin.from("mc_teacher_profiles").select("user_id,display_name,highest_degree,teacher_type,course_of_study,teaches_mathematics,is_science_teacher,solve_difficult_questions_opt_in,lapel_microphone_owned,lapel_microphone_verified_at,status,created_at,application_submitted_at").order("created_at",{ascending:false}).limit(200);
  if(error)return reply({error:"Teacher applications could not be loaded."},503);
  const ids=(profiles??[]).map((row:Record<string,unknown>)=>String(row.user_id));
  const identities=ids.length?await admin.from("mc_clinic_auth_identities").select("user_id,clinic_id").in("user_id",ids).eq("identity_kind","phone_pin"):{data:[],error:null};
  if(identities.error)return reply({error:"Teacher Clinic IDs could not be loaded."},503);
  const clinicIds=(identities.data??[]).map((row:Record<string,unknown>)=>String(row.clinic_id));
  const accounts=clinicIds.length?await admin.from("mc_clinic_accounts").select("clinic_id,account_status,phone,country,state").in("clinic_id",clinicIds):{data:[],error:null};
  if(accounts.error)return reply({error:"Teacher account details could not be loaded."},503);
  const identityByUser=new Map((identities.data??[]).map((row:Record<string,unknown>)=>[String(row.user_id),String(row.clinic_id)]));
  const accountByClinic=new Map((accounts.data??[]).map((row:Record<string,unknown>)=>[String(row.clinic_id),row]));
  return reply({applications:(profiles??[]).map((profile:Record<string,unknown>)=>({ ...profile,clinic_id:identityByUser.get(String(profile.user_id))??"",account:accountByClinic.get(identityByUser.get(String(profile.user_id))??"")??null }))});
 }
 if(body.action==="review_teacher_application"){
  const userId=String(body.user_id??"");
  const decision=String(body.decision??"");
  if(!uuid.test(userId)||!["approve","reject","suspend"].includes(decision))return reply({error:"Choose a teacher and a valid review decision."},400);
  const status=decision==="approve"?"approved":decision==="reject"?"rejected":"suspended";
  if(decision==="approve"){
   const {data:micProfile,error:micError}=await admin.from("mc_teacher_profiles").select("lapel_microphone_owned,lapel_microphone_verified_at").eq("user_id",userId).maybeSingle();
   if(micError||!micProfile)return reply({error:"Teacher microphone status could not be checked."},503);
   if(!micProfile.lapel_microphone_owned||!micProfile.lapel_microphone_verified_at)return reply({error:"Teacher approval requires a lapel microphone declaration and Director verification first."},409);
  }
  const {data:profile,error}=await admin.from("mc_teacher_profiles").update({status,approved_by:decision==="approve"?actorId:null,approved_at:decision==="approve"?new Date().toISOString():null,updated_at:new Date().toISOString()}).eq("user_id",userId).select("user_id,status,display_name,solve_difficult_questions_opt_in,lapel_microphone_owned,lapel_microphone_verified_at").maybeSingle();
  if(error||!profile)return reply({error:"The teacher application could not be updated."},503);
  if(decision==="approve" && profile.solve_difficult_questions_opt_in && profile.lapel_microphone_owned && profile.lapel_microphone_verified_at){
   const {error:solverGrantError}=await admin.from("mc_assignment_teacher_permissions").upsert({
    teacher_user_id:userId,granted_by:actorId,granted_at:new Date().toISOString(),revoked_by:null,revoked_at:null,allowed_levels:[1,2,3]
   },{onConflict:"teacher_user_id"});
   if(solverGrantError)return reply({error:"Teacher approved, but solver access could not be activated. Reopen this application and retry the review."},503);
  }else{
   const {error:solverRevokeError}=await admin.from("mc_assignment_teacher_permissions").update({revoked_by:actorId,revoked_at:new Date().toISOString()}).eq("teacher_user_id",userId).is("revoked_at",null);
   if(solverRevokeError)return reply({error:"Teacher status changed, but existing solver access could not be revoked. Please review the solver permissions."},503);
  }
  if(decision!=="approve"){
   const {data:teacherIdentity}=await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id",userId).eq("identity_kind","phone_pin").maybeSingle();
   if(teacherIdentity?.clinic_id){
    const {data:activeLinks,error:linkReadError}=await admin.from("mc_teacher_student_links").select("id,student_clinic_id").eq("teacher_clinic_id",teacherIdentity.clinic_id).eq("status","active");
    if(linkReadError)return reply({error:"Teacher access was changed, but mentee connections could not be reviewed. Retry the review."},503);
    const {error:linkRevokeError}=await admin.from("mc_teacher_student_links").update({status:"revoked",revoked_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("teacher_clinic_id",teacherIdentity.clinic_id).in("status",["active","pending_confirmation"]);
    if(linkRevokeError)return reply({error:"Teacher access was changed, but mentoring links could not be revoked. Retry the review."},503);
    const studentIdentities=(activeLinks??[]).length?await admin.from("mc_clinic_auth_identities").select("user_id,clinic_id").in("clinic_id",(activeLinks??[]).map((row:Record<string,unknown>)=>String(row.student_clinic_id))).eq("identity_kind","phone_pin"):{data:[],error:null};
    if(!studentIdentities.error&&studentIdentities.data?.length)await admin.from("mc_notifications").insert(studentIdentities.data.map((row:Record<string,unknown>)=>({user_id:row.user_id,category:"teacher_mentoring",title:"Mentoring connection ended",body:"A teacher's mentoring access has been changed by the Director. Your previous tasks and records remain available for reference.",payload:{type:"mentor_link_ended",teacher_clinic_id:teacherIdentity.clinic_id},scheduled_for:new Date().toISOString(),idempotency_key:"mentor-link-ended:"+teacherIdentity.clinic_id+":"+String(row.user_id)+":"+status})));
   }
  }
  const title=decision==="approve"?"Your teacher application has been approved":decision==="reject"?"Your teacher application was not approved":"Your teacher access has been suspended";
  const bodyText=decision==="approve"?"You can now use the Students/Mentees area and request confirmed mentoring links. "+(profile.solve_difficult_questions_opt_in?(profile.lapel_microphone_owned&&profile.lapel_microphone_verified_at?"Your difficult-question solver opt-in is recorded and your solver permission is enabled.":"Your difficult-question solver opt-in is recorded. Paid assignment eligibility remains pending Director-verified lapel microphone and solver permission checks."):"You did not opt in to the difficult-question solver programme.") :decision==="reject"?"Your teacher application was not approved. Please contact Mathematics Clinic support if you need clarification.":"Your teacher mentoring and solver access have been suspended by the Director.";
  await admin.from("mc_notifications").insert({user_id:userId,category:"teacher_application",title,body:bodyText,payload:{type:"teacher_application_review",status,solver_opt_in:profile.solve_difficult_questions_opt_in},scheduled_for:new Date().toISOString(),idempotency_key:"teacher-application-review:"+userId+":"+status+":"+Date.now()});
  await admin.from("mc_director_audit_log").insert({actor_user_id:actorId,action:"teacher_application_reviewed",target_type:"teacher",target_id:userId,details:{status,solver_opt_in:profile.solve_difficult_questions_opt_in}});
  return reply({application:profile});
 }
 const fail=(e:{code?:string;message?:string}|null,fallback:string)=>{if(!e)return null;if(e.code==="42501")return reply({error:"You are not authorised to perform this action."},403);if(e.code==="23505")return reply({error:"That record already exists."},409);if(e.code==="22023")return reply({error:e.message||"The supplied information is invalid."},400);if(e.code==="P0002")return reply({error:"The requested record was not found."},404);if(e.code==="55000")return reply({error:e.message||"The requested state change is not allowed."},409);return reply({error:fallback},500);};
 if(body.action==="task_assignees"){
  const {data:roles,error:rolesError}=await admin.from("user_roles").select("user_id,role,branch_id").in("role",["admin","lead","manager"]).is("branch_id",null).order("created_at",{ascending:false});
  if(rolesError)return reply({error:"Staff list could not be loaded."},503);
  const ids=[...new Set((roles??[]).map((row:Record<string,unknown>)=>String(row.user_id)))];
  const links=ids.length?await admin.from("mc_clinic_auth_identities").select("user_id,clinic_id").in("user_id",ids):{data:[],error:null};
  if(links.error)return reply({error:"Staff identities could not be loaded."},503);
  const clinicIds=(links.data??[]).map((row:Record<string,unknown>)=>String(row.clinic_id));
  const profiles=clinicIds.length?await admin.from("mc_clinic_accounts").select("clinic_id,full_name,email,phone,account_status").in("clinic_id",clinicIds):{data:[],error:null};
  if(profiles.error)return reply({error:"Staff profiles could not be loaded."},503);
  const profileMap=new Map((profiles.data??[]).map((row:Record<string,unknown>)=>[String(row.clinic_id),row]));
  const linkMap=new Map((links.data??[]).map((row:Record<string,unknown>)=>[String(row.user_id),String(row.clinic_id)]));
  const unique=new Map<string,Record<string,unknown>>();
  for(const row of roles??[]){
   const userId=String(row.user_id),profile=profileMap.get(linkMap.get(userId)??"");
   if(!profile||profile.account_status!=="active")continue;
   const previous=unique.get(userId);
   unique.set(userId,{user_id:userId,full_name:profile.full_name,email:profile.email,phone:profile.phone,role:previous?.role??row.role,branch_id:row.branch_id??null});
  }
  return reply({assignees:[...unique.values()]});
 }
 if(body.action==="task_create"){
  const assignedTo=String(body.assigned_to??"");
  const title=typeof body.title==="string"?body.title.trim():"";
  const description=typeof body.description==="string"?body.description.trim():"";
  if(!uuid.test(assignedTo)||title.length<3||title.length>180||description.length<3||description.length>8000)return reply({error:"Choose a staff member and provide a task title and instruction."},400);
  const {data:staffRole,error:staffRoleError}=await admin.from("user_roles").select("id").eq("user_id",assignedTo).in("role",["admin","lead","manager"]).is("branch_id",null).limit(1).maybeSingle();
  if(staffRoleError)return reply({error:"The selected staff permission could not be verified."},503);
  if(!staffRole)return reply({error:"Tasks can only be assigned to an active manager or authorised staff member."},403);
  const dueAt=typeof body.due_at==="string"&&body.due_at?new Date(body.due_at):null;
  if(dueAt&&Number.isNaN(dueAt.getTime()))return reply({error:"The task deadline is invalid."},400);
  const {data:task,error:insertError}=await admin.from("mc_director_tasks").insert({
   title,description,assigned_to:assignedTo,assigned_by:actorId,due_at:dueAt?.toISOString()??null,status:"assigned",
  }).select("*").single();
  if(insertError)return reply({error:"The task could not be assigned."},500);
  const {error:notificationError}=await admin.from("mc_notifications").insert({
   user_id:assignedTo,category:"staff_task",title:"New task from the Director",
   body:title+" — Open your Staff desk to view the instruction.",
   payload:{task_id:task.id,status:"assigned"},scheduled_for:new Date().toISOString(),sent_at:new Date().toISOString(),
   idempotency_key:"director-task-created:"+task.id,
  });
  await admin.from("mc_director_audit_log").insert({
   actor_user_id:actorId,action:"staff_task_assigned",target_type:"staff_task",target_id:task.id,
   details:{assigned_to:assignedTo,title,due_at:task.due_at,notification_created:!notificationError},
  });
  return reply({task,notification_sent:!notificationError},201);
 }
 if(body.action==="overview"){
  const [b,r,s,a,ra,ba,coin,practice,competitions,qb,coinControls]=await Promise.all([admin.from("mc_branches").select("id,branch_code,branch_name,status,created_at").order("branch_name"),admin.from("user_roles").select("id,user_id,role,branch_id,assigned_by,created_at").order("created_at",{ascending:false}).limit(250),admin.from("mc_app_settings").select("*").eq("id",true).single(),admin.from("mc_director_audit_log").select("id,actor_user_id,action,target_type,target_id,details,created_at").order("created_at",{ascending:false}).limit(100),admin.from("role_audit_log").select("id,actor_user_id,target_user_id,action,details,created_at").order("created_at",{ascending:false}).limit(100),admin.from("mc_branch_audit_log").select("id,actor_user_id,branch_id,action,details,created_at").order("created_at",{ascending:false}).limit(100),admin.from("mc_coin_wallet_settings").select("*").eq("id",true).single(),admin.from("mc_practice_settings").select("*").eq("id",true).single(),admin.from("mc_competitions").select("id,title,competition_tier,state_code,status,current_stage,scheduled_start,timezone").order("created_at",{ascending:false}).limit(100),admin.from("mc_question_bank_settings").select("*").eq("id",true).single(),admin.from("mc_coin_charge_controls").select("*").eq("id",true).single()]);
  const issue=fail(b.error||r.error||s.error||a.error||ra.error||ba.error||coin.error||practice.error||competitions.error||qb.error||coinControls.error,"Director overview could not be loaded.");if(issue)return issue;
  const audit=[...(a.data||[]),...(ra.data||[]).map(x=>({...x,target_type:"role",target_id:x.target_user_id,details:{...x.details,target_user_id:x.target_user_id}})),...(ba.data||[]).map(x=>({...x,target_type:"branch",target_id:x.branch_id}))].sort((x,y)=>Date.parse(y.created_at)-Date.parse(x.created_at)).slice(0,100);
  const links=await admin.from("mc_clinic_auth_identities").select("user_id,clinic_id");
  if(links.error)return reply({error:"Clinic identities could not be loaded."},503);
  const ids=[...new Set((links.data||[]).map(x=>x.user_id))],clinicIds=[...new Set((links.data||[]).map(x=>x.clinic_id))];
  const profiles=clinicIds.length?await admin.from("mc_clinic_accounts").select("clinic_id,full_name,email,phone,account_role,account_status,state,country").in("clinic_id",clinicIds):{data:[],error:null};
  if(profiles.error)return reply({error:"Staff profiles could not be loaded."},503);
  const clinicByUser=new Map((links.data||[]).map(x=>[x.user_id,x.clinic_id])),profileByClinic=new Map((profiles.data||[]).map(x=>[x.clinic_id,x]));
  const staff=ids.map(user_id=>({user_id,account:profileByClinic.get(clinicByUser.get(user_id)||"")||null,grants:(r.data||[]).filter(x=>x.user_id===user_id)}));
  return reply({branches:b.data||[],staff,settings:s.data,finance:{coin_settings:coin.data,practice_settings:practice.data,coin_controls:coinControls.data},competitions:competitions.data||[],question_bank:qb.data,audit});
 }
 if(body.action==="create_branch"){
  const code=typeof body.branch_code==="string"?body.branch_code:"",name=typeof body.branch_name==="string"?body.branch_name:"";
  if(!/^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/.test(code.trim())||name.trim().length<2||name.trim().length>120)return reply({error:"Enter a valid branch code and branch name."},400);
  const {data,error}=await admin.rpc("mc_create_branch_with_audit",{p_actor_user_id:actorId,p_branch_code:code,p_branch_name:name}),issue=fail(error,"Branch could not be created.");return issue||reply({branch:data},201);
 }
 if(body.action==="update_branch"){
  const id=typeof body.branch_id==="string"?body.branch_id:"",status=body.status,name=body.branch_name===null?null:typeof body.branch_name==="string"?body.branch_name:null;
  if(!uuid.test(id)||!["active","archived"].includes(String(status)))return reply({error:"A valid branch and status are required."},400);
  const {data,error}=await admin.rpc("mc_director_update_branch_with_audit",{p_actor_user_id:actorId,p_branch_id:id,p_branch_name:name,p_status:status}),issue=fail(error,"Branch could not be updated.");return issue||reply({branch:data});
 }
 if(body.action==="assign_role"){
  const userId=typeof body.user_id==="string"?body.user_id:"",role=body.role,branchId=body.branch_id===null?null:typeof body.branch_id==="string"?body.branch_id:null;
  if(!uuid.test(userId)||!["lead","admin","teacher","student","parent"].includes(String(role))||(branchId!==null&&!uuid.test(branchId)))return reply({error:"Valid staff, role and branch details are required."},400);
  if(role==="admin"&&!branchId)return reply({error:"Branch Admin must be assigned to a specific active branch."},400);
  if(role==="lead"&&branchId)return reply({error:"Lead Admin is a global role; clear the branch selection."},400);
  const {data,error}=await admin.rpc("assign_user_role_with_audit",{p_actor_user_id:actorId,p_target_user_id:userId,p_role:role,p_branch_id:branchId}),issue=fail(error,"Role could not be assigned.");return issue||reply({assignment:data},201);
 }
 if(body.action==="revoke_role"){
  const id=Number(body.assignment_id);if(!Number.isSafeInteger(id)||id<1)return reply({error:"A valid role assignment is required."},400);
  const {data,error}=await admin.rpc("mc_revoke_user_role_with_audit",{p_actor_user_id:actorId,p_role_assignment_id:id}),issue=fail(error,"Role could not be revoked.");return issue||reply({result:data});
 }
 if(body.action==="feature_plan_overview"){
  const [features,subscription]=await Promise.all([
   admin.from("mc_feature_plan_settings").select("feature_key,display_name,category,access_tier,updated_at").order("category").order("display_name"),
   admin.from("mc_subscription_plan_settings").select("monthly_price_kobo,currency,subscriptions_enabled,updated_at").eq("id",true).maybeSingle()
  ]);
  const issue=fail(features.error||subscription.error,"Feature plan settings could not be loaded.");
  return issue||reply({features:features.data||[],subscription:subscription.data||null});
 }
 if(body.action==="set_feature_tier"){
  const key=typeof body.feature_key==="string"?body.feature_key:"",tier=body.access_tier;
  if(!/^[a-z][a-z0-9_]{1,63}$/.test(key)||!["free","pro"].includes(String(tier)))return reply({error:"Choose a listed feature and either Free or Pro."},400);
  const {data,error}=await admin.rpc("mc_director_set_feature_tier",{p_actor_user_id:actorId,p_feature_key:key,p_access_tier:tier});
  const issue=fail(error,"Feature access tier could not be saved.");return issue||reply({feature:data});
 }
 if(body.action==="set_subscription_price"){
  const price=body.monthly_price_kobo;
  if(price!==null&&(!Number.isSafeInteger(price)||price<100||price>100000000))return reply({error:"Enter a valid monthly subscription price in kobo, or leave it blank."},400);
  const {data,error}=await admin.rpc("mc_director_set_subscription_price",{p_actor_user_id:actorId,p_monthly_price_kobo:price});
  const issue=fail(error,"Subscription price draft could not be saved.");return issue||reply({subscription:data});
 }
 if(body.action==="update_settings"){
  if(!body.changes||typeof body.changes!=="object"||Array.isArray(body.changes))return reply({error:"Settings changes are required."},400);
  const {data,error}=await admin.rpc("mc_director_update_app_settings",{p_actor_user_id:actorId,p_changes:body.changes}),issue=fail(error,"App settings could not be saved.");return issue||reply({settings:data});
 }
 if(body.action==="update_finance_settings"){
  if(!body.changes||typeof body.changes!=="object"||Array.isArray(body.changes))return reply({error:"Finance changes are required."},400);
  const {data,error}=await admin.rpc("mc_director_update_finance_settings",{p_actor_user_id:actorId,p_changes:body.changes}),issue=fail(error,"Finance settings could not be saved.");return issue||reply({finance:data});
 }
 if(body.action==="update_question_bank_settings"){
  if(!body.changes||typeof body.changes!=="object"||Array.isArray(body.changes))return reply({error:"Question-bank changes are required."},400);
  const {data,error}=await admin.rpc("mc_director_update_question_bank_settings",{p_actor_user_id:actorId,p_changes:body.changes}),issue=fail(error,"Question-bank settings could not be saved.");return issue||reply({question_bank:data});
 }
 if(body.action==="set_coin_charging"){
  if(typeof body.enabled!=="boolean")return reply({error:"A boolean charging state is required."},400);
  const {data,error}=await admin.rpc("mc_director_set_coin_charging",{p_actor_user_id:actorId,p_enabled:body.enabled}),issue=fail(error,"Coin charging control could not be updated.");return issue||reply({coin_controls:data});
 }
 if(body.action==="update_lesson_watch_rewards"){
  if(typeof body.enabled!=="boolean"||!Number.isInteger(body.coins_per_hour)||Number(body.coins_per_hour)<0||Number(body.coins_per_hour)>10000)return reply({error:"Choose whether rewards are enabled and a whole-number coin amount per watch hour."},400);
  const {data,error}=await admin.rpc("mc_director_update_lesson_watch_rewards",{p_actor_user_id:actorId,p_enabled:body.enabled,p_coins_per_hour:Number(body.coins_per_hour)}),issue=fail(error,"Lesson watch rewards could not be updated.");return issue||reply({coin_controls:data});
 }
 if(body.action==="set_competition_status"){
  const id=typeof body.competition_id==="string"?body.competition_id:"",action=body.competition_action,reason=typeof body.reason==="string"?body.reason.trim():"";
  if(!uuid.test(id)||!["pause","resume"].includes(String(action))||reason.length<10||reason.length>500)return reply({error:"Select a competition, action and enter a reason of 10 to 500 characters."},400);
  const {data,error}=await admin.rpc("mc_director_set_competition_status",{p_actor_user_id:actorId,p_competition_id:id,p_action:action,p_reason:reason}),issue=fail(error,"Competition control could not be completed.");return issue||reply({result:data});
 }
 if(body.action==="admin_permissions"){
  const [catalog,grants]=await Promise.all([admin.from("mc_admin_permission_catalog").select("permission_key,department_key,display_name,description,sensitive,active").eq("active",true).order("department_key").order("permission_key"),admin.from("mc_admin_permission_grants").select("id,user_id,permission_key,granted_by,granted_at,grant_note").is("revoked_at",null).order("granted_at",{ascending:false})]);
  const issue=fail(catalog.error||grants.error,"Department permissions could not be loaded.");return issue||reply({permissions:catalog.data||[],grants:grants.data||[]});
 }
 if(body.action==="set_admin_permission"){
  const userId=typeof body.user_id==="string"?body.user_id:"",permissionKey=typeof body.permission_key==="string"?body.permission_key:"",granted=body.granted,note=typeof body.note==="string"?body.note:"";
  if(!uuid.test(userId)||! /^[a-z][a-z0-9_.]{1,95}$/.test(permissionKey)||typeof granted!=="boolean"||note.length>500)return reply({error:"Valid target, permission, grant state, and optional note are required."},400);
  const {data,error}=await admin.rpc("mc_director_set_admin_permission",{p_actor_user_id:actorId,p_target_user_id:userId,p_permission_key:permissionKey,p_granted:granted,p_note:note});
  const issue=fail(error,"Department permission could not be changed.");return issue||reply({permission_grant:data});
 }
 if(body.action==="audit"){
  const [a,r,b]=await Promise.all([admin.from("mc_director_audit_log").select("id,actor_user_id,action,target_type,target_id,details,created_at").order("created_at",{ascending:false}).limit(200),admin.from("role_audit_log").select("id,actor_user_id,target_user_id,action,details,created_at").order("created_at",{ascending:false}).limit(200),admin.from("mc_branch_audit_log").select("id,actor_user_id,branch_id,action,details,created_at").order("created_at",{ascending:false}).limit(200)]);
  const issue=fail(a.error||r.error||b.error,"Audit history could not be loaded.");if(issue)return issue;
  const audit=[...(a.data||[]),...(r.data||[]).map(x=>({...x,target_type:"role",target_id:x.target_user_id,details:{...x.details,target_user_id:x.target_user_id}})),...(b.data||[]).map(x=>({...x,target_type:"branch",target_id:x.branch_id}))].sort((x,y)=>Date.parse(y.created_at)-Date.parse(x.created_at)).slice(0,200);
  return reply({audit});
 }
 return reply({error:"Unsupported Director action."},400);
});