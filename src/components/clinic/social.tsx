import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Mic, MicOff, Phone, PhoneOff, Circle, Download, ShieldAlert, RefreshCw, Send, MessageCircle, Radio, Video, CalendarDays, Trash2, Check, CheckCheck, ArrowLeft, XCircle, Paperclip, Volume2, VolumeX } from "lucide-react";
import { Area, Btn, Card, Field, Shown, useSensitive } from "@/components/clinic/chrome";
import { audioContext, playNotification } from "@/lib/clinic/audio";
import { P2PRoom, type PeerInfo } from "@/lib/multiplayer/p2p";
import { careRoomId } from "@/lib/multiplayer/care-room";
import { LiveChatRoom } from "@/components/clinic/live-chat-room";
import { compactId, digestPin } from "@/lib/clinic/cloud";
import { supabase } from "@/lib/auth/supabase-client";
import { TeacherApplicationScreen } from "@/components/clinic/teacher-application";
import { loadClinicLiveBroadcast, watchClinicLiveBroadcast, type ClinicLiveAudience, type ClinicLiveBroadcast } from "@/lib/clinic/live-broadcast";
import { getParentLinkedChildren, getClinicDirectory, type ClinicDirectoryContact, listParentCoinRequests, respondToParentCoinRequest, postponeParentCoinRequest, type ParentLinkedChild, type ParentCoinRequest, changeMyClinicPin, updateMyClinicProfile, updateMyClinicPhone } from "@/lib/auth/clinic-auth";
import { loadPublishedClinicAdverts, playClinicAdvertVideo, uploadClinicDriveMedia, uploadClinicProfilePhoto, uploadClinicChatVoice, loadClinicChatVoice, deleteClinicChatVoice, deleteClinicCareRequest, connectMyPersonalGoogleDrive, getMyPersonalDriveStatus, backupMyClinicVoiceToPersonalDrive, deleteMyClinicBackendVoiceCopy, type ClinicPublishedAdvert } from "@/lib/clinic/backend-auth";
import { createClinicInvite, listClinicInvites, listClinicNotifications, markClinicNotificationRead } from "@/lib/clinic/workflows";
import { ASSOCS, canAccessAssociation } from "@/lib/clinic/seed";
import { useClinic } from "@/lib/clinic/store";

// Voice notes are stored privately in Google Drive and delivered through the authenticated clinic-drive-media function.
// Enable the chat recorder for controlled end-to-end testing of the existing Drive upload and playback path.
const CLINIC_DRIVE_VOICE_NOTES_ENABLED = false;

export function ChatHome() {
  const me = useClinic((state) => state.me());
  const managementRoles = ["director", "lead", "lead_admin", "admin", "manager"];
  if (!me) return <div className="rounded-2xl border border-line bg-card p-5 text-center text-sm text-muted">Sign in to open your Math Room.</div>;
  if (managementRoles.includes(me.role)) return <AssocScreen id="student" />;
  if (me.role === "student" || me.role === "teacher" || me.role === "parent") return <AssocScreen id={me.role} />;
  return <AssociationsScreen />;
}

export function RoomScreen({ id }: { id: string }) {
  return <AssocScreen id={id} />;
}

// Backup controls are shown to every authorised chat participant; only the original uploader may delete the Clinic copy.
function VoiceDownloadLink({ url }: { url: string }) {
  return <a href={url} download="mathematics-clinic-voice-note" className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-clinic underline"><Download className="size-3"/>Download to this phone</a>;
}

function VoiceBackupControls({ voicePath }: { voicePath: string | null | undefined }) {
  const [owner, setOwner] = useState(false);
  const [connected, setConnected] = useState(false);
  const [email, setEmail] = useState("");
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const refresh = useCallback(async () => {
    if (!voicePath || !supabase) return;
    const { data } = await supabase.auth.getUser();
    const isOwner = Boolean(data.user && voicePath.split("/")[1] === data.user.id);
    setOwner(isOwner);
    if (!isOwner) return;
    const status = await getMyPersonalDriveStatus(voicePath);
    setConnected(status.connected);
    setEmail(status.google_email ?? "");
    setVerified(status.backup_verified);
  }, [voicePath]);
  useEffect(() => { void refresh().catch((error) => setMessage(error instanceof Error ? error.message : "Backup status could not be checked.")); }, [refresh]);
  if (!voicePath?.includes("/drive:")) return null;
  const connect = async () => {
    setBusy(true); setMessage("");
    try { await connectMyPersonalGoogleDrive(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Google Drive connection could not start."); setBusy(false); }
  };
  const backup = async () => {
    setBusy(true); setMessage("");
    try { await backupMyClinicVoiceToPersonalDrive(voicePath); await refresh(); setMessage("Backup verified in your Google Drive. Your phone copy is not affected."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Backup could not be verified."); }
    finally { setBusy(false); }
  };
  const removeAppCopy = async () => {
    if (!window.confirm("Remove only the Mathematics Clinic backend copy? Your verified Google Drive backup will remain and this phone's local copy will not be deleted. Other chat members may no longer be able to play this voice note.")) return;
    setBusy(true); setMessage("");
    try { await deleteMyClinicBackendVoiceCopy(voicePath); setMessage("Mathematics Clinic copy removed. Your Google Drive backup and this phone's local copy were left untouched."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "The backend copy was not deleted."); }
    finally { setBusy(false); }
  };
  return <div className="mt-2 rounded-lg border border-line bg-card/70 p-2">
    <p className="text-[11px] text-muted">{owner ? "Your recording is cached in this app on this phone. Keep your personal Drive backup as the durable copy." : "Received voice notes are not downloaded automatically. Use Download to this phone to keep a separate phone copy."}</p>
    {verified ? <p className="mt-1 text-xs font-semibold text-green-700">Google Drive backup verified{email ? " · " + email : ""}</p> : connected ? <p className="mt-1 text-xs text-muted">Personal Google Drive connected{email ? " · " + email : ""}. This file is not backed up yet.</p> : <p className="mt-1 text-xs text-muted">Connect your own Google Drive to protect this file before removing our copy.</p>}
    <div className="mt-2 flex flex-wrap gap-2">
      {!connected ? <Btn tone="ghost" disabled={busy} onClick={() => void connect()}>{busy ? "Opening…" : "Connect my Google Drive"}</Btn> : null}
      {connected && !verified ? <Btn tone="ghost" disabled={busy} onClick={() => void backup()}>{busy ? "Backing up…" : "Back up to my Google Drive"}</Btn> : null}
      {verified && owner ? <Btn tone="miss" disabled={busy} onClick={() => void removeAppCopy()}>{busy ? "Removing…" : "Delete Clinic backend copy"}</Btn> : null}
      <Btn tone="ghost" disabled={busy} onClick={() => void refresh().catch((error) => setMessage(error instanceof Error ? error.message : "Status refresh failed."))}>Check backup</Btn>
    </div>
    {message ? <p role="status" className="mt-2 text-[11px] text-muted">{message}</p> : null}
  </div>;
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

function SpeechToTextButton({ onTranscript }: { onTranscript: (value: string) => void }) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const recognition = useRef<any>(null);
  const start = () => {
    const browser = window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any };
    const Constructor = browser.SpeechRecognition || browser.webkitSpeechRecognition;
    if (!Constructor) { setError("Speech-to-text is not supported by this browser. Use the audio voice-note button instead."); return; }
    try {
      const instance = new Constructor();
      instance.lang = "en-NG";
      instance.continuous = true;
      instance.interimResults = false;
      instance.onresult = (event: any) => {
        const words = Array.from(event.results as ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>)
          .filter((result) => result.isFinal)
          .map((result) => result[0].transcript.trim())
          .filter(Boolean).join(" ");
        if (words) onTranscript(words);
      };
      instance.onerror = () => { setError("Speech recognition stopped. Check microphone permission and connection, then try again."); setListening(false); };
      instance.onend = () => setListening(false);
      recognition.current = instance;
      setError("");
      instance.start();
      setListening(true);
    } catch {
      setError("Could not start speech recognition. Check microphone permission and try again.");
      setListening(false);
    }
  };
  const stop = () => { recognition.current?.stop?.(); setListening(false); };
  useEffect(() => () => { recognition.current?.stop?.(); }, []);
  return (
    <div className="flex flex-col items-center">
      <Btn type="button" className="size-11 shrink-0 px-0" tone={listening ? "miss" : "ghost"} aria-label={listening ? "Stop speech to text" : "Speak to type a message"} title="Speak; the app will turn your words into editable text." onClick={() => listening ? stop() : start()}>
        {listening ? <MicOff className="size-4" /> : <Mic className="size-4" />}
      </Btn>
      {error ? <span role="status" className="max-w-36 text-[10px] text-miss">{error}</span> : null}
    </div>
  );
}



const CHAT_VOICE_DRAFT_DB = "mathematics-clinic-local-voice-drafts";
function openChatVoiceDraftDb(): Promise<IDBDatabase> {
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open(CHAT_VOICE_DRAFT_DB,1);
  request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains("drafts"))request.result.createObjectStore("drafts",{keyPath:"id"});};
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error??new Error("Local voice draft storage is unavailable."));
 });
}
async function saveChatVoiceDraft(id:string,blob:Blob,seconds:number):Promise<void>{
 const db=await openChatVoiceDraftDb();
 await new Promise<void>((resolve,reject)=>{const tx=db.transaction("drafts","readwrite");tx.objectStore("drafts").put({id,blob,seconds,updatedAt:Date.now()});tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});
 db.close();
}
async function loadChatVoiceDraft(id:string):Promise<{blob:Blob;seconds:number}|null>{
 const db=await openChatVoiceDraftDb();
 const result=await new Promise<any>((resolve,reject)=>{const request=db.transaction("drafts","readonly").objectStore("drafts").get(id);request.onsuccess=()=>resolve(request.result??null);request.onerror=()=>reject(request.error);});
 db.close();return result?.blob instanceof Blob?{blob:result.blob,seconds:Number(result.seconds)||1}:null;
}
async function clearChatVoiceDraft(id:string):Promise<void>{
 const db=await openChatVoiceDraftDb();
 await new Promise<void>((resolve,reject)=>{const tx=db.transaction("drafts","readwrite");tx.objectStore("drafts").delete(id);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});
 db.close();
}

function ChatVoiceRecorder({disabled,draftKey,onReady}:{disabled:boolean;draftKey:string;onReady:(data:string,seconds:number)=>void}) {
 const [recording,setRecording]=useState(false),[paused,setPaused]=useState(false),[seconds,setSeconds]=useState(0),[error,setError]=useState("");
 const [voiceEffect,setVoiceEffect]=useState<"normal"|"friendly"|"robot"|"higher"|"lower">("normal");
 const rec=useRef<MediaRecorder|null>(null),stream=useRef<MediaStream|null>(null),chunks=useRef<Blob[]>([]),started=useRef(0),elapsed=useRef(0),timer=useRef<number|null>(null),silenceTimer=useRef<number|null>(null),silenceSince=useRef<number|null>(null),analyser=useRef<AnalyserNode|null>(null),audioCtx=useRef<AudioContext|null>(null),finishMode=useRef<"review"|"cancel"|"background">("review"),unmounted=useRef(false);
 const clearTimers=()=>{if(timer.current!==null)window.clearInterval(timer.current);if(silenceTimer.current!==null)window.clearInterval(silenceTimer.current);timer.current=null;silenceTimer.current=null;};
 const currentElapsed=()=>elapsed.current+(rec.current?.state==="recording"?Math.floor((Date.now()-started.current)/1000):0);
 const updateElapsed=()=>setSeconds(currentElapsed());
 const persistChunks=()=>{const r=rec.current;if(!r)return;const blob=new Blob(chunks.current,{type:r.mimeType||"audio/webm"});if(blob.size)void saveChatVoiceDraft(draftKey,blob,Math.max(1,currentElapsed())).catch(()=>setError("The recording is active, but this browser could not save its local draft."));};
 const pause=(automatic=false)=>{const r=rec.current;if(!r||r.state!=="recording")return;elapsed.current=currentElapsed();setSeconds(elapsed.current);r.pause();if(timer.current!==null)window.clearInterval(timer.current);timer.current=null;if(silenceTimer.current!==null)window.clearInterval(silenceTimer.current);silenceTimer.current=null;silenceSince.current=null;persistChunks();setPaused(true);if(automatic)setError("Paused automatically after 10 seconds without microphone input. Press Continue when you are ready.");};
 const monitorSilence=()=>{if(silenceTimer.current!==null)window.clearInterval(silenceTimer.current);silenceSince.current=null;silenceTimer.current=window.setInterval(()=>{const node=analyser.current;if(!node||rec.current?.state!=="recording")return;const samples=new Uint8Array(node.fftSize);node.getByteTimeDomainData(samples);let sum=0;for(const sample of samples){const normalized=(sample-128)/128;sum+=normalized*normalized;}const rms=Math.sqrt(sum/samples.length);if(rms<0.012){if(silenceSince.current===null)silenceSince.current=Date.now();if(Date.now()-silenceSince.current>=10000)pause(true);}else silenceSince.current=null;},250);};
 const finish=(mode:"review"|"cancel")=>{const r=rec.current;if(r?.state==="recording"){elapsed.current=currentElapsed();setSeconds(elapsed.current);}finishMode.current=mode;if(r&&r.state!=="inactive")r.stop();clearTimers();setRecording(false);setPaused(false);};
 const start=async()=>{setError("");try{
   if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==="undefined")throw new Error("Voice recording is not supported on this device.");
   const media=await navigator.mediaDevices.getUserMedia({audio:true});stream.current=media;
   const mime=["audio/webm;codecs=opus","audio/webm","audio/mp4"].find(t=>MediaRecorder.isTypeSupported(t));
   const r=new MediaRecorder(media,{...(mime?{mimeType:mime}:{}),audioBitsPerSecond:24000});
   const ctx=new AudioContext();const source=ctx.createMediaStreamSource(media);const meter=ctx.createAnalyser();meter.fftSize=512;source.connect(meter);audioCtx.current=ctx;analyser.current=meter;
   chunks.current=[];finishMode.current="review";
   r.ondataavailable=e=>{if(e.data.size){chunks.current.push(e.data);persistChunks();}};
   r.onstop=()=>{
     const mode=finishMode.current;stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;
     void audioCtx.current?.close();audioCtx.current=null;analyser.current=null;
     const rawBlob=new Blob(chunks.current,{type:r.mimeType||"audio/webm"});rec.current=null;
     if(mode==="cancel"){void clearChatVoiceDraft(draftKey);return;}
     if(!rawBlob.size)return;
     void (async()=>{
       let finalBlob=rawBlob;
       if(mode==="review"&&voiceEffect!=="normal"){
         try{finalBlob=await applyLocalVoiceEffect(rawBlob,voiceEffect);}
         catch{if(!unmounted.current)setError("The voice effect could not be applied; your original recording was kept.");}
       }
       await saveChatVoiceDraft(draftKey,finalBlob,Math.max(1,elapsed.current)).catch(()=>undefined);
       if(mode==="review"&&!unmounted.current){const reader=new FileReader();reader.onload=()=>onReady(String(reader.result),Math.max(1,elapsed.current));reader.readAsDataURL(finalBlob);}
     })();
   };
   rec.current=r;started.current=Date.now();elapsed.current=0;setSeconds(0);r.start(1000);setRecording(true);setPaused(false);timer.current=window.setInterval(updateElapsed,250);monitorSilence();
 }catch(e){setError(e instanceof Error?e.message:"Microphone permission is unavailable.");}};
 const resume=()=>{const r=rec.current;if(!r||r.state!=="paused")return;started.current=Date.now();r.resume();setPaused(false);setError("");timer.current=window.setInterval(updateElapsed,250);monitorSilence();};
 useEffect(()=>{if(disabled)return;unmounted.current=false;void loadChatVoiceDraft(draftKey).then(draft=>{if(!draft||unmounted.current)return;const reader=new FileReader();reader.onload=()=>{if(!unmounted.current)onReady(String(reader.result),draft.seconds);};reader.readAsDataURL(draft.blob);}).catch(()=>setError("A saved local voice draft could not be restored."));return()=>{unmounted.current=true;clearTimers();const r=rec.current;if(r&&r.state!=="inactive"){if(r.state==="recording")elapsed.current=currentElapsed();finishMode.current="background";r.stop();}stream.current?.getTracks().forEach(t=>t.stop());void audioCtx.current?.close();};},[draftKey,disabled]);
 return <div className="min-w-0 flex-1">
   {recording?<div className="flex min-h-14 items-center gap-2 rounded-xl border-2 border-emerald-500 bg-card p-2">
     <button type="button" onClick={()=>paused?resume():pause(false)} aria-label={paused?"Continue recording":"Pause recording"} className="size-10 rounded-full bg-amber-100 font-bold">{paused?"▶":"Ⅱ"}</button>
     <div className="min-w-0 flex-1"><div className="flex h-7 items-center gap-[3px] overflow-hidden">{Array.from({length:24},(_,i)=><span key={i} className="w-1 shrink-0 rounded-full bg-emerald-600" style={{height:paused?"4px":(7+((i*17+seconds*7)%19))+"px",opacity: paused ? 0.45 : 1}}/>)}</div><p className="text-[11px] font-semibold tabular-nums">{paused?"Paused · ":"Recording · "}{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,"0")}</p></div>
     <button type="button" onClick={()=>finish("review")} aria-label="Stop and review" className="size-10 rounded-full bg-red-600 text-white">■</button>
     <button type="button" onClick={()=>finish("cancel")} aria-label="Cancel recording" className="size-9 text-xl text-miss">×</button>
   </div>:<div className="flex min-w-0 items-center gap-2">
     <button type="button" disabled={disabled} onClick={()=>void start()} aria-label="Record voice note" className="grid size-12 shrink-0 place-items-center rounded-full bg-amber-400 text-slate-950 shadow-md disabled:opacity-50"><Mic className="size-5"/></button>
     <select disabled={disabled} aria-label="Voice changer" title="Process the voice note on this device before sending." value={voiceEffect} onChange={event=>setVoiceEffect(event.target.value as typeof voiceEffect)} className="min-w-0 max-w-28 rounded-lg border border-line bg-card px-1.5 py-2 text-[10px] text-ink">
       <option value="normal">Normal voice</option><option value="friendly">Friendly robot</option><option value="robot">Robot</option><option value="higher">Higher</option><option value="lower">Lower</option>
     </select>
   </div>}
   {error?<p role="status" className="mt-1 text-[11px] text-miss">{error}</p>:null}
 </div>;
}

function encodeVoiceBufferWav(buffer: AudioBuffer): Blob {
  const channels = buffer.numberOfChannels;
  const frames = buffer.length;
  const bytesPerSample = 2;
  const dataSize = frames * channels * bytesPerSample;
  const output = new ArrayBuffer(44 + dataSize);
  const view = new DataView(output);
  const write = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  write(0, "RIFF"); view.setUint32(4, 36 + dataSize, true); write(8, "WAVE");
  write(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, channels, true); view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true); view.setUint16(34, 16, true);
  write(36, "data"); view.setUint32(40, dataSize, true);
  let offset = 44;
  for (let frame = 0; frame < frames; frame++) {
    for (let channel = 0; channel < channels; channel++) {
      const sample = Math.max(-1, Math.min(1, buffer.getChannelData(channel)[frame] ?? 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([output], { type: "audio/wav" });
}

async function applyLocalVoiceEffect(blob: Blob, effect: "higher" | "lower" | "robot" | "friendly"): Promise<Blob> {
  const decoder = new AudioContext();
  let decoded: AudioBuffer;
  try { decoded = await decoder.decodeAudioData(await blob.arrayBuffer()); }
  finally { await decoder.close().catch(() => undefined); }
  const rate = effect === "higher" ? 1.16 : effect === "lower" ? 0.88 : effect === "friendly" ? 1.06 : 1;
  const sampleRate = 22050;
  const frames = Math.max(1, Math.ceil(decoded.duration / rate * sampleRate));
  const offline = new OfflineAudioContext(1, frames, sampleRate);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.playbackRate.value = rate;
  if (effect === "robot" || effect === "friendly") {
    const shaper = offline.createWaveShaper();
    const curve = new Float32Array(256);
    const intensity = effect === "friendly" ? 1.25 : 3;
    for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(((i / 127.5) - 1) * intensity);
    shaper.curve = curve;
    shaper.oversample = "4x";
    if (effect === "friendly") {
      const filter = offline.createBiquadFilter(); filter.type = "lowpass"; filter.frequency.value = 4200;
      source.connect(shaper); shaper.connect(filter); filter.connect(offline.destination);
    } else { source.connect(shaper); shaper.connect(offline.destination); }
  } else source.connect(offline.destination);
  source.start(0);
  return encodeVoiceBufferWav(await offline.startRendering());
}

export function VoiceNote(props: { disabled: boolean; onSave: (voice: string, durationSeconds?: number) => void; compact?: boolean; voiceChanger?: boolean }) {
  const id = useId();
  return <ChatVoiceRecorder disabled={props.disabled || !CLINIC_DRIVE_VOICE_NOTES_ENABLED} draftKey={"clinic-voice-note:" + id} onReady={props.onSave}/>;
}

function RemoteCallAudio({ stream, speakerEnabled = true }: { stream: MediaStream; speakerEnabled?: boolean }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (audio.current) {
      audio.current.srcObject = stream;
      audio.current.volume = speakerEnabled ? 1 : 0.25;
      void audio.current.play().catch(() => {});
    }
  }, [stream, speakerEnabled]);
  return <audio ref={audio} autoPlay playsInline className="hidden" />;
}

export function CallScreen({ id = "class", requestId, autoJoin = false, initialMode, startedAt, onEnd, waiting = false, waitingVideo, minimized = false, onMinimize, onRestore, onAnswer, onDecline, counterpartName, counterpartPhotoUrl }: { id?: string; requestId?: string; autoJoin?: boolean; initialMode?: "audio" | "video"; startedAt?: string; onEnd?: () => void; waiting?: boolean; waitingVideo?: { title: string; youtube_video_id: string } | null; minimized?: boolean; onMinimize?: () => void; onRestore?: () => void; onAnswer?: () => void; onDecline?: () => void; counterpartName?: string; counterpartPhotoUrl?: string | null }) {
  const me = useClinic((s) => s.me());
  const [level, setLevel] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speakerEnabled, setSpeakerEnabled] = useState(true);
  const waitingFrame = useRef<HTMLIFrameElement | null>(null);
  const [mediaMode, setMediaMode] = useState<"audio" | "video">(initialMode ?? (id === "video" ? "video" : "audio"));
  const [elapsed, setElapsed] = useState(0);
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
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
  const callHistoryMarker = useRef("");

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

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);

  useEffect(() => {
    // Count only time with a live peer connection. The server's answered_at
    // timestamp can precede ICE/media connectivity by many seconds.
    if (!online || !joined || !peers.some((peer) => peer.connectionState === "connected")) return;
    const timer = window.setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [online, joined, peers]);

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
    setElapsed(0);
  };

  useEffect(() => () => {
    if (animation.current !== null) cancelAnimationFrame(animation.current);
    if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
    room.current?.close();
    stream.current?.getTracks().forEach((track) => track.stop());
    if (requestId && supabase) void supabase.functions.invoke("care-live", { body: { op: "end", id: requestId } }).catch(() => undefined);
  }, [requestId]);

  const join = async () => {
    if (!me || connecting || joined) return;
    setError("");
    setConnecting(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("This device or browser does not support microphone calls.");
      const media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: mediaMode === "video" ? { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } } : false });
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
        onError: (callError) => setError(callError.message),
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

  const callConnected = online && joined && peers.some((peer) => peer.connectionState === "connected");
  useEffect(() => {
    if (!requestId) return;
    const marker = "mc-active-call:" + requestId;
    callHistoryMarker.current = marker;
    window.history.pushState({ ...(window.history.state ?? {}), mcActiveCall: marker }, "");
    const handleBack = () => {
      onMinimize?.();
      window.history.pushState({ ...(window.history.state ?? {}), mcActiveCall: marker }, "");
    };
    window.addEventListener("popstate", handleBack);
    return () => {
      window.removeEventListener("popstate", handleBack);
      if (window.history.state?.mcActiveCall === marker) {
        const next = { ...(window.history.state ?? {}) } as Record<string, unknown>;
        delete next.mcActiveCall;
        window.history.replaceState(next, "");
      }
      callHistoryMarker.current = "";
    };
  }, [requestId, onMinimize]);
  useEffect(() => {
    if (!requestId || id !== "care" || !waiting || !waitingVideo) return;
    let disposed = false;
    const say = () => {
      waitingFrame.current?.contentWindow?.postMessage(JSON.stringify({ event: "command", func: "pauseVideo", args: [] }), "*");
      if (!("speechSynthesis" in window)) { waitingFrame.current?.contentWindow?.postMessage(JSON.stringify({ event: "command", func: "playVideo", args: [] }), "*"); return; }
      window.speechSynthesis.cancel();
      const speech = new SpeechSynthesisUtterance("Please wait. You will be attended to shortly.");
      speech.rate = 0.96;
      speech.onend = () => { if (!disposed) waitingFrame.current?.contentWindow?.postMessage(JSON.stringify({ event: "command", func: "playVideo", args: [] }), "*"); };
      window.speechSynthesis.speak(speech);
    };
    const first = window.setTimeout(say, 250);
    const repeat = window.setInterval(say, 60_000);
    return () => { disposed = true; window.clearTimeout(first); window.clearInterval(repeat); if ("speechSynthesis" in window) window.speechSynthesis.cancel(); };
  }, [requestId, id, waiting, waitingVideo?.youtube_video_id]);
  if (requestId && (id === "care" || id === "staff")) {
    const time = String(Math.floor(elapsed / 3600)).padStart(2, "0") + ":" + String(Math.floor(elapsed % 3600 / 60)).padStart(2, "0") + ":" + String(elapsed % 60).padStart(2, "0");
    if (minimized) return <><button type="button" onClick={onRestore} className="fixed inset-x-0 top-0 z-[120] flex h-12 items-center gap-3 border-b border-white/15 bg-slate-950 px-4 text-left text-white shadow-xl" aria-label="Return to ongoing call"><span className="size-2.5 shrink-0 animate-pulse rounded-full bg-emerald-400"/><span className="min-w-0 flex-1 truncate text-sm font-semibold">{callConnected ? "Call ongoing" : waiting ? (id === "staff" ? "Incoming call" : "Calling Customer Care…") : "Connecting call…"}</span><span className="text-xs tabular-nums text-white/75">{time}</span><span className="text-xs font-bold text-emerald-300">Return</span></button>{Object.entries(remoteStreams).map(([peerId, remote]) => <RemoteCallAudio key={peerId} stream={remote} speakerEnabled={speakerEnabled} />)}</>;
    return (
      <div className="fixed inset-x-0 bottom-0 top-[5.25rem] z-40 flex flex-col overflow-hidden overscroll-none bg-slate-950 text-white" style={{ touchAction: "none" }}>
        <div className={"relative min-h-0 flex-1 overflow-hidden border-b-4 " + (callConnected ? "border-blue-500" : "border-red-600")}>
          {waiting && waitingVideo ? <iframe ref={waitingFrame} key={waitingVideo.youtube_video_id} title={waitingVideo.title} className="h-full w-full bg-black" src={"https://www.youtube-nocookie.com/embed/" + waitingVideo.youtube_video_id + "?autoplay=1&mute=0&playsinline=1&controls=0&rel=0&loop=1&playlist=" + waitingVideo.youtube_video_id + "&enablejsapi=1"} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen /> : id === "staff" ? <div className="flex h-full flex-col items-center justify-center gap-4 bg-slate-900 p-5 text-center"><div className="relative flex size-32 shrink-0 items-center justify-center overflow-hidden rounded-full border-4 border-white/20 bg-slate-700 text-4xl font-bold">{(counterpartName || "C").slice(0,1).toUpperCase()}{counterpartPhotoUrl ? <img src={counterpartPhotoUrl} alt={counterpartName || "Caller"} className="absolute inset-0 size-full rounded-full object-cover" onError={(event) => { event.currentTarget.style.display = "none"; }} /> : null}</div><p className="text-xl font-semibold">{counterpartName || "Customer"}</p><p className="text-sm text-white/75">{waiting ? "This customer is waiting for you to answer." : callConnected ? "You are connected to this customer." : "Connecting to this customer…"}</p></div> : <div className="flex h-full flex-col items-center justify-center gap-5 bg-slate-900 p-5 text-center">{waiting ? <p className="text-lg font-semibold">Please wait. You will be attended to shortly.</p> : <><img src={import.meta.env.BASE_URL + "icons/mathematics-clinic-logo.svg"} alt="Mathematics Clinic" className="max-h-[46%] max-w-[78%] object-contain" /><p className="text-base font-semibold">{callConnected ? "Your call is connected. You can now speak to Customer Care." : "Connecting your call…"}</p></>}</div>}
          <div className="absolute left-0 right-0 top-0 flex items-start justify-between bg-gradient-to-b from-black/70 to-transparent px-4 py-3">
            <div className="pointer-events-none"><p className="text-sm font-semibold">{waiting ? (id === "staff" ? "Incoming Customer Care call…" : "Calling Customer Care…") : callConnected ? "Customer Care · Connected" : "Connecting your call…"}</p><p className="mt-1 text-xs text-white/80">{waiting ? (id === "staff" ? "Customer is waiting for your answer." : "Please wait. You will be attended to shortly.") : time}</p></div>
            <button type="button" onClick={onMinimize} className="rounded-full bg-black/45 px-3 py-2 text-xs font-semibold text-white" aria-label="Minimize call">Back</button>
          </div>
        </div>
        <div className="shrink-0 bg-slate-950 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-5">
          <div className="mb-5 flex items-center justify-center gap-2 text-sm font-semibold"><span className={"size-2.5 rounded-full " + (callConnected ? "bg-blue-500" : "bg-red-500")} />{waiting ? (id === "staff" ? "Incoming call" : "Waiting for Customer Care") : callConnected ? "Connected" : "Network waiting"}{!waiting ? <span className="ml-2 tabular-nums text-white/70">{time}</span> : null}</div>
          <div className="mx-auto flex w-full max-w-sm items-center justify-around gap-5">
            {waiting && id === "staff" ? <><button type="button" disabled={connecting} onClick={onDecline} className="flex size-[4.5rem] items-center justify-center rounded-full bg-red-600 text-white shadow-lg active:scale-95 disabled:opacity-50" aria-label="Decline call"><PhoneOff className="size-7"/></button><button type="button" disabled={connecting} onClick={onAnswer} className="flex size-[4.5rem] items-center justify-center rounded-full bg-emerald-600 text-white shadow-lg active:scale-95 disabled:opacity-50" aria-label="Answer call"><Phone className="size-7"/></button></> : waiting ? <button type="button" onClick={() => { leave(); onEnd?.(); }} className="flex size-[4.5rem] items-center justify-center rounded-full bg-red-600 text-white shadow-lg active:scale-95" aria-label="End call"><PhoneOff className="size-7"/></button> : <><button type="button" disabled={!joined} onClick={() => { const next = !muted; setMuted(next); stream.current?.getAudioTracks().forEach((track) => { track.enabled = !next; }); }} className={"flex size-[4.25rem] flex-col items-center justify-center gap-1 rounded-full " + (muted ? "bg-white text-slate-950" : "bg-slate-700 text-white") + " disabled:opacity-40"} aria-label={muted ? "Unmute microphone" : "Mute microphone"}>{muted ? <MicOff className="size-6"/> : <Mic className="size-6"/>}<span className="text-[10px] font-semibold">{muted ? "Muted" : "Mute"}</span></button><button type="button" onClick={() => setSpeakerEnabled((value) => !value)} className={"flex size-[4.25rem] flex-col items-center justify-center gap-1 rounded-full " + (speakerEnabled ? "bg-slate-700 text-white" : "bg-white text-slate-950")} aria-label={speakerEnabled ? "Speaker on" : "Speaker off"}>{speakerEnabled ? <Volume2 className="size-6"/> : <VolumeX className="size-6"/>}<span className="text-[10px] font-semibold">Speaker</span></button><button type="button" onClick={() => { leave(); onEnd?.(); }} className="flex size-[4.5rem] items-center justify-center rounded-full bg-red-600 text-white shadow-lg active:scale-95" aria-label="End call"><PhoneOff className="size-7"/></button></>}
          </div>
          {error ? <div className="mt-4 text-center"><p role="alert" className="text-xs text-red-300">{error}</p><button type="button" onClick={() => { autoJoinAttempted.current = ""; void join(); }} disabled={connecting} className="mt-2 rounded-full bg-white/15 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">Retry connection</button></div> : null}
        </div>
        {Object.entries(remoteStreams).map(([peerId, remote]) => <RemoteCallAudio key={peerId} stream={remote} speakerEnabled={speakerEnabled} />)}
      </div>
    );
  }
  return (
    <div className={`rounded-2xl border-4 p-1 ${callConnected ? "border-blue-600" : "border-red-600"}`}>
    <Card>
      <h2 className="font-display text-3xl text-navy">{requestId ? `Private ${id === "staff" ? "management" : "Customer Care"} ${mediaMode} call` : `Clinic ${mediaMode} call`}</h2>
      {requestId ? <p className={`mt-2 text-sm font-bold ${callConnected ? "text-blue-700" : "text-red-600"}`}>{callConnected ? "CONNECTED · BLUE" : "NETWORK WAITING / POOR CONNECTION · RED"} · Call time {String(Math.floor(elapsed / 3600)).padStart(2,"0")}:{String(Math.floor(elapsed % 3600 / 60)).padStart(2,"0")}:{String(elapsed % 60).padStart(2,"0")}</p> : null}
      <p className="mt-1 text-sm text-muted">{requestId ? "A private internet call. Audio and video travel directly between devices when the networks allow it; secure signalling only coordinates the connection." : "Join the Mathematics Clinic peer-to-peer calling room. Allow microphone and, for video, camera access."}</p>
      {!joined && !requestId ? <div className="mt-3 flex gap-2"><Btn tone={mediaMode === "audio" ? "clinic" : "ghost"} onClick={() => setMediaMode("audio")}><Mic className="mr-1 inline size-4"/>Audio</Btn><Btn tone={mediaMode === "video" ? "clinic" : "ghost"} onClick={() => setMediaMode("video")}><Video className="mr-1 inline size-4"/>Video</Btn></div> : null}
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
            {requestId && id !== "staff" ? <Btn tone="ghost" disabled={recording} onClick={startRecording}><span className="inline-flex items-center gap-2"><Circle className="size-4 text-miss" />Record</span></Btn> : null}
            {recording ? <Btn tone="miss" onClick={stopRecording}><span className="inline-flex items-center gap-2"><Circle className="size-4" />Stop recording · {recordSeconds}s</span></Btn> : null}
            <Btn tone="miss" onClick={() => { leave(); onEnd?.(); }}><span className="inline-flex items-center gap-2"><PhoneOff className="size-4" />End call</span></Btn>
          </>
        )}
      </div>
      {requestId && id !== "staff" && joined ? <p className="mt-2 text-xs text-muted">Recording rate: {me?.role === "student" ? "1 coin per second for students" : "Free for Customer Care staff"}. Student coin deduction is not activated until secure wallet billing is connected.</p> : null}
      {recording ? <p className="mt-2 text-xs font-semibold text-miss">Recording · {recordSeconds} seconds</p> : null}
      {recordedUrl ? <a className="mt-2 inline-flex items-center gap-2 text-sm font-semibold text-clinic underline" href={recordedUrl} download={`mathematics-clinic-call-${Date.now()}.webm`}><Download className="size-4" />Download call recording</a> : null}
      {requestId && id !== "staff" ? <p className="mt-2 text-xs text-muted">Recording is optional. Obtain the other participant's consent before recording.</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm text-miss">{error}</p> : null}
      {joined ? <div className="mt-4 rounded-2xl bg-mist p-3">
        <p className="text-sm font-semibold">{peers.length + 1} participant{peers.length === 0 ? "" : "s"} in this call</p>
        <p className="mt-1 text-xs text-muted">Connected · {String(Math.floor(elapsed / 3600)).padStart(2,"0")}:{String(Math.floor(elapsed % 3600 / 60)).padStart(2,"0")}:{String(elapsed % 60).padStart(2,"0")} · {muted ? "Microphone muted" : "Microphone on"}</p>
        {mediaMode === "video" && stream.current ? <video autoPlay muted playsInline ref={(node) => { if (node && stream.current) node.srcObject = stream.current; }} className="mt-3 aspect-video w-full rounded-xl bg-black object-cover"/> : null}
        {peers.map((peer) => <div key={peer.id} className="mt-2 flex items-center justify-between text-sm">
          <span>{peer.name}</span>
          <span className="text-xs text-muted">{peer.connectionState === "connected" ? "Connected" : peer.connectionState}</span>
        </div>)}
        {Object.entries(remoteStreams).map(([id, remote]) => mediaMode === "video" ? <RemoteCallVideo key={id} stream={remote} label={peers.find((peer) => peer.id === id)?.name || "Participant"}/> : <RemoteCallAudio key={id} stream={remote} />)}
        {peers.length === 0 ? <p className="mt-2 text-xs text-muted">Waiting for another participant to join…</p> : null}
      </div> : null}
    </Card>
    </div>
  );
}

