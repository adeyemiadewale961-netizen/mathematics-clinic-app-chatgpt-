import { supabase } from "../auth/supabase-client";
import type { Person } from "./types";

type AccountResponse = {
  status?: string;
  account?: {
    clinic_id: string;
    role: string;
    full_name: string;
    email: string | null;
    phone: string;
    gender: string;
    salutation: "Mr" | "Miss" | "Mrs" | null;
    age: number;
    academic_level: number;
    state: string | null;
    country: string | null;
    profile_photo_url: string | null;
    profile_photo_drive_id: string | null;
  } | null;
  role_grants?: { role: string; branch_id: string | null }[];
};

function errorMessage(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message;
  return fallback;
}

async function finishPhoneSession(accessToken: string, refreshToken: string) {
  if (!supabase) throw new Error("Secure sign-in is not configured.");
  const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
  if (error) throw error;
}

export async function loadSignedInClinicPerson(photoFallback = ""): Promise<Person> {
  if (!supabase) throw new Error("Secure sign-in is not configured.");
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const user = sessionData.session?.user;
  if (!user) throw new Error("Your secure session could not be established.");

  const { data, error } = await supabase.functions.invoke("clinic-account", {
    body: { action: "get_my_account" },
  });
  if (error) throw new Error(errorMessage(error, "Your Clinic account could not be loaded."));
  const result = data as AccountResponse;
  if (result.status !== "active" || !result.account) {
    throw new Error("Your Clinic account is not active yet. Please contact the administrator.");
  }
  const account = result.account;
  const role = account.role.toLowerCase();
  if (!["student", "teacher", "parent", "lead"].includes(role)) {
    throw new Error("Your account role is not recognised. Contact the administrator.");
  }

  let profilePhoto = account.profile_photo_url || photoFallback;
  let profilePhotoNote = account.profile_photo_url
    ? "Profile picture loaded from the saved profile URL."
    : account.profile_photo_drive_id
    ? "Profile picture is loading separately; account access is not affected."
    : "No remote profile picture is available yet.";
  if (!account.profile_photo_url && account.profile_photo_drive_id) {
    try {
      profilePhoto = await loadClinicDriveProfilePhoto();
      profilePhotoNote = profilePhoto
        ? "Profile picture loaded from Google Drive."
        : "Profile picture unavailable; account opened normally.";
    } catch {
      // Media retrieval is optional: never block a valid account session on Google Drive.
      profilePhoto = photoFallback;
      profilePhotoNote = "Profile picture unavailable; account opened normally.";
    }
  }
  const [walletResult, pointsResult] = await Promise.all([
    supabase.from("mc_coin_wallets").select("balance").eq("user_id", user.id).maybeSingle(),
    supabase.from("mc_points_accounts").select("balance").eq("user_id", user.id).maybeSingle(),
  ]);
  // Wallet summaries are supplemental. A missing wallet row, RLS denial, or
  // temporarily unavailable wallet table must not prevent opening the member's account.
  const wallet = walletResult.error ? null : walletResult.data;
  const points = pointsResult.error ? null : pointsResult.data;

  return {
    id: account.clinic_id,
    role: role as Person["role"],
    subAdmin: null,
    fullName: account.full_name,
    phone: account.phone,
    email: account.email ?? "",
    gender: account.gender,
    salutation: account.salutation ?? "",
    age: account.age,
    level: ([1, 2, 3].includes(account.academic_level) ? account.academic_level : 1) as Person["level"],
    pinHash: "",
    photo: profilePhoto,
    photoStage: account.profile_photo_drive_id ? "drive" : "cache",
    photoNote: profilePhotoNote,
    points: points?.balance ?? 0,
    coins: wallet?.balance ?? 0,
    graduatedYear: null,
    wardId: null,
    createdAt: Date.parse(user.created_at ?? new Date().toISOString()),
    state: account.state ?? undefined,
    country: account.country ?? undefined,
  };
}

