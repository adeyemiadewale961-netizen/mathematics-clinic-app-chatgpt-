import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Camera, Download, Share2, Square } from "lucide-react";
import { Btn, Card } from "@/components/clinic/chrome";
import { useClinic } from "@/lib/clinic/store";

const PLAY_URL_KEY = "mc_google_play_url";
type VideoFormat = "portrait" | "landscape";

export function ShareWhatYouLearned() {
  const me = useClinic((s) => s.me());
  const pop = useClinic((s) => s.pop);
  const videoRef = useRef<HTMLVideoElement>(null);
  const sourceStreamRef = useRef<MediaStream | null>(null);
  const outputStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const animationRef = useRef<number>(0);
  const chunksRef = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const [videoUrl, setVideoUrl] = useState("");
  const [error, setError] = useState("");
  const [format, setFormat] = useState<VideoFormat>("portrait");
  const [playUrl, setPlayUrl] = useState(() => localStorage.getItem(PLAY_URL_KEY) || "");
  const [showLinkSetup, setShowLinkSetup] = useState(false);

  useEffect(() => () => {
    cancelAnimationFrame(animationRef.current);
    sourceStreamRef.current?.getTracks().forEach((track) => track.stop());
    outputStreamRef.current?.getTracks().forEach((track) => track.stop());
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  }, [videoUrl]);

  async function startRecording() {
    setError("");
    if (videoUrl) { URL.revokeObjectURL(videoUrl); setVideoUrl(""); }
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        throw new Error("Video recording is not supported here. Try the Mathematics Clinic Android app.");
      }
      const source = await navigator.mediaDevices.getUserMedia({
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
        const sourceWidth = sourceVideo.videoWidth || width;
        const sourceHeight = sourceVideo.videoHeight || height;
        const scale = Math.max(width / sourceWidth, height / sourceHeight);
        const drawWidth = sourceWidth * scale;
        const drawHeight = sourceHeight * scale;
        context.drawImage(sourceVideo, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);

        // The watermark is drawn into every canvas frame, so it remains embedded in saved and shared video files.
        const perimeter = 2 * (width + height);
        const distance = (time * 0.075) % perimeter;
        const margin = Math.max(34, Math.round(width * 0.035));
        const logoWidth = Math.min(Math.round(width * 0.23), 260);
        const logoHeight = logo.naturalWidth ? logoWidth * (logo.naturalHeight / logo.naturalWidth) : 54;
        let x = margin, y = margin;
        if (distance < width) { x += distance; }
        else if (distance < width + height) { x = width - margin - logoWidth; y += distance - width; }
        else if (distance < 2 * width + height) { x = width - margin - logoWidth - (distance - width - height); y = height - margin - logoHeight; }
        else { x = margin; y = height - margin - logoHeight - (distance - 2 * width - height); }
        x = Math.max(margin, Math.min(width - logoWidth - margin, x));
        y = Math.max(margin, Math.min(height - logoHeight - margin, y));
        context.save();
        context.globalAlpha = 0.88;
        if (logo.naturalWidth) {
          context.drawImage(logo, x, y, logoWidth, logoHeight);
        } else {
          context.fillStyle = "rgba(4, 15, 38, .78)";
          context.fillRect(x, y, logoWidth, 54);
          context.fillStyle = "#ffffff";
          context.font = "bold 28px sans-serif";
          context.fillText("MATHEMATICS CLINIC", x + 8, y + 35, logoWidth - 16);
        }
        context.restore();
        animationRef.current = requestAnimationFrame(drawFrame);
      };
      animationRef.current = requestAnimationFrame(drawFrame);

      const canvasStream = canvas.captureStream(30);
      source.getAudioTracks().forEach((track) => canvasStream.addTrack(track));
      outputStreamRef.current = canvasStream;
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
        outputStreamRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
      };
      recorder.start(1000);
      setRecording(true);
    } catch (e) {
      sourceStreamRef.current?.getTracks().forEach((track) => track.stop());
      outputStreamRef.current?.getTracks().forEach((track) => track.stop());
      sourceStreamRef.current = null;
      outputStreamRef.current = null;
      setError(e instanceof Error ? e.message : "Allow camera and microphone access, then try again.");
    }
  }

  function stopRecording() {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    setRecording(false);
  }

  async function shareVideo() {
    if (!videoUrl) return;
    const blob = await (await fetch(videoUrl)).blob();
    const file = new File([blob], "mathematics-clinic-what-i-learned.webm", { type: blob.type || "video/webm" });
    const caption = "Download on Google Play Store to learn, compete and improve in mathematics.";
    const text = caption + (playUrl ? "\n" + playUrl : "");
    try {
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        await navigator.share({ files: [file], title: "Share what you learned · Mathematics Clinic", text });
      } else {
        const a = document.createElement("a"); a.href = videoUrl; a.download = file.name; a.click();
        await navigator.clipboard?.writeText(text);
        setError("Video saved. The sharing caption has been copied so you can paste it when sharing.");
      }
    } catch (e) {
      if (e instanceof Error && e.name !== "AbortError") setError(e.message);
    }
  }

  const saveVideo = () => {
    if (!videoUrl) return;
    const a = document.createElement("a"); a.href = videoUrl; a.download = "mathematics-clinic-what-i-learned.webm"; a.click();
  };
  const canEditLink = me?.role === "lead";
  return <div className="space-y-3">
    <div className="flex items-center gap-2"><Btn tone="ghost" onClick={() => pop()}><ArrowLeft className="size-4"/> Back</Btn><h2 className="font-display text-2xl text-navy">Share what you learned</h2></div>
    <Card>
      <p className="text-sm text-muted">Create a short video for YouTube Shorts, TikTok, Instagram and WhatsApp. The moving Mathematics Clinic watermark is embedded in the recorded video.</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" disabled={recording} onClick={() => setFormat("portrait")} className={"min-h-12 rounded-xl border-2 px-3 text-sm font-bold " + (format === "portrait" ? "border-clinic bg-clinic/10 text-clinic" : "border-line bg-card text-ink")}>9:16 · Shorts / Reels</button>
        <button type="button" disabled={recording} onClick={() => setFormat("landscape")} className={"min-h-12 rounded-xl border-2 px-3 text-sm font-bold " + (format === "landscape" ? "border-clinic bg-clinic/10 text-clinic" : "border-line bg-card text-ink")}>16:9 · YouTube</button>
      </div>
      <video ref={videoRef} className={"mx-auto mt-3 max-h-[62dvh] rounded-xl bg-black object-contain " + (format === "portrait" ? "aspect-[9/16] w-auto max-w-full" : "aspect-video w-full")} playsInline muted controls src={videoUrl || undefined} />
      <div className="mt-3 flex flex-wrap gap-2">
        {!recording ? <Btn onClick={() => void startRecording()}><Camera className="size-4"/> Record {format === "portrait" ? "portrait" : "landscape"} video</Btn> : <Btn onClick={stopRecording}><Square className="size-4"/> Stop recording</Btn>}
        {videoUrl ? <><Btn tone="ghost" onClick={() => void shareVideo()}><Share2 className="size-4"/> Share video + caption</Btn><Btn tone="ghost" onClick={saveVideo}><Download className="size-4"/> Save video</Btn></> : null}
      </div>
      {error ? <p role="status" className="mt-2 text-sm text-red-700">{error}</p> : null}
      <p className="mt-2 text-xs text-muted">The video is saved locally unless you choose to share it. The watermark is part of the actual video file.</p>
    </Card>
    <Card><div className="flex items-center justify-between gap-2"><p className="font-semibold">Mathematics Clinic download link</p>{canEditLink ? <Btn tone="ghost" onClick={() => setShowLinkSetup((v) => !v)}>{showLinkSetup ? "Close" : "Set link"}</Btn> : null}</div>
      {playUrl ? <p className="mt-1 break-all text-sm text-muted">{playUrl}</p> : <p className="mt-1 text-sm text-muted">No published Google Play link yet. The caption will be shared without a link.</p>}
      {canEditLink && showLinkSetup ? <form className="mt-2 flex gap-2" onSubmit={(e) => {e.preventDefault(); const value=(e.currentTarget.elements.namedItem("playUrl") as HTMLInputElement).value.trim(); try { if (!value) { localStorage.removeItem(PLAY_URL_KEY); setPlayUrl(""); setShowLinkSetup(false); return; } const parsed=new URL(value); if (parsed.protocol !== "https:") throw new Error(); localStorage.setItem(PLAY_URL_KEY,value); setPlayUrl(value); setShowLinkSetup(false); } catch { setError("Enter a valid https:// Google Play listing URL."); } }}><input name="playUrl" defaultValue={playUrl} placeholder="https://play.google.com/store/apps/details?id=…" className="min-w-0 flex-1 rounded-xl border border-line bg-card px-3 text-sm"/><Btn type="submit">Save</Btn></form> : null}
    </Card>
  </div>;
}
