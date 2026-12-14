import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Eye, EyeOff, Fingerprint, LockKeyhole } from "lucide-react";
import { Btn, Card, Field } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";

export function DirectorAccessGate({ mode, children }: { mode: "staff" | "director"; children: ReactNode }) {
  const [unlocked, setUnlocked] = useState(false);
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const timer = useRef<number | null>(null);
  const submittedPin = useRef("");
  const title = mode === "director" ? "Director Management Centre" : "Lead Desk";

  const lock = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setUnlocked(false);
    submittedPin.current = "";
    setPin("");
    setNote("");
  }, []);

  const armIdleLock = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(lock, 120_000);
  }, [lock]);

  useEffect(() => {
    if (!unlocked) return;
    const activity = () => armIdleLock();
    // Android's native file picker temporarily backgrounds the WebView.
    // Do not treat that as leaving the protected desk: pause the idle timer
    // while the system picker is open, then resume it when the app returns.
    const visibility = () => {
      if (document.visibilityState === "visible") armIdleLock();
      else if (timer.current !== null) {
        window.clearTimeout(timer.current);
        timer.current = null;
      }
    };
    for (const eventName of ["pointerdown", "keydown", "touchstart", "click"]) {
      document.addEventListener(eventName, activity, { passive: true });
    }
    document.addEventListener("visibilitychange", visibility);
    armIdleLock();
    return () => {
      for (const eventName of ["pointerdown", "keydown", "touchstart", "click"]) {
        document.removeEventListener(eventName, activity);
      }
      document.removeEventListener("visibilitychange", visibility);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
    };
  }, [unlocked, armIdleLock, lock]);

  const signInWithGoogle = async () => {
    if (!supabase) { setError("Secure sign-in is not configured."); return; }
    setBusy(true); setError(""); setNote("");
    try {
      const redirectTo = import.meta.env.VITE_SUPABASE_AUTH_REDIRECT_URL?.trim() ||
        new URL(import.meta.env.BASE_URL, window.location.href).toString();
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo, queryParams: { prompt: "select_account" } },
      });
      if (oauthError) throw oauthError;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Google sign-in could not be started.");
      setBusy(false);
    }
  };

  useEffect(() => {
    if (mode !== "staff" || !supabase) return;
    let active = true;
    void (async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      const user = sessionData.session?.user;
      if (!user) return;
      const googleIdentity = user.app_metadata?.provider === "google" ||
        user.identities?.some((identity) => identity.provider === "google");
      const signedAt = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : 0;
      if (!googleIdentity || !signedAt || Date.now() - signedAt > 5 * 60 * 1000) return;
      setBusy(true); setError("");
      try {
        const { data, error: invokeError } = await supabase.functions.invoke("clinic-staff-unlock", {
          body: { mode: "staff", method: "google" },
        });
        if (invokeError) throw new Error(invokeError.message);
        if (data?.ok !== true) throw new Error(typeof data?.error === "string" ? data.error : "Google verification did not unlock the Lead Desk.");
        if (active) { setUnlocked(true); setPin(""); armIdleLock(); }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Google verification failed.");
      } finally {
        if (active) setBusy(false);
      }
    })();
    return () => { active = false; };
  }, [mode, armIdleLock]);

  const submitPin = useCallback(async (pinValue: string) => {
    if (!supabase) { setError("Secure sign-in is not configured."); return; }
    if (!/^\d{4}$/.test(pinValue)) { setError("Enter the four-digit PIN for this protected desk."); return; }
    setBusy(true); setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("clinic-staff-unlock", {
        body: { mode, pin: pinValue },
      });
      if (invokeError) throw new Error(invokeError.message);
      if (data?.ok !== true) throw new Error(typeof data?.error === "string" ? data.error : "The desk could not be unlocked.");
      setUnlocked(true);
      submittedPin.current = "";
      setPin("");
      armIdleLock();
    } catch (cause) {
      let message = cause instanceof Error ? cause.message : "PIN verification failed.";
      const context = (cause as { context?: Response }).context;
      if (context) {
        try {
          const payload = await context.clone().json();
          if (typeof payload?.error === "string") message = payload.error;
        } catch { /* Keep the original error message. */ }
      }
      setPin("");
      submittedPin.current = "";
      setError(message);
    } finally {
      setBusy(false);
    }
  }, [mode, armIdleLock]);

  useEffect(() => {
    if (pin.length !== 4 || busy || submittedPin.current === pin) return;
    submittedPin.current = pin;
    void submitPin(pin);
  }, [pin, busy, submitPin]);

  const tryPasskey = async () => {
    if (!supabase) return;
    setBusy(true); setError(""); setNote("");
    try {
      const { data: before, error: beforeError } = await supabase.auth.getSession();
      if (beforeError || !before.session) throw new Error("Your sign-in session has expired. Sign in again.");
      const previous = before.session;
      const { data, error: passkeyError } = await supabase.auth.signInWithPasskey();
      if (passkeyError) throw passkeyError;
      if (data.user?.id !== previous.user.id) {
        await supabase.auth.setSession({ access_token: previous.access_token, refresh_token: previous.refresh_token });
        throw new Error("That fingerprint/passkey belongs to a different account. Use the PIN for this account.");
      }
      setUnlocked(true);
      armIdleLock();
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "Fingerprint unlock is unavailable. Use your PIN.");
    } finally {
      setBusy(false);
    }
  };

  if (unlocked) return <>{children}</>;
  return (
    <div className="mx-auto flex min-h-[58vh] w-full max-w-lg items-start pt-6 pb-24">
      <Card className="w-full">
        <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-mist text-navy"><LockKeyhole className="size-7" /></div>
        <h2 className="mt-3 text-center font-display text-2xl text-navy">{title}</h2>
        <p className="mt-2 text-center text-sm text-muted">Enter the four-digit PIN for this protected desk. The Global Director uses the same Director Clinic PIN here and in the Director Management Centre. Each Lead Admin uses their own account PIN. This area locks automatically after two minutes without activity or when the app is put in the background.</p>
        {mode === "staff" ? (
          <button type="button" disabled={busy} onClick={() => void signInWithGoogle()}
            className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-line bg-white px-3 text-sm font-semibold text-navy disabled:opacity-50">
            <span className="font-bold text-lg">G</span> Sign in with Google
          </button>
        ) : null}
        <div className="mt-4 space-y-3">
          <div className="relative"><Field autoFocus type={showPin ? "text" : "password"} inputMode="numeric" autoComplete="off" autoCapitalize="off" spellCheck={false} enterKeyHint="done" maxLength={4} value={pin}
            onFocus={(event) => event.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" })}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))}
            placeholder="4-digit desk PIN" aria-label="4-digit desk PIN" className="scroll-mt-8 pr-12" /><button type="button" aria-label={showPin ? "Hide PIN" : "Show PIN"} onClick={() => setShowPin((value) => !value)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-muted"><span className="sr-only">{showPin ? "Hide PIN" : "Show PIN"}</span>{showPin ? <EyeOff className="size-5"/> : <Eye className="size-5"/>}</button></div>
          {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
          {note ? <p role="status" className="text-xs text-muted">{note}</p> : null}
          {busy ? <p role="status" className="text-center text-xs text-muted">Verifying PIN…</p> : null}
        </div>
        <button type="button" disabled={busy} onClick={() => void tryPasskey()}
          className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl border border-line px-3 text-sm font-semibold disabled:opacity-50">
          <Fingerprint className="size-5" /> Use fingerprint / device passkey
        </button>
        <p className="mt-2 text-center text-[11px] text-muted">Register your device first in Profile → Lead Desk PIN & Recovery. The fingerprint prompt is provided by Android; your four-digit PIN remains available as backup.</p>
      </Card>
    </div>
  );
}