export async function signInWithClinicPin(identifier: string, pin: string): Promise<Person> {
  if (!supabase) throw new Error("Secure sign-in is not configured.");
  const clean = identifier.trim();
  const isClinicId = /^[A-Z]{2,5}\s*0*\d+$/i.test(clean);
  const payload = isClinicId
    ? { clinic_id: clean.toUpperCase().replace(/\s+/g, ""), pin }
    : { phone: clean, pin };
  const { data, error } = await supabase.functions.invoke("clinic-phone-login", { body: payload });
  if (error) throw new Error(errorMessage(error, "Sign-in failed."));

  // The current secure phone-login function returns a one-time hashed token,
  // not raw access/refresh tokens. Verify it through Supabase Auth so account
  // switching establishes the selected account's session instead of retaining
  // the previously active account's session.
  if (typeof data?.hashed_token === "string" && data.hashed_token) {
    const { error: verifyError } = await supabase.auth.verifyOtp({
      token_hash: data.hashed_token,
      type: "email",
    });
    if (verifyError) throw new Error("Phone sign-in could not be completed. Please try again.");
  } else if (typeof data?.access_token === "string" && typeof data?.refresh_token === "string") {
    // Backward compatibility while older deployed function versions roll forward.
    await finishPhoneSession(data.access_token, data.refresh_token);
  } else {
    throw new Error(data?.error ?? "Sign-in failed.");
  }
  return loadSignedInClinicPerson();
}

export async function registerClinicWithPin(input: {
  fullName: string; phone: string; email: string; gender: string; salutation?: string;
  age: number; level: number; pin: string; role: string; state?: string; country?: string;
}): Promise<Person> {
  if (!supabase) throw new Error("Secure registration is not configured.");
  const { data, error } = await supabase.functions.invoke("clinic-phone-register", {
    body: {
      full_name: input.fullName,
      phone: input.phone,
      email: input.email || null,
      gender: input.gender,
      salutation: input.salutation || "",
      age: input.age,
      academic_level: input.level,
      pin: input.pin,
      role: input.role,
      state: input.state || "",
      country: input.country || "Nigeria",
    },
  });
  if (error) throw new Error(errorMessage(error, "Registration failed."));
  if (!data?.access_token || !data?.refresh_token) throw new Error(data?.error ?? "Registration failed.");
  await finishPhoneSession(data.access_token, data.refresh_token);
  return loadSignedInClinicPerson();
}

