import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, Phone, PhoneOff, Circle, Download, ShieldAlert, RefreshCw, CheckCheck, Send, MessageCircle } from "lucide-react";
import { Area, Btn, Card, Field, Shown, useSensitive } from "@/components/clinic/chrome";
import { audioContext, playNotification } from "@/lib/clinic/audio";
import { P2PRoom, type PeerInfo } from "@/lib/multiplayer/p2p";
import { careRoomId } from "@/lib/multiplayer/care-room";
import { compactId, digestPin } from "@/lib/clinic/cloud";
import { supabase } from "@/lib/auth/supabase-client";
import { getParentLinkedChildren, getClinicDirectory, type ClinicDirectoryContact, listParentCoinRequests, respondToParentCoinRequest, postponeParentCoinRequest, type ParentLinkedChild, type ParentCoinRequest, changeMyClinicPin, updateMyClinicProfile, updateMyClinicPhone } from "@/lib/auth/clinic-auth";
import { loadPublishedClinicAdverts, playClinicAdvertVideo, uploadClinicDriveMedia, uploadClinicProfilePhoto, type ClinicPublishedAdvert } from "@/lib/clinic/backend-auth";
import { createClinicInvite, listClinicInvites, listClinicNotifications, markClinicNotificationRead } from "@/lib/clinic/workflows";
import { promptOneSignalPermission } from "@/lib/clinic/onesignal";
import { ASSOCS, canAccessAssociation } from "@/lib/clinic/seed";
import { useClinic } from "@/lib/clinic/store";
import { DirectorLeadDeskSecurity } from "@/components/clinic/director-lead-desk-security";

export function ChatHome() {
  const me = useClinic((state) => state.me());
  const push = useClinic((state) => state.push);
  const primaryAssociation = me?.role === "student" ? "student" : me?.role === "teacher" ? "teacher" : me?.role === "parent" ? "parent" : null;
  const associations = ASSOCS.filter((item) => me && item.id === primaryAssociation && canAccessAssociation(me.role, item.id, Boolean(me.subAdmin)));
  if (!me) return null;
  return (
    <div className="flex min-h-[65vh] flex-col">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-3xl text-navy">Chats</h2>
        <MessageCircle className="size-6 text-clinic" />
      </div>
      <div className="mt-3 flex-1 divide-y divide-line rounded-2xl border border-line bg-card">
        {associations.map((item) => (
          <button key={item.id} className="flex w-full items-center gap-3 p-4 text-left" onClick={() => push({ name: "assoc", id: item.id })}>
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-clinic/10 text-clinic"><MessageCircle className="size-5" /></span>
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{item.title}</span><span className="mt-1 block text-xs text-muted">{item.line}</span></span>
          </button>
        ))}
      </div>
      <div className="sticky bottom-0 mt-3 flex justify-end bg-paper py-2">
        <Btn tone="clinic" onClick={() => push({ name: "associations" })}><MessageCircle className="size-4" />New chat</Btn>
      </div>
    </div>
  );
}

export function RoomScreen({ id }: { id: string }) {
  return <AssocScreen id={id} />;
}

export function NotificationSoundWatcher() {
  const me = useClinic((state) => state.me());
  const latestId = useRef<string | null>(null);
  useEffect(() => {
    if (!me) return;
    let active = true;
    const poll = async () => {
      if (!active || document.visibilityState !== "visible") return;
      try {
        const result = await listClinicNotifications();
        if (!active) return;
        const latest = result.notifications[0]?.id ? String(result.notifications[0].id) : null;
        if (latestId.current && latest && latest !== latestId.current) playNotification();
        latestId.current = latest;
      } catch {
        // A missed check is retried on the next interval.
      }
    };
    const onResume = () => { void poll(); };
    void poll();
    const timer = window.setInterval(() => void poll(), 20000);
    window.addEventListener("mc-app-resumed", onResume);
    window.addEventListener("focus", onResume);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("mc-app-resumed", onResume);
      window.removeEventListener("focus", onResume);
    };
  }, [me?.id]);
  return null;
}

export function VoiceNote({ disabled, onSave, compact = false }: { disabled: boolean; onSave: (voice: string, durationSeconds?: number) => void; compact?: boolean }) {
  const [on, setOn] = useState(false);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const pressTimer = useRef<number | null>(null);
  const holdStarted = useRef(false);
  const holdReleased = useRef(false);
  const recordingStartedAt = useRef(0);

  const stopRecording = () => {
    if (rec.current?.state === "recording") rec.current.stop();
    setOn(false);
  };

  const startRecording = async () => {
    if (rec.current?.state === "recording") return;
    const stream = await navigator.mediaDevices?.getUserMedia({ audio: true }).catch(() => null);
    if (!stream || typeof MediaRecorder === "undefined") return;
    if (holdReleased.current && holdStarted.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    const recorder = new MediaRecorder(stream);
    chunks.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.current.push(event.data);
    };
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      setOn(false);
      const blob = new Blob(chunks.current, { type: recorder.mimeType || "audio/webm" });
      if (blob.size > 1_400_000 || blob.size === 0) return;
      const durationSeconds = Math.max(1, Math.min(60, Math.ceil((Date.now() - recordingStartedAt.current) / 1000)));
      const reader = new FileReader();
      reader.onload = () => onSave(String(reader.result), durationSeconds);
      reader.readAsDataURL(blob);
    };
    recorder.start();
    recordingStartedAt.current = Date.now();
    rec.current = recorder;
    setOn(true);
    window.setTimeout(() => {
      if (recorder.state === "recording") recorder.stop();
    }, 60000);
  };

  useEffect(() => () => {
    if (pressTimer.current !== null) window.clearTimeout(pressTimer.current);
    if (rec.current?.state === "recording") rec.current.stop();
  }, []);

  if (disabled) return <p className="text-xs text-muted">Voice notes are closed.</p>;
  return (
    <Btn
      type="button"
      aria-label={on ? "Stop voice recording" : "Record voice note"}
      title="Tap to start or stop. Hold to record until you release."
      className={compact ? "size-11 shrink-0 px-0" : ""}
      tone={on ? "miss" : "ghost"}
      onPointerDown={() => {
        holdStarted.current = false;
        holdReleased.current = false;
        pressTimer.current = window.setTimeout(() => {
          holdStarted.current = true;
          void startRecording();
        }, 400);
      }}
      onPointerUp={() => {
        if (pressTimer.current !== null) window.clearTimeout(pressTimer.current);
        pressTimer.current = null;
        holdReleased.current = true;
        if (holdStarted.current) stopRecording();
      }}
      onPointerLeave={() => {
        if (pressTimer.current !== null) window.clearTimeout(pressTimer.current);
        pressTimer.current = null;
        holdReleased.current = true;
        if (holdStarted.current) stopRecording();
      }}
      onClick={() => {
        if (holdStarted.current) {
          holdStarted.current = false;
          return;
        }
        holdReleased.current = false;
        if (on) stopRecording();
        else void startRecording();
      }}
    >
      {on ? <MicOff className="size-4" /> : <Mic className="size-4" />}
      {compact ? null : on ? "Stop note" : "Voice note · 10 coins / min"}
    </Btn>
  );
}

function RemoteCallAudio({ stream }: { stream: MediaStream }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (audio.current) {
      audio.current.srcObject = stream;
      void audio.current.play().catch(() => {});
    }
  }, [stream]);
  return <audio ref={audio} autoPlay playsInline className="hidden" />;
}