function RemoteCallVideo({ stream, label }: { stream: MediaStream; label: string }) {
  const video = useRef<HTMLVideoElement | null>(null);
  useEffect(() => { if (video.current) { video.current.srcObject = stream; void video.current.play().catch(() => undefined); } }, [stream]);
  return <div className="mt-3 overflow-hidden rounded-xl bg-black"><video ref={video} autoPlay playsInline className="aspect-video w-full object-cover"/><p className="bg-slate-900 px-3 py-2 text-xs font-semibold text-white">{label}</p></div>;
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
  const me = useClinic((s) => s.me());
  const [careStaff, setCareStaff] = useState(false);
  const [callsEnabled, setCallsEnabled] = useState(false);

  const [incoming, setIncoming] = useState<Array<{ id: string; callerUserId: string; status: string; createdAt: string; mediaMode: "audio" | "video" }>>([]);
  const [callHistory, setCallHistory] = useState<Array<{id:string;callerUserId:string;status:string;createdAt:string;answeredAt?:string|null;endedAt?:string|null;answeredByUserId?:string|null}>>([]);
  const [activeCall, setActiveCall] = useState<{ id: string; status: string; mediaMode: "audio" | "video"; answeredAt?: string } | null>(null);
  const [callMinimized, setCallMinimized] = useState(false);
  const minimizeCall = useCallback(() => setCallMinimized(true), []);
  const restoreCall = useCallback(() => setCallMinimized(false), []);
  const [callContacts, setCallContacts] = useState<ClinicDirectoryContact[]>([]);
  const [callContactSearch, setCallContactSearch] = useState("");
  const [showCallDirectory, setShowCallDirectory] = useState(false);
  const [callWaitingVideo, setCallWaitingVideo] = useState<{id:string;title:string;youtube_video_id:string} | null>(null);
  const [busy, setBusy] = useState(false);
  const [clearingHistory, setClearingHistory] = useState(false);
  const [silenced, setSilenced] = useState(false);
  const ringAudio = useRef<HTMLAudioElement | null>(null);
  const [error, setError] = useState("");
  const [requestMessage, setRequestMessage] = useState("");
  const [requestVoiceClip, setRequestVoiceClip] = useState<{data:string;seconds:number}|null>(null);
  const [requests, setRequests] = useState<Array<{id:string;topic:string;message:string;staff_response:string;status:string;created_at:string;user_id?:string;voice_path?:string|null;voice_seconds?:number|null;staff_voice_path?:string|null;staff_voice_seconds?:number|null;voice_url?:string;staff_voice_url?:string;staff_read_at?:string|null;requester_read_at?:string|null;staff_response_at?:string|null}>>([]);
  const [requestBusy, setRequestBusy] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string,string>>({});
  const [replyVoiceDrafts, setReplyVoiceDrafts] = useState<Record<string,{data:string;seconds:number}>>({});
  const [counselingVideos, setCounselingVideos] = useState<Array<{id:string;topic_key:string;title:string;youtube_video_id:string;thumbnail_url:string|null}>>([]);
  const [counselingCategories, setCounselingCategories] = useState<Array<{category_key:string;label:string;sort_order:number}>>([]);
  const [selectedCounselingTopic, setSelectedCounselingTopic] = useState("");
  const lastRing = useRef("");
  const careVoiceUrls = useRef<Map<string, string>>(new Map());
  const [careBroadcast, setCareBroadcast] = useState<ClinicLiveBroadcast | null>(null);

  useEffect(() => {
    let active = true;
    const specificAudience = me && ["student", "parent", "teacher"].includes(me.role) ? me.role as ClinicLiveAudience : null;
    const refresh = async () => {
      const [all, specific] = await Promise.all([
        loadClinicLiveBroadcast("all"),
        specificAudience ? loadClinicLiveBroadcast(specificAudience) : Promise.resolve(null),
      ]);
      if (active) setCareBroadcast(specific && (specific.youtube_video_id || specific.scheduled_at || specific.is_live) ? specific : all ?? specific);
    };
    void refresh().catch(() => undefined);
    const stop = watchClinicLiveBroadcast((value) => {
      if (active && (value.audience === "all" || value.audience === specificAudience)) void refresh().catch(() => undefined);
    });
    return () => { active = false; stop(); };
  }, [me?.role]);

  const refreshCounselingRequests = useCallback(async () => {
    const client = supabase;
    if (!client) return;
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) return;
    let query = client.from("mc_counseling_requests")
      .select("id,user_id,topic,message,staff_response,status,created_at,voice_path,voice_seconds,staff_voice_path,staff_voice_seconds")
      .order("created_at", { ascending: false }).limit(50);
    if (!careStaff) query = query.eq("user_id", auth.user.id);
    const { data, error } = await query;
    if (error) throw error;
    const rows = (data ?? []) as typeof requests;
    // Do not fetch received voice notes automatically. Users choose when to load or back them up.
    setRequests(rows);
    await client.rpc("mc_mark_care_messages_read");
    window.dispatchEvent(new Event("mc-care-unread-updated"));
  }, [careStaff]);

  const loadCounselingVoice = async (requestId: string, path: string, field: "voice_url" | "staff_voice_url") => {
    try {
      let url = careVoiceUrls.current.get(path);
      if (!url) {
        if (path.includes("/drive:")) url = await loadClinicChatVoice(requestId, path);
        else {
          const signed = await supabase?.storage.from("mc-chat-voice").createSignedUrl(path, 3600);
          if (!signed?.data?.signedUrl) throw new Error("The voice note could not be loaded.");
          url = signed.data.signedUrl;
        }
        careVoiceUrls.current.set(path, url);
      }
      setRequests((current) => current.map((item) => item.id === requestId ? { ...item, [field]: url } : item));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The voice note could not be loaded.");
    }
  };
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
      const client = supabase;
      if (!client || !me || !["student","parent","teacher"].includes(me.role)) return;
      const { data: categoryRows, error: categoryError } = await client.from("mc_counseling_categories")
        .select("category_key,label,sort_order").eq("audience_role", me.role).eq("active", true).order("sort_order");
      if (categoryError) throw categoryError;
      if (active) setCounselingCategories((categoryRows ?? []) as Array<{category_key:string;label:string;sort_order:number}>);
      const { data: links, error: linkError } = await client.from("mc_counseling_video_topics")
        .select("video_id,topic_key,audience_role").in("audience_role", [me.role, "all"]);
      if (linkError) throw linkError;
      const ids = [...new Set((links ?? []).map((row: {video_id:string}) => row.video_id))];
      if (!ids.length) { if (active) setCounselingVideos([]); return; }
      const { data: videos, error: videoError } = await client.from("mc_lesson_videos")
        .select("id,title,youtube_video_id,thumbnail_url,is_published").in("id", ids).eq("is_published", true);
      if (videoError) throw videoError;
      const allowed = new Set((videos ?? []).map((video: {id:string}) => video.id));
      const rows = (links ?? []).filter((row: {video_id:string;audience_role:string}) => allowed.has(row.video_id) && (row.audience_role === "all" || row.audience_role === me.role)).flatMap((row: {video_id:string;topic_key:string;audience_role:string}) => {
        const video = (videos ?? []).find((item: {id:string}) => item.id === row.video_id);
        return video ? [{ id: video.id, topic_key: row.topic_key, title: video.title, youtube_video_id: video.youtube_video_id, thumbnail_url: video.thumbnail_url }] : [];
      });
      if (active) setCounselingVideos(rows);
    })().catch((e) => { if (active) setError(e.message || "Counselling videos could not be loaded."); });
    return () => { active = false; };
  }, [me?.role]);

  const sendCounselingMessage = async () => {
    const message = requestMessage.trim();
    if (message.length < 5 && !requestVoiceClip) { setError("Write a message or record a voice note."); return; }
    if (!supabase) { setError("Secure database connection unavailable."); return; }
    setRequestBusy(true); setError("");
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Please sign in again.");
      const requestId = crypto.randomUUID();
      const { error } = await supabase.from("mc_counseling_requests").insert({
        id: requestId, user_id: auth.user.id, topic: "Student support", message, preferred_time: "",
      });
      if (error) throw error;
      if (requestVoiceClip) {
        const blob = await (await fetch(requestVoiceClip.data)).blob();
        const saved = await uploadClinicChatVoice(blob);
        const path = requestId + "/" + auth.user.id + "/drive:" + saved.drive_file_id;
        const update = await supabase.rpc("mc_set_care_request_voice", {p_request_id:requestId,p_voice_path:path,p_voice_seconds:requestVoiceClip.seconds});
        if (update.error) { await deleteClinicChatVoice(path).catch(() => undefined); throw update.error; }
      }
      setRequestMessage("");
      setRequestVoiceClip(null);
      await refreshCounselingRequests();
    } catch (e) { setError(e instanceof Error ? e.message : "Your message could not be sent."); }
    finally { setRequestBusy(false); }
  };

  const replyToCounselingRequest = async (id: string) => {
    const staff_response = (replyDrafts[id] ?? "").trim();
    const voiceDraft = replyVoiceDrafts[id];
    if (!staff_response && !voiceDraft) return;
    if (!supabase) return;
    setRequestBusy(true); setError("");
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Please sign in again.");
      let staff_voice_path: string | null = null;
      if (voiceDraft) {
        const blob = await (await fetch(voiceDraft.data)).blob();
        const saved = await uploadClinicChatVoice(blob);
        staff_voice_path = id + "/" + auth.user.id + "/drive:" + saved.drive_file_id;
      }
      const { error } = await supabase.from("mc_counseling_requests").update({
        staff_response, ...(staff_voice_path ? {staff_voice_path,staff_voice_seconds:voiceDraft?.seconds} : {}),
        responded_by: auth.user.id, updated_at: new Date().toISOString(), status: "scheduled",
      }).eq("id", id);
      if (error) throw error;
      setReplyDrafts((current) => ({ ...current, [id]: "" }));
      setReplyVoiceDrafts((current) => { const next={...current}; delete next[id]; return next; });
      await refreshCounselingRequests();
    } catch (e) { setError(e instanceof Error ? e.message : "The response could not be saved."); }
    finally { setRequestBusy(false); }
  };
  const act = async (op: "dial" | "answer" | "decline" | "end", id?: string, mediaMode?: "audio" | "video", calleeUserId?: string) => {
    setBusy(true); setError("");
    try {
      if (!supabase) throw new Error("Please sign in again.");
      const { data, error: invokeError } = await supabase.functions.invoke("care-live", {
        body: { op, ...(id ? { id } : {}), ...(op === "dial" ? { media_mode: mediaMode ?? "audio", ...(calleeUserId ? { callee_user_id: calleeUserId } : {}) } : {}) },
      });
      if (invokeError) throw new Error(invokeError.message || "Call action failed");
      const result = data as { id?: string; status?: string; mediaMode?: "audio" | "video"; error?: string };
      if (result.error) throw new Error(result.error);
      if (op === "dial" && result.id) { setActiveCall({ id: result.id, status: "ringing", mediaMode: result.mediaMode ?? mediaMode ?? "audio" }); setShowCallDirectory(false); }
      if (op === "answer" && id) setActiveCall((current) => ({ id, status: "answered", mediaMode: current?.mediaMode ?? mediaMode ?? "audio", answeredAt: new Date().toISOString() }));
      if (op === "end" || op === "decline") setActiveCall(null);
    } catch (e) { setError(e instanceof Error ? e.message : "Customer Care call failed"); }
    finally { setBusy(false); }
  };

  const clearCallHistory = async () => {
    if (!supabase || clearingHistory) return;
    setClearingHistory(true); setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("care-live", { body: { op: "clear_history" } });
      if (invokeError) throw new Error(invokeError.message || "Call history could not be cleared");
      if (data?.error) throw new Error(data.error);
      setCallHistory([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Call history could not be cleared");
    } finally {
      setClearingHistory(false);
    }
  };

  useEffect(() => {
    let stopped = false;
    const poll = async () => {
      try {
        if (!supabase) return;
        const { data: responseData, error: invokeError } = await supabase.functions.invoke("care-live", { method: "GET" });
        if (invokeError || !responseData) return;
        const data = responseData as { staff?: boolean; callsEnabled?: boolean; calls?: Array<{ id: string; callerUserId: string; status: string; createdAt: string; mediaMode: "audio" | "video"; answeredAt?: string }>; history?: Array<{id:string;callerUserId:string;status:string;createdAt:string;answeredAt?:string|null;endedAt?:string|null;answeredByUserId?:string|null}>; call?: { id: string; status: string; mediaMode?: "audio" | "video"; answeredAt?: string } | null };
        if (stopped) return;
        setCareStaff(Boolean(data.staff));
        setCallsEnabled(Boolean(data.callsEnabled));
        setCallHistory(data.history ?? []);
        if (data.staff) {
          const calls = data.calls ?? []; setIncoming(calls);
          const ringing = calls.find((c) => c.status === "ringing");
          if (ringing && lastRing.current !== ringing.id) {
            lastRing.current = ringing.id;
            if (!silenced && "Notification" in window && Notification.permission === "granted") new Notification("Incoming Mathematics Clinic call", { body: `Account ${ringing.callerUserId} is calling.` });
            if (!silenced && navigator.vibrate) navigator.vibrate([500, 250, 500, 250, 800]);
          }
          const answered = calls.find((c) => c.status === "answered");
          if (answered && !activeCall) setActiveCall({ id: answered.id, status: "answered", mediaMode: answered.mediaMode ?? "audio", answeredAt: answered.answeredAt });
          const ownCall = data.call ?? null;
          setActiveCall((current) => {
            if (!ownCall) {
              const stillActive = current && calls.find((item) => item.id === current.id && (item.status === "ringing" || item.status === "answered"));
              const incomingCall = calls.find((item) => item.status === "ringing") ?? calls.find((item) => item.status === "answered");
              const selected = stillActive || incomingCall;
              return selected ? { id: selected.id, status: selected.status, mediaMode: selected.mediaMode ?? current?.mediaMode ?? "audio", answeredAt: selected.answeredAt ?? current?.answeredAt } : null;
            }
            return { id: ownCall.id, status: ownCall.status, mediaMode: ownCall.mediaMode ?? current?.mediaMode ?? "audio", answeredAt: ownCall.answeredAt ?? current?.answeredAt };
          });
        } else {
          const calls = data.calls ?? [];
          setIncoming(calls);
          const answered = calls.find((item) => item.status === "answered");
          if (answered && !activeCall) setActiveCall({ id: answered.id, status: "answered", mediaMode: answered.mediaMode ?? "audio" });
          const call = data.call ?? null;
          setActiveCall((current) => {
            if (!call) return current && calls.some((item) => item.id === current.id) ? current : null;
            return current?.id === call.id ? { id: call.id, status: call.status, mediaMode: call.mediaMode ?? current.mediaMode, answeredAt: call.answeredAt ?? current.answeredAt } : { id: call.id, status: call.status, mediaMode: call.mediaMode ?? "audio", answeredAt: call.answeredAt };
          });
        }
      } catch { /* retry on next poll */ }
    };
    void poll(); const timer = window.setInterval(() => void poll(), 2000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [silenced, activeCall]);

  useEffect(() => {
    let active = true;
    if (!careStaff || !callsEnabled) { setCallContacts([]); return () => { active = false; }; }
    void getClinicDirectory().then((result) => {
      if (!active) return;
      if (!result.ok) { setError(result.error); return; }
      setCallContacts(result.contacts.filter((contact) => Boolean(contact.can_call && contact.user_id && ["student", "teacher", "parent"].includes(String(contact.role).toLowerCase()))));
    }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Customer accounts could not be loaded."); });
    return () => { active = false; };
  }, [careStaff, callsEnabled]);

  useEffect(() => {
    if (!activeCall) { setCallWaitingVideo(null); return; }
    if (activeCall.status !== "ringing" || careStaff || !me?.id || !counselingVideos.length) { setCallWaitingVideo(null); return; }
    const watchedPrefix = "mc-counselling-call-watched:" + me.id + ":";
    const next = counselingVideos.find((item) => localStorage.getItem(watchedPrefix + item.id) !== "1") ?? counselingVideos[0];
    if (next) {
      setCallWaitingVideo({ id: next.id, title: next.title, youtube_video_id: next.youtube_video_id });
    }
  }, [activeCall?.id, activeCall?.status, careStaff, counselingVideos, me?.id]);

  useEffect(() => {
    if (!activeCall || !callWaitingVideo || !me?.id) return;
    const watchedKey = "mc-counselling-call-watched:" + me.id + ":" + callWaitingVideo.id;
    const timer = window.setTimeout(() => localStorage.setItem(watchedKey, "1"), 30_000);
    return () => window.clearTimeout(timer);
  }, [activeCall?.id, callWaitingVideo?.id, me?.id]);

  const activeCallerId = activeCall ? incoming.find((call) => call.id === activeCall.id)?.callerUserId : undefined;
  const activeCaller = callContacts.find((contact) => contact.user_id === activeCallerId);
  const ringingCalls = incoming.filter((call) => call.status === "ringing");
  const answeredCalls = incoming.filter((call) => call.status === "answered");
  useEffect(() => {
    const ringtone = new Audio();
    ringtone.preload = "auto";
    ringtone.loop = true;
    ringAudio.current = ringtone;
    // Unlock audio during the next real user gesture so mobile browsers can
    // play the incoming ring/ringback when a call arrives asynchronously.
    const unlock = () => {
      const audio = ringAudio.current;
      if (!audio) return;
      audio.muted = true;
      void audio.play().then(() => {
        audio.pause();
        audio.currentTime = 0;
        audio.muted = false;
      }).catch(() => { audio.muted = false; });
    };
    window.addEventListener("pointerdown", unlock, { once: true, capture: true });
    window.addEventListener("keydown", unlock, { once: true, capture: true });
    return () => {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
      ringtone.pause();
      ringtone.currentTime = 0;
      if (ringAudio.current === ringtone) ringAudio.current = null;
    };
  }, []);
  useEffect(() => {
    const ringtone = ringAudio.current;
    if (!ringtone) return;
    if (activeCall?.status === "ringing" && !silenced) {
      // Use both audio tracks already stored in the Clinic backend. Both
      // ends choose the same track for this call; the next call alternates.
      const trackA = "https://mqykebttvxfwrtcyfpdf.supabase.co/storage/v1/object/public/mc-multiplication-music/multiplication-a.mp4";
      const trackB = "https://mqykebttvxfwrtcyfpdf.supabase.co/storage/v1/object/public/mc-multiplication-music/multiplication-b.mp4";
      const callNumber = Number.parseInt(activeCall.id.replace(/-/g, "").slice(-1), 16) || 0;
      ringtone.src = callNumber % 2 === 0 ? trackA : trackB;
      ringtone.loop = true;
      ringtone.load();
      void ringtone.play().catch(() => {
        // The next user gesture unlocks audio on browsers that block autoplay.
      });
    } else {
      ringtone.pause();
      ringtone.currentTime = 0;
    }
    return () => {
      ringtone.pause();
      ringtone.currentTime = 0;
    };
  }, [activeCall?.id, activeCall?.status, silenced]);
  return (
    <div className="space-y-4">
      {careStaff ? <>
        <div className="flex items-center justify-between gap-3"><h2 className="font-display text-3xl text-navy">Customer Care</h2><Btn tone="clinic" onClick={() => setShowCallDirectory((value) => !value)}><Phone className="mr-1 inline size-4"/>Call customer</Btn></div>
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold">Incoming calls</h3><p className="mt-1 text-xs text-muted">The same Mathematics Clinic ringtone plays automatically for incoming calls and caller ringback.</p></div><Btn tone="ghost" onClick={() => setSilenced((value) => !value)}>{silenced ? "Unmute ringtone" : "Silence ringtone"}</Btn></div>
          {ringingCalls.length === 0 ? <p className="mt-3 rounded-xl bg-mist p-3 text-sm text-muted">No incoming calls right now.</p> : ringingCalls.slice(0, 1).map((call) => <div key={call.id} className="mt-3 rounded-2xl border border-line p-4"><p className="font-semibold">Incoming call · {callContacts.find((contact) => contact.user_id === call.callerUserId)?.full_name || "Caller"}</p><p className="mt-1 text-xs text-muted">Ringing since {new Date(call.createdAt).toLocaleTimeString()}</p><div className="mt-3 flex items-center justify-around gap-4"><SwipeCallButton tone="reject" label="Reject call" disabled={busy} action={() => void act("decline", call.id)}/><SwipeCallButton tone="answer" label="Answer call" disabled={busy} action={() => void act("answer", call.id, "audio")}/></div></div>)}
          {answeredCalls.slice(0, 1).map((call) => <div key={call.id} className="mt-3 rounded-xl bg-mist p-3"><p className="text-sm font-semibold">Connected call · {callContacts.find((contact) => contact.user_id === call.callerUserId)?.full_name || "Caller"}</p><Btn className="mt-2" onClick={() => setActiveCall({ id: call.id, status: "answered", mediaMode: "audio" })}>Open call</Btn></div>)}
          <div className="mt-4 border-t border-line pt-3"><div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Call history</h3><Btn tone="ghost" disabled={clearingHistory||callHistory.length===0} onClick={()=>void clearCallHistory()}>{clearingHistory?"Clearing…":"Clear call history"}</Btn></div>{callHistory.length===0 ? <p className="mt-2 text-sm text-muted">No previous calls yet.</p> : <div className="mt-2 max-h-[38vh] space-y-2 overflow-y-auto overscroll-contain pr-1">{callHistory.map((call)=>{const missed=!call.answeredAt&&call.status!=="ringing";const callerName=callContacts.find((contact)=>contact.user_id===call.callerUserId)?.full_name||"Caller";return <div key={call.id} className="rounded-xl border border-line p-3"><div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">{callerName}</p><div className="flex shrink-0 items-center gap-2"><span className={"text-xs font-semibold "+(missed?"text-miss":"text-emerald-600")}>{missed?"Missed":call.status==="ringing"?"Ringing":call.status==="ended"?"Completed":call.status}</span><Phone aria-label="Customer Care call" className="size-5 text-clinic-blue"/></div></div><p className="mt-1 text-xs text-muted">{new Date(call.createdAt).toLocaleDateString()} · Placed {new Date(call.createdAt).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",hour12:true})}</p><p className="mt-1 text-xs text-muted">Duration: {call.answeredAt&&call.endedAt?(()=>{const seconds=Math.max(0,Math.floor((new Date(call.endedAt).getTime()-new Date(call.answeredAt).getTime())/1000));return seconds>=3600?Math.floor(seconds/3600)+"h "+Math.floor(seconds%3600/60)+"m":seconds>=60?Math.floor(seconds/60)+"m "+seconds%60+"s":seconds+"s";})():call.status==="answered"?"In progress":"Not connected"}</p>{missed ? <button type="button" disabled={busy} onClick={() => void act("dial", undefined, "audio", call.callerUserId)} aria-label={"Call back " + callerName} title="Call back" className="mt-2 inline-flex size-10 items-center justify-center rounded-full bg-emerald-600 text-white disabled:opacity-50"><Phone className="size-5"/></button> : null}</div>})}</div>}</div>
        </Card>
        {showCallDirectory ? <Card><div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Call a customer</h3><Btn tone="ghost" onClick={() => setShowCallDirectory(false)}>Close</Btn></div>
          <Field value={callContactSearch} onChange={(event) => setCallContactSearch(event.target.value)} placeholder="Search customer name or Clinic ID" aria-label="Search customers to call"/>
          <div className="mt-2 max-h-64 space-y-2 overflow-y-auto">{callContacts.filter((contact) => (contact.full_name + " " + contact.clinic_id + " " + contact.role).toLowerCase().includes(callContactSearch.trim().toLowerCase())).map((contact) => <div key={contact.user_id} className="flex items-center justify-between gap-2 rounded-xl border border-line p-3"><div className="min-w-0"><p className="truncate text-sm font-semibold">{contact.full_name}</p><p className="text-xs text-muted">{contact.clinic_id} · {contact.role}</p></div><Btn disabled={busy || Boolean(activeCall)} onClick={() => void act("dial", undefined, "audio", contact.user_id ?? undefined)}><Phone className="mr-1 inline size-4"/>Call</Btn></div>)}
            {callContacts.length === 0 ? <p className="text-sm text-muted">No callable customer accounts are available right now.</p> : null}</div>
        </Card> : null}
        {activeCall?.status === "ringing" ? <Card><p className="font-semibold">Calling customer…</p><p className="mt-1 text-sm text-muted">Waiting for the customer to answer.</p><Btn className="mt-3" tone="miss" disabled={busy} onClick={() => void act("end", activeCall.id)}>Cancel call</Btn></Card> : null}
      </> : <>
        <h2 className="font-display text-3xl text-navy">Customer Care</h2>
        <div className="flex items-center justify-center"><Btn className="w-full" tone="clinic" disabled={busy || Boolean(activeCall)} onClick={() => void act("dial", undefined, "audio")}><Phone className="mr-2 inline size-5"/>{activeCall ? "Call active" : "Call Customer Care"}</Btn></div>
        <Card><div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Call history</h3><Btn tone="ghost" disabled={clearingHistory||callHistory.length===0} onClick={()=>void clearCallHistory()}>{clearingHistory?"Clearing…":"Clear call history"}</Btn></div>{callHistory.length===0 ? <p className="mt-2 text-sm text-muted">Your previous Customer Care calls will appear here.</p> : <div className="mt-2 space-y-2">{callHistory.map((call)=>{const missed=!call.answeredAt&&call.status!=="ringing";return <div key={call.id} className="rounded-xl border border-line p-3"><div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">Customer Care</p><span className={"text-xs font-semibold "+(missed?"text-miss":"text-emerald-600")}>{missed?"Missed":call.status==="ringing"?"Ringing":call.status==="ended"?"Completed":call.status}</span></div><p className="mt-1 text-xs text-muted">{new Date(call.createdAt).toLocaleDateString()} · {new Date(call.createdAt).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</p><p className="mt-1 text-xs text-muted">Duration: {call.answeredAt&&call.endedAt?(()=>{const seconds=Math.max(0,Math.floor((new Date(call.endedAt).getTime()-new Date(call.answeredAt).getTime())/1000));return seconds>=3600?Math.floor(seconds/3600)+"h "+Math.floor(seconds%3600/60)+"m":seconds>=60?Math.floor(seconds/60)+"m "+seconds%60+"s":seconds+"s";})():call.status==="answered"?"In progress":"Not connected"}</p></div>})}</div>}</Card>
      </>}
      {activeCall ? <CallScreen id={careStaff ? "staff" : "care"} requestId={activeCall.id} autoJoin={activeCall.status === "answered"} initialMode="audio" startedAt={activeCall.answeredAt} waiting={activeCall.status === "ringing"} waitingVideo={careStaff ? null : callWaitingVideo} counterpartName={activeCaller?.full_name || "Customer"} counterpartPhotoUrl={activeCaller?.profile_photo_url || null} minimized={callMinimized} onMinimize={minimizeCall} onRestore={restoreCall} onAnswer={() => void act("answer", activeCall.id, "audio")} onDecline={() => void act("decline", activeCall.id)} onEnd={() => { setCallMinimized(false); void act("end", activeCall.id); }} /> : null}
      {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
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
      <Card>
        <h3 className="font-semibold">Support Mathematics Clinic</h3>
        <p className="mt-2 text-sm text-muted">
          Mathematics Clinic is committed to making quality mathematics learning, practice and competition accessible to everyone. We believe that every learner deserves the opportunity to improve, participate and excel. Your voluntary support can help us sustain this vision and create more opportunities for young people.
        </p>
        <div className="mt-4 rounded-2xl border-2 border-clinic/30 bg-mist p-4">
          <p className="text-sm font-extrabold text-navy">Sponsor academic competition prizes</p>
          <p className="mt-2 text-sm text-muted">
            Our competitions are intentionally free to enter so that no learner is excluded because of money. However, we have identified a gap: academic competition winners often receive little or no prize support, while winners in music, dance and other creative or physical arts are more commonly celebrated with prizes and sponsorship. Academic excellence deserves that same encouragement.
          </p>
          <p className="mt-2 text-sm text-muted">
            We kindly invite individuals, organisations and businesses to sponsor prizes for Mathematics Clinic competition winners. Your contribution can recognise hard work, motivate learners and help make academic achievement visible and valued.
          </p>
          <p className="mt-3 rounded-xl bg-card p-3 text-sm font-bold text-ink">
            Important: If your support is intended for competition prizes, please clearly state <span className="text-clinic">“FOR COMPETITION PRIZES”</span> when contacting us or making your contribution. This helps us identify and reserve your support for that purpose.
          </p>
          <p className="mt-2 text-xs text-muted">Competition participation will remain free. Sponsorship is voluntary and is intended to support prizes for winners, not to create an entry fee for learners.</p>
        </div>
        <div className="mt-4 rounded-2xl border border-line bg-mist p-3">
          <p className="text-sm font-semibold">General support and enquiries</p>
          <p className="mt-1 text-sm text-muted">You may also support the wider Mathematics Clinic vision. To discuss sponsorship, prize support or other ways to help, contact:</p>
          <a className="mt-2 inline-block break-all text-sm font-semibold text-clinic underline" href="mailto:mathematicsclinic88@gmail.com">mathematicsclinic88@gmail.com</a>
        </div>
      </Card>
    </div>
  );
}

const HOW_TO_ARTICLES = [
  { title:"Getting started and signing in", body:"Open Mathematics Clinic using the link or installed app supplied by the Clinic. Allow the app to finish loading. Sign in using the method enabled for your account, such as phone number and Clinic PIN or Google sign-in when enabled. New users should choose registration and complete every required field accurately. Follow the verification instructions. If sign-in fails, do not create another account to get around the problem; contact Customer Care so the existing account can be checked." },
  { title:"Profile, Clinic ID and account security", body:"Open Profile to view your unique Clinic ID and personal details. Your Clinic ID helps the Clinic identify the correct account. Use Personal Information to update fields that can be edited. Use Profile Picture to change your picture. To change your Clinic PIN, enter the current four-digit PIN, enter a new PIN and confirm it. Add and verify a recovery email when prompted. Never share your PIN, password or one-time verification code." },
  { title:"Home: Student Home, Parent and Teacher", body:"Home is the starting page. Student accounts have Student Home, Parent and Teacher sections. Student Home contains the learner's dashboard. Parent is intended for parent-related information and tasks; Teacher is intended for teacher-related information and tasks. What appears depends on approved account relationships and role permissions. Parents and teachers should use the official linking process and verify the learner's Clinic ID." },
  { title:"Lessons and learning materials", body:"Open Lessons, select the appropriate academic level, then choose a topic and subtopic. Where provided, a lesson may contain an introduction, video, audio explanation, classwork and Try this activity. Study the explanation before attempting the activity. Some videos require internet access and may not be available offline. Use the back control to return to the previous lesson." },
  { title:"Practice and difficult questions", body:"Open a practice activity, read each mathematics question carefully and choose the requested answer. Review feedback and explanations to understand mistakes. Use Submit Difficult Assignment when you cannot solve a question. Describe the question clearly and include working or context where requested. Submission does not guarantee an instant response." },
  { title:"Competition and Arena", body:"Open Competition to view available rounds, rules and standings. Check eligibility, connection and battery before joining. During a timed round, remain in the competition screen. Some formats may record app-background events and apply focus rules. Android itself can still open Home or another app; do not switch apps while competing. Expired questions may not be reopened." },
  { title:"Time, Task and Target (TTT)", body:"TTT means Time, Task and Target. Use it to plan an activity, the hour or day it should happen and the target you intend to complete. Select a day and hour, choose an activity, add a subject or target where available and save. Review your timetable and mark tasks Done or Not done when asked. Offline changes may wait on the phone until internet access returns. Hourly phone alarms depend on Android notification and exact-alarm permissions and device support." },
  { title:"Tasks and assignments", body:"Open Tasks to read work assigned to your account. Check instructions, due dates and attached material. Complete the work and use the submission control. Check that written answers and uploaded files are readable. Parents and teachers may have additional views according to their roles and approved relationships." },
  { title:"Progress Report and Leaderboard", body:"Progress Report helps you review recorded learning activity and identify topics that need more practice. Some records appear only after offline activity synchronises. Leaderboard displays rankings available to your account; positions may change as new valid results arrive. Use both tools to guide learning, not merely to chase a position." },
  { title:"Formula Library", body:"Open Formula and search by formula name, topic or related words. Browse General, Most important and Pinned sections where available. Tap a formula name to open its expression and explanation. Pin a formula to keep it in your quick-reference list, or unpin it when you no longer need it. Important formulas are selected by authorised administrators." },
  { title:"Research — What's your opinion?", body:"Research collects opinions using a title, a question and short answer options. The question creator can edit the question and add, remove or change options. Options are not permanently limited to Yes and No; True/False and other short choices can be used. When a question appears, the app is designed to read its title, question and options aloud. Mute this question stops speech for the current question only. Select the option that best represents your opinion. The app is designed to speak your selected option back. Speech depends on device text-to-speech support and voice settings. Answer respectfully and do not submit unnecessary private information." },
  { title:"Math Room and Associations", body:"Use Math Room for role-appropriate mathematics conversations. Associations provide community spaces depending on whether you are a student, teacher or parent. Communicate respectfully. Never post passwords, PINs, verification codes or another person's private information. Check displayed terms before using any feature that may charge coins." },
  { title:"Counselling", body:"Open Counselling when you need guidance in an area supported by the Clinic. Choose the closest category and explain the issue clearly and respectfully. Counselling is not an emergency service. If someone is in immediate danger, contact a trusted adult or local emergency service." },
  { title:"Notifications", body:"Open Notifications to read alerts and messages sent to your account. If a notification is missing, check Android notification permission, confirm you are signed into the right account and reconnect to the internet so pending records can synchronise." },
  { title:"Advertisements", body:"Advertisements are controlled by administrator approval and audience settings. Students should see adverts only when student visibility is enabled by the Director. Parents and teachers may have advert-related options according to their permissions. Only approved adverts should be shown. Do not submit misleading or unsafe material." },
  { title:"Parent account and child supervision", body:"Use the official Link Parents or family-link process to connect with a child. Confirm identity using the child's Clinic ID and the verification steps shown. The Parent area may show linked children, tasks and learning information, and may provide timetable or practice controls when authorised. Do not complete learning work on the child's behalf. If a relationship is incorrect, use Customer Care." },
  { title:"Teacher account and learner support", body:"Use the teacher account and approved learner-link process. The Teacher area may provide linked learner information, teaching tools, assigned tasks and progress information according to permissions. Access only learners correctly linked to your account. Set clear tasks and review work fairly." },
  { title:"Sub-admin and administrator workspaces", body:"The Director and authorised administrators manage settings, accounts, approved content and operational functions. Sub-admin permissions should be limited to assigned responsibilities. Use only the management pages granted to your account. Never share administrator credentials. Confirm success messages and saved records; a visible control does not prove an external service is connected." },
  { title:"Using Mathematics Clinic offline", body:"After the app has been opened online at least once, its saved app shell and downloaded interface files can open without data. Previously cached screens and information remain available, and the app can start from the saved session while it checks the account when internet returns. TTT changes can be cached and queued for later synchronisation. Streaming video, live meetings, online competitions, chat delivery, account verification and remote submissions require internet access. Reconnect and allow the app to synchronise before assuming other accounts can see your work. Do not clear app storage while unsynchronised work may remain." },
  { title:"Display, navigation and account switching", body:"Use Dark or Day to change the appearance. Move between visible tabs and the More area. A page back control returns to the previous screen; Android Back should also follow app screen history where supported. If account switching is available, select the intended account and complete the PIN or verification step. Confirm the displayed name and Clinic ID. Sign out on a shared device." },
  { title:"Customer Care", body:"Contact Customer Care when normal steps do not solve a problem. Explain what you were doing, what happened, the exact error and approximately when it occurred. Provide your Clinic ID when requested, but never send your PIN, password or one-time code. For child-link or account issues, explain the relationship without exposing secret credentials." },
  { title:"Safety, privacy and responsible use", body:"Use your own account, keep credentials private, respect other learners and staff, and share only material you are allowed to share. Do not bypass role restrictions, competition rules, account verification or content approval. Report suspicious activity through Customer Care. Parents and teachers should protect children's personal information." },
  { title:"Troubleshooting", body:"If sign-in fails, check the enabled sign-in method, phone number, PIN and connection; use official recovery rather than creating a duplicate account. If alarms do not ring, check notification and exact-alarm permissions, volume, Do Not Disturb and battery restrictions. If another account cannot see a timetable update, reconnect and confirm the relationship is approved. If a video fails, check internet and any YouTube prompt. If a tab is missing, it may have been moved, hidden or restricted by an administrator. Record exact errors for Customer Care." },
  { title:"Administrator: App Guide articles and tutorial videos", body:"The requested administration design is one separate App Guide article per feature. Each article should have an editable title, full explanation and optional YouTube tutorial link. Users should first see a simple topic list and tap a topic to read the complete instructions. The planned Add to advert action should place the selected How To item in an advert queue under a short label such as How to compete or How to set TTT. The administrator should then choose the banner or advert placement, preview the result and publish it. The current guide component is being expanded; global article editing, YouTube link management and advert-queue integration must be implemented and tested before being treated as live." },
  { title:"Administrator: arranging navigation tabs", body:"The application includes administrator navigation layout controls for moving registered tabs between the main tab row, More and Hidden, and moving items up or down. The requested final order is How To as the second-to-last main tab and Customer Care as the last main tab. The current registered tab is named Guide, and Customer Care is presently accessed through a support/profile route rather than a dedicated registered main tab. The exact final ordering requires registering How To and Customer Care as navigation destinations and connecting their screens." },
];

const GENERAL_APP_ANNOUNCEMENT = [
  "SEASON'S GREETINGS, FRIENDS AND HIGHLY ESTEEMED PARENTS!",
  "How has the year been? I trust that God has been faithful to us, despite all the noise, challenges and complaints in our nation. I pray that God will continue to bless us abundantly, preserve our families and give us reasons to celebrate.",
  "You are receiving this message because you are someone special to me. More importantly, I consider you one of the intentional parents who genuinely care about the education, discipline and future of their children.",
  "I would like to introduce something very dear to my heart: MATHEMATICS CLINIC.",
  "Over the past months, I have devoted considerable time, energy and personal resources to developing this web application. Yes, the name is intentional and strategic.",
  "A clinic is a place where treatment, healing and sometimes surgery take place. I believe our educational system needs serious attention. Over time, our education system has suffered significant setbacks, and the consequences are visible in the lives of our children. We have gradually shifted attention away from meaningful learning and academic discipline towards things that do not necessarily contribute to the future of our children.",
  "This has been a personal concern of mine for years. Initially, I thought the problem was limited to certain areas. However, as I travelled, interacted with people and gathered information, I discovered that the situation was much more widespread than I had imagined.",
  "I considered speaking with some great minds and influential people in the education sector to understand what could be done. Unfortunately, I was also reminded that sometimes those who have the authority to make things better do not necessarily have the willingness to do so.",
  "I began to ask myself: How can I help the few intentional parents, teachers and students who genuinely want something better, irrespective of the challenges within the system? That question gave birth to MATHEMATICS CLINIC.",
  "WHAT IS MATHEMATICS CLINIC?",
  "Mathematics Clinic is not just an application for students. It is a platform designed to bring students, parents and teachers together to improve learning, build discipline and encourage measurable academic progress.",
  "My vision is to build competent, independent, disciplined and intentional students who are prepared not just for examinations, but for life. The platform draws from my personal teaching experience of over 15 years in Mathematics, Further Mathematics and other science-related subjects.",
  "1. WEEKLY STUDENTS' AND TEACHERS' COMPETITIONS",
  "Students have opportunities to compete every Saturday. The competitions encourage accuracy, speed, confidence and healthy academic rivalry. Students can participate in local, state, interstate and national competitions, and invite friends through the application.",
  "Teachers also have their own competition every Sunday. It gives teachers an opportunity to test their knowledge, challenge themselves, demonstrate their competence and continue improving their professional and teaching abilities. The questions are timed, helping participants develop speed and accuracy as well as correctness.",
  "2. FORMULA LIBRARY AND DAILY PRACTICE QUESTIONS",
  "Students have access to important mathematical formulas that they can study regularly. These formulas can appear through notifications and banners within the application, helping students become increasingly familiar with them.",
  "There is also a dedicated Formula tab, where students can access mathematical formulas and answer questions relating to those formulas. This helps students understand formulas, remember them and, most importantly, know how to apply them when solving mathematical problems. Students can also engage with practice questions frequently. The more consistently students practise, the more confident and competent they become.",
  "3. MULTIPLICATION TABLE TRAINING",
  "Students are encouraged to practise multiplication tables regularly. The system tracks their performance and does not simply move them forward because they have attempted a question. They must demonstrate a reasonable level of mastery, with a target of at least 9 to 10 correct answers out of 12 in a particular series. This helps build a strong mathematical foundation.",
  "4. STUDENT PROGRESS REPORT AND LEADERBOARD",
  "The progress report section allows parents and students to monitor improvement over time, including weekly or monthly progress. The leaderboard shows students' positions within their towns or states during weekly competitions.",
  "Examination results alone do not always tell the full story of a child's academic ability. Mathematics Clinic seeks to give parents a clearer picture of their children's actual performance through regular practice and measurable activities.",
  "5. TIME, TASK AND TARGET (TTT)",
  "Time, Task and Target is designed to help students develop discipline, responsibility and proper time management. For example: 5:00 p.m. — wash the plates; 6:00 p.m. — study Mathematics; 8:00 p.m. — study another subject; 9:00 p.m. — complete assignments.",
  "Parents and teachers linked to a student's account can assign tasks, set targets and adjust the student's timetable. Students can also create their own reading and home-task schedules. The student receives notifications about assigned tasks and can monitor what needs to be completed.",
  "In a future phase, we intend to make this more interactive with voice reminders that can mention the student's name and remind them when a task is due. Parents and teachers will also have reminder features in their respective accounts. The goal is to make discipline a daily habit.",
  "6. PARENT AND TEACHER CONNECTION",
  "Parents can link more than one child to their parent account. Teachers can also link with students where appropriate and assign learning tasks. Parents and teachers can work together to monitor academic activities and help students remain focused.",
  "Parents can submit Mathematics questions that are difficult for their children or even questions they personally find challenging. Teachers registered on Mathematics Clinic can attend to and solve submitted questions, whether the question is for the parent or for the parent's child.",
  "7. ONLINE TUTORIALS FROM THE COMFORT OF YOUR HOME",
  "Mathematics Clinic is designed to provide a platform where students can receive lessons from teachers even when they are in their respective homes. Parents can use the application to book online tutorials for their children.",
  "Teachers can organise tutorials in Mathematics, Further Mathematics, Physics, Chemistry, Biology, Accounting and other relevant subjects. A teacher can organise a public tutorial by selecting a topic and scheduling a lesson, then share the tutorial link with interested students.",
  "There are also private tutorial arrangements for individual students. For private lessons, the parent is involved in the arrangement. Students cannot independently sign themselves up for private lessons. This gives parents a better opportunity to understand and supervise their children's learning arrangements.",
  "8. EDUCATIONAL RESEARCH AND DATA ANALYSIS",
  "Researchers can submit research topics, hypotheses and questionnaires through the research section. The platform can help administer questionnaires to the appropriate audience, whether students, parents or teachers. Questionnaires can be administered in intervals to avoid unnecessarily burdening participants.",
  "Responses can then be presented in tabular form, alongside smart data analysis and presentation tools. The aim is to help us understand the actual experiences, attitudes and challenges of people within our educational system, make better decisions and develop better policies.",
  "9. THREE DIFFERENT ACCOUNT TYPES",
  "Student Account: for students who want to learn, practise, compete and monitor academic progress. Parent Account: for parents who want to monitor their children's activities, assign tasks and remain actively involved in their education. Teacher Account: for teachers who want to improve themselves, organise tutorials, engage students and participate in teachers' competitions.",
  "HOW CAN YOU GET STARTED?",
  "When you receive the application link, open Mathematics Clinic and create an account. Select the appropriate account type: Student, Parent or Teacher. Register using the sign-in and verification method currently enabled in the application, and follow the on-screen instructions to complete your profile.",
  "MY FINAL WORD",
  "Mathematics Clinic is not just about having another application on your phone. It is about building a culture of intentional learning, discipline, accountability and measurable improvement. It is about giving parents better tools to participate in their children's education, giving teachers opportunities to grow and giving students an environment where learning becomes consistent, engaging and competitive.",
  "I do not claim that Mathematics Clinic will solve every problem in our educational system. However, I believe that if we can help a few intentional parents, teachers and students make meaningful improvements, we have already begun something worthwhile.",
  "I sincerely invite you to be part of this journey. Please take time to explore the application. I would also appreciate your feedback, suggestions and support. Together, we can make a difference, one student at a time. Thank you, and God bless you and your family abundantly.",
  "AN IMPORTANT UPDATE ABOUT THE APPLICATION",
  "Although the Mathematics Clinic application is still in production and we are working towards completing the remaining aspects, we do not want academic learning to stop while development continues. That is one of the major reasons we are making the application available now.",
  "We want parents, teachers and students to begin using and testing the application properly while we continue developing it. We also want to begin producing and sharing our Mathematics teaching videos so that students can benefit from learning resources without waiting for the entire development process to be completed.",
  "This group has been created to bring parents, teachers and students together for discussions, questions, feedback and the actual testing of the application. We encourage you to explore it, allow your children to use it, and share your observations. Your feedback will help us identify areas that need attention and make the platform better.",
  "HOW TO INSTALL MATHEMATICS CLINIC ON YOUR PHONE",
  "Open the application using this link: https://mathematics-clinic-app-chatgpt.adeyemiadewale961.workers.dev. On an Android phone, open the link with Google Chrome, touch the three-dot menu at the top-right corner, look for Install and select it, then follow the instructions. The application will appear on your phone like your other installed applications. You can also share the link with other parents, teachers, students, friends and interested individuals.",
  "Your participation, feedback and willingness to encourage the children to learn will be greatly appreciated. Together, we can make a difference, one student at a time. Keep improving. Keep developing. And let's make our nation a better place to be as we make God proud.",
  "MATHEMATICS CLINIC — BUILDING DISCIPLINED, COMPETENT AND INDEPENDENT LEARNERS."
];

export function GuideScreen() {
  const [opened, setOpened] = useState<string | null>(null);
  const me = useClinic((s) => s.me());
  const push = useClinic((s) => s.push);
  const setTab = useClinic((s) => s.setTab);
  const admin = me?.role === "lead" || Boolean(me?.subAdmin);

  const steps = [
    { title: "Getting started", body: "Open the app, sign in or register using the method enabled for your account, and complete your profile.", action: "Profile", run: () => push({ name: "profile" }) },
    { title: "Lessons and learning", body: "Open Lessons, choose your academic level, then select a topic and subtopic. Follow the introduction, lesson video, audio and classwork where available.", action: "Lessons", run: () => setTab("lessons") },
    { title: "Practice and formulas", body: "Use practice activities to strengthen your skills. Open the Formula tab to study formulas and answer questions that test how well you understand and apply them.", action: "Formula", run: () => setTab("formula") },
    { title: "Competitions", body: "Check the Competition area for the available student rounds and the teachers' Sunday competition. Read the rules before joining a timed round.", action: "Competition", run: () => setTab("competitions") },
    { title: "Parents and teachers", body: "Parents can connect their children's accounts, monitor progress, organise tasks, submit difficult Mathematics questions for teacher attention and arrange tutorials. Teachers can support learning and participate in their own competition.", action: "Parent / Teacher", run: () => setTab("home") },
    { title: "Time, Task and Target", body: "Use TTT to organise study periods, household responsibilities and learning targets. Check notifications and mark tasks as completed when appropriate.", action: "TTT", run: () => setTab("ttt") },
    { title: "Progress and research", body: "Use Progress Report and Leaderboard to review learning activity. The Research section supports questionnaires and educational data collection where enabled.", action: "Progress", run: () => setTab("progress") },
  ];

  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">General App Guide</h2>
      <p className="text-sm text-muted">Learn what Mathematics Clinic offers, then explore the practical guides for using each section.</p>
      <Card>
        <h3 className="font-semibold">What Mathematics Clinic is all about</h3>
        <p className="mt-1 text-sm text-muted">Read the full introduction below.</p>
        <div className="mt-3 rounded-xl border border-line bg-mist p-3">
          <p className="whitespace-pre-line text-sm leading-6 text-ink">{GENERAL_APP_ANNOUNCEMENT.join("\n\n")}</p>
        </div>
      </Card>
      <h3 className="font-semibold">How to use the app</h3>
      <div className="space-y-2">
        {steps.map((step) => (
          <Card key={step.title}>
            <h3 className="font-semibold">{step.title}</h3>
            <p className="mt-1 text-sm text-muted">{step.body}</p>
            <Btn className="mt-3" tone="ghost" onClick={step.run}>{step.action}</Btn>
          </Card>
        ))}
      </div>
      <div className="space-y-2">
        {HOW_TO_ARTICLES.map((article, index) => (
          <Card key={article.title}>
            <button type="button" className="flex w-full items-center justify-between gap-3 text-left" aria-expanded={opened === article.title} onClick={() => setOpened(opened === article.title ? null : article.title)}>
              <span className="flex min-w-0 items-center gap-3"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-mist text-xs font-bold">{index + 1}</span><span className="text-sm font-bold">{article.title}</span></span>
              <span className="text-xl text-clinic">{opened === article.title ? "−" : "+"}</span>
            </button>
            {opened === article.title ? <div className="mt-3 border-t border-line pt-3"><p className="whitespace-pre-line text-sm leading-6 text-ink">{article.body}</p>
              {admin ? <p className="mt-3 text-xs text-muted">Administrator note: tutorial-link editing and Add to advert queue controls are not yet connected to the shared content service.</p> : null}
            </div> : null}
          </Card>
        ))}
      </div>
      <Card>
        <h3 className="font-semibold">Need personal help?</h3>
        <p className="mt-1 text-sm text-muted">Customer Care is available from Profile and support options.</p>
        <Btn className="mt-3" tone="ghost" onClick={() => push({ name: "profile" })}>Open Profile and Customer Care</Btn>
      </Card>
      <Card>
        <h3 className="font-semibold">Go to a section</h3>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Btn tone="ghost" onClick={() => setTab("home")}>Home</Btn>
          <Btn tone="ghost" onClick={() => setTab("lessons")}>Lessons</Btn>
          <Btn tone="ghost" onClick={() => setTab("ttt")}>TTT</Btn>
          <Btn tone="ghost" onClick={() => setTab("competitions")}>Competition</Btn>
          <Btn tone="ghost" onClick={() => setTab("research")}>Research</Btn>
          <Btn tone="ghost" onClick={() => setTab("formula")}>Formula</Btn>
        </div>
      </Card>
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


async function makeCroppedProfilePhoto(file: File, zoom: number, offset: { x: number; y: number }): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("The selected picture could not be opened."));
    });
    const size = 512;
    const baseScale = Math.max(size / image.naturalWidth, size / image.naturalHeight);
    const scale = baseScale * zoom;
    const cropSize = size / scale;
    const centerX = Math.max(cropSize / 2, Math.min(image.naturalWidth - cropSize / 2, image.naturalWidth / 2 - offset.x / scale));
    const centerY = Math.max(cropSize / 2, Math.min(image.naturalHeight - cropSize / 2, image.naturalHeight / 2 - offset.y / scale));
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Picture cropping is not available on this device.");
    context.drawImage(image, centerX - cropSize / 2, centerY - cropSize / 2, cropSize, cropSize, 0, 0, size, size);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error("The cropped picture could not be prepared.")), "image/jpeg", 0.86));
    return new File([blob], "mathematics-clinic-profile.jpg", { type: "image/jpeg", lastModified: Date.now() });
  } finally {
    URL.revokeObjectURL(url);
  }
}

