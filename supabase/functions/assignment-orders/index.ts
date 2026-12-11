import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const out=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const str=(v:unknown,n:number)=>typeof v==="string"?v.trim().slice(0,n):"";
async function getLinkedChildren(db:ReturnType<typeof createClient>,parentUserId:string){const {data:identity,error:identityError}=await db.from("mc_clinic_identity_links").select("clinic_id").eq("user_id",parentUserId).maybeSingle();if(identityError)throw identityError;if(!identity)return [];const {data:account,error:accountError}=await db.from("mc_clinic_accounts").select("account_role").eq("clinic_id",identity.clinic_id).maybeSingle();if(accountError)throw accountError;if(account?.account_role!=="parent")return [];const {data:links,error:linksError}=await db.from("mc_parent_child_links").select("child_clinic_id").eq("parent_clinic_id",identity.clinic_id);if(linksError)throw linksError;const clinicIds=(links??[]).map((x:{child_clinic_id:string})=>x.child_clinic_id);if(!clinicIds.length)return [];const [{data:accounts,error:accountsError},{data:identities,error:identitiesError}]=await Promise.all([db.from("mc_clinic_accounts").select("clinic_id,full_name,academic_level").in("clinic_id",clinicIds),db.from("mc_clinic_identity_links").select("clinic_id,user_id").in("clinic_id",clinicIds)]);if(accountsError||identitiesError)throw accountsError??identitiesError;const userByClinic=new Map((identities??[]).map((x:{clinic_id:string;user_id:string})=>[x.clinic_id,x.user_id]));return (accounts??[]).map((x:{clinic_id:string;full_name:string;academic_level:number|null})=>({user_id:userByClinic.get(x.clinic_id)??null,full_name:x.full_name,academic_level:x.academic_level})).filter((x:{user_id:string|null})=>Boolean(x.user_id))}
Deno.serve(async r=>{if(r.method==="OPTIONS")return new Response("ok",{headers:cors});if(r.method!=="POST")return out({error:"Method not allowed"},405);
const url=Deno.env.get("SUPABASE_URL")??"",anon=Deno.env.get("SUPABASE_ANON_KEY")??"",key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
if(!url||!anon||!key)return out({error:"Backend configuration incomplete"},503);
const token=r.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];if(!token)return out({error:"Sign in first."},401);
const ac=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}}),{data:a,error:ae}=await ac.auth.getUser(token);if(ae||!a.user)return out({error:"Session expired. Sign in again."},401);
const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});let b:Record<string,unknown>;try{b=await r.json()}catch{return out({error:"Invalid request."},400)}
if(b.action==="list_linked_children"){try{return out({children:await getLinkedChildren(db,a.user.id)})}catch(e){console.error("assignment linked children lookup failed",e);return out({error:"Could not load linked children."},503)}}
if(b.action==="portal_status")return out({orders_open:false,payment_provider:null,reason:"Drive-only assignment intake and delivery are still being completed."});if(b.action==="get_solution"){
 const id=str(b.order_id,64);
 if(!/^[0-9a-f-]{36}$/i.test(id))return out({error:"Invalid order reference."},400);
 const {data:order,error}=await db.from("mc_assignment_orders").select("id,customer_user_id,learner_user_id,service_status,delivery_channel,delivery_url").eq("id",id).maybeSingle();
 if(error)return out({error:"Could not verify order access."},503);
 if(!order||![order.customer_user_id,order.learner_user_id].includes(a.user.id))return out({error:"This order is not linked to your account."},403);
 if(order.service_status!=="delivered")return out({error:"Your solution is still Pending until private delivery is complete."},409);
 return out({error:"Private Google Drive streaming delivery is not enabled yet. The system will not fall back to reading solution content from Supabase."},503);
}
if(b.action==="create_order")return out({error:"Assignment intake is paused until private Google Drive question upload, teacher review and customer delivery are ready. No question text, file or order has been stored or created."},503);
if(b.action==="attach_uploads")return out({error:"Supabase file uploads are not accepted for assignment questions. The private Google Drive-only upload route is not released yet."},410);
if(b.action==="initialize_payment")return out({error:"Assignment payments are not open. No payment has been initiated or taken."},503);
return out({error:"Unknown action."},400)});
