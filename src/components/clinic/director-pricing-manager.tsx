import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw, Save, ShieldCheck, Coins } from "lucide-react";
import { Btn, Card, Field } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";

type Currency = { currency_code: string; currency_name: string; minor_unit: number; enabled: boolean; provider_supported: boolean; provider_notes: string | null };
type Service = { service_key: string; display_name: string; description: string; billing_unit: string; active: boolean };
type Price = { id: string; service_key: string; currency_code: string; country_code: string | null; amount_minor: number; active: boolean; created_at: string };\ntype PriceSuggestion = { id: string; service_key: string; currency_code: string; country_code: string | null; suggested_amount_minor: number; base_amount_minor: number; rate_per_ngn: number; rate_as_of: string; rounding_method: string; status: string };
type DemoTeacher = { user_id: string; clinic_id: string; display_name: string; reference_id: string; demo_assignment_status: string; approved_teaching_level: number };
type TeacherDocument = { id: string; user_id: string; document_type: string; storage_path: string; original_filename: string; review_status: string; full_name: string; clinic_id: string };
type PendingTeacherApplication = { user_id: string; clinic_id: string; full_name: string; qualification: string; subjects: string[]; highest_degree: string; course_of_study: string; teacher_type: string; state_of_residence: string; years_experience: number; strength_topics: string[]; weak_topics: string[]; requested_teaching_level: number; reference_id: string; cv_document_path: string | null; supporting_document_paths: string[]; application_checklist?: { gear_checklist?: Record<string, boolean> } };
type UnassignedTeacher = { user_id: string; clinic_id: string; full_name: string; qualification: string; subjects: string[]; highest_degree: string; course_of_study: string };
type LevelRequest = { id: string; teacher_user_id: string; teacher_name: string; current_level: number; requested_level: number; reason: string; created_at: string };
type Audit = { id: number; action: string; service_key: string | null; currency_code: string | null; country_code: string | null; old_amount_minor: number | null; new_amount_minor: number | null; created_at: string };

const formatAmount = (amount: number, currency: string, digits: number) => new Intl.NumberFormat(undefined, {
  style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits,
}).format(amount / Math.pow(10, digits));

