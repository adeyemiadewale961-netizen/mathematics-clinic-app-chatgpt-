import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Camera, CheckCircle2, Circle, Play, Send, Square, Store } from "lucide-react";
import { Btn } from "@/components/clinic/chrome";
import { useClinic } from "@/lib/clinic/store";
import { downloadApprovedStudentAdvertMedia, listMyStudentAdvertMedia, uploadClinicDriveMedia, type MyStudentAdvertMedia } from "@/lib/clinic/backend-auth";

type VideoFormat = "portrait" | "landscape";

export function ShareWhatYouLearned() {
  const pop = useClinic((s) => s.pop);
  const videoRef = useRef<HTMLVideoElement>(null);
  const previewRef = useRef<HTMLVideoElement>(null);
  const sourceStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const animationRef = useRef<number>(0);
  const chunksRef = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [videoUrl, setVideoUrl] = useState("");
  const [error, setError] = useState("");
  const [format, setFormat] = useState<VideoFormat>("portrait");
  const [showInstructions, setShowInstructions] = useState(false);
  const [busy, setBusy] = useState(false);
  const [media, setMedia] = useState<MyStudentAdvertMedia | null>(null);
  const [statusText, setStatusText] = useState("");

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    const openCamera = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera access is not supported in this app.");
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: format === "portrait" ? 1080 : 1920 }, height: { ideal: format === "portrait" ? 1920 : 1080 } },
          audio: true
        });
        if (!active) { stream.getTracks().forEach((track) => track.stop()); return; }
        sourceStreamRef.current = stream;
        if (previewRef.current) {
          previewRef.current.srcObject = stream;
          await previewRef.current.play();
        }
        setCameraReady(true);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Allow camera and microphone access to show the live preview.");
      }
    };
    void openCamera();
    return () => {
      active = false;
      stream?.getTracks().forEach((track) => track.stop());
      if (sourceStreamRef.current === stream) sourceStreamRef.current = null;
    };
  }, [format]);

  useEffect(() => {
    if (!media?.id || media.review_status !== "pending") return;
    let active = true;
    const refresh = async () => {
      try {
        const rows = await listMyStudentAdvertMedia();
        const next = rows.find((row) => row.id === media.id);
        if (active && next) {
          setMedia(next);
          if (next.review_status === "approved") setStatusText("Approved! Your video can now be shared.");
          if (next.review_status === "rejected") setStatusText("This video was not approved. Please review the admin's note.");
        }
      } catch { /* The user can retry the status check manually. */ }
    };
    const timer = window.setInterval(() => void refresh(), 20000);
    void refresh();
    return () => { active = false; window.clearInterval(timer); };
  }, [media?.id, media?.review_status]);

  useEffect(() => () => {
    cancelAnimationFrame(animationRef.current);
    sourceStreamRef.current?.getTracks().forEach((track) => track.stop());
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  }, [videoUrl]);

  async function startRecording() {
    setError("");
    setStatusText("");
    setMedia(null);
    setRecordSeconds(0);
    if (videoUrl) { URL.revokeObjectURL(videoUrl); setVideoUrl(""); }
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        throw new Error("Video recording is not supported here. Please use the Mathematics Clinic Android app.");
      }
      const source = sourceStreamRef.current ?? await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: format === "portrait" ? 1080 : 1920 }, height: { ideal: format === "portrait" ? 1920 : 1080 } },
        audio: true
      });
      sourceStreamRef.current = source;
      const sourceVideo = document.createElement("video");
      sourceVideo.muted = true;
      sourceVideo.playsInline = true;
      sourceVideo.srcObject = source;
      await sourceVideo.play();

      const width = format === "portrait" ? 1080 : 1920;
      const height = format === "portrait" ? 1920 : 1080;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not prepare the video canvas.");
      const logo = new Image();
      logo.src = "/brand/logo.jpg";
      await new Promise<void>((resolve) => {
        if (logo.complete && logo.naturalWidth) resolve();
        else { logo.onload = () => resolve(); logo.onerror = () => resolve(); }
      });

      const drawFrame = (time: number) => {
        context.fillStyle = "#080d18";
        context.fillRect(0, 0, width, height);
        const sw = sourceVideo.videoWidth || width;
        const sh = sourceVideo.videoHeight || height;
        const scale = Math.max(width / sw, height / sh);
        const dw = sw * scale, dh = sh * scale;
        context.drawImage(sourceVideo, (width - dw) / 2, (height - dh) / 2, dw, dh);

        // Permanent, visibly moving watermark is burned into every recorded frame.
        const margin = Math.max(38, Math.round(width * 0.04));
        const logoWidth = Math.min(Math.round(width * 0.22), 250);
        const logoHeight = logo.naturalWidth ? logoWidth * logo.naturalHeight / logo.naturalWidth : 54;
        const perimeter = 2 * (width + height - 2 * margin);
        let d = (time * 0.15) % perimeter;
        let x = margin, y = margin;
        const top = width - 2 * margin, side = height - 2 * margin;
        if (d < top) x += d;
        else if ((d -= top) < side) { x = width - margin - logoWidth; y += d; }
        else if ((d -= side) < top) { x = width - margin - logoWidth - d; y = height - margin - logoHeight; }
        else { d -= top; x = margin; y = height - margin - logoHeight - d; }
        x = Math.max(margin, Math.min(width - margin - logoWidth, x));
        y = Math.max(margin, Math.min(height - margin - logoHeight, y));
        context.save();
        context.globalAlpha = 0.96;
        if (logo.naturalWidth) context.drawImage(logo, x, y, logoWidth, logoHeight);
        else {
          context.fillStyle = "rgba(4,15,38,.9)";
          context.fillRect(x, y, logoWidth, 54);
          context.fillStyle = "#fff";
          context.font = "bold 26px sans-serif";
          context.fillText("MATHEMATICS CLINIC", x + 8, y + 35, logoWidth - 16);
        }
        context.restore();

        // Brand and app-store callouts remain visible throughout the clip.
        const headerH = Math.round(height * 0.075);
        context.fillStyle = "rgba(2,8,23,.72)";
        context.fillRect(0, 0, width, headerH);
        context.fillStyle = "#fff";
        context.textAlign = "center";
        context.font = "bold " + Math.round(width * 0.043) + "px sans-serif";
        context.fillText("MATHEMATICS CLINIC", width / 2, headerH * 0.62);
        const footerH = Math.round(height * 0.095);
        context.fillStyle = "rgba(2,8,23,.78)";
        context.fillRect(0, height - footerH, width, footerH);
        const badgeY = height - footerH + Math.round(footerH * 0.22);
        const badgeW = Math.round(width * 0.37), badgeH = Math.round(footerH * 0.58), gap = Math.round(width * 0.035);
        const startX = (width - (badgeW * 2 + gap)) / 2;
        for (let n = 0; n < 2; n++) {
          const bx = startX + n * (badgeW + gap);
          context.fillStyle = "#fff";
          context.beginPath();
          context.roundRect(bx, badgeY, badgeW, badgeH, 14);
          context.fill();
          context.fillStyle = "#101827";
          context.textAlign = "center";
          context.font = "bold " + Math.round(width * 0.022) + "px sans-serif";
          context.fillText(n === 0 ? "▶  Google Play Store" : "●  Apple App Store", bx + badgeW / 2, badgeY + badgeH * 0.62);
        }
        animationRef.current = requestAnimationFrame(drawFrame);
      };
      animationRef.current = requestAnimationFrame(drawFrame);

      const canvasStream = canvas.captureStream(30);
      source.getAudioTracks().forEach((track) => canvasStream.addTrack(track));
      if (videoRef.current) {
        videoRef.current.srcObject = canvasStream;
        videoRef.current.src = "";
        videoRef.current.muted = true;
        await videoRef.current.play();
      }
      const mimeType = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(canvasStream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        cancelAnimationFrame(animationRef.current);
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "video/webm" });
        setVideoUrl(URL.createObjectURL(blob));
        source.getTracks().forEach((track) => track.stop());
        canvasStream.getTracks().forEach((track) => track.stop());
        sourceStreamRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
      };
      recorder.start(1000);
      setRecording(true);
      const started = Date.now();
      const timer = window.setInterval(() => setRecordSeconds(Math.floor((Date.now() - started) / 1000)), 500);
      recorder.addEventListener("stop", () => window.clearInterval(timer), { once: true });
    } catch (cause) {
      sourceStreamRef.current?.getTracks().forEach((track) => track.stop());
      sourceStreamRef.current = null;
      setError(cause instanceof Error ? cause.message : "Allow camera and microphone access, then try again.");
    }
  }

  function stopRecording() {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    setRecording(false);
  }

  async function submitForApproval() {
    if (!videoUrl || recording || busy) return;
    setBusy(true);
    setError("");
    try {
      const blob = await (await fetch(videoUrl)).blob();
      const file = new File([blob], "mathematics-clinic-student-advert-" + Date.now() + ".webm", { type: "video/webm" });
      const saved = await uploadClinicDriveMedia(file, "advert_video");
      const row: MyStudentAdvertMedia = { id: saved.id, file_name: saved.file_name, mime_type: saved.mime_type, size_bytes: saved.size_bytes, review_status: "pending", created_at: saved.created_at };
      setMedia(row);
      setStatusText("Video submitted successfully. Awaiting admin review.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The video could not be submitted for approval.");
    } finally { setBusy(false); }
  }

  async function refreshApproval() {
    if (!media) return;
    setBusy(true);
    try {
      const rows = await listMyStudentAdvertMedia();
      const next = rows.find((row) => row.id === media.id);
      if (!next) throw new Error("The submitted video is not in your review list yet.");
      setMedia(next);
      setStatusText(next.review_status === "approved" ? "Approved! Your video can now be shared."
        : next.review_status === "rejected" ? "This video was not approved. See the admin's note below."
        : "Your video is still awaiting admin review.");
      setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not check approval status."); }
    finally { setBusy(false); }
  }

  async function shareApprovedVideo() {
    if (!media || media.review_status !== "approved" || busy) return;
    setBusy(true);
    try {
      const blob = await downloadApprovedStudentAdvertMedia(media.id);
      const file = new File([blob], media.file_name || "mathematics-clinic-approved-video.webm", { type: blob.type || "video/webm" });
      const caption = "Download Mathematics Clinic on Google Play Store or Apple App Store to learn, compete and improve in mathematics.";
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        await navigator.share({ files: [file], title: "Mathematics Clinic · What I learned", text: caption });
      } else {
        throw new Error("Sharing this approved video requires a device that supports video sharing. The video has not been shared.");
      }
    } catch (cause) {
      if (!(cause instanceof Error && cause.name === "AbortError")) setError(cause instanceof Error ? cause.message : "Sharing failed.");
    } finally { setBusy(false); }
  }

  return <div className="fixed inset-0 z-50 flex flex-col bg-black text-white">
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/15 px-3 py-2">
      <button type="button" onClick={() => pop()} className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm font-semibold"><ArrowLeft className="size-5"/> Back</button>
      <div className="text-center"><p className="text-base font-extrabold tracking-wide">MATHEMATICS CLINIC</p><p className="text-[10px] text-white/70">Share what you learned</p></div>
      <button type="button" onClick={() => setShowInstructions(true)} className="rounded-lg px-2 py-2 text-xs font-semibold">How to</button>
    </div>
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-2 py-2">
      <div className="flex w-full max-w-3xl items-center justify-center gap-2">
        <button type="button" disabled={recording || Boolean(videoUrl)} onClick={() => setFormat("portrait")} className={"rounded-lg border px-3 py-1.5 text-xs font-bold " + (format === "portrait" ? "border-white bg-white text-black" : "border-white/30 text-white")}>9:16 Shorts</button>
        <button type="button" disabled={recording || Boolean(videoUrl)} onClick={() => setFormat("landscape")} className={"rounded-lg border px-3 py-1.5 text-xs font-bold " + (format === "landscape" ? "border-white bg-white text-black" : "border-white/30 text-white")}>16:9 YouTube</button>
      </div>
      <div className="relative flex min-h-0 w-full flex-1 items-center justify-center">
        {videoUrl ? <video ref={videoRef} className={"max-h-full max-w-full rounded-xl bg-slate-950 object-contain " + (format === "portrait" ? "h-full aspect-[9/16]" : "w-full aspect-video")} playsInline controls src={videoUrl} /> : <video ref={previewRef} className={"max-h-full max-w-full rounded-xl bg-slate-950 object-contain " + (format === "portrait" ? "h-full aspect-[9/16]" : "w-full aspect-video")} playsInline muted autoPlay /> }
        {recording ? <div className="pointer-events-none absolute left-4 top-4 flex items-center gap-2 rounded-full bg-red-600 px-3 py-1.5 text-xs font-bold shadow-lg"><Circle className="size-3 fill-white"/> RECORDING · {recordSeconds}s</div> : null}
        {!recording && !videoUrl && !cameraReady ? <div className="pointer-events-none absolute text-center text-sm text-white/75"><Camera className="mx-auto mb-2 size-10"/><p>Opening camera preview…</p></div> : null}
      </div>
      <div className="flex w-full max-w-3xl shrink-0 flex-wrap items-center justify-center gap-2 pb-1">
        {!recording && !videoUrl && !media ? <Btn onClick={() => void startRecording()}><Camera className="size-4"/> Record video</Btn> : null}
        {recording ? <Btn tone="miss" onClick={stopRecording}><Square className="size-4"/> Stop recording</Btn> : null}
        {videoUrl && !media ? <><Btn tone="ghost" onClick={() => { if(videoRef.current) { videoRef.current.currentTime=0; void videoRef.current.play(); } }}><Play className="size-4"/> Rewatch</Btn><Btn onClick={() => void submitForApproval()} disabled={busy}><Send className="size-4"/>{busy ? "Submitting…" : "Send for approval"}</Btn></> : null}
        {media ? <><Btn tone="ghost" onClick={() => void refreshApproval()} disabled={busy}>Check approval</Btn>{media.review_status === "approved" ? <Btn onClick={() => void shareApprovedVideo()} disabled={busy}><Store className="size-4"/> Share approved video</Btn> : null}</> : null}
      </div>
      {media ? <div className="w-full max-w-3xl rounded-xl border border-white/20 bg-white/10 p-3 text-center">
        <p className="text-sm font-bold">{media.review_status === "approved" ? <><CheckCircle2 className="mr-1 inline size-4"/> Approved — sharing unlocked</> : media.review_status === "rejected" ? "Not approved" : "Submitted — awaiting admin approval"}</p>
        <p className="mt-1 text-xs text-white/80">{statusText}</p>
        {media.review_note ? <p className="mt-1 text-xs">Admin note: {media.review_note}</p> : null}
      </div> : null}
      <p className="shrink-0 text-center text-[11px] text-white/75">Videos are reviewed by an administrator before sharing is unlocked.</p>
      {error ? <p role="alert" className="w-full max-w-3xl rounded-lg bg-red-950 p-2 text-center text-xs text-red-100">{error}</p> : null}
    </div>
    {showInstructions ? <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/80 p-5">
      <div className="w-full max-w-md rounded-2xl bg-white p-5 text-slate-900 shadow-2xl">
        <h3 className="text-xl font-extrabold">Record and submit your video</h3>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm"><li>Record a short video about what you learned.</li><li>Stop recording, then play it back and rewatch it.</li><li>If you are happy with it, tap Send for approval.</li><li>You cannot share the video until an administrator approves it.</li></ol>
        <p className="mt-3 text-xs text-slate-600">The Mathematics Clinic watermark moves around the video. The Clinic name and app-store labels are included in the recording.</p>
        <button type="button" onClick={() => setShowInstructions(false)} className="mt-4 w-full rounded-xl bg-slate-900 px-4 py-3 font-bold text-white">OK, continue</button>
      </div>
    </div> : null}
  </div>;
}
