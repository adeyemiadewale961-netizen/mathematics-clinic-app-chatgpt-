import { createClient } from "npm:@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const phoneDigits = (value: unknown) => typeof value === "string" ? value.replace(/[^0-9]/g, "") : "";
const syntheticEmail = async (phone: string) => {
  const bytes = new TextEncoder().encode(phone);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return `phone-${hash}@auth.mathematicsclinic.com`;
};
const getAdmin = () => {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
};
const issueSessionToken = async (admin: ReturnType<typeof getAdmin>, email: string) => {
  if (!admin) return null;
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data?.properties?.hashed_token) return null;
  return data.properties.hashed_token as string;
};

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const admin = getAdmin();
  if (!admin) return json({ error: "Phone registration is not configured." }, 503);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid registration details." }, 400); }
  const phone = phoneDigits(body.phone);
  const pin = typeof body.pin === "string" ? body.pin : "";
  const role = body.role;
  const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const gender = body.gender;
  const salutation = typeof body.salutation === "string" ? body.salutation : "";
  const age = Number(body.age);
  const level = Number(body.academic_level);
  const state = typeof body.state === "string" ? body.state.trim() : "";
  const country = typeof body.country === "string" ? body.country.trim() : "";
  if (country.length < 2 || country.length > 100) return json({ error: "Enter your country." }, 400);
  if (((phone.length > 0 && (phone.length < 8 || phone.length > 15)) || (phone.length === 0 && !email)) || !/^\d{4}$/.test(pin)) {
    return json({ error: "Enter a valid phone number and the same four-digit PIN twice." }, 400);
  }
  if (!fullName || fullName.length > 160 || !["student", "teacher", "parent"].includes(String(role)) ||
      !["Male", "Female"].includes(String(gender)) || !Number.isInteger(age) || age < 5 || age > 99 ||
      ![1, 2, 3].includes(level) ||
      ((role === "teacher" || role === "parent") && !["Mr", "Miss", "Mrs"].includes(salutation)) ||
      (role === "student" && salutation !== "")) {
    return json({ error: "Please complete all required registration details correctly." }, 400);
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: "Enter a valid email address or leave it blank." }, 400);
  }

  const authEmail = await syntheticEmail(crypto.randomUUID());
  const randomPassword = Array.from(crypto.getRandomValues(new Uint8Array(48)), (b) => b.toString(16).padStart(2, "0")).join("");
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: authEmail,
    password: randomPassword,
    email_confirm: true,
    user_metadata: { full_name: fullName, phone_number: phone, clinic_auth_method: "phone_pin" },
  });
  if (createError || !created.user) {
    console.error("clinic-phone-register auth.createUser failed", { code: createError?.status, message: createError?.message });
    const reason = createError?.message?.toLowerCase().includes("already") || createError?.message?.toLowerCase().includes("registered")
      ? "An authentication account with these details already exists. Use Sign in or contact support to link your existing Clinic account."
      : "Supabase could not create the secure sign-in identity. Check that Email provider is enabled in Supabase Auth, then retry. Support reference: AUTH_CREATE_USER.";
    return json({ error: reason }, 409);
  }

  try {
    const pinHash = await bcrypt.hash(pin, 12);
    const { data: account, error: accountError } = await admin.rpc("mc_register_phone_pin_account", {
      p_user_id: created.user.id,
      p_role: role,
      p_full_name: fullName,
      p_phone: phone || null,
      p_email: email || null,
      p_gender: gender,
      p_salutation: salutation || null,
      p_age: age,
      p_birth_year: Number(body.birth_year),
      p_academic_level: level,
      p_state: state || null,
      p_country: country,
      p_pin_hash: pinHash,
    });
    if (accountError || account?.ok !== true) {
      await admin.auth.admin.deleteUser(created.user.id);
      const message = accountError?.code === "23505"
        ? "This account could not be created because one of its account details conflicts with an existing record."
        : "Your account could not be created. Please check your details and try again.";
      return json({ error: message }, accountError?.code === "23505" ? 409 : 503);
    }

    const hashedToken = await issueSessionToken(admin, authEmail);
    if (!hashedToken) {
      return json({ error: "Your account was created, but sign-in could not be started. Please sign in with your phone and PIN." }, 503);
    }
    return json({ ok: true, clinic_id: account.clinic_id, hashed_token: hashedToken });
  } catch {
    await admin.auth.admin.deleteUser(created.user.id);
    return json({ error: "Registration could not be completed. Please try again." }, 503);
  }
});
