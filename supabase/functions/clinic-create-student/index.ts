import { createClient } from "npm:@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";

const headers={ "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"POST, OPTIONS" };
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...headers,"Content-Type":"application/json","Cache-Control":"no-store"}});
const digits=(v:unknown)=>typeof v==="string"?v.replace(/[^0-9]/g,""):"";
const syntheticEmail=(id:string)=>`created-${id.toLowerCase()}@accounts.mathematicsclinic.invalid`;
const authPassword=async(id:string)=>{const secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);const sig=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode("mathematics-clinic-phone-pin-session-v1:"+id));return Array.from(new Uint8Array(sig),b=>b.toString(16).padStart(2,"0")).join("");};

Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers});
 if(req.method!=="POST")return json({error:"Method not allowed."},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service)return json({error:"Account creation is not configured."},503);
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
 if(!token)return json({error:"Sign in to create a student account."},401);
 const authClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:auth,error:authError}=await authClient.auth.getUser(token);
 if(authError||!auth.user)return json({error:"Your sign-in could not be verified."},401);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 let b:Record<string,unknown>;try{b=await req.json();}catch{return json({error:"Invalid student details."},400);}
 const {data:identity}=await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id",auth.user.id).maybeSingle();
 const {data:creator}=identity?.clinic_id?await admin.from("mc_clinic_accounts").select("clinic_id,account_role,account_status,full_name,phone").eq("clinic_id",identity.clinic_id).maybeSingle():{data:null};
 if(!creator||creator.account_status!=="active"||!["parent","teacher"].includes(creator.account_role))return json({error:"Only an active parent or teacher can create a student account."},403);
 const {data:settings}=await admin.from("mc_relationship_settings").select("parent_links_enabled,teacher_links_enabled").eq("id",true).maybeSingle();
 if(creator.account_role==="parent"&&settings?.parent_links_enabled===false)return json({error:"Parent–student connections are currently disabled by the Director."},403);
 if(creator.account_role==="teacher"&&settings?.teacher_links_enabled===false)return json({error:"Teacher–student connections are currently disabled by the Director."},403);
 const fullName=typeof b.full_name==="string"?b.full_name.trim():"";
 const phone=digits(b.phone),pin=typeof b.pin==="string"?b.pin:"";
 const gender=b.gender,year=Number(b.birth_year),month=Number(b.birth_month),day=Number(b.birth_day),level=Number(b.academic_level);
 const country=typeof b.country==="string"?b.country.trim():"",state=typeof b.state==="string"?b.state.trim():"";
 const track=b.academic_track===""||b.academic_track==null?null:b.academic_track;
 const dob=new Date(Date.UTC(year,month-1,day)),now=new Date();let age=now.getUTCFullYear()-year;if(now.getUTCMonth()+1<month||(now.getUTCMonth()+1===month&&now.getUTCDate()<day))age--;const registryAge=2026-year;
 const validDob=Number.isInteger(year)&&Number.isInteger(month)&&Number.isInteger(day)&&year>=1900&&year<=now.getUTCFullYear()&&month>=1&&month<=12&&day>=1&&day<=31&&dob.getUTCFullYear()===year&&dob.getUTCMonth()+1===month&&dob.getUTCDate()===day;
 if(fullName.length<2||fullName.length>160||phone.length<8||phone.length>15||!/^\d{4}$/.test(pin)||!["Male","Female"].includes(String(gender))||!validDob||age<5||age>99||![1,2,3].includes(level)||country.length<2||country.length>100||(level===3&&!["Science","Commercial","Arts"].includes(String(track)))||(level!==3&&track!==null))return json({error:"Complete the student's name, phone, four-digit PIN, date of birth, gender, country and academic level correctly."},400);
 if(b.terms_accepted!==true)return json({error:"The student Terms, Privacy and Payments policies must be accepted before account creation."},400);
 const ownChild=b.is_own_child===true,link=b.link_to_creator===true;
 if(creator.account_role==="parent"&&typeof b.is_own_child!=="boolean")return json({error:"Answer whether this is your child."},400);
 if(creator.account_role==="teacher"&&typeof b.is_under_teaching!=="boolean")return json({error:"Answer whether this student is under your teaching."},400);
 if(typeof b.link_to_creator!=="boolean")return json({error:"Choose whether to link this student to your account."},400);
 const guardian=age<18;
 const guardianName=creator.full_name,guardianPhone=creator.phone||"";
 if(guardian&&(guardianName.length<2||digits(guardianPhone).length<8))return json({error:"The creating adult's registered name and phone must be available for minor consent."},400);
 const random=crypto.randomUUID();
 const authEmail=syntheticEmail(random);
 const {data:created,error:createError}=await admin.auth.admin.createUser({email:authEmail,email_confirm:true,password:crypto.randomUUID()+crypto.randomUUID(),user_metadata:{full_name:fullName,phone_number:phone,clinic_auth_method:"phone_pin",created_by_clinic_id:creator.clinic_id}});
 if(createError||!created.user)return json({error:"The student's secure sign-in identity could not be created. Check for duplicate account details."},409);
 let clinicId="";
 const rollback=async()=>{await admin.auth.admin.deleteUser(created.user.id);};
 try{
  const hash=await bcrypt.hash(pin,12);
  const {data:account,error:accountError}=await admin.rpc("mc_register_phone_pin_account_with_track",{p_user_id:created.user.id,p_role:"student",p_full_name:fullName,p_phone:phone,p_email:null,p_gender:gender,p_salutation:null,p_age:registryAge,p_birth_year:year,p_birth_day:day,p_birth_month:month,p_academic_level:level,p_academic_track:track,p_state:state||null,p_country:country,p_pin_hash:hash});
  if(accountError||account?.ok!==true||typeof account.clinic_id!=="string")throw new Error("Student account record could not be saved.");
  clinicId=account.clinic_id;
  const {error:passwordError}=await admin.auth.admin.updateUserById(created.user.id,{password:await authPassword(clinicId)});
  if(passwordError)throw new Error("Student sign-in could not be prepared.");
  const {error:consentError}=await admin.from("mc_policy_acceptances").insert({auth_user_id:created.user.id,clinic_id:clinicId,account_role:"student",terms_version:"2026-12-09-v2",privacy_version:"2026-12-09-v2",payment_policy_version:"2026-12-09-v2",accepted_at:new Date().toISOString(),guardian_consent:guardian,guardian_name:guardian?guardianName:null,guardian_relationship:guardian?(creator.account_role==="parent"?"Parent":"Teacher / creating adult"):null,guardian_phone:guardian?guardianPhone:null,consent_method:"parent_teacher_account_creation"});
  if(consentError)throw new Error("Student policy consent could not be recorded.");
  const {error:creationRecordError}=await admin.from("mc_student_account_creation_records").insert({student_clinic_id:clinicId,created_by_user_id:auth.user.id,created_by_clinic_id:creator.clinic_id,creator_role:creator.account_role,is_own_child:creator.account_role==="parent"?ownChild:null,is_under_teaching:creator.account_role==="teacher"?b.is_under_teaching:null,link_to_creator:link});
  if(creationRecordError)throw new Error("The student relationship choices could not be recorded.");
  if(link&&creator.account_role==="parent"){
   const {error:linkError}=await admin.from("mc_parent_child_links").insert({child_clinic_id:clinicId,parent_clinic_id:creator.clinic_id,linked_by:auth.user.id});
   if(linkError)throw new Error("The student was created, but the parent link could not be saved. Contact Customer Care before retrying.");
  }
  if(link&&creator.account_role==="teacher"){
   const {error:linkError}=await admin.from("mc_teacher_student_links").insert({teacher_clinic_id:creator.clinic_id,student_clinic_id:clinicId,requested_by_user_id:auth.user.id,status:"active",confirmed_at:new Date().toISOString()});
   if(linkError)throw new Error("The student was created, but the teacher link could not be saved. Contact Customer Care before retrying.");
  }
  await admin.from("mc_notifications").insert({user_id:auth.user.id,category:"account",title:"Student account created",body:fullName+" · "+clinicId+" was created successfully.",payload:{type:"student_account_created",clinic_id:clinicId,is_own_child:creator.account_role==="parent"?ownChild:null,is_under_teaching:creator.account_role==="teacher"?b.is_under_teaching:null,linked:link},scheduled_for:new Date().toISOString(),idempotency_key:"created-student:"+clinicId+":"+auth.user.id});
  return json({ok:true,clinic_id:clinicId,full_name:fullName,linked:link});
 }catch(e){await rollback();return json({error:e instanceof Error?e.message:"Student account creation failed. No sign-in was issued."},503);}
});