export async function signOutClinic() {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function recordLearningActivity(
  activityType: "multiplication_table" | "lesson_watched" | "new_lesson_viewed",
  sourceId: string,
  quantity = 1,
  metadata: Record<string, unknown> = {},
) {
  if (!supabase) return false;
  const { data, error } = await supabase.rpc("mc_record_my_learning_activity", {
    p_activity_type: activityType,
    p_source_id: sourceId,
    p_quantity: quantity,
    p_metadata: metadata,
  });
  if (error) throw error;
  return Boolean(data);
}

export type MultiplicationRound = {
  available: boolean;
  completed?: boolean;
  round_id?: string;
  attempt_id?: string;
  starts_at?: string;
  ends_at?: string;
  answered?: number;
  correct_so_far?: number;
  questions?: { index: number; prompt: string }[];
};

export async function getCurrentMultiplicationRound(): Promise<MultiplicationRound> {
  if (!supabase) return { available: false };
  const { data, error } = await supabase.rpc("mc_get_current_multiplication_round");
  if (error) throw error;
  return data as MultiplicationRound;
}

export async function submitMultiplicationAnswer(attemptId: string, questionIndex: number, answer: number) {
  if (!supabase) throw new Error("Practice is temporarily unavailable.");
  const { data, error } = await supabase.rpc("mc_submit_multiplication_answer", {
    p_attempt_id: attemptId,
    p_question_index: questionIndex,
    p_answer: answer,
  });
  if (error) throw error;
  return data as {
    correct: boolean;
    completed: boolean;
    correct_count: number;
    total: number;
    elapsed_ms?: number;
    points_awarded?: number;
    state_rank?: number;
    state_total?: number;
  };
}

export type CoinBalanceBreakdown = { total: number; purchased: number; earned: number; bonus: number };

export async function loadMyCoinBalanceBreakdown(): Promise<CoinBalanceBreakdown> {
  if (!supabase) throw new Error("Coin balance is temporarily unavailable.");
  const { data, error } = await supabase.rpc("mc_get_my_coin_balance_breakdown");
  if (error) throw error;
  return data as CoinBalanceBreakdown;
}

export async function giftClinicCoins(input: {
  clinicId?: string;
  allActive: boolean;
  amount: number;
  expiresAt: string;
  note?: string;
}) {
  if (!supabase) throw new Error("Coin gifting is temporarily unavailable.");
  const { data, error } = await supabase.rpc("mc_admin_gift_coins", {
    p_clinic_id: input.clinicId || null,
    p_all_active: input.allActive,
    p_amount: input.amount,
    p_expires_at: input.expiresAt,
    p_note: input.note || "",
    p_idempotency_key: "clinic-gift:" + crypto.randomUUID(),
  });
  if (error) throw error;
  return data as { recipients: number; coins_per_person: number; total_coins: number; expires_at: string };
}

export async function setClinicCoinGiftPermission(clinicId: string, enabled: boolean) {
  if (!supabase) throw new Error("Permission settings are temporarily unavailable.");
  const { error } = await supabase.rpc("mc_set_coin_gift_permission", {
    p_clinic_id: clinicId,
    p_enabled: enabled,
  });
  if (error) throw error;
}

export async function redeemClinicPoints() {
  if (!supabase) throw new Error("Secure wallet is not configured.");
  const { data, error } = await supabase.rpc("mc_redeem_my_points", {
    p_idempotency_key: `points-convert:${crypto.randomUUID()}`,
  });
  if (error) throw error;
  if (!data?.ok) throw new Error("Points conversion could not be completed.");
  return data as {
    ok: boolean; duplicate: boolean; points_balance: number; coin_balance: number;
    points_spent?: number; coins_credited?: number;
  };
}

export async function loadMyWalletLedger(clinicId: string) {
  if (!supabase) throw new Error("Secure wallet is not configured.");
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  const user = userData.user;
  if (!user) throw new Error("Sign in to view your wallet history.");
  const [coins, points] = await Promise.all([
    supabase.from("mc_coin_ledger").select("id,coin_delta,event_type,created_at,metadata").eq("user_id", user.id).order("created_at", { ascending: false }).limit(100),
    supabase.from("mc_points_ledger").select("id,points_delta,event_type,created_at,metadata").eq("user_id", user.id).order("created_at", { ascending: false }).limit(100),
  ]);
  if (coins.error) throw coins.error;
  if (points.error) throw points.error;
  const coinRows = (coins.data ?? []).map((row) => ({
    id: row.id, userId: clinicId, at: Date.parse(row.created_at), coins: row.coin_delta,
    points: 0, note: String(row.event_type).replaceAll("_", " "),
  }));
  const pointRows = (points.data ?? []).map((row) => ({
    id: row.id, userId: clinicId, at: Date.parse(row.created_at), coins: 0,
    points: row.points_delta, note: String(row.event_type).replaceAll("_", " "),
  }));
  return [...coinRows, ...pointRows].sort((a, b) => b.at - a.at).slice(0, 100);
}

export async function loadClinicAssignments() {
  if (!supabase) throw new Error("Assignments service is not configured.");
  const { data, error } = await supabase.from("mc_assignments")
    .select("id,title,instructions,level,due_at,status")
    .eq("status", "published")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id,
    level: row.level as 1 | 2 | 3,
    title: row.title,
    prompt: row.instructions,
    due: row.due_at ?? "",
  }));
}

export async function submitClinicAssignment(assignmentId: string, answerText: string) {
  if (!supabase) throw new Error("Assignments service is not configured.");
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!auth.user) throw new Error("Sign in before submitting an assignment.");
  const { data, error } = await supabase.from("mc_assignment_submissions")
    .insert({ assignment_id: assignmentId, student_user_id: auth.user.id, answer_text: answerText.trim() })
    .select("id,submitted_at,status")
    .single();
  if (error) throw error;
  return { id: data.id, at: Date.parse(data.submitted_at), status: data.status };
}

export async function requestClinicAdvert(input: {
  sponsor: string; message: string; days: number; priority: number;
  audience: string; pay: boolean;
}) {
  if (!supabase) throw new Error("Advert service is not configured.");
  const { data, error } = await supabase.rpc("mc_request_advert", {
    p_sponsor: input.sponsor,
    p_message: input.message,
    p_duration_days: input.days,
    p_priority: input.priority,
    p_audience: input.audience,
    p_paid: input.pay,
    p_idempotency_key: `advert:${crypto.randomUUID()}`,
  });
  if (error) throw error;
  if (!data?.ok || typeof data.advert_id !== "string") throw new Error("Your advert request could not be saved.");
  return data as { ok: true; duplicate: boolean; advert_id: string; status?: string; balance?: number | null };
}

