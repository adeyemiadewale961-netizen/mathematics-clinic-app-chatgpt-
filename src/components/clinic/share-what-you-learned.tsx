import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Camera, Download, Share2, Square } from "lucide-react";
import { Btn, Card } from "@/components/clinic/chrome";
import { useClinic } from "@/lib/clinic/store";

const PLAY_URL_KEY = "mc_google_play_url";
const LOGO_URL = "/brand/logo.jpg";

function preferredVideoType() {
  return ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
    .find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

export function ShareWhatYouLearned() {
  const me = useClinic((s) => s.me());
  const pop = useClinic((s) => s.pop);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const animationRef = useRef<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [videoUrl, setVideoUrl] = useState("");
  const [error, setError] = useState("");
  const [playUrl, setPlayUrl] = useState(() => localStorage.getItem(PLAY_URL_KEY) || "");
  const [showLinkSetup, setShowLinkSetup] = useState(false);

  useEffect(() => () => {
    if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  }, [videoUrl]);

  async function startRecording() {
    setError("");
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        throw new Error("Video recording is not supported here. Try a supported browser.");
      }
      const cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 1600 } },
        audio: { echoCancellation: true, noiseSuppression: true }
      });
      streamRef.current = cameraStream;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas) throw new Error("The camera preview is not ready.");
      video.srcObject = cameraStream;
      await video.play();

      const width = 720;
      const height = Math.round(width * (video.videoHeight || 4) / (video.videoWidth || 3));
      canvas.width = width;
      canvas.height = Math.min(1600, Math.max(900, height));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Video watermark could not be prepared.");
      const logo = new Image();
      logo.src = LOGO_URL;
      await new Promise<void>((resolve, reject) => {
        logo.onload = () => resolve();
        logo.onerror = () => reject(new Error("Mathematics Clinic logo could not be loaded."));
      });

      let x = 24, y = 24, dx = 2.2, dy = 1.8;
      const logoWidth = Math.min(112, canvas.width * 0.2);
      const logoHeight = logoWidth * (logo.naturalHeight / logo.naturalWidth || 0.6);
      const drawFrame = () => {
        if (!ctx || !video.videoWidth) {
          animationRef.current = requestAnimationFrame(drawFrame);
          return;
        }
        const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
        const sw = canvas.width / scale, sh = canvas.height / scale;
        const sx = (video.videoWidth - sw) / 2, sy = (video.videoHeight - sh) / 2;
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
        ctx.save();
        ctx.globalAlpha = 0.88;
        ctx.shadowColor = "rgba(0,0,0,.45)";
        ctx.shadowBlur = 10;
        ctx.drawImage(logo, x, y, logoWidth, logoHeight);
        ctx.restore();
        x += dx; y += dy;
        if (x <= 0 || x + logoWidth >= canvas.width) dx *= -1;
        if (y <= 0 || y + logoHeight >= canvas.height) dy *= -1;
        x = Math.max(0, Math.min(canvas.width - logoWidth, x));
        y = Math.max(0, Math.min(canvas.height - logoHeight, y));
        animationRef.current = requestAnimationFrame(drawFrame);
      };
      drawFrame();

      const output = canvas.captureStream(30);
      cameraStream.getAudioTracks().forEach((track) => output.addTrack(track));
      const mimeType = preferredVideoType();
      const recorder = new MediaRecorder(output, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "video/webm" });
        const nextUrl = URL.createObjectURL(blob);
        setVideoUrl((old) => { if (old) URL.revokeObjectURL(old); return nextUrl; });
        if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
        output.getTracks().forEach((track) => track.stop());
        cameraStream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
      };
      recorder.start(250);
      setRecording(true);
    } catch (e) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setError(e instanceof Error ? e.message : "Allow camera and microphone access, then try again.");
    }
  }

  function stopRecording() {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    setRecording(false);
  }

  function downloadVideo() {
    if (!videoUrl) return;
    const a = document.createElement("a");
    a.href = videoUrl;
    a.download = "mathematics-clinic-learning-video.webm";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function shareVideo() {
    if (!videoUrl) return;
    const blob = await (await fetch(videoUrl)).blob();
    const file = new File([blob], "mathematics-clinic-learning-video.webm", { type: blob.type || "video/webm" });
    const text = `I shared what I learned on Mathematics Clinic!${playUrl ? `\nGet the app: ${playUrl}` : ""}`;
    try {
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        await navigator.share({ files: [file], title: "Share what you learned", text });
      } else {
        downloadVideo();
        await navigator.clipboard?.writeText(text);
        setError("The watermarked video was saved to your phone. Open it in your gallery to share.");
      }
    } catch (e) {
      if (e instanceof Error && e.name !== "AbortError") setError(e.message);
    }
  }

  const canEditLink = me?.role === "lead";
  return <div className="space-y-3">
    <div className="flex items-center gap-2"><Btn tone="ghost" onClick={() => pop()}><ArrowLeft className="size-4"/> Back</Btn><h2 className="font-display text-2xl text-navy">Share what you learned</h2></div>
    <Card><p className="text-sm text-muted">Record a short video telling others what you learned. Your Mathematics Clinic logo moves across the video and stays on the saved recording. The video is saved on your phone when you choose Save or Share; it is not uploaded.</p>
      <div className="relative mt-3 h-[48vh] min-h-[300px] max-h-[620px] w-full overflow-hidden rounded-2xl bg-black">
        <video ref={videoRef} className="absolute inset-0 h-full w-full object-cover" playsInline muted controls={Boolean(videoUrl)} src={videoUrl || undefined} />
        {recording ? <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <style>{`@keyframes mc-logo-roam{0%{left:2%;top:3%}25%{left:75%;top:18%}50%{left:55%;top:78%}75%{left:4%;top:58%}100%{left:2%;top:3%}}`}</style>
          <img src={LOGO_URL} alt="Mathematics Clinic watermark" className="absolute w-24 max-w-[24%] drop-shadow-lg" style={{ animation: "mc-logo-roam 9s linear infinite" }}/>
          <span className="absolute left-3 top-3 rounded-full bg-red-600 px-2 py-1 text-xs font-bold text-white">● REC</span>
        </div> : null}
        {!recording && !videoUrl ? <div className="absolute inset-0 grid place-items-center text-center text-white"><div><Camera className="mx-auto size-14"/><p className="mt-2 text-sm font-semibold">Your camera preview will appear here</p></div></div> : null}
      </div>
      <canvas ref={canvasRef} className="hidden" />
      <div className="mt-3 flex flex-wrap gap-2">
        {!recording ? <Btn onClick={() => void startRecording()}><Camera className="size-4"/> Record video</Btn> : <Btn onClick={stopRecording}><Square className="size-4"/> Stop recording</Btn>}
        {videoUrl ? <><Btn tone="ghost" onClick={shareVideo}><Share2 className="size-4"/> Share video</Btn><Btn tone="ghost" onClick={downloadVideo}><Download className="size-4"/> Save to phone</Btn></> : null}
      </div>
      {error ? <p role="status" className="mt-2 text-sm text-red-700">{error}</p> : null}
    </Card>
    <Card><div className="flex items-center justify-between gap-2"><p className="font-semibold">Mathematics Clinic download link</p>{canEditLink ? <Btn tone="ghost" onClick={() => setShowLinkSetup((v) => !v)}>{showLinkSetup ? "Close" : "Set link"}</Btn> : null}</div>
      {playUrl ? <p className="mt-1 break-all text-sm text-muted">{playUrl}</p> : <p className="mt-1 text-sm text-muted">The Director has not added the app download link yet.</p>}
      {canEditLink && showLinkSetup ? <form className="mt-2 flex gap-2" onSubmit={(e) => {e.preventDefault(); const value=(e.currentTarget.elements.namedItem("playUrl") as HTMLInputElement).value.trim(); try { const parsed=new URL(value); if (parsed.protocol !== "https:") throw new Error(); localStorage.setItem(PLAY_URL_KEY,value); setPlayUrl(value); setShowLinkSetup(false); } catch { setError("Enter a valid https:// Google Play listing URL."); } }}><input name="playUrl" defaultValue={playUrl} placeholder="https://play.google.com/store/apps/details?id=…" className="min-w-0 flex-1 rounded-xl border border-line bg-card px-3 text-sm"/><Btn type="submit">Save</Btn></form> : null}
    </Card>
  </div>;
}