export function DirectorPricingManager() {
  const [currencies, setCurrencies] = useState<Currency[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [prices, setPrices] = useState<Price[]>([]);\n  const [suggestions, setSuggestions] = useState<PriceSuggestion[]>([]);
  const [tutorialsEnabled, setTutorialsEnabled] = useState(false);
  const [livekitReady, setLivekitReady] = useState(false);
  const [isGlobalDirector, setIsGlobalDirector] = useState(false);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [levelRequests, setLevelRequests] = useState<LevelRequest[]>([]);
  const [unassignedTeachers, setUnassignedTeachers] = useState<UnassignedTeacher[]>([]);
  const [pendingApplications, setPendingApplications] = useState<PendingTeacherApplication[]>([]);
  const [teacherDocuments, setTeacherDocuments] = useState<TeacherDocument[]>([]);
  const [demoTeachers, setDemoTeachers] = useState<DemoTeacher[]>([]);
  const [demoTeacherId, setDemoTeacherId] = useState("");
  const [demoYoutube, setDemoYoutube] = useState("");
  const [demoFolderUrl, setDemoFolderUrl] = useState("");
  const [applicationLevels, setApplicationLevels] = useState<Record<string,string>>({});
  const [levelAssignments, setLevelAssignments] = useState<Record<string,string>>({});
  const [delegateUserId, setDelegateUserId] = useState("");
  const [delegateCountries, setDelegateCountries] = useState("NG");
  const [delegateGlobal, setDelegateGlobal] = useState(false);
  const [currencyToEnable, setCurrencyToEnable] = useState("USD");
  const [providerNotes, setProviderNotes] = useState("");
  const [providerConfirmed, setProviderConfirmed] = useState(false);
  const [serviceKey, setServiceKey] = useState("teacher_tutorial_60m");
  const [currencyCode, setCurrencyCode] = useState("NGN");
  const [countryCode, setCountryCode] = useState("NG");
  const [amount, setAmount] = useState("1000");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const currency = currencies.find((item) => item.currency_code === currencyCode);
  const digits = currency?.minor_unit ?? 2;

  const invoke = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    if (!supabase) throw new Error("Secure Mathematics Clinic connection is unavailable.");
    const { data, error } = await supabase.functions.invoke("clinic-pricing", { body: { action, ...extra } });
    if (error || !data?.ok) throw new Error(data?.error || "Pricing request failed.");
    return data;
  }, []);

  const refresh = useCallback(async () => {
    const data = await invoke("catalog");
    setCurrencies(data.currencies ?? []);
    setServices(data.services ?? []);
    setPrices(data.prices ?? []);
    setTutorialsEnabled(Boolean(data.tutorials_enabled));
    setLivekitReady(Boolean(data.livekit_ready));
    setIsGlobalDirector(Boolean(data.is_global_director));
    if (data.is_global_director) {
      const [history, levels, unassigned, applications, docs, demos] = await Promise.all([invoke("audit"), invoke("level_requests"), invoke("unassigned_teacher_levels"), invoke("pending_teacher_applications"), invoke("teacher_documents"), invoke("approved_teachers_for_demo")]);
      setAudit(history.audit ?? []);
      setLevelRequests(levels.requests ?? []);
      setUnassignedTeachers(unassigned.teachers ?? []);
      setPendingApplications(applications.applications ?? []);
      setTeacherDocuments(docs.documents ?? []);
      setDemoTeachers(demos.teachers ?? []);
    }
  }, [invoke]);

  useEffect(() => { void refresh().catch((error) => setMessage(error.message)); }, [refresh]);

  const activePrices = useMemo(() => prices.filter((item) => item.active), [prices]);
  const selectedPrices = activePrices.filter((item) => item.service_key === serviceKey && item.currency_code === currencyCode);
  const toggleTutorials = async (enabled: boolean) => {
    setBusy(true); setMessage("");
    try {
      const result = await invoke("set_tutorials_enabled", { enabled });
      setTutorialsEnabled(Boolean(result.enabled));
      setMessage(enabled ? "Teacher tutorials enabled." : "Teacher tutorials paused.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Tutorial setting could not be changed."); }
    finally { setBusy(false); }
  };

  const assignDemo = async () => {
    if (!supabase || !demoTeacherId || !demoYoutube.trim()) return;
    setBusy(true); setMessage(""); setDemoFolderUrl("");
    try {
      const form = new FormData();
      form.append("action", "assign_teacher_demo");
      form.append("teacher_user_id", demoTeacherId);
      form.append("youtube_destination", demoYoutube.trim());
      const { data, error } = await supabase.functions.invoke("clinic-drive-media", { body: form });
      if (error || !data?.ok) throw new Error(data?.error || "Demo assignment could not be created.");
      setDemoFolderUrl(data.demo_drive_folder_url);
      setMessage("Demo assignment created for " + data.teacher_clinic_id + ". The private Drive folder is ready.");
      setDemoYoutube("");
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Demo assignment failed."); }
    finally { setBusy(false); }
  };

  const reviewDocument = async (documentId: string, decision: "accept" | "reject") => {
    setBusy(true); setMessage("");
    try {
      await invoke("review_teacher_document", { document_id: documentId, decision });
      setMessage(decision === "accept" ? "Teacher document accepted." : "Teacher document rejected.");
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Document review failed."); }
    finally { setBusy(false); }
  };

  const reviewApplication = async (teacherUserId: string, decision: "approve" | "reject", requestedLevel?: number) => {
    setBusy(true); setMessage("");
    try {
      const result = await invoke("review_teacher_application", {
        teacher_user_id: teacherUserId, decision,
        approved_level: decision === "approve" ? Number(applicationLevels[teacherUserId] ?? requestedLevel) : null,
      });
      setMessage(decision === "approve" ? "Teacher approved at one level. Reference: " + result.reference_id : "Teacher application rejected.");
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Teacher application could not be reviewed."); }
    finally { setBusy(false); }
  };

  const assignInitialLevel = async (teacherUserId: string) => {
    const level = Number(levelAssignments[teacherUserId]);
    if (![1,2,3].includes(level)) { setMessage("Choose the teacher's one approved level first."); return; }
    setBusy(true); setMessage("");
    try {
      await invoke("set_initial_teacher_level", { teacher_user_id: teacherUserId, level });
      setMessage("Initial approved teaching level assigned.");
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Teaching level could not be assigned."); }
    finally { setBusy(false); }
  };

  const reviewLevel = async (requestId: string, decision: "approve" | "decline") => {
    setBusy(true); setMessage("");
    try {
      await invoke("review_level", { request_id: requestId, decision });
      setMessage(decision === "approve" ? "Additional teaching level approved and teacher profile updated." : "Teaching-level request declined.");
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Teaching-level request could not be reviewed."); }
    finally { setBusy(false); }
  };

  const enableCurrency = async () => {
    if (!providerConfirmed || !providerNotes.trim()) { setMessage("Confirm provider support and record the verification details first."); return; }
    setBusy(true); setMessage("");
    try {
      await invoke("set_currency_provider", {
        currency_code: currencyToEnable, enabled: true, provider_supported: true, provider_notes: providerNotes,
      });
      setMessage(currencyToEnable + " enabled for checkout after your provider-support confirmation.");
      setProviderNotes(""); setProviderConfirmed(false);
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Currency could not be enabled."); }
    finally { setBusy(false); }
  };

  const grantEditor = async () => {
    const userId = delegateUserId.trim();
    const countries = delegateCountries.split(/[ ,;]+/).map((value) => value.trim().toUpperCase()).filter(Boolean);
    setBusy(true); setMessage("");
    try {
      await invoke("grant_editor", { user_id: userId, country_codes: countries, can_edit_global: delegateGlobal, enabled: true });
      setMessage("Pricing permissions delegated and audited.");
      setDelegateUserId(""); setDelegateGlobal(false);
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Pricing delegation failed."); }
    finally { setBusy(false); }
  };

  const generateSuggestions = async () => {
    setBusy(true); setMessage("");
    try {
      const result = await invoke("generate_price_suggestions");
      setSuggestions(result.suggestions ?? []);
      setMessage("Generated " + Number(result.generated ?? 0) + " draft international price suggestions. They are not active until you apply them.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "International price suggestions could not be generated."); }
    finally { setBusy(false); }
  };

  const applySuggestion = async (item: PriceSuggestion) => {
    const targetCurrency = currencies.find((entry) => entry.currency_code === item.currency_code);
    if (!targetCurrency) return;
    setBusy(true); setMessage("");
    try {
      await invoke("set_price", {
        service_key:item.service_key,currency_code:item.currency_code,country_code:null,
        amount_minor:Number(item.suggested_amount_minor),suggestion_id:item.id,
      });
      setSuggestions((current) => current.filter((entry) => entry.id !== item.id));
      setMessage("Suggested " + item.currency_code + " price applied. It is saved independently and can be edited at any time.");
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Suggested price could not be applied."); }
    finally { setBusy(false); }
  };

  const dismissSuggestion = async (item: PriceSuggestion) => {
    setBusy(true); setMessage("");
    try {
      await invoke("dismiss_price_suggestion", { suggestion_id:item.id });
      setSuggestions((current) => current.filter((entry) => entry.id !== item.id));
    } catch (error) { setMessage(error instanceof Error ? error.message : "Suggestion could not be dismissed."); }
    finally { setBusy(false); }
  };

  const save = async () => {
    const major = Number(amount);
    const minor = Math.round(major * Math.pow(10, digits));
    if (!Number.isFinite(major) || major < 0 || !Number.isSafeInteger(minor)) {
      setMessage("Enter a valid non-negative price."); return;
    }
    setBusy(true); setMessage("");
    try {
      await invoke("set_price", {
        service_key: serviceKey, currency_code: currencyCode,
        country_code: countryCode.trim().toUpperCase() || null, amount_minor: minor,
      });
      setMessage("Price saved. The previous price is retained in the audit history; no currency conversion was applied.");
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Price could not be saved."); }
    finally { setBusy(false); }
  };

  return <Card>
    <div className="flex items-center gap-2"><Coins className="size-5 text-clinic"/><div><p className="font-semibold">Central pricing and currencies</p><p className="text-xs text-muted">Independent prices by service, currency and country. No automatic FX conversion.</p></div></div>
    <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line p-3">
      <div><p className="text-sm font-semibold">Teacher-organised tutorials</p><p className="text-xs text-muted">{livekitReady ? "Global Director can pause or enable new tutorial scheduling." : "Activation is locked until LiveKit server credentials and the browser classroom client are configured and tested."}</p></div>
      <button type="button" disabled={busy || (!livekitReady && !tutorialsEnabled)} onClick={() => void toggleTutorials(!tutorialsEnabled)} className={`rounded-full px-3 py-2 text-xs font-bold ${tutorialsEnabled ? "bg-clinic text-white" : "bg-mist text-ink"}`}>{tutorialsEnabled ? "Enabled" : "Paused"}</button>
    </div>
    <div className="mt-3 rounded-xl border border-clinic/25 bg-clinic/5 p-3 text-xs leading-5 text-muted">
      <div className="flex items-center gap-2 font-semibold text-clinic"><ShieldCheck size={15}/> Director-controlled pricing</div>
      Set each currency amount independently. A currency is not available for checkout merely because a price exists; payment-provider support must be verified and enabled separately.
    </div>
    {isGlobalDirector ? <div className="mt-4 border-t border-line pt-3">
      <p className="text-sm font-semibold">AI-assisted international price suggestions</p>
      <p className="mt-1 text-xs leading-5 text-muted">Uses the Nigerian active service prices as a baseline, applies published indicative NGN reference rates, then rounds to practical local price points. Every result is a draft for your review—not an automatic live FX conversion. Applying a suggestion saves that currency price independently.</p>
      <Btn className="mt-2 w-full" tone="paper" disabled={busy} onClick={() => void generateSuggestions()}><RefreshCw size={15}/>Generate / refresh suggested prices</Btn>
      <p className="mt-1 text-[10px] text-muted">Reference rates dated 25 Dec 2026 · ExchangeRates.org · mid-market reference only.</p>
      {suggestions.filter((item) => item.service_key === serviceKey).length ? <div className="mt-3 space-y-2">
        <p className="text-xs font-semibold">Drafts for {services.find((item) => item.service_key === serviceKey)?.display_name ?? serviceKey}</p>
        {suggestions.filter((item) => item.service_key === serviceKey).map((item) => {
          const target = currencies.find((entry) => entry.currency_code === item.currency_code);
          const base = currencies.find((entry) => entry.currency_code === "NGN");
          return <div key={item.id} className="rounded-lg border border-line p-3">
            <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">{item.currency_code} · {target?.currency_name ?? item.currency_code}</p><p className="text-sm font-bold">{formatAmount(Number(item.suggested_amount_minor),item.currency_code,target?.minor_unit ?? 2)}</p></div>
            <p className="mt-1 text-[11px] text-muted">Based on {formatAmount(Number(item.base_amount_minor),"NGN",base?.minor_unit ?? 2)} · rate {Number(item.rate_per_ngn).toPrecision(5)} per ₦1</p>
            <div className="mt-2 grid grid-cols-2 gap-2"><Btn disabled={busy} onClick={() => void applySuggestion(item)}><Save size={14}/>Apply price</Btn><Btn tone="paper" disabled={busy} onClick={() => void dismissSuggestion(item)}>Dismiss</Btn></div>
          </div>;
        })}
      </div> : <p className="mt-2 text-xs text-muted">{suggestions.length ? "Choose a service above to review its suggested prices." : "Generate draft prices to see suggestions for this service."}</p>}
    </div> : null}
    {isGlobalDirector ? <div className="mt-4 border-t border-line pt-3">
      <p className="text-sm font-semibold">Payment-provider currency activation</p>
      <p className="mt-1 text-xs text-muted">The catalogue includes ISO-recognised currencies. A price alone does not enable checkout. Only activate a currency after confirming that the connected provider account supports it. No FX conversion is used.</p>
      <select className="mt-2 w-full rounded-lg border border-line bg-card p-2 text-sm" value={currencyToEnable} onChange={(event) => setCurrencyToEnable(event.target.value)}>
        {currencies.map((item) => <option key={item.currency_code} value={item.currency_code}>{item.currency_code} — {item.currency_name}{item.enabled && item.provider_supported ? " (enabled)" : ""}</option>)}
      </select>
      <Field className="mt-2" value={providerNotes} onChange={(event) => setProviderNotes(event.target.value)} placeholder="Provider support evidence / verification note"/>
      <label className="mt-2 flex items-start gap-2 text-xs text-muted"><input className="mt-0.5" type="checkbox" checked={providerConfirmed} onChange={(event) => setProviderConfirmed(event.target.checked)}/> I have verified that the connected payment-provider account supports this currency and its settlement requirements.</label>
      <Btn className="mt-2 w-full" tone="paper" disabled={busy || !providerConfirmed || !providerNotes.trim() || currencies.find((item) => item.currency_code === currencyToEnable)?.enabled} onClick={() => void enableCurrency()}>Enable currency for checkout</Btn>
    </div> : null}
    {isGlobalDirector ? <div className="mt-4 border-t border-line pt-3">
      <p className="text-sm font-semibold">Assign teacher demo work</p>
      <p className="mt-1 text-xs text-muted">Creates a private Google Drive demo folder for the selected approved teacher and records the dedicated YouTube destination.</p>
      <select className="mt-2 w-full rounded-lg border border-line bg-card p-2 text-sm" value={demoTeacherId} onChange={(event) => setDemoTeacherId(event.target.value)}>
        <option value="">Select approved teacher</option>
        {demoTeachers.map((teacher) => <option key={teacher.user_id} value={teacher.user_id}>{teacher.display_name} · {teacher.clinic_id} · {teacher.reference_id} · {teacher.demo_assignment_status}</option>)}
      </select>
      <Field className="mt-2" value={demoYoutube} onChange={(event) => setDemoYoutube(event.target.value)} placeholder="https://www.youtube.com/@TeacherDemoChannel"/>
      <Btn className="mt-2 w-full" disabled={busy || !demoTeacherId || !demoYoutube.trim()} onClick={() => void assignDemo()}>Create demo folder and assign destination</Btn>
      {demoFolderUrl ? <a className="mt-2 inline-block text-xs font-semibold text-clinic underline" href={demoFolderUrl} target="_blank" rel="noreferrer">Open created Google Drive demo folder</a> : null}
    </div> : null}
    {isGlobalDirector ? <div className="mt-4 border-t border-line pt-3">
      <p className="text-sm font-semibold">Teacher CV and document verification</p>
      {teacherDocuments.map((document) => <div key={document.id} className="mt-2 rounded-lg border border-line p-3">
        <p className="text-sm font-semibold">{document.full_name} · {document.clinic_id}</p>
        <p className="mt-1 text-xs text-muted">{document.document_type.toUpperCase()} · {document.original_filename}</p>
        <a className="mt-1 inline-block text-xs font-semibold text-clinic underline" href={`https://drive.google.com/file/d/${document.storage_path}/view`} target="_blank" rel="noreferrer">Open private Drive document</a>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Btn disabled={busy} onClick={() => void reviewDocument(document.id,"accept")}>Accept</Btn>
          <Btn tone="paper" disabled={busy} onClick={() => void reviewDocument(document.id,"reject")}>Reject</Btn>
        </div>
      </div>)}
      {!teacherDocuments.length ? <p className="mt-2 text-xs text-muted">No teacher documents are waiting for verification.</p> : null}
    </div> : null}
    {isGlobalDirector ? <div className="mt-4 border-t border-line pt-3">
      <p className="text-sm font-semibold">Pending teacher applications</p>
      <p className="mt-1 text-xs text-muted">Review qualifications, requested level and uploaded documents. Approval assigns exactly one teaching level.</p>
      {pendingApplications.map((item) => <div key={item.user_id} className="mt-2 rounded-lg border border-line p-3">
        <p className="text-sm font-semibold">{item.full_name} · {item.clinic_id}</p>
        <p className="mt-1 text-xs text-muted">{item.highest_degree} · {item.course_of_study} · {item.teacher_type}</p>
        <p className="mt-1 text-xs">State: {item.state_of_residence} · Experience: {item.years_experience} year(s)</p>
        <p className="mt-1 text-xs">Subjects: {(item.subjects ?? []).join(", ")}</p>
        <p className="mt-1 text-xs">Strong: {(item.strength_topics ?? []).join(", ") || "Not supplied"}</p>
        <p className="mt-1 text-xs">Needs support: {(item.weak_topics ?? []).join(", ") || "Not supplied"}</p>
        <p className="mt-1 text-xs">CV: {item.cv_document_path ? "Uploaded — accept it in the document verification queue before approval" : "Not uploaded"} · Supporting documents: {(item.supporting_document_paths ?? []).length}</p>
        <p className="mt-1 text-xs">Equipment: {([["smartphone_or_computer","Device"],["stable_internet","Internet"],["camera","Camera"],["headset_or_earphones","Headset"],["quiet_teaching_space","Quiet space"]] as const).filter(([key])=>item.application_checklist?.gear_checklist?.[key]).map(([,label])=>label).join(", ") || "No equipment checklist supplied"}</p>
        <p className="mt-1 text-xs text-muted">Requested level: {item.requested_teaching_level} · Reference: {item.reference_id}</p>
        <select className="mt-2 w-full rounded-lg border border-line bg-card p-2 text-sm" value={applicationLevels[item.user_id] ?? String(item.requested_teaching_level)} onChange={(event) => setApplicationLevels((current) => ({...current,[item.user_id]:event.target.value}))}>
          <option value="1">Approve: Primary School</option><option value="2">Approve: JSS 1–3</option><option value="3">Approve: SS 1–3</option>
        </select>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Btn disabled={busy} onClick={() => void reviewApplication(item.user_id,"approve",item.requested_teaching_level)}>Approve teacher</Btn>
          <Btn tone="paper" disabled={busy} onClick={() => void reviewApplication(item.user_id,"reject")}>Reject</Btn>
        </div>
      </div>)}
      {!pendingApplications.length ? <p className="mt-2 text-xs text-muted">No pending teacher applications.</p> : null}
    </div> : null}
    {isGlobalDirector ? <div className="mt-4 border-t border-line pt-3">
      <p className="text-sm font-semibold">Approved teachers awaiting their first teaching level</p>
      {unassignedTeachers.map((teacher) => <div key={teacher.user_id} className="mt-2 rounded-lg border border-line p-3">
        <p className="text-sm font-semibold">{teacher.full_name} · {teacher.clinic_id}</p>
        <p className="mt-1 text-xs text-muted">{teacher.highest_degree} · {teacher.course_of_study} · {(teacher.subjects ?? []).join(", ")}</p>
        <select className="mt-2 w-full rounded-lg border border-line bg-card p-2 text-sm" value={levelAssignments[teacher.user_id] ?? ""} onChange={(event) => setLevelAssignments((current) => ({...current,[teacher.user_id]:event.target.value}))}>
          <option value="">Select one approved level</option><option value="1">Primary School</option><option value="2">JSS 1–3</option><option value="3">SS 1–3</option>
        </select>
        <Btn className="mt-2 w-full" tone="paper" disabled={busy || !levelAssignments[teacher.user_id]} onClick={() => void assignInitialLevel(teacher.user_id)}>Assign approved level</Btn>
      </div>)}
      {!unassignedTeachers.length ? <p className="mt-2 text-xs text-muted">No approved teachers are waiting for a first level assignment.</p> : null}
    </div> : null}
    {isGlobalDirector ? <div className="mt-4 border-t border-line pt-3">
      <p className="text-sm font-semibold">Teacher teaching-level requests</p>
      <p className="mt-1 text-xs text-muted">Approval updates the teacher's one approved teaching level. They cannot teach the additional level until approval.</p>
      {levelRequests.map((item) => <div key={item.id} className="mt-2 rounded-lg border border-line p-3">
        <p className="text-sm font-semibold">{item.teacher_name}</p>
        <p className="text-xs text-muted">Level {item.current_level} → Level {item.requested_level}</p>
        <p className="mt-1 text-xs">{item.reason}</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Btn disabled={busy} onClick={() => void reviewLevel(item.id,"approve")}>Approve</Btn>
          <Btn tone="paper" disabled={busy} onClick={() => void reviewLevel(item.id,"decline")}>Decline</Btn>
        </div>
      </div>)}
      {!levelRequests.length ? <p className="mt-2 text-xs text-muted">No pending teaching-level requests.</p> : null}
    </div> : null}
    {isGlobalDirector ? <div className="mt-4 border-t border-line pt-3">
      <p className="text-sm font-semibold">Delegate pricing permissions</p>
      <p className="mt-1 text-xs text-muted">Enter the authorised staff/other Director account UUID. Restrict the editor to country codes, or explicitly grant global pricing access.</p>
      <Field className="mt-2" value={delegateUserId} onChange={(event) => setDelegateUserId(event.target.value)} placeholder="Staff account user UUID"/>
      <Field className="mt-2" value={delegateCountries} onChange={(event) => setDelegateCountries(event.target.value)} placeholder="NG, GH, KE"/>
      <label className="mt-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={delegateGlobal} onChange={(event) => setDelegateGlobal(event.target.checked)}/> Allow global pricing edits</label>
      <Btn className="mt-2 w-full" tone="paper" disabled={busy || !delegateUserId.trim()} onClick={() => void grantEditor()}>Grant pricing permissions</Btn>
    </div> : null}
    <label className="mt-3 block text-sm font-semibold">Service
      <select className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm" value={serviceKey} onChange={(event) => setServiceKey(event.target.value)}>
        {services.map((item) => <option key={item.service_key} value={item.service_key}>{item.display_name}</option>)}
      </select>
    </label>
    <div className="mt-3 grid grid-cols-2 gap-2">
      <label className="block text-sm font-semibold">Currency
        <select className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm" value={currencyCode} onChange={(event) => setCurrencyCode(event.target.value)}>
          {currencies.map((item) => <option key={item.currency_code} value={item.currency_code}>{item.currency_code} — {item.currency_name}</option>)}
        </select>
      </label>
      <label className="block text-sm font-semibold">Country (optional)
        <Field className="mt-1" value={countryCode} onChange={(event) => setCountryCode(event.target.value.toUpperCase().slice(0,2))} placeholder="NG"/>
      </label>
    </div>
    <label className="mt-3 block text-sm font-semibold">Amount in {currencyCode}
      <Field className="mt-1" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="1000.00"/>
      <span className="mt-1 block text-[11px] font-normal text-muted">Enter the actual amount in {currencyCode}, not an exchange rate. Saved as {digits} minor-unit digit(s).</span>
    </label>
    <Btn className="mt-3 w-full" disabled={busy || !currency || !serviceKey} onClick={() => void save()}><Save size={15}/>Save this currency price</Btn>
    <div className="mt-4 border-t border-line pt-3">
      <div className="flex items-center justify-between"><p className="text-sm font-semibold">Current configured prices</p><button type="button" className="text-xs font-semibold text-clinic" onClick={() => void refresh().catch((error) => setMessage(error.message))}><RefreshCw size={13} className="inline"/> Refresh</button></div>
      {selectedPrices.length ? selectedPrices.map((item) => <div key={item.id} className="mt-2 flex items-center justify-between rounded-lg bg-mist p-2 text-sm"><span>{item.country_code ?? "Global"} · {item.currency_code}</span><strong>{formatAmount(item.amount_minor,item.currency_code,digits)}</strong></div>) : <p className="mt-2 text-xs text-muted">No active price for this service and currency yet.</p>}
    </div>
    {isGlobalDirector ? <div className="mt-4 border-t border-line pt-3">
      <p className="text-sm font-semibold">Recent pricing audit history</p>
      {audit.slice(0,8).map((entry) => <div key={entry.id} className="mt-2 rounded-lg bg-mist p-2 text-xs">
        <div className="flex items-center justify-between gap-2"><strong>{entry.action.replaceAll("_"," ")}</strong><span>{new Date(entry.created_at).toLocaleString()}</span></div>
        <p className="mt-1 text-muted">{entry.service_key ?? "Clinic settings"} · {entry.country_code ?? "Global"} {entry.currency_code ?? ""}</p>
        {entry.new_amount_minor != null ? <p className="mt-1 text-muted">Old: {entry.old_amount_minor ?? "—"} minor units · New: {entry.new_amount_minor} minor units</p> : null}
      </div>)}
      {!audit.length ? <p className="mt-2 text-xs text-muted">No pricing changes recorded yet.</p> : null}
    </div> : null}
    {message ? <p role="status" className="mt-3 rounded-lg bg-mist p-2 text-xs">{message}</p> : null}
  </Card>;
}
