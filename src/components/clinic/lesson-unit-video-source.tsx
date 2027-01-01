import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/auth/supabase-client";
import { Btn } from "@/components/clinic/chrome";
import { PhoneLiveStudio } from "@/components/clinic/phone-live-studio";
import { LessonYoutubeLiveSession } from "@/components/clinic/lesson-youtube-live-session";

type Source = "link" | "record" | "live" | "phone" | "obs" | "picture";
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
  const [audioRecording, setAudioRecording] = useState(false);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioPreview, setAudioPreview] = useState("");
  const [imagePrompt, setImagePrompt] = useState("");
  const [generatedImages, setGeneratedImages] = useState<string[]>([]);
  const [selectedImage, setSelectedImage] = useState("");
  const [aiCaption, setAiCaption] = useState("");
  const audioRecorder = useRef<MediaRecorder | null>(null);
  const audioChunks = useRef<Blob[]>([]);
  useEffect(() => {
    if (!file) { setFilePreview(""); return; }
    const url = URL.createObjectURL(file);
    setFilePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const previewYoutubeId = extractYoutubeId(link);
  useEffect(() => {
    if (!audioBlob) { setAudioPreview(""); return; }
    const url = URL.createObjectURL(audioBlob);
    setAudioPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [audioBlob]);

  const startPictureAudio = async () => {
    setError(""); setNotice("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioChunks.current = [];
      const media = new MediaRecorder(stream);
      audioRecorder.current = media;
      media.ondataavailable = event => { if (event.data.size) audioChunks.current.push(event.data); };
      media.onstop = () => {
        const blob = new Blob(audioChunks.current, { type: media.mimeType || "audio/webm" });
        stream.getTracks().forEach(track => track.stop());
        if (!blob.size) { setError("The interview recording is empty."); return; }
        setAudioBlob(blob);
        setNotice("Interview recorded. Listen to it before creating the picture video.");
      };
      media.start(1000);
      setAudioRecording(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Microphone permission was not granted."); }
  };
  const stopPictureAudio = () => {
    if (audioRecorder.current && audioRecorder.current.state !== "inactive") audioRecorder.current.stop();
    setAudioRecording(false);
  };
  const generatePicture = async () => {
    if (!supabase || !imagePrompt.trim()) { setError("Describe the landscape image first."); return; }
    setBusy(true); setError(""); setNotice("Gemini is creating a 16:9 landscape image…");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("clinic-gemini", {
        body: { mode: "image", prompt: "Create one high-quality 16:9 landscape YouTube background image for a Mathematics Clinic counselling/interview audio video. Visual brief: " + imagePrompt.trim() + ". Professional documentary style, clear focal point, no real identifiable people, no logos, and no text." },
      });
      if (invokeError) throw new Error(invokeError.message || "Gemini image generation failed.");
      if (data?.error) throw new Error(String(data.error));
      if (!data?.image?.data) throw new Error("Gemini returned no image. Please try another prompt.");
      const url = "data:" + (data.image.mime_type || "image/png") + ";base64," + data.image.data;
      setGeneratedImages(old => [...old, url]); setSelectedImage(url);
      setNotice("Image generated. Create another version or select this one.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not generate the image."); }
    finally { setBusy(false); }
  };
  const generatePictureCaption = async () => {
    if (!supabase) return;
    setBusy(true); setError(""); setNotice("Gemini is drafting the YouTube caption…");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("clinic-gemini", {
        body: { mode: "text", systemInstruction: "Write a responsible, engaging YouTube caption for Mathematics Clinic. Do not invent allegations or identify a school or person unless the supplied title explicitly names them. Use neutral, factual wording.", prompt: "Create a YouTube title and caption for an anonymous interview/counselling audio. Context: " + title + ". Notes: " + (uploadCaption || caption || "A confidential interview discussing school conduct and learning concerns.") + ". Return a concise title, then the caption." },
      });
      if (invokeError) throw new Error(invokeError.message || "Gemini caption generation failed.");
      if (data?.error) throw new Error(String(data.error));
      if (!data?.text?.trim()) throw new Error("Gemini returned an empty caption.");
      setAiCaption(data.text.trim()); setUploadCaption(data.text.trim());
      setNotice("Caption generated. Edit it or generate another before publishing.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not generate the caption."); }
    finally { setBusy(false); }
  };
  const renderPictureVideo = async () => {
    if (!audioBlob || !selectedImage) { setError("Record the interview and select a generated image first."); return; }
    setBusy(true); setError(""); setNotice("Combining the selected image with the recorded audio…");
    let context: AudioContext | null = null;
    let outputStream: MediaStream | null = null;
    try {
      const image = new Image(); image.src = selectedImage;
      await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error("The selected image could not be loaded.")); });
      const canvas = document.createElement("canvas"); canvas.width = 1280; canvas.height = 720;
      const paint = canvas.getContext("2d");
      if (!paint) throw new Error("This browser cannot prepare the video background.");
      const scale = Math.max(canvas.width / image.width, canvas.height / image.height);
      const width = image.width * scale; const height = image.height * scale;
      paint.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
      const videoStream = canvas.captureStream(30);
      context = new AudioContext();
      const buffer = await context.decodeAudioData(await audioBlob.arrayBuffer());
      const sourceNode = context.createBufferSource(); sourceNode.buffer = buffer;
      const destination = context.createMediaStreamDestination(); sourceNode.connect(destination);
      outputStream = new MediaStream([...videoStream.getVideoTracks(), ...destination.stream.getAudioTracks()]);
      const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find(type => MediaRecorder.isTypeSupported(type));
      const output = new MediaRecorder(outputStream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      output.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      const rendered = new Promise<File>((resolve, reject) => {
        output.onerror = () => reject(new Error("The picture video could not be rendered."));
        output.onstop = () => {
          const blob = new Blob(chunks, { type: output.mimeType || "video/webm" });
          if (!blob.size) { reject(new Error("The generated video is empty.")); return; }
          resolve(new File([blob], "Mathematics-Clinic-Picture-Video.webm", { type: blob.type || "video/webm" }));
        };
      });
      output.start(1000);
      sourceNode.onended = () => { if (output.state !== "inactive") output.stop(); };
      sourceNode.start();
      const file = await rendered;
      setFile(file); setUploadTitle(title.trim() || "Mathematics Clinic interview");
      if (aiCaption) setUploadCaption(aiCaption);
      setNotice("Picture video created: the selected image is the video background and the recording is its audio. Set the upload time below.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not render the picture video."); }
    finally {
      outputStream?.getTracks().forEach(track => track.stop());
      if (context) await context.close().catch(() => undefined);
      setBusy(false);
    }
  };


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
    ["picture", "Picture Video", "Record interview audio, generate a landscape background and make a YouTube video"],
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
    {source === "picture" ? <div className="mt-3 space-y-3 rounded-xl border border-clinic/30 p-3">
      <div><b className="text-sm">Picture Video · anonymous interview</b><p className="mt-1 text-xs text-muted">Record the complete interview first. The audio stays separate until you choose an image and render the final video.</p></div>
      <div className="flex flex-wrap gap-2"><Btn disabled={audioRecording || busy} onClick={() => void startPictureAudio()}>Record interview audio</Btn><Btn tone="miss" disabled={!audioRecording} onClick={stopPictureAudio}>Stop recording</Btn></div>
      {audioRecording ? <p className="text-xs font-semibold text-miss">Recording interview…</p> : null}
      {audioPreview ? <audio controls className="w-full" src={audioPreview}/> : null}
      <label className="block text-xs font-semibold">Describe the YouTube landscape image<input className={input} value={imagePrompt} onChange={e => setImagePrompt(e.target.value)} placeholder="A respectful documentary-style image about school discipline and student welfare"/></label>
      <Btn className="w-full" disabled={busy || !imagePrompt.trim()} onClick={() => void generatePicture()}>Generate another image with Gemini</Btn>
      {generatedImages.length ? <div className="grid grid-cols-2 gap-2">{generatedImages.map((url, index) => <button type="button" key={index} onClick={() => setSelectedImage(url)} className={"overflow-hidden rounded-lg border-2 text-left "+(selectedImage===url?"border-clinic":"border-line")}><img src={url} alt={"Generated landscape option "+(index+1)} className="aspect-video w-full object-cover"/><span className="block p-2 text-xs font-semibold">{selectedImage===url?"Selected":"Use image "+(index+1)}</span></button>)}</div> : null}
      <Btn tone="ghost" className="w-full" disabled={busy} onClick={() => void generatePictureCaption()}>Generate YouTube caption with Gemini</Btn>
      {aiCaption ? <textarea className={input+" min-h-28"} value={aiCaption} onChange={event => {setAiCaption(event.target.value);setUploadCaption(event.target.value);}}/> : null}
      <Btn className="w-full" disabled={busy || !audioBlob || !selectedImage} onClick={() => void renderPictureVideo()}>Create video from selected image + interview audio</Btn>
      <p className="rounded-lg bg-mist p-2 text-xs text-muted">Speaker-by-speaker voice anonymisation is not yet connected. Do not publish an interview as anonymous until that privacy processing is added and checked.</p>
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
