import { useCallback, useEffect, useRef, useState } from "react";
import { Card } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";

type LogoPosition = "top-left" | "top-center" | "top-right" | "bottom-left" | "bottom-center" | "bottom-right";
type StudioAction = "mic" | "volume" | "break" | "background" | "equalizer" | "watermark" | "slides" | "mix" | "chroma";
type BandName = "sub" | "low" | "lowMid" | "mid" | "highMid" | "high";
const BAND_NAMES: BandName[] = ["sub", "low", "lowMid", "mid", "highMid", "high"];
const BAND_CUTOFFS = [120, 250, 500, 1500, 5000];
type ProgrammeMode = "lesson" | "broadcast";
type StudioState = { cameraOn: boolean; micMuted: boolean; volume: number; onBreak: boolean; background: string; eq: Record<BandName, number>; compression: Record<BandName, { threshold: number; ratio: number }> };
const initialState: StudioState = { cameraOn: false, micMuted: false, volume: 100, onBreak: false, background: "none", eq: { sub: 0, low: 0, lowMid: 0, mid: 0, highMid: 0, high: 0 }, compression: { sub: { threshold: -24, ratio: 2 }, low: { threshold: -24, ratio: 2 }, lowMid: { threshold: -24, ratio: 2 }, mid: { threshold: -24, ratio: 2 }, highMid: { threshold: -24, ratio: 2 }, high: { threshold: -24, ratio: 2 } } };
const button = "min-h-10 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold";
const field = "mt-1 min-h-10 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm";



