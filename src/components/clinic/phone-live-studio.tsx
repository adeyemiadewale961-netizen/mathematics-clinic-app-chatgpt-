import { useCallback, useEffect, useRef, useState } from "react";
import { Card } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";

type LogoPosition = "top-left" | "top-center" | "top-right" | "bottom-left" | "bottom-center" | "bottom-right";
type StudioAction = "mic" | "volume" | "break" | "background" | "equalizer" | "watermark" | "slides";
type BandName = "sub" | "low" | "lowMid" | "mid" | "highMid" | "high";
const BAND_NAMES: BandName[] = ["sub", "low", "lowMid", "mid", "highMid", "high"];
const BAND_CUTOFFS = [120, 250, 500, 1500, 5000];
type ProgrammeMode = "lesson" | "broadcast";
type StudioState = { cameraOn: boolean; micMuted: boolean; volume: number; onBreak: boolean; background: string; eq: Record<BandName, number>; compression: Record<BandName, { threshold: number; ratio: number }> };
const initialState: StudioState = { cameraOn: false, micMuted: false, volume: 100, onBreak: false, background: "none", eq: { sub: 0, low: 0, lowMid: 0, mid: 0, highMid: 0, high: 0 }, compression: { sub: { threshold: -24, ratio: 2 }, low: { threshold: -24, ratio: 2 }, lowMid: { threshold: -24, ratio: 2 }, mid: { threshold: -24, ratio: 2 }, highMid: { threshold: -24, ratio: 2 }, high: { threshold: -24, ratio: 2 } } };
const button = "min-h-10 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold";
const field = "mt-1 min-h-10 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm";

const LIVEKIT_CLIENT_MODULE_URL = "https://esm.sh/livekit-client@2.15.6";
async function loadLiveKitClient(): Promise<any> {
  return await import(/* @vite-ignore */ LIVEKIT_CLIENT_MODULE_URL);
}
async function requestLiveKitToken(room: string, role: "host" | "viewer"): Promise<{ url: string; token: string }> {
  if (!supabase) throw new Error("Mathematics Clinic sign-in is unavailable.");
  const { data, error } = await supabase.functions.invoke("clinic-livekit", { body: { room, role } });
  if (error) throw new Error(error.message || "Could not obtain a secure live-room token.");
  if (!data?.url || !data?.token) throw new Error(data?.error || "LiveKit is not configured yet. The Director must add the LiveKit server credentials.");
  return { url: String(data.url), token: String(data.token) };
}



