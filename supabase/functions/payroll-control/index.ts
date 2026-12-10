import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const text=(v:unknown,max=200)=>typeof v==="string"?v.trim().slice(0,max):"";
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed."},405);
 const token=req.headers.get("Authorization")?.match(/^Bearer\\s+(.+)$/i)?.[1];
 if(!token)return reply({error:"Sign in first."},401);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service)return reply({error:"Payroll service is not configured."},503);
 const authClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:auth,error:authError}=await authClient.auth.getUser(token);
 if(authError||!auth.user)return reply({error:"Your session has expired."},401);
 const actor=auth.user.id,db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 let body:Record<string,unknown>;try{body=await req.json();}catch{return reply({error:"Invalid request body."},400);}
 const action=text(body.action,60);
 const {data:director,error:directorError}=await db.from("user_roles").select("id").eq("user_id",actor).eq("role","director").is("branch_id",null).maybeSingle();
 if(directorError)return reply({error:"Director permission could not be checked."},503);
 const isDirector=!!director;
 if(!isDirector){
  if(!["reports_list","forward_department_report"].includes(action))return reply({error:"Only the global Director can manage payroll and approve salary payments."},403);
  const {data:managerRole,error:managerError}=await db.from("user_roles").select("role,branch_id").eq("user_id",actor).in("role",["manager","admin","lead"]).is("branch_id",null).limit(1).maybeSingle();
  if(managerError)return reply({error:"Department reporting permission could not be checked."},503);
  if(!managerRole)return reply({error:"Only department managers and authorised admins can access staff reports."},403);
  if(action==="forward_department_report"&&managerRole.role!=="manager")return reply({error:"Only the assigned department manager can forward the monthly report."},403);
 }
 const paystack=Deno.env.get("PAYSTACK_SECRET_KEY");
 const fail=(e:unknown,fallback:string)=>reply({error:e instanceof Error?e.message:fallback},400);
 if(action==="reports_list"){
  let query=db.from("mc_department_monthly_reports").select("*").order("period_start",{ascending:false}).order("created_at",{ascending:false}).limit(200);
  if(!isDirector)query=query.eq("submitted_to",actor);
  const {data:reports,error}=await query;
  if(error)return reply({error:"Department reports could not be loaded."},503);
  return reply({reports:reports??[],is_director:isDirector});
 }
 if(action==="forward_department_report"){
  if(isDirector)return reply({error:"Managers forward their department report; the Director receives it."},403);
  const {data:managerProfile,error:profileError}=await db.from("mc_employee_profiles").select("department_key,level_code").eq("user_id",actor).maybeSingle();
  if(profileError||!managerProfile)return reply({error:"Your employee department assignment is required before forwarding a report."},403);
  const periodStart=text(body.period_start,10),periodEnd=text(body.period_end,10);
  if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(periodStart)||!/^\\d{4}-\\d{2}-\\d{2}$/.test(periodEnd)||periodEnd<periodStart)return reply({error:"A valid reporting period is required."},400);
  const {data:teamReports,error:reportsError}=await db.from("mc_department_monthly_reports").select("submitted_by,auto_metrics,manager_notes")
   .eq("department_key",managerProfile.department_key).eq("period_start",periodStart).eq("period_end",periodEnd).eq("submitted_to",actor);
  if(reportsError)return reply({error:"Team reports could not be collected."},503);
  if(!teamReports?.length)return reply({error:"No submitted staff reports were found for this department and period."},404);
  const totals=teamReports.reduce((acc,row)=>{
   const m=(row.auto_metrics??{}) as Record<string,number>;
   acc.tasks_assigned+=Number(m.tasks_assigned??0);acc.tasks_completed+=Number(m.tasks_completed??0);
   acc.tasks_completed_late+=Number(m.tasks_completed_late??0);acc.tasks_overdue_or_missed+=Number(m.tasks_overdue_or_missed??0);
   return acc;
  },{tasks_assigned:0,tasks_completed:0,tasks_completed_late:0,tasks_overdue_or_missed:0});
  const apiKey=Deno.env.get("GEMINI_API_KEY")??Deno.env.get("GOOGLE_API_KEY");
  if(!apiKey)return reply({error:"Gemini is not configured; the manager report cannot be forwarded without its required summary."},503);
  const prompt="Prepare a concise, factual monthly department performance report for the Director of Mathematics Clinic. Do not invent facts or make disciplinary decisions. Highlight completed work, late work, missed deadlines, completion rate, risks and follow-up actions. Metrics: "+JSON.stringify({...totals,staff_reports_received:teamReports.length,completion_rate_percent:totals.tasks_assigned?Math.round(totals.tasks_completed*1000/totals.tasks_assigned)/10:0})+". Manager notes: "+text(body.manager_notes,3000);
  const model=Deno.env.get("GEMINI_MODEL")??"gemini-2.5-flash";
  const gemini=await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+encodeURIComponent(model)+":generateContent?key="+encodeURIComponent(apiKey),{
   method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{role:"user",parts:[{text:prompt}]}],generationConfig:{temperature:0.2,maxOutputTokens:1200}})
  });
  const ai=await gemini.json().catch(()=>null);
  const summary=ai?.candidates?.[0]?.content?.parts?.map((p:Record<string,unknown>)=>String(p.text??"")).join("\\n")??"";
  if(!gemini.ok||!summary)return reply({error:ai?.error?.message??"Gemini could not prepare the monthly report."},502);
  const {data:directorRole,error:directorLookupError}=await db.from("user_roles").select("user_id").eq("role","director").is("branch_id",null).limit(1).maybeSingle();
  if(directorLookupError||!directorRole)return reply({error:"The Director account could not be identified for report delivery."},503);
  const report={department_key:managerProfile.department_key,period_start:periodStart,period_end:periodEnd,submitted_by:actor,submitted_to:directorRole.user_id,report_status:"forwarded",auto_metrics:{...totals,staff_reports_received:teamReports.length},manager_notes:text(body.manager_notes,3000),submitted_at:new Date().toISOString(),forwarded_at:new Date().toISOString(),director_summary:{model,summary,generated_at:new Date().toISOString()}};
  const {data:saved,error:saveError}=await db.from("mc_department_monthly_reports").upsert(report,{onConflict:"department_key,period_start,period_end,submitted_by"}).select("*").single();
  if(saveError)return reply({error:"The Director report could not be saved."},500);
  await db.from("mc_director_audit_log").insert({actor_user_id:actor,action:"department_monthly_report_forwarded",target_type:"department_report",target_id:saved.id,details:{department_key:managerProfile.department_key,period_start:periodStart,period_end:periodEnd,staff_reports_received:teamReports.length}});
  await db.from("mc_notifications").insert({user_id:directorRole.user_id,category:"staff_report",title:"Department monthly report forwarded",body:"A department manager has forwarded a Gemini-assisted monthly performance report.",payload:{report_id:saved.id,department_key:managerProfile.department_key,period_start:periodStart,period_end:periodEnd},scheduled_for:new Date().toISOString(),sent_at:new Date().toISOString(),idempotency_key:"manager-forwarded-report:"+saved.id});
  return reply({ok:true,report:saved},201);
 }
 if(action==="overview"){
  const [deps,levels,employees,schedule,runs,roleRows]=await Promise.all([
   db.from("mc_admin_departments").select("department_key,display_name,active").eq("active",true).order("sort_order"),
   db.from("mc_employee_levels").select("*").eq("active",true).order("sort_order"),
   db.from("mc_employee_profiles").select("*").order("department_key"),
   db.from("mc_payroll_schedules").select("*").order("created_at",{ascending:false}).limit(1),
   db.from("mc_payroll_runs").select("*").order("created_at",{ascending:false}).limit(20)
  ]);
  const err=deps.error||levels.error||employees.error||schedule.error||runs.error||roleRows.error;
  if(err)return reply({error:"Payroll records could not be loaded."},503);
  const ids=[...new Set([...(employees.data??[]).map(x=>x.user_id),...(roleRows.data??[]).map(x=>x.user_id)])];
  const links=ids.length?await db.from("mc_clinic_auth_identities").select("user_id,clinic_id").in("user_id",ids):{data:[],error:null};
  if(links.error)return reply({error:"Employee identities could not be loaded."},503);
  const cids=(links.data??[]).map(x=>x.clinic_id);
  const profiles=cids.length?await db.from("mc_clinic_accounts").select("clinic_id,full_name,email,phone,account_status").in("clinic_id",cids):{data:[],error:null};
  if(profiles.error)return reply({error:"Employee names could not be loaded."},503);
  const nameByUser=new Map((links.data??[]).map(l=>[l.user_id,profiles.data?.find(p=>p.clinic_id===l.clinic_id)?.full_name??"Staff member"]));
  const emailByUser=new Map((links.data??[]).map(l=>[l.user_id,profiles.data?.find(p=>p.clinic_id===l.clinic_id)?.email??null]));
  const payrollIds=(runs.data??[]).map(x=>x.id);
  const items=payrollIds.length?await db.from("mc_payroll_items").select("id,payroll_run_id,employee_user_id,gross_kobo,tax_kobo,net_kobo,status,failure_reason,paid_at").in("payroll_run_id",payrollIds):{data:[],error:null};
  if(items.error)return reply({error:"Payroll item records could not be loaded."},503);
  return reply({departments:deps.data,levels:levels.data,staff:(roleRows.data??[]).map(x=>({user_id:x.user_id,role:x.role,full_name:nameByUser.get(x.user_id),email:emailByUser.get(x.user_id)})),employees:(employees.data??[]).map(e=>({...e,full_name:nameByUser.get(e.user_id),email:emailByUser.get(e.user_id)})),schedule:schedule.data?.[0]??null,runs:(runs.data??[]).map(r=>({...r,items:(items.data??[]).filter(i=>i.payroll_run_id===r.id)}))});
 }
 if(action==="save_employee"){
  const userId=body.user_id,department=text(body.department_key,48),level=text(body.level_code,32),salary=Number(body.monthly_salary_naira);
  if(!uuid(userId)||!department||!level||!Number.isSafeInteger(salary)||salary<0||salary>100000000)return reply({error:"Choose an employee, department, level and valid monthly salary."},400);
  const {data:role,error:roleError}=await db.from("user_roles").select("role").eq("user_id",userId).in("role",["teacher","admin","lead","manager"]).limit(1).maybeSingle();
  if(roleError||!role)return reply({error:"Select an active staff or teacher account."},403);
  const row={user_id:userId,department_key:department,level_code:level,monthly_salary_kobo:salary*100,employment_type:"in_house_salaried",employment_status:text(body.employment_status,20)||"active",manager_user_id:uuid(body.manager_user_id)?body.manager_user_id:null,hired_at:text(body.hired_at,10)||null,qualification_summary:text(body.qualification_summary,1000),coin_earning_enabled:false,created_by:actor,updated_at:new Date().toISOString()};
  const {data,error}=await db.from("mc_employee_profiles").upsert(row,{onConflict:"user_id"}).select("*").single();
  if(error)return fail(error,"Employee salary record could not be saved.");
  await db.from("mc_director_audit_log").insert({actor_user_id:actor,action:"employee_salary_profile_saved",target_type:"employee",target_id:userId,details:{department_key:department,level_code:level,monthly_salary_kobo:salary*100,coin_earning_enabled:false}});
  return reply({employee:data});
 }
 if(action==="set_bank"){
  const userId=body.user_id,accountNumber=text(body.account_number,20).replace(/\\s/g,""),bankCode=text(body.bank_code,12);
  if(!uuid(userId)||!/^\\d{10}$/.test(accountNumber)||!bankCode)return reply({error:"A staff member, 10-digit bank account and bank code are required."},400);
  if(!paystack)return reply({error:"PAYSTACK_SECRET_KEY is not configured for secure bank verification."},503);
  const resolved=await fetch("https://api.paystack.co/bank/resolve?account_number="+encodeURIComponent(accountNumber)+"&bank_code="+encodeURIComponent(bankCode),{headers:{Authorization:"Bearer "+paystack}});
  const resolution=await resolved.json().catch(()=>null);
  if(!resolved.ok||resolution?.status!==true||!resolution?.data?.account_name)return reply({error:resolution?.message||"The bank account could not be verified."},422);
  const recipient=await fetch("https://api.paystack.co/transferrecipient",{method:"POST",headers:{Authorization:"Bearer "+paystack,"Content-Type":"application/json"},body:JSON.stringify({type:"nuban",name:resolution.data.account_name,account_number:accountNumber,bank_code:bankCode,currency:"NGN",description:"Mathematics Clinic staff salary"})});
  const created=await recipient.json().catch(()=>null);
  if(!recipient.ok||created?.status!==true||!created?.data?.recipient_code)return reply({error:created?.message||"Paystack could not register the salary beneficiary."},502);
  const {error}=await db.from("mc_employee_profiles").update({paystack_recipient_code:created.data.recipient_code,verified_account_name:resolution.data.account_name,bank_name:created.data.details?.bank_name??null,bank_account_last4:accountNumber.slice(-4),updated_at:new Date().toISOString()}).eq("user_id",userId);
  if(error)return fail(error,"Verified bank beneficiary could not be saved.");
  await db.from("mc_director_audit_log").insert({actor_user_id:actor,action:"employee_paystack_beneficiary_saved",target_type:"employee",target_id:userId,details:{bank_name:created.data.details?.bank_name??null,account_last4:accountNumber.slice(-4)}});
  return reply({ok:true,account_name:resolution.data.account_name,bank_name:created.data.details?.bank_name??null,last4:accountNumber.slice(-4)});
 }
 if(action==="save_schedule"){
  const day=Number(body.day_of_month),enabled=body.enabled===true,scope=body.scope_mode==="department"?"department":"all",department=scope==="department"?text(body.department_key,48):null,tax=Number(body.tax_rate??10);
  if(!Number.isInteger(day)||day<1||day>28||(scope==="department"&&!department)||!Number.isFinite(tax)||tax<0||tax>100)return reply({error:"Choose a payroll day between 1 and 28, a valid scope and tax rate."},400);
  const {data,error}=await db.from("mc_payroll_schedules").upsert({schedule_name:"Monthly staff payroll",day_of_month:day,enabled,scope_mode:scope,department_key:department,tax_rate:tax,require_director_approval:true,timezone:"Africa/Lagos",updated_by:actor,updated_at:new Date().toISOString(),created_by:actor},{onConflict:"schedule_name"}).select("*").single();
  if(error)return fail(error,"Payroll schedule could not be saved.");
  await db.from("mc_director_audit_log").insert({actor_user_id:actor,action:"monthly_payroll_schedule_updated",target_type:"payroll_schedule",target_id:data.id,details:{day_of_month:day,enabled,scope_mode:scope,department_key:department,tax_rate:tax,requires_director_approval:true}});
  return reply({schedule:data});
 }
 if(action==="create_run"){
  const scope=body.scope_mode==="department"?"department":body.scope_mode==="individual"?"individual":"all";
  const department=scope==="department"?text(body.department_key,48):null,userId=scope==="individual"?body.user_id:null;
  const start=text(body.period_start,10),end=text(body.period_end,10),tax=Number(body.tax_rate??10);
  if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(start)||!/^\\d{4}-\\d{2}-\\d{2}$/.test(end)||end<start||!Number.isFinite(tax)||tax<0||tax>100||(scope==="department"&&!department)||(scope==="individual"&&!uuid(userId)))return reply({error:"Choose a valid pay period, scope and tax rate."},400);
  let q=db.from("mc_employee_profiles").select("user_id,department_key,level_code,monthly_salary_kobo,paystack_recipient_code,employment_status").eq("employment_type","in_house_salaried").eq("employment_status","active").not("monthly_salary_kobo","is",null);
  if(scope==="department")q=q.eq("department_key",department!);
  if(scope==="individual")q=q.eq("user_id",userId as string);
  const {data:employees,error:employeeError}=await q;
  if(employeeError||!employees?.length)return reply({error:"No active salaried employees with configured salaries match this payroll selection."},404);
  const gross=employees.reduce((s,e)=>s+Number(e.monthly_salary_kobo??0),0),taxTotal=Math.round(gross*tax/100),net=gross-taxTotal;
  const {data:run,error:runError}=await db.from("mc_payroll_runs").insert({period_start:start,period_end:end,scope_mode:scope,department_key:department,requested_user_id:userId, status:"awaiting_approval",employee_count:employees.length,gross_total_kobo:gross,tax_total_kobo:taxTotal,net_total_kobo:net,tax_rate:tax,created_by:actor}).select("*").single();
  if(runError||!run)return fail(runError,"Payroll draft could not be created.");
  const rows=employees.map(e=>{const t=Math.round(Number(e.monthly_salary_kobo)*tax/100);return {payroll_run_id:run.id,employee_user_id:e.user_id,department_key:e.department_key,level_code:e.level_code,gross_kobo:e.monthly_salary_kobo,tax_kobo:t,net_kobo:Number(e.monthly_salary_kobo)-t,status:e.paystack_recipient_code?"pending":"skipped",failure_reason:e.paystack_recipient_code?null:"Bank beneficiary has not been registered."};});
  const {error:itemError}=await db.from("mc_payroll_items").insert(rows);
  if(itemError){await db.from("mc_payroll_runs").delete().eq("id",run.id);return fail(itemError,"Payroll items could not be prepared.");}
  await db.from("mc_director_audit_log").insert({actor_user_id:actor,action:"payroll_draft_created",target_type:"payroll_run",target_id:run.id,details:{scope_mode:scope,department_key:department,employee_count:employees.length,gross_total_kobo:gross,tax_total_kobo:taxTotal,net_total_kobo:net}});
  return reply({run,items:rows},201);
 }
 if(action==="pay_and_approve"){
  const runId=body.run_id;
  if(!uuid(runId))return reply({error:"A valid payroll run is required."},400);
  if(!paystack)return reply({error:"PAYSTACK_SECRET_KEY is not configured for salary transfers."},503);
  const {data:run,error:runError}=await db.from("mc_payroll_runs").select("*").eq("id",runId).maybeSingle();
  if(runError||!run)return reply({error:"Payroll run not found."},404);
  if(!["awaiting_approval","approved","processing","partial"].includes(run.status))return reply({error:"This payroll run is not awaiting payment approval."},409);
  const {data:items,error:itemError}=await db.from("mc_payroll_items").select("*").eq("payroll_run_id",runId).in("status",["pending","failed"]);
  if(itemError)return reply({error:"Payroll items could not be loaded."},503);
  const employeeIds=[...new Set((items??[]).map((item:Record<string,unknown>)=>String(item.employee_user_id)))];
  const employeeProfiles=employeeIds.length?await db.from("mc_employee_profiles").select("user_id,paystack_recipient_code").in("user_id",employeeIds):{data:[],error:null};
  if(employeeProfiles.error)return reply({error:"Employee payout details could not be loaded."},503);
  const recipientByUser=new Map((employeeProfiles.data??[]).map((employee:Record<string,unknown>)=>[String(employee.user_id),employee.paystack_recipient_code]));
  await db.from("mc_payroll_runs").update({status:"processing",approved_by:actor,approved_at:new Date().toISOString(),processed_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",runId);
  const results=[];
  for(const item of items??[]){
   const recipient=recipientByUser.get(String(item.employee_user_id));
   if(!recipient||Number(item.net_kobo)<=0){await db.from("mc_payroll_items").update({status:"skipped",failure_reason:!recipient?"Missing verified Paystack beneficiary.":"Net salary is zero.",updated_at:new Date().toISOString()}).eq("id",item.id);results.push({id:item.id,status:"skipped"});continue;}
   const reference=item.paystack_reference||("mc_salary_"+crypto.randomUUID().replaceAll("-",""));
   await db.from("mc_payroll_items").update({status:"queued",paystack_reference:reference,failure_reason:null,updated_at:new Date().toISOString()}).eq("id",item.id);
   try{
    const response=await fetch("https://api.paystack.co/transfer",{method:"POST",headers:{Authorization:"Bearer "+paystack,"Content-Type":"application/json"},body:JSON.stringify({source:"balance",amount:Number(item.net_kobo),currency:"NGN",recipient,reference,reason:"Mathematics Clinic salary "+run.period_start+" to "+run.period_end})});
    const payload=await response.json().catch(()=>null);
    if(!response.ok||payload?.status!==true){await db.from("mc_payroll_items").update({status:"failed",failure_reason:text(payload?.message,500)||"Paystack transfer request failed.",updated_at:new Date().toISOString()}).eq("id",item.id);results.push({id:item.id,status:"failed"});continue;}
    const status=payload.data?.status==="success"?"success":"queued";
    await db.from("mc_payroll_items").update({status,paystack_transfer_code:payload.data?.transfer_code??null,paid_at:status==="success"?new Date().toISOString():null,updated_at:new Date().toISOString()}).eq("id",item.id);
    results.push({id:item.id,status,reference});
   }catch(e){
    // Keep queued: an ambiguous network outcome must never be blindly re-sent.
    await db.from("mc_payroll_items").update({status:"queued",failure_reason:"Transfer outcome is being reconciled; do not retry this reference.",updated_at:new Date().toISOString()}).eq("id",item.id);
    results.push({id:item.id,status:"queued",reference});
   }
  }
  const {data:finalItems}=await db.from("mc_payroll_items").select("status").eq("payroll_run_id",runId);
  const statuses=(finalItems??[]).map(x=>x.status),success=statuses.filter(x=>x==="success").length,queued=statuses.filter(x=>x==="queued").length,failed=statuses.filter(x=>x==="failed").length;
  const finalStatus=queued?"processing":success===statuses.length?"paid":success?"partial":failed?"failed":"partial";
  await db.from("mc_payroll_runs").update({status:finalStatus,completed_at:queued?null:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",runId);
  await db.from("mc_director_audit_log").insert({actor_user_id:actor,action:"payroll_payment_approved_and_initiated",target_type:"payroll_run",target_id:runId,details:{items:results,final_status:finalStatus}});
  return reply({ok:true,run_id:runId,status:finalStatus,results});
 }
 return reply({error:"Unsupported payroll action."},400);
});