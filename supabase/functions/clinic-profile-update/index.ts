import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in to edit your profile." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Profile service is not configured." }, 503);
  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);

  let body: Record<string, unknown> = {};
  let photoFile: File | null = null;
  try {
    if ((request.headers.get("Content-Type") ?? "").toLowerCase().includes("multipart/form-data")) {
      const form = await request.formData();
      body.action = String(form.get("action") ?? "");
      const uploaded = form.get("file");
      if (uploaded instanceof File) photoFile = uploaded;
    } else {
      body = await request.json();
    }
  } catch { return json({ error: "Invalid profile update." }, 400); }
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
    .select("clinic_id").eq("user_id", auth.user.id).maybeSingle();
  if (identityError || !identity?.clinic_id) return json({ error: "Your verified Clinic account could not be found." }, 403);

  const { data: account, error: accountError } = await admin.from("mc_clinic_accounts")
    .select("clinic_id,full_name,phone,gender,state,country,birth_year,academic_level,age,account_status")
    .eq("clinic_id", identity.clinic_id).maybeSingle();
  if (accountError) return json({ error: "Your Clinic profile could not be loaded." }, 503);
  if (!account || account.account_status !== "active") return json({ error: "Your Clinic account is not active." }, 403);

  if (body.action === "upload_photo") {
    if (!photoFile) return json({ error: "Choose a profile picture to upload." }, 400);
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(photoFile.type) || photoFile.size < 1 || photoFile.size > 8 * 1024 * 1024) {
      return json({ error: "Choose a JPEG, PNG or WebP image up to 8 MB." }, 400);
    }
    const extension = photoFile.type === "image/png" ? "png" : photoFile.type === "image/webp" ? "webp" : "jpg";
    const path = identity.clinic_id + "/" + crypto.randomUUID() + "." + extension;
    const storage = admin.storage.from("clinic-profile-photos");
    const { error: uploadError } = await storage.upload(path, photoFile, {
      contentType: photoFile.type, upsert: false, cacheControl: "3600",
    });
    if (uploadError) return json({ error: "Your profile picture could not be stored securely." }, 503);
    const { data: signed, error: signedError } = await storage.createSignedUrl(path, 604800);
    if (signedError || !signed?.signedUrl) {
      await storage.remove([path]);
      return json({ error: "A secure profile picture link could not be created." }, 503);
    }
    const { error: photoUpdateError } = await admin.from("mc_clinic_accounts").update({
      profile_photo_path: path, profile_photo_url: null, updated_at: new Date().toISOString(),
    }).eq("clinic_id", identity.clinic_id);
    if (photoUpdateError) {
      await storage.remove([path]);
      return json({ error: "Your Clinic profile picture could not be saved." }, 503);
    }
    return json({ ok: true, profile_photo_url: signed.signedUrl });
  }

  const accountChanges: Record<string, unknown> = { updated_at: new Date().toISOString() };
  const profileChanges: Record<string, unknown> = { user_id: auth.user.id, updated_at: new Date().toISOString() };
  if (Object.prototype.hasOwnProperty.call(body, "full_name")) {
    const value = typeof body.full_name === "string" ? body.full_name.trim() : "";
    if (value.length < 2 || value.length > 100) return json({ error: "Enter a name between 2 and 100 characters." }, 400);
    accountChanges.full_name = value; profileChanges.display_name = value;
  }
  if (Object.prototype.hasOwnProperty.call(body, "salutation")) {
    const value = typeof body.salutation === "string" ? body.salutation.trim() : "";
    if (!["", "Mr", "Miss", "Mrs"].includes(value)) return json({ error: "Choose a valid title or salutation." }, 400);
    accountChanges.salutation = value || null;
  }
  if (Object.prototype.hasOwnProperty.call(body, "phone")) {
    const raw = typeof body.phone === "string" ? body.phone.trim() : "";
    const phone = raw.replace(/[^0-9+]/g, "");
    if (phone && !/^\+?\d{8,15}$/.test(phone)) return json({ error: "Enter a valid phone number with 8 to 15 digits." }, 400);
    accountChanges.phone = phone || null; profileChanges.phone = phone || null;
  }
  if (Object.prototype.hasOwnProperty.call(body, "gender")) {
    const raw = typeof body.gender === "string" ? body.gender.trim().toLowerCase() : "";
    const genderMap: Record<string, string> = { male: "Male", female: "Female", other: "Other", "prefer not to say": "Prefer not to say" };
    if (!genderMap[raw]) return json({ error: "Choose a valid gender option." }, 400);
    accountChanges.gender = genderMap[raw]; profileChanges.gender = genderMap[raw];
  }
  if (Object.prototype.hasOwnProperty.call(body, "state")) {
    const value = typeof body.state === "string" ? body.state.trim().slice(0, 80) : "";
    accountChanges.state = value || null; profileChanges.state = value || null;
  }
  if (Object.prototype.hasOwnProperty.call(body, "country")) {
    const value = typeof body.country === "string" ? body.country.trim().slice(0, 80) : "";
    accountChanges.country = value || null; profileChanges.country = value || null;
  }
  if (Object.prototype.hasOwnProperty.call(body, "birth_year")) {
    const value = body.birth_year === null ? null : Number(body.birth_year);
    const currentYear = new Date().getUTCFullYear();
    if (value !== null && (!Number.isInteger(value) || value < 1900 || value > currentYear)) return json({ error: "Enter a valid year of birth." }, 400);
    accountChanges.birth_year = value; profileChanges.birth_year = value;
    accountChanges.age = value === null ? null : currentYear - value;
  }
  if (Object.prototype.hasOwnProperty.call(body, "academic_level")) {
    const value = Number(body.academic_level);
    if (![1, 2, 3].includes(value)) return json({ error: "Choose Level 1, Level 2 or Level 3." }, 400);
    accountChanges.academic_level = value; profileChanges.academic_level = value;
  }
  if (Object.keys(accountChanges).length === 1) return json({ error: "There are no profile changes to save." }, 400);

  const { data: updated, error: updateError } = await admin.from("mc_clinic_accounts")
    .update(accountChanges).eq("clinic_id", identity.clinic_id).select("clinic_id,full_name,phone,gender,state,country,birth_year,academic_level,age").single();
  if (updateError) return json({ error: "Your Clinic profile could not be saved." }, 503);
  const { error: profileError } = await admin.from("user_profiles").upsert(profileChanges, { onConflict: "user_id" });
  if (profileError) {
    const rollback: Record<string, unknown> = {};
    for (const key of Object.keys(accountChanges)) {
      if (key === "updated_at") continue;
      rollback[key] = (account as Record<string, unknown>)[key] ?? null;
    }
    await admin.from("mc_clinic_accounts").update(rollback).eq("clinic_id", identity.clinic_id);
    return json({ error: "The profile copy could not be updated. Your previous account details have been preserved." }, 503);
  }
  return json({ ok: true, profile: updated });
});
