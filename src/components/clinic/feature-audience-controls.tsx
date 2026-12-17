import { useCallback, useEffect, useMemo, useState } from "react";
import { Btn, Card } from "@/components/clinic/chrome";
import { FEATURES } from "@/lib/clinic/types";
import { supabase } from "@/lib/auth/supabase-client";

type Audience = "student" | "teacher" | "parent";
type Setting = { feature_key: string; audience: Audience; enabled: boolean; updated_at?: string };
type RelationshipSettings = { parent_links_enabled: boolean; teacher_links_enabled: boolean; updated_at?: string };
type TeacherApplication = { user_id: string; clinic_id: string; display_name: string; highest_degree: string; teacher_type: string; course_of_study: string; teaches_mathematics: boolean; is_science_teacher: boolean | null; solve_difficult_questions_opt_in: boolean; lapel_microphone_owned: boolean; lapel_microphone_verified_at: string | null; status: "pending" | "approved" | "suspended" | "rejected"; created_at: string };
const audiences: { id: Audience; label: string }[] = [
  { id: "student", label: "Students" },
  { id: "teacher", label: "Teachers" },
  { id: "parent", label: "Parents" },
];

export function FeatureAudienceControls() {
  const [settings, setSettings] = useState<Record<string, boolean>>({});
  const [busyKey, setBusyKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [relationshipSettings, setRelationshipSettings] = useState<RelationshipSettings>({ parent_links_enabled: true, teacher_links_enabled: true });
  const [relationshipBusy, setRelationshipBusy] = useState("");
  const [applications, setApplications] = useState<TeacherApplication[]>([]);
  const [reviewBusy, setReviewBusy] = useState("");
  const [solverBusy, setSolverBusy] = useState("");
  const [filter, setFilter] = useState("All");
  const [capacityRequests,setCapacityRequests]=useState<Array<{id:string;teacher_label:string;requested_capacity:number;amount_ngn:number;created_at:string}>>([]);
  const [capacitySettings,setCapacitySettings]=useState({default_capacity:20,expansion_price_ngn:1000});
  const [capacityBusy,setCapacityBusy]=useState("");
  const [paymentConfirmed,setPaymentConfirmed]=useState<Record<string,boolean>>({});
  const groups = useMemo(() => ["All", ...new Set(FEATURES.map((feature) => feature.group))], []);

  const refresh = useCallback(async () => {
    if (!supabase) { setError("Secure Director service is unavailable."); setLoading(false); return; }
    setLoading(true); setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("director-control", { body: { action: "feature_visibility_overview" } });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      const next: Record<string, boolean> = {};
      for (const row of (data?.settings ?? []) as Setting[]) next[`${row.feature_key}:${row.audience}`] = row.enabled;
      setSettings(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Feature settings could not be loaded.");
    } finally { setLoading(false); }
  }, []);

  const refreshRelationshipControls = useCallback(async () => {
    if (!supabase) return;
    try {
      const [settingsResult, applicationsResult, capacityResult] = await Promise.all([
        supabase.functions.invoke("director-control", { body: { action: "relationship_settings_overview" } }),
        supabase.functions.invoke("director-control", { body: { action: "teacher_applications_overview" } }),
        supabase.functions.invoke("clinic-mentor-links", { body: { action: "admin_list_capacity_requests" } }),
      ]);
      if (settingsResult.error || settingsResult.data?.error) throw new Error(settingsResult.data?.error || settingsResult.error?.message);
      if (applicationsResult.error || applicationsResult.data?.error) throw new Error(applicationsResult.data?.error || applicationsResult.error?.message);
      if (settingsResult.data?.settings) setRelationshipSettings(settingsResult.data.settings as RelationshipSettings);
      setApplications((applicationsResult.data?.applications ?? []) as TeacherApplication[]);
      if(capacityResult.error||capacityResult.data?.error) throw new Error(capacityResult.data?.error||capacityResult.error?.message);
      setCapacityRequests(capacityResult.data?.requests??[]);
      if(capacityResult.data?.settings)setCapacitySettings({default_capacity:Number(capacityResult.data.settings.default_capacity||20),expansion_price_ngn:Number(capacityResult.data.settings.expansion_price_ngn||1000)});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Relationship controls could not be loaded.");
    }
  }, []);

  useEffect(() => { void refresh(); void refreshRelationshipControls(); }, [refresh, refreshRelationshipControls]);

  const toggleRelationship = async (key: "parent_links_enabled" | "teacher_links_enabled") => {
    if (!supabase) return;
    const enabled = !relationshipSettings[key];
    setRelationshipBusy(key); setError(""); setNotice("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("director-control", { body: { action: "set_relationship_setting", setting_key: key, enabled } });
      if (invokeError || data?.error) throw new Error(data?.error || invokeError?.message);
      setRelationshipSettings(data.settings as RelationshipSettings);
      setNotice((key === "parent_links_enabled" ? "Parent–student connections" : "Teacher–student mentoring") + " are now " + (enabled ? "ON." : "OFF."));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The relationship setting could not be saved.");
    } finally { setRelationshipBusy(""); }
  };

  const reviewTeacher = async (userId: string, decision: "approve" | "reject") => {
    if (!supabase) return;
    setReviewBusy(userId); setError(""); setNotice("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("director-control", { body: { action: "review_teacher_application", user_id: userId, decision } });
      if (invokeError || data?.error) throw new Error(data?.error || invokeError?.message);
      setApplications((current) => current.map((item) => item.user_id === userId ? { ...item, status: decision === "approve" ? "approved" : "rejected" } : item));
      setNotice("Teacher application " + (decision === "approve" ? "approved." : "rejected.") + " The teacher has been notified.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Teacher review could not be saved.");
    } finally { setReviewBusy(""); }
  };

  const saveCapacitySettings=async()=>{
    if(!supabase)return;setCapacityBusy("settings");setError("");setNotice("");
    try{const{data,error:invokeError}=await supabase.functions.invoke("clinic-mentor-links",{body:{action:"admin_update_capacity_settings",...capacitySettings}});
      if(invokeError||data?.error)throw new Error(data?.error||invokeError?.message);
      setCapacitySettings({default_capacity:Number(data.settings.default_capacity),expansion_price_ngn:Number(data.settings.expansion_price_ngn)});
      setNotice("Teacher capacity defaults and expansion price saved.");
    }catch(cause){setError(cause instanceof Error?cause.message:"Capacity settings could not be saved.");}finally{setCapacityBusy("");}
  };
  const reviewCapacity=async(id:string,decision:"approve"|"reject")=>{
    if(!supabase)return;setCapacityBusy(id);setError("");setNotice("");
    try{const{data,error:invokeError}=await supabase.functions.invoke("clinic-mentor-links",{body:{action:"admin_review_capacity_expansion",request_id:id,decision,payment_confirmed:paymentConfirmed[id]===true,admin_note:"Reviewed by Director."}});
      if(invokeError||data?.error)throw new Error(data?.error||invokeError?.message);
      setCapacityRequests(rows=>rows.filter(row=>row.id!==id));setNotice(decision==="approve"?"Payment confirmed and teacher capacity increased.":"Capacity request rejected.");
    }catch(cause){setError(cause instanceof Error?cause.message:"Capacity request could not be reviewed.");}finally{setCapacityBusy("");}
  };

  const toggle = async (featureKey: string, audience: Audience) => {
    if (!supabase) return;
    const key = `${featureKey}:${audience}`;
    const next = settings[key] === false;
    setBusyKey(key); setError(""); setNotice("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("director-control", {
        body: { action: "set_feature_visibility", feature_key: featureKey, audience, enabled: next },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      setSettings((current) => ({ ...current, [key]: next }));
      setNotice(`${FEATURES.find((item) => item.id === featureKey)?.label ?? featureKey} is now ${next ? "ON" : "OFF"} for ${audiences.find((item) => item.id === audience)?.label.toLowerCase()}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The visibility setting could not be saved.");
    } finally { setBusyKey(""); }
  };

  const verifyMicrophoneAndEnableSolver = async (application: TeacherApplication) => {
    if (!supabase) return;
    setSolverBusy(application.user_id); setError(""); setNotice("");
    try {
      const { data: verifyData, error: verifyError } = await supabase.functions.invoke("assignment-admin", {
        body: { action: "verify_teacher_lapel_mic", teacher_user_id: application.user_id, owned: true, note: "Verified by Director during teacher solver onboarding." },
      });
      if (verifyError || verifyData?.error) throw new Error(verifyData?.error || verifyError?.message || "Microphone verification failed.");
      if (application.status === "approved" && application.solve_difficult_questions_opt_in) {
        const { data: grantData, error: grantError } = await supabase.functions.invoke("assignment-admin", {
          body: { action: "grant_teacher", teacher_user_id: application.user_id, allowed_levels: [1,2,3] },
        });
        if (grantError || grantData?.error) throw new Error(grantData?.error || grantError?.message || "Solver eligibility could not be enabled.");
      }
      setApplications((current) => current.map((item) => item.user_id === application.user_id ? { ...item, lapel_microphone_verified_at: new Date().toISOString() } : item));
      setNotice(application.status === "approved" ? "Lapel microphone verified and solver eligibility enabled for all academic levels." : "Lapel microphone verified. Solver eligibility will be enabled when you approve the teacher.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Teacher solver eligibility could not be updated.");
    } finally { setSolverBusy(""); }
  };

  const enableSolverEligibility = async (application: TeacherApplication) => {
    if (!supabase) return;
    setSolverBusy(application.user_id); setError(""); setNotice("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("assignment-admin", {
        body: { action: "grant_teacher", teacher_user_id: application.user_id, allowed_levels: [1,2,3] },
      });
      if (invokeError || data?.error) throw new Error(data?.error || invokeError?.message || "Solver eligibility could not be enabled.");
      setNotice("Solver eligibility enabled for all three academic levels. Assignment release still follows the Clinic's secure delivery controls.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Solver eligibility could not be enabled.");
    } finally { setSolverBusy(""); }
  };

  const visibleFeatures = FEATURES.filter((feature) => filter === "All" || feature.group === filter);
  return <div className="space-y-3">
    <Card>
      <h3 className="font-semibold">Who can see each app feature?</h3>
      <p className="mt-1 text-xs text-muted">Each row is a feature. Switch each audience independently. ON means the feature is available to that audience; OFF hides its menu entry and any screen section that uses this feature setting. All features remain ON until you change them.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {groups.map((group) => <button key={group} type="button" onClick={() => setFilter(group)} className={`min-h-9 rounded-full border px-3 text-xs font-semibold ${filter === group ? "border-clinic bg-clinic/10 text-clinic" : "border-line bg-card"}`}>{group}</button>)}
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[520px] border-collapse text-sm">
          <thead><tr className="border-b border-line text-left"><th className="py-2 pr-2">Feature</th>{audiences.map((audience) => <th key={audience.id} className="px-2 py-2 text-center">{audience.label}</th>)}</tr></thead>
          <tbody>{visibleFeatures.map((feature) => <tr key={feature.id} className="border-b border-line">
            <th scope="row" className="py-3 pr-2 text-left font-medium"><span className="block">{feature.label}</span><span className="text-[11px] text-muted">{feature.group}</span></th>
            {audiences.map((audience) => {
              const key = `${feature.id}:${audience.id}`;
              const enabled = settings[key] !== false;
              return <td key={audience.id} className="px-2 py-2 text-center">
                <button type="button" aria-label={`${feature.label} for ${audience.label}: ${enabled ? "On" : "Off"}`} disabled={loading || busyKey === key} onClick={() => void toggle(feature.id, audience.id)} className={`min-h-10 min-w-16 rounded-xl px-3 text-xs font-bold disabled:opacity-50 ${enabled ? "bg-clinic text-white" : "bg-miss text-white"}`}>
                  {busyKey === key ? "Saving…" : enabled ? "ON" : "OFF"}
                </button>
              </td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>
      {loading ? <p className="mt-3 text-xs text-muted">Loading saved audience settings…</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm text-miss">{error}</p> : null}
      {notice ? <p role="status" className="mt-3 text-sm text-clinic">{notice}</p> : null}
      <Btn className="mt-3 w-full" tone="ghost" disabled={loading || !!busyKey} onClick={() => void refresh()}>Refresh saved settings</Btn>
    </Card>
    <Card>
      <h3 className="font-semibold">Parent and teacher connection controls</h3>
      <p className="mt-1 text-xs text-muted">These Director switches control the relationship itself, not just whether a tab is visible. OFF blocks new requests, confirmations, task actions and guardian TTT management. Existing records remain preserved and can be re-enabled later.</p>
      {(["parent_links_enabled","teacher_links_enabled"] as const).map((key) => {
        const label = key === "parent_links_enabled" ? "Parent ↔ Student connections" : "Teacher ↔ Student mentoring";
        const enabled = relationshipSettings[key];
        return <div key={key} className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line p-3">
          <div className="min-w-0"><p className="text-sm font-semibold">{label}</p><p className="text-xs text-muted">{enabled ? "Connections enabled" : "Connections disabled"}</p></div>
          <button type="button" disabled={!!relationshipBusy} onClick={() => void toggleRelationship(key)} className={`min-h-10 min-w-16 rounded-xl px-3 text-xs font-bold text-white disabled:opacity-50 ${enabled ? "bg-clinic" : "bg-miss"}`}>{relationshipBusy===key?"Saving…":enabled?"ON":"OFF"}</button>
        </div>;
      })}
      <Btn className="mt-3 w-full" tone="ghost" onClick={() => void refreshRelationshipControls()}>Refresh relationship controls</Btn>
    </Card>
    <Card>
      <h3 className="font-semibold">Teacher mentee capacity and paid expansion</h3>
      <p className="mt-1 text-xs text-muted">New teachers start at the configured default. The initial expansion fee is ₦1,000. Confirm that payment has been received before approving an increase.</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className="text-xs font-semibold">Default student limit<input type="number" min="1" max="10000" className="mt-1 min-h-10 w-full rounded-xl border border-line bg-card px-2" value={capacitySettings.default_capacity} onChange={e=>setCapacitySettings(x=>({...x,default_capacity:Number(e.target.value)}))}/></label>
        <label className="text-xs font-semibold">Expansion fee (₦)<input type="number" min="0" className="mt-1 min-h-10 w-full rounded-xl border border-line bg-card px-2" value={capacitySettings.expansion_price_ngn} onChange={e=>setCapacitySettings(x=>({...x,expansion_price_ngn:Number(e.target.value)}))}/></label>
      </div>
      <Btn className="mt-2 w-full" disabled={!!capacityBusy} onClick={()=>void saveCapacitySettings()}>{capacityBusy==="settings"?"Saving…":"Save capacity rules"}</Btn>
      {capacityRequests.map(r=><div key={r.id} className="mt-3 rounded-xl border border-line p-3">
        <p className="font-semibold">{r.teacher_label}</p><p className="text-xs text-muted">Requested maximum: {r.requested_capacity} · Amount due: ₦{r.amount_ngn.toLocaleString()}</p>
        <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={paymentConfirmed[r.id]===true} onChange={e=>setPaymentConfirmed(x=>({...x,[r.id]:e.target.checked}))}/>I confirm the ₦{r.amount_ngn.toLocaleString()} payment has been received.</label>
        <div className="mt-2 flex gap-2"><Btn disabled={!!capacityBusy||!paymentConfirmed[r.id]} onClick={()=>void reviewCapacity(r.id,"approve")}>Approve increase</Btn><Btn tone="miss" disabled={!!capacityBusy} onClick={()=>void reviewCapacity(r.id,"reject")}>Reject</Btn></div>
      </div>)}
      {!capacityRequests.length?<p className="mt-2 text-sm text-muted">No pending teacher capacity requests.</p>:null}
    </Card>
    <Card>
      <h3 className="font-semibold">Teacher registrations and solver applications</h3>
      <p className="mt-1 text-xs text-muted">New teachers remain pending until the Director approves them. Approval unlocks confirmed student mentoring. Solver opt-in is recorded separately and does not automatically approve or guarantee paid assignments.</p>
      {applications.length ? applications.map((application) => <div key={application.user_id} className="mt-3 rounded-xl border border-line p-3">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-semibold">{application.display_name}</p><p className="text-xs text-muted">{application.clinic_id} · {application.highest_degree || "Qualification not recorded"}</p></div><span className="rounded-full bg-mist px-2 py-1 text-[11px] font-bold">{application.status.toUpperCase()}</span></div>
        <p className="mt-2 text-sm">{application.teacher_type === "class_teacher" ? "Class teacher" : "Subject teacher"} · {application.course_of_study}</p>
        <p className="text-xs text-muted">Science teacher: {application.is_science_teacher === null ? "Not recorded" : application.is_science_teacher ? "Yes" : "No"} · Teaches Mathematics: {application.teaches_mathematics ? "Yes" : "No"} · Difficult-question solver: {application.solve_difficult_questions_opt_in ? "Opted in" : "Not selected"}</p>
        {application.solve_difficult_questions_opt_in ? <p className="mt-1 text-xs text-muted">Lapel microphone: {application.lapel_microphone_owned ? "Declared" : "Not declared"} · Director verification: {application.lapel_microphone_verified_at ? "Verified" : "Pending"} (required before paid solver eligibility)</p> : null}
        {application.lapel_microphone_owned && !application.lapel_microphone_verified_at ? <Btn className="mt-3 w-full" disabled={!!solverBusy} onClick={() => void verifyMicrophoneAndEnableSolver(application)}>{solverBusy===application.user_id?"Verifying…":"Verify lapel microphone"}</Btn> : null}
        {application.solve_difficult_questions_opt_in && application.status === "approved" && application.lapel_microphone_verified_at ? <Btn className="mt-2 w-full" disabled={!!solverBusy} onClick={() => void enableSolverEligibility(application)}>{solverBusy===application.user_id?"Enabling…":"Enable solver eligibility"}</Btn> : null}
        {application.status === "pending" ? <div className="mt-3">
          {application.lapel_microphone_verified_at ? <Btn disabled={!!reviewBusy} onClick={() => void reviewTeacher(application.user_id,"approve")}>{reviewBusy===application.user_id?"Saving…":"Approve teacher"}</Btn> : <p className="text-xs text-muted">Approval is locked until the teacher declares a lapel microphone and the Director verifies it.</p>}
          <Btn className="mt-2" tone="miss" disabled={!!reviewBusy} onClick={() => void reviewTeacher(application.user_id,"reject")}>Reject</Btn>
        </div> : null}
      </div>) : <p className="mt-3 text-sm text-muted">No teacher applications have been submitted.</p>}
    </Card>
  </div>;
}