export async function loadClinicAdverts() {
  if (!supabase) throw new Error("Advert service is not configured.");
  const { data, error } = await supabase.from("mc_adverts")
    .select("id,sponsor,message,audience,duration_days,priority,status,decline_note")
    .order("created_at", { ascending: false }).limit(200);
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id,
    sponsor: row.sponsor,
    message: row.message,
    days: row.duration_days,
    priority: row.priority,
    status: row.status === "published" ? "live" as const
      : row.status === "rejected" ? "readjust" as const
      : row.status === "scheduled" ? "scheduled" as const : "requested" as const,
    paidCoins: 0,
    declineNote: row.decline_note ?? undefined,
    audience: row.audience as "teachers" | "students" | "parents" | "ts" | "sp" | "tp" | "all",
  }));
}

export async function loadClinicVideoClips(clinicId: string) {
  if (!supabase) throw new Error("Video service is not configured.");
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) throw new Error("Sign in to load video submissions.");
  const [clips, counts] = await Promise.all([
    supabase.from("mc_video_clips").select("id,owner_user_id,title,status,upload_request_note")
      .order("created_at", { ascending: false }).limit(200),
    supabase.rpc("mc_list_video_clip_vote_counts"),
  ]);
  if (clips.error) throw clips.error;
  if (counts.error) throw counts.error;
  const voteCounts = (counts.data ?? []) as { clip_id: string; vote_count: number | string }[];
  return (clips.data ?? []).map((clip) => ({
    id: clip.id,
    ownerId: clip.owner_user_id === auth.user.id ? clinicId : clip.owner_user_id,
    title: clip.title,
    status: clip.status === "approved" || clip.status === "uploaded" ? clip.status : "pending",
    votes: [],
    voteCount: Number(voteCounts.find((row) => row.clip_id === clip.id)?.vote_count ?? 0),
    uploadAsk: clip.upload_request_note ?? undefined,
  }));
}

export async function submitClinicVideoClip(title: string) {
  if (!supabase) throw new Error("Video service is not configured.");
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) throw new Error("Sign in before submitting a video.");
  const { data, error } = await supabase.from("mc_video_clips")
    .insert({ owner_user_id: auth.user.id, title: title.trim() })
    .select("id,status").single();
  if (error) throw error;
  return data;
}

export async function voteForClinicVideoClip(clipId: string) {
  if (!supabase) throw new Error("Video voting is not configured.");
  const { data, error } = await supabase.rpc("mc_vote_video_clip", {
    p_clip_id: clipId, p_idempotency_key: `video-vote:${crypto.randomUUID()}`,
  });
  if (error) throw error;
  if (!data?.ok) throw new Error("Your video vote could not be recorded.");
  return data as { ok: true; duplicate: boolean; balance: number };
}

export async function moderateClinicVideoClip(clipId: string, status: "pending" | "approved" | "uploaded") {
  if (!supabase) throw new Error("Video moderation is not configured.");
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) throw new Error("Sign in before moderating videos.");
  const { error } = await supabase.from("mc_video_clips").update({
    status, reviewed_by: auth.user.id, reviewed_at: new Date().toISOString(),
  }).eq("id", clipId);
  if (error) throw error;
}

export async function requestClinicVideoUpload(clipId: string, note: string) {
  if (!supabase) throw new Error("Video upload requests are not configured.");
  const { data, error } = await supabase.rpc("mc_request_video_clip_upload", {
    p_clip_id: clipId,
    p_note: note,
    p_idempotency_key: `video-upload-voice:${crypto.randomUUID()}`,
  });
  if (error) throw error;
  if (!data?.ok) throw new Error("The upload request could not be recorded.");
  return data as { ok: true; duplicate: boolean; balance: number };
}

export async function moderateClinicAdvert(id: string, status: "requested" | "scheduled" | "live" | "readjust", declineNote = "") {
  if (!supabase) throw new Error("Advert moderation is not configured.");
  const dbStatus = status === "live" ? "published" : status === "readjust" ? "rejected" : status;
  const { error } = await supabase.from("mc_adverts").update({
    status: dbStatus,
    decline_note: status === "readjust" ? declineNote.trim() : null,
    updated_at: new Date().toISOString(),
  }).eq("id", id);
  if (error) throw error;
}


export type ClinicAdminAdvert = {
  id: string;
  sponsor: string;
  status: string;
  audio_override_enabled: boolean;
};

export async function loadAdminClinicAdverts(): Promise<ClinicAdminAdvert[]> {
  if (!supabase) throw new Error("Advert service is not configured.");
  const { data, error } = await supabase
    .from("mc_adverts")
    .select("id,sponsor,status,audio_override_enabled")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as ClinicAdminAdvert[];
}

