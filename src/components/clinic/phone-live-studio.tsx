import { useCallback, useEffect, useRef, useState } from "react";
import { Btn, Card } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";

type StudioAction = "camera" | "mic" | "volume" | "break" | "background" | "equalizer";
type StudioState = {
  cameraOn: boolean;
  micMuted: boolean;
  volume: number;
  onBreak: boolean;
  background: string;
  eq: { low: number; mid: number; high: number };
};

const initialState: StudioState = {
  cameraOn: false, micMuted: false, volume: 80, onBreak: false,
  background: "none", eq: { low: 0, mid: 0, high: 0 },
};

/**
 * Phone-side production preview and paired remote control surface.
 * The YouTube RTMP stream still requires a media gateway/encoder; this
 * component deliberately labels its camera view as a local preview.
 */
export function PhoneLiveStudio() {
  const [state, setState] = useState<StudioState>(initialState);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("Camera is off. Start the preview when you are ready.");
  const [pairCode, setPairCode] = useState("");
  const [remoteCode, setRemoteCode] = useState("");
  const [role, setRole] = useState<"host" | "remote">("host");
  const [paired, setPaired] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const channelRef = useRef<ReturnType<NonNullable<typeof supabase>["channel"]> | null>(null);
  const audioRef = useRef<{ context: AudioContext; gain: GainNode; filters: BiquadFilterNode[] } | null>(null);
  const stateRef = useRef(state);
  useEffect(() => { stateRef.current = state; }, [state]);

  const stopPreview = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    if (audioRef.current) {
      void audioRef.current.context.close();
      audioRef.current = null;
    }
    setState((current) => ({ ...current, cameraOn: false }));
  }, []);

  const startPreview = useCallback(async () => {
    setBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      const context = new AudioContext();
      const source = context.createMediaStreamSource(stream);
      const low = context.createBiquadFilter(); low.type = "lowshelf"; low.frequency.value = 180;
      const mid = context.createBiquadFilter(); mid.type = "peaking"; mid.frequency.value = 1200; mid.Q.value = 0.8;
      const high = context.createBiquadFilter(); high.type = "highshelf"; high.frequency.value = 4500;
      const gain = context.createGain(); gain.gain.value = stateRef.current.volume / 100;
      source.connect(low).connect(mid).connect(high).connect(gain).connect(context.destination);
      audioRef.current = { context, gain, filters: [low, mid, high] };
      setState((current) => ({ ...current, cameraOn: true, micMuted: false }));
      setNotice("Phone camera and microphone preview are running on this device.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Camera or microphone permission was not granted.");
    } finally { setBusy(false); }
  }, []);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    if (audioRef.current) void audioRef.current.context.close();
    if (channelRef.current && supabase) void supabase.removeChannel(channelRef.current);
  }, []);

  const applyState = useCallback((next: StudioState) => {
    setState(next);
    const stream = streamRef.current;
    stream?.getAudioTracks().forEach((track) => { track.enabled = !next.micMuted; });
    if (audioRef.current) {
      audioRef.current.gain.gain.value = next.volume / 100;
      audioRef.current.filters.forEach((filter, index) => {
        filter.gain.value = [next.eq.low, next.eq.mid, next.eq.high][index] ?? 0;
      });
    }
  }, []);

  const publish = useCallback((action: StudioAction, value: unknown) => {
    const channel = channelRef.current;
    if (channel && role === "host") void channel.send({ type: "broadcast", event: "studio-control", payload: { action, value } });
  }, [role]);

  const update = useCallback((patch: Partial<StudioState>, action: StudioAction, value: unknown) => {
    const next = { ...stateRef.current, ...patch };
    applyState(next);
    publish(action, value);
  }, [applyState, publish]);

  const createPair = async () => {
    if (!supabase) { setNotice("Secure realtime connection is unavailable."); return; }
    const code = String(Math.floor(100000 + Math.random() * 900000));
    setPairCode(code); setRole("host"); setPaired(false);
    if (channelRef.current) await supabase.removeChannel(channelRef.current);
    const channel = supabase.channel("mc-phone-studio-" + code, { config: { broadcast: { self: false } } });
    channel.on("broadcast", { event: "studio-control" }, ({ payload }) => {
      const { action, value } = payload as { action: StudioAction; value: unknown };
      const current = stateRef.current;
      if (action === "mic") update({ micMuted: Boolean(value) }, action, value);
      if (action === "volume") update({ volume: Number(value) }, action, value);
      if (action === "break") update({ onBreak: Boolean(value) }, action, value);
      if (action === "background") update({ background: String(value) }, action, value);
      if (action === "equalizer") update({ eq: value as StudioState["eq"] }, action, value);
      if (action === "camera" && value === false) { stopPreview(); setState({ ...current, cameraOn: false }); }
    });
    channel.subscribe((status) => { if (status === "SUBSCRIBED") setNotice("Remote control ready. Enter this six-digit code on the second phone."); });
    channelRef.current = channel;
  };

  const joinPair = async () => {
    if (!supabase || !/^\d{6}$/.test(remoteCode)) { setNotice("Enter the six-digit control code from the host phone."); return; }
    if (channelRef.current) await supabase.removeChannel(channelRef.current);
    const channel = supabase.channel("mc-phone-studio-" + remoteCode, { config: { broadcast: { self: false } } });
    channel.on("broadcast", { event: "studio-control" }, ({ payload }) => {
      const { action, value } = payload as { action: StudioAction; value: unknown };
      setNotice("Host updated " + action + ".");
    });
    channel.subscribe((status) => { if (status === "SUBSCRIBED") { setRole("remote"); setPaired(true); setNotice("This phone is paired as the remote control."); } });
    channelRef.current = channel;
  };

  const remoteSend = (action: StudioAction, value: unknown) => {
    if (channelRef.current && role === "remote") void channelRef.current.send({ type: "broadcast", event: "studio-control", payload: { action, value } });
  };

  const switchCamera = async () => {
    const stream = streamRef.current;
    if (!stream) return;
    const current = stream.getVideoTracks()[0]?.getSettings().facingMode;
    const next = await navigator.mediaDevices.getUserMedia({ video: { facingMode: current === "environment" ? "user" : "environment" }, audio: false });
    const replacement = next.getVideoTracks()[0];
    const old = stream.getVideoTracks()[0];
    if (old && replacement) { stream.removeTrack(old); stream.addTrack(replacement); old.stop(); }
    if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play().catch(() => undefined); }
  };

  const setMic = (muted: boolean) => role === "host"
    ? update({ micMuted: muted }, "mic", muted)
    : remoteSend("mic", muted);
  const setVolume = (volume: number) => role === "host"
    ? update({ volume }, "volume", volume)
    : remoteSend("volume", volume);
  const setBreak = (onBreak: boolean) => role === "host"
    ? update({ onBreak }, "break", onBreak)
    : remoteSend("break", onBreak);
  const setBackground = (background: string) => role === "host"
    ? update({ background }, "background", background)
    : remoteSend("background", background);
  const setEq = (eq: StudioState["eq"]) => role === "host"
    ? update({ eq }, "equalizer", eq)
    : remoteSend("equalizer", eq);

  return <Card>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="font-semibold">Phone Live Studio</h3><p className="text-xs text-muted">Use this phone or pair a second phone as a remote.</p></div>
      <span className="rounded-full bg-mist px-2 py-1 text-[10px] font-bold">PHONE MODE · PREVIEW</span>
    </div>
    <div className="mt-3 overflow-hidden rounded-xl bg-black">
      <div className="relative aspect-video">
        <video ref={videoRef} autoPlay muted playsInline className="h-full w-full object-cover" />
        {state.onBreak ? <div className="absolute inset-0 flex items-center justify-center bg-navy text-center text-white"><div><p className="text-xs font-bold uppercase tracking-widest">Mathematics Clinic</p><p className="mt-2 text-2xl font-bold">Short Break</p><p className="mt-1 text-sm text-white/70">We'll be right back</p></div></div> : null}
        {!state.cameraOn && !state.onBreak ? <div className="absolute inset-0 flex items-center justify-center text-sm text-white/80">Camera preview is off</div> : null}
        {state.background !== "none" && !state.onBreak ? <div className="pointer-events-none absolute bottom-2 left-2 rounded-lg bg-black/65 px-2 py-1 text-[10px] text-white">Background selected: {state.background} · visual preview effect pending</div> : null}
      </div>
    </div>
    <p role="status" className="mt-2 text-xs text-muted">{notice}</p>
    <div className="mt-3 flex flex-wrap gap-2">
      {role === "host" ? <Btn disabled={busy} onClick={() => state.cameraOn ? stopPreview() : void startPreview()}>{busy ? "Opening camera…" : state.cameraOn ? "Stop camera preview" : "Start phone camera & mic"}</Btn> : <Btn tone="ghost" onClick={() => setRole("host")}>Leave remote mode</Btn>}
      {role === "host" && state.cameraOn ? <Btn tone="ghost" onClick={() => void switchCamera()}>Switch front / back</Btn> : null}
      <Btn tone="ghost" onClick={() => setMic(!state.micMuted)}>{state.micMuted ? "Unmute mic" : "Mute mic"}</Btn>
      <Btn tone={state.onBreak ? "clinic" : "ghost"} onClick={() => setBreak(!state.onBreak)}>{state.onBreak ? "Return to programme" : "Play short break"}</Btn>
    </div>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <label className="text-xs font-semibold">Microphone monitor volume · {state.volume}%<input className="mt-2 w-full" type="range" min="0" max="150" value={state.volume} onChange={(event) => setVolume(Number(event.target.value))} /></label>
      <label className="text-xs font-semibold">Background<select className="mt-2 min-h-10 w-full rounded-xl border border-line bg-card px-3" value={state.background} onChange={(event) => setBackground(event.target.value)}><option value="none">Original camera</option><option value="clinic-navy">Clinic navy</option><option value="classroom">Classroom</option><option value="studio">Studio</option><option value="custom">Custom background (upload later)</option></select></label>
    </div>
    <div className="mt-3 rounded-xl border border-line p-3">
      <p className="text-sm font-semibold">Audio equalizer · local monitor</p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {(["low","mid","high"] as const).map((band) => <label key={band} className="text-xs capitalize">{band} · {state.eq[band]} dB<input className="mt-2 w-full" type="range" min="-12" max="12" value={state.eq[band]} onChange={(event) => setEq({ ...state.eq, [band]: Number(event.target.value) })} /></label>)}
      </div>
    </div>
    <div className="mt-3 rounded-xl border border-line p-3">
      <p className="font-semibold text-sm">Second-phone remote control</p>
      {role === "host" ? <div className="mt-2 flex flex-wrap items-center gap-2"><Btn tone="ghost" onClick={() => void createPair()}>Create remote code</Btn>{pairCode ? <span className="rounded-lg bg-mist px-3 py-2 font-mono text-lg font-bold tracking-widest">{pairCode}</span> : null}</div> : null}
      {role === "host" ? <p className="mt-1 text-xs text-muted">Open this same Director Lead Desk on the second phone, enter the code below, then control mute, volume, break and background remotely.</p> : null}
      {role === "host" ? <div className="mt-2 flex gap-2"><input className="min-w-0 flex-1 rounded-xl border border-line bg-card px-3 py-2 text-sm" placeholder="Six-digit code on second phone" value={remoteCode} onChange={(event) => setRemoteCode(event.target.value.replace(/\D/g,"").slice(0,6))}/><Btn onClick={() => void joinPair()}>Join as remote</Btn></div> : <p className="mt-1 text-xs text-muted">{paired ? "Paired remote connected." : "Remote mode"}</p>}
    </div>
    <div className="mt-3 rounded-xl bg-mist p-3 text-xs text-muted">
      <strong className="text-ink">Important streaming limitation:</strong> This phone studio currently provides camera preview and local/paired controls. The existing YouTube connection accepts RTMP, which a mobile browser cannot send directly. A media gateway is still required before these controls can operate on the actual YouTube broadcast. OBS remains available as the laptop encoder option.
    </div>
  </Card>;
}
