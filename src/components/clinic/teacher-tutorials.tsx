import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, ClipboardList, Video, ShieldCheck, Users, Clock3, Coins, Share2 } from "lucide-react";
import { LiveTutorialClassroom } from "@/components/clinic/live-tutorial-classroom";
import { PhoneLiveStudio } from "@/components/clinic/phone-live-studio";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";

type Session = {
  id: string; title: string; topic: string; academic_level: number; starts_at: string; ends_at: string | null; comments_mode?: "open"|"read_only"|"hidden";
  amount_minor?: number; currency_code?: string; payment_status: string; session_status: string;
  teacher_display_name?: string; teacher_clinic_id?: string; attribution_label?: string; disclaimer_text?: string; student_user_id?: string; student_clinic_id?: string; parent_accepted?: boolean; join_fee_minor?: number | null; join_fee_paid?: boolean; coin_price?: number; student_purchased_balance?: number; access_mode?: "public" | "private"; public_link_slug?: string | null; recording_youtube_video_id?: string | null; recording_drive_file_id?: string | null;
};
type CurrencyOption = { currency_code: string; currency_name: string; minor_unit: number; price_minor: number | null };
type Invite = { id?: string; session_id: string; student_user_id?: string; student_clinic_id?: string; invite_status: string; disclaimer_accepted_at?: string | null; join_fee_paid?: boolean };
type InviteLink = { student_clinic_id: string; url: string; expires_at: string };
type CoinPackage = { id: "small" | "large"; price_minor: number; coins: number; currency: string };
type LinkedStudent = { clinic_id: string; full_name: string; academic_level: number | null };

const levelLabel = (level: number) => level === 1 ? "Primary School" : level === 2 ? "JSS 1–3" : "SS 1–3";
const dateValue = (value: string) => new Date(value).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" });
const localDateTime = () => {
  const date = new Date(Date.now() + 2 * 60_000);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};

