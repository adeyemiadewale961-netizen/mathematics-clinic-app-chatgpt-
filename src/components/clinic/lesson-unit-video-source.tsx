import { useEffect, useState } from "react";
import { supabase } from "@/lib/auth/supabase-client";
import { Btn } from "@/components/clinic/chrome";
import { PhoneLiveStudio } from "@/components/clinic/phone-live-studio";
import { LessonYoutubeLiveSession } from "@/components/clinic/lesson-youtube-live-session";

type Source = "link" | "record" | "live" | "phone" | "obs";
const input = "mt-2 min-h-11 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm";

function extractYoutubeId(value: string) {
  const raw = value.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return raw;
  return raw.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([A-Za-z0-9_-]{11})/)?.[1] ?? "";
}

export function LessonUnitVideoSource({ unitId, title, caption, onLinked }: {
  unitId: string;
  title: string;
  caption: string;
  onLinked: (youtubeId: string, url: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<Source | null>(null);
  const [link, setLink] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState(title);
  const [uploadCaption, setUploadCaption] = useState(caption);
  const [scheduledAt, setScheduledAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [filePreview, setFilePreview] = useState("");
  useEffect(() => {
    if (!file) { setFilePreview(""); return; }
    const url = URL.createObjectURL(file);
    setFilePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const previewYoutubeId = extractYoutubeId(link);


  const saveLink = async () => {
    const id = extractYoutubeId(link);
    if (!id) { setError("Paste a valid YouTube video link."); return; }
    if (!supabase) { setError("Secure Mathematics Clinic connection is unavailable."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const { error: updateError } = await supabase.from("mc_lesson_units")
        .update({ youtube_video_id: id, video_url: "https://www.youtube.com/watch?v=" + id, updated_at: new Date().toISOString() })
        .eq("id", unitId);
      if (updateError) throw updateError;
      onLinked(id, "https://www.youtube.com/watch?v=" + id);
      setNotice("YouTube link saved to this lesson.");
      setLink("");
      setSource(null);
      setOpen(false);
    } catch (e) { setError(e instanceof Error ? e.message : "The YouTube link could not be saved."); }
    finally { setBusy(false); }
  };

  const stageVideo = async () => {
    if (!supabase || !file) return;
    setBusy(true); setProgress(0); setError(""); setNotice("Creating a private Google Drive upload…");
    try {
      const start = new FormData();
      start.set("action", "start_lesson_video_upload");
      start.set("target_kind", "lesson");
      start.set("lesson_unit_id", unitId);
      start.set("title", uploadTitle.trim() || title.trim() || "Mathematics Clinic lesson");
      start.set("caption", uploadCaption || caption || "");
      start.set("mime_type", file.type || "video/mp4");
      start.set("total_bytes", String(file.size));
      start.set("original_file_name", file.name);
      start.set("tags", "Mathematics Clinic, Mathematics, Lesson");
      if (scheduledAt) start.set("scheduled_at", new Date(scheduledAt).toISOString());
      const { data, error: startError } = await supabase.functions.invoke("clinic-drive-media", { body: start });
      if (startError) throw new Error(startError.message || "Google Drive could not start the upload.");
      if (data?.error) throw new Error(String(data.error));
      const jobId = String(data.job_id || "");
      if (!jobId) throw new Error("The secure upload queue did not return a job ID.");
      let offset = 0;
      const chunkSize = 4 * 1024 * 1024;
      while (offset < file.size) {
        const chunk = file.slice(offset, Math.min(offset + chunkSize, file.size));
        const form = new FormData();
        form.set("action", "upload_lesson_video_chunk");
        form.set("job_id", jobId);
        form.set("offset", String(offset));
        form.set("total", String(file.size));
        form.set("file", chunk, file.name);
        const { data: result, error: uploadError } = await supabase.functions.invoke("clinic-drive-media", { body: form });
        if (uploadError) throw new Error(uploadError.message || "Google Drive upload was interrupted.");
        if (result?.error) throw new Error(String(result.error));
        offset = Number(result?.next_offset ?? file.size);
        setProgress(Math.min(100, Math.round(offset / file.size * 100)));
      }
      setNotice("Video staged privately in Google Drive. The YouTube worker will upload it and link it to this lesson. Check the upload notification centre for its status.");
      setFile(null);
      setSource(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Video upload failed. Keep the original file and retry.");
    } finally { setBusy(false); }
  };

  const choices: Array<[Source, string, string]> = [
    ["link", "Paste YouTube link", "Attach an existing YouTube video"],
    ["record", "Record with phone", "Use this phone camera and microphone"],
    ["live", "Go Live with phone", "Prepare a phone-encoder YouTube stream"],
    ["phone", "Choose from phone", "Select a video already on this device"],
    ["obs", "Go Live with OBS", "Prepare an OBS YouTube stream"],
  ];

  return <section className="rounded-xl border border-clinic/50 p-3">
    <div className="flex items-center justify-between gap-2">
      <div><b className="text-sm">Add video to this lesson</b><p className="mt-1 text-xs text-muted">Choose how you want to teach this unit.</p></div>
      <button type="button" aria-label={open ? "Close video sources" : "Add lesson video"} onClick={() => setOpen(value => !value)} className="grid size-11 shrink-0 place-items-center rounded-full border-2 border-clinic text-2xl font-bold text-clinic">{open ? "×" : "＋"}</button>
    </div>
    {open ? <div className="mt-3">
      <div role="tablist" aria-label="Video source" className="flex gap-2 overflow-x-auto pb-2">
        {choices.map(([key, label]) => <button type="button" role="tab" aria-selected={source===key} key={key} onClick={() => { setSource(key); setError(""); setNotice(""); }} className={"shrink-0 rounded-xl border px-3 py-3 text-xs font-bold " + (source === key ? "border-clinic bg-clinic/10 text-clinic" : "border-line bg-card")}>{label}</button>)}
      </div>
      {source ? <p className="rounded-lg bg-mist p-2 text-xs text-muted">{choices.find(([key])=>key===source)?.[2]}</p> : <p className="rounded-lg bg-mist p-2 text-xs text-muted">Select one video method above. Only that method's controls will appear.</p>}
    </div> : null}
    {source === "link" ? <div className="mt-3"><input className={input} value={link} onChange={e => setLink(e.target.value)} placeholder="Paste YouTube video URL"/>{previewYoutubeId ? <div className="mt-2 aspect-video overflow-hidden rounded-lg bg-black"><iframe className="h-full w-full" src={"https://www.youtube-nocookie.com/embed/"+previewYoutubeId+"?controls=1"} title="YouTube lesson preview" allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowFullScreen/></div> : null}<Btn className="mt-2 w-full" disabled={busy || !link.trim()} onClick={() => void saveLink()}>Save YouTube link to this lesson</Btn></div> : null}
    {source === "record" ? <div className="mt-3"><PhoneLiveStudio isDirector lessonUnitId={unitId} recordingKey={"lesson-"+unitId} initialCaption={uploadCaption} onRecordingReady={(recorded, thumbnail, autoTitle, autoCaption) => { setFile(recorded); setUploadTitle(autoTitle || title); setUploadCaption(autoCaption || caption); setSource("phone"); setNotice("Your phone recording is ready. Review its lesson title and description, then stage it to Google Drive."); }}/></div> : null}
    {source === "phone" ? <div className="mt-3 rounded-xl border border-dashed border-clinic p-3"><label className="block text-sm font-semibold">Choose a video from this phone<input className="mt-2 block w-full text-sm" type="file" accept="video/*" disabled={busy} onChange={e => setFile(e.target.files?.[0] ?? null)}/></label>{filePreview ? <video className="mt-3 max-h-72 w-full rounded-lg bg-black" controls playsInline src={filePreview}/> : null}</div> : null}
    {source === "live" || source === "obs" ? <div className="mt-3"><LessonYoutubeLiveSession lessonUnitId={unitId} initialMode={source === "obs" ? "obs" : "phone"} title={title} caption={caption}/></div> : null}
    {file ? <div className="mt-3 rounded-xl bg-mist p-3"><p className="break-all text-xs font-semibold">{file.name} · {(file.size / 1048576).toFixed(1)} MB</p><label className="mt-2 block text-xs font-semibold">Video title<input className={input} maxLength={100} value={uploadTitle} onChange={e => setUploadTitle(e.target.value)}/></label><label className="mt-2 block text-xs font-semibold">Video description<textarea className={input+" min-h-20"} maxLength={5000} value={uploadCaption} onChange={e => setUploadCaption(e.target.value)}/></label><label className="mt-2 block text-xs font-semibold">YouTube upload time (Nigeria time; leave blank to upload now)<input className={input} type="datetime-local" value={scheduledAt} onChange={e => setScheduledAt(e.target.value)}/></label><Btn className="mt-3 w-full" disabled={busy} onClick={() => void stageVideo()}>{busy ? "Uploading to private Google Drive…" : scheduledAt ? "Schedule YouTube upload" : "Upload now and queue YouTube"}</Btn>{busy ? <div className="mt-2 h-2 overflow-hidden rounded-full bg-card"><div className="h-full bg-clinic" style={{ width: progress + "%" }}/></div> : null}</div> : null}
    {error ? <p role="alert" className="mt-2 text-xs text-miss">{error}</p> : null}
    {notice ? <p role="status" className="mt-2 rounded-lg bg-mist p-2 text-xs">{notice}</p> : null}
  </section>;
}
