import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Btn, Card, Field } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";

const blank = () => Array.from({ length: 8 }, () => "");
const strongPin = (pin: string) => /^\d{4}$/.test(pin) && !/^(\d)\1{3}$/.test(pin) &&
  !["0123","1234","2345","3456","4567","5678","6789","9876","8765","7654","6543","5432","4321","3210"].includes(pin);

export function DirectorLeadDeskSecurity() {
  const me = useClinic((state) => state.me());
  const [hasPrivateCheck, setHasPrivateCheck] = useState(false);
  const [hasDeskPin, setHasDeskPin] = useState(false);
  const [answers, setAnswers] = useState<string[]>(blank);
  const [centrePin, setCentrePin] = useState("");
  const [currentDeskPin, setCurrentDeskPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [otp, setOtp] = useState("");
  const [otpRequested, setOtpRequested] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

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
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Security status could not be loaded.");
    }
  }, [invoke]);
  useEffect(() => { void refresh(); }, [refresh]);

  const validateNewPin = () => {
    if (!strongPin(newPin) || newPin !== confirmPin) throw new Error("Enter and confirm the same less-predictable four-digit PIN.");
  };

  const setup = async () => {
    setBusy(true); setError(""); setMessage("");
    try {
      validateNewPin();
      if (!/^\d{4}$/.test(centrePin)) throw new Error("Enter your current Director Centre PIN.");
      if (answers.some((answer) => answer.trim().length < 3 || answer.trim().length > 120)) throw new Error("Complete all eight private entries.");
      const result = await invoke("setup", { director_centre_pin: centrePin, new_pin: newPin, answers });
      setHasPrivateCheck(true); setHasDeskPin(true);
      setAnswers(blank()); setCentrePin(""); setNewPin(""); setConfirmPin("");
      setMessage(String(result.message || "Separate Lead Desk access is configured."));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Setup could not be completed."); }
    finally { setBusy(false); }
  };

  const changePin = async () => {
    setBusy(true); setError(""); setMessage("");
    try {
      validateNewPin();
      if (!/^\d{4}$/.test(currentDeskPin)) throw new Error("Enter your current Lead Desk PIN.");
      await invoke("change_pin", { current_pin: currentDeskPin, new_pin: newPin });
      setCurrentDeskPin(""); setNewPin(""); setConfirmPin("");
      setMessage("Lead Desk PIN changed. Your other PINs were not changed.");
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
      setMessage("A one-time code has been requested for the registered Director email. The private entries are also required.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Email verification could not be requested. Check email delivery settings."); }
    finally { setBusy(false); }
  };

  const recover = async () => {
    if (!supabase || !me?.email) { setError("The Director email is not available."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      validateNewPin();
      if (!/^\d{6}$/.test(otp)) throw new Error("Enter the six-digit email code.");
      if (answers.some((answer) => answer.trim().length < 3 || answer.trim().length > 120)) throw new Error("Complete all eight private entries.");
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
    <div className="mt-3 grid grid-cols-2 gap-2">
      {answers.map((answer, index) => <Field key={index} type="password" autoComplete="off" value={answer}
        onChange={(event) => setAnswers((current) => current.map((item, i) => i === index ? event.target.value : item))}
        aria-label={"Private entry " + (index + 1)} />)}
    </div>
  );

  return (
    <div className="space-y-3">
      <Card>
        <div className="flex items-center gap-2"><ShieldCheck className="size-5 text-clinic" /><h3 className="font-semibold">Separate Lead Desk access</h3></div>
        <p className="mt-2 text-sm text-muted">This PIN is separate from the Director Centre PIN. Only your signed-in Director account can manage it. The Lead Admin cannot reset it.</p>
        <p className="mt-2 text-xs text-muted">{hasDeskPin ? "A separate Lead Desk PIN is configured." : "The separate Lead Desk PIN has not been configured yet."}</p>
      </Card>
      {!hasPrivateCheck || !hasDeskPin ? (
        <Card>
          <p className="text-sm text-muted">Initial setup requires your current Director Centre PIN and all eight private entries. Entries are masked and stored only as one-way hashes.</p>
          <label className="mt-3 block text-sm font-semibold">Current Director Centre PIN
            <Field className="mt-1" type="password" inputMode="numeric" maxLength={4} autoComplete="off" value={centrePin} onChange={(event) => setCentrePin(event.target.value.replace(/\D/g, "").slice(0, 4))} />
          </label>
          {privateInputs}
          <p className="mt-2 text-xs text-muted">Enter the eight responses in the original order you established. Do not share them in chat or with staff.</p>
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
            <label className="mt-3 block text-sm font-semibold">Current Lead Desk PIN
              <Field className="mt-1" type="password" inputMode="numeric" maxLength={4} autoComplete="off" value={currentDeskPin} onChange={(event) => setCurrentDeskPin(event.target.value.replace(/\D/g, "").slice(0, 4))} />
            </label>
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
            <p className="mt-1 text-sm text-muted">Email verification alone cannot recover it. All eight private entries are also required. The Lead Admin has no recovery permission.</p>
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