type AccountRankSnapshot = { role:string; rank:number|null; competition_participations?:number; best_week_completed_lessons?:number; unique_correct_formula_questions?:number; best_week_joined_tutorial_topics?:number; linked_children?:number; teacher_progress?: { rank2_requires_competition_participation:boolean; competition_participated:boolean; rank3_requires_credentials_submission:boolean; credentials_submitted:boolean; rank4_requires_director_approval:boolean; director_approved:boolean } };

export function ProfileScreen() {
  const me = useClinic((state) => state.me());
  const logout = useClinic((state) => state.logout);
  const logoutOthers = useClinic((state) => state.logoutOthers);
  const push = useClinic((state) => state.push);
  const setTab = useClinic((state) => state.setTab);
  const [view, setView] = useState<"menu" | "details" | "phone" | "email" | "photo" | "pin" | "lead-desk" | "account" | "link-parents" | "customer-care">("menu");
  const [details, setDetails] = useState({
    fullName: me?.fullName ?? "",
    salutation: me?.salutation ?? "",
    phone: me?.phone ?? "",
    gender: profileGender(me?.gender),
    state: me?.state ?? "",
    country: me?.country ?? "",
    birthYear: me?.age ? String(new Date().getFullYear() - me.age) : "",
  });
  const [teacherStage, setTeacherStage] = useState(1);
  const [rankInfo, setRankInfo] = useState<AccountRankSnapshot | null>(null);
  const [rankExpanded, setRankExpanded] = useState(false);
  const [rankError, setRankError] = useState("");
  const [detailsBusy, setDetailsBusy] = useState(false);
  const [detailsMessage, setDetailsMessage] = useState("");
  const [detailsError, setDetailsError] = useState("");
  const [profileImageFile, setProfileImageFile] = useState<File | null>(null);
  const [profileImageUrl, setProfileImageUrl] = useState("");
  const [profileCropZoom, setProfileCropZoom] = useState(1);
  const [profileCropOffset, setProfileCropOffset] = useState({ x: 0, y: 0 });
  const cropDrag = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const profileFileInput = useRef<HTMLInputElement | null>(null);
  const [photoPin, setPhotoPin] = useState("");
  const [photoPinVerified, setPhotoPinVerified] = useState(false);
  const [photoPinBusy, setPhotoPinBusy] = useState(false);
  const [profileImageBusy, setProfileImageBusy] = useState(false);
  const [profileImageMessage, setProfileImageMessage] = useState("");
  const [phoneNew, setPhoneNew] = useState(me?.phone ?? "");
  const [phonePassword, setPhonePassword] = useState("");
  const [phoneClinicPin, setPhoneClinicPin] = useState("");
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [phoneMessage, setPhoneMessage] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const [pinMessage, setPinMessage] = useState("");
  const [familyBusy, setFamilyBusy] = useState(false);
  const [familyMessage, setFamilyMessage] = useState("");
  const [familyError, setFamilyError] = useState("");
  const [careMessage, setCareMessage] = useState("");
  const [recoveryEmail,setRecoveryEmail]=useState(me?.email??"");
  const [emailCurrentPin,setEmailCurrentPin]=useState("");
  const [emailOtp,setEmailOtp]=useState("");
  const [emailChallenge,setEmailChallenge]=useState("");
  const [emailVerified,setEmailVerified]=useState(false);
  const [emailBusy,setEmailBusy]=useState(false);
  const [emailMessage,setEmailMessage]=useState("");
  const [emailError,setEmailError]=useState("");
  const [emailReminderOpen,setEmailReminderOpen]=useState(false);

  useEffect(() => {
    return () => { if (profileImageUrl) URL.revokeObjectURL(profileImageUrl); };
  }, [profileImageUrl]);

  useEffect(() => {
    if (!me) return;
    setRankInfo(null);
    setRankError("");
    if (supabase) void supabase.functions.invoke("student-ranks", { body: { action: "rank" } }).then(({ data, error }) => {
      if (error || data?.ok !== true) { setRankError(data?.error || error?.message || "Rank details could not be loaded."); return; }
      setRankInfo(data as AccountRankSnapshot);
      if (me.role === "teacher") setTeacherStage(Number(data.rank ?? 1));
      setRankError("");
    }).catch(() => setRankError("Rank details could not be loaded."));
    setRecoveryEmail(me.email ?? "");
    if (supabase) void supabase.functions.invoke("clinic-email-security",{body:{action:"email_status"}}).then(({data,error})=>{
      if(!error&&data?.ok){
        setRecoveryEmail(data.email||"");setEmailVerified(data.verified===true);
        if(data.verified!==true){
          const firstKey=`mc-recovery-email-first-seen:${me.id}`, promptKey=`mc-recovery-email-last-prompt:${me.id}`;
          const now=Date.now(); let first=Number(localStorage.getItem(firstKey)||0);
          if(!first){first=now;localStorage.setItem(firstKey,String(first));}
          const last=Number(localStorage.getItem(promptKey)||0);
          if(now-first>=7*24*60*60*1000 && (!last||now-last>=7*24*60*60*1000)){
            setEmailReminderOpen(true);localStorage.setItem(promptKey,String(now));
          }
        } else {setEmailReminderOpen(false);}
      }
    }).catch(()=>undefined);
    setDetails({
      fullName: me.fullName ?? "",
      salutation: me.salutation ?? "",
      phone: me.phone ?? "",
      gender: profileGender(me.gender),
      state: me.state ?? "",
      country: me.country ?? "",
      birthYear: me.age ? String(new Date().getFullYear() - me.age) : "",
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
      }));
    })();
    return () => { active = false; };
  }, [me?.id]);

  if (!me) return null;

  const saveDetails = async () => {
    setDetailsBusy(true); setDetailsError(""); setDetailsMessage("");
    const birthYear = details.birthYear.trim() ? Number(details.birthYear) : null;
    if (details.fullName.trim().length < 2) {
      setDetailsBusy(false); setDetailsError("Enter your full name."); return;
    }
    if (birthYear !== null && (!Number.isInteger(birthYear) || birthYear < 1900 || birthYear > new Date().getFullYear())) {
      setDetailsBusy(false); setDetailsError("Enter a valid year of birth."); return;
    }
    const result = await updateMyClinicProfile({
      full_name: details.fullName.trim(),
      salutation: details.salutation,
      gender: details.gender,
      state: details.state.trim(),
      country: details.country.trim(),
      ...(birthYear !== null ? { birth_year: birthYear } : {}),
    });
    setDetailsBusy(false);
    if (!result.ok) { setDetailsError(result.error); return; }
    const savedPhone = me.phone ?? "";
    const age = birthYear === null ? me.age : new Date().getFullYear() - birthYear;
    useClinic.setState((state) => ({
      people: state.people.map((person) => person.id === me.id ? {
        ...person, fullName: details.fullName.trim(), salutation: details.salutation as "Mr" | "Miss" | "Mrs" | "", phone: savedPhone,
        gender: details.gender, state: details.state.trim(), country: details.country.trim(),
        age,
      } : person),
    }));
    setDetailsMessage("Your personal information has been saved.");
    useClinic.getState().flash("Personal information saved successfully.");
  };

  const savePhoto = async () => {
    if (!profileImageFile) return;
    setProfileImageBusy(true); setProfileImageMessage("");
    try {
      const croppedFile = await makeCroppedProfilePhoto(profileImageFile, profileCropZoom, profileCropOffset);
      const result = await uploadClinicProfilePhoto(croppedFile);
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
      useClinic.getState().flash("Clinic PIN changed successfully.");
    } else {
      setPinMessage(result.error);
    }
    setPinBusy(false);
  };

  const entry = (title: string, description: string, next: typeof view) => (
    <button key={title} type="button" onClick={() => setView(next)}
      className="flex min-h-16 w-full items-center justify-between gap-3 py-3 text-left">
      <span className="min-w-0"><span className="block text-sm font-extrabold">{title}</span><span className="mt-1 block text-xs font-medium text-muted">{description}</span></span>
      <span className="shrink-0 text-lg text-muted" aria-hidden="true">›</span>
    </button>
  );

  return (
    <div className="space-y-3">
      {emailReminderOpen ? <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="recovery-email-reminder-title">
        <Card>
          <h3 id="recovery-email-reminder-title" className="text-lg font-bold">Add an email for easy PIN recovery</h3>
          <p className="mt-2 text-sm text-muted">Add and verify a recovery email now. If you ever forget your PIN, Mathematics Clinic can send a one-time code to your email.</p>
          <Btn className="mt-4 w-full" onClick={()=>{setEmailReminderOpen(false);setView("email");}}>Add recovery email</Btn>
          <Btn tone="ghost" className="mt-2 w-full" onClick={()=>setEmailReminderOpen(false)}>Remind me later</Btn>
        </Card>
      </div> : null}
      <div className="flex items-center gap-2">
        {view !== "menu" ? <button type="button" className="min-h-10 rounded-xl border border-line px-3 text-sm font-semibold" onClick={() => setView("menu")}>← Profile</button> : null}
        <h2 className="font-display text-3xl text-navy">{view === "menu" ? "Profile" : view === "details" ? "Personal information" : view === "phone" ? "Change phone number" : view === "email" ? "Recovery email" : view === "photo" ? "Profile picture" : view === "pin" ? "Change login PIN" : view === "lead-desk" ? "Lead Desk PIN & Recovery" : view === "link-parents" ? "Link Parents" : view === "customer-care" ? "Customer Care" : "Account access"}</h2>
      </div>

      {view === "menu" ? (
        <>
          <Card>
            <div className="flex items-center gap-3">
              <img src={me.photo} alt="" className="size-20 shrink-0 rounded-full border border-line object-cover" />
              <div className="min-w-0">
                <h3 className="break-words text-lg font-bold">{me.fullName}</h3>
                <p className="text-sm text-muted">{compactId(me.id)} · {me.role === "teacher" ? "Teacher (Rank " + (rankInfo?.rank ?? teacherStage) + ")" : me.role === "student" ? "Student (Rank " + (rankInfo?.rank ?? 1) + ")" : me.role === "parent" ? "Parent (Rank " + (rankInfo?.rank ?? 1) + ")" : me.role}</p>
                <p className="break-all text-xs text-muted">{me.email}</p>
              </div>
            </div>
          </Card>
          {["student", "parent", "teacher"].includes(me.role) ? (
            <Card>
              <button type="button" className="flex w-full items-center justify-between gap-3 text-left" onClick={() => { setRankExpanded((value) => !value); if (supabase) void supabase.functions.invoke("student-ranks", { body: { action: "rank" } }).then(({ data, error }) => { if (error || data?.ok !== true) { setRankError(data?.error || error?.message || "Rank details could not be refreshed."); return; } setRankInfo(data as AccountRankSnapshot); if (me.role === "teacher") setTeacherStage(Number(data.rank ?? 1)); setRankError(""); }).catch(() => setRankError("Rank details could not be refreshed.")); }} aria-expanded={rankExpanded}>
                <span><span className="block text-sm font-extrabold">{me.role === "student" ? "Student Rank" : me.role === "parent" ? "Parent Rank" : "Teacher Rank"}</span><span className="mt-1 block text-xs text-muted">{rankInfo ? "Your current rank is Rank " + (rankInfo.rank ?? 1) : "Loading your rank…"}</span></span>
                <span className="rounded-xl bg-mist px-4 py-2 text-xl font-extrabold text-navy">{rankInfo?.rank ?? (me.role === "teacher" ? teacherStage : 1)} <span className="text-xs">›</span></span>
              </button>
              {rankExpanded ? <div className="mt-3 space-y-2 border-t border-line pt-3">
                {me.role === "student" ? <>
                  <p className="text-xs text-muted">Student ranks are earned in order and remain yours once achieved.</p>
                  <p className="text-sm"><strong>Rank 1:</strong> Starting rank for every student.</p>
                  <p className="text-sm"><strong>Rank 2:</strong> Participate in at least one official or local competition · {Number(rankInfo?.rank ?? 1) >= 2 ? "Achieved" : Number(rankInfo?.competition_participations ?? 0) + " recorded"}.</p>
                  <p className="text-sm"><strong>Rank 3:</strong> Complete at least 10 distinct lessons in one Sunday–Saturday week · {Number(rankInfo?.rank ?? 1) >= 3 ? "Achieved" : "best week: " + Number(rankInfo?.best_week_completed_lessons ?? 0) + "/10"}.</p>
                  <p className="text-sm"><strong>Rank 4:</strong> Answer 50 different formula-practice questions correctly · {Number(rankInfo?.rank ?? 1) >= 4 ? "Achieved" : Number(rankInfo?.unique_correct_formula_questions ?? 0) + "/50"}.</p>
                  <p className="text-sm"><strong>Rank 5:</strong> Join at least 3 different teacher-led tutorial topics in one Sunday–Saturday week · {Number(rankInfo?.rank ?? 1) >= 5 ? "Achieved" : "best week: " + Number(rankInfo?.best_week_joined_tutorial_topics ?? 0) + "/3"}.</p>
                </> : me.role === "parent" ? <>
                  <p className="text-sm"><strong>Parent Rank 1:</strong> No children linked yet.</p>
                  <p className="text-sm"><strong>Parent Rank 2:</strong> At least one child linked to your parent account.</p>
                  <p className="text-xs text-muted">Children linked: {Number(rankInfo?.linked_children ?? 0)}. Parent accounts do not have academic levels.</p>
                </> : <>
                  <p className="text-xs text-muted">Teachers retain their separate Teacher Rank progression. Your current rank is Rank {rankInfo?.rank ?? teacherStage}.</p>
                  <p className="text-sm"><strong>Rank 2:</strong> Competition participation · {rankInfo?.teacher_progress?.rank2_requires_competition_participation === false ? "Director waived" : rankInfo?.teacher_progress?.competition_participated ? "Achieved" : "Pending"}.</p>
                  <p className="text-sm"><strong>Rank 3:</strong> Credentials/application submitted · {rankInfo?.teacher_progress?.rank3_requires_credentials_submission === false ? "Director waived" : rankInfo?.teacher_progress?.credentials_submitted ? "Achieved" : "Pending"}.</p>
                  <p className="text-sm"><strong>Rank 4:</strong> Director approval · {rankInfo?.teacher_progress?.rank4_requires_director_approval === false ? "Director waived" : rankInfo?.teacher_progress?.director_approved ? "Achieved" : "Pending"}.</p>
                </>}
                {rankError ? <p role="alert" className="text-xs text-miss">{rankError}</p> : null}
              </div> : null}
            </Card>
          ) : null}
          <div className="space-y-2">
            {entry("Personal information", "View and edit your name and contact details.", "details")}
            {entry("Change phone number", "Update the number used for competition invitations. Account password and Clinic PIN are required.", "phone")}
            {entry("Recovery email", "Add or change the email address used for PIN recovery. Your current PIN is required.", "email")}
            {me.role === "student" ? entry("Link Parents", "Request a verified link to your parent or guardian.", "link-parents") : null}
            {entry("Profile picture", "Submit a new profile picture for review.", "photo")}
            {entry("Change login PIN", "Update only your ordinary account PIN. This does not change other accounts’ PINs or Director Management Centre security.", "pin")}
            {me.id === "MCA01" ? entry("Lead Desk access", "The Global Director uses the existing Director Clinic PIN. No separate Lead Desk PIN is required.", "lead-desk") : null}
            {entry("Account access", "Switch accounts, sign out or sign out other devices.", "account")}
          </div>
        </>
      ) : null}

      {view === "link-parents" ? (
        <Card>
          <p className="text-sm text-muted">Send a parent-link request from the Parents area. Your parent or guardian can accept or decline the request there. The link becomes active after both accounts confirm.</p>
          <Btn className="mt-3 w-full" onClick={() => setTab("parents")}>Open Parents area</Btn>
        </Card>
      ) : null}

      {view === "customer-care" ? (
        <Card>
          <p className="text-sm text-muted">Tell Mathematics Clinic Customer Care what happened with your parent link. Your message will be sent privately to the Clinic support team.</p>
          <label className="mt-3 block text-sm font-semibold">Describe the issue<textarea className="mt-1 min-h-28 w-full rounded-xl border border-line bg-card p-3 text-sm" maxLength={2000} value={careMessage} onChange={(event) => setCareMessage(event.target.value)} placeholder="Explain what happened…" /></label>
          {familyError ? <p role="alert" className="mt-3 text-sm text-miss">{familyError}</p> : null}
          {familyMessage ? <p role="status" className="mt-3 text-sm text-clinic">{familyMessage}</p> : null}
          <Btn className="mt-3 w-full" disabled={familyBusy || careMessage.trim().length < 5} onClick={() => void (async () => {
            setFamilyBusy(true); setFamilyError(""); setFamilyMessage("");
            try {
              const { data, error } = await supabase!.functions.invoke("clinic-family-links", { body: { action: "customer_care_request", message: careMessage.trim() } });
              if (error || !data?.ok) throw new Error(data?.error || error?.message || "Your message could not be sent.");
              setFamilyMessage(data.message || "Your message has been sent to Customer Care.");
              setCareMessage("");
            } catch (cause) { setFamilyError(cause instanceof Error ? cause.message : "Your message could not be sent."); }
            finally { setFamilyBusy(false); }
          })()}>{familyBusy ? "Sending…" : "Send to Customer Care"}</Btn>
        </Card>
      ) : null}

      {view === "details" ? (
        <Card>
          <p className="text-sm text-muted">Your recovery email is managed separately and must be verified before it can be used to reset your PIN.</p>
          <label className="mt-3 block text-sm font-semibold">Title / salutation
            <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={details.salutation} onChange={(event) => setDetails((current) => ({ ...current, salutation: event.target.value as "Mr" | "Miss" | "Mrs" | "" }))}>
              <option value="">No title</option><option value="Mr">Mr</option><option value="Miss">Miss</option><option value="Mrs">Mrs</option>
            </select>
          </label>
          <label className="mt-3 block text-sm font-semibold">Full name<Field className="mt-1" value={details.fullName} onChange={(event) => setDetails((current) => ({ ...current, fullName: event.target.value }))} autoComplete="name" /></label>
          
          <div className="mt-3 rounded-xl border border-line p-3"><p className="text-sm font-semibold">Your contact phone number</p><p className="mt-1 text-sm text-muted">{me.phone || "No phone number saved"}</p><p className="mt-2 text-xs text-muted">Only authorized Mathematics Clinic administrators can see your number and call you. It is not shown in the public member directory.</p><Btn className="mt-2 w-full" tone="ghost" onClick={() => { setPhoneNew(me.phone ?? ""); setPhonePassword(""); setPhoneClinicPin(""); setPhoneError(""); setPhoneMessage(""); setView("phone"); }}>Change phone number</Btn></div>
          <label className="mt-3 block text-sm font-semibold">Gender
            <select className="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm" value={details.gender} onChange={(event) => setDetails((current) => ({ ...current, gender: event.target.value }))}>
              <option>Male</option><option>Female</option><option>Other</option><option>Prefer not to say</option>
            </select>
          </label>
          <label className="mt-3 block text-sm font-semibold">Year of birth<Field className="mt-1" type="number" min="1900" max={new Date().getFullYear()} value={details.birthYear} onChange={(event) => setDetails((current) => ({ ...current, birthYear: event.target.value }))} /></label>
          <label className="mt-3 block text-sm font-semibold">Country<Field className="mt-1" value={details.country} onChange={(event) => setDetails((current) => ({ ...current, country: event.target.value }))} /></label>
          <label className="mt-3 block text-sm font-semibold">State / region<Field className="mt-1" value={details.state} onChange={(event) => setDetails((current) => ({ ...current, state: event.target.value }))} /></label>
          {detailsError ? <p role="alert" className="mt-3 text-sm text-miss">{detailsError}</p> : null}
          {detailsMessage ? <p role="status" className="mt-3 text-sm text-clinic">{detailsMessage}</p> : null}
          <Btn className="mt-4 w-full" disabled={detailsBusy} onClick={() => void saveDetails()}>{detailsBusy ? "Saving…" : "Save personal information"}</Btn>
        </Card>
      ) : null}

      {view === "phone" ? (
        <Card>
          <p className="text-sm text-muted">Your new number will be used for Mathematics Clinic contact and local competition invitations. Both your account password and four-digit Clinic PIN are required.</p>
          <label className="mt-3 block text-sm font-semibold">New phone number<Field className="mt-1" type="tel" inputMode="tel" autoComplete="tel" value={phoneNew} onChange={event=>setPhoneNew(event.target.value)} placeholder="+234..." /></label>
          <label className="mt-3 block text-sm font-semibold">Account password<Field className="mt-1" type="password" autoComplete="current-password" value={phonePassword} onChange={event=>setPhonePassword(event.target.value)} /></label>
          <label className="mt-3 block text-sm font-semibold">Clinic PIN<Field className="mt-1" type="password" inputMode="numeric" maxLength={4} value={phoneClinicPin} onChange={event=>setPhoneClinicPin(event.target.value.replace(/\\D/g,"").slice(0,4))} /></label>
          {phoneError ? <p role="alert" className="mt-3 text-sm text-miss">{phoneError}</p> : null}
          {phoneMessage ? <p role="status" className="mt-3 text-sm text-clinic">{phoneMessage}</p> : null}
          <Btn className="mt-3 w-full" disabled={phoneBusy || !phoneNew.trim() || phonePassword.length<8 || !/^\\d{4}$/.test(phoneClinicPin)} onClick={()=>void (async()=>{
            setPhoneBusy(true);setPhoneError("");setPhoneMessage("");
            const contactPhone = phoneNew.trim();
            const result=await updateMyClinicPhone(contactPhone,phonePassword,phoneClinicPin);
            if(result.ok){
              useClinic.setState(state=>({people:state.people.map(person=>person.id===me.id?{...person,phone:result.phone}:person)}));
              setDetails(current=>({...current,phone:result.phone}));
              setPhonePassword("");setPhoneClinicPin("");setPhoneMessage("Your phone number has been changed successfully.");
              useClinic.getState().flash("Phone number updated successfully.");
            } else setPhoneError(result.error);
            setPhoneBusy(false);
          })()}>{phoneBusy ? "Verifying…" : "Verify and change phone number"}</Btn>
        </Card>
      ) : null}

      {view === "email" ? (
        <Card>
          <p className="text-sm text-muted">This email is not requested during registration. It is used only after verification to send a one-time code when you reset your login PIN.</p>
          <p className="mt-2 text-xs font-semibold">{emailVerified ? "Verified recovery email" : "No verified recovery email"}</p>
          <label className="mt-3 block text-sm font-semibold">Email address
            <Field className="mt-1" type="email" autoComplete="email" value={recoveryEmail} onChange={event=>setRecoveryEmail(event.target.value)} placeholder="you@example.com"/>
          </label>
          <label className="mt-3 block text-sm font-semibold">Current login PIN (required to change email)
            <Field className="mt-1" type="password" inputMode="numeric" maxLength={4} value={emailCurrentPin} onChange={event=>setEmailCurrentPin(event.target.value.replace(/\D/g,"").slice(0,4))} placeholder="Four-digit PIN"/>
          </label>
          {emailChallenge ? <label className="mt-3 block text-sm font-semibold">Six-digit email verification code
            <Field className="mt-1" inputMode="numeric" maxLength={6} value={emailOtp} onChange={event=>setEmailOtp(event.target.value.replace(/\D/g,"").slice(0,6))} placeholder="000000"/>
          </label>:null}
          {emailError?<p role="alert" className="mt-3 text-sm text-miss">{emailError}</p>:null}
          {emailMessage?<p role="status" className="mt-3 text-sm text-clinic">{emailMessage}</p>:null}
          {!emailChallenge?<Btn className="mt-3 w-full" disabled={emailBusy||!recoveryEmail.trim()||emailCurrentPin.length!==4} onClick={()=>void(async()=>{
            if(!supabase)return;setEmailBusy(true);setEmailError("");setEmailMessage("");
            try{const{data,error}=await supabase.functions.invoke("clinic-email-security",{body:{action:"profile_email_start",email:recoveryEmail,current_pin:emailCurrentPin}});
              if(error||!data?.ok)throw new Error(data?.error||error?.message||"Verification email could not be sent.");
              setEmailChallenge(data.challenge_id);setEmailMessage("A verification code was sent to "+data.masked_email+".");
            }catch(cause){setEmailError(cause instanceof Error?cause.message:"Email verification could not be started.");}finally{setEmailBusy(false);}
          })()}>{emailBusy?"Sending code…":"Verify and save email"}</Btn>:
          <Btn className="mt-3 w-full" disabled={emailBusy||emailOtp.length!==6} onClick={()=>void(async()=>{
            if(!supabase)return;setEmailBusy(true);setEmailError("");setEmailMessage("");
            try{const{data,error}=await supabase.functions.invoke("clinic-email-security",{body:{action:"profile_email_verify",challenge_id:emailChallenge,otp:emailOtp}});
              if(error||!data?.ok)throw new Error(data?.error||error?.message||"Email could not be verified.");
              setRecoveryEmail(data.email);setEmailVerified(true);setEmailChallenge("");setEmailOtp("");setEmailCurrentPin("");setEmailMessage("Your recovery email has been verified and saved.");
              useClinic.getState().flash("Recovery email verified and saved successfully.");
              useClinic.setState(state=>({people:state.people.map(person=>person.id===me.id?{...person,email:data.email}:person)}));
            }catch(cause){setEmailError(cause instanceof Error?cause.message:"Email verification failed.");}finally{setEmailBusy(false);}
          })()}>{emailBusy?"Verifying…":"Confirm email code"}</Btn>}
          {emailChallenge?<Btn className="mt-2 w-full" tone="ghost" disabled={emailBusy} onClick={()=>{setEmailChallenge("");setEmailOtp("");setEmailMessage("Enter your email and current PIN to request a fresh code.");}}>Cancel verification</Btn>:null}
        </Card>
      ) : null}

      {view === "photo" ? (
        <Card>
          <div className="flex items-center gap-3"><img src={me.photo} alt="" className="size-20 rounded-full border border-line object-cover" /><div><p className="font-semibold">Current picture</p><p className="text-xs text-muted">Your picture is stored privately. You can crop and position the replacement before saving it.</p></div></div>
          {!photoPinVerified ? (
            <div className="mt-4 rounded-2xl border border-line p-4">
              <p className="font-bold">Verify your Clinic PIN first</p>
              <p className="mt-1 text-sm text-muted">Your PIN is required before the phone's photo picker can open.</p>
              <Field className="mt-3" type="password" inputMode="numeric" maxLength={4} value={photoPin} onChange={event => setPhotoPin(event.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="Four-digit Clinic PIN" />
              <Btn className="mt-3 w-full" disabled={photoPinBusy || photoPin.length !== 4} onClick={() => void (async () => {
                setPhotoPinBusy(true);
                const valid = await useClinic.getState().verifyPin(me.id, photoPin);
                setPhotoPinBusy(false);
                if (valid) { setPhotoPin(""); setPhotoPinVerified(true); }
                else setProfileImageMessage("The PIN could not be verified. Please try again.");
              })()}>{photoPinBusy ? "Verifying…" : "Verify PIN"}</Btn>
            </div>
          ) : (
            <>
              <input ref={profileFileInput} className="hidden" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
                const file = event.target.files?.[0] ?? null;
                setProfileImageFile(file);
                setProfileImageUrl(file ? URL.createObjectURL(file) : "");
                setProfileCropZoom(1);
                setProfileCropOffset({ x: 0, y: 0 });
                setProfileImageMessage("");
                event.target.value = "";
              }} />
              <Btn className="mt-4 w-full" tone="ghost" onClick={() => profileFileInput.current?.click()}>{profileImageFile ? "Choose a different picture" : "Open photo gallery"}</Btn>
              {profileImageUrl ? (
                <div className="mt-4">
                  <p className="mb-2 text-sm font-bold">Crop and position your picture</p>
                  <div
                    className="relative mx-auto size-64 touch-none overflow-hidden rounded-full border-4 border-clinic bg-black"
                    onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); cropDrag.current = { x: event.clientX, y: event.clientY, offsetX: profileCropOffset.x, offsetY: profileCropOffset.y }; }}
                    onPointerMove={event => {
                      if (!cropDrag.current) return;
                      const limit = 128 * (profileCropZoom - 1);
                      setProfileCropOffset({
                        x: Math.max(-limit, Math.min(limit, cropDrag.current.offsetX + event.clientX - cropDrag.current.x)),
                        y: Math.max(-limit, Math.min(limit, cropDrag.current.offsetY + event.clientY - cropDrag.current.y)),
                      });
                    }}
                    onPointerUp={() => { cropDrag.current = null; }}
                    onPointerCancel={() => { cropDrag.current = null; }}
                    aria-label="Drag to reposition your profile picture"
                  >
                    <img src={profileImageUrl} alt="Crop preview" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover"
                      style={{ transform: `translate(${profileCropOffset.x}px, ${profileCropOffset.y}px) scale(${profileCropZoom})` }} />
                    <span className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-white/70" />
                  </div>
                  <p className="mt-2 text-center text-xs text-muted">Drag the picture to reposition it. The circular frame shows exactly what will be saved.</p>
                  <label className="mt-4 block text-sm font-semibold">Zoom
                    <input className="mt-2 w-full accent-clinic" type="range" min="1" max="3" step="0.05" value={profileCropZoom} onChange={event => setProfileCropZoom(Number(event.target.value))} />
                    <span className="text-xs text-muted">{profileCropZoom.toFixed(2)}×</span>
                  </label>
                  <Btn className="mt-3 w-full" tone="ghost" onClick={() => { setProfileCropZoom(1); setProfileCropOffset({ x: 0, y: 0 }); }}>Reset crop</Btn>
                </div>
              ) : null}
            </>
          )}
          {profileImageMessage ? <p role="status" className="mt-3 text-sm text-muted">{profileImageMessage}</p> : null}
          <Btn className="mt-3 w-full" disabled={!photoPinVerified || !profileImageFile || profileImageBusy} onClick={() => void savePhoto()}>{profileImageBusy ? "Saving picture…" : "Confirm crop and save picture"}</Btn>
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

      {view === "lead-desk" ? (
        <Card>
          <h3 className="font-semibold">Global Director Lead Desk access</h3>
          <p className="mt-2 text-sm text-muted">Use your existing Director Clinic PIN whenever you open the Lead Desk. It also opens the Director Management Centre. You do not need a separate Lead Desk PIN or the Lead Admin’s PIN. The Lead Admin will use their own PIN when that role is appointed.</p>
        </Card>
      ) : null}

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