export type ClinicPublishedAdvert = {
  id: string;
  sponsor: string;
  message: string;
  audience: "teachers" | "students" | "parents" | "ts" | "sp" | "tp" | "all";
  duration_days: number;
  priority: number;
  audio_override_enabled: boolean;
  youtube_video_id: string | null;
};

export async function loadPublishedClinicAdverts(role: string): Promise<ClinicPublishedAdvert[]> {
  if (!supabase) throw new Error("Advert service is not configured.");
  const { data, error } = await supabase
    .from("mc_adverts")
    .select("id,sponsor,message,audience,duration_days,priority,audio_override_enabled,youtube_video_id")
    .in("status", ["approved", "published"])
    .order("priority", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw error;
  const staff = role === "lead";
  return ((data ?? []) as ClinicPublishedAdvert[]).filter((ad) => {
    const who = ad.audience ?? "all";
    if (who === "all") return true;
    if (who === "teachers") return role === "teacher" || staff;
    if (who === "students") return role === "student";
    if (who === "parents") return role === "parent";
    if (who === "ts") return role === "teacher" || role === "student" || staff;
    if (who === "sp") return role === "student" || role === "parent";
    if (who === "tp") return role === "teacher" || role === "parent" || staff;
    return false;
  });
}

export async function playClinicAdvertVideo(advertId: string): Promise<Blob> {
  if (!supabase) throw new Error("Advert media service is not configured.");
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const token = sessionData.session?.access_token;
  if (!token) throw new Error("Sign in before playing an advert.");
  const form = new FormData();
  form.set("action", "play_advert");
  form.set("advert_id", advertId);
  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL?.trim() || "https://mqykebttvxfwrtcyfpdf.supabase.co"}/functions/v1/clinic-drive-media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error ?? "Advert video could not be loaded.");
  }
  return response.blob();
}

export async function setClinicAdvertAudioOverride(advertId: string, enabled: boolean): Promise<void> {
  if (!supabase) throw new Error("Advert audio controls are not configured.");
  const { data, error } = await supabase.rpc("mc_set_advert_audio_override", {
    p_advert_id: advertId,
    p_enabled: enabled,
  });
  if (error) throw error;
  if (data !== true) throw new Error("The advert audio setting was not saved.");
}

export async function uploadClinicDriveMedia(file: File, kind: "advert_video" | "profile_photo", advertId?: string) {
  const allowed=kind==="profile_photo"?["image/jpeg","image/png","image/webp"]:["video/mp4","video/webm","video/quicktime"];
  const maxBytes=kind==="profile_photo"?8*1024*1024:100*1024*1024;
  if(!allowed.includes(file.type)||file.size<1||file.size>maxBytes) throw new Error(kind==="profile_photo"?"Choose a JPEG, PNG, or WebP image up to 8 MB.":"Choose an MP4, WebM, or QuickTime video up to 100 MB.");
  if (!supabase) throw new Error("Drive media service is not configured.");
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const token = sessionData.session?.access_token;
  if (!token) throw new Error("Sign in before uploading media.");
  const form = new FormData();
  form.set("action", "upload");
  form.set("kind", kind);
  form.set("file", file);
  if (advertId) form.set("advert_id", advertId);
  const endpoint = `${import.meta.env.VITE_SUPABASE_URL?.trim() || "https://mqykebttvxfwrtcyfpdf.supabase.co"}/functions/v1/clinic-drive-media`;
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form,
    });
  } catch (cause) {
    if (kind === "advert_video") {
      const report = new FormData();
      report.set("action", "report_upload_failure");
      report.set("failure_message", cause instanceof Error ? cause.message : "Network interruption during upload.");
      try { await fetch(endpoint, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: report }); } catch { /* No connection is available to send the failure report yet. */ }
    }
    throw new Error("The upload connection was interrupted. The app attempted to alert the administrator; please reconnect and try again.");
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? "Drive upload failed.");
  return result.media as { id: string; file_name: string; mime_type: string; size_bytes: number; review_status: string; created_at: string };
}

