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

  let body: { userId?: string; role?: string; branchId?: string | null };
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "A JSON object is required" }, 400);
  }

  const userId = body.userId?.trim();
  const role = body.role;
  const branchId = body.branchId ?? null;
  const allowedRoles = ["lead", "admin", "teacher", "student", "parent"];

  if (!userId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
    return json({ error: "A valid userId is required" }, 400);
  }
  if (!role || !allowedRoles.includes(role)) {
    return json({ error: "Role is not assignable through this endpoint" }, 400);
  }
  if (branchId !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(branchId)) {
    return json({ error: "branchId must be a UUID or null" }, 400);
  }

  // The SQL function checks Director authority and writes the assignment plus
  // audit row in one transaction. Its EXECUTE privilege is service_role only.
  const { data: assignment, error: assignmentError } = await admin.rpc(
    "assign_user_role_with_audit",
    {
      p_actor_user_id: authData.user.id,
      p_target_user_id: userId,
      p_role: role,
      p_branch_id: branchId,
    },
  );

  if (assignmentError) {
    if (assignmentError.code === "23505") {
      return json({ error: "This role is already assigned" }, 409);
    }
    if (assignmentError.code === "42501") {
      return json({ error: "Forbidden: Director permission required" }, 403);
    }
    if (assignmentError.code === "22023") {
      return json({ error: "Role is not assignable through this endpoint" }, 400);
    }
    return json({ error: "Role assignment failed" }, 500);
  }

  return json({ assignment }, 201);
});