// Generic browser speech is intentionally muted until the approved Mathematics Clinic voice is integrated.
export function NoticeScreen() {
  const me = useClinic((s) => s.me());
  const push = useClinic((s) => s.push);
  const [announcements, setAnnouncements] = useState<Record<string, unknown>[]>([]);
  const [uploadJobs,setUploadJobs]=useState<Array<{id:string;title:string;status:string;progress_percent:number;youtube_video_id:string|null;last_error:string|null;scheduled_at:string;drive_file_name:string|null;drive_uploaded_bytes:number;drive_file_id:string|null;total_bytes:number;original_file_name:string|null}>>([]);
  const [liveBackups,setLiveBackups]=useState<Array<{id:string;broadcast_id:string;file_name:string;mime_type:string;total_bytes:number;uploaded_bytes:number;status:string;last_error:string|null;target_kind:string;created_at:string;drive_file_id:string|null;verified_at:string|null;deleted_at:string|null}>>([]);
  const [liveBackupTarget,setLiveBackupTarget]=useState("");
  const [liveBackupFile,setLiveBackupFile]=useState<File|null>(null);
  const [uploadBusy,setUploadBusy]=useState(false);
  const [uploadFilter,setUploadFilter]=useState<"pending"|"completed"|"failed">("pending");
  const [resumeTarget,setResumeTarget]=useState("");
  const [resumeFile,setResumeFile]=useState<File|null>(null);
  const [uploadMessage,setUploadMessage]=useState("");
  const [announcementError, setAnnouncementError] = useState("");
  const [announcementLoading, setAnnouncementLoading] = useState(false);
  const [securityNotices, setSecurityNotices] = useState<ClinicSecurityNotice[]>([]);
  const [securityState, setSecurityState] = useState<"loading" | "ready" | "signed_out" | "error">("loading");
  const [securityError, setSecurityError] = useState("");
  const [activeTab, setActiveTab] = useState<"all" | "uploads" | "competition" | "ttt" | "assignments" | "family" | "teacher" | "multiplication" | "learning" | "research" | "security" | "registration" | "student_advert_publishing" | "important" | "other">("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const holdTimer = useRef<number | null>(null);
  const held = useRef(false);

  useEffect(() => {
    const onBack = (event: Event) => {
      if (!selected.length) return;
      event.preventDefault();
      setSelected([]);
    };
    window.addEventListener("mc-notifications-back-request", onBack);
    return () => window.removeEventListener("mc-notifications-back-request", onBack);
  }, [selected.length]);

  const loadUploadJobs=useCallback(async()=>{if(!supabase)return;const {data,error}=await supabase.from("mc_lesson_video_upload_jobs").select("id,title,status,progress_percent,youtube_video_id,last_error,scheduled_at,drive_file_name,drive_uploaded_bytes,drive_file_id,total_bytes,original_file_name").order("created_at",{ascending:false}).limit(50);if(!error)setUploadJobs((data??[]) as typeof uploadJobs);},[]);

  const loadLiveBackups=useCallback(async()=>{
    if(!supabase||!me||!["director","lead","lead_admin","admin","manager"].includes(me.role))return;
    const form=new FormData();form.set("action","list_lesson_live_backups");
    const {data,error}=await supabase.functions.invoke("clinic-drive-media",{body:form});
    if(error)throw error;if(data?.error)throw new Error(String(data.error));
    setLiveBackups(Array.isArray(data?.backups)?data.backups:[]);
  },[me?.id,me?.role]);

  const resumeLiveBackup=async(backup:typeof liveBackups[number])=>{
    if(!supabase||!liveBackupFile||liveBackupTarget!==backup.id)return;
    const safeName=liveBackupFile.name.replace(/[^A-Za-z0-9._-]+/g,"_").slice(-160);
    if(safeName!==backup.file_name||liveBackupFile.size!==Number(backup.total_bytes)){
      setUploadMessage("Choose the same original local live recording, with the same filename and file size, to resume this backup safely.");return;
    }
    setUploadBusy(true);setUploadMessage("");
    try{
      let offset=Number(backup.uploaded_bytes)||0;const total=liveBackupFile.size;const chunkSize=4*1024*1024;
      while(offset<total){
        const chunk=liveBackupFile.slice(offset,Math.min(offset+chunkSize,total));
        const form=new FormData();form.set("action","upload_lesson_live_backup_chunk");form.set("backup_id",backup.id);form.set("offset",String(offset));form.set("total",String(total));form.set("file",chunk,liveBackupFile.name);
        const {data,error}=await supabase.functions.invoke("clinic-drive-media",{body:form});
        if(error)throw error;
        if(data?.error){if(Number.isSafeInteger(data.next_offset))offset=Number(data.next_offset);throw new Error(String(data.error));}
        offset=Number(data?.next_offset??total);
      }
      setUploadMessage("Live recording backup has been resumed and verified in private Google Drive. It will be retained until the YouTube replay is verified and linked.");
      setLiveBackupFile(null);setLiveBackupTarget("");await loadLiveBackups();
    }catch(e){setUploadMessage(e instanceof Error?e.message:"The live backup could not resume. Keep the original recording and retry.");await loadLiveBackups().catch(()=>undefined);}
    finally{setUploadBusy(false);}
  };

  const resumeLessonUpload=async(job:typeof uploadJobs[number])=>{
    if(!supabase||!resumeFile||resumeTarget!==job.id)return;
    if(resumeFile.name!==job.original_file_name||resumeFile.size!==Number(job.total_bytes)){setUploadMessage("Choose the exact original file name and size to resume safely.");return;}
    setUploadBusy(true);setUploadMessage("");
    try{
      let offset=Number(job.drive_uploaded_bytes)||0;const chunkSize=4*1024*1024;
      while(offset<resumeFile.size){
        const chunk=resumeFile.slice(offset,Math.min(offset+chunkSize,resumeFile.size));const form=new FormData();form.set("action","upload_lesson_video_chunk");form.set("job_id",job.id);form.set("offset",String(offset));form.set("total",String(resumeFile.size));form.set("file",chunk,resumeFile.name);
        const {data,error}=await supabase.functions.invoke("clinic-drive-media",{body:form});if(error)throw error;if(data?.error){if(Number.isSafeInteger(data.next_offset))offset=Number(data.next_offset);throw new Error(String(data.error));}offset=Number(data?.next_offset??resumeFile.size);
      }
      setUploadMessage("Drive upload resumed and staged. The scheduled YouTube worker will continue automatically.");setResumeFile(null);setResumeTarget("");await loadUploadJobs();
    }catch(e){setUploadMessage(e instanceof Error?e.message:"The Drive upload could not resume. Keep the original file and try again.");await loadUploadJobs();}
    finally{setUploadBusy(false);}
  };
  const loadAnnouncements = useCallback(async () => {
    setAnnouncementLoading(true);
    try {
      const result = await listClinicNotifications();
      setAnnouncements(result.notifications);
      setAnnouncementError("");
    } catch (error) {
      setAnnouncementError(error instanceof Error ? error.message : "Notifications could not be loaded.");
    } finally {
      setAnnouncementLoading(false);
    }
  }, []);

  const loadSecurityNotices = useCallback(async () => {
    if (!supabase) { setSecurityState("signed_out"); return; }
    setSecurityState("loading");
    setSecurityError("");
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !sessionData.session) { setSecurityState("signed_out"); return; }
    const { data, error } = await supabase.functions.invoke("clinic-security-notifications", { body: { action: "list" } });
    if (error) { setSecurityError("Security notifications could not be loaded. Please try again."); setSecurityState("error"); return; }
    setSecurityNotices(Array.isArray(data?.notifications) ? data.notifications : []);
    setSecurityState("ready");
  }, []);

  useEffect(() => {
    void loadAnnouncements(); void loadSecurityNotices(); void loadUploadJobs(); void loadLiveBackups().catch(error=>setUploadMessage(error instanceof Error?error.message:"Live backup status could not load."));
    const refresh = window.setInterval(() => { void loadAnnouncements(); void loadSecurityNotices(); void loadUploadJobs(); void loadLiveBackups().catch(()=>undefined); }, 30000);
    return () => { window.clearInterval(refresh); if (holdTimer.current !== null) window.clearTimeout(holdTimer.current); };
  }, [loadAnnouncements, loadSecurityNotices, loadUploadJobs, loadLiveBackups]);

  const classify = (notice: Record<string, unknown>) => {
    const category = String(notice.category ?? "").toLowerCase().replace(/[\\s-]+/g, "_");
    const payload = notice.payload && typeof notice.payload === "object" ? notice.payload as Record<string, unknown> : {};
    const type = String(payload.type ?? payload.notification_type ?? payload.event_type ?? "").toLowerCase();
    const key = category + " " + type;
    if (/student_advert_publishing|learning_video|video_upload|video_publish/.test(key)) return "student_advert_publishing";
    if (/competition|qualif|tournament|leaderboard|invite/.test(key)) return "competition";
    if (/ttt|timetable|alarm|reminder|task_schedule/.test(key)) return "ttt";
    if (/assignment|submission|difficult_question|question_review/.test(key)) return "assignments";
    if (/family|parent|child|guardian/.test(key)) return "family";
    if (/mentor|teacher|mentee/.test(key)) return "teacher";
    if (/multiplication|drill|practice/.test(key)) return "multiplication";
    if (/lesson|learning|formula/.test(key)) return "learning";
    if (/research|project|report/.test(key)) return "research";
    if (/security|pin_recovery|account_access/.test(key)) return "security";
    if (/registration|sign.?up|new_account|google_signup/.test(key)) return "registration";
    return "other";
  };

  const inbox = [
    ...announcements.map((notice) => ({
      id: String(notice.id), source: "announcement" as const,
      title: /ttt|timetable|alarm|reminder/i.test(String(notice.category ?? "") + " " + String((notice.payload as Record<string, unknown> | null)?.type ?? "")) ? "TTT" : String(notice.title ?? "Notification").replace(/^Mathematics Clinic\\s*(?:[·:—-]\\s*)?/i, "").trim() || "Notification",
      category: String(notice.category ?? "general"), created_at: String(notice.created_at ?? notice.sent_at ?? notice.scheduled_for ?? ""),
      read_at: notice.read_at ? String(notice.read_at) : null,
      important: notice.is_important === true || (notice.payload && typeof notice.payload === "object" && ((notice.payload as Record<string, unknown>).is_important === true || (notice.payload as Record<string, unknown>).important === true)),
      severity: notice.payload && typeof notice.payload === "object" ? String((notice.payload as Record<string, unknown>).severity ?? "") : "",
      group: classify(notice),
    })),
    ...securityNotices.map((notice) => ({
      id: notice.id, source: "security" as const,
      title: notice.event_type === "pin_login_locked" ? "Account temporarily locked" : "Unsuccessful sign-in attempt",
      category: "security", created_at: notice.created_at, read_at: notice.read_at, important: true, severity: "", group: "security",
    })),
  ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const tabs = [
    { id: "all", label: "General" }, { id: "uploads", label: "Uploads" }, { id: "important", label: "Important" }, { id: "competition", label: "Competition" }, { id: "ttt", label: "TTT / Timetable" },
    { id: "assignments", label: "Assignments" }, { id: "family", label: "Parent & Family" }, { id: "teacher", label: "Teacher / Mentee" },
    { id: "multiplication", label: "Multiplication" }, { id: "learning", label: "Learning" }, { id: "research", label: "Research" },
    { id: "security", label: "Security" }, { id: "registration", label: "Registration" }, { id: "student_advert_publishing", label: "Student Advert Publishing" }, { id: "other", label: "Other" },
  ] as const;
  const filtered = activeTab === "uploads" ? [] : activeTab === "all" ? inbox : activeTab === "important" ? inbox.filter((item) => item.important) : inbox.filter((item) => item.group === activeTab);
  const unread = inbox.filter((item) => !item.read_at).length;
  const uploadCounts={pending:uploadJobs.filter(job=>["queued","uploading","staging"].includes(job.status)).length+liveBackups.filter(backup=>["staging","stored"].includes(backup.status)).length,completed:uploadJobs.filter(job=>job.status==="completed").length+liveBackups.filter(backup=>backup.status==="deleted").length,failed:uploadJobs.filter(job=>job.status==="failed").length+liveBackups.filter(backup=>backup.status==="failed").length};
  const visibleUploadJobs=uploadJobs.filter(job=>uploadFilter==="pending"?["queued","uploading","staging"].includes(job.status):job.status===uploadFilter);
  const visibleLiveBackups=liveBackups.filter(backup=>uploadFilter==="pending"?["staging","stored"].includes(backup.status):uploadFilter==="completed"?backup.status==="deleted":backup.status==="failed");
  const keyOf = (item: { source: string; id: string }) => item.source + ":" + item.id;
  const selectedItems = inbox.filter((item) => selected.includes(keyOf(item)));
  const allFilteredSelected = filtered.length > 0 && filtered.every((item) => selected.includes(keyOf(item)));

  const toggleSelected = (key: string) => setSelected((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key]);
  const beginHold = (key: string) => {
    held.current = false;
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current);
    holdTimer.current = window.setTimeout(() => { held.current = true; toggleSelected(key); }, 450);
  };
  const cancelHold = () => { if (holdTimer.current !== null) window.clearTimeout(holdTimer.current); holdTimer.current = null; };

  const runBulkAction = async (action: "read" | "delete") => {
    if (!selectedItems.length || busy) return;
    setBusy(true); setAnnouncementError("");
    try {
      const announcementIds = selectedItems.filter((item) => item.source === "announcement").map((item) => item.id);
      const securityIds = selectedItems.filter((item) => item.source === "security").map((item) => item.id);
      if (announcementIds.length) {
        await (await import("@/lib/clinic/workflows")).manageClinicNotifications(action, announcementIds);
      }
      if (securityIds.length && supabase) {
        const { data, error } = await supabase.functions.invoke("clinic-security-notifications", { body: { action: action === "read" ? "bulk_mark_read" : "bulk_delete", notification_ids: securityIds } });
        if (error || data?.ok !== true) throw new Error(data?.error || "Security notifications could not be updated.");
      }
      setSelected([]);
      await Promise.all([loadAnnouncements(), loadSecurityNotices()]);
      window.dispatchEvent(new Event("mc-notifications-updated"));
    } catch (error) {
      setAnnouncementError(error instanceof Error ? error.message : "The selected notifications could not be updated.");
      await Promise.all([loadAnnouncements(), loadSecurityNotices()]);
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div><div className="flex items-center gap-2"><h2 className="font-display text-3xl text-navy">Notifications</h2>{unread > 0 ? <span className="inline-flex min-w-7 items-center justify-center rounded-full bg-red-600 px-2 py-1 text-xs font-extrabold text-white">{unread > 99 ? "99+" : unread}</span> : null}</div><p className="mt-1 text-xs text-muted">{unread ? `${unread} unread notification${unread === 1 ? "" : "s"}` : "You are all caught up."}</p></div>
        <div className="flex items-center gap-2">
          
          <Btn tone="ghost" onClick={() => { void loadAnnouncements(); void loadSecurityNotices(); void loadUploadJobs(); void loadLiveBackups().catch(()=>undefined); }} disabled={announcementLoading || securityState === "loading"} aria-label="Refresh notifications"><RefreshCw size={16} className={announcementLoading || securityState === "loading" ? "animate-spin" : ""} /></Btn>
        </div>
      </div>
      {announcementError ? <p role="alert" className="text-sm text-miss">{announcementError}</p> : null}
      {securityState === "error" ? <p role="alert" className="text-sm text-miss">{securityError}</p> : null}
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Notification categories">
        {tabs.map((tab) => {
          const count = tab.id === "uploads" ? uploadJobs.length + liveBackups.length : tab.id === "all" ? inbox.length : tab.id === "important" ? inbox.filter((item) => item.important).length : inbox.filter((item) => item.group === tab.id).length;
          return <button key={tab.id} type="button" role="tab" aria-selected={activeTab === tab.id} onClick={() => { setActiveTab(tab.id); setSelected([]); }}
            className={`shrink-0 rounded-full border px-3 py-2 text-xs font-bold ${activeTab === tab.id ? "border-navy bg-navy text-white" : "border-line bg-card text-ink"}`}>{tab.label} <span className="ml-1 opacity-75">{count}</span></button>;
        })}
      </div>
      {activeTab==="uploads"?<section className="space-y-3 rounded-2xl border border-line bg-card p-3"><div className="grid grid-cols-3 gap-2"><div className="rounded-lg bg-mist p-2 text-center"><b className="block text-lg">{uploadCounts.pending}</b><span className="text-[10px]">Pending</span></div><div className="rounded-lg bg-mist p-2 text-center"><b className="block text-lg">{uploadCounts.completed}</b><span className="text-[10px]">Successful</span></div><div className="rounded-lg bg-mist p-2 text-center"><b className="block text-lg">{uploadCounts.failed}</b><span className="text-[10px]">Failed</span></div></div><div className="grid grid-cols-3 gap-1">{([{value:"pending",label:"Pending"},{value:"completed",label:"Successful"},{value:"failed",label:"Failed"}] as const).map(tab=><button key={tab.value} type="button" onClick={()=>setUploadFilter(tab.value)} className={"rounded-lg border p-2 text-xs font-semibold "+(uploadFilter===tab.value?"border-clinic bg-clinic/10":"border-line")}>{tab.label} ({uploadCounts[tab.value]})</button>)}</div><div className="flex justify-end"><Btn tone="ghost" disabled={uploadBusy} onClick={()=>{void loadUploadJobs();void loadLiveBackups().catch(()=>undefined);}}>Refresh uploads</Btn></div>{visibleUploadJobs.map(job=><div key={job.id} className="rounded-xl border border-line p-3"><div className="flex items-center justify-between gap-2"><b className="text-sm">{job.title}</b><span className="text-xs font-semibold uppercase">{job.status}</span></div><p className="mt-1 text-xs text-muted">{job.progress_percent}% · {job.youtube_video_id?"YouTube video verified":job.last_error||job.drive_file_name||"Waiting for scheduled worker"}</p>{job.status==="staging"?<div className="mt-2 space-y-2"><input className="block w-full text-xs" type="file" accept="video/mp4,video/webm,video/quicktime" onChange={e=>{setResumeTarget(job.id);setResumeFile(e.target.files?.[0]??null);}}/><Btn className="w-full" tone="ghost" disabled={uploadBusy||!resumeFile||resumeTarget!==job.id} onClick={()=>void resumeLessonUpload(job)}>Resume Drive upload</Btn></div>:null}{job.status==="failed"&&job.drive_file_id?<Btn className="mt-2" tone="ghost" disabled={uploadBusy} onClick={async()=>{setUploadBusy(true);setUploadMessage("");try{const form=new FormData();form.set("action","retry_lesson_video_youtube_upload");form.set("job_id",job.id);const {data,error}=await supabase!.functions.invoke("clinic-drive-media",{body:form});if(error)throw error;if(data?.error)throw new Error(String(data.error));setUploadMessage("Retry queued for "+job.title);await loadUploadJobs();}catch(e){setUploadMessage(e instanceof Error?e.message:"Retry failed.");}finally{setUploadBusy(false);}}}>Retry from Google Drive</Btn>:null}{["queued","uploading"].includes(job.status)?<p className="mt-2 text-[11px] text-muted">The scheduled YouTube worker continues this upload automatically.</p>:null}</div>)}{visibleLiveBackups.map(backup=><div key={"live-"+backup.id} className="rounded-xl border border-line p-3"><div className="flex items-center justify-between gap-2"><b className="text-sm">{backup.target_kind==="counseling"?"Counseling live backup":"Lesson live backup"}</b><span className="text-xs font-semibold uppercase">{backup.status==="stored"?"Drive backup stored":backup.status==="deleted"?"Verified":backup.status}</span></div><p className="mt-1 text-xs text-muted">{backup.file_name} · {Math.min(100,Math.round(Number(backup.uploaded_bytes)/Math.max(1,Number(backup.total_bytes))*100))}% · {backup.status==="stored"?"Waiting for YouTube replay verification and lesson linking":backup.status==="deleted"?"YouTube replay verified; temporary Drive backup safely cleaned":backup.last_error||backup.broadcast_id}</p>{backup.status==="staging"?<div className="mt-2 space-y-2"><input className="block w-full text-xs" type="file" accept="video/mp4,video/webm,video/quicktime" onChange={e=>{setLiveBackupTarget(backup.id);setLiveBackupFile(e.target.files?.[0]??null);}}/><Btn className="w-full" tone="ghost" disabled={uploadBusy||!liveBackupFile||liveBackupTarget!==backup.id} onClick={()=>void resumeLiveBackup(backup)}>Resume live backup to Drive</Btn></div>:null}{backup.status==="failed"?<p className="mt-2 text-xs text-miss">{backup.last_error||"Live backup requires attention. Keep the original local recording."}</p>:null}</div>)}{!visibleUploadJobs.length&&!visibleLiveBackups.length?<p className="text-sm text-muted">No {uploadFilter==="pending"?"pending":uploadFilter==="completed"?"successful":"failed"} uploads.</p>:null}{uploadMessage?<p role="status" className="text-xs text-muted">{uploadMessage}</p>:null}</section>:null}
      {filtered.length > 0 ? <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-card p-2 shadow-sm">
        <span className="mr-auto text-xs font-bold">{selected.length ? `${selected.length} selected` : "Hold a notification to select it"}</span>
        <Btn tone="ghost" disabled={busy} onClick={() => setSelected(allFilteredSelected ? [] : Array.from(new Set([...selected, ...filtered.map(keyOf)])))}>{allFilteredSelected ? "Unselect all" : "Select all"}</Btn>
        {selected.length ? <>
          <Btn tone="paper" disabled={busy || !selectedItems.some((item) => !item.read_at)} onClick={() => void runBulkAction("read")}><CheckCheck size={15}/>Mark as read</Btn>
          <Btn tone="miss" disabled={busy} onClick={() => void runBulkAction("delete")}><Trash2 size={15}/>Delete</Btn>
          <Btn tone="ghost" disabled={busy} onClick={() => setSelected([])}>Cancel</Btn>
        </> : null}
      </div> : null}
      {announcementLoading && !inbox.length ? <p className="rounded-xl border border-dashed border-line p-4 text-sm text-muted">Loading notifications…</p> : null}
      <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
      {filtered.map((item) => {
        const key = keyOf(item); const isSelected = selected.includes(key);
        const critical = item.severity === "critical";
        return <div key={key} className={critical ? "border-l-4 border-red-600 bg-red-950/10 px-3 py-2" : !item.read_at ? "border-l-4 border-clinic bg-clinic/5 px-3 py-2" : isSelected ? "border-l-4 border-clinic bg-clinic/5 px-3 py-2" : "border-l-4 border-transparent px-3 py-2"}>
          <div className="flex items-start gap-2" onPointerDown={() => beginHold(key)} onPointerUp={cancelHold} onPointerLeave={cancelHold} onContextMenu={(event) => event.preventDefault()}>
            {selected.length ? <button type="button" aria-label={isSelected ? "Unselect notification" : "Select notification"} aria-pressed={isSelected} className={`mt-1 grid size-7 shrink-0 place-items-center rounded-full border ${isSelected ? "border-clinic bg-clinic text-white" : "border-line bg-paper"}`} onClick={() => toggleSelected(key)}>{isSelected ? <Check size={16}/> : null}</button> : null}
            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => { if (held.current) { held.current = false; return; } if (selected.length) toggleSelected(key); else push({ name: "notification-detail", id: item.id, source: item.source }); }}>
              <div className="flex items-start justify-between gap-2"><span className="font-semibold">{item.title}</span><span className="flex shrink-0 items-center gap-1">
                {critical ? <span className="rounded-full bg-red-600 px-2 py-1 text-[10px] font-black text-white">UPLOAD FAILED</span> : item.important ? <span className="rounded-full bg-miss/10 px-2 py-1 text-[10px] font-bold text-miss">IMPORTANT</span> : null}
                {!item.read_at ? <span className="inline-flex items-center gap-1 rounded-full bg-clinic px-2 py-1 text-[10px] font-extrabold text-white"><span className="size-1.5 rounded-full bg-white"/>UNREAD</span> : <span className="rounded-full bg-paper px-2 py-1 text-[10px] font-semibold text-muted">READ</span>}
              </span></div>
              <p className="mt-1 text-xs text-muted">{item.category} · {item.created_at ? new Date(item.created_at).toLocaleString() : ""}</p>
              {selected.length ? <p className="mt-1 text-[10px] font-semibold text-clinic">{isSelected ? "Selected" : "Tap to select"}</p> : null}
            </button>
          </div>
        </div>;
      })}
      </div>
      {!announcementLoading && !filtered.length && !announcementError && securityState !== "loading" ? <p className="rounded-xl border border-dashed border-line p-4 text-sm text-muted">No notifications in this tab yet.</p> : null}
    </div>
  );
}