export async function previewClinicDriveMedia(mediaId: string): Promise<Blob> {
  if (!supabase) throw new Error("Drive media service is not configured.");
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const token = sessionData.session?.access_token;
  if (!token) throw new Error("Sign in before previewing media.");
  const form = new FormData();
  form.set("action", "preview");
  form.set("media_id", mediaId);
  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL?.trim() || "https://mqykebttvxfwrtcyfpdf.supabase.co"}/functions/v1/clinic-drive-media`, {
    method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error ?? "Media preview failed.");
  }
  return response.blob();
}

export type ClinicDriveMedia = {
  id: string; owner_user_id?: string; media_kind: "advert_video" | "profile_photo";
  file_name: string; mime_type: string; size_bytes: number; related_advert_id: string | null;
  review_status: "pending" | "approved" | "rejected"; created_at: string;
  reviewed_by?: string | null; reviewed_at?: string | null; review_note?: string | null;
};
async function clinicDriveMediaAction(fields: Record<string, string>) {
  if (!supabase) throw new Error("Drive media service is not configured.");
  const {data:sessionData,error:sessionError}=await supabase.auth.getSession();
  if(sessionError) throw sessionError;
  const token=sessionData.session?.access_token;
  if(!token) throw new Error("Sign in before managing media.");
  const form=new FormData();
  Object.entries(fields).forEach(([key,value])=>form.set(key,value));
  const response=await fetch(`${import.meta.env.VITE_SUPABASE_URL?.trim() || "https://mqykebttvxfwrtcyfpdf.supabase.co"}/functions/v1/clinic-drive-media`,{method:"POST",headers:{Authorization:`Bearer ${token}`},body:form});
  const result=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(result.error??"Drive media request failed.");
  return result;
}
export async function listClinicDriveMedia():Promise<ClinicDriveMedia[]> {
  const result=await clinicDriveMediaAction({action:"list"});
  return Array.isArray(result.media)?result.media:[];
}
export async function reviewClinicDriveMedia(id:string,status:"approved"|"rejected",note=""):Promise<void> {
  await clinicDriveMediaAction({action:"review",media_id:id,review_status:status,review_note:note});
}


export type ClinicStaffAccess = {
  isDirector: boolean;
  canAccessLeadDesk: boolean;
  canAccessQuestionBank: boolean;
};

export async function getMyClinicStaffAccess(): Promise<ClinicStaffAccess> {
  if (!supabase) throw new Error("Secure sign-in is not configured.");
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!sessionData.session?.user) throw new Error("Sign in to verify staff access.");

  const { data, error } = await supabase.functions.invoke("clinic-account", {
    body: { action: "get_my_account" },
  });
  if (error) throw new Error(errorMessage(error, "Staff permissions could not be verified."));
  const response = data as AccountResponse;
  if (response.status !== "active" || !response.account) {
    throw new Error("Your active Clinic account could not be verified.");
  }

  const grants = response.role_grants ?? [];
  const isDirector = grants.some((grant) => grant.role === "director" && grant.branch_id === null);
  const hasGlobalLeadGrant = grants.some((grant) => grant.role === "lead" && grant.branch_id === null);
  const hasGlobalAdminGrant = grants.some((grant) => grant.role === "admin" && grant.branch_id === null);
  const hasBranchAdminGrant = grants.some((grant) => grant.role === "admin" && grant.branch_id !== null);
  return {
    isDirector,
    canAccessLeadDesk: isDirector || hasGlobalLeadGrant || hasGlobalAdminGrant || hasBranchAdminGrant,
    canAccessQuestionBank: isDirector || hasGlobalLeadGrant || hasGlobalAdminGrant,
  };
}


export type MyStudentAdvertMedia = {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  review_status: "pending" | "approved" | "rejected";
  review_note?: string | null;
  created_at: string;
};
export async function listMyStudentAdvertMedia(): Promise<MyStudentAdvertMedia[]> {
  const result = await clinicDriveMediaAction({ action: "my_advert_videos" });
  return Array.isArray(result.media) ? result.media as MyStudentAdvertMedia[] : [];
}
export async function downloadApprovedStudentAdvertMedia(mediaId: string): Promise<Blob> {
  const response = await clinicDriveMediaBlobAction({ action: "download_my_approved_advert", media_id: mediaId });
  return response;
}
async function clinicDriveMediaBlobAction(fields: Record<string, string>): Promise<Blob> {
  if (!supabase) throw new Error("Drive media service is not configured.");
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const token = sessionData.session?.access_token;
  if (!token) throw new Error("Sign in before accessing your approved video.");
  const form = new FormData();
  Object.entries(fields).forEach(([key, value]) => form.set(key, value));
  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL?.trim() || "https://mqykebttvxfwrtcyfpdf.supabase.co"}/functions/v1/clinic-drive-media`, {
    method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error ?? "The approved video could not be loaded.");
  }
  return response.blob();
}

