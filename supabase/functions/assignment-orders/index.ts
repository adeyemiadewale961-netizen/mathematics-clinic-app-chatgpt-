import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status=200) => new Response(JSON.stringify(body), {
  status, headers: {...cors,"Content-Type":"application/json","Cache-Control":"no-store"},
});
const clean = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0,max) : "";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok",{headers:cors});
  if (req.method !== "POST") return reply({error:"Method not allowed"},405);
  const url=Deno.env.get("SUPABASE_URL") ?? "";
  const anon=Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const paystack=Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
  if (!url || !anon || !service) return reply({error:"Backend configuration incomplete"},503);
  const token=req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return reply({error:"Sign in to Mathematics Clinic first."},401);
  const authClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:auth,error:authError}=await authClient.auth.getUser(token);
  if (authError || !auth.user) return reply({error:"Your session has expired. Sign in again."},401);
  const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  let body:Record<string,unknown>;
  try { body=await req.json(); } catch { return reply({error:"Invalid request."},400); }
  const action=clean(body.action,30);
  if (action==="create_order") {
    const serviceType=clean(body.service_type,30);
    const question=clean(body.question_text,6000);
    const level=Number(body.level);
    const slots=Array.isArray(body.preferred_slots) ? body.preferred_slots.slice(0,6) : [];
    if (!["picture","recorded_video","live"].includes(serviceType) || question.length<10 || ![1,2,3].includes(level)) {
      return reply({error:"Choose a service, academic level and enter one mathematics question."},400);
    }
    if (serviceType==="live" && slots.length<2) return reply({error:"Choose at least two alternative time slots for a live session."},400);
    if (serviceType!=="live" && slots.length) return reply({error:"Time slots apply only to live sessions."},400);
    const {data:price,error:priceError}=await db.from("mc_assignment_service_prices")
      .select("amount_kobo,enabled").eq("service_type",serviceType).maybeSingle();
    if (priceError) return reply({error:"Service pricing could not be checked."},503);
    if (!price?.enabled || !price.amount_kobo) return reply({error:"This service is not yet open for payment. Please check again later."},409);
    const {data:order,error}=await db.from("mc_assignment_orders").insert({
      customer_user_id:auth.user.id, service_type:serviceType, question_text:question,
      level, amount_kobo:price.amount_kobo, preferred_slots:slots,
    }).select("id,service_type,amount_kobo,currency,status,created_at").single();
    if(error) { console.error("assignment order insert",error); return reply({error:"Your order could not be created."},503); }
    return reply({order});
  }
  if (action==="initialize_payment") {
    if (!paystack) return reply({error:"Online payment is not configured yet. No payment has been taken."},503);
    const orderId=clean(body.order_id,64);
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) return reply({error:"Invalid order."},400);
    const {data:order,error}=await db.from("mc_assignment_orders").select("id,customer_user_id,amount_kobo,currency,status")
      .eq("id",orderId).eq("customer_user_id",auth.user.id).maybeSingle();
    if(error || !order) return reply({error:"Order not found."},404);
    if(order.status!=="awaiting_payment") return reply({error:"This order is not awaiting payment."},409);
    if(!auth.user.email) return reply({error:"Add a verified email address to your Clinic account before payment."},409);
    const reference="MCA-"+crypto.randomUUID().replaceAll("-","");
    const response=await fetch("https://api.paystack.co/transaction/initialize",{
      method:"POST",headers:{"Authorization":`Bearer ${paystack}`,"Content-Type":"application/json"},
      body:JSON.stringify({email:auth.user.email,amount:order.amount_kobo,currency:"NGN",reference,
        callback_url:Deno.env.get("ASSIGNMENT_PAYMENT_CALLBACK_URL") ?? "https://adeyemiadewale961-netizen.github.io/mathematics-clinic-app-chatgpt-/assignments",
        metadata:{order_id:order.id,customer_user_id:auth.user.id,service:"mathematics_clinic_assignment"}})
    });
    const result=await response.json().catch(()=>null);
    if(!response.ok || result?.status!==true || !result?.data?.authorization_url) {
      console.error("Paystack initialize failed",result?.message ?? response.status);
      return reply({error:"Paystack could not start this payment. No payment was taken."},502);
    }
    const {error:updateError}=await db.from("mc_assignment_orders").update({
      payment_reference:reference,status:"payment_pending",updated_at:new Date().toISOString()
    }).eq("id",order.id).eq("status","awaiting_payment");
    if(updateError) return reply({error:"Payment was prepared but the order could not be updated. Contact support before retrying."},503);
    return reply({authorization_url:result.data.authorization_url,reference});
  }
  return reply({error:"Unknown action."},400);
});