export function NotificationDetailScreen({ id, source = "announcement" }: { id: string; source?: "announcement" | "security" }) {
  const push = useClinic((s) => s.push);
  const me = useClinic((s) => s.me());
  const [notice, setNotice] = useState<Record<string, unknown> | null>(null);
  const [securityNotice, setSecurityNotice] = useState<ClinicSecurityNotice | null>(null);
  const [reported, setReported] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reporting, setReporting] = useState(false);
  const [tttResponseState, setTttResponseState] = useState("");
  const [tttResponseBusy, setTttResponseBusy] = useState(false);
  const [competitionResponseState, setCompetitionResponseState] = useState("");
  const [competitionResponseBusy, setCompetitionResponseBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError("");
      if (source === "security") {
        if (!supabase) { setError("Sign in to view this account alert."); setLoading(false); return; }
        const { data, error: invokeError } = await supabase.functions.invoke("clinic-security-notifications", { body: { action: "list" } });
        if (invokeError) { setError("This account alert could not be loaded."); setLoading(false); return; }
        const rows = Array.isArray(data?.notifications) ? data.notifications as ClinicSecurityNotice[] : [];
        const selected = rows.find((row) => row.id === id) ?? null;
        if (!selected) { setError("This notification is no longer available."); setLoading(false); return; }
        if (!active) return;
        setSecurityNotice(selected);
        setReported(Array.isArray(data?.reported_notification_ids) && data.reported_notification_ids.includes(id));
        if (!selected.read_at) {
          const { error: readError } = await supabase.functions.invoke("clinic-security-notifications", { body: { action: "mark_read", notification_id: id } });
          if (!readError && active) setSecurityNotice((current) => current ? { ...current, read_at: new Date().toISOString() } : current);
        }
      } else {
        try {
          const result = await listClinicNotifications();
          const selected = result.notifications.find((row) => String(row.id) === id) ?? null;
          if (!selected) { setError("This notification is no longer available."); setLoading(false); return; }
          if (!active) return;
          setNotice(selected);
          if (!selected.read_at) {
            await markClinicNotificationRead(id);
            if (active) setNotice((current) => current ? { ...current, read_at: new Date().toISOString() } : current);
          }
        } catch (cause) {
          if (active) setError(cause instanceof Error ? cause.message : "This notification could not be loaded.");
        }
      }
      if (active) {
        setLoading(false);
        window.dispatchEvent(new Event("mc-notifications-updated"));
      }
    };
    void load();
    return () => { active = false; if ("speechSynthesis" in window) window.speechSynthesis.cancel(); };
  }, [id, source]);

  const respondToCompetitionPreparation = async (response:"yes"|"no") => {
    if (!supabase || competitionResponseBusy || !notice) return;
    const payload = notice.payload && typeof notice.payload === "object" ? notice.payload as Record<string,unknown> : {};
    const competitionId = String(payload.competition_id ?? "");
    if (!competitionId) return;
    const date = new Date(String(notice.created_at ?? ""));
    const parts = new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
    const reminderDate = parts.find((part)=>part.type==="year")!.value+"-"+parts.find((part)=>part.type==="month")!.value+"-"+parts.find((part)=>part.type==="day")!.value;
    setCompetitionResponseBusy(true); setCompetitionResponseState("");
    const {error:responseError}=await supabase.rpc("mc_competition_respond_preparation",{
      p_competition_id:competitionId,p_stage_id:payload.stage_id?String(payload.stage_id):null,
      p_reminder_date:reminderDate,p_response:response,
    });
    setCompetitionResponseBusy(false);
    setCompetitionResponseState(responseError?responseError.message:(response==="yes"?"Yes — preparation confirmed.":"No — preparation not yet started."));
  };

  const reportSecurityNotice = async () => {
    if (!supabase || reported || reporting) return;
    setReporting(true);
    const { error: reportError } = await supabase.functions.invoke("clinic-security-notifications", { body: { action: "report", notification_id: id } });
    setReporting(false);
    if (reportError) { setError("The report could not be sent. Please try again."); return; }
    setReported(true);
  };

  if (loading) return <div className="rounded-2xl border border-line bg-card p-4 text-sm text-muted">Opening notification…</div>;
  if (error && !notice && !securityNotice) return <Card><p role="alert" className="text-sm text-miss">{error}</p></Card>;

  if (source === "security" && securityNotice) {
    const notice = securityNotice;
    return (
      <div className="space-y-3">
        <div className="rounded-2xl border border-miss/40 bg-miss/5 p-4">
          <div className="flex items-center gap-2"><ShieldAlert className="size-5 text-miss" /><span className="text-xs font-bold uppercase tracking-wide text-miss">Account security alert</span></div>
          <h2 className="mt-2 text-xl font-bold text-navy">{securityNotice.event_type === "pin_login_locked" ? "Account temporarily locked" : "Unsuccessful sign-in attempt"}</h2>
          <p className="mt-2 text-xs text-muted">{new Date(securityNotice.created_at).toLocaleString()}</p>
          <p className="mt-4 text-sm">Failed attempts: {notice.failed_attempt_count}</p>
          {securityNotice.locked_until ? <p className="mt-2 text-sm font-semibold text-miss">Locked until {new Date(securityNotice.locked_until).toLocaleString()}</p> : null}
          <p className="mt-3 text-xs text-muted">{securityNotice.read_at ? "You have viewed this alert." : "This alert is unread."}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!reported ? <Btn tone="miss" disabled={reporting} onClick={() => void reportSecurityNotice()}>{reporting ? "Sending report…" : "Report to Admin"}</Btn> : <span className="self-center text-xs font-semibold text-clinic">Reported to Admin</span>}
          <Btn tone="ghost" onClick={() => push({ name: "admin" })}>Open PIN recovery queue</Btn>
        </div>
        {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
      </div>
    );
  }

  if (!notice) return null;
  const payload = notice.payload && typeof notice.payload === "object" ? notice.payload as Record<string, unknown> : {};
  const payloadType = String(payload.type ?? "");
  const tttAlarm = payload.kind === "ttt_alarm" && Number.isInteger(Number(payload.day)) && Number.isInteger(Number(payload.hour));
  const tttDueDate = (() => {
    const stored=String(payload.due_date??"");
    if(/^\\d{4}-\\d{2}-\\d{2}$/.test(stored))return stored;
    const date = new Date(String(notice.created_at ?? ""));
    if (Number.isNaN(date.getTime())) return new Date().toLocaleDateString("en-CA", { timeZone:"Africa/Lagos" });
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone:"Africa/Lagos", year:"numeric", month:"2-digit", day:"2-digit" }).formatToParts(date);
    return parts.find((part)=>part.type==="year")!.value+"-"+parts.find((part)=>part.type==="month")!.value+"-"+parts.find((part)=>part.type==="day")!.value;
  })();
  const respondToTttAlarm = async (response:"yes"|"no"|"snooze") => {
    if (tttResponseBusy) return;
    if(response==="snooze"){
      if(!me)return;
      setTttResponseBusy(true);setTttResponseState("");
      window.dispatchEvent(new CustomEvent("mc-ttt-snooze-from-notification",{detail:{
        day:Number(payload.day),hour:Number(payload.hour),dueDate:tttDueDate,
        task:String(payload.activity??"your scheduled task")+(payload.subject?" · "+String(payload.subject):""),
        target:String(payload.target??""),
      }}));
      setTttResponseBusy(false);setTttResponseState("Alarm snoozed · 0 points.");
      window.dispatchEvent(new Event("mc-notifications-updated"));
      return;
    }
    if(!supabase)return;
    setTttResponseBusy(true);setTttResponseState("");
    const result=await supabase.rpc("mc_ttt_respond_to_alarm",{p_day:Number(payload.day),p_hour:Number(payload.hour),p_due_date:tttDueDate,p_response:response});
    setTttResponseBusy(false);
    if(result.error){setTttResponseState(result.error.message);return;}
    setTttResponseState(response==="yes"?"Completed · 1 point awarded.":"Not completed · 0 points.");
    window.dispatchEvent(new Event("mc-notifications-updated"));
  };
  const detailTitle = /ttt|timetable|alarm|reminder/i.test(String(notice.category ?? "") + " " + payloadType) ? "TTT" : String(notice.title ?? "Announcement").replace(/^Mathematics Clinic\s*(?:[·:—-]\s*)?/i, "").trim() || "Notification";
  return (
    <div className="space-y-3">
      <Card>
        <div className="flex items-center justify-between gap-2"><p className="text-xs font-bold uppercase tracking-wide text-clinic">{String(notice.category ?? "General")}</p>{notice.is_important === true || payload.is_important === true ? <span className="rounded-full bg-miss/10 px-2 py-1 text-[10px] font-bold text-miss">IMPORTANT</span> : null}</div>
        <h2 className="mt-2 font-display text-2xl text-navy">{detailTitle}</h2>
        <p className="mt-2 text-xs text-muted">{notice.created_at ? new Date(String(notice.created_at)).toLocaleString() : ""}</p>
        <div className="mt-4 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink">{String(notice.body ?? "")}</div>
        {(payloadType==="chat_room_invitation"||payloadType==="student_advice_invitation") ? <section className="mt-4 rounded-2xl border-2 border-clinic bg-clinic/5 p-3">
          <p className="font-extrabold">You have been invited to a room</p>
          <p className="mt-1 text-sm">This invitation gives you temporary access to {String(payload.room_title??(payload.room_association==="student"?"Math Room":payload.room_association==="parent"?"Parents' Room":"the invited room"))}.</p>
          <button onClick={()=>push({name:"assoc",id:String(payload.room_association??"student")})} className="mt-3 min-h-11 w-full rounded-xl bg-clinic px-3 text-sm font-bold text-white">Open invited room</button>
        </section> : null}
        {payloadType === "competition_preparation" ? <section className="mt-4 rounded-2xl border-2 border-clinic bg-clinic/5 p-3">
          <p className="text-sm font-extrabold">Have you started preparing for this competition?</p>
          <p className="mt-1 text-xs text-muted">Your answer is saved once for this reminder.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button disabled={competitionResponseBusy} onClick={()=>void respondToCompetitionPreparation("yes")} className="min-h-12 rounded-xl bg-green-700 px-3 text-sm font-extrabold text-white">Yes</button>
            <button disabled={competitionResponseBusy} onClick={()=>void respondToCompetitionPreparation("no")} className="min-h-12 rounded-xl bg-red-700 px-3 text-sm font-extrabold text-white">No</button>
          </div>
          {competitionResponseState ? <p role="status" className="mt-3 text-xs font-bold">{competitionResponseState}</p> : null}
          <button className="mt-3 min-h-10 w-full rounded-xl border border-line bg-card px-3 text-sm font-semibold" onClick={()=>push({name:"comp",kind:"general"})}>Open competition</button>
        </section> : null}
        {tttAlarm ? <section className="mt-4 rounded-2xl border-2 border-amber-400 bg-amber-50 p-3 text-amber-950">
          {payload.responded===true ? <p className="text-sm font-extrabold">Response recorded: {payload.response==="yes"?"Yes — task completed.":"No — task not completed."} {Number(payload.points??0)} point(s) awarded.</p> : <>
            <p className="text-sm font-extrabold">Were you able to complete this task?</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <button disabled={tttResponseBusy||tttResponseState.startsWith("Completed")||tttResponseState.startsWith("Not completed")} onClick={()=>void respondToTttAlarm("yes")} className="min-h-12 rounded-xl bg-green-700 px-2 text-sm font-extrabold text-white">Yes</button>
              <button disabled={tttResponseBusy||tttResponseState.startsWith("Completed")||tttResponseState.startsWith("Not completed")} onClick={()=>void respondToTttAlarm("no")} className="min-h-12 rounded-xl bg-red-700 px-2 text-sm font-extrabold text-white">No</button>
              <button disabled={tttResponseBusy} onClick={()=>void respondToTttAlarm("snooze")} className="min-h-12 rounded-xl border border-amber-800 bg-amber-100 px-2 text-sm font-extrabold text-amber-950">Snooze</button>
            </div>
          </>}
          {payload.snoozed===true&&!payload.responded ? <p className="mt-2 text-xs font-bold">Alarm snoozed · 0 points earned.</p> : null}
          {tttResponseState ? <p role="status" className="mt-3 text-xs font-bold">{tttResponseState}</p> : null}
        </section> : null}
        <p className="mt-4 text-[11px] font-semibold text-muted">{notice.read_at ? "Read" : "Unread"}</p>
      </Card>
      {["family_link_request","parent_task","parent_task_completed","family_link_confirmed"].includes(payloadType) ? <Btn tone="ghost" className="w-full" onClick={() => push({ name: "parents" })}>Open Parents / Children</Btn> : null}
      {["mentor_link_request","mentor_task","mentor_task_completed","mentor_link_confirmed","mentor_link_ended"].includes(payloadType) ? <Btn tone="ghost" className="w-full" onClick={() => push({ name: "mentees" })}>Open Teachers / Mentees</Btn> : null}
      {payloadType === "pin_recovery" ? <Btn tone="ghost" className="w-full" onClick={() => push({ name: "admin" })}>Open PIN recovery queue</Btn> : null}
      {payloadType === "ttt_schedule_updated" ? <Btn tone="ghost" className="w-full" onClick={() => push({ name: "ttt" })}>Open TTT timetable</Btn> : null}
      {error ? <p role="alert" className="text-sm text-miss">{error}</p> : null}
    </div>
  );
}

