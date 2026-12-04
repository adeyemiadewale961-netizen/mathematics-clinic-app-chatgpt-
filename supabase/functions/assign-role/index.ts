import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authorization = request.headers.get("Authorization");
  const token = authorization?.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Unauthorized" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json({ error: "Server configuration is incomplete" }, 500);
  }

  // Verify the caller's JWT using Supabase Auth; never trust a user ID in the body.
  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Unauthorized" }, 401);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Director role is granted only through a separate trusted bootstrap procedure.
  const { data: directorRole, error: roleError } = await admin
    .from("user_roles")
    .select("id")
    .eq("user_id", authData.user.id)
    .eq("role", "director")
    .is("branch_id", null)
    .maybeSingle();

  if (roleError) return json({ error: "Could not verify permissions" }, 500);
  if (!directorRole) return json({ error: "Forbidden: Director permission required" }, 403);

  let body: { userId?: string; role?: string; branchId?: string | null };
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const userId = body.userId?.trim();
  const role = body.role;
  const branchId = body.branchId ?? null;
  const allowedRoles = ["lead", "admin", "teacher", "student", "parent"];

  if (!userId || !/^[0-9a-f-]{36}$/i.test(userId)) {
    return json({ error: "A valid userId is required" }, 400);
  }
  if (!role || !allowedRoles.includes(role)) {
    return json({ error: "Role is not assignable through this endpoint" }, 400);
  }
  if (branchId !== null && !/^[0-9a-f-]{36}$/i.test(branchId)) {
    return json({ error: "branchId must be a UUID or null" }, 400);
  }

  const { data: assigned, error: insertError } = await admin
    .from("user_roles")
    .insert({
      user_id: userId,
      role,
      branch_id: branchId,
      assigned_by: authData.user.id,
    })
    .select("id, user_id, role, branch_id, assigned_by, created_at")
    .single();

  if (insertError) {
    if (insertError.code === "23505") return json({ error: "This role is already assigned" }, 409);
    return json({ error: "Role assignment failed" }, 500);
  }

  const { error: auditError } = await admin.from("role_audit_log").insert({
    actor_user_id: authData.user.id,
    target_user_id: userId,
    action: "role_assigned",
    details: { role, branch_id: branchId, role_assignment_id: assigned.id },
  });
  if (auditError) {
    // Revoke the just-created role if its audit record cannot be persisted.
    await admin.from("user_roles").delete().eq("id", assigned.id);
    return json({ error: "Audit logging failed; role assignment was rolled back" }, 500);
  }

  return json({ assignment: assigned }, 201);
});
