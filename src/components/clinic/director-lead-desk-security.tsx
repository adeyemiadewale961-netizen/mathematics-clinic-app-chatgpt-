import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Btn, Card, Field } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";

const QUESTIONS = ["FTH", "MTH", "WF", "FB", "CHCH", "FSCH", "SSC", "SMTH"] as const;
const blank = () => Array.from({ length: 8 }, () => "");
const strongPin = (pin: string) => /^\d{4}$/.test(pin) && !/^(\d)\1{3}$/.test(pin) &&
  !["0123","1234","2345","3456","4567","5678","6789","9876","8765","7654","6543","5432","4321","3210"].includes(pin);

export function DirectorLeadDeskSecurity() {
  const me = useClinic((state) => state.me());
  const [unlocked, setUnlocked] = useState(false);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [reauthCode, setReauthCode] = useState("");
  const [reauthRequested, setReauthRequested] = useState(false);
  const [hasPrivateCheck, setHasPrivateCheck] = useState(false);
  const [hasDeskPin, setHasDeskPin] = useState(false);
  const [answers, setAnswers] = useState<string[]>(blank);
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [otp, setOtp] = useState("");
  const [otpRequested, setOtpRequested] = useState(false);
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
      setHasPrivateCheck(status.has_private_check === true);
      setHasDeskPin(status.has_lead_desk_pin === true);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Security status could not be loaded.");
    }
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

  const sendReauthenticationCode = async () => {
    if (!supabase || !me?.email) { setError("The Director email is unavailable."); return; }
    setUnlockBusy(true); setError(""); setMessage("");
    try {
      const { error: reauthError } = await supabase.auth.reauthenticate();
      if (reauthError) throw reauthError;
      setReauthRequested(true);
      setMessage("A secure verification code has been sent to your registered Director email.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Email verification could not be requested.");
    } finally { setUnlockBusy(false); }
  };

  const verifyReauthenticationCode = async () => {
    if (!supabase || !me?.email) { setError("The Director email is unavailable."); return; }
    if (!/^\\d{6}$/.test(reauthCode)) { setError("Enter the six-digit verification code."); return; }
    setUnlockBusy(true); setError(""); setMessage("");
    try {
      const { data: before, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !before.session) throw new Error("Your Director session has expired. Sign in again.");
      const expectedUserId = before.session.user.id;
      const { data, error: verifyError } = await supabase.auth.verifyOtp({
        email: me.email, token: reauthCode, type: "reauthentication",
      });
      if (verifyError || !data.user) throw new Error("The verification code is invalid or expired. Request a new code.");
      if (data.user.id !== expectedUserId) throw new Error("The code verified a different account. Sign in as the Director.");
      setReauthCode("");
      setUnlocked(true);
      setMessage("Director account verified. You can now set up your separate Lead Desk PIN and recovery answers.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Director verification failed.");
    } finally { setUnlockBusy(false); }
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
      if (answers.some((answer) => answer.trim().length < 3 || answer.trim().length > 120)) throw new Error("Complete all eight labelled security answers.");
      const result = await invoke("setup", { new_pin: newPin, answers });
      setHasPrivateCheck(true); setHasDeskPin(true);
      setAnswers(blank()); setNewPin(""); setConfirmPin("");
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

  const sendOtp = async () => {
    if (!supabase || !me?.email) { setError("The Director email is not available."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const { error: otpError } = await supabase.auth.signInWithOtp({ email: me.email, options: { shouldCreateUser: false } });
      if (otpError) throw otpError;
      setOtpRequested(true);
      setMessage("A one-time code has been requested for the registered Director email. All eight private answers are also required.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Email verification could not be requested. Check email delivery settings."); }
    finally { setBusy(false); }
  };

  const recover = async () => {
    if (!supabase || !me?.email) { setError("The Director email is not available."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      validateNewPin();
      if (!/^\d{6}$/.test(otp)) throw new Error("Enter the six-digit email code.");
      if (answers.some((answer) => answer.trim().length < 3 || answer.trim().length > 120)) throw new Error("Complete all eight labelled security answers.");
      const { error: verifyError } = await supabase.auth.verifyOtp({ email: me.email, token: otp, type: "email" });
      if (verifyError) throw new Error("The email code is invalid or expired. Request a new code.");
      await invoke("recover_pin", { answers, new_pin: newPin });
      setOtp(""); setOtpRequested(false); setAnswers(blank()); setNewPin(""); setConfirmPin("");
      setMessage("Lead Desk PIN recovered. The Director Centre PIN and other accounts were not changed.");
      await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "PIN recovery could not be completed."); }
    finally { setBusy(false); }
  };

  if (!me || me.id !== "MCA01") return null;

  const privateInputs = (
    <div className="mt-3 space-y-3">
      {QUESTIONS.map((question, index) => (
        <label key={question} className="block text-sm font-semibold">
          <span>{index + 1}. {question}</span>
          <Field className="mt-1" type="password" autoComplete="off" value={answers[index]}
            onChange={(event) => setAnswers((current) => current.map((item, i) => i === index ? event.target.value : item))}
            aria-label={"Answer " + (index + 1)} placeholder="Enter your answer" />
        </label>
      ))}
    </div>
  );

  if (!unlocked) return (
    <Card>
      <div className="flex items-center gap-2"><ShieldCheck className="size-5 text-clinic" /><h3 className="font-semibold">Verify your Director account</h3></div>
      <p className="mt-2 text-sm text-muted">Your Director account uses Google sign-in. We will verify that same account with a one-time code sent to your registered email. This does not change your ordinary Clinic PIN or Director Management Centre password.</p>
      {reauthRequested ? (
        <>
          <label className="mt-3 block text-sm font-semibold">Six-digit email verification code
            <Field className="mt-1" type="password" inputMode="numeric" maxLength={6} autoComplete="one-time-code" value={reauthCode} onChange={(event) => setReauthCode(event.target.value.replace(/\\D/g, "").slice(0, 6))} />
          </label>
          <Btn className="mt-3 w-full" disabled={unlockBusy || reauthCode.length !== 6} onClick={() => void verifyReauthenticationCode()}>{unlockBusy ? "Verifying…" : "Verify email code and continue"}</Btn>
          <Btn className="mt-2 w-full" tone="ghost" disabled={unlockBusy} onClick={() => void sendReauthenticationCode()}>Send another code</Btn>
        </>
      ) : (
        <Btn className="mt-3 w-full" disabled={unlockBusy} onClick={() => void sendReauthenticationCode()}>{unlockBusy ? "Requesting code…" : "Send secure verification code"}</Btn>
      )}
      {error ? <p role="alert" className="mt-3 text-sm text-miss">{error}</p> : null}
      {message ? <p role="status" className="mt-3 text-sm text-muted">{message}</p> : null}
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
        <p className="mt-2 text-sm text-muted">Only your verified Director account can manage this credential. Lead Admins cannot reset or change your personal Lead Desk PIN. Your normal Director login password is required to enter these controls. Complete setup promptly after verification.</p>
        <p className="mt-2 text-xs text-muted">{hasDeskPin ? "A separate Lead Desk PIN is configured." : "The separate Lead Desk PIN has not been configured yet."}</p>
      </Card>
      {!hasPrivateCheck || !hasDeskPin ? (
        <Card>
          <p className="text-sm text-muted">Create the separate four-digit PIN used only for the Lead Desk. Complete all eight private recovery answers as well. Answers are saved as one-way hashes and cannot be viewed later.</p>
          {privateInputs}
          <label className="mt-3 block text-sm font-semibold">New Lead Desk PIN
            <Field className="mt-1" type="password" inputMode="numeric" maxLength={4} autoComplete="new-password" value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, "").slice(0, 4))} />
          </label>
          <label className="mt-3 block text-sm font-semibold">Confirm Lead Desk PIN
            <Field className="mt-1" type="password" inputMode="numeric" maxLength={4} autoComplete="new-password" value={confirmPin} onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 4))} />
          </label>
          <Btn className="mt-3 w-full" disabled={busy} onClick={() => void setup()}>{busy ? "Securing…" : "Set up separate Lead Desk access"}</Btn>
        </Card>
      ) : (
        <>
          <Card>
            <p className="font-semibold">Change Lead Desk PIN</p>
            <p className="mt-1 text-xs text-muted">Your login password has already been verified for this session. You do not need to remember the old Lead Desk PIN to set a new one.</p>
            <label className="mt-3 block text-sm font-semibold">New PIN
              <Field className="mt-1" type="password" inputMode="numeric" maxLength={4} autoComplete="new-password" value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, "").slice(0, 4))} />
            </label>
            <label className="mt-3 block text-sm font-semibold">Confirm new PIN
              <Field className="mt-1" type="password" inputMode="numeric" maxLength={4} autoComplete="new-password" value={confirmPin} onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 4))} />
            </label>
            <Btn className="mt-3 w-full" disabled={busy} onClick={() => void changePin()}>{busy ? "Changing…" : "Change Lead Desk PIN"}</Btn>
          </Card>
          <Card>
            <p className="font-semibold">Forgot the Lead Desk PIN?</p>
            <p className="mt-1 text-sm text-muted">Recovery requires a fresh email one-time code and all eight private answers.</p>
            <Btn className="mt-3 w-full" tone="ghost" disabled={busy} onClick={() => void sendOtp()}>{busy ? "Please wait…" : "Send email verification code"}</Btn>
            {otpRequested ? <>
              <label className="mt-3 block text-sm font-semibold">Six-digit email code
                <Field className="mt-1" type="password" inputMode="numeric" maxLength={6} autoComplete="one-time-code" value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))} />
              </label>
              {privateInputs}
              <label className="mt-3 block text-sm font-semibold">New Lead Desk PIN
                <Field className="mt-1" type="password" inputMode="numeric" maxLength={4} autoComplete="new-password" value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, "").slice(0, 4))} />
              </label>
              <label className="mt-3 block text-sm font-semibold">Confirm new PIN
                <Field className="mt-1" type="password" inputMode="numeric" maxLength={4} autoComplete="new-password" value={confirmPin} onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 4))} />
              </label>
              <Btn className="mt-3 w-full" disabled={busy} onClick={() => void recover()}>{busy ? "Verifying…" : "Verify both factors and recover PIN"}</Btn>
            </> : null}
          </Card>
        </>
      )}
      {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
      {message ? <p role="status" className="rounded-xl border border-line p-3 text-sm">{message}</p> : null}
    </div>
  );
}
