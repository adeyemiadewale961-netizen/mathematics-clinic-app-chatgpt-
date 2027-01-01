import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/auth/supabase-client";

type Segment = { start: number; end: number; speaker: string };

const field = "mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm";

function wavBlob(samples: Float32Array, sampleRate: number) {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const write = (offset: number, value: string) => { for (let i=0;i<value.length;i++) view.setUint8(offset+i,value.charCodeAt(i)); };
  write(0,"RIFF"); view.setUint32(4,36+samples.length*2,true); write(8,"WAVE"); write(12,"fmt "); view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true); view.setUint32(24,sampleRate,true); view.setUint32(28,sampleRate*2,true); view.setUint16(32,2,true); view.setUint16(34,16,true); write(36,"data"); view.setUint32(40,samples.length*2,true);
  for(let i=0;i<samples.length;i++){const v=Math.max(-1,Math.min(1,samples[i]));view.setInt16(44+i*2,v<0?v*32768:v*32767,true);}
  return new Blob([bytes],{type:"audio/wav"});
}

function base64(blob: Blob): Promise<string> {
  return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(new Error("Audio encoding failed."));reader.onload=()=>{const value=String(reader.result||"");const comma=value.indexOf(",");if(comma<0)reject(new Error("Audio encoding failed."));else resolve(value.slice(comma+1));};reader.readAsDataURL(blob);});
}

