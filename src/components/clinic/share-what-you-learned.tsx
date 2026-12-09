import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Camera, Download, Share2, Square } from "lucide-react";
import { Btn, Card } from "@/components/clinic/chrome";
import { useClinic } from "@/lib/clinic/store";

const PLAY_URL_KEY = "mc_google_play_url";

export function ShareWhatYouLearned() {
  const me = useClinic((s) => s.me());
  const pop = useClinic((s) => s.pop);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const [videoUrl, setVideoUrl] = useState("");
  const [error, setError] = useState("");
  const [playUrl, setPlayUrl] = useState(() => localStorage.getItem(PLAY_URL_KEY) || "");
  const [showLinkSetup, setShowLinkSetup] = useState(false);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  }, [videoUrl]);

  async function startRecording() {
    setError("");
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        throw new Error("Video recording is not supported here. Try a supported browser.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: true });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "video/webm" });
        setVideoUrl(URL.createObjectURL(blob));
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      };
      recorder.start();
      setRecording(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Allow camera and microphone access, then try again.");
    }
  }

  function stopRecording() {
    recorderRef.current?.stop();
    setRecording(false);
  }

  async function shareVideo() {
    if (!videoUrl) return;
    const blob = await (await fetch(videoUrl)).blob();
    const file = new File([blob], "what-i-learned.webm", { type: blob.type || "video/webm" });
    const text = `I shared what I learned on Mathematics Clinic!${playUrl ? `\nGet the app: ${playUrl}` : ""}`;
    try {
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        await navigator.share({ files: [file], title: "Share what you learned", text });
      } else {
        const a = document.createElement("a"); a.href = videoUrl; a.download = file.name; a.click();
        await navigator.clipboard?.writeText(text);
        setError("Video downloaded. Share it from your device and include the app link.");
      }
    } catch (e) {
      if (e instanceof Error && e.name !== "AbortError") setError(e.message);
    }
  }

  const canEditLink = me?.role === "lead";
  return <div className="space-y-3">
    <div className="flex items-center gap-2"><Btn tone="ghost" onClick={() => pop()}><ArrowLeft className="size-4"/> Back</Btn><h2 className="font-display text-2xl text-navy">Share what you learned</h2></div>
    <Card><p className="text-sm text-muted">Record a short video telling others what you learned. It stays on your device until you choose to share it. Mathematics Clinic does not upload or publish the video.</p>
      <video ref={videoRef} className="mt-3 aspect-video w-full rounded-xl bg-black" playsInline muted controls src={videoUrl || undefined} />
      <div className="mt-3 flex flex-wrap gap-2">
        {!recording ? <Btn onClick={() => void startRecording()}><Camera className="size-4"/> Record video</Btn> : <Btn onClick={stopRecording}><Square className="size-4"/> Stop recording</Btn>}
        {videoUrl ? <><Btn tone="ghost" onClick={() => void shareVideo()}><Share2 className="size-4"/> Share video</Btn><Btn tone="ghost" onClick={() => { const a=document.createElement("a");a.href=videoUrl;a.download="what-i-learned.webm";a.click(); }}><Download className="size-4"/> Save video</Btn></> : null}
      </div>
      {error ? <p role="status" className="mt-2 text-sm text-red-700">{error}</p> : null}
    </Card>
    <Card><div className="flex items-center justify-between gap-2"><p className="font-semibold">Mathematics Clinic download link</p>{canEditLink ? <Btn tone="ghost" onClick={() => setShowLinkSetup((v) => !v)}>{showLinkSetup ? "Close" : "Set link"}</Btn> : null}</div>
      {playUrl ? <p className="mt-1 break-all text-sm text-muted">{playUrl}</p> : <p className="mt-1 text-sm text-muted">The Director has not added the app download link yet.</p>}
      {canEditLink && showLinkSetup ? <form className="mt-2 flex gap-2" onSubmit={(e) => {e.preventDefault(); const value=(e.currentTarget.elements.namedItem("playUrl") as HTMLInputElement).value.trim(); try { const parsed=new URL(value); if (parsed.protocol !== "https:") throw new Error(); localStorage.setItem(PLAY_URL_KEY,value); setPlayUrl(value); setShowLinkSetup(false); } catch { setError("Enter a valid https:// Google Play listing URL."); } }}><input name="playUrl" defaultValue={playUrl} placeholder="https://play.google.com/store/apps/details?id=…" className="min-w-0 flex-1 rounded-xl border border-line bg-card px-3 text-sm"/><Btn type="submit">Save</Btn></form> : null}
    </Card>
  </div>;
}
