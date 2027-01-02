import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/auth/supabase-client";
import { Btn, Card } from "@/components/clinic/chrome";
import { LessonQuestionBankLinks } from "@/components/clinic/lesson-question-bank-links";
import { uploadClinicChatVoice, registerLessonVoiceAsset, loadLessonVoiceAsset } from "@/lib/clinic/backend-auth";
import { LessonUnitVideoSource } from "@/components/clinic/lesson-unit-video-source";

type Topic={id:string;title:string;parent_topic_id:string|null;sort_order:number;academic_levels?:number[];audience_roles?:string[]};
type Unit={id:string;topic_id:string;unit_type:"introduction"|"lesson";lesson_number:number|null;title:string;youtube_video_id:string|null;video_url:string|null;caption:string;classwork_title:string|null;classwork_content:string|null;is_published:boolean;content_blocks:Block[]|null;academic_levels:number[];audience_roles:string[]};
type BlockPosition="before_video"|"after_video"|"after_classwork"|"end";
type Block={id:string;kind:"text"|"voice"|"video";title:string;position?:BlockPosition;text?:string;drive_file_id?:string;asset_id?:string;file_name?:string;duration_seconds?:number;youtube_video_id?:string;video_url?:string};
const makeId=()=>crypto.randomUUID();
const field="mt-1 min-h-11 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm";
const displayName=(unit:Unit)=>unit.unit_type==="introduction"?"Introduction":"Lesson "+unit.lesson_number;