export async function uploadClinicProfilePhoto(file: File): Promise<{ profile_photo_url: string }> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size < 1 || file.size > 8 * 1024 * 1024) {
    throw new Error("Choose a JPEG, PNG, or WebP image up to 8 MB.");
  }
  if (!supabase) throw new Error("Google Drive profile-photo service is not configured.");
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const token = sessionData.session?.access_token;
  if (!token) throw new Error("Sign in before changing your profile picture.");
  const form = new FormData();
  form.set("action", "upload_profile_photo");
  form.set("file", file);
  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL?.trim() || "https://mqykebttvxfwrtcyfpdf.supabase.co"}/functions/v1/clinic-drive-media`, {
    method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || typeof result.profile_photo_drive_id !== "string") {
    throw new Error(result.error ?? "Your profile picture could not be saved to Google Drive.");
  }
  const photo = await loadClinicDriveProfilePhoto();
  return { profile_photo_url: photo };
}

export async function loadClinicDriveProfilePhoto(clinicId?: string): Promise<string> {
  if (!supabase) throw new Error("Google Drive profile-photo service is not configured.");
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const token = sessionData.session?.access_token;
  if (!token) throw new Error("Sign in to view your profile picture.");
  const form = new FormData();
  form.set("action", "get_profile_photo");
  if (clinicId) form.set("clinic_id", clinicId);
  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL?.trim() || "https://mqykebttvxfwrtcyfpdf.supabase.co"}/functions/v1/clinic-drive-media`, {
    method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form,
  });
  if (response.status === 404) return "";
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error ?? "Your Google Drive profile picture could not be loaded.");
  }
  const blob = await response.blob();
  if (!blob.size || !blob.type.startsWith("image/")) throw new Error("Google Drive returned an invalid profile picture.");
  return URL.createObjectURL(blob);
}

async function clinicDriveChatVoiceRequest(action: "upload_chat_voice" | "get_chat_voice" | "delete_chat_voice" | "delete_care_request" | "register_lesson_voice_asset" | "get_lesson_voice_asset", fields: Record<string, string>, file?: Blob) {
  if (!supabase) throw new Error("Google Drive voice-note service is not configured.");
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const token = sessionData.session?.access_token;
  if (!token) throw new Error("Sign in before using chat voice notes.");
  const form = new FormData();
  form.set("action", action);
  Object.entries(fields).forEach(([key, value]) => form.set(key, value));
  if (file) form.set("file", new File([file], "voice-note." + (file.type === "audio/mp4" ? "m4a" : "webm"), { type: file.type || "audio/webm" }));
  const endpoint = (import.meta.env.VITE_SUPABASE_URL?.trim() || "https://mqykebttvxfwrtcyfpdf.supabase.co") + "/functions/v1/clinic-drive-media";
  const response = await fetch(endpoint, {
    method: "POST", headers: { Authorization: "Bearer " + token }, body: form,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error ?? "Google Drive voice-note request failed.");
  }
  return response;
}

export async function uploadClinicChatVoice(blob: Blob): Promise<{ drive_file_id: string; file_name: string; size_bytes: number }> {
  const response = await clinicDriveChatVoiceRequest("upload_chat_voice", {}, blob);
  const result = await response.json();
  if (!result.voice?.drive_file_id) throw new Error("Google Drive did not return a saved voice-note reference.");
  await saveLocalClinicVoice(String(result.voice.drive_file_id), blob);
  return result.voice as { drive_file_id: string; file_name: string; size_bytes: number };
}

export async function registerLessonVoiceAsset(lessonUnitId:string,driveFileId:string):Promise<{id:string;drive_file_id:string;file_name:string;mime_type:string;size_bytes:number}>{
  const response=await clinicDriveChatVoiceRequest("register_lesson_voice_asset",{lesson_unit_id:lessonUnitId,drive_file_id:driveFileId});
  const result=await response.json();
  if(!result.asset?.id)throw new Error("The voice note was uploaded, but it could not be attached to the lesson.");
  return result.asset;
}

export async function loadLessonVoiceAsset(assetId:string):Promise<string>{
  const response=await clinicDriveChatVoiceRequest("get_lesson_voice_asset",{asset_id:assetId});
  const blob=await response.blob();
  if(!blob.size||!blob.type.startsWith("audio/"))throw new Error("Google Drive returned an invalid lesson voice note.");
  return URL.createObjectURL(blob);
}

