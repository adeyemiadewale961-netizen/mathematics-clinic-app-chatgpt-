import { useCallback, useEffect, useState } from "react";
import { Eye, EyeOff, ShieldCheck } from "lucide-react";
import { Btn, Card, Field } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";

const strongPin = (pin: string) => /^\d{4}$/.test(pin) && !/^(\d)\1{3}$/.test(pin) &&
  !["0123","1234","2345","3456","4567","5678","6789","9876","8765","7654","6543","5432","4321","3210"].includes(pin);

export function DirectorLeadDeskSecurity() {
  const me = useClinic((state) => state.me());
  const [unlocked, setUnlocked] = useState(false);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [hasDeskPin, setHasDeskPin] = useState(false);
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [showNewPin, setShowNewPin] = useState(false);
  const [showConfirmPin, setShowConfirmPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyMessage, setPasskeyMessage] = useState("");
  const [nativePasskeyStatus, setNativePasskeyStatus] = useState("Checking AppMint fingerprint support…");
  const [nativePasskeyOrigin, setNativePasskeyOrigin] = useState("");
  const [assetLinksJson, setAssetLinksJson] = useState("");

  const invoke = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    if (!supabase) throw new Error("Secure sign-in is not configured.");
    const { data, error: invokeError } = await supabase.functions.invoke("director-lead-desk-security", { body: { action, ...extra } });
    if (invokeError || data?.error) {
      let detail = typeof data?.error === "string" ? data.error : invokeError?.message;
      const context = (invokeError as unknown as { context?: Response } | null)?.context;
      if (context) {
        try { const payload = await context.clone().json(); if (typeof payload?.error === "string") detail = payload.error; } catch { /* retain provider error */ }
      }
      throw new Error(detail || "The security request could not be completed.");
    }
    return data;
  }, []);

  const refresh = useCallback(async () => {
    try {
      const status = await invoke("status");
      setHasDeskPin(status.has_lead_desk_pin === true);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Security status could not be loaded.");
    }
  }, [invoke]);
  useEffect(() => {
    let live = true;
    void invoke("status").then((status) => {
      if (!live) return;
      setHasDeskPin(status.has_lead_desk_pin === true);
      setUnlocked(true);
      setError("");
    }).catch(() => {
      // A stale session remains locked until the Director completes fresh Google verification.
    });
    return () => { live = false; };
  }, [invoke]);

  useEffect(() => { if (unlocked) void refresh(); }, [unlocked, refresh]);

  useEffect(() => {
    if (!unlocked) return;
    try {
      const bridge = (window as unknown as {
        AppMint?: { passkey?: { isAvailable?: () => boolean; origin?: () => string; assetLinks?: () => unknown } };
      }).AppMint?.passkey;
      if (!bridge) {
        setNativePasskeyStatus("AppMint native passkey bridge was not detected. Open this screen in the installed AppMint app.");
        return;
      }
      const available = bridge.isAvailable?.() === true;
      setNativePasskeyStatus(available ? "AppMint native fingerprint/passkey service is available on this device." : "AppMint detected, but native passkeys are unavailable on this device.");
      setNativePasskeyOrigin(bridge.origin?.() || "");
      const links = bridge.assetLinks?.();
      setAssetLinksJson(links ? JSON.stringify(links, null, 2) : "");
    } catch {
      setNativePasskeyStatus("AppMint fingerprint support could not be checked.");
    }
  }, [unlocked]);

  const reauthenticateWithGoogle = async () => {
    if (!supabase) { setError("Secure sign-in is not configured."); return; }
    setUnlockBusy(true); setError(""); setMessage("");
    try {
      const redirectTo =
        import.meta.env.VITE_SUPABASE_AUTH_REDIRECT_URL?.trim() ||
        new URL(import.meta.env.BASE_URL, window.location.href).toString();
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo, queryParams: { prompt: "select_account" } },
      });
      if (oauthError) throw oauthError;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Google verification could not be started.");
      setUnlockBusy(false);
    }
  };

  const registerDevicePasskey = async () => {
    if (!supabase) { setPasskeyMessage("Secure sign-in is not configured."); return; }
    setPasskeyBusy(true);
    setPasskeyMessage("");
    try {
      if (!window.isSecureContext || !("credentials" in navigator) || !("PublicKeyCredential" in window)) {
        throw new Error("This app environment does not support secure device passkeys. Open Mathematics Clinic in Chrome or continue with your Lead Desk PIN.");
      }
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session) throw new Error("Your Director session has expired. Sign in again.");
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || userData.user?.id !== sessionData.session.user.id) throw new Error("The Director account could not be verified.");
      const { error: registrationError } = await supabase.auth.registerPasskey();
      if (registrationError) throw registrationError;
      setPasskeyMessage("This device passkey is registered. Return to Lead Desk and choose “Use fingerprint / device passkey” to unlock it.");
    } catch (cause) {
      setPasskeyMessage(cause instanceof Error ? cause.message : "Device fingerprint registration could not be completed.");
    } finally {
      setPasskeyBusy(false);
    }
  };

  const validateNewPin = () => {
    if (!strongPin(newPin) || newPin !== confirmPin) throw new Error("Enter and confirm the same less-predictable four-digit PIN.");
  };

  const setup = async () => {
    setBusy(true); setError(""); setMessage("");
    try {
      validateNewPin();
      const result = await invoke("setup", { new_pin: newPin });
      setHasDeskPin(true);
      setNewPin(""); setConfirmPin("");
      setMessage(String(result.message || "Separate Lead Desk access is configured."));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Setup could not be completed."); }
    finally { setBusy(false); }
  };

  const changePin = async () => {
    setBusy(true); setError(""); setMessage("");
    try {
      validateNewPin();
      await invoke("change_pin", { new_pin: newPin });
      setNewPin(""); setConfirmPin("");
      setMessage("Lead Desk PIN changed. Your login password, Director Centre PIN and other account PINs were not changed.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The PIN could not be changed."); }
    finally { setBusy(false); }
  };

  const recover = async () => {
    setBusy(true); setError(""); setMessage("");
    try {
      validateNewPin();
      await invoke("recover_pin", { new_pin: newPin });
      setNewPin(""); setConfirmPin("");
      setMessage("Lead Desk PIN recovered after Google account verification. The Director Centre PIN and other accounts were not changed.");
      await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "PIN recovery could not be completed."); }
    finally { setBusy(false); }
  };

  if (!me || me.id !== "MCA01") return null;



  if (!unlocked) return (
    <Card>
      <div className="flex items-center gap-2"><ShieldCheck className="size-5 text-clinic" /><h3 className="font-semibold">Verify your Director account</h3></div>
      <p className="mt-2 text-sm text-muted">Sign in with the Director Google account to create or manage your separate Lead Desk PIN. This is separate from Director Management Centre security.</p>
      {error ? <p role="alert" className="mt-3 text-sm text-miss">{error}</p> : null}
      <Btn className="mt-3 w-full" disabled={unlockBusy} onClick={() => void reauthenticateWithGoogle()}>{unlockBusy ? "Opening Google…" : "Sign in with Google"}</Btn>
    </Card>
  );

  return (
    <div className="space-y-3">
      <Card>
        <div className="flex items-center gap-2"><ShieldCheck className="size-5 text-clinic" /><h3 className="font-semibold">Android fingerprint connection</h3></div>
        <p className="mt-2 text-sm text-muted">{nativePasskeyStatus}</p>
        {nativePasskeyOrigin ? <p className="mt-2 break-all text-xs text-muted">App origin: {nativePasskeyOrigin}</p> : null}
        {assetLinksJson ? <>
          <Btn className="mt-3 w-full" tone="ghost" onClick={() => { if (!navigator.clipboard?.writeText) { setPasskeyMessage("Copy is unavailable; the JSON is shown below for manual copying."); return; } void navigator.clipboard.writeText(assetLinksJson).then(() => setPasskeyMessage("Android app association JSON copied.")).catch(() => setPasskeyMessage("Copy is unavailable; the JSON is shown below for manual copying.")); }}>Copy Android app association JSON</Btn>
          <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-mist p-2 text-[10px]">{assetLinksJson}</pre>
        </> : null}
      </Card>
      <Card>
        <div className="flex items-center gap-2"><ShieldCheck className="size-5 text-clinic" /><h3 className="font-semibold">Fingerprint access</h3></div>
        <p className="mt-2 text-sm text-muted">Register this Android device with its secure biometric/passkey prompt. After registration, use the fingerprint option on the Lead Desk lock screen. Your existing PIN remains available as backup.</p>
        <Btn className="mt-3 w-full" disabled={passkeyBusy} onClick={() => void registerDevicePasskey()}>{passkeyBusy ? "Waiting for device authentication…" : "Register fingerprint on this device"}</Btn>
        {passkeyMessage ? <p role="status" className="mt-2 text-sm text-muted">{passkeyMessage}</p> : null}
      </Card>
      <Card>
        <div className="flex items-center gap-2"><ShieldCheck className="size-5 text-clinic" /><h3 className="font-semibold">Separate Lead Desk PIN</h3></div>
        <p className="mt-2 text-sm text-muted">Only your verified Director account can manage this credential. Lead Admins cannot reset or change your personal Lead Desk PIN. Fresh verification with your Director Google account is required to enter these controls. Complete setup promptly after verification.</p>
        <p className="mt-2 text-xs text-muted">{hasDeskPin ? "A separate Lead Desk PIN is configured." : "The separate Lead Desk PIN has not been configured yet."}</p>
      </Card>
      {!hasDeskPin ? (
        <Card>
          <p className="text-sm text-muted">Create the separate four-digit PIN used only for the Lead Desk. Director Management Centre recovery questions are managed separately inside the Director Management Centre.</p>
          <label className="mt-3 block text-sm font-semibold">New Lead Desk PIN
            <div className="relative mt-1"><Field className="pr-12" type={showNewPin ? "text" : "password"} inputMode="numeric" maxLength={4} autoComplete="new-password" value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, "").slice(0, 4))} /><button type="button" aria-label={showNewPin ? "Hide PIN" : "Show PIN"} onClick={() => setShowNewPin((value) => !value)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-muted"><span className="sr-only">{showNewPin ? "Hide PIN" : "Show PIN"}</span>{showNewPin ? <EyeOff className="size-5"/> : <Eye className="size-5"/>}</button></div>
          </label>
          <label className="mt-3 block text-sm font-semibold">Confirm Lead Desk PIN
            <div className="relative mt-1"><Field className="pr-12" type={showConfirmPin ? "text" : "password"} inputMode="numeric" maxLength={4} autoComplete="new-password" value={confirmPin} onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 4))} /><button type="button" aria-label={showConfirmPin ? "Hide confirmation PIN" : "Show confirmation PIN"} onClick={() => setShowConfirmPin((value) => !value)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-muted"><span className="sr-only">{showConfirmPin ? "Hide PIN" : "Show PIN"}</span>{showConfirmPin ? <EyeOff className="size-5"/> : <Eye className="size-5"/>}</button></div>
          </label>
          <Btn className="mt-3 w-full" disabled={busy} onClick={() => void setup()}>{busy ? "Securing…" : "Set up separate Lead Desk access"}</Btn>
        </Card>
      ) : (
        <>
          <Card>
            <p className="font-semibold">Change Lead Desk PIN</p>
            <p className="mt-1 text-xs text-muted">Your login password has already been verified for this session. You do not need to remember the old Lead Desk PIN to set a new one.</p>
            <label className="mt-3 block text-sm font-semibold">New PIN
              <div className="relative mt-1"><Field className="pr-12" type={showNewPin ? "text" : "password"} inputMode="numeric" maxLength={4} autoComplete="new-password" value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, "").slice(0, 4))} /><button type="button" aria-label={showNewPin ? "Hide PIN" : "Show PIN"} onClick={() => setShowNewPin((value) => !value)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-muted"><span className="sr-only">{showNewPin ? "Hide PIN" : "Show PIN"}</span>{showNewPin ? <EyeOff className="size-5"/> : <Eye className="size-5"/>}</button></div>
            </label>
            <label className="mt-3 block text-sm font-semibold">Confirm new PIN
              <div className="relative mt-1"><Field className="pr-12" type={showConfirmPin ? "text" : "password"} inputMode="numeric" maxLength={4} autoComplete="new-password" value={confirmPin} onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 4))} /><button type="button" aria-label={showConfirmPin ? "Hide confirmation PIN" : "Show confirmation PIN"} onClick={() => setShowConfirmPin((value) => !value)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-muted"><span className="sr-only">{showConfirmPin ? "Hide PIN" : "Show PIN"}</span>{showConfirmPin ? <EyeOff className="size-5"/> : <Eye className="size-5"/>}</button></div>
            </label>
            <Btn className="mt-3 w-full" disabled={busy} onClick={() => void changePin()}>{busy ? "Changing…" : "Change Lead Desk PIN"}</Btn>
          </Card>
          <Card>
            <p className="font-semibold">Forgot the Lead Desk PIN?</p>
            <p className="mt-1 text-sm text-muted">Verify through Google, choose the Director Google account, then create a new Lead Desk PIN. This recovery does not use Director Management Centre questions.</p>
            <Btn className="mt-3 w-full" tone="ghost" disabled={unlockBusy} onClick={() => void reauthenticateWithGoogle()}>{unlockBusy ? "Opening Google…" : "Verify Director Google account"}</Btn>
            <label className="mt-3 block text-sm font-semibold">New Lead Desk PIN
              <div className="relative mt-1"><Field className="pr-12" type={showNewPin ? "text" : "password"} inputMode="numeric" maxLength={4} autoComplete="new-password" value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, "").slice(0, 4))} /><button type="button" aria-label={showNewPin ? "Hide PIN" : "Show PIN"} onClick={() => setShowNewPin((value) => !value)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-muted"><span className="sr-only">{showNewPin ? "Hide PIN" : "Show PIN"}</span>{showNewPin ? <EyeOff className="size-5"/> : <Eye className="size-5"/>}</button></div>
            </label>
            <label className="mt-3 block text-sm font-semibold">Confirm new PIN
              <div className="relative mt-1"><Field className="pr-12" type={showConfirmPin ? "text" : "password"} inputMode="numeric" maxLength={4} autoComplete="new-password" value={confirmPin} onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 4))} /><button type="button" aria-label={showConfirmPin ? "Hide confirmation PIN" : "Show confirmation PIN"} onClick={() => setShowConfirmPin((value) => !value)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-muted"><span className="sr-only">{showConfirmPin ? "Hide PIN" : "Show PIN"}</span>{showConfirmPin ? <EyeOff className="size-5"/> : <Eye className="size-5"/>}</button></div>
            </label>
            <Btn className="mt-3 w-full" disabled={busy} onClick={() => void recover()}>{busy ? "Verifying…" : "Recover Lead Desk PIN"}</Btn>
          </Card>
        </>
      )}
      {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
      {message ? <p role="status" className="rounded-xl border border-line p-3 text-sm">{message}</p> : null}
    </div>
  );
}