export function TeacherTutorialsScreen() {
  const me = useClinic((state) => state.me());
  const [tab, setTab] = useState<"schedule" | "classes" | "studio" | "invited" | "guide">(me?.role === "student" || me?.role === "parent" ? "invited" : "schedule");
  const [teacher, setTeacher] = useState<{ clinicId: string; fullName: string; stage: number; rank?: number; tutorial_access?: { can_organize: boolean; solve_registered: boolean; completed_competitions: number; minimum_completed_competitions: number; director_override: boolean; reason: string } } | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [livekitReady, setLivekitReady] = useState(false);
  const [feeMinor, setFeeMinor] = useState<number | null>(null);
  const [currencies, setCurrencies] = useState<CurrencyOption[]>([]);
  const [currencyCode, setCurrencyCode] = useState("NGN");
  const [sessions, setSessions] = useState<Session[]>([]);
  const [publicSessions, setPublicSessions] = useState<Session[]>([]);
  const [purchasedBalance, setPurchasedBalance] = useState(0);
  const [coinPackages, setCoinPackages] = useState<CoinPackage[]>([]);
  const [linkedStudents, setLinkedStudents] = useState<LinkedStudent[]>([]);
  const [fundingStudentId, setFundingStudentId] = useState("");
  const [coinPrice, setCoinPrice] = useState("0");
  const [activeClass, setActiveClass] = useState<{id:string;title:string;isTeacher:boolean}|null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [inviteLinks, setInviteLinks] = useState<InviteLink[]>([]);
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [startsAt, setStartsAt] = useState(localDateTime());
  const [ownershipAgreed, setOwnershipAgreed] = useState(false);
  const [accessMode, setAccessMode] = useState<"public" | "private">("public");
  const [studentIds, setStudentIds] = useState("");
  const [selectedSession, setSelectedSession] = useState("");
  const [studentGroupLevel, setStudentGroupLevel] = useState("2");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [publicClassUpcoming, setPublicClassUpcoming] = useState(false);
  const [publicClassInfo, setPublicClassInfo] = useState<{title:string;topic:string;teacher:string;startsAt?:string;coinPrice?:number}|null>(null);
  const [publicTeacherPhoto, setPublicTeacherPhoto] = useState("");
  const [recordingEmbedUrl, setRecordingEmbedUrl] = useState("");
  const setAppTab = useClinic((state) => state.setTab);
  const isTeacher = me?.role === "teacher";
  const isStudent = me?.role === "student";
  const isParent = me?.role === "parent";

  const invoke = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    if (!supabase) throw new Error("Secure Mathematics Clinic connection is unavailable.");
    const { data, error } = await supabase.functions.invoke("teacher-tutorial-sessions", { body: { action, ...extra } });
    if (error || !data?.ok) throw new Error(data?.error || "The tutorial service could not complete this request.");
    return data;
  }, []);

  const invokeCoinTopup = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    if (!supabase) throw new Error("Secure Mathematics Clinic connection is unavailable.");
    const { data, error } = await supabase.functions.invoke("coin-topup", { body: { action, ...extra } });
    if (error || !data?.ok) throw new Error(data?.error || "Coin purchase could not be completed.");
    return data;
  }, []);

  const invokePromotion = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    if (!supabase) throw new Error("Secure Mathematics Clinic connection is unavailable.");
    const { data, error } = await supabase.functions.invoke("tutorial-ad-promotion", { body: { action, ...extra } });
    if (error || !data?.ok) throw new Error(data?.error || "Tutorial promotion could not be completed.");
    return data;
  }, []);

  const refresh = useCallback(async () => {
    if (isTeacher) {
      const portal = await invoke("portal");
      setTeacher(portal.teacher);
      setEnabled(Boolean(portal.enabled));
      setLivekitReady(Boolean(portal.livekit_ready));
      const available = (portal.currencies ?? []) as CurrencyOption[];
      setCurrencies(available);
      const selected = available.find((item) => item.currency_code === currencyCode) ?? available.find((item) => item.currency_code === "NGN") ?? available[0];
      if (selected) { setCurrencyCode(selected.currency_code); setFeeMinor(selected.price_minor == null ? null : Number(selected.price_minor)); } else setFeeMinor(null);
    }
    const result = await invoke("list_sessions");
    setSessions(result.sessions ?? []);
    setPublicSessions(result.public_sessions ?? []);
    if (isStudent) setPurchasedBalance(Number(result.purchased_balance ?? 0));
    setInvites(result.invites ?? []);
  }, [invoke, isTeacher, isStudent, currencyCode]);

  useEffect(() => {
    if (!isTeacher && !isStudent && !isParent) return;
    void refresh().catch((error) => setMessage(error instanceof Error ? error.message : "Tutorials could not load."));
  }, [me?.id, isTeacher, isStudent, isParent, refresh]);

  useEffect(() => {
    if (!isTeacher) return;
    const params = new URLSearchParams(window.location.search);
    const reference = params.get("tutorial_ad");
    if (!reference) return;
    setBusy(true);
    void invokePromotion("verify", { reference })
      .then((result) => setMessage(result.activated ? "Your ₦500 tutorial promotion is now active. Matching students will receive an in-app pop-up." : "Your promotion is already active."))
      .catch((error) => setMessage(error instanceof Error ? error.message : "Promotion payment verification failed."))
      .finally(() => {
        setBusy(false); params.delete("tutorial_ad"); const query=params.toString();
        window.history.replaceState({}, "", window.location.pathname + (query ? "?" + query : "") + window.location.hash);
      });
  }, [isTeacher, invokePromotion]);

  useEffect(() => {
    if (!isStudent && !isParent && !isTeacher) return;
    let active = true;
    void invokeCoinTopup("catalog").then((result) => {
      if (!active) return;
      setCoinPackages((result.packages ?? []) as CoinPackage[]);
      const students=(result.linked_students ?? []) as LinkedStudent[];
      setLinkedStudents(students);
      setFundingStudentId((current) => current || students[0]?.clinic_id || "");
    }).catch(() => undefined);
    return () => { active = false; };
  }, [isStudent, isParent, isTeacher, invokeCoinTopup]);

  useEffect(() => {
    if (!isStudent && !isParent && !isTeacher) return;
    const params = new URLSearchParams(window.location.search);
    const reference = params.get("coin_topup");
    if (!reference) return;
    setBusy(true);
    void invokeCoinTopup("verify", { reference })
      .then((result) => { setMessage(result.coins_credited + " purchased coins have been added to the selected student wallet."); return refresh(); })
      .catch((error) => setMessage(error instanceof Error ? error.message : "Coin payment verification failed."))
      .finally(() => {
        setBusy(false); params.delete("coin_topup"); const query = params.toString();
        window.history.replaceState({}, "", window.location.pathname + (query ? "?" + query : "") + window.location.hash);
      });
  }, [isStudent, isParent, isTeacher, invokeCoinTopup, refresh]);

  useEffect(() => {
    if (!isStudent) return;
    const params = new URLSearchParams(window.location.search);
    const inviteToken = params.get("tutorial_invite");
    if (!inviteToken) return;
    setBusy(true);
    void invoke("redeem_invite_link", { invite_token: inviteToken })
      .then((result) => {
        setTab("invited");
        setMessage("Invitation opened for " + result.title + ". Review and accept the tutorial notice below before joining.");
        return refresh();
      })
      .catch((error) => setMessage(error instanceof Error ? error.message : "Tutorial invitation could not be opened."))
      .finally(() => {
        setBusy(false);
        params.delete("tutorial_invite");
        const query = params.toString();
        window.history.replaceState({}, "", window.location.pathname + (query ? "?" + query : "") + window.location.hash);
      });
  }, [isStudent, me?.id, invoke, refresh]);

  useEffect(() => {
    if (!isStudent) return;
    const params = new URLSearchParams(window.location.search);
    const publicSlug = params.get("tutorial_public");
    if (!publicSlug) return;
    setBusy(true);
    void invoke("redeem_public_link", { public_link_slug: publicSlug })
      .then((result) => {
        setPublicClassInfo({ title: result.title ?? params.get("title") ?? "Teacher tutorial", topic: result.topic ?? params.get("topic") ?? "", teacher: result.teacher_display_name ?? params.get("teacher") ?? "Mathematics Clinic Teacher", startsAt: result.starts_at ?? params.get("at") ?? undefined, coinPrice: Number(result.coin_price ?? 0) });
        if (supabase) void supabase.functions.invoke("clinic-drive-media", { body: { action: "get_public_teacher_photo", public_link_slug: publicSlug } })
          .then(({ data, error }) => {
            if (error || !(data instanceof Blob)) return;
            const nextUrl = URL.createObjectURL(data);
            setPublicTeacherPhoto((previous) => { if (previous) URL.revokeObjectURL(previous); return nextUrl; });
          }).catch(() => undefined);
        if (result.recording_url) {
          const recording = String(result.recording_url);
          let embed = recording;
          try {
            const parsed = new URL(recording);
            if (parsed.hostname.includes("youtube.com")) {
              const videoId = parsed.searchParams.get("v");
              if (videoId) embed = "https://www.youtube.com/embed/" + encodeURIComponent(videoId);
            } else if (parsed.hostname.includes("youtu.be")) {
              embed = "https://www.youtube.com/embed/" + encodeURIComponent(parsed.pathname.split("/").filter(Boolean)[0] ?? "");
            } else {
              const segments = parsed.pathname.split("/").filter(Boolean);
              const fileIndex = segments.indexOf("file");
              const driveId = fileIndex >= 0 && segments[fileIndex + 1] === "d" ? segments[fileIndex + 2] : undefined;
              if (driveId) embed = "https://drive.google.com/file/d/" + encodeURIComponent(driveId) + "/preview";
            }
          } catch { /* The server-provided recording URL remains the fallback. */ }
          setRecordingEmbedUrl(embed);
          setTab("invited");
          setMessage("This tutorial has ended. Its available recording is ready below.");
          return refresh();
        }
        setTab("invited");
        if (result.completed && result.video_missing) {
          setMessage("The video for this class does not exist. It may have been deleted.");
        } else if (result.upcoming) {
          setPublicClassUpcoming(true);
          setMessage("This class with " + result.teacher_display_name + " begins at " + dateValue(result.starts_at) + ". You can browse other lessons before it starts.");
        } else {
          setMessage("You have opened " + result.title + " with " + result.teacher_display_name + ". Review the class notice and your access fee below.");
        }
        return refresh();
      })
      .catch((error) => setMessage(error instanceof Error ? error.message : "This class link could not be opened."))
      .finally(() => {
        setBusy(false);
        params.delete("tutorial_public");
        const query = params.toString();
        window.history.replaceState({}, "", window.location.pathname + (query ? "?" + query : "") + window.location.hash);
      });
  }, [isStudent, me?.id, invoke, refresh]);

  useEffect(() => {
    if (!isTeacher) return;
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get("tutorial_session");
    if (!sessionId) return;
    setBusy(true);
    void invoke("verify_payment", { session_id: sessionId })
      .then(() => { setMessage("Payment verified. Your exact 60-minute class is confirmed."); setTab("classes"); return refresh(); })
      .catch((error) => setMessage(error instanceof Error ? error.message : "Payment verification is pending."))
      .finally(() => {
        setBusy(false); params.delete("tutorial_session");
        const query = params.toString();
        window.history.replaceState({}, "", window.location.pathname + (query ? "?" + query : "") + window.location.hash);
      });
  }, [invoke, isTeacher, refresh]);

  useEffect(() => {
    if (!isTeacher && !isParent) return;
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get("tutorial_join_session");
    const studentUserId = params.get("tutorial_join_student");
    if (!sessionId || !studentUserId) return;
    setBusy(true);
    void invoke("verify_student_join_fee", { session_id: sessionId, student_user_id: studentUserId })
      .then(() => { setMessage("Student access payment verified. The child can join during the scheduled class window."); return refresh(); })
      .catch((error) => setMessage(error instanceof Error ? error.message : "Student access payment verification is pending."))
      .finally(() => {
        setBusy(false); params.delete("tutorial_join_session"); params.delete("tutorial_join_student");
        const query = params.toString();
        window.history.replaceState({}, "", window.location.pathname + (query ? "?" + query : "") + window.location.hash);
      });
  }, [invoke, isTeacher, isParent, refresh]);

  const invitesBySession = useMemo(() => {
    const grouped: Record<string, Invite[]> = {};
    for (const invite of invites) (grouped[invite.session_id] ??= []).push(invite);
    return grouped;
  }, [invites]);

  if (!isTeacher && !isStudent && !isParent) return null;

  const createSession = async () => {
    setBusy(true); setMessage("");
    try {
      const result = await invoke("create_session", {
        title, topic, academic_level: Number(studentGroupLevel), coin_price: Number(coinPrice),
        starts_at: new Date(startsAt).toISOString(), ownership_agreed: ownershipAgreed, access_mode: accessMode, currency_code: currencyCode, country_code: "NG",
        return_url: window.location.origin + window.location.pathname,
      });
      window.location.assign(result.authorization_url);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not initialise payment.");
      setBusy(false);
    }
  };

  const inviteStudents = async () => {
    setBusy(true); setMessage("");
    try {
      const ids = studentIds.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
      const result = await invoke("invite_students", { session_id: selectedSession, student_identifiers: ids });
      const links = (result.invite_links ?? []).map((item: { student_clinic_id: string; token: string; expires_at: string }) => ({
        student_clinic_id: item.student_clinic_id,
        url: window.location.origin + window.location.pathname + "?tutorial_invite=" + encodeURIComponent(item.token),
        expires_at: item.expires_at,
      }));
      setInviteLinks(links);
      setMessage(result.invited_count + " student(s) invited. Each link is private to its assigned student account and expires after the class window.");
      setStudentIds("");
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Students could not be invited."); }
    finally { setBusy(false); }
  };

  const acceptDisclaimer = async (sessionId: string) => {
    setBusy(true); setMessage("");
    try {
      await invoke("accept_disclaimer", { session_id: sessionId });
      setMessage("Third-party tutorial disclaimer accepted. You may join only during the scheduled 60-minute window.");
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Disclaimer could not be accepted."); }
    finally { setBusy(false); }
  };

  const payJoinFee = async (sessionId: string, studentUserId: string) => {
    setBusy(true); setMessage("");
    try {
      const result = await invoke("pay_student_join_fee", {
        session_id: sessionId, student_user_id: studentUserId,
        return_url: window.location.origin + window.location.pathname,
      });
      if (result.free || result.already_paid) {
        setMessage(result.free ? "Student tutorial access is free for this class." : "Student access fee has already been paid.");
        await refresh();
      } else if (result.authorization_url) {
        window.location.assign(result.authorization_url);
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Student access payment could not start."); }
    finally { setBusy(false); }
  };

  const promoteClass = async (sessionId: string) => {
    setBusy(true); setMessage("");
    try {
      const result = await invokePromotion("initialize", { session_id: sessionId, return_url: window.location.origin + window.location.pathname });
      window.location.assign(result.authorization_url);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Promotion checkout could not start."); setBusy(false); }
  };

  const acceptTutorial = async (sessionId: string) => {
    setBusy(true); setMessage("");
    try { const result = await invoke("accept_tutorial", { session_id: sessionId }); setMessage(result.message ?? "Tutorial accepted and purchased coins deducted."); await refresh(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Tutorial acceptance could not be completed."); await refresh().catch(() => undefined); }
    finally { setBusy(false); }
  };
  const declineTutorial = async (sessionId: string) => {
    setBusy(true); setMessage("");
    try { await invoke("decline_tutorial", { session_id: sessionId }); setMessage("You declined this tutorial invitation."); await refresh(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Invitation could not be declined."); }
    finally { setBusy(false); }
  };
  const buyCoins = async (packageId: "small" | "large", targetClinicId?: string) => {
    setBusy(true); setMessage("");
    try {
      const result = await invokeCoinTopup("initialize", { package_id: packageId, ...(targetClinicId ? { target_clinic_id: targetClinicId } : {}), return_url: window.location.origin + window.location.pathname });
      window.location.assign(result.authorization_url);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Coin checkout could not start."); setBusy(false); }
  };
  const joinClass = (item: Session) => setActiveClass({ id: item.id, title: item.title, isTeacher });
  const setSessionCommentMode = async (sessionId: string, mode: "open"|"read_only"|"hidden") => {
    setBusy(true);
    try {
      const result = await invoke("tutorial_comments", { session_id: sessionId, op: "settings", mode });
      if (result?.ok !== true) throw new Error(String(result?.error || "Comment settings could not be saved."));
      setSessions(current => current.map(item => item.id === sessionId ? { ...item, comments_mode: mode } : item));
      setMessage(mode === "open" ? "Student comments are now open for this tutorial." : mode === "read_only" ? "Existing comments remain visible; new comments are closed." : "Comments are hidden from students.");
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : "Comment settings could not be saved."); }
    finally { setBusy(false); }
  };
  const publicUrl = (item: Session) => window.location.origin + window.location.pathname + "?tutorial_public=" + encodeURIComponent(item.public_link_slug ?? "") +
    "&teacher=" + encodeURIComponent(item.teacher_display_name ?? "Mathematics Clinic Teacher") + "&title=" + encodeURIComponent(item.title) +
    "&topic=" + encodeURIComponent(item.topic) + "&at=" + encodeURIComponent(item.starts_at);
  const sharePublicClass = async (item: Session) => {
    const url = publicUrl(item);
    try { if (navigator.share) await navigator.share({ title: item.title, text: "Teacher tutorial by " + item.teacher_display_name + " · " + item.topic, url });
      else { await navigator.clipboard.writeText(url); setMessage("Public class link copied. Paste it into WhatsApp or another app."); } }
    catch { try { await navigator.clipboard.writeText(url); setMessage("Public class link copied."); } catch { setMessage(url); } }
  };
  const openPublicClass = async (item: Session) => {
    setBusy(true); setMessage("");
    try { const result = await invoke("redeem_public_link", { public_link_slug: item.public_link_slug }); setTab("invited"); setMessage("Opened " + result.title + ". Review the teacher notice and coin price below."); await refresh(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Public tutorial could not be opened."); }
    finally { setBusy(false); }
  };

  const selectedCurrency = currencies.find((item) => item.currency_code === currencyCode);
  const feeText = feeMinor == null || !selectedCurrency ? "Price not configured" : new Intl.NumberFormat(undefined, { style: "currency", currency: currencyCode, minimumFractionDigits: selectedCurrency.minor_unit, maximumFractionDigits: selectedCurrency.minor_unit }).format(feeMinor / Math.pow(10, selectedCurrency.minor_unit));
  const formatMinor = (amount: number | null | undefined, code: string) => { const unit = currencies.find((item) => item.currency_code === code)?.minor_unit ?? 2; try { return new Intl.NumberFormat(undefined, { style: "currency", currency: code, minimumFractionDigits: unit, maximumFractionDigits: unit }).format(Number(amount ?? 0) / Math.pow(10, unit)); } catch { return code + " " + (Number(amount ?? 0) / Math.pow(10, unit)).toFixed(unit); } };

  return <div className="space-y-3">
    <div className="flex items-center gap-2"><Video className="size-6 text-clinic"/><div><h2 className="font-display text-3xl text-navy">{isTeacher ? "My Tutorials" : isParent ? "Tutorial approvals" : "Live Invited Tutorials"}</h2><p className="text-xs text-muted">{isTeacher ? "Organise a paid 60-minute live class at a time you choose." : isParent ? "Review and acknowledge your linked child’s invited teacher tutorials." : "Teacher-led third-party tutorials you have been invited to attend."}</p></div></div>
    <div className={`grid ${isTeacher?"grid-cols-4":"grid-cols-3"} gap-1 rounded-xl bg-mist p-1`}>
      {(isTeacher ? ["schedule","classes","studio","guide"] as const : ["invited","guide"] as const).map((key) => <button key={key} type="button" onClick={() => setTab(key)} className={`rounded-lg px-1 py-2 text-xs font-semibold ${tab===key?"bg-card text-clinic shadow-sm":"text-muted"}`}>{key==="schedule"?"Schedule":key==="classes"?"My Classes":key==="studio"?"Studio":key==="invited"?"Invitations":"Guide"}</button>)}
    </div>

    {isTeacher && tab === "studio" ? <PhoneLiveStudio teacherMode /> : null}

    {isTeacher && tab === "schedule" ? <Card>
      <p className="font-semibold">Schedule a 60-minute live tutorial</p>
      {!teacher ? <p className="mt-3 text-sm text-muted">Checking your teacher rank and tutorial eligibility…</p> : !teacher.tutorial_access?.can_organize ? <div className="mt-3 rounded-xl bg-mist p-3 text-sm"><p className="font-semibold">Teacher · Rank {teacher.rank ?? teacher.stage}</p><p className="mt-1">{teacher.tutorial_access?.reason || "Register for difficult-question solving and complete the required teacher competitions to activate tutorial access."}</p><p className="mt-2 text-xs text-muted">Completed competitions: {teacher.tutorial_access?.completed_competitions ?? 0} / {teacher.tutorial_access?.minimum_completed_competitions ?? 3}. You can request access for Director review.</p><Btn className="mt-3 w-full" disabled={busy} onClick={() => { setBusy(true); void invoke("request_tutorial_access").then((result) => setMessage(result.message || "Tutorial access request submitted.")).catch((error) => setMessage(error instanceof Error ? error.message : "Could not request tutorial access.")).finally(() => setBusy(false)); }}>Request access to tutorials</Btn></div> : !livekitReady ? <p className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">LiveKit server credentials are not available to the tutorial service yet. The Director should check the three LIVEKIT Edge Function Secrets.</p> : !enabled ? <p className="mt-3 rounded-xl bg-mist p-3 text-sm">Teacher-organised tutorials are currently paused by the Global Director.</p> : <>
        <p className="mt-2 rounded-xl bg-mist p-3 text-sm">Teacher · Rank {teacher.rank ?? teacher.stage}. This session is exactly 60 minutes. Choose the student group for this tutorial below.</p><label className="mt-3 block text-sm font-semibold">Student group for this tutorial<select className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm" value={studentGroupLevel} onChange={(event) => setStudentGroupLevel(event.target.value)}><option value="1">Primary School</option><option value="2">JSS 1–3</option><option value="3">SS 1–3</option></select></label>
        <label className="mt-3 block text-sm font-semibold">Class title<Field className="mt-1" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Algebra revision live class"/></label>
        <label className="mt-3 block text-sm font-semibold">Topic<Field className="mt-1" value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="Enter the topic you are approved and competent to teach"/></label>
        <label className="mt-3 block text-sm font-semibold">Start date and time<Field className="mt-1" type="datetime-local" value={startsAt} onChange={(event) => setStartsAt(event.target.value)}/></label>
        <label className="mt-3 block text-sm font-semibold">Student tutorial price (purchased coins)<Field className="mt-1" type="number" min="0" max="100000" step="1" value={coinPrice} onChange={(event) => setCoinPrice(event.target.value)} placeholder="Enter the number of coins"/></label>
        <p className="mt-1 text-xs text-muted">Students see this coin price before accepting. Only purchased coins can pay for tutorials; earned competition coins cannot be used here. Enter 0 for a free class.</p>
        <label className="mt-3 block text-sm font-semibold">Class access
          <select className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm" value={accessMode} onChange={(event) => setAccessMode(event.target.value === "private" ? "private" : "public")}>
            <option value="public">Public · anyone can share and join with their own account and payment</option>
            <option value="private">Private · only individually invited students</option>
          </select>
        </label>
        <p className="mt-1 text-xs text-muted">{accessMode === "public" ? "A reusable share link will be created after payment. Every student joins under their own identity and pays their own access fee." : "The share link is not reusable. Only the students you invite by MCS ID or registered phone can access this class."}</p>
        {currencies.length > 1 ? <label className="mt-3 block text-sm font-semibold">Checkout currency
          <select className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm" value={currencyCode} onChange={(event) => {
            const next = currencies.find((item) => item.currency_code === event.target.value);
            setCurrencyCode(event.target.value); setFeeMinor(next?.price_minor == null ? null : Number(next.price_minor));
          }}>{currencies.map((item) => <option key={item.currency_code} value={item.currency_code}>{item.currency_code} — {item.currency_name}</option>)}</select>
        </label> : null}
        <div className="mt-3 rounded-xl border border-clinic/30 p-3"><div className="flex items-center justify-between"><span className="text-sm font-semibold">Teacher platform fee · 60 minutes</span><strong className="text-lg">{feeText}</strong></div><p className="mt-1 text-xs text-muted">Paid once by the teacher for this class, regardless of the number of invited students. Payment verification is automatic; no Director payment confirmation is required.</p></div>
        <label className="mt-3 flex items-start gap-2 text-xs text-muted"><input className="mt-0.5" type="checkbox" checked={ownershipAgreed} onChange={(event) => setOwnershipAgreed(event.target.checked)}/><span>I agree that class recordings must retain my full name, MCT Clinic ID and “Mathematics Clinic Teacher” attribution. I authorise Mathematics Clinic to access, review, store and manage the recording under its publishing and safeguarding rules.</span></label>
        <Btn className="mt-2 w-full" disabled={busy || !enabled || !teacher || title.trim().length<3 || topic.trim().length<2 || !startsAt || !coinPrice.trim() || !Number.isSafeInteger(Number(coinPrice)) || Number(coinPrice)<0 || !ownershipAgreed || feeMinor==null} onClick={() => void createSession()}>Continue to secure Paystack checkout</Btn>
      </>}
    </Card> : null}

    {isTeacher && tab === "classes" ? <Card>
      <div className="flex items-center gap-2"><CalendarDays className="size-4"/><p className="font-semibold">My scheduled tutorials</p></div>
      {sessions.length ? sessions.map((item) => <div key={item.id} className="mt-3 rounded-xl border border-line p-3">
        <div className="flex items-start justify-between gap-2"><div><p className="font-semibold">{item.title}</p><p className="text-xs text-muted">{item.topic} · {levelLabel(item.academic_level)}</p><p className="mt-1 text-xs text-muted">{dateValue(item.starts_at)} · 60 minutes</p></div><span className="rounded-full bg-mist px-2 py-1 text-[10px] font-semibold">{item.payment_status==="paid"?item.session_status:item.payment_status}</span></div>
        <p className="mt-2 text-xs text-muted">{item.access_mode === "public" ? "Public shareable class" : (invitesBySession[item.id]??[]).length + " invited student(s)"} · {formatMinor(item.amount_minor,item.currency_code ?? "NGN")}</p>
        {item.payment_status==="paid" ? <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-mist p-2">
          <label className="text-xs font-bold text-slate-800">Student comments
            <select className="ml-2 rounded-lg border border-line bg-card px-2 py-2 text-xs" value={item.comments_mode ?? "hidden"} disabled={busy} onChange={event=>void setSessionCommentMode(item.id,event.target.value as "open"|"read_only"|"hidden")}>
              <option value="hidden">Off · hide all</option><option value="read_only">Keep existing · no new comments</option><option value="open">On · allow comments</option>
            </select>
          </label>
          <span className="text-[10px] text-muted">You can change this before or after the live class.</span>
        </div> : null}
        {item.access_mode === "public" && item.public_link_slug ? <div className="mt-2 rounded-lg border border-clinic/30 p-3">
          <p className="text-xs font-semibold">Reusable public class link</p>
          <p className="mt-1 break-all text-xs text-clinic">{window.location.origin + window.location.pathname + "?tutorial_public=" + encodeURIComponent(item.public_link_slug) + "&teacher=" + encodeURIComponent(item.teacher_display_name ?? "Teacher") + "&title=" + encodeURIComponent(item.title) + "&topic=" + encodeURIComponent(item.topic) + "&at=" + encodeURIComponent(item.starts_at)}</p>
          <div className="mt-2 flex flex-wrap gap-3"><button type="button" className="text-xs font-semibold text-clinic underline" onClick={() => void sharePublicClass(item)}><Share2 className="mr-1 inline size-3"/>Share class link</button><button type="button" className="text-xs font-semibold text-clinic underline" onClick={() => void navigator.clipboard?.writeText(publicUrl(item))}>Copy public link</button></div>
          <Btn className="mt-3 w-full" tone="paper" disabled={busy || item.session_status==="completed"} onClick={() => void promoteClass(item.id)}><Coins className="size-4"/>Promote to matching students · ₦500</Btn>
          <p className="mt-1 text-[11px] text-muted">One paid promotion sends a student pop-up and an in-app notification to active students in this class level. Promotion is optional and separate from your class fee.</p>
        </div> : null}
        {(invitesBySession[item.id]??[]).map((invite) => <div key={invite.student_user_id ?? invite.student_clinic_id} className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-mist p-2 text-xs">
          <span>{invite.student_clinic_id} · {invite.invite_status}</span>
          {item.join_fee_minor != null && item.join_fee_minor > 0 && !invite.join_fee_paid && invite.student_user_id ? <button type="button" disabled={busy} className="font-semibold text-clinic underline" onClick={() => void payJoinFee(item.id,invite.student_user_id!)}>Pay student access fee</button> : <span className="text-muted">{item.join_fee_minor === 0 ? "Free access" : invite.join_fee_paid ? "Fee paid" : ""}</span>}
        </div>)}
        {item.payment_status==="paid" && item.access_mode !== "public" ? <Btn className="mt-2 w-full" tone="paper" onClick={() => setSelectedSession(item.id)}>Invite students privately</Btn> : null}
        <p className="mt-2 text-xs font-extrabold text-slate-900">Student access: {Number(item.coin_price ?? 0) === 0 ? "Free" : Number(item.coin_price) + " purchased coins"}</p>
        {item.payment_status==="paid" && ["scheduled","live"].includes(item.session_status) ? <Btn className="mt-2 w-full" onClick={() => joinClass(item)}><Video className="size-4"/>Open live classroom</Btn> : null}
        <p className="mt-2 text-[11px] text-muted">{item.attribution_label ?? "Mathematics Clinic Teacher"} · {dateValue(item.starts_at)}–{dateValue(item.ends_at ?? item.starts_at)}</p>
      </div>) : <p className="mt-2 text-sm text-muted">Your paid and pending tutorial sessions will appear here.</p>}
      {selectedSession ? <div className="mt-4 border-t border-line pt-3"><p className="font-semibold">Invite students by MCS ID or registered phone</p><Area className="mt-2" rows={3} value={studentIds} onChange={(event) => setStudentIds(event.target.value)} placeholder={"MCS001, MCS002 or +2348012345678\nMCS003"}/><Btn className="mt-2 w-full" disabled={busy || !studentIds.trim()} onClick={() => void inviteStudents()}><Users size={15}/>Send invitations</Btn></div> : null}
      {inviteLinks.length ? <div className="mt-3 rounded-xl border border-clinic/30 p-3"><p className="text-sm font-semibold">Private student invitation links</p><p className="mt-1 text-xs text-muted">Each link works only for the named student’s signed-in account. Share each link privately with that student. Links expire 24 hours after the scheduled class ends.</p>{inviteLinks.map((link) => <div key={link.student_clinic_id} className="mt-2 rounded-lg bg-mist p-2"><p className="text-xs font-semibold">{link.student_clinic_id}</p><a className="mt-1 block break-all text-xs text-clinic underline" href={link.url}>{link.url}</a><button type="button" className="mt-1 text-xs font-semibold text-clinic underline" onClick={() => void navigator.clipboard?.writeText(link.url)}>Copy invitation link</button></div>)}</div> : null}
    </Card> : null}

    {(isStudent || isParent) && tab === "invited" ? <Card>
      <p className="font-semibold">{isParent ? "Linked children’s invited tutorials" : "Invited live tutorials"}</p>
      {sessions.length ? sessions.map((item) => {
        const invite = invites.find((entry) => entry.session_id === item.id);
        const accepted = isParent ? Boolean(item.parent_accepted) : Boolean(invite?.disclaimer_accepted_at);
        return <div key={item.id} className="mt-3 rounded-xl border border-line p-3">
          <p className="font-semibold">{item.title}</p><p className="text-xs text-muted">{item.topic} · {levelLabel(item.academic_level)}</p>
          <p className="mt-1 text-xs text-muted">Teacher: {item.teacher_display_name} · MCT ID: {item.teacher_clinic_id} · Mathematics Clinic Teacher</p>
          <p className="mt-1 text-xs text-muted">{dateValue(item.starts_at)} · exactly 60 minutes</p>
          <div className="mt-2 rounded-lg bg-mist p-2 text-xs leading-5">{item.disclaimer_text}</div>
          {isParent ? <div className="mt-2 rounded-xl border border-clinic/20 bg-mist p-3">
            <p className="text-sm font-extrabold text-slate-950">Student access: {Number(item.coin_price ?? 0) === 0 ? "Free" : Number(item.coin_price) + " purchased coins"}</p>
            <p className="mt-1 text-xs font-semibold text-slate-700">Child's purchased balance: {Number(item.student_purchased_balance ?? 0)} coins.</p>
            {Number(item.coin_price ?? 0) > Number(item.student_purchased_balance ?? 0) ? <div className="mt-2 flex flex-wrap gap-2">
              {coinPackages.map((pack) => <Btn key={pack.id} tone="paper" disabled={busy || !item.student_clinic_id} onClick={() => void buyCoins(pack.id,item.student_clinic_id)}><Coins className="size-4"/>Buy {pack.coins} · {formatMinor(pack.price_minor,pack.currency)}</Btn>)}
            </div> : <p className="mt-1 text-xs font-bold text-emerald-700">The child has enough purchased coins for this tutorial.</p>}
          </div> : null}
          {isParent ? (!accepted ? <Btn className="mt-2 w-full" disabled={busy || !item.student_user_id} onClick={() => {
            setBusy(true); setMessage("");
            void invoke("accept_parent_disclaimer", { session_id: item.id, student_user_id: item.student_user_id })
              .then(() => { setMessage("Parent/guardian acknowledgment saved for " + (item.student_clinic_id ?? "your child") + "."); return refresh(); })
              .catch((error) => setMessage(error instanceof Error ? error.message : "Parent acknowledgment failed."))
              .finally(() => setBusy(false));
          }}><ShieldCheck size={15}/>I acknowledge for {item.student_clinic_id ?? "my child"}</Btn> : <p className="mt-2 text-xs font-semibold text-clinic">Parent/guardian acknowledgment recorded.</p>)
          : <div className="mt-2 space-y-2">
            <p className="text-xs font-extrabold text-slate-950">Class price: {Number(item.coin_price ?? 0) === 0 ? "Free" : Number(item.coin_price) + " purchased coins"} · Your purchased balance: {purchasedBalance} coins</p>
            {!item.join_fee_paid ? <Btn className="w-full" disabled={busy} onClick={() => void acceptTutorial(item.id)}><Coins className="size-4"/>Accept & pay with purchased coins</Btn> : <p className="text-xs font-bold text-emerald-700">Access accepted and paid. Earned competition coins remain untouched.</p>}
            {Number(item.coin_price ?? 0) > purchasedBalance ? <div className="rounded-xl border border-line p-2"><p className="text-xs font-semibold text-slate-800">Need more purchased coins?</p><div className="mt-2 flex flex-wrap gap-2">{coinPackages.map((pack) => <Btn key={pack.id} tone="paper" disabled={busy} onClick={() => void buyCoins(pack.id)}><Coins className="size-4"/>Buy {pack.coins} · {formatMinor(pack.price_minor,pack.currency)}</Btn>)}</div></div> : null}
            {item.join_fee_paid && ["scheduled","live"].includes(item.session_status) ? <Btn className="w-full" onClick={() => joinClass(item)}><Video className="size-4"/>Join live classroom</Btn> : null}
            <Btn tone="ghost" className="w-full" disabled={busy} onClick={() => void declineTutorial(item.id)}>Decline tutorial</Btn>
          </div>}
          <p className="mt-1 text-[10px] text-muted">This is a teacher-led third-party tutorial, not an official Mathematics Clinic lesson.</p>
        </div>;
      }) : <p className="mt-2 text-sm text-muted">No teacher tutorial invitations yet.</p>}
    </Card> : null}

    {isTeacher && linkedStudents.length ? <Card>
      <p className="font-semibold">Fund a linked student's purchased-coin wallet</p>
      <p className="mt-1 text-xs text-muted">If a linked student needs coins for a tutorial, you can buy a package directly into that student's wallet. Earned competition coins are never used for tutorials.</p>
      <select className="mt-3 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm text-ink" value={fundingStudentId} onChange={(event) => setFundingStudentId(event.target.value)}>
        {linkedStudents.map((student) => <option key={student.clinic_id} value={student.clinic_id}>{student.full_name} · {student.clinic_id}</option>)}
      </select>
      <div className="mt-2 flex flex-wrap gap-2">{coinPackages.map((pack) => <Btn key={pack.id} tone="paper" disabled={busy || !fundingStudentId} onClick={() => void buyCoins(pack.id,fundingStudentId)}><Coins className="size-4"/>Buy {pack.coins} · {formatMinor(pack.price_minor,pack.currency)}</Btn>)}</div>
    </Card> : null}

    {isStudent && publicSessions.length ? <Card>
      <p className="font-semibold">Public teacher tutorials for your level</p>
      <p className="mt-1 text-xs text-muted">Open a public class, review its teacher and coin price, then decide whether to accept. You can also share the link.</p>
      {publicSessions.map((item) => <div key={item.id} className="mt-3 rounded-xl border border-line p-3">
        <p className="font-extrabold text-slate-950">{item.title}</p><p className="text-xs font-semibold text-slate-700">{item.topic} · {levelLabel(item.academic_level)}</p>
        <p className="mt-1 text-xs text-muted">Teacher: {item.teacher_display_name} · {item.teacher_clinic_id} · {dateValue(item.starts_at)}</p>
        <p className="mt-1 text-sm font-extrabold text-slate-950">{Number(item.coin_price ?? 0) === 0 ? "Free" : Number(item.coin_price) + " purchased coins"}</p>
        <div className="mt-2 flex flex-wrap gap-2"><Btn tone="paper" disabled={busy} onClick={() => void openPublicClass(item)}>View & accept class</Btn><Btn tone="ghost" disabled={busy} onClick={() => void sharePublicClass(item)}><Share2 className="size-4"/>Share link</Btn></div>
      </div>)}
    </Card> : null}

    {activeClass ? <LiveTutorialClassroom sessionId={activeClass.id} title={activeClass.title} isTeacher={activeClass.isTeacher} onLeave={() => { setActiveClass(null); void refresh(); }}/> : null}

    {isTeacher && tab === "guide" ? <Card>
      <p className="font-semibold">Teacher progression</p>
      <p className="mt-1 text-sm text-muted">Teacher · Rank {teacher?.rank ?? teacher?.stage ?? 1}. Complete the configured competition and difficult-question requirements to unlock teacher-led tutorials, or request a Director override. The class group selected when scheduling is the student audience, not a teacher level.</p>
      <div className="mt-4 border-t border-line pt-3 text-sm leading-6"><p className="font-semibold">Third-party tutorial notice</p><p className="text-muted">“This is a third-party lesson/tutorial. The official Mathematics Clinic lessons are the lessons produced by Mathematics Clinic and available inside the Mathematics Clinic app.” Students must acknowledge this notice before joining. Your full name, MCT ID and Mathematics Clinic Teacher attribution remain attached to the class and its recordings.</p></div>
    </Card> : null}
    {(isStudent || isParent) && tab === "guide" ? <Card><p className="font-semibold">{isParent ? "Parent/guardian tutorial approval" : "About invited tutorials"}</p><p className="mt-2 text-sm leading-6 text-muted">{isParent ? "Review the teacher identity, class topic and third-party disclaimer for each linked child. Your acknowledgment is required before a linked child can join." : "These are teacher-led third-party tutorials, not official Mathematics Clinic lessons. Read and accept the disclaimer before joining. Your parent/guardian should be aware of your participation. You can join only during the scheduled 60-minute class window."}</p></Card> : null}
    {recordingEmbedUrl ? <Card>
      <p className="mb-2 text-sm font-extrabold text-slate-950">Completed tutorial recording</p>
      <div className="aspect-video overflow-hidden rounded-xl bg-black"><iframe src={recordingEmbedUrl} title="Teacher tutorial recording" className="h-full w-full" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/></div>
    </Card> : null}
    {publicClassInfo ? <div className="flex items-center gap-3 rounded-xl border border-clinic/30 bg-card p-3">
      {publicTeacherPhoto ? <img src={publicTeacherPhoto} alt={publicClassInfo.teacher + " profile picture"} className="size-14 shrink-0 rounded-full object-cover"/> : <div className="flex size-14 shrink-0 items-center justify-center rounded-full bg-mist text-lg font-bold text-clinic">{publicClassInfo.teacher.slice(0,1).toUpperCase()}</div>}
      <div className="min-w-0"><p className="text-sm font-bold">{publicClassInfo.teacher}</p><p className="text-xs text-muted">{publicClassInfo.title}</p><p className="text-xs text-muted">{publicClassInfo.topic}{publicClassInfo.startsAt ? " · " + dateValue(publicClassInfo.startsAt) : ""}</p><p className="text-xs font-extrabold text-slate-950">{Number(publicClassInfo.coinPrice ?? 0) === 0 ? "Free access" : Number(publicClassInfo.coinPrice) + " purchased coins to join"}</p></div>
    </div> : null}
    {message ? <p role="status" className="rounded-xl bg-mist p-3 text-sm">{message}</p> : null}
    {publicClassUpcoming ? <Btn tone="paper" className="w-full" onClick={() => { setAppTab("lessons"); setPublicClassUpcoming(false); }}>Explore other Mathematics Clinic lessons</Btn> : null}
    <Btn tone="ghost" disabled={busy} onClick={() => void refresh().catch((error) => setMessage(error.message))}><ClipboardList className="size-4"/>Refresh tutorials</Btn>
    <p className="text-[11px] text-muted"><Clock3 className="mr-1 inline size-3"/>Session timing and purchased-coin access are enforced by the server. Live video uses the secure LiveKit token service; the classroom client connects when LiveKit credentials are configured.</p>
  </div>;
}