export function PictureVideoComposer({ title, caption, onReady }: {
  title: string;
  caption: string;
  onReady: (file: File, caption: string) => void;
}) {
  const [recording,setRecording]=useState(false);
  const [rawAudio,setRawAudio]=useState<Blob|null>(null);
  const [maskedAudio,setMaskedAudio]=useState<Blob|null>(null);
  const [audioUrl,setAudioUrl]=useState("");
  const [maskedUrl,setMaskedUrl]=useState("");
  const [prompt,setPrompt]=useState("");
  const [images,setImages]=useState<string[]>([]);
  const [chosen,setChosen]=useState("");
  const [draft,setDraft]=useState(caption);
  const [style,setStyle]=useState<"gentle"|"balanced"|"strong">("balanced");
  const [working,setWorking]=useState(false);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  const recorder=useRef<MediaRecorder|null>(null);
  const chunks=useRef<Blob[]>([]);
  useEffect(()=>{if(!rawAudio){setAudioUrl("");return;}const url=URL.createObjectURL(rawAudio);setAudioUrl(url);return()=>URL.revokeObjectURL(url);},[rawAudio]);
  useEffect(()=>{if(!maskedAudio){setMaskedUrl("");return;}const url=URL.createObjectURL(maskedAudio);setMaskedUrl(url);return()=>URL.revokeObjectURL(url);},[maskedAudio]);

  const start=async()=>{
    setError("");setMessage("");setRawAudio(null);setMaskedAudio(null);
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      chunks.current=[];
      const media=new MediaRecorder(stream);recorder.current=media;
      media.ondataavailable=e=>{if(e.data.size)chunks.current.push(e.data);};
      media.onstop=()=>{stream.getTracks().forEach(track=>track.stop());const blob=new Blob(chunks.current,{type:media.mimeType||"audio/webm"});if(!blob.size){setError("The recording is empty.");return;}setRawAudio(blob);setMessage("Interview recorded. Listen before processing.");};
      media.start(1000);setRecording(true);
    }catch(e){setError(e instanceof Error?e.message:"Microphone access failed.");}
  };
  const stop=()=>{if(recorder.current&&recorder.current.state!=="inactive")recorder.current.stop();setRecording(false);};

  const disguise=async()=>{
    if(!supabase||!rawAudio)return;
    setWorking(true);setError("");setMessage("Gemini is identifying each speaker after recording…");
    try{
      const ctx=new AudioContext();
      let wav:Blob;
      try{const decoded=await ctx.decodeAudioData(await rawAudio.arrayBuffer());wav=wavBlob(decoded.getChannelData(0),decoded.sampleRate);}
      finally{await ctx.close().catch(()=>undefined);}
      if(wav.size>12*1024*1024)throw new Error("This interview is too large. Please split it into shorter recordings.");
      const {data,error:callError}=await supabase.functions.invoke("clinic-gemini",{body:{mode:"diarize",audioMimeType:"audio/wav",audioBase64:await base64(wav)}});
      if(callError)throw new Error(callError.message||"Speaker analysis failed.");
      if(data?.error)throw new Error(String(data.error));
      const segments=data?.diarization?.segments as Segment[];
      if(!Array.isArray(segments)||!segments.length)throw new Error("Gemini did not return a speaker timeline.");
      const ids=[...new Set(segments.map(s=>s.speaker))];
      if(ids.length<2)throw new Error("Only one speaker was detected. Check the recording and retry.");
      const sourceContext=new AudioContext();
      try{
        const original=await sourceContext.decodeAudioData(await wav.arrayBuffer());
        const ordered=[...segments].sort((a,b)=>a.start-b.start);
        for(const s of ordered)if(!Number.isFinite(s.start)||!Number.isFinite(s.end)||s.start<0||s.end<=s.start||s.end>original.duration+0.35)throw new Error("Gemini returned invalid speaker timestamps.");
        const presets=style==="strong"?[0.68,1.34,0.76,1.27,0.72,1.30]:style==="gentle"?[0.90,1.10,0.94,1.07,0.88,1.12]:[0.78,1.22,0.87,1.14,0.82,1.18];
        const plan=ordered.map(s=>{const rate=presets[ids.indexOf(s.speaker)%presets.length];return{s,rate,duration:(s.end-s.start)/rate};});
        const total=plan.reduce((n,p)=>n+p.duration+0.03,0)+0.1;
        if(total>900)throw new Error("Please split this long interview into shorter recordings.");
        const offline=new OfflineAudioContext(1,Math.ceil(total*24000),24000);let cursor=0;
        for(const p of plan){
          const from=Math.floor(p.s.start*original.sampleRate),to=Math.min(original.length,Math.ceil(p.s.end*original.sampleRate));
          const sourceFrames=to-from;if(sourceFrames<=0)continue;
          const frames=Math.max(1,Math.ceil(sourceFrames*24000/original.sampleRate));
          const clip=offline.createBuffer(1,frames,24000),input=original.getChannelData(0),output=clip.getChannelData(0);
          for(let i=0;i<frames;i++)output[i]=input[Math.min(original.length-1,from+Math.floor(i*original.sampleRate/24000))];
          const node=offline.createBufferSource();node.buffer=clip;node.playbackRate.value=p.rate;
          const gain=offline.createGain();gain.gain.setValueAtTime(0,cursor);gain.gain.linearRampToValueAtTime(0.9,cursor+0.012);gain.gain.setValueAtTime(0.9,cursor+Math.max(0.013,p.duration-0.015));gain.gain.linearRampToValueAtTime(0,cursor+p.duration);
          node.connect(gain).connect(offline.destination);node.start(cursor);cursor+=p.duration+0.03;
        }
        const rendered=await offline.startRendering();
        setMaskedAudio(wavBlob(rendered.getChannelData(0),rendered.sampleRate));
        setMessage("Distinct pitch disguises applied to "+ids.length+" detected speakers. Listen and review.");
      }finally{await sourceContext.close().catch(()=>undefined);}
    }catch(e){setMaskedAudio(null);setError(e instanceof Error?e.message:"Speaker processing failed. The original recording is unchanged.");}
    finally{setWorking(false);}
  };

  const makeImage=async()=>{
    if(!supabase||!prompt.trim())return;
    setWorking(true);setError("");setMessage("Gemini is creating a 16:9 image…");
    try{
      const {data,error:callError}=await supabase.functions.invoke("clinic-gemini",{body:{mode:"image",prompt:"Create a professional 16:9 landscape YouTube background for a Mathematics Clinic anonymous counselling interview. Visual direction: "+prompt.trim()+". Respectful documentary style, no identifiable real people, no logos, no text."}});
      if(callError)throw new Error(callError.message||"Image generation failed.");if(data?.error)throw new Error(String(data.error));if(!data?.image?.data)throw new Error("Gemini returned no image.");
      const url="data:"+(data.image.mime_type||"image/png")+";base64,"+data.image.data;setImages(old=>[...old,url]);setChosen(url);setMessage("Image generated. You can create another option.");
    }catch(e){setError(e instanceof Error?e.message:"Image generation failed.");}
    finally{setWorking(false);}
  };

  const makeCaption=async()=>{
    if(!supabase)return;setWorking(true);setError("");setMessage("Gemini is writing the YouTube caption…");
    try{
      const {data,error:callError}=await supabase.functions.invoke("clinic-gemini",{body:{systemInstruction:"Write a responsible, factual YouTube title and caption for Mathematics Clinic. Do not invent allegations or identify people or schools. Use neutral, constructive language.",prompt:"Create a title and YouTube caption for an anonymous counselling interview. Context: "+title+". Existing notes: "+(draft||caption||"School life and student welfare discussion")+". Put the title first, then the caption."}});
      if(callError)throw new Error(callError.message||"Caption generation failed.");if(data?.error)throw new Error(String(data.error));if(!data?.text?.trim())throw new Error("Gemini returned an empty caption.");setDraft(data.text.trim());setMessage("Caption generated. Edit it before publishing.");
    }catch(e){setError(e instanceof Error?e.message:"Caption generation failed.");}
    finally{setWorking(false);}
  };

  const createVideo=async()=>{
    if(!maskedAudio||!chosen){setError("Process the voices and choose a background image first.");return;}
    setWorking(true);setError("");setMessage("Combining the selected image with the disguised interview audio…");
    let context:AudioContext|null=null;let stream:MediaStream|null=null;
    try{
      const image=new Image();image.src=chosen;await new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject(new Error("Selected image could not load."));});
      const canvas=document.createElement("canvas");canvas.width=1280;canvas.height=720;const paint=canvas.getContext("2d");if(!paint)throw new Error("Video canvas is unavailable.");
      const scale=Math.max(1280/image.width,720/image.height),w=image.width*scale,h=image.height*scale;paint.drawImage(image,(1280-w)/2,(720-h)/2,w,h);
      const videoStream=canvas.captureStream(30);context=new AudioContext();const audio=await context.decodeAudioData(await maskedAudio.arrayBuffer());
      const source=context.createBufferSource();source.buffer=audio;const destination=context.createMediaStreamDestination();source.connect(destination);
      stream=new MediaStream([...videoStream.getVideoTracks(),...destination.stream.getAudioTracks()]);
      const mime=["video/webm;codecs=vp9,opus","video/webm;codecs=vp8,opus","video/webm"].find(x=>MediaRecorder.isTypeSupported(x));
      const output=new MediaRecorder(stream,mime?{mimeType:mime}:undefined),parts:Blob[]=[];
      output.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
      const finished=new Promise<File>((resolve,reject)=>{output.onerror=()=>reject(new Error("Video rendering failed."));output.onstop=()=>{const blob=new Blob(parts,{type:output.mimeType||"video/webm"});if(!blob.size)reject(new Error("Video output is empty."));else resolve(new File([blob],"Mathematics-Clinic-Picture-Video.webm",{type:blob.type}));};});
      output.start(1000);source.onended=()=>{if(output.state!=="inactive")output.stop();};source.start();
      const file=await finished;onReady(file,draft||caption);setMessage("Picture video is ready. Review the title, caption and schedule before uploading.");
    }catch(e){setError(e instanceof Error?e.message:"Picture video could not be rendered.");}
    finally{stream?.getTracks().forEach(t=>t.stop());if(context)await context.close().catch(()=>undefined);setWorking(false);}
  };

  return <section className="mt-3 space-y-3 rounded-xl border border-clinic/40 p-3">
    <b className="text-sm">Picture Video · anonymous interview</b>
    <p className="text-xs text-muted">Record first. Speaker analysis and voice disguise run only after you stop recording.</p>
    <div className="flex gap-2"><button type="button" disabled={working||recording} onClick={()=>void start()} className="rounded-lg bg-clinic px-3 py-2 text-xs font-semibold text-white">Record audio</button><button type="button" disabled={!recording} onClick={stop} className="rounded-lg border border-line px-3 py-2 text-xs font-semibold">Stop</button></div>
    {recording?<p className="text-xs text-miss">Recording interview…</p>:null}
    {audioUrl?<audio controls src={audioUrl} className="w-full"/>:null}
    {rawAudio?<><label className="block text-xs font-semibold">Voice disguise<select className={field} value={style} onChange={e=>{setStyle(e.target.value as typeof style);setMaskedAudio(null);}}><option value="gentle">Gentle</option><option value="balanced">Balanced</option><option value="strong">Strong</option></select></label><button type="button" disabled={working||recording} onClick={()=>void disguise()} className="w-full rounded-lg border border-clinic px-3 py-2 text-xs font-semibold">{working?"Processing…":"Identify speakers and disguise each voice"}</button></>:null}
    {maskedUrl?<div className="rounded-lg bg-mist p-2"><p className="mb-1 text-xs font-semibold">Disguised interview preview</p><audio controls src={maskedUrl} className="w-full"/></div>:null}
    <label className="block text-xs font-semibold">Describe the YouTube background image<input className={field} value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder="Respectful school-life documentary scene"/></label>
    <button type="button" disabled={working||!prompt.trim()} onClick={()=>void makeImage()} className="w-full rounded-lg border border-clinic px-3 py-2 text-xs font-semibold">Generate another landscape image</button>
    {images.length?<div className="grid grid-cols-2 gap-2">{images.map((src,i)=><button key={i} type="button" onClick={()=>setChosen(src)} className={"overflow-hidden rounded-lg border-2 "+(chosen===src?"border-clinic":"border-line")}><img src={src} alt={"Generated image "+(i+1)} className="aspect-video w-full object-cover"/><span className="block p-2 text-xs">{chosen===src?"Selected":"Choose image "+(i+1)}</span></button>)}</div>:null}
    <button type="button" disabled={working} onClick={()=>void makeCaption()} className="w-full rounded-lg border border-line px-3 py-2 text-xs font-semibold">Generate YouTube caption with Gemini</button>
    <textarea className={field+" min-h-24"} value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Review or edit the YouTube caption"/>
    <button type="button" disabled={working||!maskedAudio||!chosen} onClick={()=>void createVideo()} className="w-full rounded-lg bg-clinic px-3 py-3 text-sm font-semibold text-white">Create picture video from disguised audio</button>
    <p className="text-xs text-muted">Pitch and speed disguise each detected speaker differently, but cannot guarantee that a familiar listener will not recognise a voice. Obtain consent and review the final audio before publishing.</p>
    {message?<p role="status" className="rounded-lg bg-mist p-2 text-xs">{message}</p>:null}
    {error?<p role="alert" className="rounded-lg bg-mist p-2 text-xs text-miss">{error}</p>:null}
  </section>;
}
