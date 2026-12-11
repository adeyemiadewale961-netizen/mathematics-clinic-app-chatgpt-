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
  const {data:order,error}=await db.from("mc_assignment_orders").select("id,service_type,level,amount_kobo,status,created_at,assigned_teacher_user_id").eq("id",id).eq("assigned_teacher_user_id",actor).maybeSingle();
  if(error)return {order:null,error:"Could not load assigned work."};
  if(!order)return {order:null,error:"This order is not assigned to your account."};
  if(!permission.allowed_levels.includes(order.level))return {order:null,error:"Your current eligibility does not cover this level."};
  return {order,error:null};
 };
 if(action==="list_my_orders"){
  const {data:orders,error}=await db.from("mc_assignment_orders").select("id,service_type,level,amount_kobo,status,created_at").eq("assigned_teacher_user_id",actor).in("status",["assigned","in_progress","review"]).order("updated_at",{ascending:false}).limit(50);
  if(error)return out({error:"Could not load your assignment queue."},503);
  const enriched=await Promise.all((orders??[]).map(async(order)=>{
   const attachments: {path:string;preview_url:null}[]=[];
   const {data:submission}=await db.from("mc_assignment_solution_submissions").select("id,submission_number,solution_text,status,review_note,created_at").eq("order_id",order.id).eq("teacher_user_id",actor).order("submission_number",{ascending:false}).limit(1).maybeSingle();
   const solutionFiles: {path:string;preview_url:null}[]=[];
   return {...order,attachments,submission:submission?{...submission,attachments:solutionFiles}:null};
  }));
  return out({orders:enriched});
 }
 if(action==="create_solution_upload"){
  return out({error:"Solution media uploads are paused until the Google Drive-only workflow is ready. No file has been uploaded to Supabase."},410);
 }
 if(action==="submit_solution"){
  return out({error:"Teacher solution submission is paused until private Google Drive upload, review and delivery are ready. No solution text or file has been stored."},503);
 }
 return out({error:"Unknown action."},400);
});
