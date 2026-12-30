import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, LoaderCircle, Mic, MicOff, PhoneOff, Video, Users } from "lucide-react";
import { Btn, Card } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";

type Props = { conversationId: string; title: string; onLeave: () => void; mode: "audio" | "video" };

export function LiveChatRoom({ conversationId, title, onLeave, mode }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef<any>(null);
  const elements = useRef(new Map<string, HTMLElement>());
  const [status,setStatus]=useState("Connecting to the secure chat video room…");
  const [error,setError]=useState("");
  const [connected,setConnected]=useState(false);
  const [cameraOn,setCameraOn]=useState(false);
  const [micOn,setMicOn]=useState(false);
  const [busy,setBusy]=useState(false);
  const [people,setPeople]=useState<Array<{id:string;name:string}>>([]);
  const [elapsed,setElapsed]=useState(0);
  const joinedAt=useRef<number|null>(null);

  useEffect(()=>{
    let cancelled=false,room:any=null,sdk:any=null;
    const attach=(track:any,participant:any)=>{
      if(!stageRef.current||!sdk)return;
      const key=String(participant.identity)+":"+String(track.sid??track.mediaStreamTrack?.id??"");
      if(elements.current.has(key))return;
      const media=track.attach();
      media.autoplay=true;
      if(track.kind===sdk.Track.Kind.Video){
        media.playsInline=true;
        media.className="h-full w-full rounded-xl bg-black object-cover";
        const tile=document.createElement("div");
        tile.className="relative min-h-44 overflow-hidden rounded-xl border border-slate-700 bg-black";
        const label=document.createElement("span");
        label.className="absolute left-2 top-2 z-10 rounded-lg bg-black/70 px-2 py-1 text-[11px] font-bold text-white";
        label.textContent=String(participant.name||participant.identity||"Clinic member");
        tile.append(media,label);stageRef.current.append(tile);elements.current.set(key,tile);
      }else{
        media.muted=participant.identity===room?.localParticipant?.identity;
        media.style.display="none";document.body.append(media);elements.current.set(key,media);
      }
      void media.play?.().catch(()=>undefined);
    };
    const detach=(track:any,participant:any)=>{
      const key=String(participant.identity)+":"+String(track.sid??track.mediaStreamTrack?.id??"");
      const node=elements.current.get(key);
      if(node){if(node instanceof HTMLMediaElement)track.detach(node);else{const media=node.querySelector("video");if(media)track.detach(media);}node.remove();elements.current.delete(key);}
      else track.detach().forEach((node:HTMLElement)=>node.remove());
    };
    const refreshPeople=()=>setPeople(room?[
      {id:String(room.localParticipant.identity),name:String(room.localParticipant.name||"You")},
      ...Array.from(room.remoteParticipants.values()).map((p:any)=>({id:String(p.identity),name:String(p.name||p.identity)}))
    ]:[]);
    const connect=async()=>{
      try{
        if(!supabase)throw new Error("Mathematics Clinic is not connected.");
        const {data,error:tokenError}=await supabase.functions.invoke("clinic-chat-live",{body:{room_id:conversationId, media_mode:mode}});
        if(tokenError||data?.ok!==true||!data?.url||!data?.token)throw new Error(data?.error||"Live video access could not be issued.");
        if(cancelled)return;
        const sdkUrl="https://esm.sh/livekit-client@2.26.3?bundle";
        sdk=await import(/* @vite-ignore */ sdkUrl);
        if(cancelled)return;
        room=new sdk.Room({adaptiveStream:true,dynacast:true});
        roomRef.current=room;
        room.on(sdk.RoomEvent.TrackSubscribed,(track:any,_publication:any,participant:any)=>attach(track,participant));
        room.on(sdk.RoomEvent.TrackUnsubscribed,(track:any,_publication:any,participant:any)=>detach(track,participant));
        room.on(sdk.RoomEvent.LocalTrackPublished,(publication:any,participant:any)=>{if(publication.track)attach(publication.track,participant);});
        room.on(sdk.RoomEvent.LocalTrackUnpublished,(publication:any,participant:any)=>{if(publication.track)detach(publication.track,participant);});
        room.on(sdk.RoomEvent.ParticipantConnected,refreshPeople);
        room.on(sdk.RoomEvent.ParticipantDisconnected,refreshPeople);
        room.on(sdk.RoomEvent.Reconnecting,()=>{setConnected(false);setStatus("Connection interrupted. Reconnecting…");});
        room.on(sdk.RoomEvent.Reconnected,()=>{joinedAt.current=Date.now();setConnected(true);setStatus("Connection restored.");});
        room.on(sdk.RoomEvent.Disconnected,()=>{setConnected(false);setStatus("You have been disconnected from the live room.");});
        await room.connect(data.url,data.token);
        if(cancelled){await room.disconnect();return;}
        setConnected(true);joinedAt.current=Date.now();refreshPeople();
        try { const Ctx=window.AudioContext||((window as any).webkitAudioContext); if(Ctx){const ctx=new Ctx(); await ctx.resume(); const osc=ctx.createOscillator(); const gain=ctx.createGain(); osc.type="sine"; osc.frequency.setValueAtTime(880,ctx.currentTime); osc.frequency.setValueAtTime(1174,ctx.currentTime+0.16); gain.gain.setValueAtTime(0.0001,ctx.currentTime); gain.gain.exponentialRampToValueAtTime(0.65,ctx.currentTime+0.025); gain.gain.exponentialRampToValueAtTime(0.0001,ctx.currentTime+0.55); osc.connect(gain);gain.connect(ctx.destination);osc.start();osc.stop(ctx.currentTime+0.58);window.setTimeout(()=>void ctx.close(),900);}} catch { setStatus("Connected. The optional call sound could not play."); }
        if(mode==="video"){try{await room.localParticipant.setCameraEnabled(true);setCameraOn(true);}catch{setStatus("Connected. Camera permission was not granted; you can still listen and speak.");}}
        try{await room.localParticipant.setMicrophoneEnabled(true);setMicOn(true);}catch{setStatus("Connected. Microphone permission was not granted; you can still watch.");}
        for(const publication of room.localParticipant.trackPublications.values())if(publication.track)attach(publication.track,room.localParticipant);
        for(const participant of room.remoteParticipants.values())for(const publication of participant.trackPublications.values())if(publication.track&&publication.isSubscribed)attach(publication.track,participant);
        setStatus("You are live in this chat room. Video and audio are on.");
      }catch(cause){if(!cancelled){setError(cause instanceof Error?cause.message:"Could not join the live video room.");setStatus("Live video connection failed.");}}
    };
    void connect();
    return()=>{cancelled=true;roomRef.current=null;try{room?.removeAllListeners?.();void room?.disconnect?.();}catch{/* Room cleanup must not prevent DOM cleanup. */}for(const node of elements.current.values())node.remove();elements.current.clear();};
  },[conversationId,mode]);

  useEffect(()=>{if(!connected)return;const t=window.setInterval(()=>setElapsed(value=>value+1),1000);return()=>window.clearInterval(t);},[connected]);
  const durationLabel=`${String(Math.floor(elapsed/3600)).padStart(2,"0")}:${String(Math.floor(elapsed%3600/60)).padStart(2,"0")}:${String(elapsed%60).padStart(2,"0")}`;
  const toggleCamera=async()=>{
    const p=roomRef.current?.localParticipant;if(!p)return;setBusy(true);setError("");
    try{await p.setCameraEnabled(!cameraOn);setCameraOn(!cameraOn);}catch(e){setError(e instanceof Error?e.message:"Camera could not be changed.");}finally{setBusy(false);}
  };
  const toggleMic=async()=>{
    const p=roomRef.current?.localParticipant;if(!p)return;setBusy(true);setError("");
    try{await p.setMicrophoneEnabled(!micOn);setMicOn(!micOn);}catch(e){setError(e instanceof Error?e.message:"Microphone could not be changed.");}finally{setBusy(false);}
  };
  const leave=async()=>{setBusy(true);try{await roomRef.current?.disconnect?.();roomRef.current=null;onLeave();}finally{setBusy(false);}};
  return <div className="min-h-0 flex-1 space-y-3 overflow-y-auto py-3">
    <Card className="border-clinic/40">
      <div className="flex items-center gap-2"><Video className="size-5 text-clinic"/><div className="min-w-0 flex-1"><h3 className="truncate text-lg font-extrabold text-navy">{title}</h3><p className="text-xs text-muted">Mathematics Clinic {mode} call · LiveKit</p></div><span className={"rounded-full px-2 py-1 text-[10px] font-extrabold "+(connected?"bg-emerald-100 text-emerald-800":"bg-amber-100 text-amber-900")}>{connected?"LIVE ROOM":"CONNECTING"}</span></div>
      <p className="mt-2 text-xs font-semibold text-muted">{status}</p>
      {connected?<p className="mt-1 text-sm font-extrabold tabular-nums text-clinic">Connected time · {durationLabel}</p>:null}
      <div ref={stageRef} className="mt-3 grid min-h-56 grid-cols-1 gap-2 bg-slate-950 p-2 sm:grid-cols-2" aria-label="Live chat video participants">
        {!connected?<div className="flex min-h-52 items-center justify-center gap-2 text-sm text-white"><LoaderCircle className="size-5 animate-spin"/>Connecting…</div>:null}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {mode==="video"?<Btn tone={cameraOn?"clinic":"paper"} disabled={!connected||busy} onClick={()=>void toggleCamera()}>{cameraOn?<Camera className="size-4"/>:<CameraOff className="size-4"/>}{cameraOn?"Camera on":"Camera off"}</Btn>:null}
        <Btn tone={micOn?"clinic":"paper"} disabled={!connected||busy} onClick={()=>void toggleMic()}>{micOn?<Mic className="size-4"/>:<MicOff className="size-4"/>}{micOn?"Mic on":"Mic off"}</Btn>
        <Btn tone="miss" disabled={busy} onClick={()=>void leave()}><PhoneOff className="size-4"/>End call</Btn>
      </div>
      <div className="mt-3 flex items-center gap-2 text-xs text-muted"><Users className="size-4"/>{people.length} connected participant{people.length===1?"":"s"}</div>
      {error?<p className="mt-2 rounded-lg bg-red-50 p-2 text-xs font-semibold text-red-800">{error}</p>:null}
    </Card>
  </div>;
}
