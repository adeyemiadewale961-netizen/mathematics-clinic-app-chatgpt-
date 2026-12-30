import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, LoaderCircle, Mic, MicOff, PhoneOff, Video, MessageCircle, Send, Users, Trash2 } from "lucide-react";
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
  const teacherIdRef = useRef("");
  const [micLocked, setMicLocked] = useState(false);
  const [remotePeople, setRemotePeople] = useState<Array<{id:string;name:string}>>([]);
  const [commentMode, setCommentMode] = useState<"open"|"read_only"|"hidden">("hidden");
  const [comments, setComments] = useState<Array<{id:string;author_user_id:string;author_display_name:string;body:string;created_at:string}>>([]);
  const [commentDraft, setCommentDraft] = useState("");
  const [commentBusy, setCommentBusy] = useState(false);
  const [commentError, setCommentError] = useState("");

  useEffect(() => {
    let cancelled = false;
    let room: any = null;
    let sdk: any = null;
    let audioContext: AudioContext | null = null;
    let audioDestination: MediaStreamAudioDestinationNode | null = null;
    const audioTrackIds = new Set<string>();
    let canvasFrame = 0;
    let recordingFinish: Promise<void> | null = null;
    let safetyFrameTimer: number | null = null;
    let safetyAudioRecorder: MediaRecorder | null = null;
    const safetyStartedAt = Date.now();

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
        teacherIdRef.current = String(data.teacher_user_id ?? "");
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
        const refreshPeople = () => setRemotePeople(Array.from(room.remoteParticipants.values()).map((person:any)=>({id:String(person.identity),name:String(person.name||person.identity)})));
        room.on(sdk.RoomEvent.ParticipantConnected, (participant: any) => { refreshPeople(); setStatus((participant.name || "A participant") + " joined the class."); });
        room.on(sdk.RoomEvent.ParticipantDisconnected, (participant: any) => { refreshPeople(); setStatus((participant.name || "A participant") + " left the class."); });
        room.on(sdk.RoomEvent.DataReceived, async (payload: Uint8Array, participant: any, _kind: any, topic?: string) => {
          if (isTeacher || topic !== "clinic-mic-control" || !participant || String(participant.identity) !== teacherIdRef.current) return;
          try {
            const command = JSON.parse(new TextDecoder().decode(payload)) as {target?:string;enabled?:boolean};
            if (command.target === "*" || command.target === String(room.localParticipant.identity)) {
              const enabled = Boolean(command.enabled);
              await room.localParticipant.setMicrophoneEnabled(enabled);
              setMicOn(enabled);
              setMicLocked(!enabled);
              setStatus(enabled ? "Your teacher has invited you to speak. Your microphone is on." : "Your teacher has muted your microphone.");
            }
          } catch { /* Ignore malformed room-control packets. */ }
        });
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
        refreshPeople();
        if (isTeacher && audioDestination && typeof MediaRecorder !== "undefined") {
          try {
            const audioMime = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg"].find((type) => MediaRecorder.isTypeSupported(type));
            if (audioMime) {
              safetyAudioRecorder = new MediaRecorder(audioDestination.stream, { mimeType: audioMime, audioBitsPerSecond: 32000 });
              safetyAudioRecorder.ondataavailable = async (event) => {
                if (!event.data.size || cancelled) return;
                try {
                  const bytes = new Uint8Array(await event.data.arrayBuffer());
                  let binary = "";
                  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
                  const { data: moderation, error: moderationError } = await client.functions.invoke("video-safety-monitor", {
                    body: { action: "analyze_segment", source_kind: "live_tutorial", source_id: sessionId, title, audio_base64: btoa(binary), audio_mime_type: audioMime.split(";")[0], elapsed_ms: Math.max(0, Date.now() - safetyStartedAt - 10000) },
                  });
                  if (moderationError || moderation?.ok !== true) console.warn("Tutorial audio safety review will retry on the next segment.");
                  if (moderation?.flagged === true) {
                    setError("AI detected a potential safety violation. The classroom has been stopped and the Global Director has been notified for review.");
                    setStatus("Classroom stopped for safeguarding review.");
                    await room?.disconnect();
                  }
                } catch { /* Safety review retries with the next short audio segment. */ }
              };
              safetyAudioRecorder.start(10000);
            }
          } catch { /* Video monitoring remains active if audio capture is unsupported. */ }
          safetyFrameTimer = window.setInterval(() => {
            if (cancelled || document.visibilityState === "hidden") return;
            const videos = Array.from(stageRef.current?.querySelectorAll("video") ?? []).filter((video) => video.readyState >= 2 && video.videoWidth > 0);
            if (!videos.length) return;
            const canvas = document.createElement("canvas");
            canvas.width = 640; canvas.height = 360;
            const context = canvas.getContext("2d");
            if (!context) return;
            context.fillStyle = "#07111f"; context.fillRect(0, 0, canvas.width, canvas.height);
            const columns = videos.length > 1 ? 2 : 1;
            const rows = Math.max(1, Math.ceil(videos.length / columns));
            const tileWidth = canvas.width / columns, tileHeight = canvas.height / rows;
            videos.slice(0, 4).forEach((video, index) => {
              const scale = Math.max(tileWidth / video.videoWidth, tileHeight / video.videoHeight);
              const width = video.videoWidth * scale, height = video.videoHeight * scale;
              const x = (index % columns) * tileWidth, y = Math.floor(index / columns) * tileHeight;
              context.save(); context.beginPath(); context.rect(x, y, tileWidth, tileHeight); context.clip();
              context.drawImage(video, x + (tileWidth - width) / 2, y + (tileHeight - height) / 2, width, height);
              context.restore();
            });
            canvas.toBlob(async (blob) => {
              if (!blob || cancelled) return;
              try {
                const dataUrl = await new Promise<string>((resolve, reject) => {
                  const reader = new FileReader();
                  reader.onload = () => resolve(String(reader.result ?? ""));
                  reader.onerror = () => reject(new Error("Frame encoding failed."));
                  reader.readAsDataURL(blob);
                });
                const { data: moderation, error: moderationError } = await client.functions.invoke("video-safety-monitor", {
                  body: { action: "analyze_segment", source_kind: "live_tutorial", source_id: sessionId, title, image_base64: dataUrl.split(",")[1] ?? "", image_mime_type: "image/jpeg", elapsed_ms: Math.max(0, Date.now() - safetyStartedAt) },
                });
                if (moderationError || moderation?.ok !== true) console.warn("Tutorial video safety review will retry on the next frame.");
                if (moderation?.flagged === true) {
                  setError("AI detected a potential safety violation. The classroom has been stopped and the Global Director has been notified for review.");
                  setStatus("Classroom stopped for safeguarding review.");
                  await room?.disconnect();
                }
              } catch { /* Safety review retries with the next frame. */ }
            }, "image/jpeg", 0.55);
          }, 10000);
        }
        setStatus("Connected. Allow camera and microphone access to begin teaching.");
        try { await room.localParticipant.setCameraEnabled(true); setCameraOn(true); }
        catch (mediaError) { setError(mediaError instanceof Error ? mediaError.message : "Camera permission was not granted."); }
        if (isTeacher) {
          try { await room.localParticipant.setMicrophoneEnabled(true); setMicOn(true); }
          catch (mediaError) { setError(mediaError instanceof Error ? mediaError.message : "Microphone permission was not granted."); }
        } else {
          try { await room.localParticipant.setMicrophoneEnabled(false); setMicOn(false); setMicLocked(true); setStatus("You are live. Your microphone is waiting for the teacher to unmute you."); }
          catch (mediaError) { setError(mediaError instanceof Error ? mediaError.message : "Your microphone could not be muted on entry."); }
        }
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
      if (safetyFrameTimer !== null) window.clearInterval(safetyFrameTimer);
      if (safetyAudioRecorder && safetyAudioRecorder.state !== "inactive") { try { safetyAudioRecorder.stop(); } catch { /* Already stopped. */ } }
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
    if (!participant || micLocked) return;
    setBusy(true); setError("");
    try { await participant.setMicrophoneEnabled(!micOn); setMicOn(!micOn); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Microphone could not be changed."); }
    finally { setBusy(false); }
  };
  const controlStudentMic = async (target: string, enabled: boolean) => {
    const room = roomRef.current;
    if (!isTeacher || !room) return;
    setBusy(true); setError("");
    try {
      const packet = new TextEncoder().encode(JSON.stringify({ target, enabled }));
      const sdkUrl = "https://esm.sh/livekit-client@2.26.3?bundle";
      const sdk = await import(/* @vite-ignore */ sdkUrl);
      await room.localParticipant.publishData(packet, sdk.DataPacket_Kind.RELIABLE, {
        topic: "clinic-mic-control",
        ...(target === "*" ? {} : { destinationIdentities: [target] }),
      });
      setStatus(target === "*" ? (enabled ? "All students have been invited to unmute." : "All student microphones have been muted.") : (enabled ? "Student microphone unmuted." : "Student microphone muted."));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Microphone control could not be sent."); }
    finally { setBusy(false); }
  };

  const refreshComments = async () => {
    const client = supabase;
    if (!client) { setCommentError("Mathematics Clinic is not connected."); return; }
    const { data, error: invokeError } = await client.functions.invoke("teacher-tutorial-sessions", {
      body: { action: "tutorial_comments", op: "list", session_id: sessionId },
    });
    if (invokeError || data?.ok !== true) { setCommentError(data?.error || invokeError?.message || "Comments could not be loaded."); return; }
    setCommentMode(data.comments_mode === "open" || data.comments_mode === "read_only" ? data.comments_mode : "hidden");
    setComments(Array.isArray(data.comments) ? data.comments : []);
    setCommentError("");
  };

  useEffect(() => {
    let active = true;
    const client = supabase;
    if (!client) { setCommentError("Mathematics Clinic is not connected."); return () => { active = false; }; }
    const load = async () => {
      const { data, error: invokeError } = await client.functions.invoke("teacher-tutorial-sessions", {
        body: { action: "tutorial_comments", op: "list", session_id: sessionId },
      });
      if (!active) return;
      if (invokeError || data?.ok !== true) { setCommentError(data?.error || invokeError?.message || "Comments could not be loaded."); return; }
      setCommentMode(data.comments_mode === "open" || data.comments_mode === "read_only" ? data.comments_mode : "hidden");
      setComments(Array.isArray(data.comments) ? data.comments : []);
      setCommentError("");
    };
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [sessionId]);

  const changeCommentMode = async (mode: "open"|"read_only"|"hidden") => {
    const client = supabase;
    if (!client) { setCommentError("Mathematics Clinic is not connected."); return; }
    setCommentBusy(true); setCommentError("");
    try {
      const { data, error: invokeError } = await client.functions.invoke("teacher-tutorial-sessions", {
        body: { action: "tutorial_comments", op: "settings", session_id: sessionId, mode },
      });
      if (invokeError || data?.ok !== true) throw new Error(data?.error || invokeError?.message || "Comment settings could not be saved.");
      setCommentMode(mode); await refreshComments();
    } catch (cause) { setCommentError(cause instanceof Error ? cause.message : "Comment settings could not be saved."); }
    finally { setCommentBusy(false); }
  };

  const postComment = async () => {
    const client = supabase;
    if (!client || !commentDraft.trim()) return;
    setCommentBusy(true); setCommentError("");
    try {
      const { data, error: invokeError } = await client.functions.invoke("teacher-tutorial-sessions", {
        body: { action: "tutorial_comments", op: "post", session_id: sessionId, message: commentDraft.trim() },
      });
      if (invokeError || data?.ok !== true) throw new Error(data?.error || invokeError?.message || "Comment could not be posted.");
      setCommentDraft(""); await refreshComments();
    } catch (cause) { setCommentError(cause instanceof Error ? cause.message : "Comment could not be posted."); }
    finally { setCommentBusy(false); }
  };

  const deleteComment = async (commentId: string) => {
    const client = supabase;
    if (!client) { setCommentError("Mathematics Clinic is not connected."); return; }
    setCommentBusy(true);
    try {
      const { data, error: invokeError } = await client.functions.invoke("teacher-tutorial-sessions", {
        body: { action: "tutorial_comments", op: "delete", session_id: sessionId, comment_id: commentId },
      });
      if (invokeError || data?.ok !== true) throw new Error(data?.error || invokeError?.message || "Comment could not be removed.");
      await refreshComments();
    } catch (cause) { setCommentError(cause instanceof Error ? cause.message : "Comment could not be removed."); }
    finally { setCommentBusy(false); }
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
    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
      <p className="font-bold">AI safety monitoring is active during this lesson</p>
      <p className="mt-1">Short video frames and classroom audio segments are checked for nudity, sexual content, sexual language, threats and harassment. Potential concerns are time-stamped and sent to Mathematics Clinic administrators for human review. Raw monitoring segments are not saved as evidence by this monitor.</p>
    </div>
    <Card className="border-clinic/40">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2"><Users className="size-4 text-clinic"/><span className="text-sm font-extrabold text-navy">Speaking permissions</span></div>
        {isTeacher ? <div className="flex flex-wrap gap-2">
          <Btn tone="paper" disabled={!connected || busy} onClick={()=>void controlStudentMic("*",false)}>Mute all students</Btn>
          <Btn tone="paper" disabled={!connected || busy} onClick={()=>void controlStudentMic("*",true)}>Unmute all students</Btn>
        </div> : <span className="text-xs font-semibold text-muted">{micLocked ? "Waiting for teacher to unmute you" : "You may speak"}</span>}
      </div>
      {isTeacher ? <div className="mt-2 space-y-2">
        {remotePeople.length ? remotePeople.map(person=><div key={person.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-100 p-2 text-xs">
          <span className="min-w-0 truncate font-semibold text-slate-900">{person.name}</span>
          <div className="flex gap-1"><Btn tone="paper" disabled={!connected||busy} onClick={()=>void controlStudentMic(person.id,false)}>Mute</Btn><Btn tone="paper" disabled={!connected||busy} onClick={()=>void controlStudentMic(person.id,true)}>Unmute</Btn></div>
        </div>) : <p className="text-xs text-muted">Students appear here when they join.</p>}
      </div> : null}
    </Card>
    <Card className="border-clinic/30">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2"><MessageCircle className="size-4 text-clinic"/><h3 className="font-extrabold text-navy">Class comments</h3></div>
        {isTeacher ? <select aria-label="Tutorial comment settings" disabled={commentBusy} value={commentMode} onChange={event=>void changeCommentMode(event.target.value as "open"|"read_only"|"hidden")} className="rounded-lg border border-line bg-card px-2 py-2 text-xs font-bold text-ink">
          <option value="hidden">Off · hide all comments</option><option value="read_only">Keep existing · stop new comments</option><option value="open">On · allow comments</option>
        </select> : <span className="text-xs font-bold text-muted">{commentMode==="open"?"Comments open":commentMode==="read_only"?"Read only":"Comments hidden"}</span>}
      </div>
      <div className="mt-2 max-h-52 space-y-2 overflow-y-auto">
        {comments.map(comment=><div key={comment.id} className="rounded-lg bg-mist p-2 text-sm">
          <div className="flex items-center justify-between gap-2"><span className="text-xs font-extrabold text-clinic">{comment.author_display_name}</span>{isTeacher?<button type="button" aria-label="Delete comment" disabled={commentBusy} onClick={()=>void deleteComment(comment.id)} className="text-miss"><Trash2 className="size-3"/></button>:null}</div>
          <p className="mt-1 whitespace-pre-wrap break-words">{comment.body}</p><p className="mt-1 text-right text-[10px] text-muted">{new Date(comment.created_at).toLocaleTimeString()}</p>
        </div>)}
        {!comments.length ? <p className="text-xs text-muted">{commentMode==="hidden"?"The teacher has hidden comments.":"No comments yet."}</p> : null}
      </div>
      {commentMode==="open" ? <div className="mt-2 flex items-end gap-2">
        <textarea value={commentDraft} onChange={event=>setCommentDraft(event.target.value)} maxLength={1200} rows={2} placeholder="Add a class comment…" className="min-w-0 flex-1 rounded-xl border border-line bg-card p-2 text-sm text-ink"/>
        <Btn disabled={commentBusy||!commentDraft.trim()} onClick={()=>void postComment()}><Send className="size-4"/>Send</Btn>
      </div> : null}
      {commentError ? <p className="mt-2 text-xs font-semibold text-miss">{commentError}</p> : null}
      {isTeacher ? <p className="mt-2 text-[10px] text-muted">You can open comments before or after class, keep existing comments read-only, or hide the entire comment history.</p> : null}
    </Card>
    <Card className="border-clinic/40">
      <div className="flex items-center gap-2"><Video className="size-5 text-clinic"/><div className="min-w-0 flex-1"><h2 className="truncate text-lg font-extrabold text-navy">{title}</h2><p className="text-xs text-muted">{isTeacher ? "Teacher classroom" : "Student classroom"} · LiveKit secure room</p></div><span className={"rounded-full px-2 py-1 text-[10px] font-extrabold " + (connected ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900")}>{connected ? "CONNECTED" : "CONNECTING"}</span></div>
      <p className="mt-2 text-xs font-semibold text-muted">{status}</p>
      {isTeacher ? <p className="mt-2 rounded-lg bg-slate-100 p-2 text-xs font-bold text-slate-900">{recordingStatus}</p> : null}
      <div className="mt-3 flex justify-end"><Btn tone="paper" disabled={!connected} onClick={() => { const stage=stageRef.current; if(!stage)return; if(document.fullscreenElement===stage) void document.exitFullscreen(); else void stage.requestFullscreen().catch(()=>setError("Full-screen mode is unavailable in this browser.")); }}>Full-screen video</Btn></div>
      <div ref={stageRef} className="grid min-h-56 grid-cols-1 gap-2 bg-slate-950 p-2 sm:grid-cols-2 fullscreen:fixed fullscreen:inset-0 fullscreen:z-[9999] fullscreen:h-screen fullscreen:w-screen fullscreen:!grid-cols-2" aria-label="Live classroom video tiles">
        {!connected ? <div className="flex min-h-52 items-center justify-center gap-2 text-sm font-semibold text-white"><LoaderCircle className="size-5 animate-spin"/>Connecting…</div> : null}
      </div>
      {error ? <p role="alert" className="mt-2 rounded-lg bg-red-50 p-2 text-xs font-semibold text-red-800">{error}</p> : null}
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Btn tone={cameraOn ? "clinic" : "paper"} disabled={!connected || busy} onClick={() => void toggleCamera()}>{cameraOn ? <Camera className="size-4"/> : <CameraOff className="size-4"/>}{cameraOn ? "Camera on" : "Camera off"}</Btn>
        <Btn tone={micOn ? "clinic" : "paper"} disabled={!connected || busy || micLocked} onClick={() => void toggleMic()}>{micOn ? <Mic className="size-4"/> : <MicOff className="size-4"/>}{micLocked ? "Waiting for teacher" : micOn ? "Mic on" : "Mic off"}</Btn>
        <Btn tone="miss" disabled={busy} onClick={() => void leave()}><PhoneOff className="size-4"/>End class</Btn>
      </div>
    </Card>
  </div>;
}