export async function loadClinicChatVoice(roomId: string, voicePath: string): Promise<string> {
  const driveFileId = voicePath.split("/").at(-1)?.replace(/^drive:/, "") ?? "";
  const local = await loadLocalClinicVoice(driveFileId);
  if (local?.size) return URL.createObjectURL(local);
  const response = await clinicDriveChatVoiceRequest("get_chat_voice", { room_id: roomId, voice_path: voicePath });
  const blob = await response.blob();
  if (!blob.size || !blob.type.startsWith("audio/")) throw new Error("Google Drive returned an invalid voice note.");
  // Received voice notes are not cached automatically; the user can choose Download to this phone.
  return URL.createObjectURL(blob);
}

export async function deleteClinicChatVoice(voicePath: string): Promise<void> {
  const response = await clinicDriveChatVoiceRequest("delete_chat_voice", { voice_path: voicePath });
  await response.json().catch(() => ({}));
}

export async function deleteClinicCareRequest(requestId: string): Promise<void> {
  const response = await clinicDriveChatVoiceRequest("delete_care_request", { request_id: requestId });
  await response.json().catch(() => ({}));
}


// Keep an offline copy of each voice note in this device's IndexedDB. The app's
// backend copy may only be removed after a separate personal-Drive backup check.
const LOCAL_FILE_DB = "mathematics-clinic-local-files";
function openLocalFileDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(LOCAL_FILE_DB, 1);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains("files")) request.result.createObjectStore("files", { keyPath: "id" }); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Local file storage is unavailable."));
  });
}
async function saveLocalClinicVoice(id: string, blob: Blob): Promise<void> {
  if (typeof indexedDB === "undefined" || !id || !blob.size) return;
  try {
    const db = await openLocalFileDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("files", "readwrite");
      tx.objectStore("files").put({ id: "voice:" + id, blob, size_bytes: blob.size, saved_at: new Date().toISOString() });
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
    db.close();
    if (navigator.storage?.persist) await navigator.storage.persist().catch(() => false);
  } catch { /* Local storage is best-effort; personal Drive backup remains the durable copy. */ }
}
async function loadLocalClinicVoice(id: string): Promise<Blob | null> {
  if (typeof indexedDB === "undefined" || !id) return null;
  try {
    const db = await openLocalFileDb();
    const value = await new Promise<{ blob?: Blob } | undefined>((resolve, reject) => {
      const request = db.transaction("files", "readonly").objectStore("files").get("voice:" + id);
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    db.close(); return value?.blob ?? null;
  } catch { return null; }
}

async function clinicUserDriveAction(fields: Record<string, string>) {
  if (!supabase) throw new Error("Personal Google Drive backup is not configured.");
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (!token) throw new Error("Sign in before managing your personal Google Drive backup.");
  const form = new FormData(); Object.entries(fields).forEach(([key, value]) => form.set(key, value));
  const response = await fetch((import.meta.env.VITE_SUPABASE_URL?.trim() || "https://mqykebttvxfwrtcyfpdf.supabase.co") + "/functions/v1/clinic-user-drive", { method: "POST", headers: { Authorization: "Bearer " + token }, body: form });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? "Personal Google Drive request failed.");
  return result;
}
export async function connectMyPersonalGoogleDrive(): Promise<void> {
  const result = await clinicUserDriveAction({ action: "connect" });
  if (typeof result.url !== "string") throw new Error("Google Drive sign-in link was not returned.");
  window.location.assign(result.url);
}
export async function getMyPersonalDriveStatus(voicePath?: string): Promise<{ connected: boolean; google_email: string | null; backup_verified: boolean }> {
  const result = await clinicUserDriveAction({ action: "status", ...(voicePath ? { voice_path: voicePath } : {}) });
  return { connected: result.connected === true, google_email: typeof result.google_email === "string" ? result.google_email : null, backup_verified: result.backup_verified === true };
}
export async function backupMyClinicVoiceToPersonalDrive(voicePath: string): Promise<{ verified: boolean; already_backed_up?: boolean }> {
  const result = await clinicUserDriveAction({ action: "backup_chat_voice", voice_path: voicePath });
  return { verified: result.verified === true || result.already_backed_up === true, already_backed_up: result.already_backed_up === true };
}
export async function deleteMyClinicBackendVoiceCopy(voicePath: string): Promise<void> {
  const driveFileId = voicePath.split("/").at(-1)?.replace(/^drive:/, "") ?? "";
  if (!driveFileId) throw new Error("Invalid voice-note reference.");
  await clinicUserDriveAction({ action: "delete_backend_voice", drive_file_id: driveFileId, confirmed: "true" });
}
