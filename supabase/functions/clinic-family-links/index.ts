import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sign in to manage family links." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "Family linking is not configured." }, 503);

  const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your sign-in could not be verified." }, 401);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid family-link request." }, 400); }

  const userId = auth.user.id;
  const reply = (value: unknown, status = 200) => json(value, status);
  const asText = (value: unknown, max = 200) => typeof value === "string" ? value.trim().slice(0, max) : "";
  const { data: ownIdentity } = await admin.from("mc_clinic_auth_identities")
    .select("clinic_id").eq("user_id", userId).maybeSingle();
  const { data: ownAccount } = ownIdentity?.clinic_id
    ? await admin.from("mc_clinic_accounts").select("clinic_id,account_role,account_status,full_name,birth_year,birth_month,birth_day")
        .eq("clinic_id", ownIdentity.clinic_id).maybeSingle()
    : { data: null };
  const hashCode = async (value: string) => {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest)).map((part) => part.toString(16).padStart(2, "0")).join("");
  };
  const notifyUser = async (recipient: string, title: string, message: string, payload: Record<string, unknown>, key: string) => {
    await admin.from("mc_notifications").insert({
      user_id: recipient, category: "family_link", title, body: message, payload,
      scheduled_for: new Date().toISOString(), idempotency_key: key,
    });
  };

  const { data: relationshipSettings, error: relationshipSettingsError } = await admin.from("mc_relationship_settings")
    .select("parent_links_enabled,teacher_links_enabled").eq("id", true).maybeSingle();
  if (relationshipSettingsError) return reply({ error: "Parent connection settings could not be checked." }, 503);
  const parentLinksEnabled = relationshipSettings?.parent_links_enabled !== false;
  if (body.action === "relationship_settings") return reply({ ok: true, settings: { parent_links_enabled: parentLinksEnabled, teacher_links_enabled: relationshipSettings?.teacher_links_enabled !== false } });
  const parentConnectionActions = new Set(["request_link","list_link_requests","accept_link_request","decline_link_request","list_parents","list_children","child_app_minimized","create_parent_task","list_parent_tasks","complete_parent_task"]);
  if (parentConnectionActions.has(String(body.action)) && !parentLinksEnabled) {
    return reply({ error: "Parent–student connections have been temporarily disabled by the Director." }, 403);
  }

  if (body.action === "request_link") {
    if (!ownAccount || ownAccount.account_status !== "active" || !["parent", "student"].includes(ownAccount.account_role)) return reply({ error: "Only active parent and student accounts can link." }, 403);
    const otherId = asText(body.other_clinic_id, 32).toUpperCase().replace(/\\s+/g, "");
    if (!otherId || otherId === ownAccount.clinic_id) return reply({ error: "Enter the other person's Clinic ID." }, 400);
    const otherRole = ownAccount.account_role === "student" ? "parent" : "student";
    const { data: other } = await admin.from("mc_clinic_accounts").select("clinic_id,account_role,account_status,full_name,birth_year,birth_month,birth_day").eq("clinic_id", otherId).maybeSingle();
    if (!other || other.account_role !== otherRole || other.account_status !== "active") return reply({ error: otherRole === "parent" ? "No active parent account was found with that Clinic ID." : "No active student account was found with that Clinic ID." }, 404);
    const childId = ownAccount.account_role === "student" ? ownAccount.clinic_id : other.clinic_id;
    const parentId = ownAccount.account_role === "parent" ? ownAccount.clinic_id : other.clinic_id;
    const child = ownAccount.account_role === "student" ? ownAccount : other;
    const parent = ownAccount.account_role === "parent" ? ownAccount : other;
    const validDob = (x: {birth_year?:number|null;birth_month?:number|null;birth_day?:number|null}) => {
      const y=Number(x.birth_year),m=Number(x.birth_month),d=Number(x.birth_day);
      if(!Number.isInteger(y)||y<1900||!Number.isInteger(m)||m<1||m>12||!Number.isInteger(d)||d<1||d>31)return null;
      const v=new Date(Date.UTC(y,m-1,d));return v.getUTCFullYear()===y&&v.getUTCMonth()===m-1&&v.getUTCDate()===d?v:null;
    };
    const cd=validDob(child),pd=validDob(parent);
    if(!cd||!pd)return reply({error:"The date of birth on both accounts must be verified before linking. Please contact Customer Care."},400);
    const min=new Date(cd.getTime());min.setUTCFullYear(min.getUTCFullYear()-12);
    if(pd.getTime()>min.getTime())return reply({error:"The parent account must be at least 12 years older than the student. Contact Customer Care if the details are incorrect."},403);
    const {data:existing}=await admin.from("mc_parent_child_links").select("parent_clinic_id").eq("child_clinic_id",childId).maybeSingle();
    if(existing)return reply({error:existing.parent_clinic_id===parentId?"These accounts are already linked.":"This child is already linked to another parent. Contact Customer Care."},409);
    const {data:pending}=await admin.from("mc_family_link_requests").select("id").eq("child_clinic_id",childId).eq("parent_clinic_id",parentId).eq("status","pending_confirmation").maybeSingle();
    if(pending)return reply({ok:true,request_id:pending.id,message:"A link request is already waiting for confirmation. It will remain until accepted or declined."});
    const {data:created,error:createError}=await admin.from("mc_family_link_requests").insert({child_clinic_id:childId,parent_clinic_id:parentId,requested_by_user_id:userId,status:"pending_confirmation",code_hash:null,code_expires_at:null,code_attempts:0}).select("id").single();
    if(createError||!created)return reply({error:"The family-link request could not be created."},503);
    const recipientClinicId=ownAccount.account_role==="student"?parentId:childId;
    const {data:recipient}=await admin.from("mc_clinic_auth_identities").select("user_id").eq("clinic_id",recipientClinicId).limit(1).maybeSingle();
    if(recipient?.user_id)await notifyUser(recipient.user_id,"Parent–child link request",ownAccount.full_name+" wants to link your Mathematics Clinic accounts. Open Notifications or the Parents/Children area to accept or decline.",{type:"family_link_request",request_id:created.id},"family-link-request:"+created.id+":"+recipient.user_id);
    return reply({ok:true,request_id:created.id,message:"Request sent. It will stay in Notifications until the other account responds."});
  }

  if (body.action === "list_link_requests") {
    if (!ownAccount || !["parent","student"].includes(ownAccount.account_role)) return reply({error:"Family-link requests are only available to parents and students."},403);
    const column=ownAccount.account_role==="parent"?"parent_clinic_id":"child_clinic_id";
    const {data,error}=await admin.from("mc_family_link_requests").select("id,child_clinic_id,parent_clinic_id,status,created_at,requested_by_user_id").eq(column,ownAccount.clinic_id).eq("status","pending_confirmation").order("created_at",{ascending:false});
    if(error)return reply({error:"Family-link requests could not be loaded."},503);
    const rows=await Promise.all((data??[]).map(async(row)=>{
      const otherId=ownAccount.account_role==="parent"?row.child_clinic_id:row.parent_clinic_id;
      const {data:other}=await admin.from("mc_clinic_accounts").select("full_name").eq("clinic_id",otherId).maybeSingle();
      return {...row,other_name:other?.full_name??"",other_clinic_id:otherId,can_accept:row.requested_by_user_id!==userId};
    }));
    return reply({ok:true,requests:rows});
  }

  if (body.action === "accept_link_request") {
    if(!ownAccount||ownAccount.account_status!=="active"||!["parent","student"].includes(ownAccount.account_role))return reply({error:"Only an active parent or student can accept a family link."},403);
    const requestId=asText(body.request_id,64);
    const column=ownAccount.account_role==="parent"?"parent_clinic_id":"child_clinic_id";
    const {data:linkRequest,error}=await admin.from("mc_family_link_requests").select("*").eq("id",requestId).eq(column,ownAccount.clinic_id).eq("status","pending_confirmation").maybeSingle();
    if(error||!linkRequest)return reply({error:"This request is no longer waiting for your confirmation."},404);
    if(linkRequest.requested_by_user_id===userId)return reply({error:"The other account must accept this request."},403);
    const {data:existing}=await admin.from("mc_parent_child_links").select("parent_clinic_id").eq("child_clinic_id",linkRequest.child_clinic_id).maybeSingle();
    if(existing&&existing.parent_clinic_id!==linkRequest.parent_clinic_id)return reply({error:"This child is already linked to another parent. Contact Customer Care."},409);
    if(!existing){
      const {error:insertError}=await admin.from("mc_parent_child_links").insert({child_clinic_id:linkRequest.child_clinic_id,parent_clinic_id:linkRequest.parent_clinic_id,linked_by:userId});
      if(insertError)return reply({error:"The family link could not be saved. Please try again."},503);
    }
    const {error:updateError}=await admin.from("mc_family_link_requests").update({status:"accepted",code_hash:null,code_expires_at:null,confirmed_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",requestId).eq("status","pending_confirmation");
    if(updateError)return reply({error:"The link was created but its request status could not be updated. Refresh the page."},503);
    const {data:requester}=await admin.from("mc_clinic_auth_identities").select("user_id").eq("user_id",linkRequest.requested_by_user_id).maybeSingle();
    if(requester?.user_id)await notifyUser(requester.user_id,"Parent–child accounts linked","The other account accepted your request. Your family link is now active.",{type:"family_link_confirmed",request_id:requestId},"family-link-confirmed:"+requestId);
    return reply({ok:true,message:"Parent and child accounts are now linked."});
  }

  if (body.action === "decline_link_request") {
    if(!ownAccount||!["parent","student"].includes(ownAccount.account_role))return reply({error:"Only a parent or student can decline a family link."},403);
    const requestId=asText(body.request_id,64);
    const column=ownAccount.account_role==="parent"?"parent_clinic_id":"child_clinic_id";
    const {data:row,error}=await admin.from("mc_family_link_requests").select("id,requested_by_user_id").eq("id",requestId).eq(column,ownAccount.clinic_id).eq("status","pending_confirmation").maybeSingle();
    if(error||!row||row.requested_by_user_id===userId)return reply({error:"This request cannot be declined from this account."},404);
    const {error:updateError}=await admin.from("mc_family_link_requests").update({status:"declined",updated_at:new Date().toISOString()}).eq("id",requestId);
    if(updateError)return reply({error:"The request could not be declined."},503);
    return reply({ok:true,message:"The link request was declined."});
  }

  if (body.action === "list_parents") {
    if (!ownAccount || ownAccount.account_role !== "student") return reply({ error: "Only student accounts can view linked parents." }, 403);
    const { data: links, error } = await admin.from("mc_parent_child_links").select("parent_clinic_id,created_at").eq("child_clinic_id", ownAccount.clinic_id).order("created_at", { ascending: true });
    if (error) return reply({ error: "Linked parents could not be loaded." }, 503);
    const parents = await Promise.all((links ?? []).map(async (link) => {
      const { data: parent } = await admin.from("mc_clinic_accounts").select("clinic_id,full_name").eq("clinic_id", link.parent_clinic_id).maybeSingle();
      return parent ? { ...parent, linked_at: link.created_at } : null;
    }));
    return reply({ ok: true, parents: parents.filter(Boolean) });
  }

  if (body.action === "create_parent_task") {
    if(!ownAccount||ownAccount.account_role!=="parent"||ownAccount.account_status!=="active")return reply({error:"Only an active parent account can assign a child task."},403);
    const childId=asText(body.child_clinic_id,32).toUpperCase();
    const title=asText(body.title,120),instructions=asText(body.instructions,2000);
    const dueAtText=asText(body.due_at,64);
    const dueAt=dueAtText?new Date(dueAtText):null;
    if(title.length<2)return reply({error:"Enter a task title."},400);
    if(!dueAt||Number.isNaN(dueAt.getTime()))return reply({error:"Choose when this task is due."},400);
    if(dueAt.getTime()<Date.now()-60_000)return reply({error:"Choose a future task time."},400);
    const {data:link}=await admin.from("mc_parent_child_links").select("child_clinic_id").eq("parent_clinic_id",ownAccount.clinic_id).eq("child_clinic_id",childId).maybeSingle();
    if(!link)return reply({error:"You can only assign tasks to a child linked to your account."},403);
    const {data:task,error}=await admin.from("mc_parent_tasks").insert({parent_clinic_id:ownAccount.clinic_id,child_clinic_id:childId,title,instructions,due_at:dueAt.toISOString()}).select("id,title,instructions,created_at,due_at,completed_at").single();
    if(error||!task)return reply({error:"The task could not be assigned."},503);
    const {data:identity}=await admin.from("mc_clinic_auth_identities").select("user_id").eq("clinic_id",childId).limit(1).maybeSingle();
    if(identity?.user_id)await notifyUser(identity.user_id,"New task from your parent",title+(instructions?" — "+instructions:"")+" · Due "+dueAt.toLocaleString("en-NG",{timeZone:"Africa/Lagos"}),{type:"parent_task",task_id:task.id,due_at:dueAt.toISOString()},"parent-task:"+task.id);
    return reply({ok:true,task,message:"Task added to the child's Parents area."});
  }

  if (body.action === "list_parent_tasks") {
    if(!ownAccount||!["parent","student"].includes(ownAccount.account_role))return reply({error:"Only parents and students can view family tasks."},403);
    let query=admin.from("mc_parent_tasks").select("id,parent_clinic_id,child_clinic_id,title,instructions,created_at,due_at,completed_at");
    query=ownAccount.account_role==="student"?query.eq("child_clinic_id",ownAccount.clinic_id):query.eq("parent_clinic_id",ownAccount.clinic_id);
    const {data,error}=await query.order("created_at",{ascending:false}).limit(100);
    if(error)return reply({error:"Parent tasks could not be loaded."},503);
    const rows=await Promise.all((data??[]).map(async(task)=>{
      const otherId=ownAccount.account_role==="student"?task.parent_clinic_id:task.child_clinic_id;
      const {data:other}=await admin.from("mc_clinic_accounts").select("full_name").eq("clinic_id",otherId).maybeSingle();
      return {...task,other_name:other?.full_name??""};
    }));
    return reply({ok:true,tasks:rows});
  }

  if (body.action === "complete_parent_task") {
    if(!ownAccount||ownAccount.account_role!=="student"||ownAccount.account_status!=="active")return reply({error:"Only the assigned student can complete this task."},403);
    const taskId=asText(body.task_id,64);
    const {data:task,error}=await admin.from("mc_parent_tasks").update({completed_at:new Date().toISOString(),completed_by_user_id:userId}).eq("id",taskId).eq("child_clinic_id",ownAccount.clinic_id).is("completed_at",null).select("id,parent_clinic_id,title").maybeSingle();
    if(error)return reply({error:"The task could not be marked complete."},503);
    if(!task)return reply({error:"This task is already complete or was not assigned to your account."},404);
    const {data:parentIdentity}=await admin.from("mc_clinic_auth_identities").select("user_id").eq("clinic_id",task.parent_clinic_id).limit(1).maybeSingle();
    if(parentIdentity?.user_id)await notifyUser(parentIdentity.user_id,"Child completed a task",ownAccount.full_name+" completed: "+task.title,{type:"parent_task_completed",task_id:task.id},"parent-task-completed:"+task.id);
    return reply({ok:true,message:"Task marked as completed."});
  }

  if (body.action === "customer_care_request") {
    const message = asText(body.message, 2000);
    if (message.length < 5) return reply({ error: "Please describe the issue in at least five characters." }, 400);
    const { data: identity } = await admin.from("mc_clinic_identity_links").select("clinic_id").eq("user_id", userId).maybeSingle();
    const { data: request, error } = await admin.from("mc_family_support_requests")
      .insert({ requester_user_id: userId, requester_clinic_id: identity?.clinic_id ?? null, message })
      .select("id").single();
    if (error || !request) return reply({ error: "Your Customer Care request could not be sent. Please try again." }, 503);
    const { data: admins } = await admin.from("user_roles").select("user_id").in("role", ["director", "admin", "lead", "lead_admin"]);
    const recipients = [...new Set((admins ?? []).map((row: { user_id: string }) => row.user_id).filter(Boolean))];
    if (recipients.length) {
      await admin.from("mc_notifications").insert(recipients.map((recipient) => ({
        user_id: recipient, category: "customer_care", title: "New family-link support request",
        body: "A student has requested help with parent linking. Open the support request queue.",
        payload: { type: "family_link_support", request_id: request.id },
        scheduled_for: new Date().toISOString(),
        idempotency_key: "family-link-support:" + request.id + ":" + recipient,
      })));
    }
    return reply({ ok: true, request_id: request.id, message: "Your message has been sent to Mathematics Clinic Customer Care." });
  }

  if (body.action === "child_app_minimized") {
    const { data: identity, error: identityError } = await admin.from("mc_clinic_identity_links")
      .select("clinic_id").eq("user_id", userId).maybeSingle();
    if (identityError || !identity?.clinic_id) return reply({ error: "Student account could not be verified." }, 403);
    const { data: student, error: studentError } = await admin.from("mc_clinic_accounts")
      .select("clinic_id,full_name,account_role,account_status").eq("clinic_id", identity.clinic_id).maybeSingle();
    if (studentError || !student || student.account_role !== "student" || student.account_status !== "active") {
      return reply({ error: "Only active student accounts can send this alert." }, 403);
    }
    const { data: links, error: linksError } = await admin.from("mc_parent_child_links")
      .select("parent_clinic_id").eq("child_clinic_id", student.clinic_id);
    if (linksError) return reply({ error: "Parent link could not be checked." }, 503);
    const recipients: string[] = [];
    for (const link of links ?? []) {
      const { data: parentIdentity } = await admin.from("mc_clinic_auth_identities")
        .select("user_id").eq("clinic_id", link.parent_clinic_id).limit(1).maybeSingle();
      if (parentIdentity?.user_id) recipients.push(parentIdentity.user_id);
    }
    const uniqueRecipients = [...new Set(recipients)];
    if (!uniqueRecipients.length) return reply({ ok: true, notified: 0, reason: "No linked parent account." });
    const bucket = Math.floor(Date.now() / (10 * 60 * 1000));
    const rows = uniqueRecipients.map((recipient) => ({
      user_id: recipient, category: "child_activity", title: "Your child left Mathematics Clinic",
      body: student.full_name + " has minimized or left the Mathematics Clinic app.",
      payload: { type: "child_app_minimized", student_clinic_id: student.clinic_id },
      scheduled_for: new Date().toISOString(),
      idempotency_key: "child-minimized:" + student.clinic_id + ":" + bucket + ":" + recipient,
    }));
    const { error: notificationError } = await admin.from("mc_notifications").upsert(rows, { onConflict: "idempotency_key", ignoreDuplicates: true });
    if (notificationError) return reply({ error: "Parent notification could not be queued." }, 503);
    return reply({ ok: true, notified: uniqueRecipients.length });
  }

  if (body.action === "get_my_parent_phone") {
    const { data, error } = await admin.rpc("mc_get_student_parent_phone", {
      p_student_user_id: auth.user.id,
    });
    if (error) return json({ error: "Your saved parent phone could not be loaded." }, 403);
    return json({ ok: true, parent_phone: data || "" });
  }

  if (body.action === "list_children") {
    const { data, error } = await admin.rpc("mc_get_parent_linked_children", {
      p_parent_user_id: auth.user.id,
    });
    if (error) return json({ error: "Your linked children could not be loaded." }, 403);
    const children = await Promise.all((data || []).map(async (child: {
      clinic_id: string; full_name: string; academic_level: number | null;
      state: string | null; linked_at: string;
    }) => {
      const { data: identity } = await admin.from("mc_clinic_auth_identities")
        .select("user_id").eq("clinic_id", child.clinic_id).limit(1).maybeSingle();
      if (!identity?.user_id) {
        return { ...child, practice_attempts: 0, completed_practices: 0, practice_score: 0, points_balance: 0, coin_balance: 0 };
      }
      const [attempts, points, coins] = await Promise.all([
        admin.from("mc_practice_attempts").select("id,score,status")
          .eq("user_id", identity.user_id),
        admin.from("mc_points_accounts").select("balance")
          .eq("user_id", identity.user_id).maybeSingle(),
        admin.from("mc_coin_wallets").select("balance")
          .eq("user_id", identity.user_id).maybeSingle(),
      ]);
      const rows = attempts.data || [];
      return {
        ...child,
        practice_attempts: rows.length,
        completed_practices: rows.filter((row: { status: string }) => row.status === "completed").length,
        practice_score: rows.reduce((sum: number, row: { score: number }) => sum + (row.score || 0), 0),
        points_balance: points.data?.balance ?? 0,
        coin_balance: coins.data?.balance ?? 0,
      };
    }));
    return json({ ok: true, children });
  }

  return json({ error: "Unsupported family-link action." }, 400);
});
