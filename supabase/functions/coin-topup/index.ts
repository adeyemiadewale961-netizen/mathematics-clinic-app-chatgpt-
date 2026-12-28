import { createClient } from "npm:@supabase/supabase-js@2";
const cors={ "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"POST, OPTIONS" };
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const clean=(value:unknown,max=180)=>String(value??"").trim().slice(0,max);
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"POST required."},405);
 const url=Deno.env.get("SUPABASE_URL")??"",anon=Deno.env.get("SUPABASE_ANON_KEY")??"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"",paystack=Deno.env.get("PAYSTACK_SECRET_KEY")??"";
 if(!url||!anon||!service)return reply({error:"Coin purchase service is not configured."},503);
 const token=req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
 if(!token)return reply({error:"Sign in first."},401);
 const authClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:auth,error:authError}=await authClient.auth.getUser(token);
 if(authError||!auth.user)return reply({error:"Your sign-in has expired. Sign in again."},401);
 const user=auth.user;
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const body=await req.json().catch(()=>({})) as Record<string,unknown>;
  const action=clean(body.action,40);
  if(action==="catalog"){
   const {data:settings,error}=await admin.from("mc_coin_wallet_settings").select("small_package_price_kobo,small_package_coins,large_package_price_kobo,large_package_coins,currency").eq("id",true).single();
   if(error||!settings)throw new Error("Coin packages are not configured.");
   const {data:identity}=await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id",user.id).maybeSingle();
   let linkedStudents:Array<{clinic_id:string;full_name:string;academic_level:number|null}>=[];
   if(identity?.clinic_id){
    const {data:account}=await admin.from("mc_clinic_accounts").select("account_role,account_status").eq("clinic_id",identity.clinic_id).maybeSingle();
    let studentClinicIds:string[]=[];
    if(account?.account_status==="active"&&account.account_role==="parent"){
      const {data:links}=await admin.from("mc_parent_child_links").select("child_clinic_id").eq("parent_clinic_id",identity.clinic_id);
      studentClinicIds=(links??[]).map((x)=>x.child_clinic_id);
    }else if(account?.account_status==="active"&&account.account_role==="teacher"){
      const {data:links}=await admin.from("mc_teacher_student_links").select("student_clinic_id").eq("teacher_clinic_id",identity.clinic_id).eq("status","active");
      studentClinicIds=(links??[]).map((x)=>x.student_clinic_id);
    }
    const uniqueIds=[...new Set(studentClinicIds)];
    if(uniqueIds.length){
      const {data:students}=await admin.from("mc_clinic_accounts").select("clinic_id,full_name,academic_level").in("clinic_id",uniqueIds).eq("account_role","student").eq("account_status","active");
      linkedStudents=(students??[]).map((x)=>({clinic_id:x.clinic_id,full_name:x.full_name,academic_level:x.academic_level}));
    }
   }
   return reply({ok:true,packages:[
    {id:"small",price_minor:Number(settings.small_package_price_kobo),coins:Number(settings.small_package_coins),currency:settings.currency},
    {id:"large",price_minor:Number(settings.large_package_price_kobo),coins:Number(settings.large_package_coins),currency:settings.currency}
   ],linked_students:linkedStudents});
  }
  if(action==="initialize"){
   if(!paystack)return reply({error:"Paystack checkout is not configured."},503);
   if(!user.email)return reply({error:"Your account needs an email address to start a secure coin checkout."},409);
   const packageId=clean(body.package_id,12);
   const {data:settings,error:settingsError}=await admin.from("mc_coin_wallet_settings").select("small_package_price_kobo,small_package_coins,large_package_price_kobo,large_package_coins,currency").eq("id",true).single();
   if(settingsError||!settings)throw new Error("Coin packages are not configured.");
   const amount=packageId==="small"?Number(settings.small_package_price_kobo):packageId==="large"?Number(settings.large_package_price_kobo):0;
   const coins=packageId==="small"?Number(settings.small_package_coins):packageId==="large"?Number(settings.large_package_coins):0;
   if(!amount||!coins||settings.currency!=="NGN")return reply({error:"Choose one of the available coin packages."},400);
   let targetUserId=user.id;
   let targetClinicId="";
   if(body.target_clinic_id){
    targetClinicId=clean(body.target_clinic_id,32).toUpperCase().replace(/\s+/g,"");
    const {data:payerIdentity,error:payerIdentityError}=await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id",user.id).maybeSingle();
    if(payerIdentityError||!payerIdentity?.clinic_id)return reply({error:"Your payer identity could not be verified."},403);
    const {data:payerAccount,error:payerAccountError}=await admin.from("mc_clinic_accounts").select("account_role,account_status").eq("clinic_id",payerIdentity.clinic_id).maybeSingle();
    if(payerAccountError||!payerAccount||payerAccount.account_status!=="active")return reply({error:"Your active payer account could not be verified."},403);
    let linked=false;
    if(payerAccount.account_role==="parent"){
      const {data:link,error:linkError}=await admin.from("mc_parent_child_links").select("child_clinic_id")
        .eq("parent_clinic_id",payerIdentity.clinic_id).eq("child_clinic_id",targetClinicId).maybeSingle();
      if(linkError)throw linkError; linked=Boolean(link);
    }else if(payerAccount.account_role==="teacher"){
      const {data:link,error:linkError}=await admin.from("mc_teacher_student_links").select("id")
        .eq("teacher_clinic_id",payerIdentity.clinic_id).eq("student_clinic_id",targetClinicId).eq("status","active").maybeSingle();
      if(linkError)throw linkError; linked=Boolean(link);
    }
    if(!linked)return reply({error:"You can only buy coins for a student linked to your active parent or teacher account."},403);
    const {data:targetIdentity,error:targetError}=await admin.from("mc_clinic_auth_identities").select("user_id").eq("clinic_id",targetClinicId).maybeSingle();
    if(targetError||!targetIdentity?.user_id)return reply({error:"The selected child account could not be verified."},404);
    const {data:targetAccount,error:targetAccountError}=await admin.from("mc_clinic_accounts")
      .select("account_role,account_status").eq("clinic_id",targetClinicId).maybeSingle();
    if(targetAccountError||targetAccount?.account_role!=="student"||targetAccount.account_status!=="active")
      return reply({error:"Only an active student account can receive a coin top-up."},409);
    targetUserId=targetIdentity.user_id;
   }
   const requestId=crypto.randomUUID();
   const reference="MCCOIN-"+crypto.randomUUID().replace(/-/g,"");
   const {error:insertError}=await admin.from("mc_paystack_payments").insert({
    user_id:targetUserId,payer_user_id:user.id,request_id:requestId,reference,amount_kobo:amount,coins,
    currency:settings.currency,status:"pending"
   });
   if(insertError)throw insertError;
   let callbackUrl:string|undefined;
   if(body.return_url){
    const candidate=new URL(String(body.return_url));const origin=req.headers.get("origin");
    if(!origin||candidate.origin!==new URL(origin).origin||(candidate.protocol!=="https:"&&candidate.hostname!=="localhost")){
     await admin.from("mc_paystack_payments").update({status:"failed"}).eq("reference",reference);
     return reply({error:"Return URL must be the current Mathematics Clinic app address."},400);
    }
    candidate.searchParams.set("coin_topup",reference);callbackUrl=candidate.toString();
   }
   const response=await fetch("https://api.paystack.co/transaction/initialize",{
    method:"POST",headers:{Authorization:"Bearer "+paystack,"Content-Type":"application/json"},
    body:JSON.stringify({email:user.email,amount,currency:settings.currency,reference,
      ...(callbackUrl?{callback_url:callbackUrl}:{}),
      channels:["card","bank","ussd","bank_transfer"],
      metadata:{service:"mathematics_clinic_coin_topup",recipient_user_id:targetUserId,recipient_clinic_id:targetClinicId||null,payer_user_id:user.id,coins,package_id:packageId}})
   });
   const initialized=await response.json().catch(()=>null);
   if(!response.ok||initialized?.status!==true||!initialized?.data?.authorization_url){
    await admin.from("mc_paystack_payments").update({status:"failed"}).eq("reference",reference);
    return reply({error:"Paystack could not initialise coin checkout. No coins have been credited."},502);
   }
   await admin.from("mc_paystack_payments").update({authorization_url:initialized.data.authorization_url,access_code:initialized.data.access_code??null}).eq("reference",reference);
   return reply({ok:true,reference,authorization_url:initialized.data.authorization_url,coins,amount_minor:amount,currency:settings.currency,target_clinic_id:targetClinicId||null});
  }
  if(action==="verify"){
   if(!paystack)return reply({error:"Paystack verification is not configured."},503);
   const reference=clean(body.reference,100);
   if(!reference.startsWith("MCCOIN-"))return reply({error:"Invalid coin purchase reference."},400);
   const {data:payment,error:paymentError}=await admin.from("mc_paystack_payments").select("user_id,payer_user_id,reference,amount_kobo,coins,currency,status").eq("reference",reference).maybeSingle();
   if(paymentError)throw paymentError;
   if(!payment||payment.payer_user_id!==user.id)return reply({error:"This coin purchase does not belong to your account."},403);
   if(payment.status==="paid"){
    const {data:wallet}=await admin.from("mc_coin_wallets").select("balance,purchased_balance,earned_balance").eq("user_id",payment.user_id).maybeSingle();
    return reply({ok:true,already_paid:true,coins_credited:payment.coins,...(wallet??{})});
   }
   if(payment.status!=="pending")return reply({error:"This coin purchase is no longer pending."},409);
   const response=await fetch("https://api.paystack.co/transaction/verify/"+encodeURIComponent(reference),{headers:{Authorization:"Bearer "+paystack}});
   const verified=await response.json().catch(()=>null);
   if(!response.ok||verified?.status!==true||verified?.data?.status!=="success"||verified.data.reference!==reference||
      verified.data.amount!==Number(payment.amount_kobo)||verified.data.currency!==payment.currency)
    return reply({error:"Paystack has not confirmed the exact coin payment. Your wallet has not been credited."},409);
   const {data:completed,error:completeError}=await admin.rpc("mc_complete_paystack_payment",{
    p_reference:reference,p_amount_kobo:Number(payment.amount_kobo),p_currency:payment.currency,
    p_gateway_transaction_id:String(verified.data.id),p_gateway_paid_at:verified.data.paid_at??new Date().toISOString()
   });
   if(completeError)throw completeError;
   const {data:wallet,error:walletError}=await admin.from("mc_coin_wallets").select("balance,purchased_balance,earned_balance").eq("user_id",payment.user_id).single();
   if(walletError)throw walletError;
   return reply({ok:true,coins_credited:payment.coins,...wallet,completion:completed});
  }
  return reply({error:"Unsupported coin purchase action."},400);
 }catch(error){return reply({error:error instanceof Error?error.message:"Coin purchase could not be completed."},400);}
});