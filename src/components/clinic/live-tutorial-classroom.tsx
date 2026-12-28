import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, LoaderCircle, Mic, MicOff, PhoneOff, Video } from "lucide-react";
import { Btn, Card } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";

type Props = { sessionId: string; title: string; isTeacher: boolean; onLeave: () => void };

export function LiveTutorialClassroom({ sessionId, title, isTeacher, onLeave }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef<any>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const finishRecordingRef = useRef<() => Promise<void>>(async () => undefined);
  const [status, setStatus] = useState("Connecting securely to the classroom…");
  const [error, setError] = useState("");
  const [recordingStatus, setRecordingStatus] = useState(isTeacher ? "Preparing automatic Google Drive recording…" : "");
  const [connected, setConnected] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const mediaElements = useRef(new Map<string, HTMLElement>());

  useEffect(() => {
    let cancelled = false;
    let room: any = null;
    let sdk: any = null;
    let audioContext: AudioContext | null = null;
    let audioDestination: MediaStreamAudioDestinationNode | null = null;
    const audioTrackIds = new Set<string>();
    let canvasFrame = 0;
    let recordingFinish: Promise<void> | null = null;

    const attach = (track: any, participant: any) => {
      if (!stageRef.current || !sdk) return;
      if (track.kind === sdk.Track.Kind.Audio && room?.localParticipant?.identity === participant.identity) return;
      const key = String(participant.identity) + ":" + String(track.sid ?? track.mediaStreamTrack?.id ?? Math.random());
      if (mediaElements.current.has(key)) return;
      const element = track.attach();
      element.autoplay = true;
      if (track.kind === sdk.Track.Kind.Video) {
        element.playsInline = true;
        element.className = "h-full w-full rounded-xl bg-black object-cover";
        const tile = document.createElement("div");
        tile.className = "relative min-h-0 overflow-hidden rounded-xl border border-slate-700 bg-black";
        const label = document.createElement("div");
        label.className = "absolute left-2 top-2 z-10 rounded-lg bg-black/70 px-2 py-1 text-[11px] font-bold text-white";
        label.textContent = participant.name || participant.identity || "Class participant";
        tile.appendChild(element);
        tile.appendChild(label);
        stageRef.current.appendChild(tile);
        mediaElements.current.set(key, tile);
      } else {
        element.muted = false;
        element.style.display = "none";
        document.body.appendChild(element);
        mediaElements.current.set(key, element);
      }
      void element.play?.().catch(() => undefined);
    };
    const detach = (track: any, participant: any) => {
      const key = String(participant.identity) + ":" + String(track.sid ?? track.mediaStreamTrack?.id ?? "");
      const element = mediaElements.current.get(key);
      if (element) {
        if (element instanceof HTMLMediaElement) track.detach(element);
        else { const media = element.querySelector("video"); if (media) track.detach(media); }
        element.remove();
        mediaElements.current.delete(key);
      } else track.detach().forEach((node: HTMLElement) => node.remove());
    };
    const addAudioTrack = (track: any) => {
      if (!isTeacher || !audioContext || !audioDestination || track.kind !== sdk?.Track?.Kind?.Audio) return;
      const mediaTrack = track.mediaStreamTrack as MediaStreamTrack | undefined;
      if (!mediaTrack || audioTrackIds.has(mediaTrack.id)) return;
      audioTrackIds.add(mediaTrack.id);
      try {
        const source = audioContext.createMediaStreamSource(new MediaStream([mediaTrack]));
        source.connect(audioDestination);
      } catch (cause) { setError(cause instanceof Error ? cause.message : "Class audio could not be added to the recording."); }
    };

    const connect = async () => {
      const client = supabase;
      try {
        if (!client) throw new Error("The secure Mathematics Clinic connection is unavailable.");
        const { data, error: tokenError } = await client.functions.invoke("teacher-tutorial-sessions", {
          body: { action: "join", session_id: sessionId },
        });
        if (tokenError || data?.ok !== true || !data?.url || !data?.token) throw new Error(data?.error || "The classroom access token could not be issued.");
        if (cancelled) return;
        setStatus("Loading secure classroom media…");
        const sdkUrl = "https://esm.sh/livekit-client@2.26.3?bundle";
        sdk = await import(/* @vite-ignore */ sdkUrl);
        if (cancelled) return;
        room = new sdk.Room({ adaptiveStream: true, dynacast: true });
        roomRef.current = room;
        if (isTeacher) {
          audioContext = new AudioContext();
          audioDestination = audioContext.createMediaStreamDestination();
          await audioContext.resume();
        }
        room.on(sdk.RoomEvent.TrackSubscribed, (track: any, _publication: any, participant: any) => {
          attach(track, participant);
          addAudioTrack(track);
        });
        room.on(sdk.RoomEvent.TrackUnsubscribed, (track: any, _publication: any, participant: any) => detach(track, participant));
        room.on(sdk.RoomEvent.LocalTrackPublished, (publication: any, participant: any) => {
          if (publication.track) { attach(publication.track, participant); addAudioTrack(publication.track); }
        });
        room.on(sdk.RoomEvent.LocalTrackUnpublished, (publication: any, participant: any) => {
          if (publication.track) detach(publication.track, participant);
        });
        room.on(sdk.RoomEvent.ParticipantConnected, (participant: any) => setStatus((participant.name || "A participant") + " joined the class."));
        room.on(sdk.RoomEvent.ParticipantDisconnected, (participant: any) => setStatus((participant.name || "A participant") + " left the class."));
        room.on(sdk.RoomEvent.Disconnected, () => {
          setConnected(false);
          setStatus("Disconnected from the classroom. Finalising the recording…");
          if (isTeacher && recorderRef.current?.state !== "inactive") {
            void finishRecordingRef.current().catch((cause) => setError(cause instanceof Error ? cause.message : "The recording could not be finalised."));
          }
        });
        await room.connect(data.url, data.token);
        if (cancelled) { await room.disconnect(); return; }
        setConnected(true);
        setStatus("Connected. Allow camera and microphone access to begin teaching.");
        try { await room.localParticipant.setCameraEnabled(true); setCameraOn(true); }
        catch (mediaError) { setError(mediaError instanceof Error ? mediaError.message : "Camera permission was not granted."); }
        try { await room.localParticipant.setMicrophoneEnabled(true); setMicOn(true); }
        catch (mediaError) { setError(mediaError instanceof Error ? mediaError.message : "Microphone permission was not granted."); }
        for (const publication of room.localParticipant.trackPublications.values()) if (publication.track) addAudioTrack(publication.track);
        for (const participant of room.remoteParticipants.values()) {
          for (const publication of participant.trackPublications.values()) {
            if (publication.track && publication.isSubscribed) { attach(publication.track, participant); addAudioTrack(publication.track); }
          }
        }
        if (isTeacher) {
          try {
            if (typeof MediaRecorder === "undefined" || !HTMLCanvasElement.prototype.captureStream) throw new Error("This browser does not support classroom recording. Use the latest Chrome browser.");
            const form = new FormData();
            form.append("action", "start_tutorial_recording_upload");
            form.append("session_id", sessionId);
            const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus") ? "video/webm" : "video/webm";
            form.append("mime_type", mimeType);
            const { data: upload, error: uploadError } = await client.functions.invoke("clinic-drive-media", { body: form });
            if (uploadError || upload?.ok !== true || !upload?.upload_id) throw new Error(upload?.error || "Google Drive recording could not be prepared.");
            const uploadId = String(upload.upload_id);
            const chunkSize = Number(upload.chunk_size) || 8 * 1024 * 1024;
            const canvas = document.createElement("canvas");
            canvas.width = 1280; canvas.height = 720;
            const context = canvas.getContext("2d");
            if (!context) throw new Error("Classroom recording canvas could not be created.");
            const draw = () => {
              if (cancelled) return;
              context.fillStyle = "#07111f"; context.fillRect(0, 0, canvas.width, canvas.height);
              const videos = Array.from(stageRef.current?.querySelectorAll("video") ?? []);
              const columns = videos.length > 1 ? 2 : 1;
              const rows = Math.max(1, Math.ceil(videos.length / columns));
              const tileWidth = canvas.width / columns, tileHeight = canvas.height / rows;
              videos.forEach((video, index) => {
                if (video.readyState < 2) return;
                const x = (index % columns) * tileWidth, y = Math.floor(index / columns) * tileHeight;
                const ratio = Math.max(tileWidth / video.videoWidth, tileHeight / video.videoHeight);
                const width = video.videoWidth * ratio, height = video.videoHeight * ratio;
                context.save(); context.beginPath(); context.rect(x, y, tileWidth, tileHeight); context.clip();
                context.drawImage(video, x + (tileWidth-width)/2, y + (tileHeight-height)/2, width, height);
                context.restore();
              });
              canvasFrame = requestAnimationFrame(draw);
            };
            draw();
            const canvasStream = canvas.captureStream(20);
            const audioTracks = audioDestination?.stream.getAudioTracks() ?? [];
            const combined = new MediaStream([...canvasStream.getVideoTracks(), ...audioTracks]);
            const supported = ["video/webm;codecs=vp8,opus", "video/webm"].find((type) => MediaRecorder.isTypeSupported(type));
            if (!supported) throw new Error("This browser cannot encode the classroom recording format.");
            const recorder = new MediaRecorder(combined, { mimeType: supported, videoBitsPerSecond: 420000, audioBitsPerSecond: 48000 });
            recorderRef.current = recorder;
            let uploadedBytes = 0;
            let pending = new Uint8Array(0);
            let uploadChain: Promise<void> = Promise.resolve();
            let uploadFailure: Error | null = null;
            const sendChunk = async (bytes: Uint8Array, total: string) => {
              const formData = new FormData();
              formData.append("action", "upload_tutorial_recording_chunk");
              formData.append("upload_id", uploadId);
              formData.append("session_id", sessionId);
              const chunkOffset = uploadedBytes;
              formData.append("offset", String(chunkOffset));
              formData.append("total", total);
              formData.append("file", new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: mimeType }), "class-recording.webm");
              const { data: chunkResult, error: chunkError } = await client.functions.invoke("clinic-drive-media", { body: formData });
              if (chunkError && Number(chunkResult?.next_offset) === chunkOffset + bytes.length) {
                uploadedBytes = chunkOffset + bytes.length;
                return;
              }
              if (chunkError || chunkResult?.ok !== true) throw new Error(chunkResult?.error || "A recording chunk could not be saved to Google Drive.");
              if (chunkResult.completed) {
                uploadedBytes = Number(total);
                setRecordingStatus("Recording saved securely in the Mathematics Clinic Google Drive.");
              } else uploadedBytes = Number(chunkResult.next_offset ?? (uploadedBytes + bytes.length));
            };
            recorder.ondataavailable = (event) => {
              if (!event.data.size) return;
              uploadChain = uploadChain.then(async () => {
                const next = new Uint8Array(await event.data.arrayBuffer());
                const merged = new Uint8Array(pending.length + next.length);
                merged.set(pending); merged.set(next, pending.length); pending = merged;
                while (pending.length > chunkSize) {
                  const chunk = pending.slice(0, chunkSize); pending = pending.slice(chunkSize);
                  try { await sendChunk(chunk, "*"); }
                  catch (cause) {
                    const restored = new Uint8Array(chunk.length + pending.length);
                    restored.set(chunk); restored.set(pending, chunk.length); pending = restored;
                    throw cause;
                  }
                  setRecordingStatus("Recording and saving to Google Drive… " + Math.round(uploadedBytes / (1024*1024)) + " MB uploaded");
                }
              }).catch((cause) => { uploadFailure = cause instanceof Error ? cause : new Error("Recording upload failed."); setRecordingStatus("Recording upload interrupted."); setError(uploadFailure.message); });
            };
            recorder.onerror = () => { setError("The browser reported a recording error."); };
            recorder.start(5000);
            const warnBeforeClose = (event: BeforeUnloadEvent) => {
              if (recorder.state !== "inactive") { event.preventDefault(); event.returnValue = ""; }
            };
            window.addEventListener("beforeunload", warnBeforeClose);
            setRecordingStatus("Recording the teacher and student classroom and saving it to Google Drive. Keep this screen open until it is saved.");
            finishRecordingRef.current = () => {
              if (recordingFinish) return recordingFinish;
              recordingFinish = (async () => {
                if (recorder.state !== "inactive") await new Promise<void>((resolve) => {
                  recorder.addEventListener("stop", () => resolve(), { once: true });
                  recorder.stop();
                });
                await uploadChain;
                uploadFailure = null;
                while (pending.length > chunkSize) {
                  const chunk = pending.slice(0, chunkSize); pending = pending.slice(chunkSize);
                  try { await sendChunk(chunk, "*"); }
                  catch (cause) {
                    const restored = new Uint8Array(chunk.length + pending.length);
                    restored.set(chunk); restored.set(pending, chunk.length); pending = restored;
                    throw cause;
                  }
                }
                if (pending.length) {
                  const total = String(uploadedBytes + pending.length);
                  await sendChunk(pending, total);
                  pending = new Uint8Array(0);
                } else if (uploadedBytes === 0) throw new Error("The classroom ended before any recording data was captured.");
                cancelAnimationFrame(canvasFrame);
                window.removeEventListener("beforeunload", warnBeforeClose);
                canvasStream.getTracks().forEach((track) => track.stop());
                setRecordingStatus("Recording saved securely in the Mathematics Clinic Google Drive.");
              })().catch((cause) => {
                recordingFinish = null;
                throw cause;
              });
              return recordingFinish;
            };
            setStatus("You are live. Your class is being recorded automatically.");
          } catch (recordError) {
            setRecordingStatus("Recording could not start.");
            setError(recordError instanceof Error ? recordError.message : "Google Drive recording could not start.");
          }
        } else setStatus("You are live in the classroom.");
      } catch (cause) {
        if (!cancelled) { setError(cause instanceof Error ? cause.message : "The LiveKit classroom could not be opened."); setStatus("Classroom connection failed."); }
      }
    };
    void connect();
    return () => {
      cancelled = true;
      roomRef.current = null;
      if (isTeacher && recorderRef.current?.state !== "inactive") void finishRecordingRef.current().catch(() => undefined);
      try { room?.removeAllListeners?.(); void room?.disconnect?.(); } catch { /* Release local media on teardown. */ }
      if (audioContext) void audioContext.close().catch(() => undefined);
      for (const element of mediaElements.current.values()) element.remove();
      mediaElements.current.clear();
    };
  }, [sessionId, isTeacher]);

  const toggleCamera = async () => {
    const participant = roomRef.current?.localParticipant;
    if (!participant) return;
    setBusy(true); setError("");
    try { await participant.setCameraEnabled(!cameraOn); setCameraOn(!cameraOn); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Camera could not be changed."); }
    finally { setBusy(false); }
  };
  const toggleMic = async () => {
    const participant = roomRef.current?.localParticipant;
    if (!participant) return;
    setBusy(true); setError("");
    try { await participant.setMicrophoneEnabled(!micOn); setMicOn(!micOn); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Microphone could not be changed."); }
    finally { setBusy(false); }
  };
  const leave = async () => {
    setBusy(true); setError("");
    try {
      if (isTeacher) await finishRecordingRef.current();
      await roomRef.current?.disconnect?.();
      roomRef.current = null;
      onLeave();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Recording could not be finalised. Please try leaving again.");
    } finally { setBusy(false); }
  };

  return <div className="space-y-3">
    <Card className="border-clinic/40">
      <div className="flex items-center gap-2"><Video className="size-5 text-clinic"/><div className="min-w-0 flex-1"><h2 className="truncate text-lg font-extrabold text-navy">{title}</h2><p className="text-xs text-muted">{isTeacher ? "Teacher classroom" : "Student classroom"} · LiveKit secure room</p></div><span className={"rounded-full px-2 py-1 text-[10px] font-extrabold " + (connected ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900")}>{connected ? "CONNECTED" : "CONNECTING"}</span></div>
      <p className="mt-2 text-xs font-semibold text-muted">{status}</p>
      {isTeacher ? <p className="mt-2 rounded-lg bg-slate-100 p-2 text-xs font-bold text-slate-900">{recordingStatus}</p> : null}
      <div ref={stageRef} className="mt-3 grid min-h-56 grid-cols-1 gap-2 bg-slate-950 p-2 sm:grid-cols-2" aria-label="Live classroom video tiles">
        {!connected ? <div className="flex min-h-52 items-center justify-center gap-2 text-sm font-semibold text-white"><LoaderCircle className="size-5 animate-spin"/>Connecting…</div> : null}
      </div>
      {error ? <p role="alert" className="mt-2 rounded-lg bg-red-50 p-2 text-xs font-semibold text-red-800">{error}</p> : null}
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Btn tone={cameraOn ? "clinic" : "paper"} disabled={!connected || busy} onClick={() => void toggleCamera()}>{cameraOn ? <Camera className="size-4"/> : <CameraOff className="size-4"/>}{cameraOn ? "Camera on" : "Camera off"}</Btn>
        <Btn tone={micOn ? "clinic" : "paper"} disabled={!connected || busy} onClick={() => void toggleMic()}>{micOn ? <Mic className="size-4"/> : <MicOff className="size-4"/>}{micOn ? "Mic on" : "Mic off"}</Btn>
        <Btn tone="miss" disabled={busy} onClick={() => void leave()}><PhoneOff className="size-4"/>End class</Btn>
      </div>
    </Card>
  </div>;
}
