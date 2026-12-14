import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/auth/supabase-client";
import { Btn, Card } from "@/components/clinic/chrome";

type HolidaySettings = {
  holiday_start_date: string | null;
  holiday_end_date: string | null;
  piano_stage_links: Record<string, string>;
  chess_daily_limit: number;
  scrabble_daily_limit: number;
};

const empty: HolidaySettings = {
  holiday_start_date: "",
  holiday_end_date: "",
  piano_stage_links: { stage1: "", stage2: "", stage3: "", stage4: "" },
  chess_daily_limit: 5,
  scrabble_daily_limit: 5,
};

export function HolidayManagement() {
  const [settings, setSettings] = useState<HolidaySettings>(empty);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    if (!supabase) {
      setError("Secure Director service is unavailable.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data, error: rpcError } = await supabase.rpc("mc_director_get_holiday_settings");
      if (rpcError) throw rpcError;
      const row = (data || {}) as Partial<HolidaySettings>;
      setSettings({
        holiday_start_date: row.holiday_start_date || "",
        holiday_end_date: row.holiday_end_date || "",
        piano_stage_links: {
          stage1: row.piano_stage_links?.stage1 || "",
          stage2: row.piano_stage_links?.stage2 || "",
          stage3: row.piano_stage_links?.stage3 || "",
          stage4: row.piano_stage_links?.stage4 || "",
        },
        chess_daily_limit: Number(row.chess_daily_limit ?? 5),
        scrabble_daily_limit: Number(row.scrabble_daily_limit ?? 5),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Holiday settings could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const save = async () => {
    if (!supabase) return;
    if (settings.holiday_start_date && settings.holiday_end_date && settings.holiday_end_date < settings.holiday_start_date) {
      setError("The holiday end date cannot be before the start date.");
      return;
    }
    for (const [stage, url] of Object.entries(settings.piano_stage_links)) {
      if (url.trim() && (!/^https:\/\//i.test(url.trim()) || url.trim().length > 2048)) {
        setError("Enter a valid HTTPS link for " + stage.replace("stage", "Stage ") + ", or leave it blank.");
        return;
      }
    }
    for (const [label, value] of [["Chess", settings.chess_daily_limit], ["Scrabble", settings.scrabble_daily_limit]] as const) {
      if (!Number.isInteger(value) || value < 0 || value > 100) {
        setError(label + " daily limit must be between 0 and 100.");
        return;
      }
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { error: rpcError } = await supabase.rpc("mc_director_update_holiday_settings", {
        p_holiday_start_date: settings.holiday_start_date || null,
        p_holiday_end_date: settings.holiday_end_date || null,
        p_piano_stage_links: settings.piano_stage_links,
        p_chess_daily_limit: settings.chess_daily_limit,
        p_scrabble_daily_limit: settings.scrabble_daily_limit,
      });
      if (rpcError) throw rpcError;
      setNotice("Holiday settings saved. Piano links remain private to the Director until a learner-access flow is implemented.");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Holiday settings could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const setStage = (stage: string, value: string) =>
    setSettings(current => ({ ...current, piano_stage_links: { ...current.piano_stage_links, [stage]: value } }));

  return <div className="space-y-3">
    <Card>
      <h3 className="font-semibold">Holiday dates</h3>
      <p className="mt-1 text-xs text-muted">The usual holiday period is late July to early September. Select the actual dates for each year. Holiday activities will use these dates when their learner screens are connected.</p>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block text-xs text-muted">Holiday begins<input type="date" className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm text-main" value={settings.holiday_start_date || ""} disabled={loading || saving} onChange={e => setSettings(s => ({ ...s, holiday_start_date: e.target.value }))}/></label>
        <label className="block text-xs text-muted">Holiday ends<input type="date" className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm text-main" value={settings.holiday_end_date || ""} disabled={loading || saving} onChange={e => setSettings(s => ({ ...s, holiday_end_date: e.target.value }))}/></label>
      </div>
    </Card>
    <Card>
      <h3 className="font-semibold">Piano lesson pages</h3>
      <p className="mt-1 text-xs text-muted">Paste the private Telegram page link for each stage when ready. Leave a field empty until you have its link. No lesson content is invented here. The links are stored in a Director-only table and are not exposed through public table access.</p>
      {(["stage1", "stage2", "stage3", "stage4"] as const).map((stage, index) =>
        <label key={stage} className="mt-3 block text-xs text-muted">Piano Stage {index + 1}
          <input type="url" inputMode="url" autoComplete="off" spellCheck={false} className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm text-main" placeholder="Paste stage link when ready" value={settings.piano_stage_links[stage] || ""} disabled={loading || saving} onChange={e => setStage(stage, e.target.value)}/>
        </label>
      )}
    </Card>
    <Card>
      <h3 className="font-semibold">Daily game limits</h3>
      <p className="mt-1 text-xs text-muted">Set the maximum number of games each learner may play per holiday day. Set a limit to 0 to disable that game.</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <label className="block text-xs text-muted">Chess games per day<input type="number" min="0" max="100" step="1" className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm text-main" value={settings.chess_daily_limit} disabled={loading || saving} onChange={e => setSettings(s => ({ ...s, chess_daily_limit: Number(e.target.value) }))}/></label>
        <label className="block text-xs text-muted">Scrabble games per day<input type="number" min="0" max="100" step="1" className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm text-main" value={settings.scrabble_daily_limit} disabled={loading || saving} onChange={e => setSettings(s => ({ ...s, scrabble_daily_limit: Number(e.target.value) }))}/></label>
      </div>
    </Card>
    {error ? <p role="alert" className="rounded-xl bg-miss/10 p-3 text-sm text-miss">{error}</p> : null}
    {notice ? <p role="status" className="rounded-xl border border-line p-3 text-sm text-clinic">{notice}</p> : null}
    <div className="flex gap-2">
      <Btn className="flex-1" disabled={loading || saving} onClick={() => void save()}>{saving ? "Saving…" : "Save Holiday settings"}</Btn>
      <Btn tone="ghost" disabled={loading || saving} onClick={() => void refresh()}>Refresh</Btn>
    </div>
  </div>;
}