export function CallScreen({ id = "class", requestId, autoJoin = false }: { id?: string; requestId?: string; autoJoin?: boolean }) {
  const me = useClinic((s) => s.me());
  const [level, setLevel] = useState(0);
  const [muted, setMuted] = useState(false);
  const [joined, setJoined] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedUrl, setRecordedUrl] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const recordChunks = useRef<Blob[]>([]);
  const recordStartedAt = useRef(0);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const stream = useRef<MediaStream | null>(null);
  const room = useRef<P2PRoom | null>(null);
  const animation = useRef<number | null>(null);
  const autoJoinAttempted = useRef("");

  const stopRecording = () => {
    if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
    setRecording(false);
  };

  const startRecording = () => {
    if (!joined || recording) return;
    if (typeof MediaRecorder === "undefined") { setError("Call recording is not supported by this browser."); return; }
    try {
      const AudioCtor = window.AudioContext;
      const context = new AudioCtor();
      const destination = context.createMediaStreamDestination();
      if (stream.current) context.createMediaStreamSource(stream.current).connect(destination);
      Object.values(remoteStreams).forEach((remote) => context.createMediaStreamSource(remote).connect(destination));
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
      const mediaRecorder = new MediaRecorder(destination.stream, mime ? { mimeType: mime } : undefined);
      recordChunks.current = [];
      mediaRecorder.ondataavailable = (event) => { if (event.data.size) recordChunks.current.push(event.data); };
      mediaRecorder.onstop = () => {
        const blob = new Blob(recordChunks.current, { type: mediaRecorder.mimeType || "audio/webm" });
        if (blob.size) {
          const url = URL.createObjectURL(blob);
          setRecordedUrl((old) => { if (old) URL.revokeObjectURL(old); return url; });
        }
        void context.close();
      };
      recorder.current = mediaRecorder;
      recordStartedAt.current = Date.now();
      setRecordSeconds(0);
      mediaRecorder.start(1000);
      setRecording(true);
      setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not start call recording."); }
  };

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setRecordSeconds(Math.floor((Date.now() - recordStartedAt.current) / 1000)), 250);
    return () => window.clearInterval(timer);
  }, [recording]);

  const leave = () => {
    stopRecording();
    if (animation.current !== null) cancelAnimationFrame(animation.current);
    animation.current = null;
    room.current?.close();
    room.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    setRemoteStreams({});
    setPeers([]);
    setJoined(false);
    setConnecting(false);
    setLevel(0);
    setMuted(false);
  };

  useEffect(() => () => {
    if (animation.current !== null) cancelAnimationFrame(animation.current);
    if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
    room.current?.close();
    stream.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const join = async () => {
    if (!me || connecting || joined) return;
    setError("");
    setConnecting(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("This device or browser does not support microphone calls.");
      const media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      stream.current = media;
      if (!supabase) throw new Error("Please sign in again to make a call.");
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) throw new Error("Sign in before joining an audio call.");
      const call = new P2PRoom({
        room: requestId ? careRoomId(requestId) : "math-clinic-audio-class",
        selfId: authData.user.id,
        name: me.fullName || "Participant",
        onPeersChanged: setPeers,
        onRemoteStream: (peerId, remote) => setRemoteStreams((current) => ({ ...current, [peerId]: remote })),
      });
      room.current = call;
      call.setLocalStream(media);
      const context = audioContext();
      if (context) {
        const source = context.createMediaStreamSource(media);
        const analyser = context.createAnalyser();
        source.connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        const meter = () => {
          if (!stream.current) return;
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (const value of data) sum += Math.abs(value - 128);
          setLevel(Math.min(100, sum / 8));
          animation.current = requestAnimationFrame(meter);
        };
        meter();
      }
      await call.join();
      setJoined(true);
    } catch (cause) {
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null;
      room.current?.close();
      room.current = null;
      setError(cause instanceof Error ? cause.message : "Could not join the audio class. Check microphone permission and try again.");
    } finally {
      setConnecting(false);
    }
  };

  useEffect(() => {
    if (autoJoin && requestId && !joined && !connecting && autoJoinAttempted.current !== requestId) {
      autoJoinAttempted.current = requestId;
      void join();
    }
  }, [autoJoin, requestId, joined, connecting]);

  return (
    <Card>
      <h2 className="font-display text-3xl text-navy">{requestId ? "Private Customer Care call" : "Audio class"}</h2>
      <p className="mt-1 text-sm text-muted">{requestId ? "This is a private internet audio call between the assigned learner and Customer Care staff. It uses mobile data or Wi-Fi, not normal airtime." : "Join the live audio room to speak with other signed-in participants. Allow microphone access when prompted."}</p>
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-mist" aria-label="Microphone level">
        <div className="h-full bg-clinic transition-[width]" style={{ width: `${muted ? 0 : Math.min(100, level)}%` }} />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {!joined ? <Btn onClick={() => void join()} disabled={connecting}>{connecting ? "Connecting…" : requestId ? "Join private call" : "Join audio class"}</Btn> : (
          <>
            <Btn tone="ghost" onClick={() => {
              const next = !muted;
              setMuted(next);
              stream.current?.getAudioTracks().forEach((track) => { track.enabled = !next; });
            }}><span className="inline-flex items-center gap-2">{muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}{muted ? "Unmute" : "Mute"}</span></Btn>
            {requestId ? <Btn tone="ghost" disabled={recording} onClick={startRecording}><span className="inline-flex items-center gap-2"><Circle className="size-4 text-miss" />Record</span></Btn> : null}
            {recording ? <Btn tone="miss" onClick={stopRecording}><span className="inline-flex items-center gap-2"><Circle className="size-4" />Stop recording · {recordSeconds}s</span></Btn> : null}
            <Btn tone="miss" onClick={leave}><span className="inline-flex items-center gap-2"><PhoneOff className="size-4" />End call</span></Btn>
          </>
        )}
      </div>
      {requestId && joined ? <p className="mt-2 text-xs text-muted">Recording rate: {me?.role === "student" ? "1 coin per second for students" : "Free for Customer Care staff"}. Student coin deduction is not activated until secure wallet billing is connected.</p> : null}
      {recording ? <p className="mt-2 text-xs font-semibold text-miss">Recording · {recordSeconds} seconds</p> : null}
      {recordedUrl ? <a className="mt-2 inline-flex items-center gap-2 text-sm font-semibold text-clinic underline" href={recordedUrl} download={`mathematics-clinic-call-${Date.now()}.webm`}><Download className="size-4" />Download call recording</a> : null}
      {requestId ? <p className="mt-2 text-xs text-muted">Recording is optional. Obtain the other participant's consent before recording.</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm text-miss">{error}</p> : null}
      {joined ? <div className="mt-4 rounded-2xl bg-mist p-3">
        <p className="text-sm font-semibold">{peers.length + 1} participant{peers.length === 0 ? "" : "s"} in this call</p>
        <p className="mt-1 text-xs text-muted">You · {muted ? "Microphone muted" : "Microphone on"}</p>
        {peers.map((peer) => <div key={peer.id} className="mt-2 flex items-center justify-between text-sm">
          <span>{peer.name}</span>
          <span className="text-xs text-muted">{peer.connectionState === "connected" ? "Connected" : peer.connectionState}</span>
        </div>)}
        {Object.entries(remoteStreams).map(([id, remote]) => <RemoteCallAudio key={id} stream={remote} />)}
        {peers.length === 0 ? <p className="mt-2 text-xs text-muted">Waiting for another participant to join…</p> : null}
      </div> : null}
    </Card>
  );
}

function SwipeCallButton({ action, label, tone, disabled = false }: { action: () => void; label: string; tone: "answer" | "reject"; disabled?: boolean }) {
  const startY = useRef<number | null>(null);
  const suppressClick = useRef(false);
  const color = tone === "answer" ? "bg-green-600" : "bg-red-600";
  const Icon = tone === "answer" ? Phone : PhoneOff;
  return <button type="button" disabled={disabled} aria-label={`${label}; swipe up to activate`}
    onClick={() => { if (suppressClick.current) { suppressClick.current = false; return; } action(); }}
    onPointerDown={(event) => { startY.current = event.clientY; }}
    onPointerUp={(event) => { if (startY.current !== null && startY.current - event.clientY > 32) { suppressClick.current = true; action(); } startY.current = null; }}
    onPointerCancel={() => { startY.current = null; }}
    className={`flex size-16 touch-pan-y items-center justify-center rounded-full ${color} text-white shadow-lg active:scale-95 disabled:opacity-50`}>
    <Icon className="size-7" />
  </button>;
}

export function CounselorScreen() {
  const films = useClinic((s) => s.films);
  const me = useClinic((s) => s.me());
  const [careStaff, setCareStaff] = useState(false);
  const [callsEnabled, setCallsEnabled] = useState(false);
  const [incoming, setIncoming] = useState<Array<{ id: string; callerUserId: string; status: string; createdAt: string }>>([]);
  const [activeCall, setActiveCall] = useState<{ id: string; status: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [silenced, setSilenced] = useState(false);
  const [ringEnabled, setRingEnabled] = useState(false);
  const ringAudio = useRef<AudioContext | null>(null);
  const [error, setError] = useState("");
  const [requestMessage, setRequestMessage] = useState("");
  const [requests, setRequests] = useState<Array<{id:string;topic:string;message:string;staff_response:string;status:string;created_at:string;user_id?:string}>>([]);
  const [requestBusy, setRequestBusy] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string,string>>({});
  const [counselingVideos, setCounselingVideos] = useState<Array<{id:string;topic_key:string;title:string;youtube_video_id:string;thumbnail_url:string|null}>>([]);
  const [selectedCounselingTopic, setSelectedCounselingTopic] = useState("");
  const lastRing = useRef("");

  const refreshCounselingRequests = useCallback(async () => {
    if (!supabase) return;
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return;
    let query = supabase.from("mc_counseling_requests")
      .select("id,user_id,topic,message,staff_response,status,created_at")
      .order("created_at", { ascending: false }).limit(50);
    if (!careStaff) query = query.eq("user_id", auth.user.id);
    const { data, error } = await query;
    if (error) throw error;
    setRequests((data ?? []) as typeof requests);
  }, [careStaff]);

  useEffect(() => {
    void refreshCounselingRequests().catch((e) => setError(e.message || "Counseling messages could not be loaded."));
  }, [refreshCounselingRequests]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      void refreshCounselingRequests().catch((e) => setError(e.message || "Counseling messages could not be refreshed."));
    }, 8000);
    return () => window.clearInterval(timer);
  }, [refreshCounselingRequests]);
  useEffect(() => {
    let active = true;
    void (async () => {
      if (!supabase) return;
      const { data: links, error: linkError } = await supabase.from("mc_counseling_video_topics").select("video_id,topic_key");
      if (linkError) throw linkError;
      const ids = [...new Set((links ?? []).map((row: {video_id:string}) => row.video_id))];
      if (!ids.length) { if (active) setCounselingVideos([]); return; }
      const { data: videos, error: videoError } = await supabase.from("mc_lesson_videos")
        .select("id,title,youtube_video_id,thumbnail_url,is_published").in("id", ids).eq("is_published", true);
      if (videoError) throw videoError;
      const allowed = new Set((videos ?? []).map((video: {id:string}) => video.id));
      const rows = (links ?? []).filter((row: {video_id:string}) => allowed.has(row.video_id)).flatMap((row: {video_id:string;topic_key:string}) => {
        const video = (videos ?? []).find((item: {id:string}) => item.id === row.video_id);
        return video ? [{ id: video.id, topic_key: row.topic_key, title: video.title, youtube_video_id: video.youtube_video_id, thumbnail_url: video.thumbnail_url }] : [];
      });
      if (active) setCounselingVideos(rows);
    })().catch((e) => { if (active) setError(e.message || "Counseling videos could not be loaded."); });
    return () => { active = false; };
  }, []);

  const sendCounselingMessage = async () => {
    const message = requestMessage.trim();
    if (message.length < 5) { setError("Please enter a message of at least five characters."); return; }
    if (!supabase) { setError("Secure database connection unavailable."); return; }
    setRequestBusy(true); setError("");
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Please sign in again.");
      const { error } = await supabase.from("mc_counseling_requests").insert({
        user_id: auth.user.id, topic: "Student support", message, preferred_time: "",
      });
      if (error) throw error;
      setRequestMessage("");
      await refreshCounselingRequests();
    } catch (e) { setError(e instanceof Error ? e.message : "Your message could not be sent."); }
    finally { setRequestBusy(false); }
  };

  const replyToCounselingRequest = async (id: string) => {
    const staff_response = (replyDrafts[id] ?? "").trim();
    if (!staff_response) return;
    if (!supabase) return;
    setRequestBusy(true); setError("");
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Please sign in again.");
      const { error } = await supabase.from("mc_counseling_requests").update({
        staff_response, responded_by: auth.user.id, updated_at: new Date().toISOString(), status: "scheduled",
      }).eq("id", id);
      if (error) throw error;
      setReplyDrafts((current) => ({ ...current, [id]: "" }));
      await refreshCounselingRequests();
    } catch (e) { setError(e instanceof Error ? e.message : "The response could not be saved."); }
    finally { setRequestBusy(false); }
  };
  const video = films.length ? films[Math.floor(Date.now() / 60000) % films.length] : null;

  const act = async (op: "dial" | "answer" | "decline" | "end", id?: string) => {
    setBusy(true); setError("");
    try {
      if (!supabase) throw new Error("Please sign in again.");
      const { data, error: invokeError } = await supabase.functions.invoke("care-live", {
        body: { op, ...(id ? { id } : {}) },
      });
      if (invokeError) throw new Error(invokeError.message || "Call action failed");
      const result = data as { id?: string; status?: string; error?: string };
      if (result.error) throw new Error(result.error);
      if (op === "dial" && result.id) setActiveCall({ id: result.id, status: "ringing" });
      if (op === "answer" && id) setActiveCall({ id, status: "answered" });
      if (op === "end" || op === "decline") setActiveCall(null);
    } catch (e) { setError(e instanceof Error ? e.message : "Customer Care call failed"); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    let stopped = false;
    const poll = async () => {
      try {
        if (!supabase) return;
        const { data: responseData, error: invokeError } = await supabase.functions.invoke("care-live", { method: "GET" });
        if (invokeError || !responseData) return;
        const data = responseData as { staff?: boolean; callsEnabled?: boolean; calls?: typeof incoming; call?: { id: string; status: string } | null };
        if (stopped) return;
        setCareStaff(Boolean(data.staff));
        setCallsEnabled(Boolean(data.callsEnabled));
        if (data.staff) {
          const calls = data.calls ?? []; setIncoming(calls);
          const ringing = calls.find((c) => c.status === "ringing");
          if (ringing && lastRing.current !== ringing.id) {
            lastRing.current = ringing.id;
            if (!silenced && "Notification" in window && Notification.permission === "granted") new Notification("Incoming Customer Care call", { body: `Learner ${ringing.callerUserId} is calling.` });
            if (!silenced && navigator.vibrate) navigator.vibrate([500, 250, 500, 250, 800]);
          }
          const answered = calls.find((c) => c.status === "answered");
          if (answered && !activeCall) setActiveCall({ id: answered.id, status: "answered" });
        } else {
          const call = data.call ?? null;
          setActiveCall((current) => {
            if (!call) return null;
            return current?.id === call.id ? { id: call.id, status: call.status } : call;
          });
        }
      } catch { /* retry on next poll */ }
    };
    void poll(); const timer = window.setInterval(() => void poll(), 2000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [silenced, activeCall]);

  const ringingCalls = incoming.filter((call) => call.status === "ringing");
  const answeredCalls = incoming.filter((call) => call.status === "answered");
  useEffect(() => {
    if (!careStaff || !ringEnabled || silenced || ringingCalls.length === 0 || !ringAudio.current) return;
    const context = ringAudio.current;
    const ring = () => {
      if (context.state !== "running") return;
      const oscillator = context.createOscillator(); const gain = context.createGain();
      oscillator.type = "sine"; oscillator.frequency.value = 740; gain.gain.value = 0.045;
      oscillator.connect(gain); gain.connect(context.destination); oscillator.start(); oscillator.stop(context.currentTime + 0.32);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    };
    ring(); const timer = window.setInterval(ring, 1100);
    return () => window.clearInterval(timer);
  }, [careStaff, ringEnabled, silenced, ringingCalls.length]);
  return (
    <div className="space-y-4">
      <h2 className="font-display text-3xl text-navy">Customer Care</h2>
      {careStaff ? (
        <>
        <Card>
          <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Student counselling messages</h3><Btn tone="ghost" onClick={() => void refreshCounselingRequests()}>Refresh</Btn></div>
          {requests.length === 0 ? <p className="mt-3 text-sm text-muted">No student messages yet.</p> : requests.map((item) => (
            <div key={item.id} className="mt-3 rounded-xl border border-line p-3">
              <p className="text-xs text-muted">{item.user_id} · {new Date(item.created_at).toLocaleString()}</p>
              <p className="mt-1 text-sm whitespace-pre-wrap">{item.message || item.topic}</p>
              {item.staff_response ? <p className="mt-2 rounded-lg bg-mist p-2 text-sm">Previous response: {item.staff_response}</p> : null}
              <textarea className="mt-2 w-full rounded-xl border border-line bg-card p-3 text-sm" rows={2} maxLength={2000} value={replyDrafts[item.id] ?? ""} onChange={(e) => setReplyDrafts((current) => ({ ...current, [item.id]: e.target.value }))} placeholder="Write a response to the student" />
              <Btn className="mt-2" disabled={requestBusy || !(replyDrafts[item.id] ?? "").trim()} onClick={() => void replyToCounselingRequest(item.id)}>Send response</Btn>
            </div>
          ))}
        </Card>
        {callsEnabled ? <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h3 className="font-semibold">Incoming student calls</h3><p className="mt-1 text-xs text-muted">Calls appear here as soon as a learner dials.</p></div>
            <div className="flex gap-2"><Btn tone="ghost" onClick={() => { setRingEnabled(true); setSilenced(false); const AudioCtor = window.AudioContext; if (AudioCtor) { ringAudio.current ??= new AudioCtor(); void ringAudio.current.resume(); } }}>{ringEnabled ? "Ringing enabled" : "Enable ringtone"}</Btn><Btn tone="ghost" onClick={() => setSilenced((v) => !v)}>{silenced ? "Unmute alerts" : "Silence ringing"}</Btn></div>
          </div>
          {ringingCalls.length === 0 ? <p className="mt-3 rounded-xl bg-mist p-3 text-sm text-muted">No incoming calls right now.</p> : ringingCalls.map((call) => (
            <div key={call.id} className="mt-3 rounded-2xl border border-line p-4" aria-live="assertive">
              <p className="font-semibold">Incoming call · {call.callerUserId}</p><p className="mt-1 text-xs text-muted">Ringing since {new Date(call.createdAt).toLocaleTimeString()}</p>
              <p className="mt-3 text-center text-xs text-muted">Swipe a call control upward, or tap to answer/reject</p>
              <div className="mt-3 flex items-center justify-around gap-4">
                <SwipeCallButton tone="reject" label="Reject call" disabled={busy} action={() => void act("decline", call.id)} />
                <SwipeCallButton tone="answer" label="Answer call" disabled={busy} action={() => void act("answer", call.id)} />
              </div>
              <div className="mt-2 flex justify-around text-xs font-semibold"><span className="text-red-600">Reject</span><span className="text-green-700">Answer</span></div>
            </div>
          ))}
          {answeredCalls.map((call) => <div key={call.id} className="mt-3 rounded-xl bg-mist p-3"><p className="text-sm font-semibold">Connected call · {call.callerUserId}</p><Btn className="mt-2" onClick={() => setActiveCall({ id: call.id, status: "answered" })}>Open call</Btn></div>)}
          <p className="mt-3 text-xs text-muted">Keep this screen open to receive live ringing alerts. Background/closed-app ringing requires production push-notification setup.</p>
        </Card> : <Card><h3 className="font-semibold">Calling is locked</h3><p className="mt-1 text-sm text-muted">Calling remains disabled until the Director has connected and verified the clinic calling service.</p></Card>}
        </>
      ) : (
        <>
        <Card>
          <h3 className="font-semibold">Counseling topics</h3>
          <p className="mt-1 text-sm text-muted">Choose a topic to watch the videos selected by the clinic.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {[
              {key:"academics",label:"ACADEMICS"},{key:"morals",label:"MORALS"},{key:"school_life",label:"SCHOOL LIFE"},{key:"home_life",label:"HOME LIFE"},{key:"street_life",label:"STREET LIFE"},
            ].map((topic) => <button key={topic.key} type="button" onClick={() => setSelectedCounselingTopic(topic.key)} className={`rounded-xl border p-4 text-left text-sm font-semibold ${selectedCounselingTopic === topic.key ? "border-clinic bg-mist" : "border-line"}`}>{topic.label}<span className="mt-1 block text-xs font-normal text-muted">{counselingVideos.filter((video) => video.topic_key === topic.key).length} videos</span></button>)}
          </div>
          {selectedCounselingTopic ? <div className="mt-4 border-t border-line pt-3">
            <h4 className="font-semibold">{({academics:"ACADEMICS",morals:"MORALS",school_life:"SCHOOL LIFE",home_life:"HOME LIFE",street_life:"STREET LIFE"} as Record<string,string>)[selectedCounselingTopic]}</h4>
            {counselingVideos.filter((video) => video.topic_key === selectedCounselingTopic).length === 0 ? <p className="mt-2 text-sm text-muted">No videos have been published for this topic yet.</p> : counselingVideos.filter((video) => video.topic_key === selectedCounselingTopic).map((video) => <div key={video.id} className="mt-3 rounded-xl border border-line p-3">{video.thumbnail_url ? <img src={video.thumbnail_url} alt="" className="mb-2 aspect-video w-full rounded-lg object-cover"/> : null}<p className="font-semibold text-sm">{video.title}</p><div className="mt-2 aspect-video overflow-hidden rounded-lg bg-black"><iframe className="h-full w-full" src={`https://www.youtube-nocookie.com/embed/${video.youtube_video_id}`} title={video.title} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen/></div></div>)}
          </div> : null}
        </Card>
        <Card>
          <h3 className="font-semibold">Speak with a counselor</h3>
          <p className="mt-1 text-sm text-muted">Send a written message to Customer Care. A staff member can reply here and decide whether to arrange a call.</p>
          <textarea className="mt-3 w-full rounded-xl border border-line bg-card p-3 text-sm" rows={4} maxLength={2000} value={requestMessage} onChange={(e) => setRequestMessage(e.target.value)} placeholder="Write your message…" />
          <Btn className="mt-2 w-full" tone="clinic" disabled={requestBusy || requestMessage.trim().length < 5} onClick={() => void sendCounselingMessage()}>{requestBusy ? "Sending…" : "Send message"}</Btn>
          <div className="mt-4"><div className="flex items-center justify-between gap-2"><h4 className="font-semibold">Your messages</h4><Btn tone="ghost" onClick={() => void refreshCounselingRequests()}>Refresh</Btn></div>
            {requests.length === 0 ? <p className="mt-2 text-sm text-muted">Your sent messages and counselor replies will appear here.</p> : requests.map((item) => <div key={item.id} className="mt-2 rounded-xl border border-line p-3"><p className="text-xs text-muted">{new Date(item.created_at).toLocaleString()} · {item.status}</p><p className="mt-1 whitespace-pre-wrap text-sm">{item.message || item.topic}</p>{item.staff_response ? <div className="mt-2 rounded-lg bg-mist p-2"><p className="text-xs font-semibold">Customer Care response</p><p className="mt-1 whitespace-pre-wrap text-sm">{item.staff_response}</p></div> : <p className="mt-2 text-xs text-muted">Awaiting a response</p>}</div>)}
          </div>
          <div className="mt-4 border-t border-line pt-3">
            <h4 className="font-semibold">Call a counselor</h4>
            <p className="mt-1 text-sm text-muted">{callsEnabled ? "Calling is enabled by the Director." : "Calls are locked for now. The Director can enable them after the calling service is connected."}</p>
            <Btn className="mt-2 w-full" tone="ghost" disabled={!callsEnabled} onClick={() => void act("dial")}>{callsEnabled ? "Call a counselor" : "Calling locked for now"}</Btn>
          </div>
        </Card>
        </>
      )}
      {activeCall?.status === "answered" ? <Card><div className="flex items-center justify-between"><p className="font-semibold">Live Customer Care call</p><Btn tone="miss" onClick={() => void act("end", activeCall.id)}><span className="inline-flex items-center gap-2"><PhoneOff className="size-4" />End call</span></Btn></div><CallScreen id="care" requestId={activeCall.id} autoJoin /></Card> : null}
      {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
      {!careStaff && <p className="text-xs text-muted">When calling is enabled, calls use Wi-Fi or mobile data, not normal telephone airtime. Your network may charge for data usage.</p>}
    </div>
  );
}

export function SponsorScreen() {
  const adverts = useClinic((s) => s.adverts);
  const book = useClinic((s) => s.bookAdvert);
  const me = useClinic((s) => s.me());
  const sensitive = useSensitive();
  const [sponsor, setSponsor] = useState("");
  const [message, setMessage] = useState("");
  const [days, setDays] = useState(7);
  const [agreed, setAgreed] = useState(false);
  const [audience, setAudience] = useState<"teachers" | "students" | "parents" | "ts" | "sp" | "tp" | "all">("all");
  const [error, setError] = useState("");
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaMessage, setMediaMessage] = useState("");
  const [publishedAdverts, setPublishedAdverts] = useState<ClinicPublishedAdvert[]>([]);
  const [adVideoUrls, setAdVideoUrls] = useState<Record<string, string>>({});
  const [adVideoLoading, setAdVideoLoading] = useState<Record<string, boolean>>({});
  const [adVideoError, setAdVideoError] = useState("");
  useEffect(() => {
    let active = true;
    void loadPublishedClinicAdverts(me?.role ?? "student").then((rows) => {
      if (active) setPublishedAdverts(rows);
    }).catch((error) => {
      if (active) setAdVideoError(error instanceof Error ? error.message : "Published adverts could not be loaded.");
    });
    return () => { active = false; };
  }, [me?.role]);
  useEffect(() => () => {
    Object.values(adVideoUrls).forEach((url) => URL.revokeObjectURL(url));
  }, [adVideoUrls]);
  const loadAdvertVideo = async (advertId: string) => {
    setAdVideoLoading((current) => ({ ...current, [advertId]: true }));
    setAdVideoError("");
    try {
      const blob = await playClinicAdvertVideo(advertId);
      const url = URL.createObjectURL(blob);
      setAdVideoUrls((current) => {
        if (current[advertId]) URL.revokeObjectURL(current[advertId]);
        return { ...current, [advertId]: url };
      });
    } catch (error) {
      setAdVideoError(error instanceof Error ? error.message : "Advert video could not be loaded.");
    } finally {
      setAdVideoLoading((current) => ({ ...current, [advertId]: false }));
    }
  };
  const visible = adverts.filter((ad) => {
    const who = ad.audience ?? "all";
    if (!me || who === "all") return true;
    const role = me.role === "lead" ? "teachers" : me.role;
    if (who === "teachers") return role === "teachers" || role === "teacher";
    if (who === "students") return role === "student";
    if (who === "parents") return role === "parent";
    if (who === "ts") return role === "teacher" || role === "student" || role === "teachers";
    if (who === "sp") return role === "student" || role === "parent";
    if (who === "tp") return role === "teacher" || role === "parent" || role === "teachers";
    return true;
  });
  return (
    <div className="space-y-4">
      <h2 className="font-display text-3xl text-navy">Advert & sponsorship</h2>
      {publishedAdverts.length > 0 ? (
        <Card>
          <h3 className="font-semibold">Approved advert videos</h3>
          <p className="mt-1 text-xs text-muted">Tap to load a published advert. Video playback is always started by you, never automatically.</p>
          {publishedAdverts.map((ad) => (
            <div key={ad.id} className="mt-3 rounded-xl border border-line p-3">
              <p className="font-semibold">{ad.sponsor}</p>
              <p className="text-sm text-muted">{ad.message}</p>
              <p className="mt-1 text-xs font-semibold">{ad.audio_override_enabled ? "Admin sound override: ON" : "Sound muted by default"}</p>
              {adVideoUrls[ad.id] ? (
                <video className="mt-2 max-h-72 w-full rounded-xl bg-black" controls playsInline preload="metadata" muted={!ad.audio_override_enabled} src={adVideoUrls[ad.id]} />
              ) : (
                <Btn className="mt-2" tone="ghost" disabled={Boolean(adVideoLoading[ad.id])} onClick={() => void loadAdvertVideo(ad.id)}>
                  {adVideoLoading[ad.id] ? "Loading video…" : "Load advert video"}
                </Btn>
              )}
              {ad.audio_override_enabled ? <p className="mt-1 text-xs text-clinic">Sound is enabled for this advert. Press play on the video to hear it.</p> : <p className="mt-1 text-xs text-muted">This advert stays muted unless an administrator enables its sound override.</p>}
            </div>
          ))}
          {adVideoError ? <p role="alert" className="mt-2 text-xs text-miss">{adVideoError}</p> : null}
        </Card>
      ) : null}
      <ul className="space-y-2">
        {visible
          .slice()
          .sort((a, b) => b.priority - a.priority)
          .map((ad) => (
            <li key={ad.id} className="rounded-card border border-line bg-card p-4">
              <p className="text-xs text-clinic">
                {ad.status} · {ad.days} days · priority {ad.priority}
              </p>
              <p className="font-semibold">{ad.sponsor}</p>
              <p className="text-sm text-muted">{ad.message}</p>
            </li>
          ))}
      </ul>
      <Shown id="ads.book">
        <Card>
          <h3 className="font-semibold">Call to book</h3>
          <form
            className="mt-3 space-y-2"
            onSubmit={async (event) => {
              event.preventDefault();
              const paid = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("data-pay") === "1";
              if (paid) {
                const ok = await sensitive("Pay 30 coins to schedule this advert");
                if (!ok) return;
              }
              if (!agreed) {
                setError("Read the academic-only terms and tick I agree. Declined adverts are not refunded.");
                return;
              }
              const result = await book({ sponsor, message, days, priority: paid ? 3 : 1, pay: paid, audience });
              if (result?.startsWith("created:")) {
                const advertId = result.slice("created:".length);
                setError("");
                if (mediaFile) {
                  setMediaBusy(true);
                  setMediaMessage("");
                  try {
                    const uploaded = await uploadClinicDriveMedia(mediaFile, "advert_video", advertId);
                    setMediaMessage(`Video attached to advert and submitted for review: ${uploaded.file_name}`);
                    setMediaFile(null);
                  } catch (uploadError) {
                    setMediaMessage(uploadError instanceof Error ? uploadError.message : "Advert saved, but video upload failed. You can retry by submitting the advert again.");
                  } finally {
                    setMediaBusy(false);
                  }
                }
                setSponsor("");
                setMessage("");
              } else {
                setError(result ?? "");
              }
            }}
          >
            <Field value={sponsor} onChange={(event) => setSponsor(event.target.value)} placeholder="Name or house" aria-label="Sponsor" />
            <Area value={message} onChange={(event) => setMessage(event.target.value)} placeholder="What should the clinic carry?" />
            <Field type="number" value={days} onChange={(event) => setDays(Number(event.target.value))} aria-label="Days" />
            <label className="block text-sm">
              Who sees it
              <select className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3" value={audience} onChange={(e) => setAudience(e.target.value as typeof audience)}>
                <option value="all">All</option>
                <option value="teachers">Teachers only</option>
                <option value="students">Students only</option>
                <option value="parents">Parents only</option>
                <option value="ts">Teachers and students</option>
                <option value="sp">Students and parents</option>
                <option value="tp">Teachers and parents</option>
              </select>
            </label>
            <p className="text-xs text-muted">Academic content only. Your advert will be reviewed before publication. The submission fee is not refundable if declined.</p>
            <div className="rounded-xl border border-line p-3">
              <label className="block text-sm font-semibold">Attach advert video (optional)</label>
              <input className="mt-2 block w-full text-sm" type="file" accept="video/mp4,video/webm,video/quicktime" onChange={e=>setMediaFile(e.target.files?.[0]??null)} />
              <p className="mt-1 text-xs text-muted">Your selected video will upload securely and be linked to this advert request.</p>
              {mediaMessage?<p className="mt-2 text-xs text-muted" role="status">{mediaMessage}</p>:null}
              <p className="mt-1 text-xs text-muted">Your video will be reviewed by an administrator before publication.</p>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              I agree
            </label>
            <div className="flex gap-2">
              <Btn type="submit" tone="ghost">
                Request a call
              </Btn>
              <Shown id="ads.pay">
                <Btn type="submit" data-pay="1" tone="clinic">
                  Pay 30 coins
                </Btn>
              </Shown>
            </div>
            {error ? <p className="text-sm text-miss">{error}</p> : null}
          </form>
        </Card>
      </Shown>
      <Shown id="ads.sponsor">
        <Card>
          <h3 className="font-semibold">Sponsor us</h3>
          <p className="mt-1 text-sm text-muted">
            {me?.fullName}, a gift keeps the national stage free of outside noise. Use the coin desk, then book a placement above.
          </p>
        </Card>
      </Shown>
    </div>
  );
}

export function GuideScreen() {
  const push = useClinic((s) => s.push);
  const setTab = useClinic((s) => s.setTab);
  const steps = [
    { title: "Register", body: "Portrait, phone, email, gender, age, and level. Your id is MCS, MCT, or MCP and it never changes.", action: "Record", run: () => push({ name: "profile" }) },
    { title: "Drills", body: "Choose A to E. A correct letter sounds within half a second. The review holds a film for every question.", action: "Practice", run: () => push({ name: "practice" }) },
    { title: "Competition", body: "Open Competition to take part in scheduled rounds and view standings.", action: "Competition", run: () => setTab("competitions") },
    { title: "Chat", body: "Open Chat to join the association conversations available to your role. Send text messages. Chat voice notes are temporarily turned off and will be tested after Cloudflare is activated.", action: "Chat", run: () => setTab("chat") },
    { title: "Associations", body: "Students have Student Association and Student–Teacher Association. Teachers have Teacher Association, Student–Teacher Association and Parent–Teacher Association. Parents have Parent Association and Parent–Teacher Association. Voice notes are temporarily turned off and will be tested after Cloudflare is activated.", action: "Associations", run: () => push({ name: "associations" }) },
    { title: "August", body: "From 1 to 31 August the clinic asks you to stay or advance a level.", action: "Notices", run: () => push({ name: "notifications" }) },
  ];
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">How to use the clinic</h2>
      {steps.map((step) => (
        <Card key={step.title}>
          <h3 className="font-semibold">{step.title}</h3>
          <p className="mt-1 text-sm text-muted">{step.body}</p>
          <Btn className="mt-3" tone="ghost" onClick={step.run}>
            {step.action}
          </Btn>
        </Card>
      ))}
    </div>
  );
}

