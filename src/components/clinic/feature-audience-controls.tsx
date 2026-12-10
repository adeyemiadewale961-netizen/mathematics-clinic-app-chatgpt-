import { useCallback, useEffect, useMemo, useState } from "react";
import { Btn, Card } from "@/components/clinic/chrome";
import { FEATURES } from "@/lib/clinic/types";
import { supabase } from "@/lib/auth/supabase-client";

type Audience = "student" | "teacher" | "parent";
type Setting = { feature_key: string; audience: Audience; enabled: boolean; updated_at?: string };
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
  const [filter, setFilter] = useState("All");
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

  useEffect(() => { void refresh(); }, [refresh]);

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
  </div>;
}
