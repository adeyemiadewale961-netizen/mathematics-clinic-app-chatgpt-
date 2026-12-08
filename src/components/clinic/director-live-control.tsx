import { useCallback, useEffect, useState } from "react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import {
  connectYoutubeLiveChannel, createYoutubeLive, endYoutubeLive, getYoutubeLiveStreamDetails,
  loadDirectorYoutubeLives, startYoutubeLive, type ClinicLiveBroadcast,
} from "@/lib/clinic/youtube-live";

export function DirectorYoutubeLiveControl() {
  const [items, setItems] = useState<ClinicLiveBroadcast[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [scheduled, setScheduled] = useState(() => {
    const date = new Date(Date.now() + 60 * 60 * 1000);
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date.toISOString().slice(0, 16);
  });
  const [encoder, setEncoder] = useState<{ id: string; address: string; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    setBusy(true); setError("");
    try { setItems(await loadDirectorYoutubeLives()); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Live broadcasts could not be loaded."); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const run = async (task: () => Promise<unknown>, message: string) => {
    setBusy(true); setError(""); setNotice("");
    try { await task(); setNotice(message); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "YouTube Live operation failed."); }
    finally { setBusy(false); }
  };

  const create = () => void run(async () => {
    const result = await createYoutubeLive({ title, description, scheduledStart: new Date(scheduled).toISOString() });
    setTitle(""); setDescription("");
    if (result?.broadcast?.id) {
      const details = await getYoutubeLiveStreamDetails(result.broadcast.id);
      setEncoder({ id: result.broadcast.id, address: details.ingestion_address, key: details.stream_key });
    }
  }, "YouTube broadcast created. Configure the encoder before going live.");

  return <div className="space-y-3">
    <Card>
      <h3 className="font-semibold">Connect Mathematics Clinic YouTube</h3>
      <p className="mt-1 text-sm text-muted">The Director must authorise YouTube Live management. This is separate from the read-only subscription check. Google will ask you to approve the channel permissions.</p>
      <Btn className="mt-3 w-full" disabled={busy} onClick={() => void run(connectYoutubeLiveChannel, "Google authorisation started. Complete the Google screen and return to the app.")}>Connect / authorise YouTube Live</Btn>
    </Card>
    <Card>
      <h3 className="font-semibold">Schedule a live programme</h3>
      <Field className="mt-2" value={title} onChange={event => setTitle(event.target.value)} placeholder="Programme title" aria-label="Live programme title" />
      <Area className="mt-2" value={description} onChange={event => setDescription(event.target.value)} placeholder="Programme description (optional)" aria-label="Live programme description" />
      <label className="mt-2 block text-xs text-muted">Scheduled start (your local time)<input type="datetime-local" className="mt-1 w-full rounded-xl border border-line bg-card p-3 text-sm" value={scheduled} onChange={event => setScheduled(event.target.value)} /></label>
      <Btn className="mt-3 w-full" disabled={busy || title.trim().length < 3 || !scheduled} onClick={create}>Create YouTube broadcast</Btn>
      <p className="mt-2 text-xs text-muted">Broadcasts are created as public YouTube events and can be watched inside Mathematics Clinic. Use OBS or a compatible mobile RTMP encoder to send the camera/video feed; the app does not yet encode camera video itself. The stream key is shown only when the Director requests encoder details.</p>
    </Card>
    {encoder ? <Card>
      <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Encoder setup</h3><Btn tone="ghost" onClick={() => setEncoder(null)}>Hide</Btn></div>
      <p className="mt-2 text-xs text-muted">Keep this stream key private. Enter these details only in your trusted streaming encoder (for example, OBS on a computer or a compatible mobile RTMP encoder). Do not share them with students or viewers.</p>
      <label className="mt-3 block text-xs font-semibold">RTMP server<input readOnly value={encoder.address} className="mt-1 w-full rounded-xl border border-line bg-card p-2 text-xs" /></label>
      <Btn tone="paper" className="mt-2 w-full" onClick={() => void navigator.clipboard?.writeText(encoder.address)}>Copy RTMP server</Btn>
      <label className="mt-3 block text-xs font-semibold">Private stream key<input readOnly type="password" value={encoder.key} className="mt-1 w-full rounded-xl border border-line bg-card p-2 text-xs" /></label>
      <Btn tone="paper" className="mt-2 w-full" onClick={() => void navigator.clipboard?.writeText(encoder.key)}>Copy stream key</Btn>
      <p className="mt-2 text-xs text-muted">Once the encoder is sending video and YouTube detects an active feed, use Go Live below.</p>
    </Card> : null}
    {error ? <p role="alert" className="rounded-xl bg-miss/10 p-3 text-sm text-miss">{error}</p> : null}
    {notice ? <p role="status" className="rounded-xl border border-line p-3 text-sm">{notice}</p> : null}
    <Card>
      <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Broadcast schedule</h3><Btn tone="ghost" disabled={busy} onClick={() => void refresh()}>Refresh</Btn></div>
      {items.length ? items.map(item => <div key={item.id} className="mt-3 rounded-xl border border-line p-3">
        <div className="flex items-start justify-between gap-2"><div><b>{item.title}</b><p className="text-xs text-muted">{new Date(item.scheduled_start).toLocaleString()}</p></div><span className="text-xs font-semibold">{item.status}</span></div>
        <a className="mt-2 inline-block text-xs text-clinic underline" href={item.watch_url} target="_blank" rel="noreferrer">Open YouTube event</a>
        <div className="mt-2 flex flex-wrap gap-2">
          {item.status === "created" ? <Btn tone="paper" disabled={busy} onClick={() => void run(async () => {
            const details = await getYoutubeLiveStreamDetails(item.id);
            setEncoder({ id: item.id, address: details.ingestion_address, key: details.stream_key });
          }, "Encoder details loaded. Keep the stream key private.")}>Show encoder details</Btn> : null}
          {item.status === "created" ? <Btn disabled={busy} onClick={() => void run(async () => { await startYoutubeLive(item.id); setEncoder(null); }, "Broadcast is now live.")}>Go Live</Btn> : null}
          {item.status === "live" ? <Btn tone="miss" disabled={busy} onClick={() => void run(async () => { await endYoutubeLive(item.id); setEncoder(null); }, "Broadcast ended.")}>End broadcast</Btn> : null}
        </div>
      </div>) : <p className="mt-2 text-sm text-muted">No YouTube broadcasts have been scheduled yet.</p>}
    </Card>
  </div>;
}