function profileGender(value: string | undefined) {
  const normalised = (value ?? "").trim().toLowerCase();
  if (normalised === "male") return "Male";
  if (normalised === "female") return "Female";
  if (normalised === "other") return "Other";
  return "Prefer not to say";
}

export function ProfileScreen() {
  const me = useClinic((state) => state.me());
  const logout = useClinic((state) => state.logout);
  const logoutOthers = useClinic((state) => state.logoutOthers);
  const push = useClinic((state) => state.push);
  const [view, setView] = useState<"menu" | "details" | "photo" | "pin" | "lead-desk" | "account">("menu");
  const [details, setDetails] = useState({
    fullName: me?.fullName ?? "",
    salutation: me?.salutation ?? "",
    phone: me?.phone ?? "",
    gender: profileGender(me?.gender),
    state: me?.state ?? "",
    country: me?.country ?? "",
    birthYear: me?.age ? String(new Date().getFullYear() - me.age) : "",
    level: String(me?.level ?? 1),
  });
  const [detailsBusy, setDetailsBusy] = useState(false);
  const [detailsMessage, setDetailsMessage] = useState("");
  const [detailsError, setDetailsError] = useState("");
  const [profileImageFile, setProfileImageFile] = useState<File | null>(null);
  const [profileImageBusy, setProfileImageBusy] = useState(false);
  const [profileImageMessage, setProfileImageMessage] = useState("");
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const [pinMessage, setPinMessage] = useState("");

  useEffect(() => {
    if (!me) return;
    setDetails({
      fullName: me.fullName ?? "",
      salutation: me.salutation ?? "",
      phone: me.phone ?? "",
      gender: profileGender(me.gender),
      state: me.state ?? "",
      country: me.country ?? "",
      birthYear: me.age ? String(new Date().getFullYear() - me.age) : "",
      level: String(me.level ?? 1),
    });
    let active = true;
    void (async () => {
      if (!supabase) return;
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return;
      const { data } = await supabase.from("user_profiles")
        .select("display_name,phone,gender,state,country,birth_year,academic_level")
        .eq("user_id", auth.user.id).maybeSingle();
      if (!active || !data) return;
      setDetails((current) => ({
        ...current,
        fullName: typeof data.display_name === "string" && data.display_name ? data.display_name : current.fullName,
        phone: typeof data.phone === "string" ? data.phone : current.phone,
        gender: typeof data.gender === "string" && data.gender ? profileGender(data.gender) : current.gender,
        state: typeof data.state === "string" ? data.state : current.state,
        country: typeof data.country === "string" ? data.country : current.country,
        birthYear: typeof data.birth_year === "number" ? String(data.birth_year) : current.birthYear,
        level: typeof data.academic_level === "number" ? String(data.academic_level) : current.level,
      }));
    })();
    return () => { active = false; };
  }, [me?.id]);

  if (!me) return null;

  const saveDetails = async () => {
    setDetailsBusy(true); setDetailsError(""); setDetailsMessage("");
    const birthYear = details.birthYear.trim() ? Number(details.birthYear) : null;
    const level = Number(details.level);
    if (details.fullName.trim().length < 2) {
      setDetailsBusy(false); setDetailsError("Enter your full name."); return;
    }
    if (birthYear !== null && (!Number.isInteger(birthYear) || birthYear < 1900 || birthYear > new Date().getFullYear())) {
      setDetailsBusy(false); setDetailsError("Enter a valid year of birth."); return;
    }
    if (![1, 2, 3].includes(level)) {
      setDetailsBusy(false); setDetailsError("Choose an academic level."); return;
    }
    const result = await updateMyClinicProfile({
      full_name: details.fullName.trim(),
      salutation: details.salutation,
      gender: details.gender,
      state: details.state.trim(),
      country: details.country.trim(),
      ...(birthYear !== null ? { birth_year: birthYear } : {}),
      academic_level: level,
    });
    setDetailsBusy(false);
    if (!result.ok) { setDetailsError(result.error); return; }
    const contactPhone = details.phone.trim();
    let savedPhone = me.phone ?? "";
    if (contactPhone !== savedPhone.trim()) {
      const phoneResult = await updateMyClinicPhone(contactPhone);
      if (!phoneResult.ok) {
        setDetailsError("Other profile details were saved, but your contact phone number was not: " + phoneResult.error);
        setDetailsBusy(false);
        return;
      }
      savedPhone = phoneResult.phone;
    }
    const age = birthYear === null ? me.age : new Date().getFullYear() - birthYear;
    useClinic.setState((state) => ({
      people: state.people.map((person) => person.id === me.id ? {
        ...person, fullName: details.fullName.trim(), salutation: details.salutation as "Mr" | "Miss" | "Mrs" | "", phone: savedPhone,
        gender: details.gender, state: details.state.trim(), country: details.country.trim(),
        age, level: level as 1 | 2 | 3,
      } : person),
    }));
    setDetailsMessage("Your personal information has been saved.");
  };

  const savePhoto = async () => {
    if (!profileImageFile) return;
    setProfileImageBusy(true); setProfileImageMessage("");
    try {
      const result = await uploadClinicProfilePhoto(profileImageFile);
      useClinic.setState((state) => ({
        people: state.people.map((person) => person.id === me.id
          ? { ...person, photo: result.profile_photo_url, photoStage: "drive", photoNote: "Stored securely in your connected Google Drive." }
          : person),
      }));
      setProfileImageFile(null);
      setProfileImageMessage("Your profile picture has been updated and stored securely.");
    } catch (cause) {
      setProfileImageMessage(cause instanceof Error ? cause.message : "The profile photo could not be submitted.");
    } finally { setProfileImageBusy(false); }
  };

  const submitPinChange = async () => {
    setPinMessage("");
    if (!/^\d{4}$/.test(currentPin) || !/^\d{4}$/.test(newPin)) { setPinMessage("Enter four digits for each PIN."); return; }
    if (newPin !== confirmPin) { setPinMessage("The new PIN entries do not match."); return; }
    if (currentPin === newPin) { setPinMessage("Choose a different new PIN."); return; }
    setPinBusy(true);
    const result = await changeMyClinicPin(currentPin, newPin);
    if (result.ok) {
      const pinHash = await digestPin(newPin);
      useClinic.setState((state) => ({ people: state.people.map((person) => person.id === me.id ? { ...person, pinHash } : person) }));
      setCurrentPin(""); setNewPin(""); setConfirmPin("");
      setPinMessage("Your Clinic PIN has been changed successfully.");
    } else {
      setPinMessage(result.error);
    }
    setPinBusy(false);
  };

  const entry = (title: string, description: string, next: typeof view) => (
    <button key={title} type="button" onClick={() => setView(next)}
      className="flex min-h-16 w-full items-center justify-between gap-3 rounded-xl border border-line bg-card p-3 text-left">
      <span className="min-w-0"><span className="block text-sm font-semibold">{title}</span><span className="mt-1 block text-xs text-muted">{description}</span></span>
      <span className="shrink-0 text-lg text-muted" aria-hidden="true">›</span>
    </button>
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        {view !== "menu" ? <button type="button" className="min-h-10 rounded-xl border border-line px-3 text-sm font-semibold" onClick={() => setView("menu")}>← Profile</button> : null}
        <h2 className="font-display text-3xl text-navy">{view === "menu" ? "Profile" : view === "details" ? "Personal information" : view === "photo" ? "Profile picture" : view === "pin" ? (me.id === "MCA01" ? "Director Centre PIN" : "Change login PIN") : view === "lead-desk" ? "Protected access" : "Account access"}</h2>
      </div>

      {view === "menu" ? (
        <>
          <Card>
            <div className="flex items-center gap-3">
              <img src={me.photo} alt="" className="size-20 shrink-0 rounded-full border border-line object-cover" />
              <div className="min-w-0">
                <h3 className="break-words text-lg font-bold">{me.fullName}</h3>
                <p className="text-sm text-muted">{compactId(me.id)} · Level {me.level} · {me.role}</p>
                <p className="break-all text-xs text-muted">{me.email}</p>
              </div>
            </div>
          </Card>
          <div className="space-y-2">
            {entry("Personal information", "View and edit your name, contact and academic details.", "details")}
            {entry("Profile picture", "Submit a new profile picture for review.", "photo")}
            {entry(me.id === "MCA01" ? "Director Centre PIN" : "Change login PIN", "Update only this account PIN.", "pin")}
            {me.id === "MCA01" ? entry("Protected access", "Manage your separate Lead Desk PIN.", "lead-desk") : null}
            {entry("Account access", "Switch accounts, sign out or sign out other devices.", "account")}
            {me.id === "MCA01" ? <button type="button" onClick={() => push({ name: "dmc" })} className="flex min-h-16 w-full items-center justify-between gap-3 rounded-xl border border-line bg-card p-3 text-left"><span><span className="block text-sm font-semibold">Director Management Centre</span><span className="mt-1 block text-xs text-muted">Open the separately protected Director area.</span></span><span aria-hidden="true">›</span></button> : null}
          </div>
        </>
      ) : null}

      {view === "details" ? (
        <Card>
          <p className="text-sm text-muted">Your email address is read-only. Other profile details can be edited here.</p>
          <label className="mt-3 block text-sm font-semibold">Title / salutation
            <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={details.salutation} onChange={(event) => setDetails((current) => ({ ...current, salutation: event.target.value as "Mr" | "Miss" | "Mrs" | "" }))}>
              <option value="">No title</option><option value="Mr">Mr</option><option value="Miss">Miss</option><option value="Mrs">Mrs</option>
            </select>
          </label>
          <label className="mt-3 block text-sm font-semibold">Full name<Field className="mt-1" value={details.fullName} onChange={(event) => setDetails((current) => ({ ...current, fullName: event.target.value }))} autoComplete="name" /></label>
          <label className="mt-3 block text-sm font-semibold">Email address<Field className="mt-1" value={me.email} readOnly aria-label="Email address" /></label>
          <label className="mt-3 block text-sm font-semibold">Your contact phone number<Field className="mt-1" type="tel" inputMode="tel" autoComplete="tel" value={details.phone} onChange={(event) => setDetails((current) => ({ ...current, phone: event.target.value }))} /></label>
          <p className="mt-1 text-xs text-muted">Only authorized Mathematics Clinic administrators can see your number and call you.</p>
          <label className="mt-3 block text-sm font-semibold">Gender
            <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={details.gender} onChange={(event) => setDetails((current) => ({ ...current, gender: event.target.value }))}>
              <option>Male</option><option>Female</option><option>Other</option><option>Prefer not to say</option>
            </select>
          </label>
          <label className="mt-3 block text-sm font-semibold">Year of birth<Field className="mt-1" type="number" min="1900" max={new Date().getFullYear()} value={details.birthYear} onChange={(event) => setDetails((current) => ({ ...current, birthYear: event.target.value }))} /></label>
          <label className="mt-3 block text-sm font-semibold">Country<Field className="mt-1" value={details.country} onChange={(event) => setDetails((current) => ({ ...current, country: event.target.value }))} /></label>
          <label className="mt-3 block text-sm font-semibold">State / region<Field className="mt-1" value={details.state} onChange={(event) => setDetails((current) => ({ ...current, state: event.target.value }))} /></label>
          <label className="mt-3 block text-sm font-semibold">Academic level
            <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={details.level} onChange={(event) => setDetails((current) => ({ ...current, level: event.target.value }))}>
              <option value="1">Level 1</option><option value="2">Level 2</option><option value="3">Level 3</option>
            </select>
          </label>
          {detailsError ? <p role="alert" className="mt-3 text-sm text-miss">{detailsError}</p> : null}
          {detailsMessage ? <p role="status" className="mt-3 text-sm text-clinic">{detailsMessage}</p> : null}
          <Btn className="mt-4 w-full" disabled={detailsBusy} onClick={() => void saveDetails()}>{detailsBusy ? "Saving…" : "Save personal information"}</Btn>
        </Card>
      ) : null}

      {view === "photo" ? (
        <Card>
          <div className="flex items-center gap-3"><img src={me.photo} alt="" className="size-20 rounded-full border border-line object-cover" /><div><p className="font-semibold">Current picture</p><p className="text-xs text-muted">Your picture is stored in private account storage. Only signed-in app sessions receive a temporary display link.</p></div></div>
          <label className="mt-4 block text-sm font-semibold">Choose a new picture
            <input className="mt-2 block w-full text-sm" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setProfileImageFile(event.target.files?.[0] ?? null)} />
          </label>
          {profileImageMessage ? <p role="status" className="mt-3 text-sm text-muted">{profileImageMessage}</p> : null}
          <Btn className="mt-3 w-full" disabled={!profileImageFile || profileImageBusy} onClick={() => void savePhoto()}>{profileImageBusy ? "Submitting…" : "Save new picture"}</Btn>
        </Card>
      ) : null}

      {view === "pin" ? (
        <Card>
          <p className="text-sm text-muted">Keep your existing four-digit PIN until you choose a new one. Your current PIN is verified securely by Supabase.</p>
          <label className="mt-3 block text-sm font-semibold">Current PIN<Field className="mt-1" type="password" inputMode="numeric" maxLength={4} value={currentPin} onChange={(event) => setCurrentPin(event.target.value.replace(/\D/g, "").slice(0, 4))} /></label>
          <label className="mt-3 block text-sm font-semibold">New PIN<Field className="mt-1" type="password" inputMode="numeric" maxLength={4} value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, "").slice(0, 4))} /></label>
          <label className="mt-3 block text-sm font-semibold">Confirm new PIN<Field className="mt-1" type="password" inputMode="numeric" maxLength={4} value={confirmPin} onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 4))} /></label>
          {pinMessage ? <p role="status" className="mt-3 text-sm text-muted">{pinMessage}</p> : null}
          <Btn className="mt-3 w-full" disabled={pinBusy} onClick={() => void submitPinChange()}>{pinBusy ? "Changing PIN…" : "Change PIN"}</Btn>
        </Card>
      ) : null}

      {view === "lead-desk" ? <DirectorLeadDeskSecurity /> : null}

      {view === "account" ? (
        <Card>
          <h3 className="font-semibold">Account access</h3>
          <p className="mt-1 text-sm text-muted">Switching accounts requires the other account's four-digit PIN.</p>
          <Btn className="mt-3 w-full" tone="ghost" onClick={() => window.dispatchEvent(new Event("mc-open-account-switcher"))}>Switch account</Btn>
          <Btn className="mt-2 w-full" tone="ghost" onClick={() => logoutOthers()}>Sign out of other devices</Btn>
          <Btn className="mt-2 w-full" tone="paper" onClick={() => logout()}>Sign out of this account</Btn>
        </Card>
      ) : null}
    </div>
  );
}



