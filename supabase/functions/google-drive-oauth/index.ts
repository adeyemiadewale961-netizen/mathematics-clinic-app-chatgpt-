import { createClient } from "npm:@supabase/supabase-js@2";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));

async function sha256(value: string) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}

async function encryptToken(token: string, encodedKey: string) {
  const rawKey = fromBase64(encodedKey);
  if (rawKey.length !== 32) throw new Error("GOOGLE_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(token));
  return { ciphertext: base64(new Uint8Array(cipher)), iv: base64(iv) };
}

function page(message: string, status = 200) {
  const safe = message.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
  return new Response(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mathematics Clinic Drive</title></head><body style="font:16px system-ui;padding:32px"><h2>Mathematics Clinic</h2><p>${safe}</p></body></html>`, {
    status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (request: Request) => {
  if (request.method !== "GET") return json({ error: "Use the secure browser sign-in link." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const clientId = Deno.env.get("GOOGLE_DRIVE_CLIENT_ID");
  const clientSecret = Deno.env.get("GOOGLE_DRIVE_CLIENT_SECRET");
  const youtubeClientId = Deno.env.get("YOUTUBE_CLIENT_ID");
  const youtubeClientSecret = Deno.env.get("YOUTUBE_CLIENT_SECRET");
  const encryptionKey = Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY");
  if (!supabaseUrl || !serviceKey || !encryptionKey) {
    return json({ error: "Google Drive connection is not configured. Required server secrets are missing." }, 503);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const redirectUri = `${supabaseUrl.replace(/\/$/, "")}/functions/v1/google-drive-oauth`;
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const providerError = url.searchParams.get("error");
  const service = url.searchParams.get("service");

  // Per-user Drive backup OAuth uses the already registered callback URI.
  const personalDriveState = state
    ? await admin.from("mc_user_drive_oauth_states").select("user_id")
      .eq("state_hash", await sha256(state)).is("consumed_at", null)
      .gt("expires_at", new Date().toISOString()).maybeSingle()
    : { data: null };
  if (personalDriveState.data?.user_id) {
    if (providerError) return page("Personal Google Drive connection was cancelled. Return to Mathematics Clinic.", 400);
    if (!code || !state) return page("The personal Google Drive sign-in response was incomplete.", 400);
    const stateHash = await sha256(state);
    const { data: consumedPersonal } = await admin.from("mc_user_drive_oauth_states")
      .update({ consumed_at: new Date().toISOString() }).eq("state_hash", stateHash)
      .is("consumed_at", null).select("user_id").maybeSingle();
    if (!consumedPersonal?.user_id) return page("This personal Drive sign-in link expired or was already used.", 400);
    const personalTokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
    });
    const personalTokenData = await personalTokenResponse.json().catch(() => ({})) as { access_token?: string; refresh_token?: string };
    if (!personalTokenResponse.ok || !personalTokenData.access_token || !personalTokenData.refresh_token) {
      return page("Google did not grant offline Drive access. Reconnect and approve the requested access.", 502);
    }
    const personalProfileResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${personalTokenData.access_token}` },
    });
    const personalProfile = await personalProfileResponse.json().catch(() => ({})) as { email?: string };
    if (!personalProfileResponse.ok || !personalProfile.email) return page("Google account email could not be verified.", 502);
    const personalEncrypted = await encryptToken(personalTokenData.refresh_token, encryptionKey);
    const { error: personalSaveError } = await admin.from("mc_user_drive_connections").upsert({
      user_id: consumedPersonal.user_id, google_email: personalProfile.email,
      refresh_token_ciphertext: personalEncrypted.ciphertext, encryption_iv: personalEncrypted.iv,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    if (personalSaveError) return page("Google Drive was authorised, but the encrypted personal connection could not be saved.", 503);
    return page(`Your personal Google Drive (${personalProfile.email}) is connected. Return to Mathematics Clinic and select Back up again.`);
  }

  const youtubeState = state
    ? await admin.from("mc_youtube_oauth_states").select("requested_by").eq("state_hash", await sha256(state))
      .is("consumed_at", null).gt("expires_at", new Date().toISOString()).maybeSingle()
    : { data: null };
  if (service === "youtube" || youtubeState.data?.requested_by) {
    if (providerError) return page("YouTube account connection was cancelled. You can close this page.", 400);
    if (!code || !state || state.length > 256) return page("The YouTube sign-in response was incomplete. Start again from the Director Lead Desk.", 400);
    const stateHash = await sha256(state);
    const { data: stateRow } = await admin.from("mc_youtube_oauth_states")
      .select("requested_by").eq("state_hash", stateHash).is("consumed_at", null)
      .gt("expires_at", new Date().toISOString()).maybeSingle();
    if (!stateRow?.requested_by) return page("This YouTube sign-in link has expired or was already used. Start again.", 400);
    const { data: consumed } = await admin.from("mc_youtube_oauth_states").update({ consumed_at: new Date().toISOString() })
      .eq("state_hash", stateHash).is("consumed_at", null).select("requested_by").maybeSingle();
    if (!consumed) return page("This YouTube sign-in link has expired or was already used. Start again.", 400);
    const { data: roleRows } = await admin.from("user_roles").select("role").eq("user_id", consumed.requested_by);
    const { data: identityRows } = await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id", consumed.requested_by);
    const clinicIds = (identityRows ?? []).map((row: {clinic_id:string}) => row.clinic_id);
    const { data: accounts } = clinicIds.length
      ? await admin.from("mc_clinic_accounts").select("account_role").in("clinic_id", clinicIds)
      : { data: [] };
    const allowed = (roleRows ?? []).some((row: {role:string}) => ["director","admin","lead_admin","lead","manager"].includes(String(row.role).toLowerCase()))
      || (accounts ?? []).some((row: {account_role:string}) => ["director","admin","lead_admin","lead","manager"].includes(String(row.account_role).toLowerCase()));
    if (!allowed) return page("Only an authorised Mathematics Clinic administrator can connect the YouTube account.", 403);
    if (!youtubeClientId || !youtubeClientSecret) return page("YouTube OAuth credentials are missing. Add YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET in Supabase Edge Function Secrets.", 503);
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: youtubeClientId, client_secret: youtubeClientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
    });
    const tokenData = await tokenResponse.json().catch(() => ({})) as {access_token?:string;refresh_token?:string;error?:string};
    if (!tokenResponse.ok || !tokenData.access_token || !tokenData.refresh_token) return page("Google did not return a usable offline YouTube permission. Revoke the previous Mathematics Clinic Google permission and reconnect, choosing the correct channel account.", 502);
    const profileResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", { headers: { Authorization: `Bearer ${tokenData.access_token}` } });
    const profile = await profileResponse.json().catch(() => ({})) as {email?:string};
    if (!profileResponse.ok || !profile.email) return page("The Google account email could not be confirmed.", 502);
    const channelResponse = await fetch("https://www.googleapis.com/youtube/v3/channels?part=id,snippet&mine=true", { headers: { Authorization: `Bearer ${tokenData.access_token}` } });
    const channelData = await channelResponse.json().catch(() => ({})) as {items?:Array<{id?:string;snippet?:{title?:string}}>;error?:{message?:string}};
    if (!channelResponse.ok || !channelData.items?.[0]?.id) return page(channelData.error?.message || "This Google account does not have an accessible YouTube channel, or YouTube Data API v3 is not enabled in the Google Cloud project.", 502);
    const channel = channelData.items[0];
    const encrypted = await encryptToken(tokenData.refresh_token, encryptionKey);
    const { error: saveYoutubeError } = await admin.from("mc_youtube_live_connection").upsert({
      singleton: true, google_email: profile.email, channel_id: channel.id,
      channel_title: channel.snippet?.title || "YouTube channel",
      refresh_token_ciphertext: encrypted.ciphertext, encryption_iv: encrypted.iv,
      connected_by: consumed.requested_by, updated_at: new Date().toISOString(),
    }, { onConflict: "singleton" });
    if (saveYoutubeError) return page("YouTube permission was granted, but the encrypted connection could not be saved.", 503);
    return page(`YouTube Live is connected to ${channel.snippet?.title || profile.email}. Return to Mathematics Clinic and create your stream from the Director Lead Desk.`);
  }

  if (providerError) return page("Google sign-in was cancelled. You can close this page.", 400);

  if (!code && !state) {
    if (!clientId || !clientSecret) return json({ error: "Google Drive OAuth credentials are missing." }, 503);
    const random = crypto.getRandomValues(new Uint8Array(32));
    const stateValue = base64(random).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    const { error } = await admin.from("mc_google_drive_oauth_states").insert({
      state_hash: await sha256(stateValue),
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });
    if (error) return json({ error: "Could not start secure Google sign-in." }, 503);

    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email https://www.googleapis.com/auth/drive",
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state: stateValue,
    }).toString();
    return Response.redirect(authUrl.toString(), 302);
  }

  if (!code || !state || state.length > 256) return page("The Google sign-in response was incomplete. Start again from the Mathematics Clinic setup.", 400);

  const stateHash = await sha256(state);
  const { data: stateRow, error: stateReadError } = await admin
    .from("mc_google_drive_oauth_states")
    .select("state_hash")
    .eq("state_hash", stateHash)
    .is("consumed_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (stateReadError || !stateRow) return page("This sign-in link has expired or was already used. Start again.", 400);

  const { data: consumed, error: consumeError } = await admin
    .from("mc_google_drive_oauth_states")
    .update({ consumed_at: new Date().toISOString() })
    .eq("state_hash", stateHash)
    .is("consumed_at", null)
    .select("state_hash")
    .maybeSingle();
  if (consumeError || !consumed) return page("This sign-in link has expired or was already used. Start again.", 400);

  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  const tokenData = await tokenResponse.json().catch(() => ({})) as {
    access_token?: string; refresh_token?: string; error?: string; expires_in?: number;
  };
  if (!tokenResponse.ok || !tokenData.refresh_token) {
    return page("Google did not return a refresh token. Revoke this app's access in your Google Account and start again, ensuring the consent screen requests offline access.", 502);
  }

  const profileResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  const profile = await profileResponse.json().catch(() => ({})) as { email?: string };
  if (!profileResponse.ok || !profile.email) return page("Google authorised the connection, but the account email could not be confirmed.", 502);

  // The first production connection is deliberately restricted to the owner's
  // designated Drive account. Add the other vault accounts only after launch.
  if (profile.email.trim().toLowerCase() !== "oneapp366@gmail.com") {
    return page("This Google account is not enabled for the first Mathematics Clinic Drive connection. Sign in with the authorised account.", 403);
  }

  const encrypted = await encryptToken(tokenData.refresh_token, encryptionKey);
  const { error: saveError } = await admin.from("mc_google_drive_connection").upsert({
    singleton: true,
    google_email: profile.email,
    refresh_token_ciphertext: encrypted.ciphertext,
    encryption_iv: encrypted.iv,
    updated_at: new Date().toISOString(),
  }, { onConflict: "singleton" });
  if (saveError) return page("Google sign-in succeeded, but the encrypted connection could not be saved. Contact the app administrator.", 503);

  return page(`Google Drive is connected to ${profile.email}. You can close this page.`);
});