export function PhoneLiveStudio() {
  const [state, setState] = useState(initialState);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("Ready. Start the phone camera when you are ready.");
  const [logoUrl, setLogoUrl] = useState("");
  const [logoPosition, setLogoPosition] = useState<LogoPosition>("top-left");
  const [programmeMode, setProgrammeMode] = useState<ProgrammeMode>("lesson");
  const [silenceSeconds, setSilenceSeconds] = useState(1);
  const [silenceCardOn, setSilenceCardOn] = useState(true);
  const [silenceMessage, setSilenceMessage] = useState("PLEASE REMAIN FOCUSED");
  const [silenceSubtext, setSilenceSubtext] = useState("Keep watching and keep learning!");
  const [silenceImageUrl, setSilenceImageUrl] = useState("");
  const [logoMotionOn, setLogoMotionOn] = useState(false);
  const [brandTextOn, setBrandTextOn] = useState(true);
  const [topicText, setTopicText] = useState("YOUR LESSON / PROGRAMME TOPIC");
  const [brandMotionOn, setBrandMotionOn] = useState(true);
  const [tickerMotionOn, setTickerMotionOn] = useState(true);
  const [motionSpeed, setMotionSpeed] = useState(3);
  const [motionStyle, setMotionStyle] = useState<"bounce"|"diagonal"|"orbit">("bounce");
  const [ticker, setTicker] = useState("WELCOME TO MATHEMATICS CLINIC");
  const [tickerOn, setTickerOn] = useState(true);
  const [adUrl, setAdUrl] = useState("");
  const [adKind, setAdKind] = useState<"image" | "video">("image");
  const [adOn, setAdOn] = useState(false);
  const [musicUrl, setMusicUrl] = useState("");
  const [musicOn, setMusicOn] = useState(false);
  const [musicVolume, setMusicVolume] = useState(18);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordingUrl, setRecordingUrl] = useState("");
  const [recordingName, setRecordingName] = useState("");
  const [pairCode, setPairCode] = useState("");
  const [remoteCode, setRemoteCode] = useState("");
  const [role, setRole] = useState<"host" | "remote">("host");
  const [slides, setSlides] = useState<Array<{ name: string; url: string }>>([]);
  const [selectedSlideIndex, setSelectedSlideIndex] = useState(0);
  const [slideOn, setSlideOn] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [liveCode, setLiveCode] = useState("");
  const [liveViewers, setLiveViewers] = useState(0);
  const [liveStatus, setLiveStatus] = useState("Not broadcasting");
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const logoRef = useRef<HTMLImageElement | null>(null);
  const silenceImageRef = useRef<HTMLImageElement | null>(null);
  const adImageRef = useRef<HTMLImageElement | null>(null);
  const adVideoRef = useRef<HTMLVideoElement | null>(null);
  const backgroundRef = useRef<HTMLImageElement | null>(null);
  const slideImageRef = useRef<HTMLImageElement | null>(null);
  const slideOnRef = useRef(false);
  const musicRef = useRef<HTMLAudioElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioDestinationRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const speechActiveRef = useRef(false);
  const lastSpeechAtRef = useRef(0);
  const micGainRef = useRef<GainNode | null>(null);
  const musicGainRef = useRef<GainNode | null>(null);
  const musicSourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const bandFiltersRef = useRef<BiquadFilterNode[][]>([]);
  const bandCompressorsRef = useRef<DynamicsCompressorNode[]>([]);
  const bandGainsRef = useRef<GainNode[]>([]);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const channelRef = useRef<ReturnType<NonNullable<typeof supabase>["channel"]> | null>(null);
  const liveRoomRef = useRef<ReturnType<NonNullable<typeof supabase>["channel"]> | null>(null);
  const liveRoomRef = useRef<any>(null);
  const liveTracksRef = useRef<MediaStreamTrack[]>([]);
  const stateRef = useRef(state);
  const overlayRef = useRef({ logoPosition, ticker, tickerOn, adOn, adKind, musicOn, programmeMode, silenceSeconds, logoMotionOn, brandTextOn, topicText, brandMotionOn, tickerMotionOn, motionSpeed, motionStyle, silenceCardOn, silenceMessage, silenceSubtext });
  useEffect(() => { stateRef.current = state; }, [state]);
  useEffect(() => { slideOnRef.current = slideOn; }, [slideOn]);
  useEffect(() => { overlayRef.current = { logoPosition, ticker, tickerOn, adOn, adKind, musicOn, programmeMode, silenceSeconds, logoMotionOn, brandTextOn, topicText, brandMotionOn, tickerMotionOn, motionSpeed, motionStyle, silenceCardOn, silenceMessage, silenceSubtext }; }, [logoPosition, ticker, tickerOn, adOn, adKind, musicOn, programmeMode, silenceSeconds, logoMotionOn, brandTextOn, topicText, brandMotionOn, tickerMotionOn, motionSpeed, motionStyle, silenceCardOn, silenceMessage, silenceSubtext]);

  const stopPhoneLive = useCallback(async () => {
    const room = liveRoomRef.current;
    liveRoomRef.current = null;
    if (room) await room.disconnect().catch(() => undefined);
    liveTracksRef.current.forEach(track => track.stop());
    liveTracksRef.current = [];
    setLiveCode("");
    setLiveViewers(0);
    setLiveStatus("Not broadcasting");
  }, []);

  const startPhoneLive = async () => {
    if (!state.cameraOn || !canvasRef.current || !audioDestinationRef.current) {
      setNotice("Start the phone camera and microphone before starting a live room.");
      return;
    }
    if (!supabase) { setNotice("Mathematics Clinic sign-in is not connected."); return; }
    if (liveRoomRef.current) return;
    setLiveStatus("Connecting to LiveKit…");
    try {
      const code = String(Math.floor(10000000 + Math.random() * 90000000));
      const roomName = "mc-live-" + code;
      const { url, token } = await requestLiveKitToken(roomName, "host");
      const sdk = await loadLiveKitClient();
      const room = new sdk.Room({ adaptiveStream: true, dynacast: true });
      liveRoomRef.current = room;
      room.on(sdk.RoomEvent.ParticipantConnected, () => setLiveViewers(room.remoteParticipants.size));
      room.on(sdk.RoomEvent.ParticipantDisconnected, () => setLiveViewers(room.remoteParticipants.size));
      room.on(sdk.RoomEvent.Disconnected, () => {
        if (liveRoomRef.current === room) {
          liveRoomRef.current = null;
          setLiveCode("");
          setLiveViewers(0);
          setLiveStatus("Live connection ended");
        }
      });
      await room.connect(url, token);
      const canvasStream = canvasRef.current.captureStream(24);
      const videoTrack = canvasStream.getVideoTracks()[0];
      const audioTrack = audioDestinationRef.current.stream.getAudioTracks()[0]?.clone();
      if (!videoTrack || !audioTrack) throw new Error("The finished programme video and microphone audio are not ready.");
      liveTracksRef.current = [videoTrack, audioTrack];
      await room.localParticipant.publishTrack(videoTrack, { source: sdk.Track.Source.Camera });
      await room.localParticipant.publishTrack(audioTrack, { source: sdk.Track.Source.Microphone });
      setLiveCode(code);
      setLiveViewers(room.remoteParticipants.size);
      setLiveStatus("LIVE · students are listen-only");
      setNotice("LiveKit classroom is open. Share the 8-digit code with signed-in Mathematics Clinic members.");
    } catch (error) {
      liveTracksRef.current.forEach(track => track.stop());
      liveTracksRef.current = [];
      setLiveStatus("Connection error");
      setNotice(error instanceof Error ? error.message : "Could not start the LiveKit classroom.");
      if (liveRoomRef.current) {
        await liveRoomRef.current.disconnect().catch(() => undefined);
        liveRoomRef.current = null;
      }
    }
  };

  const stopCamera = useCallback(() => {
    if (liveRoomRef.current) void stopPhoneLive();
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setState(s => ({ ...s, cameraOn: false }));
    setNotice("Camera stopped.");
  }, [stopPhoneLive]);

  const startCamera = useCallback(async () => {
    setBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user" },
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false }
      });
      streamRef.current = stream;
      lastSpeechAtRef.current = performance.now();
      speechActiveRef.current = false;
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
      const actualVideo = stream.getVideoTracks()[0]?.getSettings();
      if (canvasRef.current && actualVideo?.width && actualVideo?.height) {
        canvasRef.current.width = actualVideo.width;
        canvasRef.current.height = actualVideo.height;
      }
      const ctx = new AudioContext();
      const destination = ctx.createMediaStreamDestination();
      const micSource = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser(); analyser.fftSize = 2048; micSource.connect(analyser); micAnalyserRef.current = analyser;
      const compressors = BAND_NAMES.map(() => ctx.createDynamicsCompressor());
      const bandFilters = BAND_NAMES.map((_, bandIndex) => {
        const filters: BiquadFilterNode[] = [];
        const addFilter = (type: BiquadFilterType, frequency: number) => {
          const filter = ctx.createBiquadFilter();
          filter.type = type;
          filter.frequency.value = frequency;
          filter.Q.value = 0.707;
          filters.push(filter);
        };
        // Fourth-order Linkwitz-Riley style crossovers: two matching biquads per edge.
        if (bandIndex > 0) {
          addFilter("highpass", BAND_CUTOFFS[bandIndex - 1]);
          addFilter("highpass", BAND_CUTOFFS[bandIndex - 1]);
        }
        if (bandIndex < BAND_NAMES.length - 1) {
          addFilter("lowpass", BAND_CUTOFFS[bandIndex]);
          addFilter("lowpass", BAND_CUTOFFS[bandIndex]);
        }
        return filters;
      });
      compressors.forEach(comp => { comp.threshold.value = -24; comp.ratio.value = 2; comp.attack.value = 0.01; comp.release.value = 0.18; });
      const bandGains = BAND_NAMES.map(() => ctx.createGain());
      const micGain = ctx.createGain(); micGain.gain.value = 1;
      bandFilters.forEach((filters, index) => {
        let node: AudioNode = micSource;
        filters.forEach(filter => { node.connect(filter); node = filter; });
        node.connect(compressors[index]).connect(bandGains[index]).connect(micGain);
      });
      micGain.connect(destination);
      audioContextRef.current = ctx; audioDestinationRef.current = destination; micGainRef.current = micGain;
      bandFiltersRef.current = bandFilters;
      bandCompressorsRef.current = compressors; bandGainsRef.current = bandGains;
      setState(s => ({ ...s, cameraOn: true, micMuted: false }));
      setNotice("Camera and production audio are ready. The programme preview includes your overlays.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Camera or microphone permission was not granted.");
    } finally { setBusy(false); }
  }, [musicUrl, musicVolume]);

  useEffect(() => {
    let frame = 0;
    const audioSamples = new Uint8Array(2048);
    const draw = () => {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) {
        const w = canvas.width, h = canvas.height;
        ctx.fillStyle = "#101c35"; ctx.fillRect(0, 0, w, h);
        if (stateRef.current.onBreak) {
          ctx.fillStyle = "#101c35"; ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = "#ffffff"; ctx.textAlign = "center";
          ctx.font = "bold 28px Arial"; ctx.fillText("MATHEMATICS CLINIC", w/2, h/2 - 25);
          ctx.font = "bold 54px Arial"; ctx.fillText("SHORT BREAK", w/2, h/2 + 35);
          ctx.font = "22px Arial"; ctx.fillText("We will be right back", w/2, h/2 + 78);
        } else {
          if (video && video.readyState >= 2 && stateRef.current.cameraOn) {
            const vw = video.videoWidth || 16, vh = video.videoHeight || 9;
            const scale = Math.max(w / vw, h / vh), dw = vw * scale, dh = vh * scale;
            ctx.drawImage(video, (w-dw)/2, (h-dh)/2, dw, dh);
          } else {
            ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.font = "26px Arial"; ctx.fillText("PHONE CAMERA PREVIEW", w/2, h/2);
          }
          if (backgroundRef.current && stateRef.current.background !== "none") {
            ctx.save(); ctx.globalAlpha = .24; ctx.drawImage(backgroundRef.current, 0, 0, w, h); ctx.restore();
          }
          if (slideOnRef.current && slideImageRef.current) {
            const img = slideImageRef.current;
            ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
            const scale = Math.min(w / img.width, h / img.height);
            const sw = img.width * scale, sh = img.height * scale;
            ctx.drawImage(img, (w-sw)/2, (h-sh)/2, sw, sh);
          }
          const o = overlayRef.current;
          const analyser = micAnalyserRef.current;
          if (analyser && stateRef.current.cameraOn && !stateRef.current.micMuted) {
            analyser.getByteTimeDomainData(audioSamples);
            let energy = 0; for (let i=0;i<audioSamples.length;i++) { const v=(audioSamples[i]-128)/128; energy += v*v; }
            const rms = Math.sqrt(energy/audioSamples.length);
            if (rms > 0.025) { speechActiveRef.current = true; lastSpeechAtRef.current = performance.now(); }
            else if (performance.now()-lastSpeechAtRef.current > o.silenceSeconds*1000) speechActiveRef.current = false;
          } else { speechActiveRef.current = false; }
          const isBroadcast = o.programmeMode === "broadcast";
          const movingWatermark = isBroadcast || !speechActiveRef.current;
          const t = performance.now()/1000 * (0.12 + o.motionSpeed*0.16);
          const drawMovingBlock = (blockW:number, blockH:number, enabled:boolean) => {
            if (!enabled || !movingWatermark) return {x:(w-blockW)/2,y:24};
            if (o.motionStyle === "diagonal") return {x:Math.abs(((t*90)%(2*Math.max(1,w-blockW)))-Math.max(1,w-blockW)),y:Math.abs(((t*55)%(2*Math.max(1,h-blockH)))-Math.max(1,h-blockH))};
            if (o.motionStyle === "orbit") return {x:(w-blockW)/2+Math.cos(t)*Math.max(0,(w-blockW)/2-24),y:(h-blockH)/2+Math.sin(t)*Math.max(0,(h-blockH)/2-24)};
            return {x:Math.abs(((t*100)%(2*Math.max(1,w-blockW)))-Math.max(1,w-blockW)),y:Math.abs(((t*68)%(2*Math.max(1,h-blockH)))-Math.max(1,h-blockH))};
          };
          if (logoRef.current) {
            const img=logoRef.current, lw=Math.min(150,w*.18), lh=lw/(img.width/Math.max(1,img.height));
            const anchored = { x: o.logoPosition.endsWith("left") ? 16 : o.logoPosition.endsWith("right") ? w-lw-16 : (w-lw)/2, y: o.logoPosition.startsWith("top") ? 16 : h-lh-16 };
            const pos = o.logoMotionOn && movingWatermark ? drawMovingBlock(lw,lh,true) : anchored;
            ctx.save();ctx.globalAlpha=.9;ctx.drawImage(img,pos.x,pos.y,lw,lh);ctx.restore();
          }
          if (o.brandTextOn && o.brandMotionOn) {
            const lines=["MATHEMATICS CLINIC",o.topicText].filter(Boolean);
            ctx.save();ctx.font="bold 24px Arial";const bw=Math.min(w-32,Math.max(...lines.map(line=>ctx.measureText(line).width))+28);const bh=lines.length*30+18;
            const pos=drawMovingBlock(bw,bh,movingWatermark && o.brandMotionOn);
            ctx.fillStyle="rgba(5,15,35,.82)";ctx.fillRect(pos.x,pos.y,bw,bh);ctx.fillStyle="#fff";ctx.textAlign="center";ctx.font="bold 22px Arial";
            lines.forEach((line,i)=>ctx.fillText(line,pos.x+bw/2,pos.y+30+i*28,bw-12));ctx.restore();
          }
          if (o.tickerOn && o.ticker.trim() && o.programmeMode === "broadcast") {
            ctx.fillStyle = "rgba(5,15,35,.86)"; ctx.fillRect(0,h-48,w,48);
            ctx.fillStyle = "#fff"; ctx.font = "bold 22px Arial"; ctx.textAlign = "left";
            const message = o.ticker + "     •     " + o.ticker + "     •     ";
            const textW = ctx.measureText(message).width;
            const x = o.tickerMotionOn ? w - ((Date.now()/(70/o.motionSpeed)) % Math.max(1,textW)) : 24;
            ctx.fillText(message, x, h-17); ctx.fillText(message, x-textW, h-17);
          }
          if (o.silenceCardOn && o.programmeMode === "lesson" && !speechActiveRef.current && stateRef.current.cameraOn) {
            ctx.save(); ctx.fillStyle = "rgba(3,12,32,.88)"; ctx.fillRect(0,0,w,h);
            if (silenceImageRef.current) { const img=silenceImageRef.current; const scale=Math.min(w/img.width,h/img.height); const iw=img.width*scale, ih=img.height*scale;
              ctx.drawImage(img,(w-iw)/2,(h-ih)/2,iw,ih);
            } else { ctx.fillStyle="#102b59"; ctx.fillRect(0,0,w,h); }
            ctx.fillStyle="rgba(3,12,32,.78)"; ctx.fillRect(0,0,w,Math.max(76,h*.14));
            if (logoRef.current) { const li=logoRef.current, lw=Math.min(92,w*.12), lh=lw/(li.width/Math.max(1,li.height)); ctx.drawImage(li,(w-lw)/2,8,lw,lh); }
            ctx.textAlign="center"; ctx.fillStyle="#fff"; ctx.shadowColor="#000"; ctx.shadowBlur=8;
            ctx.font=`bold ${Math.max(24,Math.min(54,w*.055))}px Arial`; ctx.fillText(o.silenceMessage,w/2,h*.78,w-36);
            ctx.font=`bold ${Math.max(16,Math.min(28,w*.028))}px Arial`; ctx.fillText(o.silenceSubtext,w/2,h*.86,w-36); ctx.restore();
          }
          if (o.adOn) {
            ctx.fillStyle = "rgba(0,0,0,.84)"; ctx.fillRect(0,0,w,h);
            if (o.adKind === "image" && adImageRef.current) {
              const img=adImageRef.current, scale=Math.min(w/img.width,h/img.height);
              const dw=img.width*scale,dh=img.height*scale; ctx.drawImage(img,(w-dw)/2,(h-dh)/2,dw,dh);
            } else if (o.adKind === "video" && adVideoRef.current) {
              const v=adVideoRef.current, scale=Math.min(w/(v.videoWidth||w),h/(v.videoHeight||h));
              const dw=(v.videoWidth||w)*scale,dh=(v.videoHeight||h)*scale; ctx.drawImage(v,(w-dw)/2,(h-dh)/2,dw,dh);
            } else { ctx.fillStyle="#fff";ctx.textAlign="center";ctx.font="bold 32px Arial";ctx.fillText("ADVERT BREAK",w/2,h/2); }
          }
        }
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const slide = slides[selectedSlideIndex];
    if (!slide) { slideImageRef.current = null; return; }
    const image = new Image();
    image.onload = () => { slideImageRef.current = image; };
    image.src = slide.url;
  }, [slides, selectedSlideIndex]);

  useEffect(() => {
    if (!state.cameraOn || !micAnalyserRef.current) { setMicLevel(0); return; }
    const samples = new Uint8Array(1024);
    const timer = window.setInterval(() => {
      const analyser = micAnalyserRef.current;
      if (!analyser) return;
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) { const value = (sample - 128) / 128; sum += value * value; }
      setMicLevel(Math.min(100, Math.round(Math.sqrt(sum / samples.length) * 320)));
    }, 120);
    return () => window.clearInterval(timer);
  }, [state.cameraOn]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (role !== "host" || !slides.length || (event.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(event.target.tagName))) return;
      if (event.key === "ArrowLeft") { event.preventDefault(); setSelectedSlideIndex(index => Math.max(0, index - 1)); }
      else if (event.key === "ArrowRight") { event.preventDefault(); setSelectedSlideIndex(index => Math.min(slides.length - 1, index + 1)); }
      else if (event.key === "Enter") { event.preventDefault(); setSlideOn(true); }
      else if (event.key === "Escape") { setSlideOn(false); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [role, slides.length]);

  useEffect(() => {
    if (musicRef.current) musicRef.current.volume = 1;
    if (audioContextRef.current && audioDestinationRef.current && musicRef.current && musicUrl && !musicSourceRef.current) {
      const source = audioContextRef.current.createMediaElementSource(musicRef.current);
      const gain = audioContextRef.current.createGain();
      source.connect(gain).connect(audioDestinationRef.current);
      musicSourceRef.current = source;
      musicGainRef.current = gain;
    }
    if (musicGainRef.current) musicGainRef.current.gain.value = musicVolume/100;
  }, [musicVolume, musicUrl, state.cameraOn]);

  useEffect(() => {
    if (micGainRef.current) micGainRef.current.gain.value = state.micMuted ? 0 : state.volume / 100;
    BAND_NAMES.forEach((band, i) => {
      const compressor = bandCompressorsRef.current[i];
      const gain = bandGainsRef.current[i];
      if (compressor) {
        compressor.threshold.value = state.compression[band].threshold;
        compressor.ratio.value = state.compression[band].ratio;
      }
      if (gain) gain.gain.value = Math.pow(10, state.eq[band] / 20);
    });
    if (musicRef.current) {
      if (musicOn && !adOn && !state.onBreak) void musicRef.current.play().catch(() => setNotice("Tap Play music again to allow audio playback."));
      else musicRef.current.pause();
    }
  }, [state.micMuted,state.volume,state.eq,state.compression,musicOn,adOn,state.onBreak]);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setRecordSeconds(s => s+1),1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  useEffect(() => () => {
    if (liveRoomRef.current) void stopPhoneLive();
    streamRef.current?.getTracks().forEach(t=>t.stop());
    canvasStreamRef.current?.getTracks().forEach(t=>t.stop());
    if (audioContextRef.current) void audioContextRef.current.close();
    if (channelRef.current && supabase) void supabase.removeChannel(channelRef.current);
    if (recordingUrl) URL.revokeObjectURL(recordingUrl);
  }, [recordingUrl, stopPhoneLive]);

  const loadFile = (file: File, kind: "logo"|"ad"|"music"|"background"|"silence") => {
    const url = URL.createObjectURL(file);
    if (kind === "logo") {
      const img = new Image(); img.onload=()=>{logoRef.current=img;setLogoUrl(url);}; img.src=url;
    } else if (kind === "ad") {
      if (adKind === "video") { const v=document.createElement("video");v.src=url;v.muted=true;v.loop=true;v.playsInline=true;adVideoRef.current=v;void v.play(); }
      else { const img=new Image();img.onload=()=>{adImageRef.current=img;setAdUrl(url);};img.src=url; }
      setAdUrl(url); setAdOn(false);
    } else if (kind === "silence") {
      const img=new Image(); img.onload=()=>{silenceImageRef.current=img;setSilenceImageUrl(url);}; img.src=url;
    } else if (kind === "background") {
      const img=new Image();img.onload=()=>{backgroundRef.current=img;setState(s=>({...s,background:"custom"}));};img.src=url;
    } else {
      setMusicUrl(url);
      if (musicRef.current) { musicRef.current.src=url; musicRef.current.load(); }
      setMusicOn(false);
    }
  };

  const switchCamera = async () => {
    const stream=streamRef.current; if(!stream) return;
    const old=stream.getVideoTracks()[0]; const facing=old?.getSettings().facingMode;
    const next=await navigator.mediaDevices.getUserMedia({video:{facingMode:facing==="environment"?"user":"environment"},audio:false});
    const track=next.getVideoTracks()[0]; if(old&&track){stream.removeTrack(old);stream.addTrack(track);old.stop();}
    if(videoRef.current){videoRef.current.srcObject=stream;await videoRef.current.play();}
  };

  const startRecording = () => {
    const canvas=canvasRef.current;
    if(!canvas || !state.cameraOn){setNotice("Start the camera before recording the programme.");return;}
    if(!("MediaRecorder" in window) || !canvas.captureStream){setNotice("This browser does not support local programme recording.");return;}
    const videoStream=canvas.captureStream(streamRef.current?.getVideoTracks()[0]?.getSettings().frameRate || 30);
    canvasStreamRef.current=videoStream;
    const tracks=[...videoStream.getVideoTracks(),...(audioDestinationRef.current?.stream.getAudioTracks() ?? [])];
    const finalStream=new MediaStream(tracks);
    const mime=["video/webm;codecs=vp9,opus","video/webm;codecs=vp8,opus","video/webm"].find(t=>MediaRecorder.isTypeSupported(t));
    const recorder=new MediaRecorder(finalStream,mime?{mimeType:mime}:undefined);
    chunksRef.current=[];
    recorder.ondataavailable=e=>{if(e.data.size)chunksRef.current.push(e.data);};
    recorder.onstop=()=>{
      const blob=new Blob(chunksRef.current,{type:recorder.mimeType||"video/webm"});
      const url=URL.createObjectURL(blob);setRecordingUrl(old=>{if(old)URL.revokeObjectURL(old);return url;});
      setRecordingName("Mathematics-Clinic-"+new Date().toISOString().replace(/[:.]/g,"-")+".webm");
      setNotice("Recording finished and saved in this page. Tap Download recording to save it to your phone.");
      videoStream.getTracks().forEach(t=>t.stop());canvasStreamRef.current=null;
    };
    recorder.start(1000);recorderRef.current=recorder;setRecordSeconds(0);setRecording(true);setNotice("Recording the finished programme locally on this phone.");
  };

  const stopRecording = () => { recorderRef.current?.stop();setRecording(false); };
  const updateState = (patch: Partial<StudioState>) => setState(s=>({...s,...patch}));
  const uploadSlides = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []).filter(file => file.type.startsWith("image/"));
    if (files.length) {
      const additions = files.map(file => ({ name: file.name, url: URL.createObjectURL(file) }));
      setSlides(current => [...current, ...additions]);
      setNotice(`${files.length} slide image(s) added. Browse privately, then tap SHOW to put one on the programme.`);
    }
    event.currentTarget.value = "";
  };
  const upload = (kind:"logo"|"ad"|"music"|"background"|"silence") => (event:React.ChangeEvent<HTMLInputElement>) => {
    const file=event.target.files?.[0];if(file)loadFile(file,kind);
    event.currentTarget.value="";
  };

  const createPair = async () => {
    if(!supabase){setNotice("Realtime control is unavailable.");return;}
    const code=String(Math.floor(100000+Math.random()*900000));setPairCode(code);
    if(channelRef.current)await supabase.removeChannel(channelRef.current);
    const ch=supabase.channel("mc-phone-studio-"+code,{config:{broadcast:{self:false}}});
    ch.on("broadcast",{event:"studio-control"},({payload})=>{
      const {action,value}=payload as {action:StudioAction;value:unknown};
      if(action==="mic")updateState({micMuted:Boolean(value)});
      if(action==="volume")setMusicVolume(Number(value));
      if(action==="break")updateState({onBreak:Boolean(value)});
      if(action==="background")updateState({background:String(value)});
      if(action==="equalizer")updateState({eq:value as StudioState["eq"]});
      if(action==="slides" && value && typeof value==="object") { const v=value as Record<string,unknown>; if(typeof v.show==="boolean")setSlideOn(v.show); if(typeof v.index==="number")setSelectedSlideIndex(Math.max(0,Math.min(slides.length-1,v.index))); }
      if(action==="watermark" && value && typeof value==="object") { const v=value as Record<string,unknown>; if(typeof v.logoMotionOn==="boolean")setLogoMotionOn(v.logoMotionOn); if(typeof v.brandTextOn==="boolean")setBrandTextOn(v.brandTextOn); if(typeof v.brandMotionOn==="boolean")setBrandMotionOn(v.brandMotionOn); if(typeof v.tickerOn==="boolean")setTickerOn(v.tickerOn); if(typeof v.tickerMotionOn==="boolean")setTickerMotionOn(v.tickerMotionOn); if(typeof v.motionSpeed==="number")setMotionSpeed(v.motionSpeed); }
    });
    ch.subscribe(status=>{if(status==="SUBSCRIBED")setNotice("Remote room open. Use the same six-digit code on the second phone.");});
    channelRef.current=ch;
  };
  const joinRemote = async () => {
    if(!supabase||!/^\d{6}$/.test(remoteCode)){setNotice("Enter the six-digit code from the host phone.");return;}
    if(channelRef.current)await supabase.removeChannel(channelRef.current);
    const ch=supabase.channel("mc-phone-studio-"+remoteCode,{config:{broadcast:{self:false}}});
    ch.subscribe(status=>{if(status==="SUBSCRIBED"){setRole("remote");setNotice("Remote connected. Use the controls on this phone.");}});
    channelRef.current=ch;
  };
  const remoteControl = (action:StudioAction,value:unknown) => {
    if(role==="remote"&&channelRef.current)void channelRef.current.send({type:"broadcast",event:"studio-control",payload:{action,value}});
  };

  return <Card>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="font-semibold">Phone Live Production Studio</h3><p className="text-xs text-muted">Compose and record the finished programme on this phone.</p></div>
      <span className="rounded-full bg-mist px-2 py-1 text-[10px] font-bold">{recording?"LOCAL RECORDING": "PRODUCTION PREVIEW"}</span>
    </div>
    <video ref={videoRef} autoPlay muted playsInline className="hidden" />
    <canvas ref={canvasRef} width={1280} height={720} className="mt-3 w-full rounded-xl bg-black" />
    <audio ref={musicRef} loop preload="metadata" />
    <p role="status" className="mt-2 text-xs text-muted">{notice}</p>
    {liveCode ? <div className="mt-2 rounded-xl border border-clinic bg-mist p-3"><p className="text-sm font-bold text-clinic">LIVE CLASSROOM · {liveViewers} viewer(s)</p><p className="mt-1 text-2xl font-black tracking-[0.2em]">{liveCode}</p><p className="mt-1 text-xs text-muted">{liveStatus}. Share this code only with signed-in Mathematics Clinic members. LiveKit cloud classroom. The free plan allows up to 100 total project connections, including the host, subject to monthly usage limits.</p></div> : null}
    <div className="mt-3 flex flex-wrap gap-2">
      {role==="host" ? <button className={button} disabled={busy} onClick={()=>state.cameraOn?stopCamera():void startCamera()}>{busy?"Opening camera…":state.cameraOn?"Stop camera":"Start camera & microphone"}</button> : <button className={button} onClick={()=>setRole("host")}>Leave remote mode</button>}
      {role==="host"&&state.cameraOn?<button className={button} onClick={()=>void switchCamera()}>Switch front/back</button>:null}
      {role==="host"&&state.cameraOn?<button className={button+" bg-clinic text-white"} onClick={()=>liveRoomRef.current?void stopPhoneLive():void startPhoneLive()}>{liveRoomRef.current?"Stop phone live":"Start phone live"}</button>:null}
      {role==="host"&&slides.length>0?<button className={button} onClick={()=>setSlideOn(true)}>SHOW selected slide</button>:null}
      {role==="host"&&slideOn?<button className={button} onClick={()=>setSlideOn(false)}>RETURN TO CAMERA</button>:null}
      <button className={button} onClick={()=>updateState({micMuted:!state.micMuted})}>{state.micMuted?"Unmute microphone":"Mute microphone"}</button>
      <button className={button} onClick={()=>updateState({onBreak:!state.onBreak})}>{state.onBreak?"Return to camera":"Short break screen"}</button>
      {!recording?<button className={button+" bg-clinic text-white"} onClick={startRecording}>Start local recording</button>:<button className={button+" bg-red-700 text-white"} onClick={stopRecording}>Stop recording · {Math.floor(recordSeconds/60)}:{String(recordSeconds%60).padStart(2,"0")}</button>}
      {recordingUrl?<a className={button+" inline-flex items-center"} href={recordingUrl} download={recordingName}>Download recording to phone</a>:null}
    </div>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2 rounded-xl border border-line p-3">
        <p className="text-sm font-semibold">Picture / slide library</p>
        <p className="mt-1 text-xs text-muted">Upload several images. The selected thumbnail is private to the host until SHOW is pressed. Use the arrow keys or a paired Bluetooth keyboard/remote to browse; Enter = SHOW, Escape = RETURN TO CAMERA.</p>
        <label className="mt-2 block text-xs font-semibold">Add slide pictures<input className={field} type="file" accept="image/*" multiple onChange={uploadSlides}/></label>
        {slides.length ? <><div className="mt-3 grid grid-cols-3 sm:grid-cols-5 gap-2">{slides.map((slide,index)=><button type="button" key={slide.url} onClick={()=>{setSelectedSlideIndex(index);setSlideOn(false);}} className={`rounded-lg border p-1 text-left ${index===selectedSlideIndex?"border-clinic ring-2 ring-clinic":"border-line"}`}><img src={slide.url} alt={slide.name} className="aspect-video w-full rounded object-cover"/><span className="block truncate text-[10px]">{slide.name}</span></button>)}</div><div className="mt-3 rounded-lg bg-mist p-2"><p className="mb-2 text-xs font-semibold">Private preview · not on programme</p><img src={slides[selectedSlideIndex]?.url} alt={`Private preview: ${slides[selectedSlideIndex]?.name ?? "selected slide"}`} className="mx-auto max-h-64 max-w-full rounded object-contain"/></div></> : <p className="mt-2 text-xs text-muted">No slides uploaded yet.</p>}
        <div className="mt-2 flex flex-wrap gap-2"><button type="button" className={button} disabled={!slides.length || selectedSlideIndex===0} onClick={()=>setSelectedSlideIndex(i=>Math.max(0,i-1))}>Previous</button><span className="self-center text-xs text-muted">{slides.length ? `${selectedSlideIndex+1} / ${slides.length}` : "No slides"}</span><button type="button" className={button} disabled={!slides.length || selectedSlideIndex>=slides.length-1} onClick={()=>setSelectedSlideIndex(i=>Math.min(slides.length-1,i+1))}>Next</button><button type="button" className={button+" bg-clinic text-white"} disabled={!slides.length} onClick={()=>setSlideOn(true)}>SHOW</button><button type="button" className={button} onClick={()=>setSlideOn(false)}>RETURN TO CAMERA</button></div>
      </div>
      <div className="sm:col-span-2 rounded-xl border border-line p-3">
        <p className="text-sm font-semibold">Microphone input meter · {micLevel}%</p><div className="mt-2 h-3 overflow-hidden rounded-full bg-mist"><div className="h-full rounded-full bg-clinic transition-all" style={{width:`${micLevel}%`}}/></div>
      </div>
      <label className="text-xs font-semibold">Programme type<select className={field} value={programmeMode} onChange={e=>setProgrammeMode(e.target.value as ProgrammeMode)}><option value="lesson">Video lesson (logo moves only during silence)</option><option value="broadcast">General broadcast / meeting (logo keeps moving)</option></select></label>
      <label className="text-xs font-semibold">Silence trigger · {silenceSeconds} second(s)<input className="mt-2 w-full" type="range" min="1" max="5" step="1" value={silenceSeconds} onChange={e=>setSilenceSeconds(Number(e.target.value))}/><span className="block text-[11px] font-normal text-muted">The focus screen appears after this pause and disappears when you speak again.</span></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={silenceCardOn} onChange={e=>setSilenceCardOn(e.target.checked)}/> Show focus image during lesson silence</label>
      <label className="text-xs font-semibold">Choose silence / focus image<input className={field} type="file" accept="image/*" onChange={upload("silence")}/><span className="block text-[11px] font-normal text-muted">{silenceImageUrl?"Focus image selected":"Upload the “Please Be Focused” image or another encouragement image."}</span></label>
      <label className="text-xs font-semibold">Silence message<input className={field} value={silenceMessage} onChange={e=>setSilenceMessage(e.target.value)} placeholder="PLEASE REMAIN FOCUSED"/></label>
      <label className="text-xs font-semibold">Supporting message<input className={field} value={silenceSubtext} onChange={e=>setSilenceSubtext(e.target.value)} placeholder="Keep watching and keep learning!"/></label>
      <label className="text-xs font-semibold">Upload clinic logo<input className={field} type="file" accept="image/*" onChange={upload("logo")}/></label>
      <label className="text-xs font-semibold">Logo position<select className={field} value={logoPosition} onChange={e=>setLogoPosition(e.target.value as LogoPosition)}>{(["top-left","top-center","top-right","bottom-left","bottom-center","bottom-right"] as LogoPosition[]).map(v=><option key={v} value={v}>{v.replace("-"," ")}</option>)}</select></label>
      <label className="text-xs font-semibold">Scrolling announcement<input className={field} value={ticker} onChange={e=>setTicker(e.target.value)} placeholder="Type your scrolling announcement"/></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={tickerOn} onChange={e=>setTickerOn(e.target.checked)}/> Show scrolling text</label>
      <label className="text-xs font-semibold">Advert type<select className={field} value={adKind} onChange={e=>{setAdKind(e.target.value as "image"|"video");setAdOn(false);}}><option value="image">Picture advert</option><option value="video">Video advert</option></select></label>
      <label className="text-xs font-semibold">Choose advert<input className={field} type="file" accept={adKind==="image"?"image/*":"video/*"} onChange={upload("ad")}/></label>
      <div className="flex flex-wrap gap-2"><button className={button} onClick={()=>setAdOn(v=>!v)}>{adOn?"Return to programme":"Show selected advert"}</button><span className="self-center text-xs text-muted">{adUrl?"Advert selected":"No advert selected"}</span></div>
      <label className="text-xs font-semibold">Background image (overlay preview)<input className={field} type="file" accept="image/*" onChange={upload("background")}/></label>
      <label className="text-xs font-semibold">Background music<input className={field} type="file" accept="audio/*" onChange={upload("music")}/></label>
      <div className="flex flex-wrap items-center gap-2"><button className={button} onClick={()=>setMusicOn(v=>!v)}>{musicOn?"Pause music":"Play background music"}</button><span className="text-xs text-muted">{musicUrl?"Music selected":"No music selected"}</span></div>
      <label className="text-xs font-semibold">Music volume · {musicVolume}%<input className="mt-2 w-full" type="range" min="0" max="100" value={musicVolume} onChange={e=>setMusicVolume(Number(e.target.value))}/></label>
      <label className="text-xs font-semibold">Microphone output level<input className="mt-2 w-full" type="range" min="0" max="150" value={state.volume} onChange={e=>updateState({volume:Number(e.target.value)})}/></label>
      <div className="sm:col-span-2 rounded-xl border border-line p-3">
        <p className="text-sm font-semibold">6-band EQ · frequency volume</p>
        <p className="mt-1 text-xs text-muted">Lower or raise each frequency range independently. Negative dB reduces that band.</p>
        <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-2">{BAND_NAMES.map(b=><label className="text-xs capitalize" key={b}>{b} · {state.eq[b]} dB<input aria-label={`${b} frequency gain`} className="mt-2 w-full" type="range" min="-18" max="12" value={state.eq[b]} onChange={e=>updateState({eq:{...state.eq,[b]:Number(e.target.value)}})}/></label>)}</div>
      </div>
      <div className="sm:col-span-2 rounded-xl border border-line p-3">
        <p className="text-sm font-semibold">Independent frequency-band compression</p>
        <p className="mt-1 text-xs text-muted">Each band has its own threshold and compression ratio.</p>
        <div className="mt-3 grid gap-4 sm:grid-cols-3">{BAND_NAMES.map(b=><div key={b} className="rounded-lg bg-mist p-2">
          <p className="text-xs font-bold capitalize">{b} band compressor</p>
          <label className="mt-2 block text-xs">Threshold · {state.compression[b].threshold} dB<input className="mt-1 w-full" type="range" min="-60" max="0" value={state.compression[b].threshold} onChange={e=>updateState({compression:{...state.compression,[b]:{...state.compression[b],threshold:Number(e.target.value)}}})}/></label>
          <label className="mt-2 block text-xs">Ratio · {state.compression[b].ratio}:1<input className="mt-1 w-full" type="range" min="1" max="20" step="0.5" value={state.compression[b].ratio} onChange={e=>updateState({compression:{...state.compression,[b]:{...state.compression[b],ratio:Number(e.target.value)}}})}/></label>
        </div>)}</div>
      </div>
    </div>
    <div className="mt-4 rounded-xl border border-line p-3">
      <p className="text-sm font-semibold">Second-phone remote</p>
      {role==="host"?<><button className={button+" mt-2"} onClick={()=>void createPair()}>Create remote code</button>{pairCode?<p className="mt-2 font-mono text-xl font-bold tracking-widest">{pairCode}</p>:null}<p className="mt-1 text-xs text-muted">Enter this code on the second phone. Keep it private; this is a temporary prototype pairing method, not production-grade access control.</p></>:<p className="text-xs text-muted">Connected as remote.</p>}
      {role==="host"?<div className="mt-2 flex gap-2"><input className={field+" mt-0"} value={remoteCode} onChange={e=>setRemoteCode(e.target.value.replace(/\D/g,"").slice(0,6))} placeholder="Six-digit code"/><button className={button} onClick={()=>void joinRemote()}>Join</button></div>:<div className="mt-2 flex flex-wrap gap-2"><button className={button} onClick={()=>remoteControl("mic",!state.micMuted)}>Toggle mic</button><button className={button} onClick={()=>remoteControl("break",!state.onBreak)}>Toggle break</button><button className={button} onClick={()=>remoteControl("slides",{show:true})}>SHOW current slide</button><button className={button} onClick={()=>remoteControl("slides",{show:false})}>RETURN TO CAMERA</button><button className={button} onClick={()=>remoteControl("watermark",{logoMotionOn:!logoMotionOn})}>Toggle logo movement</button><button className={button} onClick={()=>remoteControl("watermark",{brandTextOn:!brandTextOn})}>Toggle brand/topic</button><button className={button} onClick={()=>remoteControl("watermark",{tickerOn:!tickerOn})}>Toggle ticker</button></div>}
    </div>
    <div className="mt-3 rounded-xl bg-mist p-3 text-xs text-muted">
      <strong className="text-ink">Connection status:</strong> The mixer splits microphone audio into six overlapping frequency bands (sub, low, low-mid, mid, high-mid and high), each with independent EQ gain and compressor controls. These affect the local preview/recording audio path. Camera capture requests the browser/device default supported resolution; the canvas follows the camera track dimensions when reported. The logo, Mathematics Clinic name and topic are composited into the recorded programme image. Broadcast mode supports selectable bounce, diagonal or orbit movement, adjustable speed, and separate visibility/movement controls for logo, brand/topic and ticker. Lesson mode keeps branding still while speech is detected and activates movement after the silence delay. The phone studio composes the programme locally, publishes it through LiveKit, and keeps local recording available. Students join listen-only: their access tokens do not grant microphone publishing, so they cannot unmute themselves. The LiveKit free plan is capped at 100 simultaneous project connections and monthly usage allowances. Direct YouTube output is not included. Background image remains a graphic overlay, not AI/green-screen subject separation.
    </div>
  </Card>;
}