type ClinicSecurityNotice = {
  id: string;
  event_type: "pin_verification_failed" | "pin_login_locked";
  failed_attempt_count: number;
  locked_until: string | null;
  created_at: string;
  read_at: string | null;
};

export function NoticeScreen() {
  const [announcements, setAnnouncements] = useState<Record<string, unknown>[]>([]);
  const [announcementError, setAnnouncementError] = useState("");
  const [announcementLoading, setAnnouncementLoading] = useState(false);
  const [openedAnnouncement, setOpenedAnnouncement] = useState<string | null>(null);
  const [pushMessage, setPushMessage] = useState("");
  const [securityNotices, setSecurityNotices] = useState<ClinicSecurityNotice[]>([]);
  const [securityClinicId, setSecurityClinicId] = useState<string | null>(null);
  const [reportedNotificationIds, setReportedNotificationIds] = useState<string[]>([]);
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [securityState, setSecurityState] = useState<"loading" | "ready" | "signed_out" | "error">("loading");
  const [securityError, setSecurityError] = useState("");

  const loadAnnouncements = useCallback(async () => {
    setAnnouncementLoading(true);
    try {
      const result = await listClinicNotifications();
      setAnnouncements(result.notifications);
      setAnnouncementError("");
    } catch (error) {
      setAnnouncementError(error instanceof Error ? error.message : "Announcements could not be loaded.");
    } finally {
      setAnnouncementLoading(false);
    }
  }, []);

  const loadSecurityNotices = useCallback(async () => {
    if (!supabase) {
      setSecurityState("signed_out");
      return;
    }
    setSecurityState("loading");
    setSecurityError("");
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !sessionData.session) {
      setSecurityState("signed_out");
      return;
    }
    const { data, error } = await supabase.functions.invoke("clinic-security-notifications", { body: { action: "list" } });
    if (error) {
      setSecurityError("Security notifications could not be loaded. Please try again.");
      setSecurityState("error");
      return;
    }
    setSecurityClinicId(typeof data?.clinic_id === "string" ? data.clinic_id : null);
    setReportedNotificationIds(Array.isArray(data?.reported_notification_ids) ? data.reported_notification_ids : []);
    setSecurityNotices(Array.isArray(data?.notifications) ? data.notifications : []);
    setSecurityState("ready");
  }, []);

  useEffect(() => {
    void loadAnnouncements();
    void loadSecurityNotices();
    const refresh = window.setInterval(() => {
      void loadAnnouncements();
      void loadSecurityNotices();
    }, 30000);
    return () => {
      window.clearInterval(refresh);
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, [loadAnnouncements, loadSecurityNotices]);

  const openAnnouncement = async (notice: Record<string, unknown>) => {
    const id = String(notice.id);
    setOpenedAnnouncement(id);
    const title = String(notice.title ?? "Announcement");
    const body = String(notice.body ?? "");
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(body ? title + ". " + body : title);
      utterance.lang = "en-NG";
      window.speechSynthesis.speak(utterance);
    }
    if (!notice.read_at) {
      try {
        await markClinicNotificationRead(id);
        setAnnouncements((rows) => rows.map((row) => String(row.id) === id ? { ...row, read_at: new Date().toISOString() } : row));
      } catch (error) {
        setAnnouncementError(error instanceof Error ? error.message : "Announcement could not be marked as read.");
      }
    }
  };

  const enablePush = async () => {
    setPushMessage("");
    try {
      const prompted = await promptOneSignalPermission();
      setPushMessage(prompted ? "OneSignal notification permission prompt opened." : "Push notifications are not configured yet. In-app announcements remain available.");
    } catch (error) {
      setPushMessage(error instanceof Error ? error.message : "Push notification setup could not be opened.");
    }
  };

  const markSecurityNoticeRead = async (id: string) => {
    if (!supabase) return;
    const { error } = await supabase.functions.invoke("clinic-security-notifications", { body: { action: "mark_read", notification_id: id } });
    if (error) {
      setSecurityError("That alert could not be marked as read.");
      return;
    }
    setSecurityNotices((rows) => rows.map((row) => row.id === id ? { ...row, read_at: new Date().toISOString() } : row));
  };

  const reportSecurityNotice = async (id: string) => {
    if (!supabase || reportedNotificationIds.includes(id)) return;
    setReportingId(id);
    setSecurityError("");
    const { error } = await supabase.functions.invoke("clinic-security-notifications", { body: { action: "report", notification_id: id } });
    setReportingId(null);
    if (error) {
      setSecurityError("The report could not be sent. Please try again.");
      return;
    }
    setReportedNotificationIds((rows) => rows.includes(id) ? rows : [...rows, id]);
  };

  const unread = securityNotices.filter((notice) => !notice.read_at).length;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-3xl text-navy">Notifications</h2>
        <Btn tone="ghost" onClick={() => { void loadAnnouncements(); void loadSecurityNotices(); }} disabled={announcementLoading || securityState === "loading"} aria-label="Refresh notifications">
          <RefreshCw size={16} className={announcementLoading || securityState === "loading" ? "animate-spin" : ""} /> Refresh
        </Btn>
      </div>

      {announcementError ? <p role="alert" className="text-sm text-miss">{announcementError}</p> : null}
      <section className="space-y-2">
        {announcements.length ? <h3 className="text-sm font-semibold">Notifications</h3> : null}
        {announcements.map((notice) => {
          const id = String(notice.id);
          const opened = openedAnnouncement === id;
          return (
            <Card key={id}>
              <button className="w-full text-left" aria-expanded={opened} onClick={() => void openAnnouncement(notice)}>
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold">{String(notice.title ?? "Announcement")}</span>
                  {!notice.read_at ? <span className="rounded-full bg-miss/10 px-2 py-1 text-[10px] font-bold text-miss">NEW</span> : <span className="text-xs text-muted">Read</span>}
                </div>
                <p className="mt-1 text-xs text-muted">{String(notice.category ?? "General")} · {notice.created_at ? new Date(String(notice.created_at)).toLocaleString() : ""}</p>
                {opened ? <p className="mt-3 whitespace-pre-wrap text-sm">{String(notice.body ?? "")}</p> : <p className="mt-2 text-xs text-clinic">Open announcement · read aloud</p>}
              </button>
            </Card>
          );
        })}

      </section>
      {securityNotices.length || securityError ? <Card>
        <div className="flex items-center gap-2">
          <ShieldAlert size={20} className="text-clinic" />
          <p className="font-semibold">Account access alerts {unread ? `· ${unread} unread` : ""}</p>
        </div>
        {securityState === "error" ? <p className="mt-3 text-sm text-miss">{securityError}</p> : null}

        {securityNotices.map((notice) => (
          <div key={notice.id} className={`mt-3 rounded-xl border p-3 ${notice.read_at ? "border-line bg-card" : "border-miss/40 bg-miss/5"}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold">{notice.event_type === "pin_login_locked" ? "Account temporarily locked" : "Unsuccessful sign-in attempt"}</p>
                <p className="mt-1 text-xs text-muted">{new Date(notice.created_at).toLocaleString()}</p>
              </div>
              {!notice.read_at ? <span className="rounded-full bg-miss/10 px-2 py-1 text-[10px] font-bold text-miss">NEW</span> : null}
            </div>
            <p className="mt-2 text-sm">Failed attempts: {notice.failed_attempt_count}</p>
            {notice.locked_until ? <p className="mt-1 text-xs font-semibold text-miss">Locked until {new Date(notice.locked_until).toLocaleString()}</p> : null}
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {!reportedNotificationIds.includes(notice.id) ? (
                <button className="text-sm font-semibold text-miss underline underline-offset-2 disabled:opacity-50" disabled={reportingId === notice.id} onClick={() => void reportSecurityNotice(notice.id)}>
                  {reportingId === notice.id ? "Sending report…" : "Report to Admin"}
                </button>
              ) : <span className="text-xs font-semibold text-clinic">Reported to Admin</span>}
              {!notice.read_at ? <button className="inline-flex items-center gap-1 text-xs font-semibold text-muted" onClick={() => void markSecurityNoticeRead(notice.id)}><CheckCheck size={14} /> Mark as read</button> : null}
            </div>
          </div>
        ))}
        {securityError && securityState !== "error" ? <p className="mt-2 text-xs text-miss">{securityError}</p> : null}
      </Card> : null}
    </div>
  );
}

export function DirectoryScreen() {
  const me = useClinic((s) => s.me());
  const push = useClinic((s) => s.push);
  const [query, setQuery] = useState("");
  const [clinicContacts, setClinicContacts] = useState<ClinicDirectoryContact[]>([]);
  const [contactsState, setContactsState] = useState<"loading" | "ready" | "error">("loading");
  const [contactsError, setContactsError] = useState("");
  const [linkedChildIds, setLinkedChildIds] = useState<string[]>([]);
  const [linkedParentIds, setLinkedParentIds] = useState<string[]>([]);
  const [directChatControls, setDirectChatControls] = useState({ teacher_to_teacher_enabled: false, parent_to_parent_enabled: false });
  const [childSocialControls, setChildSocialControls] = useState<Array<{ child_clinic_id: string; child_name: string; group_chat_enabled: boolean }>>([]);
  const [childSocialBusy, setChildSocialBusy] = useState<string | null>(null);
  const [childSocialError, setChildSocialError] = useState("");
  useEffect(() => {
    let active = true;
    void getClinicDirectory().then((result) => {
      if (!active) return;
      if (result.ok) {
        setClinicContacts(result.contacts);
        setContactsState("ready");
      } else {
        setContactsError(result.error);
        setContactsState("error");
      }
    });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    if (!me || !supabase) return;
    void (async () => {
      const { data: controls } = await supabase.from("mc_direct_chat_controls")
        .select("teacher_to_teacher_enabled,parent_to_parent_enabled").eq("id", true).maybeSingle();
      if (active && controls) setDirectChatControls({
        teacher_to_teacher_enabled: Boolean(controls.teacher_to_teacher_enabled),
        parent_to_parent_enabled: Boolean(controls.parent_to_parent_enabled),
      });
      if (me.role === "parent") {
        const result = await getParentLinkedChildren();
        if (active && result.ok) setLinkedChildIds(result.children.map((child) => child.clinic_id));
        const { data: socialControls } = await supabase.rpc("mc_list_my_child_social_chat_controls");
        if (active && Array.isArray(socialControls)) setChildSocialControls(socialControls.map((row: { child_clinic_id: string; child_name: string; group_chat_enabled: boolean }) => ({
          child_clinic_id: row.child_clinic_id,
          child_name: row.child_name,
          group_chat_enabled: Boolean(row.group_chat_enabled),
        })));
      } else if (me.role === "student") {
        const { data: parents } = await supabase.rpc("mc_list_my_linked_parent_clinic_ids");
        if (active && Array.isArray(parents)) setLinkedParentIds(parents.map((row: { parent_clinic_id: string }) => row.parent_clinic_id));
      }
    })();
    return () => { active = false; };
  }, [me?.id, me?.role]);
  const setChildGroupChat = async (childClinicId: string, enabled: boolean) => {
    if (!supabase) return;
    setChildSocialBusy(childClinicId);
    setChildSocialError("");
    try {
      const { error } = await supabase.rpc("mc_set_child_social_chat_enabled", {
        p_child_clinic_id: childClinicId,
        p_enabled: enabled,
      });
      if (error) throw error;
      setChildSocialControls((current) => current.map((child) => child.child_clinic_id === childClinicId
        ? { ...child, group_chat_enabled: enabled }
        : child));
    } catch (cause) {
      setChildSocialError(cause instanceof Error ? cause.message : "The child chat setting could not be saved.");
    } finally {
      setChildSocialBusy(null);
    }
  };
  const needle = query.trim().toLowerCase();
  const compactNeedle = needle.replace(/\s+/g, "");
  const contactRows = clinicContacts.filter((contact) =>
    !needle ||
    contact.full_name.toLowerCase().includes(needle) ||
    contact.clinic_id.toLowerCase().includes(compactNeedle) ||
    contact.phone.replace(/\s+/g, "").includes(compactNeedle)
  );
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Find a person</h2>
      <p className="text-sm text-muted">Search the registered Mathematics Clinic directory. Phone numbers are shown only when sharing is permitted.</p>
      {me?.role === "parent" ? (
        <Card>
          <p className="font-semibold">Manage your children's group chat</p>
          <p className="mt-1 text-xs text-muted">You can turn group discussion access on or off for each linked child. One-to-one parent/child messaging remains available.</p>
          {childSocialControls.length ? <div className="mt-2 space-y-2">
            {childSocialControls.map((child) => <label key={child.child_clinic_id} className="flex items-center justify-between gap-3 rounded-lg border border-line p-2 text-sm">
              <span className="min-w-0"><span className="block truncate font-medium">{child.child_name}</span><span className="text-xs text-muted">{child.child_clinic_id}</span></span>
              <input type="checkbox" checked={child.group_chat_enabled} disabled={childSocialBusy===child.child_clinic_id} onChange={(event) => void setChildGroupChat(child.child_clinic_id,event.target.checked)} aria-label={`Allow group chat for ${child.child_name}`} />
            </label>)}
          </div> : <p className="mt-2 text-xs text-muted">No linked children are available to manage.</p>}
          {childSocialError ? <p role="alert" className="mt-2 text-xs text-miss">{childSocialError}</p> : null}
        </Card>
      ) : null}
      <Field value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, Clinic ID, or phone number" aria-label="Search Clinic contacts" />
      {contactsState === "loading" ? <p className="text-sm text-muted">Loading registered contacts…</p> : null}
      {contactsState === "error" ? <p role="alert" className="text-sm text-miss">{contactsError}</p> : null}
      {contactsState === "ready" ? (
        <Card>
          <p className="font-semibold">Registered Clinic contacts · {clinicContacts.length}</p>
          {contactRows.length === 0 ? <p className="mt-2 text-sm text-muted">{needle ? "No registered contact matches that search." : "No available Clinic contacts have added a phone number yet."}</p> : null}
          <div className="mt-2 space-y-2">
            {contactRows.map((contact) => (
              <div key={contact.clinic_id} className="flex items-center gap-3 rounded-xl border border-line p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{contact.full_name}</p>
                  <p className="text-xs text-muted">{contact.clinic_id} · {contact.role}{contact.state ? ` · ${contact.state}` : ""}</p>
                  <p className="mt-1 text-sm tabular-nums">{contact.phone}</p>
                </div>
                {me && (
                  (me.role === "teacher" && contact.role === "teacher" && directChatControls.teacher_to_teacher_enabled) ||
                  (me.role === "parent" && contact.role === "student" && linkedChildIds.includes(contact.clinic_id)) ||
                  (me.role === "student" && contact.role === "parent" && linkedParentIds.includes(contact.clinic_id)) ||
                  (me.role === "parent" && contact.role === "parent" && directChatControls.parent_to_parent_enabled)
                ) ? (
                  <button type="button" className="rounded-xl border border-clinic px-3 py-2 text-sm font-semibold text-clinic" onClick={() => push({ name: "assoc", id: "direct:" + contact.clinic_id })}>Message</button>
                ) : null}
                <a className="rounded-xl border border-clinic px-3 py-2 text-sm font-semibold text-clinic" href={`tel:${contact.phone.replace(/[^0-9+]/g, "")}`} aria-label={`Call ${contact.full_name}`}>Call</a>
              </div>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}

export function InspectorScreen({ userId }: { userId: string }) {
  const people = useClinic((s) => s.people);
  const attempts = useClinic((s) => s.attempts);
  const sessions = useClinic((s) => s.sessions);
  const person = people.find((p) => p.id === userId);
  if (!person) return <Card>No such record.</Card>;
  const mine = attempts.filter((a) => a.userId === person.id);
  const ratio = mine.length ? Math.round((mine.filter((a) => a.correct).length / mine.length) * 100) : 0;
  const rank =
    people
      .filter((p) => p.level === person.level && p.role === "student")
      .sort((a, b) => b.points - a.points)
      .findIndex((p) => p.id === person.id) + 1;
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">{person.fullName}</h2>
      <Card>
        <p className="text-sm">Level {person.level} standing {rank || "—"}</p>
        <p className="text-sm">Attempt-to-accuracy {ratio}% across {mine.length} letters.</p>
        <p className="text-sm tabular-nums">
          {person.points} pts · {person.coins} coins
        </p>
      </Card>
      <h3 className="text-sm font-semibold">Lesson log</h3>
      {sessions
        .filter((s) => s.userId === person.id)
        .slice(0, 8)
        .map((session) => (
          <Card key={session.id}>
            <p className="text-sm">
              {session.mode} · Level {session.level} · {session.finished ? "closed" : "open"} · {session.questionIds.length} questions
            </p>
          </Card>
        ))}
    </div>
  );
}

export function AssociationsScreen() {
  const push = useClinic((s) => s.push);
  const me = useClinic((s) => s.me());
  const visibleAssociations = ASSOCS.filter((assoc) => me && canAccessAssociation(me.role, assoc.id, Boolean(me.subAdmin)));
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Associations</h2>
      {visibleAssociations.map((assoc) => (
        <button key={assoc.id} className="w-full rounded-card border border-line bg-card p-4 text-left shadow-sm" onClick={() => push({ name: "assoc", id: assoc.id })}>
          <span className="font-semibold">{assoc.title}</span>
          <span className="mt-1 block text-sm text-muted">{assoc.line}</span>
        </button>
      ))}
    </div>
  );
}

type AssociationMessage = {
  id: string;
  sender_user_id: string;
  sender_name: string;
  body: string;
  voice_path: string | null;
  voice_seconds: number | null;
  created_at: string;
  blocked_by_me?: boolean;
  deleted_for_everyone?: boolean;
};

export function AssocScreen({ id }: { id: string }) {
  const me = useClinic((s) => s.me());
  const isDirect = id.startsWith("direct:");
  const targetClinicId = isDirect ? id.slice("direct:".length) : "";
  const assoc = ASSOCS.find((item) => item.id === id);
  const [messages, setMessages] = useState<AssociationMessage[]>([]);
  const [conversationId, setConversationId] = useState("");
  const [userId, setUserId] = useState("");
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [blockedUserIds, setBlockedUserIds] = useState<string[]>([]);
  const [undoDelete, setUndoDelete] = useState<{ messageId: string; scope: "me" | "everyone"; label: string } | null>(null);
  const undoTimer = useRef<number | null>(null);
  const listEnd = useRef<HTMLDivElement | null>(null);

  const refresh = useCallback(async () => {
    const client = supabase;
    if (!client) throw new Error("Chat is temporarily unavailable.");
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth.user) throw new Error("Sign in to open this chat.");
    setUserId(auth.user.id);
    const { data: blockRows, error: blockError } = await client
      .from("mc_chat_user_blocks")
      .select("blocked_user_id")
      .eq("blocker_user_id", auth.user.id);
    if (blockError) throw blockError;
    setBlockedUserIds((blockRows ?? []).map((row) => String(row.blocked_user_id)));
    const { data: room, error: roomError } = isDirect
      ? await client.rpc("mc_open_direct_conversation", { p_target_clinic_id: targetClinicId })
      : await client.rpc("mc_open_association_conversation", { p_association_id: id });
    if (roomError) throw roomError;
    const roomId = String(room);
    setConversationId(roomId);
    const { data, error: messagesError } = isDirect
      ? await client.rpc("mc_list_direct_messages", { p_conversation_id: roomId })
      : await client.rpc("mc_list_association_messages", { p_association_id: id });
    if (messagesError) throw messagesError;
    const rows = (Array.isArray(data) ? data : []) as AssociationMessage[];
    setMessages(rows);
  }, [id, isDirect, targetClinicId]);

  useEffect(() => {
    if (!me || (!isDirect && !canAccessAssociation(me.role, id, Boolean(me.subAdmin)))) return;
    let active = true;
    setLoading(true);
    void refresh().then(() => { if (active) setError(""); })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Chat could not be opened."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [me?.id, id, isDirect, refresh]);

  useEffect(() => {
    const client = supabase;
    if (!client || !conversationId) return;
    const channel = client.channel("association-chat-" + conversationId)
      .on("postgres_changes", { event: "*", schema: "public", table: "mc_messages", filter: "room_id=eq." + conversationId }, () => {
        void refresh().catch(() => undefined);
      }).subscribe();
    return () => { void client.removeChannel(channel); };
  }, [conversationId, refresh]);

  useEffect(() => { listEnd.current?.scrollIntoView({ behavior: "smooth" }); }, [messages.length]);

  const sendMessage = async () => {
    if (!supabase || sending || !text.trim() || !conversationId) return;
    setSending(true);
    setError("");
    try {
      const { error: sendError } = isDirect
        ? (await supabase.rpc("mc_send_direct_message", {
            p_conversation_id: conversationId,
            p_body: text.trim(),
            p_idempotency_key: "direct-message:" + crypto.randomUUID(),
          }))
        : (await supabase.rpc("mc_send_association_message", {
            p_association_id: id, p_body: text.trim(), p_voice_path: null,
            p_voice_seconds: null,
            p_idempotency_key: "association-message:" + crypto.randomUUID(),
          }));
      if (sendError) throw sendError;
      setText("");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your message could not be sent.");
    } finally { setSending(false); }
  };

  const toggleBlock = async (targetUserId: string, targetName: string) => {
    if (!supabase || targetUserId === userId) return;
    const blocked = blockedUserIds.includes(targetUserId);
    if (!window.confirm(blocked ? `Unblock ${targetName}?` : `Block ${targetName}? Their messages will be hidden from you across Clinic chats.`)) return;
    try {
      const { error: blockError } = await supabase.rpc("mc_block_chat_user", {
        p_blocked_user_id: targetUserId,
        p_blocked: !blocked,
      });
      if (blockError) throw blockError;
      setBlockedUserIds((current) => blocked ? current.filter((id) => id !== targetUserId) : [...current, targetUserId]);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The block setting could not be saved.");
    }
  };

  const deleteMessage = async (messageId: string, scope: "me" | "everyone") => {
    if (!supabase) return;
    if (scope === "everyone" && !window.confirm("Delete this message for everyone in the group?")) return;
    setError("");
    try {
      const { data, error: deleteError } = await supabase.rpc("mc_delete_association_message", {
        p_message_id: messageId,
        p_scope: scope,
      });
      if (deleteError) throw deleteError;
      if (data?.ok !== true) throw new Error("The message deletion could not be confirmed.");
      if (undoTimer.current !== null) window.clearTimeout(undoTimer.current);
      setUndoDelete({ messageId, scope, label: scope === "everyone" ? "Message deleted for everyone." : "Message deleted for you." });
      undoTimer.current = window.setTimeout(() => setUndoDelete(null), 3000);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The message could not be deleted.");
    }
  };

  const undoMessageDelete = async () => {
    if (!supabase || !undoDelete) return;
    const current = undoDelete;
    if (undoTimer.current !== null) window.clearTimeout(undoTimer.current);
    setUndoDelete(null);
    try {
      const { error: undoError } = await supabase.rpc("mc_undo_association_message_delete", {
        p_message_id: current.messageId,
        p_scope: current.scope,
      });
      if (undoError) throw undoError;
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The three-second undo period has expired.");
    }
  };

  useEffect(() => () => {
    if (undoTimer.current !== null) window.clearTimeout(undoTimer.current);
  }, []);

  const reportMessage = async (messageId: string) => {
    if (!supabase) return;
    const reasonInput = window.prompt("Report reason: harassment, bullying, spam, inappropriate, threats, or other.", "other");
    if (reasonInput === null) return;
    const reason = reasonInput.trim().toLowerCase();
    if (!["harassment", "bullying", "spam", "inappropriate", "threats", "other"].includes(reason)) {
      setError("Choose one of the listed report reasons.");
      return;
    }
    const details = window.prompt("Briefly explain why this message should be reviewed. Do not include private information.");
    if (details === null) return;
    if (details.trim().length < 5) {
      setError("Please provide at least five characters so the moderation team can understand the report.");
      return;
    }
    try {
      const { error: reportError } = await supabase.rpc("mc_report_chat_message", {
        p_message_id: messageId,
        p_reason: reason,
        p_details: details.trim(),
      });
      if (reportError) throw reportError;
      window.alert("Your report has been sent to the moderation team.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The report could not be submitted.");
    }
  };

  if (!me || (!isDirect && !canAccessAssociation(me.role, id, Boolean(me.subAdmin)))) return <Card>This conversation is not available to your account.</Card>;
  if (!isDirect && !assoc) return <Card>Association not found.</Card>;
  return (
    <div className="flex h-[calc(100dvh-190px)] min-h-[420px] flex-col">
      <div className="border-b border-line pb-3"><h2 className="font-display text-2xl text-navy">{isDirect ? "Private conversation" : assoc?.title}</h2></div>
      {me.role === "student" && !isDirect ? <Card>
        <p className="font-semibold">Stay safe online</p>
        <p className="mt-1 text-xs text-muted">Keep messages school-related. Do not share your phone number, home address, email, passwords, PINs, private photos or social-media details. Do not agree to meet someone from chat. If a message makes you uncomfortable, block and report it and tell your parent, guardian or teacher.</p>
      </Card> : null}
      <div className="flex-1 space-y-2 overflow-y-auto py-3">
        {loading ? <p className="text-center text-sm text-muted">Loading messages…</p> : null}
        {!loading && messages.length === 0 ? <p className="pt-10 text-center text-sm text-muted">No messages yet. Start the conversation.</p> : null}
        {messages.map((message) => {
          const mine = message.sender_user_id === userId;
          return (
            <div key={message.id} className={mine ? "flex justify-end" : "flex justify-start"}>
              <div className={`max-w-[85%] rounded-2xl px-3 py-2 shadow-sm ${mine ? "rounded-br-sm bg-clinic text-white" : "rounded-bl-sm border border-line bg-card text-ink"}`}>
                {!mine ? <p className="mb-1 text-[11px] font-bold text-clinic">{message.sender_name}</p> : null}
                {message.deleted_for_everyone
                  ? <p className="text-xs italic opacity-80">This message was deleted.</p>
                  : message.blocked_by_me && !mine
                    ? <p className="text-xs opacity-80">You blocked this member. Their messages are hidden.</p>
                    : <>
                        {message.body ? <p className="whitespace-pre-wrap break-words text-sm">{message.body}</p> : null}
                        {message.voice_path ? <p className="mt-1 text-xs opacity-80">Voice notes are temporarily disabled.</p> : null}
                      </>}
                <div className="mt-2 flex flex-wrap gap-3 border-t border-current/15 pt-2 text-[10px]">
                  {!message.deleted_for_everyone ? <button type="button" className="underline" onClick={() => void deleteMessage(message.id, "me")}>Delete for me</button> : null}
                  {!message.deleted_for_everyone && mine ? <button type="button" className="underline" onClick={() => void deleteMessage(message.id, "everyone")}>Delete for everyone</button> : null}
                  {!mine && !message.deleted_for_everyone ? <button type="button" className="underline" onClick={() => void reportMessage(message.id)}>Report</button> : null}
                  {!mine && !message.deleted_for_everyone ? <button type="button" className="underline" onClick={() => void toggleBlock(message.sender_user_id, message.sender_name)}>
                    {message.blocked_by_me || blockedUserIds.includes(message.sender_user_id) ? "Unblock" : "Block"}
                  </button> : null}
                </div>
                <p className={`mt-1 text-right text-[10px] ${mine ? "text-white/70" : "text-muted"}`}>{new Date(message.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>
              </div>
            </div>
          );
        })}
        <div ref={listEnd} />
      </div>
      {error ? <p role="alert" className="mb-2 text-xs text-miss">{error}</p> : null}
      {undoDelete ? <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-line bg-card px-3 py-2 text-xs" role="status">
        <span>{undoDelete.label}</span>
        <button type="button" className="font-bold text-clinic underline" onClick={() => void undoMessageDelete()}>Undo · 3s</button>
      </div> : null}
      <div className="sticky bottom-0 flex items-end gap-2 border-t border-line bg-paper pt-3">
        <Field value={text} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }} placeholder="Message" aria-label="Message" />
        <Btn className="size-11 shrink-0 px-0" tone="clinic" disabled={sending || !text.trim()} onClick={() => void sendMessage()} aria-label="Send message"><Send className="size-4" /></Btn>
      </div>
      <p className="mt-1 text-[10px] text-muted">Voice notes are temporarily turned off. Existing recordings are retained securely; recording and playback will be tested after Cloudflare is activated.</p>
    </div>
  );
}

export function TeacherScreen() {
  const push = useClinic((s) => s.push);
  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold tracking-wide text-clinic uppercase">Under development</p>
      <h2 className="font-display text-3xl text-navy">Teacher studio</h2>
      <Card>
        <h3 className="font-semibold">Peer interaction</h3>
        <p className="text-sm text-muted">The level floors are the peer hub for now.</p>
        <Btn className="mt-2" tone="ghost" onClick={() => push({ name: "chat" })}>
          Open floors
        </Btn>
      </Card>
      <Card>
        <h3 className="font-semibold">Public discussion</h3>
        <p className="text-sm text-muted">Use the shared Student Association board. Private role-based chat is not available.</p>
        <Btn className="mt-2" tone="ghost" onClick={() => push({ name: "assoc", id: "student" })}>
          Student Association
        </Btn>
      </Card>
      <Card>
        <h3 className="font-semibold">Self-improvement</h3>
        <ul className="mt-2 list-disc pl-5 text-sm">
          <li>One worked solution a week</li>
          <li>Mark attempt-to-accuracy, not only the score</li>
          <li>Film first, then the letters</li>
        </ul>
      </Card>
      <Card>
        <h3 className="font-semibold">Sunday papers and invites</h3>
        <p className="text-sm text-muted">Default Sunday 3pm state, 4pm interstate, 5pm national. ++ stays in the finals. Invite pays 10 coins after 3 lessons.</p>
        <InviteBox />
      </Card>
      <Card>
        <h3 className="font-semibold">Assignment workspace</h3>
        <p className="text-sm text-muted">Create assignments, submit work and review marking.</p>
        <Btn className="mt-2" onClick={() => push({ name: "assignments" })}>
          Open assignments
        </Btn>
      </Card>
    </div>
  );
}

function InviteBox() {
  const [contact, setContact] = useState("");
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const result = await listClinicInvites();
      setRows(result.invites);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Invitations could not be loaded.");
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  return (
    <form className="mt-2 space-y-2" onSubmit={(event) => {
      event.preventDefault();
      if (!contact.trim()) return;
      setBusy(true);
      setError("");
      const isEmail = contact.includes("@");
      void createClinicInvite(isEmail ? { email: contact.trim() } : { phone: contact.trim() })
        .then(async () => { setContact(""); await refresh(); })
        .catch((cause) => setError(cause instanceof Error ? cause.message : "Invitation could not be created."))
        .finally(() => setBusy(false));
    }}>
      <Field value={contact} onChange={(event) => setContact(event.target.value)} placeholder="Invitee email or phone number" aria-label="Invitee email or phone"/>
      <Btn type="submit" tone="ghost" disabled={busy || !contact.trim()}>{busy ? "Creating…" : "Create invitation"}</Btn>
      {error ? <p role="alert" className="text-xs text-miss">{error}</p> : null}
      {rows.map((row) => (
        <p key={String(row.id)} className="text-xs text-muted">
          {String(row.invite_code)} · {String(row.status)} · {String(row.reward_coins)} reward coins
        </p>
      ))}
    </form>
  );
}

export function ParentScreen() {
  const me = useClinic((s) => s.me());
  const [secureChildren, setSecureChildren] = useState<ParentLinkedChild[]>([]);
  const [familyMessage, setFamilyMessage] = useState("Loading linked children…");
  const [coinRequests, setCoinRequests] = useState<ParentCoinRequest[]>([]);
  const [coinRequestStatus, setCoinRequestStatus] = useState("");
  useEffect(() => {
    if (me?.role !== "parent") return;
    let active = true;
    void getParentLinkedChildren().then((result) => {
      if (!active) return;
      if (result.ok) {
        setSecureChildren(result.children);
        setFamilyMessage(result.children.length ? "" : "No child accounts are linked yet. Ask your child to add this parent's phone number in their profile.");
      } else {
        setFamilyMessage(result.error);
      }
    });
    return () => { active = false; };
  }, [me?.id, me?.role]);
  const seenCoinRequests = useRef<Set<string>>(new Set());
  const firstCoinRequestLoad = useRef(true);
  useEffect(() => {
    if (me?.role !== "parent") return;
    let active = true;
    const refreshRequests = async () => {
      const result = await listParentCoinRequests();
      if (!active) return;
      if (!result.ok) {
        setCoinRequestStatus(result.error);
        return;
      }
      const nextRequests = result.data.requests || [];
      const newPending = firstCoinRequestLoad.current
        ? []
        : nextRequests.filter((request) => request.status === "pending" && !seenCoinRequests.current.has(request.request_id));
      for (const request of nextRequests) seenCoinRequests.current.add(request.request_id);
      firstCoinRequestLoad.current = false;
      setCoinRequests(nextRequests);
      setCoinRequestStatus("");
      if (newPending.length) {
        const names = newPending.map((request) => request.child_name).join(", ");
        const announcement = new SpeechSynthesisUtterance(
          newPending.length === 1
            ? `New coin request from ${names}.`
            : `You have ${newPending.length} new coin requests from ${names}.`,
        );
        if ("speechSynthesis" in window) {
          window.speechSynthesis.cancel();
          window.speechSynthesis.speak(announcement);
        }
        if ("Notification" in window && Notification.permission === "granted") {
          new Notification("Mathematics Clinic coin request", {
            body: newPending.length === 1 ? `${names} requested coins.` : `${newPending.length} children requested coins.`,
          });
        }
      }
    };
    void refreshRequests();
    const timer = window.setInterval(() => void refreshRequests(), 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, [me?.id, me?.role]);
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Parent desk</h2>
      <Card>
        <p className="text-sm text-muted">Linking a child is free. There is no child limit and no monthly child fee. You see progress, not their PIN. Coin requests from a child wait for your accept.</p>
        <div className="mt-3 border-t border-line pt-3">
          <p className="font-semibold">Children linked to this parent account</p>
          {familyMessage ? <p className="mt-2 text-sm text-muted">{familyMessage}</p> : null}
          {secureChildren.map((child) => (
            <div key={child.clinic_id} className="mt-2 rounded-xl border border-line p-3">
              <p className="font-semibold">{child.full_name}</p>
              <p className="text-xs text-muted">{child.clinic_id} · {child.academic_level ? `Level ${child.academic_level}` : "Level not set"}{child.state ? ` · ${child.state}` : ""}</p>
              <p className="mt-2 text-sm">Practice attempts: {child.practice_attempts} · Completed: {child.completed_practices}</p>
              <p className="text-sm">Practice score: {child.practice_score} · Points: {child.points_balance} · Coins: {child.coin_balance}</p>
              <p className="mt-1 text-xs text-clinic">Family link active</p>
            </div>
          ))}
        </div>
        <div className="mt-4 border-t border-line pt-3">
          <p className="font-semibold">Coin requests from your children</p>
          <Btn className="mt-2" tone="ghost" onClick={() => {
            if ("speechSynthesis" in window) {
              window.speechSynthesis.cancel();
              window.speechSynthesis.speak(new SpeechSynthesisUtterance("Mathematics Clinic voice alerts are enabled."));
            }
            if ("Notification" in window && Notification.permission === "default") void Notification.requestPermission();
          }}>Enable voice alerts</Btn>
          {coinRequestStatus ? <p className="mt-2 text-xs text-miss">{coinRequestStatus}</p> : null}
          {coinRequests.length === 0 && !coinRequestStatus ? <p className="mt-2 text-sm text-muted">No coin requests yet.</p> : null}
          {coinRequests.map((request) => (
            <div key={request.request_id} className="mt-2 rounded-xl border border-line p-3">
              <p className="font-semibold">{request.child_name} · {request.requested_coins} coins</p>
              <p className="text-xs text-muted">{request.child_clinic_id} · {new Date(request.created_at).toLocaleString()}</p>
              {request.note ? <p className="mt-1 text-sm">{request.note}</p> : null}
              <p className="mt-1 text-xs font-semibold capitalize">Status: {request.status}</p>
              {request.status === "pending" || request.status === "postponed" ? (
                <div className="mt-2 space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <Btn onClick={async () => {
                      const result = await respondToParentCoinRequest(request.request_id, "accepted");
                      if (result.ok) setCoinRequests((rows) => rows.map((row) => row.request_id === request.request_id ? { ...row, status: "accepted", postponed_until: null } : row));
                      else setCoinRequestStatus(result.error);
                    }}>Accept request</Btn>
                    <Btn tone="paper" onClick={async () => {
                      const result = await respondToParentCoinRequest(request.request_id, "declined");
                      if (result.ok) setCoinRequests((rows) => rows.map((row) => row.request_id === request.request_id ? { ...row, status: "declined", postponed_until: null } : row));
                      else setCoinRequestStatus(result.error);
                    }}>Decline</Btn>
                  </div>
                  <p className="text-xs text-muted">Postpone this request:</p>
                  <div className="flex flex-wrap gap-2">
                    {([15, 30, 60, 120, 360] as const).map((minutes) => (
                      <Btn key={minutes} tone="ghost" onClick={async () => {
                        const result = await postponeParentCoinRequest(request.request_id, minutes);
                        if (result.ok) setCoinRequests((rows) => rows.map((row) => row.request_id === request.request_id ? { ...row, status: "postponed", postponed_until: result.data.postponed_until } : row));
                        else setCoinRequestStatus(result.error);
                      }}>{minutes < 60 ? `${minutes} min` : `${minutes / 60} hr`}</Btn>
                    ))}
                  </div>
                </div>
              ) : null}
              {request.status === "postponed" && request.postponed_until ? (
                <p className="mt-1 text-xs text-muted">Remind again: {new Date(request.postponed_until).toLocaleString()}</p>
              ) : null}
            </div>
          ))}
          <p className="mt-2 text-xs text-muted">Accepting a request does not charge you or add coins. A verified Paystack purchase and direct child-wallet credit are still required.</p>
        </div>
      </Card>
    </div>
  );
}
