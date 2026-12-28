import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, LoaderCircle, Mic, MicOff, PhoneOff, Video } from "lucide-react";
import { Btn, Card } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";

type Props = { sessionId: string; title: string; isTeacher: boolean; onLeave: () => void };

export function LiveTutorialClassroom({ sessionId, title, isTeacher, onLeave }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef<any>(null);
  const [status, setStatus] = useState("Connecting securely to the classroom…");
  const [error, setError] = useState("");
  const [connected, setConnected] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const mediaElements = useRef(new Map<string, HTMLElement>());

  useEffect(() => {
    let cancelled = false;
    let room: any = null;
    let sdk: any = null;
    const attach = (track: any, participant: any) => {
      if (!stageRef.current || !sdk) return;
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
        else {
          const media = element.querySelector("video");
          if (media) track.detach(media);
        }
        element.remove();
        mediaElements.current.delete(key);
      } else {
        track.detach().forEach((node: HTMLElement) => node.remove());
      }
    };
    const connect = async () => {
      try {
        if (!supabase) throw new Error("The secure Mathematics Clinic connection is unavailable.");
        const { data, error: tokenError } = await supabase.functions.invoke("teacher-tutorial-sessions", {
          body: { action: "join", session_id: sessionId },
        });
        if (tokenError || data?.ok !== true || !data?.url || !data?.token) {
          throw new Error(data?.error || "The classroom access token could not be issued.");
        }
        if (cancelled) return;
        setStatus("Loading secure classroom media…");
        const sdkUrl = "https://esm.sh/livekit-client@2.26.3?bundle";
        sdk = await import(/* @vite-ignore */ sdkUrl);
        if (cancelled) return;
        room = new sdk.Room({ adaptiveStream: true, dynacast: true });
        roomRef.current = room;
        room.on(sdk.RoomEvent.TrackSubscribed, (track: any, _publication: any, participant: any) => attach(track, participant));
        room.on(sdk.RoomEvent.TrackUnsubscribed, (track: any, _publication: any, participant: any) => detach(track, participant));
        room.on(sdk.RoomEvent.LocalTrackPublished, (publication: any, participant: any) => {
          if (publication.track) attach(publication.track, participant);
        });
        room.on(sdk.RoomEvent.LocalTrackUnpublished, (publication: any, participant: any) => {
          if (publication.track) detach(publication.track, participant);
        });
        room.on(sdk.RoomEvent.ParticipantConnected, (participant: any) => setStatus((participant.name || "A participant") + " joined the class."));
        room.on(sdk.RoomEvent.ParticipantDisconnected, (participant: any) => setStatus((participant.name || "A participant") + " left the class."));
        room.on(sdk.RoomEvent.Disconnected, () => { setConnected(false); setStatus("Disconnected from the classroom."); });
        await room.connect(data.url, data.token);
        if (cancelled) { await room.disconnect(); return; }
        setConnected(true);
        setStatus("Connected. Allow camera and microphone access to begin teaching.");
        try {
          await room.localParticipant.setCameraEnabled(true);
          setCameraOn(true);
          await room.localParticipant.setMicrophoneEnabled(true);
          setMicOn(true);
          setStatus("You are live in the classroom.");
        } catch (mediaError) {
          setError(mediaError instanceof Error ? mediaError.message : "Camera or microphone permission was not granted.");
          setStatus("Connected. Turn on your camera and microphone when ready.");
        }
        for (const participant of room.remoteParticipants.values()) {
          for (const publication of participant.trackPublications.values()) {
            if (publication.track && publication.isSubscribed) attach(publication.track, participant);
          }
        }
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "The LiveKit classroom could not be opened.");
          setStatus("Classroom connection failed.");
        }
      }
    };
    void connect();
    return () => {
      cancelled = true;
      roomRef.current = null;
      try { room?.removeAllListeners?.(); void room?.disconnect?.(); } catch { /* Release local media on teardown. */ }
      for (const element of mediaElements.current.values()) element.remove();
      mediaElements.current.clear();
    };
  }, [sessionId]);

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
    setBusy(true);
    try { await roomRef.current?.disconnect?.(); } finally { roomRef.current = null; onLeave(); }
  };

  return <div className="space-y-3">
    <Card className="border-clinic/40">
      <div className="flex items-center gap-2"><Video className="size-5 text-clinic"/><div className="min-w-0 flex-1"><h2 className="truncate text-lg font-extrabold text-navy">{title}</h2><p className="text-xs text-muted">{isTeacher ? "Teacher classroom" : "Student classroom"} · LiveKit secure room</p></div><span className={"rounded-full px-2 py-1 text-[10px] font-extrabold " + (connected ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900")}>{connected ? "CONNECTED" : "CONNECTING"}</span></div>
      <p className="mt-2 text-xs font-semibold text-muted">{status}</p>
      <div ref={stageRef} className="mt-3 grid min-h-56 grid-cols-1 gap-2 bg-slate-950 p-2 sm:grid-cols-2" aria-label="Live classroom video tiles">
        {!connected ? <div className="flex min-h-52 items-center justify-center gap-2 text-sm font-semibold text-white"><LoaderCircle className="size-5 animate-spin"/>Connecting…</div> : null}
      </div>
      {error ? <p role="alert" className="mt-2 rounded-lg bg-red-50 p-2 text-xs font-semibold text-red-800">{error}</p> : null}
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Btn tone={cameraOn ? "clinic" : "paper"} disabled={!connected || busy} onClick={() => void toggleCamera()}>{cameraOn ? <Camera className="size-4"/> : <CameraOff className="size-4"/>}{cameraOn ? "Camera on" : "Camera off"}</Btn>
        <Btn tone={micOn ? "clinic" : "paper"} disabled={!connected || busy} onClick={() => void toggleMic()}>{micOn ? <Mic className="size-4"/> : <MicOff className="size-4"/>}{micOn ? "Mic on" : "Mic off"}</Btn>
        <Btn tone="miss" disabled={busy} onClick={() => void leave()}><PhoneOff className="size-4"/>Leave</Btn>
      </div>
    </Card>
  </div>;
}
