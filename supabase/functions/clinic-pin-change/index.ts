import { createClient } from "npm:@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";
const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } });
Deno.serve(async (request: Request) => {
 if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
 if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
 const token = request.headers.get("Authorization")?.match(/^Bearer\\s+(.+)$/i)?.[1];
 if (!token) return json({ error: "Sign in before changing your PIN." }, 401);
 let body: Record<string, unknown>; try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
 const currentPin = typeof body.current_pin === "string" ? body.current_pin : "";
 const newPin = typeof body.new_pin === "string" ? body.new_pin : "";
 if (!/^\\d{4}$/.test(currentPin) || !/^\\d{4}$/.test(newPin) || currentPin === newPin) return json({ error: "Enter your current PIN and a different four-digit new PIN." }, 400);
 const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if (!url || !anon || !service) return json({ error: "PIN service is not configured." }, 503);
 const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
 const { data: auth, error: authError } = await authClient.auth.getUser(token);
 if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);
 const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
 const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id", auth.user.id).limit(1).maybeSingle();
 if (identityError || !identity?.clinic_id) return json({ error: "Your verified Clinic identity could not be found." }, 403);
 const { data: account, error: accountError } = await admin.from("mc_clinic_accounts").select("clinic_id,pin_hash,pin_hash_scheme,account_status").eq("clinic_id", identity.clinic_id).maybeSingle();
 if (accountError || !account || account.account_status !== "active") return json({ error: "Your active Clinic account could not be verified." }, 403);
 const { data: limits, error: limitsError } = await admin.from("mc_clinic_pin_attempt_limits").select("locked_until").eq("clinic_id", account.clinic_id).maybeSingle();
 if (limitsError) return json({ error: "PIN security check is unavailable." }, 503);
 if (limits?.locked_until && new Date(limits.locked_until).getTime() > Date.now()) return json({ error: "Too many incorrect PIN attempts. Try again after the security lock expires." }, 429);
 let matches = false; try { matches = Boolean(account.pin_hash && account.pin_hash_scheme === "bcrypt" && await bcrypt.compare(currentPin, account.pin_hash)); } catch { matches = false; }
 if (!matches) { await admin.rpc("mc_clinic_record_pin_failure", { p_clinic_id: account.clinic_id }); return json({ error: "Your current PIN is incorrect." }, 403); }
 const hash = await bcrypt.hash(newPin, 12);
 const { data: updated, error: updateError } = await admin.from("mc_clinic_accounts").update({ pin_hash: hash, pin_hash_scheme: "bcrypt", pin_hash_updated_at: new Date().toISOString() }).eq("clinic_id", account.clinic_id).eq("pin_hash", account.pin_hash).select("clinic_id").maybeSingle();
 if (updateError || !updated) return json({ error: "PIN update could not be completed. Please retry." }, 503);
 const { error: clearError } = await admin.rpc("mc_clinic_clear_pin_failures", { p_clinic_id: account.clinic_id });
 if (clearError) return json({ error: "PIN changed, but security counters could not be reset. Contact support." }, 503);
 const { error: auditError } = await admin.from("mc_clinic_pin_security_audit").insert({ clinic_id: account.clinic_id, actor_user_id: auth.user.id, action: "pin_changed" });
 if (auditError) return json({ error: "PIN changed, but the security audit could not be saved. Contact support." }, 503);
 return json({ ok: true, message: "Your Clinic PIN has been changed." });
});