export function DirectoryScreen() {
  const me = useClinic((s) => s.me());
  const [query, setQuery] = useState("");
  const [clinicContacts, setClinicContacts] = useState<ClinicDirectoryContact[]>([]);
  const [contactsState, setContactsState] = useState<"loading" | "ready" | "error">("loading");
  const [contactsError, setContactsError] = useState("");
  const [selectedContact, setSelectedContact] = useState<string | null>(null);
  const [activeCall, setActiveCall] = useState<{id:string;mediaMode:"audio"|"video"}|null>(null);
  const [callBusy, setCallBusy] = useState(false);
  const [callError, setCallError] = useState("");
    useEffect(() => {
    let active = true;
    void getClinicDirectory().then((result) => {
      if (!active) return;
      if (result.ok) { setClinicContacts(result.contacts); setContactsState("ready"); }
      else { setContactsError(result.error); setContactsState("error"); }
    });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!activeCall || !supabase) return;
    let active = true;
    const poll = async () => {
      const { data, error } = await supabase!.functions.invoke("care-live", { method: "GET" });
      if (!active || error || !data) return;
      const current = data as {call?:{id:string;status:string}|null};
      if (!current.call || current.call.id !== activeCall.id) setActiveCall(null);
    };
    const timer = window.setInterval(() => void poll(), 2000);
    void poll();
    return () => { active = false; window.clearInterval(timer); };
  }, [activeCall?.id]);
  const startDirectCall = async (contact: ClinicDirectoryContact, mediaMode: "audio"|"video") => {
    if (!contact.user_id || !supabase) { setCallError("This account is not linked to a secure call identity yet."); return; }
    setCallBusy(true); setCallError("");
    try {
      const { data, error } = await supabase.functions.invoke("care-live", { body: { op:"dial", callee_user_id:contact.user_id, media_mode:mediaMode } });
      if (error) throw new Error(error.message || "The call could not be started.");
      if (data?.error) throw new Error(String(data.error));
      if (!data?.id) throw new Error("The call invitation was not created.");
      setActiveCall({id:String(data.id),mediaMode:data.mediaMode === "video" ? "video" : mediaMode});
    } catch (error) { setCallError(error instanceof Error ? error.message : "The call could not be started."); }
    finally { setCallBusy(false); }
  };
  const endDirectCall = async () => {
    const callId = activeCall?.id;
    if (callId && supabase) await supabase.functions.invoke("care-live", { body:{op:"end",id:callId} });
    setActiveCall(null);
  };
  const needle = query.trim().toLowerCase();
  const compactNeedle = needle.replace(/\\s+/g, "");
  const contactRows = clinicContacts.filter((contact) =>
    !needle || contact.full_name.toLowerCase().includes(needle) ||
    contact.clinic_id.toLowerCase().includes(compactNeedle) ||
    contact.phone.replace(/\\s+/g, "").includes(compactNeedle)
  );
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Find a person</h2>
      <p className="text-sm text-muted">Search the registered Mathematics Clinic directory. Phone numbers are shown only when sharing is permitted.</p>
      <Field value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, Clinic ID, or phone number" aria-label="Search Clinic contacts" />
      {contactsState === "loading" ? <p className="text-sm text-muted">Loading registered contacts…</p> : null}
      {contactsState === "error" ? <p role="alert" className="text-sm text-miss">{contactsError}</p> : null}
      {callError ? <p role="alert" className="text-sm text-miss">{callError}</p> : null}
      {activeCall ? <CallScreen id="staff" requestId={activeCall.id} autoJoin initialMode={activeCall.mediaMode} onEnd={() => void endDirectCall()} /> : null}
      {contactsState === "ready" ? (
        <Card>
          <p className="font-semibold">Registered Clinic contacts · {clinicContacts.length}</p>
          {contactRows.length === 0 ? <p className="mt-2 text-sm text-muted">{needle ? "No registered contact matches that search." : "No available Clinic contacts have added a phone number yet."}</p> : null}
          <div className="mt-2 space-y-2">
            {contactRows.map((contact) => {
              const canCall = Boolean(contact.can_call && contact.user_id && contact.user_id !== me?.id);
              return <div key={contact.clinic_id} className="rounded-xl border border-line p-3">
                <button type="button" className="flex w-full items-center gap-3 text-left" onClick={() => setSelectedContact(selectedContact===contact.clinic_id?null:contact.clinic_id)}>
                  {contact.profile_photo_url?<img src={contact.profile_photo_url} alt="" className="size-12 rounded-full object-cover"/>:<span className="flex size-12 items-center justify-center rounded-full bg-mist font-bold text-clinic">{contact.full_name.slice(0,1)}</span>}
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{contact.full_name}</span><span className="block text-xs text-muted">{contact.clinic_id} · {contact.role}{contact.state ? ` · ${contact.state}` : ""}</span><span className="mt-1 block text-sm tabular-nums">{contact.phone}</span></span>
                  <span className="text-xs font-bold text-clinic">{selectedContact===contact.clinic_id?"Close":"View profile"}</span>
                </button>
                {selectedContact===contact.clinic_id?<div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-mist p-3 text-xs">
                  <p><b>Gender:</b> {contact.gender||"Not provided"}</p><p><b>Age:</b> {contact.age??"Not provided"}</p>
                  <p><b>Academic level:</b> {contact.academic_level??"Not provided"}</p><p><b>Track:</b> {contact.academic_track||"Not provided"}</p>
                  <p><b>State:</b> {contact.state||"Not provided"}</p><p><b>Country:</b> {contact.country||"Not provided"}</p>
                  {contact.email?<p className="col-span-2 break-all"><b>Email:</b> {contact.email}</p>:null}
                  {contact.created_at?<p className="col-span-2"><b>Registered:</b> {new Date(contact.created_at).toLocaleDateString("en-NG")}</p>:null}
                  <p className="col-span-2 text-muted">Private PIN and authentication details are never displayed.</p>
                </div>:null}
                {canCall ? <div className="mt-2 grid grid-cols-2 gap-2">
                  <Btn tone="ghost" disabled={callBusy || Boolean(activeCall)} onClick={() => void startDirectCall(contact,"audio")}><Phone className="mr-1 inline size-4"/>Audio call</Btn>
                  <Btn tone="ghost" disabled={callBusy || Boolean(activeCall)} onClick={() => void startDirectCall(contact,"video")}><Video className="mr-1 inline size-4"/>Video call</Btn>
                </div> : null}
                <div className="mt-2 flex gap-2"><a className="rounded-xl border border-clinic px-3 py-2 text-sm font-semibold text-clinic" href={`tel:${contact.phone.replace(/[^0-9+]/g, "")}`} aria-label={`Call ${contact.full_name}`}>Phone call</a></div>
              </div>;
            })}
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
  const visibleAssociations = ASSOCS.filter((assoc) => assoc.id !== "managers" && assoc.id !== "student" && me && canAccessAssociation(me.role, assoc.id, Boolean(me.subAdmin)));
  const [staffContacts, setStaffContacts] = useState<Array<{user_id:string;full_name:string;role:string}>>([]);
  const [staffRooms, setStaffRooms] = useState<Array<{room_id:string;room_title:string}>>([]);
  useEffect(() => {
    if (me?.role !== "lead" || !supabase) return;
    let active = true;
    void Promise.all([
      supabase.rpc("mc_staff_chat_contacts"),
      supabase.rpc("mc_list_managers_association_rooms"),
    ]).then(([contacts, rooms]) => {
      if (!active) return;
      if (!contacts.error) setStaffContacts(Array.isArray(contacts.data) ? contacts.data as typeof staffContacts : []);
      if (!rooms.error) setStaffRooms(Array.isArray(rooms.data) ? rooms.data as typeof staffRooms : []);
    });
    return () => { active = false; };
  }, [me?.id, me?.role]);
  return (
    <div className="space-y-3">
      <h2 className="font-display text-3xl text-navy">Associations</h2>
      {visibleAssociations.map((assoc) => (
        <button key={assoc.id} className="w-full rounded-card border border-line bg-card p-4 text-left shadow-sm" onClick={() => push({ name: "assoc", id: assoc.id })}>
          <span className="font-semibold">{assoc.title}</span>
          <span className="mt-1 block text-sm text-muted">{assoc.line}</span>
        </button>
      ))}
      {me?.role === "lead" ? <Card>
        <h3 className="font-semibold">Managers Association rooms</h3>
        <p className="mt-1 text-xs text-muted">Only rooms authorised for your management account are shown.</p>
        {staffRooms.map((room) => <button key={room.room_id} className="mt-2 flex w-full items-center justify-between rounded-xl border border-line p-3 text-left" onClick={() => push({name:"assoc",id:room.room_id})}>
          <span className="text-sm font-semibold">{room.room_title}</span><span className="text-xs text-muted">Open room</span>
        </button>)}
        {staffRooms.length===0 ? <p className="mt-2 text-xs text-muted">No management rooms are assigned to this account.</p> : null}
      </Card> : null}
      {me?.role === "lead" ? <Card>
        <h3 className="font-semibold">Direct management messages</h3>
        <p className="mt-1 text-xs text-muted">Private messages with authorised Director, Lead Admin, Admin and Manager accounts.</p>
        {staffContacts.map((contact) => <button key={contact.user_id} className="mt-2 flex w-full items-center justify-between rounded-xl border border-line p-3 text-left" onClick={() => push({name:"assoc",id:"staff:"+contact.user_id})}>
          <span className="text-sm font-semibold">{contact.full_name}</span><span className="text-xs text-muted">{contact.role.replace("_"," ")}</span>
        </button>)}
        {staffContacts.length===0 ? <p className="mt-2 text-xs text-muted">No other authorised management accounts are available.</p> : null}
      </Card> : null}
    </div>
  );
}

type ChatRoomMeeting={id:string;purpose:string;starts_at:string;leader_label:string;status:string};
type ChatRoomSettings = {
  anonymous_mode:boolean; pinning_enabled:boolean; can_manage:boolean; admin_label_enabled:boolean;
  chat_enabled:boolean; voice_enabled:boolean; speech_to_text_enabled:boolean; file_upload_enabled:boolean;
  student_chat_mode:"scheduled"|"always"|"off"; student_chat_start:string; student_chat_end:string;
};
type AssociationMessage = {
  id: string;
  sender_user_id: string | null;
  sender_name: string;
  sender_is_admin?: boolean;
  body: string;
  voice_path: string | null;
  voice_seconds: number | null;
  created_at: string;
  voice_url?: string;
  anonymous_at_send?: boolean;
  identity_revealed?: boolean;
  starred?: boolean;
  pinned_for_me?: boolean;
  tag?: string | null;
  pinned_for_everyone?: boolean;
  highlighted?: boolean;
  read_receipts?: { readers: { user_id: string; name: string; read_at: string }[]; recipient_count: number };
};
type ChatAttachment = { id:string; message_id:string; room_id:string; sender_user_id:string; storage_path:string; file_name:string; mime_type:string; size_bytes:number; signedUrl?:string|null };
type SavedClinicContact = {id:string;contact_user_id:string|null;clinic_id:string|null;display_name:string;phone:string|null};

export function AssocScreen({ id }: { id: string }) {
  const me = useClinic((s) => s.me());
  const push = useClinic((s) => s.push);
  const pop = useClinic((s) => s.pop);
  const stackDepth = useClinic((s) => s.stacks[s.activeTab]?.length ?? 1);
  const goBack = () => {
    if (stackDepth > 1) pop();
    else window.dispatchEvent(new Event("backbutton"));
  };
  const isStaffDirect = id.startsWith("staff:");
  const isManagersRoom = id === "managers" || id.startsWith("managers:");
  const isMathRoom = id === "student" || id === "teacher" || id === "parent";
  const isManagement = ["director", "lead", "lead_admin", "admin", "manager"].includes(me?.role ?? "");
  const assoc = ASSOCS.find((item) => item.id === id);
  const [messages, setMessages] = useState<AssociationMessage[]>([]);
  const [conversationId, setConversationId] = useState("");
  const [userId, setUserId] = useState("");
  const [text, setText] = useState("");
  const [voiceClip, setVoiceClip] = useState<{ data: string; seconds: number } | null>(null);
  const [fileDrafts,setFileDrafts]=useState<File[]>([]);
  const [attachmentMenuOpen,setAttachmentMenuOpen]=useState(false);
  const [attachmentCategory,setAttachmentCategory]=useState<"all"|"images"|"videos"|"audio"|"documents">("all");
  const [chatAttachments,setChatAttachments]=useState<Record<string,ChatAttachment[]>>({});
  const filePicker=useRef<HTMLInputElement|null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [sendFailed, setSendFailed] = useState(false);
  const [error, setError] = useState("");
  const listEnd = useRef<HTMLDivElement | null>(null);
  const [broadcast, setBroadcast] = useState<ClinicLiveBroadcast | null>(null);
  const [roomSettings, setRoomSettings] = useState<ChatRoomSettings | null>(null);
  const [meetings,setMeetings]=useState<ChatRoomMeeting[]>([]);
  const [roomView,setRoomView]=useState<"chat"|"meeting"|"audio"|"video"|"contacts">("chat");
  const [savedContacts,setSavedContacts]=useState<SavedClinicContact[]>([]);
  const [directoryContacts,setDirectoryContacts]=useState<ClinicDirectoryContact[]>([]);
  const [contactSearch,setContactSearch]=useState("");
  const [newContactName,setNewContactName]=useState("");
  const [newContactPhone,setNewContactPhone]=useState("");
  const [contactsBusy,setContactsBusy]=useState(false);
  const [meetingPurpose,setMeetingPurpose]=useState("");
  const [meetingAt,setMeetingAt]=useState("");
  const [meetingLeader,setMeetingLeader]=useState("");
  const [speakerClinicId,setSpeakerClinicId]=useState("");
  const [meetingBusy,setMeetingBusy]=useState(false);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedMessageIds, setSelectedMessageIds] = useState<string[]>([]);
  const [messageInfo, setMessageInfo] = useState<AssociationMessage | null>(null);
  const [receiptRows, setReceiptRows] = useState<Array<{message_id:string;recipient_count:number;readers:Array<{user_id:string;name:string;read_at:string}>}>>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [tagEditing, setTagEditing] = useState(false);
  const pressTimer = useRef<number | null>(null);
  const voiceUrls = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    let active = true;
    const specificAudience = id === "student" || id === "parent" || id === "teacher" ? id as ClinicLiveAudience : null;
    const refreshBroadcast = async () => {
      const [all, specific] = await Promise.all([
        loadClinicLiveBroadcast("all"),
        specificAudience ? loadClinicLiveBroadcast(specificAudience) : Promise.resolve(null),
      ]);
      if (active) setBroadcast(specific && (specific.youtube_video_id || specific.scheduled_at || specific.is_live) ? specific : all ?? specific);
    };
    void refreshBroadcast().catch(() => undefined);
    const stop = watchClinicLiveBroadcast((value) => {
      if (active && (value.audience === "all" || value.audience === specificAudience)) void refreshBroadcast().catch(() => undefined);
    });
    return () => { active = false; stop(); };
  }, [id]);

  const refresh = useCallback(async () => {
    const client = supabase;
    if (!client) throw new Error("Mathematics Group is temporarily unavailable.");
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth.user) throw new Error("Sign in to open this group.");
    setUserId(auth.user.id);
    const opened = isStaffDirect
      ? await client.rpc("mc_start_staff_direct_conversation", { p_other_user_id: id.slice(6) })
      : isManagersRoom
        ? await client.rpc("mc_open_managers_association", { p_department_key: id.startsWith("managers:") ? id.slice(9) : null })
        : await client.rpc("mc_open_association_conversation", { p_association_id: id });
    if (opened.error) throw opened.error;
    const roomId = String(opened.data);
    setConversationId(roomId);
    const settings = await client.rpc("mc_get_chat_room_settings", { p_room_id: roomId });
    if (!settings.error && settings.data) setRoomSettings(settings.data as ChatRoomSettings);
    const listed = (isStaffDirect || isManagersRoom)
      ? await client.rpc("mc_list_staff_chat_messages", { p_conversation_id: roomId })
      : await client.rpc("mc_list_association_messages", { p_association_id: id });
    const data = listed.data;
    const messagesError = listed.error;
    if (messagesError) throw messagesError;
    const rows = (Array.isArray(data) ? data : []) as AssociationMessage[];
    // Voice notes remain unloaded until a member chooses to listen or download them.
    setMessages(rows);
    if(rows.length){const attachmentResult=await client.from("mc_chat_attachments").select("id,message_id,room_id,sender_user_id,storage_path,file_name,mime_type,size_bytes").eq("room_id",roomId).in("message_id",rows.map(row=>row.id));if(!attachmentResult.error){const grouped:Record<string,ChatAttachment[]>={};const items=(attachmentResult.data??[]) as ChatAttachment[];const signed=items.length?await client.storage.from("mc-quick-share").createSignedUrls(items.map(item=>item.storage_path),3600):{data:[]};items.forEach((item,index)=>{const next={...item,signedUrl:signed.data?.[index]?.signedUrl};(grouped[item.message_id]??=[]).push(next);});setChatAttachments(grouped);}}else setChatAttachments({});
    await client.rpc("mc_mark_chat_room_read", { p_room_id: roomId });
    const receiptResult = await client.rpc("mc_get_chat_message_receipts", { p_room_id: roomId });
    if (!receiptResult.error) setReceiptRows(Array.isArray(receiptResult.data) ? receiptResult.data as typeof receiptRows : []);
    const meetingResult=await client.rpc("mc_list_chat_room_meetings",{p_room_id:roomId});
    if(!meetingResult.error)setMeetings(Array.isArray(meetingResult.data)?meetingResult.data as ChatRoomMeeting[]:[]);
    window.dispatchEvent(new Event("mc-chat-unread-updated"));
  }, [id]);

  useEffect(() => {
    if (!me || ((id.startsWith("staff:") || id === "managers" || id.startsWith("managers:")) ? !isManagement : !canAccessAssociation(me.role, id, Boolean(me.subAdmin)))) return;
    let active = true;
    setLoading(true);
    setConversationId("");
    setRoomSettings(null);
    setSelectedMessageId(null);
    setMessageInfo(null);
    setMessages([]);
    void refresh().then(() => { if (active) setError(""); })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Mathematics Group could not be opened."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [me?.id, id, refresh]);

  useEffect(() => {
    const client=supabase;
    if (!client || !conversationId) return;
    let active=true;
    const refreshReceipts=async()=>{const result=await client.rpc("mc_get_chat_message_receipts",{p_room_id:conversationId});if(active&&!result.error)setReceiptRows(Array.isArray(result.data)?result.data as typeof receiptRows:[]);};
    void refreshReceipts();
    const timer=window.setInterval(()=>void refreshReceipts(),8000);
    return()=>{active=false;window.clearInterval(timer);};
  },[conversationId]);

  useEffect(() => {
    const client = supabase;
    if (!client || !conversationId) return;
    let active = true;
    const refreshRoom = () => {
      if (active && document.visibilityState === "visible") void refresh().catch(() => undefined);
    };
    const channel = client.channel("chat:" + conversationId, { config: { private: true } })
      .on("broadcast", { event: "message_changed" }, refreshRoom)
      .subscribe();
    const fallback = window.setInterval(refreshRoom, 30000);
    window.addEventListener("focus", refreshRoom);
    return () => {
      active = false;
      window.clearInterval(fallback);
      window.removeEventListener("focus", refreshRoom);
      void client.removeChannel(channel);
    };
  }, [conversationId, refresh]);

  useEffect(() => { listEnd.current?.scrollIntoView({ behavior: "smooth" }); }, [messages.length]);

  const setAnonymity = async () => {
    if (!supabase || !conversationId || !roomSettings?.can_manage) return;
    const result = await supabase.rpc("mc_set_chat_room_anonymity", { p_room_id: conversationId, p_enabled: !roomSettings.anonymous_mode });
    if (result.error) { setError(result.error.message); return; }
    setRoomSettings(result.data as ChatRoomSettings);
  };

  const clearRoomPins = async () => {
    if (!supabase || !conversationId || !roomSettings?.can_manage) return;
    const result=await supabase.rpc("mc_clear_chat_room_pins",{p_room_id:conversationId});
    if(result.error){setError(result.error.message);return;}
    setError("");await refresh();
  };

  const setPinning = async () => {
    if (!supabase || !conversationId || !roomSettings?.can_manage) return;
    const result = await supabase.rpc("mc_set_chat_room_pinning", { p_room_id: conversationId, p_enabled: !roomSettings.pinning_enabled });
    if (result.error) { setError(result.error.message); return; }
    setRoomSettings(result.data as ChatRoomSettings);
  };

  const setChatControls = async (patch: Partial<ChatRoomSettings>) => {
    if (!supabase || !conversationId || !roomSettings?.can_manage) return;
    const next={...roomSettings,...patch};
    const result=await supabase.rpc("mc_set_chat_room_controls",{
      p_room_id:conversationId,p_chat_enabled:next.chat_enabled,p_voice_enabled:next.voice_enabled,
      p_speech_to_text_enabled:next.speech_to_text_enabled,
      p_student_chat_mode:id==="student"?next.student_chat_mode:null,
      p_student_chat_start:id==="student"?next.student_chat_start:null,
      p_student_chat_end:id==="student"?next.student_chat_end:null,
      p_admin_label_enabled:next.admin_label_enabled,p_file_upload_enabled:next.file_upload_enabled,
    });
    if(result.error){setError(result.error.message);return;}
    setRoomSettings(result.data as ChatRoomSettings);
  };
  const studentTimeParts=new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Lagos",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
  const studentNow=(studentTimeParts.find((part)=>part.type==="hour")?.value??"00")+":"+(studentTimeParts.find((part)=>part.type==="minute")?.value??"00");
  const studentChatOpen=id!=="student" || !roomSettings || roomSettings.student_chat_mode==="always"
    || (roomSettings.student_chat_mode==="scheduled" && studentNow>=String(roomSettings.student_chat_start).slice(0,5) && studentNow<String(roomSettings.student_chat_end).slice(0,5));
  const canCompose=(roomSettings?.chat_enabled!==false || Boolean(roomSettings?.can_manage)) && studentChatOpen;

  const loadContacts = async () => {
    if(!supabase)return;
    setContactsBusy(true);
    try{
      const [saved,directory]=await Promise.all([
        supabase.from("mc_saved_contacts").select("id,contact_user_id,clinic_id,display_name,phone").order("display_name"),
        getClinicDirectory()
      ]);
      if(saved.error)throw saved.error;
      setSavedContacts((saved.data??[]) as SavedClinicContact[]);
      if(directory.ok)setDirectoryContacts(directory.contacts);
      else setError(directory.error);
    }catch(cause){setError(cause instanceof Error?cause.message:"Contacts could not be loaded.");}
    finally{setContactsBusy(false);}
  };
  const saveContact = async (contact:{contact_user_id?:string|null;clinic_id?:string|null;display_name:string;phone:string}) => {
    if(!supabase)return;
    const name=contact.display_name.trim(),phone=contact.phone.trim();
    if(!name||(!phone&&!contact.contact_user_id&&!contact.clinic_id)){setError("A name and a Clinic identity or phone number are required.");return;}
    setContactsBusy(true);setError("");
    const result=await supabase.from("mc_saved_contacts").insert({owner_user_id:userId,contact_user_id:contact.contact_user_id??null,clinic_id:contact.clinic_id??null,display_name:name,phone:phone||null});
    setContactsBusy(false);
    if(result.error){setError(result.error.message);return;}
    setNewContactName("");setNewContactPhone("");await loadContacts();
  };
  const importPhoneContacts = async () => {
    const picker=(navigator as Navigator & {contacts?:{select:(properties:string[],options:{multiple:boolean})=>Promise<Array<{name?:string[];tel?:string[]}>>}}).contacts;
    if(!picker){setError("This browser does not support direct phone-contact selection. Use Add phone contact below, or open this page in a supported Android Chrome browser.");return;}
    try{
      const picked=await picker.select(["name","tel"],{multiple:true});
      for(const item of picked){const name=item.name?.[0]?.trim()??"",phone=item.tel?.[0]?.trim()??"";if(name&&phone)await saveContact({display_name:name,phone});}
      await loadContacts();
    }catch(cause){if(cause instanceof Error&&cause.name!=="AbortError")setError(cause.message);}
  };
  const filteredDirectoryContacts=directoryContacts.filter(contact=>{
    const query=contactSearch.trim().toLowerCase();
    return !query||[contact.full_name,contact.clinic_id,contact.phone,contact.role].some(value=>String(value??"").toLowerCase().includes(query));
  }).slice(0,60);
  // Include contacts imported from the phone address book, so their saved phone numbers
  // can be searched and selected during competition coordination without uploading the
  // device's entire address book to the Clinic directory.
  const filteredSavedContacts=savedContacts.filter(contact=>{
    const query=contactSearch.trim().toLowerCase();
    return !query||[contact.display_name,contact.clinic_id,contact.phone].some(value=>String(value??"").toLowerCase().includes(query));
  }).slice(0,100);
  const scheduleRoomMeeting = async () => {
    if(!supabase||!conversationId||!meetingPurpose.trim()||!meetingAt||!meetingLeader.trim())return;
    setMeetingBusy(true);setError("");
    const result=await supabase.rpc("mc_schedule_chat_room_meeting",{
      p_room_id:conversationId,p_purpose:meetingPurpose.trim(),p_starts_at:new Date(meetingAt).toISOString(),p_leader_label:meetingLeader.trim()
    });
    setMeetingBusy(false);
    if(result.error){setError(result.error.message);return;}
    setMeetingPurpose("");setMeetingAt("");setMeetingLeader("");
    const next=await supabase.rpc("mc_list_chat_room_meetings",{p_room_id:conversationId});
    if(!next.error)setMeetings(Array.isArray(next.data)?next.data as ChatRoomMeeting[]:[]);
  };
  const inviteRoomSpeaker = async () => {
    if(!supabase||!conversationId||!speakerClinicId.trim())return;
    setMeetingBusy(true);setError("");
    const result=await supabase.rpc("mc_invite_chat_room_speaker",{p_room_id:conversationId,p_clinic_id:speakerClinicId.trim(),p_expires_at:null});
    setMeetingBusy(false);
    if(result.error){setError(result.error.message);return;}
    setSpeakerClinicId("");
    setError("Invitation sent to "+String(result.data?.full_name??"the selected account")+". They can open the invited room from their notification.");
  };

  const cancelRoomMeeting = async (meetingId:string) => {
    if(!supabase)return;
    const result=await supabase.rpc("mc_cancel_chat_room_meeting",{p_meeting_id:meetingId});
    if(result.error){setError(result.error.message);return;}
    setMeetings((current)=>current.filter((meeting)=>meeting.id!==meetingId));
  };

  const applyMessageAction = async (action: string, value: string | null = null, enabled = true) => {
    if (!supabase || !selectedMessageId) return;
    const result = await supabase.rpc("mc_set_chat_message_action", { p_message_id: selectedMessageId, p_action: action, p_value: value, p_enabled: enabled });
    if (result.error) { setError(result.error.message); return; }
    setTagEditing(false); setSelectedMessageId(null); await refresh();
  };

  const setMessagePin = async (scope: "me" | "everyone", enabled: boolean) => {
    if (!supabase || !selectedMessageId) return;
    const result = await supabase.rpc("mc_set_chat_message_pin", { p_message_id: selectedMessageId, p_scope: scope, p_enabled: enabled });
    if (result.error) { setError(result.error.message); return; }
    setSelectedMessageId(null); await refresh();
  };

  const loadChatVoice = async (message: AssociationMessage) => {
    if (!message.voice_path || !conversationId) return;
    try {
      let url = voiceUrls.current.get(message.voice_path);
      if (!url) {
        if (message.voice_path.includes("/drive:")) url = await loadClinicChatVoice(conversationId, message.voice_path);
        else {
          const signed = await supabase?.storage.from("mc-chat-voice").createSignedUrl(message.voice_path, 3600);
          if (!signed?.data?.signedUrl) throw new Error("The voice note could not be loaded.");
          url = signed.data.signedUrl;
        }
        voiceUrls.current.set(message.voice_path, url);
      }
      setMessages((current) => current.map((item) => item.id === message.id ? { ...item, voice_url: url } : item));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The voice note could not be loaded.");
    }
  };

  const shareSelectedVoice = async (message: AssociationMessage) => {
    if(!message.voice_path)return;
    try {
      let url=message.voice_url||voiceUrls.current.get(message.voice_path);
      if(!url){await loadChatVoice(message);url=voiceUrls.current.get(message.voice_path);}
      if(!url)throw new Error("The voice note could not be loaded for sharing.");
      const response=await fetch(url);if(!response.ok)throw new Error("The voice note could not be downloaded for sharing.");
      const blob=await response.blob();const file=new File([blob],"Mathematics-Clinic-voice-note."+((blob.type.split("/")[1]||"webm").split(";")[0]),{type:blob.type||"audio/webm"});
      if(navigator.share&&navigator.canShare?.({files:[file]}))await navigator.share({title:"Mathematics Clinic voice note",files:[file]});
      else if(navigator.share)await navigator.share({title:"Mathematics Clinic voice note",url});
      else await navigator.clipboard.writeText(url);
    } catch(cause) { if(cause instanceof Error&&cause.name!=="AbortError")setError(cause.message||"Voice note could not be shared."); }
  };

  const deleteSelectedMessage = async () => {
    if (!supabase || !selectedMessageId) return;
    const message = messages.find((item) => item.id === selectedMessageId);
    if (!message) return;
    const forEveryone = message.sender_user_id === userId || Boolean(roomSettings?.can_manage);
    if (forEveryone && message.voice_path) {
      if (!message.voice_path.includes("/drive:")) {
        setError("This older voice note does not yet support verified personal-Drive backup. It has been kept, and the message was not deleted.");
        return;
      }
      const voiceOwnerId = message.voice_path.split("/")[1];
      if (voiceOwnerId !== userId) {
        setError("The sender must verify their own Google Drive backup before this voice message can be deleted for everyone.");
        return;
      }
      try {
        const backup = await getMyPersonalDriveStatus(message.voice_path);
        if (!backup.backup_verified) {
          setError("Back up this voice note to your own Google Drive and verify it before deleting the message for everyone.");
          return;
        }
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "The voice-note backup could not be verified. Nothing was deleted.");
        return;
      }
    }
    const result = await supabase.rpc("mc_delete_chat_message", { p_message_id: selectedMessageId, p_for_everyone: forEveryone });
    if (result.error) { setError(result.error.message); return; }
    if (forEveryone && message.voice_path) {
      if (message.voice_path.includes("/drive:")) await deleteClinicChatVoice(message.voice_path);
      else await supabase.storage.from("mc-chat-voice").remove([message.voice_path]);
    }
    if(forEveryone){const files=chatAttachments[message.id]??[];if(files.length)await supabase.storage.from("mc-quick-share").remove(files.map(file=>file.storage_path));}
    setSelectedMessageId(null); await refresh();
  };

  const revealSelectedIdentity = async (reveal: boolean) => {
    if (!supabase || !selectedMessageId || !roomSettings?.can_manage) return;
    const result = await supabase.rpc("mc_set_chat_message_identity_reveal", { p_message_id: selectedMessageId, p_reveal: reveal });
    if (result.error) { setError(result.error.message); return; }
    setSelectedMessageId(null); await refresh();
  };

  const copySelectedMessage = async () => {
    const message = messages.find((item) => item.id === selectedMessageId);
    if (!message?.body) return;
    try { await navigator.clipboard.writeText(message.body); setSelectedMessageId(null); }
    catch { setError("This device did not allow copying the message."); }
  };

  const sendMessage = async () => {
    if (!supabase || sending || (!text.trim() && !voiceClip && !fileDrafts.length) || !conversationId) return;
    setSending(true); setError(""); setSendFailed(false);
    let uploadedPath: string | null = null;
    const uploadedFiles:string[]=[];
    let attachmentsCommitted=false;
    try {
      if (voiceClip) { const blob=await (await fetch(voiceClip.data)).blob(); const saved=await uploadClinicChatVoice(blob); uploadedPath=conversationId+"/"+userId+"/drive:"+saved.drive_file_id; }
      const uploadedMeta:Array<{storage_path:string;file_name:string;mime_type:string;size_bytes:number}> = [];
      for(const file of fileDrafts){
        const safeName=file.name.replaceAll("/","_").replaceAll("\\","_").slice(-120)||"shared-file";
        const path=conversationId+"/"+userId+"/"+crypto.randomUUID()+"_"+safeName;
        const upload=await supabase.storage.from("mc-quick-share").upload(path,file,{upsert:false,contentType:file.type||"application/octet-stream"});
        if(upload.error)throw upload.error;
        uploadedFiles.push(path);
        uploadedMeta.push({storage_path:path,file_name:file.name,mime_type:file.type||"application/octet-stream",size_bytes:file.size});
      }
      const messageBody=text.trim()||(uploadedMeta.length===1?"Shared a file: "+uploadedMeta[0].file_name:uploadedMeta.length>1?"Shared "+uploadedMeta.length+" files":"");
      const result=(isStaffDirect||isManagersRoom)
        ? await supabase.rpc("mc_send_staff_chat_message",{p_conversation_id:conversationId,p_body:messageBody,p_voice_path:uploadedPath,p_voice_seconds:voiceClip?.seconds??null,p_idempotency_key:"staff-chat:"+crypto.randomUUID()})
        : await supabase.rpc("mc_send_association_message",{p_association_id:id,p_body:messageBody,p_voice_path:uploadedPath,p_voice_seconds:voiceClip?.seconds??null,p_idempotency_key:"association-message:"+crypto.randomUUID()});
      if(result.error)throw result.error;
      if(result.data&&typeof result.data==="object"&&"error" in result.data&&result.data.error)throw new Error(String(result.data.error));
      const messageId=String(result.data?.id??"");
      if(uploadedMeta.length){
        if(!messageId)throw new Error("The message was sent but the attachment reference was not returned.");
        const attached=await supabase.from("mc_chat_attachments").insert(uploadedMeta.map(item=>({message_id:messageId,room_id:conversationId,sender_user_id:userId,...item})));
        if(attached.error)throw attached.error;
        attachmentsCommitted=true;
      }
      setText("");setVoiceClip(null);setFileDrafts([]);if(filePicker.current)filePicker.current.value="";await clearChatVoiceDraft(conversationId+":"+userId).catch(()=>undefined);await refresh();
    } catch(cause) {
      if(uploadedPath){if(uploadedPath.includes("/drive:"))await deleteClinicChatVoice(uploadedPath).catch(()=>undefined);else await supabase.storage.from("mc-chat-voice").remove([uploadedPath]);}
      if(uploadedFiles.length&&!attachmentsCommitted)await supabase.storage.from("mc-quick-share").remove(uploadedFiles).catch(()=>undefined);
      const e=cause as {message?:string;code?:string;details?:string};
      setSendFailed(true); setError([e?.message,e?.code?"Code "+e.code:"",e?.details].filter(Boolean).join(" · ")||"Your message could not be sent. Check your connection and try again.");
    } finally {setSending(false);}
  };

  const toggleMultiSelect = (messageId: string) => {
    setSelectedMessageIds((current) => current.includes(messageId) ? current.filter((id) => id !== messageId) : [...current, messageId]);
  };
  const leaveMultiSelect = () => { setMultiSelectMode(false); setSelectedMessageIds([]); };
  const starSelectedMessages = async () => {
    if (!supabase || !selectedMessageIds.length) return;
    for (const messageId of selectedMessageIds) {
      const message = messages.find((item) => item.id === messageId);
      if (!message) continue;
      const result = await supabase.rpc("mc_set_chat_message_action", { p_message_id: messageId, p_action: "star", p_value: null, p_enabled: !message.starred });
      if (result.error) { setError(result.error.message); return; }
    }
    leaveMultiSelect(); await refresh();
  };
  const deleteSelectedMessages = async () => {
    if (!supabase || !selectedMessageIds.length) return;
    const selected = messages.filter((item) => selectedMessageIds.includes(item.id));
    const textOnly = selected.filter((item) => !item.voice_path && !(chatAttachments[item.id]?.length));
    if (!textOnly.length) { setError("Multi-select deletion is currently limited to text-only messages. Use the individual message menu for voice notes."); return; }
    for (const message of textOnly) {
      const forEveryone = message.sender_user_id === userId || Boolean(roomSettings?.can_manage);
      const result = await supabase.rpc("mc_delete_chat_message", { p_message_id: message.id, p_for_everyone: forEveryone });
      if (result.error) { setError(result.error.message); return; }
    }
    const skipped = selected.length - textOnly.length;
    leaveMultiSelect(); await refresh();
    if (skipped) setError(skipped + " message(s) with voice notes or files were kept; use their individual menu to delete safely.");
  };
  const shareSelectedMessages = async () => {
    const selected = messages.filter((item) => selectedMessageIds.includes(item.id));
    const body = selected.map((item) => item.body?.trim()).filter(Boolean).join("\
\
");
    if (!body) { setError("The selected messages do not contain shareable text."); return; }
    const shareText = body + "\
\
Mathematics Clinic: https://adeyemiadewale961-netizen.github.io/mathematics-clinic-app-chatgpt-/";
    try {
      if (navigator.share) await navigator.share({ title: "Mathematics Clinic messages", text: shareText });
      else { await navigator.clipboard.writeText(shareText); setError("Share options are unavailable on this device; the selected text and app link were copied."); }
      leaveMultiSelect();
    } catch (cause) { if (cause instanceof Error && cause.name !== "AbortError") setError(cause.message); }
  };

  if (!me || ((isStaffDirect || isManagersRoom) ? !isManagement : (isMathRoom && isManagement) ? false : !canAccessAssociation(me.role, id, Boolean(me.subAdmin)))) return <Card>This chat is not available to your account.</Card>;
  if (!assoc && !isStaffDirect && !isManagersRoom && !isMathRoom) return <Card>Chat room not found.</Card>;
  return (
    <div className="flex h-[calc(100dvh-190px)] min-h-[420px] flex-col">
      <div className="border-b border-line pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2"><button type="button" onClick={goBack} aria-label="Go back" title="Back" className="grid size-10 shrink-0 place-items-center rounded-full border border-line bg-card text-ink shadow-sm"><ArrowLeft className="size-5"/></button><h2 className="font-display text-2xl text-navy">{isStaffDirect ? "Private management chat" : isManagersRoom ? (id.startsWith("managers:") ? "Managers Association — Department Room" : "Managers Association · General Room") : isMathRoom ? "Math Room" : assoc?.title}</h2></div>
          <div className="flex shrink-0 items-center gap-1">
            {isMathRoom && isManagement ? <select aria-label="Choose Math Room" value={id} onChange={(event) => push({ name: "assoc", id: event.target.value })} className="rounded-full border border-line bg-card px-2 py-1 text-[11px] text-ink"><option value="student">Student Math Room</option><option value="parent">Parent Math Room</option><option value="teacher">Teacher Math Room</option></select> : null}
          </div>
        </div>
        {roomSettings?.anonymous_mode ? <div className="mt-2 rounded-lg border-2 border-amber-600 bg-amber-100 px-3 py-2 text-xs font-bold tracking-wide text-amber-950 dark:border-amber-300 dark:bg-amber-950 dark:text-amber-50">ANONYMOUS MODE IS ON · New messages stay anonymous even after this mode is turned off.</div> : null}
        {roomSettings?.can_manage ? <div className="mt-2 flex w-full items-center gap-2 overflow-x-auto whitespace-nowrap border-t border-line pt-2 pb-1 text-[11px] [scrollbar-width:thin]">
          <button onClick={()=>void setChatControls({chat_enabled:!roomSettings.chat_enabled})} className={`shrink-0 rounded-lg border px-3 py-2 font-bold transition-colors ${roomSettings.chat_enabled?"border-blue-500 bg-blue-600 text-white shadow-sm":"border-neutral-800 bg-neutral-950 text-white"}`}>Chat: {roomSettings.chat_enabled?"ON":"OFF"}</button>
          <button onClick={()=>void setChatControls({voice_enabled:!roomSettings.voice_enabled})} className={`shrink-0 rounded-lg border px-3 py-2 font-bold transition-colors ${roomSettings.voice_enabled?"border-blue-500 bg-blue-600 text-white shadow-sm":"border-neutral-800 bg-neutral-950 text-white"}`}>Voice notes: {roomSettings.voice_enabled?"ON":"OFF"}</button>
          <button onClick={()=>void setChatControls({file_upload_enabled:!roomSettings.file_upload_enabled})} className={`shrink-0 rounded-lg border px-3 py-2 font-bold transition-colors ${roomSettings.file_upload_enabled?"border-blue-500 bg-blue-600 text-white shadow-sm":"border-neutral-800 bg-neutral-950 text-white"}`}>File sharing: {roomSettings.file_upload_enabled?"ON":"OFF"}</button>
          <button onClick={()=>void setChatControls({speech_to_text_enabled:!roomSettings.speech_to_text_enabled})} className={`shrink-0 rounded-lg border px-3 py-2 font-bold transition-colors ${roomSettings.speech_to_text_enabled?"border-blue-500 bg-blue-600 text-white shadow-sm":"border-neutral-800 bg-neutral-950 text-white"}`}>Speak-to-type: {roomSettings.speech_to_text_enabled?"ON":"OFF"}</button>
          <button onClick={()=>void setChatControls({admin_label_enabled:!roomSettings.admin_label_enabled})} className={`shrink-0 rounded-lg border px-3 py-2 font-bold transition-colors ${roomSettings.admin_label_enabled?"border-blue-500 bg-blue-600 text-white shadow-sm":"border-neutral-800 bg-neutral-950 text-white"}`}>Admin label: {roomSettings.admin_label_enabled?"ON":"OFF"}</button>
          <button onClick={()=>void setAnonymity()} className={`shrink-0 rounded-lg border px-3 py-2 font-bold transition-colors ${roomSettings.anonymous_mode?"border-blue-500 bg-blue-600 text-white":"border-neutral-800 bg-neutral-950 text-white"}`}>Anonymous: {roomSettings.anonymous_mode?"ON":"OFF"}</button>
          <button onClick={()=>void setPinning()} className={`shrink-0 rounded-lg border px-3 py-2 font-bold transition-colors ${roomSettings.pinning_enabled?"border-blue-500 bg-blue-600 text-white":"border-neutral-800 bg-neutral-950 text-white"}`}>Pins: {roomSettings.pinning_enabled?"ON":"OFF"}</button>
          <button onClick={()=>void clearRoomPins()} className="shrink-0 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 font-bold text-white">Clear pins</button>
          {id==="student" ? <><label className="flex shrink-0 items-center gap-2 rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 font-bold text-white">Student chat <select value={roomSettings.student_chat_mode} onChange={(event)=>void setChatControls({student_chat_mode:event.target.value as ChatRoomSettings["student_chat_mode"]})} className="rounded-md border border-neutral-600 bg-black px-2 py-1 text-white"><option value="scheduled">Scheduled</option><option value="always">Always open</option><option value="off">Closed</option></select></label>{roomSettings.student_chat_mode==="scheduled" ? <><label className="flex shrink-0 items-center gap-1 rounded-lg border border-neutral-700 bg-neutral-950 px-2 py-2 text-white">From <input aria-label="Student chat opens at" type="time" value={String(roomSettings.student_chat_start).slice(0,5)} onChange={(event)=>void setChatControls({student_chat_start:event.target.value})} className="rounded border border-neutral-600 bg-black px-1 py-1 text-white"/></label><label className="flex shrink-0 items-center gap-1 rounded-lg border border-neutral-700 bg-neutral-950 px-2 py-2 text-white">Until <input aria-label="Student chat closes at" type="time" value={String(roomSettings.student_chat_end).slice(0,5)} onChange={(event)=>void setChatControls({student_chat_end:event.target.value})} className="rounded border border-neutral-600 bg-black px-1 py-1 text-white"/></label></> : null}</> : null}
        </div> : null}
      </div>
      <div className="flex shrink-0 gap-2 border-b border-line py-2" role="tablist" aria-label="Room sections">
        <button type="button" role="tab" aria-selected={roomView==="chat"} onClick={()=>setRoomView("chat")} className={`rounded-full px-3 py-2 text-xs font-bold ${roomView==="chat"?"bg-navy text-white":"border border-line bg-card text-ink"}`}>Chat</button>
        <button type="button" role="tab" aria-selected={roomView==="meeting"} onClick={()=>setRoomView("meeting")} className={`rounded-full px-3 py-2 text-xs font-bold ${roomView==="meeting"?"bg-navy text-white":"border border-line bg-card text-ink"}`}>Next meeting{meetings.length?" ("+meetings.length+")":""}</button>
        <button type="button" role="tab" aria-selected={roomView==="contacts"} onClick={()=>{setRoomView("contacts");void loadContacts();}} className={`rounded-full px-3 py-2 text-xs font-bold ${roomView==="contacts"?"bg-blue-600 text-white":"border border-line bg-card text-ink"}`}>Contacts</button>
        {isManagement?<><button type="button" role="tab" aria-selected={roomView==="audio"} disabled={!conversationId} onClick={()=>setRoomView("audio")} className={`rounded-full px-3 py-2 text-xs font-bold ${roomView==="audio"?"bg-emerald-700 text-white":"border border-emerald-300 bg-card text-emerald-700"} disabled:opacity-40`}><Phone className="mr-1 inline size-3"/>Audio call</button><button type="button" role="tab" aria-selected={roomView==="video"} disabled={!conversationId} onClick={()=>setRoomView("video")} className={`rounded-full px-3 py-2 text-xs font-bold ${roomView==="video"?"bg-red-700 text-white":"border border-red-300 bg-card text-red-700"} disabled:opacity-40`}><Video className="mr-1 inline size-3"/>Video call</button></>:null}
      </div>
      {(roomView==="audio"||roomView==="video")&&isManagement ? <LiveChatRoom conversationId={conversationId} mode={roomView} title={assoc?.title || (id==="student"?"Student Math Room":id==="parent"?"Parent Math Room":id==="teacher"?"Teacher Math Room":"Mathematics Clinic chat")} onLeave={()=>setRoomView("chat")} /> : roomView==="contacts" ? <section className="min-h-0 flex-1 space-y-3 overflow-y-auto py-3">
        <div className="rounded-2xl border border-line bg-card p-3">
          <h3 className="font-bold">Your saved contacts</h3>
          <p className="mt-1 text-xs text-muted">Search saved phone contacts by name or phone number for competition coordination. Imported contacts stay in your private contact list; tap a number to call using your phone app.</p>
          <input value={contactSearch} onChange={e=>setContactSearch(e.target.value)} placeholder="Search saved contacts by name or phone number…" className="mt-3 w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm"/>
          <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={()=>void importPhoneContacts()} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white">Import phone contacts</button><button type="button" onClick={()=>void loadContacts()} className="rounded-lg border border-line px-3 py-2 text-xs font-bold">Refresh</button></div>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2"><input value={newContactName} onChange={e=>setNewContactName(e.target.value)} placeholder="Contact name" className="min-w-0 rounded-lg border border-line bg-paper px-3 py-2 text-sm"/><input value={newContactPhone} onChange={e=>setNewContactPhone(e.target.value)} placeholder="Phone number" inputMode="tel" className="min-w-0 rounded-lg border border-line bg-paper px-3 py-2 text-sm"/></div>
          <button type="button" disabled={contactsBusy||!newContactName.trim()||!newContactPhone.trim()} onClick={()=>void saveContact({display_name:newContactName,phone:newContactPhone})} className="mt-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Save phone contact</button>
          {filteredSavedContacts.length?<div className="mt-3 space-y-2">{filteredSavedContacts.map(contact=><div key={contact.id} className="flex items-center justify-between gap-2 rounded-xl border border-line p-3"><div className="min-w-0"><p className="truncate text-sm font-bold">{contact.display_name}</p>{contact.phone?<a href={"tel:"+contact.phone} className="text-xs text-blue-700 underline">{contact.phone}</a>:<p className="text-xs text-muted">Phone number private · In-app contact saved</p>}{contact.clinic_id?<p className="text-[10px] text-muted">{contact.clinic_id}</p>:null}</div><button type="button" onClick={async()=>{if(!supabase)return;const result=await supabase.from("mc_saved_contacts").delete().eq("id",contact.id);if(result.error)setError(result.error.message);else await loadContacts();}} className="shrink-0 rounded-lg border border-line px-2 py-1 text-xs font-bold">Remove</button></div>)}</div>:<p className="mt-3 text-xs text-muted">No saved contacts yet.</p>}
        </div>
        <div className="rounded-2xl border border-line bg-card p-3">
          <h3 className="font-bold">Find Clinic contacts</h3>
          <p className="mt-1 text-xs text-muted">Search Clinic members by name, Clinic ID, role or phone. The search above also checks phone contacts imported from your device.</p>
          <input value={contactSearch} onChange={e=>setContactSearch(e.target.value)} placeholder="Search name, Clinic ID, role or phone…" className="mt-3 w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm"/>
          {contactsBusy?<p className="mt-3 text-xs text-muted">Loading contacts…</p>:null}
          <div className="mt-3 space-y-2">{filteredDirectoryContacts.map(contact=><div key={contact.clinic_id} className="flex items-center justify-between gap-2 rounded-xl border border-line p-3"><div className="min-w-0"><p className="truncate text-sm font-bold">{contact.full_name}</p><p className="text-[10px] uppercase text-muted">{contact.role.replaceAll("_"," ")} · {contact.clinic_id}</p>{contact.phone?<a href={"tel:"+contact.phone} className="text-xs text-blue-700 underline">{contact.phone}</a>:<p className="text-xs text-muted">Phone number private</p>}</div><button type="button" disabled={(!contact.phone&&!contact.user_id&&!contact.clinic_id)||contactsBusy} onClick={()=>void saveContact({contact_user_id:contact.user_id,clinic_id:contact.clinic_id,display_name:contact.full_name,phone:contact.phone})} className="shrink-0 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">Save</button></div>)}</div>
          {!filteredDirectoryContacts.length&&!contactsBusy?<p className="mt-3 text-xs text-muted">No matching contacts were found.</p>:null}
        </div>
      </section> : roomView==="meeting" ? <section className="min-h-0 flex-1 space-y-3 overflow-y-auto py-3">
        {meetings.length ? meetings.map((meeting,index)=><article key={meeting.id} className="rounded-2xl border border-line bg-card p-3">
          <p className="text-xs font-extrabold uppercase tracking-wide text-clinic">{index===0?"NEXT MEETING":"UPCOMING MEETING"}</p>
          <h3 className="mt-1 text-lg font-bold text-ink">{meeting.purpose}</h3>
          <p className="mt-2 text-sm">Time: {new Date(meeting.starts_at).toLocaleString("en-NG",{timeZone:"Africa/Lagos"})} (Nigeria time)</p>
          <p className="mt-1 text-sm">Leading: {meeting.leader_label}</p>
          {roomSettings?.can_manage?<button onClick={()=>void cancelRoomMeeting(meeting.id)} className="mt-3 rounded-lg border border-red-300 px-3 py-2 text-xs font-bold text-red-700">Cancel meeting</button>:null}
        </article>):<p className="rounded-xl border border-dashed border-line p-4 text-sm text-muted">No upcoming meeting has been scheduled for this room.</p>}
        {roomSettings?.can_manage ? <div className="rounded-2xl border border-line bg-card p-3">
          <h3 className="font-bold">Invite a parent or teacher</h3>
          <p className="mt-1 text-xs text-muted">Invite a guest speaker into this room. Their access expires three hours after the invitation is sent.</p>
          <label className="mt-2 block text-xs font-semibold">Parent or Teacher Clinic ID</label>
          <input value={speakerClinicId} onChange={(event)=>setSpeakerClinicId(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,20))} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-paper px-3 text-sm" placeholder="Enter Clinic ID"/>
          <button disabled={meetingBusy||speakerClinicId.trim().length<3} onClick={()=>void inviteRoomSpeaker()} className="mt-2 min-h-10 w-full rounded-xl border border-clinic px-3 text-sm font-bold text-clinic">Invite speaker to this room</button>
        </div> : null}
        {roomSettings?.can_manage ? <div className="rounded-2xl border border-line bg-card p-3">
          <h3 className="font-bold">Schedule a room meeting</h3>
          <label className="mt-2 block text-xs font-semibold">Purpose of the meeting</label>
          <textarea value={meetingPurpose} onChange={(event)=>setMeetingPurpose(event.target.value)} maxLength={500} rows={3} className="mt-1 w-full rounded-xl border border-line bg-paper p-2 text-sm" placeholder="What will this meeting discuss?"/>
          <label className="mt-2 block text-xs font-semibold">Meeting date and time</label>
          <input type="datetime-local" value={meetingAt} min={new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16)} onChange={(event)=>setMeetingAt(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-paper px-3 text-sm"/>
          <label className="mt-2 block text-xs font-semibold">Person leading the meeting</label>
          <input value={meetingLeader} onChange={(event)=>setMeetingLeader(event.target.value)} maxLength={120} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-paper px-3 text-sm" placeholder="Name or title, e.g. MC-T"/>
          <button disabled={meetingBusy||meetingPurpose.trim().length<3||!meetingAt||meetingLeader.trim().length<2} onClick={()=>void scheduleRoomMeeting()} className="mt-3 min-h-11 w-full rounded-xl bg-clinic px-3 text-sm font-bold text-white">{meetingBusy?"Scheduling…":"Schedule meeting and notify the room"}</button>
        </div>:null}
      </section> : <>
      {multiSelectMode ? <div className="sticky top-0 z-30 flex flex-wrap items-center gap-2 border-b border-clinic bg-paper py-2">
        <strong className="mr-auto text-xs">{selectedMessageIds.length} message{selectedMessageIds.length===1?"":"s"} selected</strong>
        <button disabled={!selectedMessageIds.length} onClick={() => void deleteSelectedMessages()} className="rounded-lg border border-red-300 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-40">Delete</button>
        <button disabled={!selectedMessageIds.length} onClick={() => void starSelectedMessages()} className="rounded-lg border border-line px-3 py-2 text-xs font-bold disabled:opacity-40">Star</button>
        <button disabled={!selectedMessageIds.length} onClick={() => void shareSelectedMessages()} className="rounded-lg border border-line px-3 py-2 text-xs font-bold disabled:opacity-40">Share</button>
        <button onClick={leaveMultiSelect} className="rounded-lg bg-navy px-3 py-2 text-xs font-bold text-white">Done</button>
      </div> : null}
      {!multiSelectMode && selectedMessageId ? (() => {
        const selected = messages.find((item) => item.id === selectedMessageId);
        if (!selected) return null;
        return <div className="sticky top-0 z-20 flex flex-wrap items-center gap-1 border-b border-line bg-paper py-2">
          <span className="mr-1 text-[11px] font-bold text-muted">MESSAGE</span>
          <button onClick={() => { setSelectedMessageId(null); setMultiSelectMode(true); setSelectedMessageIds([selected.id]); }} className="rounded-lg border border-clinic px-2 py-1 text-xs font-bold text-clinic">Select messages</button>
          {selected.body ? <button onClick={() => void copySelectedMessage()} className="rounded-lg border border-line px-2 py-1 text-xs">Copy</button> : null}
          <button onClick={() => void deleteSelectedMessage()} className="rounded-lg border border-line px-2 py-1 text-xs text-miss">Delete</button>
          <button onClick={() => setTagEditing((value) => !value)} className="rounded-lg border border-line px-2 py-1 text-xs">Tag</button>
          <button onClick={() => void applyMessageAction("star", null, !selected.starred)} className="rounded-lg border border-line px-2 py-1 text-xs">{selected.starred ? "Unstar" : "Star"}</button>
          <button onClick={() => void applyMessageAction("highlight", null, !selected.highlighted)} className="rounded-lg border border-line px-2 py-1 text-xs">{selected.highlighted ? "Remove highlight" : "Highlight"}</button>
          {selected.sender_user_id === userId ? <button onClick={() => setMessageInfo(selected)} className="rounded-lg border border-line px-2 py-1 text-xs">Message Info</button> : null}
          <button onClick={() => { const q=window.prompt("Search messages in this chat"); if(q?.trim()){const found=messages.find(m=>(m.body||"").toLowerCase().includes(q.trim().toLowerCase())); if(found){setSelectedMessageId(found.id); document.getElementById("mc-message-"+found.id)?.scrollIntoView({behavior:"smooth",block:"center"});} else setError("No matching message was found in this chat.");} }} className="rounded-lg border border-line px-2 py-1 text-xs">Search</button>
          {selected.voice_path ? <button onClick={() => void shareSelectedVoice(selected)} className="rounded-lg border border-line px-2 py-1 text-xs">Share voice note</button> : null}
          {roomSettings?.pinning_enabled !== false ? <button onClick={() => void setMessagePin("me", !selected.pinned_for_me)} className="rounded-lg border border-line px-2 py-1 text-xs">{selected.pinned_for_me ? "Unpin for me" : "Pin for me"}</button> : null}
          {roomSettings?.pinning_enabled && roomSettings?.can_manage ? <button onClick={() => void setMessagePin("everyone", !selected.pinned_for_everyone)} className="rounded-lg border border-line px-2 py-1 text-xs">{selected.pinned_for_everyone ? "Unpin for everyone" : "Pin for everyone"}</button> : null}
          {roomSettings?.can_manage && selected.anonymous_at_send ? <button onClick={() => void revealSelectedIdentity(!selected.identity_revealed)} className="rounded-lg border border-line px-2 py-1 text-xs">{selected.identity_revealed ? "Hide identity" : "Reveal identity"}</button> : null}
          <button onClick={() => setSelectedMessageId(null)} className="ml-auto rounded-lg px-2 py-1 text-xs font-bold">Close</button>
          {messageInfo?.id === selected.id ? <div className="w-full rounded-lg border border-line bg-card p-3 text-xs"><p className="font-bold">Message information</p>{(() => { const receipt=receiptRows.find(r=>r.message_id===selected.id); const readers=receipt?.readers??[]; return <><p className="mt-1">Seen by {readers.length} of {receipt?.recipient_count??0} recipients</p>{readers.length ? <ul className="mt-2 space-y-1">{readers.map(r=><li key={r.user_id}>{r.name} · {new Date(r.read_at).toLocaleString()}</li>)}</ul> : <p className="mt-1 text-muted">No recipient has opened this message yet.</p>}</>; })()}</div> : null}
          {tagEditing ? <div className="flex w-full gap-2 pt-1"><input value={tagDraft} onChange={(event) => setTagDraft(event.target.value)} maxLength={40} placeholder="Message tag" className="min-w-0 flex-1 rounded-lg border border-line bg-card px-2 py-1 text-xs"/><button onClick={() => void applyMessageAction("tag", tagDraft, true)} className="rounded-lg bg-clinic px-3 py-1 text-xs font-bold text-white">Save tag</button><button onClick={() => void applyMessageAction("tag", null, false)} className="rounded-lg border border-line px-2 py-1 text-xs">Clear</button></div> : null}
        </div>;
      })() : null}
      {me.role==="student" && (id==="student"||id==="student-teacher") ? <div className="shrink-0 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-950">
        <p className="font-extrabold">Room rules</p>
        This room is for mathematics and other academic discussions, research questions, and respectful learning. Students may also receive moral guidance and teaching from authorised teachers, parents, administrators and invited elders. Abuse, insults, harassment, vulgar language and unrelated advertising are not allowed. Serious or repeated violations may lead to suspension, blocking or account removal, and a parent or guardian may be contacted.
      </div> : null}
      {broadcast?.youtube_video_id ? <p className="shrink-0 rounded-lg border border-line bg-card px-3 py-2 text-[11px] text-muted">{broadcast.is_live ? "A Mathematics Clinic live programme is running. Open Learning to watch; this room is reserved for chat." : "A featured Mathematics Clinic video is available in Learning. This room is reserved for chat."}</p> : null}
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto py-2">
        {loading ? <p className="text-center text-sm text-muted">Loading messages…</p> : null}
        {!loading && messages.length === 0 ? <p className="pt-10 text-center text-sm text-muted">No messages yet. Start the conversation.</p> : null}
        {messages.map((message) => {
          const mine = message.sender_user_id === userId;
          const anonymous = Boolean(message.anonymous_at_send);
          return (
            <div key={message.id} id={"mc-message-"+message.id} className={mine ? "flex justify-end" : "flex justify-start"}>
              <div
                onPointerDown={() => { if (multiSelectMode) return; if (pressTimer.current !== null) window.clearTimeout(pressTimer.current); pressTimer.current = window.setTimeout(() => setSelectedMessageId(message.id), 500); }}
                onClick={(event) => { if (multiSelectMode) { const target = event.target as HTMLElement; if (target.closest("button, a, audio, input, textarea, select")) return; toggleMultiSelect(message.id); } }}

                onPointerUp={() => { if (pressTimer.current !== null) window.clearTimeout(pressTimer.current); pressTimer.current = null; }}
                onPointerLeave={() => { if (pressTimer.current !== null) window.clearTimeout(pressTimer.current); pressTimer.current = null; }}
                onContextMenu={(event) => { event.preventDefault(); setSelectedMessageId(message.id); }}
                className={`max-w-[85%] rounded-2xl px-3 py-1.5 shadow-sm ${message.highlighted ? "ring-2 ring-yellow-400 bg-yellow-50 dark:bg-yellow-950/40" : ""} ${anonymous ? "border-2 border-amber-600 bg-amber-100 text-amber-950 dark:border-amber-300 dark:bg-amber-950 dark:text-amber-50" : mine ? "rounded-br-sm border border-blue-950 bg-blue-900 text-white dark:border-blue-950 dark:bg-blue-800" : "rounded-bl-sm border border-line bg-card text-ink"} ${(multiSelectMode ? selectedMessageIds.includes(message.id) : selectedMessageId === message.id) ? "ring-2 ring-clinic ring-offset-2" : ""}`}
              >
                {anonymous ? <p className="mb-1 text-[10px] font-extrabold tracking-widest">{message.identity_revealed ? "ANONYMOUS TIME · IDENTITY REVEALED BY ADMIN" : "ANONYMOUS MESSAGE"}</p> : null}
                {!anonymous && !mine ? <p className="mb-1 text-[11px] font-bold text-clinic">{message.sender_is_admin ? "ADMIN · " : ""}{message.sender_name}</p> : anonymous && message.identity_revealed ? <p className="mb-1 text-[11px] font-bold">{message.sender_name}</p> : anonymous && message.sender_is_admin ? <p className="mb-1 text-[10px] font-extrabold tracking-wide">ADMIN · ANONYMOUS MESSAGE</p> : null}
                {message.pinned_for_everyone ? <p className="mb-1 text-[10px] font-bold">PINNED FOR EVERYONE</p> : null}
                {message.pinned_for_me ? <p className="mb-1 text-[10px] font-bold">PINNED FOR YOU</p> : null}
                {message.tag ? <p className="mb-1 inline-flex rounded bg-black/10 px-2 py-0.5 text-[10px] font-bold">{message.tag}</p> : null}
                {message.body ? <p className="whitespace-pre-wrap break-words text-sm">{message.body}</p> : null}
                {chatAttachments[message.id]?.map(file=><div key={file.id} className="mt-2 max-w-full rounded-xl border border-current/20 bg-black/5 p-2">{file.mime_type.startsWith("image/")&&file.signedUrl?<a href={file.signedUrl} target="_blank" rel="noreferrer"><img src={file.signedUrl} alt={file.file_name} className="max-h-56 max-w-full rounded-lg object-contain"/></a>:file.mime_type.startsWith("video/")&&file.signedUrl?<video controls preload="metadata" src={file.signedUrl} className="max-h-56 max-w-full rounded-lg"/>:file.mime_type.startsWith("audio/")&&file.signedUrl?<audio controls preload="metadata" src={file.signedUrl} className="w-full"/>:null}<a href={file.signedUrl||"#"} target="_blank" rel="noreferrer" download={file.file_name} className="mt-1 flex items-center gap-2 break-all text-xs font-bold underline"><Download className="size-4 shrink-0"/>{file.file_name} · {file.size_bytes<1048576?(file.size_bytes/1024).toFixed(0)+" KB":(file.size_bytes/1048576).toFixed(1)+" MB"}</a></div>)}
                {CLINIC_DRIVE_VOICE_NOTES_ENABLED && message.voice_path ? <div className="mt-2">{message.voice_url ? <><audio controls preload="none" src={message.voice_url} className="min-h-12 w-full min-w-[230px] max-w-full rounded-lg" /><VoiceDownloadLink url={message.voice_url}/></> : <Btn tone="ghost" onClick={() => void loadChatVoice(message)}>Load voice note</Btn>}<VoiceBackupControls voicePath={message.voice_path}/></div> : null}
                <p className={`mt-0.5 text-right text-[10px] leading-none ${anonymous ? "opacity-70" : mine ? "text-white/90" : "text-muted"}`}>{new Date(message.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}{message.starred ? " · ★" : ""}{mine ? (isStaffDirect ? (receiptRows.some(r=>r.message_id===message.id && r.readers.length>0) ? <CheckCheck className="ml-1 inline size-3 text-sky-300"/> : <Check className="ml-1 inline size-3 opacity-70"/>) : <Check className="ml-1 inline size-3 opacity-70"/>) : null}</p>
              </div>
            </div>
          );
        })}
        <div ref={listEnd} />
      </div>
      {error ? <p role="alert" className="mb-2 flex items-center gap-1 text-xs text-miss">{sendFailed ? <XCircle className="size-4 shrink-0"/> : null}{error}{sendFailed ? " · Tap Send to retry." : ""}</p> : null}
      {attachmentMenuOpen ? <div className="mb-2 rounded-xl border border-line bg-card p-3 shadow-sm"><p className="mb-2 text-xs font-bold">Choose what to share</p><div className="flex flex-wrap gap-2">{(["images","videos","audio","documents","all"] as const).map(category=><button key={category} type="button" onClick={()=>setAttachmentCategory(category)} className={`rounded-lg border px-3 py-2 text-xs font-bold capitalize ${attachmentCategory===category?"border-blue-500 bg-blue-600 text-white":"border-line bg-neutral-950 text-white"}`}>{category==="all"?"All files":category}</button>)}</div><button type="button" onClick={()=>filePicker.current?.click()} className="mt-3 w-full rounded-lg bg-blue-600 px-3 py-2 text-sm font-bold text-white">Browse {attachmentCategory==="all"?"files":attachmentCategory}</button><p className="mt-2 text-[10px] text-muted">Images, videos, audio, documents, compressed files and other formats are supported.</p></div>:null}
      {fileDrafts.length ? <div className="mb-2 flex flex-wrap gap-2">{fileDrafts.map((file,index)=><span key={file.name+file.size+index} className="flex max-w-full items-center gap-2 rounded-lg border border-blue-300 bg-blue-50 px-2 py-1 text-xs text-blue-950"><span className="max-w-48 truncate">{file.name}</span><button type="button" aria-label={"Remove "+file.name} onClick={()=>setFileDrafts(current=>current.filter((_,i)=>i!==index))} className="font-bold text-red-700">×</button></span>)}</div>:null}
      {CLINIC_DRIVE_VOICE_NOTES_ENABLED && voiceClip ? <div className="mb-2 flex items-center gap-2 rounded-xl bg-mist px-3 py-2 text-xs"><audio controls preload="metadata" src={voiceClip.data} className="min-w-0 flex-1"/><span>{voiceClip.seconds}s</span><button type="button" onClick={() => setVoiceClip(null)} aria-label="Cancel voice note" className="text-xl font-bold text-miss">×</button></div> : null}
      {!canCompose ? <p className="shrink-0 rounded-xl border border-amber-300 bg-amber-50 p-2 text-xs font-semibold text-amber-950">{!studentChatOpen ? "Math Room messaging is open daily from "+String(roomSettings?.student_chat_start??"17:00").slice(0,5)+" to "+String(roomSettings?.student_chat_end??"18:00").slice(0,5)+" Nigeria time." : "Messaging has been paused by the administrator."}</p> : null}
      <div className="sticky bottom-0 flex items-end gap-2 border-t border-line bg-paper pt-3">
        <input ref={filePicker} type="file" multiple accept={attachmentCategory==="images"?"image/*":attachmentCategory==="videos"?"video/*":attachmentCategory==="audio"?"audio/*":attachmentCategory==="documents"?".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.rtf":undefined} className="hidden" onChange={event=>{setFileDrafts(current=>[...current,...Array.from(event.target.files??[]).filter(file=>!current.some(existing=>existing.name===file.name&&existing.size===file.size))]);setAttachmentMenuOpen(false);}}/>
        <button type="button" disabled={!canCompose||!roomSettings?.file_upload_enabled||sending} onClick={()=>setAttachmentMenuOpen(open=>!open)} aria-label="Attach files" title="Share images, videos, audio, documents and other files" className={"grid size-11 shrink-0 place-items-center rounded-xl border-2 "+(roomSettings?.file_upload_enabled?"border-blue-500 bg-blue-600 text-white":"border-neutral-800 bg-neutral-950 text-white opacity-50")}><Paperclip className="size-5"/></button>
        {CLINIC_DRIVE_VOICE_NOTES_ENABLED && voiceClip ? <div className="min-w-0 flex-1 rounded-xl border border-line bg-card p-2 text-xs font-semibold"><p>Voice note ready · {voiceClip.seconds}s</p><audio controls preload="metadata" src={voiceClip.data} className="mt-2 w-full"/></div> : <textarea disabled={!canCompose} value={text} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }} placeholder="Write your message…" aria-label="Message" rows={2} className="min-h-14 max-h-36 min-w-0 flex-1 resize-y rounded-xl border-2 border-line bg-card px-3 py-3 text-base text-ink outline-none focus:border-clinic focus:ring-2 focus:ring-clinic/20" />}
        {roomSettings?.speech_to_text_enabled!==false ? <div className="flex flex-col items-center border-b-2 border-clinic pb-1"><SpeechToTextButton onTranscript={(words) => setText((current) => current ? current + " " + words : words)} /></div> : null}
        {!text.trim()&&!voiceClip ? <ChatVoiceRecorder disabled={!canCompose || !CLINIC_DRIVE_VOICE_NOTES_ENABLED || roomSettings?.voice_enabled===false} draftKey={conversationId+":"+userId} onReady={(data,seconds)=>setVoiceClip({data,seconds})}/> : <Btn className="size-12 shrink-0 px-0 !bg-amber-400 !text-slate-950 shadow-md ring-2 ring-amber-200 hover:!bg-amber-300" disabled={!canCompose||sending||(!text.trim()&&!voiceClip&&!fileDrafts.length)} onClick={()=>void sendMessage()} aria-label={sendFailed?"Retry sending message":"Send message"}>{sending?<RefreshCw className="size-5 animate-spin"/>:<Send className="size-5"/>}</Btn>}
      </div>
      {roomSettings?.file_upload_enabled ? <p className="mt-1 rounded-lg border border-emerald-400 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900">File uploads are enabled by the admin.</p> : <p className="mt-1 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-950">File upload is locked by the admin.</p>}
      </>}
    </div>
  );
}