export function DirectorLessonUnitStudio({topics}:{topics:Topic[]}){
 const [academicLevel,setAcademicLevel]=useState<1|2|3>(1);
 const [levelTopicIds,setLevelTopicIds]=useState<string[]>([]);
 const [sectionId,setSectionId]=useState("all");
 const [topicId,setTopicId]=useState("");
 const [subtopicId,setSubtopicId]=useState("");
 const [units,setUnits]=useState<Unit[]>([]);
 const [selectedId,setSelectedId]=useState("");
 const [unit,setUnit]=useState<Unit|null>(null);
 const [loading,setLoading]=useState(false);
 const [saving,setSaving]=useState(false);
 const [notice,setNotice]=useState("");
 const [error,setError]=useState("");
 const [recording,setRecording]=useState(false);
 const [recordingPaused,setRecordingPaused]=useState(false);
 const [voicePosition,setVoicePosition]=useState<BlockPosition>("after_classwork");
 const [recordingBusy,setRecordingBusy]=useState(false);
 const [pendingVoiceBlob,setPendingVoiceBlob]=useState<Blob|null>(null);
 const [pendingVoiceUrl,setPendingVoiceUrl]=useState("");
 const [undoVoiceBlob,setUndoVoiceBlob]=useState<Blob|null>(null);
 const [micLevel,setMicLevel]=useState(0);
 const analyser=useRef<AnalyserNode|null>(null);
 const micContext=useRef<AudioContext|null>(null);
 const meterTimer=useRef<number|null>(null);
 const recorder=useRef<MediaRecorder|null>(null);
 const voiceStartedAtRef=useRef(0);
 const stream=useRef<MediaStream|null>(null);
 const chunks=useRef<Blob[]>([]);
 const [aiSuggestion,setAiSuggestion]=useState("");
 const [aiBusy,setAiBusy]=useState(false);
 const [voiceUrls,setVoiceUrls]=useState<Record<string,string>>({});
 const [audienceTarget,setAudienceTarget]=useState<{kind:"topic"|"unit";id:string;title:string}|null>(null);
 const [audienceSelection,setAudienceSelection]=useState<string[]>([]);
 const [topicAudienceOverrides,setTopicAudienceOverrides]=useState<Record<string,{academic_levels:number[];audience_roles:string[]}>>({});
 const audienceHoldTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const suppressAudienceClick=useRef(false);
 const voiceUrlsRef=useRef<Record<string,string>>({});
 const autoCaptionRef=useRef("");
 const autoQuestionTitleRef=useRef("");
 const beginAudienceHold=(kind:"topic"|"unit",id:string,title:string,levels:number[]=[],roles:string[]=[])=>{suppressAudienceClick.current=false;if(audienceHoldTimer.current)clearTimeout(audienceHoldTimer.current);audienceHoldTimer.current=setTimeout(()=>{suppressAudienceClick.current=true;setAudienceTarget({kind,id,title});setAudienceSelection([...levels.map(x=>"level_"+x),...roles.filter(x=>x==="teacher"||x==="parent")]);},650);};
 const endAudienceHold=()=>{if(audienceHoldTimer.current){clearTimeout(audienceHoldTimer.current);audienceHoldTimer.current=null;}};
 const saveAudience=async()=>{if(!supabase||!audienceTarget)return;setSaving(true);setError("");setNotice("");try{const academic_levels=audienceSelection.filter(x=>x.startsWith("level_")).map(x=>Number(x.slice(6))).filter(x=>[1,2,3].includes(x));const selectedRoles=audienceSelection.filter(x=>x==="teacher"||x==="parent");const audience_roles=audienceTarget.kind==="unit"&&academic_levels.length?["student",...selectedRoles]:selectedRoles;const table=audienceTarget.kind==="topic"?"mc_lesson_topics":"mc_lesson_units";const {error}=await supabase.from(table).update({academic_levels,audience_roles}).eq("id",audienceTarget.id);if(error)throw error;if(audienceTarget.kind==="unit"){const {error:jobError}=await supabase.from("mc_lesson_video_upload_jobs").update({academic_levels,audience_roles}).eq("lesson_unit_id",audienceTarget.id).in("status",["draft","queued","uploading","staging"]);if(jobError)throw jobError;await reload(subtopicId);}else setTopicAudienceOverrides(current=>({...current,[audienceTarget.id]:{academic_levels,audience_roles}}));suppressAudienceClick.current=false;setNotice("Visibility saved. Only the selected audience groups can access this item.");setAudienceTarget(null);}catch(e){setError(e instanceof Error?e.message:"Audience visibility could not be saved.");}finally{setSaving(false);}};
 const levelTopics=useMemo(()=>topics.filter(t=>levelTopicIds.includes(t.id)),[topics,levelTopicIds]);
 const rootEntries=useMemo(()=>levelTopics.filter(t=>t.parent_topic_id===null).sort((a,b)=>a.sort_order-b.sort_order),[levelTopics]);
 const isSectionCurriculum=academicLevel===3&&rootEntries.length===7;
 const sections=isSectionCurriculum?rootEntries:[];
 const topicsInSection=useMemo(()=>topicId?topics.filter(t=>t.parent_topic_id===topicId).sort((a,b)=>a.sort_order-b.sort_order):[],[topics,topicId]);
 const legacySubtopics=useMemo(()=>topicId?topics.filter(t=>t.parent_topic_id===topicId).sort((a,b)=>a.sort_order-b.sort_order):[],[topics,topicId]);
 useEffect(()=>{let active=true;setSectionId("all");setTopicId("");setSubtopicId("");setSelectedId("");setUnit(null);if(!supabase){setLevelTopicIds([]);return;}void supabase.from("mc_lesson_topic_levels").select("topic_id").eq("academic_level",academicLevel).then(({data,error})=>{if(!active)return;if(error){setError(error.message);setLevelTopicIds([]);return;}setLevelTopicIds((data??[]).map((row:{topic_id:string})=>row.topic_id));});return()=>{active=false;};},[academicLevel]);
 useEffect(()=>{setTopicId("");setSubtopicId("");setSelectedId("");setUnit(null);},[sectionId]);
 useEffect(()=>{setSubtopicId("");setSelectedId("");setUnit(null);},[topicId]);
 const reload=async(id=subtopicId)=>{
  if(!supabase||!id){setUnits([]);setSelectedId("");setUnit(null);return;}
  setLoading(true);setError("");
  try{
   const {data,error}=await supabase.from("mc_lesson_units").select("id,topic_id,unit_type,lesson_number,title,youtube_video_id,video_url,caption,classwork_title,classwork_content,is_published,content_blocks,academic_levels,audience_roles").eq("topic_id",id).order("sort_order");
   if(error)throw error;
   const rows=(data??[]) as Unit[];setUnits(rows);
   if(selectedId){const match=rows.find(x=>x.id===selectedId);if(match)setUnit(match);else{setUnit(null);setSelectedId("");}}
  }catch(e){setError(e instanceof Error?e.message:"Lesson units could not be loaded.");}
  finally{setLoading(false);}
 };
 useEffect(()=>{void reload(subtopicId);},[subtopicId]);
 useEffect(()=>{const found=units.find(x=>x.id===selectedId);setUnit(found??null);},[selectedId,units]);
 const patch=(values:Partial<Unit>)=>setUnit(current=>current?({...current,...values}):current);
 const addUnit=async(kind:"introduction"|"lesson")=>{
  if(!supabase||!subtopicId)return;
  setSaving(true);setError("");setNotice("");
  try{
   if(kind==="introduction"&&units.some(x=>x.unit_type==="introduction"))throw new Error("This subtopic already has an Introduction.");
   const next=Math.max(0,...units.map(x=>x.lesson_number??0))+1;
   const title=kind==="introduction"?"Introduction":"Lesson "+next;
   const parentTopic=topics.find(item=>item.id===subtopicId);
   const {data,error}=await supabase.from("mc_lesson_units").insert({topic_id:subtopicId,unit_type:kind,lesson_number:kind==="introduction"?null:next,title,sort_order:(units.length+1)*100,is_published:false,caption:"",academic_levels:parentTopic?(parentTopic.academic_levels??[]):[academicLevel],audience_roles:parentTopic?[...(parentTopic.academic_levels?.length?["student"]:[]),...(parentTopic.audience_roles??[])]:["student"]}).select("id").single();
   if(error)throw error;
   await reload(subtopicId);setSelectedId(data.id);setNotice(title+" created. Open it to edit the lesson content.");
  }catch(e){setError(e instanceof Error?e.message:"Could not create lesson unit.");}
  finally{setSaving(false);}
 };
 const save=async()=>{
  if(!supabase||!unit)return;
  setSaving(true);setError("");setNotice("");
  try{
   const {error}=await supabase.from("mc_lesson_units").update({
    title:unit.title.trim(),youtube_video_id:unit.youtube_video_id||null,video_url:unit.video_url||null,
    caption:unit.caption||"",classwork_title:unit.classwork_title||"",classwork_content:unit.classwork_content||"",
    content_blocks:unit.content_blocks??[],is_published:unit.is_published,academic_levels:unit.academic_levels??[],audience_roles:unit.audience_roles??[],updated_at:new Date().toISOString()
   }).eq("id",unit.id);
   if(error)throw error;
   await reload(subtopicId);setNotice("Lesson saved. Publish it when you are ready for learners.");
  }catch(e){setError(e instanceof Error?e.message:"Lesson could not be saved.");}
  finally{setSaving(false);}
 };
 const onQuestionsChange=useCallback((prompts:string[])=>{if(!unit||!prompts.length)return;const topic=topics.find(t=>t.id===unit.topic_id);const parent=topics.find(t=>t.id===topic?.parent_topic_id);const questionTitle=prompts[0].trim().slice(0,100);const generated=["Question: "+prompts[0],topic?.title,parent?.title,"Mathematics Clinic"].filter(Boolean).join(" | ");if(!unit.title||unit.title===displayName(unit)||unit.title===autoQuestionTitleRef.current){autoQuestionTitleRef.current=questionTitle;if(unit.title!==questionTitle)patch({title:questionTitle});}if(!unit.caption||unit.caption===autoCaptionRef.current){autoCaptionRef.current=generated;if(unit.caption!==generated)patch({caption:generated});}},[unit,topics]);
 const addText=()=>patch({content_blocks:[...(unit?.content_blocks??[]),{id:makeId(),kind:"text",title:"Lesson note",position:"after_classwork",text:""}]});
 const moveBlock=(index:number,direction:-1|1)=>{
  if(!unit)return;const blocks=[...(unit.content_blocks??[])];const next=index+direction;if(next<0||next>=blocks.length)return;
  [blocks[index],blocks[next]]=[blocks[next],blocks[index]];patch({content_blocks:blocks});
 };
 const startVoice=async()=>{
  if(!navigator.mediaDevices?.getUserMedia||!("MediaRecorder" in window)){setError("Voice recording is not supported on this device/browser.");return;}
  setError("");setNotice("");
  try{
   const audio=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
   stream.current=audio;chunks.current=[];setPendingVoiceBlob(null);setUndoVoiceBlob(null);
   const AudioCtor=window.AudioContext||(window as unknown as {webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
   if(AudioCtor){const context=new AudioCtor();micContext.current=context;await context.resume();const source=context.createMediaStreamSource(audio);const meter=context.createAnalyser();meter.fftSize=2048;meter.smoothingTimeConstant=0.15;source.connect(meter);analyser.current=meter;if(context.state!=="running")throw new Error("Your microphone audio meter could not start. Check browser microphone permission and try again.");}
   const media=new MediaRecorder(audio);recorder.current=media;voiceStartedAtRef.current=Date.now();
   audio.getAudioTracks().forEach(track=>{track.addEventListener("mute",()=>{if(media.state==="recording"){media.pause();setRecordingPaused(true);setNotice("Microphone interrupted; recording paused. Resume when ready.");}});track.addEventListener("ended",()=>{if(media.state!=="inactive")media.stop();});});
   media.ondataavailable=e=>{if(e.data.size)chunks.current.push(e.data);};
   media.onstop=()=>{
    setRecording(false);setRecordingPaused(false);setMicLevel(0);
    const blob=new Blob(chunks.current,{type:media.mimeType||"audio/webm"});
    if(!blob.size){setError("The voice note is empty. Check microphone permission and try again.");}
    else{setPendingVoiceBlob(blob);setNotice("Recording marked. Play it back, then choose OK to attach it.");}
    audio.getTracks().forEach(t=>t.stop());stream.current=null;
    void micContext.current?.close().catch(()=>undefined);micContext.current=null;analyser.current=null;
   };
   media.start(250);setRecording(true);setNotice("Recording from your phone microphone…");
  }catch(e){setError(e instanceof Error?e.message:"Microphone permission was not granted.");}
 };
 const acceptVoice=async()=>{
  if(!pendingVoiceBlob||!unit)return;
  setRecordingBusy(true);setError("");setNotice("Saving the approved voice note privately to Google Drive…");
  try{
   const saved=await uploadClinicChatVoice(pendingVoiceBlob);
   const asset=await registerLessonVoiceAsset(unit.id,saved.drive_file_id);
   const block:Block={id:makeId(),kind:"voice",title:"Teacher voice note",position:voicePosition,drive_file_id:saved.drive_file_id,asset_id:asset.id,file_name:saved.file_name,duration_seconds:Math.max(1,Math.round((Date.now()-voiceStartedAtRef.current)/1000))};
   setUnit(current=>current?({...current,content_blocks:[...(current.content_blocks??[]),block]}):current);
   setUndoVoiceBlob(null);setPendingVoiceBlob(null);setNotice("Voice note attached. Save the lesson to keep it.");
  }catch(e){setError(e instanceof Error?e.message:"Voice note upload failed. Your recording is still available to retry.");}
  finally{setRecordingBusy(false);}
 };
 const cancelVoicePreview=()=>{if(pendingVoiceBlob){setUndoVoiceBlob(pendingVoiceBlob);setPendingVoiceBlob(null);setNotice("Recording cancelled. Tap Undo to restore it.");}};
 useEffect(()=>{if(!pendingVoiceBlob){setPendingVoiceUrl("");return;}const url=URL.createObjectURL(pendingVoiceBlob);setPendingVoiceUrl(url);return()=>URL.revokeObjectURL(url);},[pendingVoiceBlob]);
 useEffect(()=>{
  if(!recording||recordingPaused||!analyser.current)return;
  const data=new Float32Array(analyser.current.fftSize);
  meterTimer.current=window.setInterval(()=>{const meter=analyser.current;if(!meter)return;meter.getFloatTimeDomainData(data);let sum=0;for(const sample of data)sum+=sample*sample;const rms=Math.sqrt(sum/data.length);const noiseFloor=0.003;const audible=Math.max(0,rms-noiseFloor);const level=audible<0.001?0:Math.min(100,Math.round(audible*1800));setMicLevel(level);},60);
  return()=>{if(meterTimer.current!==null){window.clearInterval(meterTimer.current);meterTimer.current=null;}};
 },[recording,recordingPaused]);
 const attachAudioFile=async(file:File)=>{
  setRecordingBusy(true);setError("");setNotice("");
  try{
   if(!file.type.startsWith("audio/"))throw new Error("Choose an audio file from your phone.");
   const saved=await uploadClinicChatVoice(file);
   const asset=await registerLessonVoiceAsset(unit?.id??"",saved.drive_file_id);
   const block:Block={id:makeId(),kind:"voice",title:file.name||"Attached audio",position:voicePosition,drive_file_id:saved.drive_file_id,asset_id:asset.id,file_name:saved.file_name,duration_seconds:0};
   setUnit(current=>current?({...current,content_blocks:[...(current.content_blocks??[]),block]}):current);
   setNotice("Audio attached and stored privately in Google Drive. Save the lesson to keep it.");
  }catch(e){setError(e instanceof Error?e.message:"Audio attachment failed.");}
  finally{setRecordingBusy(false);}
 };
 const addVideoBlock=(youtubeId:string,url:string)=>{
  const block:Block={id:makeId(),kind:"video",title:"Lesson video "+(1+(unit?.content_blocks??[]).filter(x=>x.kind==="video").length),position:"before_video",youtube_video_id:youtubeId,video_url:url};
  patch({youtube_video_id:youtubeId,video_url:url,content_blocks:[...(unit?.content_blocks??[]),block]});
 };
 const stopVoice=()=>{if(recorder.current&&recorder.current.state!=="inactive")recorder.current.stop();};
 const toggleVoicePause=()=>{const media=recorder.current;if(!media)return;if(media.state==="recording"){media.pause();setRecordingPaused(true);setNotice("Voice recording paused. Resume when you are ready.");}else if(media.state==="paused"){media.resume();setRecordingPaused(false);setNotice("Voice recording resumed.");}};
 const playVoice=async(block:Block)=>{
  if(voiceUrls[block.id])return;
  if(!block.asset_id){setError("This voice note has no secure lesson playback reference. Re-record it and save the lesson.");return;}
  try{const url=await loadLessonVoiceAsset(block.asset_id);voiceUrlsRef.current[block.id]=url;setVoiceUrls(current=>({...current,[block.id]:url}));}
  catch(e){setError(e instanceof Error?e.message:"The lesson voice note could not be loaded.");}
 };
 useEffect(()=>()=>{Object.values(voiceUrlsRef.current).forEach(url=>URL.revokeObjectURL(url));},[]);
 const renderBlocks=(position:BlockPosition)=>{
  const blocks=(unit?.content_blocks??[]).map((block,index)=>({block,index})).filter(({block})=>block.kind!=="video"&&(block.position??"after_classwork")===position);
  if(!blocks.length)return null;
  return <section className="rounded-xl border border-dashed border-clinic p-3"><h6 className="text-xs font-semibold text-clinic">{position==="before_video"?"Before video":position==="after_video"?"After video":position==="after_classwork"?"After classwork":"End of lesson"}</h6>{blocks.map(({block,index})=><div key={block.id} className="mt-2 rounded-lg border border-line p-2"><div className="flex items-center justify-between gap-2"><b className="text-sm">{index+1}. {block.title}</b><div className="flex gap-1"><Btn tone="ghost" disabled={index===0} onClick={()=>reorder(index,-1)}>↑</Btn><Btn tone="ghost" disabled={index===(unit?.content_blocks?.length??0)-1} onClick={()=>reorder(index,1)}>↓</Btn><Btn tone="miss" onClick={()=>patch({content_blocks:(unit?.content_blocks??[]).filter(x=>x.id!==block.id)})}>Remove</Btn></div></div><label className="mt-2 block text-xs">Place in lesson<select className={field} value={block.position??"after_classwork"} onChange={e=>patch({content_blocks:(unit?.content_blocks??[]).map(x=>x.id===block.id?({...x,position:e.target.value as BlockPosition}):x)})}><option value="before_video">Before video</option><option value="after_video">After video</option><option value="after_classwork">After classwork</option><option value="end">End of lesson</option></select></label>{block.kind==="text"?<textarea className={field} rows={3} value={block.text??""} onChange={e=>patch({content_blocks:(unit?.content_blocks??[]).map(x=>x.id===block.id?({...x,text:e.target.value}):x)})}/>:<><p className="text-xs text-muted">Saved privately in Google Drive: {block.file_name} · {block.duration_seconds??0}s</p><div className="mt-2">{voiceUrls[block.id]?<audio controls className="w-full" src={voiceUrls[block.id]}/>:<Btn tone="ghost" onClick={()=>void playVoice(block)}>Load and play voice note</Btn>}</div></>}</div>)}</section>;
 };
 const suggestCaption=async()=>{
  if(!unit||!supabase)return;
  const topic=topics.find(t=>t.id===subtopicId);const parent=topics.find(t=>t.id===topic?.parent_topic_id);
  const context=[unit.title,topic?.title,parent?.title,"Mathematics Clinic"].filter(Boolean).join(" | ");
  setAiBusy(true);setError("");setAiSuggestion("");
  try{const {data,error}=await supabase.functions.invoke("clinic-gemini",{body:{systemInstruction:"You are an expert Nigerian mathematics teacher and education copywriter. Improve a Mathematics Clinic lesson caption. Preserve the exact mathematical meaning, use clear learner-friendly English, include the supplied topic context, and return only the proposed caption. Never invent syllabus claims.",prompt:"Improve this existing lesson caption while retaining its meaning. Context: "+context+". Existing caption: "+(unit.caption||context)+". Keep it concise, useful, and suitable beneath a lesson video."}});if(error)throw error;if(data?.error)throw new Error(String(data.error));if(typeof data?.text!=="string"||!data.text.trim())throw new Error("Gemini did not return a caption.");setAiSuggestion(data.text.trim());}
  catch(e){setError(e instanceof Error?e.message:"AI caption suggestion failed.");}
  finally{setAiBusy(false);}
 };
 const applySuggestion=()=>{if(aiSuggestion)patch({caption:aiSuggestion});setAiSuggestion("");};
 const reorder=(index:number,direction:-1|1)=>moveBlock(index,direction);
 return <Card>
  <div><h4 className="font-semibold">Lesson units and dedicated editor</h4><p className="mt-1 text-xs text-muted">Select the academic level. Level 3 is arranged in the seven original sections, then topic, then subtopic. Use All Topics to browse all seven sections. Lesson units are attached only to the selected subtopic.</p></div>
  <div className="mt-3 grid grid-cols-3 gap-2">{([1,2,3] as const).map(level=><button key={level} type="button" onClick={()=>setAcademicLevel(level)} className={"rounded-xl border px-3 py-3 text-sm font-bold "+(academicLevel===level?"border-clinic bg-clinic/10 text-clinic":"border-line bg-card")}>Level {level}</button>)}</div>
  {isSectionCurriculum?<section className="mt-3 space-y-3">
   <div className="flex flex-wrap gap-2"><button type="button" onClick={()=>{setSectionId("all");setTopicId("");setSubtopicId("");}} className={"rounded-xl border px-3 py-2 text-sm font-bold "+(sectionId==="all"?"border-clinic bg-clinic/10 text-clinic":"border-line")}>All Topics</button>{sections.map((section,index)=><button key={section.id} type="button" onClick={()=>{setSectionId(section.id);setTopicId("");setSubtopicId("");}} className={"rounded-xl border px-3 py-2 text-sm font-bold "+(sectionId===section.id?"border-clinic bg-clinic/10 text-clinic":"border-line")}>Section {index+1}</button>)}</div>
   {(sectionId==="all"?sections:sections.filter(section=>section.id===sectionId)).map(section=><div key={section.id} className="rounded-xl border border-line p-3"><h5 className="font-semibold" onPointerDown={()=>beginAudienceHold("topic",section.id,section.title,topicAudienceOverrides[section.id]?.academic_levels??section.academic_levels??[],topicAudienceOverrides[section.id]?.audience_roles??section.audience_roles??[])} onPointerUp={endAudienceHold} onPointerLeave={endAudienceHold} onContextMenu={e=>{e.preventDefault();setAudienceTarget({kind:"topic",id:section.id,title:section.title});setAudienceSelection([...(topicAudienceOverrides[section.id]?.academic_levels??section.academic_levels??[]).map(x=>"level_"+x),...(topicAudienceOverrides[section.id]?.audience_roles??section.audience_roles??[])]);}}>Section {sections.findIndex(x=>x.id===section.id)+1}: {section.title}</h5><div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">{topics.filter(t=>t.parent_topic_id===section.id).sort((a,b)=>a.sort_order-b.sort_order).map(topic=><button key={topic.id} type="button" onPointerDown={()=>beginAudienceHold("topic",topic.id,topic.title,topicAudienceOverrides[topic.id]?.academic_levels??topic.academic_levels??[],topicAudienceOverrides[topic.id]?.audience_roles??topic.audience_roles??[])} onPointerUp={endAudienceHold} onPointerLeave={endAudienceHold} onContextMenu={e=>{e.preventDefault();setAudienceTarget({kind:"topic",id:topic.id,title:topic.title});setAudienceSelection([...(topicAudienceOverrides[topic.id]?.academic_levels??topic.academic_levels??[]).map(x=>"level_"+x),...(topicAudienceOverrides[topic.id]?.audience_roles??topic.audience_roles??[])]);}} onClick={()=>{if(suppressAudienceClick.current){suppressAudienceClick.current=false;return;}setTopicId(topic.id);setSubtopicId("");setSelectedId("");setUnit(null);}} className={"rounded-xl border p-3 text-left text-sm font-semibold "+(topicId===topic.id?"border-clinic bg-clinic/10":"border-line")}>{topic.title}<span className="mt-1 block text-xs font-normal text-muted">View subtopics</span></button>)}</div></div>)}
   {topicId?<div className="rounded-xl border border-clinic p-3"><h6 className="font-semibold">{topics.find(t=>t.id===topicId)?.title}</h6><p className="mt-1 text-xs text-muted">Choose a subtopic. If no subtopics were supplied for this topic, lessons can be attached directly to the topic.</p>{topicsInSection.length?<div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">{topicsInSection.map(sub=><button key={sub.id} type="button" onPointerDown={()=>beginAudienceHold("topic",sub.id,sub.title,topicAudienceOverrides[sub.id]?.academic_levels??sub.academic_levels??[],topicAudienceOverrides[sub.id]?.audience_roles??sub.audience_roles??[])} onPointerUp={endAudienceHold} onPointerLeave={endAudienceHold} onContextMenu={e=>{e.preventDefault();setAudienceTarget({kind:"topic",id:sub.id,title:sub.title});setAudienceSelection([...(topicAudienceOverrides[sub.id]?.academic_levels??sub.academic_levels??[]).map(x=>"level_"+x),...(topicAudienceOverrides[sub.id]?.audience_roles??sub.audience_roles??[])]);}} onClick={()=>{if(suppressAudienceClick.current){suppressAudienceClick.current=false;return;}setSubtopicId(sub.id);setSelectedId("");setUnit(null);}} className={"rounded-xl border p-3 text-left text-sm font-semibold "+(subtopicId===sub.id?"border-clinic bg-clinic/10":"border-line")}>{sub.title}<span className="mt-1 block text-xs font-normal text-muted">Open lesson units</span></button>)}</div>:<button type="button" onClick={()=>{setSubtopicId(topicId);setSelectedId("");setUnit(null);}} className="mt-2 rounded-xl border border-line p-3 text-sm font-semibold">Open lessons for this topic</button>}</div>:null}
  </section>:<section className="mt-3 space-y-2">
   <section className="rounded-xl border border-line p-3"><p className="text-xs font-semibold text-muted">Choose a topic · press and hold to set visibility</p><div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">{rootEntries.map(t=><button key={t.id} type="button" onPointerDown={()=>beginAudienceHold("topic",t.id,t.title,topicAudienceOverrides[t.id]?.academic_levels??t.academic_levels??[],topicAudienceOverrides[t.id]?.audience_roles??t.audience_roles??[])} onPointerUp={endAudienceHold} onPointerLeave={endAudienceHold} onContextMenu={e=>{e.preventDefault();setAudienceTarget({kind:"topic",id:t.id,title:t.title});setAudienceSelection([...(topicAudienceOverrides[t.id]?.academic_levels??t.academic_levels??[]).map(x=>"level_"+x),...(topicAudienceOverrides[t.id]?.audience_roles??t.audience_roles??[])]);}} onClick={()=>{if(suppressAudienceClick.current){suppressAudienceClick.current=false;return;}setTopicId(t.id);}} className={"rounded-xl border p-3 text-left text-sm font-semibold "+(topicId===t.id?"border-clinic bg-clinic/10":"border-line")}>{t.title}</button>)}</div></section>
   <label className="block text-xs font-semibold">Subtopic<select className={field} value={subtopicId} onChange={e=>{setSubtopicId(e.target.value);setSelectedId("");setUnit(null);}} disabled={!topicId}><option value="">Choose a subtopic</option>{legacySubtopics.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</select></label>
   {!rootEntries.length?<p className="rounded-xl bg-mist p-3 text-sm text-muted">No topics are assigned to Level {academicLevel} yet. Choose another level or assign topics in Curriculum & video tools.</p>:null}
   {!unit&&legacySubtopics.length?<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{legacySubtopics.map(t=><button key={t.id} type="button" onClick={()=>{setSubtopicId(t.id);setSelectedId("");setUnit(null);}} className={"rounded-xl border p-3 text-left text-sm font-semibold "+(subtopicId===t.id?"border-clinic bg-clinic/10":"border-line")}>{t.title}<span className="mt-1 block text-xs font-normal text-muted">Open lesson units</span></button>)}</div>:null}
  </section>}
  {subtopicId&&!unit?<div className="mt-3 space-y-2">
   <div className="flex gap-2"><Btn tone="ghost" disabled={saving||units.some(x=>x.unit_type==="introduction")} onClick={()=>void addUnit("introduction")}>＋ Introduction</Btn><Btn disabled={saving} onClick={()=>void addUnit("lesson")}>＋ Add lesson</Btn></div>
   {loading?<p className="text-sm text-muted">Loading units…</p>:units.length?[...units].sort((left,right)=>left.unit_type===right.unit_type?(left.lesson_number??0)-(right.lesson_number??0):left.unit_type==="introduction"?-1:1).map((item,index)=>{const sequence=index+1;const label=item.unit_type==="introduction"?"Introduction ("+sequence+")":"Lesson "+item.lesson_number+" ("+sequence+")";const defaultTitle=displayName(item);return <button key={item.id} type="button" onPointerDown={()=>beginAudienceHold("unit",item.id,label,item.academic_levels??[],item.audience_roles??[])} onPointerUp={endAudienceHold} onPointerLeave={endAudienceHold} onContextMenu={e=>{e.preventDefault();setAudienceTarget({kind:"unit",id:item.id,title:label});setAudienceSelection([...(item.academic_levels??[]).map(x=>"level_"+x),...(item.audience_roles??[]).filter(x=>x!=="student")]);}} onClick={()=>{if(suppressAudienceClick.current){suppressAudienceClick.current=false;return;}setSelectedId(item.id);}} className="flex w-full items-center justify-between rounded-xl border border-line p-3 text-left"><span><b>{label}</b><small className="block text-muted">{item.title!==defaultTitle?item.title+" · ":""}{item.is_published?"Published":"Draft"}</small></span><span>›</span></button>; }):<p className="rounded-xl bg-mist p-3 text-sm">No lessons yet. Add an Introduction or create Lesson 1.</p>}
  </div>:null}
  {unit?<div className="fixed inset-0 z-[100] overflow-y-auto bg-card p-4"><div className="mx-auto max-w-3xl"><div className="space-y-3">
   <div className="flex items-center justify-between"><div><p className="text-xs text-muted">Dedicated lesson editor</p><h5 className="font-semibold">{(()=>{const ordered=[...units].sort((left,right)=>left.unit_type===right.unit_type?(left.lesson_number??0)-(right.lesson_number??0):left.unit_type==="introduction"?-1:1);const position=Math.max(1,ordered.findIndex(item=>item.id===unit.id)+1);return unit.unit_type==="introduction"?"Introduction ("+position+")":"Lesson "+unit.lesson_number+" ("+position+")";})()}</h5></div><Btn tone="ghost" onClick={()=>{setSelectedId("");setUnit(null);}}>← Unit list</Btn></div>
   <label className="block text-xs font-semibold">Lesson title<input className={field} value={unit.title} onChange={e=>patch({title:e.target.value})}/></label>
   {renderBlocks("before_video")}
   <section className="rounded-xl border border-line p-3"><div className="flex items-center justify-between"><b>Video lessons</b><span className="text-xs text-muted">Add multiple videos</span></div>
    {unit.youtube_video_id?<div className="mt-2 overflow-hidden rounded-lg bg-black"><iframe className="aspect-video w-full" src={"https://www.youtube-nocookie.com/embed/"+unit.youtube_video_id} title={unit.title+" video 1"} allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowFullScreen/></div>:null}
    {(unit.content_blocks??[]).filter(x=>x.kind==="video").map((block,index)=><div key={block.id} className="mt-3 rounded-xl border border-line p-2"><div className="flex items-center justify-between gap-2"><b className="text-sm">Video {index+2}</b><Btn tone="miss" onClick={()=>patch({content_blocks:(unit.content_blocks??[]).filter(x=>x.id!==block.id)})}>Remove</Btn></div><div className="mt-2 aspect-video overflow-hidden rounded-lg bg-black"><iframe className="h-full w-full" src={"https://www.youtube-nocookie.com/embed/"+block.youtube_video_id} title={block.title} allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowFullScreen/></div><label className="mt-2 block text-xs">Position<select className={field} value={block.position??"before_video"} onChange={e=>patch({content_blocks:(unit.content_blocks??[]).map(x=>x.id===block.id?({...x,position:e.target.value as BlockPosition}):x)})}><option value="before_video">Before the main video</option><option value="after_video">After the main video</option></select></label></div>)}
    <LessonUnitVideoSource unitId={unit.id} title={unit.title} caption={unit.caption??""} onLinked={addVideoBlock}/>
   </section>{renderBlocks("after_video")}
   <section className="rounded-xl border border-line p-3"><b>Caption under this video</b><textarea className={field} rows={4} value={unit.caption??""} onChange={e=>patch({caption:e.target.value})} placeholder="The lesson caption appears under the video…"/><div className="mt-2 flex flex-wrap gap-2"><Btn tone="ghost" disabled={aiBusy} onClick={()=>void suggestCaption()}>{aiBusy?"Asking AI…":"Ask AI to improve caption"}</Btn>{aiSuggestion?<Btn onClick={applySuggestion}>Use suggestion</Btn>:null}</div>{aiSuggestion?<p className="mt-2 rounded-lg bg-mist p-3 text-sm">{aiSuggestion}</p>:null}<p className="mt-1 text-xs text-muted">Suggestion is optional; it never replaces your caption unless you choose Use suggestion.</p></section>
   <LessonQuestionBankLinks lessonUnitId={unit.id} topicId={topics.find(t=>t.id===unit.topic_id)?.parent_topic_id??unit.topic_id} topicTitle={topics.find(t=>t.id===topics.find(s=>s.id===unit.topic_id)?.parent_topic_id)?.title??""} subtopicTitle={topics.find(t=>t.id===unit.topic_id)?.title??""} onSelectedQuestionsChange={onQuestionsChange} canEdit={true} canUnlockSolutions={false}/>
   <section className="rounded-xl border border-line p-3"><b>Classwork / assignment</b><input className={field} value={unit.classwork_title??""} onChange={e=>patch({classwork_title:e.target.value})} placeholder="Classwork title"/><textarea className={field} rows={4} value={unit.classwork_content??""} onChange={e=>patch({classwork_content:e.target.value})} placeholder="Write instructions or assignment content…"/></section>
   {renderBlocks("after_classwork")}
   <section className="rounded-xl border-2 border-sky-500/50 bg-sky-500/5 p-3"><div className="flex items-center justify-between gap-2"><b className="text-sky-700">Audio attachment</b><span className="text-xs text-muted">Record or choose audio</span></div><label className="mt-2 block text-xs">Place this audio<select className={field} value={voicePosition} onChange={e=>setVoicePosition(e.target.value as BlockPosition)}><option value="before_video">Before the video</option><option value="after_video">After the video</option><option value="after_classwork">After classwork</option><option value="end">At the end</option></select></label><div className="mt-2 flex flex-wrap gap-2"><Btn tone="ghost" disabled={recording||recordingBusy||!!pendingVoiceBlob} onClick={()=>void startVoice()}>● Record with microphone</Btn><label className="inline-flex cursor-pointer items-center rounded-xl border border-sky-500 px-3 py-2 text-sm font-semibold text-sky-700">Choose from phone<input className="hidden" type="file" accept="audio/*" disabled={recordingBusy||!!pendingVoiceBlob} onChange={e=>{const file=e.target.files?.[0];if(file)void attachAudioFile(file);e.currentTarget.value="";}}/></label></div>{recording?<div className="mt-3 rounded-xl bg-mist p-3"><div className="flex items-center justify-between text-xs font-semibold"><span className="text-miss">● Recording from microphone</span><span>{micLevel}% input</span></div><div className="mt-2 flex h-10 items-center gap-1" aria-label="Live microphone waveform">{Array.from({length:24},(_,index)=><span key={index} className="flex-1 rounded-full bg-sky-500 transition-all" style={{height:Math.max(3,Math.min(38,3+micLevel*(0.2+((index*7)%11)/11)))+"px",opacity:micLevel===0?.35:Math.max(.35,micLevel/100)}}/>)}</div><p className="mt-1 text-[11px] text-muted">Speak into your phone. The waveform responds to microphone sound.</p><div className="mt-2 flex flex-wrap gap-2"><Btn tone="ghost" onClick={toggleVoicePause}>{recordingPaused?"Resume":"Pause"}</Btn><Btn tone="miss" onClick={stopVoice}>Mark · Stop</Btn></div></div>:null}{pendingVoiceBlob&&pendingVoiceUrl?<div className="mt-3 rounded-xl border border-sky-500/40 p-3"><b className="text-sm">Listen to your recording</b><audio controls preload="metadata" className="mt-2 w-full" src={pendingVoiceUrl}/><div className="mt-3 flex flex-wrap gap-2"><Btn disabled={recordingBusy} onClick={()=>void acceptVoice()}>OK · Attach recording</Btn><Btn tone="miss" disabled={recordingBusy} onClick={cancelVoicePreview}>Cancel</Btn></div></div>:null}{undoVoiceBlob&&!pendingVoiceBlob?<div className="mt-2"><Btn tone="ghost" onClick={()=>{setPendingVoiceBlob(undoVoiceBlob);setUndoVoiceBlob(null);setNotice("Recording restored. You can play it and attach it.");}}>Undo cancel</Btn></div>:null}{recordingBusy?<p className="mt-2 text-xs text-muted">Saving audio to Google Drive…</p>:null}</section>
   <section className="rounded-xl border border-line p-3"><div className="flex items-center justify-between"><b>Lesson sequence</b><Btn tone="ghost" onClick={addText}>＋ Add text</Btn></div><p className="mt-1 text-xs text-muted">Audio and video items appear in their selected positions above; change an item's position to move it immediately.</p></section>
   {renderBlocks("end")}
   <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={unit.is_published} onChange={e=>patch({is_published:e.target.checked})}/> Publish this lesson</label>
   <Btn className="w-full" disabled={saving||!unit.title.trim()} onClick={()=>void save()}>{saving?"Saving lesson…":"Save lesson changes"}</Btn>
   {error?<p role="alert" className="text-sm text-miss">{error}</p>:null}{notice?<p role="status" className="text-xs text-clinic">{notice}</p>:null}
  </div></div></div>:null}
  {audienceTarget?<div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true"><div className="w-full max-w-sm rounded-2xl border border-line bg-card p-4 shadow-xl"><div className="flex items-center justify-between gap-2"><div><p className="text-xs text-muted">Visibility settings</p><h5 className="font-semibold">{audienceTarget.title}</h5></div><button type="button" className="rounded-full px-3 py-1 text-xl" onClick={()=>{setAudienceTarget(null);suppressAudienceClick.current=false;}}>×</button></div><p className="mt-2 text-sm text-muted">Press and hold an item to change who can see it. Only checked groups will see this item.</p><div className="mt-3 space-y-2">{([{value:"level_1",label:"Level 1"},{value:"level_2",label:"Level 2"},{value:"level_3",label:"Level 3"},{value:"teacher",label:"Teacher"},{value:"parent",label:"Parent"}]).map(option=><label key={option.value} className="flex items-center gap-3 rounded-lg border border-line p-3 text-sm"><input type="checkbox" checked={audienceSelection.includes(option.value)} onChange={e=>setAudienceSelection(current=>e.target.checked?[...current,option.value]:current.filter(x=>x!==option.value))}/>{option.label}</label>)}</div><div className="mt-3 flex gap-2"><Btn className="flex-1" disabled={saving} onClick={()=>void saveAudience()}>{saving?"Saving…":"Save audience"}</Btn><Btn tone="ghost" onClick={()=>{setAudienceTarget(null);suppressAudienceClick.current=false;}}>Cancel</Btn></div></div></div>:null}
  {!unit&&error?<p role="alert" className="mt-2 text-sm text-miss">{error}</p>:null}{!unit&&notice?<p role="status" className="mt-2 text-xs text-clinic">{notice}</p>:null}
 </Card>;
}
