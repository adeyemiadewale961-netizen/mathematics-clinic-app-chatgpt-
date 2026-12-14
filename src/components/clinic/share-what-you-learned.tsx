import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Camera, Download, Share2, Square } from "lucide-react";
import { Btn, Card } from "@/components/clinic/chrome";
import { useClinic } from "@/lib/clinic/store";

const LOGO_URL = "/brand/logo.jpg";
const MAX_RECORDING_SECONDS = 90;
const PROMO_CAPTION = "Download on Google Play Store";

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
  const limitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [recording, setRecording] = useState(false);
  const [videoUrl, setVideoUrl] = useState("");
  const [error, setError] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(MAX_RECORDING_SECONDS);

  useEffect(() => () => {
    if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
    if (limitTimerRef.current) clearTimeout(limitTimerRef.current);
    if (countdownRef.current) clearInterval(countdownRef.current);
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
        const captionHeight = Math.max(54, Math.round(canvas.height * 0.075));
        ctx.save();
        ctx.fillStyle = "rgba(0,0,0,0.78)";
        ctx.fillRect(0, canvas.height - captionHeight, canvas.width, captionHeight);
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = "bold " + Math.max(25, Math.round(canvas.width * 0.043)) + "px Arial, sans-serif";
        ctx.fillText(PROMO_CAPTION, canvas.width / 2, canvas.height - captionHeight / 2, canvas.width - 28);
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
        if (limitTimerRef.current) clearTimeout(limitTimerRef.current);
        if (countdownRef.current) clearInterval(countdownRef.current);
        output.getTracks().forEach((track) => track.stop());
        cameraStream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
      };
      recorder.start(250);
      setSecondsLeft(MAX_RECORDING_SECONDS);
      setRecording(true);
      const startedAt = Date.now();
      countdownRef.current = setInterval(() => {
        setSecondsLeft(Math.max(0, MAX_RECORDING_SECONDS - Math.floor((Date.now() - startedAt) / 1000)));
      }, 250);
      limitTimerRef.current = setTimeout(() => {
        if (recorderRef.current?.state === "recording") recorderRef.current.stop();
        setRecording(false);
      }, MAX_RECORDING_SECONDS * 1000);
    } catch (e) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setError(e instanceof Error ? e.message : "Allow camera and microphone access, then try again.");
    }
  }

  function stopRecording() {
    if (limitTimerRef.current) clearTimeout(limitTimerRef.current);
    if (countdownRef.current) clearInterval(countdownRef.current);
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
    const text = `I shared what I learned on Mathematics Clinic!\n${PROMO_CAPTION}`;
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
    <Card><p className="text-sm text-muted">Record up to 90 seconds telling others what you learned. Your moving Mathematics Clinic logo and the “Download on Google Play Store” promotional caption are permanently included in the video. Save it to your phone or share it; it is not uploaded by this feature.</p>
      <div className="relative mt-3 h-[48vh] min-h-[300px] max-h-[620px] w-full overflow-hidden rounded-2xl bg-black">
        <video ref={videoRef} className="absolute inset-0 h-full w-full object-cover" playsInline muted controls={Boolean(videoUrl)} src={videoUrl || undefined} />
        {recording ? <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <style>{`@keyframes mc-logo-roam{0%{left:2%;top:3%}25%{left:75%;top:18%}50%{left:55%;top:78%}75%{left:4%;top:58%}100%{left:2%;top:3%}}`}</style>
          <img src={LOGO_URL} alt="Mathematics Clinic watermark" className="absolute w-24 max-w-[24%] drop-shadow-lg" style={{ animation: "mc-logo-roam 9s linear infinite" }}/>
          <span className="absolute left-3 top-3 rounded-full bg-red-600 px-2 py-1 text-xs font-bold text-white">● REC · {secondsLeft}s</span>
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

  </div>;
}
