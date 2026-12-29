import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const clean = (value: unknown, max = 300) => Array.from(String(value ?? "")).filter((character) => { const code = character.charCodeAt(0); return code >= 32 && code !== 127; }).join("").trim().slice(0, max);
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
const encode = (value: unknown) => b64url(new TextEncoder().encode(JSON.stringify(value)));
const inviteToken = () => { const bytes = crypto.getRandomValues(new Uint8Array(32)); return b64url(bytes); };
const inviteHash = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
};
async function liveKitToken(key: string, secret: string, room: string, userId: string, name: string, ttlSeconds: number) {
  const now = Math.floor(Date.now() / 1000);
  const head = encode({ alg: "HS256", typ: "JWT" });
  const payload = encode({
    iss: key, sub: userId, name, nbf: now - 5, iat: now, exp: now + ttlSeconds,
    video: { roomJoin: true, room, canPublish: true, canSubscribe: true, canPublishData: true },
  });
  const unsigned = head + "." + payload;
  const cryptoKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(unsigned)));
  return unsigned + "." + b64url(signature);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST required." }, 405);
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const paystack = Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
  if (!url || !anon || !service) return json({ error: "Tutorial service is not configured." }, 503);
  const token = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in first." }, 401);
  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your secure session has expired." }, 401);
  const user = auth.user;
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const teacherContext = async (requireTutorialAccess = true) => {
    const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id", user.id).maybeSingle();
    if (identityError) throw identityError;
    if (!identity?.clinic_id) throw new Error("Your Clinic ID could not be verified.");
    const { data: account, error: accountError } = await admin.from("mc_clinic_accounts").select("clinic_id,account_role,account_status,full_name,profile_photo_drive_id").eq("clinic_id", identity.clinic_id).maybeSingle();
    if (accountError) throw accountError;
    if (!account || account.account_role !== "teacher" || account.account_status !== "active") throw new Error("An active teacher account is required.");
    if (!account.profile_photo_drive_id) throw new Error("A Mathematics Clinic profile photo is compulsory for every teacher. Upload your face photo in Profile before applying or scheduling tutorials.");
    const [{ data: rank, error: rankError }, { data: profile, error: profileError }, { data: settings, error: settingsError }, { data: override, error: overrideError }, { data: completedRows, error: competitionsError }] = await Promise.all([
      admin.rpc("mc_teacher_rank", { p_user_id: user.id }),
      admin.from("mc_teacher_profiles").select("solve_difficult_questions_opt_in").eq("user_id", user.id).maybeSingle(),
      admin.from("mc_teacher_tutorial_access_settings").select("minimum_completed_competitions").eq("singleton", true).maybeSingle(),
      admin.from("mc_teacher_tutorial_access_overrides").select("active,payment_confirmed").eq("teacher_user_id", user.id).maybeSingle(),
      admin.from("mc_competition_entries").select("competition_id,mc_competition_stages!inner(status)").eq("user_id", user.id),
    ]);
    if (rankError || profileError || settingsError || overrideError || competitionsError) throw new Error("Your teacher tutorial eligibility could not be verified.");
    const completedCompetitions = [...new Set((completedRows ?? []).filter((row: Record<string, unknown>) => {
      const stage = row.mc_competition_stages as Record<string, unknown> | null;
      return stage?.status === "completed";
    }).map((row: Record<string, unknown>) => String(row.competition_id)))].length;
    const minimum = Number(settings?.minimum_completed_competitions ?? 3);
    const solveRegistered = Boolean(profile?.solve_difficult_questions_opt_in);
    const directorOverride = Boolean(override?.active && override?.payment_confirmed);
    const canOrganize = directorOverride || (solveRegistered && completedCompetitions >= minimum);
    const accessReason = directorOverride ? "Director-approved access" :
      !solveRegistered ? "Register for difficult-question solving to qualify for tutorial access." :
      completedCompetitions < minimum ? "Compete with fellow teachers on Sunday. Complete " + (minimum - completedCompetitions) + " more competition(s) to activate tutorial access and improve your Mathematics Clinic rank." :
      "Eligible to organise tutorials.";
    if (requireTutorialAccess && !canOrganize) throw new Error(accessReason + " You can request tutorial access from this screen; the Director may grant an override after confirming payment and other requirements.");
    return { clinicId: identity.clinic_id, fullName: String(account.full_name ?? "Mathematics Clinic Teacher"), stage: Number(rank ?? 1), rank: Number(rank ?? 1),
      tutorial_access: { can_organize: canOrganize, solve_registered: solveRegistered, completed_competitions: completedCompetitions, minimum_completed_competitions: minimum, director_override: directorOverride, reason: accessReason } };
  };
  const joinFeeMap = async (rows: Array<{id:string;currency_code:string;country_code:string}>) => {
    const currencyCodes = [...new Set(rows.map((item) => item.currency_code))];
    const { data, error } = currencyCodes.length ? await admin.from("mc_service_prices")
      .select("currency_code,country_code,amount_minor").eq("service_key", "teacher_tutorial_join")
      .in("currency_code", currencyCodes).eq("active", true).is("effective_until", null) : { data: [], error: null };
    if (error) throw error;
    return new Map(rows.map((session) => {
      const price = (data ?? []).find((item) => item.currency_code === session.currency_code && item.country_code === session.country_code) ??
        (data ?? []).find((item) => item.currency_code === session.currency_code && item.country_code === null);
      return [session.id, price ? Number(price.amount_minor) : null];
    }));
  };

  try {
    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    const action = clean(body.action, 40);

    if (action === "tutorial_comments") {
      const sessionId = clean(body.session_id, 64);
      const op = clean(body.op, 24);
      if (!/^[0-9a-f-]{36}$/i.test(sessionId)) return json({ error: "A valid tutorial session is required." }, 400);
      const { data: session, error: sessionError } = await admin.from("mc_teacher_tutorial_sessions")
        .select("id,teacher_user_id,teacher_display_name,session_status,payment_status,comments_mode")
        .eq("id", sessionId).maybeSingle();
      if (sessionError) throw sessionError;
      if (!session || session.payment_status !== "paid") return json({ error: "This tutorial is unavailable." }, 404);
      const isTeacher = session.teacher_user_id === user.id;
      const { data: staffRows, error: staffError } = await admin.from("user_roles")
        .select("role,branch_id").eq("user_id", user.id)
        .in("role", ["director","admin","lead","lead_admin"]).is("branch_id", null);
      if (staffError) throw staffError;
      const isStaff = (staffRows ?? []).length > 0;
      let isStudent = false;
      if (!isTeacher && !isStaff) {
        const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
          .select("clinic_id").eq("user_id", user.id).maybeSingle();
        if (identityError) throw identityError;
        const { data: account, error: accountError } = identity?.clinic_id
          ? await admin.from("mc_clinic_accounts").select("account_role,account_status")
              .eq("clinic_id", identity.clinic_id).maybeSingle()
          : { data: null, error: null };
        if (accountError) throw accountError;
        if (account?.account_role === "student" && account.account_status === "active") {
          const { data: invite, error: inviteError } = await admin.from("mc_teacher_tutorial_session_invites")
            .select("id,disclaimer_accepted_at").eq("session_id", sessionId).eq("student_user_id", user.id).maybeSingle();
          if (inviteError) throw inviteError;
          const { data: payment, error: paymentError } = await admin.from("mc_teacher_tutorial_student_payments")
            .select("payment_status").eq("session_id", sessionId).eq("student_user_id", user.id).maybeSingle();
          if (paymentError) throw paymentError;
          isStudent = Boolean(invite?.disclaimer_accepted_at && payment?.payment_status === "paid");
        }
      }
      if (!isTeacher && !isStaff && !isStudent) return json({ error: "Only the class teacher and students with accepted, paid access can use tutorial comments." }, 403);
      if (op === "settings") {
        if (!isTeacher && !isStaff) return json({ error: "Only the class teacher or authorised administrator can change comment settings." }, 403);
        const mode = clean(body.mode, 20);
        if (!["open","read_only","hidden"].includes(mode)) return json({ error: "Choose Open, Read-only or Hidden." }, 400);
        const { error: updateError } = await admin.from("mc_teacher_tutorial_sessions")
          .update({ comments_mode: mode, updated_at: new Date().toISOString() }).eq("id", sessionId);
        if (updateError) throw updateError;
        return json({ ok: true, comments_mode: mode });
      }
      if (op === "list") {
        const mode = String(session.comments_mode ?? "hidden");
        const { data: comments, error: commentsError } = mode === "hidden" && !isTeacher && !isStaff
          ? { data: [], error: null }
          : await admin.from("mc_teacher_tutorial_comments")
              .select("id,author_user_id,author_display_name,body,created_at")
              .eq("session_id", sessionId).order("created_at", { ascending: true }).limit(150);
        if (commentsError) throw commentsError;
        return json({ ok: true, comments_mode: mode, comments: comments ?? [], can_manage: isTeacher || isStaff });
      }
      if (op === "post") {
        if (String(session.comments_mode ?? "hidden") !== "open") return json({ error: "The teacher has not opened comments for this tutorial." }, 423);
        const message = clean(body.message, 1200);
        if (!message) return json({ error: "Write a comment first." }, 400);
        const { data: identity } = await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id", user.id).maybeSingle();
        const { data: account } = identity?.clinic_id
          ? await admin.from("mc_clinic_accounts").select("full_name,account_role").eq("clinic_id", identity.clinic_id).maybeSingle()
          : { data: null };
        const displayName = isTeacher ? String(session.teacher_display_name ?? "Teacher") : String(account?.full_name ?? "Student");
        const { data: saved, error: insertError } = await admin.from("mc_teacher_tutorial_comments").insert({
          session_id: sessionId, author_user_id: user.id, author_display_name: displayName, body: message,
        }).select("id,author_user_id,author_display_name,body,created_at").single();
        if (insertError) throw insertError;
        return json({ ok: true, comment: saved }, 201);
      }
      if (op === "delete") {
        if (!isTeacher && !isStaff) return json({ error: "Only the teacher or authorised administrator can remove comments." }, 403);
        const commentId = clean(body.comment_id, 64);
        const { error: deleteError } = await admin.from("mc_teacher_tutorial_comments").delete()
          .eq("id", commentId).eq("session_id", sessionId);
        if (deleteError) throw deleteError;
        return json({ ok: true });
      }
      return json({ error: "Unknown tutorial comment operation." }, 400);
    }

    if (action === "portal") {
      const teacher = await teacherContext(false);
      const { data: settings, error } = await admin.from("mc_teacher_tutorial_live_settings").select("enabled,default_currency,disclaimer_version").eq("singleton", true).maybeSingle();
      if (error) throw error;
      const { data: currencies, error: currencyError } = await admin.from("mc_currency_catalog")
        .select("currency_code,currency_name,minor_unit").eq("enabled", true).eq("provider_supported", true).order("currency_name");
      if (currencyError) throw currencyError;
      const codes = (currencies ?? []).map((item) => item.currency_code);
      const { data: prices, error: priceError } = codes.length ? await admin.from("mc_service_prices")
        .select("amount_minor,currency_code,country_code").eq("service_key", "teacher_tutorial_60m")
        .in("currency_code", codes).eq("active", true).is("effective_until", null) : { data: [], error: null };
      if (priceError) throw priceError;
      const livekitReady = Boolean(Deno.env.get("LIVEKIT_API_KEY") && Deno.env.get("LIVEKIT_API_SECRET") && Deno.env.get("LIVEKIT_URL"));
      const priceRows = (prices ?? []).filter((item) => item.country_code === "NG" || item.country_code === null);
      return json({ ok: true, teacher, enabled: Boolean(settings?.enabled) && livekitReady, livekit_ready: livekitReady,
        currencies: (currencies ?? []).map((item) => ({ ...item, price_minor: priceRows.find((price) => price.currency_code === item.currency_code && price.country_code === "NG")?.amount_minor ??
          priceRows.find((price) => price.currency_code === item.currency_code && price.country_code === null)?.amount_minor ?? null })) });
    }

    if (action === "list_sessions") {
      const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id", user.id).maybeSingle();
      if (identityError || !identity?.clinic_id) return json({ error: "Your Clinic identity could not be verified." }, 403);
      const { data: account, error: accountError } = await admin.from("mc_clinic_accounts").select("account_role,academic_level").eq("clinic_id", identity.clinic_id).maybeSingle();
      if (accountError) throw accountError;
      if (account?.account_role === "teacher") {
        const teacher = await teacherContext(false);
        const { data: sessions, error } = await admin.from("mc_teacher_tutorial_sessions")
          .select("id,title,topic,academic_level,starts_at,ends_at,amount_minor,coin_price,currency_code,country_code,payment_status,session_status,teacher_display_name,teacher_clinic_id,attribution_label,recording_status,access_mode,public_link_slug,recording_youtube_video_id,recording_drive_file_id,comments_mode")
          .eq("teacher_user_id", user.id).order("starts_at", { ascending: false }).limit(100);
        if (error) throw error;
        const ids = (sessions ?? []).map((x) => x.id);
        const { data: invites, error: inviteError } = ids.length ? await admin.from("mc_teacher_tutorial_session_invites")
          .select("session_id,student_user_id,student_clinic_id,invite_status").in("session_id", ids) : { data: [], error: null };
        if (inviteError) throw inviteError;
        const { data: payments, error: paymentsError } = ids.length ? await admin.from("mc_teacher_tutorial_student_payments")
          .select("session_id,student_user_id,payment_status").in("session_id", ids) : { data: [], error: null };
        if (paymentsError) throw paymentsError;
        const fees = await joinFeeMap((sessions ?? []) as Array<{id:string;currency_code:string;country_code:string}>);
        const inviteRows = (invites ?? []).map((invite) => ({
          ...invite, join_fee_paid: (payments ?? []).some((payment) => payment.session_id === invite.session_id &&
            payment.student_user_id === invite.student_user_id && payment.payment_status === "paid"),
        }));
        return json({ ok: true, role: "teacher", teacher,
          sessions: (sessions ?? []).map((session) => ({ ...session, join_fee_minor: fees.get(session.id) ?? null })),
          invites: inviteRows });
      }
      if (account?.account_role === "parent") {
        const { data: links, error: linksError } = await admin.from("mc_parent_child_links")
          .select("child_clinic_id").eq("parent_clinic_id", identity.clinic_id);
        if (linksError) throw linksError;
        const childIds = [...new Set((links ?? []).map((x) => x.child_clinic_id))];
        const { data: childIdentities, error: childIdentityError } = childIds.length ? await admin.from("mc_clinic_auth_identities")
          .select("clinic_id,user_id").in("clinic_id", childIds) : { data: [], error: null };
        if (childIdentityError) throw childIdentityError;
        const childUsers = (childIdentities ?? []).map((x) => x.user_id);
        const { data: childWalletRows, error: childWalletError } = childUsers.length ? await admin.from("mc_coin_wallets")
          .select("user_id,balance,purchased_balance,earned_balance").in("user_id", childUsers) : { data: [], error: null };
        if (childWalletError) throw childWalletError;
        const childWalletByUser = new Map((childWalletRows ?? []).map((wallet) => [wallet.user_id, wallet]));
        const { data: invites, error: inviteError } = childUsers.length ? await admin.from("mc_teacher_tutorial_session_invites")
          .select("id,session_id,student_user_id,student_clinic_id,invite_status,disclaimer_accepted_at")
          .in("student_user_id", childUsers).order("created_at", { ascending: false }).limit(100) : { data: [], error: null };
        if (inviteError) throw inviteError;
        const ids = [...new Set((invites ?? []).map((x) => x.session_id))];
        const { data: sessions, error: sessionsError } = ids.length ? await admin.from("mc_teacher_tutorial_sessions")
          .select("id,title,topic,academic_level,starts_at,ends_at,payment_status,session_status,teacher_display_name,teacher_clinic_id,attribution_label,disclaimer_text,currency_code,country_code,coin_price")
          .in("id", ids).eq("payment_status", "paid") : { data: [], error: null };
        if (sessionsError) throw sessionsError;
        const { data: consents, error: consentError } = ids.length ? await admin.from("mc_teacher_tutorial_parent_consents")
          .select("session_id,student_user_id,parent_user_id").eq("parent_user_id", user.id).in("session_id", ids) : { data: [], error: null };
        if (consentError) throw consentError;
        const consentSet = new Set((consents ?? []).map((x) => x.session_id + ":" + x.student_user_id));
        const { data: payments, error: paymentsError } = ids.length ? await admin.from("mc_teacher_tutorial_student_payments")
          .select("session_id,student_user_id,payment_status").in("session_id", ids) : { data: [], error: null };
        if (paymentsError) throw paymentsError;
        const fees = await joinFeeMap((sessions ?? []) as Array<{id:string;currency_code:string;country_code:string}>);
        return json({ ok: true, role: "parent", sessions: (sessions ?? []).flatMap((session) =>
          (invites ?? []).filter((invite) => invite.session_id === session.id).map((invite) => ({
            ...session, student_user_id: invite.student_user_id, student_clinic_id: invite.student_clinic_id,
            parent_accepted: consentSet.has(session.id + ":" + invite.student_user_id),
            student_purchased_balance: Number(childWalletByUser.get(invite.student_user_id)?.purchased_balance ?? 0),
            student_earned_balance: Number(childWalletByUser.get(invite.student_user_id)?.earned_balance ?? 0),
            join_fee_minor: fees.get(session.id) ?? null,
            join_fee_paid: (payments ?? []).some((payment) => payment.session_id === session.id &&
              payment.student_user_id === invite.student_user_id && payment.payment_status === "paid"),
          }))), invites: invites ?? [] });
      }
      if (account?.account_role !== "student") return json({ ok: true, role: account?.account_role ?? "unknown", sessions: [], invites: [] });
      const { data: invites, error: inviteError } = await admin.from("mc_teacher_tutorial_session_invites")
        .select("id,session_id,invite_status,disclaimer_accepted_at,student_clinic_id")
        .eq("student_user_id", user.id).order("created_at", { ascending: false }).limit(100);
      if (inviteError) throw inviteError;
      const ids = (invites ?? []).map((x) => x.session_id);
      const { data: sessions, error: sessionsError } = ids.length ? await admin.from("mc_teacher_tutorial_sessions")
        .select("id,title,topic,academic_level,starts_at,ends_at,payment_status,session_status,teacher_display_name,teacher_clinic_id,attribution_label,disclaimer_text,currency_code,country_code,coin_price")
        .in("id", ids).eq("payment_status", "paid") : { data: [], error: null };
      if (sessionsError) throw sessionsError;
      const fees = await joinFeeMap((sessions ?? []) as Array<{id:string;currency_code:string;country_code:string}>);
      const { data: studentPayments, error: paymentError } = ids.length ? await admin.from("mc_teacher_tutorial_student_payments")
        .select("session_id,payment_status").eq("student_user_id", user.id).in("session_id", ids) : { data: [], error: null };
      if (paymentError) throw paymentError;
      const { data: studentWallet, error: studentWalletError } = await admin.from("mc_coin_wallets")
        .select("balance,purchased_balance,earned_balance").eq("user_id", user.id).maybeSingle();
      if (studentWalletError) throw studentWalletError;
      const { data: publicSessions, error: publicError } = await admin.from("mc_teacher_tutorial_sessions")
        .select("id,title,topic,academic_level,starts_at,ends_at,coin_price,teacher_display_name,teacher_clinic_id,access_mode,public_link_slug,session_status,disclaimer_text")
        .eq("access_mode", "public").eq("payment_status", "paid").eq("academic_level", account.academic_level)
        .in("session_status", ["scheduled","live"]).gte("ends_at", new Date().toISOString()).order("starts_at").limit(30);
      if (publicError) throw publicError;
      return json({ ok: true, role: "student", purchased_balance: Number(studentWallet?.purchased_balance ?? 0),
        earned_balance: Number(studentWallet?.earned_balance ?? 0), total_balance: Number(studentWallet?.balance ?? 0),
        sessions: (sessions ?? []).map((session) => ({
          ...session, join_fee_minor: fees.get(session.id) ?? null,
          join_fee_paid: (studentPayments ?? []).some((payment) => payment.session_id === session.id && payment.payment_status === "paid"),
        })), invites: invites ?? [], public_sessions: publicSessions ?? [] });
    }

    if (action === "redeem_public_link") {
      const slug = clean(body.public_link_slug, 80);
      if (!/^[A-Za-z0-9_-]{20,80}$/.test(slug)) return json({ error: "This class link is not valid." }, 400);
      const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
        .select("clinic_id").eq("user_id", user.id).maybeSingle();
      if (identityError || !identity?.clinic_id) return json({ error: "Your Mathematics Clinic identity could not be verified." }, 403);
      const { data: account, error: accountError } = await admin.from("mc_clinic_accounts")
        .select("account_role,account_status").eq("clinic_id", identity.clinic_id).maybeSingle();
      if (accountError) throw accountError;
      if (account?.account_role !== "student" || account.account_status !== "active") return json({ error: "Sign in with an active student account to join this public class." }, 403);
      const { data: session, error: sessionError } = await admin.from("mc_teacher_tutorial_sessions")
        .select("id,title,topic,academic_level,starts_at,ends_at,payment_status,session_status,teacher_display_name,teacher_clinic_id,attribution_label,disclaimer_text,currency_code,country_code,coin_price,access_mode,recording_status,recording_youtube_video_id,recording_drive_file_id")
        .eq("public_link_slug", slug).eq("access_mode", "public").maybeSingle();
      if (sessionError) throw sessionError;
      if (!session || session.payment_status !== "paid" || session.session_status === "cancelled") return json({ error: "This class is not available." }, 404);
      const recordingUrl = session.recording_youtube_video_id
        ? "https://www.youtube.com/watch?v=" + encodeURIComponent(session.recording_youtube_video_id)
        : session.recording_drive_file_id ? "https://drive.google.com/file/d/" + encodeURIComponent(session.recording_drive_file_id) + "/view" : null;
      const now = Date.now(), start = new Date(session.starts_at).getTime(), end = new Date(session.ends_at).getTime();
      if (session.session_status === "completed" || now >= end) {
        let videoAvailable = Boolean(recordingUrl && session.recording_status !== "failed");
        if (videoAvailable && session.recording_youtube_video_id) {
          try {
            const check = await fetch("https://www.youtube.com/oembed?url=" + encodeURIComponent(recordingUrl!) + "&format=json", { signal: AbortSignal.timeout(7000) });
            videoAvailable = check.ok;
          } catch { videoAvailable = false; }
        } else if (videoAvailable && session.recording_drive_file_id) {
          const checkForm = new FormData();
          checkForm.append("action","check_public_tutorial_recording");
          checkForm.append("public_link_slug",slug);
          const check = await fetch(url+"/functions/v1/clinic-drive-media",{
            method:"POST",headers:{Authorization:"Bearer "+token,apikey:anon},body:checkForm
          });
          const checkData = await check.json().catch(()=>null);
          if(!check.ok||checkData?.ok!==true)return json({error:"The class recording is temporarily unavailable for verification. Please try again."},503);
          videoAvailable = checkData.available===true;
        }
        if (videoAvailable) return json({ ok: true, completed: true, recording_url: recordingUrl, title: session.title, topic: session.topic });
        return json({ ok: true, completed: true, video_missing: true, title: session.title, topic: session.topic, teacher_display_name: session.teacher_display_name });
      }
      const { error: inviteError } = await admin.from("mc_teacher_tutorial_session_invites").upsert({
        session_id: session.id, student_user_id: user.id, student_clinic_id: identity.clinic_id, invite_status: "invited",
      }, { onConflict: "session_id,student_user_id", ignoreDuplicates: true });
      if (inviteError) throw inviteError;
      return json({ ok: true, completed: false, upcoming: now < start, title: session.title, topic: session.topic,
        starts_at: session.starts_at, ends_at: session.ends_at, coin_price: session.coin_price,
        teacher_display_name: session.teacher_display_name, teacher_clinic_id: session.teacher_clinic_id, access_mode: session.access_mode });
    }

    if (action === "admin_rank_settings" || action === "admin_update_rank_settings") {
      const { data: grants, error: grantsError } = await admin.from("user_roles").select("role,branch_id")
        .eq("user_id", user.id).in("role", ["director","lead","admin","lead_admin"]).is("branch_id", null);
      if (grantsError) throw grantsError;
      if (!(grants ?? []).length) return json({ error: "Only the Global Director or authorised global administrator can change teacher rank rules." }, 403);
      if (action === "admin_rank_settings") {
        const [{ data: rankSettings, error: rankError }, { data: tutorialSettings, error: tutorialError }] = await Promise.all([
          admin.from("mc_teacher_rank_settings").select("*").eq("singleton", true).maybeSingle(),
          admin.from("mc_teacher_tutorial_access_settings").select("*").eq("singleton", true).maybeSingle(),
        ]);
        if (rankError || tutorialError) throw rankError ?? tutorialError;
        return json({ ok: true, rank_settings: rankSettings, tutorial_settings: tutorialSettings });
      }
      const minCompetitions = Number(body.minimum_completed_competitions);
      if (!Number.isInteger(minCompetitions) || minCompetitions < 1 || minCompetitions > 1000) return json({ error: "The tutorial competition requirement must be between 1 and 1,000." }, 400);
      const rankValues = {
        rank2_requires_competition_participation: body.rank2_requires_competition_participation === true,
        rank3_requires_credentials_submission: body.rank3_requires_credentials_submission === true,
        rank4_requires_director_approval: body.rank4_requires_director_approval === true,
        updated_by: user.id, updated_at: new Date().toISOString(),
      };
      const [{ data: savedRank, error: saveRankError }, { data: savedTutorial, error: saveTutorialError }] = await Promise.all([
        admin.from("mc_teacher_rank_settings").upsert({ singleton: true, ...rankValues }, { onConflict: "singleton" }).select("*").single(),
        admin.from("mc_teacher_tutorial_access_settings").upsert({ singleton: true, minimum_completed_competitions: minCompetitions, updated_by: user.id, updated_at: new Date().toISOString() }, { onConflict: "singleton" }).select("*").single(),
      ]);
      if (saveRankError || saveTutorialError) throw saveRankError ?? saveTutorialError;
      await admin.from("mc_director_audit_log").insert({ actor_user_id: user.id, action: "teacher_rank_rules_updated", target_type: "teacher_rank_settings", target_id: "global", details: { ...rankValues, minimum_completed_competitions: minCompetitions } });
      return json({ ok: true, rank_settings: savedRank, tutorial_settings: savedTutorial });
    }

    if (action === "admin_list_tutorial_access_requests") {
      const { data: grants, error: grantsError } = await admin.from("user_roles").select("role,branch_id")
        .eq("user_id", user.id).in("role", ["director","lead","admin","lead_admin"]).is("branch_id", null);
      if (grantsError) throw grantsError;
      if (!(grants ?? []).length) return json({ error: "Only the Global Director or authorised global administrator can review tutorial access." }, 403);
      const { data: requests, error: requestsError } = await admin.from("mc_teacher_tutorial_access_requests")
        .select("id,teacher_user_id,status,completed_competitions,solve_difficult_questions_opt_in,teacher_note,requested_at")
        .eq("status", "pending").order("requested_at", { ascending: true }).limit(100);
      if (requestsError) throw requestsError;
      const ids = [...new Set((requests ?? []).map((item) => item.teacher_user_id))];
      const { data: identities, error: identityError } = ids.length
        ? await admin.from("mc_clinic_auth_identities").select("user_id,clinic_id").in("user_id", ids)
        : { data: [], error: null };
      if (identityError) throw identityError;
      const clinics = [...new Set((identities ?? []).map((item) => item.clinic_id))];
      const { data: accounts, error: accountError } = clinics.length
        ? await admin.from("mc_clinic_accounts").select("clinic_id,full_name").in("clinic_id", clinics)
        : { data: [], error: null };
      if (accountError) throw accountError;
      const byUser = new Map((identities ?? []).map((item) => [item.user_id, { clinic_id: item.clinic_id, full_name: accounts?.find((a) => a.clinic_id === item.clinic_id)?.full_name ?? "Teacher" }]));
      return json({ ok: true, requests: (requests ?? []).map((item) => ({ ...item, teacher: byUser.get(item.teacher_user_id) ?? { clinic_id: "Unknown", full_name: "Teacher" } })) });
    }

    if (action === "request_tutorial_access") {
      const teacher = await teacherContext(false);
      const access = teacher.tutorial_access;
      if (access.can_organize) return json({ ok: true, already_eligible: true, tutorial_access: access });
      const { data: pending, error: pendingError } = await admin.from("mc_teacher_tutorial_access_requests")
        .select("id,status").eq("teacher_user_id", user.id).eq("status", "pending").maybeSingle();
      if (pendingError) throw pendingError;
      if (pending) return json({ ok: true, request_id: pending.id, message: "Your tutorial access request is already awaiting Director review." });
      const note = clean(body.teacher_note, 500);
      const { data: created, error: createError } = await admin.from("mc_teacher_tutorial_access_requests").insert({
        teacher_user_id: user.id, completed_competitions: access.completed_competitions,
        solve_difficult_questions_opt_in: access.solve_registered, teacher_note: note,
      }).select("id,status").single();
      if (createError || !created) throw createError ?? new Error("Your tutorial access request could not be saved.");
      return json({ ok: true, request_id: created.id, message: "Your request has been sent to the Director. Tutorial access may be granted after payment and other requirements are confirmed." }, 201);
    }

    if (action === "admin_review_tutorial_access") {
      const { data: grants, error: grantsError } = await admin.from("user_roles").select("role,branch_id")
        .eq("user_id", user.id).in("role", ["director","lead","admin","lead_admin"]).is("branch_id", null);
      if (grantsError) throw grantsError;
      if (!(grants ?? []).length) return json({ error: "Only the Global Director or authorised global administrator can review tutorial access." }, 403);
      const requestId = clean(body.request_id, 64);
      const decision = clean(body.decision, 20);
      if (!/^[0-9a-f-]{36}$/i.test(requestId) || !["approve","reject"].includes(decision)) return json({ error: "Choose a valid tutorial access request and decision." }, 400);
      if (decision === "approve" && body.payment_confirmed !== true) return json({ error: "Confirm the required payment before granting tutorial access." }, 402);
      const { data: accessRequest, error: requestError } = await admin.from("mc_teacher_tutorial_access_requests")
        .select("*").eq("id", requestId).eq("status", "pending").maybeSingle();
      if (requestError) throw requestError;
      if (!accessRequest) return json({ error: "This tutorial access request is no longer pending." }, 404);
      const approved = decision === "approve";
      const { error: updateError } = await admin.from("mc_teacher_tutorial_access_requests").update({
        status: approved ? "approved" : "rejected", payment_confirmed: approved && body.payment_confirmed === true,
        director_note: clean(body.director_note, 500) || null, reviewed_by: user.id, reviewed_at: new Date().toISOString(),
      }).eq("id", requestId).eq("status", "pending");
      if (updateError) throw updateError;
      if (approved) {
        const { error: overrideError } = await admin.from("mc_teacher_tutorial_access_overrides").upsert({
          teacher_user_id: accessRequest.teacher_user_id, granted_by: user.id, payment_confirmed: true,
          director_note: clean(body.director_note, 500), active: true, granted_at: new Date().toISOString(),
        }, { onConflict: "teacher_user_id" });
        if (overrideError) throw overrideError;
      }
      await admin.from("mc_director_audit_log").insert({ actor_user_id: user.id, action: "teacher_tutorial_access_" + decision, target_type: "teacher_tutorial_access_request", target_id: requestId, details: { teacher_user_id: accessRequest.teacher_user_id, payment_confirmed: approved } });
      return json({ ok: true, status: approved ? "approved" : "rejected" });
    }

    if (action === "request_level") return json({ error: "Teacher teaching levels have been replaced by the four-rank teacher progression." }, 410);

    if (action === "create_session") {
      const teacher = await teacherContext();
      const { data: settings, error: settingsError } = await admin.from("mc_teacher_tutorial_live_settings").select("enabled").eq("singleton", true).maybeSingle();
      if (settingsError) throw settingsError;
      if (!settings?.enabled) return json({ error: "Teacher-organised live tutorials are paused by the Director." }, 409);
      if (!Deno.env.get("LIVEKIT_API_KEY") || !Deno.env.get("LIVEKIT_API_SECRET") || !Deno.env.get("LIVEKIT_URL")) return json({ error: "Live classroom credentials are missing. No payment was initiated." }, 503);
      if (!paystack) return json({ error: "Paystack checkout is not configured. No session was created." }, 503);
      if (!user.email) return json({ error: "Your account needs a verified email for the teacher platform-fee checkout." }, 409);
      const title = clean(body.title, 120), topic = clean(body.topic, 180);
      const level = Number(body.academic_level);
      const coinPrice = Number(body.coin_price);
      const startsAt = new Date(String(body.starts_at ?? ""));
      if (title.length < 3 || topic.length < 2) return json({ error: "Enter a class title and topic." }, 400);
      if (!Number.isSafeInteger(coinPrice) || coinPrice < 0 || coinPrice > 100000) return json({ error: "Set a valid student access price in purchased coins (0 means free)." }, 400);
      if (![1,2,3].includes(level)) return json({ error: "Choose a valid student group for this tutorial." }, 400);
      if (!Number.isFinite(startsAt.getTime()) || startsAt.getTime() < Date.now() - 60_000) return json({ error: "Choose a valid start time. Classes may start immediately or at a future time." }, 400);
      if (body.ownership_agreed !== true) return json({ error: "Accept the class recording and attribution agreement before payment." }, 400);
      const currencyCode = clean(body.currency_code || "NGN", 3).toUpperCase();
      const countryCode = clean(body.country_code || "NG", 2).toUpperCase();
      if (!/^[A-Z]{3}$/.test(currencyCode) || !/^[A-Z]{2}$/.test(countryCode)) return json({ error: "Choose a valid country and currency." }, 400);
      const { data: currency } = await admin.from("mc_currency_catalog").select("enabled,provider_supported").eq("currency_code", currencyCode).maybeSingle();
      if (!currency?.enabled || !currency.provider_supported) return json({ error: "This currency is not enabled for checkout with the configured payment provider." }, 409);
      const { data: priceRows, error: priceError } = await admin.from("mc_service_prices").select("id,amount_minor,currency_code,country_code")
        .eq("service_key", "teacher_tutorial_60m").eq("currency_code", currencyCode).eq("active", true).is("effective_until", null);
      if (priceError) return json({ error: "The tutorial price could not be checked." }, 503);
      const price = (priceRows ?? []).find((item) => item.country_code === countryCode) ?? (priceRows ?? []).find((item) => item.country_code === null);
      if (!price || !Number.isSafeInteger(Number(price.amount_minor)) || Number(price.amount_minor) < 1) return json({ error: "The Director has not configured a valid price for this service, country and currency." }, 409);
      const accessMode = body.access_mode === "private" ? "private" : "public";
      const publicLinkSlug = accessMode === "public" ? b64url(crypto.getRandomValues(new Uint8Array(18))) : null;
      const sessionId = crypto.randomUUID();
      const reference = "MCTUT-" + crypto.randomUUID().replace(/-/g, "");
      const room = "mctut-" + sessionId;
      const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000).toISOString();
      const attribution = teacher.fullName + " · " + teacher.clinicId + " · Mathematics Clinic Teacher";
      const disclaimer = "This is a third-party lesson/tutorial. The official Mathematics Clinic lessons are the lessons produced by Mathematics Clinic and available inside the Mathematics Clinic app. AI safety monitoring is active during the live lesson: short video frames and classroom audio segments are analysed for nudity, sexual content, sexual language, threats and harassment. Potential concerns are time-stamped and sent to Mathematics Clinic administrators for human review. Raw monitoring segments are not retained by the safety monitor, and no automatic punishment is applied.";
      const { error: insertError } = await admin.from("mc_teacher_tutorial_sessions").insert({
        id: sessionId, teacher_user_id: user.id, teacher_clinic_id: teacher.clinicId, title, topic, coin_price: coinPrice,
        academic_level: level, starts_at: startsAt.toISOString(), ends_at: endsAt, duration_seconds: 3600,
        price_id: price.id, amount_minor: price.amount_minor, currency_code: currencyCode, payment_provider: "paystack",
        payment_reference: reference, payment_status: "pending", session_status: "awaiting_payment", country_code: countryCode,
        livekit_room_name: room, teacher_display_name: teacher.fullName, attribution_label: attribution,
        access_mode: accessMode, public_link_slug: publicLinkSlug,
        ownership_agreed_at: new Date().toISOString(), disclaimer_text: disclaimer,
      });
      if (insertError) throw insertError;
      let callbackUrl: string | undefined;
      if (body.return_url) {
        try {
          const candidate = new URL(String(body.return_url));
          const origin = req.headers.get("origin");
          if (!origin || candidate.origin !== new URL(origin).origin || (candidate.protocol !== "https:" && candidate.hostname !== "localhost")) {
            throw new Error("Return URL must use the current Mathematics Clinic app origin.");
          }
          candidate.searchParams.set("tutorial_session", sessionId);
          callbackUrl = candidate.toString();
        } catch (error) {
          await admin.from("mc_teacher_tutorial_sessions").delete().eq("id", sessionId).eq("payment_status", "pending");
          return json({ error: error instanceof Error ? error.message : "Invalid payment return URL." }, 400);
        }
      }
      const checkout = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST", headers: { Authorization: "Bearer " + paystack, "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email, amount: price.amount_minor, currency: currencyCode, reference, ...(callbackUrl ? { callback_url: callbackUrl } : {}),
          metadata: { service: "teacher_tutorial_60m", session_id: sessionId, teacher_clinic_id: teacher.clinicId } }),
      });
      const checkoutData = await checkout.json().catch(() => null);
      if (!checkout.ok || checkoutData?.status !== true || !checkoutData?.data?.authorization_url) {
        await admin.from("mc_teacher_tutorial_sessions").update({ payment_status: "failed", session_status: "cancelled" }).eq("id", sessionId);
        return json({ error: "Paystack could not initialise checkout. No class access has been granted." }, 502);
      }
      return json({ ok: true, session_id: sessionId, reference, access_mode: accessMode, public_link_slug: publicLinkSlug, authorization_url: checkoutData.data.authorization_url, amount_minor: price.amount_minor, currency: currencyCode, starts_at: startsAt.toISOString(), ends_at: endsAt });
    }

    if (action === "verify_payment") {
      if (!paystack) return json({ error: "Paystack verification is not configured." }, 503);
      const sessionId = clean(body.session_id, 64);
      const { data: session, error } = await admin.from("mc_teacher_tutorial_sessions").select("id,teacher_user_id,payment_reference,amount_minor,currency_code,payment_status,session_status").eq("id", sessionId).maybeSingle();
      if (error) throw error;
      if (!session || session.teacher_user_id !== user.id) return json({ error: "Tutorial session not found." }, 404);
      if (session.payment_status === "paid") return json({ ok: true, payment_status: "paid", session_status: session.session_status });
      if (!session.payment_reference || session.payment_status !== "pending") return json({ error: "This session has no pending payment." }, 409);
      const response = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(session.payment_reference), { headers: { Authorization: "Bearer " + paystack } });
      const verified = await response.json().catch(() => null);
      if (!response.ok || verified?.status !== true || verified?.data?.status !== "success" ||
          verified.data.reference !== session.payment_reference || verified.data.amount !== Number(session.amount_minor) ||
          verified.data.currency !== session.currency_code) return json({ error: "Paystack has not confirmed the exact session payment. Access remains locked." }, 409);
      const { error: updateError } = await admin.from("mc_teacher_tutorial_sessions").update({
        payment_status: "paid", session_status: "scheduled", updated_at: new Date().toISOString(),
      }).eq("id", session.id).eq("payment_status", "pending");
      if (updateError) throw updateError;
      return json({ ok: true, payment_status: "paid", session_status: "scheduled" });
    }

    if (action === "invite_students") {
      const teacher = await teacherContext();
      const sessionId = clean(body.session_id, 64);
      const identifiers = Array.isArray(body.student_identifiers) ? [...new Set(body.student_identifiers.map((x) => clean(x, 40)).filter(Boolean))] : [];
      if (!identifiers.length || identifiers.length > 100) return json({ error: "Enter 1–100 student MCS IDs or registered phone numbers." }, 400);
      const { data: session, error: sessionError } = await admin.from("mc_teacher_tutorial_sessions").select("id,ends_at,session_status,payment_status,access_mode").eq("id", sessionId).eq("teacher_user_id", user.id).maybeSingle();
      if (sessionError) throw sessionError;
      if (!session || session.payment_status !== "paid" || !["scheduled","live"].includes(session.session_status)) return json({ error: "Only a paid and confirmed session can invite students." }, 409);
      if (session.access_mode !== "private") return json({ error: "Public classes use one reusable public link. Do not create restricted invitations for a public class." }, 409);
      const ids: string[] = [];
      const unresolved: string[] = [];
      for (const identifier of identifiers) {
        const normalized = identifier.toUpperCase().replace(/\s+/g, "");
        let matches: Array<{ clinic_id: string; account_role: string; account_status: string }> = [];
        if (/^MCS[0-9]{2,8}$/.test(normalized)) {
          const { data, error } = await admin.from("mc_clinic_accounts")
            .select("clinic_id,account_role,account_status").eq("clinic_id", normalized);
          if (error) throw error;
          matches = data ?? [];
        } else {
          const digits = identifier.replace(/[^0-9]/g, "");
          if (digits.length < 10 || digits.length > 15) { unresolved.push(identifier); continue; }
          const { data, error } = await admin.from("mc_clinic_accounts")
            .select("clinic_id,account_role,account_status").ilike("phone", "%" + digits.slice(-10));
          if (error) throw error;
          matches = data ?? [];
        }
        if (matches.length !== 1 || matches[0].account_role !== "student" || matches[0].account_status !== "active") {
          unresolved.push(identifier); continue;
        }
        ids.push(matches[0].clinic_id);
      }
      if (unresolved.length) return json({ error: "Could not uniquely verify these active student accounts: " + unresolved.join(", ") }, 400);
      const uniqueIds = [...new Set(ids)];
      const { data: identities, error: identityError } = await admin.from("mc_clinic_auth_identities").select("clinic_id,user_id").in("clinic_id", uniqueIds);
      if (identityError) throw identityError;
      const map = new Map((identities ?? []).map((x) => [x.clinic_id, x.user_id]));
      if (uniqueIds.some((id) => !map.has(id))) return json({ error: "Every invited student must have a verified login." }, 409);
      const expiresAt = new Date(new Date(session.ends_at).getTime() + 24 * 60 * 60 * 1000).toISOString();
      const rows = uniqueIds.map((id) => ({ session_id: sessionId, student_user_id: map.get(id), student_clinic_id: id }));
      const { error: inviteError } = await admin.from("mc_teacher_tutorial_session_invites").upsert(rows, { onConflict: "session_id,student_user_id", ignoreDuplicates: true });
      if (inviteError) throw inviteError;
      const links: Array<{ student_clinic_id: string; url: string }> = [];
      for (const row of rows) {
        const rawToken = inviteToken();
        const hash = await inviteHash(rawToken);
        const { error: tokenError } = await admin.from("mc_teacher_tutorial_session_invites").update({
          invite_token_hash: hash, invite_token_expires_at: expiresAt, invite_token_revoked_at: null,
        }).eq("session_id", sessionId).eq("student_user_id", row.student_user_id);
        if (tokenError) throw tokenError;
        links.push({ student_clinic_id: row.student_clinic_id, token: rawToken } as unknown as { student_clinic_id: string; url: string });
      }
      return json({ ok: true, invited_count: rows.length, invite_links: links.map((item) => ({
        student_clinic_id: item.student_clinic_id, token: (item as unknown as {token:string}).token,
        expires_at: expiresAt,
      })) });
    }

    if (action === "pay_student_join_fee") {
      return json({ error: "Tutorial access is now paid with purchased coins. No separate Paystack student access fee is charged." }, 410);
    }

    if (action === "verify_student_join_fee") {
      if (!paystack) return json({ error: "Paystack verification is not configured." }, 503);
      const sessionId = clean(body.session_id, 64);
      const studentUserId = clean(body.student_user_id, 64);
      const { data: payment, error: paymentError } = await admin.from("mc_teacher_tutorial_student_payments")
        .select("id,payer_user_id,payment_reference,amount_minor,currency_code,payment_status")
        .eq("session_id", sessionId).eq("student_user_id", studentUserId).eq("payer_user_id", user.id).maybeSingle();
      if (paymentError) throw paymentError;
      if (!payment) return json({ error: "Student access payment not found." }, 404);
      if (payment.payment_status === "paid") return json({ ok: true, payment_status: "paid" });
      if (payment.payment_status !== "pending") return json({ error: "There is no pending student access payment." }, 409);
      const response = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(payment.payment_reference), {
        headers: { Authorization: "Bearer " + paystack },
      });
      const verified = await response.json().catch(() => null);
      if (!response.ok || verified?.status !== true || verified?.data?.status !== "success" ||
          verified.data.reference !== payment.payment_reference || verified.data.amount !== Number(payment.amount_minor) ||
          verified.data.currency !== payment.currency_code) return json({ error: "Paystack has not confirmed the exact student access payment. Access remains locked." }, 409);
      const { error: updateError } = await admin.from("mc_teacher_tutorial_student_payments").update({
        payment_status: "paid", verified_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }).eq("id", payment.id).eq("payment_status", "pending");
      if (updateError) throw updateError;
      return json({ ok: true, payment_status: "paid" });
    }

    if (action === "accept_parent_disclaimer") {
      const sessionId = clean(body.session_id, 64);
      const studentUserId = clean(body.student_user_id, 64);
      const { data: parentIdentity, error: parentIdentityError } = await admin.from("mc_clinic_auth_identities")
        .select("clinic_id").eq("user_id", user.id).maybeSingle();
      if (parentIdentityError || !parentIdentity?.clinic_id) return json({ error: "Parent identity could not be verified." }, 403);
      const { data: parentAccount, error: parentAccountError } = await admin.from("mc_clinic_accounts")
        .select("account_role").eq("clinic_id", parentIdentity.clinic_id).maybeSingle();
      if (parentAccountError || parentAccount?.account_role !== "parent") return json({ error: "A verified parent account is required." }, 403);
      const { data: childIdentity, error: childIdentityError } = await admin.from("mc_clinic_auth_identities")
        .select("clinic_id").eq("user_id", studentUserId).maybeSingle();
      if (childIdentityError || !childIdentity?.clinic_id) return json({ error: "Linked child account could not be verified." }, 403);
      const { data: link, error: linkError } = await admin.from("mc_parent_child_links").select("child_clinic_id")
        .eq("parent_clinic_id", parentIdentity.clinic_id).eq("child_clinic_id", childIdentity.clinic_id).maybeSingle();
      if (linkError || !link) return json({ error: "You are not linked as this student's parent." }, 403);
      const { data: invite, error: inviteError } = await admin.from("mc_teacher_tutorial_session_invites")
        .select("id").eq("session_id", sessionId).eq("student_user_id", studentUserId).maybeSingle();
      if (inviteError || !invite) return json({ error: "This child has not been invited to the tutorial." }, 404);
      const { error: consentError } = await admin.from("mc_teacher_tutorial_parent_consents").upsert({
        session_id: sessionId, student_user_id: studentUserId, parent_user_id: user.id, disclaimer_version: "2026-12-27-v1",
        accepted_at: new Date().toISOString(),
      }, { onConflict: "session_id,student_user_id,parent_user_id" });
      if (consentError) throw consentError;
      return json({ ok: true, accepted: true });
    }

    if (action === "accept_disclaimer") {
      const sessionId = clean(body.session_id, 64);
      const { data: invite, error } = await admin.from("mc_teacher_tutorial_session_invites").select("id").eq("session_id", sessionId).eq("student_user_id", user.id).maybeSingle();
      if (error) throw error;
      if (!invite) return json({ error: "You are not invited to this tutorial." }, 403);
      const { data: session, error: sessionError } = await admin.from("mc_teacher_tutorial_sessions").select("disclaimer_version,disclaimer_text").eq("id", sessionId).maybeSingle();
      if (sessionError || !session) throw sessionError ?? new Error("Session not found.");
      const { error: updateError } = await admin.from("mc_teacher_tutorial_session_invites").update({
        disclaimer_accepted_at: new Date().toISOString(), disclaimer_version: "2026-12-27-v1", invite_status: "accepted",
      }).eq("id", invite.id);
      if (updateError) throw updateError;
      await admin.from("mc_tutorial_join_events").insert({ session_id: sessionId, user_id: user.id, event_type: "disclaimer_accepted", event_details: { version: "2026-12-27-v1" } });
      return json({ ok: true, disclaimer: session.disclaimer_text });
    }

    if (action === "redeem_invite_link") {
      const rawToken = clean(body.invite_token, 128);
      if (!/^[A-Za-z0-9_-]{40,64}$/.test(rawToken)) return json({ error: "This tutorial invitation link is invalid." }, 400);
      const hash = await inviteHash(rawToken);
      const { data: invite, error: inviteError } = await admin.from("mc_teacher_tutorial_session_invites")
        .select("id,session_id,student_user_id,invite_token_expires_at,invite_token_revoked_at")
        .eq("invite_token_hash", hash).maybeSingle();
      if (inviteError) throw inviteError;
      if (!invite || invite.invite_token_revoked_at || !invite.invite_token_expires_at || Date.parse(invite.invite_token_expires_at) <= Date.now()) {
        return json({ error: "This invitation has expired or been revoked. Ask the teacher for a new link." }, 410);
      }
      if (invite.student_user_id !== user.id) return json({ error: "This invitation is assigned to a different student account. Sign in with the invited student account." }, 403);
      const { data: session, error: sessionError } = await admin.from("mc_teacher_tutorial_sessions")
        .select("id,title,starts_at,ends_at,payment_status,session_status").eq("id", invite.session_id).maybeSingle();
      if (sessionError) throw sessionError;
      if (!session || session.payment_status !== "paid" || !["scheduled","live"].includes(session.session_status)) return json({ error: "This class is not currently available." }, 409);
      return json({ ok: true, session_id: session.id, title: session.title, starts_at: session.starts_at, ends_at: session.ends_at });
    }

    if (action === "accept_tutorial") {
      const sessionId = clean(body.session_id, 64);
      const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
        .select("clinic_id").eq("user_id", user.id).maybeSingle();
      if (identityError || !identity?.clinic_id) return json({ error: "Your student identity could not be verified." }, 403);
      const { data: account, error: accountError } = await admin.from("mc_clinic_accounts")
        .select("account_role,account_status,full_name").eq("clinic_id", identity.clinic_id).maybeSingle();
      if (accountError || account?.account_role !== "student" || account.account_status !== "active") return json({ error: "An active student account is required." }, 403);
      const { data: invite, error: inviteError } = await admin.from("mc_teacher_tutorial_session_invites")
        .select("id,disclaimer_accepted_at").eq("session_id", sessionId).eq("student_user_id", user.id).maybeSingle();
      if (inviteError || !invite) return json({ error: "This student invitation could not be found." }, 404);
      const { data: session, error: sessionError } = await admin.from("mc_teacher_tutorial_sessions")
        .select("id,title,coin_price,starts_at,teacher_display_name,teacher_clinic_id,disclaimer_text,payment_status,session_status")
        .eq("id", sessionId).maybeSingle();
      if (sessionError || !session || session.payment_status !== "paid" || !["scheduled","live"].includes(session.session_status)) return json({ error: "This tutorial is not currently available." }, 409);
      const { data: parentLinks, error: parentLinksError } = await admin.from("mc_parent_child_links")
        .select("parent_clinic_id").eq("child_clinic_id", identity.clinic_id);
      if (parentLinksError) throw parentLinksError;
      if ((parentLinks ?? []).length) {
        const { data: parentIdentities, error: parentIdentityError } = await admin.from("mc_clinic_auth_identities")
          .select("user_id").in("clinic_id", parentLinks.map((x) => x.parent_clinic_id));
        if (parentIdentityError) throw parentIdentityError;
        const parentUserIds = (parentIdentities ?? []).map((x) => x.user_id);
        const { data: consents, error: consentError } = parentUserIds.length ? await admin.from("mc_teacher_tutorial_parent_consents")
          .select("parent_user_id").eq("session_id", sessionId).eq("student_user_id", user.id).in("parent_user_id", parentUserIds) : { data: [], error: null };
        if (consentError) throw consentError;
        if (!(consents ?? []).length) return json({ error: "Your linked parent or guardian must acknowledge this third-party tutorial first." }, 403);
      }
      if (!invite.disclaimer_accepted_at) {
        const { error: acceptError } = await admin.from("mc_teacher_tutorial_session_invites").update({
          disclaimer_accepted_at: new Date().toISOString(), disclaimer_version: "2026-12-28-v1",
        }).eq("id", invite.id);
        if (acceptError) throw acceptError;
      }
      const { data: wallet, error: walletError } = await admin.from("mc_coin_wallets")
        .select("purchased_balance,earned_balance,balance").eq("user_id", user.id).maybeSingle();
      if (walletError) throw walletError;
      const price = Number(session.coin_price ?? 0);
      if (price > Number(wallet?.purchased_balance ?? 0)) {
        const { data: parentIdentities, error: parentsError } = await admin.from("mc_clinic_auth_identities")
          .select("user_id").in("clinic_id", (parentLinks ?? []).map((x) => x.parent_clinic_id));
        if (parentsError) throw parentsError;
        const { data: teacherLinks, error: teacherLinksError } = await admin.from("mc_teacher_student_links")
          .select("teacher_clinic_id").eq("student_clinic_id", identity.clinic_id).eq("status", "active");
        if (teacherLinksError) throw teacherLinksError;
        const { data: teacherIdentities, error: teacherIdentityError } = await admin.from("mc_clinic_auth_identities")
          .select("user_id").in("clinic_id", (teacherLinks ?? []).map((x) => x.teacher_clinic_id));
        if (teacherIdentityError) throw teacherIdentityError;
        const recipients = [...new Set([...(parentIdentities ?? []).map((x) => x.user_id), ...(teacherIdentities ?? []).map((x) => x.user_id)])];
        if (recipients.length) {
          const currentPurchased = Number(wallet?.purchased_balance ?? 0);
          const shortfall = Math.max(0, price - currentPurchased);
          const bodyText = account.full_name + " needs " + price + " purchased coins to join " + session.title +
            " with " + session.teacher_display_name + " on " + new Date(session.starts_at).toLocaleString("en-NG") +
            ". Current purchased balance: " + currentPurchased + ". Additional coins needed: " + shortfall +
            ". Open Tutorials to buy coins for " + identity.clinic_id + ". A linked parent or teacher can fund the wallet.";
          const { error: notifyError } = await admin.from("mc_notifications").upsert(recipients.map((parentId) => ({
            user_id: parentId, category: "teacher", is_important: true, title: "Tutorial needs purchased coins",
            body: bodyText, payload: { type: "tutorial_coin_funding", session_id: sessionId, student_user_id: user.id,
              student_clinic_id: identity.clinic_id, coin_price: price, purchased_balance: currentPurchased, coins_needed: shortfall }, scheduled_for: new Date().toISOString(),
            idempotency_key: "tutorial-coin-funding:" + sessionId + ":" + user.id + ":" + parentId,
          })), { onConflict: "idempotency_key", ignoreDuplicates: true });
          if (notifyError) throw notifyError;
          try { await fetch(url + "/functions/v1/onesignal-dispatch", { method: "POST", headers: { apikey: service, Authorization: "Bearer " + service } }); } catch { /* Parent inbox notification remains available if push delivery is offline. */ }
        }
        return json({ error: "You need " + price + " purchased coins for this tutorial. Your current purchased balance is " +
          Number(wallet?.purchased_balance ?? 0) + ". Your linked parent or guardian has been notified.", funding_requested: true,
          coin_price: price, purchased_balance: Number(wallet?.purchased_balance ?? 0) }, 402);
      }
      const { data: purchase, error: purchaseError } = await admin.rpc("mc_purchase_tutorial_access_with_coins", {
        p_student_user_id: user.id, p_session_id: sessionId, p_actor_user_id: user.id, p_payer_role: "student",
      });
      if (purchaseError) {
        if (String(purchaseError.message ?? "").includes("Insufficient purchased coins")) return json({ error: "Your purchased coin balance changed. Refresh and try again.", funding_requested: true }, 402);
        throw purchaseError;
      }
      return json({ ok: true, purchase, message: price > 0 ? price + " purchased coins deducted. You are accepted for the tutorial." : "Free tutorial accepted." });
    }

    if (action === "decline_tutorial") {
      const sessionId = clean(body.session_id, 64);
      const { error: declineError } = await admin.from("mc_teacher_tutorial_session_invites")
        .update({ invite_status: "declined" }).eq("session_id", sessionId).eq("student_user_id", user.id);
      if (declineError) throw declineError;
      return json({ ok: true, declined: true });
    }

    if (action === "join") {
      const sessionId = clean(body.session_id, 64);
      const { data: session, error } = await admin.from("mc_teacher_tutorial_sessions")
        .select("id,teacher_user_id,starts_at,ends_at,currency_code,country_code,coin_price,payment_status,session_status,live_started_at,livekit_room_name,teacher_display_name,teacher_clinic_id,disclaimer_text")
        .eq("id", sessionId).maybeSingle();
      if (error) throw error;
      if (!session || session.payment_status !== "paid" || !["scheduled","live"].includes(session.session_status)) return json({ error: "This paid tutorial is not available to join." }, 409);
      const { data: requiredTeacherProfile, error: requiredTeacherError } = await admin.from("mc_clinic_accounts")
        .select("account_role,account_status,profile_photo_drive_id").eq("clinic_id", session.teacher_clinic_id).maybeSingle();
      if (requiredTeacherError || requiredTeacherProfile?.account_role !== "teacher" || requiredTeacherProfile.account_status !== "active" || !requiredTeacherProfile.profile_photo_drive_id)
        return json({ error: "This teacher cannot start or continue a class without an active account and a profile photo." }, 403);
      const now = Date.now(), start = Date.parse(session.starts_at), end = Date.parse(session.ends_at ?? "");
      if (!Number.isFinite(start) || !Number.isFinite(end) || now < start || now >= end) return json({ error: "The tutorial is available only during its scheduled 60-minute window." }, 409);
      let displayName = "Student";
      if (session.teacher_user_id === user.id) {
        displayName = session.teacher_display_name + " · " + session.teacher_clinic_id;
        await admin.from("mc_teacher_tutorial_sessions").update({ session_status: "live", live_started_at: session.live_started_at ?? new Date().toISOString() }).eq("id", session.id);
      } else {
        const { data: invite, error: inviteError } = await admin.from("mc_teacher_tutorial_session_invites")
          .select("id,disclaimer_accepted_at,student_clinic_id").eq("session_id", session.id).eq("student_user_id", user.id).maybeSingle();
        if (inviteError) throw inviteError;
        if (!invite || !invite.disclaimer_accepted_at) return json({ error: "Accept the third-party tutorial disclaimer before joining." }, 403);
        const { data: parentLinks, error: parentLinksError } = await admin.from("mc_parent_child_links")
          .select("parent_clinic_id").eq("child_clinic_id", invite.student_clinic_id);
        if (parentLinksError) throw parentLinksError;
        if ((parentLinks ?? []).length) {
          const { data: parentIdentities, error: parentIdentityError } = await admin.from("mc_clinic_auth_identities")
            .select("user_id").in("clinic_id", parentLinks.map((x) => x.parent_clinic_id));
          if (parentIdentityError) throw parentIdentityError;
          const parentUserIds = (parentIdentities ?? []).map((x) => x.user_id);
          const { data: parentConsents, error: parentConsentError } = parentUserIds.length ? await admin.from("mc_teacher_tutorial_parent_consents")
            .select("parent_user_id").eq("session_id", session.id).eq("student_user_id", user.id).in("parent_user_id", parentUserIds) : { data: [], error: null };
          if (parentConsentError) throw parentConsentError;
          if (!(parentConsents ?? []).length) return json({ error: "Your linked parent or guardian must acknowledge this third-party tutorial before you can join." }, 403);
        }
        const { data: studentPayment, error: studentPaymentError } = await admin.from("mc_teacher_tutorial_student_payments")
          .select("payment_status,payment_provider,coin_amount").eq("session_id", session.id).eq("student_user_id", user.id).maybeSingle();
        if (studentPaymentError) throw studentPaymentError;
        if (studentPayment?.payment_status !== "paid") return json({ error: "Accept this tutorial and pay its displayed purchased-coin price before joining." }, 402);
        displayName = invite.student_clinic_id;
      }
      const key = Deno.env.get("LIVEKIT_API_KEY") ?? "";
      const secret = Deno.env.get("LIVEKIT_API_SECRET") ?? "";
      const livekitUrl = Deno.env.get("LIVEKIT_URL") ?? "";
      if (!key || !secret || !livekitUrl) return json({ error: "Live classroom credentials are not configured yet. Your payment is safe, but joining is not enabled." }, 503);
      const tokenTtl = Math.min(3600, Math.floor((end - now) / 1000));
      if (tokenTtl < 1) return json({ error: "The scheduled 60-minute tutorial has ended." }, 409);
      const accessToken = await liveKitToken(key, secret, session.livekit_room_name, user.id, displayName, tokenTtl);
      await admin.from("mc_tutorial_join_events").insert({ session_id: session.id, user_id: user.id, event_type: "token_issued" });
      return json({ ok: true, url: livekitUrl, token: accessToken, room: session.livekit_room_name, expires_in: tokenTtl, disclaimer: session.disclaimer_text, teacher_user_id: session.teacher_user_id });
    }

    return json({ error: "Unknown tutorial action." }, 400);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Tutorial request failed." }, 400);
  }
});
