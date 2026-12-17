import { createClient } from "npm:@supabase/supabase-js@2";
const cors={ "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"POST, OPTIONS" };
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return reply({error:"Method not allowed."},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(!url||!anon||!key)return reply({error:"Research service is not configured."},503);
 const token=req.headers.get("Authorization")?.replace(/^Bearer\s+/i,"")||"";if(!token)return reply({error:"Sign in to use Research."},401);
 const authClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});const{data:auth,error:authError}=await authClient.auth.getUser(token);if(authError||!auth.user)return reply({error:"Your session could not be verified."},401);
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});let b:Record<string,unknown>;try{b=await req.json();}catch{return reply({error:"Invalid research request."},400);}
 const uid=auth.user.id,action=String(b.action||"");
 const{data:identity}=await db.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id",uid).eq("identity_kind","phone_pin").maybeSingle();if(!identity?.clinic_id)return reply({error:"Your Clinic identity could not be found."},403);
 const{data:account}=await db.from("mc_clinic_accounts").select("clinic_id,account_role,account_status,full_name,academic_level,academic_track,age,state").eq("clinic_id",identity.clinic_id).maybeSingle();if(!account||account.account_status!=="active")return reply({error:"An active Clinic account is required."},403);
 const adminCheck=async()=>{const{data}=await db.from("user_roles").select("role,branch_id").eq("user_id",uid);return(data||[]).some((x:any)=>["director","lead","admin"].includes(x.role)&&x.branch_id===null);};
 const fail=(msg:string,status=400)=>reply({error:msg},status);
 const{data:settings}=await db.from("mc_research_settings").select("*").eq("id",true).maybeSingle();
 if(action==="settings")return reply({ok:true,settings});
 if(action==="save_draft"){
  if(!["teacher","parent","student"].includes(account.account_role))return fail("Only student, parent and teacher accounts can create research.",403);
  const topic=typeof b.topic==="string"?b.topic.trim():"";const questions=Array.isArray(b.questions)?b.questions:[];
  if(topic.length<5||topic.length>2000||questions.length<1||questions.length>100)return fail("Enter a research topic and at least one question.");
  for(const q of questions){if(!q||typeof q.prompt!=="string"||q.prompt.trim().length<5||!Array.isArray(q.options)||q.options.length!==4||q.options.some((o:any)=>typeof o!=="string"||!o.trim()))return fail("Every questionnaire item must have a statement and exactly four answer options.");}
  const freeLimit=Number(settings?.max_questions_free||5);
  if(questions.length>freeLimit&&account.account_role!=="student"&&Number(settings?.extra_question_fee_ngn||0)>0){
    const projectCheck=typeof b.project_id==="string"?b.project_id:"";
    const {data:extraPaid}=projectCheck?await db.from("mc_research_payments").select("id").eq("project_id",projectCheck).eq("user_id",uid).eq("payment_kind","extra_questions").eq("status","confirmed").limit(1).maybeSingle():{data:null};
    if(!extraPaid)return fail("Pay the additional-question fee and wait for Admin confirmation before adding more than "+freeLimit+" questions.",402);
  }
  const projectId=typeof b.project_id==="string"?b.project_id:"";
  const incomingAudience=(b.audience&&typeof b.audience==="object"?b.audience:{}) as Record<string,unknown>;const selectedStates=Array.isArray(incomingAudience.states)?incomingAudience.states.filter((x:any)=>typeof x==="string"&&x.length<=80):[];const payload={topic,questions,audience:account.account_role==="student"?{roles:["student"]}:{...incomingAudience,states:selectedStates},anonymous:b.anonymous===true,duration_days:Math.max(1,Math.min(365,Number(b.duration_days)||7)),intensive:account.account_role==="student"?false:b.intensive===true,updated_at:new Date().toISOString()};
  let result;
  if(projectId){result=await db.from("mc_research_projects").update(payload).eq("id",projectId).eq("owner_user_id",uid).in("status",["draft","review_required"]).select("*").maybeSingle();}
  else result=await db.from("mc_research_projects").insert({...payload,owner_user_id:uid,owner_clinic_id:identity.clinic_id,owner_role:account.account_role}).select("*").single();
  if(result.error||!result.data)return fail("Your research draft could not be saved.",503);
  let savedProject=result.data;if(!savedProject.research_code){const code="MCN-"+String(savedProject.id).replaceAll("-","").slice(0,10).toUpperCase();const{data:withCode}=await db.from("mc_research_projects").update({research_code:code}).eq("id",savedProject.id).select("*").single();if(withCode)savedProject=withCode;}
  return reply({ok:true,project:savedProject});
 }
 if(action==="request_payment"){
  const id=String(b.project_id||"");const kind=String(b.payment_kind||"");const allowed=["extra_questions","submission","resubmission","duration","intensive","view_result","download_pdf","student_coin","state_scope","multi_role"];
  if(!allowed.includes(kind))return fail("Choose a valid research payment type.");
  const{data:p}=await db.from("mc_research_projects").select("id,owner_user_id,owner_role,questions,duration_days,intensive,review_count,result_view_price_ngn,result_pdf_price_ngn").eq("id",id).maybeSingle();
  if(!p||(!["view_result","download_pdf"].includes(kind)&&p.owner_user_id!==uid)||(["view_result","download_pdf"].includes(kind)&&!["active","completed","approved"].includes(p.status)))return fail("Research project not found or not available for this action.",404);
  const aud=(p as any).audience||{};const selectedStates=Array.isArray(aud.states)?aud.states:[];const stateCount=selectedStates.length||37;const selectedRoles=Array.isArray(aud.roles)?aud.roles:[];const price=kind==="extra_questions"?settings?.extra_question_fee_ngn:kind==="submission"?settings?.submission_fee_ngn:kind==="resubmission"?settings?.resubmission_fee_ngn:kind==="duration"?Number(settings?.duration_prices?.[String(p.duration_days)]||0):kind==="intensive"?settings?.intensive_fee_ngn:kind==="view_result"?(p.result_view_price_ngn??settings?.result_view_fee_ngn):kind==="download_pdf"?(p.result_pdf_price_ngn??settings?.result_pdf_fee_ngn):kind==="state_scope"?stateCount*Number(settings?.per_state_fee_ngn||0):kind==="multi_role"?(selectedRoles.length>1?Number(settings?.multi_role_fee_ngn||0):0):0;
  if(account.account_role==="student"&&["submission","resubmission","duration","intensive","extra_questions","state_scope","multi_role"].includes(kind))return fail("Student research creation uses the student coin arrangement.",403);
  if(kind==="student_coin"){
    if(account.account_role!=="student")return fail("Coin-funded research is reserved for student accounts.",403);
    const coins=Number(settings?.student_research_coin_fee||50);
    const wallet=await db.rpc("mc_wallet_post_transaction",{p_user_id:uid,p_coin_delta:-coins,p_event_type:"research_submission",p_idempotency_key:"research-student-coin:"+id,p_actor_user_id:uid,p_source_type:"research_project",p_source_id:id,p_metadata:{project_id:id}});
    if(wallet.error||wallet.data?.charged===false||wallet.data?.ok!==true)return fail(wallet.data?.reason==="coin_charging_temporarily_disabled"?"Coin spending is temporarily disabled. Please try again later.":"You do not have enough coins or the coin payment could not be processed.",402);
    const{data:coinPayment,error:coinError}=await db.from("mc_research_payments").insert({project_id:id,user_id:uid,payment_kind:kind,amount_ngn:0,amount_coins:coins,status:"confirmed",confirmed_at:new Date().toISOString()}).select("*").single();
    if(coinError||!coinPayment)return fail("Coins were charged but the research payment record could not be saved. Contact support with project ID "+id+".",503);
    return reply({ok:true,payment:coinPayment,amount_coins:coins,message:coins+" coins were used for your research."},201);
  }
  const existingStatuses=kind==="resubmission"?["pending"]:["pending","confirmed"];
  const{data:existingPayment}=await db.from("mc_research_payments").select("*").eq("project_id",id).eq("user_id",uid).eq("payment_kind",kind).in("status",existingStatuses).order("created_at",{ascending:false}).limit(1).maybeSingle();
  if(existingPayment)return reply({ok:true,payment:existingPayment,amount_ngn:existingPayment.amount_ngn,message:existingPayment.status==="confirmed"?"This research fee is already confirmed.":"A payment request for this research fee is already awaiting Admin confirmation."});
  const {data:payment,error}=await db.from("mc_research_payments").insert({project_id:id,user_id:uid,payment_kind:kind,amount_ngn:price||0,amount_coins:0,status:"pending"}).select("*").single();
  if(error||!payment)return fail("The payment request could not be recorded.",503);
  return reply({ok:true,payment,amount_ngn:price||0,amount_coins:payment.amount_coins,message:"Payment request recorded. Admin confirmation is required before this paid action is enabled."},201);
 }
 if(action==="submit"||action==="resubmit"){
  const id=String(b.project_id||"");const{data:p}=await db.from("mc_research_projects").select("*").eq("id",id).eq("owner_user_id",uid).maybeSingle();if(!p)return fail("Research draft not found.",404);
  if(action==="submit"&&p.status!=="draft")return fail("Only a saved draft can be submitted.",409);
  if(action==="resubmit"&&p.status!=="review_required")return fail("Only research returned for review can be resubmitted.",409);
  const kind=p.owner_role==="student"?"student_coin":action==="resubmit"?"resubmission":"submission";
  const submitFee=kind==="student_coin"?1:Number(settings?.[kind+"_fee_ngn"]??0);
  if(kind==="student_coin"||submitFee>0){const{data:paid}=await db.from("mc_research_payments").select("id").eq("project_id",id).eq("user_id",uid).eq("payment_kind",kind).eq("status","confirmed").order("confirmed_at",{ascending:false}).limit(1).maybeSingle();if(!paid)return fail("Complete the required payment and wait for Admin confirmation before submitting.",402);}
  if(p.owner_role!=="student"){
    const requiredKinds:string[]=[];
    if(Number(settings?.duration_prices?.[String(p.duration_days)]||0)>0)requiredKinds.push("duration");
    if(p.intensive&&Number(settings?.intensive_fee_ngn||0)>0)requiredKinds.push("intensive");
    const selectedRoles=Array.isArray(p.audience?.roles)?p.audience.roles:[];const selectedStates=Array.isArray(p.audience?.states)?p.audience.states:[];if(Number(settings?.per_state_fee_ngn||0)>0&&(selectedStates.length||37)>0)requiredKinds.push("state_scope");if(selectedRoles.length>1&&Number(settings?.multi_role_fee_ngn||0)>0)requiredKinds.push("multi_role");
    for(const required of requiredKinds){const{data:confirmed}=await db.from("mc_research_payments").select("id").eq("project_id",id).eq("user_id",uid).eq("payment_kind",required).eq("status","confirmed").limit(1).maybeSingle();if(!confirmed)return fail("The "+required+" fee must be confirmed by Admin before submission.",402);}
  }
  const next=action==="resubmit"?"pending":"pending";const{data,error}=await db.from("mc_research_projects").update({status:next,reviewer_note:null,submitted_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",id).select("*").single();if(error)return fail("Research could not be submitted.",503);return reply({ok:true,project:data});
 }
 if(action==="my_research"){
  const{data,error}=await db.from("mc_research_projects").select("*").eq("owner_user_id",uid).order("updated_at",{ascending:false}).limit(100);if(error)return fail("Your research could not be loaded.",503);return reply({ok:true,projects:data||[]});
 }
 if(action==="active_research"){
  const{data,error}=await db.from("mc_research_assignments").select("id,project_id,status,assigned_at,completed_at,mc_research_projects(id,questions,closes_at,owner_role,status)").eq("respondent_user_id",uid).eq("status","assigned").order("assigned_at",{ascending:true}).limit(100);
  if(error)return fail("Active research could not be loaded.",503);
  const now=Date.now();
  const assignments=(data||[]).filter((row:any)=>row.mc_research_projects?.status==="active"&&row.mc_research_projects?.closes_at&&Date.parse(row.mc_research_projects.closes_at)>now);
  return reply({ok:true,assignments});
 }
 if(action==="general_research"){
  const{data,error}=await db.from("mc_research_projects").select("id,topic,status,published_at,closes_at,result_summary,owner_role,result_view_price_ngn,result_pdf_price_ngn,anonymous,research_code,audience").in("status",["active","completed"]).order("published_at",{ascending:false}).limit(200);if(error)return fail("General research could not be loaded.",503);const visible=(data||[]).filter((p:any)=>account.account_role==="student"?p.owner_role==="student":true);return reply({ok:true,projects:visible});
 }
 if(action==="verify_report"){
  const code=String(b.research_code||"").trim().toUpperCase();if(!/^MCN-[A-F0-9]{10}$/.test(code))return fail("Enter a valid Mathematics Clinic research code.");
  const{data:p}=await db.from("mc_research_projects").select("id,topic,status,owner_role,anonymous,research_code,result_view_price_ngn,result_pdf_price_ngn").eq("research_code",code).in("status",["active","completed","approved"]).maybeSingle();
  if(!p)return fail("No approved Mathematics Clinic report matches that code.",404);
  return reply({ok:true,project:p});
 }
 if(action==="report_data"){
  const id=String(b.project_id||"");const{data:p}=await db.from("mc_research_projects").select("id,topic,status,owner_user_id,owner_clinic_id,owner_role,anonymous,research_code,questions,audience,result_summary,result_view_price_ngn").eq("id",id).in("status",["active","completed","approved"]).maybeSingle();if(!p)return fail("Research report is not available.",404);
  const isAdmin=await adminCheck();const fee=Number(p.result_view_price_ngn??settings?.result_view_fee_ngn??200);
  if(!isAdmin&&fee>0){const{data:paid}=await db.from("mc_research_payments").select("id").eq("project_id",id).eq("user_id",uid).eq("payment_kind","view_result").eq("status","confirmed").limit(1).maybeSingle();if(!paid)return fail("Pay ₦"+fee.toLocaleString()+" and wait for Admin confirmation before viewing this analysis.",402);}
  const{data:responses,error:responseError}=await db.from("mc_research_responses").select("respondent_user_id,answers,completed_at").eq("project_id",id);if(responseError)return fail("Research responses could not be loaded.",503);
  const respondentIds=(responses||[]).map((x:any)=>x.respondent_user_id);const{data:identities}=respondentIds.length?await db.from("mc_clinic_auth_identities").select("user_id,clinic_id").in("user_id",respondentIds).eq("identity_kind","phone_pin"):{data:[]};
  const clinicByUser=new Map((identities||[]).map((x:any)=>[x.user_id,x.clinic_id]));const clinicIds=[...new Set((identities||[]).map((x:any)=>x.clinic_id))];
  const{data:profiles}=clinicIds.length?await db.from("mc_clinic_accounts").select("clinic_id,account_role,full_name,academic_level,academic_track,age,marital_status,state,country").in("clinic_id",clinicIds):{data:[]};
  const profileByClinic=new Map((profiles||[]).map((x:any)=>[x.clinic_id,x]));const roleCounts:Record<string,number>={student:0,parent:0,teacher:0,other:0};const levelCounts:Record<string,number>={};const trackCounts:Record<string,number>={};const ageCounts:Record<string,number>={};const maritalCounts:Record<string,number>={};const stateCounts:Record<string,number>={};const countryCounts:Record<string,number>={};const teacherTypeCounts:Record<string,number>={};const questionStats=(Array.isArray(p.questions)?p.questions:[]).map((q:any,index:number)=>({question:q.prompt,options:(Array.isArray(q.options)?q.options:[]).map((option:string)=>({option,count:0,percent:0})),byRole:{student:{},parent:{},teacher:{}}}));
  const bump=(map:Record<string,number>,key:string)=>{map[key]=(map[key]||0)+1;};
  for(const response of responses||[]){const clinicId=clinicByUser.get(response.respondent_user_id);const profile=profileByClinic.get(clinicId)||{};const role=["student","parent","teacher"].includes(profile.account_role)?profile.account_role:"other";bump(roleCounts,role);if(profile.account_role==="student"){if(profile.academic_level)bump(levelCounts,"Level "+profile.academic_level);if(Number(profile.academic_level)===3&&profile.academic_track)bump(trackCounts,String(profile.academic_track));}if(profile.account_role==="parent"){const age=Number(profile.age||0);const band=age<30?"Under 30":age<35?"30–34":age<40?"35–39":age<50?"40–49":age<60?"50–59":age>=60?"60 and above":"Not supplied";bump(ageCounts,band);if(profile.marital_status)bump(maritalCounts,String(profile.marital_status));}if(profile.account_role==="teacher"){const teacherType="Teacher";bump(teacherTypeCounts,teacherType);}if(profile.state)bump(stateCounts,String(profile.state));if(profile.country)bump(countryCounts,String(profile.country));
   questionStats.forEach((stat:any,index:number)=>{const answer=response.answers?.[String(index)];const option=stat.options.find((x:any)=>x.option===answer);if(option){option.count++;const roleMap=stat.byRole[role];roleMap[answer]=(roleMap[answer]||0)+1;}});
  }
  for(const stat of questionStats){const total=stat.options.reduce((sum:number,x:any)=>sum+x.count,0);for(const option of stat.options)option.percent=total?Number((option.count/total*100).toFixed(1)):0;}
  const total=responses?.length||0;const pct=(n:number)=>total?Number((n/total*100).toFixed(1)):0;
  const{data:researcher}=await db.from("mc_clinic_accounts").select("clinic_id,full_name,account_role").eq("clinic_id",p.owner_clinic_id).maybeSingle();
  return reply({ok:true,report:{research_code:p.research_code,topic:p.topic,anonymous:p.anonymous===true,researcher:p.anonymous&&!isAdmin?{role:p.owner_role}:{name:researcher?.full_name||"Researcher",clinic_id:p.owner_clinic_id,role:p.owner_role},total_respondents:total,role_counts:roleCounts,role_percentages:{student:pct(roleCounts.student),parent:pct(roleCounts.parent),teacher:pct(roleCounts.teacher)},student_levels:levelCounts,student_tracks:trackCounts,parent_age_bands:ageCounts,parent_marital_status:maritalCounts,teacher_categories:teacherTypeCounts,states:stateCounts,countries:countryCounts,questions:questionStats,summary:p.result_summary||"",generated_at:new Date().toISOString(),audience:p.audience||{}}});
 }
 if(action==="view_result"){
  const id=String(b.project_id||"");const{data:p}=await db.from("mc_research_projects").select("id,status,result_summary,result_view_price_ngn").eq("id",id).in("status",["active","completed","approved"]).maybeSingle();if(!p)return fail("Research result is not available.",404);
  const fee=Number(p.result_view_price_ngn??settings?.result_view_fee_ngn??0);
  
  if(fee>0){const{data:paid}=await db.from("mc_research_payments").select("id").eq("project_id",id).eq("user_id",uid).eq("payment_kind","view_result").eq("status","confirmed").limit(1).maybeSingle();if(!paid)return fail("Pay the result-view fee and wait for Admin confirmation.",402);}
  return reply({ok:true,result_summary:p.result_summary||"The research result has not yet been uploaded by the Admin."});
 }
 if(action==="download_pdf"){
  const id=String(b.project_id||"");const{data:p}=await db.from("mc_research_projects").select("id,status,result_pdf_price_ngn").eq("id",id).in("status",["active","completed","approved"]).maybeSingle();if(!p)return fail("Research PDF is not available.",404);
  const fee=Number(p.result_pdf_price_ngn??settings?.result_pdf_fee_ngn??0);
  
  if(fee>0){const{data:paid}=await db.from("mc_research_payments").select("id").eq("project_id",id).eq("user_id",uid).eq("payment_kind","download_pdf").eq("status","confirmed").limit(1).maybeSingle();if(!paid)return fail("Pay the PDF download fee and wait for Admin confirmation.",402);}
  return reply({ok:true,ready:false,message:fee>0?"PDF payment is confirmed. The Director will enable the final PDF delivery workflow when its format is approved.":"The PDF delivery workflow will be enabled when its format is approved."});
 }
 if(action==="respond"){
  const id=String(b.project_id||"");const answers=b.answers&&typeof b.answers==="object"?b.answers:{};const{data:assignment}=await db.from("mc_research_assignments").select("id,status").eq("project_id",id).eq("respondent_user_id",uid).maybeSingle();if(!assignment||assignment.status!=="assigned")return fail("This research is not assigned to your account.",403);
  const{data:questionnaire}=await db.from("mc_research_projects").select("questions").eq("id",id).maybeSingle();const qs=Array.isArray(questionnaire?.questions)?questionnaire.questions:[];if(!qs.length||qs.some((q:any,index:number)=>typeof answers[String(index)]!=="string"||!Array.isArray(q.options)||!q.options.includes(answers[String(index)])))return fail("Answer every question using one of its four choices before submitting.",400);
  const{error:insertError}=await db.from("mc_research_responses").upsert({project_id:id,respondent_user_id:uid,answers,completed_at:new Date().toISOString()},{onConflict:"project_id,respondent_user_id"});if(insertError)return fail("Your answers could not be saved.",503);
  await db.from("mc_research_assignments").update({status:"completed",completed_at:new Date().toISOString()}).eq("id",assignment.id);return reply({ok:true,message:"Thank you. Your research response has been submitted."});
 }
 if(action==="admin_list"){
  if(!await adminCheck())return fail("Director access is required.",403);const{data,error}=await db.from("mc_research_projects").select("*").in("status",["pending","review_required","rejected","approved"]).order("submitted_at",{ascending:true}).limit(200);if(error)return fail("Admin research queue could not be loaded.",503);return reply({ok:true,projects:data||[]});
 }
 if(action==="admin_review"){
  if(!await adminCheck())return fail("Director access is required.",403);const id=String(b.project_id||""),decision=String(b.decision||""),note=String(b.note||"").slice(0,2000);if(!["approve","review","reject"].includes(decision))return fail("Choose an approval decision.");const status=decision==="approve"?"approved":decision==="review"?"review_required":"rejected";const{data:prior}=await db.from("mc_research_projects").select("review_count").eq("id",id).maybeSingle();const{data:p,error}=await db.from("mc_research_projects").update({status,reviewer_note:note,review_count:decision==="review"?Number(prior?.review_count||0)+1:Number(prior?.review_count||0),updated_at:new Date().toISOString()}).eq("id",id).in("status",["pending","review_required","rejected"]).select("*").maybeSingle();if(error||!p)return fail("Research review could not be saved.",503);return reply({ok:true,project:p});
 }
 if(action==="admin_publish"){
  if(!await adminCheck())return fail("Director access is required.",403);const id=String(b.project_id||"");const{data:p}=await db.from("mc_research_projects").select("*").eq("id",id).eq("status","approved").maybeSingle();if(!p)return fail("Only approved research can be published.",409);
  const days=Math.max(1,Math.min(365,Number(b.duration_days)||p.duration_days||7));const closes=new Date(Date.now()+days*86400000).toISOString();
  const resultViewPrice=Number(b.result_view_price_ngn??p.result_view_price_ngn??settings?.result_view_fee_ngn??200);
  const resultPdfPrice=Number(b.result_pdf_price_ngn??p.result_pdf_price_ngn??settings?.result_pdf_fee_ngn??1000);
  if(!Number.isInteger(resultViewPrice)||resultViewPrice<0||resultViewPrice>1000000||!Number.isInteger(resultPdfPrice)||resultPdfPrice<0||resultPdfPrice>1000000)return fail("Enter valid non-negative result viewing and PDF prices.");
  const roles=Array.isArray(b.roles)?b.roles.filter((x:any)=>["student","parent","teacher"].includes(x)):[];const levels=Array.isArray(b.levels)?b.levels.map(Number).filter((x:number)=>[1,2,3].includes(x)):[1,2,3];const tracks=Array.isArray(b.tracks)?b.tracks.filter((x:any)=>["Science","Arts","Commercial"].includes(x)):[];const states=Array.isArray(b.states)?b.states.filter((x:any)=>typeof x==="string"&&x.length<=80):[];
  const{data:accounts,error}=await db.from("mc_clinic_accounts").select("clinic_id,account_role,academic_level,academic_track,age,state").eq("account_status","active").in("account_role",roles.length?roles:["student","parent","teacher"]).limit(10000);if(error)return fail("Audience could not be loaded.",503);
  const eligible=(accounts||[]).filter((a:any)=>{if(roles.length&&!roles.includes(a.account_role))return false;if(states.length&&!states.includes(String(a.state||"")))return false;if(a.account_role==="student"&&b.all_levels!==true&&!levels.includes(Number(a.academic_level)))return false;if(a.account_role==="student"&&tracks.length&&Number(a.academic_level)===3&&!tracks.includes(a.academic_track))return false;if(a.account_role==="parent"){const age=Number(a.age||0);const bands=Array.isArray(b.parent_age_bands)?b.parent_age_bands:[];if(bands.length&&!bands.some((band:string)=>band==="under30"?age<30:band==="30_34"?age>=30&&age<35:band==="35_39"?age>=35&&age<40:band==="40_49"?age>=40&&age<50:band==="50_59"?age>=50&&age<60:band==="60_plus"?age>=60:false))return false;}return true;});
  const ids=eligible.map((a:any)=>a.clinic_id);const{data:identities}=ids.length?await db.from("mc_clinic_auth_identities").select("clinic_id,user_id").in("clinic_id",ids).eq("identity_kind","phone_pin"):{data:[]};const byClinic=new Map((identities||[]).map((x:any)=>[x.clinic_id,x.user_id]));let candidates=eligible.map((a:any)=>({clinic_id:a.clinic_id,user_id:byClinic.get(a.clinic_id),account_role:a.account_role})).filter((x:any)=>x.user_id&&x.user_id!==p.owner_user_id);
  if(candidates.some((x:any)=>x.account_role==="teacher")&&(b.teacher_science==="science"||b.teacher_science==="non_science"||b.mathematics_teachers_only===true)){
    const teacherIds=candidates.filter((x:any)=>x.account_role==="teacher").map((x:any)=>x.user_id);
    const{data:tp}=await db.from("mc_teacher_profiles").select("user_id,is_science_teacher,teaches_mathematics").in("user_id",teacherIds);
    const byTeacher=new Map((tp||[]).map((x:any)=>[x.user_id,x]));
    candidates=candidates.filter((x:any)=>{if(x.account_role!=="teacher")return true;const t=byTeacher.get(x.user_id);if(b.teacher_science==="science"&&t?.is_science_teacher!==true)return false;if(b.teacher_science==="non_science"&&t?.is_science_teacher!==false)return false;if(b.mathematics_teachers_only===true&&t?.teaches_mathematics!==true)return false;return true;});
  }
  const cap=Math.max(1,Math.min(10000,Number(b.max_recipients)||candidates.length));const dayStart=new Date();dayStart.setUTCHours(0,0,0,0);
  const candidateIds=candidates.map((x:any)=>x.user_id);const{data:todayRows}=candidateIds.length?await db.from("mc_research_assignments").select("respondent_user_id").in("respondent_user_id",candidateIds).gte("assigned_at",dayStart.toISOString()):{data:[]};
  const todayCounts=new Map<string,number>();for(const row of todayRows||[])todayCounts.set(row.respondent_user_id,(todayCounts.get(row.respondent_user_id)||0)+1);
  const dailyLimit=Number(settings?.max_research_per_student_per_day||5);
  const chosen=candidates.filter((x:any)=>x.account_role!=="student"||(todayCounts.get(x.user_id)||0)<dailyLimit).sort(()=>Math.random()-.5).slice(0,cap);
  if(!chosen.length)return fail("No eligible respondents are available within the daily research limit.",409);
  const rows=chosen.map((x:any)=>({project_id:id,respondent_user_id:x.user_id,respondent_clinic_id:x.clinic_id}));const{error:assignError}=await db.from("mc_research_assignments").upsert(rows,{onConflict:"project_id,respondent_user_id",ignoreDuplicates:true});if(assignError)return fail("Research audience could not be assigned.",503);
  const{data:published,error:pubError}=await db.from("mc_research_projects").update({status:"active",result_view_price_ngn:resultViewPrice,result_pdf_price_ngn:resultPdfPrice,audience:{roles,levels,tracks,states,parent_age_bands:b.parent_age_bands||[],teacher_science:b.teacher_science||"all",mathematics_teachers_only:b.mathematics_teachers_only===true,max_recipients:cap},published_at:new Date().toISOString(),closes_at:closes,updated_at:new Date().toISOString()}).eq("id",id).select("*").single();if(pubError)return fail("Research was assigned but its publication record could not be saved.",503);return reply({ok:true,project:published,recipients:chosen.length});
 }
 if(action==="admin_update_project_prices"){
  if(!await adminCheck())return fail("Director access is required.",403);
  const id=String(b.project_id||""),view=Number(b.result_view_price_ngn),pdf=Number(b.result_pdf_price_ngn);
  if(!id||!Number.isInteger(view)||view<0||view>1000000||!Number.isInteger(pdf)||pdf<0||pdf>1000000)return fail("Enter valid non-negative result and PDF prices.");
  const{data,error}=await db.from("mc_research_projects").update({result_view_price_ngn:view,result_pdf_price_ngn:pdf,updated_at:new Date().toISOString()}).eq("id",id).in("status",["active","completed","approved"]).select("id,result_view_price_ngn,result_pdf_price_ngn").maybeSingle();
  if(error||!data)return fail("Research result prices could not be updated.",503);
  return reply({ok:true,project:data});
 }
 if(action==="admin_payments"){
  if(!await adminCheck())return fail("Director access is required.",403);
  const{data,error}=await db.from("mc_research_payments").select("*,mc_research_projects(topic,owner_role)").eq("status","pending").order("created_at",{ascending:true}).limit(200);
  if(error)return fail("Research payment queue could not be loaded.",503);return reply({ok:true,payments:data||[]});
 }
 if(action==="admin_settings_update"){
  if(!await adminCheck())return fail("Director access is required.",403);
  const allowed=["extra_question_fee_ngn","submission_fee_ngn","resubmission_fee_ngn","result_view_fee_ngn","result_pdf_fee_ngn","intensive_fee_ngn","duration_prices","max_questions_free","max_research_per_student_per_day","student_research_coin_fee","audience_categories","per_state_fee_ngn","multi_role_fee_ngn"];
  const changes=(b.changes&&typeof b.changes==="object"?b.changes:{}) as Record<string,unknown>;
  if("audience_categories" in changes){
    const categories=changes.audience_categories;
    if(!Array.isArray(categories)||categories.length>50||categories.some((x:any)=>!x||typeof x.label!=="string"||x.label.trim().length<2||x.label.length>80||!Array.isArray(x.roles)||x.roles.some((v:any)=>!["student","parent","teacher"].includes(v))||!Array.isArray(x.levels)||x.levels.some((v:any)=>![1,2,3].includes(Number(v)))||!Array.isArray(x.tracks)||x.tracks.some((v:any)=>!["Science","Arts","Commercial"].includes(v)))){
      return fail("Audience categories must be a list of up to 50 labelled presets with valid roles, levels and tracks.");
    }
  }
  const patch:Record<string,unknown>={updated_at:new Date().toISOString(),updated_by:uid};
  for(const k of allowed)if(k in changes)patch[k]=changes[k];
  const{data,error}=await db.from("mc_research_settings").update(patch).eq("id",true).select("*").single();
  if(error)return fail("Research settings could not be saved.",503);
  return reply({ok:true,settings:data});
 }
 if(action==="admin_confirm_payment"){
  if(!await adminCheck())return fail("Director access is required.",403);const id=String(b.payment_id||"");const{data:p,error}=await db.from("mc_research_payments").update({status:b.confirmed===true?"confirmed":"rejected",confirmed_by:uid,confirmed_at:new Date().toISOString(),reference:String(b.reference||"").slice(0,120)}).eq("id",id).eq("status","pending").select("*").maybeSingle();if(error||!p)return fail("Payment record could not be updated.",503);return reply({ok:true,payment:p});
 }
 return fail("Unsupported research action.");
});