import { useEffect, useRef, useState } from "react";

type MusicTrack={id:string;file:File;start:number;end:number;volume:number};
export function LessonVideoPostEditor({sourceUrl,onRenderedFile}:{sourceUrl:string;onRenderedFile:(file:File)=>void}){
  const videoRef=useRef<HTMLVideoElement|null>(null);
  const [tracks,setTracks]=useState<MusicTrack[]>([]);
  const [start,setStart]=useState("0");
  const [end,setEnd]=useState("180");
  const [musicVolume,setMusicVolume]=useState(25);
  const [voiceVolume,setVoiceVolume]=useState(100);
  const [low,setLow]=useState(0);
  const [mid,setMid]=useState(0);
  const [high,setHigh]=useState(0);
  const [autoDuck,setAutoDuck]=useState(true);
  const [rendering,setRendering]=useState(false);
  const [progress,setProgress]=useState(0);
  const [notice,setNotice]=useState("");
  const [duration,setDuration]=useState(0);
  const renderRef=useRef(false);
  useEffect(()=>{setTracks([]);setProgress(0);setNotice("");},[sourceUrl]);
  const addMusic=(file:File|null)=>{
    if(!file)return;
    const from=Math.max(0,Number(start)||0);
    const to=Math.max(from+1,Number(end)||Math.min(duration||from+180,from+180));
    setTracks(old=>[...old,{id:crypto.randomUUID(),file,start:from,end:to,volume:musicVolume}]);
    setNotice(file.name+" added to the selected video section.");
  };
  const render=async()=>{
    if(!videoRef.current||!sourceUrl||renderRef.current)return;
    if(!("MediaRecorder" in window)){setNotice("This browser cannot render a processed copy. The original lesson remains safe.");return;}
    renderRef.current=true;setRendering(true);setProgress(0);setNotice("Rendering a new copy in real time. Keep this page open until it finishes.");
    let context:AudioContext|undefined;
    let animation=0;
    let video:HTMLVideoElement|undefined;
    let wakeLock:{release:()=>Promise<void>}|null=null;
    try{
      const wakeNavigator=navigator as Navigator&{wakeLock?:{request:(type:"screen")=>Promise<{release:()=>Promise<void>}>}};if(wakeNavigator.wakeLock)wakeLock=await wakeNavigator.wakeLock.request("screen").catch(()=>null);
      video=document.createElement("video");video.src=sourceUrl;video.crossOrigin="anonymous";video.preload="auto";video.playsInline=true;video.muted=false;
      video.style.position="fixed";video.style.left="-10000px";video.style.width="2px";video.style.height="2px";document.body.appendChild(video);
      await new Promise<void>((resolve,reject)=>{video!.onloadedmetadata=()=>resolve();video!.onerror=()=>reject(new Error("The saved source video could not be loaded for editing."));video!.load();});
      if(!video)throw new Error("The saved source video could not be loaded for editing.");
      const renderVideo=video;
      const capture=(renderVideo as HTMLVideoElement&{captureStream?:()=>MediaStream}).captureStream;
      if(!capture)throw new Error("This browser cannot capture the video stream for editing.");
      context=new AudioContext();await context.resume();
      const source=context.createMediaElementSource(renderVideo);
      const lowShelf=context.createBiquadFilter();lowShelf.type="lowshelf";lowShelf.frequency.value=120;lowShelf.gain.value=low;
      const midPeak=context.createBiquadFilter();midPeak.type="peaking";midPeak.frequency.value=1000;midPeak.Q.value=0.8;midPeak.gain.value=mid;
      const highShelf=context.createBiquadFilter();highShelf.type="highshelf";highShelf.frequency.value=6000;highShelf.gain.value=high;
      const voiceGain=context.createGain();voiceGain.gain.value=voiceVolume/100;
      const analyser=context.createAnalyser();analyser.fftSize=1024;
      const destination=context.createMediaStreamDestination();
      source.connect(lowShelf).connect(midPeak).connect(highShelf).connect(voiceGain).connect(analyser).connect(destination);
      const musicGains:Array<{gain:GainNode;volume:number}>=[];
      for(const track of tracks){
        const buffer=await context.decodeAudioData(await track.file.arrayBuffer());
        const node=context.createBufferSource();node.buffer=buffer;
        const gain=context.createGain();gain.gain.value=track.volume/100;
        node.connect(gain).connect(destination);musicGains.push({gain,volume:track.volume/100});
        const from=Math.max(0,track.start);const to=Math.min(duration||renderVideo.duration||track.end,track.end);
        if(to>from)node.start(context.currentTime+from,0,Math.min(buffer.duration,to-from));
      }
      const videoStream=capture.call(renderVideo);
      const stream=new MediaStream([...videoStream.getVideoTracks(),...destination.stream.getAudioTracks()]);
      const mime=["video/webm;codecs=vp9,opus","video/webm;codecs=vp8,opus","video/webm"].find(type=>MediaRecorder.isTypeSupported(type));
      const recorder=new MediaRecorder(stream,mime?{mimeType:mime}:undefined);
      const chunks:Blob[]=[];
      recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
      const total=Number.isFinite(renderVideo.duration)?renderVideo.duration:duration;
      const meter=new Uint8Array(analyser.fftSize);
      const update=()=>{
        if(!renderRef.current)return;
        setProgress(total>0?Math.min(99,Math.round(renderVideo.currentTime/total*100)):0);
        if(autoDuck){
          analyser.getByteTimeDomainData(meter);
          let sum=0;for(const value of meter){const sample=(value-128)/128;sum+=sample*sample;}
          const rms=Math.sqrt(sum/meter.length);
          const target=rms>0.025?0.28:1;
          for(const item of musicGains)item.gain.gain.setTargetAtTime(item.volume*target,context!.currentTime,0.12);
        }
        animation=requestAnimationFrame(update);
      };
      const finished=new Promise<File>((resolve,reject)=>{
        recorder.onerror=()=>reject(new Error("Video rendering stopped unexpectedly."));
        recorder.onstop=()=>{
          const blob=new Blob(chunks,{type:recorder.mimeType||"video/webm"});
          if(!blob.size){reject(new Error("The rendered video was empty."));return;}
          resolve(new File([blob],"Mathematics-Clinic-edited-"+Date.now()+".webm",{type:blob.type||"video/webm"}));
        };
        renderVideo.onended=()=>{if(recorder.state!=="inactive")recorder.stop();};
      });
      recorder.start(1000);renderVideo.currentTime=0;await renderVideo.play();update();
      const file=await finished;
      onRenderedFile(file);setProgress(100);setNotice("Edited copy is ready. The original recording has not been changed.");
      stream.getTracks().forEach(track=>track.stop());
    }catch(error){setNotice(error instanceof Error?error.message:"Could not render the edited video.");}
    finally{
      cancelAnimationFrame(animation);if(video){video.pause();video.onended=null;video.removeAttribute("src");video.load();video.remove();}
      if(context)await context.close().catch(()=>undefined);
      await wakeLock?.release().catch(()=>undefined);
      renderRef.current=false;setRendering(false);
    }
  };
  return <section className="rounded-xl border border-clinic/30 p-3 space-y-3">
    <div><h5 className="font-bold text-sm">Edit saved video audio</h5><p className="text-xs text-muted">Make a new edited copy. Your original recording remains unchanged. Rendering runs in real time; keep the page open.</p></div>
    <video ref={videoRef} src={sourceUrl} crossOrigin="anonymous" controls playsInline className="w-full max-h-64 rounded-lg bg-black" onLoadedMetadata={event=>setDuration(event.currentTarget.duration||0)}/>
    <div className="grid grid-cols-2 gap-2">
      <label className="text-xs">Music starts at (seconds)<input className="mt-1 w-full rounded-lg border border-line bg-card p-2" type="number" min="0" value={start} onChange={e=>setStart(e.target.value)}/></label>
      <label className="text-xs">Music ends at (seconds)<input className="mt-1 w-full rounded-lg border border-line bg-card p-2" type="number" min="1" value={end} onChange={e=>setEnd(e.target.value)}/></label>
    </div>
    <label className="block text-xs">Music volume · {musicVolume}%<input className="w-full" type="range" min="0" max="100" value={musicVolume} onChange={e=>setMusicVolume(Number(e.target.value))}/></label>
    <label className="block text-xs">Original voice volume · {voiceVolume}%<input className="w-full" type="range" min="0" max="150" value={voiceVolume} onChange={e=>setVoiceVolume(Number(e.target.value))}/></label>
    <label className="block text-xs">Bass · {low} dB<input className="w-full" type="range" min="-12" max="12" value={low} onChange={e=>setLow(Number(e.target.value))}/></label>
    <label className="block text-xs">Midrange · {mid} dB<input className="w-full" type="range" min="-12" max="12" value={mid} onChange={e=>setMid(Number(e.target.value))}/></label>
    <label className="block text-xs">Treble · {high} dB<input className="w-full" type="range" min="-12" max="12" value={high} onChange={e=>setHigh(Number(e.target.value))}/></label>
    <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={autoDuck} onChange={e=>setAutoDuck(e.target.checked)}/>Automatically lower music when the teacher speaks</label>
    <label className="block text-xs font-semibold">Add music file<input className="mt-1 block w-full text-sm" type="file" accept="audio/*" onChange={e=>addMusic(e.target.files?.[0]||null)}/></label>
    {tracks.length?<div className="space-y-1 text-xs">{tracks.map(track=><div key={track.id} className="flex items-center justify-between gap-2 rounded bg-mist p-2"><span className="truncate">{track.file.name} · {track.start}s–{track.end}s</span><button type="button" className="font-semibold text-miss" onClick={()=>setTracks(old=>old.filter(item=>item.id!==track.id))}>Remove</button></div>)}</div>:<p className="text-xs text-muted">No music sections added yet.</p>}
    {rendering?<div><div className="h-2 overflow-hidden rounded bg-mist"><div className="h-full bg-clinic" style={{width:progress+"%"}}/></div><p className="mt-1 text-xs">{progress}% rendered</p></div>:null}
    <button type="button" disabled={rendering||!sourceUrl} onClick={()=>void render()} className="rounded-lg bg-clinic px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{rendering?"Rendering edited copy…":"Render edited copy"}</button>
    {notice?<p role="status" className="text-xs text-muted">{notice}</p>:null}
  </section>;
}
