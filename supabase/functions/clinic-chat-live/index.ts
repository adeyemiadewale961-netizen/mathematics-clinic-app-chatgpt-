import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"POST, OPTIONS" };
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const encode=(value:unknown)=>btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value)))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
async function tokenFor(key:string,secret:string,room:string,userId:string,name:string){
 const now=Math.floor(Date.now()/1000), head=encode({alg:"HS256",typ:"JWT"});
 const payload=encode({iss:key,sub:userId,name,nbf:now-5,iat:now,exp:now+7200,video:{roomJoin:true,room,canPublish:true,canSubscribe:true,canPublishData:true}});
 const unsigned=head+"."+payload;
 const cryptoKey=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const signature=new Uint8Array(await crypto.subtle.sign("HMAC",cryptoKey,new TextEncoder().encode(unsigned)));
 return unsigned+"."+btoa(String.fromCharCode(...signature)).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"POST required."},405);
 const url=Deno.env.get("SUPABASE_URL")??"",anon=Deno.env.get("SUPABASE_ANON_KEY")??"",service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
 const key=Deno.env.get("LIVEKIT_API_KEY")??"",secret=Deno.env.get("LIVEKIT_API_SECRET")??"",livekitUrl=Deno.env.get("LIVEKIT_URL")??"";
 if(!url||!anon||!service)return json({error:"Chat live service is not configured."},503);
 if(!key||!secret||!livekitUrl)return json({error:"LiveKit credentials are missing from Supabase Edge Function Secrets."},503);
 const bearer=req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
 if(!bearer)return json({error:"Sign in first."},401);
 const authClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:auth,error:authError}=await authClient.auth.getUser(bearer);
 if(authError||!auth.user)return json({error:"Your secure session has expired."},401);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const body=await req.json().catch(()=>({})) as Record<string,unknown>;
  const roomId=String(body.room_id??"").trim();
  if(!/^[0-9a-f-]{36}$/i.test(roomId))return json({error:"A valid chat room is required."},400);
  const {data:membership,error:memberError}=await admin.from("mc_conversation_members").select("conversation_id").eq("conversation_id",roomId).eq("user_id",auth.user.id).maybeSingle();
  if(memberError)throw memberError;
  if(!membership)return json({error:"Only members of this Mathematics Clinic chat room can join its live video."},403);
  const {data:conversation,error:conversationError}=await admin.from("mc_conversations").select("title").eq("id",roomId).maybeSingle();
  if(conversationError)throw conversationError;
  const {data:identity}=await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id",auth.user.id).maybeSingle();
  const {data:account}=identity?.clinic_id?await admin.from("mc_clinic_accounts").select("full_name,account_role,account_status").eq("clinic_id",identity.clinic_id).maybeSingle():{data:null};
  if(account?.account_status!=="active")return json({error:"An active Mathematics Clinic account is required."},403);
  const room="mc-chat-"+roomId;
  const displayName=String(account?.full_name??auth.user.email??"Clinic member").slice(0,100);
  const accessToken=await tokenFor(key,secret,room,auth.user.id,displayName);
  return json({ok:true,url:livekitUrl,token:accessToken,room,title:String(conversation?.title??"Mathematics Clinic live chat"),display_name:displayName,role:String(account?.account_role??"member")});
 }catch(error){return json({error:error instanceof Error?error.message:"Could not open the live chat room."},400);}
});