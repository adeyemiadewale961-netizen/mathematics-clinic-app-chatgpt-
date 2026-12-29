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
 let b:Record<string,unknown>;try{b=await r.json()}catch{return out({error:"Invalid request."},400)}
 const action=str(b.action,40);
 if(action==="get_lapel_microphone_status"||action==="declare_lapel_microphone"){
  const {data:profile,error}=await db.from("mc_teacher_profiles").select("lapel_microphone_owned,lapel_microphone_verified_at,lapel_microphone_note,status").eq("user_id",actor).maybeSingle();
  if(error)return out({error:"Could not load your teacher equipment declaration."},503);
  if(!profile)return out({error:"Complete your teacher profile first."},404);
  if(action==="get_lapel_microphone_status")return out({microphone:profile});
  if(b.owned!==true)return out({error:"A lapel microphone is a mandatory requirement for Mathematics Clinic teachers. Obtain one before continuing."},409);
  const note=str(b.note,500);
  const {data,error:updateError}=await db.from("mc_teacher_profiles").update({lapel_microphone_owned:true,lapel_microphone_verified_at:null,lapel_microphone_verified_by:null,lapel_microphone_note:note}).eq("user_id",actor).select("lapel_microphone_owned,lapel_microphone_verified_at,lapel_microphone_note").single();
  if(updateError)return out({error:"Could not save your lapel microphone declaration."},503);
  return out({microphone:data,message:"Declaration saved. The Director must verify the lapel microphone before teacher approval."});
 }
 if(action==="list_live_offers"||action==="respond_live_offer"){
  const {data:trust,error:trustError}=await db.from("mc_trusted_live_teachers").select("teacher_user_id").eq("teacher_user_id",actor).eq("trusted",true).is("revoked_at",null).maybeSingle();
  if(trustError)return out({error:"Could not verify live-session trust."},503);
  if(!trust)return out({error:"Only Director-trusted teachers can receive live-session offers."},403);
  if(action==="list_live_offers"){
   const {data:offers,error}=await db.from("mc_live_session_teacher_offers").select("id,booking_id,offered_at,offer_status").eq("teacher_user_id",actor).eq("offer_status","offered").order("offered_at",{ascending:true}).limit(20);
   if(error)return out({error:"Could not load live-session offers."},503);
   const bookings=await Promise.all((offers??[]).map(async(offer)=>{
    const {data:booking}=await db.from("mc_live_session_bookings").select("id,academic_level,academic_stream,subject,topic,session_count,preferred_slots,attachment_drive_file_ids,booking_status,media_mode").eq("id",offer.booking_id).eq("assigned_teacher_user_id",actor).maybeSingle();
    return booking?{offer,booking}:null;
   }));
   return out({offers:bookings.filter(Boolean)});
  }
  const offerId=str(b.offer_id,64),decision=str(b.decision,20);
  if(!uuid(offerId)||!["accept","decline"].includes(decision))return out({error:"Choose a valid live offer response."},400);
  const {data:offer,error:offerError}=await db.from("mc_live_session_teacher_offers").select("id,booking_id,offer_status").eq("id",offerId).eq("teacher_user_id",actor).maybeSingle();
  if(offerError)return out({error:"Could not load this live offer."},503);
  if(!offer||offer.offer_status!=="offered")return out({error:"This live offer is no longer available."},409);
  const {data:booking,error:bookingError}=await db.from("mc_live_session_bookings").select("id,booking_status,attachment_drive_file_ids").eq("id",offer.booking_id).eq("assigned_teacher_user_id",actor).maybeSingle();
  if(bookingError)return out({error:"Could not load live-session details."},503);
  if(!booking||booking.booking_status!=="awaiting_teacher")return out({error:"This live request is no longer awaiting your response."},409);
  if(decision==="accept"&&(booking.attachment_drive_file_ids??[]).length>0)return out({error:"Please wait for the Clinic to provide secure question previews before accepting. Your offer remains open."},409);
  const stamp=new Date().toISOString();
  const {error:responseError}=await db.from("mc_live_session_teacher_offers").update({offer_status:decision==="accept"?"accepted":"declined",responded_at:stamp}).eq("id",offerId).eq("offer_status","offered");
  if(responseError)return out({error:"Your live-session response could not be saved."},503);
  const {error:updateError}=await db.from("mc_live_session_bookings").update({
   booking_status:decision==="accept"?"awaiting_customer_slot":"awaiting_director_selection",
   assigned_teacher_user_id:decision==="accept"?actor:null,updated_at:stamp,
  }).eq("id",booking.id).eq("booking_status","awaiting_teacher");
  if(updateError)return out({error:"Your response was saved, but the booking status could not be updated. Contact the Clinic."},503);
  return out({ok:true,decision,booking_status:decision==="accept"?"awaiting_customer_slot":"awaiting_director_selection"});
 }
 const {data:teacherStage,error:teacherStageError}=await db.rpc("mc_teacher_stage",{p_user_id:actor});if(teacherStageError)return out({error:"Could not verify teacher stage."},503);if(Number(teacherStage??1)<4)return out({error:"Difficult-question work is available only to Stage 4 teachers approved by the Global Director."},403);
 const {data:teacherProfile,error:teacherProfileError}=await db.from("mc_teacher_profiles").select("status").eq("user_id",actor).maybeSingle();if(teacherProfileError)return out({error:"Could not verify teacher approval."},503);if(teacherProfile?.status!=="approved")return out({error:"Teacher work is available only after Director approval."},403);
 const {data:permission,error:permissionError}=await db.from("mc_assignment_teacher_permissions").select("allowed_levels").eq("teacher_user_id",actor).is("revoked_at",null).maybeSingle();
 if(permissionError)return out({error:"Could not verify assignment eligibility."},503);
 if(!permission)return out({error:"You are not currently approved for paid assignment work."},403);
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
