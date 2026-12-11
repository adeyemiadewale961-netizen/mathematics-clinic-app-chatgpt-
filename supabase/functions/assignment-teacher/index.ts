import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const out=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const str=(v:unknown,n:number)=>typeof v==="string"?v.trim().slice(0,n):"";
const uuid=(v:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const safeName=(v:string)=>v.normalize("NFKD").replace(/[^a-zA-Z0-9._-]/g,"_").slice(-90)||"solution";
Deno.serve(async r=>{
 if(r.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(r.method!=="POST")return out({error:"Method not allowed."},405);
 const url=Deno.env.get("SUPABASE_URL")??"",anon=Deno.env.get("SUPABASE_ANON_KEY")??"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
 if(!url||!anon||!service)return out({error:"Backend configuration incomplete."},503);
 const token=r.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
 if(!token)return out({error:"Sign in first."},401);
 const userClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:`Bearer ${token}`}}});
 const {data:userData,error:userError}=await userClient.auth.getUser(token);
 if(userError||!userData.user)return out({error:"Session expired."},401);
 const actor=userData.user.id;
 const {data:isTeacher,error:roleError}=await userClient.rpc("mc_current_user_has_role",{p_roles:["teacher"]});
 if(roleError||isTeacher!==true)return out({error:"Approved teacher account required."},403);
 const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:permission,error:permissionError}=await db.from("mc_assignment_teacher_permissions").select("allowed_levels").eq("teacher_user_id",actor).is("revoked_at",null).maybeSingle();
 if(permissionError)return out({error:"Could not verify assignment eligibility."},503);
 if(!permission)return out({error:"You are not currently approved for paid assignment work."},403);
 let b:Record<string,unknown>;try{b=await r.json()}catch{return out({error:"Invalid request."},400)}
 const action=str(b.action,40);
 const getOrder=async(id:string)=>{
  if(!uuid(id))return {order:null,error:"Invalid order reference."};
  const {data:order,error}=await db.from("mc_assignment_orders").select("id,service_type,question_text,level,amount_kobo,status,created_at,attachment_paths,assigned_teacher_user_id").eq("id",id).eq("assigned_teacher_user_id",actor).maybeSingle();
  if(error)return {order:null,error:"Could not load assigned work."};
  if(!order)return {order:null,error:"This order is not assigned to your account."};
  if(!permission.allowed_levels.includes(order.level))return {order:null,error:"Your current eligibility does not cover this level."};
  return {order,error:null};
 };
 if(action==="list_my_orders"){
  const {data:orders,error}=await db.from("mc_assignment_orders").select("id,service_type,question_text,level,amount_kobo,status,created_at,attachment_paths").eq("assigned_teacher_user_id",actor).in("status",["assigned","in_progress","review"]).order("updated_at",{ascending:false}).limit(50);
  if(error)return out({error:"Could not load your assignment queue."},503);
  const enriched=await Promise.all((orders??[]).map(async(order)=>{
   const attachments=await Promise.all((order.attachment_paths??[]).map(async(path:string)=>{const {data,error}=await db.storage.from("mc-assignment-uploads").createSignedUrl(path,300);return error?{path,preview_url:null}:{path,preview_url:data.signedUrl};}));
   const {data:submission}=await db.from("mc_assignment_solution_submissions").select("id,submission_number,solution_text,status,review_note,created_at").eq("order_id",order.id).eq("teacher_user_id",actor).order("submission_number",{ascending:false}).limit(1).maybeSingle();
   const solutionFiles=submission?await Promise.all((await db.from("mc_assignment_solution_submissions").select("attachment_paths").eq("id",submission.id).maybeSingle()).data?.attachment_paths?.map(async(path:string)=>{const {data,error}=await db.storage.from("mc-assignment-uploads").createSignedUrl(path,300);return error?{path,preview_url:null}:{path,preview_url:data.signedUrl};})??[]):[];
   return {...order,attachments,submission:submission?{...submission,attachments:solutionFiles}:null};
  }));
  return out({orders:enriched});
 }
 if(action==="create_solution_upload"){
  const id=str(b.order_id,64),name=str(b.file_name,180),mime=str(b.mime_type,100);
  const {order,error}=await getOrder(id);if(error)return out({error},404);
  if(!["assigned","in_progress"].includes(order.status))return out({error:"This job is not accepting a new solution file right now."},409);
  if(!["image/jpeg","image/png","image/webp","application/pdf","video/mp4"].includes(mime))return out({error:"Use JPG, PNG, WebP, PDF or MP4."},400);
  const path=`${actor}/${id}/teacher/${crypto.randomUUID()}-${safeName(name)}`;
  const {data,error:uploadError}=await db.storage.from("mc-assignment-uploads").createSignedUploadUrl(path,{upsert:false});
  if(uploadError||!data)return out({error:"Could not prepare a secure upload."},503);
  return out({path,token:data.token});
 }
 if(action==="submit_solution"){
  const id=str(b.order_id,64),solution=str(b.solution_text,12000);
  const paths=Array.isArray(b.attachment_paths)?b.attachment_paths.slice(0,5).map(x=>str(x,500)):[];
  const {order,error}=await getOrder(id);if(error)return out({error},404);
  if(!["assigned","in_progress"].includes(order.status))return out({error:"This job is not ready for solution submission."},409);
  if(solution.length<20)return out({error:"Write at least 20 characters explaining the solution."},400);
  const prefix=`${actor}/${id}/teacher/`;
  if(paths.some(p=>!p.startsWith(prefix)||p.includes("..")||p.includes("\\\\")))return out({error:"A solution attachment path is invalid."},400);
  if(paths.length){
   const {data:objects,error:storageError}=await db.storage.from("mc-assignment-uploads").list(`${actor}/${id}/teacher`,{limit:30});
   if(storageError)return out({error:"Could not verify solution files."},503);
   const found=new Set((objects??[]).map(x=>`${actor}/${id}/teacher/${x.name}`));
   if(paths.some(p=>!found.has(p)))return out({error:"One or more solution files are not uploaded."},400);
  }
  const {data:previous,error:previousError}=await db.from("mc_assignment_solution_submissions").select("submission_number,status").eq("order_id",id).eq("teacher_user_id",actor).order("submission_number",{ascending:false}).limit(1).maybeSingle();
  if(previousError)return out({error:"Could not check your previous submission."},503);
  if(previous&&previous.status!=="revision_requested")return out({error:"A solution is already awaiting review or has been approved."},409);
  const number=(previous?.submission_number??0)+1;
  const {data:submission,error:insertError}=await db.from("mc_assignment_solution_submissions").insert({order_id:id,teacher_user_id:actor,submission_number:number,solution_text:solution,attachment_paths:paths,status:"submitted"}).select("id,submission_number,status,created_at").single();
  if(insertError)return out({error:"Your solution could not be submitted."},503);
  const {error:updateError}=await db.from("mc_assignment_orders").update({status:"review",updated_at:new Date().toISOString()}).eq("id",id).eq("assigned_teacher_user_id",actor).in("status",["assigned","in_progress"]);
  if(updateError){await db.from("mc_assignment_solution_submissions").delete().eq("id",submission.id);return out({error:"Submission could not be queued for review."},503)}
  await db.from("mc_assignment_order_audit").insert({order_id:id,actor_user_id:actor,action:"review_submitted",metadata:{submission_id:submission.id,submission_number:number}});
  return out({submission});
 }
 return out({error:"Unknown action."},400);
});