const recordingDbName="mc-lesson-recording-drafts";
function openRecordingDraftDb():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(recordingDbName,2);
    request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains("chunks"))db.createObjectStore("chunks",{keyPath:["recordingKey","index"]});if(!db.objectStoreNames.contains("meta"))db.createObjectStore("meta",{keyPath:"recordingKey"});};
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error||new Error("Recording draft storage is unavailable."));
  });
}
async function saveRecordingMetadata(recordingKey:string,filename:string,lastModified:number){
  const db=await openRecordingDraftDb();
  await new Promise<void>((resolve,reject)=>{const tx=db.transaction("meta","readwrite");tx.objectStore("meta").put({recordingKey,filename,lastModified});tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});
  db.close();
}
async function readRecordingMetadata(recordingKey:string):Promise<{filename:string;lastModified:number}|null>{
  const db=await openRecordingDraftDb();
  const value=await new Promise<{filename:string;lastModified:number}|undefined>((resolve,reject)=>{const tx=db.transaction("meta","readonly");const request=tx.objectStore("meta").get(recordingKey);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
  db.close();return value||null;
}
async function saveRecordingChunk(recordingKey:string,index:number,blob:Blob){
  const db=await openRecordingDraftDb();
  await new Promise<void>((resolve,reject)=>{const tx=db.transaction("chunks","readwrite");tx.objectStore("chunks").put({recordingKey,index,blob});tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});
  db.close();
}
async function readRecordingChunks(recordingKey:string):Promise<Blob[]>{
  const db=await openRecordingDraftDb();
  const values=await new Promise<Array<{recordingKey:string;index:number;blob:Blob}>>((resolve,reject)=>{const tx=db.transaction("chunks","readonly");const request=tx.objectStore("chunks").getAll();request.onsuccess=()=>resolve(request.result||[]);request.onerror=()=>reject(request.error);});
  db.close();return values.filter(item=>item.recordingKey===recordingKey).sort((a,b)=>a.index-b.index).map(item=>item.blob);
}
async function clearRecordingChunks(recordingKey:string){
  const db=await openRecordingDraftDb();
  await new Promise<void>((resolve,reject)=>{const tx=db.transaction(["chunks","meta"],"readwrite");const store=tx.objectStore("chunks");const request=store.openCursor();request.onsuccess=()=>{const cursor=request.result;if(cursor){if(cursor.value.recordingKey===recordingKey)cursor.delete();cursor.continue();}};tx.objectStore("meta").delete(recordingKey);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});
  db.close();
}

export function PhoneLiveStudio({ isDirector = false, teacherMode = false, lessonUnitId = "", recordingKey = "", topicTitle = "", subtopicTitle = "", initialCaption = "", onRecordingReady }: { isDirector?: boolean; teacherMode?: boolean; lessonUnitId?: string; recordingKey?: string; topicTitle?: string; subtopicTitle?: string; initialCaption?: string; onRecordingReady?: (file:File,thumbnail:File|null,autoTitle:string,autoCaption:string,recordingKey:string)=>void }) {
  const [state, setState] = useState(initialState);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("Ready. Start the phone camera when you are ready.");
  const [logoUrl, setLogoUrl] = useState("/brand/logo.jpg");
  const [lessonQuestions, setLessonQuestions] = useState<Array<{prompt:string;exam_type:string|null;exam_year:string|null}>>([]);
  const [extraCaption, setExtraCaption] = useState(initialCaption);
  const [thumbnailUrl, setThumbnailUrl] = useState("");
  const lessonOverlayRef = useRef({topicTitle,subtopicTitle,questions:[] as Array<{prompt:string;exam_type:string|null;exam_year:string|null}>});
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
  const [autoDuckOn, setAutoDuckOn] = useState(true);
  const [duckAmount, setDuckAmount] = useState(65);
  const [duckThreshold, setDuckThreshold] = useState(0.025);
  const [monitorOn, setMonitorOn] = useState(false);
  const [chromaOn, setChromaOn] = useState(false);
  const [chromaColor, setChromaColor] = useState<"green"|"blue">("green");
  const [chromaTolerance, setChromaTolerance] = useState(65);
  const [chromaSoftness, setChromaSoftness] = useState(45);
  const [remoteMonitorMuted, setRemoteMonitorMuted] = useState(false);
  const [featureSettings, setFeatureSettings] = useState({ enabled: false, teacher_access_enabled: false, teacher_pro_only: false });
  const [featureSettingsLoaded, setFeatureSettingsLoaded] = useState(false);
  const [featureSettingsBusy, setFeatureSettingsBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingPaused, setRecordingPaused] = useState(false);
  const [recordingRecoveryReady,setRecordingRecoveryReady]=useState(false);
  const wakeLockRef=useRef<{release:()=>Promise<void>}|null>(null);
  const recordingKeyRef=useRef("mc-recording-"+(recordingKey||lessonUnitId||"studio"));
  const recordingFilenameRef=useRef("");
  const recordingLastModifiedRef=useRef(0);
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
  const [liveComments,setLiveComments]=useState<Array<{id:string;name:string;text:string;at:number}>>([]);
  const [outputOrientation, setOutputOrientation] = useState<"landscape" | "portrait">("landscape");
  const [dualCameraOn, setDualCameraOn] = useState(false);
  const [dualCameraSupported, setDualCameraSupported] = useState<boolean | null>(null);
  const dualCameraOnRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const secondaryVideoRef = useRef<HTMLVideoElement>(null);
  const secondaryStreamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const logoRef = useRef<HTMLImageElement | null>(null);
  const silenceImageRef = useRef<HTMLImageElement | null>(null);
  const adImageRef = useRef<HTMLImageElement | null>(null);
  const adVideoRef = useRef<HTMLVideoElement | null>(null);
  const backgroundRef = useRef<HTMLImageElement | null>(null);
  const slideImageRef = useRef<HTMLImageElement | null>(null);
  const slideOnRef = useRef(false);
  const musicRef = useRef<HTMLAudioElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const keyCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const monitorGainRef = useRef<GainNode | null>(null);
  const pairPeerRef = useRef<RTCPeerConnection | null>(null);
  const pendingPairIceRef = useRef<RTCIceCandidateInit[]>([]);
  const pairExpiryRef = useRef(0);
  const audioMixRef = useRef({ musicVolume, autoDuckOn, duckAmount, duckThreshold });
  const lastMusicGainTargetRef = useRef(musicVolume/100);
  const lastChromaFrameAtRef = useRef(0);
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
  const pendingChunkWritesRef=useRef<Promise<void>[]>([]);
  const channelRef = useRef<ReturnType<NonNullable<typeof supabase>["channel"]> | null>(null);
  const liveChannelRef = useRef<ReturnType<NonNullable<typeof supabase>["channel"]> | null>(null);
  const livePeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const liveStreamRef = useRef<MediaStream | null>(null);
  const liveHostIdRef = useRef("");
  const pendingHostIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const safetyFrameTimerRef=useRef<number|null>(null);
  const safetyAudioRecorderRef=useRef<MediaRecorder|null>(null);
  const safetyStartedAtRef=useRef(0);
  const stateRef = useRef(state);
  const overlayRef = useRef({ logoPosition, ticker, tickerOn, adOn, adKind, musicOn, programmeMode, silenceSeconds, logoMotionOn, brandTextOn, topicText, brandMotionOn, tickerMotionOn, motionSpeed, motionStyle, silenceCardOn, silenceMessage, silenceSubtext, chromaOn, chromaColor, chromaTolerance, chromaSoftness });
  useEffect(()=>{
    if(!recording||recordingPaused)return;
    const timer=window.setInterval(()=>setRecordSeconds(value=>value+1),1000);
    return()=>window.clearInterval(timer);
  },[recording,recordingPaused]);
  useEffect(()=>{lessonOverlayRef.current={topicTitle,subtopicTitle,questions:lessonQuestions};},[topicTitle,subtopicTitle,lessonQuestions]);
  useEffect(()=>{
    const saved=(event:Event)=>{
      const key=(event as CustomEvent<{recordingKey?:string}>).detail?.recordingKey;
      if(key&&key===recordingKeyRef.current){setRecordingUrl("");setRecordingName("");setThumbnailUrl("");setRecordingRecoveryReady(false);}
    };
    window.addEventListener("mc-lesson-recording-saved",saved);
    return()=>window.removeEventListener("mc-lesson-recording-saved",saved);
  },[lessonUnitId,recordingKey]);
  useEffect(()=>{
    let active=true;
    recordingKeyRef.current="mc-recording-"+(recordingKey||lessonUnitId||"studio");
    void Promise.all([readRecordingChunks(recordingKeyRef.current),readRecordingMetadata(recordingKeyRef.current)]).then(([chunks,meta])=>{
      if(meta){recordingFilenameRef.current=meta.filename;recordingLastModifiedRef.current=meta.lastModified;}
      if(active&&chunks.length){setRecordingRecoveryReady(true);setNotice("A previous interrupted recording was recovered from this phone. Download it or save it to the lesson.");}
    }).catch(()=>undefined);
    return()=>{active=false;};
  },[lessonUnitId,recordingKey]);
  useEffect(()=>{
    if(!recording)return;
    const requestLock=async()=>{
      try{const wakeNavigator=navigator as Navigator&{wakeLock?:{request:(type:"screen")=>Promise<{release:()=>Promise<void>}>}};if(wakeNavigator.wakeLock&&!wakeLockRef.current)wakeLockRef.current=await wakeNavigator.wakeLock.request("screen");}catch{/* Screen wake lock is optional on this device. */}
    };
    void requestLock();
    const onVisible=()=>{
      if(document.visibilityState==="hidden"){
        void wakeLockRef.current?.release().catch(()=>undefined);wakeLockRef.current=null;
        if(recording)setNotice("Studio moved to the background. Android may pause camera or microphone access; recording segments are being saved locally. Return to check and resume.");
      }else if(recording)void requestLock();
    };
    document.addEventListener("visibilitychange",onVisible);
    return()=>{document.removeEventListener("visibilitychange",onVisible);void wakeLockRef.current?.release().catch(()=>undefined);wakeLockRef.current=null;};
  },[recording]);

  useEffect(()=>{
    const image=new Image();image.onload=()=>{logoRef.current=image;};image.src="/brand/logo.jpg";
    return()=>{if(logoRef.current===image)logoRef.current=null;};
  },[]);
  useEffect(()=>{
    let active=true;
    if(!supabase||!lessonUnitId){setLessonQuestions([]);return;}
    void (async()=>{
      const {data:links,error}=await supabase.from("mc_lesson_unit_questions").select("question_id,sort_order").eq("lesson_unit_id",lessonUnitId).order("sort_order");
      if(error)throw error;
      const ids=(links||[]).map(row=>String(row.question_id));
      if(!ids.length){if(active)setLessonQuestions([]);return;}
      const {data:questions,error:questionError}=await supabase.from("mc_question_bank").select("id,prompt,exam_type,exam_year").in("id",ids).eq("status","approved");
      if(questionError)throw questionError;
      const byId=new Map((questions||[]).map(q=>[String(q.id),q]));
      if(active)setLessonQuestions(ids.map(id=>byId.get(id)).filter(Boolean).map(q=>({prompt:String(q!.prompt||""),exam_type:q!.exam_type?String(q!.exam_type):null,exam_year:q!.exam_year?String(q!.exam_year):null})));
    })().catch(()=>{if(active)setLessonQuestions([]);});
    return()=>{active=false;};
  },[lessonUnitId]);
  useEffect(() => { stateRef.current = state; }, [state]);
  useEffect(() => { dualCameraOnRef.current = dualCameraOn; }, [dualCameraOn]);
  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!supabase) return;
      const { data, error } = await supabase.from("mc_studio_feature_settings").select("enabled,teacher_access_enabled,teacher_pro_only").eq("singleton", true).maybeSingle();
      if (active && !error && data) setFeatureSettings({ enabled: Boolean(data.enabled), teacher_access_enabled: Boolean(data.teacher_access_enabled), teacher_pro_only: Boolean(data.teacher_pro_only) });
      if (active) setFeatureSettingsLoaded(true);
    };
    void load();
    return () => { active = false; };
  }, []);
  const updateFeatureSettings = async (patch: Partial<typeof featureSettings>) => {
    if (!supabase || !isDirector) return;
    setFeatureSettingsBusy(true);
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw new Error("Director sign-in is required.");
      const next = { ...featureSettings, ...patch };
      const { error } = await supabase.from("mc_studio_feature_settings").update({ ...next, updated_by: userData.user.id, updated_at: new Date().toISOString() }).eq("singleton", true);
      if (error) throw error;
      setFeatureSettings(next);
      setNotice("Advanced Studio access settings saved.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Studio access settings could not be saved."); }
    finally { setFeatureSettingsBusy(false); }
  };
  useEffect(() => { audioMixRef.current = { musicVolume, autoDuckOn, duckAmount, duckThreshold }; }, [musicVolume, autoDuckOn, duckAmount, duckThreshold]);
  useEffect(() => { slideOnRef.current = slideOn; }, [slideOn]);
  useEffect(() => { overlayRef.current = { logoPosition, ticker, tickerOn, adOn, adKind, musicOn, programmeMode, silenceSeconds, logoMotionOn, brandTextOn, topicText, brandMotionOn, tickerMotionOn, motionSpeed, motionStyle, silenceCardOn, silenceMessage, silenceSubtext, chromaOn, chromaColor, chromaTolerance, chromaSoftness }; }, [logoPosition, ticker, tickerOn, adOn, adKind, musicOn, programmeMode, silenceSeconds, logoMotionOn, brandTextOn, topicText, brandMotionOn, tickerMotionOn, motionSpeed, motionStyle, silenceCardOn, silenceMessage, silenceSubtext, chromaOn, chromaColor, chromaTolerance, chromaSoftness]);

  const stopPhoneLive = useCallback(async () => {
    const channel = liveChannelRef.current;
    if (channel) {
      await channel.send({ type: "broadcast", event: "signal", payload: { type: "ended", to: "all" } }).catch(() => undefined);
      if (supabase) await supabase.removeChannel(channel);
    }
    liveChannelRef.current = null;
    if(safetyFrameTimerRef.current!==null){window.clearInterval(safetyFrameTimerRef.current);safetyFrameTimerRef.current=null;}
    const safetyRecorder=safetyAudioRecorderRef.current;safetyAudioRecorderRef.current=null;
    if(safetyRecorder&&safetyRecorder.state!=="inactive")safetyRecorder.stop();
    livePeersRef.current.forEach(peer => peer.close());
    livePeersRef.current.clear();
    pendingHostIceRef.current.clear();
    liveStreamRef.current?.getTracks().forEach(track => track.stop());
    liveStreamRef.current = null;
    liveHostIdRef.current = "";
    setLiveCode("");
    setLiveViewers(0);
    setLiveStatus("Not broadcasting");
    setLiveComments([]);
  }, []);

  const startPhoneLive = async () => {
    if (!state.cameraOn || !canvasRef.current || !audioDestinationRef.current) {
      setNotice("Start the phone camera and microphone before starting a live room.");
      return;
    }
    if (!supabase) { setNotice("Supabase Realtime is not connected."); return; }
    if (liveChannelRef.current) return;
    const code = String(Math.floor(10000000 + Math.random() * 90000000));
    const hostId = "host-" + Math.random().toString(36).slice(2, 10);
    const videoStream = canvasRef.current.captureStream(24);
    const audioTracks = audioDestinationRef.current.stream.getAudioTracks().map(track => track.clone());
    liveStreamRef.current = new MediaStream([...videoStream.getVideoTracks(), ...audioTracks]);
    liveHostIdRef.current = hostId;
    safetyStartedAtRef.current=Date.now();
    const sendSafetySample=async(payload:Record<string,unknown>)=>{
      const {data,error}=await supabase!.functions.invoke("video-safety-monitor",{body:{action:"analyze_segment",source_kind:"phone_studio",source_id:code,title:"Mathematics Clinic Phone Live Studio",elapsed_ms:Math.max(0,Date.now()-safetyStartedAtRef.current),...payload}});
      if(error||data?.ok!==true)console.warn("Phone live safety sample was not accepted; the next sample will retry.");
      if(data?.flagged===true){
        setNotice("AI detected a potential safety violation. The phone live broadcast has been stopped and the Global Director has been notified for review.");
        await stopPhoneLive();
        setLiveStatus("Stopped for safeguarding review");
      }
    };
    const frameCanvas=canvasRef.current;
    const captureSafetyFrame=()=>{
      if(!frameCanvas)return;
      try{void sendSafetySample({image_base64:frameCanvas.toDataURL("image/jpeg",0.5).split(",")[1]||"",image_mime_type:"image/jpeg"});}
      catch(error){console.warn("Phone live safety frame capture failed.",error);}
    };
    captureSafetyFrame();
    safetyFrameTimerRef.current=window.setInterval(captureSafetyFrame,10000);
    try{
      const safetyAudioStream=new MediaStream(audioTracks);
      const audioMime=["audio/webm;codecs=opus","audio/webm","audio/ogg"].find(type=>MediaRecorder.isTypeSupported(type));
      if(audioMime){
        const audioRecorder=new MediaRecorder(safetyAudioStream,{mimeType:audioMime,audioBitsPerSecond:32000});
        safetyAudioRecorderRef.current=audioRecorder;
        audioRecorder.ondataavailable=async event=>{
          if(!event.data.size)return;
          try{const bytes=new Uint8Array(await event.data.arrayBuffer());let binary="";for(let offset=0;offset<bytes.length;offset+=0x8000)binary+=String.fromCharCode(...bytes.subarray(offset,offset+0x8000));await sendSafetySample({audio_base64:btoa(binary),audio_mime_type:audioMime.split(";")[0],elapsed_ms:Math.max(0,Date.now()-safetyStartedAtRef.current-10000)});}
          catch(error){console.warn("Phone live audio safety review failed.",error);}
        };
        audioRecorder.start(10000);
      }
    }catch(error){console.warn("Phone live audio safety monitoring could not start.",error);setNotice("Warning: live audio safety monitoring could not start on this browser.");}
    const channel = supabase.channel("mc-phone-live-" + code, { config: { private: true, broadcast: { self: false } } });
    const send = (payload: Record<string, unknown>) => void channel.send({ type: "broadcast", event: "signal", payload });
    const createPeer = async (viewerId: string) => {
      if (livePeersRef.current.has(viewerId)) return;
      if (livePeersRef.current.size >= 4) { send({ type: "limit", to: viewerId, from: hostId }); return; }
      const peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
      livePeersRef.current.set(viewerId, peer);
      liveStreamRef.current?.getTracks().forEach(track => peer.addTrack(track, liveStreamRef.current!));
      peer.onicecandidate = event => { if (event.candidate) send({ type: "ice", to: viewerId, from: hostId, candidate: event.candidate.toJSON() }); };
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "connected") setLiveStatus("Live · " + livePeersRef.current.size + " viewer(s) connected");
        if (peer.connectionState === "failed" || peer.connectionState === "closed") {
          peer.close(); livePeersRef.current.delete(viewerId); setLiveViewers(livePeersRef.current.size);
          setLiveStatus("Room open · " + livePeersRef.current.size + " viewer(s) connected");
        }
      };
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      send({ type: "offer", to: viewerId, from: hostId, sdp: peer.localDescription });
      setLiveViewers(livePeersRef.current.size);
    };
    channel.on("broadcast", { event: "signal" }, async ({ payload }) => {
      const message = payload as { type?: string; to?: string; from?: string; viewerId?: string; name?: string; text?: string; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
      if (message.type === "join" && typeof message.viewerId === "string") { await createPeer(message.viewerId); return; }
      const commentText=message.text;
      if(message.type==="comment"&&message.to===hostId&&typeof commentText==="string"){setLiveComments(items=>[...items.slice(-49),{id:Math.random().toString(36).slice(2),name:typeof message.name==="string"?message.name:"Clinic viewer",text:commentText.slice(0,500),at:Date.now()}]);return;}
      if (message.to !== hostId || typeof message.from !== "string") return;
      const peer = livePeersRef.current.get(message.from);
      if (!peer) return;
      if (message.type === "answer" && message.sdp) {
        await peer.setRemoteDescription(message.sdp);
        const queued = pendingHostIceRef.current.get(message.from) ?? [];
        for (const candidate of queued) await peer.addIceCandidate(candidate).catch(() => undefined);
        pendingHostIceRef.current.delete(message.from);
      } else if (message.type === "ice" && message.candidate) {
        if (peer.remoteDescription) await peer.addIceCandidate(message.candidate).catch(() => undefined);
        else pendingHostIceRef.current.set(message.from, [...(pendingHostIceRef.current.get(message.from) ?? []), message.candidate]);
      } else if (message.type === "leave") {
        peer.close(); livePeersRef.current.delete(message.from); setLiveViewers(livePeersRef.current.size);
      }
    });
    channel.subscribe(status => {
      if (status === "SUBSCRIBED") { setLiveCode(code); setLiveStatus("Room open · waiting for viewers"); setNotice("Phone live room is open. Share the 8-digit code with signed-in Mathematics Clinic members."); }
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") { setLiveStatus("Connection error"); setNotice("The phone live room could not connect to Supabase Realtime."); }
    });
    liveChannelRef.current = channel;
  };

  const stopCamera = useCallback(() => {
    if (liveChannelRef.current) void stopPhoneLive();
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    secondaryStreamRef.current?.getTracks().forEach(track => track.stop());
    secondaryStreamRef.current = null;
    if (secondaryVideoRef.current) secondaryVideoRef.current.srcObject = null;
    setDualCameraOn(false);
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
      if (canvasRef.current) {
        canvasRef.current.width = outputOrientation === "landscape" ? 1280 : 720;
        canvasRef.current.height = outputOrientation === "landscape" ? 720 : 1280;
      }
      const ctx = new AudioContext();
      const destination = ctx.createMediaStreamDestination();
      const micSource = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser(); analyser.fftSize = 2048; micSource.connect(analyser); micAnalyserRef.current = analyser;
      const keyCanvas = document.createElement("canvas"); keyCanvas.width = 640; keyCanvas.height = 360; keyCanvasRef.current = keyCanvas;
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
      const monitorGain = ctx.createGain(); monitorGain.gain.value = monitorOn ? 1 : 0;
      monitorGain.connect(ctx.destination); monitorGainRef.current = monitorGain;
      bandFilters.forEach((filters, index) => {
        let node: AudioNode = micSource;
        filters.forEach(filter => { node.connect(filter); node = filter; });
        node.connect(compressors[index]).connect(bandGains[index]).connect(micGain);
      });
      micGain.connect(destination); micGain.connect(monitorGain);
      audioContextRef.current = ctx; audioDestinationRef.current = destination; micGainRef.current = micGain;
      bandFiltersRef.current = bandFilters;
      bandCompressorsRef.current = compressors; bandGainsRef.current = bandGains;
      setState(s => ({ ...s, cameraOn: true, micMuted: false }));
      setNotice("Camera and production audio are ready. The programme preview includes your overlays.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Camera or microphone permission was not granted.");
    } finally { setBusy(false); }
  }, [musicUrl, musicVolume, monitorOn, outputOrientation]);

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
            const overlay = overlayRef.current;
            if (overlay.chromaOn && backgroundRef.current && keyCanvasRef.current && performance.now()-lastChromaFrameAtRef.current>33) {
              lastChromaFrameAtRef.current=performance.now();
              const bg = backgroundRef.current;
              const bgScale = Math.max(w / bg.width, h / bg.height), bgW = bg.width * bgScale, bgH = bg.height * bgScale;
              ctx.drawImage(bg, (w-bgW)/2, (h-bgH)/2, bgW, bgH);
              const keyCanvas = keyCanvasRef.current, keyCtx = keyCanvas.getContext("2d", { willReadFrequently: true });
              if (keyCtx) {
                keyCtx.drawImage(video, 0, 0, keyCanvas.width, keyCanvas.height);
                const pixels = keyCtx.getImageData(0, 0, keyCanvas.width, keyCanvas.height);
                const data = pixels.data, tolerance = overlay.chromaTolerance, softness = Math.max(1, overlay.chromaSoftness), green = overlay.chromaColor === "green";
                for (let i=0;i<data.length;i+=4) {
                  const r=data[i], g=data[i+1], b=data[i+2];
                  const dominant = green ? g-Math.max(r,b) : b-Math.max(r,g);
                  if (dominant > tolerance) data[i+3] = Math.max(0, Math.min(255, 255-((dominant-tolerance)/softness)*255));
                }
                keyCtx.putImageData(pixels,0,0); ctx.drawImage(keyCanvas,0,0,w,h);
              }
            } else ctx.drawImage(video, (w-dw)/2, (h-dh)/2, dw, dh);
            const secondary = secondaryVideoRef.current;
            if (dualCameraOnRef.current && secondary && secondary.readyState >= 2) {
              const pipW = w * 0.29, pipH = h * 0.29, margin = Math.max(18, w * 0.018);
              const pipX = w - pipW - margin, pipY = h - pipH - margin;
              ctx.save(); ctx.fillStyle = "#ffffff"; ctx.fillRect(pipX - 5, pipY - 5, pipW + 10, pipH + 10);
              const pipScale = Math.max(pipW / secondary.videoWidth, pipH / secondary.videoHeight);
              const pipDrawW = secondary.videoWidth * pipScale, pipDrawH = secondary.videoHeight * pipScale;
              ctx.beginPath(); ctx.rect(pipX, pipY, pipW, pipH); ctx.clip();
              ctx.drawImage(secondary, pipX + (pipW-pipDrawW)/2, pipY + (pipH-pipDrawH)/2, pipDrawW, pipDrawH); ctx.restore();
            }
          } else {
            ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.font = "26px Arial"; ctx.fillText("PHONE CAMERA PREVIEW", w/2, h/2);
          }
          if (backgroundRef.current && stateRef.current.background !== "none" && !overlayRef.current.chromaOn) {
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
            const mix = audioMixRef.current;
            const speaking = !stateRef.current.micMuted && rms > mix.duckThreshold;
            const duckedMusic = (mix.musicVolume/100) * (mix.autoDuckOn && speaking ? 1-mix.duckAmount/100 : 1);
            if (musicGainRef.current && audioContextRef.current && Math.abs(duckedMusic-lastMusicGainTargetRef.current)>0.012) { musicGainRef.current.gain.setTargetAtTime(duckedMusic, audioContextRef.current.currentTime, speaking ? 0.035 : 0.28); lastMusicGainTargetRef.current=duckedMusic; }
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
            const img=logoRef.current, lw=Math.min(170,w*.20), lh=lw/(img.width/Math.max(1,img.height));
            const anchored = { x: o.logoPosition.endsWith("left") ? 16 : o.logoPosition.endsWith("right") ? w-lw-16 : (w-lw)/2, y: o.logoPosition.startsWith("top") ? 16 : h-lh-16 };
            const pos = o.logoMotionOn && movingWatermark ? drawMovingBlock(lw,lh,true) : anchored;
            ctx.save();ctx.globalAlpha=.9;ctx.drawImage(img,pos.x,pos.y,lw,lh);ctx.restore();
          }
          if (lessonUnitId && !stateRef.current.onBreak) {
            const meta=lessonOverlayRef.current;
            const questionLines=meta.questions.map(q=>[q.exam_type,q.exam_year,q.prompt].filter(Boolean).join(" · "));
            const lines=[meta.subtopicTitle,meta.topicTitle,...questionLines,"MATHEMATICS CLINIC"].filter(Boolean);
            if(lines.length>1){
              ctx.save();const pad=Math.max(12,w*.018);const maxWidth=w-pad*2;const lineHeight=Math.max(22,Math.min(42,w*.035));
              ctx.font="900 "+Math.max(20,Math.min(42,w*.038))+"px Arial Black, Arial";
              const boxHeight=lines.length*lineHeight+pad*2;const boxY=h-boxHeight-pad;
              ctx.fillStyle="rgba(4,14,34,.88)";ctx.fillRect(pad,boxY,maxWidth,boxHeight);
              ctx.fillStyle="#fff";ctx.textAlign="center";ctx.textBaseline="middle";ctx.shadowColor="#000";ctx.shadowBlur=4;
              lines.forEach((line,index)=>{const fontSize=index===0?Math.max(24,Math.min(48,w*.052)):Math.max(18,Math.min(36,w*.038));ctx.font="900 "+fontSize+"px Arial Black, Arial";ctx.fillText(line,w/2,boxY+pad+lineHeight*(index+.5),maxWidth-pad*2);});
              ctx.restore();
            }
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
      if (monitorGainRef.current) gain.connect(monitorGainRef.current);
      musicSourceRef.current = source;
      musicGainRef.current = gain;
    }
    if (musicGainRef.current && audioContextRef.current) { musicGainRef.current.gain.setTargetAtTime(musicVolume/100, audioContextRef.current.currentTime, 0.12); lastMusicGainTargetRef.current=musicVolume/100; }
    if (monitorGainRef.current) monitorGainRef.current.gain.setTargetAtTime(monitorOn ? 1 : 0, audioContextRef.current?.currentTime ?? 0, 0.08);
  }, [musicVolume, musicUrl, state.cameraOn, monitorOn]);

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
    if (liveChannelRef.current) void stopPhoneLive();
    streamRef.current?.getTracks().forEach(t=>t.stop());
    canvasStreamRef.current?.getTracks().forEach(t=>t.stop());
    pairPeerRef.current?.close();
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

  const toggleDualCamera = async () => {
    if (!streamRef.current) { setNotice("Start the main camera first."); return; }
    if (dualCameraOn) {
      secondaryStreamRef.current?.getTracks().forEach(track => track.stop());
      secondaryStreamRef.current = null;
      if (secondaryVideoRef.current) secondaryVideoRef.current.srcObject = null;
      setDualCameraOn(false); setNotice("Dual-camera view turned off."); return;
    }
    try {
      const mainFacing = streamRef.current.getVideoTracks()[0]?.getSettings().facingMode;
      const secondaryFacing = mainFacing === "environment" ? "user" : "environment";
      const secondary = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { exact: secondaryFacing } }, audio: false });
      secondaryStreamRef.current = secondary;
      if (secondaryVideoRef.current) { secondaryVideoRef.current.srcObject = secondary; await secondaryVideoRef.current.play(); }
      setDualCameraSupported(true); setDualCameraOn(true);
      setNotice("Both cameras are active. The second camera appears in a picture-in-picture window.");
    } catch (error) {
      secondaryStreamRef.current?.getTracks().forEach(track => track.stop()); secondaryStreamRef.current = null;
      setDualCameraSupported(false); setDualCameraOn(false);
      setNotice("This phone/browser could not open both cameras simultaneously. Single-camera mode remains available.");
    }
  };

  const toggleVideoFullscreen = async (element: HTMLElement | null) => {
    if (!element) return;
    try {
      if (document.fullscreenElement === element) await document.exitFullscreen();
      else await element.requestFullscreen();
    } catch { setNotice("Full-screen mode is not available in this browser."); }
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
    pendingChunkWritesRef.current=[];
    void clearRecordingChunks(recordingKeyRef.current).catch(()=>undefined);
    const startedAt=Date.now();
    recordingLastModifiedRef.current=startedAt;
    recordingFilenameRef.current="Mathematics-Clinic-"+new Date(startedAt).toISOString().replace(/[:.]/g,"-")+".webm";
    void saveRecordingMetadata(recordingKeyRef.current,recordingFilenameRef.current,startedAt).catch(()=>setNotice("The recording name could not be saved for recovery; keep the studio open until the video is saved."));
    let chunkIndex=0;
    recorder.ondataavailable=e=>{if(e.data.size){chunksRef.current.push(e.data);const write=saveRecordingChunk(recordingKeyRef.current,chunkIndex++,e.data);pendingChunkWritesRef.current.push(write);void write.catch(()=>setNotice("Phone storage could not preserve a recording segment. Keep the studio open and save the video soon."));}};
    recorder.onstop=async()=>{
      await Promise.allSettled(pendingChunkWritesRef.current);
      const persisted=await readRecordingChunks(recordingKeyRef.current).catch(()=>[]);
      const blob=new Blob(persisted.length?persisted:chunksRef.current,{type:recorder.mimeType||"video/webm"});
      const url=URL.createObjectURL(blob);setRecordingUrl(old=>{if(old)URL.revokeObjectURL(old);return url;});
      const filename=recordingFilenameRef.current||("Mathematics-Clinic-"+new Date().toISOString().replace(/[:.]/g,"-")+".webm");
      setRecordingName(filename);
      const thumbnailCanvas=document.createElement("canvas");thumbnailCanvas.width=1280;thumbnailCanvas.height=720;
      const thumbnailContext=thumbnailCanvas.getContext("2d");
      const meta=lessonOverlayRef.current;
      const questionTitles=meta.questions.map(q=>[q.exam_type,q.exam_year,q.prompt].filter(Boolean).join(" · "));
      const autoCaption=[meta.subtopicTitle,meta.topicTitle,...questionTitles,extraCaption.trim(),"Mathematics Clinic"].filter(Boolean).join("\n");
      const autoTitle=[meta.subtopicTitle,meta.topicTitle,...questionTitles,"Mathematics Clinic"].filter(Boolean).join(" | ").slice(0,100);
      if(thumbnailContext&&canvas){thumbnailContext.drawImage(canvas,0,0,1280,720);const thumbUrl=thumbnailCanvas.toDataURL("image/jpeg",.88);setThumbnailUrl(thumbUrl);thumbnailCanvas.toBlob(thumb=>{const thumbFile=thumb?new File([thumb],filename.replace(/\.webm$/,"-thumbnail.jpg"),{type:"image/jpeg"}):null;onRecordingReady?.(new File([blob],filename,{type:blob.type||"video/webm"}),thumbFile,autoTitle,autoCaption,recordingKeyRef.current);},"image/jpeg",.88);}
      else onRecordingReady?.(new File([blob],filename,{type:blob.type||"video/webm"}),null,autoTitle,autoCaption,recordingKeyRef.current);
      setNotice("Recording recovered and assembled. Download it or save it to the lesson before leaving this page.");
      setRecordingRecoveryReady(false);
      videoStream.getTracks().forEach(t=>t.stop());canvasStreamRef.current=null;
    };
    recorder.start(1000);recorderRef.current=recorder;setRecordSeconds(0);setRecording(true);setRecordingPaused(false);setNotice("Recording the finished programme locally on this phone.");
    // Phone-call audio must never enter the lesson recording. Android/browser media
    // interruptions mute the microphone track; pause the recorder and require an
    // explicit resume after the call so no call audio is captured.
    const micTrack=streamRef.current?.getAudioTracks()[0];
    if(micTrack){
      micTrack.onmute=()=>{
        if(recorderRef.current?.state==="recording"){recorderRef.current.pause();setRecordingPaused(true);setNotice("Recording paused because the microphone was interrupted. Resume after your call ends.");}
      };
      micTrack.onended=()=>{
        if(recorderRef.current?.state==="recording"){recorderRef.current.pause();setRecordingPaused(true);}
        setNotice("The microphone input ended. Your recording is paused; reconnect the microphone before resuming.");
      };
      micTrack.onunmute=()=>{
        if(recorderRef.current?.state==="paused")setNotice("Microphone is available again. Check your surroundings, then press Resume recording.");
      };
    }
    if("mediaSession" in navigator){
      try{
        navigator.mediaSession.setActionHandler("pause",()=>{if(recorderRef.current?.state==="recording"){recorderRef.current.pause();setRecordingPaused(true);}});
        navigator.mediaSession.setActionHandler("play",()=>{if(recorderRef.current?.state==="paused"&&!micTrack?.muted){recorderRef.current.resume();setRecordingPaused(false);}});
        navigator.mediaSession.setActionHandler("stop",()=>{if(recorderRef.current&&recorderRef.current.state!=="inactive"){recorderRef.current.stop();setRecording(false);setRecordingPaused(false);}});
        navigator.mediaSession.setActionHandler("togglemicrophone" as unknown as MediaSessionAction,()=>{setState(current=>({...current,micMuted:!current.micMuted}));});
      }catch{/* Media keys are optional and device-dependent. */}
    }
  };

  const pauseRecording = () => {
    const recorder=recorderRef.current;
    if(recorder?.state==="recording"){recorder.pause();setRecordingPaused(true);setNotice("Recording paused. Your recorded video segments are being retained.");}
  };
  const resumeRecording = () => {
    const recorder=recorderRef.current;
    if(recorder?.state==="paused"){
      if(streamRef.current?.getAudioTracks().some(track=>track.muted)){setNotice("The microphone is still interrupted. Wait until your call ends before resuming.");return;}
      recorder.resume();setRecordingPaused(false);setNotice("Recording resumed.");
    }
  };
  const stopRecording = () => { recorderRef.current?.stop();setRecording(false);setRecordingPaused(false); };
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
    if(!isDirector && !teacherMode){setNotice("Only approved teachers and the Global Director can create studio remotes.");return;}
    const {data:sessionData}=await supabase.auth.getSession();
    if(!sessionData.session?.user){setNotice("Sign in to Mathematics Clinic before creating a remote-control session.");return;}
    if(!audioDestinationRef.current){setNotice("Start the camera and microphone before creating the second-phone remote.");return;}
    const random = new Uint32Array(1); crypto.getRandomValues(random);
    const code=String(10000000+(random[0]%90000000));setPairCode(code); pairExpiryRef.current=Date.now()+5*60*1000;
    if(channelRef.current)await supabase.removeChannel(channelRef.current);
    const ch=supabase.channel("mc-phone-studio-"+code,{config:{broadcast:{self:false}}});
    ch.on("broadcast",{event:"studio-hello"},async ({payload})=>{
      if(Date.now()>pairExpiryRef.current){setNotice("That remote code has expired. Create a new code.");return;}
      const hello=payload as {remoteId?:string};
      if(!hello.remoteId || !audioDestinationRef.current){setNotice("Start the camera and microphone before connecting the second phone audio monitor.");return;}
      pairPeerRef.current?.close();
      const peer=new RTCPeerConnection({iceServers:[{urls:"stun:stun.l.google.com:19302"}]}); pairPeerRef.current=peer;
      audioDestinationRef.current.stream.getAudioTracks().forEach(track=>peer.addTrack(track,audioDestinationRef.current!.stream));
      peer.onicecandidate=event=>{if(event.candidate)void ch.send({type:"broadcast",event:"studio-signal",payload:{to:hello.remoteId,from:"host",candidate:event.candidate.toJSON()}});};
      const offer=await peer.createOffer(); await peer.setLocalDescription(offer);
      await ch.send({type:"broadcast",event:"studio-signal",payload:{to:hello.remoteId,from:"host",sdp:peer.localDescription}});
      await ch.send({type:"broadcast",event:"studio-state",payload:{micMuted:stateRef.current.micMuted,onBreak:stateRef.current.onBreak,voiceVolume:stateRef.current.volume,musicVolume,autoDuckOn,duckAmount,musicOn,chromaOn,chromaColor,chromaTolerance,chromaSoftness,logoMotionOn,brandTextOn,tickerOn,eq:stateRef.current.eq}});
      setNotice("Second phone connected. It is receiving the same mixed programme audio.");
    });
    ch.on("broadcast",{event:"studio-state"},({payload})=>{
      const v=payload as Record<string,unknown>;
      if(typeof v.micMuted==="boolean")updateState({micMuted:v.micMuted}); if(typeof v.onBreak==="boolean")updateState({onBreak:v.onBreak});
      if(typeof v.voiceVolume==="number")updateState({volume:v.voiceVolume}); if(typeof v.musicVolume==="number")setMusicVolume(v.musicVolume); if(v.eq && typeof v.eq==="object")updateState({eq:v.eq as StudioState["eq"]});
      if(typeof v.autoDuckOn==="boolean")setAutoDuckOn(v.autoDuckOn); if(typeof v.duckAmount==="number")setDuckAmount(v.duckAmount); if(typeof v.musicOn==="boolean")setMusicOn(v.musicOn);
      if(typeof v.chromaOn==="boolean")setChromaOn(v.chromaOn); if(v.chromaColor==="green"||v.chromaColor==="blue")setChromaColor(v.chromaColor);
      if(typeof v.chromaTolerance==="number")setChromaTolerance(v.chromaTolerance); if(typeof v.chromaSoftness==="number")setChromaSoftness(v.chromaSoftness);
      if(typeof v.logoMotionOn==="boolean")setLogoMotionOn(v.logoMotionOn); if(typeof v.brandTextOn==="boolean")setBrandTextOn(v.brandTextOn); if(typeof v.tickerOn==="boolean")setTickerOn(v.tickerOn);
    });
    ch.on("broadcast",{event:"studio-signal"},async ({payload})=>{
      const message=payload as {to?:string;from?:string;sdp?:RTCSessionDescriptionInit;candidate?:RTCIceCandidateInit};
      if(message.to!=="host"||!pairPeerRef.current)return;
      if(message.sdp){await pairPeerRef.current.setRemoteDescription(message.sdp);for(const candidate of pendingPairIceRef.current)await pairPeerRef.current.addIceCandidate(candidate).catch(()=>undefined);pendingPairIceRef.current=[];}
      if(message.candidate){if(pairPeerRef.current.remoteDescription)await pairPeerRef.current.addIceCandidate(message.candidate).catch(()=>undefined);else pendingPairIceRef.current.push(message.candidate);}
    });
    ch.on("broadcast",{event:"studio-control"},({payload})=>{
      const {action,value}=payload as {action:StudioAction;value:unknown};
      if(Date.now()>pairExpiryRef.current)return;
      if(action==="mic")updateState({micMuted:Boolean(value)});
      if(action==="volume")setMusicVolume(Number(value));
      if(action==="break")updateState({onBreak:Boolean(value)});
      if(action==="background")updateState({background:String(value)});
      if(action==="equalizer")updateState({eq:value as StudioState["eq"]});
      if(action==="mix" && value && typeof value==="object") { const v=value as Record<string,unknown>; if(typeof v.musicVolume==="number")setMusicVolume(Math.max(0,Math.min(100,v.musicVolume))); if(typeof v.voiceVolume==="number")updateState({volume:Math.max(0,Math.min(150,v.voiceVolume))}); if(typeof v.autoDuckOn==="boolean")setAutoDuckOn(v.autoDuckOn); if(typeof v.duckAmount==="number")setDuckAmount(Math.max(0,Math.min(90,v.duckAmount))); if(typeof v.monitorOn==="boolean")setMonitorOn(v.monitorOn); if(typeof v.musicOn==="boolean")setMusicOn(v.musicOn); }
      if(action==="chroma" && value && typeof value==="object") { const v=value as Record<string,unknown>; if(typeof v.enabled==="boolean")setChromaOn(v.enabled); if(v.color==="green"||v.color==="blue")setChromaColor(v.color); if(typeof v.tolerance==="number")setChromaTolerance(Math.max(10,Math.min(180,v.tolerance))); if(typeof v.softness==="number")setChromaSoftness(Math.max(1,Math.min(100,v.softness))); }
      if(action==="slides" && value && typeof value==="object") { const v=value as Record<string,unknown>; if(typeof v.show==="boolean")setSlideOn(v.show); if(typeof v.index==="number")setSelectedSlideIndex(Math.max(0,Math.min(slides.length-1,v.index))); }
      if(action==="watermark" && value && typeof value==="object") { const v=value as Record<string,unknown>; if(typeof v.logoMotionOn==="boolean")setLogoMotionOn(v.logoMotionOn); if(typeof v.brandTextOn==="boolean")setBrandTextOn(v.brandTextOn); if(typeof v.brandMotionOn==="boolean")setBrandMotionOn(v.brandMotionOn); if(typeof v.tickerOn==="boolean")setTickerOn(v.tickerOn); if(typeof v.tickerMotionOn==="boolean")setTickerMotionOn(v.tickerMotionOn); if(typeof v.motionSpeed==="number")setMotionSpeed(v.motionSpeed); }
    });
    ch.subscribe(status=>{if(status==="SUBSCRIBED")setNotice("Remote room open. Enter the eight-digit code on the second phone within five minutes.");});
    channelRef.current=ch;
  };
  const joinRemote = async () => {
    if(!supabase||!/^\d{8}$/.test(remoteCode)){setNotice("Enter the eight-digit code from the host phone.");return;}
    if(!isDirector && !teacherMode){setNotice("Only approved teachers and the Global Director can use studio remote control.");return;}
    const {data:sessionData}=await supabase.auth.getSession();
    if(!sessionData.session?.user){setNotice("Sign in to Mathematics Clinic on the second phone first.");return;}
    if(channelRef.current)await supabase.removeChannel(channelRef.current);
    const ch=supabase.channel("mc-phone-studio-"+remoteCode,{config:{broadcast:{self:false}}});
    const remoteId="remote-"+crypto.randomUUID();
    ch.on("broadcast",{event:"studio-signal"},async ({payload})=>{
      const message=payload as {to?:string;from?:string;sdp?:RTCSessionDescriptionInit;candidate?:RTCIceCandidateInit};
      if(message.to!==remoteId)return;
      if(message.sdp && message.from==="host"){
        pairPeerRef.current?.close();
        const peer=new RTCPeerConnection({iceServers:[{urls:"stun:stun.l.google.com:19302"}]}); pairPeerRef.current=peer;
        peer.ontrack=event=>{if(remoteAudioRef.current){remoteAudioRef.current.srcObject=event.streams[0]??new MediaStream([event.track]);void remoteAudioRef.current.play().catch(()=>setNotice("Tap Play programme audio to monitor the mix."));}};
        peer.onicecandidate=event=>{if(event.candidate)void ch.send({type:"broadcast",event:"studio-signal",payload:{to:"host",from:remoteId,candidate:event.candidate.toJSON()}});};
        await peer.setRemoteDescription(message.sdp);
        for(const candidate of pendingPairIceRef.current)await peer.addIceCandidate(candidate).catch(()=>undefined); pendingPairIceRef.current=[];
        const answer=await peer.createAnswer(); await peer.setLocalDescription(answer);
        await ch.send({type:"broadcast",event:"studio-signal",payload:{to:"host",from:remoteId,sdp:peer.localDescription}});
      }
      if(message.candidate){if(pairPeerRef.current?.remoteDescription)await pairPeerRef.current.addIceCandidate(message.candidate).catch(()=>undefined);else pendingPairIceRef.current.push(message.candidate);}
      if(message.sdp && message.from==="host" && pairPeerRef.current){for(const candidate of pendingPairIceRef.current)await pairPeerRef.current.addIceCandidate(candidate).catch(()=>undefined);pendingPairIceRef.current=[];}
    });
    ch.subscribe(status=>{if(status==="SUBSCRIBED"){setRole("remote");setNotice("Remote connected. Use the controls on this phone."); void ch.send({type:"broadcast",event:"studio-hello",payload:{remoteId}});}});
    channelRef.current=ch;
  };
  const remoteControl = (action:StudioAction,value:unknown) => {
    if(role==="remote"&&channelRef.current)void channelRef.current.send({type:"broadcast",event:"studio-control",payload:{action,value}});
  };

  if (teacherMode && !featureSettingsLoaded) return <Card><h3 className="font-semibold">Advanced Studio</h3><p className="mt-2 text-sm text-muted">Checking the Director's Studio access settings…</p></Card>;
  if (teacherMode && (!featureSettings.enabled || !featureSettings.teacher_access_enabled || featureSettings.teacher_pro_only)) return <Card><h3 className="font-semibold">Advanced Studio access</h3><p className="mt-2 text-sm text-muted">{featureSettings.teacher_pro_only ? "Advanced Studio is reserved for the future Studio Pro plan. The Director can change this setting." : "The Global Director has temporarily disabled Advanced Studio for teachers."}</p></Card>;

  return <Card>
    {isDirector ? <div className="mb-3 rounded-xl border border-line p-3"><p className="text-sm font-bold">Advanced Studio access control</p><label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={featureSettings.enabled} disabled={featureSettingsBusy} onChange={e=>void updateFeatureSettings({enabled:e.target.checked})}/> Enable Advanced Studio globally</label><label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={featureSettings.teacher_access_enabled} disabled={featureSettingsBusy||!featureSettings.enabled} onChange={e=>void updateFeatureSettings({teacher_access_enabled:e.target.checked})}/> Allow teachers to use Advanced Studio</label><label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={featureSettings.teacher_pro_only} disabled={featureSettingsBusy||!featureSettings.enabled} onChange={e=>void updateFeatureSettings({teacher_pro_only:e.target.checked})}/> Reserve teacher access for future Studio Pro plan</label><p className="mt-2 text-[11px] text-muted">Studio is free for approved teachers while Pro-only is off. Payment enforcement is not activated yet.</p></div> : null}
    {teacherMode ? <p className="mb-2 rounded-lg bg-mist p-2 text-xs font-semibold">Advanced Studio · teacher preview · currently free while the Director keeps access enabled</p> : null}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="font-semibold">Phone Live Production Studio</h3><p className="text-xs text-muted">Compose and record the finished programme on this phone.</p></div>
      <span className="rounded-full bg-mist px-2 py-1 text-[10px] font-bold">{recording?"LOCAL RECORDING": "PRODUCTION PREVIEW"}</span>
    </div>
    <video ref={videoRef} autoPlay muted playsInline className="hidden" />
    <video ref={secondaryVideoRef} autoPlay muted playsInline className="hidden" />
    <div className="relative mt-3 overflow-hidden rounded-xl bg-black">
      <canvas ref={canvasRef} width={1280} height={720} className="block w-full bg-black fullscreen:h-screen fullscreen:w-screen fullscreen:object-contain" />
      <button type="button" className="absolute bottom-2 right-2 rounded-lg bg-black/75 px-3 py-2 text-xs font-bold text-white" onClick={() => void toggleVideoFullscreen(canvasRef.current)}>Full screen</button>
    </div>
    <label className="mt-3 block text-xs font-semibold">Video orientation<select className={field} value={outputOrientation} onChange={event => { const next=event.target.value as "landscape"|"portrait"; setOutputOrientation(next); if(canvasRef.current){canvasRef.current.width=next==="landscape"?1280:720;canvasRef.current.height=next==="landscape"?720:1280;} setNotice(next==="landscape"?"Landscape 16:9 output selected.":"Portrait 9:16 output selected."); }}><option value="landscape">Landscape · 16:9 (default)</option><option value="portrait">Portrait · 9:16</option></select></label>
    {dualCameraSupported===true ? <p className="mt-1 text-xs font-semibold text-clinic">Dual-camera support detected on this phone.</p> : dualCameraSupported===false ? <p className="mt-1 text-xs text-muted">Simultaneous front/rear capture is unavailable on this phone/browser.</p> : null}
    <audio ref={musicRef} loop preload="metadata" />
    <p role="status" className="mt-2 text-xs text-muted">{notice}</p>
    {liveCode ? <div className="mt-2 rounded-xl border border-clinic bg-mist p-3"><p className="text-sm font-bold text-clinic">PHONE LIVE ROOM · {liveViewers}/4 viewers</p><p className="mt-1 text-2xl font-black tracking-[0.2em]">{liveCode}</p><p className="mt-1 text-xs text-muted">{liveStatus}. Share this code only with signed-in Mathematics Clinic members. Direct phone-to-phone connection; audience size is limited by your upload speed.</p></div> : null}
    <div className="mt-3 flex flex-wrap gap-2">
      {role==="host" ? <button className={button} disabled={busy} onClick={()=>state.cameraOn?stopCamera():void startCamera()}>{busy?"Opening camera…":state.cameraOn?"Stop camera":"Start camera & microphone"}</button> : <button className={button} onClick={()=>{pairPeerRef.current?.close();pairPeerRef.current=null;if(channelRef.current&&supabase)void supabase.removeChannel(channelRef.current);channelRef.current=null;if(remoteAudioRef.current)remoteAudioRef.current.srcObject=null;setRole("host");setNotice("Remote mode disconnected.");}}>Leave remote mode</button>}
      {role==="host"&&state.cameraOn?<button className={button} onClick={()=>void switchCamera()}>Switch front/back</button>:null}
      {role==="host"&&state.cameraOn?<button className={button} onClick={()=>void toggleDualCamera()}>{dualCameraOn?"Turn off dual camera":"Use front + rear together"}</button>:null}
      {role==="host"&&state.cameraOn?<button className={button+" bg-clinic text-white"} onClick={()=>liveChannelRef.current?void stopPhoneLive():void startPhoneLive()}>{liveChannelRef.current?"Stop phone live":"Start phone live"}</button>:null}
      {role==="host"&&liveCode?<div className="w-full rounded-xl border border-clinic/40 bg-card p-3"><p className="text-sm font-extrabold text-clinic">LIVE ROOM · CODE {liveCode}</p><p className="mt-1 text-xs text-muted">{liveStatus} · viewers are muted by default. Viewer comments appear below.</p><div className="mt-2 max-h-44 space-y-1 overflow-y-auto">{liveComments.length?liveComments.map(item=><p key={item.id} className="rounded-lg bg-mist px-2 py-1 text-xs"><b>{item.name}:</b> {item.text}</p>):<p className="text-xs text-muted">No comments yet.</p>}</div></div>:null}
      {role==="host"&&slides.length>0?<button className={button} onClick={()=>setSlideOn(true)}>SHOW selected slide</button>:null}
      {role==="host"&&slideOn?<button className={button} onClick={()=>setSlideOn(false)}>RETURN TO CAMERA</button>:null}
      {role==="host"?<button className={button} onClick={()=>updateState({micMuted:!state.micMuted})}>{state.micMuted?"Unmute microphone":"Mute microphone"}</button>:null}
      {role==="host"?<button className={button} onClick={()=>updateState({onBreak:!state.onBreak})}>{state.onBreak?"Return to camera":"Short break screen"}</button>:null}
      {role==="host"?(!recording?<button className={button+" bg-clinic text-white"} disabled={recordingRecoveryReady||Boolean(recordingUrl)} onClick={startRecording}>Start local recording</button>:<><button className={button} onClick={recordingPaused?resumeRecording:pauseRecording}>{recordingPaused?"Resume recording":"Pause recording"}</button><button className={button+" bg-red-700 text-white"} onClick={stopRecording}>Stop recording · {Math.floor(recordSeconds/60)}:{String(recordSeconds%60).padStart(2,"0")}</button></>):null}
      {role==="host"&&recordingUrl?<a className={button+" inline-flex items-center"} href={recordingUrl} download={recordingName}>Download recording to phone</a>:null}{role==="host"&&recordingRecoveryReady&&!recordingUrl?<><button className={button+" bg-clinic text-white"} onClick={async()=>{const parts=await readRecordingChunks(recordingKeyRef.current);if(!parts.length){setRecordingRecoveryReady(false);return;}const blob=new Blob(parts,{type:"video/webm"});const file=new File([blob],recordingFilenameRef.current||"Mathematics-Clinic-recovered.webm",{type:blob.type,lastModified:recordingLastModifiedRef.current||Date.now()});const url=URL.createObjectURL(blob);setRecordingUrl(url);setRecordingName(file.name);onRecordingReady?.(file,null,"Mathematics Clinic recovered recording","Recovered recording · Mathematics Clinic",recordingKeyRef.current);setNotice("Recovered recording is ready. Save it to the lesson or download it.");}}>Recover interrupted recording</button><button className={button} onClick={async()=>{await clearRecordingChunks(recordingKeyRef.current);setRecordingRecoveryReady(false);setNotice("Recovered local recording draft discarded.");}}>Discard recovered draft</button></>:null}{role==="host"&&recordingUrl?<button className={button} onClick={async()=>{if(!window.confirm("Discard this local recording safety copy?"))return;await clearRecordingChunks(recordingKeyRef.current);URL.revokeObjectURL(recordingUrl);setRecordingUrl("");setRecordingName("");setThumbnailUrl("");setNotice("Local recording safety copy discarded.");window.dispatchEvent(new CustomEvent("mc-lesson-recording-discarded",{detail:{recordingKey:recordingKeyRef.current}}));}}>Discard current recording copy</button>:null}
      {role==="host"&&thumbnailUrl?<div className="sm:col-span-2"><p className="mb-1 text-xs font-semibold">Automatically generated video thumbnail</p><img src={thumbnailUrl} alt="Generated Mathematics Clinic video thumbnail" className="w-full max-w-md rounded-xl border border-line"/><a className={button+" mt-2 inline-flex"} href={thumbnailUrl} download={recordingName.replace(/\.webm$/,"-thumbnail.jpg")}>Download thumbnail</a></div>:null}
    </div>
    {role==="host" ? <div className="mt-4 grid gap-3 sm:grid-cols-2">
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
      <label className="text-xs font-semibold">Green-screen replacement background<input className={field} type="file" accept="image/*" onChange={upload("background")}/><span className="block text-[11px] font-normal text-muted">{backgroundRef.current?"Background loaded":"Upload a picture to replace the green/blue screen behind the presenter."}</span></label>
      <div className="sm:col-span-2 rounded-xl border border-line p-3"><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={chromaOn} onChange={e=>setChromaOn(e.target.checked)}/> Enable green-screen replacement</label><div className="mt-2 grid gap-3 sm:grid-cols-3"><label className="text-xs font-semibold">Screen colour<select className={field} value={chromaColor} onChange={e=>setChromaColor(e.target.value as "green"|"blue")}><option value="green">Green</option><option value="blue">Blue</option></select></label><label className="text-xs font-semibold">Key tolerance · {chromaTolerance}<input className="mt-2 w-full" type="range" min="10" max="180" value={chromaTolerance} onChange={e=>setChromaTolerance(Number(e.target.value))}/></label><label className="text-xs font-semibold">Edge softness · {chromaSoftness}<input className="mt-2 w-full" type="range" min="1" max="100" value={chromaSoftness} onChange={e=>setChromaSoftness(Number(e.target.value))}/></label></div><p className="mt-2 text-[11px] text-muted">Requires a real, evenly lit green or blue cloth/screen behind the presenter. This is browser-based chroma key, not AI background removal.</p></div>
      <label className="text-xs font-semibold">Background music<input className={field} type="file" accept="audio/*" onChange={upload("music")}/></label>
      <div className="flex flex-wrap items-center gap-2"><button className={button} onClick={()=>setMusicOn(v=>!v)}>{musicOn?"Pause music":"Play background music"}</button><span className="text-xs text-muted">{musicUrl?"Music selected":"No music selected"}</span></div>
      <label className="text-xs font-semibold">Music volume · {musicVolume}%<input className="mt-2 w-full" type="range" min="0" max="100" value={musicVolume} onChange={e=>setMusicVolume(Number(e.target.value))}/></label>
      <div className="sm:col-span-2 rounded-xl border border-line p-3"><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={autoDuckOn} onChange={e=>setAutoDuckOn(e.target.checked)}/> Auto-duck music while I speak</label><label className="mt-2 block text-xs">Music reduction while speaking · {duckAmount}%<input className="mt-1 w-full" type="range" min="0" max="90" value={duckAmount} onChange={e=>setDuckAmount(Number(e.target.value))}/></label><label className="mt-2 block text-xs">Voice detection sensitivity<input className="mt-1 w-full" type="range" min="0.005" max="0.08" step="0.005" value={duckThreshold} onChange={e=>setDuckThreshold(Number(e.target.value))}/></label><p className="mt-2 text-[11px] text-muted">Music lowers smoothly when the microphone detects speech and rises again when you stop.</p></div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={monitorOn} onChange={e=>setMonitorOn(e.target.checked)}/> Monitor the mixed audio on this phone</label><p className="text-[11px] text-muted">Use wired headphones or a USB-C audio adapter to prevent microphone feedback. Bluetooth headphones may add delay.</p>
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
    </div> : null}
    <div className="mt-4 rounded-xl border border-line p-3">
      <p className="text-sm font-semibold">Second-phone remote</p>
      {role==="host"?<><button className={button+" mt-2"} onClick={()=>void createPair()}>Create remote code</button>{pairCode?<div className="mt-2 flex flex-wrap items-center gap-2"><p className="font-mono text-xl font-bold tracking-widest">{pairCode}</p><button className={button} onClick={()=>void navigator.clipboard?.writeText(pairCode).then(()=>setNotice("Remote code copied. It expires five minutes after creation."))}>Copy code</button></div>:null}<p className="mt-1 text-xs text-muted">Enter this one-time eight-digit code on the second phone within five minutes. Both phones must be signed in and connected to Wi-Fi or mobile data. The second phone receives the mixed programme audio.</p></>:<><p className="text-xs text-muted">Connected as remote. Listen to the programme mix below; use headphones to avoid feedback.</p><audio ref={remoteAudioRef} autoPlay controls muted={remoteMonitorMuted} className="mt-2 w-full"/><button className={button+" mt-2"} onClick={()=>setRemoteMonitorMuted(v=>!v)}>{remoteMonitorMuted?"Unmute programme monitor":"Mute programme monitor"}</button></>}
      {role==="host"?<div className="mt-2 flex gap-2"><input className={field+" mt-0"} value={remoteCode} onChange={e=>setRemoteCode(e.target.value.replace(/\D/g,"").slice(0,8))} placeholder="Eight-digit code"/><button className={button} onClick={()=>void joinRemote()}>Join</button></div>:<div className="mt-2 flex flex-wrap gap-2"><button className={button} onClick={()=>{updateState({micMuted:!state.micMuted});remoteControl("mic",!state.micMuted);}}>{state.micMuted?"Unmute studio mic":"Mute studio mic"}</button><button className={button} onClick={()=>{updateState({onBreak:!state.onBreak});remoteControl("break",!state.onBreak);}}>{state.onBreak?"Return from break":"Start break screen"}</button><button className={button} onClick={()=>remoteControl("slides",{show:true})}>SHOW current slide</button><button className={button} onClick={()=>remoteControl("slides",{show:false})}>RETURN TO CAMERA</button><button className={button} onClick={()=>remoteControl("watermark",{logoMotionOn:!logoMotionOn})}>Toggle logo movement</button><button className={button} onClick={()=>remoteControl("watermark",{brandTextOn:!brandTextOn})}>Toggle brand/topic</button><button className={button} onClick={()=>remoteControl("watermark",{tickerOn:!tickerOn})}>Toggle ticker</button>
        <label className="w-full text-xs font-semibold">Voice level · {state.volume}%<input className="mt-1 w-full" type="range" min="0" max="150" value={state.volume} onChange={e=>{updateState({volume:Number(e.target.value)});remoteControl("mix",{voiceVolume:Number(e.target.value)});}}/></label>
        <label className="w-full text-xs font-semibold">Music level · {musicVolume}%<input className="mt-1 w-full" type="range" min="0" max="100" value={musicVolume} onChange={e=>{setMusicVolume(Number(e.target.value));remoteControl("mix",{musicVolume:Number(e.target.value)});}}/></label>
        <button className={button} onClick={()=>{setAutoDuckOn(v=>!v);remoteControl("mix",{autoDuckOn:!autoDuckOn});}}>{autoDuckOn?"Turn auto-duck off":"Turn auto-duck on"}</button>
        <button className={button} onClick={()=>{setMusicOn(v=>!v);remoteControl("mix",{musicOn:!musicOn});}}>{musicOn?"Pause music":"Play music"}</button>
        <button className={button} onClick={()=>{setChromaOn(v=>!v);remoteControl("chroma",{enabled:!chromaOn});}}>{chromaOn?"Disable green screen":"Enable green screen"}</button>
        <label className="w-full text-xs font-semibold">Green-screen tolerance · {chromaTolerance}<input className="mt-1 w-full" type="range" min="10" max="180" value={chromaTolerance} onChange={e=>{setChromaTolerance(Number(e.target.value));remoteControl("chroma",{tolerance:Number(e.target.value)});}}/></label>
        <button className={button} onClick={()=>{const next=chromaColor==="green"?"blue":"green";setChromaColor(next);remoteControl("chroma",{color:next});}}>Switch green / blue key</button>
        <div className="w-full rounded-lg border border-line p-2"><p className="text-xs font-bold">Remote 6-band equalizer</p><div className="mt-2 grid grid-cols-2 gap-2">{BAND_NAMES.map(b=><label key={b} className="text-[11px] capitalize">{b} · {state.eq[b]} dB<input className="mt-1 w-full" type="range" min="-18" max="12" value={state.eq[b]} onChange={e=>{const eq={...state.eq,[b]:Number(e.target.value)};updateState({eq});remoteControl("equalizer",eq);}}/></label>)}</div></div></div>}
    </div>
    <div className="mt-3 rounded-xl bg-mist p-3 text-xs text-muted">
      <strong className="text-ink">Connection status:</strong> The mixer splits microphone audio into six overlapping frequency bands (sub, low, low-mid, mid, high-mid and high), each with independent EQ gain and compressor controls. These affect the local preview/recording audio path. Camera capture requests the browser/device default supported resolution; the canvas follows the camera track dimensions when reported. The logo, Mathematics Clinic name and topic are composited into the recorded programme image. Broadcast mode supports selectable bounce, diagonal or orbit movement, adjustable speed, and separate visibility/movement controls for logo, brand/topic and ticker. Lesson mode keeps branding still while speech is detected and activates movement after the silence delay. The six-band EQ and compression, independent voice/music gain, auto-ducking, local monitoring and second-phone audio monitor all operate on the same mixed programme feed used by the phone recording and phone-live stream. The second phone uses a one-time eight-digit code and WebRTC audio over Wi-Fi or mobile data; some carrier networks may block direct peer connections. Green-screen replacement uses a basic green/blue chroma key and works best with an evenly lit physical screen. The studio still does not directly publish this canvas to YouTube; YouTube RTMP publishing remains a separate OBS or mobile-encoder workflow.
    </div>
  </Card>;
}


