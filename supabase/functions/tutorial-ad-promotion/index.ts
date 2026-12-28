import { createClient } from "npm:@supabase/supabase-js@2";
const cors={ "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"POST, OPTIONS" };
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const clean=(value:unknown,max=180)=>String(value??"").trim().slice(0,max);
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"POST required."},405);
 const url=Deno.env.get("SUPABASE_URL")??"",anon=Deno.env.get("SUPABASE_ANON_KEY")??"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"",paystack=Deno.env.get("PAYSTACK_SECRET_KEY")??"";
 if(!url||!anon||!service)return reply({error:"Tutorial promotion service is not configured."},503);
 const token=req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
 if(!token)return reply({error:"Sign in first."},401);
 const authClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:auth,error:authError}=await authClient.auth.getUser(token);
 if(authError||!auth.user)return reply({error:"Your sign-in has expired."},401);
 const user=auth.user;
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const body=await req.json().catch(()=>({})) as Record<string,unknown>;
  const action=clean(body.action,40);
  const getStudent=async()=>{
   const {data:identity,error:identityError}=await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id",user.id).maybeSingle();
   if(identityError||!identity?.clinic_id)throw new Error("Your Mathematics Clinic identity could not be verified.");
   const {data:account,error:accountError}=await admin.from("mc_clinic_accounts").select("account_role,account_status,academic_level").eq("clinic_id",identity.clinic_id).maybeSingle();
   if(accountError||account?.account_role!=="student"||account.account_status!=="active")throw new Error("An active student account is required.");
   return {clinicId:identity.clinic_id,level:Number(account.academic_level)};
  };
  if(action==="initialize"){
   if(!paystack||!user.email)return reply({error:"Paystack checkout or teacher email is not configured."},503);
   const sessionId=clean(body.session_id,64);
   const {data:identity,error:identityError}=await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id",user.id).maybeSingle();
   if(identityError||!identity?.clinic_id)return reply({error:"Teacher identity could not be verified."},403);
   const {data:account,error:accountError}=await admin.from("mc_clinic_accounts").select("account_role,account_status,profile_photo_drive_id").eq("clinic_id",identity.clinic_id).maybeSingle();
   if(accountError||account?.account_role!=="teacher"||account.account_status!=="active"||!account.profile_photo_drive_id)return reply({error:"Only an active teacher with a compulsory profile photo can promote a class."},403);
   const {data:session,error:sessionError}=await admin.from("mc_teacher_tutorial_sessions").select("id,teacher_user_id,title,academic_level,starts_at,ends_at,access_mode,payment_status,session_status").eq("id",sessionId).maybeSingle();
   if(sessionError)throw sessionError;
   if(!session||session.teacher_user_id!==user.id)return reply({error:"You can only promote your own tutorial."},403);
   if(session.access_mode!=="public"||session.payment_status!=="paid"||!["scheduled","live"].includes(session.session_status))return reply({error:"Only a paid public tutorial can be promoted."},409);
   if(!session.ends_at||Date.parse(session.ends_at)<=Date.now())return reply({error:"This tutorial has already ended."},409);
   const {data:existing,error:existingError}=await admin.from("mc_teacher_tutorial_ad_campaigns").select("id,campaign_status").eq("session_id",sessionId).eq("campaign_status","active").maybeSingle();
   if(existingError)throw existingError;
   if(existing)return reply({error:"This tutorial already has an active paid promotion."},409);
   const {data:pending,error:pendingError}=await admin.from("mc_teacher_tutorial_ad_campaigns")
    .select("id,payment_reference,authorization_url").eq("session_id",sessionId).eq("campaign_status","pending").maybeSingle();
   if(pendingError)throw pendingError;
   if(pending){
    if(pending.authorization_url)return reply({ok:true,reference:pending.payment_reference,authorization_url:pending.authorization_url,resumed:true,amount_minor:50000,currency:"NGN"});
    return reply({error:"A promotion checkout is already pending. Please retry this same class promotion in a moment."},409);
   }
   const reference="MCTAD-"+crypto.randomUUID().replace(/-/g,"");
   const {error:insertError}=await admin.from("mc_teacher_tutorial_ad_campaigns").insert({
    session_id:sessionId,teacher_user_id:user.id,payment_reference:reference,amount_minor:50000,currency_code:"NGN",
    payment_status:"pending",campaign_status:"pending",starts_at:new Date().toISOString(),ends_at:session.ends_at
   });
   if(insertError)throw insertError;
   let callbackUrl:string|undefined;
   if(body.return_url){
    const candidate=new URL(String(body.return_url));const origin=req.headers.get("origin");
    if(!origin||candidate.origin!==new URL(origin).origin||(candidate.protocol!=="https:"&&candidate.hostname!=="localhost")){
     await admin.from("mc_teacher_tutorial_ad_campaigns").update({payment_status:"failed",campaign_status:"cancelled"}).eq("payment_reference",reference);
     return reply({error:"Return URL must be the current Mathematics Clinic app address."},400);
    }
    candidate.searchParams.set("tutorial_ad",reference);callbackUrl=candidate.toString();
   }
   const checkout=await fetch("https://api.paystack.co/transaction/initialize",{
    method:"POST",headers:{Authorization:"Bearer "+paystack,"Content-Type":"application/json"},
    body:JSON.stringify({email:user.email,amount:50000,currency:"NGN",reference,channels:["card","bank","ussd","bank_transfer"],
      ...(callbackUrl?{callback_url:callbackUrl}:{}),metadata:{service:"teacher_tutorial_ad",session_id:sessionId,teacher_user_id:user.id,price_naira:500}})
   });
   const data=await checkout.json().catch(()=>null);
   if(!checkout.ok||data?.status!==true||!data?.data?.authorization_url){
    await admin.from("mc_teacher_tutorial_ad_campaigns").update({payment_status:"failed",campaign_status:"cancelled"}).eq("payment_reference",reference);
    return reply({error:"Paystack could not start the ₦500 promotion checkout."},502);
   }
   await admin.from("mc_teacher_tutorial_ad_campaigns").update({authorization_url:data.data.authorization_url,updated_at:new Date().toISOString()}).eq("payment_reference",reference);
   return reply({ok:true,reference,authorization_url:data.data.authorization_url,amount_minor:50000,currency:"NGN"});
  }
  if(action==="verify"){
   if(!paystack)return reply({error:"Paystack verification is not configured."},503);
   const reference=clean(body.reference,100);
   if(!reference.startsWith("MCTAD-"))return reply({error:"Invalid promotion payment reference."},400);
   const {data:campaign,error:campaignError}=await admin.from("mc_teacher_tutorial_ad_campaigns").select("id,session_id,teacher_user_id,payment_reference,amount_minor,currency_code,payment_status,campaign_status").eq("payment_reference",reference).maybeSingle();
   if(campaignError)throw campaignError;
   if(!campaign||campaign.teacher_user_id!==user.id)return reply({error:"This promotion does not belong to your teacher account."},403);
   const alreadyActive=campaign.campaign_status==="active";
   if(!alreadyActive&&campaign.payment_status!=="pending")return reply({error:"This promotion payment is no longer pending."},409);
   if(!alreadyActive){
    const response=await fetch("https://api.paystack.co/transaction/verify/"+encodeURIComponent(reference),{headers:{Authorization:"Bearer "+paystack}});
    const verified=await response.json().catch(()=>null);
    if(!response.ok||verified?.status!==true||verified?.data?.status!=="success"||verified.data.reference!==reference||
       verified.data.amount!==50000||verified.data.currency!=="NGN")return reply({error:"Paystack has not confirmed the exact ₦500 promotion payment."},409);
   }
   const {data:session,error:sessionError}=await admin.from("mc_teacher_tutorial_sessions").select("id,title,topic,academic_level,starts_at,ends_at,coin_price,teacher_display_name,teacher_clinic_id,public_link_slug,payment_status,session_status").eq("id",campaign.session_id).maybeSingle();
   if(sessionError)throw sessionError;
   if(!session||session.payment_status!=="paid"||!["scheduled","live"].includes(session.session_status))return reply({error:"The tutorial is no longer available for promotion."},409);
   if(!alreadyActive){
    const {error:updateError}=await admin.from("mc_teacher_tutorial_ad_campaigns").update({
     payment_status:"paid",campaign_status:"active",verified_at:new Date().toISOString(),updated_at:new Date().toISOString()
    }).eq("id",campaign.id).eq("payment_status","pending");
    if(updateError)throw updateError;
   }
   const {data:students,error:studentsError}=await admin.from("mc_clinic_accounts")
    .select("clinic_id").eq("account_role","student").eq("account_status","active").eq("academic_level",session.academic_level).limit(2000);
   if(studentsError)throw studentsError;
   const clinicIds=(students??[]).map((row)=>row.clinic_id);
   const {data:identities,error:identityError}=clinicIds.length?await admin.from("mc_clinic_auth_identities").select("user_id").in("clinic_id",clinicIds):{data:[],error:null};
   if(identityError)throw identityError;
   const recipients=[...new Set((identities??[]).map((row)=>row.user_id))].filter((id)=>id!==user.id);
   const message="A teacher has promoted a live tutorial for your level: "+session.title+" · "+session.topic+". Teacher: "+session.teacher_display_name+". Starts "+new Date(session.starts_at).toLocaleString("en-NG")+". Access: "+(Number(session.coin_price??0)===0?"Free":Number(session.coin_price)+" purchased coins")+". Tap to review the class.";
   if(recipients.length){
    const rows=recipients.map((userId)=>({user_id:userId,category:"teacher",is_important:true,title:"Teacher tutorial available",body:message,
      payload:{type:"teacher_tutorial_ad",campaign_id:campaign.id,session_id:session.id,public_link_slug:session.public_link_slug,
        teacher_display_name:session.teacher_display_name,title:session.title,topic:session.topic,starts_at:session.starts_at,coin_price:session.coin_price},
      scheduled_for:new Date().toISOString(),idempotency_key:"tutorial-ad:"+campaign.id+":"+userId}));
    for(let index=0;index<rows.length;index+=500){
      const {error:noticeError}=await admin.from("mc_notifications").upsert(rows.slice(index,index+500),{onConflict:"idempotency_key",ignoreDuplicates:true});
      if(noticeError)throw noticeError;
    }
    try { await fetch(url+"/functions/v1/onesignal-dispatch",{method:"POST",headers:{apikey:service,Authorization:"Bearer "+service}}); } catch { /* In-app notifications remain available if push delivery is offline. */ }
   }
   return reply({ok:true,activated:true,already_active,recipient_count:recipients.length,amount_minor:50000,currency:"NGN"});
  }
  if(action==="active_for_student"){
   const student=await getStudent();
   const now=new Date().toISOString();
   const {data:campaigns,error:campaignError}=await admin.from("mc_teacher_tutorial_ad_campaigns")
    .select("id,session_id,starts_at,ends_at").eq("campaign_status","active").lte("starts_at",now).gte("ends_at",now).order("created_at",{ascending:false}).limit(10);
   if(campaignError)throw campaignError;
   const ids=(campaigns??[]).map((x)=>x.id);
   const {data:views,error:viewsError}=ids.length?await admin.from("mc_teacher_tutorial_ad_views").select("campaign_id").eq("user_id",user.id).in("campaign_id",ids):{data:[],error:null};
   if(viewsError)throw viewsError;
   const viewed=new Set((views??[]).map((x)=>x.campaign_id));
   for(const campaign of campaigns??[]){
    if(viewed.has(campaign.id))continue;
    const {data:session,error:sessionError}=await admin.from("mc_teacher_tutorial_sessions")
      .select("id,title,topic,academic_level,starts_at,ends_at,coin_price,teacher_display_name,teacher_clinic_id,public_link_slug,session_status,payment_status")
      .eq("id",campaign.session_id).maybeSingle();
    if(sessionError)throw sessionError;
    if(!session||session.academic_level!==student.level||session.payment_status!=="paid"||!["scheduled","live"].includes(session.session_status))continue;
    return reply({ok:true,campaign:{id:campaign.id,...session}});
   }
   return reply({ok:true,campaign:null});
  }
  if(action==="dismiss"){
   const campaignId=clean(body.campaign_id,64);
   const viewAction=body.view_action==="clicked"?"clicked":"dismissed";
   const student=await getStudent();
   const {data:campaign,error:campaignError}=await admin.from("mc_teacher_tutorial_ad_campaigns").select("id").eq("id",campaignId).eq("campaign_status","active").maybeSingle();
   if(campaignError||!campaign)return reply({error:"This promoted tutorial is no longer active."},404);
   const {error:saveError}=await admin.from("mc_teacher_tutorial_ad_views").upsert({campaign_id:campaignId,user_id:user.id,action:viewAction,viewed_at:new Date().toISOString()},{onConflict:"campaign_id,user_id"});
   if(saveError)throw saveError;
   return reply({ok:true,view_action:viewAction});
  }
  if(action==="my_campaigns"){
   const {data:campaigns,error}=await admin.from("mc_teacher_tutorial_ad_campaigns").select("id,session_id,amount_minor,currency_code,payment_status,campaign_status,starts_at,ends_at,created_at").eq("teacher_user_id",user.id).order("created_at",{ascending:false}).limit(30);
   if(error)throw error;
   return reply({ok:true,campaigns:campaigns??[]});
  }
  return reply({error:"Unsupported tutorial promotion action."},400);
 }catch(error){return reply({error:error instanceof Error?error.message:"Tutorial promotion request failed."},400);}
});