export function PhoneLiveViewer() {
  const [code, setCode] = useState("");
  const [status, setStatus] = useState("Enter the live classroom code.");
  const [joining, setJoining] = useState(false);
  const [joined, setJoined] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioMountRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef<any>(null);
  const remoteTracksRef = useRef<any[]>([]);

  const leave = async () => {
    const room = roomRef.current;
    roomRef.current = null;
    if (room) await room.disconnect().catch(() => undefined);
    remoteTracksRef.current.forEach(track => {
      try { track.detach(); } catch { /* track may already be detached */ }
    });
    remoteTracksRef.current = [];
    if (videoRef.current) videoRef.current.srcObject = null;
    if (audioMountRef.current) audioMountRef.current.replaceChildren();
    setJoined(false);
    setJoining(false);
    setStatus("Disconnected from the live classroom.");
  };

  const join = async () => {
    if (!supabase || !/^\\d{8}$/.test(code.trim())) { setStatus("Enter the 8-digit code shown by the teacher."); return; }
    setJoining(true); setStatus("Checking your Mathematics Clinic sign-in…");
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error || !data.session?.user) throw new Error("Sign in to Mathematics Clinic before joining the live classroom.");
      if (roomRef.current) await leave();
      const roomName = "mc-live-" + code.trim();
      const { url, token } = await requestLiveKitToken(roomName, "viewer");
      const sdk = await loadLiveKitClient();
      const room = new sdk.Room({ adaptiveStream: true, dynacast: true });
      room.on(sdk.RoomEvent.TrackSubscribed, (track: any) => {
        remoteTracksRef.current.push(track);
        if (track.kind === sdk.Track.Kind.Video && videoRef.current) {
          track.attach(videoRef.current);
          void videoRef.current.play().catch(() => setStatus("Connected. Tap Play to view the lesson."));
        } else if (track.kind === sdk.Track.Kind.Audio && audioMountRef.current) {
          const audio = track.attach();
          audio.autoplay = true;
          audioMountRef.current.appendChild(audio);
        }
        setStatus("LIVE · connected in listen-only mode. Your microphone is disabled by the teacher.");
      });
      room.on(sdk.RoomEvent.TrackUnsubscribed, (track: any) => {
        track.detach();
        remoteTracksRef.current = remoteTracksRef.current.filter(item => item !== track);
      });
      room.on(sdk.RoomEvent.Disconnected, () => {
        if (roomRef.current === room) {
          roomRef.current = null;
          setJoined(false);
          setStatus("The live classroom has ended.");
        }
      });
      await room.connect(url, token);
      roomRef.current = room;
      setJoined(true);
      setJoining(false);
      setStatus("Connected. Waiting for the teacher's programme. Your microphone is locked off.");
    } catch (error) {
      setJoining(false);
      setStatus(error instanceof Error ? error.message : "Could not join the LiveKit classroom.");
    }
  };

  useEffect(() => () => {
    const room = roomRef.current;
    roomRef.current = null;
    if (room) void room.disconnect();
  }, []);

  return <Card>
    <h3 className="font-semibold">Join live classroom</h3>
    <p className="mt-1 text-xs text-muted">Signed-in students, teachers and parents can join with the teacher's code. Students are listen-only by default; the app does not grant them permission to publish microphone audio.</p>
    <div className="mt-3 flex gap-2">
      <input className={field + " mt-0"} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 8))} inputMode="numeric" placeholder="8-digit live code" aria-label="Live classroom code" />
      {!joined ? <button className={button} disabled={joining || code.length !== 8} onClick={() => void join()}>{joining ? "Joining…" : "Join live"}</button> : <button className={button} onClick={() => void leave()}>Leave</button>}
    </div>
    <p role="status" className="mt-2 text-xs text-muted">{status}</p>
    <video ref={videoRef} autoPlay playsInline controls className="mt-3 aspect-video w-full rounded-xl bg-black" />
    <div ref={audioMountRef} className="hidden" />
    <p className="mt-2 text-[11px] text-muted">The free LiveKit Build plan supports up to 100 total simultaneous connections across the project, including the host, with a shared monthly allowance. More capacity requires a different plan or a separately operated media service.</p>
  </Card>;
}