export function PhoneLiveViewer() {
  const [code, setCode] = useState("");
  const [status, setStatus] = useState("Enter the phone live room code.");
  const [joining, setJoining] = useState(false);
  const [joined, setJoined] = useState(false);
  const [comment,setComment]=useState("");
  const [comments,setComments]=useState<Array<{id:string;name:string;text:string}>>([]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const channelRef = useRef<ReturnType<NonNullable<typeof supabase>["channel"]> | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const viewerIdRef = useRef("");
  const hostIdRef = useRef("");
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);

  const leave = async () => {
    const channel = channelRef.current;
    if (channel && viewerIdRef.current) {
      await channel.send({ type: "broadcast", event: "signal", payload: { type: "leave", from: viewerIdRef.current, to: hostIdRef.current } }).catch(() => undefined);
      if (supabase) await supabase.removeChannel(channel);
    }
    channelRef.current = null;
    peerRef.current?.close();
    peerRef.current = null;
    pendingIceRef.current = [];
    if (videoRef.current) videoRef.current.srcObject = null;
    viewerIdRef.current = "";
    hostIdRef.current = "";
    setJoined(false);
    setJoining(false);
    setStatus("Disconnected from phone live.");
  };

  const join = async () => {
    if (!supabase || !/^\d{8}$/.test(code.trim())) { setStatus("Enter the 8-digit code shown by the Director."); return; }
    setJoining(true); setStatus("Checking your Mathematics Clinic sign-in…");
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error || !data.session?.user) throw new Error("Sign in to Mathematics Clinic before joining the live room.");
      if (channelRef.current) await leave();
      const viewerId = "viewer-" + Math.random().toString(36).slice(2, 12);
      viewerIdRef.current = viewerId;
      const channel = supabase.channel("mc-phone-live-" + code.trim(), { config: { private: true, broadcast: { self: false } } });
      const send = (payload: Record<string, unknown>) => void channel.send({ type: "broadcast", event: "signal", payload });
      channel.on("broadcast", { event: "signal" }, async ({ payload }) => {
        const message = payload as { type?: string; to?: string; from?: string; text?: string; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
        if (message.to !== viewerId && message.to !== "all") return;
        const hostCommentText=message.text;
        if(message.type==="host_comment"&&typeof hostCommentText==="string"){setComments(items=>[...items.slice(-49),{id:Math.random().toString(36).slice(2),name:"Mathematics Clinic",text:hostCommentText.slice(0,500)}]);return;}
        if (message.type === "limit") { setStatus("This phone live room has reached its four-viewer limit. Please try again later."); return; }
        if (message.type === "ended") { setStatus("The Director has ended this phone live session."); await leave(); return; }
        if (message.type === "offer" && message.sdp && message.from) {
          hostIdRef.current = message.from;
          peerRef.current?.close();
          const peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
          peerRef.current = peer;
          peer.ontrack = event => {
            if (videoRef.current) {
              videoRef.current.srcObject = event.streams[0] ?? new MediaStream([event.track]);
              void videoRef.current.play().catch(() => setStatus("Live connected. Tap Play to hear and view the programme."));
            }
            setStatus("LIVE · connected to the Director's phone.");
          };
          peer.onicecandidate = event => { if (event.candidate) send({ type: "ice", to: hostIdRef.current, from: viewerId, candidate: event.candidate.toJSON() }); };
          peer.onconnectionstatechange = () => {
            if (peer.connectionState === "failed") setStatus("Connection failed on this network. Try a different network or use the OBS YouTube option.");
          };
          await peer.setRemoteDescription(message.sdp);
          for (const candidate of pendingIceRef.current) await peer.addIceCandidate(candidate).catch(() => undefined);
          pendingIceRef.current = [];
          const answer = await peer.createAnswer();
          await peer.setLocalDescription(answer);
          send({ type: "answer", to: hostIdRef.current, from: viewerId, sdp: peer.localDescription });
        } else if (message.type === "ice" && message.candidate) {
          if (peerRef.current?.remoteDescription) await peerRef.current.addIceCandidate(message.candidate).catch(() => undefined);
          else pendingIceRef.current.push(message.candidate);
        }
      });
      channel.subscribe(state => {
        if (state === "SUBSCRIBED") {
          setJoined(true); setJoining(false); setStatus("Waiting for the Director's phone to connect…");
          send({ type: "join", viewerId });
        } else if (state === "CHANNEL_ERROR" || state === "TIMED_OUT") {
          setJoining(false); setStatus("Could not reach this live room. Check the code and your connection.");
        }
      });
      channelRef.current = channel;
    } catch (error) {
      setJoining(false);
      setStatus(error instanceof Error ? error.message : "Could not join the phone live room.");
    }
  };

  useEffect(() => () => {
    const channel = channelRef.current;
    if (channel && supabase) void supabase.removeChannel(channel);
    peerRef.current?.close();
  }, []);

  return <Card>
    <h3 className="font-semibold">Join phone live lesson</h3>
    <p className="mt-1 text-xs text-muted">Available to signed-in students, teachers and parents with the Director's room code. This direct connection supports up to four viewers and depends on the host phone's upload speed and network compatibility.</p>
    <div className="mt-3 flex gap-2">
      <input className={field + " mt-0"} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 8))} inputMode="numeric" placeholder="8-digit live code" aria-label="Phone live room code" />
      {!joined ? <button className={button} disabled={joining || code.length !== 8} onClick={() => void join()}>{joining ? "Joining…" : "Join live"}</button> : <button className={button} onClick={() => void leave()}>Leave</button>}
    </div>
    <p role="status" className="mt-2 text-xs text-muted">{status}</p>
    <div className="relative mt-3 overflow-hidden rounded-xl bg-black">
      <video ref={videoRef} autoPlay playsInline controls className="block aspect-video w-full bg-black fullscreen:h-screen fullscreen:w-screen fullscreen:object-contain" />
      <button type="button" className="absolute bottom-2 right-2 rounded-lg bg-black/75 px-3 py-2 text-xs font-bold text-white" onClick={() => { const video=videoRef.current; if(!video)return; if(document.fullscreenElement===video) void document.exitFullscreen(); else void video.requestFullscreen().catch(()=>setStatus("Full-screen mode is unavailable in this browser.")); }}>Full screen</button>
    </div>
    <div className="mt-3 rounded-xl border border-line p-3"><p className="text-sm font-bold">Live comments</p><div className="mt-2 max-h-36 space-y-1 overflow-y-auto">{comments.map(item=><p key={item.id} className="rounded-lg bg-mist px-2 py-1 text-xs"><b>{item.name}:</b> {item.text}</p>)}</div><form className="mt-2 flex gap-2" onSubmit={event=>{event.preventDefault();const value=comment.trim();if(!value||!channelRef.current||!viewerIdRef.current)return;void channelRef.current.send({type:"broadcast",event:"signal",payload:{type:"comment",to:hostIdRef.current,from:viewerIdRef.current,name:"Clinic viewer",text:value.slice(0,500)}});setComment("");setStatus("Comment sent to the live host.");}}><input className={field+" mt-0 min-w-0 flex-1"} value={comment} onChange={event=>setComment(event.target.value)} maxLength={500} placeholder="Write a comment…"/><button className={button} type="submit" disabled={!joined||!comment.trim()}>Send</button></form></div>
    <p className="mt-2 text-[11px] text-muted">Viewers join muted; they can comment without enabling their microphone. Direct peer streaming currently supports up to four viewers per host phone and depends on mobile network compatibility.</p>
  </Card>;
}