export function TeacherScreen() {
  const push = useClinic((s) => s.push);
  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold tracking-wide text-clinic uppercase">Teacher workspace</p>
      <h2 className="font-display text-3xl text-navy">Teacher studio</h2>
      <Btn className="w-full" onClick={() => push({ name: "teacher-tutorials" })}>Open My Tutorials</Btn>
      <TeacherApplicationScreen />
      <Card>
        <h3 className="font-semibold">Peer interaction</h3>
        <p className="text-sm text-muted">The level floors are the peer hub for now.</p>
        <Btn className="mt-2" tone="ghost" onClick={() => push({ name: "chat" })}>
          Open floors
        </Btn>
      </Card>
      <Card>
        <h3 className="font-semibold">Public discussion</h3>
        <p className="text-sm text-muted">Use the shared Math Room for role-based group discussion.</p>
        <Btn className="mt-2" tone="ghost" onClick={() => push({ name: "assoc", id: "student" })}>
          Math Room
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
  const setTab = useClinic((s) => s.setTab);
  const [parentSection, setParentSection] = useState<"parent" | "children" | "teachers" | "examinations">("parent");
  const [linkedTeachers, setLinkedTeachers] = useState<Record<string, unknown>[]>([]);
  const [teacherTasks, setTeacherTasks] = useState<Record<string, unknown>[]>([]);
  const [teacherSummaryMessage, setTeacherSummaryMessage] = useState("Loading your children's teachers…");
  const [activeChildId, setActiveChildId] = useState("");
  const [newChildClinicId, setNewChildClinicId] = useState("");
  const [familyRequests, setFamilyRequests] = useState<{id:string;other_name:string;other_clinic_id:string;status:string;created_at:string;can_accept?:boolean}[]>([]);
  const [familyLinkBusy, setFamilyLinkBusy] = useState(false);
  const [familyLinkMessage, setFamilyLinkMessage] = useState("");
  const [secureChildren, setSecureChildren] = useState<ParentLinkedChild[]>([]);
  const [familyMessage, setFamilyMessage] = useState("Loading linked children…");
  const [coinRequests, setCoinRequests] = useState<ParentCoinRequest[]>([]);
  const [coinRequestStatus, setCoinRequestStatus] = useState("");
  const [childDashboards, setChildDashboards] = useState<Record<string, unknown>[]>([]);
  const [dashboardMessage, setDashboardMessage] = useState("");
  useEffect(() => {
    const client = supabase;
    if (me?.role !== "parent" || !client) return;
    let active = true;
    const refreshFamilyRequests = async () => {
      const { data, error } = await client.functions.invoke("clinic-family-links", { body: { action: "list_link_requests" } });
      if (active && !error && data?.ok) setFamilyRequests(data.requests || []);
    };
    void refreshFamilyRequests();
    const familyTimer = window.setInterval(() => void refreshFamilyRequests(), 20000);
    return () => { active = false; window.clearInterval(familyTimer); };
  }, [me?.id, me?.role]);
  useEffect(() => {
    if (me?.role !== "parent") return;
    let active = true;
    void getParentLinkedChildren().then((result) => {
      if (!active) return;
      if (result.ok) {
        setSecureChildren(result.children);
        setActiveChildId((current) => current && result.children.some((child) => child.clinic_id === current) ? current : result.children[0]?.clinic_id ?? "");
        setFamilyMessage(result.children.length ? "" : "No child accounts are linked yet. A child must complete the verified parent-link process first.");
      } else {
        setFamilyMessage(result.error);
      }
    });
    return () => { active = false; };
  }, [me?.id, me?.role]);
  useEffect(() => {
    if (me?.role !== "parent" || parentSection !== "teachers" || !supabase) return;
    let active = true;
    const refresh = async () => {
      const [teachersResult, tasksResult] = await Promise.all([
        supabase!.functions.invoke("clinic-mentor-links", { body: { action: "parent_list_teachers" } }),
        supabase!.functions.invoke("clinic-mentor-links", { body: { action: "parent_list_tasks" } }),
      ]);
      if (!active) return;
      if (teachersResult.error || !teachersResult.data?.ok || tasksResult.error || !tasksResult.data?.ok) {
        setTeacherSummaryMessage(teachersResult.data?.error || tasksResult.data?.error || "Teacher information is temporarily unavailable.");
        return;
      }
      setLinkedTeachers(Array.isArray(teachersResult.data.teachers) ? teachersResult.data.teachers : []);
      setTeacherTasks(Array.isArray(tasksResult.data.tasks) ? tasksResult.data.tasks : []);
      setTeacherSummaryMessage("");
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 20000);
    return () => { active = false; window.clearInterval(timer); };
  }, [me?.id, me?.role, parentSection]);
  useEffect(() => {
    if (me?.role !== "parent" || !secureChildren.length || !supabase) return;
    let active = true;
    void supabase.rpc("mc_get_parent_child_dashboard").then(({ data, error }) => {
      if (!active) return;
      if (error) { setDashboardMessage("Learning and assignment details are temporarily unavailable."); return; }
      setChildDashboards(Array.isArray(data) ? data as Record<string, unknown>[] : []);
      setDashboardMessage("");
    });
    return () => { active = false; };
  }, [me?.id, me?.role, secureChildren.length]);
  const orderedChildren = [...secureChildren].sort((a, b) => {
    const rowA = childDashboards.find((row) => row.child_clinic_id === a.clinic_id);
    const rowB = childDashboards.find((row) => row.child_clinic_id === b.clinic_id);
    const dateValue = (row: Record<string, unknown> | undefined) => {
      const year = Number(row?.birth_year);
      if (!Number.isFinite(year) || year < 1900) return Number.MAX_SAFE_INTEGER;
      const month = Number(row?.birth_month) || 1;
      const day = Number(row?.birth_day) || 1;
      return Date.UTC(year, month - 1, day);
    };
    return dateValue(rowA) - dateValue(rowB) || a.full_name.localeCompare(b.full_name);
  });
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
        <div className="mt-3 flex gap-2 border-b border-line pb-2" role="tablist" aria-label="Parent account sections">
          <button type="button" role="tab" aria-selected={parentSection === "parent"} onClick={() => setParentSection("parent")} className={`rounded-xl px-4 py-2 text-sm font-semibold ${parentSection === "parent" ? "bg-clinic text-white" : "bg-paper text-ink"}`}>Parent</button>
          <button type="button" role="tab" aria-selected={parentSection === "children"} onClick={() => setParentSection("children")} className={`rounded-xl px-4 py-2 text-sm font-semibold ${parentSection === "children" ? "bg-clinic text-white" : "bg-paper text-ink"}`}>My Children ({orderedChildren.length})</button>
          <button type="button" role="tab" aria-selected={parentSection === "examinations"} onClick={() => setParentSection("examinations")} className="rounded-xl bg-paper px-4 py-2 text-sm font-semibold text-ink">Teacher Examinations</button>
          <button type="button" role="tab" aria-selected={parentSection === "teachers"} onClick={() => setParentSection("teachers")} className={`rounded-xl px-4 py-2 text-sm font-semibold ${parentSection === "teachers" ? "bg-clinic text-white" : "bg-paper text-ink"}`}>My Children's Teachers</button>
        </div>
        {parentSection === "children" ? <div className="mt-3 border-t border-line pt-3">
          <p className="font-semibold">Children linked to this parent account</p>
          {orderedChildren.length ? <div className="mt-2 flex gap-2 overflow-x-auto pb-2" role="tablist" aria-label="Select child">
            {orderedChildren.map((child, index) => <button key={child.clinic_id} type="button" role="tab" aria-selected={activeChildId === child.clinic_id} onClick={() => setActiveChildId(child.clinic_id)} className={`shrink-0 rounded-xl px-3 py-2 text-sm font-semibold ${activeChildId === child.clinic_id ? "bg-clinic text-white" : "bg-paper text-ink"}`}>Child {index + 1}</button>)}
          </div> : null}
          {familyMessage ? <p className="mt-2 text-sm text-muted">{familyMessage}</p> : null}
          {dashboardMessage ? <p className="mt-2 text-xs text-muted">{dashboardMessage}</p> : null}
          {orderedChildren.filter((child) => child.clinic_id === activeChildId).map((child) => {
            const dashboard = childDashboards.find((row) => row.child_clinic_id === child.clinic_id);
            const assignments = Array.isArray(dashboard?.assignments) ? dashboard.assignments as Record<string, unknown>[] : [];
            const activities = Array.isArray(dashboard?.recent_activity) ? dashboard.recent_activity as Record<string, unknown>[] : [];
            const competitions = Array.isArray(dashboard?.competition_history) ? dashboard.competition_history as Record<string, unknown>[] : [];
            return (
              <div key={child.clinic_id} className="mt-2 rounded-xl border border-line p-3">
                <div className="flex items-center gap-3">
                  {dashboard?.profile_photo_url ? <img src={String(dashboard.profile_photo_url)} alt={child.full_name} className="size-12 shrink-0 rounded-full border border-line object-cover" loading="lazy" /> : <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-paper text-lg font-bold text-navy">{child.full_name.slice(0, 1).toUpperCase()}</div>}
                  <div className="min-w-0">
                    <p className="font-semibold">{child.full_name}</p>
                    <p className="text-xs text-muted">{child.clinic_id} · {child.academic_level ? `Level ${child.academic_level}` : "Level not set"}{child.state ? ` · ${child.state}` : ""}</p>
                  </div>
                </div>
                <p className="mt-2 text-sm">Practice attempts: {child.practice_attempts} · Completed: {child.completed_practices}</p>
                <p className="text-sm">Practice score: {child.practice_score} · Points: {child.points_balance} · Coins: {child.coin_balance}</p>
                <p className="mt-1 text-sm">Assignments: {String(dashboard?.assignment_total ?? "—")} · Submitted: {String(dashboard?.assignment_submitted ?? "—")} · Marked: {String(dashboard?.assignment_reviewed ?? "—")}</p>
                <p className="text-sm">Competition entries: {String(dashboard?.competition_entries ?? "—")}</p>
                <p className="mt-1 text-xs text-clinic">Family link active</p>
                <Btn className="mt-3 w-full" onClick={() => {
                  try { localStorage.setItem("mc-ttt-open-child-clinic", child.clinic_id); } catch { /* The TTT child selector remains available. */ }
                  setTab("ttt");
                }}>
                  <CalendarDays className="size-4" /> Manage {child.full_name}'s TTT
                </Btn>
                {assignments.length ? (
                  <div className="mt-3 border-t border-line pt-2">
                    <p className="text-sm font-semibold">Assignments and feedback</p>
                    {assignments.map((assignment) => (
                      <div key={String(assignment.assignment_id)} className="mt-2 rounded-lg bg-paper p-2">
                        <p className="text-sm font-semibold">{String(assignment.title ?? "Assignment")}</p>
                        <p className="mt-1 text-xs text-muted">{String(assignment.submission_status ?? "Not submitted")} · Due {assignment.due_at ? new Date(String(assignment.due_at)).toLocaleString() : "No deadline"}</p>
                        <p className="mt-1 whitespace-pre-wrap text-sm">{String(assignment.instructions ?? "")}</p>
                        {assignment.answer_text ? <p className="mt-1 text-xs">Child's answer: {String(assignment.answer_text)}</p> : null}
                        {assignment.score !== null && assignment.score !== undefined ? <p className="mt-1 text-xs font-semibold">Score: {String(assignment.score)}</p> : null}
                        {assignment.feedback ? <p className="mt-1 text-xs">Teacher feedback: {String(assignment.feedback)}</p> : null}
                      </div>
                    ))}
                  </div>
                ) : null}
                {competitions.length ? (
                  <div className="mt-3 border-t border-line pt-2">
                    <p className="text-sm font-semibold">Competition history and results</p>
                    {competitions.map((competition, index) => (
                      <div key={String(competition.created_at ?? index) + "-" + index} className="mt-2 rounded-lg bg-paper p-2">
                        <p className="text-sm font-semibold">{String(competition.competition_title ?? "Competition")}</p>
                        <p className="mt-1 text-xs text-muted">{String(competition.competition_tier ?? "")} · {String(competition.stage_title ?? ("Stage " + String(competition.stage_number ?? "")))} · {String(competition.entry_status ?? "")}</p>
                        <p className="mt-1 text-xs">Score: {String(competition.score ?? "Pending")} · Position: {String(competition.rank ?? "Pending")}</p>
                      </div>
                    ))}
                  </div>
                ) : null}
                {activities.length ? (
                  <div className="mt-3 border-t border-line pt-2">
                    <p className="text-sm font-semibold">Recent learning activity</p>
                    {activities.map((activity, index) => (
                      <p key={String(activity.source_id ?? index) + "-" + index} className="mt-1 text-xs text-muted">
                        {String(activity.activity_type).replaceAll("_", " ")} · {String(activity.quantity)} · {new Date(String(activity.occurred_at)).toLocaleString()}
                      </p>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div> : null}
        {parentSection === "teachers" ? <div className="mt-4 border-t border-line pt-3">
          <p className="font-semibold">My Children's Teachers</p>
          <p className="mt-1 text-sm text-muted">All teachers with an active connection to any of your linked children appear here. Tasks assigned by those teachers are shown below.</p>
          {teacherSummaryMessage ? <p role="status" className="mt-2 text-sm text-muted">{teacherSummaryMessage}</p> : null}
          {!teacherSummaryMessage && linkedTeachers.length === 0 ? <p className="mt-3 text-sm text-muted">No teachers are linked to your children yet.</p> : null}
          {linkedTeachers.map((teacher) => (
            <div key={String(teacher.clinic_id)} className="mt-3 rounded-xl border border-line p-3">
              <p className="font-semibold">{String(teacher.full_name)} · {String(teacher.clinic_id)}</p>
              <p className="mt-1 text-xs text-muted">Linked to:</p>
              {Array.isArray(teacher.children) ? (teacher.children as Record<string, unknown>[]).map((child) => <p key={String(child.clinic_id)} className="mt-1 text-sm">{String(child.full_name)} · {String(child.clinic_id)}</p>) : null}
            </div>
          ))}
          <div className="mt-4 border-t border-line pt-3">
            <p className="font-semibold">Tasks from your children's teachers</p>
            {!teacherSummaryMessage && teacherTasks.length === 0 ? <p className="mt-2 text-sm text-muted">No teacher-assigned tasks yet.</p> : null}
            {teacherTasks.map((task) => (
              <div key={String(task.id)} className="mt-2 rounded-xl border border-line p-3">
                <p className="font-semibold">{String(task.title ?? "Teacher task")}</p>
                <p className="mt-1 text-xs text-muted">Teacher: {String(task.teacher_name)} · Child: {String(task.child_name)} · {new Date(String(task.created_at)).toLocaleString()}</p>
                {task.instructions ? <p className="mt-2 whitespace-pre-wrap text-sm">{String(task.instructions)}</p> : null}
                <p className="mt-2 text-xs font-semibold">{task.completed_at ? "Completed" : "Awaiting completion"}</p>
              </div>
            ))}
          </div>
        </div> : null}
        {parentSection === "parent" ? <div className="mt-4 border-t border-line pt-3">
          <p className="font-semibold">Parent account</p>
          <p className="mt-2 text-sm text-muted">Enter your child's Clinic ID to send a connection request. Your child can accept or decline it from Notifications or the Parents area.</p>
          <label className="mt-3 block text-sm font-semibold">Child's Clinic ID<Field className="mt-1" value={newChildClinicId} onChange={(event) => setNewChildClinicId(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0,20))} placeholder="e.g. MCS01" /></label>
          <Btn className="mt-2 w-full" disabled={familyLinkBusy || !newChildClinicId.trim()} onClick={() => void (async () => {
            setFamilyLinkBusy(true); setFamilyLinkMessage("");
            try {
              const { data, error } = await supabase!.functions.invoke("clinic-family-links", { body: { action: "request_link", other_clinic_id: newChildClinicId.trim() } });
              if (error || !data?.ok) throw new Error(data?.error || error?.message || "The request could not be sent.");
              setFamilyLinkMessage(data.message || "Request sent to the child."); setNewChildClinicId("");
              const refreshed = await supabase!.functions.invoke("clinic-family-links", { body: { action: "list_link_requests" } });
              if (refreshed.data?.ok) setFamilyRequests(refreshed.data.requests || []);
            } catch (cause) { setFamilyLinkMessage(cause instanceof Error ? cause.message : "The request could not be sent."); }
            finally { setFamilyLinkBusy(false); }
          })()}>{familyLinkBusy ? "Sending…" : "Request to link child"}</Btn>
          {familyLinkMessage ? <p role="status" className="mt-2 text-sm text-clinic">{familyLinkMessage}</p> : null}
          <div className="mt-3 border-t border-line pt-3">
            <p className="font-semibold">Family-link requests</p>
            {!familyRequests.length ? <p className="mt-2 text-sm text-muted">No requests are waiting.</p> : null}
            {familyRequests.map((row) => <div key={row.id} className="mt-2 rounded-xl border border-line p-3">
              <p className="text-sm font-semibold">{row.other_name || "Student"} · {row.other_clinic_id}</p>
              <p className="mt-1 text-xs text-muted">Status: {row.status.replaceAll("_", " ")}</p>
              {row.can_accept ? <Btn className="mt-2" disabled={familyLinkBusy} onClick={() => void (async () => {
                setFamilyLinkBusy(true); setFamilyLinkMessage("");
                try {
                  const { data, error } = await supabase!.functions.invoke("clinic-family-links", { body: { action: "accept_link_request", request_id: row.id } });
                  if (error || !data?.ok) throw new Error(data?.error || error?.message || "The link could not be accepted.");
                  setFamilyLinkMessage("Parent and child accounts are now linked.");
                  const refreshed = await supabase!.functions.invoke("clinic-family-links", { body: { action: "list_link_requests" } });
                  if (refreshed.data?.ok) setFamilyRequests(refreshed.data.requests || []);
                } catch (cause) { setFamilyLinkMessage(cause instanceof Error ? cause.message : "The link could not be accepted."); }
                finally { setFamilyLinkBusy(false); }
              })()}>Accept link</Btn> : <p className="mt-2 text-xs text-clinic">Waiting for the child to respond.</p>}
              <Btn tone="paper" className="mt-2" disabled={familyLinkBusy} onClick={() => void (async () => {
                setFamilyLinkBusy(true);
                try { const { error } = await supabase!.functions.invoke("clinic-family-links", { body: { action: "decline_link_request", request_id: row.id } }); if (error) throw error; setFamilyRequests(rows => rows.filter(item => item.id !== row.id)); }
                catch { setFamilyLinkMessage("The request could not be declined."); } finally { setFamilyLinkBusy(false); }
              })()}>Decline</Btn>
            </div>)}
          </div>
          <p className="mt-3 font-semibold">Coin requests from your children</p>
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
        </div> : null}
        {parentSection === "examinations" ? <ParentTeacherExamLibrary /> : null}
      </Card>
    </div>
  );
}

function ParentTeacherExamLibrary(){
 const [videos,setVideos]=useState<Array<{id:string;youtube_video_id:string;teacher_name:string;slot:number;submitted_at:string}>>([]);
 const [message,setMessage]=useState("Loading approved Mathematics Clinic videos…");
 useEffect(()=>{let active=true;const load=async()=>{if(!supabase){setMessage("Mathematics Clinic connection unavailable.");return;}const {data,error}=await supabase.functions.invoke("teacher-approver-exam",{body:{action:"customer_library"}});if(!active)return;if(error||!data?.ok){setMessage(data?.error||error?.message||"The video library is temporarily unavailable.");return;}setVideos(data.videos||[]);setMessage(data.videos?.length?"":"No approved Teacher Approver Examination videos are available yet.");};void load();return()=>{active=false;};},[]);
 return <div className="mt-3 border-t border-line pt-3"><h3 className="font-semibold">Mathematics Clinic teacher examinations</h3><p className="mt-1 text-xs text-muted">Approved videos are played here inside the app. They are not added to student accounts or student lesson feeds.</p>{message?<p className="mt-2 text-sm text-muted">{message}</p>:null}{videos.map(v=><div key={v.id} className="mt-3 rounded-xl border border-line p-3"><p className="font-semibold text-sm">Teacher Approver Examination · {v.teacher_name}</p><p className="text-xs text-muted">Video {v.slot}</p><div className="mt-2 aspect-video overflow-hidden rounded-lg bg-black"><iframe className="size-full" src={"https://www.youtube-nocookie.com/embed/"+v.youtube_video_id} title="Mathematics Clinic Teacher Approver Examination" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen/></div></div>)}</div>;
}
