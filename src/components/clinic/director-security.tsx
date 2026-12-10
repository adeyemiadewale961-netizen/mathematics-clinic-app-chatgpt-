import { useCallback, useEffect, useState } from "react";
import { Fingerprint, ShieldCheck } from "lucide-react";
import { Btn, Card, Field } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";
import { useClinic } from "@/lib/clinic/store";
import { digestPin } from "@/lib/clinic/cloud";

const QUESTIONS = [
  ["first_school", "What was the name of your first school?"],
  ["childhood_nickname", "What was a childhood nickname only close people used?"],
  ["first_teacher", "What was the surname of an early teacher you remember?"],
  ["first_street", "What was the name of the first street you remember living on?"],
  ["first_pet", "What was the name of a pet you remember?"],
  ["first_book", "What was the title of a book you remember from childhood?"],
  ["first_job", "What was the kind of work in your first paid job?"],
] as const;
type QuestionKey = typeof QUESTIONS[number][0];
const labelFor = (key: string) => QUESTIONS.find(([id]) => id === key)?.[1] ?? key;

export function DirectorSecuritySettings() {
  const me = useClinic((state) => state.me());
  const [savedKeys, setSavedKeys] = useState<string[]>([]);
  const [setupRows, setSetupRows] = useState<Array<{ question_key: string; answer: string }>>([
    { question_key: "", answer: "" }, { question_key: "", answer: "" }, { question_key: "", answer: "" },
  ]);
  const [setupPin, setSetupPin] = useState("");
  const [recoveryAnswers, setRecoveryAnswers] = useState<Record<string, string>>({});
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const invoke = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    if (!supabase) throw new Error("Secure Supabase sign-in is not configured.");
    const { data, error: invokeError } = await supabase.functions.invoke("director-security", { body: { action, ...extra } });
    if (invokeError) {
      let message = invokeError.message;
      const context = (invokeError as { context?: Response }).context;
      if (context) {
        try {
          const payload = await context.clone().json();
          if (typeof payload?.error === "string") message = payload.error;
        } catch { /* Keep the original error message. */ }
      }
      throw new Error(message);
    }
    if (data?.error) throw new Error(String(data.error));
    return data;
  }, []);

  const refresh = useCallback(async () => {
    try {
      const result = await invoke("get_questions");
      setSavedKeys(Array.isArray(result.question_keys) ? result.question_keys : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Security questions could not be loaded.");
    }
  }, [invoke]);
  useEffect(() => { void refresh(); }, [refresh]);

  const saveQuestions = async () => {
    setBusy(true); setError(""); setMessage("");
    try {
      if (!/^\d{4}$/.test(setupPin)) throw new Error("Enter your current four-digit PIN.");
      const keys = setupRows.map((row) => row.question_key);
      if (new Set(keys).size !== 3 || keys.some((key) => !key)) throw new Error("Choose three different security questions.");
      if (setupRows.some((row) => row.answer.trim().length < 3)) throw new Error("Each answer must contain at least three characters.");
      const result = await invoke("save_questions", {
        current_pin: setupPin,
        answers: setupRows.map((row) => ({ question_key: row.question_key, answer: row.answer })),
      });
      setMessage(String(result.message ?? "Security questions saved."));
      setSetupPin("");
      setSetupRows([{ question_key: "", answer: "" }, { question_key: "", answer: "" }, { question_key: "", answer: "" }]);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Security questions could not be saved.");
    } finally { setBusy(false); }
  };

  const submitRecovery = async (action: "reset_pin" | "password_reset_email") => {
    setBusy(true); setError(""); setMessage("");
    try {
      if (!me?.email) throw new Error("The Director email is not available on this account.");
      const answers = savedKeys.map((question_key) => ({ question_key, answer: recoveryAnswers[question_key] ?? "" }));
      if (answers.length !== 3 || answers.some((item) => item.answer.trim().length < 3)) {
        throw new Error("Answer all three saved security questions.");
      }
      if (action === "reset_pin" && (!/^\d{4}$/.test(newPin) || newPin !== confirmPin)) {
        throw new Error("Enter and confirm the same new four-digit PIN.");
      }
      const result = await invoke(action, {
        email: me.email,
        answers,
        ...(action === "reset_pin" ? { new_pin: newPin } : {}),
      });
      setMessage(String(result.message ?? "Recovery request completed."));
      if (action === "reset_pin") {
        const pinHash = await digestPin(newPin);
        useClinic.setState((state) => ({ people: state.people.map((person) => person.id === me.id ? { ...person, pinHash } : person) }));
      }
      setRecoveryAnswers({});
      setNewPin(""); setConfirmPin("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The recovery request could not be completed.");
    } finally { setBusy(false); }
  };

  const registerPasskey = async () => {
    if (!supabase) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const { data, error: passkeyError } = await supabase.auth.registerPasskey();
      if (passkeyError) throw passkeyError;
      setMessage("Your device passkey has been registered. Use fingerprint / device passkey at the Director lock screen.");
      if (data?.friendly_name) setMessage("Passkey registered: " + data.friendly_name + ". You can now use fingerprint / device passkey at the Director lock screen.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Passkey registration is unavailable. Use your PIN.");
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <Card>
        <div className="flex items-center gap-2"><ShieldCheck className="size-5 text-clinic" /><h3 className="font-semibold">Director security and recovery</h3></div>
        <p className="mt-2 text-sm text-muted">Set three private recovery questions. Supabase stores bcrypt hashes of your answers, not the answers themselves. Never use answers that are easy to find on social media.</p>
      </Card>
      <Card>
        <h3 className="font-semibold">Set or replace security questions</h3>
        <Field className="mt-3" type="password" inputMode="numeric" maxLength={4} value={setupPin}
          onChange={(event) => setSetupPin(event.target.value.replace(/\D/g, "").slice(0, 4))}
          placeholder="Current four-digit PIN" aria-label="Current four-digit PIN" />
        {setupRows.map((row, index) => (
          <div key={index} className="mt-3 rounded-xl border border-line p-3">
            <label className="block text-xs font-semibold">Question {index + 1}
              <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm"
                value={row.question_key} onChange={(event) => setSetupRows((current) => current.map((item, i) => i === index ? { ...item, question_key: event.target.value as QuestionKey } : item))}>
                <option value="">Choose a question</option>
                {QUESTIONS.filter(([key]) => key === row.question_key || !setupRows.some((item, i) => i !== index && item.question_key === key)).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <Field className="mt-2" type="password" autoComplete="off" value={row.answer}
              onChange={(event) => setSetupRows((current) => current.map((item, i) => i === index ? { ...item, answer: event.target.value } : item))}
              placeholder="Private answer" aria-label={"Answer to security question " + (index + 1)} />
          </div>
        ))}
        <Btn className="mt-3 w-full" disabled={busy} onClick={() => void saveQuestions()}>{busy ? "Saving…" : savedKeys.length ? "Update security questions" : "Save security questions"}</Btn>
      </Card>
      {savedKeys.length === 3 ? (
        <Card>
          <h3 className="font-semibold">Recover Director PIN or password</h3>
          <p className="mt-1 text-xs text-muted">Answer the same three questions exactly as you saved them. Recovery attempts are rate-limited.</p>
          {savedKeys.map((key) => (
            <label key={key} className="mt-3 block text-sm font-semibold">{labelFor(key)}
              <Field className="mt-1" type="password" autoComplete="off" value={recoveryAnswers[key] ?? ""}
                onChange={(event) => setRecoveryAnswers((current) => ({ ...current, [key]: event.target.value }))}
                placeholder="Your saved answer" />
            </label>
          ))}
          <div className="mt-3 rounded-xl border border-line p-3">
            <p className="text-sm font-semibold">Reset the four-digit Clinic PIN</p>
            <Field className="mt-2" type="password" inputMode="numeric" maxLength={4} value={newPin}
              onChange={(event) => setNewPin(event.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="New four-digit PIN" aria-label="New four-digit PIN" />
            <Field className="mt-2" type="password" inputMode="numeric" maxLength={4} value={confirmPin}
              onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="Confirm new PIN" aria-label="Confirm new PIN" />
            <Btn className="mt-2 w-full" disabled={busy} onClick={() => void submitRecovery("reset_pin")}>Verify answers and reset PIN</Btn>
          </div>
          <div className="mt-3 rounded-xl border border-line p-3">
            <p className="text-sm font-semibold">Reset the Director email password</p>
            <p className="mt-1 text-xs text-muted">After your answers are verified, Supabase sends the password-reset link to the registered Director email.</p>
            <Btn className="mt-2 w-full" tone="ghost" disabled={busy} onClick={() => void submitRecovery("password_reset_email")}>Verify answers and send password link</Btn>
          </div>
        </Card>
      ) : (
        <Card><p className="text-sm text-muted">Save your three security questions first. PIN and password recovery will appear here afterward.</p></Card>
      )}
      <Card>
        <div className="flex items-center gap-2"><Fingerprint className="size-5" /><h3 className="font-semibold">Fingerprint / device passkey</h3></div>
        <p className="mt-1 text-sm text-muted">Register a passkey on this device. Android may use the fingerprint sensor, screen lock or device credential. This requires passkey authentication to be enabled in Supabase for the app's final HTTPS domain.</p>
        <Btn className="mt-3 w-full" tone="ghost" disabled={busy} onClick={() => void registerPasskey()}>Register this device</Btn>
      </Card>
      {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
      {message ? <p role="status" className="rounded-xl border border-line p-3 text-sm">{message}</p> : null}
    </div>
  );
}
