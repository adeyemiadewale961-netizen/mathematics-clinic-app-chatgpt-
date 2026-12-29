import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders={
  "Access-Control-Allow-Origin":"*",
  "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods":"POST, OPTIONS",
};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
const hex=(bytes:Uint8Array)=>[...bytes].map((b)=>b.toString(16).padStart(2,"0")).join("");
const base64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes));
const fromBase64=(value:string)=>Uint8Array.from(atob(value),(c)=>c.charCodeAt(0));
const sha256=async(value:string)=>hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))));
async function encrypt(value:string,keyText:string){
  const raw=fromBase64(keyText);if(raw.length!==32)throw new Error("GOOGLE_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  const key=await crypto.subtle.importKey("raw",raw,"AES-GCM",false,["encrypt"]);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(value));
  return {ciphertext:base64(new Uint8Array(cipher)),iv:base64(iv)};
}
async function decrypt(ciphertext:string,ivText:string,keyText:string){
  const raw=fromBase64(keyText);if(raw.length!==32)throw new Error("GOOGLE_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  const key=await crypto.subtle.importKey("raw",raw,"AES-GCM",false,["decrypt"]);
  const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:fromBase64(ivText)},key,fromBase64(ciphertext));
  return new TextDecoder().decode(plain);
}

Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
  if(req.method!=="POST")return json({error:"POST required"},405);
  const supabaseUrl=Deno.env.get("SUPABASE_URL")||"";
  const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
  const anonKey=Deno.env.get("SUPABASE_ANON_KEY")||"";
  const clientId=Deno.env.get("YOUTUBE_CLIENT_ID")||"";
  const clientSecret=Deno.env.get("YOUTUBE_CLIENT_SECRET")||"";
  const encryptionKey=Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY")||"";
  if(!supabaseUrl||!serviceKey||!anonKey||!clientId||!clientSecret||!encryptionKey)return json({error:"YouTube Live is not configured. Required server secrets are missing."},503);
  const authHeader=req.headers.get("Authorization")||"";
  const token=authHeader.replace(/^Bearer\s+/i,"");
  if(!token)return json({error:"Sign in required"},401);
  const userClient=createClient(supabaseUrl,anonKey,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:userError}=await userClient.auth.getUser(token);
  if(userError||!user)return json({error:"Your session could not be verified"},401);
  const admin=createClient(supabaseUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:roleRows}=await admin.from("user_roles").select("role").eq("user_id",user.id);
  const {data:identityRows}=await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id",user.id);
  const clinicIds=(identityRows??[]).map((row:{clinic_id:string})=>row.clinic_id);
  const {data:accounts}=clinicIds.length?await admin.from("mc_clinic_accounts").select("account_role").in("clinic_id",clinicIds):{data:[]};
  const allowed=(roleRows??[]).some((row:{role:string})=>["director","admin","lead_admin","lead","manager"].includes(String(row.role).toLowerCase()))
    ||(accounts??[]).some((row:{account_role:string})=>["director","admin","lead_admin","lead","manager"].includes(String(row.account_role).toLowerCase()));
  if(!allowed)return json({error:"Only an authorised Mathematics Clinic administrator can manage YouTube Live"},403);
  const redirectUri=supabaseUrl.replace(/\/$/,"")+"/functions/v1/google-drive-oauth";
  const youtubeFetch=async(path:string,method="GET",body?:unknown,accessToken?:string)=>{
    const response=await fetch("https://www.googleapis.com/youtube/v3/"+path,{
      method,headers:{Authorization:"Bearer "+accessToken,"Content-Type":"application/json"},
      ...(body===undefined?{}:{body:JSON.stringify(body)}),
    });
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data?.error?.message||"YouTube API request failed ("+response.status+")");
    return data;
  };
  const getAccessToken=async()=>{
    const {data:connection,error}=await admin.from("mc_youtube_live_connection").select("*").eq("singleton",true).maybeSingle();
    if(error||!connection)return null;
    const refreshToken=await decrypt(connection.refresh_token_ciphertext,connection.encryption_iv,encryptionKey);
    const response=await fetch("https://oauth2.googleapis.com/token",{
      method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,refresh_token:refreshToken,grant_type:"refresh_token"}),
    });
    const data=await response.json().catch(()=>({}));
    if(!response.ok||!data.access_token)throw new Error(data.error_description||data.error||"Could not refresh YouTube access. Reconnect the channel.");
    return {accessToken:String(data.access_token),connection};
  };
  try{
    const body=await req.json().catch(()=>({})) as Record<string,unknown>;
    const action=String(body.action||"");
    if(action==="start_oauth"){
      const state=base64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
      const {error}=await admin.from("mc_youtube_oauth_states").insert({state_hash:await sha256(state),requested_by:user.id,expires_at:new Date(Date.now()+10*60*1000).toISOString()});
      if(error)return json({error:"Could not start secure YouTube sign-in"},503);
      const authUrl=new URL("https://accounts.google.com/o/oauth2/v2/auth");
      authUrl.search=new URLSearchParams({
        client_id:clientId,redirect_uri:redirectUri,response_type:"code",
        scope:"openid email https://www.googleapis.com/auth/youtube.force-ssl https://www.googleapis.com/auth/youtube.upload",
        access_type:"offline",prompt:"consent",include_granted_scopes:"true",state,
      }).toString();
      return json({auth_url:authUrl.toString()});
    }
    if(action==="set_thumbnail"){
      const videoId=String(body.video_id||"").trim();
      const encoded=String(body.thumbnail_base64||"");
      if(!/^[A-Za-z0-9_-]{11}$/.test(videoId)||!encoded||encoded.length>5_000_000)return json({error:"A valid video ID and JPEG thumbnail are required."},400);
      const access=await getAccessToken();if(!access)return json({error:"Connect the official YouTube channel first"},409);
      let bytes:Uint8Array;
      try{bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));}catch{return json({error:"Thumbnail data is invalid."},400);}
      if(bytes.length>2*1024*1024)return json({error:"Thumbnail must be 2 MB or smaller."},413);
      const response=await fetch("https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId="+encodeURIComponent(videoId),{
        method:"POST",headers:{Authorization:"Bearer "+access.accessToken,"Content-Type":"image/jpeg"},body:bytes,
      });
      const result=await response.json().catch(()=>({}));
      if(!response.ok)return json({error:result?.error?.message||"YouTube could not apply the generated thumbnail ("+response.status+")."},502);
      return json({ok:true,video_id:videoId,thumbnail:result.items?.[0]||null});
    }
    if(action==="update_video_metadata"){
      const videoId=String(body.video_id||"").trim();
      const title=String(body.title||"").trim().slice(0,100);
      const description=String(body.description||"").slice(0,5000);
      const tags=Array.isArray(body.tags)?body.tags.map((tag)=>String(tag).trim()).filter(Boolean).slice(0,30):[];
      if(!/^[A-Za-z0-9_-]{11}$/.test(videoId)||title.length<3)return json({error:"A valid YouTube video and title are required."},400);
      const access=await getAccessToken();if(!access)return json({error:"Connect the official YouTube channel first."},409);
      const current=await youtubeFetch("videos?part=snippet&id="+encodeURIComponent(videoId),"GET",undefined,access.accessToken);
      const existing=current.items?.[0];if(!existing)return json({error:"The YouTube video could not be found on the connected channel."},404);
      const snippet=existing.snippet||{};
      const updated=await youtubeFetch("videos?part=snippet","PUT",{
        id:videoId,
        snippet:{title,description,tags,categoryId:String(snippet.categoryId||"27"),...(snippet.defaultLanguage?{defaultLanguage:snippet.defaultLanguage}:{}),...(snippet.defaultAudioLanguage?{defaultAudioLanguage:snippet.defaultAudioLanguage}:{})}
      },access.accessToken);
      return json({ok:true,video_id:videoId,title:updated.snippet?.title||title});
    }
    if(action==="upload_start"){
      const title=String(body.title||"").trim().slice(0,100);
      const description=String(body.description||"").slice(0,5000);
      const mimeType=String(body.mime_type||"");
      const size=Number(body.size||0);
      const privacy=String(body.privacy_status||"unlisted");
      const publishAtText=String(body.publish_at||"");
      const publishAt=publishAtText?new Date(publishAtText):null;
      const tags=Array.isArray(body.tags)?body.tags.map((tag)=>String(tag).trim()).filter(Boolean).slice(0,30):[];
      if(publishAt&&(!Number.isFinite(publishAt.getTime())||publishAt.getTime()<=Date.now()))return json({error:"Choose a future publication time."},400);
      if(title.length<3)return json({error:"Enter a video title of at least three characters"},400);
      if(!mimeType.startsWith("video/")||!Number.isSafeInteger(size)||size<=0)return json({error:"Choose a valid video file"},400);
      if(size>256*1024*1024*1024)return json({error:"The selected video exceeds YouTube's 256 GB upload limit"},413);
      if(!["private","unlisted","public"].includes(privacy))return json({error:"Invalid video privacy setting"},400);
      const access=await getAccessToken();
      if(!access)return json({error:"Connect the official YouTube channel first"},409);
      const metadata={
        snippet:{title,description,tags,categoryId:"27"},
        status:{privacyStatus:publishAt?"private":privacy,selfDeclaredMadeForKids:false,...(publishAt?{publishAt:publishAt.toISOString()}:{})},
      };
      const response=await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status&notifySubscribers=false",{
        method:"POST",
        headers:{
          Authorization:"Bearer "+access.accessToken,
          "Content-Type":"application/json; charset=UTF-8",
          "X-Upload-Content-Length":String(size),
          "X-Upload-Content-Type":mimeType,
        },
        body:JSON.stringify(metadata),
      });
      if(!response.ok){
        const failure=await response.json().catch(()=>({}));
        return json({error:failure?.error?.message||"YouTube could not start the upload session ("+response.status+")"},502);
      }
      const uploadUrl=response.headers.get("Location");
      if(!uploadUrl)return json({error:"YouTube did not return a resumable upload URL"},502);
      return json({upload_url:uploadUrl,access_token:access.accessToken,expires_note:"Start uploading immediately; the short-lived channel access token is held only in the active upload session."});
    }
    if(action==="schedule_archive"){
      if(!((roleRows??[]).some((row:{role:string})=>String(row.role).toLowerCase()==="director")))return json({error:"Only the Global Director can schedule a private OBS replay."},403);
      const broadcastId=String(body.broadcast_id||"").trim();
      const title=String(body.title||"").trim().slice(0,100);
      const description=String(body.description||"").slice(0,5000);
      const tags=Array.isArray(body.tags)?body.tags.map((tag)=>String(tag).trim()).filter(Boolean).slice(0,30):[];
      const publishAtText=String(body.publish_at||"");
      const publishAt=new Date(publishAtText);
      if(!broadcastId||title.length<3)return json({error:"A completed broadcast and a valid title are required."},400);
      if(!publishAtText||!Number.isFinite(publishAt.getTime())||publishAt.getTime()<=Date.now())return json({error:"Choose a future public release time."},400);
      const access=await getAccessToken();if(!access)return json({error:"Connect the official YouTube channel first."},409);
      const {data:recordingSession,error:recordingSessionError}=await admin.from("mc_youtube_live_sessions").select("lesson_unit_id,privacy_status").eq("broadcast_id",broadcastId).maybeSingle();
      if(recordingSessionError||!recordingSession||recordingSession.privacy_status!=="private"||!recordingSession.lesson_unit_id)return json({error:"This private recording is not linked to a prepared lesson unit."},409);
      const broadcast=await youtubeFetch("liveBroadcasts?part=status&id="+encodeURIComponent(broadcastId),"GET",undefined,access.accessToken);
      const lifecycle=String(broadcast.items?.[0]?.status?.lifeCycleStatus||"");
      if(lifecycle!=="complete")return json({error:"YouTube has not marked this livestream complete yet. Stop OBS, finish the broadcast, and retry after the replay is processed."},409);
      const videos=await youtubeFetch("videos?part=snippet,status,processingDetails&id="+encodeURIComponent(broadcastId),"GET",undefined,access.accessToken);
      const archived=videos.items?.[0];
      if(!archived?.id||archived.processingDetails?.processingStatus!=="succeeded")return json({error:"YouTube is still processing the livestream replay. Wait for processing to finish, then schedule it again."},409);
      const snippet=archived.snippet||{};
      const status=archived.status||{};
      const updated=await youtubeFetch("videos?part=snippet,status","PUT",{
        id:broadcastId,
        snippet:{title,description,tags,categoryId:String(snippet.categoryId||"27"),...(snippet.defaultLanguage?{defaultLanguage:snippet.defaultLanguage}:{}),...(snippet.defaultAudioLanguage?{defaultAudioLanguage:snippet.defaultAudioLanguage}:{})},
        status:{privacyStatus:"private",publishAt:publishAt.toISOString(),selfDeclaredMadeForKids:Boolean(status.selfDeclaredMadeForKids),embeddable:true,publicStatsViewable:status.publicStatsViewable!==false,license:status.license==="creativeCommon"?"creativeCommon":"youtube"},
      },access.accessToken);
      const {data:targetUnit,error:targetUnitError}=await admin.from("mc_lesson_units").select("id,youtube_video_id").eq("id",recordingSession.lesson_unit_id).maybeSingle();
      if(targetUnitError||!targetUnit)throw new Error("YouTube scheduled the replay, but the prepared lesson unit could not be found.");
      if(targetUnit.youtube_video_id&&targetUnit.youtube_video_id!==broadcastId)throw new Error("YouTube scheduled the replay, but this lesson now has another video linked. The existing lesson link was not overwritten.");
      const {data:linkedUnit,error:unitLinkError}=await admin.from("mc_lesson_units").update({youtube_video_id:broadcastId}).eq("id",recordingSession.lesson_unit_id).select("id").maybeSingle();
      if(unitLinkError||!linkedUnit)throw new Error("YouTube scheduled the replay, but Mathematics Clinic could not link it to the prepared lesson.");
      const {error:sessionUpdateError}=await admin.from("mc_youtube_live_sessions").update({publish_at:publishAt.toISOString(),status:"complete"}).eq("broadcast_id",broadcastId);
      if(sessionUpdateError)throw new Error("YouTube scheduled the replay, but the Mathematics Clinic schedule could not be saved: "+sessionUpdateError.message);
      return json({ok:true,video_id:broadcastId,lesson_unit_id:recordingSession.lesson_unit_id,publish_at:updated.status?.publishAt||publishAt.toISOString(),privacy_status:updated.status?.privacyStatus||"private"});
    }
    if(action==="link_completed_lesson"){
      if(!((roleRows??[]).some((row:{role:string})=>String(row.role).toLowerCase()==="director")))return json({error:"Only the Global Director can link a completed live replay to a lesson."},403);
      const broadcastId=String(body.broadcast_id||"").trim();
      if(!broadcastId)return json({error:"Broadcast ID is required."},400);
      const access=await getAccessToken();if(!access)return json({error:"Connect the official YouTube channel first."},409);
      const {data:session,error:sessionError}=await admin.from("mc_youtube_live_sessions").select("lesson_unit_id,status,target_kind,counseling_topic_keys,audience,title").eq("broadcast_id",broadcastId).maybeSingle();
      if(sessionError||!session)return json({error:"This YouTube live session could not be found."},404);
      const broadcast=await youtubeFetch("liveBroadcasts?part=status&id="+encodeURIComponent(broadcastId),"GET",undefined,access.accessToken);
      if(String(broadcast.items?.[0]?.status?.lifeCycleStatus||"")!=="complete")return json({error:"YouTube has not marked this broadcast complete. End the stream and try again."},409);
      const replay=await youtubeFetch("videos?part=snippet,status,processingDetails&id="+encodeURIComponent(broadcastId),"GET",undefined,access.accessToken);
      const video=replay.items?.[0];
      if(!video?.id||video.processingDetails?.processingStatus!=="succeeded")return json({error:"YouTube is still processing the replay. Keep the local backup and retry later."},409);
      if(session.target_kind==="counseling"){
        const {data:existingVideo,error:existingError}=await admin.from("mc_lesson_videos").select("id").eq("youtube_video_id",broadcastId).maybeSingle();
        if(existingError)throw existingError;
        let counselingVideoId=existingVideo?.id;
        if(!counselingVideoId){
          const {data:newVideo,error:newVideoError}=await admin.from("mc_lesson_videos").insert({youtube_video_id:broadcastId,title:session.title,description:"Mathematics Clinic Counseling live video",created_by:user.id,updated_by:user.id,is_published:false}).select("id").single();
          if(newVideoError||!newVideo)return json({error:"YouTube replay is verified, but the Counseling video record could not be saved."},503);
          counselingVideoId=newVideo.id;
        }
        const roles=session.audience==="all"?["student","parent","teacher"]:[session.audience];
        const rows=(session.counseling_topic_keys??[]).flatMap((topic_key:string)=>roles.map((audience_role:string)=>({video_id:counselingVideoId,topic_key,audience_role})));
        if(rows.length){const {error:topicsError}=await admin.from("mc_counseling_video_topics").upsert(rows,{onConflict:"video_id,topic_key,audience_role"});if(topicsError)return json({error:"YouTube replay is verified, but the Counseling category links could not be saved."},503);}
        const {error:updateError}=await admin.from("mc_youtube_live_sessions").update({status:"complete",updated_at:new Date().toISOString()}).eq("broadcast_id",broadcastId);
        if(updateError)return json({error:"The Counseling video is linked, but the live-session status could not be updated."},503);
        return json({ok:true,video_id:broadcastId,counseling_video_id:counselingVideoId,video_url:"https://www.youtube.com/watch?v="+broadcastId,processing_status:"succeeded"});
      }
      if(!session.lesson_unit_id)return json({error:"This live session is not linked to a lesson unit."},404);
      const {data:unit,error:unitError}=await admin.from("mc_lesson_units").select("id,youtube_video_id").eq("id",session.lesson_unit_id).maybeSingle();
      if(unitError||!unit)return json({error:"The target lesson unit could not be found."},404);
      if(unit.youtube_video_id&&unit.youtube_video_id!==broadcastId)return json({error:"This lesson already has another video linked. Remove or replace it before linking this replay."},409);
      const {error:linkError}=await admin.from("mc_lesson_units").update({youtube_video_id:broadcastId,video_url:"https://www.youtube.com/watch?v="+broadcastId}).eq("id",unit.id);
      if(linkError)return json({error:"YouTube replay is verified, but the lesson link could not be saved."},503);
      const {error:updateError}=await admin.from("mc_youtube_live_sessions").update({status:"complete",updated_at:new Date().toISOString()}).eq("broadcast_id",broadcastId);
      if(updateError)return json({error:"The lesson is linked, but the live-session status could not be updated."},503);
      return json({ok:true,video_id:broadcastId,lesson_unit_id:unit.id,video_url:"https://www.youtube.com/watch?v="+broadcastId,processing_status:"succeeded"});
    }
    if(action==="connection"){
      const {data:connection}=await admin.from("mc_youtube_live_connection").select("google_email,channel_id,channel_title,updated_at").eq("singleton",true).maybeSingle();
      return json({connected:!!connection,connection:connection??null});
    }
    if(action==="create_broadcast"){
      const title=String(body.title||"").trim().slice(0,100);
      const scheduledAt=String(body.scheduled_at||"");
      const audience=String(body.audience||"all");
      const scheduledDate=new Date(scheduledAt);
      if(title.length<3)return json({error:"Enter a livestream title of at least three characters"},400);
      if(!scheduledAt||!Number.isFinite(scheduledDate.getTime())||scheduledDate.getTime()<=Date.now())return json({error:"Choose a future start time"},400);
      if(!["all","student","parent","teacher"].includes(audience))return json({error:"Invalid audience"},400);
      const access=await getAccessToken();
      if(!access)return json({error:"Connect the official YouTube channel first"},409);
      const description=String(body.description||"Mathematics Clinic live session.").slice(0,5000);
      const privacy=String(body.privacy_status||"unlisted");
      const targetKind=String(body.target_kind||"lesson");
      const lessonUnitId=String(body.lesson_unit_id||"").trim();
      const counselingTopicKeys=Array.isArray(body.counseling_topic_keys)?body.counseling_topic_keys.map((x:unknown)=>String(x).trim()).filter(Boolean):[];
      if(!["private","unlisted"].includes(privacy))return json({error:"OBS broadcasts must be Private or Unlisted."},400);
      if(!["lesson","counseling"].includes(targetKind))return json({error:"Invalid live-video target."},400);
      const isDirector=(roleRows??[]).some((row:{role:string})=>String(row.role).toLowerCase()==="director");
      if(privacy==="private"&&!isDirector)return json({error:"Only the Global Director can create private lesson recordings."},403);
      if(targetKind==="lesson"&&privacy==="private"&&!lessonUnitId)return json({error:"Choose the Introduction or numbered lesson this private OBS recording belongs to."},400);
      if(targetKind==="lesson"&&lessonUnitId){
        const {data:targetUnit,error:targetError}=await admin.from("mc_lesson_units").select("id,youtube_video_id").eq("id",lessonUnitId).maybeSingle();
        if(targetError||!targetUnit)return json({error:"The selected lesson unit could not be found."},404);
        if(targetUnit.youtube_video_id)return json({error:"This lesson already has a YouTube video linked. Choose an empty lesson unit or remove the old link first."},409);
      }
      if(targetKind==="counseling"){
        if(!counselingTopicKeys.length)return json({error:"Select at least one Counseling category for this live video."},400);
        const {data:categories,error:categoryError}=await admin.from("mc_counseling_categories").select("category_key").in("category_key",counselingTopicKeys).eq("active",true);
        if(categoryError)throw categoryError;if((categories??[]).length!==new Set(counselingTopicKeys).size)return json({error:"One or more Counseling categories are unavailable."},409);
      }
      const broadcast=await youtubeFetch("liveBroadcasts?part=snippet,status,contentDetails","POST",{
        snippet:{title,description,scheduledStartTime:scheduledDate.toISOString()},
        status:{privacyStatus:privacy,selfDeclaredMadeForKids:false},
        contentDetails:{enableAutoStart:false,enableAutoStop:false,enableDvr:true,recordFromStart:true},
      },access.accessToken);
      const stream=await youtubeFetch("liveStreams?part=snippet,cdn,status","POST",{
        snippet:{title:title+" · Encoder"},
        cdn:{ingestionType:"rtmp",resolution:"variable",frameRate:"variable"},
      },access.accessToken);
      const broadcastId=String(broadcast.id||"");
      const streamId=String(stream.id||"");
      const ingestion=stream.cdn?.ingestionInfo||{};
      if(!broadcastId||!streamId||!ingestion.streamName||!ingestion.ingestionAddress)throw new Error("YouTube did not return a complete broadcast and encoder key.");
      await youtubeFetch("liveBroadcasts/bind?id="+encodeURIComponent(broadcastId)+"&streamId="+encodeURIComponent(streamId)+"&part=id,snippet,contentDetails,status","POST",{},access.accessToken);
      const encrypted=await encrypt(String(ingestion.streamName),encryptionKey);
      const {data:session,error:saveError}=await admin.from("mc_youtube_live_sessions").insert({
        broadcast_id:broadcastId,stream_id:streamId,audience,title,scheduled_at:scheduledDate.toISOString(),
        ingestion_address:String(ingestion.ingestionAddress),encrypted_stream_key:encrypted.ciphertext,encryption_iv:encrypted.iv,
        lesson_unit_id:targetKind==="lesson"?(lessonUnitId||null):null,target_kind:targetKind,counseling_topic_keys:targetKind==="counseling"?counselingTopicKeys:[],privacy_status:privacy,publish_at:null,
        status:"ready",created_by:user.id,
      }).select("id,broadcast_id,stream_id,audience,title,scheduled_at,ingestion_address,status,lesson_unit_id,privacy_status,publish_at").single();
      if(saveError||!session)throw new Error("The YouTube broadcast was created but its encrypted stream details could not be saved.");
      if(privacy==="unlisted"&&targetKind==="lesson"){
        const {error:shareError}=await admin.from("mc_chat_live_broadcast").upsert({
          singleton:true,audience,youtube_video_id:broadcastId,title,scheduled_at:scheduledDate.toISOString(),is_live:false,updated_by:user.id,updated_at:new Date().toISOString(),
        },{onConflict:"audience"});
        if(shareError)throw new Error("The YouTube broadcast was created, but the app player could not be updated.");
      }
      return json({session,stream_key:String(ingestion.streamName),ingestion_address:String(ingestion.ingestionAddress),backup_ingestion_address:String(ingestion.backupIngestionAddress||"")});
    }
    if(action==="get_stream_key"){
      if(!((roleRows??[]).some((row:{role:string})=>String(row.role).toLowerCase()==="director")))return json({error:"Only the Global Director can retrieve an OBS stream key."},403);
      const sessionId=String(body.session_id||"");
      const {data:session,error}=await admin.from("mc_youtube_live_sessions").select("id,broadcast_id,ingestion_address,encrypted_stream_key,encryption_iv").eq("id",sessionId).maybeSingle();
      if(error||!session)return json({error:"Live session not found"},404);
      const streamKey=await decrypt(session.encrypted_stream_key,session.encryption_iv,encryptionKey);
      return json({broadcast_id:session.broadcast_id,ingestion_address:session.ingestion_address,stream_key:streamKey});
    }
    if(action==="list_sessions"){
      const {data,error}=await admin.from("mc_youtube_live_sessions").select("id,broadcast_id,audience,title,scheduled_at,ingestion_address,status,created_at,lesson_unit_id,privacy_status,publish_at").order("created_at",{ascending:false}).limit(10);
      if(error)return json({error:"Could not load YouTube live sessions"},503);
      return json({sessions:data??[]});
    }
    if(action==="transition"){
      const broadcastId=String(body.broadcast_id||"");
      const target=String(body.target||"");
      if(!broadcastId||!["live","complete"].includes(target))return json({error:"Invalid broadcast transition"},400);
      const access=await getAccessToken();if(!access)return json({error:"Connect the official YouTube channel first"},409);
      if(target==="live"){
        const {data:sessionForStream}=await admin.from("mc_youtube_live_sessions").select("stream_id").eq("broadcast_id",broadcastId).maybeSingle();
        if(!sessionForStream?.stream_id)return json({error:"The OBS stream session could not be found."},404);
        const streamState=await youtubeFetch("liveStreams?part=status&id="+encodeURIComponent(sessionForStream.stream_id),"GET",undefined,access.accessToken);
        const streamStatus=String(streamState.items?.[0]?.status?.streamStatus||"");
        if(streamStatus!=="active")return json({error:"OBS has not connected yet. In OBS, click Start Streaming and wait until YouTube detects the incoming stream, then press Start broadcast here."},409);
      }
      const result=await youtubeFetch("liveBroadcasts/transition?broadcastStatus="+target+"&id="+encodeURIComponent(broadcastId)+"&part=id,status","POST",{},access.accessToken);
      const status=target==="live"?"live":"complete";
      const {data:session}=await admin.from("mc_youtube_live_sessions").update({status,updated_at:new Date().toISOString()}).eq("broadcast_id",broadcastId).select("audience,title").maybeSingle();
      if(session)await admin.from("mc_chat_live_broadcast").update({is_live:target==="live",updated_at:new Date().toISOString(),updated_by:user.id}).eq("audience",session.audience);
      return json({ok:true,broadcast_id:broadcastId,status:result.status?.lifeCycleStatus||status});
    }
    if(action==="refresh_status"){
      const broadcastId=String(body.broadcast_id||"");
      const access=await getAccessToken();if(!access)return json({error:"Connect the official YouTube channel first"},409);
      const result=await youtubeFetch("liveBroadcasts?part=id,status&id="+encodeURIComponent(broadcastId),"GET",undefined,access.accessToken);
      const lifeCycle=String(result.items?.[0]?.status?.lifeCycleStatus||"");
      const isLive=lifeCycle==="live";
      await admin.from("mc_youtube_live_sessions").update({status:isLive?"live":lifeCycle==="complete"?"complete":"ready",updated_at:new Date().toISOString()}).eq("broadcast_id",broadcastId);
      const {data:session}=await admin.from("mc_youtube_live_sessions").select("audience").eq("broadcast_id",broadcastId).maybeSingle();
      if(session)await admin.from("mc_chat_live_broadcast").update({is_live:isLive,updated_at:new Date().toISOString(),updated_by:user.id}).eq("audience",session.audience);
      return json({broadcast_id:broadcastId,life_cycle_status:lifeCycle,is_live:isLive});
    }
    return json({error:"Unknown YouTube Live action"},400);
  }catch(error){
    return json({error:error instanceof Error?error.message:"YouTube Live request failed"},502);
  }
});
