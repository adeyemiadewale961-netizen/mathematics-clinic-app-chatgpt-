import { useEffect, useRef, useState } from "react";
import { Btn, Card, Field, Area } from "@/components/clinic/chrome";
import { supabase } from "@/lib/auth/supabase-client";

export function YouTubeVideoStudio() {
  const [title,setTitle]=useState("Mathematics Clinic Smart Tips");
  const [description,setDescription]=useState("Smart Mathematics Skills · Mathematics Clinic");
  const [tags,setTags]=useState("Mathematics Clinic, Smart Mathematics Skills");
  const [privacy,setPrivacy]=useState<"unlisted"|"private"|"public">("unlisted");
  const [file,setFile]=useState<File|null>(null);
  const [recording,setRecording]=useState(false);
  const [progress,setProgress]=useState(0);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [uploadedUrl,setUploadedUrl]=useState("");
  const [scheduledAt,setScheduledAt]=useState("");
  const [safetyStatus,setSafetyStatus]=useState<"not_scanned"|"scanning"|"passed"|"blocked"|"failed">("not_scanned");
  const [safetyMessage,setSafetyMessage]=useState("");
  const [scannedFile,setScannedFile]=useState<File|null>(null);
  const safetyScanId=useRef("");
  const [aiBusy,setAiBusy]=useState(false);
  const [queued,setQueued]=useState<Array<{id:string;title:string;youtube_video_id:string;scheduled_publish_at:string|null}>>([]);
  const videoRef=useRef<HTMLVideoElement|null>(null);
  const streamRef=useRef<MediaStream|null>(null);
  const recorderRef=useRef<MediaRecorder|null>(null);
  const chunksRef=useRef<Blob[]>([]);
  const previewUrlRef=useRef("");

  useEffect(()=>()=>{streamRef.current?.getTracks().forEach(track=>track.stop());if(previewUrlRef.current)URL.revokeObjectURL(previewUrlRef.current);},[]);


  const refreshQueue=async()=>{if(!supabase)return;const {data}=await supabase.from("mc_lesson_videos").select("id,title,youtube_video_id,scheduled_publish_at").eq("is_smart_skill",true).eq("is_published",false).or("scheduled_publish_at.is.null,scheduled_publish_at.gt."+new Date().toISOString()).order("scheduled_publish_at",{ascending:true,nullsFirst:true});setQueued((data??[]) as typeof queued);};
  useEffect(()=>{void refreshQueue();},[]);
  const generateDetails=async()=>{
    if(!supabase||aiBusy)return;setAiBusy(true);setNotice("Gemini is preparing the video title and description…");
    try{
      const {data,error}=await supabase.functions.invoke("clinic-gemini",{body:{prompt:"Create an engaging Mathematics Clinic YouTube title and student-friendly description. Return JSON only with keys title and description. Current title: "+title+". Current description: "+description,systemInstruction:"You are the Mathematics Clinic content editor. Write accurate, warm, concise educational copy. Do not invent facts; use only details supplied by the Director."}});
      if(error)throw error;if(data?.error)throw new Error(String(data.error));
      const parsed=JSON.parse(String(data?.text||"").replace(/^\x60\x60\x60(?:json)?\s*/i,"").replace(/\s*\x60\x60\x60$/,""));
      if(typeof parsed.title==="string")setTitle(parsed.title.slice(0,100));
      if(typeof parsed.description==="string")setDescription(parsed.description.slice(0,5000));
      setNotice("Gemini suggestions are ready. Review them before uploading.");
    }catch(error){setNotice(error instanceof Error?error.message:"Gemini could not prepare the video details.");}
    finally{setAiBusy(false);}
  };
  const publishNow=async(video:{id:string;title:string;youtube_video_id:string})=>{
    if(!supabase||busy)return;setBusy(true);setNotice("Publishing this scheduled video now…");
    try{const {data,error}=await supabase.functions.invoke("clinic-youtube-live",{body:{action:"publish_now",video_id:video.youtube_video_id}});if(error)throw error;if(data?.error)throw new Error(String(data.error));setNotice("Published now. The video is available in YouTube Smart Skills.");await refreshQueue();}
    catch(error){setNotice(error instanceof Error?error.message:"The video could not be published.");}
    finally{setBusy(false);}
  };

  const chooseFile=(next:File|null)=>{setFile(next);setUploadedUrl("");setNotice("");setSafetyStatus("not_scanned");setSafetyMessage("");setScannedFile(null);safetyScanId.current="";if(previewUrlRef.current)URL.revokeObjectURL(previewUrlRef.current);previewUrlRef.current=next?URL.createObjectURL(next):"";if(videoRef.current){videoRef.current.srcObject=null;videoRef.current.src=previewUrlRef.current;}};

  const scanVideoSafety=async()=>{
    if(!supabase||!file||safetyStatus==="scanning")return;
    setSafetyStatus("scanning");setSafetyMessage("Scanning the complete video before YouTube upload. Keep this screen open.");
    const scanId=crypto.randomUUID();safetyScanId.current=scanId;
    const video=document.createElement("video");const objectUrl=URL.createObjectURL(file);
    video.src=objectUrl;video.preload="auto";video.playsInline=true;video.muted=false;video.volume=0;
    let context:AudioContext|undefined;let recorder:MediaRecorder|undefined;let destination:MediaStreamAudioDestinationNode|undefined;
    let timer:ReturnType<typeof setInterval>|undefined;let stopped=false;let flagged=false;let failure:Error|null=null;
    const pending:Promise<void>[]=[];
    const send=async(payload:Record<string,unknown>)=>{
      const {data,error}=await supabase!.functions.invoke("video-safety-monitor",{body:{action:"analyze_segment",source_kind:"other_app_video",source_id:scanId,title,owner_user_id:(await supabase!.auth.getUser()).data.user?.id??null,...payload}});
      if(error)throw new Error(error.message||"Video safety review could not connect.");
      if(data?.ok!==true)throw new Error(String(data?.error||"Video safety review failed."));
      if(data?.flagged===true){flagged=true;setSafetyStatus("blocked");setSafetyMessage("A possible safety violation was detected. This video is blocked from upload pending Director review.");}
    };
    const sampleFrame=async()=>{
      if(stopped||flagged||video.readyState<2||!video.videoWidth)return;
      const canvas=document.createElement("canvas");canvas.width=640;canvas.height=360;
      const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Video frame could not be inspected.");
      const scale=Math.max(640/video.videoWidth,360/video.videoHeight);
      const w=video.videoWidth*scale,h=video.videoHeight*scale;
      ctx.fillStyle="#000";ctx.fillRect(0,0,640,360);ctx.drawImage(video,(640-w)/2,(360-h)/2,w,h);
      const image=canvas.toDataURL("image/jpeg",0.55).split(",")[1]||"";
      await send({image_base64:image,image_mime_type:"image/jpeg",elapsed_ms:Math.round(video.currentTime*1000)});
    };
    try{
      await new Promise<void>((resolve,reject)=>{video.onloadedmetadata=()=>resolve();video.onerror=()=>reject(new Error("The selected video could not be decoded for safety review."));video.load();});
      if(!Number.isFinite(video.duration)||video.duration<=0)throw new Error("The video duration could not be verified.");
      try{
        context=new AudioContext();await context.resume();destination=context.createMediaStreamDestination();
        const source=context.createMediaElementSource(video);source.connect(destination);
        const mime=["audio/webm;codecs=opus","audio/webm","audio/ogg"].find(type=>MediaRecorder.isTypeSupported(type));
        if(mime){recorder=new MediaRecorder(destination.stream,{mimeType:mime,audioBitsPerSecond:32000});recorder.ondataavailable=(event)=>{if(!event.data.size||stopped)return;const task=(async()=>{const bytes=new Uint8Array(await event.data.arrayBuffer());let binary="";for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));await send({audio_base64:btoa(binary),audio_mime_type:mime.split(";")[0],elapsed_ms:Math.max(0,Math.round(video.currentTime*1000)-10000)});})();pending.push(task);task.catch(error=>{failure=error instanceof Error?error:new Error("Audio review failed.");});};recorder.start(10000);}
      }catch(error){throw new Error("Audio could not be inspected, so the video was not cleared for upload: "+(error instanceof Error?error.message:"audio capture unavailable"));}
      await sampleFrame();
      if(flagged)throw new Error("Potential safety violation detected.");
      await video.play();
      timer=setInterval(()=>{if(!stopped&&!flagged&&video.readyState>=2){void sampleFrame().catch(error=>{failure=error instanceof Error?error:new Error("Video frame review failed.");video.pause();});}},10000);
      await new Promise<void>((resolve,reject)=>{video.onended=()=>resolve();video.onerror=()=>reject(new Error("Video playback stopped before the safety scan finished."));});
      if(timer)clearInterval(timer);timer=undefined;
      if(recorder&&recorder.state!=="inactive")await new Promise<void>(resolve=>{recorder!.onstop=()=>resolve();recorder!.stop();});
      await Promise.all(pending);
      if(failure)throw failure;
      if(flagged)throw new Error("Potential safety violation detected.");
      await sampleFrame();
      if(flagged)throw new Error("Potential safety violation detected.");
      setScannedFile(file);setSafetyStatus("passed");setSafetyMessage("Full video scan passed. Upload is now enabled for this exact file.");
    }catch(error){
      if(timer)clearInterval(timer);video.pause();stopped=true;if(recorder&&recorder.state!=="inactive")try{recorder.stop();}catch(stopError){console.warn("Safety audio recorder cleanup failed.",stopError);}
      const message=error instanceof Error?error.message:"Video safety scan failed.";
      if(flagged){setSafetyStatus("blocked");setSafetyMessage(message);}else{setSafetyStatus("failed");setSafetyMessage(message+" Upload remains locked.");}
    }finally{
      stopped=true;if(timer)clearInterval(timer);video.pause();video.removeAttribute("src");video.load();URL.revokeObjectURL(objectUrl);
      destination?.stream.getTracks().forEach(track=>track.stop());await context?.close().catch(()=>undefined);
    }
  };

  const startRecording=async()=>{
    setNotice("");
    try{
      const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"},audio:true});
      streamRef.current=stream;
      if(videoRef.current){videoRef.current.srcObject=stream;await videoRef.current.play().catch(()=>{});}
      const mimeType=["video/webm;codecs=vp9,opus","video/webm;codecs=vp8,opus","video/webm"].find(type=>MediaRecorder.isTypeSupported(type));
      const recorder=new MediaRecorder(stream,mimeType?{mimeType}:undefined);
      chunksRef.current=[];
      recorder.ondataavailable=(event)=>{if(event.data.size)chunksRef.current.push(event.data);};
      recorder.onstop=()=>{
        const blob=new Blob(chunksRef.current,{type:recorder.mimeType||"video/webm"});
        const recorded=new File([blob],"mathematics-clinic-recording.webm",{type:blob.type});
        chooseFile(recorded);
        stream.getTracks().forEach(track=>track.stop());
        streamRef.current=null;
        setRecording(false);
        setNotice("Recording ready. Review it below, then upload it to your YouTube channel.");
      };
      recorderRef.current=recorder;recorder.start(1000);setRecording(true);
    }catch(error){setNotice(error instanceof Error?error.message:"Camera or microphone permission was not granted.");}
  };
  const stopRecording=()=>{if(recorderRef.current&&recorderRef.current.state!=="inactive")recorderRef.current.stop();};

  const upload=async()=>{
    if(!supabase){setNotice("Supabase connection is unavailable.");return;}
    if(!file){setNotice("Record a video or choose a video file first.");return;}
    if(safetyStatus!=="passed"||scannedFile!==file){setNotice("Complete a successful safety scan of this exact video before uploading.");return;}
    if(!title.trim()){setNotice("Enter a video title.");return;}
    if(scheduledAt&&new Date(scheduledAt).getTime()<=Date.now()){setNotice("Choose a future publication date and time.");return;}
    setBusy(true);setProgress(0);setNotice("Preparing secure YouTube upload…");setUploadedUrl("");
    try{
      const {data,error}=await supabase.functions.invoke("clinic-youtube-live",{body:{
        action:"upload_start",title:title.trim(),description, tags:tags.split(",").map(tag=>tag.trim()).filter(Boolean),
        privacy_status:scheduledAt?"private":privacy,publish_at:scheduledAt?new Date(scheduledAt).toISOString():null,mime_type:file.type||"video/mp4",size:file.size,
      }});
      if(error)throw new Error(error.message||"Could not prepare YouTube upload.");
      if(data?.error)throw new Error(String(data.error));
      const uploadUrl=String(data?.upload_url||"");
      const accessToken=String(data?.access_token||"");
      if(!uploadUrl||!accessToken)throw new Error("YouTube did not return a complete upload session.");
      setNotice("Uploading to your Mathematics Clinic YouTube channel…");
      let completedVideoId="";
      await new Promise<void>((resolve,reject)=>{
        const xhr=new XMLHttpRequest();
        xhr.open("PUT",uploadUrl,true);
        xhr.setRequestHeader("Authorization","Bearer "+accessToken);
        xhr.setRequestHeader("Content-Type",file.type||"application/octet-stream");
        xhr.upload.onprogress=(event)=>{if(event.lengthComputable)setProgress(Math.round(event.loaded/event.total*100));};
        xhr.onerror=()=>reject(new Error("Network interrupted the upload. Please try again with a stable connection."));
        xhr.onload=()=>{
          if(xhr.status===201||xhr.status===200){
            try{const result=JSON.parse(xhr.responseText);const id=String(result.id||"");if(!id)throw new Error("YouTube completed the request but did not return a video ID.");completedVideoId=id;setUploadedUrl("https://www.youtube.com/watch?v="+id);setProgress(100);resolve();}
            catch(error){reject(error);}
          }else{
            let message="YouTube upload failed ("+xhr.status+").";
            try{const result=JSON.parse(xhr.responseText);message=result?.error?.message||message;}catch{/* Keep the HTTP status message when YouTube returns a non-JSON error body. */}
            reject(new Error(message));
          }
        };
        xhr.send(file);
      });
      const {data:{user}}=await supabase.auth.getUser();if(!user)throw new Error("Your Mathematics Clinic session expired. Sign in again.");
      const visible=privacy==="public"||privacy==="unlisted";
      const {error:catalogueError}=await supabase.from("mc_lesson_videos").insert({youtube_video_id:completedVideoId,title:title.trim(),description,is_published:!scheduledAt&&visible,is_smart_skill:true,scheduled_publish_at:scheduledAt?new Date(scheduledAt).toISOString():null,created_by:user.id});
      if(catalogueError)throw new Error("YouTube received the video, but Mathematics Clinic could not save it to Smart Skills: "+catalogueError.message);
      await refreshQueue();
      setNotice(scheduledAt?"Video uploaded privately and scheduled. YouTube will publish it automatically at the selected time.":"Upload complete. Your video has been added to YouTube Smart Skills.");
    }catch(error){setNotice(error instanceof Error?error.message:"Video upload failed.");}
    finally{setBusy(false);}
  };

  const reconnect=async()=>{
    if(!supabase)return;
    setBusy(true);setNotice("Opening Google to approve YouTube video uploads…");
    try{const {data,error}=await supabase.functions.invoke("clinic-youtube-live",{body:{action:"start_oauth"}});if(error)throw error;if(!data?.auth_url)throw new Error(data?.error||"Google sign-in link was not returned.");window.location.assign(String(data.auth_url));}
    catch(error){setNotice(error instanceof Error?error.message:"Could not start YouTube reconnection.");setBusy(false);}
  };

  return <Card>
    <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Record & upload to YouTube</h3><span className="rounded-full bg-mist px-2 py-1 text-[10px] font-bold">DIRECT CHANNEL UPLOAD</span></div>
    <p className="mt-1 text-xs text-muted">Record with this device's camera and microphone, or select a video. The upload goes directly to the connected Mathematics Clinic YouTube channel.</p>
    <div className="mt-3 flex flex-wrap gap-2">
      <Btn disabled={busy||recording} onClick={()=>void startRecording()}>Start camera recording</Btn>
      <Btn tone="miss" disabled={!recording||busy} onClick={stopRecording}>Stop recording</Btn>
    </div>
    <div className="mt-3"><label className="text-xs font-semibold">Or choose a video from this device</label><input className="mt-1 block w-full text-sm" type="file" accept="video/*" disabled={busy||recording} onChange={event=>chooseFile(event.target.files?.[0]??null)}/></div>
    <video ref={videoRef} controls playsInline className="mt-3 max-h-72 w-full rounded-xl bg-black" />
    {file?<p className="mt-2 text-xs text-muted">{file.name} · {(file.size/1048576).toFixed(1)} MB</p>:null}
    {file?<div className="mt-3 rounded-xl border border-clinic/30 p-3"><p className="text-sm font-semibold">AI video safety scan</p><p className="mt-1 text-xs text-muted">The complete video is played through privately in this browser. Frames and short audio segments are checked; raw media is not saved in the safety report. Upload stays locked if scanning fails or finds a concern.</p><Btn className="mt-2 w-full" tone="ghost" disabled={busy||recording||safetyStatus==="scanning"} onClick={()=>void scanVideoSafety()}>{safetyStatus==="scanning"?"Scanning full video…":safetyStatus==="passed"?"Scan passed · Scan again":"Scan video before upload"}</Btn>{safetyMessage?<p role="status" className="mt-2 text-xs">{safetyMessage}</p>:null}</div>:null}
    <div className="mt-3 space-y-2">
      <label className="block text-xs font-semibold">YouTube title</label><Field value={title} onChange={event=>setTitle(event.target.value)} placeholder="Video title"/>
      <label className="block text-xs font-semibold">Description</label><Area value={description} onChange={event=>setDescription(event.target.value)} placeholder="Video description"/>
      <label className="block text-xs font-semibold">Tags (separate with commas)</label><Field value={tags} onChange={event=>setTags(event.target.value)} placeholder="Mathematics Clinic, algebra"/>
      <Btn tone="ghost" className="w-full" disabled={busy||aiBusy} onClick={()=>void generateDetails()}>{aiBusy?"Gemini is preparing…":"✨ Generate title & description with Gemini"}</Btn>
      <label className="block text-xs font-semibold">Schedule publication (optional · Nigeria time)</label><input type="datetime-local" min={new Date(Date.now()+16*60*1000-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16)} value={scheduledAt} onChange={event=>setScheduledAt(event.target.value)} className="min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm"/>
      <p className="text-[11px] text-muted">When scheduled, the video is uploaded as private and YouTube releases it automatically at the selected time. Leave blank to upload immediately.</p>
      <label className="block text-xs font-semibold">Who can watch now?</label><select value={privacy} onChange={event=>setPrivacy(event.target.value as typeof privacy)} disabled={!!scheduledAt} className="min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm"><option value="unlisted">Unlisted (available in the app)</option><option value="private">Private (not shown to students)</option><option value="public">Public</option></select>
      <Btn className="w-full" disabled={busy||recording||!file||safetyStatus!=="passed"||scannedFile!==file} onClick={()=>void upload()}>{busy?"Working…":scheduledAt?"Upload & schedule publication":privacy==="private"?"Save as private draft":"Publish video to YouTube"}</Btn>
      <Btn tone="ghost" className="w-full" disabled={busy} onClick={()=>void reconnect()}>Reconnect YouTube & approve upload permission</Btn>
    </div>
    {busy&&progress>0?<div className="mt-3"><div className="h-2 overflow-hidden rounded-full bg-mist"><div className="h-full bg-clinic transition-all" style={{width:progress+"%"}}/></div><p className="mt-1 text-xs text-muted">{progress}% uploaded</p></div>:null}
    {notice?<p role="status" className="mt-3 rounded-xl bg-mist p-3 text-xs">{notice}</p>:null}
    {uploadedUrl?<a className="mt-2 inline-block text-sm font-semibold text-clinic underline" href={uploadedUrl} target="_blank" rel="noreferrer">Open uploaded YouTube video</a>:null}
    {queued.length?<Card><h4 className="font-semibold">Scheduled Smart Skills</h4>{queued.map(video=><div key={video.id} className="flex items-center gap-2 border-b border-line py-2"><div className="min-w-0 flex-1"><p className="text-sm font-semibold">{video.title}</p><p className="text-xs text-muted">{video.scheduled_publish_at?new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeStyle:"short",timeZone:"Africa/Lagos"}).format(new Date(video.scheduled_publish_at))+" WAT":"Draft · ready to publish"}</p></div><Btn disabled={busy} onClick={()=>void publishNow(video)}>Publish now</Btn></div>)}</Card>:null}
  </Card>;
}
